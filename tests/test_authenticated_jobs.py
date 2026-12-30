import http.client
import json
from pathlib import Path
import shutil
import sys
import tempfile
import time
from threading import Event, Thread
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app"))
from server import FileManager, Handler, Root, ThreadingHTTPServer, load_roots
from filestation import FileStationError


class DesktopTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.src = Path(tmp.name).resolve() / 'src'
        self.dst = self.src.parent / 'dst'
        self.src.mkdir()
        self.dst.mkdir()
        self.files = FileManager([Root('src', self.src), Root('dst', self.dst)],
                                 {'src': ['A', ''], 'dst': ['B', '']})
        self.client = Mock()
        self.client.shares.return_value = {'A':str(self.src), 'B':str(self.dst)}
        self.client.status.return_value = {'finished': True}

        class Desktop(Handler):
            files = self.files
            dsm_origin = 'https://nas.example:5001'
            jobs = {}
            def log_message(self, *args):
                pass

        self.handler = Desktop
        self.http = ThreadingHTTPServer(('127.0.0.1', 0), Desktop)
        Thread(target=self.http.serve_forever, args=(0.01,), daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)
        desktop = patch('server.FileStationClient.desktop', return_value=self.client)
        self.desktop = desktop.start()
        self.addCleanup(desktop.stop)

    def request(self, path, data=None, sid='first'):
        conn = http.client.HTTPConnection('127.0.0.1', self.http.server_port, timeout=4)
        headers = {'Origin':self.handler.dsm_origin, 'Content-Type':'application/json'}
        if sid:
            headers.update({'Cookie':'id=' + sid, 'X-SYNO-TOKEN':'test-token'})
        try:
            conn.request('GET' if data is None else 'POST', '/api/' + path,
                         None if data is None else json.dumps(data), headers)
            response = conn.getresponse()
            return response.status, json.loads(response.read())
        finally:
            conn.close()

    def test_conflict_and_history_belong_to_job_owner(self):
        def wait(job, field):
            for _ in range(100):
                status = self.request('transfer/status?job='+job)[1]
                if status.get(field):
                    return status
                time.sleep(.02)
            self.fail(str(status))
        for name in ('one','two'):
            for root in (self.src,self.dst):
                (root/name).write_text('test')
        for cancel in (True,False):
            _, data = self.request('transfer/start',dict(sourceRoot='src',paths=['one','two'],
                                                     targetRoot='dst',targetPath='',operation='move'))
            job = data['job']
            choice = wait(job,'conflict')['conflict']
            body = dict(job=job,id=choice['id'],action='skip',applyAll=True)
            self.assertEqual(self.request('transfer/resolve',body,sid='other')[0],409)
            if cancel:
                self.assertEqual(self.request('transfer/cancel',{'job':job})[0],200)
                self.assertTrue(wait(job,'finished')['cancelled'])
            else:
                self.assertEqual(self.request('transfer/resolve',body)[0],200)
                self.assertEqual(self.request('transfer/resolve',body)[0],409)
                self.assertEqual([r['skipped'] for r in wait(job,'finished')['results']],[True,True])
        history = self.request('transfer/history')[1]['history']
        self.assertEqual(len(history),2)
        self.assertTrue(history[1]['cancelled'])
        self.assertFalse(any(k.startswith('_') for item in history for k in item))
        self.assertEqual(self.request('transfer/history',sid='other')[1]['history'],[])
        self.client.start_move.assert_not_called()
        self.client.delete.assert_not_called()

    def test_permissions(self):
        self.assertEqual(self.request('roots', sid=None)[0], 401)
        self.client.shares.return_value = {'A':str(self.src), 'B':'/volumeUSB99/usbshare'}
        self.assertEqual([item['name'] for item in self.request('roots')[1]['roots']], ['src'])
        self.desktop.assert_called_with('first', 'test-token')
        self.client.mkdir.side_effect = FileStationError('Denied',105)
        for root in ('dst','src'):
            status, body = self.request('mkdir', {'root':root, 'path':'', 'name':'child'})
            self.assertFalse(body.get('ok'))
        self.client.mkdir.assert_called_once_with('/A', 'child')
        self.assertFalse(any(self.src.iterdir()) or any(self.dst.iterdir()))

    def test_background_job_is_session_scoped_and_history_does_not_block(self):
        self.handler.jobs.update({str(i):{'finished':True, '_finished_at':time.monotonic()}
                                  for i in range(101)})
        item = self.src / 'example'
        item.write_text('test')
        ready = Event()
        def copy(*args):
            ready.wait(3)
            shutil.copy2(item, self.dst / item.name)
            return 'task'
        self.client.start_copy.side_effect = copy
        _, body = self.request('transfer/start', {'sourceRoot':'src','paths':['example'],
                             'targetRoot':'dst','targetPath':'','operation':'copy'})
        job = body['job']
        path = 'transfer/status?job=' + job
        try:
            self.assertEqual(self.request(path, sid='other')[0],404)
            self.assertEqual(self.request('transfer/cancel',{'job':job},sid='other')[0],409)
        finally:
            ready.set()
        for _ in range(100):
            if self.handler.jobs[job]['finished']:
                break
            time.sleep(.02)
        result = self.request(path)[1]
        self.assertTrue(result['results'][0]['ok'],result)
        self.assertFalse(any(k.startswith('_') for k in result))
        self.client.start_copy.assert_called_once()

    def test_session_or_drive_lost_after_copy_preserves_original(self):
        for index, failure in enumerate(('expired', 'remapped')):
            with self.subTest(failure=failure):
                item = self.src / str(index)
                item.write_text('preserve this')
                self.client.start_copy.side_effect = lambda *args: shutil.copy2(item, self.dst / item.name) and 'task'
                if failure == 'expired':
                    self.client.shares.side_effect = FileStationError('Session expired', 119)
                else:
                    self.client.shares.side_effect = None
                    self.client.shares.return_value = {'A':str(self.src),'B':'/volumeUSB99/usbshare'}
                with patch.object(self.files, '_same_filesystem', return_value=False):
                    result = self.files.transfer('src',[item.name],'dst','','move',client=self.client)
                self.assertTrue(result[0]['sourceRetained'])
                self.assertEqual(item.read_text(), (self.dst/item.name).read_text())
                self.client.delete.assert_not_called()

    def test_unavailable_service_does_not_request_sign_in(self):
        self.client.shares.side_effect = FileStationError('Offline')
        code, result = self.request('roots')
        self.assertEqual(code,503)
        self.assertNotIn('signInRequired',result)
        self.client.shares.side_effect = FileStationError('Expired',119)
        code, result = self.request('roots')
        self.assertEqual(code,401)
        self.assertTrue(result['signInRequired'])

    def test_incomplete_folder_rejected(self):
        folder = self.src / 'example'
        folder.mkdir()
        (folder / 'child').write_text('contents')
        self.client.start_copy.side_effect = lambda *args: (self.dst / 'example').mkdir() or 'task'
        result = self.files.transfer('src',['example'],'dst','','copy',client=self.client)
        self.assertFalse(result[0]['ok'])
        self.assertIn('incomplete',result[0]['error'])
        self.client.delete.assert_not_called()

    def test_sync_creates_parents_and_missing_usb_can_return(self):
        manager = FileManager([Root('dst',self.dst)])
        manager.ensure_folder('dst','first/second',None)
        self.assertTrue((self.dst/'first/second').is_dir())
        usb = '/volumeUSB999/usbshare'
        self.assertEqual(load_roots(None,[usb])[0].path,Path(usb))
