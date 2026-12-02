// Pet mode: up to four cats on the page.
//
// Each cat plays only the animations its sprite pack has (lib/pets.js). Cats
// with walk, run or fly frames move; the rest stay where they are.
//
// Every cat has a mood that drifts at random (or is fixed from the popup):
//   lazy     rarely wanders, naps early, mostly rests
//   playful  chases the mouse cursor, wanders and runs a lot
//   curious  walks over to whatever Claude is writing and watches it
// Cats near each other chat in meows, with the length and wording set by mood,
// and a playful pair may start a chase. Click a cat for a fact about the chat
// or a joke that fits it.
(() => {
  const KEY = "cfPet";
  const DEFAULTS = { enabled: false, facts: true, chatFacts: true, jokes: true, cats: ["ginger50"], talk: true, mood: "random", source: "web", y: 8 };
  const MAX = 4;
  const MOODS = ["lazy", "playful", "curious"];
  const lines = CF.petlines;
  const reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const BOT = '.font-claude-response, [data-testid="assistant-message"], .font-claude-message';
  let s = { ...DEFAULTS };

  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

  // ---------- shared ----------
  const images = {};
  const sheet = (path) =>
    (images[path] =
      images[path] ||
      fetch(chrome.runtime.getURL(path))
        .then((r) => r.blob())
        .then((b) => createImageBitmap(b))
        .catch(() => null));

  const mouse = { x: -1, y: -1, t: 0 };
  let lastActivity = Date.now();
  window.addEventListener(
    "mousemove",
    (e) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.t = Date.now();
    },
    { passive: true, capture: true }
  );
  ["mousemove", "keydown", "scroll", "pointerdown"].forEach((ev) =>
    window.addEventListener(ev, () => (lastActivity = Date.now()), { passive: true, capture: true })
  );

  const streaming = () =>
    [...document.querySelectorAll("button[aria-label]")].some((b) => /stop (response|generating)/i.test(b.getAttribute("aria-label")));

  // Where Claude is writing right now (the reply being streamed), if visible.
  function writingSpot() {
    if (!streaming()) return null;
    const els = document.querySelectorAll(BOT);
    const el = els[els.length - 1];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > window.innerHeight) return null;
    return r;
  }

  // ---------- meows ----------
  const SYL = {
    happy: ["mrrp", "mew", "meow", "prrp", "mrr"],
    curious: ["mrow", "mew", "mrrr", "meow"],
    grumpy: ["MROW", "hss", "MEOW", "grr", "mrrgh"],
    sleepy: ["mew", "mrr", "prrr", "meow"],
    playful: ["mew", "MEOW", "mrrp", "nyah", "mrow"],
  };
  const END = { happy: ["!", "~", "!"], curious: ["?", "…?", "?"], grumpy: ["!", ".", "!!"], sleepy: ["…", "… zz", "…"], playful: ["!", "!!", "!"] };
  const ICON = { happy: "😺", curious: "🐱", grumpy: "😾", sleepy: "😴", playful: "😸" };
  const COUNT = { short: [1, 1], medium: [2, 3], long: [3, 5] };

  function meow(mood, len) {
    const [lo, hi] = COUNT[len] || COUNT.short;
    const n = lo + Math.floor(Math.random() * (hi - lo + 1));
    const words = Array.from({ length: n }, () => {
      let w = pick(SYL[mood]);
      if (Math.random() < 0.3) w = w.replace(/([aeiouAEIOU])/, (v) => v.repeat(2 + Math.floor(Math.random() * 3)));
      return w;
    });
    let t = words.join(" ");
    t = t[0].toUpperCase() + t.slice(1);
    return `${ICON[mood]} ${t}${pick(END[mood])}`;
  }

  // A conversation is a list of [speaker 0|1, mood, length].
  const SCRIPTS = {
    greet: [[0, "happy", "short"], [1, "happy", "short"], [0, "curious", "medium"], [1, "happy", "long"]],
    gossip: [[0, "curious", "long"], [1, "curious", "short"], [0, "happy", "long"], [1, "happy", "medium"], [0, "happy", "short"]],
    argue: [[0, "grumpy", "short"], [1, "grumpy", "medium"], [0, "grumpy", "long"], [1, "sleepy", "short"]],
    play: [[0, "playful", "medium"], [1, "curious", "short"], [0, "playful", "long"], [1, "playful", "short"]],
    sleepy: [[0, "sleepy", "medium"], [1, "sleepy", "short"], [0, "sleepy", "short"]],
    wake: [[0, "curious", "medium"], [1, "sleepy", "short"], [0, "happy", "medium"], [1, "grumpy", "short"]],
  };

  function chooseScript(a, b) {
    if (a.state === "sleep" || b.state === "sleep") return b.state === "sleep" ? "wake" : "sleepy";
    if (a.mood === "lazy" && b.mood === "lazy") return "sleepy";
    if (a.mood === "playful" && b.mood === "playful") return Math.random() < 0.7 ? "play" : "argue";
    if (Math.random() < 0.15) return "argue";
    return pick(["greet", "gossip", "greet"]);
  }

  // ---------- one cat ----------
  class Pet {
    constructor(id, x) {
      this.id = id;
      this.d = CF.pets[id];
      this.mood = s.mood === "random" ? pick(MOODS) : s.mood;
      this.moodUntil = Date.now() + rand(120000, 300000);
      this.dir = Math.random() < 0.5 ? 1 : -1;
      this.state = "idle";
      this.anim = this.d.idle[0];
      this.animStart = performance.now();
      this.until = 0;
      this.busy = false;
      this.target = null;
      this.drawn = "";
      this.el = document.createElement("div");
      this.el.className = "cf-pet";
      this.el.title = "Click to pet. Drag to move.";
      this.canvas = document.createElement("canvas");
      this.canvas.className = "cf-pet-canvas";
      this.el.append(this.canvas);
      this.ctx = this.canvas.getContext("2d");
      this.resize();
      this.y = (s.ys && s.ys[id]) || s.y;
      this.floor = this.y;
      this.bubble = null;
      this.side = null;
      this.bindPointer();
      const home = clamp(x, 0, window.innerWidth - this.w);
      if (this.moves) {
        // Walk in from the nearer edge of the window.
        this.x = home < window.innerWidth / 2 ? -this.w : window.innerWidth;
        this.el.style.left = `${this.x}px`;
        this.el.style.bottom = `${this.y}px`;
        document.body.append(this.el);
        this.go(home, null, "walk", "walk");
      } else {
        this.x = home;
        this.el.style.left = `${this.x}px`;
        this.el.style.bottom = `${this.y}px`;
        this.el.classList.add("cf-fading");
        document.body.append(this.el);
        requestAnimationFrame(() => requestAnimationFrame(() => this.el.classList.remove("cf-fading")));
        this.rest(Date.now(), rand(3000, 6000));
      }
    }

    get moves() {
      return !!this.d.walk && !reduced;
    }

    resize() {
      const d = this.d;
      this.w = Math.round(d.cell[0] * d.scale);
      this.h = Math.round((d.cell[1] - d.base) * d.scale);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.canvas.width = this.w * dpr;
      this.canvas.height = this.h * dpr;
      this.canvas.style.width = `${this.w}px`;
      this.canvas.style.height = `${this.h}px`;
      this.canvas.style.imageRendering = d.smooth ? "auto" : "pixelated";
      this.el.style.width = `${this.w}px`;
      this.el.style.height = `${this.h}px`;
    }

    center() {
      return { x: this.x + this.w / 2, y: window.innerHeight - this.y - this.h / 2 };
    }

    play(name, opts = {}) {
      if (!this.d.anims[name]) name = this.d.idle[0];
      if (this.anim !== name || opts.restart) this.animStart = performance.now();
      this.anim = name;
      this.onDone = opts.onDone || null;
    }

    rest(now, ms) {
      this.state = "idle";
      this.target = null;
      // A lazy cat sometimes naps on the spot, using its own sleep animation.
      if (this.mood === "lazy" && this.d.sleep && Math.random() < 0.35) this.play(this.d.sleep);
      else if (this.d.poses && Math.random() < 0.4) this.play(pick(this.d.poses));
      else this.play(pick(this.d.idle));
      const span = { lazy: [8000, 16000], playful: [2000, 5000], curious: [4000, 8000] }[this.mood];
      this.until = now + (ms || rand(span[0], span[1]));
    }

    go(x, y, kind, state) {
      this.target = { x: clamp(x, 0, window.innerWidth - this.w), y: this.d.flies && y != null ? clamp(y, 4, window.innerHeight - this.h - 4) : this.floor };
      this.dir = this.target.x > this.x ? 1 : -1;
      const run = kind === "run" && this.d.run;
      this.speed = (this.d.speed && this.d.speed[run ? "run" : "walk"]) || 40;
      if (kind === "run" && !this.d.run) this.speed *= 1.4;
      this.play(run ? this.d.run : this.d.walk);
      this.state = state || "walk";
    }

    decide(now) {
      if (this.busy) return;
      if (s.mood === "random" && now > this.moodUntil) {
        this.mood = pick(MOODS);
        this.moodUntil = now + rand(120000, 300000);
      }
      const away = now - lastActivity;
      if (away > (this.mood === "lazy" ? 60000 : 180000)) {
        this.state = "sleep";
        this.play(this.d.sleep || this.d.idle[0]);
        this.until = Infinity;
        return;
      }
      const spot = writingSpot();
      if (spot && this.moves && this.mood !== "lazy" && Math.random() < (this.mood === "curious" ? 0.9 : 0.4)) {
        const k = pets.indexOf(this);
        const tx = spot.left + spot.width * 0.7 - this.w / 2 + (k - (pets.length - 1) / 2) * (this.w * 0.9);
        const ty = window.innerHeight - spot.bottom + 8;
        return this.go(tx, ty, Math.abs(tx - this.x) > 380 ? "run" : "walk", "visit");
      }
      if (streaming()) {
        this.state = "watch";
        this.play(this.d.watch || this.d.idle[0]);
        this.until = now + 3000;
        return;
      }
      if (this.mood === "playful" && this.moves && now - mouse.t < 1500 && mouse.x >= 0) {
        this.chaseUntil = now + rand(7000, 14000);
        return this.go(mouse.x - this.w / 2, window.innerHeight - mouse.y - this.h / 2, "run", "chase");
      }
      const walkP = { lazy: 0.12, curious: 0.35, playful: 0.6 }[this.mood];
      if (this.moves && Math.random() < walkP) {
        const tx = rand(20, window.innerWidth - this.w - 20);
        const ty = this.d.flies ? rand(this.floor, Math.min(window.innerHeight * 0.6, this.floor + 260)) : null;
        const far = Math.abs(tx - this.x) > 420 || this.mood === "playful";
        return this.go(tx, ty, far ? "run" : "walk");
      }
      this.rest(now);
    }

    update(dt, now, t) {
      if (this.dragging) return this.draw(t);
      if (this.state === "chase") {
        // Keep re-aiming at the cursor until it stops moving or the cat tires.
        if (now - mouse.t > 2500 || now > this.chaseUntil) {
          this.rest(now, rand(3000, 6000));
        } else {
          const tx = mouse.x - this.w / 2;
          const close = Math.abs(tx - this.x) < 24;
          if (close) {
            this.target = null; // caught up: sit and look, until the cursor moves on
            if (this.anim !== this.d.idle[0]) this.play(this.d.idle[0]);
          } else {
            this.go(tx, window.innerHeight - mouse.y - this.h / 2, Math.abs(tx - this.x) > 200 ? "run" : "walk", "chase");
          }
        }
      }
      if (this.state === "chasePet" && this.prey) {
        if (now > this.chaseUntil || this.prey.gone) this.rest(now, 4000);
        else this.go(this.prey.x + (this.prey.x > this.x ? -this.w * 0.6 : this.prey.w * 0.6), this.prey.y, "run", "chasePet");
      }
      if (this.target && ["walk", "run", "visit", "chase", "chasePet", "flee", "approach"].includes(this.state)) {
        const dx = this.target.x - this.x;
        const dy = this.d.flies ? this.target.y - this.y : this.floor - this.y;
        const dist = Math.hypot(dx, dy);
        const stepLen = this.speed * dt;
        if (dist <= stepLen || dist < 1) {
          this.x = this.target.x;
          this.y = this.target.y;
          this.arrive(now);
        } else {
          this.x += (dx / dist) * stepLen;
          this.y += (dy / dist) * stepLen;
          if (Math.abs(dx) > 2) this.dir = dx > 0 ? 1 : -1;
        }
      } else if (this.state === "sleep") {
        if (now - lastActivity < 2000) this.decide(now);
      } else if (this.state === "watch" && this.until !== Infinity) {
        if (now > this.until) this.decide(now);
      } else if (!this.busy && this.state === "idle" && this.moves && now > (this.nudgeAt || 0) && this.crowded()) {
        this.nudgeAt = now + 4000;
        const o = this.crowded();
        const away = this.x + this.w / 2 < o.x + o.w / 2 ? -1 : 1;
        this.go(this.x + away * ((this.w + o.w) / 2) * 0.8, null, "walk", "walk");
      } else if (!this.busy && ["idle"].includes(this.state) && now > this.until) {
        this.decide(now);
      } else if (this.state === "atWriting") {
        if (!streaming()) this.rest(now, rand(2000, 4000));
      }
      this.el.style.left = `${Math.round(this.x)}px`;
      this.el.style.bottom = `${Math.round(this.y)}px`;
      this.placeBubble();
      this.draw(t);
    }

    // Another cat sitting mostly on top of this one, if any.
    crowded() {
      const me = this.center();
      for (const o of pets) {
        if (o === this || o.gone || o.dragging) continue;
        const c = o.center();
        if (Math.abs(c.x - me.x) < (this.w + o.w) / 2 * 0.45 && Math.abs(c.y - me.y) < (this.h + o.h) / 2 * 0.6) return o;
      }
      return null;
    }

    arrive(now) {
      const was = this.state;
      this.target = null;
      if (was === "visit") {
        // Sit by Claude's writing and watch it until the reply is finished.
        this.state = "atWriting";
        this.dir = Math.random() < 0.5 ? 1 : -1;
        this.play(this.d.watch || this.d.idle[0]);
        return;
      }
      if (was === "chase" || was === "chasePet") return; // keeps re-aiming in update()
      if (was === "flee") return this.rest(now, rand(2000, 4000));
      this.rest(now);
    }

    frameIndex(a, t) {
      const i = Math.max(0, Math.floor(((t - this.animStart) / 1000) * a.fps)); // a frame time can be a hair before the start
      return a.once ? Math.min(a.frames.length - 1, i) : i % a.frames.length;
    }

    async draw(t) {
      const d = this.d;
      const a = d.anims[this.anim] || d.anims[d.idle[0]];
      const fi = this.frameIndex(a, t);
      if (a.once && this.onDone && (t - this.animStart) / 1000 > a.frames.length / a.fps) {
        const f = this.onDone;
        this.onDone = null;
        f();
      }
      const flip = d.facing === "none" ? 1 : (d.facing === "right") === this.dir > 0 ? 1 : -1;
      this.canvas.style.transform = `scaleX(${flip})`;
      const key = `${this.anim}|${fi}`;
      if (key === this.drawn) return;
      this.drawn = key;
      const img = await sheet(a.file);
      if (!img || !this.ctx) return;
      const [col, row] = a.frames[fi];
      const [cw, ch] = d.cell;
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.imageSmoothingEnabled = !!d.smooth;
      this.ctx.drawImage(img, col * cw, row * ch, cw, ch - d.base, 0, 0, this.canvas.width, this.canvas.height);
    }

    // ---------- speech ----------
    say(text, opts = {}) {
      if (this.bubble) this.bubble.remove();
      const b = document.createElement("div");
      b.className = opts.meow ? "cf-bubble cf-meow" : "cf-bubble";
      const p = document.createElement("div");
      p.textContent = text;
      b.append(p);
      if (opts.link) {
        const a = document.createElement("a");
        a.href = opts.link.url;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = opts.link.label;
        b.append(a);
      }
      if (!opts.meow) {
        const close = document.createElement("button");
        close.className = "cf-bubble-x";
        close.textContent = "×";
        close.addEventListener("click", () => b.remove());
        b.append(close);
      }
      document.body.append(b);
      this.bubble = b;
      this.placeBubble();
      clearTimeout(this.bubbleTimer);
      this.bubbleTimer = setTimeout(() => b.remove(), opts.ms || 14000);
    }

    placeBubble() {
      const b = this.bubble;
      if (!b || !b.isConnected) return;
      const bw = b.offsetWidth || 200;
      const cx = this.x + this.w / 2;
      const left = this.side === "left" ? cx - bw + 14 : this.side === "right" ? cx - 14 : cx - bw / 2;
      b.style.left = `${clamp(left, 8, window.innerWidth - bw - 8)}px`;
      b.style.bottom = `${Math.round(this.y + this.h + 8)}px`;
    }

    hearts() {
      for (let i = 0; i < 4; i++) {
        const el = document.createElement("span");
        el.className = "cf-heart";
        el.textContent = "♥";
        el.style.left = `${this.x + this.w / 2 + rand(-18, 18)}px`;
        el.style.bottom = `${this.y + this.h - 8}px`;
        el.style.animationDelay = `${i * 120}ms`;
        document.body.append(el);
        setTimeout(() => el.remove(), 1700);
      }
    }

    async petIt() {
      lastActivity = Date.now();
      this.hearts();
      if (this.d.pet) {
        this.state = "pet";
        this.target = null;
        this.play(this.d.pet, { restart: true, onDone: () => this.rest(Date.now()) });
      } else if (this.d.poses) {
        const i = this.d.poses.indexOf(this.anim);
        this.play(this.d.poses[(i + 1) % this.d.poses.length]);
        this.state = "idle";
        this.until = Date.now() + 20000;
      } else if (this.state !== "idle") this.rest(Date.now());
      this.say(pick(lines.purrs), { meow: true, ms: 1500 });
      const l = await line();
      this.say(l.text, { link: l.link });
    }

    bindPointer() {
      let drag = null;
      this.el.addEventListener("pointerdown", (e) => {
        drag = { sx: e.clientX, sy: e.clientY, x0: this.x, y0: this.y, moved: false };
        if (this.el.setPointerCapture) this.el.setPointerCapture(e.pointerId);
      });
      this.el.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.sx;
        const dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) < 5) return;
        drag.moved = true;
        this.dragging = true;
        this.target = null;
        this.x = clamp(drag.x0 + dx, 0, window.innerWidth - this.w);
        this.y = clamp(drag.y0 - dy, 0, window.innerHeight - this.h);
        this.el.style.left = `${this.x}px`;
        this.el.style.bottom = `${this.y}px`;
      });
      this.el.addEventListener("pointerup", () => {
        if (!drag) return;
        const moved = drag.moved;
        drag = null;
        this.dragging = false;
        if (moved) {
          this.floor = this.y; // walkers keep to the new height
          s.ys = { ...(s.ys || {}), [this.id]: this.y };
          chrome.storage.local.set({ [KEY]: { ...s } });
          this.rest(Date.now(), 4000);
        } else this.petIt();
      });
    }

    remove() {
      this.gone = true;
      if (this.bubble) this.bubble.remove();
      this.el.classList.add("cf-fading");
      setTimeout(() => this.el.remove(), 400);
    }
  }

  // ---------- conversations between cats ----------
  let pets = [];
  let talking = false;
  let nextSocial = 0;
  let nextVisit = Date.now() + rand(15000, 30000);
  const cooldown = new Map();

  let convo = null; // { a, b, timers }

  function endConvo() {
    if (!convo) return;
    convo.timers.forEach(clearTimeout);
    const now = Date.now();
    for (const p of [convo.a, convo.b]) {
      p.busy = false;
      p.side = null;
      if (!p.gone && p.state !== "sleep") p.rest(now, rand(2500, 5000));
    }
    convo = null;
    talking = false;
  }

  function startConvo(a, b, name) {
    if (talking || !a || !b || a.gone || b.gone) return false;
    talking = true;
    const script = SCRIPTS[name || chooseScript(a, b)];
    const who = [a, b];
    convo = { a, b, timers: [] };
    const later = (fn, ms) => convo.timers.push(setTimeout(fn, ms));
    for (const p of who) {
      p.busy = true;
      p.target = null;
      if (p.state !== "sleep") {
        p.state = "talk";
        p.play(p.d.idle[0]);
      }
    }
    const [l, r] = a.center().x <= b.center().x ? [a, b] : [b, a];
    l.side = "left";
    r.side = "right";
    if (l.moves) l.dir = 1;
    if (r.moves) r.dir = -1;
    let delay = 300;
    script.forEach(([i, mood, len]) => {
      later(() => {
        const p = who[i];
        if (p.gone) return endConvo();
        p.say(meow(mood, len), { meow: true, ms: 1900 });
        if (mood === "grumpy" && p.d.pet && p.state !== "sleep") p.play(p.d.pet, { restart: true });
      }, delay);
      delay += 1100 + (len === "long" ? 900 : len === "medium" ? 500 : 0);
    });
    later(() => {
      const playful = script === SCRIPTS.play && a.moves && b.moves && !a.gone && !b.gone;
      cooldown.set(a.id + b.id, Date.now() + rand(25000, 60000));
      endConvo();
      // A playful chat can turn into a chase between two cats that can move.
      if (playful) {
        b.go(rand(20, window.innerWidth - b.w - 20), b.d.flies ? rand(b.floor, b.floor + 200) : null, "run", "flee");
        a.prey = b;
        a.chaseUntil = Date.now() + rand(4000, 7000);
        a.go(b.x, b.y, "run", "chasePet");
      }
    }, delay + 600);
    return true;
  }

  function social(now) {
    if (!s.talk || pets.length < 2 || talking || now < nextSocial) return;
    nextSocial = now + 700;
    for (let i = 0; i < pets.length; i++) {
      for (let j = i + 1; j < pets.length; j++) {
        const a = pets[i];
        const b = pets[j];
        if (a.busy || b.busy || a.dragging || b.dragging) continue;
        if (["chase", "chasePet", "flee", "visit", "atWriting", "pet"].includes(a.state) || ["chase", "chasePet", "flee", "visit", "atWriting", "pet"].includes(b.state)) continue;
        if ((cooldown.get(a.id + b.id) || 0) > now) continue;
        const ca = a.center();
        const cb = b.center();
        if (Math.hypot(ca.x - cb.x, ca.y - cb.y) < Math.max(a.w, b.w) + 50) {
          startConvo(a.x <= b.x ? a : b, a.x <= b.x ? b : a);
          return;
        }
      }
    }
    // Now and then a cat that can move goes to visit another one.
    if (now > nextVisit) {
      nextVisit = now + rand(25000, 70000);
      const movers = pets.filter((p) => p.moves && !p.busy && p.state !== "sleep" && (p.mood !== "lazy" || Math.random() < 0.3));
      const a = pick(movers.length ? movers : [null]);
      if (!a) return;
      const b = pick(pets.filter((p) => p !== a));
      const side = b.x > a.x ? -1 : 1;
      const gap = ((a.w + b.w) / 2) * 0.8;
      a.go(b.center().x + side * gap - a.w / 2, b.d.flies ? b.y : null, Math.abs(b.x - a.x) > 380 ? "run" : "walk", "approach");
    }
  }

  // ---------- facts and jokes ----------
  const STOP = new Set(
    ("the a an and or but if then than so to of in on at by for with from into onto about over under as is are was were be been being do does did " +
      "this that these those it its it's i you your yours we our they them their he she his her me my mine can could would should will shall may might must " +
      "not no yes just also very really more most some any each every other such only own same too here there when where which what who whom why how " +
      "all both few many much one two three first new make made use used using want need get got like let please thanks thank okay ok hi hello sure " +
      "claude chat file files code thing things way give gave take put see look know think help add added now still even well good great nice best " +
      "into out up down off again further once ever never always often sometimes something anything everything nothing message reply answer question")
      .split(" ")
  );

  function keywords(text, n = 5) {
    const counts = new Map();
    for (const raw of String(text).match(/[A-Za-z][A-Za-z0-9+#-]{2,}/g) || []) {
      const w = raw.toLowerCase();
      if (STOP.has(w) || w.length > 30) continue;
      const bonus = /^[A-Z0-9]{2,}s?$/.test(raw) ? 2 : /^[A-Z]/.test(raw) ? 1.3 : 1;
      counts.set(w, (counts.get(w) || 0) + bonus);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
  }

  function context() {
    let title = document.title.replace(/\s*[-–|]\s*Claude\s*$/i, "").replace(/^Fork of\s+/i, "").replace(/\s*\((fork|importing)\)\s*$/i, "").trim();
    if (!title || /^(claude|new chat|untitled)/i.test(title) || !/^\/chat\//.test(location.pathname)) title = null;
    // The whole chat counts, with the last few messages counted twice.
    let recent = "";
    if (CF.nav) {
      const list = CF.nav.messages();
      const text = (m) => (m.el.innerText || m.el.textContent || "").slice(0, 2000);
      recent = list.slice(-30).map(text).join(" ") + " " + list.slice(-4).map(text).join(" ");
    }
    const kw = keywords(`${title || ""} ${title || ""} ${recent}`);
    return title || kw.length ? { title, keywords: kw } : null;
  }

  function subjects(info) {
    const words = new Set([...(info ? info.keywords : []), ...String((info && info.title) || "").toLowerCase().split(/\W+/)]);
    return Object.entries(lines.topics)
      .filter(([, list]) => list.some((w) => words.has(w)))
      .map(([tag]) => tag);
  }

  let lastFactAt = 0;
  let turn = 0;
  let webTurn = 0;

  // A fact worked out from this chat itself (no network).
  function chatFact() {
    if (!CF.chatfacts || !CF.nav) return null;
    const f = CF.chatfacts.pick(CF.nav.messages(), {
      stop: STOP,
      stats: CF.counter && CF.counter.last,
      context: CF.counter && CF.counter.context ? CF.counter.context() : 200000,
    });
    return f ? { text: f } : null;
  }

  // A fact from the web about what this chat is about. Turns alternate between
  // the chat's title and its main keywords, so you hear about different topics.
  async function webFact(info) {
    if (!info || Date.now() - lastFactAt < 2500) return null;
    lastFactAt = Date.now();
    const kws = info.keywords.slice(0, 3);
    const focus = webTurn++ % 2 === 1 || !info.title ? kws[(webTurn >> 1) % Math.max(1, kws.length)] : null;
    const f = await new Promise((res) => {
      try {
        chrome.runtime.sendMessage({ type: "cf-fact", title: info.title, keywords: info.keywords, focus }, (r) => res(chrome.runtime.lastError ? null : r));
      } catch (_) {
        res(null);
      }
    });
    if (!f || !f.text) return null;
    const lead = focus ? `On “${focus}” from this chat: ` : "";
    return { text: lead + f.text, link: f.url ? { url: f.url, label: `Source: ${f.source}${f.title ? `, ${f.title}` : ""}` } : null };
  }

  function joke(info) {
    const tags = subjects(info);
    const fit = lines.jokes.filter((j) => j.tags.some((t) => tags.includes(t)));
    return { text: pick(fit.length ? fit : lines.jokes).t };
  }

  async function line() {
    const info = context();
    const kinds = [];
    if (s.chatFacts) kinds.push("chat");
    if (s.facts) kinds.push("web");
    if (s.jokes) kinds.push("joke");
    if (!kinds.length) return { text: pick(lines.purrs) };
    // Take the next kind in turn; if it has nothing to say, try the others.
    const start = turn++;
    for (let i = 0; i < kinds.length; i++) {
      const k = kinds[(start + i) % kinds.length];
      const out = k === "chat" ? chatFact() : k === "web" ? await webFact(info) : joke(info);
      if (out) return out;
    }
    return s.facts ? { text: "Fun fact: " + pick(lines.facts) } : { text: pick(lines.purrs) };
  }

  // ---------- loop and settings ----------
  let raf = 0;
  let lastT = 0;
  function tick(t) {
    const dt = Math.min(0.05, (t - (lastT || t)) / 1000);
    lastT = t;
    const now = Date.now();
    for (const p of pets) p.update(dt, now, t);
    social(now);
    raf = requestAnimationFrame(tick);
  }

  function normalise(v) {
    const n = { ...DEFAULTS, ...(v || {}) };
    if (!Array.isArray(v && v.cats) && v && v.cat) n.cats = [v.cat]; // settings from older versions
    n.cats = [...new Set(n.cats.filter((id) => CF.pets[id]))].slice(0, MAX);
    if (!n.cats.length) n.cats = ["ginger50"];
    if (!["random", ...MOODS].includes(n.mood)) n.mood = "random";
    return n;
  }

  // A free spot along the bottom, as far as possible from the cats already there.
  function freeX(w) {
    let best = 60;
    let bestGap = -1;
    for (let i = 0; i < 24; i++) {
      const x = rand(20, Math.max(40, window.innerWidth - w - 20));
      const gap = pets.length ? Math.min(...pets.map((p) => Math.abs(p.x + p.w / 2 - (x + w / 2)))) : 1e9;
      if (gap > bestGap) {
        bestGap = gap;
        best = x;
      }
    }
    return best;
  }

  function apply(v) {
    const before = s;
    s = normalise(v);
    const want = s.enabled ? s.cats : [];
    // Cats that were switched off leave; the others stay exactly where they are.
    for (const p of pets) {
      if (!want.includes(p.id)) {
        if (convo && (convo.a === p || convo.b === p)) endConvo();
        p.remove();
      }
    }
    pets = pets.filter((p) => want.includes(p.id));
    for (const id of want) {
      if (!pets.some((p) => p.id === id)) {
        const d = CF.pets[id];
        pets.push(new Pet(id, freeX(Math.round(d.cell[0] * d.scale))));
      }
    }
    if (s.mood !== before.mood) pets.forEach((p) => (p.mood = s.mood === "random" ? pick(MOODS) : s.mood));
    if (!s.talk && convo) endConvo();
    if (pets.length && !raf) {
      lastT = 0;
      raf = requestAnimationFrame(tick);
    } else if (!pets.length && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }
  chrome.storage.local.get(KEY, (o) => apply(o && o[KEY]));
  if (chrome.storage.onChanged) chrome.storage.onChanged.addListener((ch) => ch[KEY] && apply(ch[KEY].newValue));

  CF.pet = {
    pets: () => pets,
    petIt: (i = 0) => pets[i] && pets[i].petIt(),
    startConvo: (i, j, name) => startConvo(pets[i], pets[j], name),
    meow,
    context,
    keywords,
    subjects,
    line,
    talking: () => talking,
    state: (i = 0) => (pets[i] ? { x: pets[i].x, y: pets[i].y, state: pets[i].state, anim: pets[i].anim, cat: pets[i].id, mood: pets[i].mood } : null),
  };
})();
