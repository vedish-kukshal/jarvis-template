// The shared setup page. It renders everything from GET /api/setup/status (the repo's manifest, each
// card's state, the saved answers and the doctor lines) and talks only to the four setup endpoints of
// the app on this computer. Keys typed here go straight to the app and are never kept in the browser.
// Answers (not keys) are kept in localStorage while you go, so a reload doesn't lose them. An answer
// to a question whose env names a secret (KEY, TOKEN, SECRET, PASSWORD, PASSCODE, DSN, PIN) is never kept there.

// name: the step's title; tab: its short label in a phone's tab bar; glyph: its line icon.
const STEPS = [
  { id: "welcome", name: "Welcome", tab: "Welcome", glyph: "home" },
  { id: "choose", name: "Choose", tab: "Choose", glyph: "fork" },
  { id: "keys", name: "Keys and connections", tab: "Keys", glyph: "key" },
  { id: "q", name: "Your setup", tab: "You", glyph: "person" },
  { id: "ready", name: "Ready", tab: "Ready", glyph: "ready" },
];

// The page runs in a browser; under a test runner there is no document, and only the exports are used.
const doc = globalThis.document;
const screen = doc?.getElementById("screen");
const stepsNav = doc?.getElementById("steps");
const wordmark = doc?.getElementById("wordmark");
const barTitle = doc?.getElementById("bar-title");
const main = doc?.getElementById("main");
const back = doc?.getElementById("back");
let shownView = "";

let status = null;
let answers = {};
let draftKey = "setup-answers";
const openCards = new Set();

// ---- small helpers -----------------------------------------------------------------------------

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

const SVG_NS = "http://www.w3.org/2000/svg";
// The selected tab's icon is the filled form of its glyph, as iOS draws one; a glyph with no filled
// form (the fork) is drawn heavier instead. The filled forms keep the line forms' outlines.
const FILLED = {
  home: ["M10 3.1L2.95 9.05a.8.8 0 0 0 1.03 1.22l.92-.78v6.76c0 .41.34.75.75.75h2.85v-4.5h3v4.5h2.85c.41 0 .75-.34.75-.75V9.49l.92.78a.8.8 0 0 0 1.03-1.22z"],
  key: ["M6.75 14.25a4.25 4.25 0 1 1 3.95-5.8h6.05c.41 0 .75.34.75.75v1.6c0 .41-.34.75-.75.75h-.4v1.45a.75.75 0 0 1-1.5 0v-1.45h-.9v1.95a.75.75 0 0 1-1.5 0v-1.95h-1.8a4.25 4.25 0 0 1-3.9 2.7zm0-2.75a1.5 1.5 0 1 0 0-3a1.5 1.5 0 1 0 0 3z"],
  person: ["M10 9.6a3.35 3.35 0 1 0 0-6.7a3.35 3.35 0 1 0 0 6.7z", "M3.5 16.6c.8-3.2 3.3-5 6.5-5s5.7 1.8 6.5 5a.75.75 0 0 1-.73.9H4.23a.75.75 0 0 1-.73-.9z"],
  ready: ["M10 2a8 8 0 1 0 0 16a8 8 0 1 0 0-16zm3.8 6.1l-4.25 4.75a.75.75 0 0 1-1.09.03L6.2 10.62a.75.75 0 1 1 1.06-1.06l1.69 1.69 3.72-4.15a.75.75 0 1 1 1.12 1z"],
};
function icon(name, filled = false) {
  if (filled && FILLED[name]) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("aria-hidden", "true");
    for (const d of FILLED[name]) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      p.setAttribute("fill", "currentColor");
      p.setAttribute("fill-rule", "evenodd");
      svg.append(p);
    }
    return svg;
  }
  const paths = {
    check: "M4 10.5l4 4 8-9",
    circle: "M10 3.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13",
    alert: "M10 5.5v5.5M10 14v.01M10 2.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15",
    chevron: "M6 8l4 4 4-4",
    back: "M12.5 4.5L7 10l5.5 5.5",
    home: "M3.5 9.25L10 3.75l6.5 5.5M5.25 8v8.25h9.5V8M8.25 16.25v-4.5h3.5v4.5",
    fork: "M10 17v-5.5M10 11.5L5.25 4.5M10 11.5l4.75-7M3.75 6.75l1.5-2.25 2.5.5M16.25 6.75l-1.5-2.25-2.5.5",
    key: "M6.75 13.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7M10.25 10h6.5M14.25 10v2.5M16.75 10v2",
    person: "M10 9.25a3 3 0 1 0 0-6a3 3 0 1 0 0 6M4 16.75c.75-3 3.1-4.75 6-4.75s5.25 1.75 6 4.75",
    ready: "M10 2.75a7.25 7.25 0 1 0 0 14.5a7.25 7.25 0 1 0 0-14.5M6.75 10.25l2.25 2.25 4.25-4.75",
  };
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", paths[name]);
  p.setAttribute("fill", "none");
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", filled ? "2.2" : "1.6");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.append(p);
  return svg;
}

