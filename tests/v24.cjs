const fs = require("fs");
const vm = require("vm");
const assert = require("assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");
const ROOT = process.argv[2];
const CONV = "abababab-abab-4bab-8bab-abababababab";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

async function page(html, storage = {}, path = `/chat/${CONV}`) {
  const dom = new JSDOM(`<!doctype html><html><head><title>Conformal PINN study - Claude</title></head><body>${html}</body></html>`,
    { url: `https://claude.ai${path}`, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const w = dom.window;
  Object.assign(w, { fetch: async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } }), Response, TextDecoder, TextEncoder, Blob, FormData });
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; }, configurable: true });
  w.document.hasFocus = () => true;
  w.sent = [];
  w.storageListeners = [];
  w.chrome = {
    runtime: { sendMessage: (m, cb) => { w.sent.push(m); cb && cb(null); }, onMessage: { addListener: () => {} }, getURL: (p) => p, lastError: null },
    storage: { local: { get: (k, cb) => cb({ [k]: storage[k] }), set: (o, cb) => { Object.assign(storage, o); cb && cb(); }, remove: (k, cb) => cb && cb() },
      onChanged: { addListener: (f) => w.storageListeners.push(f) } },
  };
  w.setStore = (key, value) => { storage[key] = value; w.storageListeners.forEach((f) => f({ [key]: { newValue: value } })); };
  const m = JSON.parse(fs.readFileSync(`${ROOT}/manifest.json`, "utf8"));
  for (const f of m.content_scripts[0].js) w.eval(fs.readFileSync(`${ROOT}/${f}`, "utf8"));
  await wait(60);
  return w;
}

