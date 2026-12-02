// config.js holds the developer's links. If it's missing, carry on with defaults
// instead of stopping the whole background script.
try {
  importScripts("config.js");
} catch (e) {
  console.warn("Threadline: config.js not found, using defaults.", e);
}
const CFG = self.CF_CONFIG || {};
try {
  importScripts("lib/pets.js"); // the cats' animations, for visits to other tabs
} catch (e) {
  console.warn("Threadline: pet catalogue not found.", e);
}
const lastAsk = new Map(); // tab id -> when it last asked to continue
// Optional short survey after someone uninstalls.
if (CFG.UNINSTALL_SURVEY_URL) chrome.runtime.setUninstallURL(CFG.UNINSTALL_SURVEY_URL);

// Desktop notifications for the content scripts.
// "cf|..." ids: fork notifications; clicking opens the new chat.
// "cc|..." ids: Continue prompts with [Continue] and [Open chat] buttons.
// Everything needed is kept in the id, so nothing is lost if Chrome
// restarts this worker.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg) return;
  if (msg.type === "cf-notify") {
    chrome.notifications.create(`cf|${Date.now()}|${msg.url || ""}`, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: msg.title || "Threadline",
      message: msg.message || "",
      priority: 2,
      requireInteraction: !!msg.url,
    });
  }
  if (msg.type === "cf-continue-ask" && sender.tab) {
    lastAsk.set(sender.tab.id, Date.now());
    chrome.notifications.create(`cc|${sender.tab.id}|${msg.conv}|${msg.leaf}`, {
      type: "basic",
      iconUrl: "icons/icon128.png",
      title: `Claude is waiting: ${msg.chatName}`,
      message: msg.preview || "Claude asked whether to continue.",
      buttons: [{ title: "Continue" }, { title: "Open chat" }],
      priority: 2,
      requireInteraction: true,
    });
  }
});

function focusTab(tabId) {
  chrome.tabs.update(tabId, { active: true }, (tab) => {
    if (chrome.runtime.lastError || !tab) return;
    chrome.windows.update(tab.windowId, { focused: true });
  });
}

function note(title, message) {
  chrome.notifications.create(`cf|${Date.now()}|`, { type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 1 });
}

chrome.notifications.onButtonClicked.addListener((id, index) => {
  if (id.startsWith("td|")) {
    chrome.notifications.clear(id);
    return focusTab(Number(id.split("|")[1]));
  }
  if (!id.startsWith("cc|")) return;
  const [, tab, conv, leaf] = id.split("|");
  const tabId = Number(tab);
  chrome.notifications.clear(id);
  if (index === 1) return focusTab(tabId);
  chrome.tabs.sendMessage(tabId, { type: "cf-do-continue", conv, leaf }, (res) => {
    if (chrome.runtime.lastError) return note("Couldn't send Continue", "That Claude tab was closed or reloaded. Open the chat and continue there.");
    if (!res || !res.ok) return note("Couldn't send Continue", (res && res.error) || "Open the chat and continue there.");
    if (res.result === "stale") note("Already moved on", "That chat has a newer message, so nothing was sent.");
  });
});

chrome.notifications.onClicked.addListener((id) => {
  const parts = id.split("|");
  if (parts[0] === "cc" || parts[0] === "td") focusTab(Number(parts[1]));
  if (parts[0] === "cf") {
    const url = parts.slice(2).join("|");
    if (url.startsWith("https://claude.ai/")) chrome.tabs.create({ url });
  }
  chrome.notifications.clear(id);
});

// Pet mode: a short fact about what the chat is about.
// Sent: the chat's title and a few keywords from recent messages, only when the
// pet is petted with facts switched on. Never the conversation itself.
const factCache = new Map();
const sentences = (t) => (String(t).match(/[^.!?]+[.!?]+(\s|$)/g) || [t]).map((x) => x.trim());

async function wikiFact(queries) {
  for (const q of queries) {
    if (!q) continue;
    let pages = factCache.get("w:" + q);
    if (!pages) {
      const r = await fetch(`https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=5`, {
        headers: { "Api-User-Agent": "Threadline browser extension" },
      });
      if (!r.ok) continue;
      pages = ((await r.json()).pages || []).filter((p) => p.key);
      factCache.set("w:" + q, pages);
    }
    for (const p of pages.slice(0, 4).sort(() => Math.random() - 0.5)) {
      const r2 = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(p.key)}`);
      if (!r2.ok) continue;
      const sum = await r2.json();
      if (!sum.extract || sum.type === "disambiguation") continue;
      return {
        source: "Wikipedia",
        title: sum.title,
        text: sentences(sum.extract).slice(0, 2).join(" "),
        url: sum.content_urls && sum.content_urls.desktop ? sum.content_urls.desktop.page : null,
      };
    }
  }
  return null;
}

// DuckDuckGo's Instant Answer API: no key or account needed.
async function ddgFact(queries) {
  for (const q of queries) {
    if (!q) continue;
    let j = factCache.get("d:" + q);
    if (!j) {
      const r = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1&t=threadline`);
      if (!r.ok) continue;
      j = await r.json();
      factCache.set("d:" + q, j);
    }
    if (j.AbstractText && j.AbstractText.length >= 40) {
      return { source: j.AbstractSource || "DuckDuckGo", title: j.Heading, text: sentences(j.AbstractText).slice(0, 2).join(" "), url: j.AbstractURL || null };
    }
    const topic = (j.RelatedTopics || []).flatMap((t) => (t.Topics ? t.Topics : [t])).find((t) => t.Text && t.Text.length >= 60);
    if (topic) return { source: "DuckDuckGo", title: null, text: sentences(topic.Text).slice(0, 2).join(" "), url: topic.FirstURL || null };
  }
  return null;
}

