// Marshal Workspace — Background Service Worker

const DEFAULT_SERVER = 'http://localhost:8787';
const DEFAULT_PB_URL = 'https://pastebin.example.com';
// Shortcut appends to this key (one URL per line, oldest→newest).
// `latest` keeps its CLI overwrite semantics; we deliberately don't touch it.
const DEFAULT_PB_KEY = 'urls';

// ─── Browser ID (persistent, unique per browser install) ────

async function getBrowserId() {
  const { browserId } = await chrome.storage.local.get('browserId');
  if (browserId) return browserId;
  // Generate a new one: browser name + random
  const ua = navigator.userAgent;
  const browserName = ua.includes('Chrome') ? 'chrome' : ua.includes('Firefox') ? 'firefox' : ua.includes('Safari') ? 'safari' : 'browser';
  const id = `${browserName}-${crypto.randomUUID().split('-')[0]}`;
  await chrome.storage.local.set({ browserId: id });
  return id;
}

// ─── Storage helpers ────────────────────────────────────────

async function getConfig() {
  const data = await chrome.storage.local.get(['serverUrl', 'apiToken']);
  return {
    serverUrl: data.serverUrl || DEFAULT_SERVER,
    apiToken: data.apiToken || '',
  };
}

async function apiRequest(path, options = {}) {
  const { serverUrl, apiToken } = await getConfig();
  if (!apiToken) throw new Error('Not configured — set API token in extension popup');
  const res = await fetch(`${serverUrl}/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiToken}`,
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

// ─── Pastebin ───────────────────────────────────────────────

async function getPbConfig() {
  const data = await chrome.storage.local.get(['pbUrl', 'pbToken', 'pbKey']);
  return {
    pbUrl: (data.pbUrl || DEFAULT_PB_URL).replace(/\/+$/, ''),
    pbToken: data.pbToken || '',
    pbKey: data.pbKey || DEFAULT_PB_KEY,
  };
}

async function setPbConfig({ pbUrl, pbToken, pbKey }) {
  const patch = {};
  if (pbUrl !== undefined) patch.pbUrl = pbUrl;
  if (pbToken !== undefined) patch.pbToken = pbToken;
  if (pbKey !== undefined) patch.pbKey = pbKey;
  await chrome.storage.local.set(patch);
  return { saved: true };
}

function safePbKey(key) {
  if (!key) return DEFAULT_PB_KEY;
  // Mirror worker.js: no slashes or control chars, max 512.
  if (/[\/\x00-\x1f\x7f]/.test(key)) throw new Error('bad key');
  if (key.length > 512) throw new Error('key too long');
  return key;
}

async function pastebinPut(body, key) {
  const { pbUrl, pbToken, pbKey } = await getPbConfig();
  if (!pbToken) throw new Error('Pastebin token not set — open Config tab');
  const k = safePbKey(key || pbKey);
  const res = await fetch(`${pbUrl}/${encodeURIComponent(k)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Authorization': `Bearer ${pbToken}`,
    },
    body,
  });
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText);
    throw new Error(`pb ${res.status}: ${t.trim()}`);
  }
  return { ok: true, key: k, pbUrl };
}

// Append one line to a pastebin key. The worker has no native append, so we
// GET the current value and PUT existing+'\n'+line back. Race-safe only for
// single-writer usage (one browser pressing the shortcut at a time).
async function pastebinAppendLine(line, key) {
  const { pbUrl, pbToken, pbKey } = await getPbConfig();
  if (!pbToken) throw new Error('Pastebin token not set — open Config tab');
  const k = safePbKey(key || pbKey);
  const authHeader = { 'Authorization': `Bearer ${pbToken}` };

  const getRes = await fetch(`${pbUrl}/${encodeURIComponent(k)}`, { headers: authHeader });
  let existing = '';
  if (getRes.ok) {
    existing = await getRes.text();
  } else if (getRes.status !== 404) {
    const t = await getRes.text().catch(() => getRes.statusText);
    throw new Error(`pb GET ${getRes.status}: ${t.trim()}`);
  }

  const sep = existing && !existing.endsWith('\n') ? '\n' : '';
  const combined = existing + sep + line + '\n';

  const putRes = await fetch(`${pbUrl}/${encodeURIComponent(k)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...authHeader },
    body: combined,
  });
  if (!putRes.ok) {
    const t = await putRes.text().catch(() => putRes.statusText);
    throw new Error(`pb PUT ${putRes.status}: ${t.trim()}`);
  }
  const lineCount = combined.split('\n').filter(Boolean).length;
  return { ok: true, key: k, pbUrl, lineCount };
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) {
    const [anyTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return anyTab;
  }
  return tab;
}

async function flashBadge(text, color, ms = 1500) {
  try {
    await chrome.action.setBadgeBackgroundColor({ color });
    await chrome.action.setBadgeText({ text });
    setTimeout(() => { chrome.action.setBadgeText({ text: '' }); }, ms);
  } catch { /* badge not critical */ }
}

async function sendCurrentUrlToPastebin(keyOverride) {
  const tab = await getActiveTab();
  if (!tab || !tab.url) throw new Error('no active tab');
  if (/^(chrome|edge|about|chrome-extension|devtools):/i.test(tab.url)) {
    throw new Error(`refusing to send internal URL (${tab.url.split(':')[0]}:)`);
  }
  const result = await pastebinAppendLine(tab.url, keyOverride);
  return { ...result, url: tab.url, title: tab.title };
}

// ─── Offscreen document for clipboard access (MV3) ──────────

async function setupOffscreenDocument() {
  if (await chrome.offscreen.hasDocument?.()) return;
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['CLIPBOARD'],
      justification: 'Read system clipboard to save as a pastebin memory.',
    });
  } catch (err) {
    // Race: another invocation created the doc between hasDocument() and createDocument().
    if (!String(err && err.message).includes('Only a single offscreen document')) throw err;
  }
}

