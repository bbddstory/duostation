// Compare snapshots without reading file contents or initiating a transfer.
let active;
const labels = {only:'Only here', type:'Different type', size:'Different size', time:'Different date', nested:'Contents differ', unknown:'Unchecked'};

function seconds(value) {
  if (value == null) return NaN;
  return Math.floor(Number.isFinite(Number(value)) ? Number(value) : Date.parse(value) / 1000);
}

function difference(a, b) {
  if (!a || !b) return 'only';
  if (!a.accessible || !b.accessible || a.symlink || b.symlink) return 'unknown';
  if (a.type !== b.type) return 'type';
  if (a.type === 'directory') return;
  if (a.size == null || b.size == null) return 'unknown';
  if (a.size !== b.size) return 'size';
  const left = seconds(a.modified), right = seconds(b.modified);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return 'unknown';
  if (left !== right) return 'time';
}

export function paintComparison(pane) {
  const rows = pane.entryRows;
  pane.entries.forEach((entry, index) => {
    const row = rows[index];
    const reason = active?.marks.get(pane)?.get(entry.path);
    row.querySelector('.difference')?.remove();
    if (!reason) return;
    const badge = document.createElement('span');
    badge.className = 'difference ' + reason;
    badge.textContent = labels[reason];
    row.cells[0].append(badge);
  });
}

export function stopComparison() {
  if (!active) return;
  const {panes} = active;
  active = null;
  for (const pane of panes) {
    pane.node.querySelector('.compare-button').setAttribute('aria-pressed', 'false');
    pane.node.querySelector('.comparison').hidden = true;
    paintComparison(pane);
  }
}

async function compare(panes, recursive, read) {
  const marks = new Map(panes.map(pane => [pane, new Map()]));
  const job = active = {panes, marks};
  let remaining = 500;
  for (const pane of panes) {
    pane.node.querySelector('.compare-button').setAttribute('aria-pressed', 'true');
    const bar = pane.node.querySelector('.comparison');
    bar.hidden = false;
    bar.querySelector('input').checked = recursive;
    bar.querySelector('span').textContent = 'Comparing… Click Compare to stop.';
    paintComparison(pane);
  }
  async function walk(pair, depth) {
    const tables = pair.map(entries => new Map(entries.map(entry => [entry.name, entry])));
    let result;
    for (const name of new Set(tables.flatMap(table => [...table.keys()]))) {
      const items = tables.map(table => table.get(name));
      let reason = difference(...items);
      if (!reason && recursive && items[0].type === 'directory') {
        if (depth >= 64 || remaining-- <= 0) reason = 'unknown';
        else {
          try {
            const children = await Promise.all(items.map((item, i) => read(panes[i], item.path, depth + 1)));
            if (active !== job) return;
            reason = await walk(children, depth + 1);
          } catch { reason = 'unknown'; }
          if (active !== job) return;
        }
      }
      if (!reason) continue;
      items.forEach((item, i) => { if (item) marks.get(panes[i]).set(item.path, reason); });
      if (reason !== 'unknown') result = 'nested';
      else result ||= 'unknown';
    }
    return result;
  }
  await walk(panes.map(pane => pane.topEntries), 0);
  if (active !== job) return;
  for (const pane of panes) {
    const reasons = [...marks.get(pane).values()];
    const unknown = reasons.filter(reason => reason === 'unknown').length;
    const summary = pane.node.querySelector('.comparison span');
    summary.textContent = (recursive ? 'Recursive' : 'Top level') + ' · ' + (reasons.length - unknown) + ' differences here' +
      (unknown ? ' · ' + unknown + ' unchecked' : '');
    summary.title = 'Names, types, sizes and modification dates. Unreadable entries, links and folders beyond scan limits are unchecked.';
    paintComparison(pane);
  }
}

export function installComparison(pane, panes, read) {
  const button = pane.node.querySelector('.compare-button');
  button.disabled = true;
  button.onclick = () => active ? stopComparison() : compare(panes, false, read);
  pane.node.querySelector('.comparison input').onchange = event => compare(panes, event.target.checked, read);
}

export function comparisonReady(panes) {
  const available = panes.length === 2 && panes.every(pane => pane.ready) && panes[0].showDotfiles === panes[1].showDotfiles;
  for (const pane of panes) {
    const button = pane.node.querySelector('.compare-button');
    button.disabled = !available;
    button.title = available ? 'Compare open folders by name, type, size and date' : 'Open both folders with the same hidden file setting';
  }
}
