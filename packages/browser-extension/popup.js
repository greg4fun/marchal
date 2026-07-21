// Marshal Workspace — Popup UI

const msg = (action, data = {}) =>
  new Promise(resolve => chrome.runtime.sendMessage({ action, ...data }, resolve));

// ─── Tab switching ──────────────────────────────────────────

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('[id^="tab-"]').forEach(t => t.classList.add('hidden'));
    document.getElementById(`tab-${btn.dataset.tab}`).classList.remove('hidden');
  });
});

// ─── Session tab ────────────────────────────────────────────

async function loadSession() {
  const summary = await msg('getSummary');
  if (summary.error) return;

  document.getElementById('stats').innerHTML = `
    <div class="stat"><div class="stat-value">${summary.totalTabs}</div><div class="stat-label">Tabs</div></div>
    <div class="stat"><div class="stat-value">${summary.windows}</div><div class="stat-label">Windows</div></div>
    <div class="stat"><div class="stat-value">${summary.uniqueDomains}</div><div class="stat-label">Domains</div></div>
  `;

  const catHtml = Object.entries(summary.categories)
    .map(([cat, data]) => `<span class="category-badge cat-${cat}">${cat}: ${data.count}</span>`)
    .join('');
  document.getElementById('categories').innerHTML = catHtml || '<span style="color:#6b7280">No tabs</span>';

  const domHtml = summary.topDomains
    .map(d => `<div class="domain-row"><span class="domain-name">${d.domain}</span><span class="domain-count">${d.count}</span></div>`)
    .join('');
  document.getElementById('domains').innerHTML = domHtml || '<span style="color:#6b7280">No domains</span>';
}

document.getElementById('btn-refresh').addEventListener('click', loadSession);

document.getElementById('btn-send').addEventListener('click', async () => {
  const summary = await msg('getSummary');
  const result = await msg('sendSummary', { summary });
  if (result.error) {
    alert('Failed: ' + result.error);
  } else {
    alert('Session sent to Marshal (including 7-day history)');
  }
});

document.getElementById('btn-grab-memories').addEventListener('click', async () => {
  const btn = document.getElementById('btn-grab-memories');
  const el = document.getElementById('grab-msg');
  btn.disabled = true;
  btn.textContent = 'Grabbing…';
  el.innerHTML = '';
  const result = await msg('grabAiMemories');
  btn.disabled = false;
  btn.textContent = 'Grab open AI chats';
  if (result.error) {
    el.innerHTML = `<div class="msg msg-error">Failed: ${result.error}</div>`;
  } else if (result.captured === 0) {
    el.innerHTML = `<div class="msg msg-error">No AI conversations captured from ${result.tabs} tab${result.tabs === 1 ? '' : 's'}.${result.errors && result.errors.length ? '<br>' + result.errors.slice(0, 3).join('<br>') : ''}</div>`;
  } else {
    el.innerHTML = `<div class="msg msg-success">Saved ${result.saved} of ${result.captured} conversation${result.captured === 1 ? '' : 's'} to Marshal.</div>`;
  }
});

document.getElementById('btn-grab-memories').addEventListener('click', async () => {
  const btn = document.getElementById('btn-grab-memories');
  const el = document.getElementById('grab-msg');
  btn.disabled = true;
  btn.textContent = 'Grabbing…';
  el.innerHTML = '';
  const result = await msg('grabAiMemories');
  btn.disabled = false;
  btn.textContent = 'Grab open AI chats';
  if (result.error) {
    el.innerHTML = `<div class="msg msg-error">Failed: ${result.error}</div>`;
  } else if (result.captured === 0) {
    el.innerHTML = `<div class="msg msg-error">No AI conversations captured from ${result.tabs} tab${result.tabs === 1 ? '' : 's'}.${result.errors && result.errors.length ? '<br>' + result.errors.slice(0, 3).join('<br>') : ''}</div>`;
  } else {
    el.innerHTML = `<div class="msg msg-success">Saved ${result.saved} of ${result.captured} conversation${result.captured === 1 ? '' : 's'} to marshal.</div>`;
  }
});

