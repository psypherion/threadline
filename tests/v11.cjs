// 1.1: token counter, light/dark theme, facts about the current chat.
const fs = require("fs");
const assert = require("assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");
const ROOT = process.argv[2];
const CONV = "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const conv = {
  uuid: CONV,
  name: "Cache layer for the API",
  current_leaf_message_uuid: "m4",
  chat_messages: [
    { uuid: "m1", parent_message_uuid: "00000000-0000-4000-8000-000000000000", sender: "human", content: [{ type: "text", text: "How should I cache the API responses? ".repeat(20) }],
      attachments: [{ file_name: "notes.txt", extracted_content: "x".repeat(3600) }], files_v2: [{ file_uuid: "f1", file_name: "diagram.png", file_kind: "image" }] },
    { uuid: "m2", parent_message_uuid: "m1", sender: "assistant", content: [{ type: "thinking", thinking: "t".repeat(50000) }, { type: "text", text: "Use a write-through cache. ".repeat(100) },
      { type: "tool_use", name: "web_search", input: { query: "redis ttl" } }, { type: "tool_result", name: "web_search", content: [{ type: "text", text: "r".repeat(7200) }] }] },
    { uuid: "m3", parent_message_uuid: "m2", sender: "human", content: [{ type: "text", text: "Thanks! And eviction?" }] },
    { uuid: "m4", parent_message_uuid: "m3", sender: "assistant", content: [{ type: "text", text: "LRU works well." }] },
    { uuid: "x9", parent_message_uuid: "m1", sender: "assistant", content: [{ type: "text", text: "an abandoned branch ".repeat(500) }] },
  ],
};

const chatHTML = `
  <div data-testid="user-message">How should I cache the API responses? Should the cache live in Redis? What about eviction?</div>
  <div class="font-claude-response"><p>${"Use a write-through cache with Redis. The cache keeps hot keys close. ".repeat(40)}</p>
    <pre><code class="language-python">cache = Redis()</code></pre><pre><code class="language-python">cache.set(k, v)</code></pre><pre><code class="language-js">x()</code></pre>
    <table><tr><td>a</td></tr></table><a href="https://redis.io/docs">docs</a> <a href="https://en.wikipedia.org/wiki/Cache">wiki</a></div>
  <div data-testid="user-message">Thanks! And eviction?</div>
  <div class="font-claude-response">LRU works well for the cache.</div>`;

async function page(html, storage = {}, opts = {}) {
  const dom = new JSDOM(`<!doctype html><html${opts.htmlAttrs || ""}><head><title>Cache layer for the API - Claude</title></head><body${opts.bodyStyle ? ` style="${opts.bodyStyle}"` : ""}>
    <main>${html}</main><fieldset><div contenteditable="true" class="ProseMirror"></div><button aria-label="Send message">↑</button></fieldset></body></html>`,
    { url: `https://claude.ai/chat/${CONV}`, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const w = dom.window;
  w.fetches = 0;
  w.fetch = async (url) => {
    w.fetches++;
    const body = url === "/api/organizations" ? [{ uuid: "org1", capabilities: ["chat"] }] : url.includes("/chat_conversations/") ? (w.convData === null ? null : w.convData || conv) : [];
    if (body === null) return new Response("nope", { status: 500 });
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  Object.assign(w, { Response, TextDecoder, TextEncoder, Blob, FormData });
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; }, configurable: true });
  if (opts.light !== undefined) w.matchMedia = (q) => ({ matches: /light/.test(q) ? opts.light : !opts.light, addEventListener() {} });
  w.document.hasFocus = () => true;
  // give the composer a real-looking box so the pill can be placed
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.tagName === "FIELDSET") return { left: 300, right: 1100, top: 600, bottom: 680, width: 800, height: 80 };
    return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
  };
  w.sent = [];
  w.storageListeners = [];
  w.chrome = {
    runtime: { sendMessage: (m, cb) => { w.sent.push(m); cb && cb(w.factReply || null); }, onMessage: { addListener: () => {} }, getURL: (p) => p, lastError: null },
    storage: { local: { get: (k, cb) => cb(typeof k === "string" ? { [k]: storage[k] } : Object.fromEntries([].concat(k).map((x) => [x, storage[x]]))), set: (o, cb) => { Object.assign(storage, o); cb && cb(); }, remove: (k, cb) => cb && cb() },
      onChanged: { addListener: (f) => w.storageListeners.push(f) } },
  };
  w.store = storage;
  w.setStore = (key, value) => { storage[key] = value; w.storageListeners.forEach((f) => f({ [key]: { newValue: value } }, "local")); };
  const m = JSON.parse(fs.readFileSync(`${ROOT}/manifest.json`, "utf8"));
  for (const f of m.content_scripts[0].js) w.eval(fs.readFileSync(`${ROOT}/${f}`, "utf8"));
  await wait(120);
  return w;
}

