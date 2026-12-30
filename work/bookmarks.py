from pathlib import Path
p=Path('app/web/index.html')
s=p.read_text()
button=next(line for line in s.splitlines() if 'class="bookmark-button"' in line)
s=s.replace(button+'\n','').replace('<select aria-label="Location">',button.strip().replace('class="bookmark-button"','class="bookmark-button toolbar-action" aria-expanded="false"')+'<select aria-label="Location">')
s=s.replace('<aside class="sidebar" aria-label="Folder tree"></aside>', '''<aside class="sidebar">
      <section class="bookmarks" aria-label="Bookmarks" hidden>
        <div class="bookmark-heading"><strong>Bookmarks</strong><button class="bookmark-add" aria-label="Bookmark current folder" title="Bookmark current folder"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M8 3v10"/></svg></button></div>
        <ul></ul>
      </section>
      <div class="folder-tree" role="group" aria-label="Folder tree"></div>
    </aside>''')
s=s[:s.index('  <dialog id="bookmarks"')]+s[s.index('  <dialog id="shortcuts-dialog"'):]
s=s.replace('<kbd>B</kbd></dd></div>', '''<kbd>Z</kbd></dd></div>
        <div><dt>Toggle bookmarks</dt><dd><kbd>Shift</kbd><span>+</span><kbd>X</kbd></dd></div>''')
s=s.replace('    <li data-context="entry" class="sync-action"', '''    <li class="bookmark-action" hidden><button type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg><span class="action-label">Add to bookmark</span></button></li>
    <li data-context="entry" class="sync-action"''')
p.write_text(s)
p=Path('app/web/management.js')
s=p.read_text().split('\n',1)[1]
s=s[:s.index('export function showBookmarks')]+"""function bookmarks() {
  const stored = read(bookmarkKey);
  return Array.isArray(stored) ? stored.filter(item => typeof item?.name === 'string' && validPath(item.path)) : [];
}

function matches(item, location) {
  return item.id === location?.id && item.path === location.path;
}

export function isBookmarked(pane, path) {
  const location = {...locationOf(pane), path};
  return bookmarks().some(item => matches(item, location));
}

function saveBookmarks(panes, items) {
  if (!write(bookmarkKey, items)) {
    alert('Bookmarks could not be saved. Check browser storage.');
    return;
  }
  panes.forEach(updateBookmarks);
}

export function addBookmark(pane, panes, path) {
  const location = locationOf(pane);
  if (!location || !validPath(path)) return;
  location.path = path;
  const items = bookmarks();
  if (!items.some(item => matches(item, location))) saveBookmarks(panes, [...items, location]);
}

export function updateBookmarks(pane) {
  const {panel, toggle, navigate, panes} = pane.bookmarkTools;
  const items = bookmarks();
  const current = locationOf(pane);
  const saved = items.some(item => matches(item, current));
  toggle.classList.toggle('bookmarked', saved);
  toggle.title = saved ? 'Bookmarks · Current folder bookmarked' : 'Bookmarks';
  panel.querySelector('.bookmark-add').disabled = !pane.ready || saved;
  const list = panel.querySelector('ul');
  list.replaceChildren();
  for (const item of items) {
    const row = document.createElement('li');
    const open = document.createElement('button'), remove = document.createElement('button');
    const root = pane.roots.find(root => root.filesystem !== null && rootId(root) === item.id);
    const label = [item.name, item.path].filter(Boolean).join('/');
    open.disabled = !root;
    open.textContent = label + (root ? '' : ' (unavailable)');
    open.title = open.textContent;
    if (matches(item, current)) open.setAttribute('aria-current', 'location');
    open.onclick = () => navigate(root.name, item.path);
    remove.textContent = '×';
    remove.title = 'Remove bookmark for ' + label;
    remove.setAttribute('aria-label', remove.title);
    remove.onclick = () => saveBookmarks(panes, bookmarks().filter(other => !matches(other, item)));
    row.append(open, remove);
    list.append(row);
  }
}

export function installBookmarks(pane, panes, navigate) {
  const panel = pane.node.querySelector('.bookmarks');
  const toggle = pane.node.querySelector('.bookmark-button');
  pane.bookmarkTools = {panel, toggle, navigate, panes};
  panel.querySelector('.bookmark-add').onclick = () => addBookmark(pane, panes, pane.path);
  toggle.onclick = () => {
    const show = panel.hidden;
    for (const other of panes) {
      const tools = other.bookmarkTools;
      if (!show && tools.panel.contains(document.activeElement)) tools.toggle.focus();
      tools.panel.hidden = !show;
      tools.toggle.setAttribute('aria-expanded', String(show));
      if (show) updateBookmarks(other);
    }
  };
  window.addEventListener('storage', event => {
    if (event.key === bookmarkKey || event.key === null) updateBookmarks(pane);
  });
}

"""+s[s.index('export function installTyping'):]
p.write_text(s)
p=Path('app/web/app.js')
s=p.read_text().replace('showBookmarks, installTyping','installBookmarks, updateBookmarks, isBookmarked, addBookmark, installTyping').replace("node.querySelector('.bookmark-button').onclick = () => showBookmarks(pane,","installBookmarks(pane, panes,").replace("sidebar: node.querySelector('.sidebar')","sidebar: node.querySelector('.folder-tree')")
s=s.replace("'KeyB':'.sidebar-toggle'", "'KeyZ':'.sidebar-toggle', 'KeyX':'.bookmark-button'").replace("'.sidebar-toggle'), 'B'", "'.sidebar-toggle'), 'Z'], [node.querySelector('.bookmark-button'), 'X'")
s=s.replace("  const modifier = event.ctrlKey || event.metaKey;", "  if (event.target.closest('.bookmarks')) return;\n  const modifier = event.ctrlKey || event.metaKey;",1)
s=s.replace('  pane.ready = false;', '  pane.ready = false;\n  updateBookmarks(pane);').replace('    pane.ready = true;', "    pane.ready = true;\n    updateBookmarks(pane);")
s=s.replace("  const action = button.querySelector('.action-label').textContent;", """  if (button.closest('.bookmark-action')) {
    addBookmark(menuContext.pane, panes, menuContext.bookmarkPath);
    return;
  }
  const action = button.querySelector('.action-label').textContent;""")