// Google's official Programmable Search API, with the user's own key and engine id.
async function googleFact(query, key, cx, keywords) {
  if (!key || !cx || !query) return null;
  let items = factCache.get("g:" + query);
  if (!items) {
    const u = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&num=8&q=${encodeURIComponent(query + " interesting facts")}`;
    const r = await fetch(u);
    if (!r.ok) return null;
    items = (await r.json()).items || [];
    factCache.set("g:" + query, items);
  }
  const clean = (t) =>
    String(t || "")
      .replace(/\s+/g, " ")
      .replace(/^([A-Z][a-z]{2} \d{1,2}, \d{4}|\d+ (days?|hours?|weeks?) ago)\s*(\.\.\.|—|-|·)?\s*/, "")
      .replace(/^\.\.\.\s*/, "")
      .replace(/\s*\.\.\.$/, ".")
      .trim();
  const scored = items
    .map((it) => ({ it, text: clean(it.snippet) }))
    .filter((x) => x.text.length >= 50)
    .map((x) => ({ ...x, score: keywords.filter((k) => x.text.toLowerCase().includes(k)).length + Math.random() * 0.5 }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const best = scored[0];
  return { source: "Google", title: best.it.displayLink, text: best.text, url: best.it.link };
}

chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
  if (!msg || msg.type !== "cf-fact") return;
  (async () => {
    const kw = (msg.keywords || []).slice(0, 5);
    const title = msg.title || "";
    const { cfPet } = await chrome.storage.local.get("cfPet");
    const cfg = cfPet || {};
    let fact = null;
    const focus = msg.focus ? String(msg.focus).slice(0, 60) : "";
    const queries = focus ? [focus, `${focus} ${kw.filter((k) => k !== focus)[0] || ""}`.trim(), title] : [title, kw.slice(0, 3).join(" "), kw.slice(0, 2).join(" "), kw[0]];
    if (cfg.source === "google") fact = await googleFact(focus || title || kw.slice(0, 3).join(" "), cfg.googleKey, cfg.googleCx, kw).catch(() => null);
    if (!fact && cfg.source !== "wikipedia") fact = await ddgFact(queries).catch(() => null);
    if (!fact) fact = await wikiFact(queries).catch(() => null);
    return fact;
  })().then(respond, () => respond(null));
  return true;
});

// ---------- "Master, your task is done" ----------
const fmtTime = (sec) => (sec >= 90 ? `${Math.round(sec / 60)} minutes` : `${sec} seconds`);

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// Package one or two of the user's cats (animations + sprite data) for a visit.
async function visitors(pet) {
  const ids = ((pet && pet.enabled && Array.isArray(pet.cats) && pet.cats) || ["ginger50"]).filter((id) => self.CF && CF.pets[id]).slice(0, 2);
  const out = [];
  for (const id of ids.length ? ids : ["ginger50"]) {
    const d = CF.pets[id];
    const names = [d.idle[0], d.walk, d.pet].filter(Boolean);
    const anims = {};
    const files = {};
    for (const n of names) {
      const a = d.anims[n];
      anims[n] = { frames: a.frames, fps: a.fps, once: !!a.once, file: a.file };
      if (!files[a.file]) files[a.file] = toB64(await (await fetch(chrome.runtime.getURL(a.file))).arrayBuffer());
    }
    out.push({
      id, cell: d.cell, base: d.base, scale: d.scale, facing: d.facing, smooth: !!d.smooth,
      idle: d.idle[0], walk: d.walk || null, pet: d.pet || null, speed: (d.speed && d.speed.walk) || 40, anims, files,
    });
  }
  return out;
}

async function sendCat(fromTab, msg, pet) {
  const allowed = await chrome.permissions.contains({ origins: ["<all_urls>"] }).catch(() => false);
  if (!allowed || !chrome.scripting) return false;
  // Prefer the active tab of whichever window Chrome last focused; if that's
  // still the Claude tab itself (e.g. you alt-tabbed to another app, not
  // another Chrome tab or window), fall back to any other window's active tab.
  const fits = (t) => t && t.id !== fromTab && /^https?:/.test(t.url || "") && !/chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(t.url);
  let [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!fits(tab)) {
    const all = await chrome.tabs.query({ active: true });
    tab = all.find(fits);
  }
  if (!fits(tab)) return false;
  const { cfTheme } = await chrome.storage.local.get("cfTheme");
  const payload = { visitors: await visitors(pet), title: msg.title, seconds: msg.seconds, tabId: fromTab, theme: (cfTheme && cfTheme.theme) || "auto" };
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["visit.js"] });
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (p) => window.__threadlineVisit && window.__threadlineVisit(p), args: [payload] });
  return true;
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg) return;
  if (msg.type === "cf-focus-tab" && msg.tabId) {
    focusTab(Number(msg.tabId));
    return;
  }
  if (msg.type !== "cf-task-done" || !sender.tab) return;
  const fromTab = sender.tab.id;
  // Wait a moment: if Claude stopped to ask "shall I continue?", the Continue
  // notification already covers it.
  setTimeout(async () => {
    if (Date.now() - (lastAsk.get(fromTab) || 0) < 8000) return;
    const { cfTask, cfPet } = await chrome.storage.local.get(["cfTask", "cfPet"]);
    const t = { notify: true, visit: false, ...(cfTask || {}) };
    if (t.notify) {
      chrome.notifications.create(`td|${fromTab}|${Date.now()}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "Master, your task is done ✅",
        message: `"${msg.title}" finished after ${fmtTime(msg.seconds)}.`,
        buttons: [{ title: "Open chat" }],
        priority: 2,
      });
    }
    if (t.visit) sendCat(fromTab, msg, cfPet).catch((e) => console.warn("Threadline: cat couldn't visit this tab.", e));
  }, 1500);
});
