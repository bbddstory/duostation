import tempfile
import unittest
from pathlib import Path
import sys
import os
import errno
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
from server import CopyCancelled, FileManager, Root
from threading import Event


class FileManagerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name) / "approved"
        self.base.mkdir()
        (self.base / "folder").mkdir()
        (self.base / "file.txt").write_text("safe")
        self.files = FileManager([Root("approved", self.base.resolve())])

    def tearDown(self): self.temp.cleanup()

    def test_lists_only_approved_directory(self):
        names = [entry["name"] for entry in self.files.listing("approved", "")["entries"]]
        self.assertEqual(names, ["folder", "file.txt"])

    def test_refuses_parent_traversal(self):
        with self.assertRaises(PermissionError): self.files.resolve("approved", "../")

    def test_cancel_local_copy_stops_batch(self):
        cancel = Event()
        data = b'x' * (2 * 1024 * 1024)
        (self.base / 'large').write_bytes(data)
        def progress(**values):
            if values.get('processed'):
                cancel.set()
        with self.assertRaises(CopyCancelled):
            self.files.transfer('approved', ['large','file.txt'], 'approved', 'folder', 'copy',
                                progress=progress, cancel=cancel)
        self.assertEqual((self.base / 'large').read_bytes(), data)
        self.assertFalse((self.base / 'folder' / 'file.txt').exists())
        self.assertLess((self.base / 'folder' / 'large').stat().st_size, len(data))

    def test_copy_reports_byte_progress(self):
        updates = []
        result = self.files.transfer('approved', ['file.txt'], 'approved', 'folder', 'copy',
                                     progress=lambda **update: updates.append(update))
        self.assertTrue(result[0]['ok'])
        self.assertTrue(any(update.get('total') == 4 for update in updates))
        self.assertTrue(any(update.get('processed') == 4 for update in updates))

    def test_refuses_unknown_root(self):
        with self.assertRaises(FileNotFoundError): self.files.resolve("wrong", "")

    def test_copy_and_collision_preserve_originals(self):
        result = self.files.transfer("approved", ["file.txt"], "approved", "folder", "copy")
        self.assertTrue(result[0]["ok"])
        self.assertEqual((self.base / "folder" / "file.txt").read_text(), "safe")
        (self.base / "file.txt").write_text("changed")
        result = self.files.transfer("approved", ["file.txt"], "approved", "folder", "copy")
        self.assertFalse(result[0]["ok"])
        self.assertEqual((self.base / "folder" / "file.txt").read_text(), "safe")

    def test_rejects_copy_into_self_and_traversal(self):
        result = self.files.transfer("approved", ["folder", "../outside"], "approved", "folder", "copy")
        self.assertTrue(all(not item["ok"] for item in result))

    def test_move_never_overwrites(self):
        (self.base / "folder" / "file.txt").write_text("existing")
        result = self.files.transfer("approved", ["file.txt"], "approved", "folder", "move")
        self.assertFalse(result[0]["ok"])
        self.assertEqual((self.base / "file.txt").read_text(), "safe")
        self.assertEqual((self.base / "folder" / "file.txt").read_text(), "existing")

    def test_drop_selects_operation_by_filesystem(self):
        plan = self.files.plan_drop('approved', ['file.txt'], 'approved', 'folder')
        self.assertEqual(plan[0]['operation'], 'move')
        with patch.object(self.files, '_same_filesystem', return_value=False):
            plan = self.files.plan_drop('approved', ['file.txt'], 'approved', 'folder')
        self.assertEqual(plan[0]['operation'], 'copy')
        plan = self.files.plan_drop('approved', ['file.txt'], 'approved', 'folder', invert=True)
        self.assertEqual(plan[0]['operation'], 'copy')
        with patch.object(self.files, '_same_filesystem', return_value=False):
            plan = self.files.plan_drop('approved', ['file.txt'], 'approved', 'folder', invert=True)
        self.assertEqual(plan[0]['operation'], 'move')

    def test_drop_on_self_or_current_folder_is_empty(self):
        self.assertEqual(self.files.plan_drop('approved', ['folder'], 'approved', 'folder'), [])
        self.assertEqual(self.files.plan_drop('approved', ['file.txt'], 'approved', ''), [])
        self.assertEqual(self.files.plan_drop('approved', ['file.txt'], 'approved', '', invert=True), [])

    def test_drop_between_roots_on_same_disk_moves(self):
        other = Path(self.temp.name) / 'other'
        other.mkdir()
        files = FileManager([Root('source', self.base.resolve()), Root('dest', other.resolve())])
        plan = files.plan_drop('source', ['file.txt'], 'dest', '')
        self.assertEqual(plan[0]['operation'], 'move')

    def test_unsupported_safe_move_preserves_source_and_explains_failure(self):
        libc = Mock()
        libc.renameat2.return_value = -1
        with patch('server.ctypes.CDLL', return_value=libc), patch('server.ctypes.get_errno', return_value=errno.EINVAL):
            result = self.files.transfer('approved', ['file.txt'], 'approved', 'folder', 'move')
        self.assertFalse(result[0]['ok'])
        self.assertIn('safe no-overwrite move', result[0]['error'])
        self.assertEqual((self.base / 'file.txt').read_text(), 'safe')
        self.assertFalse((self.base / 'folder' / 'file.txt').exists())

    def test_file_station_copy_within_same_root(self):
        files = FileManager([Root('approved', self.base.resolve())], {'approved': ['share', '']})
        client = Mock()
        def start(source, destination):
            self.assertEqual((source, destination), ('/share/file.txt', '/share/folder'))
            import shutil
            shutil.copy2(self.base / 'file.txt', self.base / 'folder' / 'file.txt')
            return 'task'
        client.start_copy.side_effect = start
        client.status.return_value = {'finished': True}
        result = files.transfer('approved', ['file.txt'], 'approved', 'folder', 'copy', client=client)
        self.assertTrue(result[0]['ok'])
        self.assertEqual(result[0]['warnings'], [])

    def test_file_station_move_within_same_root_and_collision(self):
        files = FileManager([Root('approved', self.base.resolve())], {'approved': ['share', '']})
        client = Mock()
        def start(source, destination):
            self.assertEqual((source, destination), ('/share/file.txt', '/share/folder'))
            (self.base / 'file.txt').rename(self.base / 'folder' / 'file.txt')
            return 'task'
        client.start_move.side_effect = start
        client.status.return_value = {'finished': True}
        result = files.transfer('approved', ['file.txt'], 'approved', 'folder', 'move', client=client)
        self.assertTrue(result[0]['ok'])
        self.assertFalse((self.base / 'file.txt').exists())
        self.assertEqual((self.base / 'folder' / 'file.txt').read_text(), 'safe')
        (self.base / 'file.txt').write_text('new source')
        result = files.transfer('approved', ['file.txt'], 'approved', 'folder', 'move', client=client)
        self.assertFalse(result[0]['ok'])
        self.assertEqual(client.start_move.call_count, 1)
        self.assertEqual((self.base / 'file.txt').read_text(), 'new source')
        self.assertEqual((self.base / 'folder' / 'file.txt').read_text(), 'safe')

    def test_cross_filesystem_move_uses_file_station_and_removes_verified_source(self):
        other = Path(self.temp.name) / 'other'
        other.mkdir()
        files = FileManager([Root('source', self.base.resolve()), Root('dest', other.resolve())],
                              {'source': ['source', ''], 'dest': ['dest', '']})
        client = Mock()
        def start(source, destination):
            import shutil
            shutil.copy2(self.base / 'file.txt', other / 'file.txt')
            return 'task'
        client.start_copy.side_effect = start
        client.status.return_value = {'finished': True}
        client.shares.return_value = {'source':str(self.base.resolve()),'dest':str(other.resolve())}
        client.delete.side_effect = lambda path, recursive: (self.base/'file.txt').unlink()
        with patch.object(files, '_same_filesystem', return_value=False):
            result = files.transfer('source', ['file.txt'], 'dest', '', 'move', client=client)
        self.assertTrue(result[0]['ok'])
        self.assertFalse(result[0]['sourceRetained'])
        self.assertFalse((self.base / 'file.txt').exists())
        self.assertEqual((other / 'file.txt').read_text(), 'safe')

    def test_verification_detects_changed_copy(self):
        destination = self.base / "folder" / "file.txt"
        destination.write_text("different")
        with self.assertRaises(ValueError):
            self.files._verify_copy(self.base / "file.txt", destination)
        self.assertEqual((self.base / "file.txt").read_text(), "safe")

    def test_copy_preserves_modification_time(self):
        source = self.base / "file.txt"
        os.utime(source, ns=(1600000000000000000, 1600000000000000000))
        result = self.files.transfer("approved", ["file.txt"], "approved", "folder", "copy")
        self.assertTrue(result[0]["ok"])
        self.assertEqual(result[0]["warnings"], [])
        self.assertEqual(source.stat().st_mtime_ns, (self.base / "folder" / "file.txt").stat().st_mtime_ns)

    def test_timestamp_failure_reports_warning_after_copy(self):
        with patch("server.os.utime", side_effect=PermissionError("timestamp denied")):
            result = self.files.transfer("approved", ["file.txt"], "approved", "folder", "copy")
        self.assertTrue(result[0]["ok"])
        self.assertIn("timestamp denied", result[0]["warnings"][0])
        self.assertEqual((self.base / "folder" / "file.txt").read_text(), "safe")

    def test_data_copy_failure_is_not_metadata_warning(self):
        with patch("server.shutil.copyfileobj", side_effect=OSError("disk full")):
            result = self.files.transfer("approved", ["file.txt"], "approved", "folder", "copy")
        self.assertFalse(result[0]["ok"])
        self.assertIn("disk full", result[0]["error"])
        self.assertEqual((self.base / "file.txt").read_text(), "safe")

    def test_verification_accepts_nested_copy(self):
        source = self.base / "folder"
        (source / "item.txt").write_text("example")
        destination = self.base / "copy"
        self.files._copy_exclusive(source, destination)
        self.files._verify_copy(source, destination)
        self.assertTrue((source / "item.txt").exists())

    def test_usb_test_folder_requires_its_mount(self):
        files = FileManager([Root("trial", Path("/volumeUSB2/usbshare/DuoStation-USB-Test"))])
        with patch("server.os.path.ismount", return_value=False) as mounted:
            with self.assertRaises(FileNotFoundError):
                files.resolve("trial", "")
        mounted.assert_called_once_with(Path("/volumeUSB2/usbshare"))

    def test_rename_rejects_invalid_names_and_roots(self):
        for name in ("", "..", "nested/file"):
            with self.assertRaises(ValueError):
                self.files.rename("approved", "file.txt", name)
        with self.assertRaises(ValueError):
            self.files.rename("approved", "", "new-name")
        self.assertEqual((self.base / "file.txt").read_text(), "safe")

    def test_rename_does_not_replace_existing_file(self):
        (self.base / "other.txt").write_text("existing")
        with self.assertRaises((OSError, ValueError)):
            self.files.rename("approved", "file.txt", "other.txt")
        self.assertEqual((self.base / "file.txt").read_text(), "safe")
        self.assertEqual((self.base / "other.txt").read_text(), "existing")

    def test_create_folder_never_overwrites(self):
        self.files.make_folder('approved', '', 'new')
        self.assertTrue((self.base / 'new').is_dir())
        with self.assertRaises(FileExistsError):
            self.files.make_folder('approved', '', 'new')
        with self.assertRaises(ValueError):
            self.files.make_folder('approved', '', '../outside')

    def test_delete_protects_root_recycle_and_linked_parent(self):
        (self.base / '#recycle').mkdir()
        (self.base / 'folder' / 'keep').touch()
        (self.base / 'alias').symlink_to(self.base / 'folder')
        results = self.files.delete_items('approved', ['.', '#recycle', 'alias/keep'])
        self.assertFalse(any(item['ok'] for item in results))
        self.assertTrue((self.base / 'folder' / 'keep').exists())

    def test_delete_selected_file_and_folder(self):
        (self.base / 'folder' / 'nested').mkdir()
        (self.base / 'folder' / 'nested' / 'item.txt').write_text('test')
        result = self.files.delete_items('approved', ['file.txt', 'folder', '../outside'])
        self.assertTrue(result[0]['ok'])
        self.assertTrue(result[1]['ok'])
        self.assertFalse(result[2]['ok'])
        self.assertFalse((self.base / 'folder').exists())

    def test_delete_folder_refuses_nested_backup_and_symlink(self):
        folder = self.base / 'folder'
        backup = folder / 'backup.hbk'
        backup.mkdir()
        (folder / 'ordinary.txt').write_text('keep')
        self.assertFalse(self.files.delete_items('approved', ['folder'])[0]['ok'])
        self.assertTrue((folder / 'ordinary.txt').exists())
        backup.rmdir()
        (folder / 'link').symlink_to(self.base / 'file.txt')
        self.assertFalse(self.files.delete_items('approved', ['folder'])[0]['ok'])
        self.assertTrue((self.base / 'file.txt').exists())

    def test_delete_refuses_backup_repository_and_symlink(self):
        backup = self.base / 'archive.hbk'
        backup.write_text('backup')
        link = self.base / 'link'
        link.symlink_to(backup)
        result = self.files.delete_items('approved', ['archive.hbk', 'link'])
        self.assertTrue(all(not item['ok'] for item in result))
        self.assertTrue(backup.exists())


if __name__ == "__main__": unittest.main()
