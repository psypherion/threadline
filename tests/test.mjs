import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const root = process.argv[2];
const ctx = { globalThis: null, TextEncoder, Blob, Uint8Array, Uint32Array, DataView, ArrayBuffer, JSON, Map, Set, String, Date, console };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["api", "transcript", "artifacts", "uploads", "budget", "zip"]) {
  vm.runInContext(fs.readFileSync(`${root}/lib/${f}.js`, "utf8"), ctx);
}
const { transcript, artifacts, uploads, zip, api } = ctx.CF;

// Tree: m1 -> m2 -> m3(old branch) and m2 -> m3b -> m4 (current)
const conv = {
  uuid: "11111111-1111-4111-8111-111111111111", name: "Paper B", model: "claude-x",
  current_leaf_message_uuid: "m4",
  chat_messages: [
    { uuid: "m1", parent_message_uuid: api.ROOT_PARENT, sender: "human", index: 0,
      content: [{ type: "text", text: "Here is my data" }],
      attachments: [{ id: "a1", file_name: "notes.md", file_size: 5, extracted_content: "hello" }],
      files_v2: [{ file_uuid: "f1", file_name: "plot.png", preview_url: "/ok/plot" }, { file_uuid: "f2", file_name: "gone.pdf", document_asset: { url: "/bad/x" } }],
      files: [{ file_uuid: "f1", file_name: "plot.png", preview_url: "/ok/plot" }] },
    { uuid: "m2", parent_message_uuid: "m1", sender: "assistant", index: 1, content: [
      { type: "text", text: "Made a script" },
      { type: "tool_use", name: "artifacts", input: { command: "create", id: "s", title: "fit/script", type: "application/vnd.ant.code", language: "python", content: "x = 1\nprint($&)\n" } },
      { type: "tool_use", name: "artifacts", input: { command: "update", id: "s", old_str: "x = 1", new_str: "x = $& 2" } },
      { type: "tool_use", name: "artifacts", input: { command: "update", id: "s", old_str: "missing", new_str: "y" } },
      { type: "tool_result", name: "Bash", content: [{ type: "text", text: "A".repeat(50) }] },
      { type: "thinking", thinking: "secret" },
    ] },
    { uuid: "m3", parent_message_uuid: "m2", sender: "human", index: 2, content: [{ type: "text", text: "OLD BRANCH" }] },
    { uuid: "m3b", parent_message_uuid: "m2", sender: "human", index: 3, content: [{ type: "text", text: "new branch" }] },
    { uuid: "m4", parent_message_uuid: "m3b", sender: "assistant", index: 4, content: [{ type: "text", text: "Doc at https://claude.ai/artifact/TKwz8Fab2djpt5ZpFTY9SC and https://claude.ai/code/artifact/d532e0f0-fb03" }] },
  ],
};

const chain = transcript.branch(conv);
assert.equal(JSON.stringify(chain.map((m) => m.uuid)), JSON.stringify(["m1", "m2", "m3b", "m4"]));
assert.equal(JSON.stringify(transcript.branch(conv, "m2").map((m) => m.uuid)), JSON.stringify(["m1", "m2"]));

const md = transcript.render(conv, chain, { maxTool: 10 });
assert.ok(!md.includes("OLD BRANCH"));
assert.ok(!md.includes("secret"));
assert.ok(md.includes("40 more characters cut"));
assert.ok(md.includes("notes.md, plot.png, gone.pdf"));
assert.ok(transcript.render(conv, chain, { includeThinking: true }).includes("secret"));

const arts = artifacts.inChat(chain);
assert.equal(arts.length, 1);
assert.equal(arts[0].filename, "fit_script.py");
assert.equal(arts[0].content, "x = $& 2\nprint($&)\n");
assert.equal(arts[0].failedUpdates, 1);
const links = artifacts.linked(chain);
assert.equal(JSON.stringify(links.map((l) => l.url)), JSON.stringify(["https://claude.ai/artifact/TKwz8Fab2djpt5ZpFTY9SC", "https://claude.ai/code/artifact/d532e0f0-fb03"]));

const fetchBlob = async (u) => { if (u.startsWith("/ok")) return new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }); throw new Error("404"); };
const up = await uploads.collect(chain, fetchBlob);
assert.equal(JSON.stringify(up.items.map((i) => i.name)), JSON.stringify(["notes.md", "plot.png"]));
assert.equal(JSON.stringify(up.failed), JSON.stringify(["gone.pdf"]));

const z = await zip.make([
  { name: "conversation.md", data: md },
  { name: "artifacts/fit_script.py", data: arts[0].content },
  { name: "uploads/plot.png", data: up.items[1].blob },
  { name: "uploads/ünïcode.txt", data: "ok" },
]);
fs.writeFileSync(`${process.argv[3]}`, Buffer.from(await z.arrayBuffer()));
console.log("all JS assertions passed");

// ---- budget on a huge chat: 300 messages, each with a 20k tool result ----
const { budget } = ctx.CF;
const big = { uuid: "b", name: "Big", current_leaf_message_uuid: "x299", chat_messages: [] };
for (let i = 0; i < 300; i++) big.chat_messages.push({
  uuid: "x" + i, parent_message_uuid: i ? "x" + (i - 1) : api.ROOT_PARENT, sender: i % 2 ? "assistant" : "human",
  content: [{ type: "text", text: `msg ${i} ` + "t".repeat(800) }, { type: "tool_result", content: "R".repeat(20000) }],
});
const bchain = transcript.branch(big);
const full = transcript.render(big, bchain, { maxTool: 0 });
const extras = [{ path: "artifacts/small.py", text: "s".repeat(1000) }, { path: "uploads/huge.txt", text: "h".repeat(200000) }];
const r = budget.fit(big, bchain, { budget: 250000, maxTool: 1500 }, extras);
console.log("full chars", full.length, "-> sent", r.md.length, "omitted", r.omitted);
console.log(r.notes);
assert.ok(r.md.length + r.sent.reduce((s, f) => s + f.text.length, 0) <= 250000);
assert.ok(r.md.includes("msg 299 "), "latest message kept");
assert.ok(r.md.includes("msg 0 ") && r.md.includes("msg 1 "), "opening kept");
assert.ok(r.md.includes("left out to fit"), "gap marker");
assert.equal(r.sent.length, 1); assert.equal(r.held[0].path, "uploads/huge.txt");
// small chat is untouched
const s = budget.fit(conv, chain, { budget: 250000, maxTool: 1500 }, []);
assert.equal(s.notes.length, 0); assert.equal(s.omitted, 0);
console.log("budget assertions passed");