async function api(path, body) {
  const res = await fetch(`/api/setup/${path}`, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `The app answered ${res.status}. The terminal running it has the details.`);
  return out;
}

const BRANDS = { api: "API", url: "URL", dsn: "DSN", id: "ID", ai: "AI", openai: "OpenAI", xai: "xAI", groq: "Groq", exa: "Exa", brave: "Brave", telegram: "Telegram", unipile: "Unipile", anthropic: "Anthropic", whatsapp: "WhatsApp", usd: "USD" };
function humanize(env) {
  const words = env.toLowerCase().split("_").filter(Boolean).map((w) => BRANDS[w] ?? w);
  const first = words[0] ?? "";
  if (first && first === first.toLowerCase()) words[0] = first[0].toUpperCase() + first.slice(1);
  return words.join(" ");
}
// The same rule as isSecretName in node/setup-kit.mjs; a test keeps the two in step.
export const isSecret = (env) => /KEY|TOKEN|SECRET|PASSWORD|PASSCODE|DSN|(^|_)PIN(_|$)/i.test(env);

function questions() {
  return status?.manifest.questions ?? [];
}
function cards() {
  return status?.manifest.cards ?? [];
}
function cardState(id) {
  return status?.cards.find((c) => c.id === id) ?? { id, state: "missing", detail: "", masked: {} };
}
/** A question's default as the text its field holds: a list's array default becomes one item per line. */
export function defaultText(q) {
  if (Array.isArray(q.default)) return q.default.map(String).join("\n");
  return q.default === undefined || q.default === null ? "" : String(q.default);
}

/** The answer as it is sent: what was typed, else the default. A link step has no answer to send. */
export function answerText(q, values) {
  if (q.type === "link") return "";
  const v = values?.[q.id];
  return v === undefined || v === null ? defaultText(q) : String(v);
}

/** Whether a question still needs an answer before Start. A link step and an optional one never do. */
export function needsAnswer(q, values) {
  return q.type !== "link" && !q.optional && !answerText(q, values).trim();
}

/** The answers that may be kept in the browser: every one except those whose question's env is a secret. */
export function draftable(questionList, values) {
  const secret = new Set(questionList.filter((q) => q.env && isSecret(q.env)).map((q) => q.id));
  return Object.fromEntries(Object.entries(values ?? {}).filter(([id]) => !secret.has(id)));
}

function saveDraft() {
  try {
    localStorage.setItem(draftKey, JSON.stringify(draftable(questions(), answers)));
  } catch {
    /* private mode: answers live for this page only */
  }
}

// ---- routing: the step lives in the address, so Back works ---------------------------------------

function route() {
  const [step, n] = location.hash.replace(/^#/, "").split("/");
  const known = STEPS.some((s) => s.id === step) && visible(step);
  return { step: known ? step : "welcome", n: Math.max(1, Number(n) || 1) };
}
function visible(step) {
  if (step === "keys") return cards().length > 0;
  if (step === "q") return questions().length > 0;
  return true;
}
function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}
function nextAfter(step) {
  const order = STEPS.map((s) => s.id).filter(visible);
  const i = order.indexOf(step);
  const next = order[i + 1] ?? "ready";
  return next === "q" ? "#q/1" : `#${next}`;
}

// ---- the bar -------------------------------------------------------------------------------------

