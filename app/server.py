#!/usr/bin/env python3
"""DuoStation two-pane NAS file manager. Uses only Python's standard library."""
from __future__ import annotations

import argparse
import json
import os
import posixpath
import sys
import ctypes
import errno
import hashlib
import shutil
import stat
import secrets
import time
from threading import Event, Lock, Thread, BoundedSemaphore
from http.cookies import SimpleCookie, CookieError
from dataclasses import dataclass
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Iterable
from urllib.parse import parse_qs, unquote, urlparse

from filestation import FileStationClient, FileStationError, file_station_path


APP_DIR = Path(__file__).resolve().parent
WEB_DIR = APP_DIR / "web"


@dataclass(frozen=True)
class Root:
    name: str
    path: Path


class CopyCancelled(Exception):
    pass


def check_cancel(cancel):
    if cancel is not None and cancel.is_set():
        raise CopyCancelled()


def rename_exclusive(source, destination):
    """Atomic no-replace rename for the local preview."""
    libc = ctypes.CDLL(None, use_errno=True)
    rename = getattr(libc, 'renameat2', None)
    if rename is not None:
        flags = 1  # Linux RENAME_NOREPLACE
        directory = -100  # AT_FDCWD
    elif sys.platform == 'darwin':
        rename = getattr(libc, 'renameatx_np', None)
        flags = 4  # Darwin RENAME_EXCL
        directory = -2  # AT_FDCWD
    if rename is None:
        raise ValueError('Safe move is not supported on this system')
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    if rename(directory, os.fsencode(source), directory, os.fsencode(destination), flags) != 0:
        code = ctypes.get_errno()
        if code in (errno.EINVAL, errno.ENOSYS, errno.EOPNOTSUPP):
            raise ValueError('This filesystem rejected a safe no-overwrite move. The source was not moved.')
        raise OSError(code, os.strerror(code))


