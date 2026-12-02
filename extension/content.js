// UI and orchestration: a "Fork chat" button on every chat page.
(() => {
  const { api, transcript, artifacts, uploads, zip } = CF;
  let panel = null;
  let state = { org: null, convId: null, conv: null, chain: [] };

  // ---------- bundle ----------
  async function buildBundle(opts, log) {
    const chain = transcript.branch(state.conv, opts.upTo);
    log(`Branch has ${chain.length} messages.`);
    const md = transcript.render(state.conv, chain, opts);
    const files = [{ path: "conversation-full.md", kind: "text", text: md, mime: "text/markdown" }];

    const arts = opts.artifacts ? artifacts.inChat(chain) : [];
    for (const a of arts) files.push({ path: `artifacts/${a.filename}`, kind: "text", text: a.content, mime: "text/plain" });
    const links = opts.artifacts ? artifacts.linked(chain) : [];
    log(`Artifacts: ${arts.length} rebuilt from the chat, ${links.length} published links found.`);

    let failed = [];
    if (opts.uploads) {
      const up = await uploads.collect(chain, api.fetchBlob);
      for (const u of up.items) files.push({ path: `uploads/${u.name}`, ...u });
      failed = up.failed;
      log(`Uploads: ${up.items.length} copied${failed.length ? `, ${failed.length} could not be downloaded` : ""}.`);
    }

    const index = [
      `# Fork of "${state.conv.name || "Untitled chat"}"`,
      "",
      `Original chat: https://claude.ai/chat/${state.conv.uuid}`,
      `Messages included: ${chain.length}`,
      "",
      "## Files",
      ...files.map((f) => `- ${f.path}`),
      "",
      links.length ? "## Published artifacts (live on your account, opened by link)" : "",
      ...links.map((l) => `- ${l.url} (first mentioned in message ${l.message})`),
      "",
      failed.length ? "## Uploads that could not be copied (attach these by hand)" : "",
      ...failed.map((n) => `- ${n}`),
      ...arts.filter((a) => a.failedUpdates).map((a) => `- Artifact "${a.title}": ${a.failedUpdates} edit(s) could not be replayed; check against the original.`),
    ].join("\n");
    files.unshift({ path: "FORK_INDEX.md", kind: "text", text: index, mime: "text/markdown" });
    return { chain, files, links, failed, arts };
  }

  const flat = (p) => p.replace(/^artifacts\//, "artifact__").replace(/^uploads\//, "upload__");
  const isTooLong = (e) => /context|too long|too large|exceed|413/i.test(e.message || "");
  const isTransient = (e) => /\b(429|500|502|503|504|529)\b|network|failed to fetch|overloaded/i.test(e.message || "");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const asAttachment = (name, text, mime) => ({
    file_name: name,
    file_type: mime || "text/plain",
    file_size: new Blob([text]).size,
    extracted_content: text,
  });

  // An unfinished import is saved after every part, so it can be resumed
  // after an error, a closed tab or a reload.
  const JOB_KEY = "cfJob";
  const store = {
    get: () => new Promise((res) => chrome.storage.local.get(JOB_KEY, (o) => res((o && o[JOB_KEY]) || null))),
    set: (job) => new Promise((res) => chrome.storage.local.set({ [JOB_KEY]: job }, res)),
    clear: () => new Promise((res) => chrome.storage.local.remove(JOB_KEY, res)),
  };
  let running = false;

  function notify(title, message, url) {
    try {
      chrome.runtime.sendMessage({ type: "cf-notify", title, message, url });
    } catch (_) {}
  }

  function fabText(t) {
    fab.querySelector(".cf-fab-label").textContent = t || "Fork";
    fab.classList.toggle("cf-busy", !!t);
  }

  function shortLeft(sec) {
    return sec < 50 ? "<1 min" : `~${Math.round(sec / 60)} min`;
  }

  async function duplicate(opts, log) {
    if (running) throw new Error("A fork is already importing in this tab.");
    const bundle = await buildBundle(opts, log);
    const extras = bundle.files.filter((f) => f.kind === "text" && f.path !== "conversation-full.md" && f.path !== "FORK_INDEX.md");
    const index = bundle.files.find((f) => f.path === "FORK_INDEX.md").text;
    const fitted = CF.budget.fit(state.conv, bundle.chain, opts, extras);
    fitted.notes.forEach((n) => log(n));
    const msgs = CF.plan.messages({
      chatName: state.conv.name || "Untitled chat",
      index,
      md: fitted.md,
      extras: fitted.sent,
      links: bundle.links,
      notes: fitted.notes,
      partSize: opts.partSize,
      flat,
    });
    log(`Plan: ${msgs.length - 1} part(s) to read, then a title and recap. Estimated time: ${CF.plan.human(CF.plan.clock(msgs).total())}.`);
    if (fitted.notes.length || bundle.failed.length) {
      log("Parts were shortened or left out, so the full bundle is downloading too.");
      await download(bundle);
    }

    const newId = await api.createConversation(state.org, `Fork of ${state.conv.name || "chat"} (importing)`, state.conv.model);
    log(`New chat created. You can keep working while it imports; keep this tab open.`);
    const fileIds = [];
    for (const f of bundle.files.filter((f) => f.kind !== "text")) {
      try {
        fileIds.push(await api.uploadFile(state.org, f.blob, flat(f.path)));
        log(`Uploaded ${f.path}.`);
      } catch (e) {
        log(`Could not upload ${f.path}: ${e.message}`);
      }
    }
    const job = {
      newId,
      org: state.org,
      model: state.conv.model || null,
      sourceName: state.conv.name || "chat",
      msgs,
      fileIds,
      next: 0,
      parent: null,
      started: Date.now(),
    };
    await store.set(job);
    await runJob(job, log);
  }

  // Where to attach the next message: the latest reply, or, if the last
  // message we sent never got a reply, that message's parent.
  async function resumeParent(job) {
    const c = await api.getConversation(job.org, job.newId);
    const byId = new Map((c.chat_messages || []).map((m) => [m.uuid, m]));
    const leaf = byId.get(c.current_leaf_message_uuid);
    if (!leaf) return null;
    return leaf.sender === "human" ? leaf.parent_message_uuid : leaf.uuid;
  }

  async function runJob(job, log) {
    running = true;
    window.onbeforeunload = () => "The fork is still importing. Leaving will pause it; you can resume later.";
    const clk = CF.plan.clock(job.msgs);
    const reading = job.msgs.length - 1;
    try {
      if (job.next > 0) job.parent = await resumeParent(job);
      for (let i = job.next; i < job.msgs.length; i++) {
        const m = job.msgs[i];
        const left = clk.remaining(i);
        const label = m.kind === "final" ? "Asking for a title and a recap" : `Sending part ${m.k} of ${reading}`;
        log(`${label} (${CF.plan.human(left)} left)`);
        fabText(m.kind === "final" ? "Titling..." : `${m.k}/${reading} · ${shortLeft(left)}`);
        const t0 = Date.now();
        let reply = "";
        for (let attempt = 1; ; attempt++) {
          try {
            reply = await api.sendMessage(job.org, job.newId, {
              prompt: m.prompt,
              attachments: m.attachments.map((a) => asAttachment(a.name, a.text, a.mime)),
              files: m.withFiles ? job.fileIds : [],
              model: job.model,
              parent: job.parent,
            });
            break;
          } catch (e) {
            if (isTooLong(e)) throw new Error(`part ${m.k} went over the context limit. Lower "Most history to send" and fork again. (${e.message})`);
            if (!isTransient(e) || attempt >= 4) throw e;
            const wait = [0, 10, 30, 60][attempt];
            log(`Temporary error, trying again in ${wait}s: ${e.message.slice(0, 120)}`);
            await sleep(wait * 1000);
            job.parent = await resumeParent(job).catch(() => job.parent);
          }
        }
        clk.record(i, (Date.now() - t0) / 1000);
        job.parent = await resumeParent(job);
        job.next = i + 1;
        if (m.kind === "final") {
          const title = CF.plan.parseTitle(reply);
          job.finalName = title ? `${title} (fork)` : `Fork of ${job.sourceName}`;
          try {
            await api.rename(job.org, job.newId, job.finalName);
            log(`Named the new chat "${job.finalName}".`);
          } catch (e) {
            log(`Could not rename the chat: ${e.message}`);
          }
        } else if (!/^\s*read\b/i.test(reply)) {
          log(`Part ${m.k}: Claude said more than "Read". That's fine; continuing.`);
        }
        await store.set(job);
        if (i < job.msgs.length - 1) await sleep(1500);
      }
      await store.clear();
      const url = `https://claude.ai/chat/${job.newId}`;
      log(`Done in ${CF.plan.human((Date.now() - job.started) / 1000).replace("about ", "")}. The new chat is ready.`);
      notify("Fork ready", `Claude has read "${job.sourceName}". Work can carry on in "${job.finalName}".`, url);
      showOpen(url, job.finalName);
    } catch (e) {
      log(`Import paused before part ${job.next + 1}: ${e.message}`);
      log(`Open this panel and click "Resume unfinished fork" to carry on.`);
      notify("Fork paused", `Importing "${job.sourceName}" stopped at part ${job.next + 1} of ${reading}. Open the Fork panel to resume.`, null);
    } finally {
      running = false;
      window.onbeforeunload = null;
      fabText();
    }
  }

  async function download(bundle) {
    const blob = await zip.make(
      bundle.files.map((f) => ({ name: f.path, data: f.kind === "text" ? f.text : f.blob }))
    );
    save(blob, `fork - ${artifacts.safeName(state.conv.name || "chat")}.zip`);
  }

  function save(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 2000);
  }

  // ---------- UI ----------
  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "on") for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
      else if (k in n) n[k] = v;
      else n.setAttribute(k, v);
    }
    for (const k of kids) n.append(k);
    return n;
  }

  const logLines = [];
  let lastStatus = "";

  function setStatus(t) {
    lastStatus = t;
    if (panel) panel.querySelector(".cf-status").textContent = t;
  }

  function renderLog() {
    if (!panel) return;
    const box = panel.querySelector(".cf-log");
    box.textContent = logLines.join("\n");
    box.scrollTop = box.scrollHeight;
  }

  function logger() {
    if (!running) logLines.length = 0;
    renderLog();
    return (msg) => {
      logLines.push(msg);
      if (logLines.length > 300) logLines.shift();
      renderLog();
      setStatus(msg);
    };
  }

  function showOpen(url, name) {
    lastOpen = { url, name };
    if (!panel) return;
    const box = panel.querySelector(".cf-open");
    box.textContent = "";
    box.append(el("a", { href: url, textContent: `Open "${name}"` }));
  }
  let lastOpen = null;

  async function refreshResume() {
    if (!panel) return;
    const box = panel.querySelector(".cf-resume");
    box.textContent = "";
    const job = await store.get();
    if (!job || running) return;
    const reading = job.msgs.length - 1;
    box.append(
      el("span", { textContent: `Unfinished fork of "${job.sourceName}": ${Math.min(job.next, reading)} of ${reading} parts read.` }),
      el(
        "div",
        { className: "cf-btns" },
        el("button", { className: "cf-act cf-primary", textContent: "Resume unfinished fork", on: { click: () => run((log) => runJob(job, log)) } }),
        el("button", {
          className: "cf-act",
          textContent: "Discard",
          title: "Forget this unfinished import. The partly filled chat stays in your sidebar.",
          on: { click: async () => { await store.clear(); refreshResume(); } },
        }),
        el("a", { href: `/chat/${job.newId}`, textContent: "View it" })
      )
    );
  }

  function options() {
    const q = (s) => panel.querySelector(s);
    return {
      upTo: q(".cf-point").value || null,
      artifacts: q(".cf-art").checked,
      uploads: q(".cf-up").checked,
      includeTools: q(".cf-tools").checked,
      includeThinking: q(".cf-think").checked,
      maxTool: Number(q(".cf-max").value) || 0,
      budget: Number(q(".cf-budget").value) || 250000,
      partSize: Number(q(".cf-part").value) || 40000,
    };
  }

  async function run(fn) {
    const buttons = panel.querySelectorAll("button.cf-act");
    buttons.forEach((b) => (b.disabled = true));
    const log = logger();
    try {
      await fn(log);
    } catch (e) {
      log(`Error: ${e.message}`);
    } finally {
      if (panel) panel.querySelectorAll("button.cf-act").forEach((b) => (b.disabled = false));
      refreshResume();
    }
  }

  async function load() {
    state.convId = api.convIdFromUrl();
    if (!state.convId) throw new Error("Open a chat first.");
    state.org = state.org || (await api.orgId());
    state.conv = await api.getConversation(state.org, state.convId);
    state.chain = transcript.branch(state.conv);
    const sel = panel.querySelector(".cf-point");
    sel.textContent = "";
    sel.append(el("option", { value: "", textContent: `Whole chat (${state.chain.length} messages)` }));
    state.chain.forEach((m, i) => {
      if (m.sender !== "assistant") return;
      sel.append(el("option", { value: m.uuid, textContent: `Up to #${i + 1} Claude: ${transcript.preview(m, 60)}` }));
    });
    setStatus(`Loaded "${state.conv.name || "Untitled chat"}".`);
  }

  function openPanel() {
    if (panel) {
      panel.remove();
      panel = null;
      return;
    }
    panel = el(
      "div",
      { className: "cf-panel" },
      el("div", { className: "cf-head" }, el("strong", { textContent: "Fork this chat" }), el("button", { className: "cf-x", textContent: "×", on: { click: openPanel } })),
      el("label", {}, "Fork point", el("select", { className: "cf-point" })),
      el("label", { className: "cf-row" }, el("input", { type: "checkbox", className: "cf-art", checked: true }), "Artifacts"),
      el("label", { className: "cf-row" }, el("input", { type: "checkbox", className: "cf-up", checked: true }), "Uploads (files and pasted text)"),
      el("label", { className: "cf-row" }, el("input", { type: "checkbox", className: "cf-tools", checked: true }), "Tool calls and results"),
      el("label", { className: "cf-row" }, el("input", { type: "checkbox", className: "cf-think" }), "Claude's thinking"),
      el("label", {}, "Cut each tool output after (characters, 0 = never)", el("input", { type: "number", className: "cf-max", value: 1500, min: 0, step: 500 })),
      el("label", { title: "Roughly 3 to 4 characters per token. The default leaves plenty of room to keep working in the new chat." }, "Most history to send in total (characters)", el("input", { type: "number", className: "cf-budget", value: 250000, min: 20000, step: 25000 })),
      el("label", { title: "The history goes in as several messages of about this size. Claude replies only \"Read\" to each." }, "Characters per part", el("input", { type: "number", className: "cf-part", value: 40000, min: 5000, step: 5000 })),
      el("div", { className: "cf-resume" }),
      el(
        "div",
        { className: "cf-btns" },
        el("button", { className: "cf-act cf-primary", textContent: "Fork into new chat", on: { click: () => run((log) => duplicate(options(), log)) } }),
        el("button", { className: "cf-act", textContent: "Download bundle", on: { click: () => run(async (log) => download(await buildBundle(options(), log))) } }),
        el("button", {
          className: "cf-act",
          textContent: "Download everything",
          title: "All uploads, Claude's files, artifacts, code blocks and the transcript, in folders",
          on: { click: () => run(async (log) => CF.exporter.run(state.org || (await api.orgId()), api.convIdFromUrl(), log)) },
        }),
        el("button", {
          className: "cf-act cf-small",
          textContent: "Raw JSON",
          title: "Download the chat data as the site returns it (for debugging)",
          on: { click: () => save(new Blob([JSON.stringify(state.conv, null, 2)], { type: "application/json" }), `chat-${state.convId}.json`) },
        })
      ),
      el("div", { className: "cf-cslot" }),
      el("div", { className: "cf-status", textContent: lastStatus || "Loading chat..." }),
      el("div", { className: "cf-open" }),
      el("pre", { className: "cf-log" })
    );
    document.body.append(panel);
    if (CF.cont) CF.cont.renderSettings(panel.querySelector(".cf-cslot"));
    renderLog();
    if (lastOpen) showOpen(lastOpen.url, lastOpen.name);
    if (running) panel.querySelectorAll("button.cf-act").forEach((b) => (b.disabled = true));
    refreshResume();
    load().catch((e) => setStatus(`Could not load this chat: ${e.message}`));
  }

  const FORK_SVG =
    '<svg class="cf-fab-icon" viewBox="0 0 30 24" aria-hidden="true">' +
    '<path d="M15 21.6V15.6C15 11.2 12 8.4 7.6 8.4M15 15.6C15 11.2 18 8.4 22.4 8.4" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M2.4 8.4 8.2 4.4v8zM27.6 8.4 21.8 4.4v8z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const fab = el("button", { className: "cf-fab", title: "Duplicate this chat into a new one", on: { click: openPanel } });
  fab.innerHTML = FORK_SVG + '<span class="cf-fab-label">Fork</span>';

  function sync() {
    const onChat = !!api.convIdFromUrl();
    if (onChat && !fab.isConnected) document.body.append(fab);
    if (!onChat && fab.isConnected && !running) fab.remove();
    if (running && !fab.isConnected) document.body.append(fab);
    if (panel && !running && api.convIdFromUrl() !== state.convId) {
      panel.remove();
      panel = null;
    }
  }
  setInterval(sync, 1000);
  sync();

  chrome.runtime.onMessage.addListener((msg, _s, respond) => {
    if (msg && msg.type === "cf-export") {
      const conv = api.convIdFromUrl();
      if (!conv) return respond({ ok: false, error: "Open a chat first." });
      api
        .orgId()
        .then((org) => CF.exporter.run(org, conv))
        .then((root) => respond({ ok: true, root }), (e) => respond({ ok: false, error: e.message }));
      return true;
    }
    if (msg && msg.type === "cf-open-panel") {
      if (!panel) openPanel();
      respond({ ok: true });
    }
  });
})();
