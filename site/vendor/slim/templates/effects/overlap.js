/* Overlap: how colours compose where marks touch (SKILL.md §6 / §7). No dependencies; styles in overlap.css.
   The rule: a colour may sit on another colour in only four ways —
     1. a same-hue track, ring or halo around its own mark (a lighter step of the mark's hue, never grey);
     2. an opaque mark on a pale wash of a different role, with a thin paper seam or ring between them;
     3. one translucent layer straight over paper (a band, a shade, a highlight on plain text);
     4. a lit item drawn on top of faded peers.
   Everything else is drawn opaque (mixed toward the paper in OKLab, not alpha), so overlaps occlude instead of
   blending into a third colour; lines draw under points; a highlight over coloured cells is a lift (paper ring +
   shadow), not a translucent wash.

   CSS builders (strings that follow the theme and palette live):
     Overlap.solid(c, pct)     c mixed pct% toward the paper in OKLab: the look of c at pct% alpha, but opaque
     Overlap.track(c)          the track under a fill of c: a light tint of the same hue (--ov-track 18% toward the
                               paper; in dark 12% into the navy wash, since a warm hue mixed toward navy turns grey)
     Overlap.ring(c)           a ring / outline around a filled c: same hue, lighter (--ov-ring)
     Overlap.soft(c)           a soft opaque mark fill (--ov-soft): points, bubbles, ribbons, boxes
     Overlap.step(c, k)        k steps deeper (k > 0) or lighter (k < 0) of c along its own hue, as a color-mix
   Pre-computed colours (OKLab, checked; for canvas, exports and anything a CSS mix can't guarantee):
     Overlap.compose(c, { scope, track, ring }) → { fill, track, ring, seam, paper, checks }: hex colours against the
                               scope's paper; a track keeps at least MIN_C chroma (so it never reads grey) and the fill
                               keeps ΔL ≥ MIN_DL from its track (so the value reads)
     Overlap.judge(top, under, paper) → { comp, flags }   the rule as code, on resolved { r, g, b, a } colours
     Overlap.scan(root, opts) → findings                  every overlap a reader sees, judged (scripts/check_overlap.py
                               injects this file and calls it)
   DOM helpers:
     Overlap.lift(el, on, c)   a highlight over coloured cells: paper ring + soft same-hue shadow (.ov-lift)
     Overlap.under(line, marks) move a line (or a group of lines) under the marks it passes through
   Colour maths: Overlap.rgb(css, scope), Overlap.lab(rgb), Overlap.fromLab(lab), Overlap.over(top, under),
     Overlap.hex(rgb), Overlap.contrast(a, b), Overlap.dE(a, b). */
