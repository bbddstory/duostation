import sys
import unittest
import io
import json
from urllib.parse import parse_qs
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from filestation import file_station_path, FileStationClient, FileStationError


class FileStationPathTests(unittest.TestCase):
    def test_usb_share_name_is_not_assumed_to_equal_mount_name(self):
        self.assertEqual(file_station_path('usbshare2', 'DuoStation-USB-Test', 'folder/file.txt'),
                         '/usbshare2/DuoStation-USB-Test/folder/file.txt')

    def test_internal_share_path(self):
        self.assertEqual(file_station_path('Dune', 'DuoStation-NAS-Test', 'file.txt'),
                         '/Dune/DuoStation-NAS-Test/file.txt')

    def test_rejects_escape_and_absolute_paths(self):
        for share, base, item in [('Dune', 'test', '../outside'), ('Dune', '/absolute', ''), ('../bad', 'test', '')]:
            with self.assertRaises(ValueError):
                file_station_path(share, base, item)


class FileStationClientTests(unittest.TestCase):
    def test_desktop_operations_and_nonrecursive_cleanup(self):
        calls = []
        def opener(request, timeout):
            fields = parse_qs(request.data.decode())
            calls.append(fields)
            self.assertEqual(request.get_header('X-syno-token'), 'token')
            self.assertEqual(fields['_sid'], ['session'])
            data = {'shares':[{'name':'Dune','additional':{'real_path':'/volume1/Dune'}}],
                    'files':[{'name':'a'}], 'total':1}
            return io.BytesIO(json.dumps({'success':True, 'data':data}).encode())
        client = FileStationClient('session', 'token', opener)
        self.assertEqual(client.shares(), {'Dune':'/volume1/Dune'})
        self.assertEqual(list(client.entries('/Dune')), [{'name':'a'}])
        client.mkdir('/Dune','test')
        client.rename('/Dune/test','new')
        client.delete('/Dune/new')
        self.assertEqual([c['method'][0] for c in calls],
                         ['list_share','list','create','rename','delete'])
        self.assertEqual(calls[-1]['recursive'], ['false'])
        self.assertEqual(calls[-1]['path'], ['"/Dune/new"'])

    def test_stop_accepts_empty_success(self):
        def opener(request, timeout):
            fields = parse_qs(request.data.decode())
            self.assertEqual(fields['method'], ['stop'])
            self.assertEqual(fields['taskid'], ['"task1"'])
            return io.BytesIO(b'{"success":true}')
        FileStationClient("session", "token", opener).stop("task1")

    def test_login_requests_a_token_without_credentials_in_url(self):
        calls = []
        def opener(request, timeout):
            calls.append(request)
            return io.BytesIO(b'{"success":true,"data":{"sid":"abc","synotoken":"xyz"}}')
        client = FileStationClient.login('user', 'private-password', '123456', opener=opener)
        fields = parse_qs(calls[0].data.decode())
        self.assertEqual(fields['session'], ['FileStation'])
        self.assertEqual(fields['enable_syno_token'], ['yes'])
        self.assertEqual(fields['otp_code'], ['123456'])
        self.assertNotIn('private-password', calls[0].full_url)
        self.assertEqual(client._sid, 'abc')

    def test_login_failure_does_not_expose_credentials(self):
        def opener(request, timeout):
            return io.BytesIO(b'{"success":false,"error":{"code":403}}')
        with self.assertRaises(FileStationError) as caught:
            FileStationClient.login('user', 'private-password', opener=opener)
        self.assertNotIn('private-password', str(caught.exception))

    def test_copy_is_posted_without_overwrite_or_source_removal(self):
        calls = []
        def opener(request, timeout):
            calls.append(request)
            return io.BytesIO(b'{"success":true,"data":{"taskid":"task1"}}')
        client = FileStationClient("secret-session", "secret-token", opener)
        self.assertEqual(client.start_copy('/Dune/test/file', '/usbshare2/test'), 'task1')
        req = calls[0]
        fields = parse_qs(req.data.decode())
        self.assertEqual(req.get_method(), 'POST')
        self.assertNotIn('secret-session', req.full_url)
        self.assertNotIn('secret-token', req.full_url)
        self.assertEqual(req.get_header('X-syno-token'), 'secret-token')
        self.assertNotIn('overwrite', fields)
        self.assertEqual(fields['accurate_progress'], ['true'])
        self.assertEqual(fields['remove_src'], ['false'])
        self.assertEqual(json.loads(fields['path'][0]), ['/Dune/test/file'])
        self.assertEqual(json.loads(fields['dest_folder_path'][0]), '/usbshare2/test')

    def test_status_does_not_treat_task_errors_as_success(self):
        def opener(request, timeout):
            return io.BytesIO(b'{"success":true,"data":{"finished":true,"errors":[{"code":1003}]}}')
        with self.assertRaises(FileStationError):
            FileStationClient('session', opener=opener).status('task')

    def test_dsm_error_and_network_error_do_not_repeat_a_copy(self):
        calls = []
        def opener(request, timeout):
            calls.append(request)
            return io.BytesIO(b'{"success":false,"error":{"code":1003}}')
        with self.assertRaisesRegex(FileStationError, '1003'):
            FileStationClient('session', opener=opener).start_copy('/a/file', '/b')
        self.assertEqual(len(calls), 1)

    def test_rejects_path_traversal_before_request(self):
        client = FileStationClient('session', opener=lambda *args, **kwargs: self.fail('sent request'))
        with self.assertRaises(ValueError):
            client.start_copy('/a/../file', '/b')


if __name__ == '__main__':
    unittest.main()
