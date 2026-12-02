// Font switcher for the documentation site: Normal, Times New Roman or Typewriter.
// The choice is remembered in this browser.
(() => {
  const FONTS = {
    normal: { label: "Aa", title: "Normal" },
    times: { label: "Aa", title: "Times New Roman" },
    typewriter: { label: "Aa", title: "Typewriter" },
  };
  let saved = "normal";
  try {
    saved = localStorage.getItem("threadline-font") || "normal";
  } catch (_) {}
  const apply = (f) => {
    document.documentElement.dataset.font = FONTS[f] ? f : "normal";
    document.querySelectorAll(".fontpick button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.font === f)));
  };
  apply(saved);
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".fontpick").forEach((box) => {
      for (const [id, f] of Object.entries(FONTS)) {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.font = id;
        b.className = `fp-${id}`;
        b.textContent = f.label;
        b.title = f.title;
        b.addEventListener("click", () => {
          try {
            localStorage.setItem("threadline-font", id);
          } catch (_) {}
          apply(id);
        });
        box.append(b);
      }
    });
    apply(document.documentElement.dataset.font);
  });
})();
