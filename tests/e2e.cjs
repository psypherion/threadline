// Runs the real extension scripts in a simulated claude.ai page against a fake server.
const fs = require("fs");
const assert = require("assert/strict");
const { JSDOM } = require("jsdom");
const ROOT = process.argv[2];
const ROOTP = "00000000-0000-4000-8000-000000000000";

// ---- source chat: 40 messages with big tool results, an artifact, an upload ----
const src = { uuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Conformal uncertainty analysis for PINNs", model: "m-1", current_leaf_message_uuid: "s39", chat_messages: [] };
for (let i = 0; i < 40; i++) {
  const c = [{ type: "text", text: `message ${i} ` + "w".repeat(3000) }];
  if (i % 2) c.push({ type: "tool_result", name: "Bash", content: "R".repeat(30000) });
  if (i === 5) c.push({ type: "tool_use", name: "artifacts", input: { command: "create", id: "a", title: "Plot script", type: "application/vnd.ant.code", language: "python", content: "print(1)" } });
  src.chat_messages.push({ uuid: "s" + i, parent_message_uuid: i ? "s" + (i - 1) : ROOTP, sender: i % 2 ? "assistant" : "human", index: i, content: c,
    attachments: i === 0 ? [{ id: "att", file_name: "results.csv", extracted_content: "a,b\n1,2" }] : [],
    files_v2: i === 2 ? [{ file_uuid: "img", file_name: "fig.png", preview_url: "/files/fig.png" }] : [] });
}

// ---- fake server ----
const created = {}; const sends = []; const renames = []; let failPlan = {};
let uid = 0;
function sse(text) {
  const ev = [`data: ${JSON.stringify({ type: "message_start" })}`, ...text.match(/.{1,7}/gs).map((t) => `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: t } })}`), `data: ${JSON.stringify({ type: "message_stop" })}`];
  return ev.join("\n\n") + "\n\n";
}
async function fakeFetch(url, opts = {}) {
  url = String(url); const method = opts.method || "GET";
  const res = (status, body, type = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });
  if (url === "/api/organizations") return res(200, [{ uuid: "org1", capabilities: ["chat"] }]);
  let m;
  if ((m = url.match(/^\/api\/organizations\/org1\/chat_conversations\/([\w-]+)\?/)) && method === "GET") {
    if (m[1] === src.uuid) return res(200, src);
    const c = created[m[1]]; return c ? res(200, c) : res(404, "nope");
  }
  if (url === "/api/organizations/org1/chat_conversations" && method === "POST") {
    const b = JSON.parse(opts.body); created[b.uuid] = { uuid: b.uuid, name: b.name, chat_messages: [], current_leaf_message_uuid: null }; return res(201, created[b.uuid]);
  }
  if (url === "/api/org1/upload") return res(200, { file_uuid: "up-" + ++uid });
  if (url === "/files/fig.png") return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "content-type": "image/png" } });
  if ((m = url.match(/chat_conversations\/([\w-]+)\/completion$/))) {
    const b = JSON.parse(opts.body); const c = created[m[1]]; const n = sends.length + 1;
    if (failPlan[n] && failPlan[n]-- > 0) return res(failPlan.status || 503, "overloaded");
    sends.push(b);
    // parent must be the latest reply (or root for the first)
    const expectParent = c.current_leaf_message_uuid || ROOTP;
    assert.equal(b.parent_message_uuid, expectParent, `send ${n} has the wrong parent`);
    const h = { uuid: "h" + ++uid, parent_message_uuid: b.parent_message_uuid, sender: "human" };
    const a = { uuid: "r" + ++uid, parent_message_uuid: h.uuid, sender: "assistant" };
    c.chat_messages.push(h, a); c.current_leaf_message_uuid = a.uuid;
    const k = (b.prompt.match(/part (\d+) of (\d+)\]/) || []);
    const reply = b.prompt.startsWith("[Fork import: done]") ? "TITLE: Conformal PINN error bands\nWe were generating figures." : "Read";
    return res(200, sse(reply), "text/event-stream");
  }
  if ((m = url.match(/chat_conversations\/([\w-]+)$/)) && method === "PUT") { renames.push(JSON.parse(opts.body).name); created[m[1]].name = JSON.parse(opts.body).name; return res(200, {}); }
  return res(404, `unhandled ${method} ${url}`);
}

