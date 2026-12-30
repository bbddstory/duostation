import http.client
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
from threading import Thread
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
from server import Handler, FileManager, Root, ThreadingHTTPServer


class FileStationFlowTests(unittest.TestCase):
    def test_sign_in_and_copy_with_no_overwrite(self):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp).resolve()
            source, dest = base / "nas", base / "usb"
            source.mkdir()
            dest.mkdir()
            item = source / "sample.txt"
            item.write_text("test copy")
            os.utime(item, (1600000000, 1600000000))

            class TestHandler(Handler):
                dsm_origin = "https://nas.example:8430"
                files = FileManager([Root("nas", source), Root("usb", dest)],
                                      {"nas": ["Dune", ""], "usb": ["usbshare2", ""]})
                sessions = {}

                def log_message(self, *args):
                    pass

            client = Mock()
            client.shares.return_value = {'Dune':str(source), 'usbshare2':str(dest)}
            client.start_copy.side_effect = lambda *_: shutil.copy2(item, dest / item.name) and "task"
            client.status.return_value = {"finished": True}
            with ThreadingHTTPServer(("127.0.0.1", 0), TestHandler) as server:
                worker = Thread(target=server.serve_forever, daemon=True)
                worker.start()
                conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=5)

                def post(path, data, origin=TestHandler.dsm_origin, cookie=""):
                    conn.request("POST", path, json.dumps(data), {
                        "Content-Type": "application/json", "Origin": origin, "Cookie": cookie
                    })
                    response = conn.getresponse()
                    return response.status, response.getheader("Set-Cookie"), json.loads(response.read())

                transfer = {"sourceRoot": "nas", "targetRoot": "usb", "paths": [item.name],
                            "targetPath": "", "operation": "copy"}
                try:
                    status, _, result = post('/api/delete', {'root': 'nas', 'paths': [item.name]})
                    self.assertEqual(status, 401)
                    folder = source / 'remove'
                    folder.mkdir()
                    (folder / 'child').write_text('temporary')
                    (source / 'remove.txt').write_text('temporary')
                    deletion = {'root':'nas', 'paths':['remove', 'remove.txt'], 'confirmPermanent':True}
                    self.assertEqual(post('/api/delete', deletion, origin='https://other.example')[0], 403)
                    self.assertTrue(folder.exists())
                    self.assertEqual(post('/api/delete', deletion)[0], 401)
                    self.assertTrue(folder.exists())
                    self.assertEqual(post("/api/transfer", transfer)[0], 401)
                    with patch("server.FileStationClient.login", return_value=client) as login:
                        credentials = {"username": "trial", "password": "test"}
                        self.assertEqual(post("/api/dsm/login", credentials, origin="https://other.example")[0], 403)
                        login.assert_not_called()
                        status, cookie, data = post("/api/dsm/login", credentials)
                        self.assertEqual(status, 200)
                        self.assertTrue(data["ok"])
                        self.assertIn("Secure; HttpOnly; SameSite=Strict", cookie)
                    cookie_pair = cookie.split(";", 1)[0]
                    self.assertEqual(post('/api/delete', {'root':'nas','paths':[item.name]}, cookie=cookie_pair)[0], 400)
                    self.assertEqual(post('/api/delete', deletion, cookie=cookie_pair)[0], 200)
                    client.delete.assert_any_call('/Dune/remove', recursive=True)
                    client.delete.assert_any_call('/Dune/remove.txt', recursive=False)
                    self.assertEqual(post("/api/transfer", transfer, origin="https://other.example", cookie=cookie_pair)[0], 403)
                    self.assertEqual(post("/api/transfer", transfer, cookie=cookie_pair)[2]["results"],
                                     [{"path": item.name, "ok": True, "warnings": []}])
                    client.start_copy.assert_called_once_with("/Dune/sample.txt", "/usbshare2")
                    self.assertEqual((dest / item.name).stat().st_mtime_ns, item.stat().st_mtime_ns)
                    self.assertEqual((dest / item.name).read_bytes(), item.read_bytes())
                    self.assertFalse(post("/api/transfer", transfer, cookie=cookie_pair)[2]["results"][0]["ok"])
                    self.assertEqual(client.start_copy.call_count, 1)
                    self.assertTrue(post("/api/dsm/logout", {}, cookie=cookie_pair)[2]["ok"])
                    self.assertEqual(post("/api/transfer", transfer, cookie=cookie_pair)[0], 401)
                finally:
                    conn.close()
                    server.shutdown()
                    worker.join()
