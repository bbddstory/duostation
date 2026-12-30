import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from server import FileManager, Root, CopyCancelled, rename_exclusive


class ReliabilityTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.src = self.base / 'a'
        self.dst = self.base / 'b'
        self.src.mkdir()
        self.dst.mkdir()
        self.files = FileManager([Root('a',self.src),Root('b',self.dst)])
        self.cancel = Event()
        self.args = ['a',['x.txt'],'b','','copy']
        (self.src/'x.txt').write_text('incoming')
        (self.dst/'x.txt').write_text('previous')

    def plan(self, action):
        return self.files.plan_batch(*self.args, lambda *_:action, self.cancel)

    def execute(self, plan, **kwargs):
        return self.files.transfer(*self.args, decisions=plan, cancel=self.cancel, **kwargs)

    def test_rename_and_skip(self):
        (self.dst/'x (2).txt').write_text('another')
        result, = self.execute(self.plan('rename'))
        self.assertEqual(result['destination'],'x (3).txt')
        self.assertEqual((self.dst/'x (3).txt').read_text(),'incoming')
        self.args[4] = 'move'
        result, = self.execute(self.plan('skip'))
        self.assertTrue(result['skipped'])
        self.assertTrue((self.src/'x.txt').exists())
        self.assertEqual((self.dst/'x.txt').read_text(),'previous')

    def test_replace_folder_and_move(self):
        self.args[1] = ['folder']
        self.args[4] = 'move'
        for root, name in ((self.src,'new'), (self.dst,'old')):
            (root/'folder').mkdir()
            (root/'folder'/name).write_text(name)
        result, = self.execute(self.plan('replace'))
        self.assertTrue(result['ok'],result)
        self.assertFalse(result['sourceRetained'])
        self.assertEqual([p.name for p in (self.dst/'folder').iterdir()],['new'])
        self.assertFalse((self.src/'folder').exists())
        self.assertEqual(len(list(self.dst.iterdir())),2)

    def test_no_replace_if_destination_changed(self):
        plan = self.plan('replace')
        (self.dst/'x.txt').write_text('changed since prompt')
        result, = self.execute(plan)
        self.assertFalse(result['ok'])
        self.assertEqual((self.dst/'x.txt').read_text(),'changed since prompt')

    def test_cancellation_during_verification_preserves_both(self):
        with patch.object(self.files, '_verify_copy', side_effect=CopyCancelled()):
            with self.assertRaises(CopyCancelled):
                self.execute(self.plan('replace'))
        self.assertEqual((self.dst/'x.txt').read_text(),'previous')
        self.assertEqual((self.src/'x.txt').read_text(),'incoming')

    def test_restore_after_publication_error(self):
        def fail_once(src, dst):
            if src.parent.name.startswith('DuoStation-incoming-'):
                raise OSError('simulated failure')
            rename_exclusive(src,dst)
        with patch('server.rename_exclusive', side_effect=fail_once):
            result, = self.execute(self.plan('replace'))
        self.assertFalse(result['ok'])
        self.assertEqual((self.dst/'x.txt').read_text(),'previous')

    def test_preflight_counts_nested_batch_excludes_skips_and_same_disk_move(self):
        (self.src/'folder').mkdir()
        (self.src/'folder'/'nested').write_bytes(b'x'*10)
        self.args[1].append('folder')
        with patch('server.shutil.disk_usage',return_value=Mock(free=10)):
            with self.assertRaisesRegex(ValueError,'Not enough space'):
                self.plan('replace')
            self.plan('skip')
        self.assertFalse((self.dst/'folder').exists())
        self.args[4]='move'
        with patch('server.shutil.disk_usage',return_value=Mock(free=0)):
            self.plan('skip')
            with patch.object(self.files,'_same_filesystem',return_value=False):
                with self.assertRaisesRegex(ValueError,'Not enough space'):
                    self.plan('skip')

    def test_dsm_publication_uses_session_and_nonrecursive_cleanup(self):
        self.files.shares = {'a':['a',''],'b':['b','']}
        client = Mock()
        client.shares.return_value = {'a':str(self.src),'b':str(self.dst)}
        client.status.return_value = {'finished':True}
        def local(path):
            return self.base/path.lstrip('/')
        def copy(source, target):
            shutil.copy2(local(source),local(target))
            return 'copy'
        def move(source, target):
            shutil.move(str(local(source)),str(local(target)))
            return 'move'
        def delete(path,recursive):
            self.assertFalse(recursive)
            file = local(path)
            file.rmdir() if file.is_dir() else file.unlink()
        client.start_copy.side_effect = copy
        client.start_move.side_effect = move
        client.mkdir.side_effect = lambda path,name: (local(path)/name).mkdir()
        client.rename.side_effect = lambda path,name: local(path).rename(local(path).with_name(name))
        client.delete.side_effect = delete
        result, = self.execute(self.plan('replace'),client=client)
        self.assertTrue(result['ok'],result)
        self.assertEqual((self.dst/'x.txt').read_text(),'incoming')
        self.assertEqual(len(list(self.dst.iterdir())),1)
        client.start_copy.assert_called_once()
        client.start_move.assert_called_once()
