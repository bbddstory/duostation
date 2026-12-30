import sys
import tempfile
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from server import CopyCancelled, FileManager, Root

class MoveCancellationTests(unittest.TestCase):
    def test_cancel_dsm_move_and_cross_disk_copy(self):
        for same_disk in (True, False):
            with self.subTest(same_disk=same_disk), tempfile.TemporaryDirectory() as temp:
                root = Path(temp).resolve()
                (root/'a').mkdir(); (root/'b').mkdir()
                (root/'a'/'one').write_text('original')
                (root/'a'/'two').write_text('not started')
                files = FileManager([Root('root', root)], {'root':['share','']})
                files._same_filesystem = Mock(return_value=same_disk)
                event = Event()
                client = Mock()
                client.start_copy.return_value = client.start_move.return_value = 'task'
                def status(_):
                    event.set()
                    return {'finished':False}
                client.status.side_effect = status
                with self.assertRaises(CopyCancelled) as caught:
                    files.transfer('root', ['a/one','a/two'], 'root', 'b', 'move',
                                   client=client, progress=lambda **_: None, cancel=event)
                self.assertEqual(caught.exception.results, [])
                client.stop.assert_called_once_with('task')
                self.assertEqual(client.start_move.call_count, int(same_disk))
                self.assertEqual(client.start_copy.call_count, int(not same_disk))
                self.assertEqual((root/'a'/'one').read_text(), 'original')
                self.assertEqual((root/'a'/'two').read_text(), 'not started')

    def test_cancel_cross_disk_verification_keeps_original(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            (root/'a').mkdir(); (root/'b').mkdir()
            (root/'a'/'one').write_bytes(b'x' * 1024)
            files = FileManager([Root('root',root)])
            files._same_filesystem = Mock(return_value=False)
            event = Event()
            def progress(**values):
                if values.get('phase') == 'verifying': event.set()
            with self.assertRaises(CopyCancelled):
                files.transfer('root',['a/one'],'root','b','move',progress=progress,cancel=event)
            self.assertEqual((root/'a'/'one').read_bytes(), b'x' * 1024)
            self.assertTrue((root/'b'/'one').exists())

    def test_cancel_between_items_preserves_completed_results(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            (root/'a').mkdir(); (root/'b').mkdir()
            for name in ('one','two'): (root/'a'/name).write_text(name)
            files = FileManager([Root('root',root)], {'root':['share','']})
            files._same_filesystem = Mock(return_value=True)
            event = Event()
            client = Mock()
            def move(source,dest):
                path = root/'a'/'one'
                path.rename(root/'b'/'one')
                return 'task'
            client.start_move.side_effect = move
            client.status.return_value = {'finished':True}
            def progress(**values):
                if values.get('item') == 2: event.set()
            with self.assertRaises(CopyCancelled) as caught:
                files.transfer('root',['a/one','a/two'],'root','b','move',client=client,progress=progress,cancel=event)
            self.assertEqual([item['path'] for item in caught.exception.results], ['a/one'])
            self.assertTrue((root/'b'/'one').exists())
            self.assertTrue((root/'a'/'two').exists())
