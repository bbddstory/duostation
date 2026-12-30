import {configureDiagnostics, diagnosticReport, clearDiagnostics} from './diagnostics.js';
import {applyPreferences, exportPreferences, parsePreferences, maxBytes} from './preferences.js';
import {transferRunning, savedJob} from './transfers.js';

const dialog = document.querySelector('#maintenance');
const find = selector => dialog.querySelector(selector);
const version = find('summary span').textContent;
const filePicker = find('#preferences-file');
const message = find('#preferences-message');
const review = find('#import-review');
let pending;
let generation = 0;

function resetImport() {
  generation++;
  pending = null;
  filePicker.value = '';
  message.textContent = '';
  review.hidden = true;
}

document.addEventListener('click', event => {
  if (event.target.closest('.maintenance-button')) dialog.showModal();
});
find('.shortcuts-close').onclick = () => dialog.close();
dialog.addEventListener('close', resetImport);

function download(label, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
  if (label === 'preferences' && blob.size > maxBytes) throw new Error('Preferences exceed the 2 MB backup limit.');
  const link = document.createElement('a');
  link.download = 'DuoStation-' + label + '-' + version + '.json';
  link.href = URL.createObjectURL(blob);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

find('#export-settings').onclick = () => {
  try {
    download('preferences', exportPreferences(version));
  } catch {
    message.textContent = 'Could not export preferences. Check browser storage and the 2 MB limit.';
  }
};
find('#import-settings').onclick = () => {
  resetImport();
  filePicker.click();
};
find('#cancel-import').onclick = resetImport;
filePicker.onchange = async () => {
  const file = filePicker.files[0];
  if (!file) return;
  resetImport();
  const attempt = generation;
  if (file.size > maxBytes) {
    message.textContent = 'Choose a preferences file smaller than 2 MB.';
    return;
  }
  try {
    const text = await file.text();
    if (generation !== attempt) return;
    pending = parsePreferences(text);
    const count = pending.bookmarks.length;
    const theme = [...document.querySelectorAll('#themes-dialog input')].find(input => input.value === pending.theme);
    const label = theme.closest('label')?.textContent.trim() || pending.theme;
    review.querySelector('p').textContent = 'Replace this browser’s settings with the ' + label +
      ' theme, ' + count + (count === 1 ? ' bookmark' : ' bookmarks') +
      ' and both pane settings? DuoStation will reload. Files on disk stay unchanged.';
    review.hidden = false;
    find('#cancel-import').focus();
  } catch {
    if (generation === attempt) message.textContent = 'Choose a valid DuoStation preferences file (format 1).';
  }
};
find('#apply-settings').onclick = () => {
  if (!pending) return;
  if (transferRunning || savedJob()) {
    message.textContent = 'Finish or reconnect to the current transfer before importing preferences.';
    return;
  }
  try {
    applyPreferences(pending);
    resetImport();
    location.reload();
  } catch {
    message.textContent = 'Unable to save preferences. Check browser storage and try again.';
  }
};

const toggle = find('#log-toggle');
toggle.checked = false;
function updateLog(count) {
  find('#log-size').textContent = count + ' / 200 events';
  find('#download-log').disabled = find('#clear-log').disabled = count === 0;
}
toggle.onchange = () => {
  configureDiagnostics(toggle.checked, updateLog);
  document.body.classList.toggle('logging', toggle.checked);
  for (const button of document.querySelectorAll('.maintenance-button')) {
    button.title = toggle.checked ? 'Maintenance · Recording diagnostics' : 'Maintenance';
  }
};
find('#clear-log').onclick = clearDiagnostics;
find('#download-log').onclick = () => download('diagnostics', diagnosticReport(version));
