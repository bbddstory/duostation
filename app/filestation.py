"""Path translation for the DSM File Station API.

Mappings are explicit: DSM share names are not necessarily filesystem mount
names (for example, usbshare2 can be mounted at /volumeUSB2/usbshare).
"""
from pathlib import PurePosixPath
import json
import time
import urllib.parse
import urllib.request


def file_station_path(share, root_relative, item_relative=""):
    """Build a share-relative File Station path without accepting traversal."""
    if not isinstance(share, str) or not share or share in (".", "..") or "/" in share or "\x00" in share:
        raise ValueError("Invalid File Station share")
    parts = [share]
    for value in (root_relative, item_relative):
        if not isinstance(value, str) or "\x00" in value or value.startswith("/"):
            raise ValueError("Invalid relative path")
        path = PurePosixPath(value)
        if ".." in path.parts:
            raise ValueError("Path traversal is not allowed")
        parts.extend(path.parts)
    return "/" + "/".join(parts)


class FileStationError(Exception):
    """A DSM API error, without credentials or session information."""

    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_dsm_open = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open


class FileStationClient:
    """Small client for a caller-managed, authenticated File Station session.

    Requests use POST to avoid placing session credentials in URLs. The caller
    must keep the session ID and token private, and explicitly handle login and
    task polling. No copy is retried automatically.
    """

    def __init__(self, sid, token=None, opener=None):
        if not isinstance(sid, str) or not sid:
            raise ValueError("A DSM session is required")
        self._sid = sid
        self._token = token
        self._opener = opener or _dsm_open

    @classmethod
    def login(cls, username, password, otp_code="", opener=None):
        """Open a File Station session without persisting credentials.

        The DSM connection is restricted to the same NAS via loopback. The
        caller must protect the browser-to-app connection separately.
        """
        if not isinstance(username, str) or not username or not isinstance(password, str) or not password:
            raise ValueError("Enter a DSM username and password")
        values = {"api": "SYNO.API.Auth", "version": "6", "method": "login",
                  "account": username, "passwd": password, "session": "FileStation",
                  "format": "sid", "enable_syno_token": "yes"}
        if otp_code:
            values["otp_code"] = otp_code
        request = urllib.request.Request("http://127.0.0.1:5000/webapi/entry.cgi",
                                         data=urllib.parse.urlencode(values).encode(), method="POST")
        send = opener or _dsm_open
        try:
            with send(request, timeout=30) as response:
                payload = json.loads(response.read(1024 * 1024 + 1))
        except (OSError, ValueError) as exc:
            raise FileStationError("Could not reach DSM to sign in") from exc
        if not isinstance(payload, dict) or payload.get("success") is not True:
            error = payload.get("error", {}) if isinstance(payload, dict) else {}
            code = error.get("code", "unknown") if isinstance(error, dict) else "unknown"
            raise FileStationError("DSM sign-in failed (error {})".format(code))
        data = payload.get("data")
        if not isinstance(data, dict) or not isinstance(data.get("sid"), str) or not data["sid"]:
            raise FileStationError("DSM did not return a valid session")
        return cls(data["sid"], data.get("synotoken"), opener=opener)

    @classmethod
    def desktop(cls, session_id, token):
        if not session_id or not token:
            raise FileStationError('Sign in to DSM again', 119)
        return cls(session_id, token)

    def _post(self, method, params, api, version):
        values = {"api": "SYNO.FileStation." + api, "version": str(version),
                  "method": method, "_sid": self._sid}
        values.update(params)
        headers = {"X-SYNO-TOKEN": self._token} if self._token else {}
        request = urllib.request.Request(
            "http://127.0.0.1:5000/webapi/entry.cgi",
            data=urllib.parse.urlencode(values).encode("utf-8"), headers=headers, method="POST")
        return self._opener(request, timeout=30)

    def download(self, path, limit):
        try:
            with self._post('download', {'path': json.dumps([path]), 'mode': '"download"'},
                            'Download', 2) as response:
                if response.headers.get_content_type() != 'application/octet-stream':
                    raise FileStationError('File Station did not return a file.')
                return response.read(limit + 1)
        except OSError as exc:
            raise FileStationError('Could not load this preview.') from exc

    def directory_size(self, paths):
        task = self._request('start', {'path':json.dumps(paths)}, 'DirSize', 2).get('taskid')
        if not isinstance(task, str) or not task:
            raise FileStationError('Could not start folder size calculation.')
        params = {'taskid':json.dumps(task)}
        deadline = time.monotonic() + 60
        try:
            while time.monotonic() < deadline:
                status = self._request('status', params, 'DirSize', 2)
                if status.get('finished') is True:
                    size = status.get('total_size')
                    if type(size) is not int or size < 0:
                        raise FileStationError('Folder size unavailable.')
                    return size
                time.sleep(.8)
            raise FileStationError('Folder size calculation timed out.')
        except FileStationError:
            try:
                self._request('stop', params, 'DirSize', 2)
            except FileStationError:
                pass
            raise

    def _request(self, method, params, api='CopyMove', version=3):
        try:
            with self._post(method, params, api, version) as response:
                payload = json.loads(response.read(1024 * 1024 + 1))
        except (OSError, ValueError) as exc:
            raise FileStationError("Could not read the DSM response. Check the destination before retrying.") from exc
        if not isinstance(payload, dict) or payload.get("success") is not True:
            error = payload.get("error", {}) if isinstance(payload, dict) else {}
            code = error.get("code", "unknown") if isinstance(error, dict) else "unknown"
            raise FileStationError("DSM File Station reported error {}".format(code), code)
        data = payload.get("data")
        if method in ("stop", "delete") and data is None:
            return {}
        if not isinstance(data, dict):
            raise FileStationError("DSM returned an unexpected response")
        if data.get("error") or data.get("errors"):
            raise FileStationError("File Station reported an error during the " + method)
        return data

    def shares(self):
        data = self._request('list_share', {'limit': '0', 'additional': '["real_path"]'}, 'List', 2)
        locations = {}
        for share in data.get('shares', []):
            real = share.get('additional', {}).get('real_path')
            if isinstance(real, str) and real.startswith('/'):
                locations[share['name']] = real
        return locations

    def entries(self, folder):
        offset = 0
        while True:
            page = self._request('list', {'folder_path': json.dumps(folder),
                'additional': '["size","time"]', 'offset': offset, 'limit': 256}, 'List', 2)
            items = page.get('files')
            if not isinstance(items, list):
                raise FileStationError('Unexpected directory listing')
            yield from items
            offset += len(items)
            if not items or offset >= page.get('total', offset):
                return

    def mkdir(self, folder, name):
        self._request('create', {'folder_path': json.dumps([folder]),
            'name': json.dumps([name]), 'force_parent': 'false'}, 'CreateFolder', 2)

    def rename(self, path, name):
        self._request('rename', {'path': json.dumps([path]), 'name': json.dumps([name])}, 'Rename', 2)

    def delete(self, path, *, recursive=False):
        self._request('delete', {'path': json.dumps(path),
            'recursive': 'true' if recursive else 'false'}, 'Delete', 1)

    def start_copy(self, source, destination, move=False):
        for value in (source, destination):
            if not isinstance(value, str) or not value.startswith("/") or "\x00" in value or ".." in PurePosixPath(value).parts:
                raise ValueError("Invalid File Station path")
        data = self._request("start", {"path": json.dumps([source]), "accurate_progress": "true",
                                     "dest_folder_path": json.dumps(destination),
                                     "remove_src": "true" if move else "false"})
        task = data.get("taskid")
        if not isinstance(task, str) or not task:
            raise FileStationError("DSM did not return a copy task ID; check the destination")
        return task

    def start_move(self, source, destination):
        return self.start_copy(source, destination, move=True)

    def stop(self, task):
        self._request("stop", {"taskid": json.dumps(task)})

    def status(self, task):
        if not isinstance(task, str) or not task:
            raise ValueError("Invalid task ID")
        data = self._request("status", {"taskid": json.dumps(task)})
        if not isinstance(data.get("finished"), bool):
            raise FileStationError("DSM returned an unexpected task status")
        return data