class FileManager:
    def __init__(self, roots: Iterable[Root], shares=None):
        self.roots = tuple(roots)
        self.shares = shares or {}

    def scoped(self, client):
        if not self.shares:
            return self
        if client is None:
            raise FileStationError("Sign in to DSM", 119)
        allowed = client.shares()
        roots = []
        for root in self.roots:
            share, base = self.shares[root.name]
            # USB share numbers can be reassigned when a drive reconnects.
            if share in allowed and Path(allowed[share]) / base == root.path:
                roots.append(root)
        return FileManager(roots, {r.name: self.shares[r.name] for r in roots})

    def remote(self, root, path):
        return file_station_path(*self.shares[root.name], path.relative_to(root.path).as_posix())

    def uses_file_station(self, source_root, target_root, operation):
        return bool(self.shares) and operation in ('copy', 'move')

    @staticmethod
    def _same_filesystem(source, target):
        return source.stat().st_dev == target.stat().st_dev

    def plan_drop(self, source_root, paths, target_root, target_path, invert=False):
        if not isinstance(paths, list) or not paths or len(paths) > 1000:
            raise ValueError('Invalid selection')
        _, target = self.resolve(target_root, target_path)
        if not target.is_dir():
            raise ValueError('Destination must be a folder')
        groups = {}
        for relative in paths:
            root, source = self.resolve(source_root, relative)
            if source == target or source.parent == target:
                continue
            if source == root.path:
                raise ValueError('Cannot transfer an approved root')
            if source.is_dir() and source in target.parents:
                raise ValueError('Cannot transfer a folder into itself')
            operation = 'move' if self._same_filesystem(source, target) else 'copy'
            if invert:
                operation = 'copy' if operation == 'move' else 'move'
            groups.setdefault(operation, []).append(relative)
        return [{'sourceRoot': source_root, 'paths': items, 'targetRoot': target_root,
                 'targetPath': target_path, 'operation': operation}
                for operation, items in groups.items()]

    @staticmethod
    def _protected(name):
        return (name.startswith('@') or name.lower().endswith('.hbk') or
                name.lower() in ('#recycle', '$recycle.bin', 'system volume information'))

    def _check_dsm_tree(self, path, device, cancel=None):
        check_cancel(cancel)
        mode = path.lstat()
        if (self._protected(path.name)
                or mode.st_dev != device):
            raise ValueError("System folders, backup repositories and nested mounts cannot be copied")
        if stat.S_ISDIR(mode.st_mode):
            with os.scandir(path) as entries:
                for entry in entries:
                    if entry.name == '@eaDir' and entry.is_dir(follow_symlinks=False):
                        continue
                    self._check_dsm_tree(Path(entry.path), device, cancel)
        elif not stat.S_ISREG(mode.st_mode):
            raise ValueError("Only regular files and folders can be copied")

    def _copy_via_dsm(self, client, root, source, target_root, target, destination, deadline, progress=None, move=False, cancel=None):
        if root.name not in self.shares or target_root.name not in self.shares:
            raise ValueError("Both locations need a File Station share mapping")
        for path in (source.relative_to(root.path), target.relative_to(target_root.path)):
            if any(part.startswith("@") or part.lower().endswith(".hbk") for part in path.parts):
                raise ValueError("System and backup folders are protected")
        if os.path.lexists(destination):
            raise FileExistsError("An item with that name already exists")
        source_info = source.stat()
        layout = self._layout(source, cancel) if source.is_dir() else None
        self._check_dsm_tree(source, root.path.stat().st_dev, cancel)
        check_cancel(cancel)
        if time.monotonic() >= deadline:
            raise ValueError("Copy request timed out before this item was started")
        source_path = file_station_path(*self.shares[root.name], source.relative_to(root.path).as_posix())
        target_path = file_station_path(*self.shares[target_root.name], target.relative_to(target_root.path).as_posix())
        task = client.start_move(source_path, target_path) if move else client.start_copy(source_path, target_path)
        while time.monotonic() < deadline:
            if cancel is not None and cancel.is_set():
                try:
                    client.stop(task)
                except FileStationError as exc:
                    raise FileStationError("DSM could not confirm cancellation. The transfer may still be running; check both locations.") from exc
                raise CopyCancelled()
            status = client.status(task)
            if progress:
                progress(phase='moving' if move else 'copying', current=source.name, processed=status.get('processed_size'), total=status.get('total'))
            if status["finished"]:
                if move and os.path.lexists(source):
                    raise ValueError('File Station finished but the source still exists. Check both folders before retrying.')
                result = destination.lstat()
                if stat.S_IFMT(result.st_mode) != stat.S_IFMT(source_info.st_mode):
                    raise ValueError("The copied item has an unexpected type")
                if stat.S_ISREG(result.st_mode) and source_info.st_size != result.st_size:
                    raise ValueError("The copied file has an unexpected size")
                if layout is not None and self._layout(destination, cancel) != layout:
                    raise ValueError('Folder copy is incomplete or has different file sizes. Check both folders.')
                if source_info.st_mtime_ns // 10**9 != result.st_mtime_ns // 10**9:
                    return ["File Station did not preserve this item's modification time"]
                return []
            if cancel is None:
                time.sleep(1)
            else:
                cancel.wait(1)
        raise ValueError("File Station may still be copying. Check the destination before retrying")

    def root_for(self, candidate: Path) -> Root | None:
        for root in self.roots:
            try:
                candidate.relative_to(root.path)
                return root
            except ValueError:
                pass
        return None

    def resolve(self, root_name: str, relative_path: str) -> tuple[Root, Path]:
        root = next((item for item in self.roots if item.name == root_name), None)
        if root is None:
            raise FileNotFoundError("Unknown location")
        parts = root.path.parts
        if len(parts) >= 3 and parts[1].startswith("volumeUSB"):
            mount = Path('/') / parts[1] / parts[2]
            if not os.path.ismount(mount):
                raise FileNotFoundError("USB location is not mounted")
        # Paths arrive URL-decoded. This rejects absolute paths and traversal before resolving.
        relative = Path(relative_path)
        if relative.is_absolute() or ".." in relative.parts:
            raise PermissionError("Path is outside the selected location")
        candidate = (root.path / relative).resolve(strict=True)
        if any(self._protected(part) for part in relative.parts):
            raise PermissionError("System and backup paths are protected")
        if root.path / relative != candidate:
            raise PermissionError("Paths through symbolic links are not supported")
        if self.root_for(candidate) != root:
            raise PermissionError("Path resolves outside the selected location")
        return root, candidate

    def preview(self, root_name, relative, client):
        root, path = self.resolve(root_name, relative)
        suffix = path.suffix.lower()
        formats = {'.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
                   '.webp':'image/webp', '.gif':'image/gif', '.bmp':'image/bmp',
                   '.avif':'image/avif', '.pdf':'application/pdf'}
        text = '.txt .md .log .json .csv .tsv .xml .yaml .yml .ini .conf .py .js .css .html .htm .srt .vtt .sh .toml .sql .rtf'
        kind = 'text/plain' if suffix in text.split() else formats.get(suffix)
        if not kind or not path.is_file():
            raise ValueError('Quick Look supports images, PDFs and text files.')
        limit = (1 if kind == 'text/plain' else 32) * 1024**2
        size = path.stat().st_size
        if size > limit:
            raise ValueError(f'This file exceeds the {limit // 1024**2} MB preview limit.')
        if self.shares:
            if not client:
                raise PermissionError()
            content = client.download(self.remote(root, path), limit)
        else:
            with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), 'rb') as stream:
                content = stream.read(limit + 1)
        if len(content) != size:
            raise ValueError('Incomplete preview. Refresh and try again.')
        if kind == 'application/pdf' and not content.startswith(b'%PDF-'):
            raise ValueError('Invalid PDF document.')
        if kind == 'text/plain' and b'\0' in content:
            raise ValueError('This file contains binary data.')
        return kind, content

    def directory_size(self, root_name, paths, client):
        if not isinstance(paths, list) or not 1 <= len(paths) <= 1000:
            raise ValueError('Invalid folder selection.')
        folders = [self.resolve(root_name, path) for path in paths]
        if any(not path.is_dir() for _, path in folders):
            raise ValueError('Folder unavailable.')
        if self.shares:
            if not client:
                raise PermissionError()
            return client.directory_size([self.remote(root, path) for root, path in folders])
        deadline = time.monotonic() + 60
        total = 0
        for root, folder in folders:
            device = root.path.stat().st_dev
            pending = [folder]
            while pending:
                if time.monotonic() >= deadline:
                    raise ValueError('Folder size calculation timed out.')
                with os.scandir(pending.pop()) as entries:
                    for entry in entries:
                        if self._protected(entry.name):
                            continue
                        info = entry.stat(follow_symlinks=False)
                        if info.st_dev != device:
                            continue
                        if stat.S_ISDIR(info.st_mode):
                            pending.append(entry.path)
                        elif stat.S_ISREG(info.st_mode):
                            total += info.st_size
        return total

    def listing(self, root_name: str, relative_path: str, client=None) -> dict:
        root, directory = self.resolve(root_name, relative_path)
        if not directory.is_dir():
            raise NotADirectoryError("Not a directory")
        entries = []
        if self.shares:
            if not client:
                raise PermissionError("Sign in to DSM")
            for item in client.entries(self.remote(root, directory)):
                name = item['name']
                if not name or name in ('.', '..') or '/' in name or self._protected(name):
                    continue
                info = item.get('additional', {})
                is_dir = item['isdir']
                link = (directory / name).is_symlink()
                entries.append(dict(name=name, type='directory' if is_dir else 'file',
                                    size=None if is_dir else info.get('size'),
                                    modified=info.get('time', {}).get('mtime'),
                                    symlink=link, accessible=not link))
            entries.sort(key=lambda item: (item['type'] != 'directory', item['name'].casefold()))
            return dict(root=root.name, rootPath=str(root.path), path=relative_path, entries=entries)
        with os.scandir(directory) as iterator:
            for entry in iterator:
                try:
                    stat = entry.stat(follow_symlinks=False)
                    # Do not offer a symlink which points beyond an allowed location.
                    target = Path(entry.path).resolve(strict=False)
                    permitted = self.root_for(target) is not None
                    is_dir = entry.is_dir(follow_symlinks=False)
                    entries.append({
                        "name": entry.name,
                        "type": "directory" if is_dir else "file",
                        "size": None if is_dir else stat.st_size,
                        "modified": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
                        "symlink": entry.is_symlink(),
                        "accessible": permitted,
                    })
                except OSError:
                    entries.append({"name": entry.name, "type": "unavailable", "size": None,
                                    "modified": None, "symlink": False, "accessible": False})
        entries.sort(key=lambda item: (item["type"] != "directory", item["name"].casefold()))
        return {"root": root.name, "rootPath": str(root.path), "path": relative_path,
                "entries": entries}

    def plan_batch(self, source_root, paths, target_root, target_path, operation, decide, cancel):
        """Resolve collisions and count incoming bytes before writing any file data."""
        location, target = self.resolve(target_root, target_path)
        if not target.is_dir():
            raise ValueError('Destination must be a folder')
        sources = [self.resolve(source_root, path) for path in paths]
        if len({source for _, source in sources}) != len(paths):
            raise ValueError('Each source may only be transferred once')
        reserved = set()
        decisions = {}
        required = 0
        for relative, (root, source) in zip(paths, sources):
            check_cancel(cancel)
            if source == root.path or source == target or source in target.parents:
                raise ValueError('Invalid transfer destination')
            dest = target / source.name
            existing = os.path.lexists(dest)
            action, previous = None, None
            if existing or dest in reserved:
                can_replace = (existing and dest not in reserved and not dest.is_symlink()
                               and dest.lstat().st_dev == target.stat().st_dev
                               and all(dest != other and dest not in other.parents and other not in dest.parents
                                       and not dest.samefile(other) for _, other in sources))
                if can_replace:
                    self._check_dsm_tree(dest, location.path.stat().st_dev, cancel)
                    previous = self._snapshot_tree(dest, cancel)
                suffix = source.suffix if source.is_file() else ''
                stem = source.name[:-len(suffix)] if suffix else source.name
                number = 2
                while True:
                    check_cancel(cancel)
                    alternative = target / f'{stem} ({number}){suffix}'
                    if alternative not in reserved and not os.path.lexists(alternative):
                        break
                    number += 1
                action = decide(relative, alternative.name, can_replace, source.is_dir() or (can_replace and dest.is_dir()))
                if action == 'skip':
                    decisions[relative] = ('skip', dest, None)
                    continue
                if action == 'rename':
                    dest, previous = alternative, None
                elif action != 'replace' or not can_replace:
                    raise ValueError('Cannot replace this destination')
                decisions[relative] = (action, dest, previous)
            reserved.add(dest)
            if action or operation == 'copy' or not self._same_filesystem(source, target):
                required += sum(info[3] for info in self._snapshot_tree(source, cancel).values()
                                if stat.S_ISREG(info[2]))
        if required:
            free = shutil.disk_usage(target).free
            if free < required:
                def size(n):
                    for unit in ('B', 'KB', 'MB', 'GB', 'TB'):
                        if n < 1024 or unit == 'TB':
                            return f'{n:,.2f} {unit}'
                        n /= 1024
                raise ValueError(f'Not enough space on {target_root}. Need {size(required)}, '
                                 f'but only {size(free)} is available. No items were transferred.')
        return decisions

    def publish_conflict(self, root, staged, verified, final, previous, client, deadline, cancel, warnings):
        """Publish a verified copy. Never recursively delete the displaced destination."""
        def relative(path):
            return path.relative_to(root.path).as_posix()

        check_cancel(cancel)
        if client:
            self.scoped(client).resolve(root.name, relative(final.parent))
        if staged.name != final.name:
            self.rename(root.name, relative(staged), final.name, client)
            staged = staged.with_name(final.name)
        def unchanged_after_rename(path, expected):
            current = self._snapshot_tree(path)
            # A same-volume rename may update the top-level ctime.
            if current[''][:-1] != expected[''][:-1] or {**current, '': expected['']} != expected:
                raise ValueError('An item changed during replacement')
            return current

        backup = None
        if previous is not None:
            if self._snapshot_tree(final, cancel) != previous:
                raise ValueError('Destination changed after confirmation. Replacement stopped.')
            backup = final.parent / ('DuoStation-backup-' + secrets.token_hex(8))
        check_cancel(cancel)
        try:
            if backup:
                self.rename(root.name, relative(final), backup.name, client)
            if os.path.lexists(final):
                raise FileExistsError('The destination name is now occupied')
            if client:
                warnings.extend(self._copy_via_dsm(client, root, staged, root, final.parent,
                                                   final, deadline, move=True))
            else:
                rename_exclusive(staged, final)
            unchanged_after_rename(final, verified)
        except Exception as exc:
            if backup and os.path.lexists(backup):
                if not os.path.lexists(final):
                    try:
                        self.rename(root.name, relative(backup), final.name, client)
                    except Exception as restore:
                        raise ValueError(f'Restore the previous item from {backup.name}') from restore
                else:
                    raise ValueError(f'Check the destination. Previous item saved as {backup.name}') from exc
            raise
        if backup:
            try:
                moved = unchanged_after_rename(backup, previous)
                self._remove_verified(root, backup, None, moved, None, client)
            except (ValueError, OSError, FileStationError) as exc:
                warnings.append(f'Check remaining backup {backup.name} ({exc})')
        try:
            if client:
                client.delete(self.remote(root, staged.parent), recursive=False)
            else:
                staged.parent.rmdir()
        except (OSError, FileStationError):
            warnings.append(f'Check temporary folder {staged.parent.name}')

    def transfer(self, source_root, paths, target_root, target_path, operation, client=None, progress=None, cancel=None, undo_expected=None, begin_removal=None, decisions=None):
        if operation not in ("copy", "move") or not isinstance(paths, list) or not paths or len(paths) > 1000:
            raise ValueError("Invalid transfer request")
        target_location, target = self.resolve(target_root, target_path)
        use_dsm = self.uses_file_station(source_root, target_root, operation)
        if use_dsm and client is None:
            raise ValueError("Sign in to DSM to copy between these locations")
        deadline = float("inf") if progress else time.monotonic() + 120
        if not target.is_dir():
            raise ValueError("Destination must be a folder")
        results = []
        pending_removals = []
        for index, relative in enumerate(paths):
            stage = None
            if progress:
                progress(phase='preparing', current=str(relative), item=index + 1, items=len(paths), processed=None, total=None)
            try:
                check_cancel(cancel)
                if not isinstance(relative, str) or not relative or Path(relative).is_absolute() or ".." in Path(relative).parts:
                    raise ValueError("Invalid source path")
                root = next((r for r in self.roots if r.name == source_root), None)
                if root is None:
                    raise ValueError("Unknown source location")
                unresolved = root.path / relative
                if unresolved.is_symlink():
                    raise ValueError("Symbolic links are not supported")
                _, source = self.resolve(source_root, relative)
                if source == root.path:
                    raise ValueError("Cannot transfer an approved root")
                if source.is_dir() and (source == target or source in target.parents):
                    raise ValueError("Cannot transfer a folder into itself")
                destination = target / source.name
                if undo_expected is not None:
                    expected = undo_expected.get(relative)
                    st = source.lstat()
                    identity = list(map(str, self._identity(st)))
                    if expected != identity:
                        raise ValueError('Item changed since the move; undo skipped')
                    if not self._same_filesystem(source, target):
                        raise ValueError('Locations are no longer on the same filesystem')
                    if os.path.lexists(destination):
                        raise FileExistsError('Original location is occupied; undo skipped')
                warnings = []
                choice = (decisions or {}).get(relative)
                if choice and choice[0] == 'skip':
                    results.append(dict(path=relative, skipped=True, ok=False))
                    continue
                cross = operation == 'move' and not self._same_filesystem(source, target)
                if choice or cross:
                    self._check_dsm_tree(source, root.path.stat().st_dev, cancel)
                    source_snapshot = self._snapshot_tree(source, cancel)
                    if choice:
                        action, final, previous = choice
                        stage = target / ('DuoStation-incoming-' + secrets.token_hex(8))
                        self.make_folder(target_root, target_path, stage.name, client)
                        destination = stage / source.name
                    if use_dsm:
                        warnings = self._copy_via_dsm(client, root, source, target_location, destination.parent,
                                                      destination, deadline, progress, cancel=cancel)
                    else:
                        self._copy_exclusive(source, destination, warnings, progress, cancel=cancel)
                    if progress:
                        progress(phase='verifying', processed=None, total=None)
                    destination_snapshot = self._snapshot_tree(destination, cancel)
                    self._verify_copy(source, destination, cancel=cancel)
                    if self._snapshot_tree(source, cancel) != source_snapshot:
                        raise ValueError('Source changed during copying; original retained')
                    if self._snapshot_tree(destination, cancel) != destination_snapshot:
                        raise ValueError('Destination changed during verification; original retained')
                    result = dict(path=relative, ok=True, warnings=warnings)
                    if choice:
                        self.publish_conflict(target_location, destination, destination_snapshot, final, previous, client,
                                              deadline, cancel, warnings)
                        destination = final
                        stage = None
                        result.update(resolution=action, destination=final.name)
                        destination_snapshot = self._snapshot_tree(destination, cancel)
                    if operation == 'move':
                        result.update(sourceRetained=True, crossFilesystem=cross)
                        pending_removals.append((root, relative, source, destination, source_snapshot, destination_snapshot, result))
                    results.append(result)
                    continue
                if operation == 'move':
                    if use_dsm:
                        if unresolved != source or target_location.path / target_path != target:
                            raise ValueError('Symbolic links are not supported')
                        warnings = self._copy_via_dsm(client, root, source, target_location, target, destination, deadline, progress, move=True, cancel=cancel)
                        st = destination.lstat()
                        identity = list(map(str, self._identity(st)))
                        results.append({'path': relative, 'ok': True, 'warnings': warnings, 'undoIdentity': identity})
                        continue
                    check_cancel(cancel)
                    rename_exclusive(source, destination)
                elif use_dsm:
                    if unresolved != source or target_location.path / target_path != target:
                        raise ValueError("Symbolic links are not supported")
                    warnings = self._copy_via_dsm(client, root, source, target_location, target, destination, deadline, progress, cancel=cancel)
                else:
                    self._copy_exclusive(source, destination, warnings, progress, cancel=cancel)
                result = {"path": relative, "ok": True, "warnings": warnings}
                if operation == 'move':
                    st = destination.lstat()
                    result['undoIdentity'] = list(map(str, self._identity(st)))
                results.append(result)
            except CopyCancelled as exc:
                if stage:
                    results.append(dict(path=relative, ok=False, error=f'Cancelled. Check {stage.name} for partial data.'))
                exc.results = results
                raise
            except FileStationError as exc:
                results.append({"path": relative, "ok": False, "error": str(exc) + (f' Check {stage.name}' if stage else ''),
                                "signInRequired": exc.code in (106, 107, 119, 150)})
                if exc.code in (106, 107, 119, 150) or exc.code is None:
                    results.extend({"path": str(item), "ok": False, "error": "Not started after a File Station error"}
                                   for item in paths[index + 1:])
                    break
            except (OSError, ValueError) as exc:
                results.append({"path": str(relative), "ok": False, "error": str(exc) + (f' Check {stage.name}' if stage else '')})
        if pending_removals and len(results) == len(paths) and all(
                item.get('skipped') or (item['ok'] and not item.get('warnings')) for item in results):
            try:
                check_cancel(cancel)
                for root, relative, source, destination, original, copied, result in pending_removals:
                    if self._snapshot_tree(source, cancel) != original or self._snapshot_tree(destination, cancel) != copied:
                        raise ValueError('A source or destination changed after verification')
                    self._check_dsm_tree(source, root.path.stat().st_dev, cancel)
                # File Station may have remapped a removable share during a long copy.
                if use_dsm:
                    authorised = self.scoped(client)
                    authorised.resolve(source_root, '')
                    authorised.resolve(target_root, target_path)
                if begin_removal:
                    begin_removal()
                else:
                    check_cancel(cancel)
                if progress: progress(phase='removing originals', processed=None, total=None)
                for root, relative, source, destination, original, copied, result in pending_removals:
                    if self._snapshot_tree(source) != original or self._snapshot_tree(destination) != copied:
                        result['warnings'].append('Source or destination changed; original retained')
                        continue
                    self._remove_verified(root, source, destination, original, copied, client)
                    result['sourceRetained'] = False
            except CopyCancelled as exc:
                exc.results = results
                raise
            except (OSError, ValueError, FileStationError) as exc:
                for _, _, _, _, _, _, result in pending_removals:
                    if result['sourceRetained']:
                        result['warnings'].append(str(exc) + '; cleanup stopped, check both folders')
        return results

    @staticmethod
    def _identity(info):
        return (info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns, info.st_ctime_ns)

    def _layout(self, folder, cancel):
        return {name: (stat.S_IFMT(info[2]), info[3] if stat.S_ISREG(info[2]) else None)
                for name, info in self._snapshot_tree(folder, cancel).items()}

    def _remove_verified(self, root, source, destination, original, copied, client):
        # Never recursively delete a source tree. Remove only verified entries,
        # children first. Unknown children must make directory removal fail.
        for key in sorted(original, key=lambda k: k.count('/'), reverse=True):
            src = source / key.lstrip('/')
            dst = destination / key.lstrip('/') if destination else None
            expected = original[key]
            directory = stat.S_ISDIR(expected[2])
            checks = [(src, expected)]
            if dst:
                checks.insert(0, (dst, copied[key]))
            for path, identity in checks:
                if path.resolve(strict=True) != path:
                    raise ValueError('Location changed during cleanup')
                current = self._identity(path.lstat())
                # Removing children changes the source directory timestamps.
                if path == src and directory:
                    if current[:3] != identity[:3] or any(
                            not (client and child.name == '@eaDir' and stat.S_ISDIR(child.lstat().st_mode))
                            for child in path.iterdir()):
                        raise ValueError('Folder changed or still contains metadata')
                elif current != identity:
                    raise ValueError('File changed during cleanup')
            if client:
                client.delete(self.remote(root, src), recursive=False)
                if os.path.lexists(src):
                    raise ValueError('File Station did not remove the original')
            elif directory:
                src.rmdir()
            else:
                src.unlink()

    def _snapshot_tree(self, path, cancel=None):
        snapshot = {}
        def visit(current, relative, device):
            check_cancel(cancel)
            info = current.lstat()
            if info.st_dev != device or not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)):
                raise ValueError('Unsupported file or nested mount')
            snapshot[relative] = self._identity(info)
            if stat.S_ISDIR(info.st_mode):
                with os.scandir(current) as entries:
                    for entry in entries:
                        if entry.name == '@eaDir' and entry.is_dir(follow_symlinks=False):
                            continue
                        visit(Path(entry.path), relative + '/' + entry.name, device)
        visit(path, '', path.lstat().st_dev)
        return snapshot

    def rename(self, root_name, relative, new_name, client=None, undo_expected=None):
        if not isinstance(relative, str) or not relative or Path(relative).is_absolute() or '..' in Path(relative).parts:
            raise ValueError('Invalid source path')
        if not isinstance(new_name, str) or new_name in ('', '.', '..') or '/' in new_name or '\x00' in new_name:
            raise ValueError('Enter a valid file or folder name')
        root = next((item for item in self.roots if item.name == root_name), None)
        if root is None:
            raise ValueError('Unknown location')
        unresolved = root.path / relative
        if unresolved.is_symlink():
            raise ValueError('Renaming symbolic links is not supported')
        _, source = self.resolve(root_name, relative)
        if source == root.path:
            raise ValueError('Cannot rename an approved root')
        destination = source.parent / new_name
        before = source.lstat()
        if undo_expected is not None and undo_expected != list(map(str, self._identity(before))):
            raise ValueError('Item changed since the rename; undo skipped')
        if destination == source:
            return
        if self._protected(new_name):
            raise ValueError('Reserved name')
        if self.shares:
            if not client:
                raise PermissionError('Sign in to DSM')
            if os.path.lexists(destination):
                raise FileExistsError('An item with that name already exists')
            client.rename(self.remote(root, source), new_name)
        else:
            rename_exclusive(source, destination)
        # If the destination cannot be identified, the rename still succeeded.
        try:
            after = destination.lstat()
        except OSError:
            return None
        if os.path.samestat(before, after):
            return list(map(str, self._identity(after)))

    def make_folder(self, root_name, parent_path, name, client=None):
        if not isinstance(name, str) or name in ('', '.', '..') or '/' in name or '\x00' in name:
            raise ValueError('Enter a valid folder name')
        root, parent = self.resolve(root_name, parent_path)
        if not parent.is_dir():
            raise ValueError('Destination is not a folder')
        if self._protected(name):
            raise ValueError('Reserved name')
        if self.shares:
            if not client:
                raise PermissionError('Sign in to DSM')
            if os.path.lexists(parent / name):
                raise FileExistsError('An item with that name already exists')
            client.mkdir(self.remote(root, parent), name)
        else:
            (parent / name).mkdir()

    def ensure_folder(self, root_name, relative, client):
        parent = Path()
        if Path(relative).is_absolute() or '..' in Path(relative).parts:
            raise ValueError('Invalid sync path')
        for name in Path(relative).parts:
            try:
                self.resolve(root_name, str(parent / name))
            except FileNotFoundError:
                self.make_folder(root_name, str(parent), name, client)
            parent /= name

    def delete_items(self, root_name, paths, client=None):
        if not isinstance(paths, list) or not paths or len(paths) > 1000:
            raise ValueError('Invalid selection')
        results = []
        for path in paths:
            try:
                if not isinstance(path, str) or not path or Path(path).is_absolute() or '..' in Path(path).parts:
                    raise ValueError('Invalid path')
                root = next((item for item in self.roots if item.name == root_name), None)
                if root is None:
                    raise ValueError('Unknown location')
                if any(part.startswith('@') or part.lower().endswith('.hbk') for part in Path(path).parts):
                    raise ValueError('System and backup repository paths are protected')
                raw = root.path / path
                if raw.is_symlink():
                    raise ValueError('Symbolic links cannot be deleted here')
                _, target = self.resolve(root_name, path)
                if target == root.path:
                    raise ValueError('Cannot delete an approved root')
                if raw != target:
                    raise ValueError('Paths through symbolic links cannot be deleted')
                if any(part.lower() in ('#recycle', '$recycle.bin', 'system volume information') for part in Path(path).parts):
                    raise ValueError('System and recycle folders are protected')
                if target.stat().st_dev != root.path.stat().st_dev:
                    raise ValueError('Nested mounts are protected')
                if target.is_dir():
                    if not self.shares and not shutil.rmtree.avoids_symlink_attacks:
                        raise ValueError('Safe folder deletion is not supported on this system')
                    self._check_dsm_tree(target, root.path.stat().st_dev)
                elif not target.is_file():
                    raise ValueError('Only regular files and folders can be deleted')
                if self.shares:
                    if not client:
                        raise PermissionError('Sign in to DSM')
                    client.delete(self.remote(root, target), recursive=target.is_dir())
                elif target.is_file():
                    target.unlink()
                else:
                    shutil.rmtree(target)
                results.append({'path': path, 'ok': True})
            except (OSError, ValueError, FileStationError) as exc:
                results.append({'path': str(path), 'ok': False, 'error': str(exc)})
        return results

    def _verify_copy(self, source, destination, cancel=None):
        check_cancel(cancel)
        mode = source.lstat().st_mode
        if stat.S_ISDIR(mode):
            source_names = set(os.listdir(source)) - {"@eaDir"}
            if source_names != set(os.listdir(destination)) - {"@eaDir"}:
                raise ValueError("Folder contents changed or copy is incomplete; source retained")
            for name in source_names:
                self._verify_copy(source / name, destination / name, cancel=cancel)
        elif stat.S_ISREG(mode):
            before = source.stat()
            def digest(path):
                checksum = hashlib.sha256()
                with open(path, "rb") as stream:
                    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                        check_cancel(cancel)
                        checksum.update(chunk)
                return checksum.digest()
            original = digest(source)
            copied = digest(destination)
            after = source.stat()
            if original != copied or (before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns) != (after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns):
                raise ValueError("Verification failed or source changed; source retained")
        else:
            raise ValueError("Unsupported file type; source retained")

    def _copy_exclusive(self, source, destination, warnings=None, progress=None, cancel=None):
        check_cancel(cancel)
        if warnings is None:
            warnings = []
        source_info = source.lstat()
        mode = source_info.st_mode
        if stat.S_ISLNK(mode):
            raise ValueError("Symbolic links are not copied")
        if stat.S_ISDIR(mode):
            destination.mkdir()
            with os.scandir(source) as entries:
                for entry in entries:
                    if entry.name == '@eaDir' and entry.is_dir(follow_symlinks=False):
                        continue
                    self._copy_exclusive(Path(entry.path), destination / entry.name, warnings, progress, cancel)
        elif stat.S_ISREG(mode):
            flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
            with os.fdopen(os.open(source, flags), "rb") as src, destination.open("xb") as dst:
                if not progress:
                    shutil.copyfileobj(src, dst, 1024 * 1024)
                else:
                    copied = 0
                    progress(phase='copying', current=source.name, processed=0, total=source_info.st_size)
                    for chunk in iter(lambda: src.read(1024 * 1024), b''):
                        check_cancel(cancel)
                        dst.write(chunk)
                        copied += len(chunk)
                        progress(processed=copied)
        else:
            raise ValueError("Only regular files and folders can be copied")
        try:
            os.utime(destination, ns=(source_info.st_atime_ns, source_info.st_mtime_ns), follow_symlinks=False)
        except (OSError, NotImplementedError) as exc:
            warnings.append(f"{destination.name}: modification time could not be preserved ({exc})")
        return warnings


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.css': 'text/css'}
    files: FileManager
    dsm_origin = ""
    frame_ancestors = ()
    sessions = {}
    session_lock = Lock()
    cookie_name = "__Host-duostation"
    session_seconds = 1800
    jobs = {}
    jobs_lock = Lock()
    size_slots = BoundedSemaphore(4)
    preview_slots = BoundedSemaphore(4)

    def log_request(self, code='-', size='-'):
        if urlparse(self.path).path == '/api/transfer/status':
            self.log_message('"%s /api/transfer/status" %s %s', self.command, str(code), str(size))
        else:
            super().log_request(code, size)

    def _session_key(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            session = cookie.get(self.cookie_name)
            return session.value if session else ""
        except CookieError:
            return ""

    def _dsm_client(self):
        with self.session_lock:
            session = self.sessions.get(self._session_key())
            if session:
                if session[0] > time.monotonic():
                    return session[1]
                self.sessions.pop(self._session_key(), None)
        return None

    def _authorize(self):
        self.owner = 'preview'
        self.client = None
        if not self.dsm_origin:
            return True
        if self.client_address[0] != '127.0.0.1':
            self._json({'error': 'Use the DSM proxy'}, status=403)
            return False
        try:
            token = self.headers.get('X-SYNO-TOKEN')
            if token:
                cookie = SimpleCookie(self.headers.get('Cookie', ''))
                session = cookie.get('id')
                key = session.value if session else ''
                self.client = FileStationClient.desktop(key, token)
            else:
                key = self._session_key()
                self.client = self._dsm_client()
            if not self.client or not key:
                raise FileStationError('Sign in to DSM', 119)
            self.owner = hashlib.sha256(key.encode()).digest()
            # Scope only this handler, never change the server-wide configuration.
            self.files = type(self).files.scoped(self.client)
            return True
        except FileStationError as exc:
            if exc.code not in (106, 107, 119, 150):
                self._json({'error': str(exc)}, status=503 if exc.code is None else 403)
                return False
        except (CookieError, KeyError, TypeError, ValueError):
            pass
        self._json({'error': 'File Station access unavailable. Check DSM sign-in and permissions.',
                    'signInRequired': True}, status=401)
        return False

    def _dsm_request_allowed(self):
        return (bool(self.dsm_origin) and self.client_address[0] == "127.0.0.1"
                and self.headers.get("Origin") == self.dsm_origin)

    def _dsm_login(self, data):
        try:
            client = FileStationClient.login(data["username"], data["password"], data.get("otp", ""))
        except (FileStationError, ValueError) as exc:
            return self._json({"ok": False, "error": str(exc)})
        key = secrets.token_urlsafe(32)
        now = time.monotonic()
        with self.session_lock:
            self.sessions.pop(self._session_key(), None)
            for expired in [key for key, session in self.sessions.items() if session[0] <= now]:
                del self.sessions[expired]
            if len(self.sessions) >= 32:
                del self.sessions[next(iter(self.sessions))]
            self.sessions[key] = (now + self.session_seconds, client)
        return self._json({"ok": True}, cookie=f"{self.cookie_name}={key}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={self.session_seconds}")

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.frame_ancestors:
            self.send_header("Content-Security-Policy", "frame-ancestors 'self' " + ' '.join(self.frame_ancestors))
        else:
            self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        endpoint = urlparse(self.path).path
        if endpoint not in ("/api/preview", "/api/size", "/api/transfer", "/api/rename", "/api/mkdir", "/api/delete", "/api/dsm/login", "/api/dsm/logout", "/api/transfer/start", "/api/transfer/cancel", "/api/transfer/resolve", "/api/drop-plan"):
            return self.send_error(HTTPStatus.NOT_FOUND)
        if not self.dsm_origin and 'Origin' in self.headers:
            origin = self.headers['Origin']
            if origin != 'http://' + self.headers.get('Host', '') or urlparse(origin).hostname not in ('localhost', '127.0.0.1'):
                return self._json({'error': 'Use the local preview address'}, status=403)
        if self.dsm_origin and not self._dsm_request_allowed():
            return self._json({"error": "Open DuoStation through its configured HTTPS address"},
                              status=HTTPStatus.FORBIDDEN)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 65536:
                raise ValueError("Invalid request size")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("Expected a JSON object")
            if endpoint in ("/api/dsm/login", "/api/dsm/logout"):
                if not self._dsm_request_allowed():
                    return self._json({"error": "Use the configured HTTPS address"}, status=403)
                if endpoint == "/api/dsm/login":
                    return self._dsm_login(data)
                with self.session_lock:
                    self.sessions.pop(self._session_key(), None)
                return self._json({"ok": True}, cookie=f"{self.cookie_name}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0")
            if not self._authorize():
                return
            if endpoint in ('/api/preview', '/api/size'):
                slots = self.preview_slots if endpoint == '/api/preview' else self.size_slots
                if not slots.acquire(blocking=False):
                    return self._json({'error':'Busy. Try again shortly.'}, status=503)
                try:
                    if endpoint == '/api/size':
                        size = self.files.directory_size(data['root'],data['paths'],self.client)
                        return self._json({'size':size})
                    kind, content = self.files.preview(data['root'],data['path'],self.client)
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/octet-stream')
                    self.send_header('X-Preview-Type', kind)
                    self.send_header('Content-Length', str(len(content)))
                    self.end_headers()
                    self.wfile.write(content)
                    return
                except (BrokenPipeError, ConnectionResetError):
                    return
                except ValueError as exc:
                    return self._json({'error':str(exc)}, status=400)
                except (FileStationError, OSError):
                    return self._json({'error':'Unavailable. Check access and refresh.'}, status=403)
                finally:
                    slots.release()
            if endpoint == '/api/drop-plan':
                plans = self.files.plan_drop(data['sourceRoot'], data['paths'], data['targetRoot'], data['targetPath'], data.get('invert') is True)
                return self._json({'plans': plans})
            if endpoint == '/api/transfer/resolve':
                with self.jobs_lock:
                    job = self.jobs.get(data.get('job'))
                    conflict = job.get('conflict') if job and job['_owner'] == self.owner else None
                    action = data.get('action')
                    if (not conflict or conflict['id'] != data.get('id') or job.get('cancelRequested')
                            or action not in ('skip','rename','replace')
                            or (action == 'replace' and not conflict['canReplace'])):
                        return self._json({'error':'This choice is no longer available.'}, status=409)
                    job['_decision'] = (action, data.get('applyAll') is True)
                    job.pop('conflict')
                    job['_answer'].set()
                return self._json({'ok':True})
            if endpoint == '/api/transfer/cancel':
                with self.jobs_lock:
                    job = self.jobs.get(data.get('job'))
                    if job and job['_owner'] == self.owner and not job['finished'] and job.get('canCancel') and job.get('_cancel') is not None:
                        job['_cancel'].set()
                        if '_answer' in job:
                            job['_answer'].set()
                        job['cancelRequested'] = True
                        job['canCancel'] = False
                        accepted = True
                    else:
                        accepted = False
                if not accepted:
                    return self._json({'error': 'This transfer is no longer cancellable.'}, status=HTTPStatus.CONFLICT)
                return self._json({'ok': True})
            if endpoint == '/api/mkdir':
                try:
                    self.files.make_folder(data['root'], data['path'], data['name'], self.client)
                    return self._json({'ok': True})
                except (ValueError, OSError) as exc:
                    return self._json({'ok': False, 'error': str(exc)})
            if endpoint == '/api/delete':
                if data.get('confirmPermanent') is not True:
                    return self._json({'error': 'Permanent deletion requires confirmation. No items were deleted.'},
                                      status=HTTPStatus.BAD_REQUEST)
                return self._json({'results': self.files.delete_items(data['root'], data['paths'], self.client)})
            if endpoint == '/api/rename':
                try:
                    identity = self.files.rename(data['root'], data['path'], data['name'],
                                                 self.client, undo_expected=data.get('undoExpected'))
                    return self._json({'ok': True, 'undoIdentity': identity})
                except (ValueError, OSError) as exc:
                    return self._json({'ok': False, 'error': str(exc)})
            args = (data["sourceRoot"], data["paths"], data["targetRoot"], data["targetPath"], data["operation"])
            client = self.client
            if (not isinstance(args[1], list) or not args[1] or len(args[1]) > 1000
                    or not all(isinstance(path, str) and path for path in args[1])
                    or not all(isinstance(value, str) for value in (args[0], args[2], args[3]))
                    or args[4] not in ('copy', 'move')):
                raise ValueError('Invalid transfer request')
            if data.get('sync') is True:
                if args[4] != 'copy' or not isinstance(args[1], list) or not args[1]:
                    raise ValueError('Invalid sync request')
                for path in args[1]:
                    self.files.resolve(args[0], path)
                    if Path(path).parent != Path(args[3]):
                        raise ValueError('Mismatched sync path')
                self.files.ensure_folder(args[2], args[3], client)
            if endpoint == '/api/transfer/start':
                undo_expected = data.get('undoExpected')
                if undo_expected is not None and (args[4] != 'move' or not isinstance(undo_expected, dict) or
                        set(undo_expected) != set(args[1]) or any(not isinstance(v, list) or len(v) != 6 or
                        not all(isinstance(n, str) and n.isascii() and n.isdigit() and len(n) <= 30 for n in v) for v in undo_expected.values())):
                    raise ValueError('Invalid undo request')
                job_id = secrets.token_urlsafe(32)
                job = {'phase': 'preparing', 'item': 1, 'items': len(args[1]), 'finished': False, 'operation': args[4]}
                cancel = Event()
                answer = Event()
                job.update(_cancel=cancel, _answer=answer, canCancel=True, started=time.time(),
                           sourceRoot=args[0], paths=args[1], targetRoot=args[2], targetPath=args[3])
                job['_owner'] = self.owner
                with self.jobs_lock:
                    now = time.monotonic()
                    for key in [key for key, value in self.jobs.items() if value.get('_finished_at', now) < now - 3600]:
                        del self.jobs[key]
                    completed = sorted((value['_finished_at'], key) for key, value in self.jobs.items()
                                       if value.get('finished') and '_finished_at' in value)
                    for _, key in completed[:-100]:
                        del self.jobs[key]
                    if sum(not value.get('finished') for value in self.jobs.values()) >= 100:
                        return self._json({'error': 'Too many transfer jobs'}, status=HTTPStatus.SERVICE_UNAVAILABLE)
                    self.jobs[job_id] = job
                def update(**values):
                    with self.jobs_lock:
                        if values.get('finished'):
                            job.pop('conflict', None)
                            job['ended'] = time.time()
                        job.update(values)

                default_action = None

                def decide(path, alternative, can_replace, folder):
                    nonlocal default_action
                    if default_action and (default_action != 'replace' or can_replace):
                        return default_action
                    answer.clear()
                    update(phase='waiting for a choice', current=path,
                           conflict=dict(id=secrets.token_hex(8), path=path, alternative=alternative,
                                         canReplace=can_replace, folder=folder))
                    check_cancel(cancel)
                    if not answer.wait(900):
                        raise ValueError('Conflict timed out. No items were transferred.')
                    check_cancel(cancel)
                    action, apply_all = job.pop('_decision')
                    if apply_all:
                        default_action = action
                    update(phase='checking space')
                    return action

                def begin_removal():
                    with self.jobs_lock:
                        check_cancel(cancel)
                        job['canCancel'] = False
                def run():
                    try:
                        update(phase='checking space')
                        decisions = None
                        if undo_expected is None:
                            decisions = self.files.plan_batch(*args, decide, cancel)
                        result = self.files.transfer(*args, client=client, progress=update, cancel=cancel,
                                                     undo_expected=undo_expected, begin_removal=begin_removal,
                                                     decisions=decisions)
                        if any(item.get('signInRequired') for item in result):
                            with self.session_lock:
                                key = self._session_key()
                                if self.sessions.get(key, (None, None))[1] is client:
                                    self.sessions.pop(key, None)
                        update(results=result, phase='finished', finished=True, canCancel=False, _finished_at=time.monotonic())
                    except CopyCancelled as exc:
                        update(cancelled=True, results=getattr(exc,'results',[]), phase='cancelled', finished=True, canCancel=False, _finished_at=time.monotonic())
                    except (ValueError, OSError, FileStationError) as exc:
                        update(canCancel=False, error=str(exc), phase='failed', finished=True, _finished_at=time.monotonic())
                    except Exception:
                        update(canCancel=False, error='Transfer failed. Check the destination before retrying.', phase='failed', finished=True, _finished_at=time.monotonic())
                Thread(target=run, daemon=True).start()
                return self._json({'job': job_id})
            results = self.files.transfer(*args, client=client)
            if any(item.get("signInRequired") for item in results):
                with self.session_lock:
                    self.sessions.pop(self._session_key(), None)
            return self._json({"results": results})
        except FileStationError as exc:
            return self._json({'error': str(exc)}, status=403)
        except (ValueError, KeyError, TypeError, OSError):
            return self._json({'error': 'Invalid request or unavailable location.'}, status=400)

    def do_PUT(self): self._method_not_allowed()
    def do_PATCH(self): self._method_not_allowed()
    def do_DELETE(self): self._method_not_allowed()

    def _method_not_allowed(self):
        self.send_error(HTTPStatus.METHOD_NOT_ALLOWED, "Unsupported request method")

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path.startswith('/api/') and parsed.path != '/api/dsm/session' and not self._authorize():
            return
        if parsed.path == '/api/transfer/history':
            with self.jobs_lock:
                history = [{k:v for k,v in job.items() if not k.startswith('_')}
                           for job in reversed(self.jobs.values())
                           if job.get('_owner') == self.owner and job.get('finished')
                           and job['_finished_at'] >= time.monotonic() - 3600][:100]
            return self._json({'history':history})
        if parsed.path == "/api/transfer/status":
            job_id = parse_qs(parsed.query).get('job', [''])[0]
            with self.jobs_lock:
                job = self.jobs.get(job_id)
                result = {k: v for k, v in job.items() if not k.startswith('_')} if job and job['_owner'] == self.owner else None
            if result is None:
                return self._json({'error': 'Transfer status is unavailable'}, status=HTTPStatus.NOT_FOUND)
            return self._json(result)
        if parsed.path == "/api/dsm/session":
            return self._json({"enabled": bool(self.dsm_origin), "signedIn": self._dsm_client() is not None})
        if parsed.path == "/api/roots":
            roots = []
            for root in self.files.roots:
                try:
                    filesystem = str(root.path.stat().st_dev)
                except OSError:
                    filesystem = None
                mapping = self.files.shares.get(root.name)
                roots.append({'name': root.name, 'path': str(root.path), 'filesystem': filesystem,
                              'mediaShare': mapping[0] if mapping else None,
                              'mediaBase': mapping[1] if mapping else None})
            return self._json({'roots': roots})
        if parsed.path == "/api/list":
            query = parse_qs(parsed.query)
            try:
                root = query.get("root", [""])[0]
                path = query.get("path", [""])[0]
                listing = self.files.listing(root, path, self.client)
                try:
                    _, directory = self.files.resolve(root, path)
                    listing['free'] = shutil.disk_usage(directory).free
                except OSError:
                    listing['free'] = None
                return self._json(listing)
            except (FileNotFoundError, NotADirectoryError):
                return self.send_error(HTTPStatus.NOT_FOUND, "Folder was not found")
            except (FileStationError, PermissionError, OSError):
                return self.send_error(HTTPStatus.FORBIDDEN, "Folder is not available")
        if parsed.path in ("/", "/index.html"):
            self.path = "/index.html"
        return super().do_GET()

    def _json(self, body: dict, status=HTTPStatus.OK, cookie=None):
        payload = json.dumps(body).encode("utf-8")
        self.send_response(status)
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def translate_path(self, path: str) -> str:
        parsed = urlparse(path)
        clean = posixpath.normpath(unquote(parsed.path))
        candidate = (WEB_DIR / clean.lstrip("/")).resolve()
        try:
            candidate.relative_to(WEB_DIR.resolve())
        except ValueError:
            return str(WEB_DIR / "index.html")
        return str(candidate)


def load_roots(config: Path, cli_roots: list[str]) -> list[Root]:
    if cli_roots:
        inputs = cli_roots
    else:
        try:
            inputs = json.loads(config.read_text()).get("allowed_roots", [])
        except (OSError, json.JSONDecodeError):
            inputs = []
    roots = []
    for raw in inputs:
        path = Path(raw).expanduser().resolve()
        if path.is_dir() or (len(path.parts) >= 3 and path.parts[1].startswith("volumeUSB")):
            roots.append(Root(path.name or str(path), path))
    return roots


def main() -> int:
    parser = argparse.ArgumentParser(description="DuoStation")
    parser.add_argument("--config", type=Path, default=APP_DIR.parent / "config.json")
    parser.add_argument("--root", action="append", default=[], help="Approved directory (repeatable)")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8310)
    args = parser.parse_args()
    roots = load_roots(args.config, args.root)
    if not roots:
        print("Refusing to start: configure at least one existing allowed root.", file=sys.stderr)
        return 2
    shares = {}
    host = args.host
    if host != '127.0.0.1':
        parser.error("DuoStation must listen on loopback")
    if not args.root:
        config = json.loads(args.config.read_text())
        mappings = config.get("file_station_shares", {})
        if not mappings:
            parser.error("A package configuration requires File Station mappings")
        if mappings:
            origin = config.get("https_origin", "")
            parsed = urlparse(origin)
            if parsed.scheme != "https" or not parsed.hostname or origin != f"https://{parsed.netloc}" or parsed.username:
                parser.error("File Station requires an https_origin with no trailing slash")
            if len({root.name for root in roots}) != len(roots):
                parser.error("File Station requires unique location names")
            for root in roots:
                mapping = mappings.get(str(root.path))
                if mapping is None:
                    parser.error(f"Missing File Station mapping for {root.path}")
                if not isinstance(mapping, list) or len(mapping) != 2:
                    parser.error("Expected a File Station share and relative path")
                file_station_path(*mapping)
                shares[root.name] = mapping
            Handler.dsm_origin = origin
            ancestors = config.get('frame_ancestors', [])
            if not isinstance(ancestors, list):
                parser.error('frame_ancestors must be a list of origins')
            for ancestor in ancestors:
                if not isinstance(ancestor, str):
                    parser.error('Invalid frame ancestor')
                parsed_ancestor = urlparse(ancestor)
                if (parsed_ancestor.scheme not in ('http', 'https') or not parsed_ancestor.hostname
                        or parsed_ancestor.username or ancestor != f'{parsed_ancestor.scheme}://{parsed_ancestor.netloc}'):
                    parser.error('Invalid frame ancestor')
            Handler.frame_ancestors = tuple(ancestors)
            host = "127.0.0.1"
    Handler.files = FileManager(roots, shares)
    server = ThreadingHTTPServer((host, args.port), Handler)
    print(f"DuoStation listening on http://{host}:{args.port}")
    server.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
