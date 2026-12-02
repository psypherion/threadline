// Fills the stand-in chat page and fakes the browser-extension APIs, so
// Threadline's real content scripts can run on it for screenshots.
(() => {
  const params = new URLSearchParams(location.search);
  const scene = params.get("scene") || "modes";
  const CONV = "11111111-2222-4333-8444-555555555555";

  const chat = [
    ["user", "Can you explain photosynthesis simply? I'm revising for a biology test."],
    ["claude", "<p>Photosynthesis is how plants turn light into food. In the chloroplasts, chlorophyll captures sunlight and uses its energy to combine <code>CO₂</code> from the air with water from the roots.</p><p>The result is glucose, which the plant uses for energy and growth, and oxygen, which it releases.</p>"],
    ["user", "What's the difference between the light-dependent reactions and the Calvin cycle?"],
    ["claude", "<p>The light-dependent reactions happen in the thylakoid membranes. They split water, release oxygen, and store energy as ATP and NADPH.</p><p>The Calvin cycle runs in the stroma. It spends that ATP and NADPH to fix carbon dioxide into sugar, and it doesn't need light directly.</p>"],
    ["user", "Could you make me a one-page revision sheet with a diagram description and five practice questions?"],
    ["claude", scene === "continue"
      ? "<p>Here's the first half of your revision sheet: key terms, the overall equation, and a description of the chloroplast diagram.</p><p>Shall I continue with the five practice questions and the answer key?</p>"
      : "<p>Here's your revision sheet: key terms, the overall equation, a labelled chloroplast diagram description, and five practice questions with answers at the end.</p>"],
  ];
  const box = document.getElementById("msgs");
  for (const [who, html] of chat) {
    const el = document.createElement("div");
    if (who === "user") el.setAttribute("data-testid", "user-message");
    else el.className = "font-claude-response";
    el.innerHTML = html;
    box.append(el);
  }

  const store = {
    cfModes: { custom: [], byChat: { [CONV]: scene === "modes" || scene === "light" ? "concise" : "normal" }, research: {}, after: {}, lists: {} },
    cfContinue: { enabled: true, notify: true, text: "Continue" },
    cfNav: { enabled: true },
    cfCount: { enabled: true, context: 200000 },
    cfTheme: { theme: "auto" },
    cfPet: scene === "light"
      ? { enabled: true, cats: ["mochi", "orange"], talk: false, mood: "lazy", facts: false, chatFacts: true, jokes: false, y: 10 }
      : scene === "pets"
      ? { enabled: true, cats: ["ginger50", "orange", "vampire"], talk: true, mood: "curious", facts: true, jokes: true, y: 10 }
      : { enabled: false },
  };
  const conversation = {
    uuid: CONV, name: "Photosynthesis, explained", current_leaf_message_uuid: "m5", model: "x",
    chat_messages: chat.map(([who, html], i) => ({
      uuid: `m${i}`, parent_message_uuid: i ? `m${i - 1}` : "00000000-0000-4000-8000-000000000000",
      sender: who === "user" ? "human" : "assistant", index: i,
      content: [{ type: "text", text: html.replace(/<[^>]+>/g, " ") }],
    })),
  };

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (url) => {
    url = String(url);
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    if (url === "/api/organizations") return json([{ uuid: "org", capabilities: ["chat"] }]);
    if (url.includes("/chat_conversations/")) return json(conversation);
    if (url.startsWith("/extension/")) return originalFetch(url);
    return new Response("{}", { status: 404 });
  };

  window.chrome = {
    runtime: {
      getURL: (p) => `/extension/${p}`,
      lastError: null,
      sendMessage: (msg, cb) => {
        if (msg && msg.type === "cf-fact" && cb) {
          setTimeout(() => cb({
            source: "Wikipedia", title: "Photosynthesis",
            text: "Photosynthesis is a system of biological processes by which photosynthetic organisms, such as most plants, algae and cyanobacteria, convert light energy into chemical energy.",
            url: "https://en.wikipedia.org/wiki/Photosynthesis",
          }), 50);
        } else if (cb) cb(null);
      },
      onMessage: { addListener() {} },
    },
    storage: {
      local: {
        get: (k, cb) => cb(typeof k === "string" ? { [k]: store[k] } : Object.fromEntries(k.map((x) => [x, store[x]]))),
        set: (o, cb) => { Object.assign(store, o); cb && cb(); },
        remove: (k, cb) => cb && cb(),
      },
      onChanged: { addListener() {} },
    },
  };
  if (scene === "light") document.body.classList.add("light");
  window.__scene = scene;
  history.replaceState(null, "", `/chat/${CONV}`);
})();
