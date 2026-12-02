// Use the last theme straight away so the popup doesn't flash dark, then confirm it below.
try {
  const t = localStorage.getItem("threadline-theme");
  if (t) document.documentElement.dataset.theme = t;
} catch (_) {}
// Toolbar popup: this chat's mode and actions, Continue settings, account,
// feedback links and uninstall.
const C = self.CF_CONFIG || {};
const $ = (s) => document.querySelector(s);
const manifest = chrome.runtime.getManifest();
const FORK_SVG =
  '<svg viewBox="0 0 30 24" aria-hidden="true"><path d="M15 21.6V15.6C15 11.2 12 8.4 7.6 8.4M15 15.6C15 11.2 18 8.4 22.4 8.4" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round"/><path d="M2.4 8.4 8.2 4.4v8zM27.6 8.4 21.8 4.4v8z" fill="currentColor"/></svg>';

$("#name").textContent = C.PRODUCT_NAME || manifest.name;
if (C.TAGLINE) $("#tagline").textContent = C.TAGLINE;
$("#ver").textContent = `Version ${manifest.version}`;

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids);
  return n;
}

function toast(msg) {
  const t = el("div", { className: "toast", textContent: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), 3200);
}

const open = (url) => chrome.tabs.create({ url });

// ---------- this tab ----------
function sendToTab(tab, msg) {
  return new Promise((res) => chrome.tabs.sendMessage(tab.id, msg, (r) => res(chrome.runtime.lastError ? null : r)));
}

async function renderHere() {
  const box = $("#here");
  const [tab] = await new Promise((r) => chrome.tabs.query({ active: true, currentWindow: true }, r));
  const onClaude = !!(tab && /^https:\/\/claude\.ai\//.test(tab.url || ""));
  const status = $("#status");
  box.textContent = "";
  if (!onClaude) {
    status.textContent = "Not on Claude";
    status.classList.add("off");
    box.append(
      el("h2", { textContent: "This tab" }),
      el("p", { textContent: "Open Claude to use modes, forking and the Continue helper." }),
      el("button", { className: "btn primary", textContent: "Open Claude", onclick: () => open("https://claude.ai/new") })
    );
    return;
  }
  const state = await sendToTab(tab, { type: "cf-state" });
  if (!state) {
    status.textContent = "Reload needed";
    status.classList.add("off");
    box.append(
      el("h2", { textContent: "This tab" }),
      el("p", { textContent: "Reload this Claude tab once so the extension can start here." }),
      el("button", { className: "btn primary", textContent: "Reload tab", onclick: () => chrome.tabs.reload(tab.id, {}, () => window.close()) })
    );
    return;
  }
  status.textContent = "Active";
  status.classList.add("live");
  const pick = el("select", {
    onchange: async (e) => {
      await sendToTab(tab, { type: "cf-set-mode", id: e.target.value });
      toast(`Mode set to ${e.target.selectedOptions[0].textContent}.`);
    },
  });
  for (const m of state.modes) pick.append(el("option", { value: m.id, textContent: m.label }));
  pick.value = state.mode;
  box.append(
    el("h2", { textContent: state.onChat ? "This chat" : "New chat" }),
    pick,
    el(
      "div",
      { className: "row" },
      el("button", {
        className: "btn primary",
        html: FORK_SVG + "<span>Fork this chat</span>",
        disabled: !state.onChat,
        title: state.onChat ? "" : "Send a message first; then the chat can be forked",
        onclick: async () => {
          await sendToTab(tab, { type: "cf-open-panel" });
          window.close();
        },
      }),
      el("button", {
        className: "btn",
        textContent: "Research…",
        onclick: async () => {
          await sendToTab(tab, { type: "cf-open-research" });
          window.close();
        },
      })
    ),
    el("button", {
      className: "btn",
      textContent: "Download everything",
      title: "Uploads, Claude's files, artifacts, code blocks and the transcript, sorted into folders",
      disabled: !state.onChat,
      onclick: async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        b.textContent = "Preparing the zip...";
        const r = await sendToTab(tab, { type: "cf-export" });
        b.disabled = false;
        b.textContent = "Download everything";
        toast(r && r.ok ? `Saved ${r.root}.zip to your downloads.` : `Couldn't export: ${(r && r.error) || "reload the Claude tab and try again"}`);
      },
    })
  );
}

