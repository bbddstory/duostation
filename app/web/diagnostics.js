// Session-only event log. Never store URLs, request bodies, error strings or identifiers.
const operations = new Set(['roots','list','size','preview','mkdir','rename','delete','drop-plan',
  'transfer/start','transfer/status','transfer/cancel','transfer/resolve','transfer/history']);
const limit = 200;
const entries = [];
let enabled = false;
let changed = () => {};

export function configureDiagnostics(on, notify) {
  enabled = on;
  changed = notify;
  changed(entries.length);
}

export function clearDiagnostics() {
  entries.length = 0;
  changed(0);
}

export function diagnosticReport(version) {
  return {version, embedded:location.pathname.startsWith('/duostation/'), events:entries.slice()};
}

function record(event) {
  if (!enabled) return;
  if (entries.length === limit) entries.shift();
  entries.push({time:new Date().toISOString(), ...event});
  changed(entries.length);
}

export async function traceRequest(path, request) {
  if (!enabled) return request();
  const operation = path.split('?')[0].replace(/^\/api\//, '');
  if (!operations.has(operation)) return request();
  const start = performance.now();
  let status = 'unavailable';
  try {
    const response = await request();
    status = response.status;
    return response;
  } catch (error) {
    if (error.name === 'AbortError') status = 'cancelled';
    throw error;
  } finally {
    record({operation, status, durationMs:Math.round(performance.now()-start)});
  }
}

export function traceResult(path, result) {
  if (!enabled || !operations.has(path.slice(5))) return;
  if (result?.ok === false) record({operation:path.slice(5), outcome:'failed'});
  if (Array.isArray(result?.results)) {
    const items = result.results;
    record({operation:path.slice(5), outcome:result.cancelled ? 'cancelled' : 'finished',
      total:items.length, failed:items.filter(item => !item?.ok && !item?.skipped).length,
      skipped:items.filter(item => item?.skipped).length,
      retained:items.filter(item => item?.sourceRetained).length});
  }
}

window.addEventListener('error', () => record({operation:'interface', outcome:'error'}));
window.addEventListener('unhandledrejection', () => record({operation:'interface', outcome:'unhandled rejection'}));
