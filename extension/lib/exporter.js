// "Download everything": one zip per chat, sorted into folders.
//   <chat name>/
//     README.md                index of everything, plus anything that couldn't be fetched
//     conversation.md          the full transcript of the branch you're viewing
//     conversation.json        the raw chat data, all branches
//     uploads/                 files and pasted text you attached
//     claude-files/            files Claude made and shared with you
//     artifacts/               in-chat artifacts, in their final state
//     code-blocks/reply-NN/    every code block from Claude's replies
//     published-artifacts.md   links to docs, decks and pages on your account
var CF = (globalThis.CF = globalThis.CF || {});

CF.exporter = (() => {
  const EXT = {
    python: "py", py: "py", javascript: "js", js: "js", typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx", html: "html",
    css: "css", json: "json", bash: "sh", sh: "sh", shell: "sh", zsh: "sh", console: "sh", latex: "tex", tex: "tex",
    markdown: "md", md: "md", c: "c", cpp: "cpp", "c++": "cpp", java: "java", rust: "rs", go: "go", zig: "zig", sql: "sql",
    yaml: "yml", yml: "yml", r: "r", julia: "jl", matlab: "m", ruby: "rb", swift: "swift", kotlin: "kt", toml: "toml",
    xml: "xml", csv: "csv", txt: "txt", text: "txt", svg: "svg", mermaid: "mmd", dockerfile: "Dockerfile", makefile: "Makefile",
  };

  const seg = (s) => String(s || "").replace(/[\\:*?"<>|\x00-\x1f]+/g, "_").replace(/^\.+$/, "_").trim().slice(0, 80) || "file";
  // Keep sub-folders from names like "src/app.py", but never ".." or absolute paths.
  const relPath = (p) => String(p).split("/").filter((x) => x && x !== "." && x !== "..").map(seg).join("/") || "file";

  function uniquer() {
    const used = new Set();
    return (path) => {
      let p = path;
      const dot = p.lastIndexOf(".");
      const slash = p.lastIndexOf("/");
      const base = dot > slash ? p.slice(0, dot) : p;
      const ext = dot > slash ? p.slice(dot) : "";
      for (let k = 2; used.has(p.toLowerCase()); k++) p = `${base} (${k})${ext}`;
      used.add(p.toLowerCase());
      return p;
    };
  }

  // Code blocks in a reply. A block is named after a filename in its info
  // string (```python title=app.py, ```app.py) or on the line just above it.
  function codeBlocks(text) {
    const out = [];
    const re = /```([^\n`]*)\n([\s\S]*?)```/g;
    let m;
    while ((m = re.exec(String(text || "")))) {
      const info = m[1].trim();
      let name = null;
      const titled = info.match(/(?:title|file(?:name)?)\s*=\s*"?([^"\s]+)"?/i);
      if (titled) name = titled[1];
      else if (/^[\w.\-/]+\.[A-Za-z0-9]{1,8}$/.test(info)) name = info;
      if (!name) {
        const above = text.slice(0, m.index).split("\n").map((s) => s.trim()).filter(Boolean).pop() || "";
        const clean = above.replace(/[*_`#>]/g, "").trim();
        const fm = clean.match(/^(?:file:?\s*)?([\w.\-/]+\.[A-Za-z0-9]{1,8}):?$/i);
        if (fm) name = fm[1];
      }
      let lang = info.split(/\s+/)[0].toLowerCase();
      if (name && /\./.test(name) && !EXT[lang]) lang = name.split(".").pop().toLowerCase();
      out.push({ lang, name, body: m[2] });
    }
    return out;
  }

  function replyText(m) {
    if (Array.isArray(m.content) && m.content.length) return m.content.filter((b) => b.type === "text").map((b) => b.text || "").join("\n");
    return m.text || "";
  }

  // Files Claude shared during agent work (paths given to file-sharing tools,
  // and the file ids those tools reported back).
  function agentFiles(chain) {
    const found = new Map();
    for (const m of chain) {
      for (const b of m.content || []) {
        if (b.type === "tool_use" && /present|send.*file|share|output|deliver/i.test(b.name || "")) {
          const i = b.input || {};
          for (const p of [].concat(i.files || [], i.filepaths || [], i.paths || [], i.file_path || [])) {
            if (typeof p === "string" && p.startsWith("/") && !found.has(p)) found.set(p, { path: p });
          }
        }
        if (b.type === "tool_result") {
          const t = typeof b.content === "string" ? b.content : JSON.stringify(b.content || "");
          for (const mm of t.matchAll(/(\/[^\s"\\→]+)\s*(?:→|->|\\u2192)\s*file_uuid:\s*([0-9a-f-]{36})/g)) {
            const e = found.get(mm[1]) || { path: mm[1] };
            e.uuid = mm[2];
            found.set(mm[1], e);
          }
        }
      }
    }
    return [...found.values()];
  }

  async function fetchAgentFile(org, conv, f) {
    const urls = [`/api/organizations/${org}/conversations/${conv}/wiggle/download-file?path=${encodeURIComponent(f.path)}`];
    if (f.uuid) urls.push(`/api/organizations/${org}/files/${f.uuid}/content`, `/api/${org}/files/${f.uuid}/contents`);
    for (const u of urls) {
      try {
        const blob = await CF.api.fetchBlob(u);
        if (!blob || !blob.size || /text\/html/.test(blob.type)) continue; // the app page, not a file
        if (/json/.test(blob.type) && blob.size < 400 && /"error"/.test(await blob.text())) continue;
        return blob;
      } catch (_) {}
    }
    return null;
  }

  // Builds the list of files for the zip. `fetchBlob` lets tests run without a server.
  async function build(org, conv, log = () => {}) {
    const chain = CF.transcript.branch(conv);
    const root = seg(conv.name || "Claude chat");
    const unique = uniquer();
    const files = [];
    const add = (path, data) => files.push({ name: unique(`${root}/${path}`), data });
    const missing = [];

    add("conversation.md", CF.transcript.render(conv, chain, { maxTool: 0 }));
    add("conversation.json", JSON.stringify(conv, null, 2));

    log("Collecting your uploads...");
    const mine = await CF.uploads.collect(chain.filter((m) => m.sender === "human"), CF.api.fetchBlob);
    for (const u of mine.items) add(`uploads/${relPath(u.name)}`, u.kind === "text" ? u.text : u.blob);
    missing.push(...mine.failed.map((n) => `uploads/${n}`));

    log("Collecting files Claude made...");
    const theirs = await CF.uploads.collect(chain.filter((m) => m.sender !== "human"), CF.api.fetchBlob);
    for (const u of theirs.items) add(`claude-files/${relPath(u.name)}`, u.kind === "text" ? u.text : u.blob);
    missing.push(...theirs.failed.map((n) => `claude-files/${n}`));
    let agentCount = 0;
    for (const f of agentFiles(chain)) {
      const blob = await fetchAgentFile(org, conv.uuid, f);
      const name = f.path.split("/").pop();
      if (blob) {
        add(`claude-files/${relPath(name)}`, blob);
        agentCount++;
      } else missing.push(`claude-files/${name} (was at ${f.path} in Claude's workspace)`);
    }

    const arts = CF.artifacts.inChat(chain);
    for (const a of arts) add(`artifacts/${relPath(a.filename)}`, a.content);

    let blocks = 0;
    let reply = 0;
    for (const m of chain) {
      if (m.sender === "human") continue;
      reply++;
      const list = codeBlocks(replyText(m));
      list.forEach((c, k) => {
        const ext = EXT[c.lang] || (c.lang && /^[a-z0-9]{1,6}$/.test(c.lang) ? c.lang : "txt");
        const name = c.name ? relPath(c.name) : `block-${k + 1}.${ext}`;
        add(`code-blocks/reply-${String(reply).padStart(2, "0")}/${name}`, c.body);
        blocks++;
      });
    }

    const links = CF.artifacts.linked(chain);
    if (links.length) {
      add(
        "published-artifacts.md",
        ["# Published artifacts", "", "These live on your Claude account. Open them to view or export.", "", ...links.map((l) => `- ${l.url} (first mentioned in message ${l.message})`), ""].join("\n")
      );
    }

    const count = (prefix) => files.filter((f) => f.name.startsWith(`${root}/${prefix}`)).length;
    const readme = [
      `# ${conv.name || "Claude chat"}`,
      "",
      `Exported from https://claude.ai/chat/${conv.uuid} on ${new Date().toISOString()} by Threadline.`,
      "",
      "| Folder | What's in it | Count |",
      "|---|---|---|",
      `| conversation.md | The transcript of the branch you were viewing | ${chain.length} messages |`,
      "| conversation.json | Raw chat data, every branch | 1 |",
      `| uploads/ | Files and pasted text you attached | ${count("uploads/")} |`,
      `| claude-files/ | Files Claude made and shared | ${count("claude-files/")} |`,
      `| artifacts/ | In-chat artifacts, final versions | ${count("artifacts/")} |`,
      `| code-blocks/ | Code from Claude's replies, one folder per reply | ${blocks} |`,
      links.length ? `| published-artifacts.md | Links to docs, decks and pages on your account | ${links.length} |` : "",
      "",
      missing.length ? "## Couldn't be downloaded" : "",
      missing.length ? "These files were mentioned in the chat but the site didn't hand them over. Open the chat to download them by hand." : "",
      ...missing.map((m) => `- ${m}`),
      "",
    ]
      .filter((l, i, a) => l !== "" || a[i - 1] !== "")
      .join("\n");
    files.unshift({ name: `${root}/README.md`, data: readme });
    log(`${files.length} files ready${missing.length ? `, ${missing.length} couldn't be downloaded (listed in README.md)` : ""}.`);
    return { root, files, missing, agentCount, blocks };
  }

  async function run(org, convId, log = () => {}) {
    log("Loading the chat...");
    const conv = await CF.api.getConversation(org, convId);
    const { root, files } = await build(org, conv, log);
    const blob = await CF.zip.make(files);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${root}.zip`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 3000);
    log(`Downloaded ${root}.zip.`);
    return root;
  }

  return { build, run, codeBlocks, agentFiles };
})();
