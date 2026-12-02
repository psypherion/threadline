// Rough token counts for the message you're typing and for the whole chat.
// Claude's tokenizer isn't public, so these are estimates (usually within about
// 15% for English prose and code): about 3.6 characters per token, and about
// one token per character for Chinese, Japanese and Korean text.
var CF = (globalThis.CF = globalThis.CF || {});

CF.tokens = (() => {
  const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]/g;
  const IMAGE_TOKENS = 1600; // a typical full-size image

  function estimate(text) {
    const s = String(text || "");
    if (!s) return 0;
    const cjk = (s.match(CJK) || []).length;
    return Math.ceil(cjk * 1.05 + (s.length - cjk) / 3.6);
  }

  const words = (s) => (String(s || "").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;

  function fmt(n) {
    if (n < 1000) return String(n);
    if (n < 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    if (n < 1e6) return Math.round(n / 1000) + "k";
    return (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
  }

  function resultText(c) {
    if (typeof c === "string") return c;
    if (Array.isArray(c)) return c.map((x) => (x && x.type === "text" ? x.text : "")).join("\n");
    return c == null ? "" : JSON.stringify(c);
  }

  // Counts the branch you're looking at, from claude.ai's conversation data.
  // Earlier thinking isn't counted: Claude drops it from later turns.
  function fromConversation(conv) {
    const chain = CF.transcript ? CF.transcript.branch(conv) : conv.chat_messages || [];
    const t = { you: 0, claude: 0, tools: 0, files: 0, images: 0, messages: chain.length, youCount: 0, claudeCount: 0, unknownFiles: 0 };
    for (const m of chain) {
      const human = m.sender === "human";
      if (human) t.youCount++;
      else t.claudeCount++;
      const blocks = Array.isArray(m.content) && m.content.length ? m.content : m.text ? [{ type: "text", text: m.text }] : [];
      for (const b of blocks) {
        if (b.type === "text") t[human ? "you" : "claude"] += estimate(b.text);
        else if (b.type === "tool_use") t.tools += estimate(JSON.stringify(b.input || {}));
        else if (b.type === "tool_result") t.tools += estimate(resultText(b.content));
      }
      for (const a of m.attachments || []) t.files += estimate(a.extracted_content || "");
      const seen = new Set();
      for (const f of [...(m.files_v2 || []), ...(m.files || [])]) {
        const id = f.file_uuid || f.uuid || f.file_name;
        if (seen.has(id)) continue;
        seen.add(id);
        if (f.file_kind === "image" || /\.(png|jpe?g|gif|webp)$/i.test(f.file_name || "")) t.images++;
        else t.unknownFiles++;
      }
    }
    t.files += t.images * IMAGE_TOKENS;
    t.total = t.you + t.claude + t.tools + t.files;
    return t;
  }

  return { estimate, words, fmt, fromConversation, IMAGE_TOKENS };
})();
