const fs = require("fs");
const vm = require("vm");
const assert = require("assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");
const ROOT = process.argv[2];
const CONV = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- pure prompt builder ----
{
  const c = { globalThis: null }; c.globalThis = c; vm.createContext(c);
  vm.runInContext(fs.readFileSync(`${ROOT}/lib/modes.js`, "utf8"), c);
  const M = c.CF.modes;
  const sys = M.researchPrompt({ from: "2019", to: "", fields: ["Machine learning"], venues: ["NeurIPS", "Journal of Computational Physics"], sources: ["arXiv", "Google Scholar", "IEEE Xplore"], depth: "systematic", output: "both", planFirst: true });
  assert.match(sys, /^\[Research mode\] Systematic literature review/);
  assert.match(sys, /Question: my message below this protocol\./);
  assert.match(sys, /Years: 2019 to present/);
  assert.match(sys, /Venues to cover: NeurIPS, Journal of Computational Physics/);
  assert.match(sys, /Cover arXiv, Google Scholar and IEEE Xplore, the venues listed above/);
  assert.match(sys, /stop and wait for my OK on the scope/);
  assert.match(sys, /5\. Evidence table/);
  assert.match(sys, /6\. Synthesis/);
  assert.match(sys, /\[unverified\]/);
  assert.match(sys, /without asking whether to continue/);
  const quick = M.researchPrompt({ depth: "quick", output: "report", planFirst: false });
  assert.match(quick, /Cover Google Scholar, arXiv and Semantic Scholar, and the main venues/);
  assert.ok(!/Evidence table/.test(quick) && /5\. Synthesis/.test(quick) && !/6\./.test(quick), "numbering stays contiguous");
  assert.ok(!/Years:/.test(quick) && !/wait for my OK/.test(quick) && /15 to 20/.test(quick));
  assert.equal(M.prefix(M.find("normal")), "");
  assert.ok(M.hasPrefix("  [Concise mode] Answer...", M.find("concise")));
  console.log("prompt builder ok\n---\n" + sys + "\n---");
}

async function page(storage, path = `/chat/${CONV}`, stubborn = false) {
  const vc = new VirtualConsole();
  const dom = new JSDOM(
    `<!doctype html><body><main><fieldset><div contenteditable="true" class="ProseMirror"></div><button aria-label="Send message">↑</button></fieldset></main></body>`,
    { url: `https://claude.ai${path}`, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: vc }
  );
  const w = dom.window;
  Object.assign(w, { fetch: async () => new Response("[]", { status: 200 }), Response, TextDecoder, TextEncoder, Blob, FormData });
  Object.defineProperty(w.HTMLElement.prototype, "innerText", { get() { return this.textContent; }, configurable: true });
  w.document.hasFocus = () => true;
  // Clipboard polyfills + an editor that handles paste at the caret, like ProseMirror.
  w.DataTransfer = class { constructor() { this.d = {}; } setData(k, v) { this.d[k] = v; } getData(k) { return this.d[k] || ""; } };
  w.ClipboardEvent = class extends w.Event { constructor(t, o) { super(t, o); this.clipboardData = o.clipboardData; } };
  const box = w.document.querySelector(".ProseMirror");
  let pmAtStart = false; // the editor's own idea of the cursor: end of text by default
  w.document.addEventListener("selectionchange", () => {
    if (stubborn) return;
    const sel = w.getSelection();
    pmAtStart = !!(sel.rangeCount && sel.getRangeAt(0).startContainer === box && sel.getRangeAt(0).startOffset === 0);
  });
  box.addEventListener("paste", (e) => {
    e.preventDefault();
    const v = e.clipboardData.getData("text/plain");
    box.textContent = pmAtStart && box.textContent ? v + box.textContent : box.textContent + v;
    pmAtStart = false;
  });
  box.addEventListener("input", () => {});
  w.document.execCommand = (cmd) => { if (cmd === "delete") { box.textContent = ""; return true; } return false; };
  w.sends = [];
  w.document.querySelector('button[aria-label="Send message"]').addEventListener("click", () => { w.sends.push(box.textContent); box.textContent = ""; });
  w.document.querySelector("fieldset").getBoundingClientRect = () => ({ left: 100, top: 600, width: 700, height: 120 });
  w.chrome = {
    runtime: { sendMessage: () => {}, onMessage: { addListener: () => {} } },
    storage: { local: {
      get: (k, cb) => cb({ [k]: storage[k] && JSON.parse(storage[k]) }),
      set: (o, cb) => { for (const k in o) storage[k] = JSON.stringify(o[k]); cb && cb(); },
      remove: (k, cb) => { delete storage[k]; cb && cb(); },
    }, onChanged: { addListener: () => {} } },
  };
  const m = JSON.parse(fs.readFileSync(`${ROOT}/manifest.json`, "utf8"));
  for (const f of m.content_scripts[0].js) w.eval(fs.readFileSync(`${ROOT}/${f}`, "utf8"));
  await wait(500);
  return w;
}
const enter = (w, opts = {}) => {
  const e = new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...opts });
  w.document.querySelector(".ProseMirror").dispatchEvent(e);
  return e;
};
const chip = (w, label) => [...w.document.querySelectorAll(".cf-chip")].find((c) => c.textContent === label);