function renderSteps(current) {
  const shown = STEPS.filter((s) => visible(s.id));
  const at = shown.findIndex((s) => s.id === current);
  stepsNav.replaceChildren(
    h(
      "ol",
      {},
      shown.map((s, i) =>
        h(
          "li",
          { "data-done": i < at ? "" : null },
          h(
            "a",
            { href: stepHref(s), "aria-current": s.id === current ? "step" : null },
            icon(s.glyph, s.id === current),
            h("span", { class: "n" }, `${i + 1}`),
            h("span", { class: "steps__name" }, s.name),
            h("span", { class: "steps__tab" }, s.tab),
          ),
        ),
      ),
    ),
    h("p", { class: "steps__count" }, `Step ${at + 1} of ${shown.length}: ${shown[at]?.name ?? ""}`),
  );
  // On a phone the bar's back link goes to the step before this one, by its short name.
  const prev = shown[at - 1];
  if (back) {
    back.hidden = !prev;
    if (prev) {
      back.href = stepHref(prev);
      back.querySelector(".bar__back-label").textContent = prev.tab;
    }
  }
}
function stepHref(s) {
  return s.id === "q" ? "#q/1" : `#${s.id}`;
}

// ---- screens -------------------------------------------------------------------------------------

function artSlot(src, kind, alt) {
  if (!src) return null;
  const url = /^(https?:)?\//.test(src) ? src : `/${src}`;
  const fig = h("figure", { class: `art art--${kind}` });
  const img = h("img", { src: url, alt, loading: kind === "hero" ? "eager" : "lazy", decoding: "async" });
  img.addEventListener("error", () => fig.remove());
  fig.append(img);
  return fig;
}

function welcome() {
  const m = status.manifest;
  return [
    artSlot(m.art?.hero, "hero", ""),
    h("div", { class: "stack-sm" }, h("h1", {}, m.name), h("p", { class: "lead" }, m.line)),
    status.done
      ? h("p", { class: "note" }, status.mode === "demo" ? "You're on the demo. Set it up for real whenever you like." : "Setup is done. Change anything here, then start again.")
      : null,
    h(
      "div",
      { class: "actions" },
      h("a", { class: "btn", href: "#choose" }, "Get started"),
      status.done ? h("a", { class: "btn btn--quiet", href: m.after || "/" }, "Back to the app") : null,
    ),
    artSlot(m.art?.how, "how", `How ${m.name} works`),
  ];
}

function choose() {
  const m = status.manifest;
  const demoBtn = h("button", { class: "btn", type: "button" }, "Open the demo");
  const errorLine = h("p", { class: "note note--error", role: "alert", hidden: true });
  demoBtn.addEventListener("click", async () => {
    demoBtn.setAttribute("aria-busy", "true");
    demoBtn.disabled = true;
    try {
      const out = await api("finish", { mode: "demo", answers: {} });
      location.assign(out.after || m.demo?.start || m.after || "/");
    } catch (err) {
      errorLine.textContent = err.message;
      errorLine.hidden = false;
      demoBtn.disabled = false;
      demoBtn.removeAttribute("aria-busy");
    }
  });
  return [
    h("h1", {}, "How do you want to start?"),
    h(
      "ul",
      { class: "ways" },
      h("li", { class: "way" }, h("div", { class: "stack-sm" }, h("h2", {}, "Try the demo"), h("p", {}, m.demo?.line ?? "Everything runs on made-up data."), h("p", { class: "quiet" }, "No keys and no accounts.")), demoBtn),
      h(
        "li",
        { class: "way" },
        h("div", { class: "stack-sm" }, h("h2", {}, "Set it up for real"), h("p", {}, "Paste a key for each service you want, then answer a few questions about you."), m.real?.line ? h("p", { class: "quiet" }, m.real.line) : null),
        h("a", { class: "btn btn--quiet", href: nextAfter("choose") }, "Set it up"),
      ),
    ),
    errorLine,
  ];
}