// ---------- unfinished fork ----------
chrome.storage.local.get("cfJob", (o) => {
  const job = o && o.cfJob;
  if (!job) return;
  const reading = job.msgs.length - 1;
  const box = $("#job");
  box.hidden = false;
  box.append(
    el("h2", { textContent: "Unfinished fork" }),
    el("p", { textContent: `"${job.sourceName}": ${Math.min(job.next, reading)} of ${reading} parts read. Resume it from the Fork panel in any Claude chat.` }),
    el("button", { className: "btn", textContent: "Open the partly filled chat", onclick: () => open(`https://claude.ai/chat/${job.newId}`) })
  );
});

// ---------- Continue helper ----------
const CK = "cfContinue";
chrome.storage.local.get(CK, (o) => {
  const s = { enabled: true, notify: true, text: "Continue", ...((o && o[CK]) || {}) };
  const on = $("#c-on");
  const notify = $("#c-notify");
  on.checked = s.enabled;
  notify.checked = s.notify;
  const save = () => chrome.storage.local.set({ [CK]: { ...s, enabled: on.checked, notify: notify.checked } });
  on.addEventListener("change", save);
  notify.addEventListener("change", save);
});

// ---------- pet ----------
const PK = "cfPet";
const MAX_PETS = 4;
chrome.storage.local.get(PK, (o) => {
  const saved = (o && o[PK]) || {};
  const s = { enabled: false, facts: true, chatFacts: true, jokes: true, cats: ["ginger50"], talk: true, mood: "random", y: 8, source: "web", googleKey: "", googleCx: "", ...saved };
  if (!Array.isArray(saved.cats) && saved.cat) s.cats = [saved.cat];
  s.cats = s.cats.filter((id) => CF.pets[id]).slice(0, MAX_PETS);
  if (!s.cats.length) s.cats = ["ginger50"];

  const on = $("#p-on");
  const facts = $("#p-facts");
  const chatFacts = $("#p-chatfacts");
  const jokes = $("#p-jokes");
  const talk = $("#p-talk");
  const mood = $("#p-mood");
  const source = $("#p-source");
  const key = $("#p-key");
  const cx = $("#p-cx");
  const btn = $("#p-cats-btn");
  const panel = $("#p-cats");

  const save = () => {
    Object.assign(s, {
      enabled: on.checked, facts: facts.checked, chatFacts: chatFacts.checked, jokes: jokes.checked, talk: talk.checked, mood: mood.value,
      source: source.value, googleKey: key.value.trim(), googleCx: cx.value.trim(),
    });
    show();
    chrome.storage.local.set({ [PK]: { ...s } });
  };

  // Pick up to four cats, grouped by what they can do.
  function drawCats() {
    panel.textContent = "";
    const groups = {};
    for (const [id, p] of Object.entries(CF.pets)) (groups[p.group] = groups[p.group] || []).push([id, p.label]);
    for (const [g, list] of Object.entries(groups)) {
      panel.append(el("div", { className: "ms-group", textContent: g }));
      for (const [id, label] of list) {
        const checked = s.cats.includes(id);
        const full = !checked && s.cats.length >= MAX_PETS;
        const cb = el("input", { type: "checkbox", checked, disabled: full });
        cb.addEventListener("change", () => {
          if (cb.checked) s.cats = [...s.cats, id].slice(0, MAX_PETS);
          else if (s.cats.length > 1) s.cats = s.cats.filter((c) => c !== id);
          else cb.checked = true; // keep at least one cat
          drawCats();
          save();
        });
        panel.append(el("label", { className: "ms-item" + (full ? " off" : "") }, cb, document.createTextNode(label)));
      }
    }
    panel.append(el("div", { className: "ms-note", textContent: `Up to ${MAX_PETS} cats at once.` }));
    const names = s.cats.map((id) => CF.pets[id].label.replace(/\s*\(.*\)$/, ""));
    btn.textContent = names.length <= 2 ? names.join(" + ") : `${names[0]} + ${names.length - 1} more`;
  }
  btn.addEventListener("click", () => (panel.hidden = !panel.hidden));

  function show() {
    $("#pet-opts").hidden = !on.checked;
    $("#p-google").hidden = source.value !== "google" || !facts.checked;
    source.closest(".row").hidden = !facts.checked;
    talk.closest(".switch").style.opacity = s.cats.length > 1 ? "1" : ".5";
  }

  on.checked = s.enabled;
  facts.checked = s.facts;
  chatFacts.checked = s.chatFacts;
  jokes.checked = s.jokes;
  talk.checked = s.talk;
  mood.value = s.mood;
  source.value = s.source;
  key.value = s.googleKey;
  cx.value = s.googleCx;
  drawCats();
  show();
  [on, facts, chatFacts, jokes, talk, mood, source].forEach((n) => n.addEventListener("change", save));
  [key, cx].forEach((n) => n.addEventListener("change", save));
});

