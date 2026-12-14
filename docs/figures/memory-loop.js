/**
 * Memory loop: the vault as a pile of daily notes on a plinth, with today's
 * note held above the pile and a dashed drop to where it lands. The pointer
 * picks a day. A past note slides out of the pile to be read, its neighbours
 * shifting a little, staggered from it: a session starts by reading what
 * earlier sessions wrote. Today's note drops into its slot: the session ends
 * by writing it. The slider is how far a note slides out.
 *
 * The pattern: discrete items (tweens, a stagger by distance) picked from
 * static bands between the notes' resting front corners, so a note sliding
 * out from under the pointer cannot change the choice.
 *
 * A page can also drive it from outside, for a scroll story: scene() puts
 * every part where it is told, at once (see the end of mount).
 */
const {
  Cam, extremes, facing, fit, prism, proj, rings, seg,
  tdone, tset, tval, tween, disposer, mk, pointer, put, reflect, register, solid,
} = HL;

const W = 96, D = 70, T = 4, R = 6, B = 1.3;          // a note: footprint, thickness, corner, crease inset
const PAST = 5, TODAY = PAST;                          // five past notes, then today's
const GAPS = [2, 2.6, 3.3, 4.2, 5.4, 6.4];             // the gap under each note grows up the pile
const JIT = [[0, 0], [1.8, -1.2], [-1.4, 1.5], [2.4, 0.4], [-0.9, -1.8], [1.2, 1.4]]; // the pile is not squared
const FLOAT = 15, PL = 10, PH = 7, STEP = 45;          // today's height over its slot; plinth margin and height; stagger ms
const LINES = [[10, 9, 12], [19, 9, 22], [28, 9, 36]]; // written lines: inset from the near edge, then the two ends
const TODAY_LINES = [[10, 9, 14], [19, 9, 44]];        // today's note is half written
const BLANK = D - 9;                                   // a line's far inset when nothing of it is written yet

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let out = value;

  // Where each note sits at rest: z is its base; today's rests FLOAT above its slot.
  const notes = [];
  let z = PH;
  for (let i = 0; i <= PAST; i++) {
    z += GAPS[i];
    notes.push({ dx: JIT[i][0], dy: JIT[i][1], z, s: tween(0), d: i === TODAY ? tween(FLOAT) : null, last: "" });
    z += T;
  }
  const restTop = (i) => notes[i].z + (notes[i].d ? FLOAT : 0) + T;

  // The camera is fitted to the most extreme pose: a note fully out, today's note in the air.
  const C = Cam(45, 0.5, 1.6);
  const far = notes[TODAY];
  fit(C, [[-PL, -PL, 0], [W + PL, D + PL, 0], [-PL, D + PL, 0], [W + 54, 0, notes[2].z], [W + 54, D, notes[2].z],
    [far.dx, far.dy, restTop(TODAY)], [far.dx + W, far.dy, restTop(TODAY)]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [pRing, pInner] = rings(-PL, -PL, W + PL, D + PL, 9, 1.8);
  reflect(svg, g, P, front, pRing, 0, 14);
  put(solid(g), prism(P, front, pRing, pInner, 0, PH));

  // Back to front is bottom to top: each note covers the ones under it. The drop guide sits behind today's note.
  notes.forEach((n, i) => {
    if (n.d) n.guide = mk("path", { class: "nf dash" }, g);
    n.el = solid(g);
    n.ln = mk("path", { class: "nf lo" }, n.el.g);
    n.lines = i === TODAY ? TODAY_LINES : LINES.map(([u, a, b], k) => [u, a, b + ((i * 7 + k * 5) % 11)]);
  });
  notes[TODAY].el.sil.classList.add("hi");

  function draw(i, now) {
    const n = notes[i], s = tval(n.s, now), lift = n.d ? tval(n.d, now) : 0, key = `${s.toFixed(2)}|${lift.toFixed(2)}`;
    if (key === n.last) return;
    n.last = key;
    const x0 = n.dx + s, y0 = n.dy, x1 = x0 + W, y1 = y0 + D, z0 = n.z + lift, z1 = z0 + T;
    const [ring, inner] = rings(x0, y0, x1, y1, R, B);
    put(n.el, prism(P, front, ring, inner, z0, z1));
    n.ln.setAttribute("d", n.lines.map(([u, a, b]) => seg(P(x1 - u, y0 + a, z1), P(x1 - u, y1 - b, z1))).join(""));
    if (n.guide) {
      const drops = lift < 0.6 ? "" : extremes(P, ring).slice(0, 2).map((q) => seg(P(q.u, q.v, n.z), P(q.u, q.v, z0))).join("");
      n.guide.setAttribute("d", drops);
    }
  }

  const loop = register(stage, (_dt, now) => {
    let moving = false;
    notes.forEach((n, i) => {
      draw(i, now);
      if (!tdone(n.s, now) || (n.d && !tdone(n.d, now))) moving = true;
    });
    return moving;
  });
  bag.add(loop.unregister);

  // Hit bands from the resting front corners: note i owns the strip between its corner and the next note's.
  const corner = notes.map((n, i) => P(n.dx + W, n.dy + D, restTop(i)));
  const left = P(-PL, D + PL, 0)[0] - 4, right = P(W + PL, -PL, 0)[0] + 4;
  const topY = P(far.dx, far.dy, restTop(TODAY))[1] - 6, botY = P(W + PL, D + PL, 0)[1] + 4;
  function hit([x, y]) {
    if (x < left || x > right || y < topY || y > botY) return -1;
    for (let i = 0; i < TODAY; i++) if (y > corner[i + 1][1]) return i;
    return TODAY;
  }

  let act = -1;
  /** How far note i slides when note a is picked: all the way for a, a little for its neighbours, nothing further out. */
  const pull = (i, a) => (a < 0 || a === TODAY || i === TODAY ? 0 : out * [1, 0.26, 0.09][Math.abs(i - a)] || 0);

  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act;
    act = a;
    notes.forEach((n, i) => {
      const delay = Math.abs(i - from) * STEP;
      tset(n.s, pull(i, a), now, delay);
      if (n.d) tset(n.d, a === TODAY ? 0 : FLOAT, now, delay);
      n.el.sil.classList.toggle("hi", a < 0 ? i === TODAY : i === a);
    });
    read.textContent = a < 0 ? "rest" : a === TODAY ? "today" : `day −${TODAY - a}`;
    loop.wake();
  }

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  // scene({ a, k, w, d }): past note a slides out k of the way (its neighbours a little, as a pick
  // does), today's note is written to w (0 blank, 1 three full lines) and lowered d of the way into
  // its slot. Everything lands at once, so a scroll can scrub it; the pointer is the page's to turn off.
  const land = (tw, v) => { tw.from = tw.to = v; tw.t0 = -1e9; };
  const written = (w) => LINES.map(([u, a, b], k) => [u, a, BLANK + (b - BLANK) * Math.min(1, Math.max(0, w * 3 - k))])
    .filter(([, a, b]) => D - a - b > 0.5);

  return {
    scene: ({ a = -1, k = 0, w = 1, d = 0 } = {}) => {
      notes.forEach((n, i) => {
        land(n.s, a < 0 || i === TODAY ? 0 : out * ([1, 0.26, 0.09][Math.abs(i - a)] || 0) * k);
        if (n.d) land(n.d, FLOAT * (1 - d));
        n.el.sil.classList.toggle("hi", a >= 0 && k > 0.5 ? i === a : i === TODAY);
        n.last = "";
      });
      notes[TODAY].lines = written(w);
      loop.wake();
    },
    set: (v) => {
      out = v;
      const now = performance.now();
      notes.forEach((n, i) => tset(n.s, pull(i, act), now, 0));
      loop.wake();
    },
    destroy: bag.dispose,
  };
}

hairline({
  name: "memory-loop",
  means: "A pile of daily notes: a session reads back any day, and today's note waits above the pile to be written in.",
  rules: [1, 2, 5, 6],
  range: [24, 38, 52],
  tour: [[181, 113], [200, 213], [200, 242], null],
  mount,
});