function stateLine(card, st) {
  const words =
    st.state === "ok"
      ? st.detail || "Connected"
      : st.state === "failed"
        ? "Didn't connect. Open to see why."
        : st.state === "saved"
          ? "Saved, not tested yet"
          : card.optional
            ? "Optional, not set"
            : "Not set";
  return h("span", { class: "service__state" }, icon(st.state === "ok" ? "check" : st.state === "failed" ? "alert" : "circle"), words);
}

// A masked secret may carry its last few characters ("…ab12") or none at all ("…", "••••").
function savedHint(masked) {
  const tail = String(masked).replace(/^[^A-Za-z0-9]+/, "");
  return tail ? `Saved, ends in ${tail}` : "Saved";
}

function serviceRow(card) {
  const st = cardState(card.id);
  const details = h("details", { open: openCards.has(card.id) || null });
  details.addEventListener("toggle", () => (details.open ? openCards.add(card.id) : openCards.delete(card.id)));
  const summary = h(
    "summary",
    {},
    h("span", { class: "service__head" }, h("span", { class: "service__name" }, card.name), card.cost ? h("span", { class: "service__cost" }, card.cost) : null),
    h("span", { class: "service__for" }, card.for ?? ""),
    stateLine(card, st),
  );

  const fields = (card.env ?? []).map((env) => {
    const id = `f-${card.id}-${env}`;
    const saved = st.masked?.[env];
    const secret = isSecret(env);
    return h(
      "div",
      { class: "field" },
      h("label", { for: id }, humanize(env)),
      h("input", {
        id,
        name: env,
        class: `input${secret ? " input--key" : ""}`,
        type: secret ? "password" : "text",
        autocomplete: "off",
        spellcheck: "false",
        autocapitalize: "off",
        placeholder: saved ? (secret ? savedHint(saved) : `Saved: ${saved}`) : secret ? (card.get_url ? "Paste it here" : "Type it here") : "",
      }),
    );
  });

  const detail = h("p", { class: "service__detail", role: "status", "data-tone": st.state === "failed" ? "error" : st.state === "ok" ? "ok" : null }, st.state === "missing" ? "" : st.detail || "");
  const testBtn = h("button", { class: "btn btn--quiet", type: "button" }, "Test");
  testBtn.addEventListener("click", async () => {
    const values = {};
    for (const input of details.querySelectorAll("input")) if (input.value.trim()) values[input.name] = input.value.trim();
    testBtn.setAttribute("aria-busy", "true");
    testBtn.disabled = true;
    detail.textContent = "Checking...";
    detail.removeAttribute("data-tone");
    try {
      if (Object.keys(values).length) await api("key", { card: card.id, values });
      for (const input of details.querySelectorAll("input")) input.value = "";
      const result = await api("test", { card: card.id });
      status.cards = status.cards.filter((c) => c.id !== card.id).concat([result]);
      openCards.add(card.id);
      if (result.state === "ok" && !result.link) openCards.delete(card.id);
      status.doctor = (await api("status")).doctor;
      render();
      document.getElementById(`card-${card.id}`)?.querySelector("summary")?.focus();
    } catch (err) {
      detail.textContent = err.message;
      detail.setAttribute("data-tone", "error");
      testBtn.disabled = false;
      testBtn.removeAttribute("aria-busy");
    }
  });

  // A saved value can be removed: it asks on the card, then sends every variable as an empty string.
  const savedTails = (card.env ?? []).map((env) => st.masked?.[env]).filter(Boolean);
  const savedRow = h("div", { class: "actions" });
  const showSaved = () => {
    const removeBtn = h("button", { class: "btn btn--text", type: "button" }, "Remove", h("span", { class: "visually-hidden" }, ` ${card.name} key`));
    removeBtn.addEventListener("click", showAsk);
    savedRow.replaceChildren(h("p", { class: "quiet" }, savedTails.map((m) => savedHint(m)).join(". ")), removeBtn);
    return removeBtn;
  };
  const showAsk = () => {
    const sure = h("button", { class: "btn btn--quiet", type: "button" }, "Remove");
    const keep = h("button", { class: "btn btn--text", type: "button" }, "Keep it");
    keep.addEventListener("click", () => showSaved().focus());
    sure.addEventListener("click", async () => {
      const values = Object.fromEntries((card.env ?? []).map((env) => [env, ""]));
      sure.setAttribute("aria-busy", "true");
      sure.disabled = true;
      keep.disabled = true;
      detail.textContent = "Removing...";
      detail.removeAttribute("data-tone");
      try {
        const result = await api("key", { card: card.id, values });
        status.cards = status.cards.filter((c) => c.id !== card.id).concat([result]);
        openCards.add(card.id);
        status.doctor = (await api("status")).doctor;
        render();
        (document.getElementById(`card-${card.id}`)?.querySelector("input") ?? document.getElementById(`card-${card.id}`)?.querySelector("summary"))?.focus();
      } catch (err) {
        detail.textContent = err.message;
        detail.setAttribute("data-tone", "error");
        sure.disabled = false;
        keep.disabled = false;
        sure.removeAttribute("aria-busy");
      }
    });
    savedRow.replaceChildren(h("p", { class: "quiet", role: "alert" }, "Remove this key from this computer? The app stops using it."), sure, keep);
    keep.focus();
  };
  if (savedTails.length) showSaved();

  const steps = card.steps?.length ? card.steps : card.get_url ? ["Get your key"] : [];
  const body = h(
    "div",
    { class: "service__body" },
    steps.length
      ? h(
          "ol",
          { class: "service__steps" },
          steps.map((s, i) =>
            h("li", {}, i === 0 && card.get_url ? h("a", { href: card.get_url, target: "_blank", rel: "noopener noreferrer" }, s, h("span", { class: "visually-hidden" }, " (opens in a new tab)")) : s),
          ),
        )
      : null,
    card.get_url && (card.env ?? []).length ? h("p", { class: "quiet" }, "Copy the key there, then paste it below.") : null,
    fields,
    savedTails.length ? savedRow : null,
    h(
      "div",
      { class: "actions" },
      testBtn,
      st.link ? h("a", { class: "btn btn--quiet", href: st.link.url, rel: "noopener noreferrer" }, st.link.label) : null,
    ),
    detail,
  );
  details.append(summary, body);
  return h("li", { class: "service", id: `card-${card.id}`, "data-state": st.state }, details);
}

