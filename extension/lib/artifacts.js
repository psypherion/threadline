// Recovers artifacts from a chat.
// 1. In-chat artifacts: rebuilt from the create / update / rewrite tool calls,
//    so each one comes out in its final state.
// 2. Published artifacts (claude.ai/artifact/... links, docs, decks): these live
//    on your account, not in the chat, so we collect their links.
var CF = (globalThis.CF = globalThis.CF || {});

CF.artifacts = (() => {
  const TYPE_EXT = {
    "text/markdown": "md",
    "text/html": "html",
    "image/svg+xml": "svg",
    "application/vnd.ant.mermaid": "mmd",
    "application/vnd.ant.react": "jsx",
  };
  const LANG_EXT = {
    python: "py", javascript: "js", typescript: "ts", jsx: "jsx", tsx: "tsx", html: "html", css: "css",
    json: "json", bash: "sh", shell: "sh", sh: "sh", latex: "tex", tex: "tex", markdown: "md", c: "c",
    cpp: "cpp", "c++": "cpp", java: "java", rust: "rs", go: "go", zig: "zig", sql: "sql", yaml: "yml",
    r: "r", julia: "jl", matlab: "m", ruby: "rb", swift: "swift", kotlin: "kt",
  };

  function safeName(s) {
    return String(s || "artifact").replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 80) || "artifact";
  }

  function ext(a) {
    if (a.type === "application/vnd.ant.code") return LANG_EXT[(a.language || "").toLowerCase()] || "txt";
    return TYPE_EXT[a.type] || "txt";
  }

  function inChat(chain) {
    const state = new Map();
    for (const m of chain) {
      for (const b of m.content || []) {
        if (b.type !== "tool_use" || b.name !== "artifacts") continue;
        const i = b.input || {};
        if (!i.id) continue;
        const a = state.get(i.id) || { id: i.id, title: i.id, type: null, language: null, content: "", failedUpdates: 0 };
        if (i.title) a.title = i.title;
        if (i.type) a.type = i.type;
        if (i.language) a.language = i.language;
        if (i.command === "create" || i.command === "rewrite") {
          a.content = i.content ?? "";
        } else if (i.command === "update" && i.old_str != null) {
          if (a.content.includes(i.old_str)) a.content = a.content.replace(i.old_str, () => i.new_str ?? "");
          else a.failedUpdates++;
        }
        state.set(i.id, a);
      }
    }
    const used = new Set();
    return [...state.values()].map((a) => {
      let name = `${safeName(a.title)}.${ext(a)}`;
      for (let k = 2; used.has(name); k++) name = `${safeName(a.title)} (${k}).${ext(a)}`;
      used.add(name);
      return { ...a, filename: name };
    });
  }

  function linked(chain) {
    const re = /https:\/\/claude\.ai\/(?:code\/)?(?:artifact|public\/artifacts)\/[A-Za-z0-9_-]+/g;
    const found = new Map();
    chain.forEach((m, idx) => {
      const hay = JSON.stringify(m.content || m.text || "");
      for (const url of hay.match(re) || []) if (!found.has(url)) found.set(url, idx + 1);
    });
    return [...found].map(([url, message]) => ({ url, message }));
  }

  return { inChat, linked, safeName };
})();
