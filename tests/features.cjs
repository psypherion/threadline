const fs = require("fs");
const assert = require("assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");
const ROOT = process.argv[2];
const CONV = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const ROOTP = "00000000-0000-4000-8000-000000000000";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const conv = {
  uuid: CONV, name: "Conformal PINN study", current_leaf_message_uuid: "a2",
  chat_messages: [
    { uuid: "h1", parent_message_uuid: ROOTP, sender: "human", content: [{ type: "text", text: "Here's my data and a plot" }],
      attachments: [{ id: "t1", file_name: "results.csv", extracted_content: "x,y\n1,2" }],
      files_v2: [{ file_uuid: "img1", file_name: "plot.png", preview_url: "/files/plot.png" }] },
    { uuid: "a1", parent_message_uuid: "h1", sender: "assistant", content: [
      { type: "text", text: "Here is the script.\n\n**train.py**\n```python\nprint('train')\n```\nAnd a helper:\n```js\nconsole.log(1)\n```\n```python title=src/utils/io.py\ndef load(): pass\n```" },
      { type: "tool_use", name: "artifacts", input: { command: "create", id: "rep", title: "Report", type: "text/markdown", content: "# Report" } },
      { type: "tool_use", name: "SendUserFile", input: { files: ["/home/claude/out/figure1.png", "/home/claude/out/missing.pdf"] } },
      { type: "tool_result", content: [{ type: "text", text: "2 files delivered.\n /home/claude/out/figure1.png → file_uuid: 11111111-2222-4333-8444-555555555555" }] },
    ], files_v2: [{ file_uuid: "gen1", file_name: "summary.txt", document_asset: { url: "/files/summary.txt" } }] },
    { uuid: "h2", parent_message_uuid: "a1", sender: "human", content: [{ type: "text", text: "thanks, and the doc?" }] },
    { uuid: "a2", parent_message_uuid: "h2", sender: "assistant", content: [{ type: "text", text: "Done: https://claude.ai/artifact/AbCd1234 and ```bash\nls ../../etc\n```" }] },
  ],
};

async function fakeFetch(url) {
  url = String(url);
  const ok = (body, type) => new Response(body, { status: 200, headers: { "content-type": type } });
  if (url === "/api/organizations") return new Response(JSON.stringify([{ uuid: "org1", capabilities: ["chat"] }]), { status: 200, headers: { "content-type": "application/json" } });
  if (url.startsWith(`/api/organizations/org1/chat_conversations/${CONV}?`)) return new Response(JSON.stringify(conv), { status: 200, headers: { "content-type": "application/json" } });
  if (url === "/files/plot.png") return ok(new Uint8Array([137, 80, 78, 71]), "image/png");
  if (url === "/files/summary.txt") return ok("summary", "text/plain");
  if (url.includes("wiggle/download-file") && url.includes("figure1.png")) return ok(new Uint8Array([1, 2, 3]), "image/png");
  if (url.includes("wiggle/download-file")) return ok("<html>app</html>", "text/html"); // not a file
  return new Response("no", { status: 404 });
}

async function page(html, path = `/chat/${CONV}`, storage = {}) {
  const dom = new JSDOM(`<!doctype html><html><head><title>Conformal PINN study - Claude</title></head><body>${html}</body></html>`,
    { url: `https://claude.ai${path}`, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const w = dom.window;
  Object.assign(w, { fetch: fakeFetch, Response, TextDecoder, TextEncoder, Blob, FormData });
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; }, configurable: true });
  w.document.hasFocus = () => true;
  w.sent = [];
  w.downloads = [];
  w.URL.createObjectURL = (b) => { w.lastBlob = b; return "blob:x"; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { if (this.download) w.downloads.push(this.download); };
  w.Element.prototype.scrollIntoView = function () { w.scrolledTo = this; };
  w.chrome = {
    runtime: { sendMessage: (m, cb) => { w.sent.push(m); if (cb) cb(m.type === "cf-fact" ? w.factReply : undefined); }, onMessage: { addListener: () => {} }, getURL: (p) => p, lastError: null },
    storage: { local: { get: (k, cb) => cb({ [k]: storage[k] }), set: (o, cb) => { Object.assign(storage, o); cb && cb(); }, remove: (k, cb) => cb && cb() }, onChanged: { addListener: () => {} } },
  };
  const m = JSON.parse(fs.readFileSync(`${ROOT}/manifest.json`, "utf8"));
  for (const f of m.content_scripts[0].js) w.eval(fs.readFileSync(`${ROOT}/${f}`, "utf8"));
  await wait(50);
  return w;
}