function keys() {
  const m = status.manifest;
  const blocks = [];
  const seen = new Set();
  for (const card of cards()) {
    if (card.group) {
      if (seen.has(card.group)) continue;
      seen.add(card.group);
      const members = cards().filter((c) => c.group === card.group);
      blocks.push(h("section", { class: "group" }, h("h2", { class: "group__head" }, m.groups?.[card.group] ?? "Pick one"), h("ul", { class: "services" }, members.map(serviceRow))));
    } else {
      // Cards in a row with no group share one ruled list.
      const last = blocks[blocks.length - 1];
      if (last?.tagName === "UL") last.append(serviceRow(card));
      else blocks.push(h("ul", { class: "services" }, serviceRow(card)));
    }
  }
  return [
    h("div", { class: "stack-sm" }, h("h1", {}, "Keys and connections"), h("p", { class: "lead" }, "Each key is saved on this computer, in a file called .env.local. It goes nowhere else, and this page never shows it again.")),
    ...blocks,
    h("p", { class: "quiet" }, "Anything you skip runs on the demo until you add it. You can come back to this page any time."),
    h("div", { class: "actions" }, h("a", { class: "btn", href: nextAfter("keys") }, "Continue")),
  ];
}

function questionInput(q, id) {
  const value = answerText(q, answers);
  if (q.type === "link") {
    return h(
      "div",
      { class: "stack-sm", id },
      q.text ? h("p", {}, q.text) : null,
      q.url ? h("a", { class: "btn btn--quiet", href: q.url, target: "_blank", rel: "noopener noreferrer" }, q.button ?? "Open it", h("span", { class: "visually-hidden" }, " (opens in a new tab)")) : null,
    );
  }
  if (q.type === "list") return h("textarea", { id, class: "input", rows: "4", placeholder: q.placeholder ?? "One per line", oninput: (e) => ((answers[q.id] = e.target.value), saveDraft()) }, value);
  const set = (e) => {
    answers[q.id] = e.target.value;
    saveDraft();
  };
  if (q.type === "textarea") return h("textarea", { id, class: "input", placeholder: q.placeholder ?? "", oninput: set }, value);
  if (q.type === "select") {
    const opts = (q.options ?? []).map((o) => (typeof o === "string" ? { value: o, label: o } : o));
    const select = h("select", { id, class: "input", onchange: set }, opts.map((o) => h("option", { value: o.value, selected: o.value === value || null }, o.label)));
    if (!value && opts[0]) {
      answers[q.id] = opts[0].value;
      saveDraft();
    }
    return h("div", { class: "select" }, select, icon("chevron"));
  }
  const secret = !!(q.env && isSecret(q.env));
  const type = secret ? "password" : q.type === "number" ? "number" : q.type === "time" ? "time" : "text";
  return h("input", { id, class: `input${secret ? " input--key" : ""}`, type, value, placeholder: q.placeholder ?? "", inputmode: q.type === "number" ? "decimal" : null, autocomplete: secret ? "off" : null, oninput: set });
}