// ---- page ----
async function page(storage) {
  const dom = new JSDOM(`<!doctype html><body></body>`, { url: `https://claude.ai/chat/${src.uuid}`, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = fakeFetch; w.Response = Response; w.Blob = Blob; w.FormData = FormData; w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
  w.crypto.randomUUID = () => "nnnnnnnn-nnnn-4nnn-8nnn-" + String(++uid).padStart(12, "0");
  const realST = w.setTimeout.bind(w);
  w.setTimeout = (f, ms) => realST(f, ms > 100 ? 0 : ms); // skip waits
  w.URL.createObjectURL = () => "blob:x"; w.URL.revokeObjectURL = () => {};
  w.downloads = []; w.HTMLAnchorElement.prototype.click = function () { if (this.download) w.downloads.push(this.download); };
  w.notes = [];
  w.chrome = {
    runtime: { sendMessage: (m) => w.notes.push(m), onMessage: { addListener: () => {} } },
    storage: { local: {
      get: (k, cb) => cb({ [k]: storage[k] && JSON.parse(storage[k]) }),
      set: (o, cb) => { for (const k in o) storage[k] = JSON.stringify(o[k]); cb && cb(); },
      remove: (k, cb) => { delete storage[k]; cb && cb(); },
    } },
  };
  const m = JSON.parse(fs.readFileSync(`${ROOT}/manifest.json`, "utf8"));
  for (const f of m.content_scripts[0].js) w.eval(fs.readFileSync(`${ROOT}/${f}`, "utf8"));
  return w;
}
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, max = 8000) { const t = Date.now(); while (!fn()) { if (Date.now() - t > max) throw new Error("timeout: " + label); await tick(); } }

(async () => {
  const storage = {};
  // Run 1: the 4th completion fails 4 times with 503 -> import pauses.
  failPlan = { 4: 4 };
  let w = await page(storage);
  const $ = (s) => w.document.querySelector(s);
  await until(() => $(".cf-fab"), "fab");
  $(".cf-fab").click();
  await until(() => $(".cf-point") && $(".cf-point").options.length > 1, "chat loaded");
  $(".cf-part").value = "40000";
  [...w.document.querySelectorAll("button")].find((b) => b.textContent === "Fork into new chat").click();
  await until(() => /Import paused/.test($(".cf-log").textContent), "pause");
  const log1 = $(".cf-log").textContent;
  console.log(log1.split("\n").filter((l) => /Plan|paused|Temporary|shortened|Uploaded/.test(l)).join("\n"));
  assert.equal(sends.length, 3, "three parts went through before the failure");
  assert.ok(w.notes.some((n) => n.title === "Fork paused"));
  assert.ok(storage.cfJob, "job saved for resume");
  assert.equal(w.downloads.length, 0, "nothing shortened, so no bundle download");

  // Run 2: a fresh page (as after a reload) resumes from the saved job.
  failPlan = {};
  w = await page(storage);
  const $2 = (s) => w.document.querySelector(s);
  await until(() => $2(".cf-fab"), "fab 2");
  $2(".cf-fab").click();
  await until(() => [...w.document.querySelectorAll("button")].some((b) => b.textContent === "Resume unfinished fork"), "resume button");
  [...w.document.querySelectorAll("button")].find((b) => b.textContent === "Resume unfinished fork").click();
  await until(() => w.notes.some((n) => n.title === "Fork ready"), "done");
  const job = JSON.parse(log1 && "{}");
  const total = sends.length;
  const first = sends[0], last = sends[total - 1];
  console.log(`messages sent: ${total}; renamed to: ${renames}`);
  assert.ok(first.prompt.includes("[Fork import: part 1 of"));
  assert.ok(first.attachments.some((a) => a.file_name === "FORK_INDEX.md"));
  assert.equal(first.files.length, 1, "image goes with part 1");
  assert.ok(sends.slice(1).every((s) => s.files.length === 0));
  assert.ok(last.prompt.startsWith("[Fork import: done]"));
  const allNames = sends.flatMap((s) => s.attachments.map((a) => a.file_name));
  assert.ok(allNames.includes("artifact__Plot script.py") && allNames.includes("upload__results.csv"), allNames.join(","));
  const totalChars = sends.reduce((s, b) => s + b.prompt.length + b.attachments.reduce((t, a) => t + a.extracted_content.length, 0), 0);
  console.log(`characters sent in total: ${totalChars}`);
  assert.ok(totalChars < 250000 + 20000);
  assert.ok(sends.every((s, i) => i === 0 || s.prompt.length + s.attachments.reduce((t, a) => t + a.extracted_content.length, 0) < 45000), "parts stay near the part size");
  assert.deepEqual(renames, ["Conformal PINN error bands (fork)"]);
  assert.ok(!storage.cfJob, "job cleared");
  const ready = w.notes.find((n) => n.title === "Fork ready");
  assert.match(ready.url, /^https:\/\/claude\.ai\/chat\//);
  assert.ok(w.document.querySelector(".cf-open a"), "open link shown");
  console.log("notification:", ready.message);
  console.log("E2E passed");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
