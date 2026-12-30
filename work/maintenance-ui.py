from pathlib import Path
p=Path('app/web/index.html')
s=p.read_text().replace('      <span class="disk-free"></span>', '''      <span class="disk-free"></span>
      <button type="button" class="maintenance-button" aria-label="Maintenance" title="Maintenance" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h4l.7 2.5 1.8 1 2.5-.7 2 3.4-1.8 1.9v2L21 15l-2 3.4-2.5-.7-1.8 1L14 21h-4l-.7-2.3-1.8-1-2.5.7L3 15l1.8-1.9v-2L3 9.2l2-3.4 2.5.7 1.8-1z"/><circle cx="12" cy="12" r="3"/></svg></button>''')
s=s.replace('  <dialog id="quick-look"', '''  <dialog id="maintenance" aria-labelledby="maintenance-title">
    <div class="shortcuts-header">
      <h2 id="maintenance-title">Maintenance</h2>
      <button type="button" class="shortcuts-close" aria-label="Close maintenance"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    <div class="maintenance-body">
      <section>
        <h3>Preferences</h3>
        <p>Back up your theme, bookmarks, sidebar widths and both panes’ locations, expanded folders and views. The file includes folder paths.</p>
        <div class="maintenance-actions">
          <button id="export-settings">Export preferences</button>
          <button id="import-settings">Import preferences…</button>
          <input id="preferences-file" type="file" accept=".json,application/json" hidden>
        </div>
        <div id="import-review" hidden>
          <p></p>
          <div class="maintenance-actions"><button id="cancel-import">Cancel</button><button id="apply-settings">Replace and reload</button></div>
        </div>
        <output id="preferences-message" aria-live="polite"></output>
      </section>
      <section>
        <h3><label>Diagnostic log <input id="log-toggle" type="checkbox" role="switch"></label></h3>
        <p>Record request timings, status codes and operation outcomes in this window. No names, paths or credentials. Reloading clears the log and turns recording off.</p>
        <div class="maintenance-actions"><button id="download-log" disabled>Export log</button><button id="clear-log" disabled>Clear</button><span id="log-size">0 / 200 events</span></div>
      </section>
      <details id="release-notes">
        <summary>Release notes <span>0.3.0-47</span></summary>
        <h4>0.3.0-47</h4><p>Export and restore preferences, record optional diagnostics and review changes here.</p>
        <h4>0.3.0-46</h4><p>Create folders inline with Ctrl+Shift+N. Wrap selected files and folders with Ctrl+Cmd+N. Shift+D toggles bookmarks.</p>
        <h4>0.3.0-45</h4><p>Undo the last rename. Shift+Z hides or restores the entire sidebar.</p>
        <h4>0.3.0-44</h4><p>Focused rows keep the theme accent when selected.</p>
        <h4>0.3.0-43</h4><p>Bookmarks moved into both sidebars. Press Shift+X to show or hide them.</p>
        <h4>0.3.0-42</h4><p>Compare folders, bookmark locations, restore both panes and type to select a name.</p>
      </details>
    </div>
  </dialog>
  <dialog id="quick-look"''')
assert 'id="maintenance"' in s
p.write_text(s)
p=Path('app/web/session.js')
s="import {traceRequest, traceResult} from './diagnostics.js';\n"+p.read_text().replace("async function apiFetch(path, options = {}) {","""function apiFetch(path, options = {}) {
  return traceRequest(path, () => requestAPI(path, options));
}
async function requestAPI(path, options) {""").replace('  if (result.results?.some', '  traceResult(url, result);\n  if (result.results?.some')
p.write_text(s)
p=Path('app/web/transfers.js')
p.write_text("import {traceResult} from './diagnostics.js';\n"+p.read_text().replace('      forgetTransfer(job);',"""      traceResult('/api/transfer/status', status);
      forgetTransfer(job);"""))
p=Path('app/web/app.js')
p.write_text("import './maintenance.js';\n"+p.read_text())
p=Path('spk/INFO')
p.write_text(p.read_text().replace('0.3.0-46','0.3.0-47'))
p=Path('tests/test_package.py')
s=p.read_text().replace("'management.js','comparison.js'", "'management.js','maintenance.js','diagnostics.js','preferences.js','comparison.js'")
s=s.replace("                    payload = spk.extractfile", """                    version = next(line.split('"')[1] for line in spk.extractfile('INFO').read().decode().splitlines()
                                   if line.startswith('version='))
                    payload = spk.extractfile""").replace("                    config = json.load", """                    html = package.extractfile('app/web/index.html').read().decode()
                    self.assertIn(f'<summary>Release notes <span>{version}</span></summary>', html)
                    self.assertIn(f'<h4>{version}</h4>', html)
                    config = json.load""")
p.write_text(s)
