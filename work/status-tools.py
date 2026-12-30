from pathlib import Path
p=Path('app/web/index.html')
s=p.read_text()
gear=next(line for line in s.splitlines() if 'class="maintenance-button"' in line)
s=s.replace(gear,'''      <div class="status-actions">
        <button type="button" class="theme-button" data-shortcut-hint="T" aria-keyshortcuts="Shift+T" aria-label="Themes" title="Themes" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 2 2 0 0 0 1.5-3.3A2.2 2.2 0 0 1 15 14h2a4 4 0 0 0 4-4c0-4-4-7-9-7Z"/><g fill="currentColor" stroke="none"><circle cx="7" cy="12" r="1.35"/><circle cx="9.5" cy="8" r="1.35"/><circle cx="14" cy="7" r="1.35"/><circle cx="17" cy="10" r="1.35"/></g></svg></button>
        <button type="button" class="dotfiles-toggle" data-shortcut-hint="." aria-keyshortcuts="Shift+." aria-label="Show hidden and system items" title="Show hidden and system items" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button>
  '''+gear.replace('class="maintenance-button"', 'class="maintenance-button" data-shortcut-hint="," aria-keyshortcuts="Shift+,"')+'''
      </div>''')
s=s.replace('Choose theme</dt><dd><kbd>Shift</kbd><span>+</span><kbd>,','Choose theme</dt><dd><kbd>Shift</kbd><span>+</span><kbd>T').replace('      <section><h3>Search and dialogs</h3><dl>', '''      <section><h3>Search and dialogs</h3><dl>
        <div><dt>Maintenance</dt><dd><kbd>Shift</kbd><span>+</span><kbd>,</kbd></dd></div>''')
p.write_text(s)
p=Path('app/web/app.js')
s=p.read_text().replace("    if (event.code === 'Comma' || event.key === '<') toggleDialog = themesDialog;", """    if (event.code === 'KeyT' || event.key === 'T') toggleDialog = themesDialog;
    if (event.code === 'Comma' || event.key === '<') toggleDialog = document.querySelector('#maintenance');""")
a=s.index("  const dotfiles = document.createElement('button');")
b=s.index("  dotfiles.addEventListener",a)
s=s[:a]+"""  node.querySelector('.theme-button').onclick = () => {
    themesDialog.showModal();
    themesDialog.querySelector('input:checked').focus();
  };
  const dotfiles = node.querySelector('.dotfiles-toggle');
"""+s[b:]
s=s.replace("[dotfiles, '.'], ","")
p.write_text(s)
p=Path('app/web/style.css')
s=p.read_text().replace('.toolbar :is(.dotfiles-toggle, .single-pane-toggle)', '.toolbar .single-pane-toggle').replace('.active-pane .bookmark-add, .location-field', '.active-pane .bookmark-add, .active-pane .status-actions button, .location-field')
s=s.replace('.maintenance-button { display: grid;', '.status-actions button { display: grid;').replace('.maintenance-button:hover { background: var(--hover); }','''.status-actions { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.disk-free:not(:empty) + .status-actions { margin-left: 0; }
.status-actions button { width: 26px; height: 24px; }
.status-actions button:hover { background: var(--hover); color: var(--text); }
.status-actions .dotfiles-toggle[aria-pressed="true"] { background: var(--selected); color: #fff; }
.pane-status :focus { outline: none; }
.pane-status button:focus-visible { box-shadow: inset 0 -2px var(--accent); }
.show-shortcut-hints .active-pane .status-actions button[data-shortcut-hint]::after { top: -9px; }''')
p.write_text(s)
p=Path('README.md')
p.write_text(p.read_text().replace('**Shift+,** for themes.', '**Shift+T** for themes.').replace('Click the gear at the right end of either status bar.', 'Press **Shift+,** or click the gear at the right end of either status bar. The palette opens Themes and the eye toggles hidden items for that pane (**Shift+.**).'))
for f in ['shortcuts-dialog','shortcuts-height','themes','theme-arrows','shift-hints']:
 p=Path('tests/browser/'+f+'.cjs')
 s=p.read_text().replace('Shift+Comma','Shift+t').replace("['Shift+t','#themes-dialog'],", "['Shift+t','#themes-dialog'],['Shift+Comma','#maintenance'],").replace('count(),44','count(),45').replace('hints.count(),10','hints.count(),9')
 p.write_text(s)
