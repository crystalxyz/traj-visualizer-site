/* Link kit: linked blocks answer each other. No dependencies; styles in link.css.

     const g = Link.group(name, { color: (key) => css colour, cue: true })
     g.member(root, { find: (key) => elements, keyOf: (el) => key | null, scroll: true, span: (a, b) => bool })
                     a block in the group: find() returns its marks for a key; keyOf() reads the key under the
                     pointer, so hover previews and a click locks without more code
                     span(a, b): true when mark b continues mark a in the source (same file and version, the next
                     line; one step's multi-line output). Without span, marks carrying data-lk-src and data-lk-line
                     continue each other when the source matches and the line is the next one; anything else is
                     separate.
     Link.emit(name, key, { from: root, lock: bool })   hover (lock false) or click (lock true); key null releases
     Link.on(name, (state) => …)                         { key, locked, from } after every change

   Hover previews the related marks in every other member (same colour, soft box, one gentle pulse) and draws a
   soft dotted cue from the source to the nearest related mark when both are on screen. A click locks: the marks stay,
   an off-screen target scrolls into view (never on hover). An empty click in a member or Esc returns. Reduced motion:
   no pulse, no smooth scroll, the cue appears without drawing in.

   Boxes never overlap. A run of marks that is one continuous span of the source shares one box around the run; marks
   that only sit next to each other on screen (a removed line and its added line, hunks from different places,
   separate steps or list items) keep their own boxes, inset so a gap shows between them. */