(async () => {
  // ---------- Threadline steps aside for Claude's own menus ----------
  let w = await page(`<fieldset><div contenteditable="true"></div></fieldset>`);
  assert.ok(!w.document.body.classList.contains("cf-yield"));
  const menu = w.document.createElement("div");
  menu.setAttribute("role", "menu");
  menu.getBoundingClientRect = () => ({ width: 220, height: 160, top: 400, left: 100, right: 320, bottom: 560 });
  w.document.body.append(menu);
  await wait(150);
  assert.ok(w.document.body.classList.contains("cf-yield"), "Claude's menu is open: Threadline steps aside");
  menu.remove();
  await wait(150);
  assert.ok(!w.document.body.classList.contains("cf-yield"), "menu closed: back again");
  const tip = w.document.createElement("div");
  tip.setAttribute("data-radix-popper-content-wrapper", "");
  tip.innerHTML = '<div role="tooltip">Attach</div>';
  tip.getBoundingClientRect = () => ({ width: 60, height: 20 });
  w.document.body.append(tip);
  await wait(150);
  assert.ok(!w.document.body.classList.contains("cf-yield"), "hover tooltips don't count");
  const css = fs.readFileSync(`${ROOT}/styles.css`, "utf8");
  for (const cls of ["cf-modes", "cf-rail", "cf-fab", "cf-cbar"]) {
    const rule = css.match(new RegExp(`\\.${cls} \\{[^}]*z-index: (\\d+)`));
    assert.ok(rule && Number(rule[1]) < 50, `${cls} sits below Claude's menus (z-index ${rule && rule[1]})`);
  }
  console.log("menus ok");

  // ---------- adding a cat leaves the others where they are ----------
  const store = { cfPet: { enabled: true, cats: ["mochi", "pochi"], talk: false } };
  w = await page("<main></main>", store);
  const [m1, p1] = w.CF.pet.pets();
  m1.x = 200; p1.x = 600;
  w.setStore("cfPet", { ...store.cfPet, cats: ["mochi", "pochi", "tabby"] });
  const after = w.CF.pet.pets();
  assert.equal(after.length, 3);
  assert.equal(after[0], m1, "same Mochi, not a new one");
  assert.equal(after[1], p1);
  assert.equal(m1.x, 200);
  assert.equal(p1.x, 600);
  const tabby = after[2];
  assert.ok(Math.min(Math.abs(tabby.x - 200), Math.abs(tabby.x - 600)) > 60, `new cat placed in a free spot (${Math.round(tabby.x)})`);
  // the new walker walks in from the edge instead of popping up
  w.setStore("cfPet", { ...store.cfPet, cats: ["mochi", "pochi", "tabby", "ginger50"] });
  const ginger = w.CF.pet.pets()[3];
  assert.ok(ginger.x < 0 || ginger.x >= w.innerWidth, "starts just off-screen");
  assert.equal(ginger.state, "walk");
  // removing one: the rest stay put
  w.setStore("cfPet", { ...store.cfPet, cats: ["mochi", "ginger50"] });
  assert.equal(w.CF.pet.pets().length, 2);
  assert.equal(w.CF.pet.pets()[0], m1);
  assert.equal(m1.x, 200);
  // changing the mood doesn't move anyone either
  w.setStore("cfPet", { ...store.cfPet, cats: ["mochi", "ginger50"], mood: "lazy" });
  assert.equal(w.CF.pet.pets()[0], m1);
  assert.equal(m1.mood, "lazy");
  console.log("roster ok");

  // ---------- conversations: outer bubbles, removal mid-chat ends cleanly ----------
  w = await page("<main></main>", { cfPet: { enabled: true, cats: ["mochi", "vampire"], talk: true } });
  const [a, b] = w.CF.pet.pets();
  a.x = 300; b.x = 380;
  assert.ok(w.CF.pet.startConvo(0, 1, "greet"));
  assert.equal(a.side, "left");
  assert.equal(b.side, "right");
  await wait(400);
  w.setStore("cfPet", { enabled: true, cats: ["mochi"], talk: true });
  assert.ok(!w.CF.pet.talking(), "chat ended when a cat left");
  assert.ok(!a.busy && a.side === null);
  // cats crowding the same spot spread out
  w = await page("<main></main>", { cfPet: { enabled: true, cats: ["ginger50", "orange"], talk: false, mood: "lazy" } });
  const [g, o] = w.CF.pet.pets();
  for (const c of [g, o]) { c.target = null; c.state = "idle"; c.until = Infinity; c.busy = false; }
  g.x = 400; o.x = 405;
  await wait(200);
  assert.ok([g.state, o.state].includes("walk"), "one steps aside");
  console.log("conversations and spacing ok");

  // ---------- orange cat frames ----------
  const pets = w.CF.pets;
  same(pets.orange.cell, [80, 64]);
  assert.equal(pets.orange.anims.walk.frames.length, 12);
  assert.equal(pets.orange.anims.idle.frames.length, 8);
  console.log("orange cat ok");

  // ---------- spotting a finished task while away ----------
  w = await page(`<button aria-label="Stop response">■</button>`, { cfTask: { notify: true, visit: false, minSec: 0 } });
  w.document.hasFocus = () => false;
  w.CF.taskwatch.check();
  w.document.querySelector('[aria-label="Stop response"]').remove();
  await wait(1100);
  w.CF.taskwatch.check();
  const done = w.sent.find((m) => m.type === "cf-task-done");
  assert.ok(done, "reported");
  assert.equal(done.title, "Conformal PINN study");
  // not when you're watching
  w = await page(`<button aria-label="Stop response">■</button>`, { cfTask: { notify: true, minSec: 0 } });
  w.CF.taskwatch.check();
  w.document.querySelector('[aria-label="Stop response"]').remove();
  w.CF.taskwatch.check();
  assert.ok(!w.sent.some((m) => m.type === "cf-task-done"), "you were looking: no message");
  console.log("task watch ok");

  // ---------- background: notification + a cat visiting the tab you're on ----------
  const notes = [];
  const scripts = [];
  const listeners = [];
  const bgStore = { cfTask: { notify: true, visit: true }, cfPet: { enabled: true, cats: ["orange", "mochi"] } };
  const files = {};
  const bctx = vm.createContext({
    console: { warn() {}, log() {} }, Map, Math, String, Number, Promise, JSON, Uint8Array, Date, setTimeout, btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    fetch: async (u) => ({ ok: true, arrayBuffer: async () => fs.readFileSync(`${ROOT}/${u.replace("ext://", "")}`).buffer }),
    chrome: {
      runtime: { onMessage: { addListener: (f) => listeners.push(f) }, setUninstallURL() {}, getURL: (p) => "ext://" + p },
      notifications: { create: (id, o) => notes.push({ id, ...o }), clear() {}, onButtonClicked: { addListener() {} }, onClicked: { addListener() {} } },
      storage: { local: { get: async (keys) => Object.fromEntries([].concat(keys).map((k) => [k, bgStore[k]])) } },
      permissions: { contains: async () => true },
      tabs: { query: async () => [{ id: 99, url: "https://news.example.com/page" }], update() {} },
      windows: { update() {} },
      scripting: { executeScript: async (o) => { scripts.push(o); return [{ result: true }]; } },
    },
  });
  bctx.self = bctx;
  bctx.importScripts = (f) => vm.runInContext(fs.readFileSync(`${ROOT}/${f}`, "utf8"), bctx);
  vm.runInContext(fs.readFileSync(`${ROOT}/background.js`, "utf8"), bctx);
  const send = (msg, tabId) => listeners.forEach((f) => f(msg, { tab: { id: tabId } }, () => {}));
  send({ type: "cf-task-done", title: "Conformal PINN study", seconds: 95 }, 7);
  await wait(1900);
  const note = notes.find((n) => n.id.startsWith("td|7|"));
  assert.ok(note, "notified");
  assert.equal(note.title, "Master, your task is done ✅");
  assert.match(note.message, /"Conformal PINN study" finished after 2 minutes\./);
  assert.equal(scripts.length, 2, "visit script injected into the tab you're on");
  assert.equal(scripts[0].files[0], "visit.js");
  assert.equal(scripts[0].target.tabId, 99);
  const payload = scripts[1].args[0];
  same(payload.visitors.map((v) => v.id), ["orange", "mochi"]);
  assert.ok(payload.visitors[0].walk === "walk" && payload.visitors[1].walk === null, "only the walker walks in");
  assert.ok(Object.values(payload.visitors[0].files)[0].length > 100, "sprites travel as data");
  // the same tab asked "shall I continue?" just before -> only the Continue notification
  notes.length = 0; scripts.length = 0;
  send({ type: "cf-continue-ask", conv: "c", leaf: "l", chatName: "x" }, 8);
  send({ type: "cf-task-done", title: "x", seconds: 30 }, 8);
  await wait(1900);
  assert.ok(!notes.some((n) => n.id.startsWith("td|")) && !scripts.length);
  console.log("notification and visit ok");

  // ---------- the visit itself, on an ordinary page ----------
  const vdom = new JSDOM(`<!doctype html><body><p>someone's news site</p></body>`, { url: "https://news.example.com/", runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const v = vdom.window;
  v.Element.prototype.attachShadow = function () { const r = v.document.createElement("div"); r.className = "shadow"; this.append(r); this.shadowRoot2 = r; return r; };
  v.sent = [];
  v.chrome = { runtime: { sendMessage: (m) => v.sent.push(m) } };
  v.eval(fs.readFileSync(`${ROOT}/visit.js`, "utf8"));
  payload.visitors.forEach((x) => (x.speed = 6000));
  await v.__threadlineVisit(payload);
  await wait(400);
  const shadow = v.document.getElementById("threadline-visit").shadowRoot2;
  assert.equal(shadow.querySelectorAll(".cat").length, 2);
  assert.match(shadow.textContent, /Master, your task is done!/);
  assert.match(shadow.textContent, /"Conformal PINN study" finished after 2 minutes\./);
  [...shadow.querySelectorAll("button")].find((x) => x.textContent === "Open chat").click();
  same(v.sent[0], { type: "cf-focus-tab", tabId: 7 });
  console.log("visit ok");

  // ---------- keyless search: DuckDuckGo, then Wikipedia ----------
  const calls = [];
  const fl = [];
  const fctx = vm.createContext({
    console: { warn() {} }, Map, Math, String, Promise, JSON, encodeURIComponent, setTimeout, Date,
    fetch: async (u) => {
      calls.push(u);
      if (u.startsWith("https://api.duckduckgo.com/")) return { ok: true, json: async () => ({ Heading: "Conformal prediction", AbstractSource: "Wikipedia", AbstractURL: "https://en.wikipedia.org/wiki/Conformal_prediction", AbstractText: "Conformal prediction is a framework for distribution-free uncertainty. It was introduced by Vovk. More." }) };
      return { ok: false };
    },
    chrome: {
      runtime: { onMessage: { addListener: (f) => fl.push(f) }, setUninstallURL() {}, getURL: (p) => p },
      notifications: { create() {}, clear() {}, onButtonClicked: { addListener() {} }, onClicked: { addListener() {} } },
      storage: { local: { get: async () => ({ cfPet: { source: "web" } }) } }, tabs: {}, windows: {}, permissions: { contains: async () => false },
    },
  });
  fctx.self = fctx;
  fctx.importScripts = (f) => vm.runInContext(fs.readFileSync(`${ROOT}/${f}`, "utf8"), fctx);
  vm.runInContext(fs.readFileSync(`${ROOT}/background.js`, "utf8"), fctx);
  const r = await new Promise((res) => fl.forEach((f) => f({ type: "cf-fact", title: "Conformal prediction", keywords: ["conformal"] }, {}, res)));
  assert.equal(r.title, "Conformal prediction");
  assert.equal(r.text, "Conformal prediction is a framework for distribution-free uncertainty. It was introduced by Vovk.");
  assert.ok(calls[0].startsWith("https://api.duckduckgo.com/") && !calls.some((c) => c.includes("googleapis")), "no key, no Google");
  console.log("keyless search ok");
  console.log("ALL 2.4 TESTS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
