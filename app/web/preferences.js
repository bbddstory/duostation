// Only these settings can cross the export/import boundary. Never enumerate browser storage.
const keys = {
  theme: 'duostation.theme',
  bookmarks: 'duostation.bookmarks.v1',
  left: 'duostation.pane.v1.0',
  right: 'duostation.pane.v1.1',
  leftWidth: 'duostation.sidebar.0',
  rightWidth: 'duostation.sidebar.1'
};
export const maxBytes = 2 * 1024 * 1024;

function requireValid(condition) {
  if (!condition) throw new Error('Invalid or unsupported DuoStation preferences.');
}

function object(value, fields) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key)));
}

function validPath(value) {
  return typeof value === 'string' && value.length <= 4096 && !value.includes('\0') &&
    (!value || value.split('/').every(part => part && part !== '.' && part !== '..'));
}

function validateLocation(item, pane) {
  const fields = ['id', 'name', 'path'];
  if (pane) fields.push('list', 'tree', 'files');
  object(item, fields);
  requireValid(typeof item.id === 'string' && item.id.length <= 16384 &&
    typeof item.name === 'string' && item.name.length && validPath(item.path));
  const root = JSON.parse(item.id);
  requireValid(Array.isArray(root) && root.length === 4 && root[0] === item.name &&
    typeof root[1] === 'string' && root.slice(2).every(value => value === null || typeof value === 'string'));
  if (pane) {
    requireValid(typeof item.list === 'boolean');
    for (const paths of [item.tree, item.files]) {
      requireValid(Array.isArray(paths) && paths.length <= 250 && paths.every(validPath));
    }
  }
}

function validate(settings) {
  object(settings, Object.keys(keys));
  requireValid([...document.querySelectorAll('#themes-dialog input')].some(input => input.value === settings.theme));
  requireValid(Array.isArray(settings.bookmarks));
  settings.bookmarks.forEach(item => validateLocation(item, false));
  for (const side of ['left', 'right']) {
    const width = settings[side + 'Width'];
    requireValid(Number.isFinite(width) && width >= 100 && width <= 32768);
    if (settings[side] !== null) validateLocation(settings[side], true);
  }
  return settings;
}

export function exportPreferences(version) {
  const settings = {theme: document.documentElement.dataset.theme,
    bookmarks: JSON.parse(localStorage.getItem(keys.bookmarks) || '[]')};
  for (const side of ['left', 'right']) {
    const item = JSON.parse(localStorage.getItem(keys[side]));
    if (item) {
      // Match the pane restoration limit.
      item.tree = item.tree.slice(0, 250);
      item.files = item.files.slice(0, 250);
    }
    settings[side] = item;
    settings[side + 'Width'] = Number(localStorage.getItem(keys[side + 'Width']) || 240);
  }
  return {format:'DuoStation', schema:1, version, settings:validate(settings)};
}

export function parsePreferences(text) {
  try {
    const data = JSON.parse(text);
    object(data, ['format','schema','version','settings']);
    requireValid(data.format === 'DuoStation' && data.schema === 1 && typeof data.version === 'string');
    return validate(data.settings);
  } catch {
    throw new Error('Choose a valid DuoStation preferences file (format 1).');
  }
}

export function applyPreferences(settings) {
  validate(settings);
  const before = new Map(Object.values(keys).map(key => [key, localStorage.getItem(key)]));
  const changed = [];
  function store(key, value) {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
  try {
    for (const [name, key] of Object.entries(keys)) {
      const value = settings[name];
      store(key, value === null || name === 'theme' ? value : JSON.stringify(value));
      changed.push(key);
    }
  } catch (error) {
    for (const key of changed.reverse()) store(key, before.get(key));
    throw error;
  }
}
