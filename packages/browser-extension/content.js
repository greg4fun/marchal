// marshal Web AI — content script.
// Injected into claude.ai / chatgpt.com / gemini.google.com. On request from the
// background worker it types a prompt into the page's composer, submits it,
// waits for the streamed answer to finish, and returns the response text.
//
// These sites change their DOM often. Each provider's selectors are isolated
// below so a breakage is a one-line fix. Completion is detected heuristically:
// the "stop generating" button disappears AND the last response stops changing.
(function () {
  const HOSTS = {
    'claude.ai': 'claude',
    'chatgpt.com': 'chatgpt',
    'chat.openai.com': 'chatgpt',
    'gemini.google.com': 'gemini',
  };

  function detectProvider() {
    const h = location.hostname.replace(/^www\./, '');
    return HOSTS[h] || null;
  }

  // Ordered selector lists — first match wins. Add fallbacks generously.
  const SELECTORS = {
    claude: {
      input: ['div.ProseMirror[contenteditable="true"]', 'div[contenteditable="true"]'],
      send: ['button[aria-label="Send message"]', 'button[aria-label="Send Message"]', 'button[aria-label*="Send"]'],
      stop: ['button[aria-label="Stop response"]', 'button[aria-label*="Stop"]'],
      responses: ['div.font-claude-message', '[data-testid="message-content"]'],
    },
    chatgpt: {
      input: ['#prompt-textarea', 'div[contenteditable="true"]#prompt-textarea', 'textarea#prompt-textarea', 'div[contenteditable="true"]', 'textarea'],
      send: ['button[data-testid="send-button"]', 'button[aria-label*="Send"]'],
      stop: ['button[data-testid="stop-button"]', 'button[aria-label*="Stop"]'],
      responses: ['div[data-message-author-role="assistant"]'],
    },
    gemini: {
      input: ['div.ql-editor[contenteditable="true"]', 'rich-textarea .ql-editor', 'div[contenteditable="true"]'],
      send: ['button[aria-label*="Send"]', 'button.send-button', 'button[aria-label*="Submit"]'],
      stop: ['button[aria-label*="Stop"]'],
      responses: ['message-content', '.model-response-text', '.markdown'],
    },
  };

  // Execution modes map to composer toggles we click before submitting. These
  // are best-effort: each spec lists a `match` (the toggle/menu-item label) and
  // an optional `menu` (a button that reveals the tools menu first). If nothing
  // matches, we run a plain prompt and report the degradation. Provider tool
  // UIs change often, so match generously on accessible name / visible text.
  // Keep mode keys in sync with BROWSER_MODES_BY_PROVIDER in the API.
  const MODE_TOGGLES = {
    claude: {
      research: { match: /\bresearch\b/i },
    },
    chatgpt: {
      search: { match: /\b(web )?search\b/i, menu: /\b(tools?|add|attach|more)\b|^\+$/i },
      research: { match: /\bdeep research\b/i, menu: /\b(tools?|add|attach|more)\b|^\+$/i },
      image: { match: /\b(create )?image\b/i, menu: /\b(tools?|add|attach|more)\b|^\+$/i },
    },
    gemini: {
      research: { match: /\bdeep research\b/i, menu: /\b(tools?|more)\b/i },
      image: { match: /\b(create )?images?\b/i, menu: /\b(tools?|more)\b/i },
    },
  };

  const MODE_LABELS = { search: 'Web search', research: 'Deep research', image: 'Image generation' };
  // Deep research can run for many minutes; give it a much longer ceiling.
  const COMPLETION_TIMEOUT = { research: 1500000 }; // 25 min for research, else default

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function accName(el) {
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || '').trim();
  }
  // First visible clickable (button / menu item / toggle) whose name matches.
  function findClickable(regex) {
    const sel = 'button, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"], [role="switch"], a[role="button"]';
    for (const el of document.querySelectorAll(sel)) {
      if (!isVisible(el)) continue;
      if (regex.test(accName(el))) return el;
    }
    return null;
  }

  // Best-effort: enable the composer toggle for `mode`. Returns {applied, reason}.
  async function applyMode(provider, mode) {
    if (!mode || mode === 'default') return { applied: true };
    const spec = (MODE_TOGGLES[provider] || {})[mode];
    if (!spec) return { applied: false, reason: `mode "${mode}" isn't supported on ${provider}` };

    let btn = findClickable(spec.match);
    if (!btn && spec.menu) {
      // The toggle may live behind a tools/“+” menu — open it, then look again.
      const opener = findClickable(spec.menu);
      if (opener) {
        opener.click();
        btn = await waitFor(() => findClickable(spec.match), 4000);
      }
    }
    if (!btn) return { applied: false, reason: `couldn't find the "${MODE_LABELS[mode] || mode}" toggle` };
    btn.click();
    await sleep(700);
    return { applied: true };
  }

  function qFirst(sels) {
    for (const s of sels) { const el = document.querySelector(s); if (el) return el; }
    return null;
  }
  function qAll(sels) {
    for (const s of sels) { const els = document.querySelectorAll(s); if (els.length) return Array.from(els); }
    return [];
  }
  async function waitFor(fn, timeoutMs, intervalMs = 300) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(intervalMs); }
    return null;
  }

  function setInputText(el, text) {
    el.focus();
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value');
      if (setter && setter.set) setter.set.call(el, text); else el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      // contenteditable (ProseMirror / Quill). execCommand still fires the input
      // events these editors listen for; fall back to manual text + InputEvent.
      let ok = false;
      try {
        document.execCommand('selectAll', false, null);
        ok = document.execCommand('insertText', false, text);
      } catch (e) { ok = false; }
      const probe = text.slice(0, Math.min(12, text.length));
      if (!ok || !(el.textContent || '').includes(probe)) {
        el.textContent = text;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      }
    }
  }

  function pressEnter(el) {
    for (const type of ['keydown', 'keypress', 'keyup']) {
      el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    }
  }

  async function runPrompt(provider, prompt, mode) {
    const cfg = SELECTORS[provider];
    if (!cfg) throw new Error('Unsupported provider on this page');

    const input = await waitFor(() => qFirst(cfg.input), 20000);
    if (!input) throw new Error('Could not find the prompt input box');

    // Enable the requested mode toggle before typing. Best-effort: on failure we
    // run a standard prompt and prepend a note so the saved response is honest.
    const modeResult = await applyMode(provider, mode);

    const prevCount = qAll(cfg.responses).length;
    setInputText(input, prompt);
    await sleep(350);

    const sendBtn = qFirst(cfg.send);
    if (sendBtn && !sendBtn.disabled) sendBtn.click();
    else pressEnter(input);

    // Wait for generation to start: a new response block or the stop button.
    await waitFor(() => qAll(cfg.responses).length > prevCount || qFirst(cfg.stop), 30000);

    // Wait for completion: stop button gone AND last response text stable.
    const deadline = Date.now() + (COMPLETION_TIMEOUT[mode] || 180000);
    let lastText = '';
    let stableSince = Date.now();
    while (Date.now() < deadline) {
      await sleep(800);
      const stop = qFirst(cfg.stop);
      const els = qAll(cfg.responses);
      const cur = els.length ? (els[els.length - 1].innerText || '').trim() : '';
      if (cur !== lastText) { lastText = cur; stableSince = Date.now(); }
      if (!stop && cur && (Date.now() - stableSince) > 2500) break;
    }
    if (!lastText) throw new Error('No response text captured');
    if (mode && mode !== 'default' && !modeResult.applied) {
      lastText = `> ⚠️ marshal: requested "${MODE_LABELS[mode] || mode}" mode could not be enabled (${modeResult.reason}) — ran a standard prompt instead.\n\n${lastText}`;
    }
    return lastText;
  }

  // ─── Conversation scraping (for AI memories) ──────────────────────────────
  // Extract the whole conversation as ordered {role, text} turns. Only the
  // rendered text is taken (no HTML), keeping captures compact.

  // Parse a stable conversation id from the URL, per provider.
  function getSessionId(provider) {
    const p = location.pathname;
    let m = null;
    if (provider === 'claude') m = p.match(/\/chat\/([a-z0-9-]+)/i);
    else if (provider === 'chatgpt') m = p.match(/\/c\/([a-z0-9-]+)/i);
    else if (provider === 'gemini') m = p.match(/\/app\/([a-z0-9-]+)/i);
    return m ? m[1] : null;
  }

  function cleanText(el) {
    return (el && (el.innerText || el.textContent) || '').replace(/ /g, ' ').trim();
  }

  // Extract readable text from a turn element, INCLUDING content plain innerText
  // misses: <textarea>/<input> values (drafted emails, editable widgets) and
  // artifact/document references (their full body renders in a side panel).
  function extractText(el) {
    if (!el) return '';
    let text = cleanText(el);
    el.querySelectorAll('textarea, input').forEach((f) => {
      const type = (f.getAttribute('type') || '').toLowerCase();
      if (['button', 'checkbox', 'radio', 'submit', 'hidden', 'file'].includes(type)) return;
      const v = (f.value || f.getAttribute('value') || '').trim();
      if (!v || text.includes(v)) return;
      const label = (f.getAttribute('placeholder') || f.getAttribute('aria-label') || '').trim();
      text += `\n\n${label && !/write your message|email subject/i.test(label) ? label + ': ' : ''}${v}`;
    });
    el.querySelectorAll('[aria-label^="View "]').forEach((b) => {
      const t = (b.getAttribute('aria-label') || '').replace(/^View\s+/, '').trim();
      if (t && !text.includes(t)) text += `\n\n[Document/artifact: ${t}]`;
    });
    return text.trim();
  }

  // Pull the full conversation from Claude's own API (same-origin, cookie auth).
  // Far more complete than the DOM — includes artifacts/documents and tool
  // output the page renders only in side panels. Throws → caller falls back.
  async function fetchClaudeConversation(convId) {
    const orgsRes = await fetch('/api/organizations', { credentials: 'include', headers: { accept: 'application/json' } });
    if (!orgsRes.ok) throw new Error('orgs ' + orgsRes.status);
    const orgs = await orgsRes.json();
    const org = (Array.isArray(orgs) ? orgs : []).find((o) => o && o.uuid);
    if (!org) throw new Error('no org');
    const url = `/api/organizations/${org.uuid}/chat_conversations/${convId}?tree=True&rendering_mode=messages&render_all_tools=true`;
    const res = await fetch(url, { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('conv ' + res.status);
    const data = await res.json();
    const turns = [];
    for (const m of data.chat_messages || []) {
      const role = m.sender === 'human' ? 'user' : 'assistant';
      let text = '';
      for (const b of (Array.isArray(m.content) ? m.content : [])) {
        if (b.type === 'text' && b.text) text += b.text + '\n\n';
        else if (b.type === 'tool_use' && b.input) {
          const inp = b.input;
          if (inp.content) text += `\n[Document: ${inp.title || inp.id || 'artifact'}]\n${inp.content}\n\n`;
          else if (inp.new_str || inp.command) text += `\n[Tool ${b.name || ''}]\n${inp.new_str || inp.command}\n\n`;
        } else if (b.type === 'tool_result' && b.content) {
          const tc = Array.isArray(b.content) ? b.content.map((x) => x.text || '').join('\n') : (b.content.text || '');
          if (tc) text += `\n[Result]\n${tc}\n\n`;
        }
      }
      if (!text.trim() && m.text) text = m.text;
      if (text.trim()) turns.push({ role, text: text.trim() });
    }
    return { title: data.name || '', turns };
  }

  // Pull the full conversation from ChatGPT's backend API. Needs the session
  // access token (cookie-auth session endpoint → Bearer). Includes canvas/tool
  // output the DOM omits. Throws → caller falls back to the DOM.
  async function fetchChatgptConversation(convId) {
    const sess = await fetch('/api/auth/session', { credentials: 'include', headers: { accept: 'application/json' } });
    if (!sess.ok) throw new Error('session ' + sess.status);
    const token = (await sess.json()).accessToken;
    if (!token) throw new Error('no token');
    const res = await fetch(`/backend-api/conversation/${convId}`, {
      credentials: 'include',
      headers: { accept: 'application/json', authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('conv ' + res.status);
    const data = await res.json();
    const mapping = data.mapping || {};
    const msgs = Object.values(mapping)
      .map((n) => n && n.message)
      .filter((m) => m && m.author && m.content && !(m.metadata && m.metadata.is_visually_hidden_from_conversation))
      .filter((m) => ['user', 'assistant', 'tool'].includes(m.author.role))
      .sort((a, b) => (a.create_time || 0) - (b.create_time || 0));
    const turns = [];
    for (const m of msgs) {
      const c = m.content;
      let text = '';
      if (Array.isArray(c.parts)) {
        text = c.parts.map((p) => (typeof p === 'string' ? p : p && p.text ? p.text : '')).filter(Boolean).join('\n');
      } else if (c.text) {
        text = c.text;
      }
      text = (text || '').trim();
      if (!text) continue;
      const role = m.author.role === 'user' ? 'user' : 'assistant';
      if (m.author.role === 'tool') text = `[Tool: ${m.author.name || 'output'}]\n${text}`;
      turns.push({ role, text });
    }
    return { title: data.title || '', turns };
  }

  // Best-effort text of an open Gemini Canvas / immersive document panel. These
  // render outside the conversation turns, so they'd otherwise be missed.
  function geminiCanvasText() {
    const sels = [
      'code-immersive-panel', 'immersive-editor', '[class*="immersive-editor"]',
      'toolbox-drawer .cm-content', 'code-editor .cm-content', '.immersive-panel',
    ];
    for (const s of sels) {
      const el = document.querySelector(s);
      const t = el ? cleanText(el) : '';
      if (t && t.length > 40) return t;
    }
    return '';
  }

  // Return ordered turns [{role:'user'|'assistant', text}] from the DOM.
  // Provider-specific and best-effort; sites change DOM often.
  function scrapeTurns(provider) {
    const turns = [];
    const pushRole = (role, el) => { const t = extractText(el); if (t) turns.push({ role, text: t }); };
    if (provider === 'chatgpt') {
      document.querySelectorAll('[data-message-author-role]').forEach((el) => {
        pushRole(el.getAttribute('data-message-author-role') === 'user' ? 'user' : 'assistant', el);
      });
    } else if (provider === 'claude') {
      // User + assistant turns in DOM order; tag by which selector matched.
      document.querySelectorAll('div[data-testid="user-message"], div.font-claude-message').forEach((el) => {
        pushRole(el.matches('[data-testid="user-message"]') ? 'user' : 'assistant', el);
      });
      if (!turns.length) document.querySelectorAll('div.font-claude-message').forEach((el) => pushRole('assistant', el));
    } else if (provider === 'gemini') {
      const nodes = document.querySelectorAll('user-query, model-response');
      if (nodes.length) {
        nodes.forEach((el) => pushRole(el.tagName.toLowerCase() === 'user-query' ? 'user' : 'assistant', el));
      } else {
        document.querySelectorAll('.query-text, message-content, .model-response-text').forEach((el) => {
          pushRole(el.matches('.query-text') ? 'user' : 'assistant', el);
        });
      }
      // Canvas / immersive documents render in a side panel, outside the turns.
      // If one is open, append its text to the last assistant turn.
      const extra = geminiCanvasText();
      if (extra) {
        const last = [...turns].reverse().find((t) => t.role === 'assistant');
        if (last && !last.text.includes(extra.slice(0, 80))) last.text += `\n\n[Canvas document]\n${extra}`;
        else if (!last) turns.push({ role: 'assistant', text: `[Canvas document]\n${extra}` });
      }
    }
    return turns;
  }

  async function scrapeConversation() {
    const provider = detectProvider();
    if (!provider) return { ok: false, error: 'not an AI provider tab' };
    const sessionId = getSessionId(provider);
    if (!sessionId) return { ok: false, error: 'no conversation open (no session id in URL)' };

    let turns = [];
    let title = '';
    let via = 'dom';
    // Prefer the provider's own API (includes artifacts/documents/tool output);
    // fall back to the DOM on any failure.
    try {
      const api = provider === 'claude' ? await fetchClaudeConversation(sessionId)
        : provider === 'chatgpt' ? await fetchChatgptConversation(sessionId)
        : null;
      if (api && api.turns.length) { turns = api.turns; title = api.title; via = 'api'; }
    } catch (e) { /* fall back to DOM scraping */ }
    if (!turns.length) turns = scrapeTurns(provider);
    if (!turns.length) return { ok: false, error: 'no conversation turns found' };

    // Serialize to markdown, capped so a giant chat can't bloat the DB.
    const MAX = 800000;
    let content = '';
    for (const t of turns) {
      const block = `## ${t.role === 'user' ? 'You' : 'Assistant'}\n\n${t.text}\n\n`;
      if (content.length + block.length > MAX) { content += '\n_[truncated]_\n'; break; }
      content += block;
    }
    if (!title) {
      title = (document.title || '').replace(/\s*[-–|]\s*(Claude|ChatGPT|Gemini).*$/i, '').trim();
      if (!title || /^(claude|chatgpt|gemini)$/i.test(title)) {
        const firstUser = turns.find((t) => t.role === 'user');
        title = firstUser ? firstUser.text.split('\n')[0].slice(0, 120) : `${provider} conversation`;
      }
    }
    return { ok: true, provider, sessionId, url: location.href, title, turnCount: turns.length, content: content.trim(), via };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'LP_SCRAPE_CONVERSATION') {
      scrapeConversation()
        .then((r) => sendResponse(r))
        .catch((e) => sendResponse({ ok: false, error: (e && e.message) || String(e) }));
      return true;
    }
    if (msg && msg.type === 'LP_RUN_PROMPT') {
      const provider = msg.provider || detectProvider();
      runPrompt(provider, msg.prompt, msg.mode || 'default')
        .then((text) => sendResponse({ ok: true, text }))
        .catch((err) => sendResponse({ ok: false, error: (err && err.message) || String(err) }));
      return true; // keep the message channel open for the async response
    }
    if (msg && msg.type === 'LP_PING') {
      sendResponse({ ok: true, provider: detectProvider() });
      return true;
    }
  });
})();