async function readClipboardViaOffscreen() {
  await setupOffscreenDocument();
  const reply = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'read-clipboard' });
  if (!reply || !reply.ok) throw new Error(`clipboard read failed: ${reply?.error || 'unknown'}`);
  return reply.text || '';
}

async function pastebinSaveMemory(body, sourceUrl) {
  const { pbUrl, pbToken } = await getPbConfig();
  if (!pbToken) throw new Error('Pastebin token not set — open Config tab');

  // Strip NULs, trim, enforce a soft 25MB cap (the worker enforces the hard cap).
  let payload = (body || '').replace(/\x00/g, '');
  payload = payload.replace(/^\s+|\s+$/g, '');
  if (!payload) throw new Error('clipboard is empty');
  const MAX_BODY = 25 * 1024 * 1024;
  if (payload.length > MAX_BODY) throw new Error(`clipboard too large (${payload.length} bytes)`);

  const headers = {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Authorization': `Bearer ${pbToken}`,
    'X-Mime': 'text/markdown',
  };
  if (sourceUrl) headers['X-Source'] = encodeURIComponent(sourceUrl);

  const res = await fetch(`${pbUrl}/_memories`, { method: 'POST', headers, body: payload });
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText);
    throw new Error(`pb ${res.status}: ${t.trim()}`);
  }
  const out = await res.json();
  return { ok: true, id: out.id, title: out.title, pbUrl };
}

async function sendClipboardToPastebinMemory() {
  const body = await readClipboardViaOffscreen();
  const tab = await getActiveTab().catch(() => null);
  let sourceUrl = '';
  if (tab && tab.url && !/^(chrome|edge|about|chrome-extension|devtools):/i.test(tab.url)) {
    sourceUrl = tab.url;
  }
  return pastebinSaveMemory(body, sourceUrl);
}

// ─── Saved-for-later (Alt+Shift+T) ──────────────────────────

