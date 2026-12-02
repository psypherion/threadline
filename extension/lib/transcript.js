// Turns the conversation JSON into a readable Markdown transcript.
var CF = (globalThis.CF = globalThis.CF || {});

CF.transcript = (() => {
  // The chat is stored as a tree. Walk from the chosen message (or the
  // current leaf) back to the root to get the branch the user is looking at.
  function branch(conv, upTo) {
    const msgs = conv.chat_messages || [];
    const byId = new Map(msgs.map((m) => [m.uuid, m]));
    const leaf = upTo || conv.current_leaf_message_uuid;
    if (!leaf || !byId.has(leaf)) {
      return [...msgs].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    }
    const chain = [];
    const seen = new Set();
    let cur = byId.get(leaf);
    while (cur && !seen.has(cur.uuid)) {
      seen.add(cur.uuid);
      chain.push(cur);
      cur = byId.get(cur.parent_message_uuid);
    }
    return chain.reverse();
  }

  function blocks(m) {
    if (Array.isArray(m.content) && m.content.length) return m.content;
    return m.text ? [{ type: "text", text: m.text }] : [];
  }

  function resultText(c) {
    if (typeof c === "string") return c;
    if (Array.isArray(c)) {
      return c
        .map((x) => (x.type === "text" ? x.text : x.type === "image" ? "[image]" : JSON.stringify(x)))
        .join("\n");
    }
    return JSON.stringify(c ?? "");
  }

  function trunc(s, n) {
    s = String(s ?? "");
    return n && s.length > n ? s.slice(0, n) + `\n... [${s.length - n} more characters cut]` : s;
  }

  function attachedNames(m) {
    const names = (m.attachments || []).map((a) => a.file_name);
    const seen = new Set();
    for (const f of [...(m.files_v2 || []), ...(m.files || [])]) {
      const id = f.file_uuid || f.uuid || f.file_name;
      if (seen.has(id)) continue;
      seen.add(id);
      names.push(f.file_name);
    }
    return names.filter(Boolean);
  }

  function preview(m, n = 70) {
    const t = blocks(m)
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    return t.length > n ? t.slice(0, n) + "..." : t || "(tool activity)";
  }

  function render(conv, chain, opts = {}) {
    const maxTool = opts.maxTool ?? 4000;
    const out = [
      `# ${conv.name || "Untitled chat"}`,
      "",
      `Forked from https://claude.ai/chat/${conv.uuid} on ${new Date().toISOString()}.`,
      `This file holds ${chain.length} messages, in order.`,
      "",
    ];
    const keep = opts.keep || null; // Set of message indices to include; others are summarised as a gap
    let gapStart = -1;
    const closeGap = (end) => {
      if (gapStart < 0) return;
      out.push(`## [Messages ${gapStart + 1} to ${end} left out to fit the context limit. The full history is in conversation-full.md in the downloaded fork bundle.]`, "");
      gapStart = -1;
    };
    chain.forEach((m, i) => {
      if (keep && !keep.has(i)) {
        if (gapStart < 0) gapStart = i;
        return;
      }
      closeGap(i);
      out.push(`## ${i + 1}. ${m.sender === "human" ? "User" : "Claude"}`);
      if (m.created_at) out.push(`_${m.created_at}_`);
      out.push("");
      for (const b of blocks(m)) {
        switch (b.type) {
          case "text":
            out.push(b.text || "");
            break;
          case "thinking":
            if (opts.includeThinking) out.push("<thinking>", b.thinking || "", "</thinking>");
            break;
          case "tool_use":
            if (opts.includeTools === false) break;
            out.push(`**Tool call: ${b.name}**`, "```json", trunc(JSON.stringify(b.input ?? {}, null, 2), maxTool), "```");
            break;
          case "tool_result":
            if (opts.includeTools === false) break;
            out.push(`**Tool result${b.name ? ` (${b.name})` : ""}${b.is_error ? " (error)" : ""}**`, "```", trunc(resultText(b.content), maxTool), "```");
            break;
          default:
            out.push(`[${b.type} block]`);
        }
        out.push("");
      }
      const names = attachedNames(m);
      if (names.length) out.push(`_Attached to this message: ${names.join(", ")} (copies are in uploads/)_`, "");
    });
    closeGap(chain.length);
    return out.join("\n");
  }

  return { branch, render, preview };
})();
