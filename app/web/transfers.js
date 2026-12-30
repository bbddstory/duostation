import {traceResult} from './diagnostics.js';
import {apiFetch, postJSON, SessionExpired} from './session.js';
function fmtSize(bytes) {
  if (bytes == null) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) {
    bytes /= 1024;
    i++;
  }
  return bytes.toFixed(i === 0 ? 0 : i >= 4 ? 2 : 1) + ' ' + units[i];
}
const progressDialog = document.querySelector('#transfer-progress');
const resumeProgress = document.querySelector('#resume-progress');
resumeProgress.addEventListener('click', () => {
  resumeProgress.hidden = true;
  progressDialog.showModal();
});
const progressBar = progressDialog.querySelector('progress');
const progressItem = progressDialog.querySelector('.transfer-item');
const progressDetail = progressDialog.querySelector('.transfer-detail');
const progressCancel = progressDialog.querySelector('.transfer-cancel');
const progressTitle = progressDialog.querySelector('h2');
const progressClose = progressDialog.querySelector('.transfer-close');
const rateLabel = progressDialog.querySelector('.transfer-rate');
const conflictPanel = progressDialog.querySelector('.transfer-conflict');

function rateTracker() {
  let key, samples = [];
  return status => {
    const next = JSON.stringify([status.item,status.current,status.phase,status.total]);
    const {processed,total} = status;
    rateLabel.hidden = true;
    if (status.finished || !Number.isFinite(processed) || !(total > processed) || processed < 0) {
      samples = [];
      return;
    }
    const now = performance.now() / 1000;
    if (next !== key || processed < samples.at(-1)?.bytes) samples = [];
    key = next;
    samples.push({time:now, bytes:processed});
    while (samples.length > 1 && now - samples[0].time > 8) samples.shift();
    const seconds = now - samples[0].time;
    if (seconds < .5) return;
    const speed = (processed - samples[0].bytes) / seconds;
    if (!speed) return;
    const left = Math.ceil((total - processed) / speed);
    const eta = left < 60 ? left + 's' : left < 3600 ? Math.floor(left/60) + 'm ' + left%60 + 's'
      : Math.floor(left/3600) + 'h ' + Math.floor(left%3600/60) + 'm';
    rateLabel.textContent = fmtSize(speed) + '/s · About ' + eta + ' left for this item';
    rateLabel.hidden = false;
  };
}

function displayConflict(job, choice) {
  conflictPanel.hidden = !choice;
  resumeProgress.textContent = choice ? 'Resolve transfer conflict' : 'Show transfer progress';
  if (!choice || conflictPanel.dataset.id === choice.id) return;
  conflictPanel.dataset.id = choice.id;
  const all = conflictPanel.querySelector('input');
  const error = conflictPanel.querySelector('[role=alert]');
  const buttons = [...conflictPanel.querySelectorAll('button')];
  all.checked = false;
  error.textContent = '';
  const explanation = !choice.canReplace ? 'Replacement is unavailable for this item.' :
    choice.folder ? 'Replace removes the entire existing item, including any files only in the destination folder.' :
    'Replace removes the existing item. Applying this to all also replaces whole folders.';
  conflictPanel.querySelector('.conflict-description').textContent =
    'Rename keeps both and saves the incoming item as “' + choice.alternative + '”. ' + explanation;
  function enable() {
    for (const button of buttons) button.disabled = button.dataset.choice === 'replace' && !choice.canReplace;
  }
  enable();
  for (const button of buttons) {
    button.onclick = async () => {
      buttons.forEach(item => { item.disabled = true; });
      try {
        await postJSON('/api/transfer/resolve', {job, id:choice.id, action:button.dataset.choice, applyAll:all.checked});
      } catch (e) {
        if (conflictPanel.dataset.id !== choice.id) return;
        error.textContent = e.message;
        enable();
      }
    };
  }
}

