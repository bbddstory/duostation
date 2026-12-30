from pathlib import Path
p=Path('app/web/index.html')
s=p.read_text().replace('    <li data-context="entry" class="rename-action"', '''    <li class="wrap-action" hidden><button type="button" title="Move selected files into a new folder"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v7m-3-3 3 3 3-3"/></svg><span class="action-label">Wrap</span></button></li>
    <li data-context="entry" class="rename-action"''').replace('<dt>New folder</dt>', '<dt>New folder or wrap selected files</dt>')
p.write_text(s)
p=Path('app/web/app.js')
s=p.read_text().replace("  'New Folder': ['Ctrl+Shift+N', 'Ctrl+Shift+N'],","  'New Folder': ['Ctrl+Shift+N', 'Ctrl+Shift+N'],\n  Wrap: ['Ctrl+Shift+N', 'Ctrl+Shift+N'],")
s=s.replace('  for (const key of keys) menuKeys.set(key, button);',"""  for (const key of keys) {
    if (!menuKeys.has(key)) menuKeys.set(key, []);
    menuKeys.get(key).push(button);
  }""").replace('  const button = (event.ctrlKey && !event.metaKey && menuKeys.get', '  const buttons = (event.ctrlKey && !event.metaKey && menuKeys.get').replace("  if (!button || button.closest('li').hidden) return;", """  const button = buttons?.find(item => !item.closest('li').hidden);
  if (!button) return;""")
s=s.replace("['Paste', 'Sync', 'Delete', 'Rename', 'New Folder']", "['Paste', 'Sync', 'Delete', 'Rename', 'New Folder', 'Wrap']")
s=s.replace("    if (action === 'New Folder') {\n      closeMenu();\n      beginNewFolder(pane, root, folder);", """    if (action === 'New Folder' || action === 'Wrap') {
      closeMenu();
      const files = action === 'Wrap' ? selectedFiles(pane) : [];
      if (action === 'Wrap' && !files.length) return;
      if (files.length > 1000) throw new Error('Wrap up to 1,000 files at a time.');
      if (files.some(file => !file.accessible || file.symlink)) throw new Error('Select accessible files only.');
      if (new Set(files.map(file => file.name)).size !== files.length) {
        throw new Error('Some selected files have the same name. Rename them before wrapping.');
      }
      beginNewFolder(pane, root, folder, files.map(file => file.path));""")
s=s.replace("  const bookmark = menu.querySelector('.bookmark-action');", """  menu.querySelector('.wrap-action').hidden = !row || !selectedFiles(pane).length;
  const bookmark = menu.querySelector('.bookmark-action');""")
s=s.replace("    if (action === 'New Folder' || fileClipboard) runFileAction(action, context);","""    if (action === 'New Folder' && event.target.closest('.file-scroll') && selectedFiles(pane).length) action = 'Wrap';
    if (action !== 'Paste' || fileClipboard) runFileAction(action, context);""")
s=s.replace('function beginNewFolder(pane, root, path) {',"""function selectedFiles(pane) {
  return [...pane.selected].map(index => pane.entries[index]).filter(entry => entry?.type === 'file');
}

async function moveIntoNewFolder(pane, root, paths, targetPath) {
  const plan = {sourceRoot:root, paths, targetRoot:root, targetPath, operation:'move'};
  const result = await transferWithProgress(plan);
  const record = [];
  recordMoveUndo(record, plan, result);
  if (record.length) pane.undo = record;
  if (fileClipboard?.root === root) {
    const moved = new Set(result.results.filter(item => item.ok && !item.sourceRetained).map(item => item.path));
    setClipboard(root, fileClipboard.paths.filter(path => !moved.has(path)), fileClipboard.operation);
  }
  reportResults(result);
}

function beginNewFolder(pane, root, path, paths = []) {""")
s=s.replace("  const {input, observer} = nameEditor(cell, suggestion, 'Folder name', true);","""  const {input, observer} = nameEditor(cell, suggestion, 'Folder name', true);
  if (paths.length) {
    const label = document.createElement('span');
    label.className = 'wrap-count';
    label.textContent = 'Wrap ' + paths.length + (paths.length === 1 ? ' file' : ' files');
    input.setAttribute('aria-label', label.textContent + ' in folder');
    cell.prepend(label);
  }""")
s=s.replace("      if (transferRunning) throw new Error('Wait for the current transfer to finish.');\n      pane.creating", """      if (transferRunning || savedJob()) throw new Error('Wait for the current transfer to finish.');
      pane.creating""")
s=s.replace("""      finish();
      for (const other of panes) {""","""      finish();
      if (paths.length) {
        try {
          await moveIntoNewFolder(pane, root, paths, join(path, name));
        } catch (error) {
          alert('The folder was created, but the move could not be confirmed. Check both locations. ' + error.message);
        }
      }
      for (const other of panes) {""")
s=s.replace("        if (other === pane && restore) {\n          pane.search", """        const focusNew = other === pane && restore && pane.path === path && document.activeElement === document.body;
        if (focusNew) {
          pane.search""").replace("if (other === pane && restore) restoreRenameFocus(pane, refreshed, join(path, name)", "if (focusNew) restoreRenameFocus(pane, refreshed, join(path, name)")
p.write_text(s)
p=Path('app/web/style.css')
p.write_text(p.read_text()+""".new-folder-row td:has(.wrap-count) { display: flex; align-items: center; gap: 8px; }
.wrap-count { flex: none; font-size: 12px; font-weight: 600; }
""")
p=Path('README.md')
p.write_text(p.read_text().replace('## Working with folders\n', '''## Working with folders

- In the file list, **Ctrl+Shift+N** wraps selected files in a new folder. You can also right-click a selected file and choose **Wrap**. Type the folder name and press **Enter** to create it and move the files. **Escape** cancels before creation. Selected folders stay in place. With no files selected the shortcut creates an empty folder, as does **New Folder** on empty space. Undoing a same-disk move restores the files and leaves the new folder in place.
'''))