// ---------- when Claude finishes ----------
chrome.storage.local.get("cfTask", (o) => {
  const t = { notify: true, visit: false, minSec: 20, ...((o && o.cfTask) || {}) };
  const notify = $("#t-notify");
  const visit = $("#t-visit");
  const min = $("#t-min");
  notify.checked = t.notify;
  min.value = String(t.minSec);
  const save = () => chrome.storage.local.set({ cfTask: { notify: notify.checked, visit: visit.checked, minSec: Number(min.value) } });
  // The visit only stays on if Chrome's permission is still there.
  chrome.permissions.contains({ origins: ["<all_urls>"] }, (has) => {
    visit.checked = t.visit && has;
    if (t.visit && !has) save();
  });
  visit.addEventListener("change", () => {
    if (!visit.checked) return save();
    // Asked only when switched on; the cat appears only after Claude finishes.
    chrome.permissions.request({ origins: ["<all_urls>"] }, (granted) => {
      visit.checked = !!granted;
      if (!granted) toast("Without that permission, the cat can only tell you through the notification.");
      save();
    });
  });
  notify.addEventListener("change", save);
  min.addEventListener("change", save);
});

// ---------- navigation ----------
chrome.storage.local.get("cfNav", (o) => {
  const on = $("#n-on");
  on.checked = !(o && o.cfNav && o.cfNav.enabled === false);
  on.addEventListener("change", () => chrome.storage.local.set({ cfNav: { enabled: on.checked } }));
});

// ---------- token counter ----------
chrome.storage.local.get("cfCount", (o) => {
  const k = { enabled: true, context: 200000, ...((o && o.cfCount) || {}) };
  const on = $("#k-on");
  const ctx = $("#k-ctx");
  on.checked = k.enabled;
  if (![...ctx.options].some((x) => Number(x.value) === Number(k.context))) ctx.append(el("option", { value: String(k.context), textContent: `${Math.round(k.context / 1000)}k` }));
  ctx.value = String(k.context);
  const show = () => (ctx.closest(".row").style.opacity = on.checked ? "1" : ".5");
  show();
  const save = () => {
    show();
    chrome.storage.local.set({ cfCount: { enabled: on.checked, context: Number(ctx.value) } });
  };
  on.addEventListener("change", save);
  ctx.addEventListener("change", save);
});

// ---------- theme ----------
// "Auto" matches the claude.ai page you last had open, or the system if none.
function applyTheme(pref, page) {
  const sys = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  const t = pref === "light" || pref === "dark" ? pref : page || sys;
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem("threadline-theme", t);
  } catch (_) {}
}
chrome.storage.local.get(["cfTheme", "cfPageTheme"], (o) => {
  const pref = (o.cfTheme && o.cfTheme.theme) || "auto";
  const sel = $("#f-theme");
  sel.value = pref;
  applyTheme(pref, o.cfPageTheme);
  sel.addEventListener("change", () => {
    chrome.storage.local.set({ cfTheme: { theme: sel.value } });
    chrome.storage.local.get("cfPageTheme", (p) => applyTheme(sel.value, p.cfPageTheme));
  });
});

