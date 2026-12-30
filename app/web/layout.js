export const panes = [];
function setSinglePane(visiblePane) {
  document.querySelector('#panes').classList.toggle('single-pane', !!visiblePane);
  for (const pane of panes) {
    pane.node.hidden = !!visiblePane && pane !== visiblePane;
    pane.node.querySelector('.single-pane-toggle').setAttribute('aria-pressed', String(pane === visiblePane));
  }
}
function resetPaneWidths() {
  setSinglePane(null);
  for (const pane of panes) pane.node.style.flex = '1 1 0px';
}
function installSplitter(left, right) {
  const splitter = document.createElement('div');
  splitter.className = 'splitter';
  splitter.setAttribute('role', 'separator');
  splitter.setAttribute('aria-orientation', 'vertical');
  splitter.title = 'Drag to resize · Double-click to reset';
  splitter.addEventListener('dblclick', resetPaneWidths);
  const container = document.querySelector('#panes');
  container.append(splitter);
  let active = false;
  splitter.addEventListener('mousedown', event => {
    active = true;
    splitter.classList.add('dragging');
    event.preventDefault();
  });
  document.addEventListener('mousemove', event => {
    if (!active) return;
    const bounds = container.getBoundingClientRect();
    const size = Math.max(260, Math.min(bounds.width - 270, event.clientX - bounds.left));
    left.style.flex = `0 0 ${size}px`;
    right.style.flex = '1 1 0';
  });
  document.addEventListener('mouseup', () => {
    active = false;
    splitter.classList.remove('dragging');
  });
}
export {setSinglePane, resetPaneWidths, installSplitter};
