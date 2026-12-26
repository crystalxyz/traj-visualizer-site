/* Slim charts: distributions, on charts-core.js — histogram (with a box above it), box plot, violin, strip /
   beeswarm, ridgeline, ECDF, density, raincloud and Q–Q plot. Loaded after charts-core.js; charts-rel.js builds on
   the helpers it leaves in Charts.dist. Options per type: README-dist-rel.md.

   The look every type here shares: no frame, a pale grid, smooth curves over a soft vertical shade, light
   translucent fills with a slightly stronger edge of the same hue, marks that float in once on first view, hover
   that lights the group under the pointer, and boxes drawn the classic way (§11). */
(function () {
  "use strict";
  const C = window.Charts;
  if (!C) throw new Error("charts-dist.js needs charts-core.js first");
  const { el, esc, clamp } = C;
  const L = (v) => C.label(v);
  const acc = (f, dflt) => (f == null ? dflt : typeof f === "function" ? f : (d) => d[f]);
  const num = (v) => (v == null || v === "" || Number.isNaN(+v) ? null : +v);

  /* ================================================================ statistics */
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const mean = (a) => (a.length ? sum(a) / a.length : NaN);
  const sd = (a) => { const m = mean(a); return Math.sqrt(sum(a.map((v) => (v - m) ** 2)) / Math.max(1, a.length - 1)); };
  const sorted = (a) => a.slice().sort((x, y) => x - y);
  const qs = (s, p) => { if (!s.length) return NaN; const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
  const quantile = (a, p) => qs(sorted(a), p);
  // the five numbers a box shows: P10 · P25 · median · P75 · P90, or min … max with whisker: "minmax"
  const five = (a, whisker = "p10") => { const s = sorted(a); return whisker === "minmax" ? [s[0], qs(s, 0.25), qs(s, 0.5), qs(s, 0.75), s[s.length - 1]] : [0.1, 0.25, 0.5, 0.75, 0.9].map((p) => qs(s, p)); };
  // Silverman's rule of thumb, never zero
  const bandwidth = (a) => { const s = sorted(a), iqr = qs(s, 0.75) - qs(s, 0.25), d = sd(a) || 1; return Math.max(1e-6, 0.9 * Math.min(d, (iqr || d) / 1.34) * Math.pow(a.length, -0.2)); };
  // Gaussian kernel density on n points. With cut: [lo, hi] (a bounded measure such as a 0–1 score) values are
  // reflected at the ends, so the curve does not leak past them and stays honest near 0 and 1
  function kde(a, { lo, hi, n = 96, bw, adjust = 1, cut } = {}) {
    const h = (bw || bandwidth(a)) * adjust, s = sorted(a);
    lo = lo ?? (cut ? cut[0] : s[0] - 2.5 * h); hi = hi ?? (cut ? cut[1] : s[s.length - 1] + 2.5 * h);
    const src = cut ? s.concat(s.map((v) => 2 * cut[0] - v), s.map((v) => 2 * cut[1] - v)) : s;
    const k = 1 / (a.length * h * Math.sqrt(2 * Math.PI)), out = [];
    for (let i = 0; i < n; i++) {
      const x = lo + ((hi - lo) * i) / (n - 1); let d = 0;
      if (!cut || (x >= cut[0] - 1e-9 && x <= cut[1] + 1e-9)) for (const v of src) { const u = (x - v) / h; if (u > -4 && u < 4) d += Math.exp(-0.5 * u * u); }
      out.push([x, d * k]);
    }
    return out;
  }
  const niceStep = (raw) => { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
  // histogram bins on nice edges (Freedman–Diaconis width, 5–30 bins); each keeps its rows
  function bins(vals, { lo, hi, count } = {}) {
    const s = sorted(vals); lo = lo ?? s[0]; hi = hi ?? s[s.length - 1];
    const fd = 2 * (qs(s, 0.75) - qs(s, 0.25)) * Math.pow(s.length, -1 / 3);
    const want = count || clamp(Math.round((hi - lo) / (fd || (hi - lo) / 10 || 1)), 5, 30);
    const step = niceStep((hi - lo) / want), b0 = Math.floor(lo / step + 1e-9) * step, nb = Math.max(1, Math.ceil((hi - b0) / step - 1e-9));
    const out = Array.from({ length: nb }, (_, i) => ({ x0: +(b0 + i * step).toFixed(10), x1: +(b0 + (i + 1) * step).toFixed(10), n: 0, idx: [] }));
    vals.forEach((v, i) => { const k = clamp(Math.floor((v - b0) / step + 1e-9), 0, nb - 1); out[k].n++; out[k].idx.push(i); });
    return out;
  }
  const ecdf = (a) => { const s = sorted(a); return s.map((v, i) => [v, (i + 1) / s.length]); };
  // inverse of the standard normal CDF (Acklam), for a Q–Q plot against a normal curve
  function qnorm(p) {
    const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924],
      b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857],
      c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878],
      d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742], pl = 0.02425;
    const tail = (q) => (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    if (p < pl) return tail(Math.sqrt(-2 * Math.log(p)));
    if (p > 1 - pl) return -tail(Math.sqrt(-2 * Math.log(1 - p)));
    const q = p - 0.5, r = q * q; return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  // beeswarm: each value a dot of radius r at its x, stacked outward from the centre line without overlap.
  // side: "both" | "down" | "up"; a dot that would leave its lane (maxOff) is held at the lane's edge
  function swarm(xs, r, { side = "both", maxOff = Infinity } = {}) {
    const order = xs.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]), placed = [], ys = new Array(xs.length), gap = 2 * r + 0.8, d2 = gap * gap;
    let from = 0;
    for (const [x, i] of order) {
      while (from < placed.length && placed[from][0] < x - gap) from++;
      const near = placed.slice(from);
      let best = 0;
      if (near.length) {
        const cand = [0]; near.forEach(([px, py]) => { const dy = Math.sqrt(Math.max(0, d2 - (px - x) ** 2)); cand.push(py + dy, py - dy); });
        const ok = cand.filter((y) => (side === "both" || (side === "up" ? y <= 0.01 : y >= -0.01)) && near.every(([px, py]) => (px - x) ** 2 + (py - y) ** 2 >= d2 - 0.01));
        ok.sort((p, q) => Math.abs(p) - Math.abs(q)); best = ok.length ? ok[0] : 0;
      }
      ys[i] = clamp(best, -maxOff, maxOff); placed.push([x, ys[i]]);
    }
    return ys;
  }
  // a seeded generator for jitter, so dots keep their place across redraws
  const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

  /* ================================================================ paths */
  // monotone cubic segments through points sorted by their first coordinate; kept as segments so a side can be
  // walked backwards (the left half of a violin)
  function monoSegs(P) {
    const n = P.length; if (n < 2) return [];
    const m = [], t = [];
    for (let i = 0; i < n - 1; i++) { const dx = P[i + 1][0] - P[i][0]; m.push(dx ? (P[i + 1][1] - P[i][1]) / dx : 0); }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) { const h0 = P[i][0] - P[i - 1][0], h1 = P[i + 1][0] - P[i][0]; t[i] = m[i - 1] * m[i] <= 0 || !h0 || !h1 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / m[i - 1] + (h1 + 2 * h0) / m[i]); }
    const segs = [];
    for (let i = 0; i < n - 1; i++) { const [x0, y0] = P[i], [x1, y1] = P[i + 1], h = (x1 - x0) / 3; segs.push([[x0, y0], [x0 + h, y0 + t[i] * h], [x1 - h, y1 - t[i + 1] * h], [x1, y1]]); }
    return segs;
  }
  const f2 = (v) => +v.toFixed(2);
  // segments to path data; swap: the points are [y, x] (a curve over y), reverse: walk from the end
  function segPath(segs, { swap = false, reverse = false, move = true } = {}) {
    const p = (q) => (swap ? `${f2(q[1])},${f2(q[0])}` : `${f2(q[0])},${f2(q[1])}`);
    const S = reverse ? segs.slice().reverse().map(([a, b, c2, d]) => [d, c2, b, a]) : segs;
    if (!S.length) return "";
    return (move ? "M" : "L") + p(S[0][0]) + S.map(([, b, c2, d]) => "C" + p(b) + " " + p(c2) + " " + p(d)).join("");
  }
  // a step polyline with its corners rounded a little (ECDF)
  function roundSteps(V, r0 = 3) {
    return V.map((p, i) => { if (!i) return `M${f2(p[0])},${f2(p[1])}`; if (i === V.length - 1) return `L${f2(p[0])},${f2(p[1])}`;
      const a = V[i - 1], c2 = V[i + 1], la = Math.hypot(p[0] - a[0], p[1] - a[1]), lc = Math.hypot(c2[0] - p[0], c2[1] - p[1]), r = Math.min(r0, la / 2, lc / 2);
      if (r < 0.4) return `L${f2(p[0])},${f2(p[1])}`;
      const p1 = [p[0] + ((a[0] - p[0]) * r) / la, p[1] + ((a[1] - p[1]) * r) / la], p2 = [p[0] + ((c2[0] - p[0]) * r) / lc, p[1] + ((c2[1] - p[1]) * r) / lc];
      return `L${f2(p1[0])},${f2(p1[1])}Q${f2(p[0])},${f2(p[1])} ${f2(p2[0])},${f2(p2[1])}`; }).join("");
  }

  /* ================================================================ shared pieces */
  // groups from long data: spec.by (+ spec.series for order, labels, colours); sets the chart's series when absent
  function groups(c) {
    const by = c.spec.by ? acc(c.spec.by) : () => "_", map = new Map();
    (c.data || []).forEach((d) => { const k = String(by(d)); if (!map.has(k)) map.set(k, []); map.get(k).push(d); });
    if (!c.chart.series.length) c.chart.setSeries([...map.keys()].map((k) => ({ key: k, label: k === "_" ? (c.spec.title || "") : k })));
    return c.chart.series.map((s) => ({ key: String(s.key), label: L(s.label ?? s.key), rows: map.get(String(s.key)) || [], color: c.color(s.key) })).filter((g) => g.rows.length && !c.hidden(g.key));
  }
  const keyOf = (c) => acc(c.spec.key, (d) => d.id);
  // a value axis: a given domain is used as it is; otherwise the data's extent, padded a little
  const valAxis = (A, ext, pad = 0.04) => (A.domain ? { type: "linear", nice: false, ...A, pad: 0 } : { type: "linear", pad, ...A, domain: ext });
  const fmtOf = (c, A, sc) => (v) => (A.format ? C.fmt(v, A.format) : sc ? sc.fmt(v) : C.fmt(v));
  // a short note in the tooltip, muted
  const tl = (s) => `<div class="ch-tl" style="margin-top:4px">${esc(s)}</div>`;
  // marks float up into place, left to right, the whole field within ~0.5 s (first view only)
  function floatIn(c, nodes, order, span = 480) {
    if (!c.animate || !nodes.length) return;
    const ks = nodes.map(order), lo = Math.min(...ks), hi = Math.max(...ks);
    nodes.forEach((n, i) => n.animate([{ transform: "translateY(8px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 560, delay: hi > lo ? ((ks[i] - lo) / (hi - lo)) * span : 0, easing: C.EASE, fill: "backwards" }));
  }
  // a shape grows out of its baseline or centre (violins, clouds); scaleY keeps no corner to squash
  function grow(c, node, { origin = "50% 100%", delay = 0, dur = 760 } = {}) {
    if (!c.animate) return;
    node.style.transformBox = "fill-box"; node.style.transformOrigin = origin;
    node.animate([{ transform: "scaleY(0)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: dur, delay, easing: C.EASE, fill: "backwards" });
  }

  /* ---------------------------------------------------------------- the box drawer (§11, classic and calm)
     Horizontal: a thin whisker from P10 to P90 (or min–max), a short cap across each end exactly as tall as the
     box, the box from P25 to P75 as a rounded rectangle (radius ≈ 30% of its height, ≤ 4 px) on a light
     translucent tint with a slightly stronger edge, the median one short segment across it — no cross, no dot.
     Vertical boxes are the same turned 90°. style: "classic" (default) · "soft" (a fuller fill, no caps, no edge)
     · "minimal" (a thin line, a thicker middle half and a small gap at the median). */
  function boxMarkup({ orient = "h", q, S, at, th = 12, style = "classic" }) {
    const [a, b, m, c2, d] = q.map(S), h = th / 2, rx = Math.min(4, th * 0.3), lo = Math.min(b, c2), len = Math.max(2, Math.abs(c2 - b));
    const H = orient === "h", ln = (x1, y1, x2, y2, k) => (H ? `<line class="${k}" x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}"/>` : `<line class="${k}" x1="${f2(y1)}" y1="${f2(x1)}" x2="${f2(y2)}" y2="${f2(x2)}"/>`);
    if (style === "minimal") { const g = Math.min(2.5, len / 4), m0 = Math.min(m - g, m + g), m1 = Math.max(m - g, m + g); return ln(a, at, d, at, "wh") + ln(lo, at, m0, at, "iq") + ln(m1, at, lo + len, at, "iq"); }
    const rect = H ? `<rect class="bx" x="${f2(lo)}" y="${f2(at - h)}" width="${f2(len)}" height="${th}" rx="${rx}"/>` : `<rect class="bx" y="${f2(lo)}" x="${f2(at - h)}" height="${f2(len)}" width="${th}" rx="${rx}"/>`;
    return ln(a, at, b, at, "wh") + ln(c2, at, d, at, "wh") + (style === "classic" ? ln(a, at - h, a, at + h, "cap") + ln(d, at - h, d, at + h, "cap") : "") + rect + ln(m, at - h + 1.6, m, at + h - 1.6, "md");
  }
  function boxG(c, parent, o) {
    const g = el("g", { class: `c2-box ${o.style || "classic"}`, style: `--c:${o.color}`, "data-a": o.q[1], "data-b": o.q[3] }, parent);
    g.innerHTML = boxMarkup(o);
    return g;
  }
  const boxTip = (title, q, n, F) => C.tipHTML(title, [[null, "P90", F(q[4])], [null, "P75", F(q[3])], [null, C.t("Median", "中位数"), F(q[2]), true], [null, "P25", F(q[1])], [null, "P10", F(q[0])]], `n = ${n}`);

  /* ---------------------------------------------------------------- a locked range (§11: the lock outlives the pointer)
     A click on a box (or a histogram bin) locks its range in the chart's selection: a band with a soft edge and a
     handle at each end, everything outside dimmed, the chip "Score 0.41–0.66 · Clear". Only Esc, the chip's Clear,
     a click on empty space (in the plot or its block) or a second click on the same box releases it. The chip's row is
     kept, with a quiet hint, while nothing is locked, so a lock never moves the plot. Hovering a box previews its middle
     half much more faintly (≈ .05 against ≈ .15), so a preview never reads as the selection. */
  function lockable(c, o) {
    // o = { axis: "x" | "y", scale, field (name, for the chip and for sharing), vf (row → value), rows, label, extent }
    const chart = c.chart, sel = chart.selection, src = "lock:" + o.field, key = keyOf(c), F = o.fmt;
    chart.lockHint = o.hint || C.t("Drag across or click to keep a range · Esc releases it", "拖过一段或点击可保留范围 · Esc 释放");
    const mine = () => sel.range && sel.source === src;
    const keysIn = (lo, hi) => o.rows.filter((d) => { const v = num(o.vf(d)); return v != null && v >= lo && v <= hi; }).map((d) => String(key(d)));
    const label = (lo, hi) => `${o.label} ${F(lo)}–${F(hi)}`;
    const set = (lo, hi) => sel.set(keysIn(lo, hi), { range: [lo, hi], source: src, label: label(lo, hi) });
    const toggle = (lo, hi) => { if (mine() && Math.abs(sel.range[0] - lo) < 1e-9 && Math.abs(sel.range[1] - hi) < 1e-9) sel.clear(); else set(lo, hi); };
    const X = o.axis === "x", s = o.scale, len = X ? c.h : c.w;
    const pv = el("g", { class: "c2-pv" }, c.under), bandG = el("g", { class: "c2-lockg" }, c.under), top = el("g", { class: "c2-handles" }, c.over);
    const rect = (a, z, cls) => { const p0 = s(a), p1 = s(z); return X ? `<rect class="${cls}" x="${f2(Math.min(p0, p1))}" y="-4" width="${f2(Math.abs(p1 - p0))}" height="${f2(len + 4)}" rx="8"/>` : `<rect class="${cls}" y="${f2(Math.min(p0, p1))}" x="0" height="${f2(Math.abs(p1 - p0))}" width="${f2(len)}" rx="8"/>`; };
    const hd = (end, v) => { const p = s(v), mid = len / 2; return X ? `<g class="c2-hd x" data-end="${end}"><line class="hit" x1="${f2(p)}" x2="${f2(p)}" y1="-4" y2="${len}"/><line class="ed" x1="${f2(p)}" x2="${f2(p)}" y1="0" y2="${len - 4}"/><rect class="kn" x="${f2(p - 3.5)}" y="${f2(mid - 12)}" width="7" height="24" rx="3.5"/></g>`
      : `<g class="c2-hd y" data-end="${end}"><line class="hit" y1="${f2(p)}" y2="${f2(p)}" x1="0" x2="${len}"/><line class="ed" y1="${f2(p)}" y2="${f2(p)}" x1="4" x2="${len - 4}"/><rect class="kn" y="${f2(p - 3.5)}" x="${f2(mid - 12)}" height="7" width="24" rx="3.5"/></g>`; };
    const [e0, e1] = o.extent || s.domain;
    const paint = (r) => { bandG.innerHTML = r ? rect(Math.max(r[0], e0), Math.min(r[1], e1), "c2-lock") : ""; top.innerHTML = r ? hd("lo", Math.max(r[0], e0)) + hd("hi", Math.min(r[1], e1)) : ""; };
    paint(mine() ? sel.range : null);
    // a drag along the value axis (with Gesture loaded) keeps the range it crosses: the band follows the pointer, the
    // selection catches up every ~120 ms; a press that does not move still clicks (a box pins, empty space releases)
    chart._lock = { c, X, s, e0, e1, set, paint };
    if (!chart._lockDrag && window.Gesture) chart._lockDrag = window.Gesture.drag(chart.svg, {
      start(e) { const L = chart._lock; if (!L || L.c !== chart.frame || e.target.closest(".c2-hd, .ch-li, button")) return null; const r = chart.svg.getBoundingClientRect(), m = L.c.m;
        const at = (ev) => clamp(L.s.invert(L.X ? ev.clientX - r.left - m.l : ev.clientY - r.top - m.t), Math.min(L.e0, L.e1), Math.max(L.e0, L.e1)); return { L, at, v0: at(e), tm: 0 }; },
      move(q, dx, dy, e) { const v = q.at(e); q.r = [Math.min(q.v0, v), Math.max(q.v0, v)]; C.tip.hide(); if (chart.pinState) chart.unpin(); q.L.paint(q.r);
        if (!q.tm) q.tm = setTimeout(() => { q.tm = 0; q.L.set(q.r[0], q.r[1]); }, 120); },
      end(q) { clearTimeout(q.tm); if (q.r && q.r[1] > q.r[0]) q.L.set(q.r[0], q.r[1]); },
    });
    // handles: band and handles follow the pointer every frame; the selection (dimming, chip) catches up every ~120 ms
    top.addEventListener("pointerdown", (e) => {
      const h = e.target.closest(".c2-hd"); if (!h || !mine()) return;
      e.preventDefault(); e.stopPropagation(); C.tip.hide(); top.setPointerCapture(e.pointerId);
      const end = h.dataset.end, R = c.root.getBoundingClientRect(); let r = sel.range.slice(), raf = 0, last = e, tm = 0;
      const step = () => { raf = 0; const v = clamp(s.invert((X ? last.clientX - R.left : last.clientY - R.top)), e0, e1); r = end === "lo" ? [Math.min(v, r[1]), r[1]] : [r[0], Math.max(v, r[0])]; paint(r);
        if (!tm) tm = setTimeout(() => { tm = 0; set(r[0], r[1]); }, 120); };
      const mv = (m) => { last = m; if (!raf) raf = requestAnimationFrame(step); };
      top.addEventListener("pointermove", mv);
      top.addEventListener("pointerup", () => { top.removeEventListener("pointermove", mv); cancelAnimationFrame(raf); clearTimeout(tm); set(r[0], r[1]); }, { once: true });
    });
    const on = (lo, hi) => !!(mine() && Math.abs(sel.range[0] - lo) < 1e-9 && Math.abs(sel.range[1] - hi) < 1e-9);
    return {
      toggle, keysIn, mine, set, on,
      // a box's pinned card offers the lock (the box pins on click like every other mark)
      boxAct: (lo, hi) => ({ label: on(lo, hi) ? C.t("Release the middle half", "释放中间一半") : C.t("Keep the middle half", "保留中间一半"), run: () => toggle(lo, hi) }),
      // a box (or bin) node becomes a lock trigger with a faint hover preview
      // o.click: false keeps the hover preview only (the mark's click pins its card, and the card offers the lock)
      trigger(node, lo, hi, o = {}) {
        node.classList.add("c2-trig");
        if (mine() && Math.abs(sel.range[0] - lo) < 1e-9 && Math.abs(sel.range[1] - hi) < 1e-9) node.classList.add("locked");
        node.addEventListener("pointerenter", () => { if (c.chart.pinState) return; if (!node.classList.contains("locked")) pv.innerHTML = rect(lo, hi, "c2-pvb"); });
        node.addEventListener("pointerleave", () => (pv.innerHTML = ""));
        if (o.click !== false) node.addEventListener("click", (e) => { e.stopPropagation(); pv.innerHTML = ""; C.tip.hide(); toggle(lo, hi); });
      },
      // a click on empty plot area releases it
      emptyArea(hit) { hit.addEventListener("click", () => { if (mine()) sel.clear(); }); },
    };
  }
  // per chart, once: redraw when the selection's range changes (the band moves with it), and Esc releases it anywhere
  function wireSel(c) {
    const chart = c.chart; if (chart._c2wired) return; chart._c2wired = true;
    let lastR = "";
    chart.selection.on((sel) => { const r = sel.range ? sel.source + sel.range.join() : ""; if (r !== lastR && chart.el.isConnected) { lastR = r; chart.draw("redraw"); } });
    addEventListener("keydown", (e) => { if (e.key !== "Escape" || !chart.el.isConnected || !chart.selection.active() || document.querySelector(".pop, .ch-menu")) return; chart.selection.clear(); }, true);
    // a click on empty space in the chart's block releases it too; the plot, the chip and controls handle their own clicks
    const block = chart.el.closest(".ph-body, .card, .panel") || chart.el.parentElement;
    if (block) block.addEventListener("click", (e) => { if (!chart.el.isConnected || !chart.selection.active() || e.target.closest(".ch-svg, .ch-selchip, .ch-legend, button, a, input, select, label, textarea, summary, [role=button], [tabindex], [contenteditable]")) return; chart.selection.clear(); });
  }
  // a transparent plot-sized rect under the marks, for "click empty area" and hover
  // dark pages: warm hues laid translucently over navy turn brown (§4), so area fills there are near-solid pastels
  const dark = () => document.documentElement.dataset.theme === "dark";
  const hitRect = (c, parent) => el("rect", { class: "c2-hitbg", x: 0, y: 0, width: c.w, height: c.h, fill: "transparent" }, parent || c.under);

  /* A group's item mark: a soft dot, or — when the chart has a style store (spec.styles, see Charts.styles in
     charts-rel.js) — the group's own marker: its shape or logo in its colour, following the page's point style
     (soft / rings / logo). Past ~60 items logos are drawn as shapes. Returns the node to attach a mark to. */
  // r: the dot's radius; R: its visible radius from Charts.dotR (a marker is drawn 1.3 × r when only r is given)
  function dot(c, parent, { x, y, r, R, g, gi, cls = "c2-dot" }) {
    const spec = c.spec;
    if (spec.styles && C.rel) {
      const st = C.styles(spec.styles, spec.styleDefaults || {}); C.rel.wireStyles(c);
      ["rings", "solid"].forEach((k) => c.svg.classList.toggle("c2-pts-" + k, (spec.pointStyle || st.pointStyle()) === k));
      const noLogo = (c.data || []).length > (spec.logoMax || 60);
      // the reader asked for logos but there are too many items for badges: say so once, so the choice never looks ignored
      if (noLogo && !c._logoNote && st.pointStyle() === "logo") { c._logoNote = true; c.text(c.w, -10, C.t(`${(c.data || []).length} items: logos are drawn as each model's shape past ${spec.logoMax || 60}`, `${(c.data || []).length} 个：超过 ${spec.logoMax || 60} 个时 logo 改画成各模型的形状`), { cls: "ch-note", anchor: "end" }); }
      return C.rel.marker(c, parent, { x, y, g: g.key, gi: gi ?? 0, st, size: R ?? r * 1.3, noLogo, cls: "c2-sdot" });
    }
    return el("circle", { cx: f2(x), cy: f2(y), r: R ?? r, class: cls, style: `--c:${g.color}` }, parent);
  }
  // the x of a dot or a marker group (for left-to-right intros)
  const xOf = (n) => +(n.getAttribute("cx") ?? (n.getAttribute("transform") || "translate(0").match(/translate\(([-\d.]+)/)[1]);
  C.dist = { dot, xOf, sum, mean, sd, quantile, five, bandwidth, kde, bins, ecdf, qnorm, swarm, seeded, hash, monoSegs, segPath, roundSteps, groups, keyOf, fmtOf, floatIn, grow, boxMarkup, boxG, boxTip, lockable, wireSel, hitRect, tl, acc, num };

  /* ================================================================ histogram (+ box above it) */
  // spec: x: { field, label, format, domain }, bins (count), box: true, boxStyle, whisker ("p10" | "minmax"), key, color
  const typeHistogram = {
    defaults: { grid: "y", legend: false },
    draw(c) {
      wireSel(c);
      const spec = c.spec, A = spec.x || {}, vf = acc(A.field, (d) => d.x), rows = (c.data || []).filter((d) => num(vf(d)) != null), vals = rows.map((d) => +vf(d));
      if (!vals.length) { c.empty(); return; }
      /* Cases: a long right tail (values past Q3 + 3 × IQR, at most 5% of items) folds into one "≥ v" bin beside the axis,
         so the rest keep their resolution; positive values spanning more than 1,000× get a log axis with bins even in log
         space (outliers: "keep" and log: false turn these off). Under 20 items: a strip plot says more (the note says so). */
      const s0 = sorted(vals), q1 = qs(s0, 0.25), q3 = qs(s0, 0.75), iqr = q3 - q1;
      const logAx = spec.log ?? (!A.domain && s0[0] > 0 && s0[s0.length - 1] / s0[0] > 1000);
      let hiCut = Infinity;
      if (spec.outliers !== "keep" && !logAx && !A.domain && iqr > 0) { const cut = q3 + 3 * iqr, n = vals.filter((v) => v > cut).length; if (n && n <= 0.05 * vals.length) hiCut = cut; }
      const over = vals.filter((v) => v > hiCut), inV = vals.filter((v) => v <= hiCut), T = logAx ? (v) => Math.log10(v) : (v) => v, U = logAx ? (v) => Math.pow(10, v) : (v) => v;
      const bs = bins(inV.map(T), { lo: A.domain ? A.domain[0] : undefined, hi: A.domain ? A.domain[1] : undefined, count: spec.bins }).map((b) => ({ ...b, x0: U(b.x0), x1: U(b.x1) }));
      const box = spec.box !== false, ymax = Math.max(over.length, ...bs.map((b) => b.n));
      const f = c.frame({ x: { type: logAx ? "log" : "linear", ...A, domain: [bs[0].x0, bs[bs.length - 1].x1], nice: false }, y: { domain: [0, ymax], zero: true, integer: true, label: spec.yLabel || { en: "Items", zh: "个数" }, pad: 0.04 }, top: box ? 52 : undefined, right: over.length ? 64 : undefined });
      const sx = f.x, sy = f.y, col = spec.color ? C.semColor(spec.color) : "var(--accent-fill)", F = fmtOf(c, A, sx), lab = L(A.label) || "", N = vals.length;
      const lock = lockable(c, { axis: "x", scale: sx, field: typeof A.field === "string" ? A.field : "x", vf, rows, label: lab, fmt: F, hint: C.t("Drag across or pin a bar to keep a range · Esc releases it", "拖过一段或固定柱子可保留范围 · Esc 释放") });
      lock.emptyArea(hitRect(c));
      // bins: 2 px gaps, at least 4 px tall (§5), drawn by c.bar (value end rounded, grown from the axis, each fading from it)
      const g = el("g", { class: "c2-bars" }, c.marks), r = sel(c);
      bs.forEach((b) => {
        if (!b.n) return;
        const x0 = sx(b.x0) + 1, w = Math.max(1, sx(b.x1) - sx(b.x0) - 2), h = Math.max(4, c.h - sy(b.n));
        const p = c.bar(g, { x: x0, y: c.h - h, w, h, dir: "up", color: col, cls: "c2-bin" + (r && !(b.x1 > r[0] && b.x0 < r[1]) ? " out" : ""), dur: 600 });
        c.mark(p, { label: `${F(b.x0)}–${F(b.x1)}: ${b.n}`, hot: "glow", tip: () => C.tipHTML(`${lab} ${F(b.x0)}–${F(b.x1)}`, [[col, L(spec.yLabel) || C.t("Items", "个数"), `${b.n}`], [null, C.t("Share", "占比"), `${Math.round((b.n / N) * 100)}%`]]) + tl(C.t("Click to pin; select these items from the card", "点击固定；在卡片里选中这些条目")), act: { label: C.t("Select these items", "选中这些条目"), run: () => lock.toggle(b.x0, b.x1) } });
        lock.trigger(p, b.x0, b.x1, { click: false });
      });
      // the folded tail, beside the axis, in a lighter tint, with its threshold under it
      if (over.length) { const bw = Math.min(34, Math.max(12, sx(bs[0].x1) - sx(bs[0].x0) - 2)), x0 = c.w + 14, h = Math.max(4, c.h - sy(over.length)), mxv = Math.max(...over);
        const p = c.bar(g, { x: x0, y: c.h - h, w: bw, h, dir: "up", color: col, cls: "c2-bin c2-over" + (r && !(mxv >= r[0] && hiCut <= r[1]) ? " out" : ""), dur: 600 });
        c.mark(p, { label: `≥ ${F(hiCut)}: ${over.length}`, hot: "glow", tip: () => C.tipHTML(`${lab} ≥ ${F(hiCut)}`, [[col, L(spec.yLabel) || C.t("Items", "个数"), `${over.length}`], [null, C.t("Largest", "最大"), F(mxv)]]) + tl(C.t("The long tail, folded into one bin so the others keep their detail", "长尾合并成一箱，其余各箱保持细节")), act: { label: C.t("Select these items", "选中这些条目"), run: () => lock.toggle(hiCut, mxv) } });
        lock.trigger(p, hiCut, mxv, { click: false });
        c.text(x0 + bw / 2, c.h + 17, `≥ ${F(hiCut)}`, { cls: "ch-tk", anchor: "middle" }); }
      if (logAx) c.text(c.w, -12, C.t("Log scale: values span more than 1,000×", "对数刻度：数值跨度超过 1,000 倍"), { cls: "ch-note", anchor: "end" });
      // advice for the author, not the reader: said once in the console
      if (N < 20 && !c.chart._fewSaid) { c.chart._fewSaid = true; console.info(`Charts histogram${c.chart.spec.title ? ` "${L(c.chart.spec.title)}"` : ""}: only ${N} items; a strip plot (type: "strip") shows each one.`); }
      c.reveal(g, { dir: "y", dur: 760 });
      if (box) {
        const q = five(vals, spec.whisker), bg = boxG(c, c.marks, { q, S: sx, at: -30, th: 12, color: col, style: spec.boxStyle });
        c.mark(bg, { label: C.t("Box", "箱体"), tip: () => boxTip(lab, q, N, F) + tl(BOX_HINT()), act: lock.boxAct(q[1], q[3]) });
        lock.trigger(bg, q[1], q[3], { click: false });
        c.fade(bg, { delay: 420, rise: -6 });
      }
    },
    csv: (chart) => { const A = chart.spec.x || {}, vf = acc(A.field, (d) => d.x), v = (chart.data || []).map(vf).filter((x) => num(x) != null).map(Number); return [["bin_from", "bin_to", "count"], ...bins(v, { count: chart.spec.bins }).map((b) => [b.x0, b.x1, b.n])]; },
  };
  C.register("histogram", typeHistogram);
  // the current locked range of this chart's selection, if it is a range
  const sel = (c) => (c.chart.selection.range ? c.chart.selection.range : null);
  const BOX_HINT = () => C.t("Click to pin; keep the middle half from the card", "点击固定；在卡片里保留中间一半");

  /* ================================================================ box plot: a row per group, each item a dot over its box */
  // spec: x: { field, label, format, domain }, by, series, dots: true, whisker, boxStyle, key, onItem(row)
  const typeBoxplot = {
    defaults: { grid: "x" },
    draw(c) {
      wireSel(c);
      const spec = c.spec, A = spec.x || {}, vf = acc(A.field, (d) => d.x), G = groups(c), key = keyOf(c);
      const all = G.flatMap((g) => g.rows).filter((d) => num(vf(d)) != null);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const f = c.frame({ x: valAxis(A, C.extent(all, vf)), y: { type: "band", domain: G.map((g) => g.key), padding: 0.34, outer: 0.2, format: (k) => (G.find((g) => g.key === k) || {}).label || k }, right: 50, left: 10 });
      const sx = f.x, sy = f.y, F = fmtOf(c, A, sx), lab = L(A.label) || "";
      const lock = lockable(c, { axis: "x", scale: sx, field: typeof A.field === "string" ? A.field : "x", vf, rows: all, label: lab, fmt: F, hint: C.t("Drag across to keep a range, or pin a box for its middle half · Esc releases it", "拖过一段可保留范围，固定箱体可保留中间一半 · Esc 释放") });
      lock.emptyArea(hitRect(c));
      // cases by number of groups: rows under 18 px get thinner boxes and smaller dots; under 12 px the dots and
      // the n labels go (each box's tooltip still has n); long or CJK labels are cut to the label column with the full text on hover
      const th = sy.step < 18 ? Math.max(5, sy.step * 0.5) : clamp(sy.bw * 0.42, 9, 18), tight = sy.step < 12, jit = Math.min(sy.bw * 0.9, 30);
      G.forEach((g, gi) => {
        const v = g.rows.map(vf).filter((x) => num(x) != null).map(Number), q = five(v, spec.whisker), cy = sy.mid(g.key), row = el("g", { class: "c2-row", "data-s": g.key }, c.marks);
        if (spec.dots !== false && !tight) {
          // dots sit behind the box: sized by the shared rule from the items in this row, never over 16% of the box's height
          const rnd = seeded(hash(g.key)), dots = [], R = C.dotR({ n: g.rows.length, band: jit, span: c.w, ref: th, density: 0.1 });
          g.rows.forEach((d) => { const x = num(vf(d)); if (x == null) return;
            const dt = dot(c, row, { x: sx(x), y: cy + (rnd() - 0.5) * jit, R, g, gi });
            c.mark(dt, { k: key(d), hot: "pop", label: `${key(d)}: ${F(x)}`, tip: () => C.tipHTML(String(key(d)), [[g.color, g.label, F(x), true]]) + (spec.extra ? tl(spec.extra(d)) : ""), onClick: spec.onItem ? () => spec.onItem(d) : undefined });
            dots.push(dt); });
          floatIn(c, dots, xOf, 420);
        }
        // under four items a box summarises nothing: the row shows its dots only, faded, with its n
        if (v.length < 4) { row.classList.add("c2-few"); if (!tight) c.text(c.w + 10, cy, `n = ${v.length}`, { cls: "ch-note", baseline: "central" }); return; }
        const bg = boxG(c, row, { q, S: sx, at: cy, th, color: g.color, style: spec.boxStyle });
        c.mark(bg, { s: g.key, label: `${g.label} box`, tip: () => boxTip(`${g.label} · ${lab}`, q, v.length, F) + tl(BOX_HINT()), act: lock.boxAct(q[1], q[3]) });
        lock.trigger(bg, q[1], q[3], { click: false });
        // dots under the box keep their card: a small hit circle above the box hands its pointer events to the dot
        const hits = el("g", { class: "c2-dothits" }, row);
        row.querySelectorAll(".c2-row > .ch-mark:not(.c2-box)").forEach((dt) => { const b = dt.getBBox(), m = dt.getCTM && dt.transform.baseVal.consolidate(), x = b.x + b.width / 2 + (m ? m.matrix.e : 0), y = b.y + b.height / 2 + (m ? m.matrix.f : 0);
          if (Math.abs(y - cy) > th / 2 + b.height / 2) return;
          const h = el("circle", { cx: f2(x), cy: f2(y), r: f2(Math.max(3, b.width / 2)), fill: "transparent" }, hits); h.style.cursor = "pointer";
          ["pointerenter", "pointermove", "pointerleave", "click"].forEach((t) => h.addEventListener(t, (e) => { if (t === "click") e.stopPropagation(); dt.classList.toggle("ch-hover", t !== "pointerleave"); dt.dispatchEvent(new (t === "click" ? MouseEvent : PointerEvent)(t, e)); })); });
        if (c.animate) { bg.style.transformBox = "fill-box"; bg.style.transformOrigin = "center"; bg.animate([{ transform: "scaleX(.3)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 640, delay: 80 + gi * 70, easing: C.EASE, fill: "backwards" }); }
        if (!tight) c.text(c.w + 10, cy, `n = ${v.length}`, { cls: "ch-note", baseline: "central" });
      });
      c.legend(G.length > 1 && G.length <= 6 && spec.legend !== false ? G.map((g) => ({ key: g.key, label: g.label, count: g.rows.length })) : [], { mode: "pin" });
    },
    csv: (chart) => { const sp = chart.spec, vf = acc((sp.x || {}).field, (d) => d.x), by = sp.by ? acc(sp.by) : () => "all", m = new Map();
      (chart.data || []).forEach((d) => { const v = num(vf(d)); if (v == null) return; const k = String(by(d)); if (!m.has(k)) m.set(k, []); m.get(k).push(v); });
      return [["group", "p10", "p25", "median", "p75", "p90", "n"], ...[...m].map(([k, v]) => [k, ...five(v, sp.whisker).map((x) => +x.toFixed(4)), v.length])]; },
  };
  C.register("boxplot", typeBoxplot);

  /* ================================================================ violin: one per group, with an inner box and median */
  // spec: y: { field, label, format, domain, cut: [lo, hi] }, by, series, adjust (bandwidth × adjust), fill: "gradient" | "flat", inner: "box" | "none"
  const typeViolin = {
    defaults: { grid: "y" },
    draw(c) {
      const spec = c.spec, A = spec.y || {}, vf = acc(A.field, (d) => d.y), G = groups(c);
      const all = G.flatMap((g) => g.rows).map(vf).filter((v) => num(v) != null).map(Number);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const f = c.frame({ x: { type: "band", domain: G.map((g) => g.key), padding: 0.14, format: (k) => (G.find((g) => g.key === k) || {}).label || k }, y: { ...valAxis(A, C.extent(all), 0.06), type: undefined } });
      const sx = f.x, sy = f.y, F = fmtOf(c, A, sy), lab = L(A.label) || "", [lo, hi] = sy.domain;
      const D = G.map((g) => { const v = g.rows.map(vf).filter((x) => num(x) != null).map(Number); return { ...g, v, q: five(v), d: kde(v, { lo: A.cut ? A.cut[0] : lo, hi: A.cut ? A.cut[1] : hi, n: 96, adjust: spec.adjust || 0.5, cut: A.cut }) }; });
      const dmax = Math.max(...D.flatMap((x) => x.d.map((p) => p[1]))) || 1, half = Math.min(sx.bw / 2, 74);
      if (D.length > 12) c.text(c.w, -12, C.t(`${D.length} groups: violins get thin; a box plot reads better`, `${D.length} 组：小提琴会变得很窄，箱线图更好读`), { cls: "ch-note", anchor: "end" });
      D.forEach((x, i) => {
        const cx = sx.mid(x.key), w = (d) => (d / dmax) * half, g = el("g", { class: "c2-vio", "data-s": x.key, style: `--c:${x.color}` }, c.marks);
        // the outline: a monotone curve over y down the right side, the same mirrored back up the left
        const P = x.d.map(([v, d]) => [sy(v), w(d)]).sort((a, b) => a[0] - b[0]);
        const right = monoSegs(P.map(([y, ww]) => [y, cx + ww])), left = monoSegs(P.map(([y, ww]) => [y, cx - ww]));
        const d = segPath(right, { swap: true }) + segPath(left, { swap: true, reverse: true, move: false }) + "Z";
        // the house default (user pick B): detailed bandwidth (× .5) and a flat fill; fill: "gradient" for the soft shade
        const fill = dark() ? `fill:${x.color};fill-opacity:.86` : spec.fill !== "gradient" ? `fill:${x.color};fill-opacity:.42` : `fill:${c.gradient(x.color, { horizontal: true, stops: [[0, 0.3], [0.5, 0.62], [1, 0.3]] })}`;
        const body = el("path", { d, class: "c2-vbody", style: fill }, g);
        c.mark(g, { s: x.key, label: x.label, tip: () => boxTip(`${x.label} · ${lab}`, x.q, x.v.length, F) });
        grow(c, body, { origin: "50% 50%", delay: i * 90 });
        if (spec.inner !== "none" && half >= 9) {
          const iw = clamp(half * 0.2, 5, 10), q = x.q.map(sy), inner = el("g", { class: "c2-vin" }, g);
          inner.innerHTML = `<line class="wh" x1="${f2(cx)}" x2="${f2(cx)}" y1="${f2(q[0])}" y2="${f2(q[4])}"/><rect class="bx" x="${f2(cx - iw / 2)}" y="${f2(q[3])}" width="${f2(iw)}" height="${f2(Math.max(2, q[1] - q[3]))}" rx="${f2(Math.min(4, iw * 0.3))}"/><line class="md" x1="${f2(cx - iw / 2 + 1)}" x2="${f2(cx + iw / 2 - 1)}" y1="${f2(q[2])}" y2="${f2(q[2])}"/>`;
          c.fade(inner, { delay: 520 + i * 90, rise: 0 });
        }
      });
      c.legend(D.length > 1 && D.length <= 6 && spec.legend !== false ? D.map((x) => ({ key: x.key, label: x.label, count: x.v.length })) : [], { mode: "pin" });
    },
    csv: (chart) => boxCSV(chart, (chart.spec.y || {}).field, (d) => d.y),
  };
  C.register("violin", typeViolin);
  function boxCSV(chart, field, dflt) { const sp = chart.spec, vf = acc(field, dflt), by = sp.by ? acc(sp.by) : () => "all", m = new Map();
    (chart.data || []).forEach((d) => { const v = num(vf(d)); if (v == null) return; const k = String(by(d)); if (!m.has(k)) m.set(k, []); m.get(k).push(v); });
    return [["group", "p10", "p25", "median", "p75", "p90", "n"], ...[...m].map(([k, v]) => [k, ...five(v).map((x) => +x.toFixed(4)), v.length])]; }

  /* ================================================================ strip plot / beeswarm: every item a dot */
  // spec: x: { field, label, format, domain }, by, series, mode: "swarm" | "jitter", r (dot radius), key, extra(row) (a tooltip line), onItem(row)
  const typeStrip = {
    defaults: { grid: "x" },
    draw(c) {
      const spec = c.spec, A = spec.x || {}, vf = acc(A.field, (d) => d.x), G = groups(c), key = keyOf(c);
      const all = G.flatMap((g) => g.rows).filter((d) => num(vf(d)) != null);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const f = c.frame({ x: valAxis(A, C.extent(all, vf), 0.03), y: { type: "band", domain: G.map((g) => g.key), padding: 0.1, outer: 0.05, format: (k) => (G.find((g) => g.key === k) || {}).label || k }, right: 50, left: 10 });
      const sx = f.x, sy = f.y, F = fmtOf(c, A, sx), dots = [];
      G.forEach((g, gi) => {
        const cy = sy.mid(g.key), rows = g.rows.filter((d) => num(vf(d)) != null), xs = rows.map((d) => sx(+vf(d))), row = el("g", { class: "c2-row", "data-s": g.key }, c.marks);
        el("rect", { class: "c2-lane", x: -4, y: f2(sy(g.key)), width: f2(c.w + 8), height: f2(sy.bw), rx: Math.min(10, sy.bw / 3) }, row);
        // the shared size rule from this row's items and its height (spec.r fixes it)
        const R = spec.r ? spec.r * 1.3 : C.dotR({ n: rows.length, band: sy.bw, span: c.w, density: 0.12, max: 5 }), r = R + 0.3;
        const ys = spec.mode === "jitter" || sy.bw < 4 * r + 6 ? rows.map((d) => (seeded(hash(key(d)))() - 0.5) * Math.max(0, sy.bw - 2 * r - 4)) : swarm(xs, r, { maxOff: sy.bw / 2 - r - 1 });
        const md = quantile(rows.map((d) => +vf(d)), 0.5), ml = el("line", { class: "c2-med", x1: f2(sx(md)), x2: f2(sx(md)), y1: f2(sy(g.key) + 4), y2: f2(sy(g.key) + sy.bw - 4), style: `--c:${g.color}` }, row);
        c.mark(ml, { tip: () => C.tipHTML(g.label, [[g.color, C.t("Median", "中位数"), F(md), true]], `n = ${rows.length}`) });
        rows.forEach((d, i) => { const p = dot(c, row, { x: xs[i], y: cy + ys[i], R, g, gi });
          c.mark(p, { k: key(d), hot: "pop", label: `${key(d)}: ${F(+vf(d))}`, tip: () => C.tipHTML(String(key(d)), [[g.color, g.label, F(+vf(d)), true]]) + (spec.extra ? tl(spec.extra(d)) : ""), onClick: spec.onItem ? () => { c.svg.querySelectorAll(".picked").forEach((x) => x.classList.remove("picked")); p.classList.add("picked"); spec.onItem(d); } : undefined });
          dots.push(p); });
        c.text(c.w + 10, cy, `n = ${rows.length}`, { cls: "ch-note", baseline: "central" });
      });
      floatIn(c, dots, xOf, 520);
      c.legend(G.length > 1 && G.length <= 6 && spec.legend !== false ? G.map((g) => ({ key: g.key, label: g.label, count: g.rows.length })) : [], { mode: "pin" });
    },
    csv: (chart) => rowsCSV(chart, (chart.spec.x || {}).field, (d) => d.x),
  };
  C.register("strip", typeStrip);
  function rowsCSV(chart, field, dflt) { const sp = chart.spec, vf = acc(field, dflt), by = sp.by ? acc(sp.by) : () => "", key = acc(sp.key, (d) => d.id);
    return [["id", typeof sp.by === "string" ? sp.by : "group", typeof field === "string" ? field : "value"], ...(chart.data || []).map((d) => [key(d), by(d), vf(d)])]; }

  /* ================================================================ curves on one value axis: density, ECDF, ridgeline */
  // density: smooth curves over a soft shade, one per group. spec: x: { field, label, format, domain, cut }, by, series, adjust, area: "gradient" | "flat" | "none", motion: "breathe"
  const typeDensity = {
    defaults: { grid: "y" },
    draw(c) {
      const spec = c.spec, A = spec.x || {}, vf = acc(A.field, (d) => d.x), G = groups(c);
      const all = G.flatMap((g) => g.rows).map(vf).filter((v) => num(v) != null).map(Number);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const dom = A.domain || (A.cut ? A.cut : C.extent(all));
      const S = G.map((g) => { const v = g.rows.map(vf).filter((x) => num(x) != null).map(Number); return { ...g, v, d: kde(v, { lo: dom[0], hi: dom[1], n: 120, adjust: spec.adjust || 1, cut: A.cut }) }; });
      const dmax = Math.max(...S.flatMap((s) => s.d.map((p) => p[1]))) || 1;
      const f = c.frame({ x: { type: "linear", ...A, domain: dom, nice: false }, y: { domain: [0, dmax], zero: true, pad: 0.06, label: spec.yLabel || { en: "Density", zh: "密度" }, format: () => "" } });
      const sx = f.x, sy = f.y, F = fmtOf(c, A, sx), lab = L(A.label) || "", area = spec.area || "gradient", several = S.length > 1;
      const lines = [], darkMany = dark() && several;
      // the shades float slowly on their own layer (motion D), unless they are hover-lit solids or spec.float is false
      const floatG = area !== "none" && !darkMany && spec.float !== false && !spec.motion && !C.reduced() ? c.layer("ch-shade-layer ch-float") : null;
      S.forEach((s, i) => {
        const pts = s.d.map(([v, d]) => [sx(v), sy(d)]);
        // several groups on a dark page: lines only, and the hovered or pinned group fills near-solid (no brown overlaps)
        if (area !== "none") { const a = el("path", { d: C.areaPath(pts, c.h), class: "ch-area" + (darkMany ? " c2-darea" : ""), "data-s": s.key, style: darkMany ? `fill:${s.color}` : area === "flat" ? `fill:${s.color};fill-opacity:${several ? 0.16 : 0.24}` : `fill:${c.gradient(s.color, { from: several ? 0.34 : 0.46, to: 0 })}` }, floatG || c.under);
          c.reveal(a, { dir: "y", dur: 900, delay: 120 + i * 110 }); if (spec.motion === "breathe") c.ambient(a, "breathe"); }
        const ln = el("path", { d: C.curve("monotone")(pts), class: "ch-line", style: `stroke:${s.color}`, "data-s": s.key }, c.marks);
        c.drawIn(ln, { delay: i * 110, dur: 1100 });
        // the median: a thin line from the baseline up to the curve
        const md = quantile(s.v, 0.5), ym = sy(at(s.d, md)), m = el("line", { class: "c2-medl", x1: f2(sx(md)), x2: f2(sx(md)), y1: c.h, y2: f2(ym), style: `--c:${s.color}`, "data-s": s.key }, c.marks);
        c.fade(m, { delay: 900 + i * 110, rise: 0 });
        lines.push(s);
      });
      // hover: a guide follows the pointer; the card says what share of each group is at or below that value
      const nx = Math.max(30, Math.round(c.w / 8)), xs = Array.from({ length: nx }, (_, i) => (i / (nx - 1)) * c.w);
      c.crosshair({ xs, points: (i) => lines.map((s) => ({ y: sy(at(s.d, sx.invert(xs[i]))), color: s.color, s: s.key })),
        tip: (i) => { const v = sx.invert(xs[i]); return C.tipHTML(`${lab} ${F(v)}`, lines.map((s) => [s.color, s.label, `${Math.round((s.v.filter((u) => u <= v).length / s.v.length) * 100)}%`])) + tl(C.t("Share of each group at or below this value", "各组不高于这个值的比例")); } });
      c.legend(several && spec.legend !== false ? S.map((s) => ({ key: s.key, label: s.label, count: s.v.length, shape: "line" })) : [], { mode: "pin" });
    },
    csv: (chart) => rowsCSV(chart, (chart.spec.x || {}).field, (d) => d.x),
  };
  C.register("density", typeDensity);
  // value of a sampled curve at x (linear between samples)
  const at = (pts, x) => { if (!pts.length) return 0; if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (pts[i][0] >= x) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1); } return pts[pts.length - 1][1]; };
  C.dist.at = at;

  // ECDF: the share of each group at or below each value. spec: x: { field, label, format, domain }, by, series, mark (a value to read off; click the plot to move it)
  const typeEcdf = {
    defaults: { grid: "y" },
    draw(c) {
      const spec = c.spec, A = spec.x || {}, vf = acc(A.field, (d) => d.x), G = groups(c);
      const all = G.flatMap((g) => g.rows).map(vf).filter((v) => num(v) != null).map(Number);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const f = c.frame({ x: valAxis(A, C.extent(all), 0.02), y: { domain: [0, 1], nice: false, label: spec.yLabel || { en: "Share at or below", zh: "不高于该值的比例" }, format: { percent: true, dec: 2 } } });
      const sx = f.x, sy = f.y, F = fmtOf(c, A, sx), lab = L(A.label) || "", [lo, hi] = sx.domain;
      const S = G.map((g) => { const v = g.rows.map(vf).filter((x) => num(x) != null).map(Number), e = ecdf(v); return { ...g, v, e }; }).filter((g) => g.v.length);
      const share = (s, v) => s.v.filter((u) => u <= v).length / s.v.length;
      S.forEach((s, i) => {
        const V = [[sx(lo), sy(0)]]; s.e.forEach(([v, p], k) => { const px = sx(v); V.push([px, sy(k ? s.e[k - 1][1] : 0)], [px, sy(p)]); }); V.push([sx(hi), sy(1)]);
        const ln = el("path", { d: roundSteps(V, 3), class: "ch-line", style: `stroke:${s.color}`, "data-s": s.key }, c.marks);
        c.drawIn(ln, { delay: i * 110, dur: 1100 });
      });
      // a value to read off: a soft line and each group's share beside it
      const mk = c.chart.state.c2mark ?? spec.mark;
      let keyed = new Set();
      if (mk != null && mk >= lo && mk <= hi) {
        const x = sx(mk); el("line", { class: "c2-thr", x1: f2(x), x2: f2(x), y1: 0, y2: c.h }, c.under);
        const jobs = S.map((s) => {
          const p = share(s, mk), y = sy(p);
          C.pointMark(c.marks, x, y, { r: 2.8, color: s.color, defs: c.defs, s: s.key }).classList.add("c2-xdot");
          return { x, y, r: 4, s: s.key, ink: c.ink(s.key), text: `${Math.round(p * 100)}%`, dirs: x < c.w / 2 ? ["e", "w"] : ["w", "e"] };
        });
        const result = c.place(jobs, { max: 8, memo: false, notice: false });
        keyed = new Set(result.dropped.map((j) => j.s));
        const note = `${lab} ≤ ${F(mk)}`, w = C.measure(note, "500 11px Inter");
        if (w + 8 <= c.w) c.text(clamp(x, w / 2 + 4, c.w - w / 2 - 4), -12, note, { cls: "ch-note", anchor: "middle" });
        else c.notice(note);
      }
      const nx = Math.max(30, Math.round(c.w / 8)), xs = Array.from({ length: nx }, (_, i) => (i / (nx - 1)) * c.w);
      c.crosshair({ xs, points: (i) => S.map((s) => ({ y: sy(share(s, sx.invert(xs[i]))), color: s.color, s: s.key })),
        tip: (i) => { const v = sx.invert(xs[i]); return C.tipHTML(`${lab} ≤ ${F(v)}`, S.map((s) => [s.color, s.label, `${Math.round(share(s, v) * 100)}% · ${s.v.filter((u) => u <= v).length} / ${s.v.length}`])); } });
      c.legend(S.length > 1 && spec.legend !== false ? S.map((s) => ({ key: s.key, label: s.label,
        count: keyed.has(s.key) ? `${Math.round(share(s, mk) * 100)}% · n = ${s.v.length}` : keyed.size ? `n = ${s.v.length}` : s.v.length, shape: "line" })) : [], { mode: "pin" });
      if (keyed.size && (S.length === 1 || spec.legend === false)) {
        S.filter((s) => keyed.has(s.key)).forEach((s) => c.notice(`${s.label} · ${Math.round(share(s, mk) * 100)}%`));
      }
    },
    csv: (chart) => { const sp = chart.spec, vf = acc((sp.x || {}).field, (d) => d.x), by = sp.by ? acc(sp.by) : () => "all", m = new Map();
      (chart.data || []).forEach((d) => { const v = num(vf(d)); if (v == null) return; const k = String(by(d)); if (!m.has(k)) m.set(k, []); m.get(k).push(v); });
      return [["group", "value", "share_at_or_below"], ...[...m].flatMap(([k, v]) => ecdf(v).map(([x, p]) => [k, x, +p.toFixed(4)]))]; },
  };
  C.register("ecdf", typeEcdf);

  // ridgeline: one soft hill per ordered group, each overlapping the one above. spec: x, by (ordered), series, overlap (1.8), cut
  const typeRidgeline = {
    defaults: { grid: "x", legend: false },
    draw(c) {
      const spec = c.spec, A = spec.x || {}, vf = acc(A.field, (d) => d.x), G = groups(c);
      const all = G.flatMap((g) => g.rows).map(vf).filter((v) => num(v) != null).map(Number);
      if (!all.length) { c.empty(); return; }
      const labW = Math.min(150, Math.max(...G.map((g) => C.measure(g.label, "600 12px Inter")))) + 14;
      const dom = A.domain || (A.cut ? A.cut : C.extent(all));
      const f = c.frame({ x: { type: "linear", ...A, domain: dom, nice: !A.cut }, y: { domain: [0, 1], hide: true }, left: labW, top: 14 });
      const sx = f.x, F = fmtOf(c, A, sx), [lo, hi] = sx.domain;
      const S = G.map((g) => { const v = g.rows.map(vf).filter((x) => num(x) != null).map(Number); return { ...g, v, d: kde(v, { lo, hi, n: 100, adjust: spec.adjust || 1, cut: A.cut }) }; });
      const dmax = Math.max(...S.flatMap((s) => s.d.map((p) => p[1]))) || 1, step = c.h / (S.length + (spec.overlap || 1.8) - 1), peak = step * (spec.overlap || 1.8);
      S.forEach((s, i) => {
        const base = peak + step * i, pts = s.d.map(([v, d]) => [sx(v), base - (d / dmax) * peak * 0.96]), md = quantile(s.v, 0.5);
        const g = el("g", { class: "c2-ridge", "data-s": s.key, style: `--c:${s.color}` }, c.marks);
        const a = el("path", { d: C.areaPath(pts, base), class: "c2-rarea", style: dark() ? `fill:${s.color};fill-opacity:.88` : `fill:${c.gradient(s.color, { y0: base - peak, y1: base, stops: [[0, 0.7], [1, 0.16]] })}` }, g);
        el("path", { d: C.curve("monotone")(pts), class: "ch-line thin", style: `stroke:${s.color}` }, g);
        el("line", { class: "c2-rbase", x1: 0, x2: c.w, y1: f2(base), y2: f2(base) }, g);
        el("line", { class: "c2-medl", x1: f2(sx(md)), x2: f2(sx(md)), y1: f2(base), y2: f2(base - (at(s.d, md) / dmax) * peak * 0.96) }, g);
        // many groups: a label every few ridges so names never overlap (each ridge names itself on hover)
        if (i % Math.max(1, Math.ceil(14 / step)) === 0) c.text(-10, base - 3, C.fit(s.label, labW - 8, "600 12px Inter"), { cls: "ch-tk ch-tk-cat", anchor: "end", s: s.key });
        c.mark(g, { s: s.key, label: s.label, tip: () => C.tipHTML(s.label, [[s.color, C.t("Median", "中位数"), F(md), true], [null, "P25", F(quantile(s.v, 0.25))], [null, "P75", F(quantile(s.v, 0.75))]], `n = ${s.v.length}`) });
        grow(c, a, { delay: i * 70, dur: 760 });
        c.drawIn(g.querySelector(".ch-line"), { delay: i * 70, dur: 900 });
      });
    },
    csv: (chart) => boxCSV(chart, (chart.spec.x || {}).field, (d) => d.x),
  };
  C.register("ridgeline", typeRidgeline);

  /* ================================================================ raincloud: half violin, box, then the items */
  // spec: x: { field, label, format, domain, cut }, by, series, whisker, boxStyle, key, onItem
  const typeRaincloud = {
    defaults: { grid: "x" },
    draw(c) {
      wireSel(c);
      const spec = c.spec, A = spec.x || {}, vf = acc(A.field, (d) => d.x), G = groups(c), key = keyOf(c);
      const all = G.flatMap((g) => g.rows).filter((d) => num(vf(d)) != null);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const f = c.frame({ x: valAxis(A, C.extent(all, vf), 0.03), y: { type: "band", domain: G.map((g) => g.key), padding: 0.08, outer: 0.02, format: (k) => (G.find((g) => g.key === k) || {}).label || k }, right: 50, left: 10 });
      const sx = f.x, sy = f.y, F = fmtOf(c, A, sx), lab = L(A.label) || "", [lo, hi] = sx.domain;
      const lock = lockable(c, { axis: "x", scale: sx, field: typeof A.field === "string" ? A.field : "x", vf, rows: all, label: lab, fmt: F });
      lock.emptyArea(hitRect(c));
      const S = G.map((g) => { const rows = g.rows.filter((d) => num(vf(d)) != null), v = rows.map((d) => +vf(d)); return { ...g, rows, v, q: five(v, spec.whisker), d: kde(v, { lo, hi, n: 90, cut: A.cut }) }; });
      const dmax = Math.max(...S.flatMap((s) => s.d.map((p) => p[1]))) || 1;
      S.forEach((s, i) => {
        const top = sy(s.key), bw = sy.bw, cloudB = top + bw * 0.44, boxY = cloudB + 8, rainT = boxY + 10;
        const row = el("g", { class: "c2-row", "data-s": s.key, style: `--c:${s.color}` }, c.marks);
        // the cloud covers only where the group has values (its flat tails are dropped)
        const thr = dmax * 0.006, i0 = Math.max(0, s.d.findIndex((p) => p[1] > thr) - 1), i1 = Math.min(s.d.length - 1, s.d.length - s.d.slice().reverse().findIndex((p) => p[1] > thr));
        const pts = s.d.slice(i0, i1 + 1).map(([v, d]) => [sx(v), cloudB - (d / dmax) * bw * 0.42]);
        const cloud = el("path", { d: C.areaPath(pts, cloudB), class: "ch-area", style: dark() ? `fill:${s.color};fill-opacity:.86` : `fill:${c.gradient(s.color, { y0: cloudB - bw * 0.42, y1: cloudB, stops: [[0, 0.6], [1, 0.14]] })}` }, row);
        const cl = el("path", { d: C.curve("monotone")(pts), class: "ch-line thin", style: `stroke:${s.color}` }, row);
        grow(c, cloud, { delay: i * 90 }); c.drawIn(cl, { delay: i * 90, dur: 900 });
        const bg = boxG(c, row, { q: s.q, S: sx, at: boxY, th: 9, color: s.color, style: spec.boxStyle });
        c.mark(bg, { s: s.key, label: `${s.label} box`, tip: () => boxTip(`${s.label} · ${lab}`, s.q, s.v.length, F) + tl(BOX_HINT()), act: lock.boxAct(s.q[1], s.q[3]) });
        lock.trigger(bg, s.q[1], s.q[3], { click: false }); c.fade(bg, { delay: 380 + i * 90, rise: 0 });
        // the rain: every item below its box, swarmed downward so none overlap
        // the rain's dots: the shared size rule from this group's items and the room under its box
        const R = C.dotR({ n: s.rows.length, band: Math.max(6, top + bw - rainT), span: c.w, density: 0.13, max: 3.8 }), r = R + 0.25;
        const xs = s.rows.map((d) => sx(+vf(d))), ys = swarm(xs, r, { side: "down", maxOff: Math.max(0, top + bw - rainT - r - 1) });
        s.rows.forEach((d, k) => { const p = dot(c, row, { x: xs[k], y: rainT + ys[k], R, g: s, gi: i });
          c.mark(p, { k: key(d), hot: "pop", label: `${key(d)}: ${F(+vf(d))}`, tip: () => C.tipHTML(String(key(d)), [[s.color, s.label, F(+vf(d)), true]]) + (spec.extra ? tl(spec.extra(d)) : ""), onClick: spec.onItem ? () => spec.onItem(d) : undefined });
          if (c.animate) (p.firstChild && p.classList.contains("c2-pt") ? p.firstChild : p).animate([{ transform: "translateY(-12px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 560, delay: 480 + i * 90 + (xs[k] / c.w) * 380, easing: C.SPRING, fill: "backwards" }); });
        c.text(c.w + 10, boxY, `n = ${s.v.length}`, { cls: "ch-note", baseline: "central" });
      });
      c.legend(S.length > 1 && S.length <= 6 && spec.legend !== false ? S.map((s) => ({ key: s.key, label: s.label, count: s.v.length })) : [], { mode: "pin" });
    },
    csv: (chart) => rowsCSV(chart, (chart.spec.x || {}).field, (d) => d.x),
  };
  C.register("raincloud", typeRaincloud);

  /* ================================================================ Q–Q plot: two groups quantile by quantile, or one against a normal curve */
  // spec: y: { field, label, format }, by, a (group key), b (group key or "normal")
  const typeQq = {
    defaults: { grid: "both", legend: false },
    draw(c) {
      const spec = c.spec, A = spec.y || {}, vf = acc(A.field, (d) => d.y), by = acc(spec.by, () => "_");
      const va = (c.data || []).filter((d) => String(by(d)) === String(spec.a)).map(vf).filter((v) => num(v) != null).map(Number);
      const normal = spec.b === "normal" || spec.b == null, vb = normal ? null : (c.data || []).filter((d) => String(by(d)) === String(spec.b)).map(vf).filter((v) => num(v) != null).map(Number);
      if (va.length < 5 || (!normal && vb.length < 5)) { c.note(C.t("Each side needs at least 5 values", "每一边至少需要 5 个数值")); return; }
      const mu = mean(va), s0 = sd(va), ps = Array.from({ length: 39 }, (_, i) => (i + 1) / 40);
      const pts = ps.map((p) => ({ p, x: normal ? mu + s0 * qnorm(p) : quantile(vb, p), y: quantile(va, p) }));
      const ext = C.extent(pts.flatMap((q) => [q.x, q.y]));
      const nameB = normal ? C.t("Normal curve, same mean and SD", "同均值、同标准差的正态分布") : L((c.series.find((s) => String(s.key) === String(spec.b)) || {}).label ?? spec.b);
      const nameA = L((c.series.find((s) => String(s.key) === String(spec.a)) || {}).label ?? spec.a);
      // a square plot: one unit is as long on both axes, so the diagonal means "the same"
      const side = Math.min(c.W - 70, c.H - 70);
      c.setMargins({ r: Math.max(12, c.W - side - 56) });
      const f = c.frame({ x: { type: "linear", domain: ext, pad: 0.04, label: `${nameB} · ${L(A.label) || ""}`, format: A.format }, y: { type: "linear", domain: ext, pad: 0.04, label: `${nameA} · ${L(A.label) || ""}`, format: A.format }, right: Math.max(12, c.W - side - 56) });
      const sx = f.x, sy = f.y, F = fmtOf(c, A, sy), [lo, hi] = [Math.max(sx.domain[0], sy.domain[0]), Math.min(sx.domain[1], sy.domain[1])];
      const diag = el("path", { d: `M${f2(sx(lo))},${f2(sy(lo))}L${f2(sx(hi))},${f2(sy(hi))}`, class: "ch-guide c2-diag" }, c.under);
      c.drawIn(diag, { dur: 900 });
      c.text(sx(hi) - 4, sy(hi) + 16, C.t("same on both", "两边相同"), { cls: "ch-note", anchor: "end" });
      const col = spec.color ? C.semColor(spec.color) : c.color(spec.a);
      // 39 quantiles along a line: the shared size rule with the diagonal's length as the span
      const R = C.dotR({ n: pts.length, band: 14, span: Math.hypot(sx(hi) - sx(lo), sy(lo) - sy(hi)), density: 0.22, max: 3.6 });
      pts.forEach((q, i) => { const mid = Math.abs(q.p - 0.5) < 1e-9, p = C.pointMark(c.marks, sx(q.x), sy(q.y), { r: mid ? R * 1.3 : R * 0.9, color: col, defs: c.defs });
        c.mark(p, { label: `P${Math.round(q.p * 100)}`, tip: () => C.tipHTML(`P${Math.round(q.p * 100)}`, [[col, nameA, F(q.y), true], [null, nameB, F(q.x)]]) + tl(q.y > q.x ? C.t(`${nameA} is higher here`, `这里 ${nameA} 更高`) : q.y < q.x ? C.t(`${nameA} is lower here`, `这里 ${nameA} 更低`) : C.t("The same here", "这里相同")) });
        c.pop(p.firstChild, { delay: 300 + i * 14 }); });
    },
    csv: (chart) => { const sp = chart.spec, vf = acc((sp.y || {}).field, (d) => d.y), by = acc(sp.by, () => "_"), va = (chart.data || []).filter((d) => String(by(d)) === String(sp.a)).map(vf).map(Number), normal = sp.b === "normal" || sp.b == null, vb = normal ? null : (chart.data || []).filter((d) => String(by(d)) === String(sp.b)).map(vf).map(Number);
      return [["quantile", normal ? "normal" : String(sp.b), String(sp.a)], ...Array.from({ length: 39 }, (_, i) => (i + 1) / 40).map((p) => [p, +(normal ? mean(va) + sd(va) * qnorm(p) : quantile(vb, p)).toFixed(4), +quantile(va, p).toFixed(4)])]; },
  };
  C.register("qq", typeQq);
})();
