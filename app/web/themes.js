const themesDialog = document.querySelector('#themes-dialog');
const themeKey = 'duostation.theme';
const themeInputs = [...themesDialog.querySelectorAll('input')];
let savedTheme;
try { savedTheme = localStorage.getItem(themeKey); } catch { /* Storage may be restricted. */ }
const currentTheme = themeInputs.find(input => input.value === savedTheme) || themeInputs.find(input => input.value === 'forest');
currentTheme.checked = true;
document.documentElement.dataset.theme = currentTheme.value;
for (const input of themeInputs) {
  const preview = document.querySelector('#theme-preview').content.firstElementChild.cloneNode(true);
  preview.dataset.theme = input.value;
  const paneId = 'preview-' + input.value;
  preview.querySelector('g').id = paneId;
  preview.querySelector('use').setAttribute('href', '#' + paneId);
  input.before(preview);
  input.addEventListener('change', () => {
    document.documentElement.dataset.theme = input.value;
    try { localStorage.setItem(themeKey, input.value); } catch { /* Keep the session theme. */ }
  });
}
const themeGrid = themesDialog.querySelector('.theme-grid');
themeGrid.addEventListener('keydown', event => {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    event.stopPropagation();
    themesDialog.querySelector('.shortcuts-close').click();
    return;
  }
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  const columns = getComputedStyle(themeGrid).gridTemplateColumns.split(' ').length;
  const index = themeInputs.findIndex(input => input.checked);
  const column = index % columns;
  const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns};
  if ((event.key === 'ArrowLeft' && column === 0) ||
      (event.key === 'ArrowRight' && column === columns - 1)) return;
  const next = themeInputs[index + step[event.key]];
  if (!next) return;
  next.focus({preventScroll: true});
  next.click();
  next.parentElement.scrollIntoView({block: 'nearest'});
});
const shortcutsDialog = document.querySelector('#shortcuts-dialog');
for (const dialog of [shortcutsDialog, themesDialog]) {
  dialog.querySelector('.shortcuts-close').addEventListener('click', () => {
    dialog.close();
    // When opened from the page body, the browser may leave focus on the hidden button.
    if (!dialog.open && dialog.contains(document.activeElement)) document.activeElement.blur();
  });
}
export {themesDialog, shortcutsDialog};
