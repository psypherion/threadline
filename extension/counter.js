// A small pill above the message box: about how many tokens your draft is, how
// much of the context window the chat already uses, and what it will be after
// you send. Hover or click it for the breakdown.
(() => {
  const KEY = "cfCount";
  const DEFAULTS = { enabled: true, context: 200000 };
  let cfg = { ...DEFAULTS };
  const T = CF.tokens;

  let pill = null;
  let tip = null;
  let chat = null; // { conv, total, stats, domCount }
  let loading = false;
  let lastConv = null;
  let lastDomCount = -1;

  const h = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const domMessages = () => (CF.nav ? CF.nav.messages() : []);
  const streaming = () => [...document.querySelectorAll("button[aria-label]")].some((b) => /stop (response|generating)/i.test(b.getAttribute("aria-label")));
  const draft = () => {
    try {
      return CF.composer.text() || "";
    } catch (_) {
      return "";
    }
  };

  // ---------- chat total ----------
  async function refresh(force) {
    const conv = CF.api.convIdFromUrl();
    if (!conv) {
      chat = null;
      lastConv = null;
      return render();
    }
    const count = domMessages().length;
    if (!force && conv === lastConv && count === lastDomCount) return;
    if (loading || streaming()) return;
    loading = true;
    try {
      const org = await CF.api.orgId();
      const data = await CF.api.getConversation(org, conv);
      const stats = T.fromConversation(data);
      chat = { conv, stats, domCount: count };
      lastConv = conv;
      lastDomCount = count;
      CF.counter.last = stats;
    } catch (_) {
      // Fall back to the text on the page.
      const list = domMessages();
      let you = 0;
      let claude = 0;
      for (const m of list) {
        const n = T.estimate(m.el.innerText || m.el.textContent || "");
        if (m.who === "You") you += n;
        else claude += n;
      }
      chat = { conv, stats: { you, claude, tools: 0, files: 0, images: 0, unknownFiles: 0, total: you + claude, messages: list.length, youCount: 0, claudeCount: 0, fromPage: true }, domCount: list.length };
      lastConv = conv;
      lastDomCount = list.length;
    } finally {
      loading = false;
      render();
    }
  }

  // Text that arrived after the last refresh (a reply still being written).
  function pending() {
    if (!chat) return 0;
    const list = domMessages();
    let n = 0;
    for (const m of list.slice(chat.domCount)) n += T.estimate(m.el.innerText || m.el.textContent || "");
    return n;
  }

  function numbers() {
    const d = draft();
    const dTok = T.estimate(d);
    const used = (chat ? chat.stats.total : 0) + pending();
    const ctx = Number(cfg.context) || 200000;
    return { d, dTok, used, after: used + dTok, ctx, pct: Math.min(999, ((used + dTok) / ctx) * 100) };
  }

  // ---------- pill ----------
  function ensure() {
    if (pill) return pill;
    pill = h("div", "cf-count");
    pill.setAttribute("role", "status");
    pill.append(h("span", "cf-count-bar"), h("span", "cf-count-text"));
    pill.firstChild.append(h("i", "cf-count-fill"));
    pill.addEventListener("mouseenter", openTip);
    pill.addEventListener("mouseleave", () => setTimeout(() => tip && !tip.matches(":hover") && closeTip(), 250));
    pill.addEventListener("click", () => (tip ? closeTip() : openTip()));
    return pill;
  }

  function render() {
    const box = CF.composer && CF.composer.box();
    const onChat = /^\/(chat|new)/.test(location.pathname) || location.pathname === "/";
    if (!cfg.enabled || !box || !onChat) {
      if (pill && pill.isConnected) pill.remove();
      closeTip();
      return;
    }
    const n = numbers();
    const p = ensure();
    const text = p.querySelector(".cf-count-text");
    const parts = [];
    if (n.dTok) parts.push(`✎ ${T.fmt(n.dTok)}`);
    parts.push(`${T.fmt(n.after)} / ${T.fmt(n.ctx)}`);
    const label = parts.join("  ·  ");
    if (text.textContent !== label) text.textContent = label; // only touch the page when something changed
    const width = `${Math.min(100, n.pct)}%`;
    const fill = p.querySelector(".cf-count-fill");
    if (fill.style.width !== width) fill.style.width = width;
    p.classList.toggle("cf-warn", n.pct >= 70 && n.pct < 90);
    p.classList.toggle("cf-full", n.pct >= 90);
    if (!p.isConnected) document.body.append(p);
    place(box);
    if (tip) fillTip();
  }

  function place(box) {
    const frame = (box.closest("fieldset") || box.parentElement || box).getBoundingClientRect();
    if (!frame.width || frame.top < 70) {
      pill.style.display = "none";
      return;
    }
    pill.style.display = "";
    pill.style.left = `${Math.round(frame.left)}px`;
    const chips = document.querySelector(".cf-modes");
    const ch = chips && chips.isConnected ? chips.getBoundingClientRect() : null;
    // Beside the mode chips when they leave room on the left, above them when they don't,
    // or just above the box when the chips are off.
    let top = frame.top - pill.offsetHeight - 8;
    if (ch && ch.height) top = ch.left >= frame.left + pill.offsetWidth + 6 ? ch.top + (ch.height - pill.offsetHeight) / 2 : ch.top - pill.offsetHeight - 6;
    pill.style.top = `${Math.round(top)}px`;
  }

  // ---------- breakdown ----------
  function openTip() {
    if (tip) return;
    tip = h("div", "cf-count-tip");
    tip.addEventListener("mouseleave", () => setTimeout(() => tip && !pill.matches(":hover") && closeTip(), 250));
    document.body.append(tip);
    fillTip();
  }
  function closeTip() {
    if (tip) tip.remove();
    tip = null;
  }
  function fillTip() {
    const n = numbers();
    const s = chat ? chat.stats : null;
    const row = (k, v, sub) => [h("span", `cf-k${sub ? " cf-sub" : ""}`, k), h("span", "cf-v", v)];
    tip.replaceChildren(h("b", null, "Message length"));
    tip.append(
      ...row("This message", n.dTok ? `≈ ${n.dTok.toLocaleString()} tokens` : "empty"),
      ...row("", n.d ? `${n.d.length.toLocaleString()} chars · ${T.words(n.d).toLocaleString()} words` : "")
    );
    if (s) {
      tip.append(...row("Chat so far", `≈ ${(s.total + pending()).toLocaleString()} tokens`));
      if (!s.fromPage) {
        tip.append(...row("your messages", T.fmt(s.you), true), ...row("Claude's replies", T.fmt(s.claude), true));
        if (s.tools) tip.append(...row("tools and results", T.fmt(s.tools), true));
        if (s.files) tip.append(...row("files and images", T.fmt(s.files), true));
      }
    }
    tip.append(...row("After sending", `${Math.round(n.pct)}% of ${T.fmt(n.ctx)}`));
    const note = h(
      "small",
      null,
      (s && s.fromPage ? "Counted from the text on the page. " : "") +
        (s && s.unknownFiles ? `${s.unknownFiles} file(s) whose text claude.ai doesn't share aren't counted. ` : "") +
        "Estimates; Claude's own count can differ by about 15%. Change the context size in Threadline's popup."
    );
    tip.append(note);
    if (n.pct >= 70 && document.querySelector(".cf-fab")) {
      const b = h("button", "cf-act cf-primary cf-small", "⑂ Fork into a fresh chat");
      b.style.cssText = "grid-column:1/-1;margin-top:6px;border:0;border-radius:9px;padding:7px 10px;cursor:pointer;background:linear-gradient(135deg,#d4acf3,#a77ee8);color:#120e17;font:600 12px system-ui,sans-serif";
      b.addEventListener("click", () => {
        closeTip();
        document.querySelector(".cf-fab").click();
      });
      tip.append(b);
    }
    const r = pill.getBoundingClientRect();
    tip.style.left = `${Math.round(Math.max(8, r.left))}px`;
    tip.style.bottom = `${Math.round(window.innerHeight - r.top + 8)}px`;
  }

  // ---------- wiring ----------
  chrome.storage.local.get(KEY, (o) => {
    cfg = { ...DEFAULTS, ...((o && o[KEY]) || {}) };
    refresh(true);
  });
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch) => {
    if (!ch[KEY]) return;
    cfg = { ...DEFAULTS, ...(ch[KEY].newValue || {}) };
    render();
  });
  document.addEventListener(
    "input",
    (e) => {
      const box = CF.composer && CF.composer.box();
      if (box && e.target && (e.target === box || box.contains(e.target))) render();
    },
    true
  );
  let wasBusy = false;
  setInterval(() => {
    const busy = streaming();
    if (wasBusy && !busy) setTimeout(() => refresh(true), 1200); // a reply just finished
    wasBusy = busy;
    if (CF.api.convIdFromUrl() !== lastConv) refresh(true);
    else refresh(false);
    render();
  }, 1000);
  window.addEventListener("resize", render);

  CF.counter = { refresh, render, numbers, last: null, state: () => chat, context: () => Number(cfg.context) || 200000 };
})();
