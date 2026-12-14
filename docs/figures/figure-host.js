/*
 * figure-host.js: shows one Hairline figure in a page of Jarvis's own, the way the
 * package's bench does: it makes the stage and its svg, hands them to the figure,
 * and owns what is around it. Here that is a sentence that says what the pointer is
 * on, and one button that plays the figure's tour. A page without the sentence or the
 * button (the site, whose scroll plays the figure) leaves them out. The figure's
 * controls go on the stage as stage.figure, for a page that drives it.
 */
(() => {
  const words = (read) => {
    if (read === "today") return ["Today's note.", "It's written at the end of this session, then it joins the pile."];
    const m = /^day\s*[−-]\s*(\d+)$/.exec(read || "");
    if (m) {
      const n = Number(m[1]);
      return [n === 1 ? "Yesterday's note." : `The note from ${n} days ago.`, "A session reads it back before it answers."];
    }
    const touch = matchMedia("(hover: none)").matches;
    return ["", touch ? "Tap a day in the pile, or play the loop." : "Point at a day in the pile, or play the loop."];
  };

  let mounted = false;
  window.hairline = (figure) => {
    if (mounted) throw new Error("hairline: one figure per page.");
    mounted = true;
    const stage = document.getElementById("stage");
    const out = document.getElementById("read");
    const play = document.getElementById("play");

    HL.inject(document);
    stage.setAttribute("data-hairline", figure.name);
    stage.setAttribute("role", "img");
    stage.setAttribute("aria-label", figure.means);
    const svg = HL.mk("svg", { viewBox: "0 0 400 320", "aria-hidden": "true" }, stage);

    let text = null;
    const show = () => {
      const [strong, rest] = words(text);
      out.replaceChildren();
      if (strong) {
        const b = document.createElement("strong");
        b.textContent = strong;
        out.append(b, " ");
      }
      out.append(rest);
    };
    const read = {
      get textContent() { return text; },
      set textContent(value) { text = value == null ? "" : String(value); if (out) show(); },
    };

    stage.figure = figure.mount({ stage, svg, read }, figure.range[1]);
    if (text === null) read.textContent = "rest";
    if (!play) return;

    let playing = null;
    const set = (on) => {
      play.setAttribute("aria-pressed", String(on));
      play.textContent = on ? "Stop" : "Play the loop";
    };
    play.addEventListener("click", () => {
      if (playing) { playing.stop(); playing = null; set(false); return; }
      playing = HL.tour(stage, figure.tour || HL.LAP);
      set(true);
    });
    set(false);
  };
})();
