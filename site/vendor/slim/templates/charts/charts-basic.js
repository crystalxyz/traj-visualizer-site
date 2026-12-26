/* Slim charts: trend, comparison, composition and single-value charts, on charts-core.js.
   Each type is registered with Charts.register(type, { draw(c), csv(chart) }) and mounted with Charts.mount(el, spec).
   Options per type are listed in README-basic.md. */
(function () {
  "use strict";
  const C = window.Charts, Charts = C;
  const { el, esc, clamp } = C;
  const acc = (f, dflt) => (f == null ? dflt : typeof f === "function" ? f : (d) => d[f]);
  const L = (v) => C.label(v);
  const num = (v) => (v == null || v === "" || Number.isNaN(+v) ? null : +v);

  // series from long data: rows [{x, y, s}] -> [{ key, label, pts:[{x, y, d}] }] in the spec's series order
  function seriesOf(c, xf, yf, sf) {
    const spec = c.spec, rows = c.data || [], map = new Map();
    for (const d of rows) { const k = sf ? String(sf(d)) : "_"; if (!map.has(k)) map.set(k, []); map.get(k).push({ x: xf(d), y: num(yf(d)), d }); }
    const order = c.series.length ? c.series.map((s) => String(s.key)) : [...map.keys()];
    if (!c.series.length && sf) c.chart.setSeries(order.map((k) => ({ key: k, label: k })));
    return order.filter((k) => map.has(k)).map((k) => ({ key: k, label: (c.chart.sIndex.get(k) || {}).label ?? k, pts: map.get(k).sort((a, b) => +a.x - +b.x) }));
  }
  const xType = (c, sample) => c.spec.x?.type || (sample instanceof Date ? "time" : typeof sample === "string" ? "band" : "linear");
  const xVal = (t, v) => (t === "time" ? +new Date(v) : v);
  const xFmt = (sx, v) => (sx.kind === "time" ? sx.fmt(v) : sx.kind === "band" ? L(v) : sx.fmt(v));

  /* ================================================================ lines and areas */
  // one engine for line, area, stackedArea, stream, band, step, cumulative and sparkline
  function drawXY(c, mode) {
    const spec = c.spec, X = spec.x || {}, Y = spec.y || {};
    const xf = acc(X.field, (d) => d.x), yf = acc(Y.field, (d) => d.y), sf = spec.by ? acc(spec.by) : null;
    let S = seriesOf(c, xf, yf, sf);
    const sample = S[0] && S[0].pts[0] && S[0].pts[0].x;
    const tX = xType(c, sample);
    // categories on x (checkpoints, versions) sit at their index, labelled with their names
    const cats = tX === "band" ? [...new Set((c.data || []).map(xf))] : null;
    S.forEach((s) => s.pts.forEach((p) => (p.xv = cats ? cats.indexOf(p.x) : xVal(tX, p.x))));
    if (cats) S.forEach((s) => s.pts.sort((a, b) => a.xv - b.xv));
    const logY = Y.type === "log";
    let dropped = 0, missing = 0;
    S.forEach((s) => s.pts.forEach((p) => { if (p.y == null) missing++; else if (logY && p.y <= 0) { p.y = null; dropped++; } }));
    if (mode === "cumulative") S.forEach((s) => { let a = 0; s.pts.forEach((p) => { if (p.y != null) { a += p.y; p.y = a; } }); });
    const stacked = mode === "stackedArea" || mode === "stream";
    // stacks keep at most maxLayers layers; the smallest join an "Other" layer on top
    if (stacked && S.length > (spec.maxLayers || 6)) {
      const tot = (s) => s.pts.reduce((a, p) => a + (p.y || 0), 0), keep = S.slice().sort((a, b) => tot(b) - tot(a)).slice(0, (spec.maxLayers || 6) - 1);
      const rest = S.filter((s) => !keep.includes(s)), other = { key: "__other", label: { en: `Other (${rest.length})`, zh: `其他（${rest.length}）` }, pts: [] }, at = new Map();
      rest.forEach((s) => s.pts.forEach((p) => { const q = at.get(p.xv) || { x: p.x, xv: p.xv, y: 0, d: null }; q.y += p.y || 0; at.set(p.xv, q); }));
      other.pts = [...at.values()].sort((a, b) => a.xv - b.xv);
      S = S.filter((s) => keep.includes(s)).concat(other);
      if (!c.chart.sIndex.has("__other")) { c.chart.series.push({ key: "__other", label: other.label, color: "base", i: c.chart.series.length }); c.chart.sIndex.set("__other", c.chart.series[c.chart.series.length - 1]); }
      c.notice(`${rest.length + keep.length} layers: the ${rest.length} smallest are joined as "Other"`, `${rest.length + keep.length} 层：最小的 ${rest.length} 层合并为“其他”`);
    }
    const visible = S.filter((s) => !c.hidden(s.key));
    const n = visible.length;
    if (stacked) {
      const xs = [...new Set(S.flatMap((s) => s.pts.map((p) => p.xv)))].sort((a, b) => a - b);
      const at = visible.map((s) => new Map(s.pts.map((p) => [p.xv, p])));
      xs.forEach((x) => {
        const vals = at.map((m) => (m.get(x) ? m.get(x).y || 0 : 0)), tot = vals.reduce((a, b) => a + b, 0);
        let base = mode === "stream" ? -tot / 2 : 0;
        vals.forEach((v, i) => { const vv = spec.percent ? (tot ? v / tot : 0) : v; let p = at[i].get(x); if (!p) { p = { xv: x, y: 0, d: null, ghost: true }; visible[i].pts.push(p); at[i].set(x, p); } p.y0 = base; p.y1 = base + vv; p.share = tot ? v / tot : 0; base += vv; });
      });
      visible.forEach((s) => s.pts.sort((a, b) => a.xv - b.xv));
      if (missing) c.notice(`${missing} missing values counted as 0 in the stack`, `${missing} 个缺失值在堆叠中按 0 计`);
    } else if (missing) c.notice(`${missing} missing values: the line breaks there`, `${missing} 个缺失值：线在那里断开`);
    if (dropped) c.notice(`${dropped} values ≤ 0 left out of the log scale`, `${dropped} 个 ≤ 0 的值不能放在对数刻度上，已略去`);
    const all = visible.flatMap((s) => s.pts);
    let xd = spec.xDomain || X.domain || (cats ? [0, Math.max(1, cats.length - 1)] : C.extent(all, (p) => p.xv));
    if (xd[0] === xd[1]) { const u = tX === "time" ? 864e5 : 1; xd = [xd[0] - u, xd[1] + u]; if (all.filter((p) => p.y != null).length === 1) c.notice("One value: shown as a dot", "只有一个值：画成一个点"); }
    let yd;
    if (stacked) yd = spec.percent ? [0, 1] : C.extent(all.flatMap((p) => [p.y0, p.y1]));
    else { const lo = spec.bandLo ? acc(spec.bandLo) : null, hi = spec.bandHi ? acc(spec.bandHi) : null;
      yd = C.extent(all.flatMap((p) => [p.y, lo && p.d ? num(lo(p.d)) : null, hi && p.d ? num(hi(p.d)) : null])); }
    yd = spec.yDomain || Y.domain || yd;
    const spark = mode === "sparkline";
    // how many series: ≤ 6 each in its colour with names at the ends; 7–8 thinner, a legend; 9+ all pale, hover lights one
    const many = !spark && !stacked && n > 6, crowd = !spark && !stacked && n > C.paletteSize(c.chart.pal);
    if (crowd) c.notice(`${n} series: all drawn pale; hover a line or a name to light it, or use small multiples`, `${n} 组序列：都画成浅色；悬停一条线或名字即可高亮，也可改用小图组`);
    else if (many) c.notice(`${n} series: hover a line or a name to light it`, `${n} 组序列：悬停一条线或名字即可高亮`);
    const area0 = spec.area || (mode === "area" || stacked ? "gradient" : "none");
    const area = !stacked && n > 3 && area0 !== "none" ? "hover" : area0;
    const zero = Y.zero ?? (!logY && (stacked || area0 !== "none" || mode === "cumulative"));
    const font = "600 11.5px Inter, system-ui, sans-serif";
    let endLabels = !spark && !stacked && (spec.endLabels ?? (n > 1 && n <= 6));
    const quietLabels = crowd && spec.endLabels !== false && c.W >= 360;
    const natW = endLabels ? Math.max(...visible.map((s) => C.measure(L(s.label), font))) : 0, labW = Math.min(140, natW);
    // end labels need room on the right and height to dodge into, and every name whole in the label column;
    // otherwise they become a legend, which shows the names in full
    if (endLabels && (natW > 140 || c.W < 360 || labW + 14 > c.W * 0.3 || n * 14 > c.H - 40)) endLabels = false;
    const endW = endLabels ? labW + 14 : quietLabels ? Math.min(140, Math.max(...visible.map((s) => C.measure(L(s.label), font)))) + 14 : 12;
    let f;
    if (spark) { c.setMargins({ t: 4, r: 6, b: 4, l: 2 }); f = { x: C.scale[tX === "band" || cats ? "linear" : tX]({ domain: xd, range: [0, c.w], nice: false }), y: C.scale.linear({ domain: yd, range: [c.h, 0], nice: false, pad: 0.08, zero: false }) }; }
    else {
      const xAx = cats ? { type: "linear", nice: false, ...X, domain: xd, ticks: cats.map((_, i) => i), format: (v) => L(cats[Math.round(v)] ?? "") } : { type: tX, nice: tX === "linear" ? X.nice ?? false : undefined, ...X, domain: xd };
      const ptsShown = spec.points === true || (spec.points !== false && !crowd && all.length / Math.max(1, n) <= 12);
      f = c.frame({ x: xAx, y: { ...Y, domain: yd, zero, zeroLine: true, format: spec.percent ? { percent: true, dec: 2 } : Y.format, pad: Y.pad ?? (Y.domain ? 0 : zero ? 0.02 : 0.03), nice: Y.nice ?? !Y.domain }, right: endW, grid: stacked ? gridRule(c, "line", { crowd }) : gridRule(c, "line", { crowd: crowd || many || all.length / Math.max(1, n) > 18, dates: tX === "time" && ptsShown }) });
    }
    const sx = f.x, sy = f.y;
    const perSeries = all.length / Math.max(1, n);
    const dense = perSeries > c.w / 3;           // more points than a smooth curve can show
    const curve = spec.curve || (mode === "step" ? "step" : dense ? "linear" : "monotone");
    // chosen motion D: lines draw in, then every shade floats slowly on its own layer; spec.float = false keeps one still
    const motion = spec.motion || (spec.float !== false && mode !== "band" && !spark ? "float" : "draw");
    // segments: a missing value breaks the line (and its shade); very dense series keep first / min / max / last per pixel
    const segsOf = (pts, yOf) => { const out = []; let cur = []; pts.forEach((p) => { const y = yOf(p); if (y == null || Number.isNaN(y)) { if (cur.length) out.push(cur); cur = []; } else cur.push([sx(p.xv), sy(y), p]); }); if (cur.length) out.push(cur); return out; };
    const thin = (seg) => { if (seg.length < c.w * 1.5) return seg; const out = []; let col = null, b = [];
      const flush = () => { if (!b.length) return; let lo = b[0], hi = b[0]; b.forEach((q) => { if (q[1] < hi[1]) hi = q; if (q[1] > lo[1]) lo = q; }); const keep = [b[0], lo, hi, b[b.length - 1]].filter((q, i, a) => a.indexOf(q) === i).sort((u, v) => u[0] - v[0]); out.push(...keep); b = []; };
      seg.forEach((q) => { const k = Math.round(q[0]); if (k !== col) { flush(); col = k; } b.push(q); }); flush(); return out; };
    // a shade that floats or breathes lives on its own layer, so its motion never repaints the chart
    const ambientShade = (motion === "float" || motion === "breathe") && !stacked && area !== "none" && area !== "hover" && !C.reduced();
    const areasG = ambientShade ? c.layer("ch-shade-layer") : el("g", { class: "ch-areas" }, c.under), linesG = el("g", { class: "ch-lines" }, c.marks), dotsG = el("g", { class: "ch-dots" }, c.marks);
    const budget = n > 1 ? Math.min(0.3, 0.45 / n) : null;     // overlapping shades share one opacity budget
    visible.forEach((s) => {
      const col = c.color(s.key);
      if (mode === "band" && spec.bandLo && spec.bandHi) {
        const lo = acc(spec.bandLo), hi = acc(spec.bandHi);
        segsOf(s.pts.filter((p) => p.d), (p) => num(lo(p.d))).forEach((seg) => { const pts = seg.map((q) => q[2]);
          el("path", { d: C.areaPath(pts.map((p) => [sx(p.xv), sy(num(hi(p.d)))]), pts.map((p) => [sx(p.xv), sy(num(lo(p.d)))]), curve), class: "ch-area ch-band", style: `fill:${col};fill-opacity:${spec.bandOpacity ?? 0.22}`, "data-s": s.key }, areasG); });
      }
      if (!stacked && area === "none") return;
      const segs = stacked ? [s.pts.map((p) => [sx(p.xv), sy(p.y1), p])] : segsOf(s.pts, (p) => p.y);
      let fill;
      // stacked layers: fresh and slightly translucent, a vertical gradient from the series colour down to a lighter tint,
      // with a crisp top line in the series hue; tone "deeper" makes them near-solid
      if (stacked) { const dk = document.documentElement.dataset.theme === "dark", deep = spec.tone === "deeper";
        fill = `fill:${c.gradient(col, { stops: deep ? [[0, 0.95], [1, 0.8]] : dk ? [[0, 0.9], [0.7, 0.72], [1, 0.62]] : [[0, 0.78], [0.65, 0.56], [1, 0.44]] })}`; }
      else if (area === "flat") fill = `fill:${col};fill-opacity:${budget ? Math.min(0.2, budget) : 0.2}`;
      else if (area === "glow") fill = `fill:${c.gradient(col, { from: 0.26, mid: 0.25, to: 0 })}`;
      else fill = `fill:${c.gradient(col, budget ? { from: budget } : {})}`;
      segs.forEach((seg) => {
        if (seg.length < 2) return;
        const pts = seg.map((q) => q[2]);
        const d = stacked ? C.areaPath(pts.map((p) => [sx(p.xv), sy(p.y1)]), pts.map((p) => [sx(p.xv), sy(p.y0)]), curve) : C.areaPath(thin(seg).map((q) => [q[0], q[1]]), sy(Math.max(sy.domain[0], Math.min(0, sy.domain[1]))), curve);
        const a = el("path", { d, class: "ch-area" + (area === "hover" ? " ch-shade-lit" : ""), style: fill, "data-s": s.key }, areasG);
        if (stacked) {
          // a hairline of paper on each layer's top edge keeps thin layers apart (a gap, not a frame)
          el("path", { d: C.curve(curve)(pts.map((p) => [sx(p.xv), sy(p.y1)])), class: "ch-sep", style: `stroke:${col}`, "data-s": s.key }, areasG);
          c.mark(a, { s: s.key, tip: () => C.tipHTML(L(s.label), [[col, C.t("Latest", "最新"), (spec.percent ? C.fmt(pts[pts.length - 1].share, { percent: true, dec: 3 }) : sy.fmt(pts[pts.length - 1].y1 - pts[pts.length - 1].y0))]]), label: L(s.label) });
        }
        if (!ambientShade && motion === "breathe" && !stacked) c.ambient(a, motion);
      });
    });
    if (ambientShade) { const L = areasG.svg; L.classList.add("ch-" + motion); if (c.animate) L.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 1100, delay: 80, easing: C.EASE, fill: "backwards" }); }
    else if (areasG.childElementCount) c.sweep(areasG, { delay: 80 });
    const lines = [];
    const lw = spec.lineWidth || (spark ? 1.6 : crowd ? 1.4 : many ? 1.75 : dense ? 1.75 : null);
    visible.forEach((s, si) => {
      if (stacked && !spec.strokes) return;
      const col = c.color(s.key), segs = segsOf(s.pts.filter((p) => !p.ghost), (p) => (stacked ? p.y1 : p.y));
      if (!segs.length) return;
      const dotted = spec.dotted || (spec.dottedSeries && spec.dottedSeries.includes(s.key));
      segs.forEach((seg) => {
        if (seg.length === 1) { const [x, y] = seg[0]; C.pointMark(dotsG, x, y, { r: 3.2, color: col, defs: c.defs, s: s.key }); return; }
        const d = C.curve(curve)(thin(seg).map((q) => [q[0], q[1]]));
        if (area === "glow" && !stacked) [[14, 0.07], [7, 0.16]].forEach(([w, o]) => el("path", { d, class: "ch-line ch-glow", style: `stroke:${col};stroke-width:${w};opacity:${o}`, "data-s": s.key }, areasG));
        const ln = el("path", { d, class: "ch-line" + (crowd ? " ch-quiet" : ""), style: `stroke:${crowd ? "var(--ch-base)" : col};--c:${col}${lw ? `;stroke-width:${lw}` : ""}`, "data-s": s.key }, linesG);
        // a plan or target series: the house dotted line (J), still until the chart is hovered
        if (dotted) c.dotLine(ln, { color: col }); else if (motion === "drift") c.ambient(ln, "drift");
        if (many) c.mark(ln, { s: s.key });
      });
      lines.push({ s, segs, col, xy: segs.flatMap((g) => g.map((q) => [q[0], q[1]])), pts: segs.flatMap((g) => g.map((q) => q[2])) });
    });
    // the pen's position at time t, for popping points as it passes (the sweep runs left to right over 1.1 s)
    const at = (x) => 60 + 1100 * Math.pow(clamp(x / Math.max(1, c.w), 0, 1), 1.9);
    c.sweep(linesG);
    // points only where they help: ≤ 12 per series (or points: true); dense lines show them on hover only
    const showPts = !spark && (spec.points ?? (!crowd && perSeries <= 12));
    // point size follows the stroke and the spacing: ~1.15 × the line width, a little smaller when points sit close
    // ≈ 1.35 × the line width + 0.8 (3.8 px core, ~11 px across with its ring at a 2.25 px line), smaller when points sit close
    const lwNow = lw || 2.25, spacing = c.w / Math.max(1, perSeries), pr = spec.pointR || clamp(lwNow * 1.35 + 0.8, 3, 4.6) * (spacing < 14 ? 0.78 : spacing < 22 ? 0.9 : 1);
    const shapeOf = (s, i) => (c.chart.sIndex.get(String(s.key)) || {}).shape || (spec.pointShape === "bySeries" ? C.POINT_SHAPES[i % C.POINT_SHAPES.length] : spec.pointShape || "circle");
    const ptByX = new Map();
    if (showPts) lines.forEach(({ s, xy, pts, col }, li) => xy.forEach(([x, y], i) => {
      const p = C.pointMark(dotsG, x, y, { r: pr, color: col, shape: shapeOf(s, li), style: spec.pointStyle || "layered", defs: c.defs, s: s.key, k: spec.key ? acc(spec.key)(pts[i].d) : null });
      const xv = pts[i].xv; if (!ptByX.has(xv)) ptByX.set(xv, []); ptByX.get(xv).push(p);
      c.pop(p.firstChild, { delay: at(x) });
    }));
    if (spark) lines.forEach(({ xy, col }) => { const [x, y] = xy[xy.length - 1]; const p = C.pointMark(dotsG, x, y, { r: 2.6, color: col, defs: c.defs }); c.pop(p.firstChild, { delay: at(x) }); });
    // names at the line ends, spread so they never overlap; otherwise a legend that filters
    if (endLabels) {
      // a view zoomed by hand names each line where it leaves the plot
      const lastIn = (xy) => { const i = xy.findIndex((q) => q[0] > c.w + 0.5); if (i < 0) return xy[xy.length - 1]; if (i === 0) return xy[0];
        const [a, b] = [xy[i - 1], xy[i]]; return [c.w, a[1] + ((b[1] - a[1]) * (c.w - a[0])) / (b[0] - a[0] || 1)]; };
      const items = lines.map(({ s, xy }) => { const q = lastIn(xy); return { s, x: q[0], y: q[1] }; });
      C.dodge(items, 16, 4, c.h - 2);
      items.forEach((it) => { const t = c.text(it.x + 8, it.ly, C.fitMiddle(L(it.s.label), endW - 12, font), { cls: "ch-lab", baseline: "central", s: it.s.key, style: `fill:${c.ink(it.s.key)}` });
        c.mark(t, { s: it.s.key }); c.fade(t, { delay: 120, rise: 0 }); });
      c.legend([]);
    } else if (quietLabels) {
      // many series: no legend wall; the lit line shows its name at its end
      lines.forEach(({ s, xy }) => { const [x, y] = xy[xy.length - 1]; const t = c.text(x + 8, y, C.fitMiddle(L(s.label), endW - 12, font), { cls: "ch-lab ch-endlab-q", baseline: "central", s: s.key, style: `fill:${c.ink(s.key)}` }); t.setAttribute("data-s", s.key); });
      c.legend([]);
    } else if (!spark && (n > 1 || stacked || S.length > 1) && spec.legend !== false) {
      c.legend(S.map((s) => ({ key: s.key, label: s.label, count: spec.legendCount ? spec.legendCount(s) : null, shape: stacked ? "bar" : "line" })), { mode: spec.legend === "filter" || stacked ? "filter" : "pin" });
    } else c.legend([]);
    // crosshair: snaps to the nearest x of the full data; the tooltip lists at most 8 series (largest first)
    // a sparkline gets the crosshair (hover card, click pins it) only when asked: crosshair: true
    if ((!spark || spec.crosshair === true) && spec.crosshair !== false && lines.length) {
      const xsAll = [...new Set(visible.flatMap((s) => s.pts.filter((p) => !p.ghost).map((p) => p.xv)))].sort((a, b) => a - b);
      const atX = visible.map((s) => new Map(s.pts.map((p) => [p.xv, p])));
      const lo = spec.bandLo ? acc(spec.bandLo) : null, hi = spec.bandHi ? acc(spec.bandHi) : null;
      const yOf = (p) => (stacked ? p.y1 : p.y);
      // with points shown, the points at the hovered x pop (gently) instead of extra crosshair dots
      let popped = [];
      const onMove = showPts ? (i) => { popped.forEach((p) => p.classList.remove("on")); popped = i >= 0 ? ptByX.get(xsAll[i]) || [] : []; popped.forEach((p) => p.classList.add("on")); } : null;
      c.crosshair({ xs: xsAll.map((x) => sx(x)), lightNearest: many, onMove,
        nearPoints: (i) => visible.map((s, k) => { const p = atX[k].get(xsAll[i]); return p && yOf(p) != null ? { y: sy(yOf(p)), s: s.key } : null; }).filter(Boolean),
        points: (i) => { if (showPts) return []; const ps = visible.map((s, k) => { const p = atX[k].get(xsAll[i]); return p && yOf(p) != null ? { y: sy(yOf(p)), v: yOf(p), color: c.color(s.key), s: s.key } : null; }).filter(Boolean);
          const lit = c.chart.state.focus ?? c.chart.state.pinned;
          return ps.length > 8 ? ps.filter((p) => p.s === lit).concat(ps.filter((p) => p.s !== lit).sort((a, b) => b.v - a.v).slice(0, lit ? 0 : 6)) : ps; },
        tip: (i) => { let rows = visible.map((s, k) => { const p = atX[k].get(xsAll[i]); if (!p || (p.ghost && !stacked)) return null;
            if (p.y == null && !stacked) return [c.color(s.key), L(s.label), C.t("missing", "缺失"), false, -Infinity];
            const v = stacked ? (spec.percent ? C.fmt(p.share, { percent: true, dec: 3 }) : sy.fmt(p.y1 - p.y0)) : sy.fmt(p.y, Y.format || {});
            const band = lo && p.d && num(lo(p.d)) != null ? ` (${sy.fmt(num(lo(p.d)))}–${sy.fmt(num(hi(p.d)))})` : "";
            return [c.color(s.key), L(s.label), v + band, false, p.y]; }).filter(Boolean);
          if (rows.length > 1 && !stacked) rows.sort((a, b) => b[4] - a[4]);
          const more = rows.length > 8 ? rows.length - 8 : 0; rows = rows.slice(0, 8).map((r) => r.slice(0, 4));
          if (more) rows.push([null, C.t(`+${more} more`, `另有 ${more} 组`), ""]);
          return C.tipHTML(cats ? L(cats[xsAll[i]]) : xFmt(sx, xsAll[i]), rows, spec.tipSub ? spec.tipSub(xsAll[i]) : ""); },
        onClick: spec.onPick ? (i) => spec.onPick(xsAll[i]) : null });
    }
    (spec.marks || []).forEach((a) => { const x = sx(cats ? cats.indexOf(a.x) : xVal(tX, a.x)); if (x < 0 || x > c.w) return;
      el("line", { x1: x, x2: x, y1: 0, y2: c.h, class: "ch-guide" }, c.under);
      c.text(x + 5, 8, L(a.label), { cls: "ch-note" }); });
    if (!lines.length && !stacked) c.empty();
    c.lines = lines; c.sx = sx; c.sy = sy;
  }
  const xyCSV = (chart) => { const sp = chart.spec, X = sp.x || {}, Y = sp.y || {}, xf = acc(X.field, (d) => d.x), yf = acc(Y.field, (d) => d.y), sf = sp.by ? acc(sp.by) : null;
    return [[X.field && typeof X.field === "string" ? X.field : "x", ...(sf ? [typeof sp.by === "string" ? sp.by : "series"] : []), Y.field && typeof Y.field === "string" ? Y.field : "y"], ...(chart.data || []).map((d) => [xf(d), ...(sf ? [sf(d)] : []), yf(d)])]; };
  ["line", "area", "stackedArea", "stream", "band", "step", "cumulative", "sparkline"].forEach((t) => C.register(t, { draw: (c) => drawXY(c, t), csv: xyCSV, hand: t === "sparkline" ? null : "x" }));

  /* ================================================================ categories: shared pieces */
  const F = (c) => ({ cat: acc(c.spec.cat, (d) => d.label), val: acc(c.spec.value, (d) => d.value), by: c.spec.by ? acc(c.spec.by) : null, key: c.spec.key ? acc(c.spec.key) : null });
  const vfmt = (c, s) => (v) => (c.spec.valueAxis && c.spec.valueAxis.format ? C.fmt(v, c.spec.valueAxis.format) : s.fmt(v));
  const sortRows = (rows, how, v = (r) => r.v) => (how === "desc" ? rows.slice().sort((a, b) => v(b) - v(a)) : how === "asc" ? rows.slice().sort((a, b) => v(a) - v(b)) : rows);
  const catFont = "500 12px Inter, system-ui, sans-serif", valFont = "600 11px Inter, system-ui, sans-serif";
  // the label column: one line up to 180 px (36%); a longer label takes two lines in a column up to 38 % before any cut
  // Rows too thin for two lines (under 26 px) take one whole line in a column up to 40 % instead; failing that, the
  // rows grow to 30 px so the two lines fit. A label is cut only when two lines in 38 % cannot hold it.
  const labelW = (c, cats) => { const one = Math.max(24, ...cats.map((k) => C.measure(L(k), catFont))), cap = Math.min(c.spec.maxLabel || 180, c.W * 0.36);
    if (one <= cap) return one + 12;
    const thin = (c.H - 56) / Math.max(1, cats.length) < 26;
    if (thin && one <= c.W * 0.4) return one + 12;
    const two = Math.max(...cats.map((k) => Math.max(...C.lines2(L(k), catFont).map((p) => C.measure(p, catFont)))));
    // two lines in 38 % still too narrow (a phone): three lines, on rows grown to hold them
    const w = Math.min(c.W * 0.38, Math.max(cap, two));
    if (two > w && cats.every((k) => C.linesIn(L(k), w, catFont).length <= 3)) { c._cat3 = true; c.grow(cats.length * 44 + 56); growRows(c, cats.length, 44); return w + 12; }
    if (thin) growRows(c, cats.length, 30);
    return w + 12; };
  // labels drawn by the chart (not the axis) so they glide with their bar on a re-sort; two lines when the row allows
  const catLabel = (c, k, y, w) => { const full = L(k), step = (c.scales && c.scales.y && c.scales.y.step) || 0, ls = C.wrapLines(full, w - 12, catFont, c._cat3 && step >= 40 ? 3 : step >= 26 ? 2 : 1);
    const t = c.text(-12, y, ls.length > 1 ? "" : ls[0], { cls: "ch-tk ch-tk-cat", anchor: "end", baseline: "central" });
    if (ls.length > 1) ls.forEach((p, j) => el("tspan", { x: -12, dy: j ? 14 : -7 * (ls.length - 1), text: p }, t));
    t.setAttribute("data-glide", "l:" + k); if (ls.join(" ") !== full && ls.join("") !== full) el("title", { text: full }, t); return t; };
  // stagger that never runs past ~0.6 s, however many marks there are
  const stg = (i, n, step = 40, cap = 600) => 60 + Math.min(i * step, (cap * i) / Math.max(1, n - 1));
  // a list taller than its block gets the height it needs (rows ≥ 20 px) and scrolls inside the block
  const growRows = (c, n, row = 22, extra = 56) => { const need = n * row + extra; if (n * 20 + extra > c.H) c.grow(need); if (need > (c.chart.measured || c).H + 1) c.notice(`${n} rows: the list scrolls inside the block`, `${n} 行：列表在区块内滚动`); };
  // bar thickness follows Charts.BAR (core): ~64% of the band, capped by the label size, so bars are never fat
  const thick = (c, step, kind = "list") => c.spec.thickness || C.barThickness(step, kind);
  const horizontalThickness = (c, step, plotW) => Math.min(thick(c, step), C.BAR.font * C.BAR.listMax, step * 0.68, Math.max(3, plotW * 0.075));
  const colW = (c, step) => c.spec.thickness || C.barThickness(step, "column");
  const endsOf = (c) => c.spec.ends || "end";       // chosen: rounded only at the free end
  // gridlines follow the chart's message (USER-PICKS-1): a rule per type and case; an explicit spec.grid wins
  //   lines: faint horizontal; dotted faint verticals too when points are shown on a time axis (exact dates matter)
  //   bars with value labels or a value column: none (the numbers are on the bars); bars without: along the value axis
  //   grouped bars, 100% stacks, dot / lollipop / dumbbell: faint dotted along the value axis; slope, bump, waterfall,
  //   bullet, diverging (zero line only), donut, rings, meters, calendar: none
  const gridRule = (c, type, ctx = {}) => {
    const g = c.spec.grid; if (g != null && g !== "auto") return g;
    switch (type) {
      case "line": return c.W < 270 ? "none" : { y: true, faint: !!ctx.crowd, dotY: !!ctx.crowd, x: !!ctx.dates && !ctx.crowd, dotX: true };
      case "barH": return ctx.values ? "none" : { x: true, faint: true, dotX: true };
      case "barV": return ctx.values ? "none" : { y: true };
      case "grouped": return ctx.horiz ? { x: true, dotX: true } : { y: true };
      case "stacked": return ctx.pct ? { [ctx.horiz ? "x" : "y"]: true, faint: true, dotX: ctx.horiz, dotY: !ctx.horiz } : ctx.totals ? "none" : { [ctx.horiz ? "x" : "y"]: true, faint: true };
      case "dots": return { x: true, faint: true, dotX: true };
      case "combo": return { y: true, faint: true };
      default: return "none";
    }
  };

  /* ================================================================ bar: vertical columns or a horizontal list */
  // spec: cat, value, horizontal (auto), sort "desc"|"asc", colorBy(d) -> series/semantic key, values (labels), track, max, ends
  function drawBar(c) {
    const spec = c.spec, f = F(c);
    let rows = (c.data || []).map((d) => ({ k: f.cat(d), v: num(f.val(d)), d }));
    rows = sortRows(rows, spec.sort);
    const cats = rows.map((r) => r.k);
    const horiz = spec.horizontal ?? (cats.length > 8 || Math.max(0, ...cats.map((k) => C.measure(L(k), catFont))) > 70);
    if (spec.horizontal === false && cats.length > 24) c.notice(`${cats.length} columns: horizontal bars would read better`, `${cats.length} 根柱：横向条形更好读`);
    const nNull = rows.filter((r) => r.v == null).length;
    if (nNull) c.notice(`${nNull} without a value (n/a), not counted as 0`, `${nNull} 项没有数值（n/a），不按 0 计`);
    const VA = spec.valueAxis || {};
    const ext = C.extent(rows, (r) => r.v), dom = VA.domain || [Math.min(0, ext[0]), spec.max ?? Math.max(0, ext[1])];
    const colorOf = (r) => (spec.colorBy ? c.color(spec.colorBy(r.d)) : c.color(null));
    const ends = endsOf(c);
    if (horiz) {
      growRows(c, cats.length);
      const lw = labelW(c, cats), fmtv = (v) => (v == null ? "n/a" : VA.format ? C.fmt(v, VA.format) : C.fmt(v));
      const showVal = spec.values !== false, vw = showVal ? clamp(Math.max(...rows.map((r) => C.measure(fmtv(r.v), valFont))) + 4, 28, 64) : 0;
      // a bar is at most Charts.BAR.maxLen × its thickness long: in a very wide block the list keeps its length and sits centred
      const room = c.W - lw - (showVal ? vw + 12 : 12), tGuess = horizontalThickness(c, Math.max(1, c.H - 50) / Math.max(1, cats.length), room), maxLen = C.BAR.maxLen * tGuess, spare = Math.max(0, room - maxLen) / 2;
      const fr = c.frame({ x: { type: "linear", domain: dom, nice: VA.nice ?? !spec.max, label: VA.label, format: VA.format, hide: VA.hide ?? !!spec.track }, y: { type: "band", domain: cats, hide: true, padding: 0.3, outer: 0.1 }, grid: spec.track ? "none" : gridRule(c, "barH", { values: showVal }), left: lw + spare, right: (showVal ? vw + 12 : 12) + spare });
      const sx = fr.x; let sy = fr.y; const t = horizontalThickness(c, sy.step, c.w);
      // rows never sit further apart than ~3 bar thicknesses (44 px for three-line names): a short list in a tall block stays together, centred
      const pitch = Math.max(c._cat3 ? 44 : 26, t * 3); if (sy.step > pitch) { const len = pitch * cats.length, off = (c.h - len) / 2; sy = C.scale.band({ domain: cats, range: [off, off + len], padding: 0.3, outer: 0.1 }); c.scales.y = sy; c.spare(c.h - len); }
      rows.forEach((r, i) => {
        const yc = sy.mid(r.k), x0 = sx(Math.max(0, sx.domain[0])), x1 = sx(r.v ?? 0);
        catLabel(c, r.k, yc, lw);
        if (spec.track) el("path", { d: C.barPath(0, yc - t / 2, c.w, t, { ends, dir: "right" }), class: "ch-track", "data-glide": "t:" + r.k }, c.under);
        // the whole row is the hover target, so short bars are as easy to reach as long ones
        const hitR = el("rect", { x: -lw, y: yc - sy.step / 2, width: c.w + lw + (showVal ? vw + 12 : 0), height: sy.step, class: "ch-rowhit" }, c.under);
        const bar = r.v == null || r.v === 0 ? null : c.bar(c.marks, { x: Math.min(x0, x1), y: yc - t / 2, w: Math.abs(x1 - x0), h: t, ends, dir: r.v < 0 ? "left" : "right", color: colorOf(r), glide: "b:" + r.k, delay: stg(i, rows.length) });
        const tip = () => (spec.tip ? spec.tip(r.d) : C.tipHTML(L(r.k), [[colorOf(r), L(VA.label) || C.t("Value", "数值"), fmtv(r.v)]]));
        c.mark(bar || hitR, { k: f.key ? f.key(r.d) : r.k, s: spec.colorBy ? spec.colorBy(r.d) : null, hot: bar ? "glow" : null, label: `${L(r.k)}: ${fmtv(r.v)}`, tip });
        if (bar) { const ch = c.chart; hitR.addEventListener("pointerenter", (e) => { if (!ch.pinState) C.tip.show(tip(), e, spec.tooltipStyle, ch.pal, ch.el); }); hitR.addEventListener("pointermove", (e) => { if (!ch.pinState) C.tip.place(e.clientX, e.clientY); }); hitR.addEventListener("pointerleave", () => { if (!ch.pinState) C.tip.hide(); });
          hitR.addEventListener("click", (e) => { ch._clickTaken = true; if (ch.pinState && ch.pinState.node === bar) ch.unpin(); else ch.pin(bar, null, e); }); hitR.style.cursor = "pointer"; }
        if (showVal) { const tv = c.text(c.w + 10 + vw, yc, fmtv(r.v), { cls: "ch-val" + (r.v == null ? " ch-na" : ""), anchor: "end", baseline: "central" }); tv.setAttribute("data-glide", "v:" + r.k); c.fade(tv, { delay: stg(i, rows.length) + 240, rise: 0 }); }
      });
      if (sx.domain[0] < 0) el("line", { x1: sx(0), x2: sx(0), y1: 0, y2: c.h, class: "ch-zero" }, c.axes);
    } else {
      const showVal = spec.values ?? rows.length <= 12;
      // columns are at most Charts.BAR.maxColLen × their width tall: a very tall block gives the extra height to the top margin
      const wGuess = colW(c, Math.max(1, c.W - 60) / Math.max(1, cats.length)), maxH = Math.max(200, C.BAR.maxColLen * wGuess), extraT = Math.max(0, c.H - 70 - maxH);
      const fr = c.frame({ x: { type: "band", domain: cats, padding: 0.3 }, y: { type: "linear", domain: dom, zero: true, label: VA.label, format: VA.format, nice: VA.nice ?? !spec.max }, grid: gridRule(c, "barV", { values: showVal }), top: (VA.label ? 22 : 10) + extraT });
      let sx = fr.x; const sy = fr.y, bw = colW(c, sx.step), y0 = sy(0);
      // columns never stand further apart than ~2.6 widths: a few columns in a wide block stay together, centred
      const pitchX = Math.max(56, bw * 2.6); if (sx.step > pitchX) { const len = pitchX * cats.length, off = (c.w - len) / 2; sx = C.scale.band({ domain: cats, range: [off, off + len], padding: 0.3, outer: 0.1 }); c.axes.querySelectorAll(".ch-ax-x .ch-tk").forEach((t) => t.remove()); c.axisX(sx, { baseline: false }); }
      rows.forEach((r, i) => {
        const xc = sx.mid(r.k), y1 = sy(r.v ?? 0), up = (r.v ?? 0) >= 0;
        // a full-height column is the hover target
        const hitC = el("rect", { x: xc - sx.step / 2, y: 0, width: sx.step, height: c.h, class: "ch-rowhit" }, c.under);
        if (r.v == null) { c.text(xc, y0 - 6, "n/a", { cls: "ch-val ch-na", anchor: "middle" }); return; }
        const bar = c.bar(c.marks, { x: xc - bw / 2, y: Math.min(y0, y1), w: bw, h: Math.abs(y1 - y0), ends, dir: up ? "up" : "down", color: colorOf(r), glide: "b:" + r.k, delay: stg(i, rows.length) });
        c.mark(bar, { k: f.key ? f.key(r.d) : r.k, s: spec.colorBy ? spec.colorBy(r.d) : null, hot: "glow", label: `${L(r.k)}: ${sy.fmt(r.v)}`, tip: () => (spec.tip ? spec.tip(r.d) : C.tipHTML(L(r.k), [[colorOf(r), L(VA.label) || C.t("Value", "数值"), vfmt(c, sy)(r.v)]])) });
        const ch = c.chart;
        hitC.addEventListener("pointerenter", (e) => { if (ch.pinState) return; C.tip.show(spec.tip ? spec.tip(r.d) : C.tipHTML(L(r.k), [[colorOf(r), L(VA.label) || C.t("Value", "数值"), vfmt(c, sy)(r.v)]]), e, spec.tooltipStyle, ch.pal, ch.el); bar.classList.add("ch-hover"); });
        hitC.addEventListener("pointermove", (e) => { if (!ch.pinState) C.tip.place(e.clientX, e.clientY); }); hitC.addEventListener("pointerleave", () => { if (ch.pinState) return; C.tip.hide(); bar.classList.remove("ch-hover"); });
        hitC.addEventListener("click", (e) => { ch._clickTaken = true; if (ch.pinState && ch.pinState.node === bar) ch.unpin(); else ch.pin(bar, null, e); }); hitC.style.cursor = "pointer";
        if (showVal && bw >= 14) { const tv = c.text(xc, up ? y1 - 6 : y1 + 13, C.fmt(r.v, VA.format || {}), { cls: "ch-val", anchor: "middle" }); tv.setAttribute("data-glide", "v:" + r.k); c.fade(tv, { delay: 400 + i * 40 }); }
      });
    }
    if (spec.legendItems) c.legend(spec.legendItems); else c.legend([]);
  }
  C.register("bar", { draw: drawBar, hand: "order", csv: (ch) => { const s = ch.spec, cat = acc(s.cat, (d) => d.label), v = acc(s.value, (d) => d.value); return [["label", "value"], ...(ch.data || []).map((d) => [L(cat(d)), v(d)])]; } });

  /* ================================================================ grouped and stacked bars */
  // long rows {cat, by, value}; spec.horizontal, spec.percent (stacked to 100%), spec.sort ("total")
  function matrixOf(c) {
    const f = F(c), rows = c.data || [];
    const cats = [], keys = [], cell = new Map();
    rows.forEach((d) => { const k = f.cat(d), s = String(f.by ? f.by(d) : "_"); if (!cats.includes(k)) cats.push(k); if (!keys.includes(s)) keys.push(s); cell.set(k + "\u0000" + s, { v: num(f.val(d)), d }); });
    if (!c.series.length) c.chart.setSeries(keys.map((k) => ({ key: k, label: k })));
    const order = c.series.map((s) => String(s.key)).filter((k) => keys.includes(k));
    return { cats, keys: order, get: (k, s) => cell.get(k + "\u0000" + s) };
  }
  function drawGrouped(c) {
    const spec = c.spec, M = matrixOf(c), VA = spec.valueAxis || {};
    const keys = M.keys.filter((k) => !c.hidden(k));
    // more than 6 bars per group stop being tellable apart: the same data is drawn as a dot plot
    if (keys.length > 6 && spec.manyAs !== "bars") { c.notice(`${keys.length} series: drawn as dots (bars would be too thin to tell apart)`, `${keys.length} 组序列：改画成点（柱子太细分不清）`); return drawDot(c, false); }
    const vals = M.cats.flatMap((k) => keys.map((s) => (M.get(k, s) || {}).v)).filter((v) => v != null);
    const dom = VA.domain || [Math.min(0, ...vals), Math.max(0, ...vals)];
    const horiz = spec.horizontal ?? M.cats.length > 10;
    if (horiz) growRows(c, M.cats.length, Math.max(22, keys.length * 8 + 10));
    const nNull = M.cats.reduce((a, k) => a + keys.filter((s) => (M.get(k, s) || {}).v == null).length, 0);
    if (nNull) c.notice(`${nNull} missing (n/a), not drawn as 0`, `${nNull} 个缺失（n/a），不画成 0`);
    const gr = gridRule(c, "grouped", { horiz });
    const fr = horiz ? c.frame({ x: { type: "linear", domain: dom, label: VA.label, format: VA.format, zero: true, nice: VA.nice ?? !VA.domain }, y: { type: "band", domain: M.cats, padding: 0.3 }, grid: gr })
      : c.frame({ x: { type: "band", domain: M.cats, padding: 0.3 }, y: { type: "linear", domain: dom, zero: true, label: VA.label, format: VA.format, nice: VA.nice ?? !VA.domain }, grid: gr });
    const band = horiz ? fr.y : fr.x, val = horiz ? fr.x : fr.y, gap = 2;
    // each bar of a group: its slot less a 2 px gap, capped thinner than a single bar (a group reads as one slim cluster)
    const n = Math.max(1, keys.length), slot = band.bw / n, t = clamp(slot - gap, C.BAR.min, horiz ? C.BAR.list * C.BAR.font : 1.2 * C.BAR.font), z = val(0);
    const groupTip = (k, s) => C.tipHTML(L(k), keys.map((q) => { const v = (M.get(k, q) || {}).v; return [c.color(q), L(c.chart.sIndex.get(q).label), v == null ? "n/a" : vfmt(c, val)(v), q === s]; }));
    // the whole category band is a hover target under its bars, so the card stays up while the pointer crosses the gap between groups
    const step = band.step || band.bw / 0.7, ch = c.chart;
    M.cats.forEach((k) => { const a = band(k) + band.bw / 2 - step / 2;
      const hit = el("rect", horiz ? { x: 0, y: a, width: c.w, height: step, class: "ch-rowhit" } : { x: a, y: 0, width: step, height: c.h, class: "ch-rowhit" }, c.under);
      hit.addEventListener("pointerenter", (e) => { if (!ch.pinState) C.tip.show(groupTip(k, null), e, spec.tooltipStyle, ch.pal, ch.el); });
      hit.addEventListener("pointermove", (e) => { if (!ch.pinState) C.tip.place(e.clientX, e.clientY); });
      hit.addEventListener("pointerleave", () => { if (!ch.pinState) C.tip.hide(); }); });
    M.cats.forEach((k, ci) => keys.forEach((s, si) => {
      const cell = M.get(k, s) || { v: null };
      const p0 = band(k) + (band.bw - n * (t + gap) + gap) / 2 + si * (t + gap), col = c.color(s);
      if (cell.v == null) { const tx = horiz ? c.text(z + 4, p0 + t / 2, t >= 9 ? "n/a" : "×", { cls: "ch-note ch-na", baseline: "central" }) : c.text(p0 + t / 2, z - 4, t >= 14 ? "n/a" : "×", { cls: "ch-note ch-na", anchor: "middle" }); tx.setAttribute("data-s", s); return; }
      const p1 = val(cell.v), pos = cell.v >= 0;
      // the series hue is the category; the bar takes the one end, the fade, the entry and the caps
      const box = horiz ? { x: Math.min(z, p1), y: p0, w: Math.abs(p1 - z), h: t, dir: pos ? "right" : "left" } : { x: p0, y: Math.min(z, p1), w: t, h: Math.abs(p1 - z), dir: pos ? "up" : "down" };
      const bar = c.bar(c.marks, { ...box, ends: endsOf(c), color: col, s, glide: `b:${k}:${s}`, delay: stg(ci, M.cats.length, 50) + si * 25 }); if (!bar) return;
      c.mark(bar, { s, k: spec.key && cell.d ? acc(spec.key)(cell.d) : `${k}|${s}`, hot: "glow", label: `${L(k)}, ${L(c.chart.sIndex.get(s).label)}: ${val.fmt(cell.v)}`,
        tip: () => groupTip(k, s) });
    }));
    c.legend(M.keys.map((s) => ({ key: s, label: c.chart.sIndex.get(s).label, shape: "bar" })), { mode: "filter" });
  }
  function drawStacked(c) {
    const spec = c.spec, VA = spec.valueAxis || {}, pct = !!spec.percent, horiz = spec.horizontal ?? true;
    let M = matrixOf(c);
    // more than maxParts segments: the smallest join one "Other" segment (pale sky) at the end
    const maxP = spec.maxParts || 6;
    if (M.keys.length > maxP) {
      const sum = (q) => M.cats.reduce((a, k) => a + ((M.get(k, q) || {}).v || 0), 0), ranked = M.keys.slice().sort((a, b) => sum(b) - sum(a));
      const keep = M.keys.filter((q) => ranked.indexOf(q) < maxP - 1), rest = M.keys.filter((q) => !keep.includes(q)), base = M;
      M = { cats: base.cats, keys: keep.concat("__other"), get: (k, q) => (q !== "__other" ? base.get(k, q) : { v: rest.reduce((a, r) => a + ((base.get(k, r) || {}).v || 0), 0) }) };
      if (!c.chart.sIndex.has("__other")) { c.chart.series.push({ key: "__other", label: { en: `Other (${rest.length})`, zh: `其他（${rest.length}）` }, color: "base", i: c.chart.series.length }); c.chart.sIndex.set("__other", c.chart.series[c.chart.series.length - 1]); }
      c.notice(`${base.keys.length} parts: the ${rest.length} smallest are joined as "Other"`, `${base.keys.length} 个部分：最小的 ${rest.length} 个合并为“其他”`);
    }
    const keys = M.keys.filter((k) => !c.hidden(k));
    // a part with no row is a count of 0 (counts usually list only what occurred); a row whose value is null is a
    // missing part and is reported. missing: "flag" reports parts with no row too.
    const flagAll = spec.missing === "flag";
    const nNull = M.cats.reduce((a, k) => a + keys.filter((q) => { if (q === "__other") return false; const m = M.get(k, q); return m ? m.v == null : flagAll; }).length, 0);
    if (nNull) c.notice(`${nNull} missing parts left out of their bar`, `${nNull} 个缺失部分未计入`);
    let cats = M.cats.slice();
    if (horiz) growRows(c, cats.length);
    const total = (k) => keys.reduce((a, s) => a + ((M.get(k, s) || {}).v ?? 0), 0);
    if (spec.sort === "total") cats.sort((a, b) => total(b) - total(a));
    if (spec.sort === "first") cats.sort((a, b) => ((M.get(b, keys[0]) || {}).v ?? 0) / (total(b) || 1) - ((M.get(a, keys[0]) || {}).v ?? 0) / (total(a) || 1));
    const max = pct ? 1 : Math.max(1e-9, ...cats.map(total));
    const lw = horiz ? labelW(c, cats) : 0, showTot = spec.totals !== false && horiz;
    // at 100% each row still says how many items its mix is drawn from
    const totTxt = (k) => (pct ? `n ${C.fmt(total(k))}` : C.fmt(total(k)));
    const tw = showTot ? clamp(Math.max(...cats.map((k) => C.measure(totTxt(k), valFont))) + 4, 28, 72) : 0;
    const gr = gridRule(c, "stacked", { pct, horiz, totals: showTot });
    const fr = horiz ? c.frame({ x: { type: "linear", domain: [0, max], format: pct ? { percent: true, dec: 2 } : VA.format, label: pct ? { en: "Share of the row", zh: "占该行的比例" } : VA.label, nice: !pct }, y: { type: "band", domain: cats, hide: true, padding: 0.3, outer: 0.1 }, grid: gr, left: lw, right: showTot ? tw + 12 : 14 })
      : c.frame({ x: { type: "band", domain: cats, padding: 0.3 }, y: { type: "linear", domain: [0, max], format: pct ? { percent: true, dec: 2 } : VA.format, label: pct ? { en: "Share of the row", zh: "占该行的比例" } : VA.label, nice: !pct }, grid: gr });
    const band = horiz ? fr.y : fr.x, val = horiz ? fr.x : fr.y, t = horiz ? thick(c, band.step, "stack") : colW(c, band.step), gap = 2;
    if (horiz) c.spare(c.h - cats.length * Math.max(26, t * 3));
    cats.forEach((k, ci) => {
      const tot = total(k) || 1, g = el("g", { "data-glide": "g:" + k }, c.marks);
      const parts = keys.map((s) => ({ s, v: (M.get(k, s) || {}).v ?? 0 })).filter((p) => p.v > 0);
      let acc0 = 0;
      const mid = horiz ? band.mid(k) : band.mid(k);
      if (horiz) catLabel(c, k, mid, lw);
      parts.forEach((p, pi) => {
        const a = pct ? acc0 / tot : acc0, b = pct ? (acc0 + p.v) / tot : acc0 + p.v; acc0 += p.v;
        let p0 = val(a), p1 = val(b);
        if (horiz) { p0 += pi ? gap / 2 : 0; p1 -= pi < parts.length - 1 ? gap / 2 : 0; } else { p0 -= pi ? gap / 2 : 0; p1 += pi < parts.length - 1 ? gap / 2 : 0; }
        const len = Math.abs(p1 - p0); if (len < 0.5) return;
        // only the bar's free end is rounded (chosen ends B); the segments inside meet square, 2 px apart
        const last = pi === parts.length - 1, segEnds = last ? endsOf(c) : "none";
        const seg = c.bar(g, { ...(horiz ? { x: Math.min(p0, p1), y: mid - t / 2, w: len, h: t, dir: "right" } : { x: mid - t / 2, y: Math.min(p0, p1), w: t, h: len, dir: "up" }), ends: segEnds, color: c.color(p.s), s: p.s, grow: false });
        c.mark(seg, { s: p.s, k: `${k}|${p.s}`, label: `${L(k)}, ${L(c.chart.sIndex.get(p.s).label)}: ${C.fmt(p.v)}`,
          tip: () => C.tipHTML(L(k), keys.map((q) => { const v = (M.get(k, q) || {}).v ?? 0; return [c.color(q), L(c.chart.sIndex.get(q).label), `${C.fmt(v)} · ${C.fmt(v / tot, { percent: true, dec: 2 })}`, q === p.s]; }), C.t(`total ${C.fmt(tot)}`, `合计 ${C.fmt(tot)}`)) });
      });
      // a stacked bar grows in as one piece
      c.reveal(g, { dir: horiz ? "x" : "y", delay: stg(ci, cats.length, 45), dur: 760 });
      if (showTot) { const tv = c.text(c.w + 10 + tw, mid, totTxt(k), { cls: pct ? "ch-val ch-note" : "ch-val", anchor: "end", baseline: "central" }); tv.setAttribute("data-glide", "v:" + k); c.fade(tv, { delay: 400 + ci * 45, rise: 0 }); }
    });
    c.legend(M.keys.map((s) => ({ key: s, label: c.chart.sIndex.get(s).label, shape: "bar", count: spec.legendCounts ? C.fmt(cats.reduce((a, k) => a + ((M.get(k, s) || {}).v ?? 0), 0)) : null })), { mode: "filter" });
  }
  const matCSV = (ch) => { const s = ch.spec, cat = acc(s.cat, (d) => d.label), by = s.by ? acc(s.by) : () => "", v = acc(s.value, (d) => d.value); return [["label", "series", "value"], ...(ch.data || []).map((d) => [L(cat(d)), by(d), v(d)])]; };
  C.register("groupedBar", { draw: drawGrouped, csv: matCSV, hand: "order" });
  C.register("stackedBar", { draw: drawStacked, csv: matCSV, hand: "order" });

  /* ================================================================ diverging bars (change against a baseline) */
  function drawDiverging(c) {
    const spec = c.spec, f = F(c), VA = spec.valueAxis || {};
    let rows = (c.data || []).map((d) => ({ k: f.cat(d), v: num(f.val(d)) ?? 0, d }));
    rows = sortRows(rows, spec.sort || "desc");
    const cats = rows.map((r) => r.k), m = Math.max(1e-9, ...rows.map((r) => Math.abs(r.v)));
    growRows(c, cats.length);
    if (rows.every((r) => r.v >= 0)) c.notice("All values are positive: plain bars read better", "所有数值都为正：普通条形图更好读");
    const lw = labelW(c, cats);
    const fmtv = (v) => C.fmt(v, { sign: true, ...(VA.format || {}) });
    // widen the scale so every value fits just past its bar's end
    const half = Math.max(60, (c.W - lw - 14) / 2), room = Math.max(...rows.map((r) => C.measure(fmtv(r.v), valFont))) + 10, mm = m * half / Math.max(20, half - room);
    const fr = c.frame({ x: { type: "linear", domain: VA.domain || [-mm, mm], nice: false, label: VA.label, format: { sign: true, ...(VA.format || {}) } }, y: { type: "band", domain: cats, hide: true, padding: 0.3, outer: 0.1 }, grid: gridRule(c, "diverging"), left: lw, right: 14 });
    const sx = fr.x, sy = fr.y, t = thick(c, sy.step), z = sx(0);
    el("line", { x1: z, x2: z, y1: -4, y2: c.h, class: "ch-zero" }, c.axes);
    rows.forEach((r, i) => {
      const yc = sy.mid(r.k), x1 = sx(r.v), pos = r.v >= 0, col = Charts.semColor(pos ? "pos" : "neg");
      catLabel(c, r.k, yc, lw);
      const bar = c.bar(c.marks, { x: Math.min(z, x1), y: yc - t / 2, w: Math.max(1, Math.abs(x1 - z)), h: t, dir: pos ? "right" : "left", ends: endsOf(c), color: col, glide: "b:" + r.k, delay: stg(i, rows.length, 35) });
      c.mark(bar, { k: r.k, hot: "glow", label: `${L(r.k)}: ${fmtv(r.v)}`, tip: () => (spec.tip ? spec.tip(r.d) : C.tipHTML(L(r.k), [[col, L(VA.label) || C.t("Change", "变化"), fmtv(r.v)]])) });
      // the value sits just past the bar's end, on the open side
      const tv = c.text(pos ? x1 + 6 : x1 - 6, yc, fmtv(r.v), { cls: "ch-val", anchor: pos ? "start" : "end", baseline: "central", style: `fill:${Charts.semInk(pos ? "pos" : "neg")}` });
      tv.setAttribute("data-glide", "v:" + r.k); c.fade(tv, { delay: stg(i, rows.length, 35) + 320, rise: 0 });
    });
    c.legend([]);
  }
  C.register("divergingBar", { draw: drawDiverging, csv: (ch) => { const s = ch.spec, cat = acc(s.cat, (d) => d.label), v = acc(s.value, (d) => d.value); return [["label", "change"], ...(ch.data || []).map((d) => [L(cat(d)), v(d)])]; } });

  /* ================================================================ bar + line on two scales */
  // spec: x (category or time field), bar: { field, label, format }, line: { field, label, format, domain }
  const COMBO_SWEEP = { delay: 120, dur: 1100 };
  function drawCombo(c) {
    const spec = c.spec, B = spec.bar || {}, Ln = spec.line || {}, xf = acc(spec.x && spec.x.field || spec.cat, (d) => d.label);
    const rows = (c.data || []).map((d) => ({ k: xf(d), b: num(acc(B.field)(d)), l: num(acc(Ln.field)(d)), d }));
    const cats = rows.map((r) => (r.k instanceof Date ? +r.k : r.k));
    const bCol = B.color ? Charts.semColor(B.color) : "var(--ch-2)", lCol = Ln.color ? Charts.semColor(Ln.color) : "var(--ch-1)";
    const bInk = B.color ? Charts.semInk(B.color) : "var(--ch-ink-2)", lInk = Ln.color ? Charts.semInk(Ln.color) : "var(--ch-ink-1)";
    const fr = c.frame({ x: { type: "band", domain: cats, padding: 0.3, format: rows[0] && rows[0].k instanceof Date ? (v) => C.fmtDate(v, "day") : undefined },
      y: { type: "linear", domain: [0, Math.max(...rows.map((r) => r.b || 0))], zero: true, label: B.label, format: B.format, labelColor: bInk },
      y2: { type: "linear", domain: Ln.domain || C.extent(rows, (r) => r.l), label: Ln.label, format: Ln.format, zero: Ln.zero, labelColor: lInk }, grid: gridRule(c, "combo") });
    // the right axis label sits at the right; both titles carry their series colour so the reader knows which scale is whose
    // the bars carry the context, the line the message: they stay slimmer than a lone column chart's
    const sx = fr.x, sy = fr.y, s2 = fr.y2, bw = Math.min(colW(c, sx.step), c.spec.thickness || 1.6 * C.BAR.font), z = sy(0);
    c.axes.querySelectorAll(".ch-at").forEach((t, i) => (t.style.fill = i === 0 ? bInk : lInk));
    rows.forEach((r, i) => { const xc = sx.mid(cats[i]), y1 = sy(r.b || 0); if (r.b == null) return;
      const bar = c.bar(c.marks, { x: xc - bw / 2, y: y1, w: bw, h: z - y1, dir: "up", ends: endsOf(c), color: bCol, style: "fill-opacity:.8", s: "bar", grow: false }); if (!bar) return;
      c.mark(bar, { s: "bar", label: `${xFmt(sx, r.k)}: ${C.fmt(r.b, B.format || {})}` });
      // each bar rises as the line's pen reaches it (the sweep below covers share s of the width at about s^1.9 of its time)
      c.reveal(bar, { dir: "y", delay: Math.max(60, COMBO_SWEEP.delay + COMBO_SWEEP.dur * Math.pow(Math.max(0, xc - bw / 2) / Math.max(1, c.w), 1.9) - 60), dur: 560 }); });
    // the line breaks where a value is missing; points only while they are few
    const lineG = el("g", { class: "ch-lines" }, c.marks), segs = [];
    let cur = []; rows.forEach((r, i) => { if (r.l == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push([sx.mid(cats[i]), s2(r.l)]); }); if (cur.length) segs.push(cur);
    // a paper casing under the line, so it never fuses with the bar tops it crosses
    segs.forEach((seg) => { if (seg.length > 1) { const d = C.curve(spec.curve || "monotone")(seg); el("path", { d, class: "ch-casing" }, lineG); el("path", { d, class: "ch-line", style: `stroke:${lCol}`, "data-s": "line" }, lineG); } });
    c.sweep(lineG, COMBO_SWEEP);
    const missL = rows.filter((r) => r.l == null).length, missB = rows.filter((r) => r.b == null).length;
    if (missL || missB) c.notice(`${missL + missB} missing values: no bar, and the line breaks there`, `${missL + missB} 个缺失值：没有柱子，线在那里断开`);
    if (rows.length <= 16 || segs.some((g) => g.length === 1)) segs.forEach((seg) => seg.forEach(([x, y]) => { if (rows.length > 16 && seg.length > 1) return; const p = C.pointMark(c.marks, x, y, { r: 3.2, color: lCol, defs: c.defs, s: "line" }); c.pop(p.firstChild, { delay: COMBO_SWEEP.delay + 60 + COMBO_SWEEP.dur * Math.pow(x / Math.max(1, c.w), 1.9) }); }));
    c.crosshair({ xs: cats.map((k) => sx.mid(k)), points: (i) => (rows[i].l == null ? [] : [{ y: s2(rows[i].l), color: lCol, s: "line" }]),
      tip: (i) => C.tipHTML(rows[i].k instanceof Date ? C.fmtDate(rows[i].k) : L(rows[i].k), [[bCol, `${L(B.label)} (${C.t("left", "左轴")})`, rows[i].b == null ? "n/a" : C.fmt(rows[i].b, B.format || {})], [lCol, `${L(Ln.label)} (${C.t("right", "右轴")})`, rows[i].l == null ? "n/a" : C.fmt(rows[i].l, Ln.format || {})]]) });
    c.legend([{ key: "bar", label: { en: `${L(B.label)} · bars, left axis`, zh: `${L(B.label)} · 柱，左轴` }, color: bCol, shape: "bar" }, { key: "line", label: { en: `${L(Ln.label)} · line, right axis`, zh: `${L(Ln.label)} · 线，右轴` }, color: lCol, shape: "line" }]);
  }
  C.register("combo", { draw: drawCombo, csv: (ch) => { const s = ch.spec, xf = acc(s.x && s.x.field || s.cat, (d) => d.label); return [["x", L(s.bar.label), L(s.line.label)], ...(ch.data || []).map((d) => [xf(d), acc(s.bar.field)(d), acc(s.line.field)(d)])]; } });

  /* ================================================================ lollipop, dot plot, dumbbell */
  // lollipop: a light track per row, a stem that grows from a pale start into the series colour, a crafted point at
  // the end and the value just past it
  function drawLollipop(c) {
    const spec = c.spec, f = F(c), VA = spec.valueAxis || {};
    let rows = sortRows((c.data || []).map((d) => ({ k: f.cat(d), v: num(f.val(d)) ?? 0, d })), spec.sort || "desc");
    const cats = rows.map((r) => r.k), lw = labelW(c, cats);
    growRows(c, cats.length, 22);
    const ext = C.extent(rows, (r) => r.v), fmtv = (v) => C.fmt(v, VA.format || {});
    const vw = clamp(Math.max(...rows.map((r) => C.measure(fmtv(r.v), valFont))) + 16, 30, 80);
    const fr = c.frame({ x: { type: "linear", domain: VA.domain || [Math.min(0, ext[0]), ext[1]], label: VA.label, format: VA.format, nice: VA.nice ?? !VA.domain }, y: { type: "band", domain: cats, hide: true, padding: 0.2, outer: 0.1 }, grid: gridRule(c, "dots"), left: lw, right: vw });
    const sx = fr.x, sy = fr.y, z = sx(Math.max(sx.domain[0], 0)), col = (r) => (spec.colorBy ? c.color(spec.colorBy(r.d)) : c.color(null));
    const rr = spec.r || clamp(sy.step * 0.24, 3.6, 5.2);
    rows.forEach((r, i) => {
      const yc = sy.mid(r.k), x1 = sx(r.v), cl = col(r);
      catLabel(c, r.k, yc, lw);
      el("path", { d: C.barPath(0, yc - 2, c.w, 4, { ends: "pill" }), class: "ch-track ch-rowtrack" }, c.under);
      const g = el("g", { "data-glide": "g:" + r.k }, c.marks);
      const a = Math.min(z, x1), len = Math.abs(x1 - z);
      const forward = x1 >= z, shade = c.gradient(cl, { horizontal: true,
        stops: forward ? [[0, 0.24], [0.18, 0.60], [1, 0.96]] : [[0, 0.96], [0.82, 0.60], [1, 0.24]] });
      const stem = el("path", { d: C.barPath(a, yc - 1.25, Math.max(1, len), 2.5, { ends: "end", dir: forward ? "right" : "left" }), class: "ch-stem-bar", style: `fill:${shade}` }, g);
      const head = C.pointMark(g, x1, yc, { r: rr, color: cl, style: spec.pointStyle || "flat", defs: c.defs });
      c.mark(head, { k: f.key ? f.key(r.d) : r.k, label: `${L(r.k)}: ${fmtv(r.v)}`, tip: () => C.tipHTML(L(r.k), [[cl, L(VA.label) || C.t("Value", "数值"), fmtv(r.v)]]) });
      const tv = c.text(x1 + rr + 9, yc, fmtv(r.v), { cls: "ch-val", baseline: "central" }); tv.setAttribute("data-glide", "v:" + r.k);
      c.reveal(stem, { dir: x1 >= z ? "x" : "-x", delay: stg(i, rows.length, 35), dur: 600 }); c.pop(head.firstChild, { delay: stg(i, rows.length, 35) + 360 }); c.fade(tv, { delay: stg(i, rows.length, 35) + 480, rise: 0 });
    });
    c.legend([]);
  }
  C.register("lollipop", { draw: drawLollipop, hand: "order", csv: (ch) => { const s = ch.spec, cat = acc(s.cat, (d) => d.label), v = acc(s.value, (d) => d.value); return [["label", "value"], ...(ch.data || []).map((d) => [L(cat(d)), v(d)])]; } });

  // dot plot: several series per row on one scale; dumbbell = dot with connect (and Δ in a right column)
  // a horizontal gradient between two colours (dumbbell connectors, lollipop stems), cached per chart draw
  const twoTone = (c, a, b, o = {}) => { c._tt = c._tt || new Map(); const k = a + "|" + b + (o.fade ? "f" : ""); if (c._tt.has(k)) return c._tt.get(k);
    const id = c.uid("tt"), g = el("linearGradient", { id, x1: 0, y1: 0, x2: 1, y2: 0 }, c.defs);
    el("stop", { offset: 0, style: `stop-color:${a};stop-opacity:${o.fade ? 0.18 : 0.9}` }, g); el("stop", { offset: 1, style: `stop-color:${b};stop-opacity:0.95` }, g);
    const u = `url(#${id})`; c._tt.set(k, u); return u; };
  // dot plot (ranged): each row has a light band from its lowest to its highest value, a crafted point per series and,
  // when the data has an interval (spec.lo / spec.hi), whiskers for it. Dumbbell: two ends in two hues joined by a bar
  // that runs from one colour to the other, sorted by change, the change in its own column.
  function drawDot(c, dumb) {
    const spec = c.spec, M = matrixOf(c), VA = spec.valueAxis || {};
    const keys = M.keys.filter((k) => !c.hidden(k));
    let cats = M.cats.slice();
    const v = (k, s) => (M.get(k, s) || {}).v;
    const loF = spec.lo ? acc(spec.lo) : null, hiF = spec.hi ? acc(spec.hi) : null;
    const ci = (k, s) => { const cell = M.get(k, s); if (!cell || !cell.d || !loF) return null; const lo = num(loF(cell.d)), hi = num(hiF(cell.d)); return lo == null || hi == null ? null : [lo, hi]; };
    const chg = (k) => (v(k, keys[1]) == null || v(k, keys[0]) == null ? -Infinity : v(k, keys[1]) - v(k, keys[0]));
    const mean = (k) => { const xs = keys.map((s) => v(k, s)).filter((x) => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : -Infinity; };
    if (dumb && keys.length >= 2) cats.sort((a, b) => chg(b) - chg(a));
    else if (spec.sort !== false) cats.sort((a, b) => mean(b) - mean(a));
    // pointLabel (a field or (row) => text): a short name beside each dot, placed after every dot is drawn
    const labF = spec.pointLabel ? (typeof spec.pointLabel === "function" ? spec.pointLabel : acc(spec.pointLabel)) : null;
    const labOf = (k, s) => { const cell = M.get(k, s); const t = labF && cell && cell.d ? labF(cell.d) : null; return t == null || t === "" ? null : L(t); };
    const dots = [], labs = [];
    growRows(c, cats.length, labF ? 36 : 24);
    const nPal = C.paletteSize(c.chart.pal);
    if (keys.length > nPal) c.notice(`${keys.length} series: colours repeat after ${nPal}; hover a dot or a name to light its series`, `${keys.length} 组序列：${nPal} 组之后颜色会重复；悬停点或名字可高亮`);
    const lw = labelW(c, cats), vals = cats.flatMap((k) => keys.flatMap((s) => [v(k, s), ...(ci(k, s) || [])])).filter((x) => x != null);
    const dfmt = (x) => C.fmt(x, { sign: true, ...(VA.deltaFormat || VA.format || {}) });
    const dw = dumb ? clamp(Math.max(0, ...cats.filter((k) => chg(k) > -Infinity).map((k) => C.measure(dfmt(chg(k)), valFont))) + 4, 30, 70) : 0;
    // a domain fixed by meaning (0–1 scores) is used as is: no padding past it, no rounding outward
    const fr = c.frame({ x: { type: "linear", domain: VA.domain || C.extent(vals), label: VA.label, format: VA.format, pad: VA.domain ? 0 : 0.05, nice: VA.nice ?? !VA.domain }, y: { type: "band", domain: cats, hide: true, padding: 0.2, outer: 0.1 }, grid: gridRule(c, "dots"), left: lw, right: dumb ? dw + 14 : 16 });
    const sx = fr.x, sy = fr.y, rr = spec.r || clamp(sy.step * 0.22, 3.4, 4.8);
    const fmtV = (x) => C.fmt(x, VA.format || { dec: 2 });
    cats.forEach((k, i) => {
      const yc = sy.mid(k), g = el("g", { "data-glide": "g:" + k }, c.marks);
      catLabel(c, k, yc, lw);
      const xs = keys.map((s) => (v(k, s) == null ? null : sx(v(k, s))));
      const present = xs.map((x, si) => [x, si]).filter(([x]) => x != null);
      // a light track across the row, unless the row's range band is drawn (one wash per row, not two)
      if (dumb || present.length < 2) el("path", { d: C.barPath(0, yc - 2, c.w, 4, { ends: "pill" }), class: "ch-track ch-rowtrack" }, c.under);
      if (dumb && xs[0] != null && xs[1] != null) {
        const up = xs[1] >= xs[0], x0 = Math.min(xs[0], xs[1]), len = Math.abs(xs[1] - xs[0]), ca = c.color(keys[0]), cb = c.color(keys[1]);
        const con = el("path", { d: C.barPath(x0, yc - 3, Math.max(1, len), 6, { ends: "pill" }), class: "ch-connect", style: `fill:${up ? twoTone(c, ca, cb) : twoTone(c, cb, ca)}` }, g);
        c.reveal(con, { dir: up ? "x" : "-x", delay: stg(i, cats.length, 35) + 200, dur: 600 });
        if (spec.arrow && len > rr * 4) {
          const a = window.Arrow, dir = up ? 1 : -1, ax = xs[1] - dir*(rr+3);
          const shaft = el("line",{x1:xs[0]+dir*rr,x2:ax,y1:yc,y2:yc,stroke:cb,"stroke-width":1,"aria-hidden":"true"},g);
          a.create(g,a.head([ax,yc],[dir,0],a.size(1.2,(len-2*rr-3)/2.5)),{shaft,color:cb});
        }
        const dv = v(k, keys[1]) - v(k, keys[0]), tv = c.text(c.w + 10 + dw, yc, dfmt(dv), { cls: "ch-val", anchor: "end", baseline: "central", style: `fill:${Charts.semInk(dv > 0 === (spec.better !== "down") ? "pos" : dv === 0 ? "mid" : "neg")}` });
        tv.setAttribute("data-glide", "v:" + k); c.fade(tv, { delay: stg(i, cats.length, 35) + 520, rise: 0 });
      } else if (!dumb && present.length > 1) {
        // the row's spread: a light band from its lowest to its highest value
        const lo = Math.min(...present.map(([x]) => x)), hi = Math.max(...present.map(([x]) => x));
        const band = el("path", { d: C.barPath(lo - rr, yc - rr - 1.5, hi - lo + 2 * rr, 2 * rr + 3, { ends: "pill" }), class: "ch-range" }, g);
        c.reveal(band, { dir: "x", delay: stg(i, cats.length, 35), dur: 600 });
      }
      // ties to the eye: spread them a little up and down so none hides, and say so
      const dy = keys.map(() => 0), tiedWith = keys.map(() => []);
      const order = present.map(([, si]) => si).sort((a, b) => xs[a] - xs[b]);
      for (let q = 0; q < order.length;) { let j = q; while (j + 1 < order.length && xs[order[j + 1]] - xs[order[q]] < rr * 0.9) j++;
        const grp = order.slice(q, j + 1); if (grp.length > 1) { const off = Math.min(rr * 1.1, (sy.step * 0.8) / grp.length); grp.forEach((si, n) => { dy[si] = (n - (grp.length - 1) / 2) * off; tiedWith[si] = grp; }); } q = j + 1; }
      const wl = el("g", { class: "ch-wl" }, g);   // every series' whiskers under every series' points
      keys.forEach((s, si) => { if (xs[si] == null) return;
        const col = c.color(s), iv = ci(k, s);
        if (iv) { const a1 = sx(iv[0]), b1 = sx(iv[1]), yy = yc + dy[si];
          el("path", { d: `M${a1},${yy}H${b1}M${a1},${yy - 3}V${yy + 3}M${b1},${yy - 3}V${yy + 3}`, class: "ch-whisker", style: `stroke:color-mix(in oklab, ${col} 55%, var(--paper))`, "data-s": s }, wl); }
        const p = C.pointMark(g, xs[si], yc + dy[si], { r: rr, color: col, shape: (c.chart.sIndex.get(String(s)) || {}).shape || (spec.pointShape === "bySeries" ? C.POINT_SHAPES[si % 4] : "circle"), style: spec.pointStyle || "layered", defs: c.defs, s });
        const lab = labOf(k, s);
        dots.push({ x: xs[si], y: yc + dy[si] }); if (lab) labs.push({ x: xs[si], y: yc + dy[si], lab, s, g, delay: stg(i, cats.length, 35) + 420 });
        c.mark(p, { s, k: `${k}|${s}`, label: `${L(k)}, ${L(c.chart.sIndex.get(s).label)}${lab ? ` (${lab})` : ""}: ${sx.fmt(v(k, s))}`,
          tip: () => C.tipHTML(L(k), keys.map((q) => { const iq = ci(k, q), lq = labOf(k, q); return [c.color(q), L(c.chart.sIndex.get(q).label), v(k, q) == null ? "n/a" : fmtV(v(k, q)) + (iq ? ` (${fmtV(iq[0])}–${fmtV(iq[1])})` : "") + (lq ? ` · ${lq}` : ""), q === s]; }).concat(dumb ? [[null, C.t("Change", "变化"), dfmt(v(k, keys[1]) - v(k, keys[0]))]] : [])
            .concat(!dumb && present.length > 1 ? [[null, C.t("Spread", "差距"), fmtV(Math.max(...present.map(([, q]) => v(k, keys[q]))) - Math.min(...present.map(([, q]) => v(k, keys[q]))))]] : [])
            .concat(tiedWith[si].length > 1 ? [[null, C.t(`${tiedWith[si].length} tied at ${fmtV(v(k, s))}`, `${tiedWith[si].length} 个并列于 ${fmtV(v(k, s))}`), ""]] : [])) });
        c.pop(p.firstChild, { delay: stg(i, cats.length, 35) + Math.min(si, 6) * (dumb ? 260 : 50) }); });
    });
    if (loF) c.notice("Whiskers show each value's interval", "须线是每个数值的区间");
    if (labs.length) {
      // above the dot, else below, else left / right; never over another label or dot, never past the plot
      const font = "500 10.5px Inter, system-ui, sans-serif", hh = 13, placed = [], gap = rr + 3;
      const hit = (b) => b.x0 < 0 || b.x1 > c.w + (dumb ? 0 : 12) || b.y0 < -4 || b.y1 > c.h + 4
        || placed.some((q) => b.x0 < q.x1 + 3 && b.x1 > q.x0 - 3 && b.y0 < q.y1 && b.y1 > q.y0)
        || dots.some((d) => d.x + rr > b.x0 && d.x - rr < b.x1 && d.y + rr > b.y0 && d.y - rr < b.y1);
      let hidden = 0;
      labs.forEach((o) => {
        const w = C.measure(o.lab, font);
        const tries = [[o.x, o.y - gap - hh / 2, "middle"], [o.x, o.y + gap + hh / 2, "middle"], [o.x + gap + 1, o.y, "start"], [o.x - gap - 1, o.y, "end"]];
        const at = tries.map(([x, y, a]) => ({ x, y, a, b: { x0: a === "middle" ? x - w / 2 : a === "start" ? x : x - w, x1: a === "middle" ? x + w / 2 : a === "start" ? x + w : x, y0: y - hh / 2, y1: y + hh / 2 } })).find((t) => !hit(t.b));
        if (!at) { hidden++; return; }
        placed.push(at.b);
        const tx = c.text(at.x, at.y, o.lab, { cls: "ch-lab ch-ptlab", anchor: at.a, baseline: "central", s: o.s, parent: o.g });
        c.fade(tx, { delay: o.delay, rise: 0 });
      });
      if (hidden) c.notice(`${hidden} of ${labs.length} point names have no room; hover a dot for its name`, `${labs.length} 个点名中有 ${hidden} 个放不下；悬停点可看名字`);
    }
    c.legend(M.keys.map((s) => ({ key: s, label: c.chart.sIndex.get(s).label })), { mode: dumb ? "pin" : "filter" });
  }
  C.register("dot", { draw: (c) => drawDot(c, false), csv: matCSV });
  C.register("dumbbell", { draw: (c) => drawDot(c, true), csv: matCSV });

  /* ================================================================ slope and bump */
  // slope: each item's value at two moments; colour says up or down (or series colours with colorBy: "series")
  function drawSlope(c) {
    const spec = c.spec, M = matrixOf(c), VA = spec.valueAxis || {};
    const [a, b] = M.keys, items = M.cats.filter((k) => (M.get(k, a) || {}).v != null && (M.get(k, b) || {}).v != null);
    const v = (k, s) => (M.get(k, s) || {}).v, d = (k) => v(k, b) - v(k, a);
    const font = "600 11.5px Inter, system-ui, sans-serif";
    const fv = (x) => C.fmt(x, VA.format || { dec: 2 });
    const skipped = M.cats.length - items.length;
    if (skipped) c.notice(`${skipped} without both values left out`, `${skipped} 项缺少一端的数值，已略去`);
    // up to 12 items: every line named on both sides. More: the 3 biggest rises and falls are named and coloured,
    // the rest pale; hover any line to light and name it
    const crowd = items.length > 12 || items.length * 14 > c.H - 46;
    const byChg = items.slice().sort((p, q) => d(q) - d(p));
    const named = new Set(crowd ? byChg.slice(0, 3).concat(byChg.slice(-3)) : items);
    if (crowd) c.notice(`${items.length} items: the 3 biggest rises and falls are named; hover a line for the others`, `${items.length} 项：只标出升幅和降幅最大的各 3 项；其余悬停查看`);
    if (items.length > 30) c.notice("Over 30 items: a dumbbell chart sorted by change reads better", "超过 30 项：按变化排序的哑铃图更好读");
    const want = (k, side) => (side ? `${fv(v(k, b))}  ${L(k)}` : `${L(k)}  ${fv(v(k, a))}`);
    const cap = c.W * 0.34, list = [...named];
    // names too long for a third of the width are written once, at the right end, with up to 55% of it; the left
    // end keeps its values. Past that, names keep their start and end ("Spreads…heets"); when even that leaves under
    // ~5 characters, only values show
    const needR = Math.max(40, ...list.map((k) => C.measure(want(k, 1), font))), oneSide = needR > cap;
    const lwL = (oneSide ? Math.max(40, ...list.map((k) => C.measure(fv(v(k, a)), font))) : Math.min(cap, Math.max(40, ...list.map((k) => C.measure(want(k, 0), font))))) + 14;
    const lwR = Math.min(oneSide ? c.W * 0.55 : cap, needR) + 14;
    const nameRoom = (lw, k, side) => lw - 14 - C.measure(fv(v(k, side ? b : a)) + "  ", font);
    const noNames = list.some((k) => (!oneSide && nameRoom(lwL, k, 0) < 36) || nameRoom(lwR, k, 1) < 36);
    if (noNames) c.notice("Narrow block: names are in the tooltip", "区块较窄：名字放在提示框里");
    // the crossing space is about 1.6 × the plot's height (spec.slopeRatio), so a change keeps a readable slope; the
    // labels stay beside the lines and the whole figure centres in a wider block
    const mL = (noNames ? Math.min(lwL, 56) : lwL) + 6, mR = (noNames ? Math.min(lwR, 56) : lwR) + 6;
    const room = Math.max(110, c.W - mL - mR), plotW = clamp((c.H - 42) * (spec.slopeRatio || 1.6), 200, room), spareW = Math.max(0, c.W - mL - mR - plotW) / 2;
    c.setMargins({ t: 30, b: 12, l: mL + spareW, r: mR + spareW });
    const vals = items.flatMap((k) => [v(k, a), v(k, b)]);
    const sy = C.scale.linear({ domain: VA.domain || C.extent(vals), range: [c.h, 0], nice: false, pad: 0.04 });
    c.scales = { x: Object.assign((k) => (String(k) === String(a) ? 0 : String(k) === String(b) ? c.w : NaN), { kind: "point", domain: [a, b] }), y: sy };
    c.text(0, -16, L(c.chart.sIndex.get(a).label), { cls: "ch-at", anchor: "middle" }); c.text(c.w, -16, L(c.chart.sIndex.get(b).label), { cls: "ch-at", anchor: "middle" });
    el("line", { x1: 0, x2: 0, y1: -4, y2: c.h, class: "ch-base" }, c.axes); el("line", { x1: c.w, x2: c.w, y1: -4, y2: c.h, class: "ch-base" }, c.axes);
    const tone = (k) => (spec.colorBy === "series" ? null : Math.abs(d(k)) < (spec.flat ?? 0.005) ? "mid" : d(k) > 0 === (spec.better !== "down") ? "pos" : "neg");
    const colOf = (k) => (spec.colorBy === "series" ? c.color(items.indexOf(k)) : tone(k) === "mid" ? "var(--ch-base)" : Charts.semColor(tone(k)));
    const inkOf = (k) => (spec.colorBy === "series" ? c.ink(items.indexOf(k)) : tone(k) === "mid" ? "var(--ink-2)" : Charts.semInk(tone(k)));
    const L1 = list.map((k) => ({ k, y: sy(v(k, a)) })), R1 = list.map((k) => ({ k, y: sy(v(k, b)) }));
    C.dodge(L1, 16, 0, c.h); C.dodge(R1, 16, 0, c.h);
    const lines = el("g", { class: "ch-lines" }, c.marks), dots = el("g", null, c.marks);
    // few lines that barely overlap: shade each change as a triangle from its start level, rise in one hue and fall in
    // another, fading in from the left; with more lines or more overlap the shades would only muddy each other
    if (spec.shade !== false && !crowd && items.length <= 6) {
      const iv = items.map((k) => [Math.min(sy(v(k, a)), sy(v(k, b))), Math.max(sy(v(k, a)), sy(v(k, b)))]);
      const overlap = iv.some(([lo, hi], i) => iv.slice(i + 1).some(([a, b]) => Math.min(hi, b) - Math.max(lo, a) > 2));
      if (!overlap && spec.colorBy !== "series") {
        const gU = c.gradient(Charts.semColor("pos"), { horizontal: true, stops: [[0, 0], [1, 0.34]] }), gD = c.gradient(Charts.semColor("neg"), { horizontal: true, stops: [[0, 0], [1, 0.34]] });
        const shG = el("g", { class: "ch-slope-shade" }, c.under);
        items.forEach((k) => { const y0 = sy(v(k, a)), y1 = sy(v(k, b)); if (Math.abs(y1 - y0) < 2 || tone(k) === "mid") return;
          el("path", { d: `M0,${y0.toFixed(1)}L${c.w.toFixed(1)},${y1.toFixed(1)}L${c.w.toFixed(1)},${y0.toFixed(1)}Z`, style: `fill:${tone(k) === "pos" ? gU : gD}`, "data-s": String(k) }, shG); });
        if (shG.childElementCount) { c.sweep(shG, { dur: 900 }); c.notice("Few lines, little overlap: each rise and fall is shaded", "线少、重叠少：每段升降都加了阴影"); }
      }
    }
    // pale lines first, named ones on top
    items.slice().sort((p, q) => named.has(p) - named.has(q)).forEach((k) => {
      const on = named.has(k), col = colOf(k), y0 = sy(v(k, a)), y1 = sy(v(k, b)), key = String(k);
      const tip = () => C.tipHTML(L(k), [[null, L(c.chart.sIndex.get(a).label), fv(v(k, a))], [null, L(c.chart.sIndex.get(b).label), fv(v(k, b))], [col, C.t("Change", "变化"), C.fmt(d(k), { sign: true, ...(VA.format || { dec: 2 }) }), true]]);
      const ln = el("path", { d: `M0,${y0}L${c.w},${y1}`, class: "ch-line" + (on ? "" : " ch-quiet"), style: `stroke:${on ? col : "var(--ch-base)"};--c:${col};stroke-width:${on ? 2.25 : 1.5}`, "data-s": key }, lines);
      const hit = el("path", { d: `M0,${y0}L${c.w},${y1}`, class: "ch-linehit", "data-s": key }, lines);
      c.mark(hit, { s: key, label: `${L(k)}: ${fv(v(k, a))} → ${fv(v(k, b))}`, tip });
      [[0, y0], [c.w, y1]].forEach(([x, y]) => { const p = C.quietDot(dots, x, y, { r: on ? 3.6 : 2.8, color: col, on, defs: c.defs, s: key }); if (on) c.pop(p.firstChild, { delay: x ? 120 : 40 }); });
    });
    c.sweep(lines, { dur: 900 });
    list.forEach((k, i) => {
      const key = String(k), nm = (lw, side) => (noNames ? "" : C.fitMiddle(L(k), nameRoom(lw, k, side), font));
      const nl = oneSide ? "" : nm(lwL, 0), nr = nm(lwR, 1);
      const tl = c.text(-16, L1[i].ly, nl ? `${nl}  ${fv(v(k, a))}` : fv(v(k, a)), { cls: "ch-lab", anchor: "end", baseline: "central", s: key, style: `fill:${inkOf(k)}` });
      const tr = c.text(c.w + 16, R1[i].ly, nr ? `${fv(v(k, b))}  ${nr}` : fv(v(k, b)), { cls: "ch-lab", anchor: "start", baseline: "central", s: key, style: `fill:${inkOf(k)}` });
      // a name moved off its dot to keep the column readable gets a short leader back to the dot
      [[L1[i], -5, -13], [R1[i], c.w + 5, c.w + 13]].forEach(([p, x0, x1]) => { if (Math.abs(p.ly - p.y) > 2.5) c.fade(el("path", { d: `M${x0},${p.y.toFixed(1)}L${x1},${p.ly.toFixed(1)}`, class: "ch-flead", "data-s": key }, c.labels), { delay: 80, rise: 0 }); });
      [tl, tr].forEach((t) => { if (!t.textContent.includes(L(k)) && !t.querySelector("title")) el("title", { text: L(k) }, t); c.mark(t, { s: key }); });
      c.fade(tl, { delay: 80 }); c.fade(tr, { delay: 80 });
    });
    c.svg.classList.add("ch-slope");
    slopeBrush(c, { sy, items, v, a, b, fv });
  }
  /* by hand (with Gesture loaded): a drag along either axis keeps the lines that start (left axis) or end (right axis)
     in that range in the chart's selection: a soft band on the axis, the other lines dim, the chip names the range
     (Esc or Clear releases). A press that does not move still pins a line's card. */
  function slopeBrush(c, o) {
    const chart = c.chart, sel = chart.selection, G = window.Gesture; if (!G) return;
    // lines, dots and names join the selection by their item (the line's hit path keeps pinning by its series key)
    [c.marks, c.labels].forEach((g) => g.querySelectorAll("[data-s]:not(.ch-linehit)").forEach((n) => n.setAttribute("data-k", n.getAttribute("data-s"))));
    const band = el("rect", { class: "ch-slope-band", width: 14, rx: 7 }, c.under), name = (s) => L(chart.sIndex.get(s).label);
    const paint = (side, r) => { if (!r) { band.style.display = "none"; return; } const y0 = o.sy(r[1]), y1 = o.sy(r[0]);
      band.style.display = ""; band.setAttribute("x", (side === o.a ? 0 : c.w) - 7); band.setAttribute("y", Math.min(y0, y1).toFixed(1)); band.setAttribute("height", Math.abs(y1 - y0).toFixed(1)); };
    const set = (side, r) => sel.set(o.items.filter((k) => { const x = o.v(k, side); return x >= r[0] && x <= r[1]; }).map(String), { range: r, source: `slope:${side}`, label: `${name(side)} ${o.fv(r[0])}–${o.fv(r[1])}` });
    const mine = sel.range && /^slope:/.test(sel.source || "") ? sel.source.slice(6) : null;
    paint(mine === String(o.a) ? o.a : mine === String(o.b) ? o.b : null, mine ? sel.range : null);
    chart._slope = { c, paint, set, o };
    if (chart._slopeDrag) return;
    chart._slopeDrag = G.drag(chart.svg, {
      start(e) { const S = chart._slope; if (!S || S.c !== chart.frame || e.target.closest(".ch-li")) return null; const r = chart.svg.getBoundingClientRect(), m = S.c.m, X = e.clientX - r.left - m.l;
        const at = (ev) => S.o.sy.invert(clamp(ev.clientY - r.top - m.t, 0, S.c.h)); return { S, side: X < S.c.w / 2 ? S.o.a : S.o.b, at, v0: at(e), tm: 0 }; },
      // a redraw while the drag runs (the selection changing) starts a new drawing: paint the current one
      move(q, dx, dy, e) { const x = q.at(e); q.r = [Math.min(q.v0, x), Math.max(q.v0, x)]; chart.unpin(); C.tip.hide(); chart._slope.paint(q.side, q.r);
        if (!q.tm) q.tm = setTimeout(() => { q.tm = 0; chart._slope.set(q.side, q.r); }, 120); },
      end(q) { clearTimeout(q.tm); if (q.r && q.r[1] > q.r[0]) chart._slope.set(q.side, q.r); },
    });
    if (!chart._slopeSub) chart._slopeSub = sel.on(() => { const S = chart._slope; if (S && !(sel.range && /^slope:/.test(sel.source || ""))) S.paint(null, null); });
    c.legend([]);
  }
  C.register("slope", { draw: drawSlope, csv: matCSV });

  // bump chart: rank over time. Rows {x, by, value} (rank computed, higher value = rank 1 unless better: "down") or {x, by, rank}
  function drawBump(c) {
    const spec = c.spec, xf = acc(spec.x && spec.x.field, (d) => d.x), sf = acc(spec.by || "series"), vf = acc(spec.value, (d) => d.value), rf = spec.rank ? acc(spec.rank) : null;
    const rows = c.data || [], xs = [...new Set(rows.map((d) => +new Date(xf(d)) || xf(d)))];
    const isTime = rows[0] && xf(rows[0]) instanceof Date;
    const items = [...new Set(rows.map((d) => String(sf(d))))];
    if (!c.series.length) c.chart.setSeries(items.map((k) => ({ key: k, label: k })));
    const rank = new Map();
    xs.forEach((x) => { const at = rows.filter((d) => (+new Date(xf(d)) || xf(d)) === x);
      const sorted = rf ? at : at.slice().sort((p, q) => (spec.better === "down" ? vf(p) - vf(q) : vf(q) - vf(p)));
      sorted.forEach((d, i) => rank.set(String(sf(d)) + "\u0000" + x, { r: rf ? rf(d) : i + 1, v: vf(d) })); });
    const n = items.length, font = "600 11.5px Inter, system-ui, sans-serif";
    const lab = (k) => L((c.chart.sIndex.get(k) || {}).label ?? k);
    // end labels in full: a long one ("model · harness") takes two lines (the harness under it, quieter) when the ranks
    // are far enough apart, in a column up to 30 % of the block, before it is cut in the middle
    const parts = (k) => { const s = lab(k), i = s.indexOf(" · "); return i > 0 ? [s.slice(0, i), s.slice(i + 3)] : C.lines2(s, font); };
    const oneW = Math.max(...items.map((k) => C.measure(lab(k), font))), two = oneW > c.W * 0.2 && (c.H - 38) / Math.max(1, n - 1) >= 24;
    const lwL = C.measure("#" + n) + 16, lwR = Math.min(c.W * 0.3, two ? Math.max(...items.map((k) => Math.max(...parts(k).map((p) => C.measure(p, font))))) : oneW) + 16;
    c.setMargins({ t: 12, b: 26, l: lwL, r: lwR });
    const sx = C.scale.linear({ domain: [0, xs.length - 1], range: [0, c.w], nice: false });
    const sy = C.scale.linear({ domain: [1, n], range: [0, c.h], nice: false });
    c.scales = { x: Object.assign((v) => { const i = xs.findIndex((x) => +x === +v || String(x) === String(v)); return i < 0 ? NaN : sx(i); }, { kind: "point", domain: xs }), y: sy };
    const xl = xs.map((x) => (isTime ? C.fmtDate(x, spec.xUnit || "day") : L(x))), every = Math.max(1, Math.ceil((Math.max(...xl.map((t) => C.measure(t))) + 12) / (c.w / Math.max(1, xs.length - 1))));
    xs.forEach((x, i) => { el("line", { x1: sx(i), x2: sx(i), y1: -4, y2: c.h + 4, class: "ch-grid" }, c.axes); if (i % every && i !== xs.length - 1) return; if (i !== xs.length - 1 && xs.length - 1 - i < every) return;
      c.text(sx(i), c.h + 18, xl[i], { cls: "ch-tk", anchor: "middle" }); });
    const rEvery = Math.max(1, Math.ceil(14 / Math.max(1, sy(2) - sy(1))));
    for (let r = 1; r <= n; r++) if ((r - 1) % rEvery === 0) c.text(-12, sy(r), "#" + r, { cls: "ch-tk", anchor: "end", baseline: "central" });
    // up to 8 items each in its colour; more: all pale, the top 3 at the end in colour, hover lights any
    const crowd = n > 8, lastRank = (k) => { const q = rank.get(k + "\u0000" + xs[xs.length - 1]); return q ? q.r : 1e9; };
    const top = new Set(crowd ? items.slice().sort((p, q) => lastRank(p) - lastRank(q)).slice(0, 3) : items);
    if (crowd) c.notice(`${n} items: the top 3 are coloured; hover a line to follow any other`, `${n} 项：前 3 名着色；悬停一条线可跟踪其他项`);
    const labelAll = n * 14 <= c.h + 10;
    const linesG = el("g", { class: "ch-lines" }, c.marks), dotsG = el("g", null, c.marks);
    const at = (x) => 60 + 1100 * Math.pow(clamp(x / Math.max(1, c.w), 0, 1), 1.9);
    items.slice().sort((p, q) => top.has(p) - top.has(q)).forEach((k) => {
      const pts = xs.map((x, i) => { const q = rank.get(k + "\u0000" + x); return q ? [sx(i), sy(q.r), q, i] : null; }).filter(Boolean);
      if (!pts.length) return;
      const on = top.has(k), col = c.color(k), shown = on ? col : "var(--ch-base)";
      const d = C.curves.bump(pts.map((p) => [p[0], p[1]]));
      const ln = el("path", { d, class: "ch-line" + (on ? "" : " ch-quiet"), style: `stroke:${shown};--c:${col};stroke-width:${on ? 3 : 1.75}`, "data-s": k }, linesG);
      const hit = el("path", { d, class: "ch-linehit", "data-s": k }, linesG);
      c.mark(hit, { s: k, label: lab(k), tip: () => C.tipHTML(lab(k), pts.map((p) => [null, isTime ? C.fmtDate(xs[p[3]]) : L(xs[p[3]]), `#${p[2].r} · ${C.fmt(p[2].v, spec.valueFormat || { dec: 2 })}`])) });
      pts.forEach((p, i) => { const dd = C.quietDot(dotsG, p[0], p[1], { r: on ? 3.8 : 2.8, color: col, on, defs: c.defs, s: k });
        c.mark(dd, { s: k, tip: () => C.tipHTML(lab(k), [[col, isTime ? C.fmtDate(xs[p[3]]) : L(xs[p[3]]), `#${p[2].r}`], [null, C.t("Value", "数值"), C.fmt(p[2].v, spec.valueFormat || { dec: 2 })]]) });
        c.pop(dd.firstChild, { delay: at(p[0]) }); });
      if (labelAll || on) { const last = pts[pts.length - 1], wrap = two && C.measure(lab(k), font) > lwR - 14;
        const t = c.text(c.w + 10, last[1], wrap ? "" : C.fitMiddle(lab(k), lwR - 14, font), { cls: "ch-lab", baseline: "central", s: k, style: `fill:${on ? c.ink(k) : "var(--ink-3)"}` });
        if (wrap) parts(k).forEach((p, j) => el("tspan", { x: +(c.w + 10).toFixed(1), dy: j ? 13 : -6.5, text: C.fitMiddle(p, lwR - 14, font), style: j ? "fill:var(--ink-3);font-weight:500" : null }, t));
        c.mark(t, { s: k }); c.fade(t, { delay: 120 }); }
    });
    c.sweep(linesG);
    c.legend([]);
  }
  C.register("bump", { draw: drawBump });

  /* ================================================================ waterfall */
  // rows {label, value, kind: "total"|"delta"}; the first row is a total; deltas step from the running sum
  function drawWaterfall(c) {
    const spec = c.spec, f = F(c), VA = spec.valueAxis || {};
    let run = 0;
    const rows = (c.data || []).map((d, i) => { const v = num(f.val(d)) ?? 0, kind = d.kind || (i === 0 ? "total" : "delta");
      const a = kind === "total" ? 0 : run, b = kind === "total" ? v : run + v; run = b; return { k: f.cat(d), v, kind, a, b, d }; });
    const lo = Math.min(0, ...rows.map((r) => Math.min(r.a, r.b))), hi = Math.max(...rows.map((r) => Math.max(r.a, r.b)));
    const fr = c.frame({ x: { type: "band", domain: rows.map((r) => r.k), padding: 0.28 }, y: { type: "linear", domain: VA.domain || [lo, hi], zero: !VA.domain, label: VA.label, format: VA.format, nice: !VA.domain, pad: VA.domain ? 0 : 0.08 }, grid: gridRule(c, "waterfall") });
    const sx = fr.x, sy = fr.y, bw = colW(c, sx.step);
    const fmtv = (r) => (r.kind === "total" ? C.fmt(r.v, VA.format || {}) : C.fmt(r.v, { sign: true, ...(VA.format || {}) }));
    rows.forEach((r, i) => {
      const lo = sy.domain[0], xc = sx.mid(r.k), y0 = sy(Math.max(lo, r.a)), y1 = sy(Math.max(lo, r.b)), up = r.b >= r.a;
      const col = r.kind === "total" ? "var(--ch-total)" : Charts.semColor(up === (spec.better !== "down") ? "pos" : "neg");
      // a step floats: its free end is the one the change points to
      const bar = c.bar(c.marks, { x: xc - bw / 2, y: Math.min(y0, y1), w: bw, h: Math.max(1.5, Math.abs(y1 - y0)), ends: endsOf(c), dir: r.kind === "total" || up ? "up" : "down", color: col, delay: stg(i, rows.length, 110, 900), dur: 520 });
      c.mark(bar, { k: r.k, hot: "glow", label: `${L(r.k)}: ${fmtv(r)}`, tip: () => C.tipHTML(L(r.k), [[col, r.kind === "total" ? C.t("Total", "合计") : C.t("Change", "变化"), fmtv(r), true], [null, C.t("Running total", "累计"), C.fmt(r.b, VA.format || {})]]) });
      const tv = c.text(xc, Math.min(y0, y1) - 6, fmtv(r), { cls: "ch-val", anchor: "middle", style: r.kind === "total" ? "" : `fill:${Charts.semInk(up === (spec.better !== "down") ? "pos" : "neg")}` });
      c.fade(tv, { delay: stg(i, rows.length, 110, 900) + 240 });
      // a faint connector carries the running total to the next bar
      if (i < rows.length - 1) { const nx = sx.mid(rows[i + 1].k) - bw / 2; const con = el("line", { x1: xc + bw / 2, x2: nx, y1: y1, y2: y1, class: "ch-connector" }, c.under); c.fade(con, { delay: stg(i, rows.length, 110, 900) + 340, rise: 0 }); }
    });
    c.legend([{ key: "t", label: { en: "Total", zh: "合计" }, color: "var(--ch-total)", shape: "bar" }, { key: "p", label: { en: spec.better === "down" ? "Lowers" : "Raises", zh: spec.better === "down" ? "降低" : "提高" }, color: Charts.semColor("pos"), shape: "bar" }, { key: "n", label: { en: spec.better === "down" ? "Raises" : "Lowers", zh: spec.better === "down" ? "提高" : "降低" }, color: Charts.semColor("neg"), shape: "bar" }]);
  }
  C.register("waterfall", { draw: drawWaterfall, csv: (ch) => { const s = ch.spec, cat = acc(s.cat, (d) => d.label), v = acc(s.value, (d) => d.value); return [["label", "value", "kind"], ...(ch.data || []).map((d, i) => [L(cat(d)), v(d), d.kind || (i ? "delta" : "total")])]; } });

  /* ================================================================ bullet: measure against a target and bands */
  // rows {label, value, target, bands:[poor, ok, max]} on one scale per row (or spec.max shared)
  // the target marker of a bullet chart (proposal "bullet-target"): "triangle" (a small marker above the track, the
  // default), "notch" (a rounded tick cut into the track), "pill" (a short upright pill on the track), "band" (a
  // translucent target zone with a fine centre line), "line" (the plain line)
  const targetMark = (c, x, yc, bh, kind, col = "var(--ch-4)") => {
    const g = el("g", { class: "ch-target ch-target-" + kind });
    if (kind === "triangle") { el("path", { d: `M${x - 5},${yc - bh / 2 - 9}L${x + 5},${yc - bh / 2 - 9}Q${x + 5.6},${yc - bh / 2 - 9} ${x + 5.1},${yc - bh / 2 - 8.3}L${x + 0.6},${yc - bh / 2 - 2.6}Q${x},${yc - bh / 2 - 1.9} ${x - 0.6},${yc - bh / 2 - 2.6}L${x - 5.1},${yc - bh / 2 - 8.3}Q${x - 5.6},${yc - bh / 2 - 9} ${x - 5},${yc - bh / 2 - 9}Z`, style: `fill:${col}` }, g);
      el("rect", { x: x - 1.5, y: yc - bh / 2, width: 3, height: bh, class: "ch-target-ring" }, g); el("rect", { x: x - 0.5, y: yc - bh / 2, width: 1, height: bh, style: `fill:${col}` }, g); }
    else if (kind === "pill") { el("path", { d: C.barPath(x - 4.5, yc - bh / 2 + 1, 9, bh - 2, { ends: "pill" }), class: "ch-target-ring" }, g); el("path", { d: C.barPath(x - 3, yc - bh / 2 + 2.5, 6, bh - 5, { ends: "pill" }), style: `fill:${col}` }, g); }
    else if (kind === "band") { el("rect", { x: x - 6, y: yc - bh / 2 - 3, width: 12, height: bh + 6, rx: 4, style: `fill:none;stroke:color-mix(in oklab, ${col} 55%, var(--paper));stroke-width:1.2` }, g); el("rect", { x: x - 0.75, y: yc - bh / 2 - 3, width: 1.5, height: bh + 6, rx: 0.75, style: `fill:${col}` }, g); }
    else if (kind === "line") el("path", { d: C.barPath(x - 1.5, yc - bh / 2 - 2, 3, bh + 4, { r: 1.5 }), style: `fill:${col}` }, g);
    else { el("path", { d: C.barPath(x - 4.2, yc - bh / 2 - 4.5, 8.4, bh + 9, { ends: "pill" }), class: "ch-target-ring" }, g); el("path", { d: C.barPath(x - 2.4, yc - bh / 2 - 3, 4.8, bh + 6, { ends: "pill" }), style: `fill:${col}` }, g); }
    c.marks.appendChild(g); return g;
  };
  function drawBullet(c) {
    const spec = c.spec, f = F(c), rows = (c.data || []).map((d) => ({ k: f.cat(d), v: num(f.val(d)) ?? 0, t: num(d.target), bands: d.bands || [], d }));
    const cats = rows.map((r) => r.k), lw = labelW(c, cats);
    growRows(c, cats.length, 32, 40);
    const fmtv = (v) => C.fmt(v, (spec.valueAxis || {}).format || {});
    const vw = clamp(Math.max(...rows.map((r) => C.measure(fmtv(r.v), valFont))) + 4, 28, 64);
    const shared = spec.max != null;
    if (rows.some((r) => r.t == null)) c.notice("Rows without a target show only the value and bands", "没有目标的行只显示数值和区间");
    if (shared && rows.some((r) => r.v > spec.max)) c.notice("Values past the scale end at its edge; the number is exact", "超出刻度的数值画到边缘为止，数字是准确的");
    c.setMargins({ t: 6, b: shared ? 26 : 8, l: lw, r: vw + 14 });
    const sy = C.scale.band({ domain: cats, range: [0, c.h], padding: 0.42, outer: 0.2 }); c.scales.y = sy;
    const bh = clamp(sy.bw, 12, 22), mh = Math.max(5, Math.round(bh / 3));
    // one hue for the whole row: the bands are three clearly spaced pale steps of the value's own colour (poor the
    // strongest), the value is that colour at full strength, the target is its deep ink (a dark mark reads as "the line
    // to reach" at a glance and never competes with the bar's colour)
    const vcol = spec.color ? Charts.semColor(spec.color) : "var(--ch-1)", tcol = `color-mix(in oklab, ${vcol} 42%, var(--ink))`;
    const tints = [`color-mix(in oklab, ${vcol} 30%, var(--paper))`, `color-mix(in oklab, ${vcol} 17%, var(--paper))`, `color-mix(in oklab, ${vcol} 7%, var(--paper))`];
    let sxShared = shared ? C.scale.linear({ domain: [0, spec.max], range: [0, c.w], nice: false }) : null;
    if (shared) c.axisX(sxShared, { format: (spec.valueAxis || {}).format, label: (spec.valueAxis || {}).label, baseline: false });
    rows.forEach((r, i) => {
      const max = shared ? spec.max : Math.max(r.v, r.t || 0, ...(r.bands.length ? [r.bands[r.bands.length - 1]] : [1]));
      const sx = sxShared || C.scale.linear({ domain: [0, max], range: [0, c.w], nice: false });
      const yc = sy.mid(r.k);
      catLabel(c, r.k, yc, lw);
      // bands as one rounded track (radius ≈ 40% of its height) on a soft shadow: poor (strongest tint) → good (faintest)
      const tr = Math.min(bh * 0.46, 10), clipId = c.uid("bt"), cp = el("clipPath", { id: clipId }, c.defs);
      // the shadow as two soft offset layers in the accent (no CSS filter: filters re-layerize on every animated frame)
      // every piece of a row carries its glide key, so the row moves as one (a re-sort, a drag by hand)
      [[7, 3.6, 0.13], [2.6, 1.8, 0.2]].forEach(([sp, dy, op], si) => el("path", { d: C.barPath(-sp / 2, yc - bh / 2 + dy - sp / 4, c.w + sp, bh + sp / 2, { r: tr + sp / 3 }), class: "ch-bullet-shadow", style: `opacity:${op};fill:${vcol}`, "data-glide": `s${si}:${r.k}` }, c.under));
      el("path", { d: C.barPath(0, yc - bh / 2, c.w, bh, { r: tr }), class: "ch-bullet-paper", "data-glide": "p:" + r.k }, c.under);
      el("path", { d: C.barPath(0, yc - bh / 2, c.w, bh, { r: tr }) }, cp);
      const bandG = el("g", { "clip-path": `url(#${clipId})`, "data-glide": "n:" + r.k }, c.under);
      let x0 = 0; (r.bands.length ? r.bands : [max]).forEach((b, bi, arr) => { const x1 = Math.min(c.w, sx(b)); el("rect", { x: x0, y: yc - bh / 2, width: Math.max(0, x1 - x0), height: bh, class: "ch-bullet-band", style: `fill:${tints[Math.min(2, bi + (3 - arr.length))]}` }, bandG); x0 = x1; });
      const good = r.t == null || (spec.better === "down" ? r.v <= r.t : r.v >= r.t);
      const bar = c.bar(c.marks, { x: 0, y: yc - mh / 2, w: Math.max(1, Math.min(c.w, sx(r.v))), h: mh, dir: "right", color: vcol, glide: "b:" + r.k, delay: 80 + i * 60 });
      c.mark(bar, { k: r.k, label: `${L(r.k)}: ${fmtv(r.v)}${r.t != null ? `, target ${fmtv(r.t)}` : ""}`,
        tip: () => C.tipHTML(L(r.k), [[vcol, C.t("Value", "数值"), fmtv(r.v), true]].concat(r.t != null ? [[tcol, C.t("Target", "目标"), fmtv(r.t)], [null, good ? C.t("Meets the target", "达到目标") : C.t("Below the target", "未达目标"), ""]] : [])) });
      if (r.t != null) { const tk = targetMark(c, Math.min(c.w, sx(r.t)), yc, bh, spec.target || "triangle", tcol); tk.setAttribute("data-glide", "t:" + r.k); c.pop(tk, { delay: 600 + i * 60 }); }
      const tv = c.text(c.w + 10 + vw, yc, fmtv(r.v), { cls: "ch-val", anchor: "end", baseline: "central", style: good ? "" : "fill:var(--bad)" }); tv.setAttribute("data-glide", "v:" + r.k); c.fade(tv, { delay: 400 + i * 60, rise: 0 });
    });
    c.legend([{ key: "v", label: { en: "Value", zh: "数值" }, color: vcol, shape: "bar" }, { key: "t", label: { en: "Target", zh: "目标" }, color: tcol, shape: "line" }, { key: "b", label: { en: "Poor · fair · good", zh: "差 · 一般 · 好" }, color: tints[0], shape: "bar" }]);
  }
  C.register("bullet", { draw: drawBullet, hand: "order", csv: (ch) => [["label", "value", "target"], ...(ch.data || []).map((d) => [L(acc(ch.spec.cat, (x) => x.label)(d)), acc(ch.spec.value, (x) => x.value)(d), d.target ?? ""])] });

  /* ================================================================ donut and progress rings */
  const arcPath = (cx, cy, r0, r1, a0, a1, gap) => {
    const p1 = Math.min((gap / 2) / r1, (a1 - a0) / 2.2), p0 = Math.min((gap / 2) / r0, (a1 - a0) / 2.2);
    const A0 = a0 + p1, A1 = a1 - p1, B0 = a0 + p0, B1 = a1 - p0, big = A1 - A0 > Math.PI ? 1 : 0, bigI = B1 - B0 > Math.PI ? 1 : 0;
    const pt = (r, a) => `${(cx + r * Math.sin(a)).toFixed(2)},${(cy - r * Math.cos(a)).toFixed(2)}`;
    return `M${pt(r1, A0)}A${r1},${r1} 0 ${big} 1 ${pt(r1, A1)}L${pt(r0, B1)}A${r0},${r0} 0 ${bigI} 0 ${pt(r0, B0)}Z`;
  };
  const ringPath = (cx, cy, r0, r1) => `M${cx},${cy - r1}A${r1},${r1} 0 1 1 ${cx},${cy + r1}A${r1},${r1} 0 1 1 ${cx},${cy - r1}ZM${cx},${cy - r0}A${r0},${r0} 0 1 0 ${cx},${cy + r0}A${r0},${r0} 0 1 0 ${cx},${cy - r0}Z`;
  const circlePath = (cx, cy, r) => `M${cx},${cy - r}A${r},${r} 0 1 1 ${cx - 0.01},${cy - r}`;
  /* Donut (B on #/chartstyle: names and shares outside on smooth leaders; flat fills, no gradient).
     Options: labels "outside" (default) | "both" (shares inside the ring, names outside) | "ring" (shares on the ring) |
     "none"; gap (px between segments, 3; 0 = none); maxParts (5, or 12 with outside labels; the rest join "Other");
     parent (a field: a nested donut, the parents as an inner ring with their names inside, the children around it in
     lighter steps of the parent's hue, named outside); rings { by, order } (concentric rings, one per run, named at
     the left); centerPie { data, label, ringLabel } (a second dataset as a small pie in the hole, its shares inside);
     gradient and capsules (kept for reference, not defaults). Outside labels never overlap: each side takes as many as
     fit (15 px apart, biggest first); the rest go to a short legend under the chart. */
  function drawDonut(c) {
    const spec = c.spec, f = F(c), LAB = (r) => f.cat(r.d) ?? r.d.label, labels = spec.labels || "outside", out = labels === "outside" || labels === "both";
    const pf = spec.parent ? acc(spec.parent) : null;
    const ringF = !pf && spec.rings ? acc(spec.rings.by) : null;
    const ringKeys = ringF ? spec.rings.order || [...new Set((c.data || []).map(ringF))] : [null];
    const maxP = spec.maxParts || (out ? 12 : 5);
    const rowsOf = (data, cap = maxP) => { let rows = data.map((d, i) => {
      const cat = f.cat(d); return { k: String(cat?.en ?? (typeof cat === "object" ? L(cat) : cat)), v: Math.max(0, num(f.val(d)) ?? 0), d, i };
    });
      if (rows.length > cap) {
        const sorted = rows.slice().sort((p, q) => q.v - p.v), keep = new Set(sorted.slice(0, cap - 1)), rest = rows.filter((r) => !keep.has(r));
        rows = rows.filter((r) => keep.has(r)).concat({ k: "__other", v: rest.reduce((a, r) => a + r.v, 0), d: { label: { en: `Other (${rest.length})`, zh: `其他（${rest.length}）` }, color: "base" }, i: rows.length, n: rest.length });
      }
      return rows; };
    // nested: parents (inner ring) and their children (outer ring), each sorted by size
    let parents = null, sets;
    if (pf) { const by = new Map(); (c.data || []).forEach((d) => { const p = String(pf(d)); if (!by.has(p)) by.set(p, []); by.get(p).push(d); });
      parents = [...by].map(([p, ds]) => ({ k: p, v: ds.reduce((a, d) => a + Math.max(0, num(f.val(d)) ?? 0), 0), d: { label: p }, kids: rowsOf(ds, 6).sort((a, b) => b.v - a.v) })).sort((a, b) => b.v - a.v);
      sets = [parents.flatMap((p) => p.kids.map((r) => ((r.parent = p), r))), parents]; }
    else sets = ringKeys.map((rk) => rowsOf((c.data || []).filter((d) => !ringF || ringF(d) === rk)));
    const independent = ringF && spec.rings.color === "independent";
    if (independent) sets.forEach((set, i) => set.forEach((r) => { r.k = `${i}:${r.k}`; r.ringIdx = i; }));
    const rows = pf ? parents : sets[0], other = rows.find((r) => r.k === "__other"), seriesRows = independent ? sets.flat() : rows;
    if (other) c.notice(`${rows.length - 1 + other.n} parts: the ${other.n} smallest are joined as "Other"; a bar chart would show them all`, `${rows.length - 1 + other.n} 个部分：最小的 ${other.n} 个合并为“其他”；排序条形图可以全部显示`);
    if (!c.series.length || c.series.length !== seriesRows.length || c.series.some((s, i) => s.key !== seriesRows[i].k)) c.chart.setSeries(seriesRows.map((r) => ({ key: r.k, label: LAB(r), color: r.d.color })));
    const outRows = pf ? sets[0] : rows, nameOf = (r) => L(LAB(r));
    c.setMargins({ t: out ? 16 : 6, b: out ? 16 : 6, l: 6, r: 6 });
    const labW = out ? Math.min(c.w * 0.21, Math.max(...outRows.map((r) => C.measure(`${nameOf(r)}${labels === "both" ? "" : " 00%"}`, "600 11.5px Inter")))) + 30 : ringF ? 64 : 0;
    // a long name takes two lines (split at the space nearest its middle) rather than an ellipsis
    const LF = "600 11.5px Inter", split2 = (t, w) => { if (C.measure(t, LF) <= w) return [t]; const ws = t.split(/\s+/); let best = null; for (let i = 1; i < ws.length; i++) { const a = ws.slice(0, i).join(" "), b = ws.slice(i).join(" "), m = Math.max(C.measure(a, LF), C.measure(b, LF)); if (!best || m < best.m) best = { l: [a, b], m }; } return best && best.m <= w * 1.15 ? best.l : [t]; };
    const R = Math.max(24, Math.min(c.w / 2 - labW, c.h / 2)), cx = ringF ? Math.min(c.w / 2, (c.w + labW) / 2) : c.w / 2, cy = c.h / 2;
    const nR = sets.length, gap = spec.gap ?? 3, sep = gap ? 3 : 1;
    // one ring is about a third of the radius (hole ≈ 0.64 R): a thinner ring leaves a large empty hole, a thicker one looks heavy
    const th = pf ? clamp(R * 0.26, 12, 34) : nR > 1 ? clamp((R * 0.62) / nR - sep, 7, 22) : clamp(R * 0.36, 12, 46);
    const thOf = (ri) => (pf && ri === 1 ? th * 0.95 : th), r0 = R - sets.reduce((a, _, ri) => a + thOf(ri) + sep, 0) + sep;
    const g = el("g", null, c.marks), shine = new Map();
    const fillOf = (col) => { if (!spec.gradient) return `color-mix(in srgb, ${col} 88%, white)`; if (shine.has(col)) return shine.get(col);
      const id = c.uid("dg"), gr = el("radialGradient", { id, gradientUnits: "userSpaceOnUse", cx, cy, r: R }, c.defs);
      el("stop", { offset: Math.max(0, r0 / R - 0.02), style: `stop-color:color-mix(in srgb, ${col} 55%, white)` }, gr); el("stop", { offset: 1, style: `stop-color:${col}` }, gr);
      const u = `url(#${id})`; shine.set(col, u); return u; };
    const colOf = (r) => (r.parent ? `color-mix(in srgb, ${c.color(r.parent.k)} ${clamp(90 - r.parent.kids.indexOf(r) * 15, 42, 90)}%, var(--paper))` : c.color(r.k));
    let bigT = null, smallT = null;
    const total = rows.reduce((s, r) => s + r.v, 0), rotL = [], onRing = (t, r, a) => { if (t) rotL.push({ node: t, mode: "point", r, a: a - Math.PI / 2 }); };
    let ro = R;
    sets.forEach((set, ri) => {
      const t = thOf(ri), rin = ro - t, vis = set.filter((r) => !c.hidden(r.parent ? r.parent.k : r.k)), tot = vis.reduce((a, r) => a + r.v, 0) || 1;
      const one = vis.filter((r) => r.v > 0).length === 1, inner = pf && ri === 1;
      let a = 0;
      vis.forEach((r) => { if (r.v <= 0) return; const a1 = a + (r.v / tot) * Math.PI * 2, mid = (a + a1) / 2, col = colOf(r), share = r.v / tot, sk = r.parent ? r.parent.k : r.k;
        let p;
        if (spec.capsules && !one) { const rm = (ro + rin) / 2, gapA = (t * 0.5 + 2.5) / rm, s0 = a + gapA, s1 = Math.max(s0 + 0.001, a1 - gapA), pt = (q) => `${(cx + rm * Math.sin(q)).toFixed(2)},${(cy - rm * Math.cos(q)).toFixed(2)}`;
          p = el("path", { d: `M${pt(s0)}A${rm},${rm} 0 ${s1 - s0 > Math.PI ? 1 : 0} 1 ${pt(s1)}`, class: "ch-arc ch-capsule", style: `stroke:${fillOf(col)};stroke-width:${t};--dx:${(Math.sin(mid) * 3).toFixed(2)}px;--dy:${(-Math.cos(mid) * 3).toFixed(2)}px`, "data-s": sk }, g); }
        else p = el("path", { d: one ? ringPath(cx, cy, rin, ro) : arcPath(cx, cy, rin, ro, a, Math.max(a1, a + 0.02), gap), class: "ch-arc" + (gap ? "" : " seam"), style: `fill:${r.parent ? col : fillOf(col)};--dx:${(Math.sin(mid) * 4).toFixed(2)}px;--dy:${(-Math.cos(mid) * 4).toFixed(2)}px`, "data-s": sk }, g);
        const runL = ringF ? ` · ${L(ringKeys[ri])}` : "", path2 = r.parent ? `${L(LAB(r.parent))} › ` : "";
        // the arc slides out on hover; a still transparent twin takes the pointer, so the slide never moves the target
        const arc = p; p = el("path", { d: arc.getAttribute("d"), class: "ch-archit", style: spec.capsules && !one ? `fill:none;stroke:transparent;stroke-width:${t};stroke-linecap:round` : "fill:transparent" }, g);
        ["pointerenter", "focus"].forEach((ev) => p.addEventListener(ev, () => { if (!c.chart.pinState) arc.classList.add("ch-hover"); }));
        ["pointerleave", "blur"].forEach((ev) => p.addEventListener(ev, () => arc.classList.remove("ch-hover")));
        c.mark(p, { s: sk, k: r.k + (ringF ? "|" + ringKeys[ri] : "") + (r.parent ? "|" + r.parent.k : ""), label: `${path2}${nameOf(r)}${runL}: ${C.fmt(r.v)} (${C.fmt(share, { percent: true, dec: 3 })})`, tip: () => C.tipHTML(path2 + nameOf(r) + runL, [[col, C.t("Count", "数量"), C.fmt(r.v)], [null, C.t("Share", "占比"), C.fmt(share, { percent: true, dec: 3 })]].concat(r.parent ? [[null, C.t(`Share of ${L(LAB(r.parent))}`, `占 ${L(LAB(r.parent))}`), C.fmt(r.v / r.parent.v, { percent: true, dec: 3 })]] : [])) });
        arc.setAttribute("data-k", p.getAttribute("data-k"));
        if (spec.capsules) { p.addEventListener("pointerenter", () => { if (c.chart.pinState || !bigT) return; bigT.textContent = C.fmt(share, { percent: true, dec: 2 }); if (smallT) smallT.textContent = C.fit(nameOf(r), rin * 1.5); });
          p.addEventListener("pointerleave", () => { if (c.chart.pinState || !bigT) return; bigT.textContent = spec.centerValue ?? C.fmt(total); if (smallT) smallT.textContent = L(spec.centerLabel || { en: "total", zh: "合计" }); }); }
        const rm = (ro + rin) / 2, arcLen = (a1 - a) * rm;
        // inside the ring: the share ("ring", "both"), or the parent's name on a nested donut's inner ring, where it fits
        if (inner) { const nm = C.fit(nameOf(r), arcLen - 8, "600 11px Inter"); if (t >= 15 && arcLen > 34 && nm && !nm.endsWith("…")) onRing(c.text(cx + rm * Math.sin(mid), cy - rm * Math.cos(mid), nm, { cls: "ch-val ch-onring", anchor: "middle", baseline: "central", style: `fill:${c.ink(sk)}` }), rm, mid); }
        else if ((labels === "ring" || labels === "both") && arcLen > 30 && t >= 15) onRing(c.text(cx + rm * Math.sin(mid), cy - rm * Math.cos(mid), C.fmt(share, { percent: true, dec: 2 }), { cls: "ch-val ch-onring", anchor: "middle", baseline: "central", style: `fill:${c.ink(sk)}` }), rm, mid);
        if (out && ri === 0) { r._mid = mid; r._share = share; }
        a = a1; });
      // concentric rings: each ring named at the left, level with its band, with a short leader
      if (ringF) { const y = cy - (ro + rin) / 2; el("path", { d: `M${(cx - 4).toFixed(1)},${y.toFixed(1)}H${(cx - R - 10).toFixed(1)}`, class: "ch-leader ch-ringlead" }, c.labels); c.text(cx - R - 14, y, L(ringKeys[ri]), { cls: "ch-note ch-ringlab", anchor: "end", baseline: "central" }); }
      ro = rin - sep;
    });
    // names (and shares) outside on smooth leaders: per side as many as fit 15 px apart, biggest first; the rest listed
    let dropped = [], step = 15;
    if (out) {
      const items = outRows.filter((r) => r._mid != null && !c.hidden(r.parent ? r.parent.k : r.k)).map((r) => ({ r, side: Math.sin(r._mid) >= 0 ? 1 : -1, y: cy - (R + 10) * Math.cos(r._mid) }));
      const shW = labels === "both" ? 0 : C.measure(" 00%", LF);
      items.forEach((it) => { it.lines = split2(nameOf(it.r), labW - 26 - shW); });
      const twoL = items.some((it) => it.lines.length > 1), cap = Math.max(1, Math.floor((c.h + 24) / (step = twoL ? 29 : 15)));
      [1, -1].forEach((sd) => { let its = items.filter((it) => it.side === sd);
        if (its.length > cap) { const keep = new Set(its.slice().sort((p, q) => q.r.v - p.r.v).slice(0, cap)); dropped = dropped.concat(its.filter((it) => !keep.has(it)).map((it) => it.r)); its = its.filter((it) => keep.has(it)); }
        C.dodge(its, step, -10, c.h + 10);
        its.forEach((it) => { const m = it.r._mid, x0 = cx + (R + 2) * Math.sin(m), y0 = cy - (R + 2) * Math.cos(m), x1 = cx + sd * (R + 14), x2 = x1 + sd * 6, sk = it.r.parent ? it.r.parent.k : it.r.k;
          const lead = el("path", { d: `M${x0.toFixed(1)},${y0.toFixed(1)}Q${(cx + (R + 10) * Math.sin(m)).toFixed(1)},${(cy - (R + 10) * Math.cos(m)).toFixed(1)} ${x1.toFixed(1)},${it.ly.toFixed(1)}L${x2.toFixed(1)},${it.ly.toFixed(1)}`, class: "ch-leader", style: `stroke:${colOf(it.r)}` }, c.labels);
          const sh = labels === "both" ? "" : ` ${C.fmt(it.r._share, { percent: true, dec: 2 })}`, L2 = it.lines.length > 1;
          rotL.push({ mode: "column", a: m - Math.PI / 2, prio: it.r.v, lead, nodes: it.lines.map((ln, li) => c.text(x2 + sd * 4, it.ly + (L2 ? (li ? 6.5 : -6.5) : 0), ln + (li === it.lines.length - 1 ? sh : ""), { cls: "ch-lab", anchor: sd > 0 ? "start" : "end", baseline: "central", style: `fill:${c.ink(sk)}` })) }); }); });
    }
    // the centre: a second dataset as a small pie (its shares inside the larger wedges), or the total, big and tabular
    if (spec.centerPie && r0 > 26) {
      const cr = rowsOf(spec.centerPie.data), ct = cr.reduce((s, r) => s + r.v, 0) || 1, pr = r0 - (gap ? 6 : 2); let a = 0;
      cr.forEach((r) => { if (r.v <= 0) return; const a1 = a + (r.v / ct) * Math.PI * 2, pt = (q) => `${(cx + pr * Math.sin(q)).toFixed(2)},${(cy - pr * Math.cos(q)).toFixed(2)}`, col = c.color(r.k), mid = (a + a1) / 2;
        const p = el("path", { d: `M${cx},${cy}L${pt(a)}A${pr},${pr} 0 ${a1 - a > Math.PI ? 1 : 0} 1 ${pt(a1)}Z`, class: "ch-arc ch-centerpie" + (gap ? "" : " seam"), style: `fill:${fillOf(col)}`, "data-s": r.k }, g);
        c.mark(p, { s: r.k, k: "c|" + r.k, label: `${nameOf(r)}, ${L(spec.centerPie.label)}: ${C.fmt(r.v)}`, tip: () => C.tipHTML(`${nameOf(r)} · ${L(spec.centerPie.label)}`, [[col, C.t("Count", "数量"), C.fmt(r.v)], [null, C.t("Share", "占比"), C.fmt(r.v / ct, { percent: true, dec: 3 })]]) });
        if ((a1 - a) * pr * 0.6 > 26 && pr > 30) onRing(c.text(cx + pr * 0.6 * Math.sin(mid), cy - pr * 0.6 * Math.cos(mid), C.fmt(r.v / ct, { percent: true, dec: 2 }), { cls: "ch-val ch-onring", anchor: "middle", baseline: "central", style: `fill:${c.ink(r.k)}` }), pr * 0.6, mid);
        a = a1; });
      c.notice(`Ring: ${L(spec.centerPie.ringLabel || { en: "this week", zh: "本周" })} · centre pie: ${L(spec.centerPie.label)}`, `外环：${L(spec.centerPie.ringLabel || { en: "this week", zh: "本周" })} · 中心饼：${L(spec.centerPie.label)}`);
    } else {
      const big = clamp(r0 * 0.42, 14, 30);
      if (r0 > 30) { bigT = c.text(cx, cy - (r0 > 50 ? 4 : 0), spec.centerValue ?? C.fmt(total), { cls: "ch-big", anchor: "middle", baseline: "central", style: `font-size:${big}px` });
        if (r0 > 50) smallT = c.text(cx, cy + big * 0.62 + 4, L(spec.centerLabel || { en: "total", zh: "合计" }), { cls: "ch-note", anchor: "middle", baseline: "central" }); }
    }
    // sweep in clockwise from twelve o'clock (a mask along the ring)
    g.setAttribute("d", circlePath(cx, cy, (R + r0) / 2));
    c.drawIn(g, { width: R - r0 + 6, dur: 1000 });
    // spec.rotate: the rings turn as one (the total and the ring names stay); names travel in their two columns
    c.rotate({ cx, cy, figure: [g], labels: rotL, grab: { r0: 0, r1: R + 8 }, hold: ".ch-archit, .ch-centerpie",
      column: out ? { colX: R + 24, ry: R + 10, step, lo: -10, hi: c.h + 10, r0: R + 2, rc: R + 10, tail: 6, gap: 4 } : null });
    // the legend: every part when the labels are inside or off; with outside labels only the parts that had no room
    const legRows = out ? dropped : rows, tot0 = total || 1;
    // concentric rings compare the same parts: the legend gives each part's share from the inner ring to the outer one
    const ringShare = (set, k) => { const t = set.reduce((a, r) => a + r.v, 0) || 1, r = set.find((q) => q.k === k); return r ? C.fmt(r.v / t, { percent: true, dec: 2 }) : "–"; };
    const countOf = (r) => independent ? `${C.fmt(r.v)} · ${ringShare(sets[r.ringIdx], r.k)}`
      : ringF && sets.length > 1 ? sets.slice().reverse().map((set) => ringShare(set, r.k)).join(" → ")
        : spec.legendShare === false ? C.fmt(r.v) : `${C.fmt(r.v)} · ${C.fmt(r.v / tot0, { percent: true, dec: 2 })}`;
    c.legend((independent ? seriesRows : spec.legend === true ? rows : legRows).map((r) => ({ key: r.parent ? r.parent.k : r.k,
      label: independent ? `${L(ringKeys[r.ringIdx])} · ${nameOf(r)}` : r.parent ? `${L(LAB(r.parent))} › ${nameOf(r)}` : LAB(r),
      count: countOf(r), shape: "dot" })), { mode: out ? "pin" : "filter" });
  }
  C.register("donut", { draw: drawDonut, csv: (ch) => [["label", "value"], ...(ch.data || []).map((d) => [L(acc(ch.spec.cat, (x) => x.label)(d)), acc(ch.spec.value, (x) => x.value)(d)])] });

  // progress rings: one per row {label, value, max}; laid out in a row that wraps; value in the centre
  function drawRings(c) {
    const spec = c.spec, f = F(c), rows = (c.data || []).map((d, i) => ({ k: f.cat(d), v: num(f.val(d)) ?? 0, max: num(d.max) ?? spec.max ?? 1, d, i }));
    // more than 6 rings don't fit side by side at a readable size: the same data as meters
    if (rows.length > 6) { c.notice(`${rows.length} items: shown as meters (rings stay for up to 6)`, `${rows.length} 项：改用进度条（进度环最多 6 个）`); return drawMeters(c); }
    if (rows.some((r) => r.v > r.max)) c.notice("Over 100%: the ring is full and the label gives the real share", "超过 100%：圆环画满，标签写实际比例");
    c.setMargins({ t: 4, b: 4, l: 4, r: 4 });
    const n = rows.length, size = clamp(Math.min(c.h - 24, (c.w - (n - 1) * 18) / n), 64, spec.size || 128);
    const perRow = Math.max(1, Math.floor((c.w + 18) / (size + 18))), lines = Math.ceil(n / perRow);
    const th = clamp(size * 0.09, 6, 10), R = size / 2 - th / 2 - 2;
    const totalH = lines * (size + 26), y0 = Math.max(0, (c.h - totalH) / 2);
    rows.forEach((r, i) => {
      const row = Math.floor(i / perRow), inRow = Math.min(perRow, n - row * perRow), col = i % perRow;
      const x0 = (c.w - (inRow * size + (inRow - 1) * 18)) / 2 + col * (size + 18), cx = x0 + size / 2, cy = y0 + row * (size + 26) + size / 2;
      const share = clamp(r.v / r.max, 0, 1), circ = 2 * Math.PI * R;
      el("circle", { cx, cy, r: R, class: "ch-ring-track", style: `stroke-width:${th}` }, c.under);
      const color = r.d.color ? Charts.semColor(r.d.color) : spec.colorBy ? c.color(spec.colorBy(r.d)) : spec.color ? Charts.semColor(spec.color) : "var(--accent-fill)";
      const arc = el("circle", { cx, cy, r: R, class: "ch-ring", style: `stroke:${color};stroke-width:${th};stroke-dasharray:${(share * circ).toFixed(2)} ${circ.toFixed(2)}`, transform: `rotate(-90 ${cx} ${cy})` }, c.marks);
      c.mark(arc, { k: String(r.k), label: `${L(r.k)}: ${C.fmt(share, { percent: true, dec: 2 })}`, tip: () => C.tipHTML(L(r.k), [[color, C.t("Done", "完成"), `${C.fmt(r.v)} / ${C.fmt(r.max)}`], [null, C.t("Share", "占比"), C.fmt(share, { percent: true, dec: 3 })]]) });
      if (c.animate) arc.animate([{ strokeDasharray: `0 ${circ}` }, { strokeDasharray: `${share * circ} ${circ}` }], { duration: 900, delay: 100 + i * 90, easing: C.EASE, fill: "backwards" });
      c.text(cx, cy, spec.format ? C.fmt(r.v, spec.format) : C.fmt(share, { percent: true, dec: 2 }), { cls: "ch-big", anchor: "middle", baseline: "central", style: `font-size:${clamp(size * 0.2, 13, 24)}px` });
      c.text(cx, cy + size / 2 + 16, C.fit(L(r.k), size + 14, catFont), { cls: "ch-tk ch-tk-cat", anchor: "middle" });
    });
    c.legend([]);
  }
  C.register("rings", { draw: drawRings, defaults: { minH: 120, minW: 160 } });

  // meters: thin bars (≤ 6 px) for progress next to a label, rounded at the value end
  function drawMeters(c) {
    const spec = c.spec, f = F(c), rows = (c.data || []).map((d) => ({ k: f.cat(d), v: num(f.val(d)) ?? 0, max: num(d.max) ?? spec.max ?? 1, d }));
    growRows(c, rows.length, 26, 12);
    const lw = labelW(c, rows.map((r) => r.k)), fmtv = (r) => (spec.format ? C.fmt(r.v, spec.format) : C.fmt(r.v / r.max, { percent: true, dec: 2 }));
    const vw = clamp(Math.max(...rows.map((r) => C.measure(fmtv(r), valFont))) + 4, 28, 80);
    c.setMargins({ t: 4, b: 4, l: lw, r: vw + 12 });
    // rows keep a calm pitch (≤ 34 px) and the group sits centred in its block
    const pitchH = Math.min(c.h, rows.length * 34), off = (c.h - pitchH) / 2; c.spare(c.h - pitchH);
    const sy = C.scale.band({ domain: rows.map((r) => r.k), range: [off, off + pitchH], padding: 0.5, outer: 0.25 }); c.scales.y = sy;
    rows.forEach((r, i) => { const yc = sy.mid(r.k), t = 6, share = clamp(r.v / r.max, 0, 1);
      catLabel(c, r.k, yc, lw);
      const color = r.d.color ? Charts.semColor(r.d.color) : spec.color ? Charts.semColor(spec.color) : "var(--accent-fill)";
      // the track is a light tint of the fill's own hue, never a sky or grey track under a mint or amber fill
      // square at the baseline and fading from it like every bar; a row's own colour is its category
      el("path", { d: C.barPath(0, yc - t / 2, c.w, t, { ends: "end", dir: "right" }), class: "ch-track", style: `fill:color-mix(in oklab, ${color} var(--ov-track, 16%), var(--ov-tbase, var(--paper)))` }, c.under);
      const bar = c.bar(c.marks, { x: 0, y: yc - t / 2, w: Math.max(t, share * c.w), h: t, dir: "right", color, delay: 80 + i * 60 });
      c.mark(bar, { k: String(r.k), label: `${L(r.k)}: ${fmtv(r)}`, tip: () => C.tipHTML(L(r.k), [[color, C.t("Done", "完成"), `${C.fmt(r.v)} / ${C.fmt(r.max)}`]]) });
      c.text(c.w + 10 + vw, yc, fmtv(r), { cls: "ch-val", anchor: "end", baseline: "central" }); });
    c.legend([]);
  }
  C.register("meters", { draw: drawMeters, defaults: { minH: 100 } });

  /* ================================================================ calendar heatmap */
  // rows {date, value}; one cell per day, weeks as columns (Monday first), 4–5 levels of one hue with "Less … More"
  // calendar packed by months (the item matrix's "blocks of N"): each month is its own block of 7 weekday rows, labelled
  // with its name and total; blocks sit side by side in shelves that wrap to the block's width, a wider gap between
  // months than between weeks; cells take the width the shelves leave (9–18 px)
  function drawCalendarMonths(c) {
    const spec = c.spec, df = acc(spec.date || "date"), vf = acc(spec.value, (d) => d.value);
    const rows = (c.data || []).map((d) => ({ t: new Date(df(d)), v: num(vf(d)), d })).sort((a, b) => a.t - b.t);
    if (!rows.length) return c.empty("No days to show yet", "还没有可显示的日期");
    const zh = C.lang() === "zh", byDay = new Map(rows.map((r) => [r.t.toDateString(), r]));
    const months = []; for (let t = new Date(rows[0].t.getFullYear(), rows[0].t.getMonth(), 1); t <= rows[rows.length - 1].t; t = new Date(t.getFullYear(), t.getMonth() + 1, 1)) months.push(new Date(t));
    const colsOf = (m) => { const first = new Date(m), last = new Date(m.getFullYear(), m.getMonth() + 1, 0), lead = (first.getDay() + 6) % 7; return Math.ceil((lead + last.getDate()) / 7); };
    const levels = spec.levels || 5;
    const act = rows.map((r) => r.v).filter((v) => v > 0).sort((a, b) => a - b);
    const cuts = Array.from({ length: levels - 2 }, (_, i) => act[Math.floor(((i + 1) / (levels - 1)) * act.length)] ?? Infinity);
    const lvl = (v) => (v == null ? -1 : v <= 0 ? 0 : 1 + cuts.filter((q) => v >= q).length);
    const fill = (l) => (l < 0 ? "var(--na-bg)" : `var(--ch-lv-${Math.round((l * 4) / (levels - 1))})`);
    const lw = Math.ceil(Math.max(...(zh ? ["一", "三", "五"] : ["Mon", "Wed", "Fri"]).map((t) => C.measure(t)))) + 12;
    c.setMargins({ t: 4, l: lw, r: 4, b: 4 });
    const W = c.w, gapR = 0.18, monthGap = 2.2;           // a month gap is 2.2 cells wide
    // the largest cell (8–18 px) whose shelves fit the block's width and height, every shelf ending at the right edge
    // (more months take more shelves of smaller cells, never a cut); the height left over is reported as spare. Only
    // when nothing fits even at 8 px: the fewest shelves at the largest cell, and the plot grows to hold them.
    const need = (b) => b.h + 16 + b.cell;   // the shelves, then the Less … More key under them
    let best = null, fit = null;
    for (let cell = 18; cell >= 8; cell -= 0.5) { const step = cell * (1 + gapR), mg = cell * monthGap; let shelves = [[]], x = 0;
      months.forEach((m) => { const w = colsOf(m) * step; if (x && x + w > W) { shelves.push([]); x = 0; } shelves[shelves.length - 1].push(m); x += w + mg; });
      const b = { cell, step, mg, shelves, h: shelves.length * (7 * step + 26) };
      if (!fit && need(b) <= c.h + 0.5) fit = b;
      if (!best || (shelves.length < best.shelves.length) || (shelves.length === best.shelves.length && cell > best.cell)) best = b; }
    if (fit) best = fit;
    const { cell, step, shelves } = best, gap = step - cell, multiYear = months[0].getFullYear() !== months[months.length - 1].getFullYear();
    if (fit) c.spare(Math.floor(c.h - need(fit))); else c.grow(need(best));
    const counts = new Array(levels).fill(0); let nMiss = 0;
    // every full shelf ends at the right edge; a short last shelf keeps the gap of the shelf above it
    const gapOf = (sh) => (sh.length > 1 ? (W - sh.reduce((a, m) => a + colsOf(m) * step, 0)) / (sh.length - 1) : best.mg);
    shelves.forEach((sh, si) => {
      const spare = si && si === shelves.length - 1 ? Math.min(gapOf(sh), gapOf(shelves[0])) : gapOf(sh);
      let x = 0; const y0 = si * (7 * step + 26) + 18;
      if (lw) ["Mon", "", "Wed", "", "Fri", "", ""].forEach((d, i) => d && c.text(-6, y0 + i * step + cell / 2, zh ? ["一", "", "三", "", "五", "", ""][i] : d, { cls: "ch-tk", anchor: "end", baseline: "central" }));
      sh.forEach((m, mi) => {
        const g = el("g", { class: "ch-cal-month" }, c.marks), last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), lead = (m.getDay() + 6) % 7;
        let tot = 0;
        for (let d = 1; d <= last; d++) { const t = new Date(m.getFullYear(), m.getMonth(), d), idx = lead + d - 1, col = Math.floor(idx / 7), row = idx % 7;
          if (t < rows[0].t || t > rows[rows.length - 1].t) continue;
          const r = byDay.get(t.toDateString()), l = r ? lvl(r.v) : -1; if (l >= 0) { counts[l]++; tot += r.v || 0; } else nMiss++;
          const sq = el("rect", { x: x + col * step, y: y0 + row * step, width: cell, height: cell, rx: C.cellR(cell), class: "ch-cell", style: `fill:${fill(l)}`, "data-lv": l }, g);
          if (l < 0 && cell >= 10) c.text(x + col * step + cell / 2, y0 + row * step + cell / 2 + 0.5, "×", { cls: "ch-x", anchor: "middle", baseline: "central", style: `font-size:${Math.round(cell * 0.8)}px` });
          const val = r ? r.v : null;
          c.mark(sq, { k: t.toDateString(), hot: "cell", label: `${C.fmtDate(+t)}: ${val == null ? "no data" : C.fmt(val)}`,
            tip: () => C.tipHTML(C.fmtDate(+t) + (zh ? "" : `, ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][row]}`), [[fill(l), L(spec.valueLabel || { en: "Items", zh: "数量" }), val == null ? C.t("no data", "无数据") : C.fmt(val)]]) }); }
        const mw = colsOf(m) * step - gap;
        // a range over more than one year names the year on the first month and on each January, where it fits
        const short = zh ? `${m.getMonth() + 1}月` : MONTHS[m.getMonth()], Y = m.getFullYear(), room = mw - C.measure(C.fmt(tot)) - 8;
        const yr = multiYear && ((!si && !mi) || !m.getMonth()) ? (zh ? [`${Y}年${short}`, `${String(Y).slice(2)}年${short}`] : [`${short} ${Y}`, `${short} ’${String(Y).slice(2)}`]).find((s0) => C.measure(s0) <= room) : null;
        c.text(x, y0 - 7, yr || short, { cls: "ch-at", anchor: "start" });
        c.text(x + mw, y0 - 7, C.fmt(tot), { cls: "ch-tk", anchor: "end" });
        if (c.animate) g.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 460, delay: Math.min(900, (si * sh.length + mi) * 70), easing: C.EASE, fill: "backwards" });
        x += colsOf(m) * step + spare;
      });
    });
    // Less ▢▢▢▢▢ More, each level counted and pinnable; no-data days counted on their own
    const ly = shelves.length * (7 * step + 26) + 14;
    let lx = 34; c.text(lx - 6, ly + cell / 2, C.t("Less", "少"), { cls: "ch-tk", anchor: "end", baseline: "central" });
    for (let l = 0; l < levels; l++) { const s = el("rect", { x: lx + l * (cell + 3), y: ly, width: cell, height: cell, rx: C.cellR(cell), class: "ch-cell ch-lv-key", style: `fill:${fill(l)}` }, c.labels);
      s.addEventListener("pointerenter", (e) => { if (c.chart.pinState) return; C.tip.show(C.tipHTML(C.t(`Level ${l + 1} of ${levels}`, `第 ${l + 1} 级，共 ${levels} 级`), [[fill(l), C.t("Days", "天数"), C.fmt(counts[l])]]), e, c.spec.tooltipStyle, c.chart.pal, c.chart.el); c.svg.querySelectorAll(".ch-marks .ch-cell").forEach((q) => q.classList.toggle("ch-lv-dim", +q.dataset.lv !== l)); });
      s.addEventListener("pointerleave", () => { C.tip.hide(); c.svg.querySelectorAll(".ch-lv-dim").forEach((q) => q.classList.remove("ch-lv-dim")); }); }
    lx += levels * (cell + 3) + 4; c.text(lx, ly + cell / 2, C.t("More", "多"), { cls: "ch-tk", baseline: "central" });
    if (nMiss) { const nx = lx + C.measure(C.t("More", "多")) + 14; el("rect", { x: nx, y: ly, width: cell, height: cell, rx: C.cellR(cell), style: "fill:var(--na-bg)" }, c.labels); c.text(nx + cell + 5, ly + cell / 2, C.t(`No data ${nMiss}`, `无数据 ${nMiss}`), { cls: "ch-tk", baseline: "central" }); }
    const total = rows.reduce((a, r) => a + (r.v || 0), 0);
    c.text(c.w, ly + cell / 2, C.t(`${C.fmt(total)} in ${months.length} months`, `${months.length} 个月共 ${C.fmt(total)}`), { cls: "ch-lab", anchor: "end", baseline: "central" });
    C.cellHover(c, { cells: ".ch-marks .ch-cell", text: null, lift: 1.12 });
    c.legend([]);
  }
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function drawCalendarGroups(c) {
    const df = acc(c.spec.date || "date"), groups = c.spec.groups.map((g) => ({ ...g, get: acc(g.value) }));
    const dateKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const rows = (c.data || []).map((r) => ({ r, date: new Date(df(r)) })).filter((d) => Number.isFinite(+d.date)).sort((a, b) => a.date - b.date);
    if (!rows.length) return c.empty("No days to show yet", "还没有可显示的日期");
    const first = new Date(rows[0].date), last = rows.at(-1).date, byDay = new Map(rows.map(({ r, date }) => [dateKey(date), r]));
    first.setDate(first.getDate() - (first.getDay() + 6) % 7);
    // Keep an aligned date window in every group, even when some of its values are missing.
    const days = []; for (let d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) days.push(new Date(d));
    const commonMax = rows.reduce((m, { r }) => groups.reduce((a, g) => Math.max(a, num(g.get(r)) || 0), m), 1);
    const step = Math.max(1, Math.ceil(commonMax / 4));
    const level = (v) => v == null ? -1 : v <= 0 ? 0 : Math.min(4, Math.ceil(v / step));
    const fill = (l) => l < 0 ? "var(--na-bg)" : `var(--ch-lv-${l})`;
    c.setMargins({ t: 4, l: 8, r: 8, b: 4 });
    const cols = Math.ceil(days.length / 7), pad = 12;
    const perRow = Math.max(1, Math.min(groups.length, Math.floor((c.w + pad) / (Math.min(cols, 13) * 11 + 3 * pad))));
    const gw = (c.w - (perRow - 1) * pad) / perRow;
    const wrap = Math.max(1, Math.min(cols, Math.floor((gw - 2 * pad) / 9)));
    const pitch = Math.min(18, (gw - 2 * pad) / wrap), cell = pitch * 0.81, shelves = Math.ceil(cols / wrap), gh = shelves * (7 * pitch + 20) + 35;
    groups.forEach((g, i) => {
      const x = (gw + pad) * (i % perRow), y = (gh + pad) * Math.floor(i / perRow);
      el("rect", { x, y, width: gw, height: gh, rx: 9, class: "c2-uband" }, c.under);
      c.text(x + pad, y + 18, L(g.label), { cls: "ch-at" });
      days.forEach((d, j) => {
        const col = Math.floor(j / 7), row = j % 7, r = byDay.get(dateKey(d)), v = r == null ? null : num(g.get(r)), l = level(v), band = Math.floor(col / wrap);
        const px = x + pad + col % wrap * pitch, py = y + 37 + band * (7 * pitch + 20) + row * pitch;
        if (!(col % wrap) && !row) c.text(px, py - 4, C.fmtDate(+d), { cls: "ch-tk" });
        const mark = el("rect", { x: px, y: py, width: cell, height: cell, rx: C.cellR(cell), class: "ch-cell", style: `fill:${fill(l)}` }, c.marks);
        const dt = C.fmtDate(+d), label = `${L(g.label)} · ${dt}`, value = v == null ? C.t("No data", "无数据") : C.fmt(v);
        c.mark(mark, { k: `${i}/${dateKey(d)}`, s: String(l), hot: "cell", label: `${label}: ${value}`, tip: () => C.tipHTML(label, [[fill(l), L(c.spec.valueLabel || { en: "Count", zh: "数量" }), value]]) });
      });
    });
    // taller than the block: grow; shorter: give the rest back, so no empty band sits under the calendars
    const need = Math.ceil(groups.length / perRow) * (gh + pad) + 12; if (need > c.H) c.grow(need); else c.spare(c.H - need);
    c.legend([0, 1, 2, 3, 4, -1].map((l) => ({ key: String(l), color: fill(l), label: l < 0 ? C.t("No data", "无数据") : !l ? "0" : `${(l - 1) * step + 1}–${l * step}` })));
    C.cellHover(c, { cells: ".ch-marks .ch-cell", text: null, lift: 1.12 });
  }
  function drawCalendar(c) {
    if (c.spec.layout === "groups" && c.spec.groups?.length) return drawCalendarGroups(c);
    if ((c.spec.layout || "months") === "months") return drawCalendarMonths(c);
    const spec = c.spec, df = acc(spec.date || "date"), vf = acc(spec.value, (d) => d.value);
    const rows = (c.data || []).map((d) => ({ t: new Date(df(d)), v: num(vf(d)), d })).sort((a, b) => a.t - b.t);
    if (!rows.length) return c.empty("No days to show yet", "还没有可显示的日期");
    const byDay = new Map(rows.map((r) => [r.t.toDateString(), r]));
    let start = new Date(rows[0].t); start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const end = rows[rows.length - 1].t;
    let weeks = Math.ceil((end - start) / 864e5 / 7 + 1 / 7);
    const zh = C.lang() === "zh";
    const lw = Math.ceil(Math.max(...(zh ? ["一", "三", "五"] : ["Mon", "Wed", "Fri"]).map((t) => C.measure(t)))) + 12, top = 18, gapR = 0.18;
    // cells never shrink below 6 px: a long range shows its most recent weeks and says so
    const maxWeeks = Math.max(4, Math.floor((c.W - lw - 12) / (6 * (1 + gapR))));
    if (weeks > maxWeeks) { const all = weeks; start = new Date(start); start.setDate(start.getDate() + (weeks - maxWeeks) * 7); weeks = maxWeeks; c.notice(`Showing the last ${weeks} of ${all} weeks; widen the block for more`, `显示最近 ${weeks} 周（共 ${all} 周）；加宽区块可看到更多`); }
    if (weeks < 6) c.notice("Under 6 weeks: columns per day would read better", "不到 6 周：每天一根柱子更好读");
    // the side summary takes the width the cells don't need (cells cap at 18 px)
    let cell = clamp((c.W - lw - 16 + 2) / weeks / (1 + gapR), 9, 18);
    const fieldW = weeks * cell * (1 + gapR);
    const side = c.W - lw - fieldW - 16 > 170;
    if (!side) cell = clamp((c.W - lw - 12) / weeks / (1 + gapR), 6, 18);
    const gap = Math.max(1.5, Math.round(cell * gapR * 2) / 2), step = cell + gap;
    c.setMargins({ t: top, l: lw, r: 4, b: 4 });
    const levels = spec.levels || 5;
    // levels by quantiles of the active days, so one huge day doesn't wash every other day out to the palest step
    const act = rows.map((r) => r.v).filter((v) => v > 0).sort((a, b) => a - b);
    const cuts = Array.from({ length: levels - 2 }, (_, i) => act[Math.floor(((i + 1) / (levels - 1)) * act.length)] ?? Infinity);
    const lvl = (v) => (v == null ? -1 : v <= 0 ? 0 : 1 + cuts.filter((q) => v >= q).length);
    const maxV = act[act.length - 1] || 0, p95 = act[Math.floor(act.length * 0.95)] || 0;
    if (maxV > 4 * p95 && act.length > 20) c.notice("One day far above the rest: levels follow quantiles, so the others still show", "有一天远高于其他日子：分档按分位数，其他日子仍看得出差别");
    const fill = (l) => (l < 0 ? "var(--na-bg)" : `var(--ch-lv-${Math.round((l * 4) / (levels - 1))})`);
    const days = zh ? ["一", "", "三", "", "五", "", ""] : ["Mon", "", "Wed", "", "Fri", "", ""];
    days.forEach((d, i) => d && c.text(-6, i * step + cell / 2, d, { cls: "ch-tk", anchor: "end", baseline: "central" }));
    let lastM = -1, i = 0;
    const counts = new Array(levels).fill(0), weekG = []; let nMiss = 0;
    for (let t = new Date(start); t <= end; t.setDate(t.getDate() + 1), i++) {
      const w = Math.floor(i / 7), dow = i % 7, r = byDay.get(t.toDateString());
      if (dow === 0 && t.getMonth() !== lastM && t.getDate() <= 7) { lastM = t.getMonth(); c.text(w * step, -7, C.fmtDate(+t, "month"), { cls: "ch-tk", anchor: "start" }); }
      if (t < rows[0].t) continue;
      const l = r ? lvl(r.v) : -1; if (l >= 0) counts[l]++; else nMiss++;
      // one group per week: the intro animates 26 columns, not 182 cells
      if (!weekG[w]) { weekG[w] = el("g", null, c.marks); if (c.animate) weekG[w].animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: Math.min(900, w * 22), easing: C.EASE, fill: "backwards" }); }
      const sq = el("rect", { x: w * step, y: dow * step, width: cell, height: cell, rx: C.cellR(cell), class: "ch-cell", style: `fill:${fill(l)}`, "data-lv": l }, weekG[w]);
      if (l < 0 && cell >= 10) c.text(w * step + cell / 2, dow * step + cell / 2 + 0.5, "×", { cls: "ch-x", anchor: "middle", baseline: "central", style: `font-size:${Math.round(cell * 0.8)}px` });
      const when = new Date(t), val = r ? r.v : null;
      c.mark(sq, { k: when.toDateString(), hot: "cell", label: `${C.fmtDate(+when)}: ${val == null ? "no data" : C.fmt(val)}`,
        tip: () => C.tipHTML(C.fmtDate(+when) + (zh ? "" : `, ${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][(when.getDay() + 6) % 7]}`), [[fill(l), L(spec.valueLabel || { en: "Items", zh: "数量" }), val == null ? C.t("no data", "无数据") : C.fmt(val)]]) });
    }
    // Less ▢▢▢▢▢ More, each level counted and pinnable
    const ly = 7 * step + 12, lx0 = Math.max(34, weeks * step - (levels * (cell + 3) + 70) - (nMiss ? 96 : 0));
    if (ly + cell < c.h + 4) {
      c.text(lx0, ly + cell / 2, C.t("Less", "少"), { cls: "ch-tk", anchor: "end", baseline: "central" }).setAttribute("x", lx0 - 6);
      for (let l = 0; l < levels; l++) { const s = el("rect", { x: lx0 + l * (cell + 3), y: ly, width: cell, height: cell, rx: C.cellR(cell), class: "ch-cell ch-lv-key", style: `fill:${fill(l)}` }, c.labels);
        s.addEventListener("pointerenter", (e) => { if (c.chart.pinState) return; C.tip.show(C.tipHTML(C.t(`Level ${l + 1} of ${levels}`, `第 ${l + 1} 级，共 ${levels} 级`), [[fill(l), C.t("Days", "天数"), C.fmt(counts[l])]]), e, c.spec.tooltipStyle, c.chart.pal, c.chart.el); c.svg.classList.add("ch-lv-on"); c.svg.querySelectorAll(".ch-marks .ch-cell").forEach((q) => q.classList.toggle("ch-lv-dim", +q.dataset.lv !== l)); });
        s.addEventListener("pointerleave", () => { C.tip.hide(); c.svg.querySelectorAll(".ch-lv-dim").forEach((q) => q.classList.remove("ch-lv-dim")); }); }
      c.text(lx0 + levels * (cell + 3) + 4, ly + cell / 2, C.t("More", "多"), { cls: "ch-tk", baseline: "central" });
      // days with no record get their own counted key (soft sky with a white ×), never confused with 0
      if (nMiss) { const nx = lx0 + levels * (cell + 3) + 14 + C.measure(C.t("More", "多")); el("rect", { x: nx, y: ly, width: cell, height: cell, rx: C.cellR(cell), style: "fill:var(--na-bg)" }, c.labels);
        if (cell >= 10) c.text(nx + cell / 2, ly + cell / 2 + 0.5, "×", { cls: "ch-x", anchor: "middle", baseline: "central", style: `font-size:${Math.round(cell * 0.8)}px` });
        c.text(nx + cell + 5, ly + cell / 2, C.t(`No data ${nMiss}`, `无数据 ${nMiss}`), { cls: "ch-tk", baseline: "central" }); }
    }
    // side summary: total, busiest day, longest run of active days
    if (side) {
      const sx = weeks * step + 22, total = rows.reduce((a, r) => a + (r.v || 0), 0), best = rows.reduce((a, r) => ((r.v || 0) > (a.v || 0) ? r : a), rows[0]);
      let run = 0, longest = 0; rows.forEach((r) => { run = r.v > 0 ? run + 1 : 0; longest = Math.max(longest, run); });
      [[C.t("Total", "合计"), C.fmt(total)], [C.t("Busiest day", "最多的一天"), `${C.fmt(best.v)} · ${C.fmtDate(+best.t)}`], [C.t("Longest run", "最长连续"), C.t(`${longest} days`, `${longest} 天`)]].forEach(([k, v], j) => {
        c.text(sx, j * 40 + 6, k, { cls: "ch-tk", baseline: "hanging" }); c.text(sx, j * 40 + 22, v, { cls: "ch-lab", baseline: "hanging", style: "font-size:14px;fill:var(--ink)" }); });
    }
    C.cellHover(c, { cells: ".ch-marks .ch-cell", text: null, lift: 1.12 });
    c.legend([]);
  }
  C.register("calendar", { draw: drawCalendar, defaults: { minH: 150, minW: 220 }, csv: (ch) => {
    const groups = ch.spec.layout === "groups" && ch.spec.groups?.length ? ch.spec.groups : [{ label: "value", value: ch.spec.value || "value" }];
    return [["date", ...groups.map((g) => L(g.label))], ...(ch.data || []).map((d) => [acc(ch.spec.date || "date")(d), ...groups.map((g) => acc(g.value)(d))])];
  } });

  /* ================================================================ KPI tile with a sparkline */
  // Charts.kpi(host, { label, value, format, prev, better: "up"|"down", deltaFormat, spark: [{x, y}] | numbers, note })
  C.kpi = (host, o) => {
    const box = document.createElement("div"); box.className = "ch-kpi"; host.appendChild(box);
    let sp = null;
    const render = (o) => {
      const v = o.value, d = o.prev != null ? v - o.prev : null, good = d == null || d === 0 ? null : (d > 0) === (o.better !== "down");
      const df = o.deltaFormat || { sign: true, ...(o.format || {}) };
      box.innerHTML = `<span class="k-l">${esc(L(o.label))}</span><span class="k-v">${esc(C.fmt(v, o.format || {}))}</span>`
        + (d != null ? `<span class="k-d ${good == null ? "flat" : good ? "up" : "down"}">${d > 0 ? "↑" : d < 0 ? "↓" : "→"} ${esc(C.fmt(d, df))} <span style="color:var(--ink-3);font-weight:500">${esc(L(o.note || { en: "vs last week", zh: "比上周" }))}</span></span>` : "")
        + `<div class="k-s"></div>`;
      const pts = (o.spark || []).map((p, i) => (typeof p === "number" ? { x: i, y: p } : p));
      if (sp) sp.destroy();
      if (pts.length) sp = C.mount(box.querySelector(".k-s"), { type: "sparkline", data: pts, color: o.color || (good === false ? "neg" : "accent"), area: o.area === false ? "none" : "gradient", download: false, minW: 80, minH: 30, title: L(o.label), crosshair: true });
      // scrubbing the sparkline reads each point into the big number; leaving restores it
      const sk = box.querySelector(".k-s"), vEl = box.querySelector(".k-v"), dEl = box.querySelector(".k-d"), v0 = vEl.textContent, d0 = dEl ? dEl.innerHTML : "";
      if (pts.length > 1) {
        sk.onpointermove = (e) => { const r = sk.getBoundingClientRect(), i = Math.round(clamp((e.clientX - r.left - 2) / Math.max(1, r.width - 8), 0, 1) * (pts.length - 1)), p = pts[i];
          vEl.textContent = C.fmt(p.y, o.format || {}); if (dEl) dEl.innerHTML = `<span style="color:var(--ink-3);font-weight:500">${esc(p.x instanceof Date ? C.fmtDate(+p.x) : C.t(`point ${i + 1} of ${pts.length}`, `第 ${i + 1} 个点，共 ${pts.length} 个`))}</span>`; };
        sk.onpointerleave = () => { vEl.textContent = v0; if (dEl) dEl.innerHTML = d0; };
      }
    };
    render(o);
    // labels are { en, zh }: write them again when the language changes
    const mo = new MutationObserver(() => render(o)); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    return { update: (n) => { Object.assign(o, n); render(o); }, destroy: () => { mo.disconnect(); if (sp) sp.destroy(); box.remove(); }, el: box };
  };

  window.ChartsBasic = { seriesOf, acc };
})();
