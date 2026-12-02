// Mode definitions and the Research prompt builder. No DOM here, so it can be tested on its own.
var CF = (globalThis.CF = globalThis.CF || {});

CF.modes = (() => {
  const BUILT_IN = [
    { id: "normal", label: "Normal", text: "" },
    { id: "concise", label: "Concise", text: "Answer briefly and directly. No preamble, no recap and no offers at the end. A few sentences or a short list." },
    {
      id: "explanatory",
      label: "Explanatory",
      text: "Explain this so I can learn it. Say why each idea is needed before explaining it, build up one step at a time, use a concrete example, and end with a short summary of the key points.",
    },
    {
      id: "keepgoing",
      label: "Keep going",
      text: "Work through the whole task without stopping to check in or to ask whether to continue. Make reasonable assumptions and note them as you go. Stop only when you're finished or truly blocked, then report what you did, the results, and anything unresolved.",
    },
    {
      id: "codeonly",
      label: "Code only",
      text: "Reply with code only: the complete files or snippets, each in a code block headed by its filename. Add at most two lines of text, and only if something must be installed, configured or run.",
    },
    {
      id: "planfirst",
      label: "Plan first",
      text: "Before doing anything, give a short numbered plan: the steps, your assumptions, and anything you need from me. Then stop and wait for my OK before starting.",
    },
    {
      id: "stepbystep",
      label: "Step by step",
      text: "Teach this one step at a time. Give only the next step, check my understanding with one quick question, and wait for my answer before moving on.",
    },
  ];

  const prefix = (mode) => (mode && mode.text ? `[${mode.label} mode] ${mode.text}` : "");

  // True when the message already starts with this mode's tag, so it isn't added twice.
  const hasPrefix = (text, mode) => String(text || "").trimStart().startsWith(`[${mode.label} mode]`);

  function all(custom) {
    return [...BUILT_IN, ...(custom || []).map((c) => ({ ...c, custom: true }))];
  }

  function find(id, custom) {
    return all(custom).find((m) => m.id === id) || BUILT_IN[0];
  }

  // Preset choices for the Research form. Users can add their own to each list.
  const LISTS = {
    fields: {
      label: "Fields",
      groups: {
        "Computing": ["Machine learning", "Deep learning", "Scientific machine learning", "Computer vision", "Natural language processing", "Reinforcement learning", "Robotics", "Theory of computation", "Distributed systems", "Security"],
        "Mathematics and physics": ["Applied mathematics", "Numerical analysis", "Statistics", "Information theory", "Optimisation", "Mathematical physics", "Computational physics", "Fluid dynamics"],
        "Other": ["Biology", "Medicine", "Chemistry", "Materials science", "Engineering", "Economics and finance", "Earth and climate science", "Social science"],
      },
    },
    venues: {
      label: "Venues",
      groups: {
        "ML and AI conferences": ["NeurIPS", "ICML", "ICLR", "AAAI", "IJCAI", "AISTATS", "UAI", "COLT", "IJCNN", "KDD"],
        "Vision and language": ["CVPR", "ICCV", "ECCV", "ACL", "EMNLP", "NAACL"],
        "ML journals": ["JMLR", "TMLR", "IEEE TPAMI", "IEEE TNNLS", "Neural Networks", "Machine Learning (Springer)"],
        "Scientific computing": ["Journal of Computational Physics", "Computer Methods in Applied Mechanics and Engineering", "SIAM Journal on Scientific Computing", "Journal of Scientific Computing", "SIAM Journal on Numerical Analysis"],
        "Broad science": ["Nature", "Science", "PNAS", "Nature Machine Intelligence", "Nature Computational Science", "Physical Review Letters", "Physical Review E"],
      },
    },
    sources: {
      label: "Search in",
      groups: {
        "Databases": ["Google Scholar", "arXiv", "Semantic Scholar", "IEEE Xplore", "ACM Digital Library", "ScienceDirect", "SpringerLink", "Scopus", "Web of Science", "PubMed", "OpenReview", "SSRN"],
      },
      defaults: ["Google Scholar", "arXiv", "Semantic Scholar"],
    },
  };

  const list = (a) => (a || []).filter(Boolean);
  const join = (a) => (a.length <= 2 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);

  // f: { topic?, from?, to?, fields[], venues[], sources[], depth: "quick" | "systematic",
  //      output: "report" | "table" | "both", planFirst: bool }
  // Without a topic, the protocol points at the user's own message below it.
  function researchPrompt(f) {
    const systematic = f.depth === "systematic";
    const wantTable = f.output !== "report";
    const wantReport = f.output !== "table";
    const fields = list(f.fields);
    const venues = list(f.venues);
    const sources = list(f.sources).length ? list(f.sources) : LISTS.sources.defaults;
    const steps = [];
    steps.push(
      "Scope. Restate the question, set inclusion and exclusion criteria, and list the search terms and their synonyms." +
        (f.planFirst ? " Then stop and wait for my OK on the scope before searching." : "")
    );
    steps.push(
      `Search. Cover ${join(sources)}, ${venues.length ? "the venues listed above" : "and the main venues for this field"}. Keep a search log: where you searched, the terms, and roughly how many results each search gave.`
    );
    steps.push("Follow citations. For the key papers, check both the papers they cite and the newer papers that cite them.");
    steps.push("Screen. For each candidate paper, keep it or drop it with a one-line reason.");
    if (wantTable) steps.push("Evidence table with columns: authors, year, venue, method, data, main finding, limitations, link or DOI.");
    if (wantReport) {
      steps.push("Synthesis. Organise by theme, not paper by paper. Compare the approaches, point out where findings disagree, and finish with research gaps and open questions.");
    }
    const topic = String(f.topic || "").trim();
    const lines = [`[Research mode] ${systematic ? "Systematic literature review" : "Quick literature scan"}`, ""];
    lines.push(topic ? `Question: ${topic}` : "Question: my message below this protocol.");
    const from = String(f.from || "").trim();
    const to = String(f.to || "").trim();
    if (from || to) lines.push(`Years: ${from || "earliest"} to ${to || "present"}`);
    if (fields.length) lines.push(`Fields: ${fields.join(", ")}`);
    if (venues.length) lines.push(`Venues to cover: ${venues.join(", ")}`);
    lines.push(
      `Coverage: ${systematic ? "every relevant source you can find; aim for complete coverage" : "the 15 to 20 most relevant sources"}`,
      "",
      "Use the Research tool if it's available. Follow this protocol:",
      ...steps.map((s, i) => `${i + 1}. ${s}`),
      "",
      "Rules: every citation needs a working link or DOI. Never invent a reference; if you can't verify one, mark it [unverified]. Say plainly where coverage is incomplete."
    );
    if (systematic) lines.push("Work through the stages without asking whether to continue between them.");
    return lines.join("\n");
  }

  return { BUILT_IN, LISTS, all, find, prefix, hasPrefix, researchPrompt };
})();
