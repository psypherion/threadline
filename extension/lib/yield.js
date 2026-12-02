// Notices when one of Claude's own menus, pickers or dialogs is open (the +
// upload menu, the model picker, a confirmation dialog...) and marks the page
// with body.cf-yield, so Threadline's floating pieces step out of the way.
var CF = (globalThis.CF = globalThis.CF || {});

CF.yieldWatch = (() => {
  const SEL = '[role="menu"], [role="dialog"], [role="listbox"], [role="alertdialog"], [data-radix-popper-content-wrapper]';
  const ours = (el) => el.closest('[class^="cf-"], [class*=" cf-"]');

  function open() {
    for (const el of document.querySelectorAll(SEL)) {
      if (ours(el)) continue;
      if (el.matches("[data-radix-popper-content-wrapper]") && el.querySelector('[role="tooltip"]')) continue; // hover tooltips don't count
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden") return true;
    }
    return false;
  }

  let queued = false;
  function check() {
    queued = false;
    if (document.body) document.body.classList.toggle("cf-yield", open());
  }
  const soon = () => {
    if (queued) return;
    queued = true;
    setTimeout(check, 60);
  };
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state", "aria-expanded", "hidden", "style"] });
  setInterval(check, 1000);
  check();
  return { check, open };
})();