(async () => {
  // ---------- token estimates ----------
  let w = await page(chatHTML);
  const T = w.CF.tokens;
  assert.equal(T.estimate(""), 0);
  assert.equal(T.estimate("a".repeat(360)), 100);
  assert.equal(T.estimate("日本語のテキスト"), 9, "about one token per CJK character");
  assert.equal(T.fmt(950), "950");
  assert.equal(T.fmt(1200), "1.2k");
  assert.equal(T.fmt(48210), "48k");
  assert.equal(T.fmt(1000000), "1M");
  assert.equal(T.words("Hello there, it's 3 o'clock"), 5);
  const st = T.fromConversation(conv);
  assert.equal(st.messages, 4, "only the branch you're looking at");
  assert.equal(st.youCount, 2);
  assert.equal(st.images, 1);
  assert.equal(st.files, 1000 + T.IMAGE_TOKENS, "extracted text plus a typical image");
  assert.ok(st.tools >= 2000, "tool results count");
  assert.ok(st.claude < 1000, `earlier thinking isn't counted (${st.claude})`);
  assert.equal(st.total, st.you + st.claude + st.tools + st.files);
  console.log("estimates ok");

  // ---------- the counter pill ----------
  await wait(1300);
  const pill = w.document.querySelector(".cf-count");
  assert.ok(pill, "pill shows on a chat page");
  assert.match(pill.textContent, new RegExp(`${T.fmt(st.total)} / 200k`), pill.textContent);
  assert.ok(!/✎/.test(pill.textContent), "no draft count while the box is empty");
  const box = w.document.querySelector(".ProseMirror");
  box.textContent = "x".repeat(3600);
  box.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.match(pill.textContent, /✎ 1k/, pill.textContent);
  const n = w.CF.counter.numbers();
  assert.equal(n.after, st.total + 1000);
  pill.dispatchEvent(new w.Event("mouseenter"));
  const tip = w.document.querySelector(".cf-count-tip");
  assert.ok(tip && /Message length/.test(tip.textContent) && /3,600 chars/.test(tip.textContent) && /Claude's replies/.test(tip.textContent), tip && tip.textContent);
  // a small context window: warning colours and the fork shortcut
  w.document.body.insertAdjacentHTML("beforeend", '<button class="cf-fab">Fork</button>');
  let forked = 0;
  w.document.querySelector(".cf-fab").addEventListener("click", () => forked++);
  w.setStore("cfCount", { enabled: true, context: Math.round((st.total + 1000) / 0.8) });
  assert.ok(pill.classList.contains("cf-warn") && !pill.classList.contains("cf-full"), pill.className);
  pill.dispatchEvent(new w.Event("click"));
  pill.dispatchEvent(new w.Event("click"));
  const forkBtn = [...w.document.querySelectorAll(".cf-count-tip button")].find((b) => /Fork/.test(b.textContent));
  assert.ok(forkBtn, "fork offered at 70% and over");
  forkBtn.click();
  assert.equal(forked, 1);
  w.setStore("cfCount", { enabled: true, context: st.total });
  assert.ok(pill.classList.contains("cf-full"));
  // the chips leave room for it
  const css = fs.readFileSync(`${ROOT}/styles.css`, "utf8");
  assert.ok(/\.cf-count \{[^}]*z-index: 40/.test(css), "below Claude's menus");
  assert.ok(/body\.cf-yield \.cf-count/.test(css), "steps aside for Claude's menus");
  // switched off
  w.setStore("cfCount", { enabled: false, context: 200000 });
  assert.ok(!w.document.querySelector(".cf-count"), "gone when switched off");
  console.log("counter ok");

  // falls back to the page's text when the conversation can't be fetched
  const wf = await page(chatHTML, {}, {});
  wf.convData = null;
  await wf.CF.counter.refresh(true);
  assert.ok(wf.CF.counter.state().stats.fromPage);
  assert.ok(wf.CF.counter.state().stats.total > 300);
  console.log("counter fallback ok");

  // ---------- theme ----------
  let wt = await page("", {}, { bodyStyle: "background-color: rgb(250, 249, 245)", light: false });
  assert.equal(wt.document.documentElement.dataset.cfTheme, "light", "auto follows the light claude.ai page, not the dark system");
  assert.equal(wt.store.cfPageTheme, "light", "remembered for the popup");
  wt = await page("", {}, { bodyStyle: "background-color: rgb(38, 38, 36)", light: true });
  assert.equal(wt.document.documentElement.dataset.cfTheme, "dark");
  wt.setStore("cfTheme", { theme: "light" });
  assert.equal(wt.document.documentElement.dataset.cfTheme, "light", "a fixed choice wins over the page");
  wt.setStore("cfTheme", { theme: "auto" });
  assert.equal(wt.document.documentElement.dataset.cfTheme, "dark");
  wt = await page("", {}, { htmlAttrs: ' data-mode="light"', bodyStyle: "background-color: rgb(20, 20, 20)" });
  assert.equal(wt.document.documentElement.dataset.cfTheme, "light", "claude.ai's own mode marker comes first");
  wt = await page("", { cfTheme: { theme: "dark" } }, { bodyStyle: "background-color: white" });
  assert.equal(wt.document.documentElement.dataset.cfTheme, "dark");
  for (const cls of ["cf-chip", "cf-panel", "cf-pop", "cf-bubble", "cf-count", "cf-rail", "cf-outline"]) {
    assert.ok(new RegExp(`html\\[data-cf-theme="light"\\][^{]*\\.${cls}\\b`).test(css), `light style for .${cls}`);
  }
  const pcss = fs.readFileSync(`${ROOT}/popup.css`, "utf8");
  assert.ok(/html\[data-theme="light"\] \{[^}]*--bg:/.test(pcss), "popup light palette");
  const visit = fs.readFileSync(`${ROOT}/visit.js`, "utf8");
  assert.ok(/\.light \.bubble/.test(visit), "visiting cats have a light bubble too");
  console.log("theme ok");

  // ---------- facts about this chat ----------
  w = await page(chatHTML);
  const facts = w.CF.chatfacts.all(w.CF.nav.messages(), { stats: st, context: 200000 });
  const has = (re) => assert.ok(facts.some((f) => re.test(f)), `missing ${re}: ${facts.join(" | ")}`);
  has(/^This chat has 4 messages: 2 from you and 2 from Claude\.$/);
  has(/Claude wrote 3 code blocks here, mostly Python\./);
  has(/You've asked 4 questions/);
  has(/links to 2 different web pages/);
  has(/There is 1 table/);
  has(/comes up most here is “cache”/);
  has(/tokens so far/);
  has(/You've shared 1 image/);
  // the pet says them, before web facts, and never repeats itself straight away
  w = await page(chatHTML, { cfPet: { enabled: true, facts: false, chatFacts: true, jokes: false, cats: ["mochi"] } });
  const said = [];
  for (let i = 0; i < 4; i++) {
    await w.CF.pet.petIt();
    said.push(w.document.querySelector(".cf-bubble div").textContent);
  }
  assert.ok(said.every((s) => w.CF.chatfacts.all(w.CF.nav.messages(), {}).includes(s) || /tokens|image/.test(s)), said.join(" | "));
  assert.equal(new Set(said).size, 4, "no repeats in a row");
  assert.ok(!w.sent.some((m) => m.type === "cf-fact"), "chat facts need no lookup");
  // with web facts on too, they take turns; web lookups rotate through the chat's keywords
  w = await page(chatHTML, { cfPet: { enabled: true, facts: true, chatFacts: true, jokes: false, cats: ["mochi"] } });
  w.factReply = { source: "Wikipedia", title: "Cache (computing)", text: "A cache stores data so future requests are faster.", url: "https://en.wikipedia.org/wiki/Cache_(computing)" };
  const kinds = [];
  for (let i = 0; i < 4; i++) {
    await w.CF.pet.petIt();
    kinds.push(/stores data/.test(w.document.querySelector(".cf-bubble").textContent) ? "web" : "chat");
    await wait(2600);
  }
  assert.equal(kinds.join(","), "chat,web,chat,web");
  const asks = w.sent.filter((m) => m.type === "cf-fact");
  assert.equal(asks.length, 2);
  assert.ok(!asks[0].focus && asks[1].focus, "first by title, then by a keyword");
  assert.ok(w.CF.pet.context().keywords.includes(asks[1].focus));
  console.log("chat facts ok");

  // background: a focus keyword leads the search
  const vm = require("vm");
  const queries = [];
  const bg = { listeners: [] };
  const ctx = vm.createContext({
    console, URL, Map, Set, Promise, Date, Math, JSON, encodeURIComponent,
    fetch: async (u) => { queries.push(decodeURIComponent(String(u).match(/q=([^&]*)/)?.[1] || "")); return new Response("{}", { status: 200 }); },
    chrome: { runtime: { onMessage: { addListener: (f) => bg.listeners.push(f) }, setUninstallURL() {}, lastError: null },
      notifications: { create() {}, clear() {}, onButtonClicked: { addListener() {} }, onClicked: { addListener() {} } },
      storage: { local: { get: async () => ({ cfPet: { source: "web" } }) } }, tabs: {}, windows: {} },
    importScripts: () => {},
  });
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync(`${ROOT}/background.js`, "utf8"), ctx);
  await new Promise((res) => { for (const f of bg.listeners) f({ type: "cf-fact", title: "Cache layer for the API", keywords: ["cache", "redis", "eviction"], focus: "redis" }, {}, res); });
  assert.equal(queries[0], "redis", queries.join(" | "));
  console.log("focused lookup ok");

  console.log("ALL 1.1 TESTS PASSED");
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
