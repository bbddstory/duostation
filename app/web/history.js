import {get} from './session.js';

const dialog = document.querySelector('#transfer-history');
const list = dialog.querySelector('.history-list');
dialog.querySelector('button').onclick = () => dialog.close();

function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function entry(job) {
  const results = job.results || [];
  const skipped = results.filter(item => item.skipped).length;
  const failed = job.error || results.some(item => !item.ok && !item.skipped);
  const warnings = results.some(item => item.sourceRetained || item.warnings?.length);
  const state = job.cancelled ? 'Cancelled' : failed ? 'Failed' : warnings ? 'Warnings' :
    skipped === job.items ? 'Skipped' : skipped ? 'Partial' : 'Completed';
  const row = document.createElement('details');
  const title = document.createElement('summary');
  const operation = job.operation === 'move' ? 'Move' : 'Copy';
  const name = job.items === 1 ? job.paths[0] : job.items + ' items';
  const time = new Date(job.ended * 1000).toLocaleTimeString();
  title.append(element('strong', operation + ' · ' + name), element('span',state,'state ' + state),
               element('time',time));
  row.append(title, element('p',job.sourceRoot + ' → ' + [job.targetRoot,job.targetPath].filter(Boolean).join('/')));
  if (job.error) row.append(element('p',job.error));
  for (const item of results) {
    const outcome = item.skipped ? 'Skipped' : item.error || (item.sourceRetained ? 'Check original' :
      item.resolution === 'replace' ? 'Replaced' : item.destination ? 'Renamed to ' + item.destination : 'Completed');
    row.append(element('div',[item.path, outcome, ...(item.warnings || [])].join(' · ')));
  }
  if (job.cancelled) row.append(element('p','Check both folders for partial transfers.'));
  return row;
}

export async function showHistory() {
  list.textContent = 'Loading…';
  dialog.showModal();
  try {
    const {history} = await get('/api/transfer/history');
    if (history.length) list.replaceChildren(...history.map(entry));
    else list.textContent = 'No recent transfers.';
  } catch (error) { list.textContent = error.message; }
}
