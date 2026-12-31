import './maintenance.js';
import {remember, lastLocation, installBookmarks, updateBookmarks, isBookmarked, toggleBookmark, installTyping} from './management.js';
import {installComparison, comparisonReady, paintComparison, stopComparison} from './comparison.js';
import {installPaneTools} from './pane-tools.js';
import {showHistory} from './history.js';
import {panes, setSinglePane, resetPaneWidths, installSplitter} from './layout.js';
import {get, postJSON} from './session.js';
import {progressDialog, resumeProgress, transferRunning, savedJob, transferWithProgress, reportResults, fmtSize} from './transfers.js';
import {themesDialog, shortcutsDialog} from './themes.js';
const menu = document.querySelector('#context-menu');
let dragged = null;
let menuContext = null, fileClipboard = null;
function clearUndo(...affected) {
  const records = new Set(affected.map(pane => pane?.undo).filter(Boolean));
  panes.forEach(pane => {
    if (!affected.length || affected.includes(pane) || records.has(pane.undo)) pane.undo = null;
  });
}
function recordMoveUndo(record, plan, result) {
  if (plan.operation !== 'move') return;
  if (result.results.some(item => item.crossFilesystem)) {
    record.length = 0;
    record.crossFilesystem = true;
    return;
  }
  if (record.crossFilesystem) return;
  for (const item of result.results) {
    if (!item.ok || item.sourceRetained || !item.undoIdentity) continue;
    const parts = item.path.split('/');
    const name = parts.pop();
    record.push({sourceRoot:plan.targetRoot, paths:[join(plan.targetPath, name)],
      targetRoot:plan.sourceRoot, targetPath:parts.join('/'), operation:'move',
      undoExpected:{[join(plan.targetPath, name)]:item.undoIdentity}});
  }
}
async function undoLast(pane) {
  if (!pane.undo || transferRunning) return;
  if (pane.undo.kind === 'rename') {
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
  const remaining = pane.undo;
  try {
    while (remaining.length) {
      const result = await transferWithProgress(remaining[0]);
      const failed = reportResults(result);
      if (result.results.some(item => item.ok && !item.sourceRetained)) remaining.shift();
      else break;
      if (failed.length || result.stopQueue) break;
    }
  } catch (error) {
    alert(`Undo failed: ${error.message} Check both folders before retrying.`);
  } finally {
    if (!remaining.length) clearUndo(pane);
    panes.forEach(item => refreshPane(item));
  }
}
function markCut(row, root, path) {
  row.classList.toggle('cut-item', fileClipboard?.root === root && fileClipboard.cutPaths.has(path));
}
function setClipboard(root, paths, operation) {
  fileClipboard = paths.length ? {root, paths, operation, cutPaths: new Set(operation === 'move' ? paths : [])} : null;
  for (const pane of panes) {
    pane.body.querySelectorAll('.entry').forEach((row, index) => markCut(row, pane.root, pane.entries[index].path));
    pane.sidebar.querySelectorAll('.tree-row').forEach(row => markCut(row, row.dataset.root, row.dataset.path));
  }
}
const deleteDialog = document.querySelector('#delete-dialog');
const deleteButton = deleteDialog.querySelector('[type=submit]');
deleteDialog.querySelector('.cancel').onclick = () => deleteDialog.close();
deleteDialog.addEventListener('cancel', event => {
  if (deleteButton.disabled) event.preventDefault();
});
function confirmDeletion(pane, root, paths) {
  closeMenu();
  deleteDialog.querySelector('h2').textContent = paths.length === 1 ? 'Delete this item?' : `Delete ${paths.length} items?`;
  deleteDialog.querySelector('ul').replaceChildren(...paths.map(path => {
    const item = document.createElement('li');
    item.textContent = join(root, path);
    return item;
  }));
  deleteDialog.onsubmit = async event => {
    event.preventDefault();
    if (deleteButton.disabled) return;
    const buttons = deleteDialog.querySelectorAll('button');
    buttons.forEach(button => { button.disabled = true; });
    deleteButton.textContent = 'Deleting…';
    let message;
    try {
      clearUndo(pane);
      const {results} = await postJSON('/api/delete', {root, paths, confirmPermanent:true});
      const removed = results.filter(item => item.ok).map(item => item.path);
      const deleted = path => removed.find(parent => path === parent || path.startsWith(parent + '/'));
      for (const pane of panes) {
        if (pane.root !== root) continue;
        const ancestor = deleted(pane.path);
        if (ancestor) pane.path = ancestor.split('/').slice(0, -1).join('/');
      }
      if (fileClipboard?.root === root) {
        setClipboard(root, fileClipboard.paths.filter(path => !deleted(path)), fileClipboard.operation);
      }
      const failures = results.filter(item => !item.ok);
      if (failures.length) message = 'Could not fully delete:\n' + failures.map(item => `${item.path}: ${item.error}`).join('\n');
    } catch (error) {
      message = `Could not verify deletion. Check the folder before retrying. ${error.message}`;
    } finally {
      deleteDialog.close();
      buttons.forEach(button => { button.disabled = false; });
      deleteButton.textContent = 'Delete permanently';
      panes.filter(pane => pane.root === root).forEach(pane => refreshPane(pane));
    }
    if (message) alert(message);
  };
  deleteDialog.showModal();
}
const macMenu = navigator.platform.startsWith('Mac');
const menuShortcuts = {
  Rename: ['Enter / F2', 'Enter', 'F2'],
  'New Folder': ['Ctrl+Shift+N', 'Ctrl+Shift+N'],
  Wrap: ['Ctrl+⌘+N', 'Ctrl+Meta+N'],
  Paste: [macMenu ? '⌘V' : 'Ctrl+V', 'Mod+V'],
  Copy: [macMenu ? '⌘C' : 'Ctrl+C', 'Mod+C'],
  Cut: [macMenu ? '⌘X' : 'Ctrl+X', 'Mod+X'],
  'Add to bookmark': [macMenu ? '⇧D' : 'Shift+D', 'Shift+D'],
  Delete: ['Delete', 'Delete', ...(macMenu ? ['Backspace'] : [])]
};
const menuKeys = new Map();
for (const button of menu.querySelectorAll('button')) {
  const shortcut = menuShortcuts[button.querySelector('.action-label').textContent];
  if (!shortcut) continue;
  const [label, ...keys] = shortcut;
  const hint = document.createElement('kbd');
  hint.textContent = label;
  hint.setAttribute('aria-hidden', 'true');
  button.append(hint);
  for (const key of keys) {
    if (!menuKeys.has(key)) menuKeys.set(key, []);
    menuKeys.get(key).push(button);
  }
}

// While the menu is open, use the right-click target even if focus stayed in another pane.
document.addEventListener('keydown', event => {
  if (!menu.classList.contains('open') || event.defaultPrevented || event.isComposing ||
      event.altKey || event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  const chord = (event.shiftKey ? 'Shift+' : '') + key;
  const buttons = (event.ctrlKey && menuKeys.get((event.metaKey ? 'Ctrl+Meta+' : 'Ctrl+') + chord)) ||
    menuKeys.get((event.ctrlKey || event.metaKey ? 'Mod+' : '') + chord);
  const button = buttons?.find(item => !item.closest('li').hidden);
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) button.click();
}, true);
menu.addEventListener('click', event => {
  const button = event.target.closest('button'); if (!button || !menuContext) return;
  if (button.closest('.bookmark-action')) {
    toggleBookmark(menuContext.pane, panes, menuContext.bookmarkPath);
    menuContext.renameTarget?.focus({preventScroll:true});
    return;
  }
  const action = button.querySelector('.action-label').textContent;
  runFileAction(action, menuContext);
});
async function runFileAction(action, {pane, root, paths, folder, renameTarget}) {
  try {
    if (transferRunning && ['Paste', 'Sync', 'Delete', 'Rename', 'New Folder', 'Wrap'].includes(action)) {
      throw new Error('Wait for the current transfer before modifying files.');
    }
    if (['Sync', 'Rename', 'Copy', 'Cut', 'Delete'].includes(action) && !paths.length) { alert('Select a file or folder first. The location root itself cannot be modified.'); return; }
    if (action === 'Rename') {
      if (paths.length !== 1) return;
      const target = renameTarget;
      const tree = target?.classList.contains('tree-row');
      const host = tree ? target.querySelector('.tree-name') : target?.cells[0];
      if (!host) return;
      const path = paths[0];
      const name = path.split('/').pop();
      const isFolder = tree || host.classList.contains('folder');
      closeMenu();
      requestAnimationFrame(() => beginRename(pane, host, root, path, name, isFolder));
      return;
    }
    if (action === 'Copy' || action === 'Cut') { setClipboard(root, [...paths], action === 'Cut' ? 'move' : 'copy'); return; }
    if (action === 'New Folder' || action === 'Wrap') {
      closeMenu();
      const selection = action === 'Wrap' ? paths : [];
      const destination = action === 'Wrap' ? wrapParent(pane, selection) : folder;
      if (destination === null) return;
      if (selection.length > 1000) throw new Error('Wrap up to 1,000 items at a time.');
      const entries = new Map(pane.entries.map(entry => [entry.path, entry]));
      const items = selection.map(path => entries.get(path));
      if (items.some(item => !item?.accessible || item.symlink)) throw new Error('Select accessible files and folders only.');
      if (new Set(items.map(item => item.name)).size !== items.length) {
        throw new Error('Some selected items have the same name. Rename them before wrapping.');
      }
      beginNewFolder(pane, root, folder, destination, selection);
      return;
    } else if (action === 'Paste') {
      if (!fileClipboard) { alert('Nothing has been copied or cut.'); return; }
      const clipboard = fileClipboard;
      const plan = {sourceRoot:clipboard.root, paths:clipboard.paths, targetRoot:root, targetPath:folder, operation:clipboard.operation};
      clearUndo(pane);
      const result = await transferWithProgress(plan);
      const record = [];
      recordMoveUndo(record, plan, result);
      if (record.length) pane.undo = record;
      reportResults(result);
      if (fileClipboard === clipboard && clipboard.operation === 'move') {
        const moved = new Set(result.results.filter(item => item.ok && !item.sourceRetained).map(item => item.path));
        setClipboard(fileClipboard.root, fileClipboard.paths.filter(path => !moved.has(path)), 'move');
      }
    } else if (action === 'Sync') {
      const other = panes.find(item => item !== pane);
      if (!other || other.root === root) { alert('Select a different destination location in the other pane.'); return; }
      const targetRoot = other.root;
      clearUndo(pane);
      const groups = new Map();
      for (const path of paths) {
        const parent = path.split('/').slice(0, -1).join('/');
        if (!groups.has(parent)) groups.set(parent, []);
        groups.get(parent).push(path);
      }
      for (const [targetPath, items] of groups) {
        const result = await transferWithProgress({sourceRoot:root, paths:items, targetRoot, targetPath, operation:'copy', sync:true});
        reportResults(result);
        if (result.stopQueue) break;
      }
    } else if (action === 'Delete') {
      return confirmDeletion(pane, root, paths);
    }
    panes.forEach(item => { renderTree(item, item.roots); load(item); });
  } catch (error) { alert(`Action failed: ${error.message}`); }
}
function updateDragPreview(event, pane, targetRoot) {
  const source = pane.roots.find(item => item.name === dragged.root);
  const target = pane.roots.find(item => item.name === targetRoot);
  const sameFilesystem = source?.filesystem != null && source.filesystem === target?.filesystem;
  const operation = sameFilesystem !== event.ctrlKey ? 'move' : 'copy';
  dragged.targetPane = pane;
  dragged.targetRoot = targetRoot;
  dragged.label.textContent = `${operation === 'move' ? 'Move' : 'Copy'} ${dragged.description}`;
  if (Number.isFinite(event.clientX)) {
    dragged.preview.style.left = `${event.clientX + 16}px`;
    dragged.preview.style.top = `${event.clientY + 18}px`;
  }
  return operation;
}
for (const type of ['keydown', 'keyup']) {
  document.addEventListener(type, event => {
    if (dragged && event.key === 'Control') updateDragPreview(event, dragged.targetPane, dragged.targetRoot);
  });
}
function enableDrag(element, pane, root, paths) {
  element.draggable = true;
  element.addEventListener('dragstart', event => {
    const selectedPaths = typeof paths === 'function' ? paths() : paths;
    dragged = { pane, root, paths: selectedPaths };
    event.dataTransfer.effectAllowed = 'copyMove';
    event.dataTransfer.setData('text/plain', 'DuoStation items');
    const preview = document.createElement('div'); preview.className = 'drag-preview drag-preview-live';
    const symbol = document.createElement('span'); symbol.className = 'drag-preview-icon'; symbol.textContent = selectedPaths.length === 1 ? '▣' : '▦';
    const label = document.createElement('span'); label.textContent = selectedPaths.length === 1 ? selectedPaths[0].split('/').pop() : `${selectedPaths.length} items`;
    preview.append(symbol, label); document.body.append(preview);
    dragged.preview = preview; dragged.label = label; dragged.description = label.textContent;
    updateDragPreview(event, pane, root);
    const image = document.createElement('canvas'); image.width = 1; image.height = 1;
    document.body.append(image); event.dataTransfer.setDragImage(image, 0, 0);
    requestAnimationFrame(() => image.remove());
  });
  element.addEventListener('dragend', () => { document.querySelectorAll('.drag-preview-live').forEach(node => node.remove()); dragged = null; document.querySelectorAll('.drop-target').forEach(node => node.classList.remove('drop-target')); });
}
function enableDrop(element, pane, root, path) {
  element.addEventListener('dragover', event => {
    if (!dragged || transferRunning) return;
    event.preventDefault(); event.stopPropagation();
    const targetRoot = typeof root === 'function' ? root() : root;
    event.dataTransfer.dropEffect = updateDragPreview(event, pane, targetRoot);
    element.classList.add('drop-target');
  });
  element.addEventListener('dragleave', () => element.classList.remove('drop-target'));
  element.addEventListener('drop', async event => {
    if (!dragged || transferRunning) return;
    event.preventDefault(); event.stopPropagation(); element.classList.remove('drop-target');
    const transfer = dragged; transfer.preview.remove(); dragged = null;
    const destination = typeof path === 'function' ? path() : path;
    const targetRoot = typeof root === 'function' ? root() : root;
    if (transfer.root === targetRoot && transfer.paths.some(source =>
      destination === source || destination.startsWith(source + '/'))) return;
    try {
      const {plans} = await postJSON('/api/drop-plan', {
        sourceRoot: transfer.root, paths: transfer.paths, targetRoot, targetPath: destination, invert: event.ctrlKey
      });
      if (!plans.length) return;
      clearUndo(pane, transfer.pane);
      const record = [];
      for (const plan of plans) {
        const result = await transferWithProgress(plan);
        if (plans.every(item => item.operation === 'move')) recordMoveUndo(record, plan, result);
        if (record.length) { pane.undo = record; transfer.pane.undo = record; }
        else if (record.crossFilesystem) { pane.undo = null; transfer.pane.undo = null; }
        reportResults(result);
        if (result.stopQueue) break;
      }
      panes.forEach(item => refreshPane(item));
    } catch (error) { alert(`Transfer failed: ${error.message}`); panes.forEach(item => refreshPane(item)); }
  });
}
const join = (a, b) => a ? `${a}/${b}` : b;
function menuAt(event, empty = false) {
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
    const index = row.entryIndex;
    if (!pane.selected.has(index)) selectRow(pane, row, index, event);
    paths = selectedEntryPaths(pane);
    const entry = pane.entries[index];
    if (entry.type === 'directory' && entry.accessible && !entry.symlink) bookmarkPath = entry.path;
  }
  menuContext = {pane, root, paths, folder:pane.path, renameTarget:tree || row, bookmarkPath};
  menu.querySelector('.wrap-action').hidden = !row || wrapParent(pane, paths) === null;
  const bookmark = menu.querySelector('.bookmark-action');
  bookmark.hidden = bookmarkPath === undefined;
  bookmark.querySelector('.action-label').textContent = !bookmark.hidden && isBookmarked(pane, bookmarkPath)
    ? 'Remove from bookmarks' : 'Add to bookmark';
  menu.querySelector('.destructive-action button').disabled = !paths.length;
  menu.querySelectorAll('[data-context]').forEach(item => { item.hidden = item.dataset.context !== (empty ? 'empty' : 'entry'); });
  menu.querySelector('.rename-action').hidden = empty || paths.length !== 1 || (!tree && pane.selected.size !== 1);
  menu.classList.add('open');
  menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth)) + 'px';
  menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight)) + 'px';
}
function closeMenu() { menu.classList.remove('open'); }
document.addEventListener('click', closeMenu); document.addEventListener('contextmenu', event => { if (!event.target.closest('.entry,.tree-row')) closeMenu(); }); document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });
function updateCount(pane) { pane.selectionStatus(selectedEntryPaths(pane)); const selected = pane.selected.size; pane.count.textContent = selected > 1 ? `${selected} / ${pane.entries.length} items` : `${pane.entries.length} item${pane.entries.length === 1 ? '' : 's'}`; }
function showSelection(pane) {
  pane.body.querySelectorAll('.entry').forEach((row, index) => row.classList.toggle('selected', pane.selected.has(index)));
  updateCount(pane);
}
let activePane;
for (const dialog of document.querySelectorAll('dialog')) {
  function onBackdrop(event) {
    if (event.target !== dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX >= rect.right ||
      event.clientY < rect.top || event.clientY >= rect.bottom;
  }
  let startedOutside = false;
  dialog.addEventListener('pointerdown', event => {
    startedOutside = event.button === 0 && onBackdrop(event);
  });
  dialog.addEventListener('click', event => {
    const dismiss = startedOutside && onBackdrop(event);
    startedOutside = false;
    if (!dismiss || dialog.querySelector('[type=submit]:disabled')) return;
    if (dialog === progressDialog && transferRunning) resumeProgress.hidden = false;
    dialog.close();
  });
}
function updateShortcutHints(event) {
  const editable = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], dialog');
  document.body.classList.toggle('show-shortcut-hints',
    event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey &&
    !event.isComposing && !editable && !document.querySelector('dialog[open]'));
}
document.addEventListener('keydown', updateShortcutHints, true);
document.addEventListener('keyup', updateShortcutHints, true);
window.addEventListener('blur', () => document.body.classList.remove('show-shortcut-hints'));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) document.body.classList.remove('show-shortcut-hints');
});
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.altKey || dragged) return;
  let toggleDialog;
  if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
    if (event.code === 'KeyT' || event.key === 'T') toggleDialog = themesDialog;
    if (event.code === 'KeyH' || event.key === 'H') toggleDialog = document.querySelector('#transfer-history');
    if (event.code === 'Comma' || event.key === '<') toggleDialog = document.querySelector('#maintenance');
    if (event.code === 'Slash' || event.key === '?') toggleDialog = shortcutsDialog;
  }
  if (toggleDialog?.open && toggleDialog.contains(event.target)) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) toggleDialog.querySelector('.shortcuts-close').click();
    return;
  }
  if (event.target.closest('input, textarea, select, [contenteditable], dialog') || document.querySelector('dialog[open]')) return;
  const pane = panes.find(item => item.node.contains(event.target)) ||
    (event.target === document.body ? activePane || panes[0] : null);
  if (!pane) return;
  if (!event.shiftKey && !event.ctrlKey && !event.metaKey && event.key === '/') {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) pane.node.querySelector('.folder-search input').focus();
    return;
  }
  if (toggleDialog) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      closeMenu();
      document.body.classList.remove('show-shortcut-hints');
      if (toggleDialog.id === 'transfer-history') showHistory();
      else toggleDialog.showModal();
      if (toggleDialog === themesDialog) themesDialog.querySelector('input:checked').focus();
    }
    return;
  }
  if (event.shiftKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyV') {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      const mode = pane.node.querySelector('.file-scroll').classList.contains('list-view') ? '.view-detailed' : '.view-list';
      pane.node.querySelector(mode).click();
    }
    return;
  }
  if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
    const shortcut = {
      'KeyR':'.refresh', 'KeyE':'.reset-pane-widths', 'KeyS':'.single-pane-toggle', 'Period':'.dotfiles-toggle',
      'KeyZ':'.sidebar-toggle', 'KeyX':'.bookmark-button', 'KeyD':'.bookmark-add'}[event.code];
    if (shortcut) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) pane.node.querySelector(shortcut)?.click();
      return;
    }
  }
  const paneKey = {BracketLeft: 0, BracketRight: 1}[event.code];
  if (event.shiftKey && !event.ctrlKey && !event.metaKey && paneKey !== undefined) {
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const destination = panes[paneKey];
    if (!destination) return;
    if (destination.node.hidden) setSinglePane(destination);
    closeMenu();
    if (pane.sidebar.contains(event.target) && !destination.sidebar.hidden) {
      const branch = destination.sidebar.querySelector('.tree-row.selected') || destination.sidebar.querySelector('.tree-row');
      if (branch) { focusEntry(branch); return; }
    }
    if (!destination.selected.size && destination.entries.length) selectRow(destination, destination.entryRows[0], 0, {});
    const index = destination.selected.has(destination.anchor) ? destination.anchor : destination.selected.values().next().value;
    const row = destination.entryRows[index];
    if (row) focusEntry(row);
    else destination.node.querySelector('.file-scroll').focus({preventScroll:true});
    return;
  }
  if (event.target.closest('.bookmarks')) return;
  const modifier = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  let action;
  if (modifier && !event.shiftKey && key === 'z') {
    event.preventDefault();
    if (!event.repeat) undoLast(pane);
    return;
  }
  if (event.ctrlKey && event.metaKey && !event.shiftKey && key === 'n' && event.target.closest('.file-scroll')) action = 'Wrap';
  else if (modifier && !event.shiftKey) action = {a:'Select All', c:'Copy', x:'Cut', v:'Paste'}[key];
  else if (event.ctrlKey && !event.metaKey && event.shiftKey && key === 'n') action = 'New Folder';
  else if (!modifier && !event.shiftKey && key === 'f2') action = 'Rename';
  // The key labelled Delete on Mac keyboards sends Backspace.
  else if (!modifier && !event.shiftKey && (key === 'delete' ||
      (key === 'backspace' && navigator.platform.startsWith('Mac')))) action = 'Delete';
  if (!action) return;
  event.preventDefault();
  if (event.repeat) return;
  closeMenu();
  const tree = event.target.closest('.tree-row');
  if (action === 'Select All') {
    pane.selected = new Set(pane.entries.keys());
    pane.anchor = pane.entries.length ? 0 : null;
    showSelection(pane);
    const row = event.target.closest('tr.entry') || pane.body.querySelector('tr.entry');
    if (row) focusEntry(row);
    return;
  }
  const folder = tree ? tree.dataset.path : pane.path;
  const context = {pane, root:pane.root, folder, paths:[]};
  if (action === 'Paste' || action === 'New Folder') {
    if (action !== 'Paste' || fileClipboard) runFileAction(action, context);
    return;
  }
  if (tree) {
    if (!folder) return;
    context.paths = [folder];
    context.renameTarget = tree;
  } else {
    if (!pane.selected.size || (action === 'Rename' && pane.selected.size !== 1)) return;
    context.paths = selectedEntryPaths(pane);
    context.renameTarget = pane.entryRows[pane.selected.values().next().value];
  }
  runFileAction(action, context);
});
function selectRow(pane, row, index, event) { if (event.shiftKey && pane.anchor !== null) { const first = Math.min(pane.anchor, index); const last = Math.max(pane.anchor, index); pane.selected = new Set(Array.from({ length: last - first + 1 }, (_, item) => first + item)); } else if (event.ctrlKey || event.metaKey) { const selected = new Set(pane.selected); selected.has(index) ? selected.delete(index) : selected.add(index); pane.selected = selected; pane.anchor = index; } else { pane.selected = new Set([index]); pane.anchor = index; } showSelection(pane); }
function renderName(cell, entry) {
  const wrapper = document.createElement('span'); wrapper.className = 'filename';
  const dot = entry.type === 'file' ? entry.name.lastIndexOf('.') : -1;
  const split = dot > 0 && dot < entry.name.length - 1 ? dot : entry.name.length;
  const base = document.createElement('span'); base.className = 'filename-base'; base.textContent = entry.name.slice(0, split);
  const extension = document.createElement('span'); extension.className = 'filename-extension'; extension.textContent = entry.name.slice(split);
  wrapper.append(base, extension); cell.replaceChildren(wrapper);
  if (entry.symlink || !entry.accessible) cell.title = `${entry.name}${entry.symlink ? ' ↗' : ''}${entry.accessible ? '' : ' [unavailable]'}`;
  else cell.title = entry.name;
}
function nameEditor(host, name, label, isFolder) {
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

function wrapParent(pane, paths) {
  // selectedEntryPaths omits descendants of selected folders. Those still count as mixed parents.
  if (!paths.length || paths.length !== pane.selected.size) return null;
  const parent = path => path.substring(0, path.lastIndexOf('/'));
  const folder = parent(paths[0]);
  return paths.every(path => parent(path) === folder) ? folder : null;
}

function beginNewFolder(pane, root, openFolder, path, paths) {
  if (!pane.ready || pane.creating || pane.root !== root || pane.path !== openFolder) return;
  const siblings = path === openFolder ? pane.topEntries : pane.entries.find(entry => entry.path === path)?.children;
  if (!siblings) return;
  const scroll = pane.body.closest('.file-scroll');
  const previous = pane.body.querySelector('.entry.selected');
  const position = [scroll.scrollLeft, scroll.scrollTop];
  const names = new Set(siblings.map(item => item.name.toLowerCase()));
  let suggestion = 'New Folder';
  for (let n = 2; names.has(suggestion.toLowerCase()); n++) suggestion = 'New Folder ' + n;

  const anchor = paths.length ? previous : null;
  const row = pane.body.insertRow(anchor ? anchor.sectionRowIndex : -1);
  row.className = 'new-folder-row';
  const cell = row.insertCell();
  if (anchor) cell.style.paddingLeft = anchor.cells[0].style.paddingLeft;
  row.insertCell().textContent = '—';
  const {input, observer} = nameEditor(cell, suggestion, 'Folder name', true);
  if (paths.length) {
    const label = document.createElement('span');
    label.className = 'wrap-count';
    label.textContent = 'Wrap ' + paths.length + (paths.length === 1 ? ' item' : ' items');
    input.setAttribute('aria-label', label.textContent + ' in folder');
    cell.prepend(label);
  }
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
      if (transferRunning || savedJob()) throw new Error('Wait for the current transfer to finish.');
      pane.creating = true;
      input.disabled = true;
      const result = await postJSON('/api/mkdir', {root, path, name});
      if (!result.ok) throw new Error(result.error);
      clearUndo(pane);
      const restore = row.isConnected && (document.activeElement === document.body || document.activeElement === input);
      finish();
      if (paths.length) {
        try {
          await moveIntoNewFolder(pane, root, paths, join(path, name));
        } catch (error) {
          alert('The folder was created, but the move could not be confirmed. Check both locations. ' + error.message);
        }
      }
      if (!progressDialog.open && progressDialog.contains(document.activeElement)) document.activeElement.blur();
      for (const other of panes) {
        if (other.root !== root) continue;
        const focusNew = other === pane && restore && pane.path === openFolder && document.activeElement === document.body;
        if (focusNew) {
          pane.search.value = '';
          pane.search.parentElement.querySelector('.search-clear').hidden = true;
        }
        const refreshed = refreshPane(other);
        if (focusNew) restoreRenameFocus(pane, refreshed, join(path, name), false, false);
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

function beginRename(pane, host, root, path, name, isFolder) {
  if (transferRunning) return;
  if (!path || host.querySelector('.rename-input')) return;
  const row = host.closest('.tree-row, .entry');
  const sidebar = row.classList.contains('tree-row');
  const wasExpanded = row.getAttribute('aria-expanded') === 'true';
  const previous = [...host.childNodes];
  const {input, observer} = nameEditor(host, name, 'Rename', isFolder);
  let finished = false, committing = false;
  const cancel = (restoreFocus = true) => {
    if (finished) return;
    finished = true;
    observer.disconnect();
    host.replaceChildren(...previous);
    if (restoreFocus && row.isConnected) focusEntry(row);
  };
  input.addEventListener('click', event => event.stopPropagation());
  input.addEventListener('keydown', async event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); cancel(); return; }
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault(); const newName = input.value;
    if (newName === name) { cancel(); return; }
    if (!newName || newName === '.' || newName === '..' || /[\/\x00\n\r]/.test(newName)) { committing = true; alert('Enter a valid file or folder name.'); committing = false; input.focus(); return; }
    committing = true;
    input.disabled = true;
    try {
      clearUndo(pane);
      const result = await postJSON('/api/rename', {root, path, name:newName});
      if (!result.ok) throw new Error(result.error);
      finished = true; observer.disconnect(); const parts = path.split('/'); parts[parts.length - 1] = newName; const updated = parts.join('/');
      if (result.undoIdentity) {
        pane.undo = {kind:'rename', root, path:updated, original:path, name,
          undoExpected:result.undoIdentity, sidebar, wasExpanded};
      }
      const restore = row.isConnected && (document.activeElement === document.body || document.activeElement === input);
      refreshAfterRename(pane, root, path, updated, sidebar, wasExpanded, restore);
    } catch (error) { alert(`Unable to rename: ${error.message}`); input.disabled = false; committing = false; input.focus(); }
  });
  input.addEventListener('blur', () => { if (!input.disabled && !committing) cancel(false); });
}
function refreshAfterRename(pane, root, path, updated, sidebar, wasExpanded, restore) {
  const renamedPath = value => value === path || value.startsWith(path + '/') ? updated + value.slice(path.length) : value;
  if (fileClipboard?.root === root) setClipboard(root, fileClipboard.paths.map(renamedPath), fileClipboard.operation);
  for (const other of panes) {
    if (other.root !== root) continue;
    other.path = renamedPath(other.path);
    const refreshed = refreshPane(other, renamedPath);
    if (other === pane && restore) {
      restoreRenameFocus(pane, refreshed, updated, sidebar, wasExpanded);
    }
  }
}
async function restoreRenameFocus(pane, refreshed, path, sidebar, wasExpanded) {
  const generation = pane.loadGeneration;
  await refreshed;
  if (generation !== pane.loadGeneration || document.activeElement !== document.body) return;
  if (sidebar) {
    const branch = await findTreeBranch(pane, pane.root, path);
    if (!branch || generation !== pane.loadGeneration || document.activeElement !== document.body || branch.row.closest('[hidden]')) return;
    focusEntry(branch.row);
    if (wasExpanded) branch.expand().catch(() => {});
  } else {
    const index = pane.entries.findIndex(entry => entry.path === path);
    if (index < 0) return;
    const row = pane.entryRows[index];
    selectRow(pane, row, index, {});
    focusEntry(row);
  }
}
function isHiddenEntry(name) {
  return name.startsWith('.') || ['@eadir', '@tmp', '#recycle', '$recycle.bin', 'system volume information', 'autorun.inf'].includes(name.toLowerCase());
}
function navigationKey(event) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.target.closest('.rename-input')) return;
  if (!['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  return event.key;
}
function focusEntry(row) {
  row.focus({preventScroll:true});
  row.scrollIntoView({block:'nearest', inline:'nearest'});
}
function selectBranch(pane, row) {
  pane.root = row.dataset.root;
  pane.path = row.dataset.path;
  pane.select.value = encodeURIComponent(pane.root);
  pane.sidebar.querySelector('.tree-row.selected')?.classList.remove('selected');
  row.classList.add('selected');
  focusEntry(row);
  load(pane);
}
function addTreeBranch(pane, parent, root, path, label, depth = 0) {
  const wrap = document.createElement('div'); const row = document.createElement('button'); row.type = 'button'; row.className = 'tree-row'; row.style.paddingLeft = `${8 + depth * 12}px`;
  if (path && isHiddenEntry(label)) { wrap.classList.add('dotfile-branch'); wrap.hidden = !pane.showDotfiles; }
  row.dataset.root = root; row.dataset.path = path;
  markCut(row, root, path);
  const caret = document.createElement('span'); caret.className = 'caret'; caret.textContent = '▸'; const name = document.createElement('span'); name.className = 'tree-name'; name.textContent = label; row.append(caret, name); wrap.append(row); parent.append(wrap);
  if (path) enableDrag(row, pane, root, [path]);
  enableDrop(row, pane, root, path);
  row.setAttribute('aria-expanded', 'false');
  let children; let pending;
  function collapse() {
    children.hidden = true;
    caret.textContent = '▸';
    row.setAttribute('aria-expanded', 'false');
    remember(pane);
  }
  const branch = {row, async expand() {
    if (!children) {
      children = document.createElement('div'); children.className = 'tree-children'; children.hidden = true; wrap.append(children);
      pending = get(`/api/list?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`).then(data => {
        if (!pane.sidebar.contains(row)) return;
        data.entries.filter(entry => entry.type === 'directory' && entry.accessible).forEach(entry => addTreeBranch(pane, children, root, join(path, entry.name), entry.name, depth + 1));
      }).catch(error => { children.remove(); children = null; caret.textContent = '•'; throw error; });
    }
    await pending;
    if (!pane.sidebar.contains(row) || !children.hidden) return;
    children.hidden = false; caret.textContent = '▾'; row.setAttribute('aria-expanded', 'true');
    remember(pane);
  }};
  pane.branches.set(JSON.stringify([root, path]), branch);
  row.addEventListener('click', async () => {
    selectBranch(pane, row);
    if (children && !children.hidden) collapse();
    else { try { await branch.expand(); } catch {} }
  });
  row.addEventListener('keydown', event => {
    const key = navigationKey(event);
    if (!key) return;
    const open = children && !children.hidden;
    if (key === 'ArrowRight' && !open) {
      branch.expand().catch(error => { if (row.isConnected) pane.message.textContent = error.message; });
      return;
    }
    if (key === 'ArrowLeft' && open) { collapse(); return; }
    const visible = [...pane.sidebar.querySelectorAll('.tree-row')].filter(item => !item.closest('[hidden]'));
    const index = visible.indexOf(row);
    let next;
    if (key === 'ArrowLeft') next = wrap.parentElement.previousElementSibling?.closest('.tree-row');
    else if (key === 'ArrowRight') next = visible.find(item => children.contains(item));
    else next = visible[index + (key === 'ArrowUp' ? -1 : 1)];
    if (next) selectBranch(pane, next);
  });
  row.addEventListener('contextmenu', event => menuAt(event));
  row.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.repeat && path) { event.preventDefault(); event.stopPropagation(); beginRename(pane, name, root, path, label, true); } });
}
function renderTree(pane, roots) {
  pane.tree.replaceChildren();
  pane.branches.clear();
  const root = roots.find(root => root.name === pane.root);
  if (!root) return;
  addTreeBranch(pane, pane.tree, root.name, '', root.name);
  if (!pane.startup || pane.startup.tree.includes('')) {
    pane.branches.get(JSON.stringify([root.name, ''])).expand().catch(() => {});
  }
}
async function findTreeBranch(pane, root, path) {
  const generation = pane.loadGeneration;
  let current = '';
  for (const part of path ? path.split('/') : []) {
    const branch = pane.branches.get(JSON.stringify([root, current]));
    if (!branch) return;
    try { await branch.expand(); } catch { return; }
    if (pane.root !== root || generation !== pane.loadGeneration) return;
    current = join(current, part);
  }
  return pane.branches.get(JSON.stringify([root, current]));
}
async function revealTreePath(pane, root, path) {
  try {
    const branch = await findTreeBranch(pane, root, path);
    if (!branch || pane.root !== root || pane.path !== path) return;
    pane.sidebar.querySelectorAll('.tree-row.selected').forEach(item => item.classList.remove('selected'));
    branch.row.classList.add('selected');
    if (path && !pane.sidebar.hidden && document.activeElement !== branch.row) {
      const sidebarBox = pane.tree.getBoundingClientRect();
      const rowBox = branch.row.getBoundingClientRect();
      pane.tree.scrollTop += rowBox.top - sidebarBox.top - (pane.tree.clientHeight - rowBox.height) / 2;
    }
  } catch { /* Folder may have disappeared or become inaccessible. */ }
}
function updateLocations(pane, roots) {
  pane.roots = roots;
  const options = roots.map(root => {
    const option = document.createElement('option');
    option.value = encodeURIComponent(root.name);
    option.textContent = root.path.split('/').filter(Boolean).slice(-2).join('/');
    option.title = root.path;
    return option;
  });
  if (!roots.some(root => root.name === pane.root)) {
    const unavailable = new Option(pane.root + ' (unavailable)', encodeURIComponent(pane.root));
    unavailable.disabled = true;
    options.unshift(unavailable);
  }
  pane.select.replaceChildren(...options);
  pane.select.value = encodeURIComponent(pane.root);
}