(async () => {
  // ---------- export ----------
  let w = await page("<main></main>");
  const { root, files, missing, agentCount, blocks } = await w.CF.exporter.build("org1", conv);
  const names = files.map((f) => f.name);
  console.log(names.join("\n"));
  const has = (p) => assert.ok(names.includes(`${root}/${p}`), `missing ${p}`);
  has("README.md"); has("conversation.md"); has("conversation.json");
  has("uploads/results.csv"); has("uploads/plot.png");
  has("claude-files/summary.txt"); has("claude-files/figure1.png");
  has("artifacts/Report.md");
  has("code-blocks/reply-01/train.py"); has("code-blocks/reply-01/block-2.js"); has("code-blocks/reply-01/src/utils/io.py");
  has("code-blocks/reply-02/block-1.sh");
  has("published-artifacts.md");
  assert.equal(agentCount, 1);
  assert.equal(blocks, 4);
  assert.ok(missing.some((m) => m.includes("missing.pdf")), "unfetchable file listed");
  assert.ok(names.every((n) => !n.includes("..")), "no path escapes");
  const readme = files.find((f) => f.name.endsWith("README.md")).data;
  assert.match(readme, /Couldn't be downloaded[\s\S]*missing\.pdf/);
  assert.equal(files.find((f) => f.name.endsWith("train.py")).data, "print('train')\n");
  // full run makes a zip and downloads it
  await w.CF.exporter.run("org1", CONV);
  assert.equal(JSON.stringify([...w.downloads]), JSON.stringify(["Conformal PINN study.zip"]));
  const buf = Buffer.from(await w.lastBlob.arrayBuffer());
  fs.writeFileSync("/tmp/export-test.zip", buf);
  console.log("export ok");

  // ---------- navigation ----------
  const msgs = Array.from({ length: 6 }, (_, i) =>
    i % 2 ? `<div class="font-claude-response">Claude reply number ${i} about conformal bands</div>` : `<div data-testid="user-message">User question ${i} about PINNs</div>`
  ).join("");
  w = await page(`<div id="sc" style="overflow-y:auto;height:300px">${msgs}</div><fieldset><div contenteditable="true"></div></fieldset>`);
  w.CF.nav.update();
  assert.ok(w.document.querySelector(".cf-rail"), "rail shown on a chat with messages");
  const list = w.CF.nav.messages();
  assert.equal(list.length, 6);
  assert.equal(JSON.stringify(list.map((m) => m.who)), JSON.stringify(["You", "Claude", "You", "Claude", "You", "Claude"]));
  w.CF.nav.go(3);
  assert.match(w.scrolledTo.textContent, /reply number 3/);
  assert.ok(w.scrolledTo.classList.contains("cf-hl"), "jumped message is highlighted");
  // outline: filter by text and by number
  w.CF.nav.toggleOutline();
  const input = w.document.querySelector(".cf-outline input");
  input.value = "reply number 5";
  input.dispatchEvent(new w.Event("input"));
  assert.equal(w.document.querySelectorAll(".cf-orow").length, 1);
  input.value = "2";
  input.dispatchEvent(new w.Event("input"));
  assert.match(w.document.querySelector(".cf-orow").textContent, /User question 1|reply number 1/);
  w.document.querySelector(".cf-orow").click();
  assert.ok(!w.document.querySelector(".cf-outline"), "outline closes after a jump");
  // keyboard: Alt+J opens; ignored while typing in the box
  w.document.body.dispatchEvent(new w.KeyboardEvent("keydown", { key: "j", code: "KeyJ", altKey: true, bubbles: true }));
  assert.ok(w.document.querySelector(".cf-outline"));
  w.CF.nav.toggleOutline();
  const box = w.document.querySelector('[contenteditable="true"]');
  box.isContentEditable === undefined && Object.defineProperty(box, "isContentEditable", { value: true });
  box.dispatchEvent(new w.KeyboardEvent("keydown", { key: "j", code: "KeyJ", altKey: true, bubbles: true }));
  assert.ok(!w.document.querySelector(".cf-outline"), "no shortcut while typing");
  // switched off from the popup
  const off = await page(`<div>${msgs}</div>`, `/chat/${CONV}`, { cfNav: { enabled: false } });
  off.CF.nav.update();
  assert.ok(!off.document.querySelector(".cf-rail"));
  console.log("navigation ok");

  // ---------- pet ----------
  const chatHTML = `<div data-testid="user-message">How do I compute conformal prediction intervals for my PINN with uncertainty estimates?</div><div class="font-claude-response">Use split conformal prediction: calibrate residuals of the PINN on held-out points to get coverage guarantees.</div>`;
  w = await page(chatHTML, `/chat/${CONV}`, { cfPet: { enabled: true, facts: true, chatFacts: false, jokes: false, cat: "ginger50" } });
  assert.ok(w.document.querySelector(".cf-pet canvas"), "pet on the page");
  const info = w.CF.pet.context();
  assert.equal(info.title, "Conformal PINN study");
  assert.ok(info.keywords.includes("conformal") && info.keywords.includes("pinn"), info.keywords.join(","));
  assert.ok(!info.keywords.some((k) => ["the", "how", "with", "claude"].includes(k)), "stop words removed");
  w.factReply = { source: "Wikipedia", title: "Conformal prediction", text: "Conformal prediction is a framework for uncertainty quantification.", url: "https://en.wikipedia.org/wiki/Conformal_prediction" };
  await w.CF.pet.petIt();
  assert.match(w.document.querySelector(".cf-bubble").textContent, /Conformal prediction is a framework/);
  assert.match(w.document.querySelector(".cf-bubble a").textContent, /Source: Wikipedia, Conformal prediction/);
  const ask = JSON.parse(JSON.stringify(w.sent.find((m) => m.type === "cf-fact")));
  assert.equal(ask.title, "Conformal PINN study");
  assert.ok(ask.keywords.includes("conformal"));
  assert.ok(!JSON.stringify(ask).includes("held-out"), "the conversation itself is never sent");
  assert.equal(w.CF.pet.state().anim, "paws", "ginger plays its petting animation");
  // lookup fails -> built-in fact
  w.factReply = null;
  await wait(2600);
  await w.CF.pet.petIt();
  assert.match(w.document.querySelector(".cf-bubble").textContent, /^Fun fact: /);

  // jokes that fit the chat: stats + ml + research words -> a joke tagged with one of those
  const wj = await page(chatHTML, `/chat/${CONV}`, { cfPet: { enabled: true, facts: false, chatFacts: false, jokes: true, cat: "pochi" } });
  const tags = wj.CF.pet.subjects(wj.CF.pet.context());
  assert.ok(tags.includes("stats") && tags.includes("ml"), tags.join(","));
  for (let i = 0; i < 6; i++) {
    await wj.CF.pet.petIt();
    const said = wj.document.querySelector(".cf-bubble div").textContent;
    const joke = wj.CF.petlines.jokes.find((j) => j.t === said);
    assert.ok(joke && joke.tags.some((t) => tags.includes(t)), `off-topic joke: ${said}`);
  }
  assert.ok(!wj.sent.some((m) => m.type === "cf-fact"), "nothing looked up when facts are off");
  assert.equal(wj.CF.pet.state().anim, "startledOnce", "pochi plays its startled animation when petted");

  // only cats with a walk/run/fly animation ever move
  for (const id of Object.keys(w.CF.pets)) {
    const d = w.CF.pets[id];
    const moves = !!d.walk;
    for (const a of Object.values(d.anims)) assert.ok(a.frames.length >= 1);
    if (moves) assert.ok(d.anims[d.walk], `${id} walk animation exists`);
    for (const k of ["watch", "sleep", "pet", "walk", "run"]) if (d[k]) assert.ok(d.anims[d[k]], `${id}.${k} -> missing animation ${d[k]}`);
    for (const k of d.idle) assert.ok(d.anims[k], `${id} idle ${k}`);
  }
  const stay = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cat: "mochi" } });
  stay.Math.random = () => 0.01; // would always choose to walk, if it could
  for (let i = 0; i < 20; i++) { await wait(30); }
  assert.ok(!["walk", "run"].includes(stay.CF.pet.state().state), "a cat without walking frames never walks");
  // still kittens: petting rolls them into the next pose
  const wk = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, facts: false, jokes: false, cat: "kitten-grey" } });
  const before = wk.CF.pet.state().anim;
  await wk.CF.pet.petIt();
  assert.notEqual(wk.CF.pet.state().anim, before);
  // new chat: no title; off by default
  const wn = await page("<main></main>", "/new", { cfPet: { enabled: true } });
  assert.equal(wn.CF.pet.context(), null);
  const w0 = await page("<main></main>");
  assert.ok(!w0.document.querySelector(".cf-pet"));
  console.log("pet ok");

  // ---------- moods, chasing, following Claude's writing, cats talking ----------
  // older single-cat settings still work; at most four cats
  const old = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cat: "pochi" } });
  assert.equal(old.CF.pet.pets().length, 1);
  assert.equal(old.CF.pet.pets()[0].id, "pochi");
  const many = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cats: ["ginger50", "orange", "witch", "mochi", "pochi", "tabby"] } });
  assert.equal(many.CF.pet.pets().length, 4);
  assert.equal(many.document.querySelectorAll(".cf-pet").length, 4);

  // playful + moving cursor -> a cat that can move chases it; one that can't, doesn't
  const wp = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cats: ["orange", "mochi"], mood: "playful", talk: false } });
  wp.dispatchEvent(new wp.MouseEvent("mousemove", { clientX: 800, clientY: 600 }));
  const [runner, sitter] = wp.CF.pet.pets();
  runner.x = 100; runner.busy = false;
  runner.decide(Date.now());
  assert.equal(runner.state, "chase");
  assert.ok(Math.abs(runner.target.x - (800 - runner.w / 2)) < 2, "heads for the cursor");
  assert.equal(runner.y, runner.floor, "a walking cat stays on its floor");
  sitter.decide(Date.now());
  assert.ok(!["chase", "walk", "run", "visit"].includes(sitter.state), "Mochi has no walking frames, so it never chases");
  // the flyer follows the cursor up and down too
  const wf = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cats: ["witch"], mood: "playful" } });
  wf.dispatchEvent(new wf.MouseEvent("mousemove", { clientX: 500, clientY: 200 }));
  const witch = wf.CF.pet.pets()[0];
  witch.decide(Date.now());
  assert.equal(witch.state, "chase");
  assert.ok(witch.target.y > witch.floor + 100, "flies up towards the cursor");

  // curious + Claude writing -> walks over and watches until the reply ends
  const wc = await page(`<div class="font-claude-response" id="reply">Claude is writing...</div><button aria-label="Stop response">■</button>`, `/chat/${CONV}`, { cfPet: { enabled: true, cats: ["ginger50"], mood: "curious" } });
  wc.document.getElementById("reply").getBoundingClientRect = () => ({ left: 300, top: 200, width: 500, height: 200, right: 800, bottom: 400 });
  const cur = wc.CF.pet.pets()[0];
  wc.Math.random = () => 0.5;
  cur.x = 0; cur.busy = false;
  cur.decide(Date.now());
  assert.equal(cur.state, "visit");
  assert.ok(cur.target.x > 300 && cur.target.x < 800, "goes to the text being written");
  cur.x = cur.target.x - 1;
  await wait(120);
  assert.equal(cur.state, "atWriting");
  assert.equal(cur.anim, "look", "watches with its own look-around animation");
  wc.document.querySelector('[aria-label="Stop response"]').remove();
  await wait(120);
  assert.equal(cur.state, "idle", "goes back to resting when Claude finishes");

  // lazy cats don't go chasing
  const wl = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cats: ["orange"], mood: "lazy" } });
  wl.dispatchEvent(new wl.MouseEvent("mousemove", { clientX: 900, clientY: 600 }));
  const lazy = wl.CF.pet.pets()[0];
  wl.Math.random = () => 0.5;
  lazy.decide(Date.now());
  assert.ok(!["chase", "walk", "run"].includes(lazy.state));

  // meows: length and wording follow the mood
  for (const mood of ["happy", "curious", "grumpy", "sleepy", "playful"]) {
    const words = (t) => t.replace(/ zz$/, "").split(" ");
    for (let k = 0; k < 30; k++) {
      assert.equal(words(w.CF.pet.meow(mood, "short")).length, 2);
      assert.ok(words(w.CF.pet.meow(mood, "long")).length >= 4);
    }
    const short = w.CF.pet.meow(mood, "short").replace(/ zz$/, "");
    const long = w.CF.pet.meow(mood, "long");
    assert.equal(short.split(" ").length, 2, `${mood} short: ${short}`);
    assert.ok(long.split(" ").length >= 4, `${mood} long: ${long}`);
  }
  assert.match(w.CF.pet.meow("curious", "short"), /\?$/);
  assert.match(w.CF.pet.meow("grumpy", "short"), /^😾/);

  // two cats near each other start talking on their own, then stop
  const wt = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cats: ["ginger50", "vampire"], talk: true, mood: "curious" } });
  const [c1, c2] = wt.CF.pet.pets();
  for (const c of [c1, c2]) { c.target = null; c.state = "idle"; c.until = Infinity; c.busy = false; }
  c1.x = 300; c2.x = 360;
  await wait(900);
  assert.ok(wt.CF.pet.talking(), "close cats strike up a conversation");
  assert.ok(c1.busy && c2.busy);
  await wait(1600);
  const bubbles = [...wt.document.querySelectorAll(".cf-meow")].map((b) => b.textContent);
  assert.ok(bubbles.length >= 1 && bubbles.every((t) => /^(😺|🐱|😾|😴|😸) /.test(t)), bubbles.join(" | "));
  await wait(7000);
  assert.ok(!wt.CF.pet.talking(), "conversation ends");
  assert.ok(!c1.busy && !c2.busy);
  // talking switched off -> silence
  const wq = await page("<main></main>", `/chat/${CONV}`, { cfPet: { enabled: true, cats: ["ginger50", "vampire"], talk: false } });
  const [q1, q2] = wq.CF.pet.pets();
  for (const c of [q1, q2]) { c.target = null; c.state = "idle"; c.until = Infinity; }
  q1.x = 300; q2.x = 360;
  await wait(900);
  assert.ok(!wq.CF.pet.talking());
  console.log("moods, chasing, writing and conversations ok");

  // ---------- fact lookup (background) ----------
  const vm = require("vm");
  const calls = [];
  const bgListeners = [];
  const store = { cfPet: { source: "google", googleKey: "K", googleCx: "CX" } };
  const bgFetch = async (url) => {
    calls.push(url);
    const j = (o) => ({ ok: true, json: async () => o });
    if (url.startsWith("https://www.googleapis.com/customsearch/v1")) return j({ items: [
      { snippet: "Mar 3, 2024 — short", link: "https://a.example", displayLink: "a.example" },
      { snippet: "Conformal prediction gives distribution-free coverage guarantees for any model, including PINNs ...", link: "https://b.example/cp", displayLink: "b.example" },
    ] });
    if (url.includes("/w/rest.php/v1/search/page")) return j({ pages: [{ key: "Conformal_prediction" }] });
    if (url.includes("/page/summary/")) return j({ title: "Conformal prediction", type: "standard", extract: "Conformal prediction is a framework. It gives coverage. Third sentence.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Conformal_prediction" } } });
    return { ok: false };
  };
  const bctx = vm.createContext({
    fetch: bgFetch, console, encodeURIComponent, Map, Math, String, Promise, JSON,
    chrome: {
      runtime: { onMessage: { addListener: (f) => bgListeners.push(f) }, setUninstallURL() {} },
      notifications: { create() {}, clear() {}, onButtonClicked: { addListener() {} }, onClicked: { addListener() {} } },
      storage: { local: { get: async (k) => ({ [k]: store[k] }) } }, tabs: {}, windows: {},
    },
  });
  bctx.self = bctx;
  bctx.importScripts = (f) => vm.runInContext(fs.readFileSync(`${ROOT}/${f}`, "utf8"), bctx);
  vm.runInContext(fs.readFileSync(`${ROOT}/background.js`, "utf8"), bctx);
  const ask2 = (msg) => new Promise((res) => bgListeners.forEach((f) => f(msg, {}, res)));
  let r = await ask2({ type: "cf-fact", title: "Conformal PINN study", keywords: ["conformal", "pinn", "coverage"] });
  assert.equal(r.source, "Google");
  assert.match(r.text, /distribution-free coverage guarantees/);
  assert.ok(r.text.endsWith("."), "trailing ellipsis tidied");
  assert.ok(calls[0].includes("key=K") && calls[0].includes("cx=CX"));
  store.cfPet = { source: "wikipedia" };
  r = await ask2({ type: "cf-fact", title: "Conformal PINN study", keywords: ["conformal"] });
  assert.equal(r.source, "Wikipedia");
  assert.equal(r.text, "Conformal prediction is a framework. It gives coverage.");
  console.log("fact lookup ok");
  console.log("ALL FEATURE TESTS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
