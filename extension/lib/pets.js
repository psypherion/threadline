// Every pet and the animations its sprite pack really has. A pet only moves
// if it has a walk, run or fly animation; the others stay where they are.
//
// Animation: { file, row, col (first column, default 0), n (frames), fps, once }
//   or { file, frames: [[col,row], ...], fps, once } for animations spread over rows.
// Pet: cell = frame size in the sheet, base = empty pixels under the cat in each
//   frame, scale = how big it's drawn, facing = which way the art faces.
//   idle = animations it cycles through while resting; walk/run = movement;
//   watch = while Claude is writing; sleep = when you're away; pet = played
//   once when petted; poses = still images (petting switches pose);
//   flies = can move up and down as well as sideways.
var CF = (globalThis.CF = globalThis.CF || {});

CF.pets = (() => {
  const rows = (file, list, fps, once) => ({ file, frames: list.flatMap(([r, n]) => Array.from({ length: n }, (_, c) => [c, r])), fps, once });
  const C50 = "pet/cat50.png";

  const P = {
    ginger50: {
      label: "Ginger (walks, naps, scratches)", group: "Walks around", credit: "Cat 50 Animations",
      cell: [32, 32], base: 0, scale: 3, facing: "right",
      anims: {
        sit: { file: C50, row: 0, n: 8, fps: 6 },
        sit2: { file: C50, row: 1, n: 8, fps: 6 },
        stand: { file: C50, row: 2, n: 8, fps: 6 },
        stand2: { file: C50, row: 3, n: 8, fps: 6 },
        walk: { file: C50, row: 4, n: 8, fps: 10 },
        run: { file: C50, row: 8, n: 3, fps: 12 },
        rest: { file: C50, row: 10, n: 8, fps: 5 },
        dream: { file: C50, row: 11, n: 8, fps: 4 },
        stretch: rows(C50, [[21, 4], [22, 4]], 6),
        look: rows(C50, [[25, 4], [26, 4], [27, 4]], 6),
        eat: rows(C50, [[31, 4], [32, 4]], 6),
        paws: { file: C50, row: 46, n: 8, fps: 10, once: true },
        scratch: { file: C50, row: 48, n: 8, fps: 8 },
      },
      idle: ["sit", "sit2", "stand", "stand2", "look", "stretch", "scratch", "eat", "rest"],
      walk: "walk", run: "run", speed: { walk: 26, run: 80 },
      watch: "look", sleep: "dream", pet: "paws",
    },
    orange: {
      label: "Orange cat (walks and runs)", group: "Walks around", credit: "FREE Cat 2D Pixel Art",
      // Frames are 80 px wide; speeds are matched to the stride so the paws don't slide.
      cell: [80, 64], base: 16, scale: 2, facing: "left",
      anims: {
        idle: { file: "pet/orange-idle.png", row: 0, n: 8, fps: 7 },
        walk: { file: "pet/orange-walk.png", row: 0, n: 12, fps: 10 },
        run: { file: "pet/orange-run.png", row: 0, n: 8, fps: 12 },
        jump: { file: "pet/orange-jump.png", row: 0, n: 3, fps: 6, once: true },
      },
      idle: ["idle"], walk: "walk", run: "run", speed: { walk: 30, run: 95 },
      watch: "idle", sleep: "idle", pet: "jump",
    },
    witch: {
      label: "Witch cat (flies)", group: "Walks around", credit: "Cat Pack Halloween",
      cell: [48, 64], base: 0, scale: 1.5, facing: "left",
      anims: { fly: { file: "pet/witch.png", row: 0, n: 6, fps: 8 } },
      idle: ["fly"], walk: "fly", flies: true, speed: { walk: 70, run: 140 },
      watch: "fly", sleep: "fly",
    },
    mochi: {
      label: "Mochi (sits, hides in its box)", group: "Stays put", credit: "Cat Mega Pack",
      cell: [32, 32], base: 0, scale: 2, facing: "none",
      anims: {
        idle: { file: "pet/mochi-idle.png", row: 0, n: 10, fps: 8 },
        box: { file: "pet/mochi-box.png", row: 0, n: 4, fps: 4 },
      },
      idle: ["idle"], watch: "box", sleep: "box",
    },
    pochi: {
      label: "Pochi (eats, sleeps)", group: "Stays put", credit: "Cat Mega Pack",
      cell: [64, 60], base: 0, scale: 1, facing: "none",
      anims: {
        eat: { file: "pet/pochi.png", row: 0, n: 4, fps: 4 },
        startled: { file: "pet/pochi.png", row: 1, n: 2, fps: 3 },
        sleep: { file: "pet/pochi.png", row: 2, n: 4, fps: 3 },
        startledOnce: { file: "pet/pochi.png", row: 1, n: 2, fps: 3, once: true },
      },
      idle: ["eat"], watch: "startled", sleep: "sleep", pet: "startledOnce",
    },
    tabby: {
      label: "Tabby (jumps when petted)", group: "Stays put", credit: "Mega Pack Free",
      cell: [32, 32], base: 0, scale: 2, facing: "none",
      anims: {
        sit: { file: "pet/tabby-jump.png", row: 0, n: 1, fps: 1 },
        jump: { file: "pet/tabby-jump.png", row: 0, n: 13, fps: 12, once: true },
      },
      idle: ["sit"], watch: "sit", sleep: "sit", pet: "jump",
    },
    vampire: {
      label: "Vampire cat (grumpy when petted)", group: "Stays put", credit: "Cat Pack Halloween",
      cell: [32, 32], base: 0, scale: 2, facing: "none",
      anims: {
        calm: { file: "pet/vampire.png", row: 0, n: 4, fps: 4 },
        angry: { file: "pet/vampire.png", row: 0, col: 4, n: 5, fps: 6, once: true },
      },
      idle: ["calm"], watch: "calm", sleep: "calm", pet: "angry",
    },
    spooky: {
      label: "Spooky box cat", group: "Stays put", credit: "Cat Pack Halloween",
      cell: [32, 32], base: 0, scale: 2, facing: "none",
      anims: { box: { file: "pet/spooky-box.png", row: 0, n: 12, fps: 8 } },
      idle: ["box"], watch: "box", sleep: "box",
    },
  };

  for (const c of ["cream", "brown", "orange", "black", "white"]) {
    P[`nap-${c}`] = {
      label: `Napping cat, ${c}`, group: "Always napping", credit: "Cat Mega Pack (Sleeping Cat)",
      cell: [64, 64], base: 14, scale: 2, facing: "none",
      anims: { sleep: { file: `pet/nap-${c}.png`, row: 0, n: 6, fps: 3 } },
      idle: ["sleep"], watch: "sleep", sleep: "sleep",
    };
  }
  for (const c of ["black", "grey", "white", "outlines"]) {
    const anims = {};
    for (let i = 0; i < 8; i++) anims[`pose${i}`] = { file: `pet/kitten-${c}.png`, row: 0, col: i, n: 1, fps: 1 };
    P[`kitten-${c}`] = {
      label: `Sleepy kitten, ${c === "outlines" ? "outline" : c} (8 poses)`, group: "Always napping", credit: "Kitten illustrations",
      cell: [192, 128], base: 0, scale: 0.5, facing: "none", smooth: true,
      anims, poses: Object.keys(anims), idle: Object.keys(anims),
    };
  }

  // Expand row/col shorthand into frame lists once.
  for (const p of Object.values(P)) {
    for (const a of Object.values(p.anims)) {
      if (!a.frames) a.frames = Array.from({ length: a.n }, (_, i) => [(a.col || 0) + i, a.row || 0]);
    }
  }
  return P;
})();