async function refreshBoth() {
  try {
    const {roots} = await get('/api/roots');
    for (const pane of panes) {
      updateLocations(pane, roots);
      refreshPane(pane);
    }
  } catch (error) { alert(error.message); }
}

function makePane(roots, index) {
  const node = document.querySelector('#pane-template').content.firstElementChild.cloneNode(true); const pane = { node, roots, root: roots[index % roots.length].name, path: '', select: node.querySelector('select'), sidebar: node.querySelector('.sidebar'), tree: node.querySelector('.folder-tree'), message: node.querySelector('.message'), body: node.querySelector('tbody'), count: node.querySelector('.count'), entries: [], selected: new Set(), anchor: null, branches: new Map(), showDotfiles: false }; panes.push(pane);
  // Draft rows can appear between entries and must never count toward selection indexes.
  pane.entryRows = pane.body.getElementsByClassName('entry');
  const scroll = node.querySelector('.file-scroll');
  installPaneTools(pane, index);
  pane.startup = lastLocation(pane, index);
  if (pane.startup) {
    pane.root = pane.startup.name;
    pane.path = pane.startup.path;
  }
  installComparison(pane, panes, listEntries);
  installTyping(pane, scroll, index => {
    const row = pane.entryRows[index];
    selectRow(pane, row, index, {});
    focusEntry(row);
  });
  installBookmarks(pane, panes, (root, path) => {
    pane.root = root;
    pane.path = path;
    pane.select.value = encodeURIComponent(root);
    renderTree(pane, pane.roots);
    loadWithFirstFocus(pane);
  });
  function activatePane() {
    if (activePane === pane) return;
    activePane?.node.classList.remove('active-pane');
    activePane = pane;
    node.classList.add('active-pane');
  }
  if (!activePane) activatePane();
  node.addEventListener('focusin', activatePane);
  node.addEventListener('pointerdown', activatePane);
  scroll.tabIndex = -1;
  node.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey ||
        event.isComposing || event.target.closest('input, textarea, select, [contenteditable]') ||
        pane.sidebar.hidden) return;
    const inSidebar = pane.tree.contains(event.target);
    const inList = scroll.contains(event.target);
    if (!inSidebar && !inList) return;
    let target;
    if (inSidebar) {
      if (!pane.selected.size && pane.entries.length) selectRow(pane, pane.entryRows[0], 0, {});
      target = pane.entryRows[pane.selected.has(pane.anchor) ? pane.anchor : pane.selected.values().next().value] || scroll;
    } else {
      target = pane.sidebar.querySelector('.tree-row.selected') || pane.sidebar.querySelector('.tree-row');
    }
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    if (target === scroll) scroll.focus({preventScroll:true});
    else focusEntry(target);
  });
  scroll.addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
        event.target.closest('input, textarea, select, [contenteditable]') ||
        !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!pane.entries.length) return;
    const index = event.key === 'ArrowUp' ? 0 : pane.entries.length - 1;
    const row = pane.entryRows[index];
    selectRow(pane, row, index, {});
    focusEntry(row);
    const atStart = event.key === 'ArrowUp';
    if (scroll.classList.contains('list-view')) scroll.scrollLeft = atStart ? 0 : scroll.scrollWidth;
    else scroll.scrollTop = atStart ? 0 : scroll.scrollHeight;
  }, true);
  // Handle an empty selection before a focused row can step to its neighbour.
  scroll.addEventListener('keydown', event => {
    if (pane.selected.size || !pane.entries.length) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (!navigationKey(event)) return;
    const index = event.key === 'ArrowDown' ? 0 : pane.entries.length - 1;
    const row = pane.entryRows[index];
    selectRow(pane, row, index, {});
    focusEntry(row);
  }, true);
  let focusedBeforeEmptyClick = null;
  scroll.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.entry')) return;
    const focused = document.activeElement.closest('tr.entry');
    focusedBeforeEmptyClick = pane.body.contains(focused) && focused.classList.contains('selected') ? focused : null;
  });
  scroll.addEventListener('click', event => {
    if (event.target.closest('.entry')) return;
    if (scroll.classList.contains('list-view') && pane.selected.size) {
      const index = pane.selected.has(pane.anchor) ? pane.anchor : pane.selected.values().next().value;
      const row = focusedBeforeEmptyClick?.isConnected ? focusedBeforeEmptyClick : pane.entryRows[index];
      if (row) { row.focus({preventScroll:true}); return; }
    }
    scroll.focus({preventScroll:true});
  });
  enableDrop(scroll, pane, () => pane.root, () => pane.path);
  const views = document.createElement('div'); views.className = 'view-controls'; views.setAttribute('aria-label', 'File view');
  views.innerHTML = '<button type="button" class="toolbar-action view-detailed" title="Detailed view" aria-label="Detailed view" aria-pressed="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h2m3 0h11M4 12h2m3 0h11M4 18h2m3 0h11"/></svg></button><button type="button" class="toolbar-action view-list" title="List view" aria-label="List view" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h6M4 9h6M4 13h6M4 17h6M14 5h6M14 9h6M14 13h6M14 17h6"/></svg></button>';
  node.querySelector('.count').before(views);
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'toolbar-action reset-pane-widths';
  reset.title = 'Even split';
  reset.setAttribute('aria-label', reset.title);
  reset.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M9 10l-2 2 2 2m6-4 2 2-2 2"/></svg>';
  reset.addEventListener('click', resetPaneWidths);
  const single = document.createElement('button');
  single.type = 'button';
  single.className = 'toolbar-action single-pane-toggle';
  single.title = 'Single pane';
  single.setAttribute('aria-label', single.title);
  single.setAttribute('aria-pressed', 'false');
  single.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 9l-3 3 3 3m4-6 3 3-3 3"/></svg>';
  single.addEventListener('click', () => setSinglePane(single.getAttribute('aria-pressed') === 'true' ? null : pane));
  const search = document.createElement('div');
  search.className = 'folder-search';
  search.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="Search" aria-label="Search current folder" autocomplete="off"><button type="button" class="search-clear" aria-label="Clear search" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg></button>';
  const historyButton = document.createElement('button');
  historyButton.type = 'button';
  historyButton.className = 'toolbar-action history-toggle';
  historyButton.title = 'Transfer history';
  historyButton.setAttribute('aria-label', historyButton.title);
  historyButton.dataset.shortcutHint = 'H';
  historyButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.3 7M3 5v6h6M12 7v5l3 2"/></svg>';
  historyButton.onclick = showHistory;
  views.after(single, reset, search, historyButton);
  pane.search = search.querySelector('input');
  const clearSearch = search.querySelector('.search-clear');
  clearSearch.addEventListener('click', () => {
    pane.search.value = '';
    pane.search.dispatchEvent(new Event('input', {bubbles:true}));
    pane.search.focus();
  });
  pane.search.addEventListener('input', () => {
    clearSearch.hidden = !pane.search.value;
    renderFileEntries(pane);
    scroll.scrollTop = 0;
    scroll.scrollLeft = 0;
  });
  pane.search.addEventListener('keydown', event => {
    if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
      event.preventDefault();
      if (!pane.selected.size && pane.entries.length) selectRow(pane, pane.entryRows[0], 0, {});
      const index = pane.selected.has(pane.anchor) ? pane.anchor : pane.selected.values().next().value;
      const row = pane.entryRows[index];
      if (row) focusEntry(row);
      else scroll.focus({preventScroll:true});
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      pane.search.value = '';
      clearSearch.hidden = true;
      renderFileEntries(pane);
      if (pane.entries.length) {
        selectRow(pane, pane.entryRows[0], 0, {});
        focusEntry(pane.entryRows[0]);
      } else scroll.focus({preventScroll:true});
    } else if (event.key === 'ArrowDown' && !event.isComposing && pane.entries.length) {
      event.preventDefault();
      selectRow(pane, pane.entryRows[0], 0, {});
      focusEntry(pane.entryRows[0]);
    }
  });
  const divider = document.createElement('span'); divider.className = 'toolbar-divider'; divider.setAttribute('aria-hidden', 'true');
  views.before(divider);
  node.querySelector('.theme-button').onclick = () => {
    themesDialog.showModal();
    themesDialog.querySelector('input:checked').focus();
  };
  const dotfiles = node.querySelector('.dotfiles-toggle');
  dotfiles.addEventListener('click', () => {
    pane.showDotfiles = !pane.showDotfiles;
    dotfiles.setAttribute('aria-pressed', String(pane.showDotfiles));
    dotfiles.title = pane.showDotfiles ? 'Hide hidden and system items' : 'Show hidden and system items';
    dotfiles.setAttribute('aria-label', dotfiles.title);
    pane.sidebar.querySelectorAll('.dotfile-branch').forEach(branch => { branch.hidden = !pane.showDotfiles; });
    load(pane);
  });
  const detailed = views.querySelector('.view-detailed'), list = views.querySelector('.view-list');
  for (const [button, key] of [[reset, 'E'], [single, 'S'],
    [node.querySelector('.refresh'), 'R'], [node.querySelector('.sidebar-toggle'), 'Z'], [node.querySelector('.bookmark-button'), 'X']]) button.dataset.shortcutHint = key;
  const updateListRows = () => {
    if (!scroll.classList.contains('list-view')) return;
    const style = getComputedStyle(scroll);
    const height = scroll.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    pane.body.style.setProperty('--list-rows', Math.max(1, Math.floor(height / 32)));
  };
  const updateViewHint = isList => {
    for (const button of [detailed, list]) {
      const isTarget = button === (isList ? detailed : list);
      if (isTarget) button.dataset.shortcutHint = 'V';
      else delete button.dataset.shortcutHint;
    }
  };
  const setView = mode => {
    const isList = mode === 'list';
    updateViewHint(isList);
    scroll.classList.toggle('list-view', isList);
    detailed.setAttribute('aria-pressed', String(!isList));
    list.setAttribute('aria-pressed', String(isList));
    scroll.scrollLeft = 0; scroll.scrollTop = 0;
    updateListRows(); renderFileEntries(pane);
    if (!pane.selected.size && pane.entries.length) selectRow(pane, pane.entryRows[0], 0, {});
    const index = pane.selected.has(pane.anchor) ? pane.anchor : pane.selected.values().next().value;
    const row = pane.entryRows[index];
    if (row) focusEntry(row);
    else scroll.focus({preventScroll:true});
  };
  detailed.onclick = () => setView('detailed'); list.onclick = () => setView('list');
  if (pane.startup?.list) {
    scroll.classList.add('list-view');
    detailed.setAttribute('aria-pressed', 'false');
    list.setAttribute('aria-pressed', 'true');
  }
  updateViewHint(scroll.classList.contains('list-view'));
  new ResizeObserver(updateListRows).observe(scroll);
  const locationField = document.createElement('div');
  locationField.className = 'location-field';
  locationField.dataset.shortcutHint = index === 0 ? '[' : ']';
  pane.select.before(locationField);
  locationField.append(pane.select);
  updateLocations(pane, roots);
  pane.select.onchange = () => { pane.root = decodeURIComponent(pane.select.value); pane.path = ''; renderTree(pane, pane.roots); load(pane); };
  node.querySelector('.sidebar-toggle').onclick = event => {
    const wasFocused = pane.sidebar.contains(document.activeElement);
    pane.sidebar.hidden = !pane.sidebar.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!pane.sidebar.hidden));
    if (!pane.sidebar.hidden) revealTreePath(pane, pane.root, pane.path);
    else if (wasFocused) {
      if (!pane.selected.size && pane.entries.length) selectRow(pane, pane.entryRows[0], 0, {});
      const index = pane.selected.has(pane.anchor) ? pane.anchor : pane.selected.values().next().value;
      const row = pane.entryRows[index];
      if (row) focusEntry(row);
      else scroll.focus({preventScroll:true});
    }
  };
  node.querySelector('.file-scroll').addEventListener('contextmenu', event => { if (!event.target.closest('.entry')) menuAt(event, true); });
  function goToParent(focusFirst = false) {
    if (!pane.path) return;
    pane.path = pane.path.split('/').slice(0, -1).join('/');
    scroll.focus({preventScroll:true});
    if (focusFirst) loadWithFirstFocus(pane); else load(pane);
  }
  node.querySelector('.up').onclick = () => goToParent();
  scroll.addEventListener('keydown', event => {
    if (event.key !== 'ArrowUp' || !(event.metaKey || event.ctrlKey) || (event.metaKey && event.ctrlKey) || event.altKey || event.shiftKey ||
        event.isComposing || event.target.closest('.rename-input')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) goToParent(true);
  });
  node.querySelector('.refresh').onclick = refreshBoth; renderTree(pane, roots); return pane;
}
function selectedEntryPaths(pane, indices = [...pane.selected]) {
  const paths = indices.sort((a, b) => a - b).map(index => pane.entries[index].path);
  const selected = new Set(paths);
  return paths.filter(path => {
    for (let slash = path.indexOf('/'); slash >= 0; slash = path.indexOf('/', slash + 1)) {
      if (selected.has(path.slice(0, slash))) return false;
    }
    return true;
  });
}
function navigateFiles(event, pane, index, entry, row, detailed) {
  const key = navigationKey(event);
  if (!key) return;
  const rows = pane.entryRows;
  let next = index;
  if (key === 'ArrowDown') next++;
  else if (key === 'ArrowUp') next--;
  else if (!detailed && (key === 'ArrowRight' || key === 'ArrowLeft')) {
    const rowsPerColumn = Math.max(1, parseInt(pane.body.style.getPropertyValue('--list-rows'), 10) || 1);
    if (key === 'ArrowLeft') {
      if (index < rowsPerColumn) return;
      next = index - rowsPerColumn;
    } else {
      const nextColumn = (Math.floor(index / rowsPerColumn) + 1) * rowsPerColumn;
      if (nextColumn >= pane.entries.length) return;
      next = Math.min(index + rowsPerColumn, pane.entries.length - 1);
    }
  } else if (key === 'ArrowRight' ? !entry.expanded : entry.expanded) {
    const arrow = row.querySelector('.folder-disclosure');
    if (!arrow) return;
    if (!pane.selected.has(index)) selectRow(pane, row, index, {});
    row.focus({preventScroll:true});
    arrow.click();
    return;
  } else if (key === 'ArrowRight') {
    if (pane.entries[index + 1]?.depth !== entry.depth + 1) return;
    next++;
  } else {
    if (!entry.depth) return;
    while (next > 0 && pane.entries[next].depth >= entry.depth) next--;
  }
  if (!rows[next]) return;
  selectRow(pane, rows[next], next, event);
  focusEntry(rows[next]);
}
function renderFileEntries(pane) {
  const focusedRow = document.activeElement.closest('tr.entry');
  const focused = pane.body.contains(focusedRow) ? pane.entries[focusedRow.entryIndex] : null;
  const anchor = pane.entries[pane.anchor];
  const selectedPaths = new Set([...pane.selected].map(index => pane.entries[index]?.path));
  const detailed = !pane.node.querySelector('.file-scroll').classList.contains('list-view');
  const entries = [];
  function append(items) {
    for (const entry of items) {
      entries.push(entry);
      if (detailed && entry.expanded && entry.children) append(entry.children);
    }
  }
  const query = pane.search.value.trim().toLocaleLowerCase();
  append((pane.topEntries || []).filter(entry => entry.name.toLocaleLowerCase().includes(query)));
  pane.entries = entries;
  pane.selected = new Set(entries.flatMap((entry, index) => selectedPaths.has(entry.path) ? [index] : []));
  pane.anchor = anchor && entries.includes(anchor) ? entries.indexOf(anchor) : null;
  pane.body.replaceChildren();
  entries.forEach((entry, index) => {
    const row = document.createElement('tr');
    row.className = 'entry';
    row.entryIndex = index;
    markCut(row, pane.root, entry.path);
    row.classList.toggle('selected', pane.selected.has(index));
    row.tabIndex = 0;
    const cell = document.createElement('td');
    cell.className = entry.type === 'directory' ? 'folder' : '';
    cell.style.paddingLeft = `${10 + (detailed ? entry.depth * 18 : 0)}px`;
    renderName(cell, entry);
    if (detailed && entry.type === 'directory' && entry.accessible && !entry.symlink) {
      const arrow = document.createElement('button');
      arrow.type = 'button';
      arrow.className = 'folder-disclosure caret';
      arrow.textContent = entry.expanded ? '▾' : '▸';
      arrow.setAttribute('aria-label', `${entry.expanded ? 'Collapse' : 'Expand'} ${entry.name}`);
      arrow.setAttribute('aria-expanded', String(Boolean(entry.expanded)));
      arrow.addEventListener('mousedown', event => event.stopPropagation());
      arrow.addEventListener('dragstart', event => { event.preventDefault(); event.stopPropagation(); });
      arrow.addEventListener('dblclick', event => event.stopPropagation());
      arrow.addEventListener('click', async event => {
        event.stopPropagation();
        if (entry.loading) return;
        if (document.activeElement === arrow) row.focus({preventScroll:true});
        if (entry.expanded) { entry.expanded = false; renderFileEntries(pane); return; }
        const generation = pane.loadGeneration;
        entry.loading = true; arrow.disabled = true;
        try {
          if (!entry.children) {
            const children = await listEntries(pane, entry.path, entry.depth + 1);
            if (generation !== pane.loadGeneration) return;
            entry.children = children;
          }
          entry.expanded = true;
          renderFileEntries(pane);
        } catch (error) { if (generation === pane.loadGeneration) pane.message.textContent = error.message; }
        finally { entry.loading = false; arrow.disabled = false; }
      });
      cell.querySelector('.filename').prepend(arrow);
    }
    const size = document.createElement('td'); size.textContent = fmtSize(entry.size);
    row.append(cell, size);
    row.addEventListener('mousedown', event => {
      if (event.ctrlKey || event.shiftKey || event.metaKey) {
        event.preventDefault();
        row.focus({preventScroll:true});
      }
      delete row.dataset.controlSelected;
      if (event.button === 0 && event.ctrlKey && !event.metaKey) {
        selectRow(pane, row, index, event); row.dataset.controlSelected = 'true';
      }
    });
    row.addEventListener('click', event => {
      if (row.dataset.controlSelected) { delete row.dataset.controlSelected; return; }
      selectRow(pane, row, index, event);
    });
    function openFolder(focusFirst = false) {
      if (entry.type === 'file' && entry.accessible && !entry.symlink) {
        const media = new Set(['mp4','m4v','mov','mkv','avi','webm','mpg','mpeg','ts','m2ts','wmv','mp3','m4a','aac','flac','wav','aiff','aif','ogg','opus']);
        const extension = entry.name.split('.').pop().toLowerCase();
        if (!entry.name.includes('.') || !media.has(extension)) return;
        const root = pane.roots.find(item => item.name === pane.root);
        if (!root?.mediaShare) { alert('This location has no SMB share mapping for the Mac media opener.'); return; }
        const url = new URL('duostation-open://open');
        url.search = 'share=' + encodeURIComponent(root.mediaShare) +
          '&path=' + encodeURIComponent(join(root.mediaBase, entry.path));
        // Navigating DSM's iframe to a custom protocol replaces it with a CSP error.
        // Dispatch directly from the user gesture and leave both DSM and the pane intact.
        const link = document.createElement('a');
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.append(link);
        try { link.click(); } finally { link.remove(); }
        return;
      }
      if (entry.type !== 'directory' || !entry.accessible) return;
      pane.path = entry.path;
      pane.node.querySelector('.file-scroll').focus({preventScroll:true});
      if (focusFirst) loadWithFirstFocus(pane); else load(pane);
    }
    row.addEventListener('dblclick', event => {
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey) openFolder();
    });
    row.addEventListener('contextmenu', event => {
      if (event.ctrlKey) { event.preventDefault(); return; }
      menuAt(event);
    });
    row.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' && (event.metaKey || event.ctrlKey) && !(event.metaKey && event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) openFolder(true);
        return;
      }
      navigateFiles(event, pane, index, entry, row, detailed);
      if (event.key === 'Enter' && !event.repeat && !event.target.closest('button,.rename-input')) {
        event.preventDefault(); beginRename(pane, cell, pane.root, entry.path, entry.name, entry.type === 'directory');
      }
    });
    enableDrag(row, pane, pane.root, () => selectedEntryPaths(pane, pane.selected.has(index) ? [...pane.selected] : [index]));
    if (entry.type === 'directory' && entry.accessible && !entry.symlink) enableDrop(row, pane, pane.root, entry.path);
    else {
      row.addEventListener('dragover', event => event.stopPropagation());
      row.addEventListener('drop', event => { event.preventDefault(); event.stopPropagation(); });
    }
    pane.body.append(row);
  });
  paintComparison(pane);
  remember(pane);
  if (focused && entries.includes(focused)) focusEntry(pane.entryRows[entries.indexOf(focused)]);
  updateCount(pane);
}
function loadWithFirstFocus(pane) {
  const scroll = pane.node.querySelector('.file-scroll');
  const pending = load(pane);
  const generation = pane.loadGeneration;
  pending.then(() => {
    if (generation !== pane.loadGeneration || document.activeElement !== scroll || !pane.entries.length) return;
    selectRow(pane, pane.entryRows[0], 0, {});
    focusEntry(pane.entryRows[0]);
  });
}
function refreshPane(pane, mapPath = path => path) {
  const expanded = new Set(pane.entries.filter(entry => entry.expanded).map(entry => mapPath(entry.path)));
  renderTree(pane, pane.roots);
  return load(pane, expanded);
}
async function listEntries(pane, path, depth, generation) {
  const data = await get(`/api/list?root=${encodeURIComponent(pane.root)}&path=${encodeURIComponent(path)}`);
  if (!depth && generation === pane.loadGeneration) pane.folderStatus(data);
  return data.entries.filter(item => pane.showDotfiles || !isHiddenEntry(item.name))
    .map(item => ({...item, path:join(path, item.name), depth}));
}
async function load(pane, expanded = new Set()) {
  stopComparison();
  pane.ready = false;
  updateBookmarks(pane);
  comparisonReady(panes);
  const startup = pane.startup;
  pane.startup = null;
  pane.restoring = Boolean(startup);
  if (startup) expanded = startup.files;
  pane.resetStatus();
  const scroll = pane.node.querySelector('.file-scroll');
  const scrollTop = expanded.size ? scroll.scrollTop : 0;
  const locationKey = JSON.stringify([pane.root, pane.path]);
  if (pane.searchLocation !== locationKey) {
    pane.search.value = '';
    pane.search.parentElement.querySelector('.search-clear').hidden = true;
    pane.searchLocation = locationKey;
  }
  const generation = (pane.loadGeneration || 0) + 1;
  pane.loadGeneration = generation;
  pane.message.textContent = ''; pane.selected = new Set(); pane.anchor = null;
  pane.topEntries = []; pane.entries = [];
  pane.body.innerHTML = '<tr><td class="muted" colspan="2">Loading…</td></tr>';
  const requestedRoot = pane.root, requestedPath = pane.path;
  async function readBranch(path, depth) {
    const entries = await listEntries(pane, path, depth, generation);
    if (generation !== pane.loadGeneration) return [];
    await Promise.all(entries.filter(item => expanded.has(item.path) &&
      item.type === 'directory' && item.accessible && !item.symlink).map(async item => {
      try {
        item.children = await readBranch(item.path, depth + 1);
        item.expanded = true;
      } catch (error) {
        if (generation === pane.loadGeneration) pane.message.textContent = `${item.path}: ${error.message}`;
      }
    }));
    return entries;
  }
  try {
    const entries = await readBranch(requestedPath, 0);
    if (generation !== pane.loadGeneration) return;
    pane.topEntries = entries;
    pane.ready = true;
    updateBookmarks(pane);
    comparisonReady(panes);
    renderFileEntries(pane);
    scroll.scrollTop = scrollTop;
    await revealTreePath(pane, requestedRoot, requestedPath);
    if (startup && generation === pane.loadGeneration) {
      for (const path of startup.tree) {
        if (!path) continue;
        const branch = pane.branches.get(JSON.stringify([requestedRoot, path]));
        try { await branch?.expand(); } catch { /* A saved branch may no longer exist. */ }
        if (generation !== pane.loadGeneration) return;
      }
      pane.restoring = false;
      remember(pane);
    }
  } catch (error) {
    if (generation !== pane.loadGeneration) return;
    pane.restoring = false;
    if (startup && requestedPath) {
      pane.path = '';
      renderTree(pane, pane.roots);
      return load(pane);
    }
    pane.body.replaceChildren(); pane.message.textContent = error.message; updateCount(pane);
  }
}
get('/api/roots').then(data => { if (!data.roots.length) throw new Error('No approved folders configured.'); const left = makePane(data.roots, 0); document.querySelector('#panes').append(left.node); const right = makePane(data.roots, 1); installSplitter(left.node, right.node); document.querySelector('#panes').append(right.node); load(left); load(right); }).catch(error => { document.querySelector('#panes').textContent = error.message; });

const pendingTransfer = savedJob();
if (pendingTransfer) {
  transferWithProgress(null, pendingTransfer).then(result => {
    reportResults(result);
    panes.forEach(item => refreshPane(item));
  }).catch(error => { console.error(error); });
}
