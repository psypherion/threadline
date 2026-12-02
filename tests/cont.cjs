const fs = require("fs");
const vm = require("vm");
const assert = require("assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");
const ROOT = process.argv[2];
const CONV = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ROOTP = "00000000-0000-4000-8000-000000000000";

const conv = {
  uuid: CONV, name: "Paper B figures", model: "m-1", current_leaf_message_uuid: "a1",
  chat_messages: [
    { uuid: "h1", parent_message_uuid: ROOTP, sender: "human", content: [{ type: "text", text: "run all experiments" }] },
    { uuid: "a1", parent_message_uuid: "h1", sender: "assistant", content: [{ type: "text", text: "Finished runs 1 to 4 of 10. Results so far look stable. Shall I continue with runs 5 to 10?" }] },
  ],
};
const completions = [];
async function fakeFetch(url, opts = {}) {
  url = String(url);
  const res = (s, b, t = "application/json") => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: s, headers: { "content-type": t } });
  if (url === "/api/organizations") return res(200, [{ uuid: "org1", capabilities: ["chat"] }]);
  if (url.startsWith(`/api/organizations/org1/chat_conversations/${CONV}?`)) return res(200, conv);
  if (url.endsWith(`${CONV}/completion`)) {
    const b = JSON.parse(opts.body); completions.push(b);
    return res(200, 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n\n', "text/event-stream");
  }
  return res(404, "no");
}

// --- background worker with fake chrome APIs ---
const bg = { notes: [], cleared: [], toTab: null, listeners: {} };
const bgChrome = {
  runtime: { onMessage: { addListener: (f) => (bg.msgs = [...(bg.msgs || []), f]) }, lastError: null },
  notifications: {
    create: (id, o) => bg.notes.push({ id, ...o }), clear: (id) => bg.cleared.push(id),
    onButtonClicked: { addListener: (f) => (bg.listeners.button = f) }, onClicked: { addListener: (f) => (bg.listeners.click = f) },
  },
  tabs: { update: (id, o, cb) => cb && cb({ windowId: 1 }), create: () => {}, sendMessage: (tabId, msg, cb) => bg.toTab(msg, cb) },
  windows: { update: () => {} },
};
bgChrome.runtime.setUninstallURL = (u) => (bg.uninstallURL = u);
const bgCtx = vm.createContext({ chrome: bgChrome, Number, console });
bgCtx.self = bgCtx;
bgCtx.importScripts = (f) => {
  vm.runInContext(fs.readFileSync(`${ROOT}/${f}`, "utf8"), bgCtx);
  bgCtx.CF_CONFIG.UNINSTALL_SURVEY_URL = "https://example.com/bye"; // as if the developer filled it in
};
vm.runInContext(fs.readFileSync(`${ROOT}/background.js`, "utf8"), bgCtx);

