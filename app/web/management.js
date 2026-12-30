const bookmarkKey = 'duostation.bookmarks.v1';
const rootId = root => JSON.stringify([root.name, root.path, root.mediaShare, root.mediaBase]);
const validPath = path => typeof path === 'string' && (!path || path.split('/').every(part => part && part !== '.' && part !== '..' && !part.includes('\0')));

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

function locationOf(pane) {
  const root = pane.roots.find(item => item.name === pane.root);
  return root && {id:rootId(root), name:root.name, path:pane.path};
}

function expandedFiles(items, paths) {
  for (const item of items || []) {
    if (!item.expanded) continue;
    paths.push(item.path);
    expandedFiles(item.children, paths);
  }
}

export function remember(pane) {
  if (!pane.ready || pane.restoring) return;
  // Do not replace a disconnected drive's last location just by launching.
  if (pane.fallbackRoot === pane.root && !pane.path) return;
  pane.fallbackRoot = null;
  const location = locationOf(pane);
  if (!location) return;
  const files = [], tree = [];
  expandedFiles(pane.topEntries, files);
  for (const {row} of pane.branches.values()) {
    if (row.getAttribute('aria-expanded') === 'true' && !row.parentElement.closest('.tree-children[hidden]')) tree.push(row.dataset.path);
  }
  write(pane.storageKey, {...location, files, tree, list:pane.body.closest('.file-scroll').classList.contains('list-view')});
}

export function lastLocation(pane, index) {
  pane.storageKey = 'duostation.pane.v1.' + index;
  const saved = read(pane.storageKey);
  if (!saved || !validPath(saved.path)) return;
  if (!pane.roots.some(root => rootId(root) === saved.id && root.name === saved.name)) {
    pane.fallbackRoot = pane.root;
    return;
  }
  const paths = values => Array.isArray(values) ? values.filter(validPath).slice(0, 250) : [];
  return {...saved, files:new Set(paths(saved.files)), tree:paths(saved.tree)};
}

function bookmarks() {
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

export function toggleBookmark(pane, panes, path) {
  const location = locationOf(pane);
  if (!location || !validPath(path)) return;
  location.path = path;
  const items = bookmarks();
  const remaining = items.filter(item => !matches(item, location));
  saveBookmarks(panes, remaining.length === items.length ? [...items, location] : remaining);
}

export function updateBookmarks(pane) {
  const {panel, toggle, navigate, panes} = pane.bookmarkTools;
  const items = bookmarks();
  const current = locationOf(pane);
  const saved = items.some(item => matches(item, current));
  toggle.classList.toggle('bookmarked', saved);
  toggle.title = saved ? 'Bookmarks · Current folder bookmarked' : 'Bookmarks';
  const action = panel.querySelector('.bookmark-add');
  action.disabled = !pane.ready;
  action.title = saved ? 'Remove current folder from bookmarks' : 'Bookmark current folder';
  action.setAttribute('aria-label', action.title);
  action.classList.toggle('saved', saved);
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
    remove.append(panel.querySelector('.bookmark-add svg').cloneNode(true));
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
  panel.querySelector('.bookmark-add').onclick = () => toggleBookmark(pane, panes, pane.path);
  toggle.onclick = () => {
    const show = panel.hidden || pane.sidebar.hidden;
    for (const other of panes) {
      const tools = other.bookmarkTools;
      if (!show && tools.panel.contains(document.activeElement)) tools.toggle.focus();
      tools.panel.hidden = !show;
      tools.toggle.setAttribute('aria-expanded', String(show));
      if (show) {
        if (other.sidebar.hidden) other.node.querySelector('.sidebar-toggle').click();
        updateBookmarks(other);
      }
    }
  };
  window.addEventListener('storage', event => {
    if (event.key === bookmarkKey || event.key === null) updateBookmarks(pane);
  });
}

export function installTyping(pane, scroll, select) {
  let prefix = '', last = 0;
  scroll.addEventListener('focusout', event => {
    if (!scroll.contains(event.relatedTarget)) prefix = '';
  });
  scroll.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        event.shiftKey || event.target.closest('input, textarea, button, [contenteditable]') ||
        [...event.key].length !== 1 || [' ', '/'].includes(event.key)) {
      prefix = '';
      return;
    }
    event.preventDefault();
    const now = performance.now(), key = event.key.toLocaleLowerCase();
    if (now - last > 850 || prefix === key) prefix = '';
    last = now;
    const count = pane.entries.length;
    const start = pane.anchor == null ? 0 : pane.anchor + (prefix ? 0 : 1);
    prefix += key;
    for (let offset = 0; offset < count; offset++) {
      const index = (start + offset) % count;
      if (pane.entries[index].name.toLocaleLowerCase().startsWith(prefix)) {
        select(index);
        return;
      }
    }
    prefix = '';
  });
}