function question(n) {
  const qs = questions();
  const q = qs[Math.min(n, qs.length) - 1];
  const id = `q-${q.id}`;
  const last = n >= qs.length;
  const hint = q.hint ? h("p", { class: "hint", id: `${id}-hint` }, q.hint) : null;
  const errorLine = h("p", { class: "service__detail", "data-tone": "error", role: "alert" });
  const next = () => {
    if (needsAnswer(q, answers)) {
      errorLine.textContent = "This one needs an answer.";
      document.getElementById(id)?.setAttribute("aria-invalid", "true");
      document.getElementById(id)?.focus();
      return;
    }
    if (q.type !== "link" && !(q.id in answers) && q.default !== undefined) answers[q.id] = defaultText(q);
    saveDraft();
    go(last ? "#ready" : `#q/${n + 1}`);
  };
  const input = questionInput(q, id);
  if (input.tagName === "INPUT") input.setAttribute("aria-describedby", hint ? `${id}-hint` : "");
  input.addEventListener?.("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") {
      e.preventDefault();
      next();
    }
  });
  return [
    h(
      "form",
      { class: "question", novalidate: true, onsubmit: (e) => (e.preventDefault(), next()) },
      h("p", { class: "progress" }, `Question ${n} of ${qs.length}`),
      h("label", { class: "question__label", for: id }, q.label),
      hint,
      input,
      errorLine,
      h(
        "div",
        { class: "actions actions--split" },
        h("a", { class: "btn btn--text", href: n > 1 ? `#q/${n - 1}` : visible("keys") ? "#keys" : "#choose" }, "Back"),
        h(
          "div",
          { class: "actions" },
          q.optional ? h("button", { class: "btn btn--text", type: "button", onclick: () => (delete answers[q.id], saveDraft(), go(last ? "#ready" : `#q/${n + 1}`)) }, "Skip") : null,
          h("button", { class: "btn", type: "submit" }, last ? "Continue" : "Next"),
        ),
      ),
    ),
  ];
}

/** Every question's answer as a string, defaults filled in; link steps are left out. */
function finalAnswers() {
  const out = {};
  for (const q of questions()) if (q.type !== "link") out[q.id] = answerText(q, answers);
  return out;
}

const WORD = { ok: "Ready", missing: "Missing", demo: "Demo only" };
function ready() {
  const m = status.manifest;
  const missingAnswer = questions().find((q) => needsAnswer(q, answers));
  const errorLine = h("p", { class: "note note--error", role: "alert", hidden: true });
  const start = h("button", { class: "btn", type: "button" }, "Start");
  start.addEventListener("click", async () => {
    if (missingAnswer) {
      go(`#q/${questions().indexOf(missingAnswer) + 1}`);
      return;
    }
    start.setAttribute("aria-busy", "true");
    start.disabled = true;
    try {
      const out = await api("finish", { mode: "real", answers: finalAnswers() });
      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* nothing kept */
      }
      location.assign(out.after || m.after || "/");
    } catch (err) {
      errorLine.textContent = err.message;
      errorLine.hidden = false;
      start.disabled = false;
      start.removeAttribute("aria-busy");
    }
  });
  const lines = status.doctor ?? [];
  const missing = lines.filter((l) => l.state === "missing").length;
  return [
    h("div", { class: "stack-sm" }, h("h1", {}, "Ready to start"), h("p", { class: "lead" }, missing ? "A few things are missing. The app still starts, and those parts run on the demo until you add them." : "Here's what's set up. Anything marked demo only runs on made-up data until you add its key.")),
    h(
      "ul",
      { class: "checklist" },
      lines.map((l) =>
        h("li", { class: "check", "data-state": l.state }, icon(l.state === "ok" ? "check" : l.state === "missing" ? "alert" : "circle"), h("span", { class: "check__word" }, WORD[l.state] ?? l.state), h("span", { class: "check__text" }, l.text)),
      ),
    ),
    missingAnswer ? h("p", { class: "note" }, `One question still needs an answer: "${missingAnswer.label}"`) : null,
    errorLine,
    h("div", { class: "actions" }, start, h("a", { class: "btn btn--text", href: visible("keys") ? "#keys" : "#choose" }, "Change keys")),
  ];
}

