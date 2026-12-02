// Helpers for Claude's message box. Text goes in as a paste event, which the
// editor handles like a real paste (new lines become paragraphs). If that
// doesn't take, it falls back to the browser's insertText command.
var CF = (globalThis.CF = globalThis.CF || {});

CF.composer = (() => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();

  function box() {
    return (
      document.querySelector('div[contenteditable="true"].ProseMirror') ||
      document.querySelector('fieldset [contenteditable="true"]') ||
      document.querySelector('[contenteditable="true"]')
    );
  }

  function sendButton() {
    return [...document.querySelectorAll("button[aria-label]")].find((b) => /send/i.test(b.getAttribute("aria-label")));
  }

  const text = (b = box()) => (b ? b.innerText || b.textContent || "" : "");

  function caret(b, atStart) {
    b.focus();
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(b);
    r.collapse(atStart);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  async function insert(b, value, atStart) {
    const probe = norm(value).slice(0, 40);
    const before = norm(text(b));
    caret(b, atStart);
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", value);
      b.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    } catch (_) {}
    await sleep(60);
    if (norm(text(b)).includes(probe) && norm(text(b)) !== before) return true;
    caret(b, atStart);
    try {
      document.execCommand("insertText", false, value);
    } catch (_) {}
    await sleep(60);
    return norm(text(b)).includes(probe);
  }

  // Put `prefix` at the very top of the message. The editor keeps its own
  // idea of where the cursor is and may not notice a cursor move made by
  // script, so the text can land at the end. If it does, rewrite the whole
  // message in the right order.
  async function prepend(b, prefix) {
    const original = text(b);
    const want = norm(prefix).slice(0, 30);
    caret(b, true);
    document.dispatchEvent(new Event("selectionchange"));
    await sleep(60);
    await insert(b, prefix, true);
    if (norm(text(b)).startsWith(want)) return true;
    await clear(b);
    const ok = await insert(b, prefix + original, true);
    return ok && norm(text(b)).startsWith(want);
  }

  async function clear(b) {
    b.focus();
    try {
      document.execCommand("selectAll", false, null);
      document.execCommand("delete", false, null);
    } catch (_) {}
    await sleep(40);
    if (norm(text(b))) b.textContent = "";
  }

  return { box, sendButton, text, insert, prepend, clear, sleep };
})();