async function savePageForLater() {
  const tab = await getActiveTab();
  if (!tab || !tab.url) throw new Error('no active tab');
  if (/^(chrome|edge|about|chrome-extension|devtools):/i.test(tab.url)) {
    throw new Error(`refusing to save internal URL (${tab.url.split(':')[0]}:)`);
  }
  const { pbUrl, pbToken } = await getPbConfig();
  if (!pbToken) throw new Error('Pastebin token not set — open Config tab');

  const payload = { url: tab.url, title: tab.title || '', favicon: tab.favIconUrl || '' };
  const res = await fetch(`${pbUrl}/_later`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${pbToken}` },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText);
    throw new Error(`pb ${res.status}: ${t.trim()}`);
  }
  const out = await res.json();
  return { ok: true, id: out.id, url: tab.url, title: tab.title || '', pbUrl };
}

// ─── Tab management ─────────────────────────────────────────

async function getAllTabs() {
  const tabs = await chrome.tabs.query({});
  return tabs.map(t => ({
    id: t.id,
    url: t.url,
    title: t.title,
    favIconUrl: t.favIconUrl,
    windowId: t.windowId,
    index: t.index,
    active: t.active,
    pinned: t.pinned,
  }));
}

async function getTabsByDomain() {
  const tabs = await getAllTabs();
  const grouped = {};
  for (const tab of tabs) {
    try {
      const domain = new URL(tab.url).hostname;
      if (!grouped[domain]) grouped[domain] = [];
      grouped[domain].push(tab);
    } catch {
      if (!grouped['other']) grouped['other'] = [];
      grouped['other'].push(tab);
    }
  }
  return grouped;
}

async function openTabs(urls) {
  const results = [];
  for (const url of urls) {
    const tab = await chrome.tabs.create({ url });
    results.push(tab);
  }
  return results;
}

async function closeTabs(tabIds) {
  await chrome.tabs.remove(tabIds);
  return { closed: tabIds.length };
}

// ─── Reorganize tabs into windows ───────────────────────────
// Consolidates all open tabs (across every window) into one window per logical
// group, then labels each window's tabs with a coloured Chrome tab group.

const LP_HOSTS = ['marshal.pages.dev', 'localhost'];
const AI_HOSTS = [
  'claude.ai', 'chatgpt.com', 'chat.openai.com', 'gemini.google.com',
  'notebooklm.google.com', 'perplexity.ai', 'poe.com', 'copilot.microsoft.com',
  'aistudio.google.com',
];

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function hostMatches(host, list) {
  return list.some(h => host === h || host.endsWith('.' + h));
}

// Map a tab to a logical group name. Order matters — Marshal and AI win first.
function logicalGroupKey(tab) {
  const host = hostOf(tab.url);
  const u = `${tab.url || ''} ${tab.title || ''}`;
  // Marshal's own web terminals get their own group → their own desktop.
  if (hostMatches(host, LP_HOSTS) && /\/terminals?(\/|$|\?)/i.test(tab.url || '')) return 'Terminals';
  if (hostMatches(host, LP_HOSTS)) return 'Marshal';
  if (hostMatches(host, AI_HOSTS)) return 'AI Tools';
  if (/github|gitlab|bitbucket|stackoverflow|localhost|127\.0\.0\.1|vercel|netlify|cloudflare|codepen|repl\.it/i.test(u)) return 'Dev';
  if (/slack|discord|teams|zoom|meet\.google|mail\.google|gmail|outlook|notion/i.test(u)) return 'Comms';
  if (/youtube|spotify|netflix|twitch|soundcloud|twitter|x\.com|reddit|linkedin|facebook|instagram/i.test(u)) return 'Social & Media';
  return 'Other';
}

// Build a tab→project-name matcher from the Marshal API. Matches Marshal
// /project/<slug> pages and any tab whose host matches a project's prod/local URL.
async function buildProjectMatcher() {
  let projects = [];
  try {
    const res = await apiRequest('/projects');
    projects = Array.isArray(res) ? res : (res && res.projects) || [];
  } catch { /* offline — fall back to logical grouping for everything */ }

  const bySlug = new Map();
  const byHost = new Map();
  for (const p of projects) {
    const label = p.name || p.slug;
    if (p.slug) bySlug.set(p.slug, label);
    for (const url of [p.prod_url, p.local_url]) {
      const h = hostOf(url);
      if (h && !hostMatches(h, LP_HOSTS)) byHost.set(h, label);
    }
  }
  return (tab) => {
    const host = hostOf(tab.url);
    if (hostMatches(host, LP_HOSTS)) {
      const m = (tab.url || '').match(/\/project\/([a-z0-9-]+)/i);
      if (m && bySlug.has(m[1])) return `▸ ${bySlug.get(m[1])}`;
    }
    if (byHost.has(host)) return `▸ ${byHost.get(host)}`;
    return null;
  };
}

// strategy: 'logical' | 'project' | 'domain'
async function computeTabGroups(tabs, strategy) {
  const groups = new Map();
  const push = (key, tab) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(tab);
  };

  if (strategy === 'project') {
    const matchProject = await buildProjectMatcher();
    for (const tab of tabs) push(matchProject(tab) || logicalGroupKey(tab), tab);
  } else if (strategy === 'domain') {
    for (const tab of tabs) push(hostOf(tab.url) || 'other', tab);
    // Collapse one-off domains into a single "Misc" window to avoid window spam.
    const misc = [];
    for (const [key, list] of [...groups]) {
      if (list.length === 1) { misc.push(...list); groups.delete(key); }
    }
    if (misc.length) groups.set('Misc', misc);
  } else {
    for (const tab of tabs) push(logicalGroupKey(tab), tab);
  }
  return groups;
}

const GROUP_COLORS = ['blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];
function colorForGroup(key) {
  const fixed = {
    'Marshal': 'purple', 'AI Tools': 'blue', 'Dev': 'green', 'Terminals': 'cyan',
    'Comms': 'yellow', 'Social & Media': 'red', 'Other': 'grey', 'Misc': 'grey',
  };
  if (fixed[key]) return fixed[key];
  // Deterministic colour for project/domain groups.
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return GROUP_COLORS[hash % GROUP_COLORS.length];
}

async function organizeTabsIntoWindows(strategy = 'logical') {
  // Pinned tabs are anchored to their window — leave them in place.
  const all = await chrome.tabs.query({ pinned: false });
  const movable = all.filter(t => t.id != null);
  if (!movable.length) return { windowsCreated: 0, tabsMoved: 0, groups: [] };

  const groups = await computeTabGroups(movable, strategy);
  let windowsCreated = 0, tabsMoved = 0;
  const groupNames = [];
  // Per-window detail for the macOS spaces daemon. `activeTitle` is the title of
  // the window's active tab, which is exactly what macOS/Hammerspoon reads as the
  // Chrome window's title — the key we match on to place each window on a desktop.
  const windows = [];

  for (const [key, tabs] of groups) {
    const ids = tabs.map(t => t.id);
    if (!ids.length) continue;
    const [firstId, ...restIds] = ids;
    // Open the group's window in the background to avoid focus thrashing.
    const win = await chrome.windows.create({ tabId: firstId, focused: false });
    if (restIds.length) {
      await chrome.tabs.move(restIds, { windowId: win.id, index: -1 });
    }
    // Label the window contents with a coloured tab group (best-effort).
    try {
      const groupId = await chrome.tabs.group({ tabIds: ids, createProperties: { windowId: win.id } });
      await chrome.tabGroups.update(groupId, { title: key, color: colorForGroup(key) });
    } catch { /* tabGroups unavailable — windows are still organized */ }
    // Keep the group's first tab active so the OS window title == activeTitle.
    try { await chrome.tabs.update(firstId, { active: true }); } catch { /* ignore */ }
    windowsCreated++;
    tabsMoved += ids.length;
    groupNames.push(`${key} (${ids.length})`);
    windows.push({
      group: key,
      color: colorForGroup(key),
      windowId: win.id,
      tabCount: ids.length,
      activeTitle: (tabs[0] && tabs[0].title) || '',
      activeUrl: (tabs[0] && tabs[0].url) || '',
    });
  }
  // Emptied windows are closed by Chrome automatically.
  return { windowsCreated, tabsMoved, groups: groupNames, windows };
}

// ─── History ────────────────────────────────────────────────

async function getAllHistory(maxResults = 10000) {
  // Get ALL browser history (for initial sync)
  const items = await chrome.history.search({
    text: '',
    startTime: 0, // from the beginning
    maxResults,
  });
  return items.map(h => ({
    url: h.url,
    title: h.title,
    lastVisitTime: h.lastVisitTime,
    visitCount: h.visitCount,
    domain: (() => { try { return new URL(h.url).hostname; } catch { return ''; } })(),
  }));
}

async function syncFullHistory() {
  const browserId = await getBrowserId();
  const history = await getAllHistory(10000);

  // Send in batches to avoid payload size limits
  const BATCH_SIZE = 500;
  let synced = 0;
  for (let i = 0; i < history.length; i += BATCH_SIZE) {
    const batch = history.slice(i, i + BATCH_SIZE);
    await apiRequest('/browser-history/sync', {
      method: 'POST',
      body: JSON.stringify({ browser_id: browserId, entries: batch }),
    });
    synced += batch.length;
  }

  // Mark initial sync as done
  await chrome.storage.local.set({ initialHistorySynced: true, lastFullSync: Date.now() });

  return { synced, total: history.length, browserId };
}

async function getRecentHistory(maxResults = 200, daysBack = 7) {
  const startTime = Date.now() - (daysBack * 86400000);
  const items = await chrome.history.search({
    text: '',
    startTime,
    maxResults,
  });
  return items.map(h => ({
    url: h.url,
    title: h.title,
    lastVisitTime: h.lastVisitTime,
    visitCount: h.visitCount,
  }));
}

// ─── Workspace snapshots ────────────────────────────────────

async function saveSnapshot(name, projectId) {
  const tabs = await getAllTabs();
  const snapshot = { name, projectId, tabs, createdAt: new Date().toISOString() };

  // Save locally
  const { snapshots = [] } = await chrome.storage.local.get('snapshots');
  snapshots.push(snapshot);
  await chrome.storage.local.set({ snapshots });

  // Send to Marshal API
  try {
    await apiRequest('/browser-snapshots', {
      method: 'POST',
      body: JSON.stringify({
        name,
        project_id: projectId || null,
        tabs: JSON.stringify(tabs),
      }),
    });
  } catch { /* offline — local save is enough */ }

  return snapshot;
}

async function restoreSnapshot(snapshotIndex) {
  const { snapshots = [] } = await chrome.storage.local.get('snapshots');
  const snapshot = snapshots[snapshotIndex];
  if (!snapshot) throw new Error('Snapshot not found');

  for (const tab of snapshot.tabs) {
    if (tab.url && !tab.url.startsWith('chrome://')) {
      await chrome.tabs.create({ url: tab.url, pinned: tab.pinned });
    }
  }
  return { restored: snapshot.tabs.length };
}

// ─── Tab categorization & summarization ─────────────────────

function categorizeTabs(tabs) {
  const categories = {
    development: [],
    documentation: [],
    communication: [],
    social: [],
    media: [],
    productivity: [],
    other: [],
  };

  const patterns = {
    development: /github|gitlab|bitbucket|stackoverflow|codepen|jsfiddle|repl\.it|vercel|netlify|cloudflare|localhost|127\.0\.0\.1/i,
    documentation: /docs\.|documentation|wiki|readme|api\.|developer\.|mdn|devdocs/i,
    communication: /slack|discord|teams|zoom|meet\.google|mail|gmail|outlook|notion/i,
    social: /twitter|x\.com|reddit|linkedin|facebook|instagram|youtube/i,
    media: /youtube|spotify|netflix|twitch|soundcloud/i,
    productivity: /figma|miro|jira|linear|asana|trello|calendar|drive\.google|dropbox/i,
  };

  for (const tab of tabs) {
    let matched = false;
    for (const [category, pattern] of Object.entries(patterns)) {
      if (pattern.test(tab.url || '') || pattern.test(tab.title || '')) {
        categories[category].push(tab);
        matched = true;
        break;
      }
    }
    if (!matched) categories.other.push(tab);
  }

  return categories;
}

function generateSessionSummary(tabs, categories) {
  const totalTabs = tabs.length;
  const windows = new Set(tabs.map(t => t.windowId)).size;
  const domains = new Set();
  tabs.forEach(t => { try { domains.add(new URL(t.url).hostname); } catch {} });

  const summary = {
    totalTabs,
    windows,
    uniqueDomains: domains.size,
    categories: {},
    topDomains: [],
  };

  for (const [cat, catTabs] of Object.entries(categories)) {
    if (catTabs.length > 0) {
      summary.categories[cat] = {
        count: catTabs.length,
        tabs: catTabs.map(t => ({ title: t.title, url: t.url })),
      };
    }
  }

  // Top domains
  const domainCounts = {};
  tabs.forEach(t => {
    try {
      const d = new URL(t.url).hostname;
      domainCounts[d] = (domainCounts[d] || 0) + 1;
    } catch {}
  });
  summary.topDomains = Object.entries(domainCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([domain, count]) => ({ domain, count }));

  return summary;
}

// ─── Message handler ────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = async () => {
    try {
      switch (message.action) {
        case 'getTabs':
          return await getAllTabs();
        case 'getTabsByDomain':
          return await getTabsByDomain();
        case 'openTabs':
          return await openTabs(message.urls);
        case 'closeTabs':
          return await closeTabs(message.tabIds);
        case 'organizeTabsIntoWindows':
          return await organizeTabsIntoWindows(message.strategy);
        case 'arrangeDesktops':
          return await arrangeDesktops(message.strategy);
        case 'grabAiMemories':
          return await grabAiMemories();
        case 'getHistory':
          return await getRecentHistory(message.maxResults, message.daysBack);
        case 'saveSnapshot':
          return await saveSnapshot(message.name, message.projectId);
        case 'restoreSnapshot':
          return await restoreSnapshot(message.index);
        case 'getSnapshots':
          const { snapshots = [] } = await chrome.storage.local.get('snapshots');
          return snapshots;
        case 'deleteSnapshot':
          const { snapshots: allSnaps = [] } = await chrome.storage.local.get('snapshots');
          allSnaps.splice(message.index, 1);
          await chrome.storage.local.set({ snapshots: allSnaps });
          return { deleted: true };
        case 'getSummary': {
          const tabs = await getAllTabs();
          const categories = categorizeTabs(tabs);
          const summary = generateSessionSummary(tabs, categories);
          summary.browserId = await getBrowserId();
          // Include recent history
          const history = await getRecentHistory(200, 7);
          summary.history = history;
          summary.historyCount = history.length;
          // Top history domains
          const histDomains = {};
          history.forEach(h => {
            try { const d = new URL(h.url).hostname; histDomains[d] = (histDomains[d] || 0) + h.visitCount; } catch {}
          });
          summary.topHistoryDomains = Object.entries(histDomains)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 20)
            .map(([domain, visits]) => ({ domain, visits }));
          return summary;
        }
        case 'getCategorizedTabs': {
          const allTabs = await getAllTabs();
          return categorizeTabs(allTabs);
        }
        case 'getConfig':
          return await getConfig();
        case 'setConfig':
          await chrome.storage.local.set({
            serverUrl: message.serverUrl,
            apiToken: message.apiToken,
          });
          return { saved: true };
        case 'testConnection':
          return await apiRequest('/health');
        case 'getProjects':
          return await apiRequest('/projects');
        case 'activateWorkspace':
          return await apiRequest(`/workspace/activate`, {
            method: 'POST',
            body: JSON.stringify({ project_id: message.projectId, config_id: message.configId }),
          });
        case 'sendSummary': {
          const browserId = await getBrowserId();
          const summaryWithId = { ...message.summary, browserId };
          return await apiRequest('/browser-session', {
            method: 'POST',
            body: JSON.stringify(summaryWithId),
          });
        }
        case 'syncFullHistory':
          return await syncFullHistory();
        case 'getPbConfig':
          return await getPbConfig();
        case 'setPbConfig':
          return await setPbConfig(message);
        case 'sendUrlToPastebin':
          return await sendCurrentUrlToPastebin(message.key);
        case 'testPastebin': {
          const { pbUrl, pbToken } = await getPbConfig();
          if (!pbToken) throw new Error('Token not set');
          const r = await fetch(`${pbUrl}/_ls`, {
            headers: { 'Authorization': `Bearer ${pbToken}` },
          });
          if (!r.ok) throw new Error(`pb ${r.status}`);
          const keys = (await r.text()).split('\n').filter(Boolean);
          return { ok: true, keyCount: keys.length };
        }
        case 'getSyncStatus': {
          const { initialHistorySynced, lastFullSync } = await chrome.storage.local.get(['initialHistorySynced', 'lastFullSync']);
          const bid = await getBrowserId();
          return { browserId: bid, initialHistorySynced: !!initialHistorySynced, lastFullSync };
        }
        default:
          throw new Error(`Unknown action: ${message.action}`);
      }
    } catch (err) {
      return { error: err.message };
    }
  };
  handler().then(sendResponse);
  return true; // async response
});

// ─── Keyboard shortcuts ─────────────────────────────────────

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'send-url-to-pastebin') {
    try {
      const result = await sendCurrentUrlToPastebin();
      await flashBadge('✓', '#22c55e');
      chrome.action.setTitle({
        title: `Marshal — appended to pb/${result.key} (${result.lineCount} URL${result.lineCount === 1 ? '' : 's'})`,
      });
    } catch (err) {
      await flashBadge('!', '#ef4444', 2500);
      chrome.action.setTitle({ title: `Marshal — pb error: ${err.message}` });
      console.error('[marshal] pastebin send failed:', err);
    }
    return;
  }

  if (command === 'send-clipboard-to-pastebin-memory') {
    try {
      const result = await sendClipboardToPastebinMemory();
      await flashBadge('✓', '#22c55e');
      chrome.action.setTitle({ title: `Marshal — saved memory "${result.title}" (${result.id})` });
    } catch (err) {
      await flashBadge('!', '#ef4444', 2500);
      chrome.action.setTitle({ title: `Marshal — memory error: ${err.message}` });
      console.error('[marshal] memory save failed:', err);
    }
    return;
  }

  if (command === 'save-page-for-later') {
    try {
      const result = await savePageForLater();
      await flashBadge('✓', '#22c55e');
      chrome.action.setTitle({ title: `Marshal — saved for later: ${result.title || result.url}` });
    } catch (err) {
      await flashBadge('!', '#ef4444', 2500);
      chrome.action.setTitle({ title: `Marshal — save-later error: ${err.message}` });
      console.error('[marshal] save-for-later failed:', err);
    }
    return;
  }
});

// ─── Web AI jobs: drive a web LLM (Claude/ChatGPT/Gemini) on request ────────
// Polls Marshal for queued jobs, opens/reuses a tab on the provider, asks the
// content script to type the prompt and scrape the answer, then posts it back.

const bgSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fresh-chat URLs so each job starts a clean conversation.
const PROVIDER_URLS = {
  claude: 'https://claude.ai/new',
  chatgpt: 'https://chatgpt.com/',
  gemini: 'https://gemini.google.com/app',
};
const PROVIDER_TAB_MATCH = {
  claude: ['https://claude.ai/*'],
  chatgpt: ['https://chatgpt.com/*', 'https://chat.openai.com/*'],
  gemini: ['https://gemini.google.com/*'],
};

async function openProviderTab(provider, url) {
  // Reuse an existing tab for this provider (reset it to a fresh chat) rather
  // than piling up tabs; otherwise open a new background tab.
  const existing = await chrome.tabs.query({ url: PROVIDER_TAB_MATCH[provider] || [] });
  if (existing && existing.length) {
    await chrome.tabs.update(existing[0].id, { url, active: false });
    return existing[0].id;
  }
  const t = await chrome.tabs.create({ url, active: false });
  return t.id;
}

async function waitForTabComplete(tabId, timeoutMs) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) throw new Error('Provider tab was closed');
    if (t.status === 'complete') return;
    await bgSleep(400);
  }
}

async function sendToTabWithRetry(tabId, msg, retries) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      return await chrome.tabs.sendMessage(tabId, msg);
    } catch (e) {
      lastErr = e; // content script not injected/ready yet
      await bgSleep(1500);
    }
  }
  throw new Error('Content script not responding on provider page' + (lastErr ? ` (${lastErr.message})` : ''));
}

// ─── AI memories: scrape open AI chat tabs and save to Marshal ────────────

const AI_TAB_MATCH = [
  'https://claude.ai/*', 'https://chatgpt.com/*',
  'https://chat.openai.com/*', 'https://gemini.google.com/*',
];

// Ask a tab's content script to scrape its conversation. If the content script
// isn't there yet (tab was open before the extension was installed/updated —
// Chrome doesn't retro-inject), inject content.js on demand and retry once.
async function scrapeTab(tabId) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: 'LP_SCRAPE_CONVERSATION' });
  } catch (e) {
    if (!chrome.scripting) throw e;
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await new Promise((r) => setTimeout(r, 350));
    return await chrome.tabs.sendMessage(tabId, { type: 'LP_SCRAPE_CONVERSATION' });
  }
}

// Scrape every open Claude/ChatGPT/Gemini conversation tab (via the content
// script) and upsert the parsed conversations into Marshal's memory store.
async function grabAiMemories() {
  const browserId = await getBrowserId();
  const tabs = await chrome.tabs.query({ url: AI_TAB_MATCH });
  const memories = [];
  const errors = [];
  for (const tab of tabs) {
    try {
      const res = await scrapeTab(tab.id);
      if (res && res.ok) {
        memories.push({
          provider: res.provider, sessionId: res.sessionId, url: res.url,
          title: res.title, turnCount: res.turnCount, content: res.content,
        });
      } else {
        errors.push(`${hostOf(tab.url)}: ${(res && res.error) || 'no response'}`);
      }
    } catch (e) {
      // Injection blocked (e.g. tab still loading, or a non-conversation page).
      errors.push(`${hostOf(tab.url)}: ${e.message}`);
    }
  }
  let saved = 0;
  if (memories.length) {
    const r = await apiRequest('/fleet/ai-memories', {
      method: 'POST',
      body: JSON.stringify({ memories, browser_id: browserId }),
    });
    saved = (r && r.saved) || 0;
  }
  return { tabs: tabs.length, captured: memories.length, saved, errors };
}

// Scrape job: web-UI "Grab open AI tabs" button enqueues this; we scrape + save
// and report a summary back into the job.
async function processScrapeJob(job) {
  const browserId = await getBrowserId();
  try {
    await apiRequest(`/fleet/browser-jobs/${job.id}`, {
      method: 'POST', body: JSON.stringify({ status: 'running', browser_id: browserId }),
    });
    const result = await grabAiMemories();
    await apiRequest(`/fleet/browser-jobs/${job.id}`, {
      method: 'POST',
      body: JSON.stringify({ status: 'done', browser_id: browserId, response: JSON.stringify(result) }),
    });
    await flashBadge('✓', '#16a34a');
  } catch (e) {
    try {
      await apiRequest(`/fleet/browser-jobs/${job.id}`, {
        method: 'POST', body: JSON.stringify({ status: 'error', error: e.message, browser_id: browserId }),
      });
    } catch (_) {}
    await flashBadge('!', '#dc2626', 2500);
    console.error('[marshal] scrape job failed:', e);
  }
}

// Popup-driven arrange: organize tabs into one window per group locally, then push
// the group→window mapping to Marshal so the local macOS spaces daemon places
// each window on its own desktop. Self-contained — no web UI job needed.
async function arrangeDesktops(strategy = 'logical') {
  const browserId = await getBrowserId();
  const result = await organizeTabsIntoWindows(strategy);
  try {
    await apiRequest('/fleet/arrange', {
      method: 'POST',
      body: JSON.stringify({ strategy, windows: result.windows, browser_id: browserId }),
    });
    result.pushed = true;
  } catch (e) {
    // Tabs are organized regardless; only the desktop hand-off failed.
    result.pushed = false;
    result.pushError = e.message;
  }
  return result;
}

// Arrange job: reorganize all tabs into one window per logical group, then report
// the group→window mapping so the local macOS daemon can place each window on its
// own desktop (Space). `job.prompt` carries the strategy (logical|project|domain).
async function processArrangeJob(job) {
  const browserId = await getBrowserId();
  try {
    await apiRequest(`/fleet/browser-jobs/${job.id}`, {
      method: 'POST',
      body: JSON.stringify({ status: 'running', browser_id: browserId }),
    });
    const strategy = (job.prompt || 'logical').toString();
    const result = await organizeTabsIntoWindows(strategy);
    await apiRequest(`/fleet/browser-jobs/${job.id}`, {
      method: 'POST',
      body: JSON.stringify({
        status: 'done',
        browser_id: browserId,
        response: JSON.stringify({ strategy, windows: result.windows }),
      }),
    });
    await flashBadge('✓', '#16a34a');
  } catch (e) {
    try {
      await apiRequest(`/fleet/browser-jobs/${job.id}`, {
        method: 'POST',
        body: JSON.stringify({ status: 'error', error: e.message, browser_id: browserId }),
      });
    } catch (_) {}
    await flashBadge('!', '#dc2626', 2500);
    console.error('[marshal] arrange job failed:', e);
  }
}

async function processBrowserJob(job) {
  if (job.provider === 'arrange') return processArrangeJob(job);
  if (job.provider === 'scrape') return processScrapeJob(job);
  const browserId = await getBrowserId();
  try {
    const url = PROVIDER_URLS[job.provider];
    if (!url) throw new Error('Unknown provider: ' + job.provider);
    await apiRequest(`/fleet/browser-jobs/${job.id}`, {
      method: 'POST',
      body: JSON.stringify({ status: 'running', browser_id: browserId }),
    });
    const tabId = await openProviderTab(job.provider, url);
    await waitForTabComplete(tabId, 30000);
    await bgSleep(1800); // let the SPA hydrate the composer
    const result = await sendToTabWithRetry(tabId, { type: 'LP_RUN_PROMPT', provider: job.provider, prompt: job.prompt, mode: job.mode || 'default' }, 6);
    if (!result || !result.ok) throw new Error((result && result.error) || 'No response from page');
    await apiRequest(`/fleet/browser-jobs/${job.id}`, {
      method: 'POST',
      body: JSON.stringify({ status: 'done', response: result.text, browser_id: browserId }),
    });
    await flashBadge('✓', '#16a34a');
  } catch (e) {
    try {
      await apiRequest(`/fleet/browser-jobs/${job.id}`, {
        method: 'POST',
        body: JSON.stringify({ status: 'error', error: e.message, browser_id: browserId }),
      });
    } catch (_) {}
    await flashBadge('!', '#dc2626', 2500);
    console.error('[marshal] web-ai job failed:', e);
  }
}

let processingBrowserJobs = false;
async function pollBrowserJobs() {
  if (processingBrowserJobs) return;
  const { apiToken } = await getConfig();
  if (!apiToken) return; // not configured — nothing to do
  processingBrowserJobs = true;
  try {
    const { jobs } = await apiRequest('/fleet/browser-jobs-queue');
    for (const job of jobs || []) {
      await processBrowserJob(job);
    }
  } catch (e) {
    // Network/auth hiccups are non-fatal; we retry on the next alarm tick.
  } finally {
    processingBrowserJobs = false;
  }
}

// Poll on a recurring alarm (survives service-worker restarts), plus on
// install/startup and when the popup opens (via LP_POLL_JOBS message).
chrome.alarms.create('lp-browser-jobs', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'lp-browser-jobs') pollBrowserJobs(); });
chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create('lp-browser-jobs', { periodInMinutes: 0.5 }); pollBrowserJobs(); });
chrome.runtime.onStartup.addListener(() => pollBrowserJobs());
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'LP_POLL_JOBS') { pollBrowserJobs(); sendResponse({ ok: true }); return true; }
});
