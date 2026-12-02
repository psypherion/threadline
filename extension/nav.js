// Navigation rail: jump to the top, the bottom, the previous or next message,
// or any message from an outline with a filter. Keyboard (outside the message box):
//   Alt/Option + ↑ / ↓          previous / next message
//   Alt/Option + Shift + ↑ / ↓  top / bottom
//   Alt/Option + J              open the outline
(() => {
  const KEY = "cfNav";
  let enabled = true;
  const USER = '[data-testid="user-message"]';
  const BOT = '.font-claude-response, [data-testid="assistant-message"], .font-claude-message';

  const h = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  };
  const ICON = {
    top: '<path d="M6 13l6-6 6 6M6 19l6-6 6 6"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    bottom: '<path d="M6 5l6 6 6-6M6 11l6 6 6-6"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

  // ---------- finding messages and the scrolling area ----------
  function scrollable(el) {
    for (let p = el && el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p).overflowY;
      if ((s === "auto" || s === "scroll") && p.scrollHeight > p.clientHeight + 20) return p;
    }
    return document.scrollingElement || document.documentElement;
  }

  function messages() {
    let els = [...document.querySelectorAll(`${USER}, ${BOT}`)];
    els = els.filter((e) => !els.some((o) => o !== e && o.contains(e)));
    if (els.length) return els.map((el) => ({ el, who: el.matches(USER) ? "You" : "Claude" }));
    // Fallback when the site's markup changes: the block with the most text-bearing children.
    const sc = scrollable(document.querySelector("fieldset") || document.querySelector('[contenteditable="true"]'));
    if (!sc || sc === document.scrollingElement) return [];
    let best = [];
    for (const d of sc.querySelectorAll(":scope > div, :scope > div > div, :scope > div > div > div, :scope > div > div > div > div")) {
      const kids = [...d.children].filter((k) => (k.innerText || k.textContent || "").trim().length > 15);
      if (kids.length > best.length) best = kids;
    }
    return best.map((el, i) => ({ el, who: i % 2 ? "Claude" : "You" }));
  }

  const preview = (el) => {
    const t = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    return t.length > 90 ? t.slice(0, 90) + "..." : t || "(no text)";
  };

  function currentIndex(list) {
    if (!list.length) return -1;
    const sc = scrollable(list[0].el);
    const top = sc === document.scrollingElement ? 0 : sc.getBoundingClientRect().top;
    let idx = 0;
    list.forEach((m, i) => {
      if (m.el.getBoundingClientRect().top <= top + 90) idx = i;
    });
    return idx;
  }

  function flash(el) {
    el.classList.add("cf-hl");
    setTimeout(() => el.classList.remove("cf-hl"), 1300);
  }

  function go(i) {
    const list = messages();
    if (!list.length) return;
    const k = Math.max(0, Math.min(list.length - 1, i));
    list[k].el.scrollIntoView({ behavior: "smooth", block: "start" });
    flash(list[k].el);
    update();
  }
  function step(d) {
    const list = messages();
    const cur = currentIndex(list);
    go(cur + d);
  }
  function edge(bottom) {
    const list = messages();
    const sc = scrollable(list.length ? list[0].el : document.querySelector("fieldset"));
    sc.scrollTo({ top: bottom ? sc.scrollHeight : 0, behavior: "smooth" });
  }

  // ---------- rail ----------
  const rail = h("div", "cf-rail");
  const counter = h("span", "cf-rail-count", "");
  const btn = (k, title, fn) => {
    const b = h("button", "cf-rail-btn");
    b.type = "button";
    b.title = title;
    b.innerHTML = svg(k);
    b.addEventListener("click", fn);
    return b;
  };
  rail.append(
    btn("top", "Go to the top (Alt+Shift+↑)", () => edge(false)),
    btn("up", "Previous message (Alt+↑)", () => step(-1)),
    btn("list", "Jump to a message (Alt+J)", () => toggleOutline()),
    counter,
    btn("down", "Next message (Alt+↓)", () => step(1)),
    btn("bottom", "Go to the bottom (Alt+Shift+↓)", () => edge(true))
  );

  let outline = null;
  function toggleOutline() {
    if (outline) return closeOutline();
    const list = messages();
    outline = h("div", "cf-outline");
    const head = h("div", "cf-outline-head");
    const filter = h("input");
    filter.type = "text";
    filter.placeholder = `Filter ${list.length} messages, or type a number`;
    const x = h("button", "cf-x", "×");
    x.type = "button";
    x.addEventListener("click", closeOutline);
    head.append(filter, x);
    const box = h("div", "cf-outline-list");
    const cur = currentIndex(list);
    const draw = () => {
      box.textContent = "";
      const q = filter.value.trim().toLowerCase();
      const n = /^\d+$/.test(q) ? Number(q) : null;
      list.forEach((m, i) => {
        const text = preview(m.el);
        if (q && n === null && !text.toLowerCase().includes(q)) return;
        if (n !== null && i + 1 !== n) return;
        const row = h("button", "cf-orow" + (i === cur ? " cf-cur" : "") + (m.who === "You" ? " cf-you" : ""));
        row.type = "button";
        row.append(h("span", "cf-onum", String(i + 1)), h("span", "cf-owho", m.who), h("span", "cf-otext", text));
        row.addEventListener("click", () => {
          go(i);
          closeOutline();
        });
        box.append(row);
      });
      if (!box.children.length) box.append(h("div", "cf-tip", "No messages match."));
    };
    filter.addEventListener("input", draw);
    filter.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeOutline();
      if (e.key === "Enter") {
        const first = box.querySelector(".cf-orow");
        if (first) first.click();
      }
    });
    outline.append(head, box);
    document.body.append(outline);
    draw();
    const curRow = box.querySelector(".cf-cur");
    if (curRow) curRow.scrollIntoView({ block: "center" });
    filter.focus();
  }
  function closeOutline() {
    if (outline) outline.remove();
    outline = null;
  }

  function update() {
    const list = messages();
    const onChat = enabled && /^\/chat\//.test(location.pathname) && list.length >= 2;
    if (!onChat) {
      if (rail.isConnected) rail.remove();
      closeOutline();
      return;
    }
    if (!rail.isConnected) document.body.append(rail);
    counter.textContent = `${currentIndex(list) + 1}/${list.length}`;
  }

  let pending = null;
  const later = () => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      update();
    }, 250);
  };
  document.addEventListener("scroll", later, true);
  setInterval(update, 1500);

  document.addEventListener(
    "keydown",
    (e) => {
      if (!enabled || !e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!/^\/chat\//.test(location.pathname)) return;
      let done = true;
      if (e.key === "ArrowUp") e.shiftKey ? edge(false) : step(-1);
      else if (e.key === "ArrowDown") e.shiftKey ? edge(true) : step(1);
      else if (e.code === "KeyJ") toggleOutline();
      else done = false;
      if (done) e.preventDefault();
    },
    true
  );

  const apply = (v) => {
    enabled = !(v && v.enabled === false);
    update();
  };
  chrome.storage.local.get(KEY, (o) => apply(o && o[KEY]));
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch) => ch[KEY] && apply(ch[KEY].newValue));

  CF.nav = { messages, go, step, edge, toggleOutline, update, currentIndex };
})();
