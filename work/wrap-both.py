from pathlib import Path
p=Path('app/web/app.js')
s=p.read_text()
a=s.index("      const files = action === 'Wrap'")
b=s.index('      return;',a)
s=s[:a]+"""      const selection = action === 'Wrap' ? paths : [];
      if (action === 'Wrap' && !selection.length) return;
      if (selection.length > 1000) throw new Error('Wrap up to 1,000 items at a time.');
      const entries = new Map(pane.entries.map(entry => [entry.path, entry]));
      const items = selection.map(path => entries.get(path));
      if (items.some(item => !item?.accessible || item.symlink)) throw new Error('Select accessible files and folders only.');
      if (new Set(items.map(item => item.name)).size !== items.length) {
        throw new Error('Some selected items have the same name. Rename them before wrapping.');
      }
      beginNewFolder(pane, root, folder, selection);
"""+s[b:]
s=s.replace("!row || !selectedFiles(pane).length", "!row || !paths.length").replace("&& selectedFiles(pane).length) action = 'Wrap';","""&& pane.selected.size) {
      action = 'Wrap';
      context.paths = selectedEntryPaths(pane);
    }""")
s=s[:s.index('function selectedFiles(')]+s[s.index('async function moveIntoNewFolder'):]
s=s.replace("paths.length === 1 ? ' file' : ' files'", "paths.length === 1 ? ' item' : ' items'")
s=s.replace("      for (const other of panes) {\n        if (other.root !== root) continue;\n        const focusNew", """      if (!progressDialog.open && progressDialog.contains(document.activeElement)) document.activeElement.blur();
      for (const other of panes) {
        if (other.root !== root) continue;
        const focusNew""")
p.write_text(s)
p=Path('app/web/index.html')
p.write_text(p.read_text().replace('Move selected files into a new folder','Move selected files and folders into a new folder').replace('New folder or wrap selected files','New folder or wrap selection'))
p=Path('README.md')
p.write_text(p.read_text().replace('wraps selected files in a new folder. You can also right-click a selected file','wraps selected files and folders in a new folder. You can also right-click a selected item').replace('move the files. **Escape** cancels before creation. Selected folders stay in place. With no files selected','move the selection. **Escape** cancels before creation. A selected folder includes its entire contents, even when expanded. With nothing selected').replace('restores the files and leaves','restores the items and leaves'))
p=Path('tests/browser/menu-shortcuts.cjs')
p.write_text(p.read_text().replace("['Enter / F2',mac?", "['Ctrl+Shift+N','Enter / F2',mac?"))
p=Path('tests/browser/inline-folder.cjs')
p.write_text(p.read_text().replace("  await press('Control+Shift+n');\n  await input.fill('Source');", """  await left.locator('.file-scroll').click({position:{x:50,y:220}});
  await press('Control+Shift+n');
  await input.fill('Source');"""))
p=Path('tests/browser/wrap.cjs')
s=p.read_text().replace("  await row('Alpha').click();", """  await row('Source').locator('.folder-disclosure').click();
  await row('other').waitFor();
  await row('Alpha').click();""").replace("  await press", "  await press").replace("  await row('Source').click({modifiers:['Control']});","""  await row('Source').click({modifiers:['Control']});
  await row('other').click({modifiers:['Control']});""").replace('Wrap 2 files','Wrap 3 items').replace("moves[0].paths,['Alpha','Beta']", "moves[0].paths,['Source','Alpha','Beta']").replace('Wrap 1 file','Wrap 1 item')
p.write_text(s)