(function (global) {
  const O = {};
  O.MIN_C = 0.025;   // a track or wash with less chroma than this (and not near-white) reads grey
  O.MUDDY_C = 0.03;  // a composite of two coloured layers below this chroma is muddy
  O.MIN_DL = 0.08;   // a fill stays at least this much OKLab lightness away from its track

  /* ---------------------------------------------------------------- CSS builders */
  O.solid = (c, pct, base = "var(--paper)") => `color-mix(in oklab, ${c} ${typeof pct === "number" ? pct + "%" : pct}, ${base})`;
  O.track = (c) => O.solid(c, "var(--ov-track)", "var(--ov-tbase, var(--paper))");
  O.ring = (c) => O.solid(c, "var(--ov-ring)");
  O.soft = (c) => O.solid(c, "var(--ov-soft)");
  O.step = (c, k = 1) => (k >= 0 ? `color-mix(in oklab, ${c}, var(--ov-deep, #1d4f7a) ${Math.min(60, k * 12)}%)` : O.solid(c, 100 + k * 22));

  /* ---------------------------------------------------------------- colour maths */
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const gam = (v) => { const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.max(0, Math.min(255, s * 255)); };
  O.lab = ({ r, g, b }) => { const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { L, a: A, b: Bb, C: Math.hypot(A, Bb), h: ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360 }; };
  O.fromLab = ({ L, a, b }) => { const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return { r: gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), g: gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), b: gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s), a: 1 }; };
  O.over = (t, u) => { const a = t.a + u.a * (1 - t.a); if (!a) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: (t.r * t.a + u.r * u.a * (1 - t.a)) / a, g: (t.g * t.a + u.g * u.a * (1 - t.a)) / a, b: (t.b * t.a + u.b * u.a * (1 - t.a)) / a, a }; };
  O.hex = (c) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  O.dE = (x, y) => { const p = O.lab(x), q = O.lab(y); return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b); };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  O.contrast = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const mixLab = (x, y, t) => { const p = O.lab(x), q = O.lab(y); return O.fromLab({ L: q.L + (p.L - q.L) * t, a: q.a + (p.a - q.a) * t, b: q.b + (p.b - q.b) * t }); };
  const hueGap = (h1, h2) => { const d = Math.abs(h1 - h2) % 360; return d > 180 ? 360 - d : d; };

  // any CSS colour (var(), color-mix, oklab …) → { r, g, b, a }, painted on a 1 px canvas so every syntax resolves
  let cv, cx; const cache = new Map();
  O.rgb = (css, scope) => {
    if (!css || css === "none" || css === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    if (/var\(|currentcolor/i.test(css)) { const i = document.createElement("i"); i.style.cssText = "display:none"; i.style.color = css; (scope || document.body).append(i); css = getComputedStyle(i).color; i.remove(); }
    if (cache.has(css)) return Object.assign({}, cache.get(css));   // a copy: callers scale alpha in place
    if (!cv) { cv = document.createElement("canvas"); cv.width = cv.height = 1; cx = cv.getContext("2d", { willReadFrequently: true }); }
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = css; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data, out = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
    if (cache.size > 4000) cache.clear(); cache.set(css, out); return Object.assign({}, out);
  };
  // the paper a scope sits on: the first opaque background up the tree
  O.paperOf = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { if (e instanceof SVGElement) continue; const c = O.rgb(getComputedStyle(e).backgroundColor); if (c.a > 0.95) return c; }
    return O.rgb(getComputedStyle(document.documentElement).getPropertyValue("--paper").trim() || "#fff"); };

  /* ---------------------------------------------------------------- pre-computed, checked colours */
  O.compose = (c, o = {}) => {
    const scope = o.scope || document.body, paper = o.paper ? O.rgb(o.paper, scope) : O.paperOf(scope), fill = O.rgb(c, scope);
    const cs = getComputedStyle(scope), pv = (k, d) => parseFloat(cs.getPropertyValue(k)) / 100 || d;
    const fl = O.lab(fill), checks = [];
    // the track: the fill's hue, mixed toward the paper; chroma held at MIN_C so a pale track never turns grey
    const tbase = o.paper ? paper : O.rgb("var(--ov-tbase, var(--paper))", scope);
    let tr = O.lab(mixLab(fill, tbase, o.track ?? pv("--ov-track", 0.18)));
    if (fl.C > 0.05 && tr.C < O.MIN_C) { const k = O.MIN_C / Math.max(1e-4, tr.C); tr = { L: tr.L, a: tr.a * k, b: tr.b * k }; checks.push("track chroma raised to " + O.MIN_C); }
    // the fill keeps a lightness step from its track (darker on light paper, lighter on dark paper)
    const dark = O.lab(paper).L < 0.5;
    let F = fl; if (Math.abs(F.L - tr.L) < O.MIN_DL) { F = { L: tr.L + (dark ? 1 : -1) * O.MIN_DL, a: fl.a, b: fl.b }; checks.push("fill lightness stepped from its track"); }
    const ring = mixLab(O.fromLab(F), paper, o.ring ?? pv("--ov-ring", 0.46));
    const out = { fill: O.hex(O.fromLab(F)), track: O.hex(O.fromLab(tr)), ring: O.hex(ring), seam: O.hex(paper), paper: O.hex(paper), checks };
    out.ok = O.lab(O.fromLab(tr)).C >= Math.min(O.MIN_C, fl.C * 0.5) - 0.002;
    return out;
  };

  /* ---------------------------------------------------------------- the rule as code */
  // top, under: resolved colours as painted (alpha includes opacity); paper: the opaque colour below both
  O.judge = (top, under, paper, o = {}) => {
    const flags = [], uP = O.over(under, paper), comp = O.over(top, uP), tP = O.over(top, paper);
    const U = O.lab(uP), T = O.lab(tP), K = O.lab(comp), P = O.lab(paper), lightP = P.L > 0.5;
    const near = (x) => (lightP ? x.L > 0.955 : Math.abs(x.L - P.L) < 0.04);
    // a translucent paper plate under a label knocks the colour out; it composes nothing new
    const plate = T.C < 0.012 && O.lab(top).C < 0.012 && O.lab(top).L > 0.93;
    if (top.a > 0.04 && top.a < 0.95 && !plate) {
      // muddy: the mix has lost chroma that both inputs had (orange over sky → beige-grey)
      if (K.C < O.MUDDY_C && K.C < 0.75 * Math.max(T.C, U.C) && !near(K) && (T.C > 0.025 || U.C > 0.025) && U.C > 0.015 && under.a > 0.04) flags.push("muddy");
      else if (U.C > 0.04 && T.C > 0.04 && under.a > 0.04 && hueGap(U.h, T.h) > 45) flags.push("blend");
      if (under.a > 0.04 && under.a < 0.95 && T.C > 0.03 && U.C > 0.03 && hueGap(U.h, T.h) > 25 && !flags.includes("blend")) flags.push("alpha-stack");
    }
    // a neutral inner part inside a coloured outer part (grey bar in a coloured ring / track, grey chip on a tint)
    // (a mid-tone grey: near-white and near-black parts are paper and ink, not grey)
    if (top.a >= 0.5 && T.C < 0.02 && !near(T) && T.L > 0.3 && T.L < 0.93 && U.C >= 0.04 && under.a > 0.3) flags.push("neutral-in-colour");
    // a fill in a track (o.nested): the track is a tint of the fill's hue, never grey and (on light paper) never another hue;
    // on dark paper the navy wash is the paper's own surface and may sit under any hue
    if (o.nested && top.a >= 0.5 && T.C >= 0.05 && under.a > 0.3) {
      if (U.C < 0.012 && !near(U)) flags.push("grey-under-colour");
      else if (lightP && U.C >= 0.01 && hueGap(U.h, T.h) > 45) flags.push("foreign-track"); }
    return { comp: O.hex(comp), C: +K.C.toFixed(3), L: +K.L.toFixed(3), flags };
  };

  /* ---------------------------------------------------------------- scan a page */
  const SKIP0 = ".brand-ico, [data-overlap-ok], .ov-before, [aria-hidden='true'] svg svg, .ic, .sic";
  const painted = (el) => { const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none") return null;
    let op = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { op *= +getComputedStyle(e).opacity; if (op < 0.04) return null; if (e.tagName === "svg" && !(e.parentElement instanceof SVGElement)) break; }
    const f = cs.fill && cs.fill !== "none" && !cs.fill.startsWith("url") ? O.rgb(cs.fill) : null, s = cs.stroke && cs.stroke !== "none" && !cs.stroke.startsWith("url") ? O.rgb(cs.stroke) : null;
    const faded = !!f && f.a * +cs.fillOpacity >= 0.95 && op < 0.65;   // an opaque mark dimmed as a faded peer (rule 4)
    if (f) f.a *= op * (+cs.fillOpacity); if (s) s.a *= op * (+cs.strokeOpacity);
    return { f, s, sw: parseFloat(cs.strokeWidth) || 0, op, faded }; };
  const local = (el, x, y) => { const m = el.getScreenCTM(); if (!m) return null; const p = el.ownerSVGElement.createSVGPoint(); p.x = x; p.y = y; return p.matrixTransform(m.inverse()); };
  const inFill = (el, x, y) => { try { const p = local(el, x, y); return p && el.isPointInFill(p); } catch (e) { return false; } };
  const inStroke = (el, x, y) => { try { const p = local(el, x, y); return p && el.isPointInStroke(p); } catch (e) { return false; } };
  const name = (el) => { let s = el.tagName.toLowerCase(); const cl = (el.getAttribute("class") || "").trim().split(/\s+/).filter(Boolean).slice(0, 2); if (cl.length) s += "." + cl.join(".");
    const p = el.closest("[data-id], section.panel, .panel"); return (p && p.dataset.id ? "[" + p.dataset.id + "] " : "") + s; };

  O.scan = (root = document, o = {}) => {
    // o.all: also judge "before" demos (.ov-before), which a page check leaves out
    const SKIP = o.all ? SKIP0.replace(", .ov-before", "") : SKIP0, out = [], max = o.max || 2500, add = (kind, top, under, j, extra) => out.push(Object.assign({ kind, top: name(top), under: under ? name(under) : "", comp: j && j.comp, C: j && j.C, L: j && j.L }, extra || {}));
    /* SVG: every filled mark against every mark it covers; lines against the points they cross */
    for (const svg of root.querySelectorAll("svg")) {
      if (svg.parentElement instanceof SVGElement || svg.closest(SKIP)) continue;
      const R = svg.getBoundingClientRect(); if (R.width < 60 || R.height < 40) continue;
      const paper = O.paperOf(svg.parentElement), marks = [], lines = [];
      for (const el of svg.querySelectorAll("circle, rect, path, ellipse, polygon")) {
        if (marks.length > max) break;
        if (el.closest("defs, clipPath, mask, marker, pattern, text, " + SKIP) || el.ownerSVGElement !== svg && el.ownerSVGElement.getBoundingClientRect().width < 30) continue;
        const b = el.getBoundingClientRect(); if (b.width * b.height < 9 && !(b.width > 20 || b.height > 20)) continue;
        const p = painted(el); if (!p) continue;
        const filled = p.f && p.f.a > 0.04;
        if (filled && b.width >= 2 && b.height >= 2) marks.push({ el, b, c: p.f, i: marks.length, faded: p.faded, s: p.s && p.s.a > 0.3 && p.sw >= 1 ? p.s : null });
        else if (!filled && p.s && p.s.a > 0.3 && p.sw >= 1.2) lines.push({ el, b, c: p.s, sw: p.sw, i: marks.length });
      }
      // a coloured ring around a grey core
      for (const m of marks) if (m.s) { const j = O.judge(m.c, m.s, paper); if (j.flags.includes("neutral-in-colour")) add("neutral-in-colour", m.el, null, j); }
      // pairs, bucketed on a 32 px grid
      const G = new Map(), key = (x, y) => x + "," + y;
      marks.forEach((m) => { for (let x = Math.floor(m.b.left / 32); x <= Math.floor(m.b.right / 32); x++) for (let y = Math.floor(m.b.top / 32); y <= Math.floor(m.b.bottom / 32); y++) { const k = key(x, y); (G.get(k) || G.set(k, []).get(k)).push(m); } });
      const seen = new Set();
      for (const cell of G.values()) for (let a = 0; a < cell.length; a++) for (let z = a + 1; z < cell.length; z++) {
        let u = cell[a], t = cell[z]; if (u.i > t.i) [u, t] = [t, u];
        const pk = u.i + ":" + t.i; if (seen.has(pk)) continue; seen.add(pk);
        const x0 = Math.max(u.b.left, t.b.left), x1 = Math.min(u.b.right, t.b.right), y0 = Math.max(u.b.top, t.b.top), y1 = Math.min(u.b.bottom, t.b.bottom);
        if (x1 - x0 < 1.5 || y1 - y0 < 1.5) continue;
        if (t.faded || (t.c.a >= 0.95 && !(O.lab(O.over(t.c, paper)).C < 0.02))) continue;   // an opaque coloured top simply occludes; a faded peer is rule 4
        let hit = null; for (const fx of [0.5, 0.25, 0.75]) for (const fy of [0.5, 0.25, 0.75]) { if (hit) break; const X = x0 + (x1 - x0) * fx, Y = y0 + (y1 - y0) * fy; if (inFill(u.el, X, Y) && inFill(t.el, X, Y)) hit = [X, Y]; }
        if (!hit) continue;
        // everything painted at that point, bottom to top: the depth of translucent layers
        const stack = cell.filter((m) => m.i <= t.i && m.b.left <= hit[0] && m.b.right >= hit[0] && m.b.top <= hit[1] && m.b.bottom >= hit[1] && inFill(m.el, hit[0], hit[1]));
        let below = paper; stack.filter((m) => m !== t).forEach((m) => (below = O.over(m.c, below)));
        const j = O.judge(t.c, Object.assign({}, u.c, { a: 1, r: below.r, g: below.g, b: below.b }), paper);
        // more than two translucent layers, of more than one hue (a same-hue pile only reads denser)
        const tl = stack.filter((m) => m.c.a < 0.95), depth = tl.length, hs = tl.map((m) => O.lab(m.c)).filter((k) => k.C > 0.03).map((k) => k.h);
        const tl0 = O.lab(t.c), plate = tl0.C < 0.012 && tl0.L > 0.93;
        if (depth > 2 && !plate && hs.some((h) => hueGap(h, hs[0]) > 25) && !j.flags.includes("muddy")) j.flags.push("deep-stack");
        // the under colour as the reader sees it (its own colour + alpha) decides blend / muddy
        const j2 = O.judge(t.c, u.c, paper); j2.flags.forEach((f) => { if (!j.flags.includes(f) && f !== "alpha-stack") j.flags.push(f); });
        if (j2.flags.includes("alpha-stack")) j.flags.push("alpha-stack");
        j.flags.filter((f) => f !== "grey-under-colour").forEach((f) => add(f, t.el, u.el, j, { depth }));
      }
      // lines over points: a stroked path painted after a point whose centre it crosses
      for (const ln of lines) { if (o.lines === false) break; const lc = O.lab(O.over(ln.c, paper)); if (lc.C < 0.02 || O.dE(O.over(ln.c, paper), paper) < 0.03) continue;
        for (const m of marks) { if (m.i >= ln.i || m.b.width > 16 || m.b.height > 16 || m.b.width < 3) continue;
          if (m.b.right < ln.b.left || m.b.left > ln.b.right || m.b.bottom < ln.b.top || m.b.top > ln.b.bottom) continue;
          const mc = O.lab(O.over(m.c, paper)); if (hueGap(mc.h, lc.h) < 20 && m.el.closest("g") === ln.el.closest("g")) continue;   // a line through its own markers in one series group
          const cx = (m.b.left + m.b.right) / 2, cy = (m.b.top + m.b.bottom) / 2, q = m.b.width / 4;
          if ([[0, 0], [q, 0], [-q, 0], [0, q], [0, -q]].some(([dx, dy]) => inStroke(ln.el, cx + dx, cy + dy) && inFill(m.el, cx + dx, cy + dy))) { add("line-over-point", ln.el, m.el, null); break; } } }
    }
    /* HTML: a background inside a coloured ancestor (track + fill, chip on a tint, highlight on a highlight) */
    if (o.html !== false) for (const el of root.querySelectorAll("*")) {
      if (el instanceof SVGElement || el.closest(SKIP)) continue;
      const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") continue;
      const c = O.rgb(cs.backgroundColor); if (c.a < 0.04) continue;
      const b = el.getBoundingClientRect(); if (b.width < 4 || b.height < 3 || b.width * b.height < 24) continue;
      // a ring drawn as a spread box-shadow around a grey body
      const ringM = cs.boxShadow && cs.boxShadow.match(/((?:rgba?|color|oklab|oklch)\([^)]*\)) 0px 0px 0px ([\d.]+)px/);
      if (ringM && +ringM[2] >= 1) { const rc = O.rgb(ringM[1]), pp = O.paperOf(el.parentElement || el);
        // the ringed body and the parts inside it (a grey bar in a coloured ring)
        for (const part of [el, ...el.children]) { const pc = part === el ? c : O.rgb(getComputedStyle(part).backgroundColor); if (pc.a < 0.5) continue;
          const j = O.judge(Object.assign({}, pc, { a: 1 }), rc, pp); if (j.flags.includes("neutral-in-colour")) { add("neutral-in-colour", part, el, j); break; } } }
      // a translucent overlay (positioned) over coloured siblings: a wash laid across cells
      if (c.a < 0.95 && (cs.position === "absolute" || cs.position === "fixed") && el.parentElement) {
        const pp = O.paperOf(el.parentElement), seenK = new Set();
        const z = (e) => +getComputedStyle(e).zIndex || 0;
        for (const s of el.parentElement.children) { if (s === el || (el.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING && z(s) >= z(el)) || z(s) > z(el)) continue; const sb = s.getBoundingClientRect();
          if (sb.right <= b.left || sb.left >= b.right || sb.bottom <= b.top || sb.top >= b.bottom) continue;
          const sc = O.rgb(getComputedStyle(s).backgroundColor); if (sc.a < 0.5) continue;
          const j = O.judge(c, sc, pp); j.flags.forEach((f) => { if (!seenK.has(f)) { seenK.add(f); add(f, el, s, j); } }); } }
      let op = 1, u = null, ue = null;
      for (let e = el.parentElement, n = 0; e && n < 8; e = e.parentElement, n++) { const k = O.rgb(getComputedStyle(e).backgroundColor); if (k.a > 0.04) { u = k; ue = e; break; } }
      // a themed preview (its own data-theme) is a page of its own, not a part laid on the surface around it
      if (!u || el.hasAttribute("data-theme") || el.closest("[data-theme]") !== ue.closest("[data-theme]")) continue;
      for (let e = el; e && e !== ue.parentElement; e = e.parentElement) op *= +getComputedStyle(e).opacity; if (op < 0.1) continue;
      // the paper is what lies under the coloured ancestor (the page or the panel), so the top's own colour reads as on paper
      const paper = O.paperOf(ue.parentElement || ue), top = Object.assign({}, c, { a: c.a * op }), ub = ue.getBoundingClientRect();
      // a fill inside a track: a bar-shaped parent, the child as tall and starting at its left edge
      const track = ub.width >= ub.height * 3 && ub.height <= 24 && b.height >= ub.height * 0.6 && Math.abs(b.left - ub.left) < 3;
      const j = O.judge(top, u, paper, { nested: track });
      j.flags.forEach((f) => add(f, el, ue, j));
    }
    return out;
  };

  /* ---------------------------------------------------------------- DOM helpers */
  O.lift = (el, on = true, c) => { el.classList.toggle("ov-lift", !!on); if (c) el.style.setProperty("--ov-c", c); return el; };
  O.under = (line, marks) => { if (line && marks && marks.parentNode) marks.parentNode.insertBefore(line, marks); return line; };

  global.Overlap = O;
})(window);
