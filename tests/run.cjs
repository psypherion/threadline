// Runs every test suite against ../extension and reports which passed.
const { spawnSync } = require("child_process");
const path = require("path");
const ext = path.resolve(__dirname, "..", "extension");
const suites = [
  ["test.mjs", "core logic (transcript, artifacts, uploads, budget, zip)", [ext, path.join(require("os").tmpdir(), "threadline-test.zip")]],
  ["e2e.cjs", "fork: multi-part import, pause and resume", [ext]],
  ["cont.cjs", "Continue helper and notifications", [ext]],
  ["modes.cjs", "modes and Research mode", [ext]],
  ["features.cjs", "export, navigation, pets, moods, facts", [ext]],
  ["v24.cjs", "menus, roster, task done, cat visits, keyless search", [ext]],
  ["font.cjs", "font choice (Normal, Times, Typewriter)", [ext]],
  ["v11.cjs", "token counter, light and dark theme, facts about this chat", [ext]],
];
let failed = 0;
for (const [file, what, args] of suites) {
  const r = spawnSync(process.execPath, [path.join(__dirname, file), ...args], { encoding: "utf8", timeout: 240000 });
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
  if (!ok) console.log((r.stdout || "") + (r.stderr || ""));
}
console.log(failed ? `\n${failed} suite(s) failed.` : "\nAll suites passed.");
process.exit(failed ? 1 : 0);