(async () => {
  const storage = {};
  let w = await page(storage);
  const box = () => w.document.querySelector(".ProseMirror");

  // chips
  const labels = [...w.document.querySelectorAll(".cf-modes .cf-chip")].map((c) => c.textContent);
  same(labels, ["Normal", "Concise", "Explanatory", "Keep going", "Code only", "Plan first", "Step by step", "Research", "+"]);
  assert.ok(chip(w, "Normal").classList.contains("cf-on"));
  assert.equal(w.document.querySelector(".cf-modes").style.top !== "", true, "bar positioned above the box");
  console.log("chips ok:", labels.join(" · "));

  // Normal mode: Enter is not touched
  box().textContent = "hello";
  assert.ok(!enter(w).defaultPrevented);
  assert.equal(w.sends.length, 0);

  // Concise + Enter -> instruction added once, then sent
  chip(w, "Concise").click();
  assert.ok(chip(w, "Concise").classList.contains("cf-on"));
  box().textContent = "what is a Fisher information metric?";
  assert.ok(enter(w).defaultPrevented);
  await wait(400);
  assert.equal(w.sends.length, 1);
  assert.match(w.sends[0], /^\[Concise mode\] Answer briefly and directly\./);
  assert.match(w.sends[0], /what is a Fisher information metric\?$/);
  console.log("sent:", JSON.stringify(w.sends[0]));

  // Shift+Enter (new line) is never intercepted
  box().textContent = "line one";
  assert.ok(!enter(w, { shiftKey: true }).defaultPrevented);
  // Already tagged -> not added twice
  box().textContent = "[Concise mode] Answer briefly. hi";
  assert.ok(!enter(w).defaultPrevented);
  // Empty box -> nothing to do
  box().textContent = "";
  assert.ok(!enter(w).defaultPrevented);

  // Clicking Send with Explanatory -> exactly one send, with the instruction
  chip(w, "Explanatory").click();
  box().textContent = "explain Cramér-Rao";
  w.document.querySelector('button[aria-label="Send message"]').click();
  await wait(400);
  assert.equal(w.sends.length, 2);
  assert.match(w.sends[1], /^\[Explanatory mode\]/);
  assert.match(w.sends[1], /explain Cramér-Rao$/);

  // Continue helper's own send is left plain
  w.CF.bypassMode = true;
  box().textContent = "Continue";
  w.document.querySelector('button[aria-label="Send message"]').click();
  w.CF.bypassMode = false;
  assert.equal(w.sends[2], "Continue");
  console.log("send interception ok");

  // Mode remembered for this chat, across a reload
  assert.equal(JSON.parse(storage.cfModes).byChat[CONV], "explanatory");
  w = await page(storage);
  assert.ok(chip(w, "Explanatory").classList.contains("cf-on"));
  // ...but a different chat starts on Normal
  const w2 = await page(storage, "/chat/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
  assert.ok(chip(w2, "Normal").classList.contains("cf-on"));
  console.log("per-chat memory ok");

  // Research: settings form, then the user's own message gets the protocol on top, once
  chip(w, "Research").click();
  let pop = w.document.querySelector(".cf-pop");
  assert.ok(!pop.querySelector("textarea"), "no question box any more");
  const pick = (label, item) => {
    const f = [...pop.querySelectorAll(".cf-field")].find((d) => d.querySelector(".cf-flabel").textContent === label);
    f.querySelector(".cf-ms-btn").click();
    if (item) [...f.querySelectorAll(".cf-ms-item")].find((r) => r.textContent === item).querySelector("input").click();
    return f;
  };
  const sources = pick("Search in");
  assert.equal(sources.querySelector(".cf-ms-btn").textContent, "Google Scholar, arXiv, Semantic Scholar", "default sources");
  const venues = pick("Venues", "NeurIPS");
  pick("Venues").querySelector(".cf-ms-btn").click; // still open
  const filter = venues.querySelector(".cf-ms-panel input[type=text]");
  filter.value = "ICLR"; filter.dispatchEvent(new w.Event("input"));
  assert.equal(venues.querySelectorAll(".cf-ms-item").length, 1, "filter narrows the list");
  assert.equal(venues.querySelector(".cf-ms-add").style.display, "none", "no add button for an existing venue");
  filter.value = "PINN Workshop 2026"; filter.dispatchEvent(new w.Event("input"));
  filter.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  assert.equal(venues.querySelector(".cf-ms-btn").textContent, "NeurIPS, PINN Workshop 2026");
  pop.querySelectorAll("select")[0].value = "2020";
  [...pop.querySelectorAll("button")].find((b) => b.textContent === "Use for my next message").click();
  assert.ok(chip(w, "Research").classList.contains("cf-on"));
  assert.ok(chip(w, "Keep going").classList.contains("cf-next"), "Keep going is queued for after");
  assert.deepEqual(JSON.parse(storage.cfModes).lists.venues, ["PINN Workshop 2026"], "added venue saved");
  box().textContent = "How is uncertainty quantified for physics informed neural networks?";
  enter(w);
  await wait(500);
  const sent = w.sends[0];
  assert.match(sent, /^\[Research mode\] Systematic literature review/);
  assert.match(sent, /Question: my message below this protocol\./);
  assert.match(sent, /Years: 2020 to present/);
  assert.match(sent, /Venues to cover: NeurIPS, PINN Workshop 2026/);
  assert.match(sent, /How is uncertainty quantified for physics informed neural networks\?$/);
  assert.ok(chip(w, "Keep going").classList.contains("cf-on"), "then the chat continues in Keep going");
  box().textContent = "OK, go ahead with that scope";
  enter(w);
  await wait(500);
  assert.match(w.sends[1], /^\[Keep going mode\]/);
  assert.ok(!/Research mode/.test(w.sends[1]), "protocol only sent once");
  // The added venue is offered next time
  chip(w, "Research").click();
  pop = w.document.querySelector(".cf-pop");
  const v2 = [...pop.querySelectorAll(".cf-field")].find((d) => d.querySelector(".cf-flabel").textContent === "Venues");
  assert.ok([...v2.querySelectorAll(".cf-ms-group")].some((g) => g.textContent === "Added by you"));
  pop.querySelector(".cf-x").click();
  console.log("research flow ok");

  // Stubborn editor (ignores script cursor moves) still gets the instruction on top
  const ws = await page({}, `/chat/${CONV}`, true);
  chip(ws, "Code only").click();
  ws.document.querySelector(".ProseMirror").textContent = "add a dropdown with checkboxes";
  enter(ws);
  await wait(600);
  assert.match(ws.sends[0], /^\[Code only mode\] Reply with code only/);
  assert.match(ws.sends[0], /add a dropdown with checkboxes$/);
  console.log("instruction lands on top even when the cursor move is ignored");

  // Custom mode
  chip(w, "+").click();
  const cp = w.document.querySelector(".cf-pop");
  cp.querySelector("input[type=text]").value = "Reviewer 2";
  cp.querySelector("textarea").value = "Critique my draft like a strict peer reviewer.";
  [...cp.querySelectorAll("button")].find((b) => b.textContent === "Add mode").click();
  await wait(50);
  assert.ok(chip(w, "Reviewer 2").classList.contains("cf-on"));
  box().textContent = "here is my abstract";
  enter(w);
  await wait(400);
  assert.match(w.sends[2], /^\[Reviewer 2 mode\] Critique my draft like a strict peer reviewer\./);
  // delete it -> chat falls back to Normal
  [...w.document.querySelectorAll(".cf-pop button")].find((b) => b.textContent === "Delete").click();
  await wait(50);
  assert.ok(!chip(w, "Reviewer 2"));
  assert.ok(chip(w, "Normal").classList.contains("cf-on"));
  console.log("custom modes ok");
  console.log("ALL MODE TESTS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