document.getElementById('btn-sync-history').addEventListener('click', async () => {
  const btn = document.getElementById('btn-sync-history');
  btn.textContent = 'Syncing...';
  btn.disabled = true;
  const result = await msg('syncFullHistory');
  btn.disabled = false;
  if (result.error) {
    btn.textContent = 'Sync Full History';
    alert('Failed: ' + result.error);
  } else {
    btn.textContent = 'Sync Full History';
    alert(`Synced ${result.synced} history entries (Browser: ${result.browserId})`);
    loadSyncStatus();
  }
});

async function loadSyncStatus() {
  const status = await msg('getSyncStatus');
  const el = document.getElementById('sync-status');
  if (status && !status.error) {
    el.innerHTML = `<div style="font-size:10px;color:#6b7280;">
      Browser: <span style="color:#9ca3af;font-family:monospace">${status.browserId}</span>
      ${status.initialHistorySynced ? ' &middot; <span style="color:#22c55e">Full history synced</span>' : ' &middot; <span style="color:#f59e0b">Not synced yet</span>'}
      ${status.lastFullSync ? ` &middot; ${new Date(status.lastFullSync).toLocaleDateString()}` : ''}
    </div>`;
  }
}
loadSyncStatus();

// ─── Organize tab ───────────────────────────────────────────

document.getElementById('btn-organize').addEventListener('click', async () => {
  const strategy = document.getElementById('organize-strategy').value;
  const btn = document.getElementById('btn-organize');
  const el = document.getElementById('organize-msg');
  btn.disabled = true;
  btn.textContent = 'Organizing…';
  el.innerHTML = '';
  const result = await msg('organizeTabsIntoWindows', { strategy });
  btn.disabled = false;
  btn.textContent = 'Reorganize into windows';
  if (result.error) {
    el.innerHTML = `<div class="msg msg-error">Failed: ${result.error}</div>`;
  } else if (result.tabsMoved === 0) {
    el.innerHTML = `<div class="msg msg-success">No movable tabs to organize.</div>`;
  } else {
    el.innerHTML = `<div class="msg msg-success">Moved ${result.tabsMoved} tab${result.tabsMoved === 1 ? '' : 's'} into ${result.windowsCreated} window${result.windowsCreated === 1 ? '' : 's'}:<br>${result.groups.join(', ')}</div>`;
  }
});

document.getElementById('btn-arrange').addEventListener('click', async () => {
  const strategy = document.getElementById('organize-strategy').value;
  const btn = document.getElementById('btn-arrange');
  const el = document.getElementById('organize-msg');
  btn.disabled = true;
  btn.textContent = 'Arranging…';
  el.innerHTML = '';
  const result = await msg('arrangeDesktops', { strategy });
  btn.disabled = false;
  btn.textContent = 'Reorganize + arrange desktops';
  if (result.error) {
    el.innerHTML = `<div class="msg msg-error">Failed: ${result.error}</div>`;
  } else if (result.tabsMoved === 0) {
    el.innerHTML = `<div class="msg msg-success">No movable tabs to organize.</div>`;
  } else if (result.pushed) {
    el.innerHTML = `<div class="msg msg-success">Organized ${result.tabsMoved} tabs into ${result.windowsCreated} windows and sent them to your desktops:<br>${result.groups.join(', ')}</div>`;
  } else {
    el.innerHTML = `<div class="msg msg-error">Organized ${result.windowsCreated} windows, but the desktop hand-off failed: ${result.pushError || 'check API token in Config'}</div>`;
  }
});

// ─── Snapshots tab ──────────────────────────────────────────

