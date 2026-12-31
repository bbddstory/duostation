"""Inspect isolated SPKs without replacing the developer's builds."""
import io
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest


class PackageTests(unittest.TestCase):
    def test_default_and_full_packages(self):
        project = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ('app', 'scripts', 'spk'):
                shutil.copytree(project / name, root / name)
            for args, suffix, restricted in [
                    ([], 'dsm-trial', True),
                    (['spk/dsm-full-config.json','dsm-trial'], 'dsm-full-roots', False)]:
                subprocess.run(['sh','scripts/build-spk.sh', *args], check=True, cwd=root,
                               stdout=subprocess.PIPE)
                archive, = (root/'dist').glob('*-' + suffix + '.spk')
                with tarfile.open(archive) as spk:
                    self.assertIn('conf/resource', spk.getnames())
                    version = next(line.split('"')[1] for line in spk.extractfile('INFO').read().decode().splitlines()
                                   if line.startswith('version='))
                    payload = spk.extractfile('package.tgz').read()
                with tarfile.open(fileobj=io.BytesIO(payload)) as package:
                    html = package.extractfile('app/web/index.html').read().decode()
                    self.assertIn(f'<summary>Release notes <span>{version}</span></summary>', html)
                    self.assertIn(f'<h4>{version}</h4>', html)
                    config = json.load(package.extractfile('config.json'))
                    self.assertTrue(config['https_origin'].startswith('https://'))
                    for path in config['allowed_roots']:
                        self.assertEqual(path.endswith('-Test'), restricted)
                        self.assertIn(path, config['file_station_shares'])
                    for name in ['app.js','session.js','themes.js','history.js','pane-tools.js','management.js','maintenance.js','diagnostics.js','preferences.js','comparison.js','layout.js','transfers.js','style.css','fonts.css']:
                        self.assertIn('app/web/' + name, package.getnames())
                    fonts = [name for name in package.getnames() if name.startswith('app/web/fonts/')]
                    self.assertTrue(any(name.endswith('.woff2') for name in fonts))
                    self.assertTrue(any(name.endswith('-OFL.txt') for name in fonts))
                    self.assertNotIn('app/session_relay.py', package.getnames())
                    self.assertNotIn('app/web/dsm-session-test.js', package.getnames())
