import {apiFetch} from './session.js';
import {fmtSize} from './transfers.js';

function installResize(pane, index) {
  const handle = pane.node.querySelector('.tree-divider');
  const container = handle.parentElement;
  const sidebar = pane.node.querySelector('.sidebar');
  const storageKey = 'duostation.sidebar.' + index;
  let preferred = 240;
  try {
    const saved = Number(localStorage.getItem(storageKey));
    if (saved >= 100 && Number.isFinite(saved)) preferred = saved;
  } catch { /* The size still applies for this window. */ }
  function fit() {
    if (!container.clientWidth) return;
    const max = Math.max(100, container.clientWidth - 160);
    const size = Math.min(max, Math.max(100, preferred));
    sidebar.style.flexBasis = size + 'px';
    handle.setAttribute('aria-valuemax', max);
    handle.setAttribute('aria-valuenow', size);
    return size;
  }
  function save() {
    try { localStorage.setItem(storageKey, preferred); } catch { /* Storage disabled. */ }
  }
  function resize(value) {
    preferred = value;
    preferred = fit() || 240;
  }
  let start;
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    handle.setPointerCapture(event.pointerId);
    start = {x:event.clientX, width:sidebar.offsetWidth};
    handle.classList.add('dragging');
    event.preventDefault();
  });
  handle.addEventListener('pointermove', event => {
    if (start && handle.hasPointerCapture(event.pointerId)) resize(start.width + event.clientX - start.x);
  });
  handle.addEventListener('lostpointercapture', () => {
    start = null;
    handle.classList.remove('dragging');
    save();
  });
  handle.ondblclick = () => { resize(240); save(); };
  handle.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowLeft','ArrowRight','Home'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    resize(event.key === 'Home' ? 240 : sidebar.offsetWidth + (event.key === 'ArrowLeft' ? -10 : 10));
    save();
  };
  new ResizeObserver(fit).observe(container);
}

async function readSize(root, paths, signal) {
  const response = await apiFetch('/api/size', {method:'POST',signal,
    headers:{'Content-Type':'application/json'},body:JSON.stringify({root, paths})});
  const data = await response.json();
  if (!response.ok || !Number.isFinite(data.size)) throw new Error(data.error || 'Size unavailable');
  return data.size;
}

function installStatus(pane) {
  const folder = pane.node.querySelector('.folder-total');
  const selected = pane.node.querySelector('.selected-total');
  const free = pane.node.querySelector('.disk-free');
  let selectionTimer, selectionRequest, folderTimer, folderRequest;

  function calculate() {
    clearTimeout(folderTimer);
    folderRequest?.abort();
    const request = folderRequest = new AbortController();
    folder.textContent = 'Folder · Calculating…';
    folder.disabled = true;
    readSize(pane.root, [pane.path], request.signal).then(size => {
      if (!request.signal.aborted) folder.textContent = 'Folder · ' + fmtSize(size);
    }).catch(error => {
      if (request.signal.aborted) return;
      folder.textContent = 'Retry folder size';
      folder.title = error.message;
    }).finally(() => {
      if (!request.signal.aborted) folder.disabled = false;
    });
  }
  folder.onclick = calculate;
  pane.resetStatus = () => {
    clearTimeout(folderTimer);
    clearTimeout(selectionTimer);
    folderRequest?.abort();
    selectionRequest?.abort();
    selected.textContent = free.textContent = folder.textContent = '';
    folder.disabled = true;
  };
  pane.folderStatus = data => {
    free.textContent = Number.isFinite(data.free) ? fmtSize(data.free) + ' free' : 'Free space unavailable';
    folder.disabled = false;
    folder.title = 'Calculate total size including subfolders';
    if (data.entries.every(e => e.type === 'file' && Number.isFinite(e.size) && !e.symlink)) {
      folder.textContent = 'Folder · ' + fmtSize(data.entries.reduce((sum,e) => sum + e.size, 0));
    } else {
      folder.textContent = 'Calculate folder size';
      if (pane.path) folderTimer = setTimeout(calculate, 450);
    }
  };
  pane.selectionStatus = paths => {
    clearTimeout(selectionTimer);
    selectionRequest?.abort();
    selected.textContent = '';
    if (!paths.length) return;
    const wanted = new Set(paths);
    const folders = [];
    let size = 0;
    for (const entry of pane.entries) {
      if (!wanted.has(entry.path)) continue;
      if (entry.symlink || !entry.accessible) { selected.textContent = 'Selection unavailable'; return; }
      if (entry.type === 'directory') folders.push(entry.path);
      else if (Number.isFinite(entry.size)) size += entry.size;
      else { selected.textContent = 'Size unavailable'; return; }
    }
    const show = bytes => { selected.textContent = fmtSize(bytes) + ' selected'; };
    if (!folders.length) { show(size); return; }
    selected.textContent = 'Selection · Calculating…';
    const request = selectionRequest = new AbortController();
    selectionTimer = setTimeout(async () => {
      try {
        const bytes = await readSize(pane.root, folders, request.signal);
        if (!request.signal.aborted) show(size + bytes);
      } catch {
        if (!request.signal.aborted) selected.textContent = 'Selection size unavailable';
      }
    }, 400);
  };
}

const preview = document.querySelector('#quick-look');
const content = preview.querySelector('.preview-content');
let currentRequest, objectURL;
function clearPreview() {
  currentRequest?.abort();
  content.replaceChildren();
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = null;
}
preview.addEventListener('close', clearPreview);
preview.querySelector('button').onclick = () => preview.close();
preview.onkeydown = event => {
  if (event.key === ' ') {
    event.preventDefault();
    if (!event.repeat) preview.close();
  }
};

async function quickLook(root, entry) {
  clearPreview();
  const request = currentRequest = new AbortController();
  preview.querySelector('h2').textContent = entry.name;
  content.textContent = 'Loading preview…';
  preview.showModal();
  try {
    const response = await apiFetch('/api/preview', {method:'POST',signal:request.signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({root,path:entry.path})});
    if (!response.ok) throw new Error((await response.json()).error || 'Preview unavailable.');
    const type = response.headers.get('X-Preview-Type');
    const data = await response.arrayBuffer();
    if (request.signal.aborted || !preview.open) return;
    let view;
    if (type === 'text/plain') {
      view = document.createElement('pre');
      view.tabIndex = 0;
      view.textContent = new TextDecoder().decode(data);
    } else if (type === 'application/pdf' || /^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(type)) {
      view = document.createElement(type === 'application/pdf' ? 'iframe' : 'img');
      view.title = entry.name;
      view.onerror = () => { if (view.isConnected) content.textContent = 'Unable to display this file.'; };
      objectURL = URL.createObjectURL(new Blob([data], {type}));
      view.src = objectURL;
    } else throw new Error('Preview unavailable.');
    content.replaceChildren(view);
  } catch (error) {
    if (!request.signal.aborted) content.textContent = error.message;
  }
}

export function installPaneTools(pane, index) {
  installResize(pane, index);
  installStatus(pane);
  pane.node.querySelector('.file-scroll').addEventListener('keydown', event => {
    if (event.key !== ' ' || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey ||
        event.isComposing || event.target.closest('button, input, textarea, [contenteditable]')) return;
    const row = event.target.closest('tr.entry');
    const entry = pane.entries[row ? row.entryIndex : pane.selected.values().next().value];
    if (entry?.type !== 'file' || entry.symlink || !entry.accessible) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) quickLook(pane.root,entry);
  });
}
