// Notices when Claude finishes a long reply or task while you're on another tab
// or window, and tells the background script, which notifies you (and, if you
// allowed it, sends a cat to whatever tab you're on).
(() => {
  const KEY = "cfTask";
  const DEFAULTS = { notify: true, visit: false, minSec: 20 };
  let cfg = { ...DEFAULTS };
  chrome.storage.local.get(KEY, (o) => (cfg = { ...DEFAULTS, ...((o && o[KEY]) || {}) }));
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch) => ch[KEY] && (cfg = { ...DEFAULTS, ...(ch[KEY].newValue || {}) }));

  const streaming = () =>
    [...document.querySelectorAll("button[aria-label]")].some((b) => /stop (response|generating)/i.test(b.getAttribute("aria-label")));
  const title = () => document.title.replace(/\s*[-–|]\s*Claude\s*$/i, "").trim() || "Claude";

  let busy = false;
  let since = 0;
  function check() {
    const on = streaming();
    const now = Date.now();
    if (on && !busy) since = now;
    if (!on && busy) {
      const seconds = Math.round((now - since) / 1000);
      const away = document.hidden || !document.hasFocus();
      if (seconds >= cfg.minSec && away && (cfg.notify || cfg.visit)) {
        try {
          chrome.runtime.sendMessage({ type: "cf-task-done", conv: CF.api.convIdFromUrl(), title: title(), seconds });
        } catch (_) {}
      }
    }
    busy = on;
  }

  // Page changes still reach a background tab even when its timers are slowed down.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      check();
    }, 400);
  }).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(check, 1500);

  CF.taskwatch = { check, state: () => ({ busy, since }) };
})();
