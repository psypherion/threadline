// Facts about the chat you're in, worked out on your computer from the page
// (and the token counter's numbers when it has them). Nothing is sent anywhere.
var CF = (globalThis.CF = globalThis.CF || {});

CF.chatfacts = (() => {
  const T = () => CF.tokens;
  const nf = (n) => Number(n).toLocaleString("en-US");
  const minutes = (words) => Math.max(1, Math.round(words / 230));
  const LANGS = { js: "JavaScript", javascript: "JavaScript", ts: "TypeScript", typescript: "TypeScript", py: "Python", python: "Python", sh: "shell", bash: "shell", zsh: "shell", html: "HTML", css: "CSS", json: "JSON", sql: "SQL", java: "Java", c: "C", cpp: "C++", "c++": "C++", cs: "C#", go: "Go", rust: "Rust", rs: "Rust", rb: "Ruby", ruby: "Ruby", php: "PHP", swift: "Swift", kotlin: "Kotlin", latex: "LaTeX", tex: "LaTeX", yaml: "YAML", yml: "YAML", md: "Markdown", markdown: "Markdown", r: "R", matlab: "MATLAB", jsx: "JSX", tsx: "TSX", zig: "Zig", lua: "Lua", dart: "Dart", scala: "Scala", haskell: "Haskell" };

  const textOf = (el) => (el.innerText || el.textContent || "").trim();

  // Everything the facts are built from, read once per call.
  function survey(list, stop) {
    const s = { you: 0, claude: 0, youWords: 0, claudeWords: 0, longest: null, questions: 0, code: 0, langs: new Map(), links: new Set(), tables: 0, top: null, n: list.length };
    const counts = new Map();
    list.forEach((m, i) => {
      const t = textOf(m.el);
      const w = T().words(t);
      if (m.who === "You") {
        s.you++;
        s.youWords += w;
        s.questions += (t.match(/\?(\s|$)/g) || []).length;
      } else {
        s.claude++;
        s.claudeWords += w;
        if (!s.longest || w > s.longest.words) s.longest = { n: i + 1, words: w };
        for (const pre of m.el.querySelectorAll("pre")) {
          s.code++;
          const code = pre.querySelector("code") || pre;
          const cls = `${code.className} ${pre.className}`.match(/language-([\w+#-]+)/i);
          const label = (pre.previousElementSibling && pre.previousElementSibling.textContent) || "";
          const raw = (cls ? cls[1] : label.trim().split(/\s/)[0] || "").toLowerCase();
          const lang = LANGS[raw];
          if (lang) s.langs.set(lang, (s.langs.get(lang) || 0) + 1);
        }
        s.tables += m.el.querySelectorAll("table").length;
      }
      for (const a of m.el.querySelectorAll("a[href^='http']")) s.links.add(a.href.split("#")[0]);
      for (const raw of t.match(/[A-Za-z][A-Za-z'-]{3,}/g) || []) {
        const wd = raw.toLowerCase().replace(/'s$/, "");
        if (stop && stop.has(wd)) continue;
        counts.set(wd, (counts.get(wd) || 0) + 1);
      }
    });
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 4) s.top = { word: top[0], times: top[1] };
    return s;
  }

  // All the facts that hold for this chat right now.
  function all(list, opts = {}) {
    if (!list || list.length < 2) return [];
    const s = survey(list, opts.stop);
    const out = [];
    out.push(`This chat has ${nf(s.n)} messages: ${nf(s.you)} from you and ${nf(s.claude)} from Claude.`);
    if (s.claudeWords > 300) {
      const pages = Math.round(s.claudeWords / 275);
      out.push(`Claude has written about ${nf(s.claudeWords)} words here${pages >= 2 ? `, roughly ${nf(pages)} pages of a paperback` : ""}.`);
    }
    if (s.youWords > 20 && s.claudeWords > s.youWords * 1.5) out.push(`For every word you typed here, Claude wrote about ${Math.round(s.claudeWords / s.youWords)}.`);
    const total = s.youWords + s.claudeWords;
    if (total > 600) out.push(`Reading this whole chat from the top would take about ${nf(minutes(total))} minutes.`);
    if (s.longest && s.longest.words > 250) out.push(`The longest reply here is message ${s.longest.n}, at about ${nf(s.longest.words)} words (${minutes(s.longest.words)} min to read).`);
    if (s.questions >= 3) out.push(`You've asked ${nf(s.questions)} questions in this chat.`);
    if (s.code) {
      const main = [...s.langs].sort((a, b) => b[1] - a[1])[0];
      out.push(`Claude wrote ${nf(s.code)} code block${s.code > 1 ? "s" : ""} here${main ? `, mostly ${main[0]}` : ""}.`);
    }
    if (s.tables) out.push(`There ${s.tables > 1 ? `are ${s.tables} tables` : "is 1 table"} in Claude's replies.`);
    if (s.links.size >= 2) out.push(`This chat links to ${nf(s.links.size)} different web pages.`);
    if (s.top) out.push(`The word that comes up most here is “${s.top.word}” (${nf(s.top.times)} times).`);
    const st = opts.stats;
    if (st && st.total) {
      const ctx = opts.context || 200000;
      const pct = Math.round((st.total / ctx) * 100);
      out.push(`This chat is about ${T().fmt(st.total)} tokens so far, ${pct < 1 ? "under 1%" : `around ${pct}%`} of a ${T().fmt(ctx)} context window.`);
      if (st.images) out.push(`You've shared ${st.images} image${st.images > 1 ? "s" : ""} in this chat.`);
      if (st.tools > 2000) out.push(`Tool calls and their results make up about ${T().fmt(st.tools)} tokens of this chat.`);
    }
    return out;
  }

  // One fact, avoiding the ones said most recently.
  const said = [];
  function pick(list, opts) {
    const facts = all(list, opts);
    if (!facts.length) return null;
    const fresh = facts.filter((f) => !said.includes(f));
    const f = (fresh.length ? fresh : facts)[Math.floor(Math.random() * (fresh.length || facts.length))];
    said.push(f);
    if (said.length > Math.min(6, facts.length - 1)) said.shift();
    return f;
  }

  return { all, pick, survey };
})();
