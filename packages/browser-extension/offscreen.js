// Offscreen document. Reads system clipboard on demand for the background
// service worker, which cannot touch the clipboard directly under MV3.
//
// navigator.clipboard.readText() rejects with "Document is not focused" in an
// offscreen doc (hidden docs never have focus). The portable workaround is a
// hidden textarea + document.execCommand('paste') — that path does not check
// document focus, only target-element focus, which we control.

function readClipboard() {
  const ta = document.getElementById('pb-clip');
  ta.value = '';
  ta.focus();
  const ok = document.execCommand('paste');
  if (!ok) throw new Error('execCommand("paste") returned false');
  return ta.value;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen' || msg.type !== 'read-clipboard') return;
  try {
    sendResponse({ ok: true, text: readClipboard() });
  } catch (err) {
    sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
  // Synchronous response — no need to return true.
});
