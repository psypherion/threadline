// Continue helper: notices when Claude ends a reply by asking whether to
// continue (or a reply was cut off), then offers a one-click Continue, both
// in the page and as a desktop notification that works from any tab.
// Nothing is sent unless the user clicks Continue.
(() => {
  const { api } = CF;
  const KEY = "cfContinue";
  const DEFAULTS = { enabled: true, notify: true, text: "Continue" };
  let settings = { ...DEFAULTS };
  chrome.storage.local.get(KEY, (o) => (settings = { ...DEFAULTS, ...((o && o[KEY]) || {}) }));
  if (chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((ch) => {
      if (ch[KEY]) settings = { ...DEFAULTS, ...(ch[KEY].newValue || {}) };
    });
  }
  const save = (patch) => chrome.storage.local.set({ [KEY]: { ...settings, ...patch } });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- detection ----------
  const ASKS = [
    /\b(shall|should|can|may)\s+i\s+(continue|keep going|proceed|carry on|go on|resume)\b/i,
    /\b(want|like)\s+me\s+to\s+(continue|keep going|proceed|carry on|go on|resume|finish)\b/i,
    /\blet me know if (you('d| would) like me to|i should) (continue|keep going|proceed|carry on)\b/i,
    /\b(say|type|reply( with)?)\s+["'“]?(continue|go on|keep going)["'”]?\b/i,
    /\bready to (continue|proceed)\b/i,
    /\b(continue|proceed|keep going)\s*\?\s*$/i,
  ];

  function replyText(m) {
    if (Array.isArray(m.content) && m.content.length) {
      return m.content.filter((b) => b.type === "text").map((b) => b.text || "").join("\n");
    }
    return m.text || "";
  }

  function wantsContinue(m) {
    if (!m || m.sender !== "assistant") return false;
    if (/max_tokens|length|pause/i.test(m.stop_reason || "")) return true;
    const tail = replyText(m).trim().slice(-600);
    return ASKS.some((r) => r.test(tail));
  }

  const isStreaming = () =>
    [...document.querySelectorAll("button[aria-label]")].some((b) => /stop (response|generating)/i.test(b.getAttribute("aria-label")));

  let org = null;
  let checking = false;
  let lastCheck = 0;
  let pending = null; // { conv, leaf }
  const asked = new Set();
  const rounds = new Map(); // conv -> continues sent

  async function check() {
    const conv = api.convIdFromUrl();
    if (!conv || !settings.enabled || checking || isStreaming()) return;
    checking = true;
    lastCheck = Date.now();
    try {
      org = org || (await api.orgId());
      const c = await api.getConversation(org, conv);
      const leaf = (c.chat_messages || []).find((m) => m.uuid === c.current_leaf_message_uuid);
      if (!wantsContinue(leaf)) {
        hideBar();
        return;
      }
      pending = { conv, leaf: leaf.uuid };
      showBar();
      if (!asked.has(leaf.uuid)) {
        asked.add(leaf.uuid);
        const away = document.hidden || !document.hasFocus();
        if (settings.notify && away) {
          const tail = replyText(leaf).trim().replace(/\s+/g, " ");
          chrome.runtime.sendMessage({
            type: "cf-continue-ask",
            conv,
            leaf: leaf.uuid,
            chatName: c.name || "Claude",
            preview: tail.length > 150 ? "..." + tail.slice(-150) : tail,
          });
        }
      }
    } catch (_) {
      // Network hiccup or not signed in: try again on the next change.
    } finally {
      checking = false;
    }
  }

  // Check shortly after the page goes quiet, at most every 6 seconds.
  let quiet = null;
  const schedule = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => {
      if (Date.now() - lastCheck >= 6000) check();
      else schedule();
    }, 2500);
  };
  new MutationObserver((muts) => {
    // Changes inside Threadline's own UI aren't new replies.
    if (muts.every((m) => m.target.closest && m.target.closest(".cf-panel, .cf-cbar, .cf-fab, .cf-count, .cf-count-tip, .cf-modes, .cf-rail, .cf-outline, .cf-pet, .cf-bubble, .cf-toast, .cf-pop"))) return;
    schedule();
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(() => Date.now() - lastCheck > 30000 && check(), 30000);

  // ---------- sending ----------
  function composer() {
    return document.querySelector('div[contenteditable="true"].ProseMirror') || document.querySelector('fieldset [contenteditable="true"], [contenteditable="true"]');
  }

  // Type into the message box and press Send, like a person would.
  async function viaComposer(text) {
    const box = composer();
    if (!box || box.innerText.trim()) return false; // never touch a draft the user is writing
    box.focus();
    try {
      document.execCommand("insertText", false, text);
    } catch (_) {
      return false;
    }
    await sleep(250);
    if (!box.innerText.includes(text)) return false;
    const send = [...document.querySelectorAll("button[aria-label]")].find((b) => /send/i.test(b.getAttribute("aria-label")) && !b.disabled);
    if (!send) {
      box.textContent = "";
      return false;
    }
    CF.bypassMode = true; // a plain "Continue" doesn't need the mode instruction
    try {
      send.click();
    } finally {
      CF.bypassMode = false;
    }
    for (let i = 0; i < 15; i++) {
      await sleep(200);
      if (!composer() || !composer().innerText.includes(text)) return true;
    }
    return false;
  }

  async function sendContinue(conv, leaf) {
    if (api.convIdFromUrl() !== conv) throw new Error("This tab has moved to another chat.");
    org = org || (await api.orgId());
    const c = await api.getConversation(org, conv);
    if (c.current_leaf_message_uuid !== leaf) return "stale";
    const text = (settings.text || "Continue").trim();
    rounds.set(conv, (rounds.get(conv) || 0) + 1);
    hideBar();
    if (await viaComposer(text)) return "sent";
    // Fallback: send in the background, then reload so the page shows it.
    setBar("Sending Continue in the background. The page reloads when Claude finishes.");
    await api.sendMessage(org, conv, { prompt: text, attachments: [], files: [], parent: leaf, model: c.model });
    (CF.reload || (() => location.reload()))();
    return "sent-background";
  }

  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (!msg || msg.type !== "cf-do-continue") return;
    sendContinue(msg.conv, msg.leaf)
      .then((r) => respond({ ok: true, result: r }))
      .catch((e) => respond({ ok: false, error: e.message }));
    return true;
  });

  // ---------- in-page bar ----------
  let bar = null;
  function ensureBar() {
    if (bar) return bar;
    bar = document.createElement("div");
    bar.className = "cf-cbar";
    bar.innerHTML =
      '<span class="cf-cbar-text"></span><button class="cf-cbar-go">Continue</button><button class="cf-cbar-x" title="Dismiss">×</button>';
    bar.querySelector(".cf-cbar-go").addEventListener("click", () => {
      if (!pending) return;
      const p = pending;
      sendContinue(p.conv, p.leaf).catch((e) => setBar(`Couldn't send: ${e.message}`));
    });
    bar.querySelector(".cf-cbar-x").addEventListener("click", hideBar);
    return bar;
  }
  function setBar(text, showButton = false) {
    const b = ensureBar();
    b.querySelector(".cf-cbar-text").textContent = text;
    b.querySelector(".cf-cbar-go").style.display = showButton ? "" : "none";
    if (!b.isConnected) document.body.append(b);
    placeBar();
  }
  // Sit just above the message box and above the mode chips, centred on the box.
  function placeBar() {
    if (!bar || !bar.isConnected) return;
    const box = CF.composer && CF.composer.box();
    const frame = box && (box.closest("fieldset") || box.parentElement || box).getBoundingClientRect();
    if (!frame || !frame.width) {
      bar.style.left = "50%";
      bar.style.bottom = "150px";
      return;
    }
    const chips = document.querySelector(".cf-modes");
    const top = chips && chips.isConnected ? Math.min(frame.top, chips.getBoundingClientRect().top) : frame.top;
    bar.style.left = `${Math.round(frame.left + frame.width / 2)}px`;
    bar.style.bottom = `${Math.round(window.innerHeight - top + 10)}px`;
  }
  setInterval(placeBar, 500);
  window.addEventListener("resize", placeBar);
  function showBar() {
    const n = rounds.get(pending.conv) || 0;
    setBar(n ? `Claude is asking to continue (round ${n + 1}).` : "Claude is asking to continue.", true);
  }
  function hideBar() {
    if (bar && bar.isConnected) bar.remove();
  }

  // ---------- settings (shown in the Fork panel) ----------
  function renderSettings(container) {
    const wrap = document.createElement("div");
    wrap.className = "cf-csettings";
    wrap.innerHTML = `
      <strong>Continue helper</strong>
      <label class="cf-row"><input type="checkbox" class="cf-c-on"> Offer Continue when Claude stops to ask</label>
      <label class="cf-row"><input type="checkbox" class="cf-c-notify"> Desktop notification when I'm on another tab</label>
      <label>Message to send<input type="text" class="cf-c-text"></label>`;
    const on = wrap.querySelector(".cf-c-on");
    const notify = wrap.querySelector(".cf-c-notify");
    const text = wrap.querySelector(".cf-c-text");
    on.checked = settings.enabled;
    notify.checked = settings.notify;
    text.value = settings.text;
    on.addEventListener("change", () => save({ enabled: on.checked }));
    notify.addEventListener("change", () => save({ notify: notify.checked }));
    text.addEventListener("change", () => save({ text: text.value.trim() || "Continue" }));
    container.append(wrap);
  }

  CF.cont = { wantsContinue, check, sendContinue, renderSettings };
})();