let transferRunning = false;
progressDialog.addEventListener('cancel', event => { if (transferRunning) event.preventDefault(); });
progressClose.addEventListener('click', () => progressDialog.close());
const activeTransferKey = 'duostation-active-transfer';
let memoryJob;
function savedJob() {
  try { return localStorage.getItem(activeTransferKey); } catch { return memoryJob; }
}
function saveJob(job) {
  memoryJob = job;
  try {
    if (job) localStorage.setItem(activeTransferKey, job);
    else localStorage.removeItem(activeTransferKey);
  } catch { /* Transfers still work when storage is disabled. */ }
}
function forgetTransfer(job) {
  if (savedJob() === job) saveJob(null);
}
async function watchTransfer(job, operation = null) {
  let cancelling = false;
  const showRate = rateTracker();
  rateLabel.hidden = true;
  delete conflictPanel.dataset.id;
  displayConflict(job, null);
  progressTitle.textContent = operation === 'move' ? 'Move in progress' : operation === 'copy' ? 'Copy in progress' : 'Transfer in progress';
  progressCancel.hidden = true;
  progressCancel.disabled = false;
  progressCancel.textContent = 'Cancel';
  progressCancel.onclick = async () => {
    cancelling = true;
    progressCancel.disabled = true;
    progressCancel.textContent = 'Cancelling…';
    try {
      await postJSON('/api/transfer/cancel', {job});
    } catch {
      if (savedJob() !== job) return;
      cancelling = false;
      progressCancel.disabled = false;
      progressCancel.textContent = 'Cancel';
    }
  };
  progressClose.hidden = true;
  progressBar.hidden = false;
  progressItem.textContent = 'Connecting to transfer…';
  progressBar.removeAttribute('value');
  progressDetail.hidden = false;
  progressDetail.textContent = '';
  if (!progressDialog.open) progressDialog.showModal();
  while (true) {
    let response;
    try {
      response = await apiFetch(`/api/transfer/status?job=${encodeURIComponent(job)}`, {cache: 'no-store'});
    } catch (error) {
      if (error instanceof SessionExpired) throw error;
      progressDetail.textContent = 'Connection lost. Reconnecting…';
      await new Promise(resolve => setTimeout(resolve, 3000));
      continue;
    }
    if ([401,403].includes(response.status)) {
      throw new Error('Sign in to DSM again and reload to reconnect to the transfer.');
    }
    if (response.status === 404) {
      forgetTransfer(job);
      throw new Error('Transfer status is no longer available. Check the destination before retrying.');
    }
    if (!response.ok) {
      progressDetail.textContent = 'Status temporarily unavailable. Reconnecting…';
      await new Promise(resolve => setTimeout(resolve, 3000));
      continue;
    }
    const status = await response.json().catch(() => null);
    if (!status) {
      progressDetail.textContent = 'Reconnecting to transfer…';
      await new Promise(resolve => setTimeout(resolve, 3000));
      continue;
    }
    if (status.operation === 'move' || status.operation === 'copy') {
      operation = status.operation;
      progressTitle.textContent = operation === 'move' ? 'Move in progress' : 'Copy in progress';
    }
    progressCancel.hidden = status.finished || !(status.canCancel || status.cancelRequested);
    if (status.cancelRequested) {
      cancelling = true;
      progressCancel.disabled = true;
      progressCancel.textContent = 'Cancelling…';
    }

    showRate(status);
    displayConflict(job, status.conflict);
    progressBar.hidden = !!status.conflict;
    progressDetail.hidden = false;
    if (status.conflict) {
      progressTitle.textContent = 'Name already in use';
      progressItem.textContent = status.conflict.path;
      progressDetail.hidden = true;
      await new Promise(resolve => setTimeout(resolve, 650));
      continue;
    }
    progressItem.textContent = status.current || 'Preparing…';
    const amountsKnown = Number.isFinite(status.processed) && Number.isFinite(status.total) && status.total > 0;
    if (amountsKnown) progressBar.value = Math.min(100, Math.max(0, 100 * status.processed / status.total));
    else progressBar.removeAttribute('value');
    const amount = amountsKnown ? ` — ${fmtSize(status.processed)} / ${fmtSize(status.total)}` : '';
    progressDetail.textContent = `Item ${status.item || 1} of ${status.items} · ${status.phase}${amount}`;
    if (status.finished) {
      traceResult('/api/transfer/status', status);
      forgetTransfer(job);
      if (status.error) {
        progressDialog.close();
        throw new Error(status.error);
      }
      if (status.cancelled) {
        progressTitle.textContent = operation === 'move' ? 'Move cancelled' : 'Copy cancelled';
        progressDetail.textContent = operation === 'move'
          ? 'Some items may have moved or been partially transferred. Check both folders before retrying.'
          : 'Completed copies were kept. Check the destination for partial files before retrying.';
        progressBar.hidden = true;
        progressClose.hidden = false;
      } else progressDialog.close();
      return {results: status.results, stopQueue: cancelling || status.cancelRequested || status.cancelled};
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
async function transferWithProgress(data, existingJob = null) {
  if (transferRunning || (!existingJob && savedJob())) {
    throw new Error('A transfer is already in progress');
  }
  transferRunning = true;
  try {
    const job = existingJob || (await postJSON('/api/transfer/start', data)).job;
    saveJob(job);
    return await watchTransfer(job, data?.operation);
  } catch (error) {
    displayConflict(existingJob, null);
    rateLabel.hidden = true;
    progressDetail.hidden = false;
    if (progressDialog.open) {
      progressCancel.hidden = true;
      progressBar.removeAttribute('value');
      progressDetail.textContent = `${error.message} Check the destination before retrying.`;
      progressClose.hidden = false;
    }
    throw error;
  } finally {
    transferRunning = false;
    resumeProgress.hidden = true;
  }
}
function reportResults(data) {
  const failures = data.results.filter(item => !item.ok && !item.skipped);
  const warnings = data.results.flatMap(item => (item.warnings || []).map(warning => `${item.path}: ${warning}`));
  const retained = data.results.filter(item => item.sourceRetained);
  if (failures.length) alert(`Some items failed:\n${failures.map(item => `${item.path}: ${item.error}`).join('\n')}\nCheck the source and destination before retrying.`);
  if (warnings.length) alert(`Transfer warnings:\n${warnings.join('\n')}`);
  if (retained.length) alert(`Some originals were not fully removed. Check both folders:\n${retained.map(item => item.path).join('\n')}`);
  return failures;
}

export {progressDialog, resumeProgress, fmtSize, transferRunning, savedJob, transferWithProgress, reportResults};