async function page(composerHTML) {
  const vc = new VirtualConsole(); // swallow jsdom "not implemented: navigation"
  const dom = new JSDOM(`<!doctype html><body><main><div class="msgs"></div><fieldset>${composerHTML}<button aria-label="Send message">↑</button></fieldset></main></body>`,
    { url: `https://claude.ai/chat/${CONV}`, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  Object.assign(w, { fetch: fakeFetch, Response, TextDecoder, TextEncoder, Blob, FormData });
  w.document.hasFocus = () => false; // user is on another tab
  w.sent = []; w.reloaded = 0;
  const listeners = [];
  w.chrome = {
    runtime: {
      sendMessage: (m) => { w.sent.push(m); for (const f of bg.msgs) f(m, { tab: { id: 7 } }, () => {}); },
      onMessage: { addListener: (f) => listeners.push(f) },
    },
    storage: { local: { get: (k, cb) => cb({}), set: (o, cb) => cb && cb(), remove: (k, cb) => cb && cb() }, onChanged: { addListener: () => {} } },
  };
  // route background -> tab messages into this page
  bg.toTab = (msg, cb) => { for (const f of listeners) f(msg, {}, cb); };
  // a composer that behaves like ProseMirror + Send button that empties it
  w.document.execCommand = (cmd, _ui, text) => { const box = w.document.querySelector('[contenteditable="true"]'); box.textContent += text; return true; };
  const box = w.document.querySelector('[contenteditable="true"]');
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; }, configurable: true });
  w.document.querySelector('button[aria-label="Send message"]').addEventListener("click", () => { w.sent.push({ type: "SEND_CLICK", text: box.textContent }); box.textContent = ""; });
  const m = JSON.parse(fs.readFileSync(`${ROOT}/manifest.json`, "utf8"));
  for (const f of m.content_scripts[0].js) w.eval(fs.readFileSync(`${ROOT}/${f}`, "utf8"));
  w.CF.reload = () => w.reloaded++;
  return w;
}
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // 1. Detection
  let w = await page('<div contenteditable="true" class="ProseMirror"></div>');
  const W = (t, extra = {}) => w.CF.cont.wantsContinue({ sender: "assistant", content: [{ type: "text", text: t }], ...extra });
  for (const t of ["Shall I continue with the next batch?", "Want me to keep going?", "Reply 'continue' and I'll finish the rest.", "Let me know if you'd like me to proceed.", "Should I proceed?"]) assert.ok(W(t), t);
  for (const t of ["Here is the final answer.", "The function will continue to run in the background.", "Done. All 10 runs complete."]) assert.ok(!W(t), t);
  assert.ok(W("partial", { stop_reason: "max_tokens" }));
  console.log("detection ok");

  // 2. Page change -> check -> notification with buttons; only once per reply
  w.document.querySelector(".msgs").append(w.document.createTextNode("new reply rendered"));
  await wait(3200);
  assert.equal(w.sent.filter((m) => m.type === "cf-continue-ask").length, 1, "one ask");
  const note = bg.notes.find((n) => n.id.startsWith("cc|"));
  same(note.buttons.map((b) => b.title), ["Continue", "Open chat"]);
  assert.match(note.title, /Paper B figures/);
  assert.ok(w.document.querySelector(".cf-cbar"), "in-page bar shown");
  await w.CF.cont.check();
  assert.equal(w.sent.filter((m) => m.type === "cf-continue-ask").length, 1, "no repeat notification for the same reply");
  console.log("notification:", note.title, "|", note.message);

  // 3. Press Continue on the notification -> typed into the box and Send clicked
  let result = null;
  bg.toTab = ((orig) => (msg, cb) => orig(msg, (r) => { result = r; cb(r); }))(bg.toTab);
  bg.listeners.button(note.id, 0);
  await wait(1500);
  same(result, { ok: true, result: "sent" });
  same(w.sent.find((m) => m.type === "SEND_CLICK"), { type: "SEND_CLICK", text: "Continue" });
  assert.equal(completions.length, 0, "no background request needed");
  assert.ok(!w.document.querySelector(".cf-cbar"), "bar hidden after sending");
  console.log("composer path ok");

  // 4. User has a draft typed -> draft untouched, sent in the background instead, page reloads
  w = await page('<div contenteditable="true" class="ProseMirror">my half-written note</div>');
  let r2 = null;
  bg.toTab = ((orig) => (msg, cb) => orig(msg, (r) => { r2 = r; cb(r); }))(bg.toTab);
  bg.listeners.button(note.id, 0);
  await wait(1500);
  same(r2, { ok: true, result: "sent-background" });
  assert.equal(w.document.querySelector('[contenteditable="true"]').textContent, "my half-written note");
  assert.equal(completions.length, 1);
  assert.equal(completions[0].prompt, "Continue");
  assert.equal(completions[0].parent_message_uuid, "a1");
  assert.equal(w.reloaded, 1);
  console.log("background fallback ok");

  // 5. Old notification after the chat moved on -> nothing sent
  conv.current_leaf_message_uuid = "a2";
  conv.chat_messages.push({ uuid: "a2", parent_message_uuid: "h1", sender: "assistant", content: [{ type: "text", text: "All done." }] });
  let r3 = null;
  w = await page('<div contenteditable="true" class="ProseMirror"></div>');
  bg.toTab = ((orig) => (msg, cb) => orig(msg, (r) => { r3 = r; cb(r); }))(bg.toTab);
  bg.listeners.button(note.id, 0);
  await wait(800);
  same(r3, { ok: true, result: "stale" });
  assert.ok(bg.notes.some((n) => n.title === "Already moved on"));
  assert.equal(completions.length, 1);
  console.log("stale guard ok");

  // 6. "Open chat" button focuses the tab and sends nothing
  const before = completions.length;
  bg.listeners.button(note.id, 1);
  await wait(200);
  assert.equal(completions.length, before);
  assert.equal(bg.uninstallURL, "https://example.com/bye", "uninstall survey page set from config");
  {
    const missingCfg = vm.createContext({ chrome: { ...bgChrome, runtime: { ...bgChrome.runtime, onMessage: { addListener() {} } } }, Number, console: { warn() {} } });
    missingCfg.self = missingCfg;
    missingCfg.importScripts = () => { throw new Error("NetworkError: failed to load config.js"); };
    vm.runInContext(fs.readFileSync(`${ROOT}/background.js`, "utf8"), missingCfg);
  }
  console.log("ALL CONTINUE TESTS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
