from pathlib import Path
def replace(file, *pairs):
 p=Path(file)
 s=p.read_text()
 for a,b in pairs:
  assert a in s,a
  s=s.replace(a,b)
 p.write_text(s)
replace('app/web/style.css',('.sidebar:has(.bookmarks[hidden] + .folder-tree[hidden])','.sidebar[hidden]'),('.bookmarks:has(+ .folder-tree[hidden]) { max-height: 100%; border: none; }\n',''))
replace('app/web/index.html',('Show or hide folder tree','Show or hide sidebar'),('Toggle folder tree','Toggle sidebar'),('Undo same-disk move','Undo rename or same-disk move'))
replace('app/web/management.js',('const show = panel.hidden;', 'const show = panel.hidden || pane.sidebar.hidden;'),('      if (show) updateBookmarks(other);',"""      if (show) {
        if (other.sidebar.hidden) other.node.querySelector('.sidebar-toggle').click();
        updateBookmarks(other);
      }"""))
replace('app/web/app.js',("sidebar: node.querySelector('.folder-tree')","sidebar: node.querySelector('.sidebar'), tree: node.querySelector('.folder-tree')"),('pane.sidebar.replaceChildren()', 'pane.tree.replaceChildren()'),('addTreeBranch(pane, pane.sidebar,','addTreeBranch(pane, pane.tree,'),('pane.sidebar.getBoundingClientRect()', 'pane.tree.getBoundingClientRect()'),('pane.sidebar.scrollTop','pane.tree.scrollTop'),('pane.sidebar.clientHeight','pane.tree.clientHeight'),('const inSidebar = pane.sidebar.contains(event.target);','const inSidebar = pane.tree.contains(event.target);'))
replace('app/server.py',('def rename(self, root_name, relative, new_name, client=None):','def rename(self, root_name, relative, new_name, client=None, undo_expected=None):'),("""        destination = source.parent / new_name
        if destination == source:""","""        destination = source.parent / new_name
        before = source.lstat()
        if undo_expected is not None and undo_expected != list(map(str, self._identity(before))):
            raise ValueError('Item changed since the rename; undo skipped')
        if destination == source:"""),("""            client.rename(self.remote(root, source), new_name)
            return
        rename_exclusive(source, destination)""","""            client.rename(self.remote(root, source), new_name)
        else:
            rename_exclusive(source, destination)
        # If the destination cannot be identified, the rename still succeeded.
        try:
            after = destination.lstat()
        except OSError:
            return None
        if os.path.samestat(before, after):
            return list(map(str, self._identity(after)))"""),("""                    self.files.rename(data['root'], data['path'], data['name'], self.client)
                    return self._json({'ok': True})""","""                    identity = self.files.rename(data['root'], data['path'], data['name'],
                                                 self.client, undo_expected=data.get('undoExpected'))
                    return self._json({'ok': True, 'undoIdentity': identity})"""))
p=Path('app/web/app.js')
s=p.read_text().replace('undoMove(pane)', 'undoLast(pane)')
s=s.replace('  const remaining = pane.undo;',"""  if (pane.undo.kind === 'rename') {
    const record = pane.undo;
    if (record.pending) return;
    record.pending = true;
    try {
      const {root, path, name, undoExpected, sidebar, wasExpanded} = record;
      const result = await postJSON('/api/rename', {root, path, name, undoExpected});
      if (!result.ok) throw new Error(result.error);
      if (pane.undo === record) clearUndo(pane);
      refreshAfterRename(pane, root, path, record.original, sidebar, wasExpanded, true);
    } catch (error) {
      alert('Unable to undo rename: ' + error.message);
    } finally {
      record.pending = false;
    }
    return;
  }
  const remaining = pane.undo;""")
a=s.index('      const renamedPath = value')
b=s.index('    } catch (error) { alert(`Unable to rename',a)
body=s[a:b]
restore=next(line for line in body.splitlines() if 'const restore =' in line)
body=body.replace(restore+'\n','')
s=s[:a]+"""      if (result.undoIdentity) {
        pane.undo = {kind:'rename', root, path:updated, original:path, name,
          undoExpected:result.undoIdentity, sidebar, wasExpanded};
      }
"""+restore+"""
      refreshAfterRename(pane, root, path, updated, sidebar, wasExpanded, restore);
"""+s[b:]
i=s.index('async function restoreRenameFocus')
s=s[:i]+"""function refreshAfterRename(pane, root, path, updated, sidebar, wasExpanded, restore) {
"""+'\n'.join(line[4:] for line in body.splitlines())+'\n}\n'+s[i:]
p.write_text(s)
replace('README.md',('toggles the active folder tree independently.', 'hides or restores the entire active sidebar, including its bookmarks.'),('undoes the last eligible same-disk move in that pane.', 'undoes the last rename or eligible same-disk move in that pane.'))