// ---- render ----------------------------------------------------------------------------------------

function render() {
  if (!status) return;
  const { step, n } = route();
  renderSteps(step);
  const view = step === "choose" ? choose() : step === "keys" ? keys() : step === "q" ? question(n) : step === "ready" ? ready() : welcome();
  screen.replaceChildren(...view.filter(Boolean));
  // A new step (or the next question) slides in once; a re-render of the same screen stays still.
  const viewKey = `${step}/${n}`;
  document.body.dataset.step = step;
  if (viewKey !== shownView) {
    shownView = viewKey;
    screen.classList.remove("enter");
    void screen.offsetWidth;
    screen.classList.add("enter");
  }
  document.title = `${STEPS.find((s) => s.id === step)?.name ?? "Set up"}: ${status.manifest.name}`;
  watchTitle();
}

// On a phone, as on iOS, the screen's large title scrolls up under the bar and its short form then
// shows in the bar's middle, in the system face. One observer, re-aimed at each screen's title.
let titleWatch = null;
function watchTitle() {
  const big = screen.querySelector("h1");
  if (barTitle) barTitle.textContent = big ? big.textContent : "";
  document.body.classList.remove("is-titled");
  titleWatch?.disconnect();
  if (!big || !("IntersectionObserver" in window)) return;
  titleWatch = new IntersectionObserver(([e]) => document.body.classList.toggle("is-titled", !e.isIntersecting && e.boundingClientRect.top < 64), { rootMargin: "-44px 0px 0px 0px" });
  titleWatch.observe(big);
}

function loading() {
  screen.replaceChildren(h("div", { class: "skeleton", "aria-hidden": "true" }, h("span"), h("span"), h("span")), h("p", { class: "visually-hidden" }, "Loading"));
}

function failed(err) {
  const retry = h("button", { class: "btn btn--quiet", type: "button", onclick: boot }, "Try again");
  screen.replaceChildren(
    h("h1", {}, "The app isn't answering"),
    h("p", { class: "lead" }, "This page needs the app running on this computer. Start it again in the terminal, then try again."),
    h("p", { class: "quiet" }, err.message),
    h("div", { class: "actions" }, retry),
  );
}

async function boot() {
  loading();
  try {
    status = await api("status");
  } catch (err) {
    failed(err);
    return;
  }
  const m = status.manifest;
  draftKey = `setup-answers:${m.name}`;
  let draft = {};
  try {
    draft = draftable(questions(), JSON.parse(localStorage.getItem(draftKey) || "{}"));
  } catch {
    draft = {};
  }
  answers = { ...(status.answers ?? {}), ...draft };
  wordmark.textContent = m.name;
  if (back && !back.querySelector("svg")) back.prepend(icon("back"));
  // A failed card, and one whose state carries a link (a QR or sign-in step), start open.
  for (const c of cards()) if (cardState(c.id).state === "failed" || cardState(c.id).link) openCards.add(c.id);
  const firstOpen = cards().find((c) => !c.optional && cardState(c.id).state === "missing");
  if (firstOpen) openCards.add(firstOpen.id);
  render();
}

if (doc) {
  window.addEventListener("hashchange", () => {
    render();
    main.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) boot();
  });
  boot();
}
