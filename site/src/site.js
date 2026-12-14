// The site's own script. No network, no third parties.
// The hero's entrance is CSS (site.css), so it runs on the compositor from the first paint. GSAP comes
// with the first scroll and plays the scroll story: the hero as a pinned scene, the night, the two
// scenes of the morning (every chat from zero, and the loop), the walkthrough growing and the titles
// fading out before they reach the nav. Reveals use an IntersectionObserver. Moving between
// views uses a View Transition. Without GSAP, or with reduced motion, the same page stands still.
(() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const hero = document.querySelector(".hero");

  const script = (src) => new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = fail;
    document.head.append(s);
  });

  // The scroll story is for readers who welcome motion: .motion gives the hero its track to play in
  if (!reduced) document.documentElement.classList.add("motion");

  const scroll = () => {
    const g = window.gsap;
    const ST = window.ScrollTrigger;
    if (!g || !ST || !hero) return;
    g.registerPlugin(ST);
    const part = (k) => hero.querySelector(`[data-hero="${k}"]`);
    const track = hero.closest(".hero-track");
    const night = document.querySelector(".night");
    const day = document.querySelector(".day");
    const nav = document.querySelector("[data-float-nav]");
    const mm = g.matchMedia();
    mm.add({ motion: "(prefers-reduced-motion: no-preference)", phone: "(max-width: 760px)" }, (ctx) => {
      const { motion, phone } = ctx.conditions;

      if (motion && track && night) {
        // the night takes over from the run section's own fallback
        document.documentElement.classList.add("is-night");
        const stage = hero.querySelector(".stage");
        const sheets = hero.querySelector("[data-scroll=sheets]");
        const lefty = part("hand-left");
        const righty = part("hand-right");
        // where the sheet must move to sit in the middle of the screen, from layout (never a transform)
        const centre = () => innerHeight / 2 - (stage.offsetTop + sheets.offsetTop + sheets.offsetHeight / 2);

        // ---- the hero, pinned: the sentence steps back, the hands draw away, and the sheet comes to the
        // middle and grows. Then the day passes on it, one line at a time: the session ends, the emails
        // are sent, Clara's barcode arrives, and Monday's first thing is written. Last, the sheet grows
        // out of the frame as the page dims to the evening of the recorded run ----
        const tl = g.timeline({ defaults: { ease: "none" }, scrollTrigger: { trigger: track, start: "top top", end: "bottom bottom", scrub: 0.6, invalidateOnRefresh: true } });
        tl.to(hero.querySelector(".hero__text"), { autoAlpha: 0, y: -56, duration: 1.6 }, 0)
          .to(lefty, { xPercent: phone ? -22 : -34, yPercent: phone ? -12 : 0, duration: 3.5 }, 0)
          .to(righty, { xPercent: phone ? 22 : 34, yPercent: phone ? -12 : 0, duration: 3.5 }, 0)
          .to([lefty, righty], { opacity: 0.32, duration: 3.5 }, 0)
          .to(sheets, { y: centre, scale: phone ? 1.06 : 1.24, duration: 3 }, 0.4);
        hero.querySelectorAll(".swap").forEach((sw, i) => {
          const at = 3.4 + i * 0.85;
          tl.to(sw.querySelector('[data-state="start"]'), { autoAlpha: 0, y: -10, duration: 0.5 }, at)
            .fromTo(sw.querySelector('[data-state="end"]'), { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.5 }, at + 0.2);
        });
        tl.to(sheets, { scale: phone ? 1.5 : 1.9, y: () => centre() - 24, duration: 2.6 }, 8)
          .to(sheets, { autoAlpha: 0, duration: 1.4 }, 9.2)
          .to([lefty, righty], { autoAlpha: 0, duration: 1.2 }, 8)
          .to(hero.querySelector("[data-scroll=aurora]"), { autoAlpha: 0, scale: 1.3, duration: 2 }, 8)
          .to(night, { opacity: 1, duration: 2.2 }, 8.4);

        // ---- the next morning's paper covers the night, so the night can go ----
        if (day) ST.create({ trigger: day, start: "top top", onEnter: () => night.classList.add("is-gone"), onLeaveBack: () => night.classList.remove("is-gone") });

        // a scrubbed scene plays while its stage holds still, and ends a screen before its track does:
        // that last screen is where the next sheet slides up over it
        // (its stage pins 64px down, under the nav's band)
        const pinned = (track) => ({ trigger: track, start: "top 64px", end: () => "+=" + Math.max(1, track.offsetHeight - 2 * innerHeight + 64), scrub: 0.6, invalidateOnRefresh: true });

        // ---- every chat starts from zero: the title steps back to a label, as a large title does under a
        // bar, then each complaint comes up at display size and the vault file that answers it slides in
        // over its last line. The next complaint takes its place. ----
        const zero = document.querySelector(".zero");
        if (zero) {
          zero.classList.add("is-scrubbed");
          const title = zero.querySelector(".zero__title");
          const small = phone ? 0.6 : 0.42;
          const pairs = [...zero.querySelectorAll(".zero__pair")];
          const ztl = g.timeline({ defaults: { ease: "none" }, scrollTrigger: pinned(zero) });
          ztl.to(title, { scale: small, duration: 1 }, 0)
            .to(zero.querySelector(".zero__pairs"), { y: () => -title.offsetHeight * (1 - small), duration: 1 }, 0);
          pairs.forEach((pair, i) => {
            const voice = pair.querySelector(".zero__voice");
            const file = pair.querySelector(".zero__file");
            const at = 0.5 + i * 3;
            ztl.fromTo(voice, { autoAlpha: 0, y: 56 }, { autoAlpha: 1, y: 0, duration: 0.8 }, at)
              .fromTo(file, { autoAlpha: 0, xPercent: 36, scale: 0.9 }, { autoAlpha: 1, xPercent: 0, scale: 1, duration: 1.1 }, at + 0.6);
            if (i < pairs.length - 1) {
              ztl.to(voice, { autoAlpha: 0, y: -56, duration: 0.6 }, at + 2.4)
                .to(file, { autoAlpha: 0, xPercent: -12, scale: 0.96, duration: 0.6 }, at + 2.4);
            }
          });
          ztl.to({}, { duration: 0.8 });
        }

        // ---- the loop: Reads, Works and Writes step from grey to ink as the pile plays them. A past note
        // slides out of the pile and its words come up beside it; then today's note writes itself, line by
        // line in the drawing and on its sheet, and drops onto the pile as the sheet sinks into it ----
        const loop = document.querySelector(".loop");
        if (loop) {
          loop.classList.add("is-scrubbed");
          const steps = [...loop.querySelectorAll(".loop__step")];
          const past = loop.querySelector(".loop__note--past");
          const today = loop.querySelector(".loop__note--today");
          const lines = [...today.querySelectorAll(".loop__line")];
          const fig = loop.querySelector(".loop__figure");
          const st = { k: 0, w: 0, d: 0 };
          const paint = () => document.getElementById("stage")?.figure?.scene({ a: 4, k: st.k, w: st.w, d: st.d });
          // where today's sheet sinks to: the top of the pile, a little above the drawing's middle
          const sink = () => ({ x: fig.offsetWidth / 2 - (today.offsetLeft + today.offsetWidth / 2), y: fig.offsetHeight * 0.42 - (today.offsetTop + today.offsetHeight / 2) });
          const dim = 0.28;
          const ltl = g.timeline({ defaults: { ease: "none" }, onUpdate: paint, scrollTrigger: pinned(loop) });
          ltl.fromTo(fig, { scale: 0.9 }, { scale: 1, duration: 1 }, 0)
            .fromTo(steps[1], { opacity: dim }, { opacity: dim, duration: 0.01 }, 0)
            .fromTo(steps[2], { opacity: dim }, { opacity: dim, duration: 0.01 }, 0)
            // reads
            .to(st, { k: 1, duration: 1.2 }, 0.4)
            .fromTo(past, { autoAlpha: 0, x: 64, scale: 0.8 }, { autoAlpha: 1, x: 0, scale: 1, duration: 1 }, 0.9)
            .to(st, { k: 0, duration: 0.6 }, 3)
            .to(past, { autoAlpha: 0, y: 24, duration: 0.5 }, 3)
            // works
            .to(steps[0], { opacity: dim, duration: 0.4 }, 3)
            .to(steps[1], { opacity: 1, duration: 0.4 }, 3)
            .fromTo(today, { autoAlpha: 0, y: 32 }, { autoAlpha: 1, y: 0, duration: 0.5 }, 3.4)
            .to(st, { w: 1, duration: 2.4 }, 3.8);
          lines.forEach((line, i) => ltl.fromTo(line, { autoAlpha: 0, x: -8 }, { autoAlpha: 1, x: 0, duration: 0.4 }, 3.8 + i * 0.5));
          // writes
          ltl.to(steps[1], { opacity: dim, duration: 0.4 }, 6.4)
            .to(steps[2], { opacity: 1, duration: 0.4 }, 6.4)
            .to(st, { d: 1, duration: 1.2 }, 6.8)
            .to(today, { x: () => sink().x, y: () => sink().y, scale: 0.3, autoAlpha: 0, duration: 1.2 }, 6.8)
            .to({}, { duration: 0.8 }, 8);
          paint();
        }

        // ---- the walkthrough grows from inset to full width as it rises ----
        const frame = document.querySelector(".walk__frame");
        if (frame) g.fromTo(frame, { scale: phone ? 0.9 : 0.8, autoAlpha: 0.4 }, { scale: 1, autoAlpha: 1, ease: "none", scrollTrigger: { trigger: frame, start: "top bottom", end: "top 20%", scrub: 0.6 } });

        // ---- each section's title fades up and away as it rises, and is gone before it reaches the nav's
        // band (the nav ends 64px down), never a hard cut ----
        // (on a phone the start section is taller than the screen, so its title passes the nav too)
        for (const head of document.querySelectorAll(`.run-section .section__head, .how .section__head, .walk .section__head${phone ? ", .start .section__head" : ""}`)) {
          g.fromTo(head, { opacity: 1, y: 0 }, { opacity: 0, y: -48, ease: "none", immediateRender: false, scrollTrigger: { trigger: head, start: "top 36%", end: "top 88px", scrub: true } });
        }
        ST.refresh();
      }

      // ---- the pill nav floats in once the hero's scene is over, and out when it comes back ----
      if (nav) {
        g.set(nav, { y: motion ? -16 : 0 });
        ST.create({
          trigger: track || hero,
          start: "bottom 90%",
          onEnter: () => g.to(nav, { autoAlpha: 1, y: 0, duration: motion ? 0.5 : 0.2, ease: "power4.out", overwrite: true }),
          onLeaveBack: () => g.to(nav, { autoAlpha: 0, y: motion ? -16 : 0, duration: 0.2, ease: "power2.in", overwrite: true }),
        });
      }

      return () => document.documentElement.classList.remove("is-night");
    });
  };

  // ---- reveals: each block below the fold rises into place the first time it scrolls into view.
  // An IntersectionObserver and a CSS transition (site.css): no layout is forced, nothing blinks out,
  // and a block already on screen is left as it is. ----
  if ("IntersectionObserver" in window) {
    const blocks = document.querySelectorAll(".section__head, .way, .close__inner > *");
    let first = true;
    const io = new IntersectionObserver((entries) => {
      let n = 0;
      for (const e of entries) {
        const el = e.target;
        // only a block that starts below the whole screen waits; one already showing stays
        if (first && !e.isIntersecting && e.boundingClientRect.top >= e.rootBounds.bottom / 0.88) { el.classList.add("is-waiting"); continue; }
        if (!e.isIntersecting) continue;
        if (el.classList.contains("is-waiting")) {
          el.style.transitionDelay = `${Math.min(n++, 4) * 60}ms`;
          el.classList.add("is-in");
          // once it has landed the reveal lets go, so its transition never trails the scroll's own fade
          const done = (ev) => {
            if (ev.target !== el || ev.propertyName !== "opacity") return;
            el.removeEventListener("transitionend", done);
            el.classList.remove("is-waiting", "is-in");
            el.style.transitionDelay = "";
          };
          el.addEventListener("transitionend", done);
        }
        io.unobserve(el);
      }
      first = false;
    }, { rootMargin: "0px 0px -12% 0px" });
    blocks.forEach((el) => io.observe(el));
  }

  // GSAP arrives with the reader's first scroll, touch or key: that is when the scroll moment and the
  // nav are first needed, and it never competes with the first paint. The scrub catches up smoothly.
  let asked = false;
  const later = () => {
    if (asked) return;
    asked = true;
    for (const t of ["scroll", "touchstart", "keydown", "wheel"]) removeEventListener(t, later);
    script("vendor/gsap.min.js").then(() => script("vendor/ScrollTrigger.min.js")).then(scroll).catch(() => {});
  };
  for (const t of ["scroll", "touchstart", "keydown", "wheel"]) addEventListener(t, later, { passive: true });
  if (scrollY > 0) later();

  // ---- moving between views: a View Transition where the browser has one, a smooth scroll where not ----
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const id = a.getAttribute("href").slice(1);
    const target = id && document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    const land = (smooth) => {
      target.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
      target.focus({ preventScroll: true });
      history.pushState(null, "", "#" + id);
    };
    if (reduced) land(false);
    else if (document.startViewTransition) document.startViewTransition(() => land(false));
    else land(true);
  });

  // ---- the recorded run: the stage holds still and its scenes take turns as the page scrolls, one
  // step at a time (command, message, replies, collect, note). Five markers down the run's height
  // and an IntersectionObserver on the middle of the screen pick the step; no scroll listener. With
  // reduced motion, or without the script, the scenes stand one under the other. ----
  const run = document.getElementById("capture");
  if (run && !reduced && "IntersectionObserver" in window) {
    const scenes = [...run.querySelectorAll(".scene")];
    const parts = [...run.querySelectorAll("[data-at]")];
    const steps = Math.max(...scenes.map((s) => Number(s.dataset.to)));
    const marks = document.createElement("div");
    marks.className = "run__marks";
    marks.setAttribute("aria-hidden", "true");
    for (let n = 1; n <= steps; n++) {
      const m = document.createElement("span");
      m.dataset.step = String(n);
      marks.append(m);
    }
    const show = (n) => {
      for (const s of scenes) s.classList.toggle("is-on", n >= Number(s.dataset.from) && n <= Number(s.dataset.to));
      for (const p of parts) p.classList.toggle("is-later", n < Number(p.dataset.at) || (p.dataset.until !== undefined && n > Number(p.dataset.until)));
    };
    run.append(marks);
    run.classList.add("is-stepped");
    show(1);
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) show(Number(e.target.dataset.step));
    }, { rootMargin: "-49% 0px -50% 0px" });
    for (const m of marks.children) io.observe(m);
  }

  // ---- the ending: the start section holds still once all of it is in view (site.css), so it needs
  // its own height, kept current ----
  const start = document.getElementById("start");
  if (start && !reduced && "ResizeObserver" in window) {
    new ResizeObserver(() => start.style.setProperty("--start-h", `${start.offsetHeight}px`)).observe(start);
  }

  // ---- the walkthrough: a clean poster and one play button; the browser's controls once it plays ----
  const walk = document.getElementById("walk");
  const walkPlay = document.getElementById("walk-play");
  if (walk && walkPlay) {
    walk.controls = false;
    walkPlay.hidden = false;
    const start = () => {
      walk.controls = true;
      walkPlay.hidden = true;
      walk.focus();
      walk.play().catch(() => {});
    };
    walkPlay.addEventListener("click", start);
    walk.addEventListener("click", () => { if (!walk.controls) start(); });
    const shot = document.querySelector(".walk__phone");
    if (shot) shot.addEventListener("click", start);
  }

  // ---- copy buttons, where the browser allows it ----
  if (navigator.clipboard) {
    for (const btn of document.querySelectorAll("[data-copy]")) {
      btn.hidden = false;
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(document.getElementById(btn.dataset.copy).textContent);
          btn.textContent = "Copied";
        } catch {
          btn.textContent = "Select it and copy";
        }
        setTimeout(() => { btn.textContent = "Copy"; }, 2000);
      });
    }
  }
})();
