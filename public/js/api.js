// Talking to the server, and remembering keys on this device.

const STORE = 'santa-studio';

function load() {
  try {
    return { trees: {}, cards: {}, visited: {}, name: '', ...JSON.parse(localStorage.getItem(STORE) || '{}') };
  } catch {
    return { trees: {}, cards: {}, visited: {}, name: '' };
  }
}

function save(state) {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* private mode: keys last for this visit only */ }
}

export const local = {
  get state() { return load(); },
  ownerKey(treeId) { return load().trees[treeId]?.key; },
  rememberTree(treeId, key, ownerName) {
    const state = load();
    state.trees[treeId] = { key, ownerName, savedAt: Date.now() };
    save(state);
  },
  rememberCard(treeId, ornamentId, authorKey, ownerName) {
    const state = load();
    state.cards[ornamentId] = { treeId, key: authorKey, ownerName, savedAt: Date.now() };
    save(state);
  },
  authorKey(ornamentId) { return load().cards[ornamentId]?.key; },
  // Trees opened on this device, so the Hat camera can offer to hang a strip on one.
  rememberVisit(treeId, ownerName) {
    const state = load();
    state.visited = { ...state.visited, [treeId]: { ownerName, at: Date.now() } };
    save(state);
  },
  /** Trees this device knows: its own first, then the most recently visited. */
  knownTrees() {
    const state = load();
    const trees = new Map();
    for (const [id, t] of Object.entries(state.trees)) trees.set(id, { id, ownerName: t.ownerName, mine: true, at: t.savedAt || 0 });
    for (const [id, t] of Object.entries(state.visited || {})) if (!trees.has(id)) trees.set(id, { id, ownerName: t.ownerName, mine: false, at: t.at || 0 });
    for (const c of Object.values(state.cards)) if (c.treeId && !trees.has(c.treeId)) trees.set(c.treeId, { id: c.treeId, ownerName: c.ownerName, mine: false, at: c.savedAt || 0 });
    return [...trees.values()].sort((a, b) => b.mine - a.mine || b.at - a.at);
  },
  get name() { return load().name; },
  set name(value) { const state = load(); state.name = value; save(state); },
};

export async function api(path, { method = 'GET', body, ownerKey, authorKey } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (ownerKey) headers['X-Owner-Key'] = ownerKey;
  if (authorKey) headers['X-Author-Key'] = authorKey;
  let response;
  try {
    response = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('Couldn’t reach the server. Check your connection and try again.');
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status})`), { status: response.status });
  return data;
}

// A finished photo booth strip, carried from the Hat camera to the tree it will hang on.
const STRIP_KEY = 'evergreetings-booth-strip';
export const pendingStrip = {
  save(dataUrl) { sessionStorage.setItem(STRIP_KEY, JSON.stringify({ dataUrl, at: Date.now() })); },
  load() {
    try {
      const value = JSON.parse(sessionStorage.getItem(STRIP_KEY) || 'null');
      return value && Date.now() - value.at < 6 * 3600e3 ? value.dataUrl : null;
    } catch { return null; }
  },
  clear() { try { sessionStorage.removeItem(STRIP_KEY); } catch { /* ignore */ } },
};

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const possessive = name => `${name}${/s$/i.test(name) ? '’' : '’s'}`;
