// Injected into the tab you're on when Claude finishes a long task (only if you
// switched this on and allowed it). One or two of your cats come in, say the
// task is done, and leave again. Everything lives in a closed shadow root, so
// the page's own styles and scripts can't touch it, and the sprites arrive as
// data, so the page's security rules don't block them.
(() => {
  if (window.__threadlineVisit) return;

  const css = `
    .cat { position: fixed; bottom: 14px; cursor: pointer; transition: opacity .4s; filter: drop-shadow(0 3px 3px rgba(0,0,0,.35)); }
    .cat canvas { display: block; }
    .hidden { opacity: 0; }
    .bubble {
      position: fixed; max-width: 300px; padding: 11px 14px 12px; border-radius: 14px;
      background: rgba(24, 19, 32, .86); color: #f3ecfb; border: 1px solid rgba(196, 155, 240, .5);
      -webkit-backdrop-filter: blur(16px) saturate(160%); backdrop-filter: blur(16px) saturate(160%);
      box-shadow: 0 10px 28px rgba(0,0,0,.4); font: 13.5px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif;
      display: flex; flex-direction: column; gap: 6px; transition: opacity .3s;
    }
    .bubble b { font-size: 14.5px; }
    .bubble .sub { color: #cfc6dc; font-size: 12.5px; }
    .bubble .row { display: flex; gap: 8px; margin-top: 4px; }
    .bubble button { border: 0; border-radius: 9px; padding: 7px 12px; font: 600 12.5px system-ui, sans-serif; cursor: pointer; }
    .open { background: linear-gradient(135deg, #d4acf3, #a77ee8); color: #120e17; }
    .later { background: rgba(255,255,255,.1); color: #f3ecfb; }
    .meow { padding: 6px 11px; border-radius: 12px; white-space: nowrap; font-size: 12.5px; }
    .heart { position: fixed; color: #f08bb0; font-size: 16px; pointer-events: none; animation: up 1.4s ease-out forwards; }
    .light .bubble { background: rgba(252, 250, 255, .94); color: #241d2e; border-color: rgba(139, 95, 208, .45); box-shadow: 0 10px 28px rgba(70, 45, 110, .2); }
    .light .bubble .sub { color: #5f5570; }
    .light .later { background: rgba(70, 45, 110, .08); color: #241d2e; }
    @keyframes up { from { transform: translateY(0); opacity: 1; } to { transform: translateY(-44px); opacity: 0; } }
  `;

  const b64ToBitmap = async (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return createImageBitmap(new Blob([bytes], { type: "image/png" }));
  };
  const fmt = (s) => (s >= 90 ? `${Math.round(s / 60)} minutes` : `${s} seconds`);

  window.__threadlineVisit = async (p) => {
    const old = document.getElementById("threadline-visit");
    if (old) old.remove();
    const host = document.createElement("div");
    host.id = "threadline-visit";
    host.style.cssText = "position:fixed;left:0;bottom:0;width:0;height:0;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = css;
    root.append(style);
    // Light or dark, as chosen in the popup; "auto" follows the page it visits.
    let theme = p.theme;
    if (theme !== "light" && theme !== "dark") {
      const bg = [document.body, document.documentElement].map((e) => e && getComputedStyle(e).backgroundColor).find((c) => c && !/rgba\([^)]*,\s*0\)|transparent/.test(c));
      const m = bg && bg.match(/(\d+),\s*(\d+),\s*(\d+)/);
      theme = m ? ((0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 < 0.5 ? "dark" : "light") : typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    }
    const wrap = document.createElement("div");
    if (theme === "light") wrap.className = "light";
    root.append(wrap);
    document.documentElement.append(host);

    const bitmaps = {};
    for (const v of p.visitors) for (const [file, b64] of Object.entries(v.files)) if (!bitmaps[file]) bitmaps[file] = await b64ToBitmap(b64).catch(() => null);

    const W = window.innerWidth;
    let nextRight = W - 36; // cats line up from the right edge, side by side
    const actors = p.visitors.map((v, i) => {
      const w = Math.round(v.cell[0] * v.scale);
      const h = Math.round((v.cell[1] - v.base) * v.scale);
      const el = document.createElement("div");
      el.className = "cat";
      const c = document.createElement("canvas");
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = w * dpr;
      c.height = h * dpr;
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      c.style.imageRendering = v.smooth ? "auto" : "pixelated";
      el.append(c);
      wrap.append(el);
      const home = nextRight - w;
      nextRight = home - 12;
      const a = { v, el, c, ctx: c.getContext("2d"), w, h, home, dir: -1, anim: v.idle, start: performance.now(), drawn: "" };
      if (v.walk) {
        a.x = W + 10 + i * 40; // walk (or fly) in from the right edge
        a.anim = v.walk;
        a.target = home;
      } else {
        a.x = home; // cats without walking frames simply appear
        el.classList.add("hidden");
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("hidden")));
      }
      el.addEventListener("click", () => {
        if (v.pet) {
          a.anim = v.pet;
          a.start = performance.now();
          a.after = v.idle;
        }
        const hEl = document.createElement("span");
        hEl.className = "heart";
        hEl.textContent = "♥";
        hEl.style.left = `${a.x + a.w / 2}px`;
        hEl.style.bottom = `${14 + a.h}px`;
        wrap.append(hEl);
        setTimeout(() => hEl.remove(), 1500);
      });
      return a;
    });

    function bubble(a, node, cls) {
      const b = document.createElement("div");
      b.className = `bubble ${cls || ""}`;
      b.append(node);
      wrap.append(b);
      const place = () => {
        const bw = b.offsetWidth || 260;
        b.style.left = `${Math.max(8, Math.min(W - bw - 8, a.x + a.w / 2 - bw + 30))}px`;
        b.style.bottom = `${14 + a.h + 10}px`;
      };
      place();
      a.place = place;
      return b;
    }

    let leaving = false;
    let main = null;
    function leave() {
      if (leaving) return;
      leaving = true;
      if (main) main.style.opacity = "0";
      for (const a of actors) {
        if (a.v.walk) {
          a.target = W + 20;
          a.anim = a.v.walk;
          a.dir = 1;
        } else a.el.classList.add("hidden");
      }
      setTimeout(() => host.remove(), 6000);
    }

    function greet() {
      const frag = document.createDocumentFragment();
      const t = document.createElement("b");
      t.textContent = "Master, your task is done! ✨";
      const sub = document.createElement("div");
      sub.className = "sub";
      sub.textContent = `"${p.title}" finished after ${fmt(p.seconds)}.`;
      const row = document.createElement("div");
      row.className = "row";
      const open = document.createElement("button");
      open.className = "open";
      open.textContent = "Open chat";
      open.addEventListener("click", () => {
        try {
          chrome.runtime.sendMessage({ type: "cf-focus-tab", tabId: p.tabId });
        } catch (_) {}
        leave();
      });
      const later = document.createElement("button");
      later.className = "later";
      later.textContent = "Thanks, later";
      later.addEventListener("click", leave);
      row.append(open, later);
      frag.append(t, sub, row);
      main = bubble(actors[0], frag);
      if (actors[1]) {
        setTimeout(() => {
          const m = document.createElement("div");
          m.textContent = "😸 Mrrp mrrp!";
          const mb = bubble(actors[1], m, "meow");
          setTimeout(() => mb.remove(), 2600);
        }, 900);
      }
      setTimeout(leave, 18000);
    }

    let lastT = 0;
    let greeted = false;
    function frame(t) {
      const dt = Math.min(0.05, (t - (lastT || t)) / 1000);
      lastT = t;
      let allHome = true;
      let allGone = leaving;
      for (const a of actors) {
        if (a.target != null) {
          const d = a.target - a.x;
          const step = a.v.speed * dt * (leaving ? 1.3 : 1);
          if (Math.abs(d) <= step) {
            a.x = a.target;
            a.target = null;
            if (!leaving) a.anim = a.v.idle;
          } else {
            a.x += Math.sign(d) * step;
            a.dir = Math.sign(d);
            allHome = false;
          }
        }
        if (leaving && a.v.walk && a.x < W) allGone = false;
        a.el.style.left = `${Math.round(a.x)}px`;
        const spec = a.v.anims[a.anim] || a.v.anims[a.v.idle];
        let fi = Math.max(0, Math.floor(((t - a.start) / 1000) * spec.fps)); // a frame time can be a hair before the start
        if (spec.once) {
          if (fi >= spec.frames.length && a.after) {
            a.anim = a.after;
            a.after = null;
            a.start = t;
          }
          fi = Math.min(spec.frames.length - 1, fi);
        } else fi %= spec.frames.length;
        const flip = a.v.facing === "none" ? 1 : (a.v.facing === "right") === a.dir > 0 ? 1 : -1;
        a.c.style.transform = `scaleX(${flip})`;
        const key = `${a.anim}|${fi}`;
        const img = bitmaps[spec.file];
        if (img && key !== a.drawn) {
          a.drawn = key;
          const [col, row] = spec.frames[fi];
          const [cw, ch] = a.v.cell;
          a.ctx.clearRect(0, 0, a.c.width, a.c.height);
          a.ctx.imageSmoothingEnabled = !!a.v.smooth;
          a.ctx.drawImage(img, col * cw, row * ch, cw, ch - a.v.base, 0, 0, a.c.width, a.c.height);
        }
        if (a.place) a.place();
      }
      if (!greeted && allHome) {
        greeted = true;
        greet();
      }
      if (leaving && allGone && actors.every((a) => !a.v.walk)) return;
      if (host.isConnected) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return true;
  };
})();
