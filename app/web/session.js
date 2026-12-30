import {traceRequest, traceResult} from './diagnostics.js';
const appBase = location.pathname.startsWith('/duostation/') ? '/duostation' : '';
const dsmDialog = document.querySelector('#dsm-login');
const dsmButton = document.querySelector('#dsm-session');
const embedded = new URLSearchParams(location.search).get('embedded') === '1';
if (embedded) document.body.classList.add('dsm-embedded');
let loginPending;
let desktopToken;
class SessionExpired extends Error {}

async function requestDesktopToken() {
  const response = await fetch('/webapi/entry.cgi?api=SYNO.API.Auth&version=6&method=token',
    {credentials:'same-origin', cache:'no-store'});
  if (response.status >= 500) throw new Error('DSM is temporarily unavailable.');
  const auth = await response.json().catch(() => null);
  if (!response.ok || !auth?.success || !auth.data?.synotoken) {
    throw new SessionExpired('Sign in to DSM again and reload DuoStation.');
  }
  return auth.data.synotoken;
}

function apiFetch(path, options = {}) {
  return traceRequest(path, () => requestAPI(path, options));
}
async function requestAPI(path, options) {
  const headers = new Headers(options.headers);
  if (appBase) {
    if (location.protocol !== 'https:') throw new Error('Open DSM over HTTPS to use DuoStation.');
    desktopToken ??= requestDesktopToken();
    try {
      headers.set('X-SYNO-TOKEN', await desktopToken);
    } catch (error) {
      desktopToken = null;
      throw error;
    }
  }
  const response = await fetch(appBase + path, {...options, headers, cache:'no-store'});
  if (response.status === 401) desktopToken = null;
  return response;
}
async function sendJSON(url, data) {
  return apiFetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
}
async function refreshSession() {
  if (appBase || embedded || location.protocol !== 'https:') { dsmButton.hidden = true; return; }
  const result = await get('/api/dsm/session');
  dsmButton.hidden = !result.enabled || location.protocol !== 'https:';
  dsmButton.textContent = result.signedIn ? 'Sign out of DSM' : 'Sign in to DSM';
  dsmButton.dataset.signedIn = String(result.signedIn);
}
function signIn() {
  if (location.protocol !== 'https:') throw new Error('Open DuoStation over HTTPS to sign in');
  if (!loginPending) {
    loginPending = new Promise(resolve => {
      dsmDialog.addEventListener('close', () => {
        dsmDialog.querySelector('form').reset();
        loginPending = null;
        resolve(dsmDialog.returnValue === 'signed-in');
      }, {once: true});
    });
    dsmDialog.returnValue = '';
    dsmDialog.querySelector('[role=alert]').textContent = '';
    dsmDialog.showModal();
  }
  return loginPending;
}
const dsmForm = dsmDialog.querySelector('form');
dsmForm.querySelector('.cancel').addEventListener('click', () => dsmDialog.close());
dsmDialog.addEventListener('cancel', event => {
  if (dsmForm.querySelector('[type=submit]').disabled) event.preventDefault();
});
dsmForm.addEventListener('submit', async event => {
  event.preventDefault();
  const feedback = dsmForm.querySelector('[role=alert]');
  const buttons = [...dsmForm.querySelectorAll('button')];
  const credentials = Object.fromEntries(new FormData(dsmForm));
  dsmForm.elements.password.value = '';
  buttons.forEach(button => { button.disabled = true; });
  feedback.textContent = 'Signing in…';
  try {
    const response = await sendJSON('/api/dsm/login', credentials);
    const result = await response.json();
    if (!result.ok) throw new Error(result.error);
    dsmDialog.close('signed-in');
    refreshSession().catch(console.error);
  } catch (error) {
    feedback.textContent = error.message;
    dsmForm.elements.password.focus();
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
});
dsmButton.addEventListener('click', async () => {
  try {
    if (dsmButton.dataset.signedIn === 'true') {
      await postJSON('/api/dsm/logout', {});
      location.reload();
    } else {
      if (await signIn()) location.reload();
    }
  } catch (error) { alert(error.message); }
});
refreshSession().catch(console.error);
async function postJSON(url, data) {
  let response = await sendJSON(url, data);
  if (!appBase && response.status === 401) {
    const result = await response.clone().json().catch(() => ({}));
    if (result.signInRequired) {
      if (!(await signIn())) throw new Error('DSM sign-in cancelled');
      response = await sendJSON(url, data);
    }
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Request failed');
  traceResult(url, result);
  if (result.results?.some(item => item.signInRequired)) refreshSession().catch(console.error);
  return result;
}
async function get(url) {
  let response = await apiFetch(url);
  if (!appBase && response.status === 401 && await signIn()) response = await apiFetch(url);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || (response.status === 404 ? 'Folder is no longer available.' : 'Unable to read this folder.'));
  }
  return response.json();
}
export {get, postJSON, apiFetch, SessionExpired};
