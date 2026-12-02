// Thin wrapper over the endpoints the claude.ai web app itself uses.
// These are unofficial and may change; every call reports the URL and status on failure.
var CF = (globalThis.CF = globalThis.CF || {});

CF.api = (() => {
  const ROOT_PARENT = "00000000-0000-4000-8000-000000000000";

  async function req(url, opts = {}) {
    const r = await fetch(url, { credentials: "include", ...opts });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      throw new Error(`${opts.method || "GET"} ${url} failed: ${r.status} ${body.slice(0, 300)}`);
    }
    return r;
  }

  async function json(url, opts = {}) {
    const headers = { "content-type": "application/json", ...(opts.headers || {}) };
    const r = await req(url, { ...opts, headers });
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  }

  function cookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  async function orgId() {
    const fromCookie = cookie("lastActiveOrg");
    if (fromCookie) return fromCookie;
    const orgs = await json("/api/organizations");
    const org = (orgs || []).find((o) => (o.capabilities || []).includes("chat")) || (orgs || [])[0];
    if (!org) throw new Error("Could not find your Claude organization.");
    return org.uuid;
  }

  function convIdFromUrl(path = location.pathname) {
    const m = path.match(/\/chat\/([0-9a-f-]{36})/i);
    return m ? m[1] : null;
  }

  function getConversation(org, conv) {
    return json(
      `/api/organizations/${org}/chat_conversations/${conv}` +
        `?tree=True&rendering_mode=messages&render_all_tools=true`
    );
  }

  async function createConversation(org, name, model) {
    const uuid = crypto.randomUUID();
    const body = { uuid, name };
    if (model) body.model = model;
    await json(`/api/organizations/${org}/chat_conversations`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return uuid;
  }

  async function uploadFile(org, blob, name) {
    const fd = new FormData();
    fd.append("file", blob, name);
    const r = await req(`/api/${org}/upload`, { method: "POST", body: fd });
    const d = await r.json();
    const id = d.file_uuid || d.uuid;
    if (!id) throw new Error(`Upload of ${name} returned no file id.`);
    return id;
  }

  async function fetchBlob(url) {
    const r = await req(url);
    return r.blob();
  }

  // Sends one message and reads the reply stream to the end. Returns the reply text.
  async function sendMessage(org, conv, { prompt, attachments, files, model, parent }, onProgress) {
    const body = {
      prompt,
      parent_message_uuid: parent || ROOT_PARENT,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      attachments,
      files,
      rendering_mode: "messages",
    };
    if (model) body.model = model;
    const r = await req(`/api/organizations/${org}/chat_conversations/${conv}/completion`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify(body),
    });
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let text = "";
    let bytes = 0;
    const eat = (line) => {
      if (!line.startsWith("data:")) return;
      try {
        const j = JSON.parse(line.slice(5).trim());
        if (j.type === "error" || j.error) throw new Error(`Claude returned an error: ${JSON.stringify(j.error || j).slice(0, 300)}`);
        if (j.type === "content_block_delta" && j.delta && typeof j.delta.text === "string") text += j.delta.text;
        else if (typeof j.completion === "string") text += j.completion;
      } catch (e) {
        if (e.message.startsWith("Claude returned")) throw e;
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      lines.forEach(eat);
      if (onProgress) onProgress(bytes);
    }
    eat(buf);
    return text;
  }

  async function leafUuid(org, conv) {
    const c = await getConversation(org, conv);
    return c.current_leaf_message_uuid;
  }

  async function rename(org, conv, name) {
    const url = `/api/organizations/${org}/chat_conversations/${conv}`;
    try {
      await json(url, { method: "PUT", body: JSON.stringify({ name }) });
    } catch (e) {
      await json(url, { method: "PATCH", body: JSON.stringify({ name }) });
    }
  }

  return { ROOT_PARENT, orgId, convIdFromUrl, getConversation, createConversation, uploadFile, fetchBlob, sendMessage, leafUuid, rename };
})();
