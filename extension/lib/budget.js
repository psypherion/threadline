// Fits what we send into the new chat under a character budget, so the first
// message stays inside Claude's context limit with room left to keep working.
// Order of sacrifices: shorter tool output, then older middle messages,
// then large artifact / upload text files (these stay in the downloaded bundle).
var CF = (globalThis.CF = globalThis.CF || {});

CF.budget = (() => {
  const len = (s) => (s || "").length;

  // extras: text files besides the transcript: [{ path, text, ... }]
  function fit(conv, chain, opts, extras) {
    const budget = Math.max(20000, opts.budget || 250000);
    const notes = [];

    // 1. Text files: smallest first, up to 40% of the budget.
    const sent = [];
    const held = [];
    let used = 0;
    const cap = Math.floor(budget * 0.4);
    for (const f of [...extras].sort((a, b) => len(a.text) - len(b.text))) {
      if (used + len(f.text) <= cap) {
        sent.push(f);
        used += len(f.text);
      } else held.push(f);
    }
    if (held.length) notes.push(`${held.length} large file(s) kept out of the first message: ${held.map((f) => f.path).join(", ")}`);

    const room = budget - used;
    const userMax = opts.maxTool ? opts.maxTool : Infinity;

    // 2. Shrink tool output step by step.
    const ladder = [userMax, 1500, 500, 150].filter((v, i, a) => v <= userMax && a.indexOf(v) === i);
    let md = "";
    let maxTool = ladder[0];
    for (const mt of ladder) {
      maxTool = mt;
      md = CF.transcript.render(conv, chain, { ...opts, maxTool: mt === Infinity ? 0 : mt, keep: null });
      if (len(md) <= room) {
        if (mt !== ladder[0]) notes.push(`Tool output cut to ${mt} characters each.`);
        return { md, sent, held, notes, omitted: 0, budget };
      }
    }
    notes.push(`Tool output cut to ${maxTool} characters each.`);

    // 3. Keep the first 2 messages and as many recent ones as fit.
    const n = chain.length;
    const head = Math.min(2, n);
    const renderK = (k) => {
      const keep = new Set();
      for (let i = 0; i < head; i++) keep.add(i);
      for (let i = Math.max(head, n - k); i < n; i++) keep.add(i);
      return CF.transcript.render(conv, chain, { ...opts, maxTool, keep });
    };
    let lo = Math.min(1, n - head); // always keep the latest message
    let hi = n - head;
    let best = renderK(lo);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const t = renderK(mid);
      if (len(t) <= room) {
        lo = mid;
        best = t;
      } else hi = mid - 1;
    }
    const omitted = n - head - lo;
    if (omitted > 0) notes.push(`${omitted} older message(s) left out; the latest ${lo} are included in full.`);
    if (len(best) > room) notes.push("Even the shortest version is over budget; the most recent messages may themselves be very long.");
    return { md: best, sent, held, notes, omitted, budget };
  }

  return { fit };
})();
