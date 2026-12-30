from email.message import Message
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock
from urllib.parse import parse_qs

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from server import FileManager, Root
from filestation import FileStationClient, FileStationError


class PreviewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.manager = FileManager([Root('A', self.root)])
        (self.root/'nested').mkdir()
        (self.root/'nested'/'a.txt').write_bytes(b'Hello')
        (self.root/'a.html').write_bytes(b'<b>text</b>')

    def test_preview_and_sizes(self):
        self.assertEqual(self.manager.preview('A','a.html',None), ('text/plain',b'<b>text</b>'))
        (self.root/'link.txt').symlink_to(self.root/'a.html')
        self.assertEqual(self.manager.directory_size('A',[''],None),16)
        self.assertEqual(self.manager.directory_size('A',['nested'],None),5)
        with self.assertRaises(PermissionError):
            self.manager.preview('A','link.txt',None)
        with self.assertRaises(PermissionError):
            self.manager.directory_size('A',['../'],None)

    def test_reject_oversize_binary_and_unsupported(self):
        with (self.root/'large.txt').open('wb') as stream:
            stream.truncate(1048577)
        for file in ['binary.txt','unsafe.svg','invalid.pdf']:
            (self.root/file).write_bytes(b'\0')
        for file in ['binary.txt','unsafe.svg','invalid.pdf','large.txt']:
            with self.assertRaises(ValueError):
                self.manager.preview('A',file,None)

    def test_permissions_do_not_fall_back_to_local_content(self):
        self.manager.shares = {'A':['Dune','Review']}
        client = Mock()
        client.download.side_effect = client.directory_size.side_effect = FileStationError('Denied')
        with self.assertRaises(FileStationError):
            self.manager.preview('A','nested/a.txt',client)
        with self.assertRaises(FileStationError):
            self.manager.directory_size('A',['nested'],client)
        client.download.assert_called_once_with('/Dune/Review/nested/a.txt',1048576)
        client.directory_size.assert_called_once_with(['/Dune/Review/nested'])

    def test_dsm_download_and_directory_size(self):
        def opener(req,timeout):
            fields = parse_qs(req.data.decode())
            method = fields['method'][0]
            self.assertEqual(req.get_header('X-syno-token'),'token')
            if method == 'download':
                self.assertEqual(fields['api'],['SYNO.FileStation.Download'])
                self.assertEqual(json.loads(fields['path'][0]),['/Dune/a.txt'])
                stream = io.BytesIO(b'Hello')
                stream.headers = Message()
                stream.headers['Content-Type'] = 'application/octet-stream'
                return stream
            self.assertEqual(fields['api'],['SYNO.FileStation.DirSize'])
            data = {'taskid':'mock'} if method == 'start' else {'finished':True,'total_size':10}
            return io.BytesIO(json.dumps({'success':True,'data':data}).encode())
        client = FileStationClient('sid','token',opener)
        self.assertEqual(client.download('/Dune/a.txt',10), b'Hello')
        self.assertEqual(client.directory_size(['/Dune']),10)