// ---------- look ----------
chrome.storage.local.get("cfFont", (o) => {
  const f = { font: "normal", chat: false, ...((o && o.cfFont) || {}) };
  const font = $("#f-font");
  const chat = $("#f-chat");
  font.value = f.font;
  chat.checked = f.chat;
  const show = () => {
    document.body.classList.remove("font-times", "font-typewriter");
    if (font.value !== "normal") document.body.classList.add(`font-${font.value}`);
    chat.closest(".switch").style.opacity = font.value === "normal" ? ".5" : "1";
  };
  show();
  const save = () => {
    show();
    chrome.storage.local.set({ cfFont: { font: font.value, chat: chat.checked } });
  };
  font.addEventListener("change", save);
  chat.addEventListener("change", save);
});

// ---------- help and feedback ----------
const diagnostics = () =>
  `\n\n---\n${C.PRODUCT_NAME || manifest.name} ${manifest.version}\n${navigator.userAgent}`;
const mail = (subject, body) =>
  `mailto:${encodeURIComponent(C.CONTACT_EMAIL)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
const withVersion = (url) => `${url}${url.includes("?") ? "&" : "?"}labels=&body=${encodeURIComponent(`\n\n---\nThreadline ${manifest.version}\n${navigator.userAgent}`)}`;

function wire(id, enabled, action, why) {
  const b = $(id);
  b.disabled = !enabled;
  if (!enabled) b.title = why;
  b.addEventListener("click", action);
}
wire("#docs", !!C.DOCS_URL, () => open(C.DOCS_URL), "");
wire("#feature", !!(C.FEATURE_URL || C.CONTACT_EMAIL), () => open(C.FEATURE_URL || mail(`${C.PRODUCT_NAME}: feature request`, diagnostics())), "");
wire(
  "#bug",
  !!(C.BUG_URL || C.CONTACT_EMAIL),
  () => open(C.BUG_URL ? withVersion(C.BUG_URL) : mail(`${C.PRODUCT_NAME}: problem report`, "What happened:\n\nWhat I expected:\n" + diagnostics())),
  ""
);
wire("#contact", !!C.CONTACT_EMAIL, () => open(mail(`${C.PRODUCT_NAME}: hello`, diagnostics())), "");
wire("#source", !!C.REPO_URL, () => open(C.REPO_URL), "");
wire("#updates", !!(C.RELEASES_URL || C.REPO_URL), () => open(C.RELEASES_URL || `${C.REPO_URL}/releases`), "");
$("#updates").textContent = `Check for updates (you have ${manifest.version})`;
$("#rate").hidden = !C.STORE_URL;
wire("#rate", !!C.STORE_URL, () => open(C.STORE_URL), "");
wire("#privacy", !!C.PRIVACY_URL, () => open(C.PRIVACY_URL), "");
$("#dev").textContent = C.DEVELOPER_NAME || "Psypherion";
$("#dev").addEventListener("click", (e) => {
  e.preventDefault();
  open(C.REPO_URL ? C.REPO_URL.replace(/\/[^/]+$/, "") : "https://github.com/psypherion");
});

// ---------- buy me a coffee ----------
wire("#donate", !!C.DONATE_URL, () => open(C.DONATE_URL), "");
$("#upi").hidden = !C.UPI_ID;
$("#upi").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(C.UPI_ID);
    toast(`Copied ${C.UPI_ID}. Paste it into any UPI app. Thank you!`);
  } catch (_) {
    toast(`UPI ID: ${C.UPI_ID}`);
  }
});

$("#uninstall").addEventListener("click", () => chrome.management.uninstallSelf({ showConfirmDialog: true }));

renderHere();