(function () {
  "use strict";
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") ||
    document.documentElement.classList.contains("swap");
  const groups = new Map();
  let svg = null;
  function layer() {
    if (svg && svg.isConnected) return svg;
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "lk-layer"); svg.setAttribute("aria-hidden", "true");
    document.body.append(svg);
    return svg;
  }
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && !el.closest("[hidden]"); };

  // where a mark sits in its box: alone, or the head, middle or tail of a continuous run
  const RUN = ["lk-solo", "lk-head", "lk-mid", "lk-tail"];
  const sameSpan = (a, b) => { const s = a.dataset && a.dataset.lkSrc, l = a.dataset && a.dataset.lkLine;
    return s != null && l != null && s === b.dataset.lkSrc && +b.dataset.lkLine === +l + 1; };
  // marks in reading order → [el, part, gap to the next mark of its run in px]; a run continues only while span()
  // says so and the next mark sits directly below (an SVG mark is always alone)
  function runs(els, span) {
    const list = [...new Set(els)].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const out = []; let i = 0;
    while (i < list.length) {
      let j = i;
      while (j + 1 < list.length && !(list[j] instanceof SVGElement) && !(list[j + 1] instanceof SVGElement) && span(list[j], list[j + 1])) {
        const a = list[j].getBoundingClientRect(), b = list[j + 1].getBoundingClientRect();
        if (b.top < a.top || Math.abs(b.left - a.left) > 2) break;
        j++;
      }
      if (j === i) out.push([list[i], "lk-solo", 0]);
      else for (let k = i; k <= j; k++) {
        const gap = k < j ? Math.max(0, Math.round(list[k + 1].getBoundingClientRect().top - list[k].getBoundingClientRect().bottom)) : 0;
        out.push([list[k], k === i ? "lk-head" : k === j ? "lk-tail" : "lk-mid", gap]);
      }
      i = j + 1;
    }
    return out;
  }

  function group(name, opts = {}) {
    if (groups.has(name)) { const g = groups.get(name); Object.assign(g.opts, opts); return g.api; }
    const g = { name, opts, members: [], subs: [], key: null, locked: false, from: null, lit: [], cue: null, raf: 0 };
    const colour = (key) => (g.opts.color ? g.opts.color(key) : "") || "var(--accent-fill, #8cbde8)";

    function clear() {
      g.lit.forEach((el) => { el.classList.remove("lk-on", "lk-lock", "lk-pos", ...RUN); el.style.removeProperty("--lk-c"); el.style.removeProperty("--lk-gb"); delete el.dataset.lkBox; });
      g.lit = [];
      g.members.forEach((m) => m.root.classList.remove("lk-active"));
      drawCue(null);
    }
    function apply(pulse) {
      clear();
      if (g.key == null) return;
      const c = colour(g.key);
      let target = null;
      for (const m of g.members) {
        if (m.root === g.from && !g.opts.self) continue;
        const els = [...(m.find(g.key) || [])].filter(Boolean);
        if (!els.length) continue;
        m.root.classList.add("lk-active");
        runs(els, m.span || sameSpan).forEach(([el, part, gap]) => {
          el.style.setProperty("--lk-c", c);
          if (g.opts.box) el.dataset.lkBox = g.opts.box;
          el.classList.add("lk-on", part); if (g.locked) el.classList.add("lk-lock");
          if (gap) el.style.setProperty("--lk-gb", gap + "px");
          if (!(el instanceof SVGElement) && getComputedStyle(el).position === "static") el.classList.add("lk-pos");
          // the box fades in once, already in its final colour and shape; an SVG mark has no box
          if (pulse && !reduced() && !(el instanceof SVGElement)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "cubic-bezier(.22,.8,.24,1)", pseudoElement: "::after" });
          g.lit.push(el);
        });
        if (!target) target = { m, el: els[0] };
      }
      if (g.locked && target && target.m.scroll !== false && !shown(target.el)) target.el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduced() ? "auto" : "smooth" });
      g.target = target && target.el;
      drawCue(g.opts.cue === false ? null : g.target);
    }
    function srcEl() {
      if (!g.from || !g.srcMark || !g.srcMark.isConnected) return null;
      return g.srcMark;
    }
    // the part of an element a reader can see: its box clipped by every scrolling or clipping ancestor (a no-wrap code
    // line runs on under its viewer's edge; the cue meets the edge the reader sees, not the hidden end)
    function seen(el) {
      const r = el.getBoundingClientRect(); let l = r.left, t = r.top, rt = r.right, bt = r.bottom;
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
        const cs = getComputedStyle(e); if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
        const c = e.getBoundingClientRect();
        if (cs.overflowX !== "visible") { l = Math.max(l, c.left); rt = Math.min(rt, c.right); }
        if (cs.overflowY !== "visible") { t = Math.max(t, c.top); bt = Math.min(bt, c.bottom); }
      }
      if (rt < l) rt = l; if (bt < t) bt = t;
      return { left: l, top: t, right: rt, bottom: bt, width: rt - l, height: bt - t };
    }
    function drawCue(to) {
      cancelAnimationFrame(g.raf);
      if (g.cue) { const old = g.cue; g.cue = null; if (old._off) old._off(); old.classList.add("out"); setTimeout(() => old.remove(), 220); }
      const from = srcEl();
      if (!to || !from || g.from && g.from.contains(to)) return;
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("class", "lk-cue"); p.style.setProperty("--lk-c", colour(g.key));
      layer().append(p); g.cue = p;
      const place = () => {
        if (!p.isConnected) return;
        if (!shown(from) || !shown(to)) { p.style.opacity = "0"; return; }
        const a = seen(from), b = seen(to);
        const ax = a.left + a.width / 2, ay = a.top + a.height / 2, bx = b.left + b.width / 2, by = b.top + b.height / 2;
        // leave from the side that faces the target, enter on the side facing the source
        const horiz = Math.abs(bx - ax) > Math.abs(by - ay);
        const s = horiz ? [ax + Math.sign(bx - ax) * a.width / 2, ay] : [ax, ay + Math.sign(by - ay) * a.height / 2];
        const e = horiz ? [bx - Math.sign(bx - ax) * b.width / 2, by] : [bx, by - Math.sign(by - ay) * b.height / 2];
        const k = horiz ? [(e[0] - s[0]) * 0.45, 0] : [0, (e[1] - s[1]) * 0.45];
        p.setAttribute("d", `M${s[0]},${s[1]} C${s[0] + k[0]},${s[1] + k[1]} ${e[0] - k[0]},${e[1] - k[1]} ${e[0]},${e[1]}`);
        p.style.opacity = "";
      };
      place();
      if (!reduced()) p.classList.add("in");
      // follow scroll and resize only while the cue exists (no loop while the page is still)
      const on = () => { cancelAnimationFrame(g.raf); g.raf = requestAnimationFrame(place); };
      addEventListener("scroll", on, { capture: true, passive: true }); addEventListener("resize", on);
      p._off = () => { removeEventListener("scroll", on, { capture: true }); removeEventListener("resize", on); };
      setTimeout(on, 300);
    }
    function emit(key, o = {}) {
      const lock = !!o.lock;
      if (!lock && g.locked) return;               // a lock holds; hover elsewhere does not change it
      if (lock && g.locked && key === g.key && key != null && !o.keep) key = null; // click the locked thing again: release
      const changed = key !== g.key || lock !== g.locked;
      g.key = key; g.locked = lock && key != null; g.from = o.from || null; g.srcMark = o.mark || null;
      if (!changed && key != null) return;
      apply(key != null && (lock || o.pulse !== false));
      g.subs.forEach((f) => f({ key: g.key, locked: g.locked, from: g.from }));
    }
    function member(root, m = {}) {
      const rec = Object.assign({ root, find: () => [], scroll: true }, m);
      g.members.push(rec);
      root.classList.add("lk-member");
      if (m.keyOf) {
        let last;
        root.addEventListener("pointermove", (e) => {
          const el = e.target.closest && e.target.closest("[data-lk]") || e.target;
          const k = m.keyOf(el);
          if (k === last) return; last = k;
          emit(k, { from: root, mark: k == null ? null : (m.markOf ? m.markOf(el) : el) });
        });
        root.addEventListener("pointerleave", () => { last = undefined; if (!g.locked) emit(null, { from: root }); });
        root.addEventListener("click", (e) => {
          const el = e.target.closest && e.target.closest("[data-lk]") || e.target;
          const k = m.keyOf(el);
          emit(k, { from: root, lock: true, mark: k == null ? null : (m.markOf ? m.markOf(el) : el) });
        });
      }
      if (g.key != null) apply(false);
      return rec;
    }
    g.api = { name, member, emit, on: (f) => g.subs.push(f), state: () => ({ key: g.key, locked: g.locked }), refresh: () => apply(false), release: () => emit(null, { lock: true }) };
    groups.set(name, g);
    return g.api;
  }

  addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const g of groups.values()) if (g.key != null) g.api.emit(null, { lock: true });
  });

  window.Link = {
    group,
    emit: (name, key, o) => group(name).emit(key, o),
    on: (name, f) => group(name).on(f),
    groups,
  };
})();
