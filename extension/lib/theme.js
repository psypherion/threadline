// Threadline's own look, light or dark, set separately from claude.ai and the
// browser. "auto" follows the claude.ai page you're on (its actual background),
// and falls back to the system setting when the page can't be read.
// Sets <html data-cf-theme="dark|light">; the light rules live in styles.css.
var CF = (globalThis.CF = globalThis.CF || {});

CF.theme = (() => {
  const KEY = "cfTheme";
  const DEFAULTS = { theme: "auto" };
  let pref = { ...DEFAULTS };
  let applied = null;

  // Background colour of the page, ignoring transparent layers.
  function pageBg() {
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const c = getComputedStyle(el).backgroundColor || "";
      const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (m && (m[4] === undefined || Number(m[4]) > 0.5)) return [+m[1], +m[2], +m[3]];
    }
    return null;
  }
  const systemLight = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;
  const luminance = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  function detect() {
    const de = document.documentElement;
    // claude.ai marks its mode on <html> in some versions; trust that first.
    const mode = (de.getAttribute("data-mode") || de.getAttribute("data-theme") || de.className || "").toLowerCase();
    if (/\bdark\b/.test(mode)) return "dark";
    if (/\blight\b/.test(mode)) return "light";
    const bg = pageBg();
    if (bg) return luminance(bg) < 0.5 ? "dark" : "light";
    return systemLight() ? "light" : "dark";
  }

  function resolve(p = pref) {
    return p.theme === "light" || p.theme === "dark" ? p.theme : detect();
  }

  function apply() {
    const t = resolve();
    if (t === applied) return t;
    applied = t;
    document.documentElement.dataset.cfTheme = t;
    // Lets the popup's "Auto" match the claude.ai page instead of the system.
    try {
      if (/claude\.ai$/.test(location.hostname)) chrome.storage.local.set({ cfPageTheme: t });
    } catch (_) {}
    return t;
  }

  function load() {
    try {
      chrome.storage.local.get(KEY, (o) => {
        pref = { ...DEFAULTS, ...((o && o[KEY]) || {}) };
        apply();
      });
      if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch, area) => {
        if (area && area !== "local") return;
        if (ch[KEY]) {
          pref = { ...DEFAULTS, ...(ch[KEY].newValue || {}) };
          applied = null;
          apply();
        }
      });
    } catch (_) {
      apply();
    }
  }

  if (typeof document !== "undefined" && document.documentElement) {
    load();
    // claude.ai can switch its theme without a reload.
    new MutationObserver(() => pref.theme === "auto" && apply()).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-mode", "data-theme", "style"],
    });
    const watchBody = () =>
      document.body &&
      new MutationObserver(() => pref.theme === "auto" && apply()).observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
    if (document.body) watchBody();
    else document.addEventListener("DOMContentLoaded", watchBody, { once: true });
    if (typeof matchMedia === "function") {
      const mq = matchMedia("(prefers-color-scheme: light)");
      if (mq && mq.addEventListener) mq.addEventListener("change", () => pref.theme === "auto" && apply());
    }
    setInterval(() => pref.theme === "auto" && apply(), 3000);
  }

  return { KEY, detect, resolve, apply, current: () => applied, get: () => ({ ...pref }) };
})();
