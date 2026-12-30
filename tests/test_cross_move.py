import sys
import tempfile
import unittest
from pathlib import Path
from threading import Event
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'app'))
from server import CopyCancelled, FileManager, Root

class CrossMoveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name).resolve()
        self.source, self.dest = root/'source', root/'dest'
        self.source.mkdir(); self.dest.mkdir()
        self.files = FileManager([Root('src', self.source), Root('dst', self.dest)])
        self.files._same_filesystem = Mock(return_value=False)
    def tearDown(self): self.temp.cleanup()
    def run_move(self, paths, **kwargs):
        return self.files.transfer('src', paths, 'dst', '', 'move', progress=lambda **_: None, **kwargs)

    def test_removes_all_only_after_entire_batch_verified(self):
        for n in ('one','two'): (self.source/n).write_text(n)
        original = self.files._verify_copy
        checks = []
        def verify(source, dest, **kwargs):
            checks.append(source.name)
            self.assertTrue((self.source/'one').exists())
            self.assertTrue((self.source/'two').exists())
            original(source, dest, **kwargs)
        with patch.object(self.files, '_verify_copy', side_effect=verify):
            results = self.run_move(['one','two'])
        self.assertEqual(checks, ['one','two'])
        self.assertTrue(all(item['ok'] and not item['sourceRetained'] for item in results))
        for n in ('one','two'):
            self.assertFalse((self.source/n).exists())
            self.assertEqual((self.dest/n).read_text(), n)

    def test_nested_folder_copied_and_verified_before_removal(self):
        (self.source/'folder'/'nested').mkdir(parents=True)
        (self.source/'folder'/'nested'/'one').write_text('content')
        result=self.run_move(['folder'])
        self.assertFalse(result[0]['sourceRetained'])
        self.assertFalse((self.source/'folder').exists())
        self.assertEqual((self.dest/'folder'/'nested'/'one').read_text(),'content')

    def test_metadata_does_not_block_user_files(self):
        (self.source/'folder'/'@eaDir').mkdir(parents=True)
        (self.source/'folder'/'normal').write_text('keep')
        result=self.run_move(['folder'])
        self.assertTrue(result[0]['ok'])
        self.assertEqual((self.dest/'folder'/'normal').read_text(),'keep')
        self.assertFalse((self.dest/'folder'/'@eaDir').exists())
        self.assertTrue((self.source/'folder'/'@eaDir').exists())

    def test_failure_in_batch_leaves_all_originals(self):
        for n in ('one','two'): (self.source/n).write_text(n)
        (self.dest/'two').write_text('existing')
        results=self.run_move(['one','two'])
        self.assertFalse(results[1]['ok'])
        self.assertTrue(results[0]['sourceRetained'])
        self.assertEqual((self.source/'one').read_text(),'one')
        self.assertEqual((self.source/'two').read_text(),'two')
        self.assertEqual((self.dest/'two').read_text(),'existing')

    def test_source_changes_during_copy_blocks_removal(self):
        (self.source/'one').write_text('one')
        copy = self.files._copy_exclusive
        def mutate(source, dest, warnings, progress, cancel=None):
            copy(source, dest, warnings, progress, cancel=cancel)
            source.write_text('new data')
        with patch.object(self.files, '_copy_exclusive', side_effect=mutate):
            result=self.run_move(['one'])
        self.assertFalse(result[0]['ok'])
        self.assertEqual((self.source/'one').read_text(),'new data')

    def test_destination_changes_during_verification_blocks_removal(self):
        (self.source/'one').write_text('one')
        verify=self.files._verify_copy
        def mutate(source, destination, cancel=None):
            verify(source, destination, cancel=cancel)
            destination.write_text('changed')
        with patch.object(self.files, '_verify_copy', side_effect=mutate):
            result=self.run_move(['one'])
        self.assertFalse(result[0]['ok'])
        self.assertEqual((self.source/'one').read_text(),'one')

    def test_cancel_before_removal_keeps_all_originals(self):
        for n in ('one','two'): (self.source/n).write_text(n)
        event=Event()
        def cancel_at_commit(): event.set(); raise CopyCancelled()
        with self.assertRaises(CopyCancelled) as caught:
            self.run_move(['one','two'],cancel=event,begin_removal=cancel_at_commit)
        self.assertEqual(len(caught.exception.results),2)
        self.assertTrue(all(item['sourceRetained'] for item in caught.exception.results))
        self.assertTrue((self.source/'one').exists() and (self.source/'two').exists())

    def test_deletion_error_is_reported_and_remaining_copy_preserved(self):
        (self.source/'one').write_text('one')
        with patch.object(self.files, '_remove_verified', side_effect=PermissionError('permission denied')):
            result=self.run_move(['one'])
        self.assertTrue(result[0]['sourceRetained'])
        self.assertIn('permission denied',result[0]['warnings'][0])
        self.assertEqual((self.source/'one').read_text(),'one')
        self.assertEqual((self.dest/'one').read_text(),'one')

    def test_new_file_after_final_snapshot_survives(self):
        folder = self.source/'folder'
        folder.mkdir()
        (folder/'original').write_text('original')
        remove = self.files._remove_verified
        def concurrent_save(*args):
            (folder/'new').write_text('not copied')
            return remove(*args)
        with patch.object(self.files, '_remove_verified', side_effect=concurrent_save):
            result = self.run_move(['folder'])[0]
        self.assertTrue(result['sourceRetained'])
        self.assertTrue(result['warnings'])
        self.assertEqual((folder/'new').read_text(), 'not copied')
        self.assertEqual((self.dest/'folder'/'original').read_text(), 'original')

    def test_replaced_file_at_cleanup_survives(self):
        path = self.source/'sample'
        path.write_text('old')
        remove = self.files._remove_verified
        def concurrent_save(*args):
            path.write_text('new contents')
            return remove(*args)
        with patch.object(self.files, '_remove_verified', side_effect=concurrent_save):
            result = self.run_move(['sample'])[0]
        self.assertTrue(result['sourceRetained'])
        self.assertEqual(path.read_text(), 'new contents')
