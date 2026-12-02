// Mode chips above Claude's message box. The chosen mode's instruction is
// added to the top of each message when you send it (Enter or the Send
// button). Research opens a form that writes a full review protocol into the
// message box for you to check and send.
(() => {
  const { modes, composer } = CF;
  const KEY = "cfModes";
  let store = { custom: [], byChat: {}, research: {}, after: {}, lists: {}, researchCfg: null };
  let ready = false;
  const persist = () => chrome.storage.local.set({ [KEY]: store });

  // ---------- which mode applies here ----------
  const chatKey = () => CF.api.convIdFromUrl() || "new";
  function currentId() {
    const k = chatKey();
    if (k !== "new" && store.byChat[k] === undefined && store.byChat.new) {
      // A mode picked on a new chat carries over once the chat gets its id.
      store.byChat[k] = store.byChat.new;
      delete store.byChat.new;
      persist();
    }
    return store.byChat[k] || "normal";
  }
  function current() {
    const id = currentId();
    if (id === "research") {
      const cfg = store.research[chatKey()] || store.researchCfg || {};
      return { id, label: "Research", research: true, text: modes.researchPrompt(cfg) };
    }
    return modes.find(id, store.custom);
  }
  const prefixFor = (m) => (m.research ? m.text : modes.prefix(m));
  function choose(id) {
    store.byChat[chatKey()] = id;
    persist();
    render();
  }

  // ---------- adding the instruction on send ----------
  let bypass = false;
  const needsPrefix = (b) => {
    const m = current();
    if (!m.text || bypass || CF.bypassMode) return false;
    const t = composer.text(b);
    return t.trim() && !modes.hasPrefix(t, m);
  };

  async function prefixAndSend(b) {
    const m = current();
    const ok = await composer.prepend(b, prefixFor(m) + "\n\n");
    if (!ok) flash(`Couldn't add the ${m.label} instruction; sending your message as it is.`);
    await composer.sleep(80);
    const send = composer.sendButton();
    if (!send) return;
    bypass = true;
    try {
      send.click();
    } finally {
      bypass = false;
    }
    if (m.research) {
      // The protocol goes with one message only; then switch to the follow-up mode.
      const k = chatKey();
      const next = store.after[k] || "normal";
      delete store.after[k];
      delete store.research[k];
      choose(next);
    }
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const b = composer.box();
      if (!b || !b.contains(e.target) || !needsPrefix(b)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      prefixAndSend(b);
    },
    true
  );
  document.addEventListener(
    "click",
    (e) => {
      const btn = e.target.closest && e.target.closest("button[aria-label]");
      if (!btn || !/send/i.test(btn.getAttribute("aria-label"))) return;
      const b = composer.box();
      if (!b || !needsPrefix(b)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      prefixAndSend(b);
    },
    true
  );

  // ---------- chip bar ----------
  const h = (tag, cls, txt) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  };
  const bar = h("div", "cf-modes");
  let pop = null;

  function render() {
    if (!ready) return;
    const active = currentId();
    bar.textContent = "";
    for (const m of modes.all(store.custom)) {
      const c = h("button", "cf-chip" + (m.id === active ? " cf-on" : ""), m.label);
      if (active === "research" && m.id === (store.after[chatKey()] || "normal")) c.classList.add("cf-next");
      c.type = "button";
      c.title = m.text || "Claude's normal behaviour";
      c.addEventListener("click", () => choose(m.id));
      bar.append(c);
    }
    const r = h("button", "cf-chip cf-chip-research" + (active === "research" ? " cf-on" : ""), "Research");
    r.type = "button";
    r.title = "Set up an exhaustive literature search";
    r.addEventListener("click", openResearch);
    const add = h("button", "cf-chip cf-chip-add", "+");
    add.type = "button";
    add.title = "Make or manage your own modes";
    add.addEventListener("click", openCustom);
    bar.append(r, add);
  }

  function place() {
    const b = composer.box();
    const onChatPage = /^\/(chat|new)/.test(location.pathname) || location.pathname === "/";
    if (!b || !onChatPage) {
      if (bar.isConnected) bar.remove();
      return;
    }
    const frame = (b.closest("fieldset") || b.parentElement || b).getBoundingClientRect();
    if (!frame.width || frame.top < 70) {
      if (bar.isConnected) bar.remove();
      return;
    }
    if (!bar.isConnected) document.body.append(bar);
    // Right-aligned over the message box, clear of Claude's + menu on the left.
    // Leave room on the left for the token counter when it's showing.
    const cnt = document.querySelector(".cf-count");
    const shown = cnt && cnt.isConnected && cnt.style.display !== "none";
    // Only share the row if every chip still fits; otherwise the counter goes on a row above.
    bar.style.maxWidth = `${Math.round(frame.width)}px`;
    const reserve = shown && bar.scrollWidth + cnt.offsetWidth + 10 <= frame.width ? cnt.offsetWidth + 10 : 0;
    bar.style.maxWidth = `${Math.round(frame.width - reserve)}px`;
    bar.style.left = `${Math.round(Math.max(frame.left + reserve, frame.right - bar.offsetWidth))}px`;
    bar.style.top = `${Math.round(frame.top - bar.offsetHeight - 8)}px`;
    if (pop) {
      pop.style.left = `${Math.round(Math.max(frame.left, frame.right - (pop.offsetWidth || 360)))}px`;
      pop.style.bottom = `${Math.round(window.innerHeight - frame.top + bar.offsetHeight + 16)}px`;
    }
  }
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      render();
    }
    place();
  }, 400);
  window.addEventListener("resize", place);

  function flash(msg) {
    const t = h("div", "cf-toast", msg);
    document.body.append(t);
    setTimeout(() => t.remove(), 4000);
  }

  // ---------- popovers ----------
  function closePop() {
    if (pop) pop.remove();
    pop = null;
  }
  function openPop(title) {
    closePop();
    pop = h("div", "cf-pop");
    const head = h("div", "cf-pop-head");
    const x = h("button", "cf-x", "×");
    x.type = "button";
    x.addEventListener("click", closePop);
    head.append(h("strong", null, title), x);
    pop.append(head);
    document.body.append(pop);
    place();
    return pop;
  }
  function field(label, input) {
    const l = h("label", null, label);
    l.append(input);
    return l;
  }
  function input(type, value, placeholder) {
    const i = h(type === "textarea" ? "textarea" : "input");
    if (type !== "textarea") i.type = type;
    if (value != null) i.value = value;
    if (placeholder) i.placeholder = placeholder;
    return i;
  }
  function select(options, value) {
    const s = h("select");
    for (const [v, t] of options) {
      const o = h("option", null, t);
      o.value = v;
      s.append(o);
    }
    s.value = value;
    return s;
  }

  // Research: is Claude's own Research switched on? Best effort; the label is a hint only.
  function researchState() {
    const els = [...document.querySelectorAll('button, [role="button"], [role="menuitemcheckbox"]')].filter((e) =>
      /\bresearch\b/i.test(e.getAttribute("aria-label") || e.textContent || "")
    );
    if (!els.length) return "unknown";
    const on = els.some(
      (e) => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true" || e.getAttribute("data-state") === "on"
    );
    return on ? "on" : "unknown";
  }

  // A dropdown of checkboxes with a filter box. Typing something that isn't in
  // the list offers to add it; additions are saved for next time.
  function multi(name, selected) {
    const def = modes.LISTS[name];
    const sel = new Set(selected);
    const wrap = h("div", "cf-ms");
    const btn = h("button", "cf-ms-btn");
    btn.type = "button";
    const panel = h("div", "cf-ms-panel");
    panel.hidden = true;
    const filter = input("text", "", "Filter, or type a new one to add");
    const box = h("div", "cf-ms-list");
    const add = h("button", "cf-act cf-small cf-ms-add");
    add.type = "button";
    const mine = () => (store.lists[name] = store.lists[name] || []);
    const summary = () => {
      const a = [...sel];
      btn.textContent = a.length ? (a.length <= 3 ? a.join(", ") : `${a.slice(0, 2).join(", ")} +${a.length - 2} more`) : "None selected";
    };
    const draw = () => {
      box.textContent = "";
      const q = filter.value.trim().toLowerCase();
      const groups = { ...def.groups };
      if (mine().length) groups["Added by you"] = mine();
      for (const [g, items] of Object.entries(groups)) {
        const shown = items.filter((i) => !q || i.toLowerCase().includes(q));
        if (!shown.length) continue;
        box.append(h("div", "cf-ms-group", g));
        for (const it of shown) {
          const row = h("label", "cf-row cf-ms-item");
          const cb = input("checkbox");
          cb.checked = sel.has(it);
          cb.addEventListener("change", () => {
            if (cb.checked) sel.add(it);
            else sel.delete(it);
            summary();
          });
          row.append(cb, document.createTextNode(it));
          box.append(row);
        }
      }
      const exists = Object.values(groups).flat().some((i) => i.toLowerCase() === q);
      add.style.display = q && !exists ? "" : "none";
      add.textContent = `Add "${filter.value.trim()}"`;
    };
    add.addEventListener("click", () => {
      const v = filter.value.trim().slice(0, 80);
      if (!v) return;
      mine().push(v);
      sel.add(v);
      persist();
      filter.value = "";
      draw();
      summary();
    });
    filter.addEventListener("input", draw);
    filter.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (add.style.display !== "none") add.click();
      }
    });
    btn.addEventListener("click", () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) filter.focus();
    });
    panel.append(filter, box, add);
    wrap.append(btn, panel);
    summary();
    draw();
    return { el: wrap, value: () => [...sel] };
  }

  function block(label, el) {
    const d = h("div", "cf-field");
    d.append(h("span", "cf-flabel", label), el);
    return d;
  }

  function openResearch() {
    const p = openPop("Research mode");
    const k = chatKey();
    const armed = currentId() === "research";
    const cfg = {
      from: "",
      to: "",
      fields: [],
      venues: [],
      sources: modes.LISTS.sources.defaults,
      depth: "systematic",
      output: "both",
      planFirst: true,
      ...(store.research[k] || store.researchCfg || {}),
    };
    const year = new Date().getFullYear();
    const years = [];
    for (let y = year; y >= 1980; y--) years.push([String(y), String(y)]);
    const from = select([["", "Any"], ...years], cfg.from);
    const to = select([["", "Present"], ...years], cfg.to);
    const yrow = h("div", "cf-yrow");
    yrow.append(from, h("span", null, "to"), to);
    const fields = multi("fields", cfg.fields);
    const venues = multi("venues", cfg.venues);
    const sources = multi("sources", cfg.sources);
    const depth = select([["quick", "Quick scan (15 to 20 sources)"], ["systematic", "Systematic (everything relevant)"]], cfg.depth);
    const output = select([["both", "Report and evidence table"], ["report", "Report only"], ["table", "Evidence table only"]], cfg.output);
    const plan = input("checkbox");
    plan.checked = cfg.planFirst;
    const planRow = h("label", "cf-row");
    planRow.append(plan, document.createTextNode("Stop after the scope so I can approve it"));
    const tip = h(
      "div",
      "cf-tip",
      (researchState() === "on" ? "Claude's Research is on. " : "For the deepest search, switch on Claude's Research (the + button, then Research). It needs web search and a paid plan, and uses your limit faster. ") +
        "Then write your question in the message box as usual and send it. These settings go on top of that one message."
    );
    const go = h("button", "cf-act cf-primary", armed ? "Update" : "Use for my next message");
    go.type = "button";
    go.addEventListener("click", () => {
      const c = {
        from: from.value,
        to: to.value,
        fields: fields.value(),
        venues: venues.value(),
        sources: sources.value(),
        depth: depth.value,
        output: output.value,
        planFirst: plan.checked,
      };
      store.researchCfg = c;
      store.research[k] = c;
      if (!armed) store.after[k] = c.depth === "systematic" ? "keepgoing" : currentId();
      store.byChat[k] = "research";
      persist();
      render();
      closePop();
      const b = composer.box();
      if (b) b.focus();
      flash("Research is set for your next message. Write your question and send it.");
    });
    const btns = h("div", "cf-btns");
    btns.append(go);
    if (armed) {
      const off = h("button", "cf-act", "Turn off");
      off.type = "button";
      off.addEventListener("click", () => {
        const next = store.after[k] || "normal";
        delete store.after[k];
        delete store.research[k];
        store.byChat[k] = next;
        persist();
        render();
        closePop();
      });
      btns.append(off);
    }
    p.append(
      block("Years", yrow),
      block("Fields", fields.el),
      block("Venues", venues.el),
      block("Search in", sources.el),
      block("Depth", depth),
      block("Output", output),
      planRow,
      tip,
      btns
    );
  }

  function openCustom() {
    const p = openPop("Your modes");
    const list = h("div", "cf-mlist");
    const draw = () => {
      list.textContent = "";
      if (!store.custom.length) list.append(h("div", "cf-tip", "No modes of your own yet."));
      for (const m of store.custom) {
        const row = h("div", "cf-mrow");
        row.append(h("span", null, m.label));
        const del = h("button", "cf-act cf-small", "Delete");
        del.type = "button";
        del.addEventListener("click", () => {
          store.custom = store.custom.filter((c) => c.id !== m.id);
          for (const k of Object.keys(store.byChat)) if (store.byChat[k] === m.id) delete store.byChat[k];
          persist();
          render();
          draw();
        });
        row.append(del);
        list.append(row);
      }
    };
    draw();
    const name = input("text", "", "e.g. Reviewer 2");
    const text = input("textarea", "", "What Claude should do in this mode, e.g. Critique my draft like a strict peer reviewer.");
    text.rows = 3;
    const save = h("button", "cf-act cf-primary", "Add mode");
    save.type = "button";
    save.addEventListener("click", () => {
      const label = name.value.trim().slice(0, 24);
      const body = text.value.trim();
      if (!label || !body) return;
      const id = "c-" + Date.now().toString(36);
      store.custom.push({ id, label, text: body });
      persist();
      choose(id);
      name.value = "";
      text.value = "";
      draw();
    });
    p.append(list, field("Name", name), field("Instruction", text), save);
  }

  // Load saved modes last, once everything above exists.
  chrome.storage.local.get(KEY, (o) => {
    store = { custom: [], byChat: {}, research: {}, after: {}, lists: {}, researchCfg: null, ...((o && o[KEY]) || {}) };
    ready = true;
    render();
  });

  // Messages from the toolbar popup.
  chrome.runtime.onMessage.addListener((msg, _s, respond) => {
    if (!msg) return;
    if (msg.type === "cf-state") {
      respond({
        onChat: !!CF.api.convIdFromUrl(),
        mode: currentId(),
        modes: [...modes.all(store.custom).map((m) => ({ id: m.id, label: m.label })), ...(currentId() === "research" ? [{ id: "research", label: "Research (next message)" }] : [])],
      });
    } else if (msg.type === "cf-set-mode") {
      if (msg.id !== "research") {
        delete store.after[chatKey()];
        delete store.research[chatKey()];
        choose(msg.id);
      }
      respond({ ok: true });
    } else if (msg.type === "cf-open-research") {
      openResearch();
      respond({ ok: true });
    }
  });

  CF.modesUI = { render, current, choose, needsPrefix };
})();