async function loadSnapshots() {
  const snapshots = await msg('getSnapshots');
  const list = document.getElementById('snapshot-list');
  if (!snapshots || snapshots.length === 0) {
    list.innerHTML = '<span style="color:#6b7280;font-size:11px">No snapshots saved</span>';
    return;
  }
  list.innerHTML = snapshots.map((s, i) => `
    <div class="snapshot-item">
      <div>
        <div class="snapshot-name">${s.name}</div>
        <div class="snapshot-meta">${s.tabs.length} tabs &middot; ${new Date(s.createdAt).toLocaleDateString()}</div>
      </div>
      <div class="snapshot-actions">
        <button class="btn btn-primary btn-sm" data-restore="${i}">Restore</button>
        <button class="btn btn-danger btn-sm" data-delete="${i}">&times;</button>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('[data-restore]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const result = await msg('restoreSnapshot', { index: parseInt(btn.dataset.restore) });
      if (result.error) alert('Failed: ' + result.error);
    });
  });

  list.querySelectorAll('[data-delete]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await msg('deleteSnapshot', { index: parseInt(btn.dataset.delete) });
      loadSnapshots();
    });
  });
}

document.getElementById('btn-save-snapshot').addEventListener('click', async () => {
  const name = document.getElementById('snapshot-name').value.trim();
  if (!name) return;
  await msg('saveSnapshot', { name });
  document.getElementById('snapshot-name').value = '';
  loadSnapshots();
});

// ─── Config tab ─────────────────────────────────────────────

async function loadConfig() {
  const config = await msg('getConfig');
  if (config) {
    document.getElementById('config-server').value = config.serverUrl || '';
    document.getElementById('config-token').value = config.apiToken || '';
  }
}

document.getElementById('btn-save-config').addEventListener('click', async () => {
  const serverUrl = document.getElementById('config-server').value.trim();
  const apiToken = document.getElementById('config-token').value.trim();
  await msg('setConfig', { serverUrl, apiToken });
  showConfigMsg('Saved', 'success');
  updateStatus();
});

document.getElementById('btn-test-config').addEventListener('click', async () => {
  const result = await msg('testConnection');
  if (result.error) {
    showConfigMsg('Connection failed: ' + result.error, 'error');
  } else {
    showConfigMsg('Connected to Marshal', 'success');
  }
  updateStatus();
});

function showConfigMsg(text, type) {
  const el = document.getElementById('config-msg');
  el.innerHTML = `<div class="msg msg-${type}">${text}</div>`;
  setTimeout(() => el.innerHTML = '', 3000);
}

// ─── Status indicator ───────────────────────────────────────

async function updateStatus() {
  const dot = document.getElementById('status-dot');
  try {
    const result = await msg('testConnection');
    dot.classList.toggle('online', !result.error);
    dot.classList.toggle('offline', !!result.error);
  } catch {
    dot.classList.add('offline');
    dot.classList.remove('online');
  }
}

// ─── Pastebin ───────────────────────────────────────────────

function showPbMsg(elId, text, type) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.innerHTML = `<div class="msg msg-${type}">${text}</div>`;
  setTimeout(() => { if (el) el.innerHTML = ''; }, 3500);
}

async function loadPbConfig() {
  const cfg = await msg('getPbConfig');
  if (!cfg || cfg.error) return;
  document.getElementById('pb-config-url').value = cfg.pbUrl || '';
  document.getElementById('pb-config-token').value = cfg.pbToken || '';
  document.getElementById('pb-config-key').value = cfg.pbKey || '';
  const hint = document.getElementById('pb-key-hint');
  if (hint) hint.textContent = cfg.pbKey || 'urls';
}

document.getElementById('btn-pb-send').addEventListener('click', async () => {
  const result = await msg('sendUrlToPastebin');
  if (result.error) {
    showPbMsg('pb-msg', 'Failed: ' + result.error, 'error');
  } else {
    showPbMsg('pb-msg', `Appended → ${result.pbUrl}/${result.key} (${result.lineCount} total)`, 'success');
  }
});

document.getElementById('btn-save-pb').addEventListener('click', async () => {
  const pbUrl = document.getElementById('pb-config-url').value.trim() || undefined;
  const pbToken = document.getElementById('pb-config-token').value.trim();
  const pbKey = document.getElementById('pb-config-key').value.trim() || undefined;
  await msg('setPbConfig', { pbUrl, pbToken, pbKey });
  showPbMsg('pb-config-msg', 'Saved', 'success');
  loadPbConfig();
});

document.getElementById('btn-test-pb').addEventListener('click', async () => {
  const result = await msg('testPastebin');
  if (result.error) {
    showPbMsg('pb-config-msg', 'Failed: ' + result.error, 'error');
  } else {
    showPbMsg('pb-config-msg', `Connected (${result.keyCount} keys)`, 'success');
  }
});

document.getElementById('pb-shortcuts-link').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// ─── Init ───────────────────────────────────────────────────

loadSession();
loadSnapshots();
loadConfig();
loadPbConfig();
updateStatus();
