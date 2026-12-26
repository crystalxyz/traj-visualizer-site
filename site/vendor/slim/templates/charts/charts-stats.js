/* Slim charts: statistics and uncertainty, on charts-core.js — estimates with intervals (four interval styles),
   paired differences against zero, effect sizes and agreement on interpretation
   bands, "which differences are real" matrix, bootstrap distribution, fan chart, hypothetical outcome plot, ROC and
   PR curves, confusion matrix with the arithmetic of every derived metric, ablation table, sample-size indicator
   and a results table with uncertainty and rank intervals. Options per type: README-stats.md.

   What every type here shares: an estimate is never drawn without its interval, the interval method and n are in the
   card, a difference is said in plain words ("higher by 0.04 (0.01 to 0.07)" or "can't tell apart"), "real" means
   the interval leaves zero (never stars), too-small samples are said in the chart, missing estimates read "not run"
   and are never drawn as zero. Colours: series fills for groups, the accent for one series, the pos/neg score fills
   only for a difference that is real; deep inks for text only. */
(function () {
  "use strict";
  const C = window.Charts;
  if (!C) throw new Error("charts-stats.js needs charts-core.js first");
  const { el, esc, clamp } = C;
  const L = (v) => C.label(v);
  const f2 = (v) => +(+v).toFixed(2);
  const num = (v) => (v == null || v === "" || Number.isNaN(+v) ? null : +v);
  const acc = (f, dflt) => (f == null ? dflt : typeof f === "function" ? f : (d) => d[f]);
  const tl = (s) => `<div class="ch-tl" style="margin-top:4px">${esc(s)}</div>`;
  const FONT = "500 11.5px Inter, system-ui, sans-serif", FONT_B = "600 11.5px Inter, system-ui, sans-serif";
  const dark = () => document.documentElement.dataset.theme === "dark";

  /* ================================================================ statistics */
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const mean = (a) => (a.length ? sum(a) / a.length : NaN);
  const sd = (a) => { const m = mean(a); return Math.sqrt(sum(a.map((v) => (v - m) ** 2)) / Math.max(1, a.length - 1)); };
  const sorted = (a) => a.slice().sort((x, y) => x - y);
  const qs = (s, p) => { if (!s.length) return NaN; const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
  // inverse normal CDF (Acklam), normal CDF (Abramowitz–Stegun 7.1.26)
  function qnorm(p) {
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    p = clamp(p, 1e-12, 1 - 1e-12);
    if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    if (p > 0.97575) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    const q = p - 0.5, r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const pnorm = (z) => { const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2); return z >= 0 ? (1 + y) / 2 : (1 - y) / 2; };
  const zOf = (conf = 0.95) => qnorm(1 - (1 - conf) / 2);
  // Student t critical value (Cornish–Fisher expansion around z; within 1% for df ≥ 3, 0.1% for df ≥ 10)
  const tcrit = (df, conf = 0.95) => { const z = zOf(conf); if (!(df > 0) || df > 1e5) return z; return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df) + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3); };
  // a seeded generator, so a demo draws the same "random" numbers every time
  const rng = (seed = 1) => { let s = seed >>> 0; const u = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { u, n: () => { let a = 0; while (a === 0) a = u(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * u()); } }; };
  // mean with a t interval
  function meanCI(vals, conf = 0.95) { const v = vals.filter((x) => num(x) != null).map(Number), n = v.length; if (!n) return { est: null, n: 0 };
    const m = mean(v), se = n > 1 ? sd(v) / Math.sqrt(n) : NaN, h = tcrit(n - 1, conf) * se; return { est: m, lo: m - h, hi: m + h, se, n, method: "t" }; }
  // a proportion with the Wilson interval (honest near 0 and 1, and for small n)
  function wilson(k, n, conf = 0.95) { if (!n) return { est: null, n: 0 }; const z = zOf(conf), p = k / n, d = 1 + z * z / n, ctr = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
    return { est: p, lo: Math.max(0, ctr - h), hi: Math.min(1, ctr + h), se: Math.sqrt(p * (1 - p) / n), n, k, method: "wilson" }; }
  // bootstrap: B resamples of vals (or of paired index for a difference); percentile interval
  function bootstrap(vals, stat = mean, { B = 2000, seed = 7, conf = 0.95 } = {}) {
    const R = rng(seed), n = vals.length, draws = new Float64Array(B), buf = new Array(n);
    for (let b = 0; b < B; b++) { for (let i = 0; i < n; i++) buf[i] = vals[Math.floor(R.u() * n)]; draws[b] = stat(buf); }
    const s = Array.from(draws).sort((x, y) => x - y), a = (1 - conf) / 2;
    return { est: stat(vals), lo: qs(s, a), hi: qs(s, 1 - a), draws: s, B, n, method: "bootstrap" };
  }
  // paired difference a − b over the same items, with a t interval
  function pairedDiff(a, b, conf = 0.95) { const d = []; for (let i = 0; i < Math.min(a.length, b.length); i++) if (num(a[i]) != null && num(b[i]) != null) d.push(a[i] - b[i]); return meanCI(d, conf); }
  // inverse-variance pooling: fixed effect and DerSimonian–Laird random effects, with Q, I² and τ²
  function pool(rows, { log = false, conf = 0.95 } = {}) {
    const z = zOf(conf), T = (v) => (log ? Math.log(v) : v), U = (v) => (log ? Math.exp(v) : v);
    const R = rows.filter((r) => num(r.est) != null && num(r.lo) != null && num(r.hi) != null && (!log || (r.lo > 0 && r.est > 0))).map((r) => { const y = T(r.est), se = Math.max(1e-9, (T(r.hi) - T(r.lo)) / (2 * z)); return { r, y, se, w: 1 / (se * se) }; });
    if (!R.length) return null;
    const W = sum(R.map((q) => q.w)), fe = sum(R.map((q) => q.w * q.y)) / W, Q = sum(R.map((q) => q.w * (q.y - fe) ** 2)), df = R.length - 1;
    const Cc = W - sum(R.map((q) => q.w * q.w)) / W, tau2 = df > 0 ? Math.max(0, (Q - df) / (Cc || 1)) : 0, I2 = Q > df && Q > 0 ? (Q - df) / Q : 0;
    const wr = R.map((q) => 1 / (q.se * q.se + tau2)), Wr = sum(wr), re = sum(R.map((q, i) => wr[i] * q.y)) / Wr, seF = Math.sqrt(1 / W), seR = Math.sqrt(1 / Wr);
    R.forEach((q, i) => { q.wf = q.w / W; q.wr = wr[i] / Wr; });
    return { k: R.length, Q, df, I2, tau2, items: R, fixed: { est: U(fe), lo: U(fe - z * seF), hi: U(fe + z * seF) }, random: { est: U(re), lo: U(re - z * seR), hi: U(re + z * seR) } };
  }
  // ROC and PR from scores and true labels; AUC with the Hanley–McNeil standard error; average precision
  function roc(scores, labels, conf = 0.95) {
    const P = labels.filter(Boolean).length, N = labels.length - P; if (!P || !N) return null;
    const idx = scores.map((s, i) => i).sort((a, b) => scores[b] - scores[a]);
    let tp = 0, fp = 0, prevS = Infinity, auc = 0, ap = 0, prevR = 0; const pts = [{ fpr: 0, tpr: 0, thr: Infinity, prec: 1, rec: 0 }];
    idx.forEach((i, j) => { if (scores[i] !== prevS && j > 0) pts.push({ fpr: fp / N, tpr: tp / P, thr: prevS, prec: tp / (tp + fp), rec: tp / P }); prevS = scores[i]; labels[i] ? tp++ : fp++; });
    pts.push({ fpr: fp / N, tpr: tp / P, thr: prevS, prec: tp / (tp + fp), rec: tp / P });
    for (let i = 1; i < pts.length; i++) { auc += (pts[i].fpr - pts[i - 1].fpr) * (pts[i].tpr + pts[i - 1].tpr) / 2; ap += (pts[i].rec - prevR) * pts[i].prec; prevR = pts[i].rec; }
    const Q1 = auc / (2 - auc), Q2 = 2 * auc * auc / (1 + auc), se = Math.sqrt(Math.max(0, (auc * (1 - auc) + (P - 1) * (Q1 - auc * auc) + (N - 1) * (Q2 - auc * auc)) / (P * N))), z = zOf(conf);
    // Youden's J picks the default operating point: the threshold farthest above the diagonal
    let best = pts[0]; pts.forEach((p) => { if (p.tpr - p.fpr > best.tpr - best.fpr) best = p; });
    return { pts, auc, se, lo: Math.max(0, auc - z * se), hi: Math.min(1, auc + z * se), ap, prevalence: P / (P + N), P, N, youden: best };
  }
  // the counts at one threshold
  const atThreshold = (scores, labels, t) => { let tp = 0, fp = 0, fn = 0, tn = 0; scores.forEach((s, i) => { const yes = s >= t; if (labels[i]) yes ? tp++ : fn++; else yes ? fp++ : tn++; }); return { tp, fp, fn, tn }; };
  // Cohen's kappa from two raters' labels (or a square table), with the large-sample standard error
  function kappa(a, b, conf = 0.95) {
    let T = a; if (b) { const cats = [...new Set(a.concat(b))]; T = cats.map((x) => cats.map((y) => a.filter((v, i) => v === x && b[i] === y).length)); }
    const k = T.length, n = sum(T.map((r) => sum(r))); if (!n) return { est: null, n: 0 };
    const po = sum(T.map((r, i) => r[i])) / n, rs = T.map((r) => sum(r) / n), cs = T[0].map((_, j) => sum(T.map((r) => r[j])) / n), pe = sum(rs.map((p, i) => p * cs[i]));
    const est = (po - pe) / (1 - pe || 1), se = Math.sqrt(po * (1 - po) / (n * (1 - pe) ** 2)), z = zOf(conf);
    return { est, lo: Math.max(-1, est - z * se), hi: Math.min(1, est + z * se), se, n, po, pe, k, method: "kappa" };
  }
  // sample size for comparing two rates (per group), and the smallest difference n can detect
  const nFor = (p, delta, { alpha = 0.05, power = 0.8, paired = false } = {}) => Math.ceil(((zOf(1 - alpha) + qnorm(power)) ** 2) * (paired ? 1 : 2) * p * (1 - p) / (delta * delta));
  const mdeFor = (p, n, { alpha = 0.05, power = 0.8, paired = false } = {}) => (zOf(1 - alpha) + qnorm(power)) * Math.sqrt((paired ? 1 : 2) * p * (1 - p) / n);
  // rank intervals: draw every item's estimate from its sampling distribution, rank, keep the middle 95% of ranks
  function rankIntervals(items, { B = 1000, seed = 3, conf = 0.95 } = {}) {
    const R = rng(seed), ranks = items.map(() => []);
    for (let b = 0; b < B; b++) { const v = items.map((it) => (num(it.est) == null ? -Infinity : it.est + (it.se || 0) * R.n())), ord = v.map((x, i) => i).sort((i, j) => v[j] - v[i]); ord.forEach((i, r) => ranks[i].push(r + 1)); }
    return items.map((it, i) => { const s = sorted(ranks[i]); return num(it.est) == null ? null : [Math.round(qs(s, (1 - conf) / 2)), Math.round(qs(s, 1 - (1 - conf) / 2))]; });
  }
  // plain words for a difference and its interval (the house way to show significance: no stars)
  function words(d, o = {}) {
    if (!d || d.est == null) return { cls: "na", short: C.t("not run", "未运行"), long: C.t("No estimate yet", "还没有估计值") };
    const F = o.fmt || ((v) => C.fmt(v, { dec: 2 })), a = o.a || C.t("A", "A"), b = o.b || C.t("B", "B"), z = o.zero ?? 0, M = (v) => F(v).replace(/^\+/, "");
    const rng2 = `${F(d.lo)} ${C.t("to", "到")} ${F(d.hi)}`;
    if (o.minN && d.n != null && d.n < o.minN) return { cls: "small", short: C.t("too few to say", "样本太少"), long: C.t(`Only ${d.n} items: too few to say (${rng2})`, `只有 ${d.n} 个：样本太少，说不准（${rng2}）`) };
    if (d.lo > z) return { cls: "up", short: C.t(`higher by ${M(d.est - z)}`, `高 ${M(d.est - z)}`), long: C.t(`${a} is higher than ${b} by ${M(d.est - z)} (${rng2}): the interval is above ${F(z)}, so the difference is real`, `${a} 比 ${b} 高 ${M(d.est - z)}（${rng2}）：区间在 ${F(z)} 之上，差别是真实的`) };
    if (d.hi < z) return { cls: "down", short: C.t(`lower by ${M(z - d.est)}`, `低 ${M(z - d.est)}`), long: C.t(`${a} is lower than ${b} by ${M(z - d.est)} (${rng2}): the interval is below ${F(z)}, so the difference is real`, `${a} 比 ${b} 低 ${M(z - d.est)}（${rng2}）：区间在 ${F(z)} 之下，差别是真实的`) };
    return { cls: "tie", short: C.t("can't tell apart", "分不出高低"), long: C.t(`Can't tell ${a} and ${b} apart: the difference could be anywhere from ${rng2}`, `分不出 ${a} 和 ${b} 的高低：差别可能在 ${rng2} 之间任何位置`) };
  }
  C.stats = { sum, mean, sd, qs, qnorm, pnorm, zOf, tcrit, rng, meanCI, wilson, bootstrap, pairedDiff, pool, roc, atThreshold, kappa, nFor, mdeFor, rankIntervals, words };

  /* ================================================================ shared drawing */
  const METHOD = { t: ["t interval", "t 区间"], wilson: ["Wilson interval", "Wilson 区间"], bootstrap: ["bootstrap percentile", "bootstrap 百分位"], kappa: ["large-sample SE", "大样本标准误"] };
  const methodOf = (r, conf = 0.95) => `${Math.round(conf * 100)}% · ${r.method ? C.t(...(METHOD[r.method] || [r.method, r.method])) : C.t("as reported", "按原始报告")}`;
  // One interval in one of four styles, on a row centred at y. caps: a line with end caps (the textbook look);
  // plain: no caps, a thin 95% line and a thicker 50% bar; gradient: a rounded bar that fades from the estimate to
  // faint ends, with small end dots so the ends stay exact (house default); strip: a density strip (Jackson 2008) —
  // the shading follows how likely each value is, with no hard ends.
  function interval(c, parent, { x, lo, hi, est, y, color, style = "gradient", th = 7, z = 1.96 }) {
    const g = el("g", { class: "cs-iv cs-iv-" + style, style: `--c:${color}` }, parent);
    const a = x(lo), b = x(hi), e = x(est);
    if (!(b - a >= 0)) return g;
    if (style === "caps") {
      el("line", { x1: f2(a), x2: f2(b), y1: f2(y), y2: f2(y), class: "cs-iv-line" }, g);
      [a, b].forEach((p) => el("line", { x1: f2(p), x2: f2(p), y1: f2(y - th * 0.8), y2: f2(y + th * 0.8), class: "cs-iv-cap" }, g));
    } else if (style === "plain") {
      el("line", { x1: f2(a), x2: f2(b), y1: f2(y), y2: f2(y), class: "cs-iv-line thin" }, g);
      // the middle half of the same normal approximation: est ± 0.674 se
      const k = 0.674 / z, a5 = e - (e - a) * k, b5 = e + (b - e) * k;
      el("rect", { x: f2(a5), y: f2(y - th / 2), width: f2(Math.max(1, b5 - a5)), height: th, rx: th / 2, class: "cs-iv-mid" }, g);
    } else if (style === "strip") {
      const id = c.uid("ds"), gr = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: f2(a - (e - a) * 0.45), x2: f2(b + (b - e) * 0.45), y1: 0, y2: 0 }, c.defs);
      const A0 = a - (e - a) * 0.45, B0 = b + (b - e) * 0.45;
      for (let i = 0; i <= 16; i++) { const p = A0 + (B0 - A0) * (i / 16), u = p < e ? (e - p) / Math.max(1e-6, (e - a) / z) : (p - e) / Math.max(1e-6, (b - e) / z);
        el("stop", { offset: f2(i / 16), style: `stop-color:${color};stop-opacity:${f2(0.92 * Math.exp(-0.5 * u * u))}` }, gr); }
      el("rect", { x: f2(A0), y: f2(y - th * 0.85), width: f2(Math.max(1, B0 - A0)), height: f2(th * 1.7), rx: f2(th * 0.5), style: `fill:url(#${id})`, class: "cs-iv-strip" }, g);
      el("line", { x1: f2(e), x2: f2(e), y1: f2(y - th * 1.1), y2: f2(y + th * 1.1), class: "cs-iv-tick" }, g);
      return g;
    } else {
      const id = c.uid("ig"), gr = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: f2(a), x2: f2(Math.max(a + 0.01, b)), y1: 0, y2: 0 }, c.defs), off = clamp((e - a) / Math.max(0.01, b - a), 0, 1);
      [[0, 0.16], [off * 0.55, 0.42], [off, 0.95], [off + (1 - off) * 0.45, 0.42], [1, 0.16]].forEach(([o, op]) => el("stop", { offset: f2(o), style: `stop-color:${color};stop-opacity:${op}` }, gr));
      el("rect", { x: f2(a), y: f2(y - th / 2), width: f2(Math.max(1, b - a)), height: th, rx: th / 2, style: `fill:url(#${id})`, class: "cs-iv-bar" }, g);
      [a, b].forEach((p) => el("circle", { cx: f2(p), cy: f2(y), r: 1.7, class: "cs-iv-end" }, g));
    }
    return g;
  }
  // the estimate: a crafted point (core's layered point) or, in the strip style, nothing (its tick is the estimate)
  const estDot = (c, parent, x, y, color, o = {}) => (o.style === "strip" ? null : C.pointMark(parent, x, y, { r: o.r || 4.2, color, defs: c.defs, style: "layered", k: o.k, s: o.s }));
  // an interval grows out of its estimate, a little after its row's dot pops
  function growFrom(c, node, x, delay) { if (!c.animate || !node) return; node.style.transformOrigin = `${f2(x)}px 0px`; node.animate([{ transform: "scaleX(0)", opacity: 0 }, { transform: "scaleX(1)", opacity: 1 }], { duration: 640, delay, easing: C.EASE, fill: "backwards" }); }
  // Hover previews, click locks, an empty click or Esc returns to the overview (TASTE-PROFILE): hovering a mark lights
  // its related items lightly; the click (which pins the card, core) keeps that set lit while the pointer goes anywhere;
  // when the pin is released — empty plot, ×, Esc, another mark — the light follows the pin or goes back to none.
  function linkLight(c, node, enter, leave) {
    const ch = c.chart;
    if (!ch._csLL) { ch._csLL = new Map(); ch.onPin(() => { ch._csLL.forEach(([, lv]) => lv()); const n = ch.pinState && ch.pinState.node, e = n && ch._csLL.get(n); if (e) e[0](); }); }
    ch._csLL.set(node, [enter, leave]);
    node.addEventListener("pointerenter", () => { if (!ch.pinState) enter(); });
    node.addEventListener("pointerleave", () => { if (!ch.pinState) leave(); });
  }
  const resetLight = (c) => { if (c.chart._csLL) c.chart._csLL.clear(); };
  const fmtA = (A, sc) => (v) => (A.format ? C.fmt(v, A.format) : sc && sc.fmt ? sc.fmt(v) : C.fmt(v));
  const ciText = (F, r) => (r.est == null ? C.t("not run", "未运行") : `${F(r.est)} (${F(r.lo)}–${F(r.hi)})`);
  // rows of a vertical list: row height, label column, right column, growing taller (scrolling) past a minimum
  function rowLayout(c, n, minRow = 16) { const need = n * minRow + 40; if (c.h < need && n > 3) c.grow(need + c.m.t + c.m.b); return n > 3 ? Math.max(minRow, c.h / Math.max(1, n)) : c.h / Math.max(1, n); }
  const seriesColor = (c, k, gi) => (k != null && c.chart.sIndex.has(String(k)) ? c.color(k) : c.spec.color ? C.semColor(c.spec.color) : gi != null && c.series.length ? C.color(gi) : "var(--accent-fill)");
  const xDomain = (rows, A, refs = []) => { if (A.domain) return A.domain; const v = rows.flatMap((r) => [r.lo, r.hi, r.est]).concat(refs).filter((x) => num(x) != null && (A.type !== "log" || x > 0)); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 1]; };

  /* ================================================================ interval: estimates with their intervals */
  // spec: data [{ label, est, lo, hi, n, group?, key? }] (or rows with fields via est/lo/hi/labelOf), x: axis
  // { label, format, domain, type: "log" }, by + series (colour per group), style: "gradient" | "plain" | "caps" |
  // "strip", sort: "est" | "none", ref: { value, label } (a dotted reference line), minN (rows under it say "too few"),
  // values: true (estimate and interval written on the right), words: true (plain words beside a difference)
  function rowsOf(c) { const sp = c.spec, lf = acc(sp.labelOf, (d) => d.label), ef = acc(sp.est, (d) => d.est), lof = acc(sp.lo, (d) => d.lo), hif = acc(sp.hi, (d) => d.hi), nf = acc(sp.n, (d) => d.n), gf = acc(sp.by, (d) => d.group);
    return (c.data || []).map((d, i) => ({ d, i, label: L(lf(d)), est: num(ef(d)), lo: num(lof(d)), hi: num(hif(d)), n: num(nf(d)), group: gf(d), key: sp.key ? acc(sp.key)(d) : lf(d), method: d.method })); }
  const typeInterval = {
    defaults: { grid: "x", style: "caps", sort: "est", values: true, minN: 0 },
    draw(c) {
      resetLight(c);
      const sp = c.spec, A = sp.x || {}; let R = rowsOf(c);
      if (!R.length) { c.legend([]); c.empty("No estimates to show yet", "还没有可显示的估计值"); return; }
      if (sp.sort === "est") R = R.slice().sort((a, b) => (b.est ?? -Infinity) - (a.est ?? -Infinity));
      const refV = sp.ref ? sp.ref.value : sp.words || sp.zero || sp.mark ? 0 : null;
      const labW = Math.min(c.W * 0.34, Math.max(40, ...R.map((r) => C.measure(r.label, FONT)))) + 14;
      const F0 = (v) => (A.format ? C.fmt(v, A.format) : C.fmt(v, { dec: 2 }));
      const wordsOf = (r) => words(r, { fmt: F0, zero: refV ?? 0, minN: sp.minN, a: r.label, b: sp.vs || C.t("the reference", "参照") });
      // stars and p-values exist for the proposals page only (the house way is words and the interval)
      const markTxt = (r) => { const se = (r.hi - r.lo) / (2 * zOf(sp.conf || 0.95)), z = Math.abs((r.est - (refV ?? 0)) / (se || 1e-9)), p = 2 * (1 - pnorm(z)); return sp.mark === "stars" ? (p < 0.001 ? "***" : p < 0.01 ? "**" : p < 0.05 ? "*" : "n.s.") : p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`; };
      const rightTxt = (r) => (r.est == null ? "" : sp.mark ? markTxt(r) : sp.words ? wordsOf(r).short : sp.values ? ciText(F0, r) : "");
      const valW = sp.words || sp.values || sp.mark ? Math.min(c.W * 0.3, Math.max(...R.map((r) => C.measure(rightTxt(r), FONT)))) + 16 : 12;
      const f = c.frame({ x: { type: A.type || "linear", domain: xDomain(R, A, refV != null ? [refV] : []), pad: A.domain ? 0 : 0.06, nice: A.domain ? false : undefined, label: A.label, format: A.format }, y: { hide: true, domain: [0, 1] }, left: labW, right: valW, top: refV != null || sp.words ? 26 : 10 });
      const sx = f.x, F = fmtA(A, sx), rh = rowLayout(c, R.length, sp.rowMin || 18), th = clamp(rh * 0.32, 4, 9);
      if (refV != null && refV >= sx.domain[0] && refV <= sx.domain[1]) {
        const rl = el("line", { x1: f2(sx(refV)), x2: f2(sx(refV)), y1: -4, y2: f2(c.h), class: "cs-ref" + (sp.words ? " zero" : "") }, c.under);
        c.text(sx(refV), -8, sp.ref && sp.ref.label ? L(sp.ref.label) : sp.words ? C.t("no difference", "没有差别") : F(refV), { cls: "ch-note", anchor: sx(refV) > c.w - 50 ? "end" : sx(refV) < 50 ? "start" : "middle" }); c.drawIn(rl, { dur: 700 }); }
      const groups = [...new Set(R.map((r) => r.group).filter((g) => g != null))];
      R.forEach((r, i) => {
        const y = (i + 0.5) * rh, small = sp.minN && r.n != null && r.n < sp.minN, col = r.group != null ? seriesColor(c, r.group, groups.indexOf(r.group)) : seriesColor(c, null);
        const row = el("g", { class: "cs-row" + (small ? " small" : "") + (r.est == null ? " na" : ""), "data-k": String(r.key) }, c.marks);
        if (i % 2 === 0 && R.length > 3) el("rect", { x: -labW + 4, y: f2(i * rh), width: f2(c.w + labW + valW - 8), height: f2(rh), rx: 6, class: "cs-band" }, row);
        c.textWrap(-10, y, r.label, labW - 14, FONT, rh, { cls: "ch-lab cs-rl", anchor: "end", baseline: "central", parent: row });
        if (r.est == null) { c.text(c.w / 2, y, C.t("not run", "未运行"), { cls: "ch-note cs-na", anchor: "middle", baseline: "central", parent: row }); return; }
        const iv = interval(c, row, { x: sx, lo: r.lo ?? r.est, hi: r.hi ?? r.est, est: r.est, y, color: col, style: sp.style, th });
        const dot = estDot(c, row, sx(r.est), y, col, { style: sp.style, r: clamp(rh * 0.2, 3, 4.4) });
        const w = wordsOf(r), rt = rightTxt(r);
        if (rt) c.text(c.w + 10, y, C.fit(rt, valW - 12, FONT), { cls: "ch-val cs-rv " + (sp.words ? "w-" + w.cls : ""), baseline: "central", parent: row });
        if (small) c.text(sx(r.hi ?? r.est) + 8, y, C.t(`n = ${r.n}: too few`, `n = ${r.n}：太少`), { cls: "ch-note cs-small", baseline: "central", parent: row });
        const hit = el("rect", { x: -labW + 4, y: f2(i * rh), width: f2(c.w + labW + valW - 8), height: f2(rh), class: "cs-hit" }, row);
        c.mark(hit, { s: r.group, k: String(r.key), label: `${r.label}: ${ciText(F, r)}`, tip: () => C.tipHTML(r.label, [[col, C.t("Estimate", "估计值"), F(r.est), true], [null, C.t("Interval", "区间"), `${F(r.lo)} – ${F(r.hi)}`], [null, C.t("Method", "方法"), methodOf(r, sp.conf)], ...(r.n != null ? [[null, "n", C.fmt(r.n)]] : [])]) + (sp.words || small ? tl(w.long) : "") });
        linkLight(c, hit, () => row.classList.add("on"), () => row.classList.remove("on"));
        const delay = 120 + i * Math.min(60, 700 / R.length);
        if (dot) c.pop(dot, { delay }); growFrom(c, iv, sx(r.est), delay + 80);
      });
      if (sp.words) c.text(c.w + valW - 4, -8, C.t("in plain words", "用大白话说"), { cls: "ch-note", anchor: "end" });
      c.legend(groups.length > 1 ? groups.map((g) => ({ key: g, label: (c.chart.sIndex.get(String(g)) || {}).label ?? g })) : [], { mode: "pin" });
    },
    csv: (chart) => { const sp = chart.spec, c = { spec: sp, data: chart.data }; return [["label", "estimate", "lo", "hi", "n"], ...rowsOf(c).map((r) => [r.label, r.est ?? "", r.lo ?? "", r.hi ?? "", r.n ?? ""])]; },
  };
  C.register("interval", typeInterval);
  // a paired difference per row against zero, said in plain words
  C.register("difference", { defaults: { ...typeInterval.defaults, words: true, values: false, sort: "est", zero: true }, draw: typeInterval.draw, csv: typeInterval.csv });

  /* ================================================================ box plots compared: spread, difference in words, p at the row end */
  // spec: groups [{ key, label, values: [per item] }], ref (key of the baseline; omit for spread only), paired (values
  // share item order: a paired difference), x: axis, dots (items behind each box, default when ≤ 400 per group),
  // conf, minN. One row per group: label | the house box (P10 · P25 · median · P75 · P90) with the mean as a small
  // ringed diamond | the difference against the reference in plain words | p, right-aligned in tabular numerals.
  // Two-sided p: paired t or Welch t (normal approximation of t for the tail, within 0.002 for df ≥ 5).
  const tP = (t, df) => { const z = Math.abs(t) * (1 - 1 / (4 * Math.max(1, df))) / Math.sqrt(1 + (t * t) / (2 * Math.max(1, df))); return 2 * (1 - pnorm(z)); };
  function diffOf(a, b, paired, conf = 0.95) {
    if (paired && a.length === b.length) { const d = pairedDiff(a, b, conf); return d.est == null ? d : { ...d, p: tP(d.est / (d.se || 1e-9), d.n - 1) }; }
    const A = a.filter((v) => num(v) != null), B = b.filter((v) => num(v) != null); if (A.length < 2 || B.length < 2) return { est: null };
    const va = sd(A) ** 2 / A.length, vb = sd(B) ** 2 / B.length, se = Math.sqrt(va + vb), df = (va + vb) ** 2 / ((va * va) / (A.length - 1) + (vb * vb) / (B.length - 1)), est = mean(A) - mean(B), h = tcrit(df, conf) * se;
    return { est, lo: est - h, hi: est + h, se, n: Math.min(A.length, B.length), p: tP(est / (se || 1e-9), df) };
  }
  const fmtP = (p) => (p == null ? "" : p < 0.001 ? "< 0.001" : p.toFixed(3));
  const typeBoxCompare = {
    defaults: { grid: "x", minN: 10 }, hand: "x", handClip: false,
    draw(c) {
      resetLight(c);
      const sp = c.spec, A = sp.x || {}, D = C.dist; if (!D || !D.boxG) { c.note("charts-dist.js is needed for the house box plot"); return; }
      const G0 = (sp.groups || []).map((g, i) => ({ ...g, label: L(g.label ?? g.key), i, v: (g.values || []).filter((x) => num(x) != null).map(Number) })).filter((g) => g.v.length);
      if (!G0.length) { c.legend([]); c.empty(); return; }
      const ref = G0.find((g) => g.key === sp.ref), rest = G0.filter((g) => g !== ref).sort((a, b) => mean(b.v) - mean(a.v)), G = ref ? [ref, ...rest] : rest;
      const F0 = (v) => (A.format ? C.fmt(v, A.format) : C.fmt(v, { dec: 2 })), Fd = (v) => C.fmt(v, { ...(A.format || { dec: 2 }), sign: true });
      G.forEach((g) => { g.q = D.five(g.v); g.m = mean(g.v); g.d = ref && g !== ref ? diffOf(g.v, ref.v, sp.paired, sp.conf) : null; g.w = g.d ? words(g.d, { fmt: Fd, a: g.label, b: ref.label, minN: sp.minN }) : null; });
      const labW = Math.min(c.W * 0.26, Math.max(...G.map((g) => C.measure(g.label, FONT)))) + 14;
      const wTxt = (g) => (g === ref ? C.t("reference", "参照") : g.w ? g.w.short : ""), wordW = ref ? Math.min(c.W * 0.26, Math.max(C.measure(C.t(`vs ${ref.label}`, `对比 ${ref.label}`), FONT_B), ...G.map((g) => C.measure(wTxt(g), FONT)))) + 18 : 0;
      const pW = ref ? Math.max(C.measure("< 0.001", FONT), C.measure("p", FONT_B)) + 14 : 0, H = 10; // H: room past the axis end, so caps and dots at the domain edge sit inside the band
      const ext = [Math.min(...G.map((g) => g.q[0])), Math.max(...G.map((g) => g.q[4]))];
      const f = c.frame({ x: { domain: A.domain || ext, pad: A.domain ? 0 : 0.05, nice: A.domain ? false : undefined, label: A.label, format: A.format }, y: { hide: true, domain: [0, 1] }, left: labW, right: H + wordW + pW + 6, top: ref ? 30 : 18 });
      const sx = f.x, F = fmtA(A, sx), n = G.length, rh = clamp(c.h / n, 26, 64), th = clamp(rh * 0.36, 9, 16), R0 = rng(sp.seed || 3);
      if (rh * n < c.h - 4 && n > 3) { /* rows keep their height; the block's extra room stays under the last row */ }
      if (ref) { c.text(c.w + H + wordW - 6, -12, C.t(`vs ${ref.label}`, `对比 ${ref.label}`), { cls: "ch-at", anchor: "end" }); c.text(c.w + H + wordW + pW, -12, "p", { cls: "ch-at", anchor: "end", style: "font-style:italic" }); }
      G.forEach((g, i) => {
        const y = (i + 0.5) * rh, col = sp.series ? seriesColor(c, g.key, i) : C.color(g.i), row = el("g", { class: "cs-row cs-brow" + (g === ref ? " ref" : "") }, c.marks), delay = 100 + i * 60;
        if (i % 2 === 0 && n > 2) el("rect", { x: -labW + 4, y: f2(i * rh), width: f2(c.w + H + labW + wordW + pW - 2), height: f2(rh), rx: 6, class: "cs-band" }, row);
        c.textWrap(-10, y, g.label, labW - 14, FONT, rh, { cls: "ch-lab cs-rl", anchor: "end", baseline: "central", parent: row });
        // the box opaque (over the row band), then every item as a small opaque dot of the same hue on top (the house box
        // plot is "every item a dot"): no translucent box over translucent dots over a band of another hue
        // zoomed by hand, the box, dots and mean clip to the plot; the name, words and p stay whole
        const data = c._clip ? el("g", { "clip-path": c._clip }, row) : row;
        const bx = D.boxG(c, data, { q: g.q, S: sx, at: y, th, color: col, style: "classic" });
        if (sp.dots !== false && g.v.length <= 400) { const dg = el("g", { class: "cs-bdots" }, data); g.v.forEach((v) => el("circle", { cx: f2(sx(v)), cy: f2(y + (R0.u() - 0.5) * th * 1.5), r: 1.7, style: `fill:color-mix(in oklab, ${col} 62%, var(--paper))` }, dg)); }
        const mk = C.pointMark(data, sx(g.m), y, { r: 3.4, color: col, defs: c.defs, shape: "diamond", style: "ring" });
        if (g === ref || !g.d) c.text(c.w + H + wordW - 6, y, wTxt(g), { cls: "ch-note", anchor: "end", baseline: "central", parent: row });
        else { c.text(c.w + H + wordW - 6, y, C.fit(g.w.short, wordW - 10, FONT), { cls: "ch-val cs-rv w-" + g.w.cls, anchor: "end", baseline: "central", parent: row });
          c.text(c.w + H + wordW + pW, y, fmtP(g.d.p), { cls: "ch-val cs-p" + (g.d.p < 0.05 ? " sig" : ""), anchor: "end", baseline: "central", parent: row }); }
        const hit = el("rect", { x: -labW + 4, y: f2(i * rh), width: f2(c.w + H + labW + wordW + pW - 2), height: f2(rh), class: "cs-hit" }, row);
        c.mark(hit, { k: String(g.key), label: `${g.label}: median ${F(g.q[2])}`, tip: () => C.tipHTML(g.label, [[col, C.t("Mean", "均值"), F(g.m), true], [null, C.t("Median", "中位数"), F(g.q[2])], [null, "P25 – P75", `${F(g.q[1])} – ${F(g.q[3])}`], [null, "P10 – P90", `${F(g.q[0])} – ${F(g.q[4])}`], [null, "n", C.fmt(g.v.length)],
          ...(g.d ? [[null, C.t(`Difference vs ${ref.label}`, `与 ${ref.label} 的差`), `${Fd(g.d.est)} (${Fd(g.d.lo)} – ${Fd(g.d.hi)})`], [null, "p", `${fmtP(g.d.p)} · ${sp.paired ? C.t("paired t", "成对 t") : C.t("Welch t", "Welch t")}`]] : [])]) + (g.w ? tl(g.w.long) : "") });
        linkLight(c, hit, () => row.classList.add("on"), () => row.classList.remove("on"));
        if (c.animate) { bx.style.transformBox = "fill-box"; bx.style.transformOrigin = "center"; bx.animate([{ transform: "scaleX(.3)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 640, delay, easing: C.EASE, fill: "backwards" }); c.pop(mk, { delay: delay + 300 }); }
      });
      // the key sits in the header row, over the labels: what the diamond is, and which test p comes from
      c.text(-labW + 4, ref ? -12 : -2, ref ? C.t(`◇ mean · p: ${sp.paired ? "paired" : "Welch"} t`, `◇ 均值 · p：${sp.paired ? "成对" : "Welch"} t`) : C.t("◇ mean", "◇ 均值"), { cls: "ch-note" });
      c.legend([]);
    },
  };
  C.register("boxCompare", typeBoxCompare);
  Object.assign(C.stats, { diffOf, tP, fmtP });


  /* ================================================================ effect sizes and agreement on interpretation bands */
  // spec: data like interval; bands: "d" (Cohen's d, both directions) | "kappa" (Landis–Koch) | "r" | [{ from, to, label }]
  const BANDS = {
    d: { sym: true, cuts: [[0, 0.2, ["negligible", "可忽略"]], [0.2, 0.5, ["small", "小"]], [0.5, 0.8, ["medium", "中"]], [0.8, 1.6, ["large", "大"]]], dom: [-1.4, 1.4], name: ["Cohen's d", "Cohen's d"] },
    kappa: { sym: false, cuts: [[-0.2, 0, ["worse than chance", "比随机差"]], [0, 0.2, ["slight", "轻微"]], [0.2, 0.4, ["fair", "一般"]], [0.4, 0.6, ["moderate", "中等"]], [0.6, 0.8, ["substantial", "较强"]], [0.8, 1, ["almost perfect", "几乎完全"]]], dom: [-0.2, 1], name: ["Cohen's κ", "Cohen's κ"] },
    r: { sym: true, cuts: [[0, 0.1, ["negligible", "可忽略"]], [0.1, 0.3, ["small", "小"]], [0.3, 0.5, ["medium", "中"]], [0.5, 1, ["large", "大"]]], dom: [-1, 1], name: ["Correlation r", "相关系数 r"] },
  };
  const bandOf = (B, v) => { const a = B.sym ? Math.abs(v) : v, cut = B.cuts.find(([lo, hi]) => a >= lo && a < hi) || (a >= B.cuts[B.cuts.length - 1][1] ? B.cuts[B.cuts.length - 1] : B.cuts[0]); return C.t(...cut[2]); };
  const typeEffect = {
    defaults: { grid: "none", style: "gradient", sort: "est", bands: "d" },
    draw(c) {
      const sp = c.spec, B = typeof sp.bands === "string" ? BANDS[sp.bands] : { sym: false, cuts: sp.bands.map((b) => [b.from, b.to, [L(b.label), L(b.label)]]), dom: [sp.bands[0].from, sp.bands[sp.bands.length - 1].to] };
      let R = rowsOf(c); if (!R.length) { c.legend([]); c.empty("No effects to show yet", "还没有可显示的效应"); return; }
      if (sp.sort === "est") R = R.slice().sort((a, b) => (b.est ?? -Infinity) - (a.est ?? -Infinity));
      const A = { label: B.name ? { en: B.name[0], zh: B.name[1] } : undefined, ...(sp.x || {}) }, F0 = (v) => C.fmt(v, { dec: 2 });
      const say = (r) => { if (r.est == null) return C.t("not run", "未运行"); const a = bandOf(B, r.lo), b = bandOf(B, r.hi), m = bandOf(B, r.est); return a === b ? m : m === a || m === b ? C.t(`${a} to ${b}`, `${a}到${b}`) : C.t(`${m} (${a} to ${b})`, `${m}（${a}到${b}）`); };
      // the reading ("substantial (moderate to almost perfect)") is never cut: past 32 % of the block its range goes to a second line
      const vParts = (s) => { const i = s.search(/ \(|（/); return i > 0 ? [s.slice(0, i), s.slice(i).trim()] : [s]; }, oneV = Math.max(...R.map((r) => C.measure(say(r), FONT)));
      const labW = Math.min(c.W * 0.3, Math.max(40, ...R.map((r) => C.measure(r.label, FONT)))) + 14, valW = Math.min(c.W * 0.32, oneV > c.W * 0.32 ? Math.max(...R.map((r) => Math.max(...vParts(say(r)).map((p) => C.measure(p, FONT))))) : oneV) + 16;
      const ext = R.flatMap((r) => [r.lo, r.hi]).filter((v) => num(v) != null), dom = [Math.min(B.dom[0], ...ext), Math.max(B.dom[1], ...ext)];
      // band names that can't be written whole on their band (even alternating rows) get a number there and their full
      // name in a key line above the plot, so nothing is cut and a screenshot still names every band
      const bandRoom = (w) => { const sg0 = []; B.cuts.forEach(([lo, hi, nm], i) => (B.sym ? [[lo, hi], [-hi, -lo]] : [[lo, hi]]).forEach(([a, b], side) => { if (B.sym && lo === 0 && side) return; const A0 = B.sym && lo === 0 ? -hi : a, x0 = clamp(((A0 - dom[0]) / (dom[1] - dom[0])) * w, 0, w), x1 = clamp(((b - dom[0]) / (dom[1] - dom[0])) * w, 0, w); if (x1 - x0 >= 1) sg0.push({ x0, x1, txt: C.t(...nm) }); }));
        sg0.sort((a, b) => a.x0 - b.x0); const cr = sg0.some((s) => C.measure(s.txt, "500 11px Inter") + 6 > s.x1 - s.x0), cx = sg0.map((s) => (s.x0 + s.x1) / 2);
        return sg0.map((s, k) => { const st = cr ? 2 : 1, nb = Math.min(k + st < sg0.length ? cx[k + st] - cx[k] : Infinity, k - st >= 0 ? cx[k] - cx[k - st] : Infinity);
          return Math.min(cr ? nb - 8 : s.x1 - s.x0 - 4, 2 * Math.min(cx[k] + labW - 4, w + valW - cx[k] - 4)) >= C.measure(s.txt, "500 11px Inter"); }); };
      const keyed = bandRoom(Math.max(60, c.W - labW - valW)).some((ok) => !ok);
      const f = c.frame({ x: { domain: dom, nice: false, label: A.label, format: A.format }, y: { hide: true, domain: [0, 1] }, left: labW, right: valW, top: keyed ? 56 : 40 });
      const sx = f.x, rh = rowLayout(c, R.length, 20), th = clamp(rh * 0.3, 4, 9);
      // the bands: alternating pale washes, named at the top; the darker the wash, the bigger the effect
      const bg = el("g", { class: "cs-bands" }, c.under), segs = [];
      B.cuts.forEach(([lo, hi, nm], i) => { (B.sym ? [[lo, hi], [-hi, -lo]] : [[lo, hi]]).forEach(([a, b], side) => { if (B.sym && lo === 0 && side) return; const A0 = B.sym && lo === 0 ? -hi : a, x0 = clamp(sx(A0), 0, c.w), x1 = clamp(sx(b), 0, c.w); if (x1 - x0 < 1) return; segs.push({ x0, x1, nm, i }); }); });
      segs.forEach((s) => { el("rect", { x: f2(s.x0), y: 0, width: f2(s.x1 - s.x0), height: f2(c.h), class: "cs-bandbg", style: `--k:${f2(0.05 + s.i * (0.5 / B.cuts.length))}` }, bg);
        s.txt = C.t(...s.nm); s.tw = C.measure(s.txt, "500 11px Inter"); });
      const crowd = segs.some((s) => s.tw + 6 > s.x1 - s.x0);
      // band names in full: crowded names alternate between two rows, and each may run past its band up to its neighbours on the same row
      const sg = segs.sort((a, b) => a.x0 - b.x0), cxs = sg.map((s) => (s.x0 + s.x1) / 2);
      sg.forEach((s, k) => { const cx = cxs[k], step = crowd ? 2 : 1, nb = Math.min(k + step < sg.length ? cxs[k + step] - cx : Infinity, k - step >= 0 ? cx - cxs[k - step] : Infinity);
        const room = Math.min(crowd ? nb - 8 : s.x1 - s.x0 - 4, 2 * Math.min(cx + labW - 4, c.w + valW - cx - 4)), fits = s.tw <= room;
        if (!fits) s.no = "①②③④⑤⑥⑦⑧⑨⑩"[sg.filter((x) => x.no).length] || "·";
        const t = c.text(cx, crowd && k % 2 ? -8 : -22, fits ? s.txt : s.no, { cls: "ch-note cs-bandlab", anchor: "middle" }); if (!fits) { t.setAttribute("data-cut", "dense"); el("title", { text: s.txt }, t); } });
      const ks = sg.filter((s) => s.no);
      if (ks.length) { const kt = c.text(-labW + 4, -42, "", { cls: "ch-note cs-bandkey" }); kt.setAttribute("data-abbr-key", "");
        ks.forEach((s, j) => el("tspan", { dx: j ? 14 : null, text: `${s.no} ${s.txt}` }, kt)); }
      el("line", { x1: f2(sx(0)), x2: f2(sx(0)), y1: 0, y2: f2(c.h), class: "cs-ref zero" }, c.under);
      R.forEach((r, i) => {
        const y = (i + 0.5) * rh, col = seriesColor(c, r.group), row = el("g", { class: "cs-row" + (r.est == null ? " na" : "") }, c.marks), delay = 120 + i * 50;
        c.textWrap(-10, y, r.label, labW - 14, FONT, rh, { cls: "ch-lab", anchor: "end", baseline: "central", parent: row });
        const vt = c.text(c.w + 10, y, "", { cls: "ch-val cs-rv", baseline: "central", parent: row }), vp = C.measure(say(r), FONT) > valW - 12 && rh >= 26 ? vParts(say(r)) : [C.fit(say(r), valW - 12, FONT)];
        vp.forEach((p, j) => el("tspan", { x: +(c.w + 10).toFixed(1), dy: vp.length < 2 ? 0 : j ? 13 : -6.5, text: C.fit(p, valW - 12, FONT) }, vt));
        if (r.est == null) return;
        const iv = interval(c, row, { x: sx, lo: r.lo, hi: r.hi, est: r.est, y, color: col, style: sp.style, th }), dot = estDot(c, row, sx(r.est), y, col, { style: sp.style });
        const hit = el("rect", { x: -labW, y: f2(i * rh), width: f2(c.w + labW + valW), height: f2(rh), class: "cs-hit" }, row);
        c.mark(hit, { label: `${r.label}: ${F0(r.est)}`, tip: () => C.tipHTML(r.label, [[col, A.label ? L(A.label) : C.t("Effect", "效应"), F0(r.est), true], [null, C.t("Interval", "区间"), `${F0(r.lo)} – ${F0(r.hi)}`], [null, C.t("Method", "方法"), methodOf(r, sp.conf)], ...(r.n != null ? [[null, "n", C.fmt(r.n)]] : [])]) + tl(C.t(`Reads as: ${say(r)}`, `解读：${say(r)}`)) });
        if (dot) c.pop(dot, { delay }); growFrom(c, iv, sx(r.est), delay + 60);
      });
      c.legend([]);
    },
  };
  C.register("effect", typeEffect);

  /* ================================================================ which differences are real: a pairwise matrix */
  // spec: groups: [{ key, label, values: [per item, same item order] }], better: "max" | "min", conf, adjust:
  // "bonferroni" (default: the interval widens for the number of pairs, said in the chart) | "none"
  const typeDiffMatrix = {
    defaults: { grid: "none", adjust: "bonferroni", legend: false },
    draw(c) {
      const sp = c.spec, G0 = (sp.groups || []).map((g) => ({ ...g, label: L(g.label ?? g.key), m: mean(g.values.filter((v) => num(v) != null)) }));
      if (G0.length < 2) { c.note(C.t("Needs at least two groups", "至少需要两组")); return; }
      const G = G0.slice().sort((a, b) => (sp.better === "min" ? a.m - b.m : b.m - a.m)), n = G.length, m = n * (n - 1) / 2;
      const conf = sp.adjust === "none" ? (sp.conf || 0.95) : 1 - (1 - (sp.conf || 0.95)) / m, F = (v) => C.fmt(v, sp.format || { dec: 3, sign: true }), Fm = (v) => C.fmt(v, sp.formatMean || { dec: 3 });
      const D = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) D.push({ i, j, d: pairedDiff(G[i].values, G[j].values, conf) });
      const maxAbs = Math.max(1e-9, ...D.map((x) => Math.abs(x.d.est || 0)));
      const nReal = D.filter(({ d }) => d.lo > 0 || d.hi < 0).length;
      const note = sp.adjust === "none" ? C.t(`${nReal} of ${m} pairs differ for real (95% intervals, paired by item; with ${m} pairs, about ${(m * 0.05).toFixed(1)} could look real by chance)`, `${m} 对中有 ${nReal} 对差别真实（95% 区间，按条目成对；${m} 对里约 ${(m * 0.05).toFixed(1)} 对可能纯属偶然）`) : C.t(`${nReal} of ${m} pairs differ for real · intervals widened for ${m} comparisons (Bonferroni), paired by item`, `${m} 对中有 ${nReal} 对差别真实 · 区间按 ${m} 次比较放宽（Bonferroni），按条目成对`);
      // the note starts at the chart's left edge and breaks once at the clause nearest its middle when it is wider
      const NF = "11px Inter, 'PingFang SC', system-ui, sans-serif", cuts = [...note.matchAll(/ · | \(|（|；|; /g)].map((x) => x.index);
      const cut = C.measure(note, NF) <= c.W - 4 || !cuts.length ? -1 : cuts.reduce((a, b) => (Math.abs(b - note.length / 2) < Math.abs(a - note.length / 2) ? b : a));
      const noteLines = cut < 0 ? [note] : [note.slice(0, cut).trim(), note.slice(cut).replace(/^ · /, "").trim()];
      const labW = Math.min(c.W * 0.28, Math.max(...G.map((g) => C.measure(g.label, FONT)))) + 16, nameW = Math.max(...G.map((g) => C.measure(g.label, "500 11px Inter"))), top = 20 + Math.min(84, Math.min(130, nameW) * 0.62);
      const cs = clamp(Math.min((c.W - labW - 20) / n, (c.H - top - 34 - 14 * (noteLines.length - 1)) / n), 20, 96); c.setMargins({ l: labW, t: top, r: 10, b: 10 });
      const g0 = el("g", { class: "cs-dm" }, c.marks), showTxt = cs >= 44;
      // one mosaic (the number matrix's look): 1 px paper seams, only the field's outer corners rounded
      const dmClip = c.uid("dmc"); el("rect", { width: f2(n * cs), height: f2(n * cs), rx: f2(C.cellR(cs) + 3) }, el("clipPath", { id: dmClip }, c.defs)); g0.setAttribute("clip-path", `url(#${dmClip})`);
      // type follows the cell (differences are longer than counts, so a fifth of the cell rather than a quarter)
      const fv = clamp(Math.round(cs * 0.2), 11, 18), fs = clamp(Math.round(cs * 0.15), 10, 13), dy = cs > 58 ? (fv + fs) / 2 * 0.62 : 0;
      G.forEach((g, i) => { c.textWrap(-10, i * cs + cs / 2, g.label, labW - 14, FONT, cs, { cls: "ch-lab", anchor: "end", baseline: "central" });
        // the diagonal names the column and gives its mean
        const dg = el("rect", { x: f2(i * cs + 0.5), y: f2(i * cs + 0.5), width: f2(cs - 1), height: f2(cs - 1), class: "cs-dmdiag" }, g0);
        if (cs >= 30) c.text(i * cs + cs / 2, i * cs + cs / 2, Fm(g.m), { cls: "ch-val", anchor: "middle", baseline: "central", style: `font-size:${fv}px` });
        c.mark(dg, { label: `${g.label} ${Fm(g.m)}`, tip: () => C.tipHTML(g.label, [[null, C.t("Mean", "均值"), Fm(g.m), true], [null, "n", String(g.values.filter((v) => num(v) != null).length)]]) });
        const level = nameW + 8 <= cs, ht = c.text(i * cs + cs / 2, -10, C.fit(g.label, level ? cs : 130, "500 11px Inter"), { cls: "ch-note", anchor: level ? "middle" : "start" }); if (!level) ht.setAttribute("transform", `rotate(-38 ${f2(i * cs + cs / 2)} -10)`); });
      D.forEach(({ i, j, d }, k) => {
        const w = words(d, { fmt: F, a: G[i].label, b: G[j].label }), real = w.cls === "up" || w.cls === "down", sign = sp.better === "min" ? -1 : 1;
        const fill = real ? C.tileSoft(sign * (d.est / maxAbs)) : "var(--cs-tie)", ink = real ? `;fill:${C.inkOn(fill)}` : "", inkSoft = real ? `;fill:${C.inkOn(fill, { muted: true })}` : "";
        const x = j * cs, y = i * cs, cell = el("rect", { x: f2(x + 0.5), y: f2(y + 0.5), width: f2(cs - 1), height: f2(cs - 1), class: "cs-dmcell" + (real ? " real" : " tie"), style: `fill:${fill}` }, g0);
        if (showTxt) { c.text(x + cs / 2, y + cs / 2 - dy, real ? F(d.est) : "≈", { cls: "ch-val cs-dmv" + (real ? "" : " tie"), anchor: "middle", baseline: "central", style: `font-size:${fv}px${ink}` }); if (cs > 58) c.text(x + cs / 2, y + cs / 2 + dy + 1, real ? C.t("real", "真实") : C.t("can't tell", "分不出"), { style: `font-size:${fs}px${inkSoft}`, cls: "ch-note", anchor: "middle", baseline: "central" }); }
        else if (!real && cs >= 22) c.text(x + cs / 2, y + cs / 2, "≈", { cls: "ch-note", anchor: "middle", baseline: "central" });
        c.mark(cell, { label: `${G[i].label} − ${G[j].label}`, tip: () => C.tipHTML(`${G[i].label} − ${G[j].label}`, [[real ? fill : null, C.t("Difference", "差值"), F(d.est), true], [null, C.t(`${(conf * 100).toFixed(conf > 0.99 ? 1 : 0)}% interval`, `${(conf * 100).toFixed(conf > 0.99 ? 1 : 0)}% 区间`), `${F(d.lo)} – ${F(d.hi)}`], [null, C.t("Paired over", "成对的条目数"), String(d.n)]]) + tl(w.long) });
        if (c.animate) { cell.style.transformBox = "fill-box"; cell.style.transformOrigin = "center"; cell.animate([{ transform: "scale(.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 420, delay: 80 + (i + j) * 40, easing: C.SPRING, fill: "backwards" }); }
      });
      noteLines.forEach((s, k) => c.text(-labW + 2, n * cs + 22 + 14 * k, s, { cls: "ch-note" }));
      c.chart.diffs = D.map(({ i, j, d }) => [G[i].key, G[j].key, d]);
    },
  };
  C.register("diffMatrix", typeDiffMatrix);

  /* ================================================================ bootstrap distribution */
  // spec: values (raw per-item numbers) or a / b (paired: the difference a − b), stat: "mean" | "median" | fn, B,
  // seed, x: axis, conf, zero (a reference, e.g. 0 for a difference), draws (precomputed, skips resampling)
  const typeBootstrap = {
    defaults: { grid: "y", B: 2000 }, hand: "x",
    draw(c) {
      const sp = c.spec, stat = sp.stat === "median" ? (a) => qs(sorted(a), 0.5) : typeof sp.stat === "function" ? sp.stat : mean, conf = sp.conf || 0.95;
      const src = sp.a && sp.b ? sp.a.map((v, i) => v - sp.b[i]).filter((v) => num(v) != null) : (sp.values || []).filter((v) => num(v) != null);
      if (src.length < 2) { c.note(C.t("Needs at least two values", "至少需要两个数值")); return; }
      const bs = sp.draws ? { est: stat(src), draws: sorted(sp.draws), B: sp.draws.length, n: src.length } : (c.chart._bs && c.chart._bsKey === src.length + ":" + sp.B + ":" + sp.seed ? c.chart._bs : (c.chart._bs = bootstrap(src, stat, { B: sp.B, seed: sp.seed || 7, conf })));
      c.chart._bsKey = src.length + ":" + sp.B + ":" + sp.seed;
      const a2 = (1 - conf) / 2, lo = qs(bs.draws, a2), hi = qs(bs.draws, 1 - a2), A = sp.x || {}, nb = clamp(Math.round(c.W / 9), 24, 70);
      // statistics of 0 / 1 outcomes take discrete values (multiples of 1/n): bins are whole multiples of that step,
      // centred on the values, or the histogram comb-aliases into alternating tall and short bars
      const U = [...new Set(bs.draws.map((v) => +v.toFixed(9)))], step = U.length < 400 ? Math.min(...U.slice(1).map((v, i) => v - U[i]).filter((g) => g > 1e-9)) : 0;
      let ext = [bs.draws[0], bs.draws[bs.draws.length - 1]].concat(sp.zero != null ? [sp.zero] : []), d0 = Math.min(...ext), d1 = Math.max(...ext), wd = (d1 - d0) / nb || 1;
      if (step > 0 && isFinite(step)) { wd = step * Math.max(1, Math.round(wd / step)); d0 -= wd / 2; d1 += wd / 2; }
      const nbins = Math.max(1, Math.ceil((d1 - d0) / wd - 1e-9));
      const bins = Array.from({ length: nbins }, (_, i) => ({ x0: d0 + i * wd, x1: d0 + (i + 1) * wd, n: 0 })); bs.draws.forEach((v) => bins[clamp(Math.floor((v - d0) / wd + 1e-9), 0, nbins - 1)].n++);
      const f = c.frame({ x: { domain: [d0, d1], pad: 0.03, label: A.label, format: A.format }, y: { domain: [0, Math.max(...bins.map((b) => b.n)) * 1.12], label: { en: "Resamples", zh: "重抽样次数" }, nice: false } });
      const sx = f.x, sy = f.y, F = fmtA(A, sx), col = seriesColor(c, null), g = el("g", { class: "cs-boot" }, c.marks);
      // the band starts under the share-above-zero note, so the note never sits on it (bars stop at 1/1.12 of the height)
      const bandY = sp.zero != null ? Math.min(18, c.h * 0.08) : 0;
      el("rect", { x: f2(sx(lo)), y: f2(bandY), width: f2(sx(hi) - sx(lo)), height: f2(c.h - bandY), rx: 8, class: "cs-cibg", style: `--c:${col}` }, c.under);
      bins.forEach((b, i) => { if (!b.n) return; const x0 = sx(b.x0) + 0.6, w = Math.max(0.8, sx(b.x1) - sx(b.x0) - 1.2), h = c.h - sy(b.n), inCI = b.x1 > lo && b.x0 < hi;
        const p = el("path", { d: C.barPath(x0, c.h - h, w, h, { ends: "end" }), class: "cs-bbar" + (inCI ? " in" : ""), style: `--c:${col}${c.barFill ? `;fill:${c.barFill(col, "up")}` : ""}` }, g);
        // the bars arrive in the order the resamples would, so the histogram builds up rather than appearing
        if (c.animate) { p.style.transformBox = "fill-box"; p.style.transformOrigin = "bottom"; p.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 700, delay: 80 + Math.abs(i - nbins / 2) * Math.min(22, 600 / nbins) + (i % 3) * 30, easing: C.EASE, fill: "backwards" }); } });
      const ln = el("line", { x1: f2(sx(bs.est)), x2: f2(sx(bs.est)), y1: -6, y2: f2(c.h), class: "cs-obs" }, c.over);
      c.text(sx(bs.est), -10, C.t(`observed ${F(bs.est)}`, `观测值 ${F(bs.est)}`), { cls: "ch-lab", anchor: "middle" });
      [lo, hi].forEach((v, k) => c.text(sx(v) + (k ? 4 : -4), c.h - 8, F(v), { cls: "ch-note cs-bend", anchor: k ? "start" : "end" }));
      { const mid = Math.round(conf * 100), right = c.w - sx(hi) - 4 >= 76, left = sx(lo) - 4 >= 76;
        // beside the band where there is room, otherwise inside its top-left corner
        if (right || left) c.text(right ? sx(hi) + 4 : sx(lo) - 4, c.h - 40, right ? C.t(`← middle ${mid}%`, `← 中间 ${mid}%`) : C.t(`middle ${mid}% →`, `中间 ${mid}% →`), { cls: "ch-note", anchor: right ? "start" : "end" });
        else c.text(sx(lo) + 6, bandY + 14, C.t(`middle ${mid}%`, `中间 ${mid}%`), { cls: "ch-note", anchor: "start" }); }
      if (sp.zero != null) { el("line", { x1: f2(sx(sp.zero)), x2: f2(sx(sp.zero)), y1: 0, y2: f2(c.h), class: "cs-ref zero" }, c.under);
        const above = bs.draws.filter((v) => v > sp.zero).length / bs.draws.length;
        c.text(c.w, 8, C.t(`${(above * 100).toFixed(1)}% of resamples above ${F(sp.zero).replace(/^\+/, "")}`, `${(above * 100).toFixed(1)}% 的重抽样高于 ${F(sp.zero).replace(/^\+/, "")}`), { cls: "ch-note", anchor: "end" }); }
      const hit = el("rect", { x: f2(sx(lo)), y: 0, width: f2(sx(hi) - sx(lo)), height: f2(c.h), class: "cs-hit" }, c.over);
      c.mark(hit, { label: C.t("Bootstrap interval", "bootstrap 区间"), tip: () => C.tipHTML(C.t("Bootstrap interval", "bootstrap 区间"), [[col, C.t("Observed", "观测值"), F(bs.est), true], [null, C.t(`${Math.round(conf * 100)}% percentile interval`, `${Math.round(conf * 100)}% 百分位区间`), `${F(lo)} – ${F(hi)}`], [null, C.t("Resamples", "重抽样次数"), C.fmt(bs.B)], [null, C.t("Items per resample", "每次抽取的条目数"), C.fmt(bs.n)]]) + tl(C.t(`Each resample draws ${bs.n} items with replacement and recomputes the statistic; the middle ${Math.round(conf * 100)}% of the results is the interval`, `每次有放回地抽取 ${bs.n} 个条目重新计算统计量；结果中间的 ${Math.round(conf * 100)}% 就是区间`)) });
      if (bs.n < 30) c.text(0, 24, C.t(`Only ${bs.n} items: the bootstrap is lumpy and its interval a little too narrow`, `只有 ${bs.n} 个条目：bootstrap 分布不平滑，区间会偏窄`), { cls: "ch-note cs-warn" });
      c.chart.boot = { est: bs.est, lo, hi }; c.legend([]);
    },
  };
  C.register("bootstrap", typeBootstrap);

  /* ================================================================ fan chart: a forecast or a trend with nested bands */
  // spec: history [{ t, v }], forecast [{ t, med, bands: { 50: [lo, hi], 80: [...], 95: [...] } }], x: { type: "time" |
  // "linear", label }, y: axis, style: "bands" (nested, house default) | "gradient" (one continuous fade) | "paths"
  // (sample paths, give spec.paths), now: label for the divider
  const typeFan = {
    defaults: { grid: "y", style: "bands" },
    draw(c) {
      const sp = c.spec, H0 = (sp.history || []).filter((d) => num(d.v) != null), FC = sp.forecast || [], X = sp.x || {}, Y = sp.y || {};
      if (!H0.length && !FC.length) { c.empty(); return; }
      const levels = [95, 80, 50].filter((k) => FC.some((d) => d.bands && d.bands[k])), allY = H0.map((d) => d.v).concat(FC.flatMap((d) => [d.med, ...levels.flatMap((k) => (d.bands[k] || []))])).filter((v) => num(v) != null);
      const tAll = H0.map((d) => +d.t).concat(FC.map((d) => +d.t));
      const f = c.frame({ x: { type: X.type || "linear", domain: [Math.min(...tAll), Math.max(...tAll)], label: X.label, format: X.format, nice: false }, y: { domain: Y.domain || [Math.min(...allY), Math.max(...allY)], pad: Y.domain ? 0 : 0.08, nice: Y.domain ? false : undefined, label: Y.label, format: Y.format }, right: levels.length && sp.style !== "paths" && c.W >= 440 ? 112 : 12 });
      const sx = f.x, sy = f.y, F = fmtA(Y, sy), col = seriesColor(c, null), cv = C.curves && C.curves.monotone ? "monotone" : undefined;
      const last = H0[H0.length - 1], fc = last ? [{ t: last.t, med: last.v, bands: Object.fromEntries(levels.map((k) => [k, [last.v, last.v]])) }].concat(FC) : FC;
      if (fc.length > 1) {
        if (sp.style === "paths" && sp.paths) { const pg = el("g", { class: "cs-paths" }, c.under); sp.paths.forEach((p, i) => { const pl = el("path", { d: C.curve("monotone")([[sx(+last.t), sy(last.v)]].concat(p.map((d) => [sx(+d.t), sy(d.v)]))), class: "cs-path", style: `stroke:${col}` }, pg); c.drawIn(pl, { delay: 300 + i * 25, dur: 900 }); }); }
        else if (sp.style === "gradient") {
          // one continuous fade: many thin nested bands from the 95% edge in to the median
          const id = c.uid("fg"), gr = el("linearGradient", { id, x1: 0, x2: 1, y1: 0, y2: 0 }, c.defs); el("stop", { offset: 0, style: `stop-color:${col};stop-opacity:.75` }, gr); el("stop", { offset: 1, style: `stop-color:${col};stop-opacity:.28` }, gr);
          const lv = levels.length ? levels[0] : null, steps = 7;
          if (lv) for (let s = 0; s < steps; s++) { const k = (s + 1) / steps, top = fc.map((d) => [sx(+d.t), sy(d.med + (d.bands[lv][1] - d.med) * k)]), bot = fc.map((d) => [sx(+d.t), sy(d.med - (d.med - d.bands[lv][0]) * k)]);
            const b = el("path", { d: C.areaPath(top, bot, "monotone"), class: "cs-fanstep", style: `fill:url(#${id});opacity:${f2(0.22)}` }, c.under); c.reveal(b, { dir: "x", dur: 900, delay: 200 }); }
        } else levels.forEach((k, li) => {
          const top = fc.map((d) => [sx(+d.t), sy(d.bands[k][1])]), bot = fc.map((d) => [sx(+d.t), sy(d.bands[k][0])]);
          const b = el("path", { d: C.areaPath(top, bot, "monotone"), class: "cs-fan l" + k, style: `--c:${col}` }, c.under); c.reveal(b, { dir: "x", dur: 900, delay: 200 + li * 120 }); });
        const ml = el("path", { d: C.curve("monotone")(fc.map((d) => [sx(+d.t), sy(d.med)])), class: "ch-line cs-med", style: `stroke:${col}` }, c.marks); c.drawIn(ml, { delay: 500, dur: 900 });
      }
      if (H0.length) { const hl = el("path", { d: C.curve("monotone")(H0.map((d) => [sx(+d.t), sy(d.v)])), class: "ch-line", style: `stroke:${col}` }, c.marks); c.drawIn(hl, { dur: 900 }); }
      if (last && FC.length) { const xn = sx(+last.t); el("line", { x1: f2(xn), x2: f2(xn), y1: 0, y2: f2(c.h), class: "cs-now" }, c.under); c.text(xn - 6, 10, sp.now ? L(sp.now) : C.t("now", "现在"), { cls: "ch-note", anchor: "end" }); c.text(xn + 6, 10, C.t("forecast", "预测"), { cls: "ch-note" });
        C.pointMark(c.marks, xn, sy(last.v), { r: 3.8, color: col, defs: c.defs }); }
      // the band widths, said at the end of the forecast
      const end = FC[FC.length - 1];
      if (end && levels.length && sp.style !== "paths" && c.W >= 440) { const items = levels.map((k) => ({ k, y: sy(end.bands[k][1]) })).concat([{ k: "m", y: sy(end.med) }]); C.dodge(items, 14, 6, c.h - 6);
        items.forEach((it) => { const t = c.text(c.w + 8, it.ly ?? it.y, it.k === "m" ? C.t(`median ${F(end.med)}`, `中位数 ${F(end.med)}`) : C.t(`${it.k}%: ${F(end.bands[it.k][0])}–${F(end.bands[it.k][1])}`, `${it.k}%：${F(end.bands[it.k][0])}–${F(end.bands[it.k][1])}`), { cls: it.k === "m" ? "ch-lab" : "ch-note", baseline: "central" }); c.fade(t, { delay: 1100 }); }); }
      // the crosshair reads every band at the hovered time
      const P = H0.map((d) => ({ t: +d.t, v: d.v })).concat(FC.map((d) => ({ t: +d.t, med: d.med, bands: d.bands })));
      c.crosshair({ xs: P.map((p) => sx(p.t)), points: (i) => [{ y: sy(P[i].v ?? P[i].med), color: col }], tip: (i) => { const p = P[i], tt = X.type === "time" ? C.fmtDate(p.t) : X.format ? C.fmt(p.t, X.format) : C.fmt(p.t);
        return p.v != null ? C.tipHTML(tt, [[col, C.t("Observed", "观测值"), F(p.v), true]]) : C.tipHTML(tt, [[col, C.t("Forecast (median)", "预测（中位数）"), F(p.med), true], ...levels.map((k) => [null, C.t(`${k}% band`, `${k}% 区间`), `${F(p.bands[k][0])} – ${F(p.bands[k][1])}`])]); } });
      c.legend(levels.length && (sp.style || "bands") === "bands" ? levels.map((k) => ({ key: "b" + k, label: C.t(`${k}% band`, `${k}% 区间`), color: `color-mix(in oklab, ${col} ${k === 50 ? 70 : k === 80 ? 45 : 25}%, var(--paper))` })) : [], { mode: "pin" });
    },
  };
  C.register("fan", typeFan);

  /* ================================================================ hypothetical outcome plot: one plausible world per frame */
  // spec: groups [{ key, label, est, se }] (or values to bootstrap), x: axis, fps (≈2.5), play: true. Each frame draws one
  // value per group from its sampling distribution and moves the marks there; a faint trail keeps the last draws.
  // Readers count how often one group is ahead instead of reading interval overlap. The motion is the encoding, so it
  // plays gently on load; it pauses while the pointer is on the chart or a card is pinned, stops after three cycles of
  // draws (the button becomes Replay), and under reduced motion it never moves on its own (each press adds one still draw).
  const HOP_CYCLE = 14, HOP_CYCLES = 3;
  const typeHop = {
    defaults: { grid: "x", fps: 1.8 },
    draw(c) {
      const sp = c.spec, chart = c.chart, G = (sp.groups || []).map((g, i) => ({ ...g, label: L(g.label ?? g.key), i }));
      clearTimeout(chart._hopT); if (!G.length) { c.empty("No groups to show yet", "还没有可显示的分组"); return; }
      const A = sp.x || {}, ext = G.flatMap((g) => [g.est - 3 * g.se, g.est + 3 * g.se]);
      const labW = Math.min(c.W * 0.28, Math.max(...G.map((g) => C.measure(g.label, FONT)))) + 14;
      const f = c.frame({ x: { domain: A.domain || [Math.min(...ext), Math.max(...ext)], nice: A.domain ? false : undefined, label: A.label, format: A.format }, y: { hide: true, domain: [0, 1] }, left: labW, top: 34 });
      const sx = f.x, F = fmtA(A, sx), rh = Math.min(64, c.h / G.length), R = rng(sp.seed || 11), still = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm"),
        st = chart._hop || (chart._hop = { k: 0, ahead: 0, left: HOP_CYCLE * HOP_CYCLES, playing: sp.play !== false && !still() });
      const lanes = G.map((g, i) => { const y = (i + 0.5) * rh, col = seriesColor(c, g.key, i), lg = el("g", { class: "cs-hop" }, c.marks);
        c.textWrap(-10, y, g.label, labW - 14, FONT, rh, { cls: "ch-lab", anchor: "end", baseline: "central" });
        el("line", { x1: 0, x2: f2(c.w), y1: f2(y), y2: f2(y), class: "cs-lane" }, c.under);
        // the interval stays faintly in the lane, so the motion and the summary can be compared
        el("rect", { x: f2(sx(g.est - 1.96 * g.se)), y: f2(y - 2), width: f2(sx(g.est + 1.96 * g.se) - sx(g.est - 1.96 * g.se)), height: 4, rx: 2, class: "cs-hopci", style: `--c:${col}` }, c.under);
        // the whole lane takes the pointer (the moving bar is too small to catch); a pinned card pauses the draws
        const hit = el("rect", { x: 0, y: f2(y - rh / 2), width: f2(c.w), height: f2(rh), fill: "transparent", class: "cs-lanehit" }, lg);
        const trail = el("g", { class: "cs-trail" }, lg), m = el("g", { class: "cs-hopm", transform: `translate(${f2(sx(g.est))},${f2(y)})` }, lg);
        el("rect", { x: -3, y: f2(-rh * 0.3), width: 6, height: f2(rh * 0.6), rx: 3, class: "cs-hopbar", style: `--c:${col}` }, m);
        c.mark(hit, { s: g.key, label: g.label, tip: () => C.tipHTML(g.label, [[col, C.t("Estimate", "估计值"), F(g.est), true], [null, C.t("95% interval", "95% 区间"), `${F(g.est - 1.96 * g.se)} – ${F(g.est + 1.96 * g.se)}`], [null, C.t("This draw", "这一帧"), F(lanesNow[i] ?? g.est)]]) });
        return { g, y, col, m, trail, x: sx(g.est), ticks: [] }; });
      const lanesNow = G.map((g) => g.est);
      const cnt = c.text(0, -16, "", { cls: "ch-note cs-hopcount" });
      const paint = () => { const lead = G.length >= 2 ? G[0].label : ""; cnt.textContent = st.k ? C.t(`Draw ${st.k}${G.length >= 2 ? ` · ${lead} ahead of ${G[1].label} in ${Math.round((st.ahead / st.k) * 100)}% of draws so far` : ""}`, `第 ${st.k} 帧${G.length >= 2 ? ` · 到目前为止 ${lead} 在 ${Math.round((st.ahead / st.k) * 100)}% 的帧里领先 ${G[1].label}` : ""}`) : C.t("Each frame is one plausible outcome; press play", "每一帧是一种可能的结果；点播放"); };
      // the last draws are kept, so a redraw (a resize, a language switch) shows the same trail and counts on from there
      const hist = st.hist || (st.hist = []);
      const step = (animate) => { st.k++; const v = G.map((g) => g.est + g.se * R.n()); if (v.length >= 2 && v[0] > v[1]) st.ahead++;
        hist.push(v); if (hist.length > HOP_CYCLE) hist.shift(); put(v, animate); paint(); };
      const put = (v, animate) => {
        lanes.forEach((ln, i) => { lanesNow[i] = v[i]; const nx = sx(v[i]);
          const tk = el("line", { x1: f2(nx), x2: f2(nx), y1: f2(ln.y - rh * 0.22), y2: f2(ln.y + rh * 0.22), class: "cs-tick", style: `--c:${ln.col}` }, ln.trail); ln.ticks.push(tk); if (ln.ticks.length > 14) ln.ticks.shift().remove(); ln.ticks.forEach((t, j) => t.style.opacity = f2(0.08 + 0.5 * (j / ln.ticks.length)));
          // a draw that comes before the last one has landed glides on from where the mark is now
          if (animate && !C.reduced()) { const run = ln.m.getAnimations(), from = run.length ? getComputedStyle(ln.m).transform : `translate(${f2(ln.x)}px,${f2(ln.y)}px)`; run.forEach((a) => a.cancel());
            ln.m.animate([{ transform: from }, { transform: `translate(${f2(nx)}px,${f2(ln.y)}px)` }], { duration: Math.min(360, 900 / sp.fps), easing: C.EASE }); }
          ln.m.setAttribute("transform", `translate(${f2(nx)},${f2(ln.y)})`); ln.x = nx; }); };
      hist.forEach((v) => put(v, false));
      // a play / pause button inside the chart (Space or Enter on it), and the counter beside it
      const bx = c.w - 30, btn = el("g", { class: "cs-play", transform: `translate(${f2(bx)},-22)`, tabindex: 0, role: "button" }, c.over);
      el("rect", { x: 0, y: -2, width: 30, height: 24, rx: 12, class: "cs-playbg" }, btn); const ico = el("path", { class: "cs-playico" }, btn);
      const setIco = () => { const done = !st.playing && st.left <= 0 && !still(), more = still();
        ico.setAttribute("d", st.playing ? "M11,5v10M19,5v10" : done ? "M20,10a5,5 0 1 1 -1.46,-3.54M18.8,3.4v3.2h-3.2" : more ? "M10,5l6,5l-6,5ZM20,5v10" : "M12,5l8,5l-8,5Z");
        ico.classList.toggle("cs-replay", done);
        btn.setAttribute("aria-label", st.playing ? C.t("Pause", "暂停") : done ? C.t("Replay the draws", "重新播放") : more ? C.t("Next draw", "下一帧") : C.t("Play", "播放")); };
      // hovering the chart holds the current draw, so the reader can read it
      if (!chart._hopHover) { chart._hopHover = true; chart.el.addEventListener("pointerover", (e) => (chart._hopHeld = !e.target.closest(".cs-play"))); chart.el.addEventListener("pointerleave", () => (chart._hopHeld = false)); }
      const loop = () => { clearTimeout(chart._hopT); if (!st.playing || !chart.el.isConnected) return; const r = chart.el.getBoundingClientRect();
        if (r.bottom > 0 && r.top < innerHeight && !document.hidden && !chart.pinState && !chart._hopHeld) { step(true); if (--st.left <= 0) { st.playing = false; setIco(); return; } }
        chart._hopT = setTimeout(loop, 1000 / sp.fps); };
      const toggle = () => {
        if (still()) { st.playing = false; step(false); setIco(); return; }
        if (!st.playing && st.left <= 0) st.left = HOP_CYCLE * HOP_CYCLES;
        st.playing = !st.playing; setIco(); if (st.playing) loop(); else clearTimeout(chart._hopT); };
      btn.addEventListener("click", (e) => { e.stopPropagation(); chart._clickTaken = true; toggle(); }); btn.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); } });
      if (still()) { st.playing = false; if (!st.k) for (let i = 0; i < HOP_CYCLE; i++) step(false); }
      setIco(); paint();
      if (st.playing) chart._hopT = setTimeout(loop, c.animate ? 900 : 400);
      c.legend([]);
    },
  };
  C.register("hop", typeHop);

  /* ================================================================ ROC and PR curves */
  // spec: models [{ key, label, scores: [], labels: [true/false] }], kind: "roc" | "pr", operating: "youden" | threshold
  // number, style: "area" (house default: the first model's area washed) | "thresholds" (dots along each curve tinted by
  // threshold) | "plain"
  const typeRoc = {
    defaults: { grid: "both", kind: "roc", style: "area", maxAspect: 1 }, hand: "xy",
    draw(c) {
      const sp = c.spec, pr = sp.kind === "pr", M = (sp.models || []).map((m, i) => ({ ...m, label: L(m.label ?? m.key), i, r: roc(m.scores, m.labels) })).filter((m) => m.r);
      if (!M.length) { c.legend([]); c.note(C.t("Needs scores with both positive and negative items", "需要同时有正例和负例的分数")); return; }
      const side = Math.min(c.W - 70, c.H - 60); c.setMargins({ r: Math.max(12, c.W - side - 60) });
      const f = c.frame({ x: { domain: [0, 1], nice: false, label: pr ? { en: "Recall", zh: "召回率" } : { en: "False positive rate", zh: "假阳性率" }, format: { dec: 1 } }, y: { domain: [0, 1], nice: false, label: pr ? { en: "Precision", zh: "精确率" } : { en: "True positive rate (recall)", zh: "真阳性率（召回率）" }, format: { dec: 1 } }, right: Math.max(12, c.W - side - 60) });
      const sx = f.x, sy = f.y, F3 = (v) => v.toFixed(3), placeLabels = [];
      // chance: the diagonal for ROC; for PR, the share of positives (a random ranker's precision)
      if (pr) { const pv = M[0].r.prevalence, bl = el("line", { x1: 0, x2: f2(c.w), y1: f2(sy(pv)), y2: f2(sy(pv)), class: "ch-guide cs-chance" }, c.under); c.drawIn(bl, { dur: 700 }); placeLabels.push({ txt: C.t(`chance: ${(pv * 100).toFixed(0)}% positives`, `随机：正例占 ${(pv * 100).toFixed(0)}%`), x: c.w * 0.75, y: sy(pv), line: true }); }
      else { const dg = el("line", { x1: 0, y1: f2(c.h), x2: f2(c.w), y2: 0, class: "ch-guide cs-chance" }, c.under); c.drawIn(dg, { dur: 700 }); placeLabels.push({ txt: C.t("chance", "随机"), x: c.w * 0.72, y: c.h * 0.28, line: true }); }
      M.forEach((m, mi) => {
        const col = c.chart.sIndex.has(String(m.key)) ? c.color(m.key) : M.length > 1 ? C.color(mi) : seriesColor(c, null); m.col = col;
        const pts = pr ? m.r.pts.filter((p, i) => i > 0).map((p) => [sx(p.rec), sy(p.prec)]) : m.r.pts.map((p) => [sx(p.fpr), sy(p.tpr)]);
        // step path: ROC and PR are made of steps between thresholds; a smoothed curve would invent points
        const d = pts.map((p, i) => (i ? `L${f2(p[0])},${f2(pts[i - 1][1])}L${f2(p[0])},${f2(p[1])}` : `M${f2(p[0])},${f2(p[1])}`)).join("");
        if (sp.style === "area" && mi === 0) { const ar = el("path", { d: d + `L${f2(pts[pts.length - 1][0])},${f2(c.h)}L${f2(pts[0][0])},${f2(c.h)}Z`, class: "cs-auc", style: `fill:${c.gradient ? c.gradient(col, { from: 0.32, to: 0.05 }) : col}` }, c.under); c.fade(ar, { delay: 900, dur: 700, rise: 0 }); }
        const ln = el("path", { d, class: "ch-line cs-roc", style: `stroke:${col}`, "data-s": m.key }, c.marks); c.drawIn(ln, { delay: 200 + mi * 160, dur: 1100 });
        if (sp.style === "thresholds") { const step = Math.max(1, Math.floor(m.r.pts.length / 14)); m.r.pts.forEach((p, i) => { if (i % step || !isFinite(p.thr)) return; const x = pr ? sx(p.rec) : sx(p.fpr), y = pr ? sy(p.prec) : sy(p.tpr), t = clamp(p.thr, 0, 1);
          const dt = C.pointMark(c.marks, x, y, { r: 3, color: `color-mix(in oklab, ${col} ${Math.round(25 + t * 75)}%, var(--paper))`, defs: c.defs }); dt.classList.add("cs-thr"); c.mark(dt, { s: m.key, label: `${m.label} ${p.thr}`, tip: () => C.tipHTML(m.label, [[col, C.t("Threshold", "阈值"), C.fmt(p.thr, { dec: 2 }), true], [null, pr ? C.t("Recall", "召回率") : C.t("True positive rate", "真阳性率"), F3(pr ? p.rec : p.tpr)], [null, pr ? C.t("Precision", "精确率") : C.t("False positive rate", "假阳性率"), F3(pr ? p.prec : p.fpr)]]) }); c.pop(dt, { delay: 600 + i * 4 }); }); }
        // the operating point: where the model is actually run, with what it costs in words
        const op = sp.operating === "youden" || sp.operating == null ? m.r.youden : (() => { const k = atThreshold(m.scores, m.labels, sp.operating); return { thr: sp.operating, tpr: k.tp / m.r.P, fpr: k.fp / m.r.N, prec: k.tp / Math.max(1, k.tp + k.fp), rec: k.tp / m.r.P }; })();
        m.op = op;
        if (mi < 3) { const ox = pr ? sx(op.rec) : sx(op.fpr), oy = pr ? sy(op.prec) : sy(op.tpr), o = C.pointMark(c.marks, ox, oy, { r: 5, color: col, defs: c.defs, style: "ring" });
          const k = atThreshold(m.scores, m.labels, op.thr);
          c.mark(o, { s: m.key, label: `${m.label} operating point`, tip: () => C.tipHTML(C.t(`${m.label} at threshold ${C.fmt(op.thr, { dec: 2 })}`, `${m.label}，阈值 ${C.fmt(op.thr, { dec: 2 })}`), [[col, C.t("Recall", "召回率"), `${F3(op.tpr ?? op.rec)} = ${k.tp} ÷ ${k.tp + k.fn}`, true], [null, C.t("False positive rate", "假阳性率"), `${F3(k.fp / Math.max(1, k.fp + k.tn))} = ${k.fp} ÷ ${k.fp + k.tn}`], [null, C.t("Precision", "精确率"), `${F3(k.tp / Math.max(1, k.tp + k.fp))} = ${k.tp} ÷ ${k.tp + k.fp}`]]) + tl(sp.operating === "youden" || sp.operating == null ? C.t("Default point: Youden's J (the threshold farthest above chance)", "默认点：Youden J（离随机线最远的阈值）") : C.t("The threshold in use", "正在使用的阈值")) });
          c.pop(o, { delay: 1200 + mi * 120 });
          if (mi === 0) placeLabels.push({ txt: C.t(`threshold ${C.fmt(op.thr, { dec: 2 })}`, `阈值 ${C.fmt(op.thr, { dec: 2 })}`), x: ox, y: oy, near: true }); }
      });
      // labels go in free space (c.place: off every curve, the chance line and each other, a leader when moved, and a
      // leader never crosses a curve); the chance label looks into the empty side of its line first. A threshold label
      // that finds no such spot moves into the legend, beside its model's AUC.
      const res = c.place(placeLabels.map((lb) => ({ x: lb.x, y: lb.y, r: lb.near ? 6 : 0, text: lb.txt, line: lb.line, dirs: lb.line ? (pr ? ["s", "se", "n"] : ["se", "s", "e"]) : ["se", "e", "s", "sw"] })), { cls: "ch-note cs-plabel", font: "500 11px Inter", notice: false, reach: 110 });
      res.placed.forEach((p) => { if (p.line) p.node.style.fontStyle = "italic"; c.fade(p.node, { delay: 1300 }); if (p.lead) { p.lead.setAttribute("class", "cs-leader"); c.fade(p.lead, { delay: 1300, rise: 0 }); } });
      const thrInLegend = res.dropped.some((p) => !p.line);
      c.legend(M.map((m, mi) => ({ key: m.key, label: m.label, color: m.col, count: (pr ? `AP ${m.r.ap.toFixed(2)}` : `AUC ${m.r.auc.toFixed(2)} (${m.r.lo.toFixed(2)}–${m.r.hi.toFixed(2)})`) + (thrInLegend && mi === 0 ? C.t(` · ◎ threshold ${C.fmt(m.op.thr, { dec: 2 })}`, ` · ◎ 阈值 ${C.fmt(m.op.thr, { dec: 2 })}`) : ""), shape: "line" })), { mode: "pin" });
      c.chart.rocs = M.map((m) => [m.key, m.r.auc, m.r.ap]);
    },
  };
  C.register("roc", typeRoc);

  /* ================================================================ confusion matrix with every derived metric's arithmetic */
  // spec: classes [names], matrix [[count]] (rows = actual, columns = predicted), normalize: "row" (colour by the
  // share of each actual class, the default) | "all", focus: class index (the class whose arithmetic is written out;
  // default the one with the lowest F1, the story of the matrix)
  const typeConfusion = {
    defaults: { grid: "none", normalize: "row", legend: false },
    draw(c) {
      resetLight(c);
      const sp = c.spec, K = (sp.classes || []).map(L), M = sp.matrix || [], n = K.length;
      if (!n || M.length !== n) { c.note(C.t("Needs a square table of counts", "需要一张方形的计数表")); return; }
      const rs = M.map((r) => sum(r)), cs = K.map((_, j) => sum(M.map((r) => r[j]))), N = sum(rs), ok = sum(M.map((r, i) => r[i]));
      const met = K.map((k, i) => { const tp = M[i][i], P = cs[i] ? tp / cs[i] : null, R = rs[i] ? tp / rs[i] : null, F1 = P != null && R != null && P + R > 0 ? 2 * P * R / (P + R) : null; return { k, i, tp, fp: cs[i] - tp, fn: rs[i] - tp, P, R, F1 }; });
      const binary = n === 2, focus0 = sp.focus ?? met.reduce((b, m) => (m.F1 != null && (b == null || m.F1 < met[b].F1) ? m.i : b), null) ?? 0;
      const st = c.chart._cm || (c.chart._cm = { focus: focus0 }); if (st.n !== n) { st.focus = focus0; st.n = n; }
      const labW = Math.min(150, Math.max(...K.map((k) => C.measure(k, FONT)))) + 14;
      const metW = c.W >= 520 ? 230 : 0, nameW = Math.max(...K.map((k) => C.measure(k, "500 11px Inter"))), bottomTxt = 54;
      const cell0 = Math.min((c.W - labW - metW - 30) / n, (c.H - 54 - bottomTxt - 10) / n);
      // class names too long for a tilted head (110 px) move to a key: columns numbered 1…n, each row label led by its
      // number (row labels wrap to two lines), so every name shows once and in full
      const keyed = nameW + 6 > cell0 && nameW > 110, num = (i) => `${i + 1} · `;
      const tilt = !keyed && nameW + 6 > cell0, top = tilt ? 46 + Math.min(56, nameW * 0.55) : 54;
      const cell = clamp(Math.min((c.W - labW - metW - 30) / n, (c.H - top - bottomTxt - 10) / n), 14, 92), side = cell * n;
      c.setMargins({ l: labW + 8, t: top, r: 10, b: 10 });
      // the metric rows (mg) sit beside the mosaic, outside its clip
      const g = el("g", { class: "cs-cm" }, c.marks), mg = el("g", { class: "cs-cm-met" }, c.marks), F3 = (v) => (v == null ? "n/a" : v.toFixed(2));
      // one mosaic (the number matrix's look): 1 px paper seams, only the field's outer corners rounded
      const cmClip = c.uid("cmc"); el("rect", { width: f2(side), height: f2(side), rx: f2(C.cellR(cell) + 3) }, el("clipPath", { id: cmClip }, c.defs)); g.setAttribute("clip-path", `url(#${cmClip})`);
      c.text(side / 2, -top + 14, C.t("Predicted →", "预测 →"), { cls: "ch-at", anchor: "middle" });
      c.text(-labW, -top + 14, C.t("Actual ↓", "实际 ↓"), { cls: "ch-at" });
      K.forEach((k, j) => { const x = j * cell + cell / 2, t = c.text(x, -12, keyed ? String(j + 1) : C.fit(k, tilt ? 110 : cell - 4, "500 11px Inter"), { cls: "ch-note", anchor: tilt ? "start" : "middle" });
        if (tilt) t.setAttribute("transform", `rotate(-40 ${f2(x)} -12)`); if (keyed) el("title", { text: k }, t); });
      K.forEach((k, i) => c.textWrap(-10, i * cell + cell / 2, keyed ? num(i) + k : k, labW - 12, FONT, cell, { cls: "ch-lab", anchor: "end", baseline: "central" }));
      const cellsBy = [];
      M.forEach((row, i) => row.forEach((v, j) => {
        const share = sp.normalize === "all" ? v / Math.max(1, N) * n : v / Math.max(1, rs[i]), diag = i === j;
        // misses on dark paper mix in oklch: through the hue circle a thin rose over navy stays rose-violet, where an
        // oklab (or srgb) mix greys it to mauve-brown; on white paper oklab, since white has no hue to travel from
        const k = Math.pow(Math.min(1, share), 0.7), fill = v === 0 ? "var(--cs-zero)" : C.tileMix(diag ? "var(--accent-fill)" : "var(--cs-miss)", Math.round(12 + k * 76), !diag && dark() ? "oklch" : "oklab");
        const ink = v === 0 ? "" : `;fill:${C.inkOn(fill, { node: c.chart.el })}`, inkSoft = v === 0 ? "" : `;fill:${C.inkOn(fill, { node: c.chart.el, muted: true })}`;
        const r = el("rect", { x: f2(j * cell + 0.5), y: f2(i * cell + 0.5), width: f2(cell - 1), height: f2(cell - 1), class: "cs-cmcell" + (diag ? " diag" : ""), style: `fill:${fill}`, "data-i": i, "data-j": j }, g);
        cellsBy.push(r);
        // type follows the cell: the count about a quarter of the cell, the share line about a sixth, the pair centred
        const fv = clamp(Math.round(cell * 0.24), 11, 22), fs = clamp(Math.round(cell * 0.165), 10, 14), two = cell >= 52, dy = two ? (fv + fs) / 2 * 0.62 : 0;
        if (cell >= 30) { c.text(j * cell + cell / 2, i * cell + cell / 2 - dy, C.fmt(v), { cls: "ch-val cs-cmv" + (diag ? " diag" : ""), anchor: "middle", baseline: "central", style: `font-size:${fv}px${ink}` });
          if (two) c.text(j * cell + cell / 2, i * cell + cell / 2 + dy + 1, binary ? [["TP", "FN"], ["FP", "TN"]][i][j] + " · " + `${Math.round(share * 100)}%` : `${Math.round((v / Math.max(1, rs[i])) * 100)}%`, { cls: "ch-note", anchor: "middle", baseline: "central", style: `font-size:${fs}px${inkSoft}` }); }
        c.mark(r, { label: `${K[i]} → ${K[j]}: ${v}`, tip: () => C.tipHTML(C.t(`Actual ${K[i]}, predicted ${K[j]}`, `实际 ${K[i]}，预测 ${K[j]}`), [[fill, C.t("Items", "数量"), C.fmt(v), true], [null, C.t(`Share of actual ${K[i]}`, `占实际 ${K[i]}`), `${(v / Math.max(1, rs[i]) * 100).toFixed(1)}% = ${v} ÷ ${rs[i]}`], [null, C.t(`Share of predicted ${K[j]}`, `占预测 ${K[j]}`), `${(v / Math.max(1, cs[j]) * 100).toFixed(1)}% = ${v} ÷ ${cs[j]}`]]) + tl(diag ? C.t("Correct", "预测正确") : C.t(`Missed ${K[i]}, called it ${K[j]}`, `漏掉了 ${K[i]}，判成了 ${K[j]}`)) });
        // a cell lights its actual row and predicted column and writes its class's arithmetic; back to the weakest class after
        linkLight(c, r, () => { setFocus(i); g.classList.add("lit"); cellsBy.forEach((q) => q.classList.toggle("on", +q.dataset.i === i || +q.dataset.j === j)); },
          () => { g.classList.remove("lit"); cellsBy.forEach((q) => q.classList.remove("on")); setFocus(focus0); });
        if (c.animate) { r.style.transformBox = "fill-box"; r.style.transformOrigin = "center"; r.animate([{ transform: "scale(.6)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 420, delay: Math.min(800, (i + j) * (n > 6 ? 14 : 40)), easing: C.SPRING, fill: "backwards" }); }
      }));
      // per-class metrics, one row per actual class, aligned with the matrix rows: precision, recall, F1 as short bars
      if (metW) { const mx = side + 26, bw = (metW - 30) / 3, H3 = [C.t("Precision", "精确率"), C.t("Recall", "召回率"), "F1"];
        H3.forEach((h, k) => c.text(mx + k * (bw + 8), -12, h, { cls: "ch-at" }));
        met.forEach((m, i) => { const y = i * cell + cell / 2, rowG = el("g", { class: "cs-met" + (i === st.focus ? " on" : ""), "data-i": i }, mg);
          [m.P, m.R, m.F1].forEach((v, k) => { const x = mx + k * (bw + 8), bh = clamp(cell * 0.32, 4, 10);
            el("path", { d: C.barPath(x, y - bh / 2, bw, bh, { ends: "end", dir: "right" }), class: "cs-mtrack" }, rowG);
            if (v != null) { const mb = el("path", { d: C.barPath(x, y - bh / 2, Math.max(bh, bw * v), bh, { ends: "end", dir: "right" }), class: "cs-mbar", style: `--k:${k};--bt:${c.barFill("var(--accent-fill)", "right")};--bt-on:${c.barFill("var(--accent-fill)", "right", { raw: true })}` }, rowG); c.reveal(mb, { dir: "x", delay: 120 + i * 40 }); }
            if (cell >= 18) c.text(x + bw, y - bh / 2 - 4, F3(v), { cls: "ch-note cs-mv", anchor: "end", parent: rowG, style: `font-size:${clamp(Math.round(cell * 0.19), 10, 13)}px` }); });
          const hit = el("rect", { x: f2(mx - 6), y: f2(i * cell), width: f2(metW), height: f2(cell), class: "cs-hit" }, rowG);
          c.mark(hit, { label: `${m.k} F1 ${F3(m.F1)}`, tip: () => C.tipHTML(m.k, [[null, C.t("Precision", "精确率"), `${F3(m.P)} = ${m.tp} ÷ (${m.tp} + ${m.fp})`, false], [null, C.t("Recall", "召回率"), `${F3(m.R)} = ${m.tp} ÷ (${m.tp} + ${m.fn})`, false], [null, "F1", `${F3(m.F1)} = 2 × P × R ÷ (P + R)`, true]]) });
          linkLight(c, hit, () => setFocus(i), () => setFocus(focus0)); }); }
      // the arithmetic of the focused class, written out under the matrix; overall accuracy and macro F1 beside it
      const ar = el("g", { class: "cs-arith" }, c.labels), y0 = side + 24;
      const macro = mean(met.filter((m) => m.F1 != null).map((m) => m.F1));
      function setFocus(i) { st.focus = i; ar.innerHTML = ""; const m = met[i];
        const room = c.w + labW;
        c.text(-labW, y0, C.fit(C.t(`${m.k}: precision ${F3(m.P)} = ${m.tp} ÷ ${m.tp + m.fp} · recall ${F3(m.R)} = ${m.tp} ÷ ${m.tp + m.fn} · F1 ${F3(m.F1)}`, `${m.k}：精确率 ${F3(m.P)} = ${m.tp} ÷ ${m.tp + m.fp} · 召回率 ${F3(m.R)} = ${m.tp} ÷ ${m.tp + m.fn} · F1 ${F3(m.F1)}`), room, FONT_B), { cls: "ch-lab", parent: ar });
        c.text(-labW, y0 + 18, C.fit(C.t(`Accuracy ${F3(ok / N)} = ${ok} ÷ ${N} correct · macro F1 ${F3(macro)} (mean over ${n} classes)${binary ? "" : " · hover a row for its arithmetic"}`, `准确率 ${F3(ok / N)} = ${ok} ÷ ${N} 正确 · 宏平均 F1 ${F3(macro)}（${n} 类平均）${binary ? "" : " · 悬停一行看它的算式"}`), room, "500 11px Inter"), { cls: "ch-note", parent: ar });
        mg.querySelectorAll(".cs-met").forEach((q) => q.classList.toggle("on", +q.dataset.i === i)); }
      setFocus(focus0);
      if (rs.some((r) => r < 10)) c.text(-labW, y0 + 34, C.t("Some classes have under 10 items: their precision and recall can swing a lot", "有的类不到 10 个条目：它们的精确率和召回率会波动很大"), { cls: "ch-note cs-warn", parent: ar });
      c.chart.metrics = met;
    },
    csv: (chart) => { const sp = chart.spec, K = (sp.classes || []).map(L); return [["actual \\ predicted", ...K], ...(sp.matrix || []).map((r, i) => [K[i], ...r])]; },
  };
  C.register("confusion", typeConfusion);

  /* ================================================================ ablation table */
  // spec: components [names], variants [{ label, on: [bool per component], metrics: { key: { est, lo, hi } } }] (the
  // first variant is the full system), metrics [{ key, label, better: "max" | "min", format }]
  // the width it needs: row names (up to 170 px), the component dots, and per metric the longest of its header, its
  // "change vs" line and the full system's value with its interval; a narrower block scrolls sideways
  const ablParts = (sp) => {
    const V = sp.variants || [], MX = sp.metrics || [], base = V[0] || { label: "", metrics: {} }, vs = C.t(`change vs ${L(base.label)}`, `相对 ${L(base.label)} 的变化`);
    const col = Math.max(0, ...MX.map((m) => { const F = (v) => C.fmt(v, m.format || { dec: 3 }), mv = base.metrics[m.key];
      return Math.max(C.measure(L(m.label), FONT_B), C.measure(vs, FONT), mv && mv.est != null ? C.measure(`${F(mv.est)} (${F(mv.lo)}–${F(mv.hi)})`, FONT_B) : 60) + 34; }));
    const lab = V.length ? Math.max(...V.map((v) => C.measure(L(v.label), FONT_B))) + 14 : 0, rest = 6 + clamp((sp.components || []).length * 26, 52, 260) + 16 + col * MX.length + 12;
    return { lab, rest };
  };
  const ablationNeed = (sp) => { if (!(sp.variants || []).length || !(sp.metrics || []).length) return 200; const p = ablParts(sp); return Math.ceil(Math.min(p.lab, 170) + p.rest); };
  const typeAblation = {
    defaults: { grid: "none", legend: false, minW: ablationNeed },
    draw(c) {
      const sp = c.spec, K = (sp.components || []).map(L), V = sp.variants || [], MX = sp.metrics || [];
      if (!V.length || !MX.length) { c.note(C.t("Needs variants and metrics", "需要变体和指标")); return; }
      const P = ablParts(sp), base = V[0], labW = Math.min(P.lab, Math.max(120, c.W - P.rest)), dotW = clamp(K.length * 26, 52, 260), headH = Math.min(100, 18 + Math.max(...K.map((k) => C.measure(k, "500 11px Inter"))) * 0.72);
      c.setMargins({ l: labW + 6, t: headH + 10, r: 12, b: 28 });
      const colW = (c.w - dotW - 16) / MX.length, rh = rowLayout(c, V.length, 24), g = el("g", { class: "cs-abl" }, c.marks);
      // components: names at an angle over their dot columns (short lists stay level)
      K.forEach((k, j) => { const x = (j + 0.5) * (dotW / K.length), t = c.text(x, -8, C.fit(k, 120, "500 11px Inter"), { cls: "ch-note", anchor: "start" }); t.setAttribute("transform", `rotate(-48 ${f2(x)} -8)`); });
      MX.forEach((m, mi) => {
        const x0 = dotW + 16 + mi * colW, w = colW - 22, Fm = (v) => C.fmt(v, m.format || { dec: 3 }), Fd = (v) => C.fmt(v, { ...(m.format || { dec: 3 }), sign: true });
        const deltas = V.slice(1).map((v) => { const a = v.metrics[m.key], b0 = base.metrics[m.key]; return a && b0 && a.est != null ? { est: a.est - b0.est, lo: a.lo - b0.est, hi: a.hi - b0.est } : null; });
        const ext = Math.max(1e-9, ...deltas.filter(Boolean).flatMap((d) => [Math.abs(d.lo), Math.abs(d.hi)])), sx = C.scale.linear({ domain: [-ext, ext], range: [x0, x0 + w], nice: false, pad: 0.08 });
        c.text(x0 + w / 2, -26, L(m.label), { cls: "ch-at", anchor: "middle" }); c.text(x0 + w / 2, -10, C.t(`change vs ${L(base.label)}`, `相对 ${L(base.label)} 的变化`), { cls: "ch-note", anchor: "middle" });
        el("line", { x1: f2(sx(0)), x2: f2(sx(0)), y1: f2(rh * 0.9), y2: f2(c.h), class: "cs-ref zero" }, c.under);
        V.forEach((v, i) => { const y = (i + 0.5) * rh, mv = v.metrics[m.key];
          if (i === 0) { c.text(sx(0), y, mv && mv.est != null ? `${Fm(mv.est)} (${Fm(mv.lo)}–${Fm(mv.hi)})` : C.t("not run", "未运行"), { cls: "ch-val", anchor: "middle", baseline: "central" }); return; }
          const d = deltas[i - 1]; if (!d) { c.text(sx(0), y, C.t("not run", "未运行"), { cls: "ch-note cs-na", anchor: "middle", baseline: "central" }); return; }
          const sign = m.better === "min" ? -1 : 1, real = d.lo > 0 || d.hi < 0, col = real ? (d.est * sign < 0 ? "var(--fill-neg-hi)" : "var(--fill-pos-hi)") : "var(--accent-fill)";
          const iv = interval(c, g, { x: sx, lo: d.lo, hi: d.hi, est: d.est, y, color: col, style: sp.style || "gradient", th: 6 }), dot = estDot(c, g, sx(d.est), y, col, { r: 3.6, style: sp.style });
          const right = sx(d.hi) < x0 + w - 44; c.text(right ? sx(Math.max(d.hi, 0)) + 8 : sx(Math.min(d.lo, 0)) - 8, y, Fd(d.est), { cls: "ch-val" + (real ? "" : " cs-tie"), anchor: right ? "start" : "end", baseline: "central" });
          const hit = el("rect", { x: f2(x0), y: f2(i * rh), width: f2(w), height: f2(rh), class: "cs-hit" }, g), wd = words(d, { fmt: Fd, a: L(v.label), b: L(base.label) });
          c.mark(hit, { label: `${L(v.label)} ${L(m.label)} ${Fd(d.est)}`, tip: () => C.tipHTML(`${L(v.label)} · ${L(m.label)}`, [[col, C.t("Change", "变化"), Fd(d.est), true], [null, C.t("Interval of the change", "变化的区间"), `${Fd(d.lo)} – ${Fd(d.hi)}`], [null, C.t("Value", "数值"), `${Fm(mv.est)} (${Fm(mv.lo)}–${Fm(mv.hi)})`]]) + tl(real ? (d.est * sign < 0 ? C.t(`Removing this hurts ${L(m.label)}: the drop is real`, `去掉它会让${L(m.label)}变差：下降是真实的`) : C.t(`Better without it: the gain is real`, `去掉反而更好：提升是真实的`)) : C.t("Can't tell: this component may not matter for this metric", "分不出：这个组件可能对这个指标没有影响")) });
          if (dot) c.pop(dot, { delay: 200 + i * 60 }); growFrom(c, iv, sx(d.est), 260 + i * 60); });
      });
      // rows: name, the on/off dots for each component
      V.forEach((v, i) => { const y = (i + 0.5) * rh;
        if (i % 2 === 0) el("rect", { x: -labW, y: f2(i * rh), width: f2(c.w + labW), height: f2(rh), rx: 6, class: "cs-band" }, c.under);
        c.text(-10, y, C.fit(L(v.label), labW - 12, i === 0 ? FONT_B : FONT), { cls: "ch-lab", anchor: "end", baseline: "central" });
        K.forEach((k, j) => { const x = (j + 0.5) * (dotW / K.length), on = v.on ? v.on[j] : true; if (on) C.pointMark(g, x, y, { r: 4, color: "var(--accent-fill)", defs: c.defs, ratio: i % 2 === 0 ? "D" : undefined }); else el("circle", { cx: f2(x), cy: f2(y), r: 4, class: "cs-onoff" }, g); }); });
      c.text(0, c.h + 20, C.t("● on  ○ off · green or rose only where the interval of the change leaves zero", "● 开 ○ 关 · 只有变化区间不含 0 时才用绿色或玫瑰色"), { cls: "ch-note" });
    },
  };
  C.register("ablation", typeAblation);

  /* ================================================================ sample size: is n big enough to see the difference you care about? */
  // spec: p (typical pass rate), delta (smallest difference that matters), n (items per model now), alpha, power, paired
  const typePower = {
    defaults: { grid: "both" },
    draw(c) {
      const sp = c.spec, p = sp.p ?? 0.6, o = { alpha: sp.alpha ?? 0.05, power: sp.power ?? 0.8, paired: !!sp.paired }, need = nFor(p, sp.delta, o), now = sp.n, mde = mdeFor(p, now, o);
      const n0 = Math.max(10, Math.min(now, need) / 4), n1 = Math.max(now, need) * 4, ns = Array.from({ length: 80 }, (_, i) => n0 * Math.pow(n1 / n0, i / 79));
      const f = c.frame({ x: { type: "log", domain: [n0, n1], nice: false, label: { en: "Items per model", zh: "每个模型的条目数" } }, y: { domain: [0, mdeFor(p, n0, o) * 1.05], nice: false, label: { en: "Smallest difference you can detect", zh: "能看出的最小差别" }, format: { dec: 2 } } });
      const sx = f.x, sy = f.y, enough = now >= need, col = "var(--accent-fill)";
      const ok = el("rect", { x: f2(sx(need)), y: 0, width: f2(Math.max(0, c.w - sx(need))), height: f2(c.h), class: "cs-okzone" }, c.under);
      c.text(Math.min(c.w - 6, sx(need) + 8), 14, C.t(`enough from ${C.fmt(need)}`, `${C.fmt(need)} 起就够`), { cls: "ch-note cs-oknote" });
      const cv = el("path", { d: C.curve("monotone")(ns.map((n) => [sx(n), sy(mdeFor(p, n, o))])), class: "ch-line", style: `stroke:${col}` }, c.marks); c.drawIn(cv, { dur: 1000 });
      const dl = el("line", { x1: 0, x2: f2(c.w), y1: f2(sy(sp.delta)), y2: f2(sy(sp.delta)), class: "cs-ref" }, c.under);
      c.text(4, sy(sp.delta) - 6, C.t(`the difference you care about: ${C.fmt(sp.delta, { dec: 2 })}`, `你关心的差别：${C.fmt(sp.delta, { dec: 2 })}`), { cls: "ch-note" });
      const pt = C.pointMark(c.marks, sx(now), sy(mde), { r: 5.4, color: enough ? "var(--fill-pos-hi)" : "var(--v-revise)", defs: c.defs });
      c.pop(pt, { delay: 900 });
      const say = enough ? C.t(`n = ${C.fmt(now)}: can detect ${C.fmt(mde, { dec: 3 })} or more — enough`, `n = ${C.fmt(now)}：能看出 ${C.fmt(mde, { dec: 3 })} 及以上的差别——够了`) : C.t(`n = ${C.fmt(now)}: only differences of ${C.fmt(mde, { dec: 3 })} or more show · need ${C.fmt(need)} (${(need / now).toFixed(1)}×) for ${C.fmt(sp.delta, { dec: 2 })}`, `n = ${C.fmt(now)}：只能看出 ${C.fmt(mde, { dec: 3 })} 以上的差别 · 要看出 ${C.fmt(sp.delta, { dec: 2 })} 需要 ${C.fmt(need)}（${(need / now).toFixed(1)} 倍）`);
      // the label in two short lines beside the point: what n can see now, and what the difference you care about needs
      const l1 = enough ? C.t(`n = ${C.fmt(now)}: detects ${C.fmt(mde, { dec: 3 })} or more`, `n = ${C.fmt(now)}：能看出 ${C.fmt(mde, { dec: 3 })} 及以上`) : C.t(`n = ${C.fmt(now)}: only ${C.fmt(mde, { dec: 3 })} or more shows`, `n = ${C.fmt(now)}：只能看出 ${C.fmt(mde, { dec: 3 })} 以上`);
      const l2 = enough ? C.t(`enough for ${C.fmt(sp.delta, { dec: 2 })}`, `看出 ${C.fmt(sp.delta, { dec: 2 })} 足够了`) : C.t(`${C.fmt(sp.delta, { dec: 2 })} needs ${C.fmt(need)} (${(need / now).toFixed(1)}×)`, `看出 ${C.fmt(sp.delta, { dec: 2 })} 需要 ${C.fmt(need)}（${(need / now).toFixed(1)} 倍）`);
      const right = sx(now) < c.w * 0.5, lx = sx(now) + (right ? 12 : -12), ly = clamp(sy(mde) - 14, 12, c.h - 30);
      c.text(lx, ly, l1, { cls: "ch-lab cs-pw " + (enough ? "ok" : "low"), anchor: right ? "start" : "end" }); c.text(lx, ly + 15, l2, { cls: "ch-note", anchor: right ? "start" : "end" });
      c.mark(pt, { label: say, tip: () => C.tipHTML(C.t("Sample size", "样本量"), [[null, C.t("Items per model now", "现在每个模型的条目数"), C.fmt(now), true], [null, C.t("Detectable difference", "能看出的差别"), C.fmt(mde, { dec: 3 })], [null, C.t("Needed for your difference", "要看出你关心的差别需要"), C.fmt(need)], [null, C.t("Assumed pass rate", "假定通过率"), C.fmt(p, { percent: true, dec: 2 })]]) + tl(C.t(`Two-sided α = ${o.alpha}, power ${Math.round(o.power * 100)}%${o.paired ? ", paired items (same tasks for both models)" : ", independent samples"}: n = (z₁₋α/₂ + z_power)² × ${o.paired ? 1 : 2}p(1−p) ÷ Δ²`, `双侧 α = ${o.alpha}，检验力 ${Math.round(o.power * 100)}%${o.paired ? "，成对（两个模型做同样的任务）" : "，独立样本"}：n = (z₁₋α/₂ + z_power)² × ${o.paired ? 1 : 2}p(1−p) ÷ Δ²`)) });
      c.chart.power = { need, mde, enough }; c.legend([]);
    },
  };
  C.register("power", typePower);

  /* ================================================================ results table with uncertainty built in */
  // spec: rows [{ key, label }], cols [{ key, label, better }], cell: (rowKey, colKey) => { est, lo, hi, n } | null,
  // overall: "mean" (a mean column with rank intervals), format, minN
  // the width the whole table needs: the rank strip, the longest row name, and every column as wide as the longer line of
  // its header (headers take two lines); a narrower block scrolls sideways rather than cutting names
  const resHead = (s) => Math.max(...C.lines2(s, FONT_B).map((p) => C.measure(p, FONT_B)));
  const resultsNeed = (sp) => {
    const Rw = sp.rows || [], cols = (sp.cols || []).map((k) => L(k.label)).concat([C.t("Mean", "平均")]);
    if (!Rw.length || cols.length < 2) return 200;
    const labW = Math.max(...Rw.map((r) => C.measure(L(r.label), FONT_B))) + 16, rankW = Math.max(74, Math.min(130, Rw.length * 9 + 30));
    return Math.ceil(rankW + labW + Math.max(56, ...cols.map((s) => resHead(s) + 16)) * cols.length + 30);
  };
  const typeResults = {
    defaults: { grid: "none", legend: false, minN: 30, minW: resultsNeed },
    draw(c) {
      const sp = c.spec, Rw = sp.rows || [], Cl = sp.cols || [], F = (v) => C.fmt(v, sp.format || { dec: 2 }), Fh = (v) => C.fmt(v, { ...(sp.format || { dec: 2 }), dec: ((sp.format || {}).dec ?? 2) });
      if (!Rw.length || !Cl.length) { c.empty("No results to show yet", "还没有可显示的结果"); return; }
      const cellOf = (r, k) => sp.cell(r.key, k.key) || null;
      // a cell without both ends of its interval (data with no lo / hi, shown anyway) keeps its estimate and claims no ± or tie
      const ci = (x) => Number.isFinite(x.lo) && Number.isFinite(x.hi);
      // the overall column: the mean over the columns a row has; its se from the cells' (independent benchmarks)
      const all = Rw.map((r) => { const cs = Cl.map((k) => cellOf(r, k)).filter((x) => x && x.est != null); if (cs.length < Cl.length) return { r, est: null, missing: Cl.length - cs.length };
        const est = mean(cs.map((x) => x.est)); if (!cs.every(ci)) return { r, est };
        const se = Math.sqrt(sum(cs.map((x) => (((x.hi - x.lo) / 3.92) ** 2)))) / cs.length; return { r, est, se, lo: est - 1.96 * se, hi: est + 1.96 * se }; });
      const order = all.slice().sort((a, b) => (b.est ?? -Infinity) - (a.est ?? -Infinity)), ri = order.some((o) => o.est != null && o.se == null) ? order.map(() => null) : rankIntervals(order.map((o) => o));
      const labW = Math.min(c.W * 0.24, Math.max(...Rw.map((r) => C.measure(L(r.label), FONT_B)))) + 16, rankW = Math.max(74, Math.min(130, Rw.length * 9 + 30));
      const colW = Math.max(56, (c.W - labW - rankW - 30) / (Cl.length + 1)), totalW = labW + rankW + colW * (Cl.length + 1) + 20, roomy = colW >= 96;
      c.setMargins({ l: 8, t: 44, r: 8, b: 26 }); const rh = rowLayout(c, order.length, 38), g = el("g", { class: "cs-res" }, c.marks);
      const xRank = 0, xLab = rankW, xCol = (j) => rankW + labW + j * colW;
      c.text(xRank, -14, C.t("Rank (95%)", "名次（95%）"), { cls: "ch-at" }); c.text(xLab, -14, C.t("Model", "模型"), { cls: "ch-at" });
      const cols = Cl.concat([{ key: "__all", label: { en: "Mean", zh: "平均" }, all: true }]);
      // a shared scale per column, so the little intervals inside the cells can be compared down a column
      const scales = cols.map((k, j) => { const cs = k.all ? order.filter((o) => o.est != null) : Rw.map((r) => cellOf(r, k)).filter((x) => x && x.est != null); const lo = Math.min(...cs.map((x) => (ci(x) ? x.lo : x.est))), hi = Math.max(...cs.map((x) => (ci(x) ? x.hi : x.est))); return C.scale.linear({ domain: [lo, hi], range: [xCol(j) + 8, xCol(j) + colW - 14], nice: false, pad: 0.05 }); });
      cols.forEach((k, j) => c.textWrap(xCol(j) + 8, -14, L(k.label), colW - 12, FONT_B, 26, { cls: "ch-at" + (k.all ? " cs-allh" : "") }));
      // best per column: the top estimate and every row whose 95% interval for the gap to it includes 0.
      // Overlapping intervals alone are not a tie; the gap's interval treats the two estimates as independent,
      // which is wider than a paired test, so it never claims a separation the data cannot show.
      const gapOf = cols.map(() => new Map());
      const bestOf = cols.map((k, j) => { const cs = (k.all ? order.map((o) => [o.r.key, o]) : Rw.map((r) => [r.key, cellOf(r, k)])).filter(([, x]) => x && x.est != null); if (!cs.length) return new Set(); const top = cs.reduce((b, x) => ((k.better === "min" ? x[1].est < b[1].est : x[1].est > b[1].est) ? x : b));
        const se = (x) => (x.hi - x.lo) / (2 * 1.96), t = top[1];
        cs.forEach(([key, x]) => { if (key === top[0] || !ci(x) || !ci(t)) return; const d = x.est - t.est, h = 1.96 * Math.hypot(se(x), se(t)); gapOf[j].set(key, { d, lo: d - h, hi: d + h }); });
        return new Set(cs.filter(([key]) => { const g = gapOf[j].get(key); return key === top[0] || (g && g.lo <= 0 && g.hi >= 0); }).map(([key]) => key)); });
      order.forEach((o, i) => {
        const y = i * rh, cy = y + rh / 2, row = el("g", { class: "cs-rrow" }, g), r = o.r;
        if (i % 2 === 0) el("rect", { x: -4, y: f2(y), width: f2(Math.min(c.w, totalW) + 8), height: f2(rh), rx: 8, class: "cs-band" }, row);
        // rank interval: N little stops, the plausible ranks joined into one soft bar
        const N = order.length, rk = ri[i], stop = (q) => xRank + 6 + ((q - 1) / Math.max(1, N - 1)) * (rankW - 26);
        if (rk) { for (let q = 1; q <= N; q++) el("circle", { cx: f2(stop(q)), cy: f2(cy + 7), r: 1.4, class: "cs-rkstop" }, row);
          el("rect", { x: f2(stop(rk[0]) - 3.5), y: f2(cy + 3.5), width: f2(stop(rk[1]) - stop(rk[0]) + 7), height: 7, rx: 3.5, class: "cs-rkbar" }, row);
          c.text(xRank + 6, cy - 6, rk[0] === rk[1] ? String(rk[0]) : `${rk[0]}–${rk[1]}`, { cls: "ch-lab cs-rk", baseline: "central", parent: row }); }
        else c.text(xRank + 6, cy, "—", { cls: "ch-note", baseline: "central", parent: row });
        c.text(xLab, cy, C.fit(L(r.label), labW - 10, FONT_B), { cls: "ch-lab", baseline: "central", parent: row });
        cols.forEach((k, j) => { const x = k.all ? (o.est != null ? o : null) : cellOf(r, k), sc = scales[j];
          if (!x || x.est == null) { c.text(xCol(j) + 8, cy, k.all && o.missing ? C.t(`${o.missing} not run`, `${o.missing} 项未运行`) : C.t("not run", "未运行"), { cls: "ch-note cs-na", baseline: "central", parent: row }); return; }
          const small = !k.all && x.n != null && x.n < sp.minN, best = bestOf[j].has(r.key), half = ci(x) ? (x.hi - x.lo) / 2 : null;
          const cellBg = el("rect", { x: f2(xCol(j) + 2), y: f2(y + 3), width: f2(colW - 8), height: f2(rh - 6), rx: 7, class: "cs-rcell" + (best ? " best" : ""), style: `--k:${f2(clamp((x.est - sc.domain[0]) / (sc.domain[1] - sc.domain[0] || 1), 0, 1))}` }, row);
          const t = c.text(xCol(j) + 8, cy - 6, F(x.est), { cls: "ch-val cs-rv" + (best ? " best" : ""), baseline: "central", parent: row });
          // the cell's own paint (.cs-rcell in charts-stats.css): the value and its notes take the ink that reads on it
          const k01 = clamp((x.est - sc.domain[0]) / (sc.domain[1] - sc.domain[0] || 1), 0, 1), ground = `color-mix(in oklab, var(--accent-fill) ${f2(best ? 14 + k01 * 24 : 4 + k01 * 22)}%, var(--paper))`;
          t.style.fill = C.inkOn(ground);
          if (roomy && half != null) c.text(xCol(j) + 10 + C.measure(F(x.est), FONT_B), cy - 6, `± ${Fh(half)}`, { cls: "ch-note", baseline: "central", parent: row }).style.fill = C.inkOn(ground, { muted: true });
          if (small && roomy) c.text(xCol(j) + colW - 12, cy - 6, `n ${x.n}`, { cls: "ch-note cs-warn", anchor: "end", baseline: "central", parent: row });
          if (half != null) el("line", { x1: f2(sc(x.lo)), x2: f2(sc(x.hi)), y1: f2(cy + 8), y2: f2(cy + 8), class: "cs-rci" }, row); C.pointMark(row, sc(x.est), cy + 8, { r: 2.4, color: "var(--accent-fill)", defs: c.defs, ratio: best ? "D" : undefined }).classList.add("cs-rdot");
          c.mark(cellBg, { label: `${L(r.label)} ${L(k.label)} ${F(x.est)}`, tip: () => C.tipHTML(`${L(r.label)} · ${L(k.label)}`, [[null, C.t("Estimate", "估计值"), F(x.est), true], ...(half != null ? [[null, C.t("95% interval", "95% 区间"), `${F(x.lo)} – ${F(x.hi)}`]] : []), ...(gapOf[j].has(r.key) ? [[null, C.t("Gap to best (95%)", "与最好的差（95%）"), `${F(gapOf[j].get(r.key).d)} (${F(gapOf[j].get(r.key).lo)} – ${F(gapOf[j].get(r.key).hi)})`]] : []), ...(x.n != null ? [[null, "n", C.fmt(x.n)]] : []), ...(k.all ? [[null, C.t("Plausible ranks", "可能的名次"), rk ? (rk[0] === rk[1] ? String(rk[0]) : `${rk[0]}–${rk[1]}`) : "—"]] : [])]) + tl(k.all ? C.t("Mean over the benchmarks; its interval combines theirs. Ranks: 1,000 draws from every model's interval", "各基准测试的平均；区间由各项合成。名次：从每个模型的区间抽 1,000 次") : best ? C.t("Best in this column, or tied with the best (the intervals overlap)", "这一列最好，或与最好的分不出高低（区间重叠）") : small ? C.t(`Only ${x.n} items: read with care`, `只有 ${x.n} 个条目：谨慎解读`) : "") });
        });
        if (c.animate) c.fade(row, { delay: 60 + i * 50, rise: 4 });
      });
      c.text(0, c.h + 18, C.t(`Bold: the best, and rows whose 95% interval for the gap to it includes 0 · rank intervals from 1,000 draws · "n" marks cells under ${sp.minN} items`, `粗体：最好的，以及与它之差的 95% 区间包含 0 的行 · 名次区间来自 1,000 次抽样 · 标 "n" 的格子不到 ${sp.minN} 个条目`), { cls: "ch-note" });
    },
    csv: (chart) => { const sp = chart.spec; return [["model", ...sp.cols.map((k) => L(k.label) + " est"), ...sp.cols.map((k) => L(k.label) + " lo"), ...sp.cols.map((k) => L(k.label) + " hi")], ...sp.rows.map((r) => { const cs = sp.cols.map((k) => sp.cell(r.key, k.key) || {}); return [L(r.label), ...cs.map((x) => x.est ?? ""), ...cs.map((x) => x.lo ?? ""), ...cs.map((x) => x.hi ?? "")]; })]; },
  };
  C.register("results", typeResults);

  /* ================================================================ data shapes (notes/dataviews-shapes.md) */
  // Estimates are byCategory / seriesByCategory rows with three extra roles: lo, hi (the interval) and n; classifier
  // scores are values with a label role (true / false). Requested from dataviews in notes/stats-requests.md.
  const A = C.adapters || (C.adapters = {}), T = (en, zh) => ({ en, zh }), ok = (en, zh) => ({ ok: true, why: T(en, zh) }), no = (en, zh) => ({ ok: false, why: T(en, zh) });
  const rl = (env, r) => (env.roles || {})[r];
  const ests = (env) => (env.rows || []).map((d) => ({ label: d[rl(env, "category") || rl(env, "item") || rl(env, "label")], est: d[rl(env, "value")], lo: d[rl(env, "lo")], hi: d[rl(env, "hi")], n: rl(env, "n") ? d[rl(env, "n")] : undefined, group: rl(env, "series") ? d[rl(env, "series")] : undefined }));
  const meas = (env) => { const m = env.measure || {}; return { label: m.label ? T(m.label, m.zh || m.label) : undefined, format: m.format, domain: m.domain }; };
  A.interval = { shapes: ["byCategory", "ranked", "seriesByCategory"], fromShape: (env) => ({ type: "interval", title: env.title, data: ests(env), x: meas(env), by: rl(env, "series") ? "group" : undefined }),
    fits: (s) => (!s.roles || !s.roles.lo ? no("Needs an interval (lo and hi) for every estimate; without one, use bars.", "每个估计值都需要区间（lo 和 hi）；没有区间时用条形图。") : (s.nC || s.nI || 0) > 60 ? no("Over 60 estimates: show the top 30 and a table.", "超过 60 个估计值：只显示前 30 个，其余放表格。") : ok("Each estimate with its interval, sorted.", "每个估计值连同它的区间，排好序。")) };
  A.difference = { shapes: ["byCategory", "paired"], fromShape: (env) => ({ type: "difference", title: env.title, data: ests(env), x: meas(env) }),
    fits: (s) => (!s.roles || !s.roles.lo ? no("Needs the interval of each difference.", "需要每个差值的区间。") : ok("Each difference against zero, in plain words.", "每个差值对照 0，用大白话说。")) };
  A.results = { shapes: ["seriesByCategory"], fromShape: (env) => { const R = env.rows || [], s = rl(env, "series"), k = rl(env, "category"), v = rl(env, "value"), lo = rl(env, "lo"), hi = rl(env, "hi"), nn = rl(env, "n");
      const rows = [...new Set(R.map((d) => d[s]))].map((x) => ({ key: x, label: x })), cols = [...new Set(R.map((d) => d[k]))].map((x) => ({ key: x, label: x }));
      return { type: "results", title: env.title, rows, cols, cell: (a, b) => { const d = R.find((q) => q[s] === a && q[k] === b); return d ? { est: d[v], lo: d[lo], hi: d[hi], n: nn ? d[nn] : undefined } : null; } }; },
    fits: (s) => (!s.roles || !s.roles.lo ? no("Needs intervals; without them, a plain heat table.", "需要区间；没有区间时用普通的热力表。") : (s.nS || 0) > 30 ? no("Over 30 rows: show the top ones.", "超过 30 行：只显示前几行。") : ok("Scores with ± and rank intervals, ties marked.", "分数带 ± 和名次区间，并列会标出。")) };
  A.confusion = { shapes: ["pairwise", "contingency"], fromShape: (env) => { const R = env.rows || [], r = rl(env, "row"), cc = rl(env, "col"), v = rl(env, "value"), K = [...new Set(R.map((d) => d[r]).concat(R.map((d) => d[cc])))];
      return { type: "confusion", title: env.title, classes: K, matrix: K.map((a) => K.map((b) => +((R.find((d) => d[r] === a && d[cc] === b) || {})[v] || 0))) }; },
    fits: (s) => (s.nR !== s.nC && s.nR != null ? no("A confusion matrix needs the same classes on both sides.", "混淆矩阵两边需要同样的类别。") : (s.nR || 0) > 20 ? no("Over 20 classes: show the most confused pairs as a list.", "超过 20 类：改用最易混淆的类别对列表。") : ok("Counts with precision, recall and F1 per class, the arithmetic shown.", "计数加每类的精确率、召回率和 F1，并写出算式。")) };
  A.roc = { shapes: ["values"], fromShape: (env) => { const R = env.rows || [], v = rl(env, "value"), lb = rl(env, "label"), s = rl(env, "series"), K = s ? [...new Set(R.map((d) => d[s]))] : ["_"];
      return { type: "roc", title: env.title, models: K.map((k) => { const rs = s ? R.filter((d) => d[s] === k) : R; return { key: k, label: k === "_" ? "" : k, scores: rs.map((d) => +d[v]), labels: rs.map((d) => !!d[lb]) }; }) }; },
    fits: (s) => (!s.roles || !s.roles.label ? no("Needs the true label of every scored item.", "每个打分的条目都需要真实标签。") : ok("How well scores separate the two classes, at every threshold.", "在每个阈值下，分数能多好地分开两类。")) };
  A.bootstrap = { shapes: ["values"], fromShape: (env) => ({ type: "bootstrap", title: env.title, values: (env.rows || []).map((d) => d[rl(env, "value")]), x: meas(env) }),
    fits: (s) => ((s.nI || s.n || 0) < 10 ? no("Under 10 values: the bootstrap is too lumpy to trust.", "少于 10 个值：bootstrap 太不平滑，不可靠。") : ok("The spread of the mean over resamples, with its interval.", "均值在重抽样中的分布和区间。")) };
  A.effect = { shapes: ["byCategory"], fromShape: (env) => ({ type: "effect", title: env.title, data: ests(env), bands: (env.measure || {}).bands || "d" }),
    fits: (s) => (!s.roles || !s.roles.lo ? no("Needs the interval of each effect.", "需要每个效应的区间。") : ok("Effect sizes against the usual interpretation bands.", "效应量对照常用的解读区间。")) };
})();