a=s.index('function menuAt(')
b=s.index('function closeMenu()',a)
s=s[:a]+"""function menuAt(event, empty = false) {
  event.preventDefault();
  event.stopPropagation();
  const pane = panes.find(item => item.node.contains(event.target));
  if (!pane) return;
  const tree = event.target.closest('.tree-row'), row = event.target.closest('.entry');
  let root = pane.root, paths = [], bookmarkPath;
  if (tree) {
    root = tree.dataset.root;
    bookmarkPath = tree.dataset.path;
    if (bookmarkPath) paths = [bookmarkPath];
  } else if (row) {
    const index = row.sectionRowIndex;
    if (!pane.selected.has(index)) selectRow(pane, row, index, event);
    paths = selectedEntryPaths(pane);
    const entry = pane.entries[index];
    if (entry.type === 'directory' && entry.accessible && !entry.symlink) bookmarkPath = entry.path;
  }
  menuContext = {pane, root, paths, folder:pane.path, renameTarget:tree || row, bookmarkPath};
  const bookmark = menu.querySelector('.bookmark-action');
  bookmark.hidden = bookmarkPath === undefined;
  bookmark.querySelector('button').disabled = !bookmark.hidden && isBookmarked(pane, bookmarkPath);
  menu.querySelector('.destructive-action button').disabled = !paths.length;
  menu.querySelector('.rename-action button').disabled = paths.length !== 1 || (!tree && pane.selected.size !== 1);
  menu.querySelectorAll('[data-context]').forEach(item => { item.hidden = item.dataset.context !== (empty ? 'empty' : 'entry'); });
  menu.classList.add('open');
  menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth)) + 'px';
  menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight)) + 'px';
}
"""+s[b:]
p.write_text(s)
p=Path('app/web/pane-tools.js')
s=p.read_text().replace('  const container = handle.parentElement;', "  const container = handle.parentElement;\n  const sidebar = pane.node.querySelector('.sidebar');").replace('pane.sidebar.style.flexBasis','sidebar.style.flexBasis').replace('pane.sidebar.offsetWidth','sidebar.offsetWidth')
p.write_text(s)
