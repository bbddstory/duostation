import sys
import tempfile
import unittest
import shutil
from pathlib import Path
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from server import FileManager, Root

class UndoMoveTests(unittest.TestCase):
    def test_move_undo_refuses_changed_item_or_occupied_destination(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            (root/'a').mkdir(); (root/'b').mkdir()
            (root/'a'/'sample').write_text('original')
            files=FileManager([Root('root',root)], {'root':['share','']})
            client=Mock()
            def move(source,destination):
                relative=source.removeprefix('/share/')
                target=destination.removeprefix('/share/')
                shutil.move(str(root/relative),str(root/target/Path(relative).name))
                return 'task'
            client.start_move.side_effect=move
            client.status.return_value={'finished':True}
            result=files.transfer('root',['a/sample'],'root','b','move',client=client)
            self.assertTrue(result[0]['ok'])
            identity=result[0]['undoIdentity']
            self.assertTrue(all(isinstance(value,str) for value in identity))
            expected={'b/sample':identity}
            (root/'a'/'sample').write_text('keep')
            result=files.transfer('root',['b/sample'],'root','a','move',client=client,undo_expected=expected)
            self.assertFalse(result[0]['ok'])
            self.assertEqual((root/'a'/'sample').read_text(),'keep')
            (root/'a'/'sample').unlink()
            (root/'b'/'sample').write_text('changed')
            result=files.transfer('root',['b/sample'],'root','a','move',client=client,undo_expected=expected)
            self.assertFalse(result[0]['ok'])
            self.assertEqual((root/'b'/'sample').read_text(),'changed')
            self.assertEqual(client.start_move.call_count,1)

    def test_successful_undo_and_cross_filesystem_refusal(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            (root/'a').mkdir(); (root/'b').mkdir()
            (root/'a'/'sample').write_text('original')
            files=FileManager([Root('root',root)], {'root':['share','']})
            client=Mock()
            def move(source,destination):
                relative=source.removeprefix('/share/')
                target=destination.removeprefix('/share/')
                shutil.move(str(root/relative),str(root/target/Path(relative).name))
                return 'task'
            client.start_move.side_effect=move
            client.status.return_value={'finished':True}
            result=files.transfer('root',['a/sample'],'root','b','move',client=client)
            expected={'b/sample':result[0]['undoIdentity']}
            files._same_filesystem=Mock(return_value=False)
            self.assertFalse(files.transfer('root',['b/sample'],'root','a','move',client=client,undo_expected=expected)[0]['ok'])
            files._same_filesystem=Mock(return_value=True)
            self.assertTrue(files.transfer('root',['b/sample'],'root','a','move',client=client,undo_expected=expected)[0]['ok'])
            self.assertEqual((root/'a'/'sample').read_text(),'original')

class UndoRenameTests(unittest.TestCase):
    def test_undo_rename_conflict_and_replacement(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            original, renamed = root/'before', root/'after'
            original.write_text('original')
            files = FileManager([Root('root', root)])
            expected = files.rename('root', 'before', 'after')
            self.assertEqual(len(expected), 6)
            original.write_text('new')
            with self.assertRaises(FileExistsError):
                files.rename('root', 'after', 'before', undo_expected=expected)
            self.assertEqual(original.read_text(), 'new')
            original.unlink()
            renamed.write_text('modified contents')
            with self.assertRaisesRegex(ValueError, 'changed'):
                files.rename('root', 'after', 'before', undo_expected=expected)
            self.assertEqual(renamed.read_text(), 'modified contents')
            self.assertFalse(original.exists())

    def test_undo_folder_rename_via_file_station(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            (root/'before').mkdir()
            files = FileManager([Root('root', root)], {'root':['share','']})
            client = Mock()
            client.rename.side_effect = lambda path, name: (root/Path(path).name).rename(root/name)
            expected = files.rename('root', 'before', 'after', client)
            self.assertEqual(len(expected), 6)
            files.rename('root', 'after', 'before', client, undo_expected=expected)
            self.assertTrue((root/'before').is_dir())
            self.assertFalse((root/'after').exists())
