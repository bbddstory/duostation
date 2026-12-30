from pathlib import Path
p=Path('app/web/app.js')
s=p.read_text()
s=s[:s.index("const folderDialog =")]+s[s.index("const deleteDialog ="):]
a=s.index('      folderTarget =')
b=s.index('      return;',a)
s=s[:a]+"""      closeMenu();
      beginNewFolder(pane, root, folder);
"""+s[b:]
a=s.index('  const previous = [...host.childNodes]')
b=s.index('  let finished = false',a)
s=s[:a]+"""  const previous = [...host.childNodes];
  const {input, observer} = nameEditor(host, name, 'Rename', isFolder);
"""+s[b:]
i=s.index('function beginRename(')
s=s[:i]+r"""function nameEditor(host, name, label, isFolder) {
  const input = document.createElement('textarea');
  input.className = 'rename-input';
  input.rows = 1;
  input.value = name;
  input.setAttribute('aria-label', label);
  host.replaceChildren(input);
  const resize = () => {
    input.style.height = 'auto';
    input.style.height = (input.scrollHeight + input.offsetHeight - input.clientHeight) + 'px';
  };
  const observer = new ResizeObserver(() => { if (input.isConnected) resize(); });
  observer.observe(host);
  input.addEventListener('input', resize);
  resize();
  input.focus();
  const dot = isFolder ? -1 : name.lastIndexOf('.');
  input.setSelectionRange(0, dot > 0 ? dot : name.length);
  return {input, observer};
}

function beginNewFolder(pane, root, path) {
  if (!pane.ready || pane.creating || pane.root !== root || pane.path !== path) return;
  const scroll = pane.body.closest('.file-scroll');
  const previous = pane.body.querySelector('.entry.selected');
  const position = [scroll.scrollLeft, scroll.scrollTop];
  const names = new Set(pane.topEntries.map(item => item.name.toLowerCase()));
  let suggestion = 'New Folder';
  for (let n = 2; names.has(suggestion.toLowerCase()); n++) suggestion = 'New Folder ' + n;

  // Append outside the indexed entries so the draft cannot be copied or deleted.
  const row = pane.body.insertRow();
  row.className = 'new-folder-row';
  const cell = row.insertCell();
  row.insertCell().textContent = '—';
  const {input, observer} = nameEditor(cell, suggestion, 'Folder name', true);
  input.scrollIntoView({block:'nearest', inline:'nearest'});
  const oldMessage = pane.message.textContent;
  let feedback;
  function finish() {
    observer.disconnect();
    row.remove();
    if (feedback && pane.message.textContent === feedback) pane.message.textContent = oldMessage;
  }
  input.addEventListener('blur', () => {
    if (!pane.creating) finish();
  });
  row.addEventListener('click', event => event.stopPropagation());
  row.addEventListener('contextmenu', event => event.stopPropagation());
  input.addEventListener('keydown', async event => {
    event.stopPropagation();
    if (event.isComposing || pane.creating) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      finish();
      (previous || scroll).focus({preventScroll:true});
      scroll.scrollTo(...position);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (event.repeat) return;
    const name = input.value;
    try {
      if (!name || name === '.' || name === '..' || /[\/\x00\n\r]/.test(name)) throw new Error('Enter a valid folder name.');
      if (transferRunning) throw new Error('Wait for the current transfer to finish.');
      pane.creating = true;
      input.disabled = true;
      const result = await postJSON('/api/mkdir', {root, path, name});
      if (!result.ok) throw new Error(result.error);
      clearUndo(pane);
      const restore = row.isConnected && (document.activeElement === document.body || document.activeElement === input);
      finish();
      for (const other of panes) {
        if (other.root !== root) continue;
        if (other === pane && restore) {
          pane.search.value = '';
          pane.search.parentElement.querySelector('.search-clear').hidden = true;
        }
        const refreshed = refreshPane(other);
        if (other === pane && restore) restoreRenameFocus(pane, refreshed, join(path, name), false, false);
      }
    } catch (error) {
      if (!row.isConnected) { observer.disconnect(); alert(error.message); return; }
      feedback = 'Unable to create folder. ' + error.message;
      pane.message.textContent = feedback;
      input.disabled = false;
      input.focus();
      input.select();
    } finally {
      pane.creating = false;
    }
  });
}

"""+s[i:]
p.write_text(s)
p=Path('app/web/index.html')
s=p.read_text()
s=s[:s.index('  <dialog id="new-folder-dialog"')]+s[s.index('  <dialog id="dsm-login"'):]
p.write_text(s)
p=Path('app/web/style.css')
s=p.read_text().replace(':is(#new-folder-dialog, #delete-dialog)', '#delete-dialog').replace('#dsm-login input, #new-folder-dialog input','#dsm-login input').replace('#dsm-login [role=alert], #new-folder-dialog [role=alert]', '#dsm-login [role=alert]')
s+=""".new-folder-row { background: var(--selected); color: #fff; }
.list-view .new-folder-row td:first-child { padding-block: 1px; }
.list-view .new-folder-row .rename-input { max-height: 30px; overflow-y: auto; }
"""
p.write_text(s)
for f in ['shortcuts','menu-shortcuts']:
 p=Path('tests/browser/'+f+'.cjs')
 p.write_text(p.read_text().replace('#new-folder-dialog[open]', '.new-folder-row .rename-input:focus').replace('#new-folder-dialog', '.new-folder-row'))
