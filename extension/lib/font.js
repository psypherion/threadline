// Font choice: Normal, Times New Roman or Typewriter, for Threadline's own
// pieces on the page and, if switched on, for the chat's text as well.
var CF = (globalThis.CF = globalThis.CF || {});

CF.font = (() => {
  const KEY = "cfFont";
  const STACKS = {
    normal: null, // the site's own font
    times: '"Times New Roman", Times, "Liberation Serif", serif',
    typewriter: '"American Typewriter", "Courier Prime", "Courier New", Courier, monospace',
  };
  const root = document.documentElement;

  function apply(v) {
    const s = { font: "normal", chat: false, ...(v || {}) };
    const stack = STACKS[s.font];
    if (stack) {
      root.style.setProperty("--cf-font", stack);
      root.dataset.cfFont = s.font;
    } else {
      root.style.removeProperty("--cf-font");
      delete root.dataset.cfFont;
    }
    if (stack && s.chat) root.dataset.cfFontChat = "1";
    else delete root.dataset.cfFontChat;
  }

  chrome.storage.local.get(KEY, (o) => apply(o && o[KEY]));
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch) => ch[KEY] && apply(ch[KEY].newValue));
  return { STACKS, apply };
})();
