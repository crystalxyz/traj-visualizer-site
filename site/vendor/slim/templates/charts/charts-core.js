/* Slim charts core: vanilla JS + SVG, no dependencies, works offline.

   Charts.mount(el, spec) -> { update(data), destroy(), exportSVG(), exportPNG(), exportCSV(), redraw(), chart }
   Charts.register(type, { draw(c), csv?(chart) })   chart types live in charts-basic.js, charts-dist.js, charts-rel.js

   The core owns everything a chart type should not re-invent: following its block, scales and ticks, quiet axes,
   colours from tokens, the tooltip card, the legend (counts, hover lights, click pins), the crosshair, one shared
   selection, keyboard focus on marks, draw-in / reveal / pop motion, downloads, theme and language changes.
   See README.md ("API") for the full surface. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const EASE = "cubic-bezier(.22,.8,.24,1)", SPRING = "cubic-bezier(.34,1.56,.64,1)";
  const Charts = {};
  const TYPES = {};
  let uid = 0;

  /* ---------------------------------------------------------------- small helpers */
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  Charts.esc = esc; Charts.clamp = clamp; Charts.EASE = EASE; Charts.SPRING = SPRING;
  Charts.reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") || document.documentElement.classList.contains("swap");

  // language: follows <html lang>; labels may be "text", [en, zh] or { en, zh }
  // slim-text:begin (one text helper for every template; scripts/sync_text.py copies this block from controls.js)
  // A text field takes "text", [en, zh] or { en, zh } ({ label, zh } and a function returning one work too); a missing
  // half falls back to the other language. SlimText.L(v, t) gives the reader's text: t is the page's (en, zh) => text
  // (Page.t, o.t; plain text goes through t(text) too), else <html lang> decides. SlimText.Lz(v, zh, t) is the same for
  // a field with a sibling zh ({ label, zh }); SlimText.pair(v) is [en, zh] or null; SlimText.for("Name") is L that
  // warns once in the console when a field holds data but no text ({ name: "x" }, [{ en }]) instead of drawing a blank.
  const SlimText = window.SlimText || (window.SlimText = (() => {
    const one = (x) => (typeof x === "string" ? x : typeof x === "number" ? String(x) : ""), seen = new Set();
    const pair = (v, who) => {
      if (typeof v === "function") v = v();
      if (v == null || v === "" || v === false) return null;
      if (typeof v !== "object" || v instanceof Date) return [String(v), null];
      const arr = Array.isArray(v), en = one(arr ? v[0] : v.en ?? v.label), zh = one(arr ? v[1] : v.zh);
      if (en || zh) return [en || zh, zh || en];
      let s = ""; try { s = (JSON.stringify(v) || "").slice(0, 80); } catch (e) { s = String(v); }
      const blank = arr ? v.every((x) => x == null || x === "") : "en" in v || "zh" in v || "label" in v;   // [ "", "" ], { en: "" }: empty on purpose
      if (who && !blank && (arr ? v.length : Object.keys(v).length) && !seen.has(who + s)) { seen.add(who + s);
        console.warn(`${who}: a text field holds ${s} but no text; text fields take "text", [en, zh] or { en, zh }.`); }
      return null;
    };
    const L = (v, t, who) => {
      const p = pair(v, who); if (!p) return "";
      const s = t ? (p[1] == null ? t(p[0]) : t(p[0], p[1])) : p[1] != null && /^zh/i.test(document.documentElement.lang || "") ? p[1] : p[0];
      return s == null || s === "" ? p[0] : String(s);
    };
    return { L, pair: (v) => { const p = pair(v); return p && [p[0], p[1] ?? p[0]]; },
      Lz: (v, zh, t, who) => L(zh == null || typeof v !== "string" ? v : [v, String(zh)], t, who), for: (who, t0) => (v, t) => L(v, t || t0, who) };
  })());
  // slim-text:end
  Charts.lang = () => (/^zh/i.test(document.documentElement.lang || "") ? "zh" : "en");
  Charts.t = (en, zh) => (Charts.lang() === "zh" && zh ? zh : en);
  // data values stay plain strings (they are keys); Charts.zh({ "Web apps": "网页应用" }) gives them a Chinese label,
  // and a numbered value ("Batch 12", "Batch C") takes its prefix's label
  Charts.ZH = new Map();
  Charts.zh = (o) => { Object.entries(o).forEach(([en, zh]) => Charts.ZH.set(en, zh)); return Charts; };
  const zhOf = (s) => { if (Charts.ZH.has(s)) return Charts.ZH.get(s); const m = /^(.+?) (\d+|[A-Z])$/.exec(s); return m && Charts.ZH.has(m[1]) ? `${Charts.ZH.get(m[1])} ${m[2]}` : s; };
  const textOf = SlimText.for("Charts");
  Charts.label = (v) => (v == null ? "" : typeof v === "object" && !(v instanceof Date) ? textOf(v)
    : Charts.lang() === "zh" ? zhOf(String(v)) : String(v));

  // an SVG element: el("rect", { x: 1, class: "a", style: "fill:var(--ch-1)" }, parent)
  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) { const v = attrs[k]; if (v == null || v === false) continue; if (k === "text") n.textContent = v; else n.setAttribute(k, v); }
    if (parent) parent.appendChild(n);
    return n;
  }
  Charts.el = el;

  // text width, for margins and label fitting (11 px Inter by default)
  const mctx = document.createElement("canvas").getContext("2d");
  Charts.measure = (s, font = "500 11px Inter, 'PingFang SC', system-ui, sans-serif") => { mctx.font = font; return mctx.measureText(String(s)).width; };
  // cut the middle, keeping the start and the end ("Grader accepts…wrong answer"): the end is often what tells names apart
  // <html data-labels="full"> (set while printing): labels are never cut
  const fullLabels = () => document.documentElement.dataset.labels === "full";
  // a cut label remembers its full text: c.text gives it a <title>, so the whole name shows on hover wherever it is drawn
  const CUT = new Map(), cut = (short, full) => { if (CUT.size > 5000) CUT.clear(); CUT.set(short, full); return short; };
  Charts.fullOf = (s) => CUT.get(String(s)) || null;
  Charts.fitMiddle = (s, max, font) => { s = String(s); if (fullLabels() || Charts.measure(s, font) <= max) return s; let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi + 1) >> 1, a = Math.ceil(m * 0.55), b = m - a; if (Charts.measure(s.slice(0, a) + "…" + (b ? s.slice(-b) : ""), font) <= max) lo = m; else hi = m - 1; } if (!lo) return ""; const a = Math.ceil(lo * 0.55), b = lo - a; return cut(s.slice(0, a) + "…" + (b ? s.slice(-b) : ""), s); };
  // the shorter forms a label may take before any "…": a model without its maker ("Claude Opus 5.5" → "Opus 5.5", the
  // short name people use), a name without its unit in brackets ("Cost per task ($)" → "Cost per task"); hover keeps the full text
  const MAKER = /^(?:Claude(?=\s+(?:Opus|Sonnet|Haiku)\b)|Google(?=\s+Gemini\b)|OpenAI(?=\s+(?:GPT|o\d))|Meta(?=\s+Llama\b))\s+/;
  Charts.shorter = (s) => { s = String(s); const out = [], add = (x) => { x = x.trim(); if (x && x !== s && !out.includes(x)) out.push(x); };
    const bare = s.replace(/\s*[(（][^()（）\d]{1,8}[)）](\s*[↑↓])?$/, "$1"); add(bare); add(s.replace(MAKER, "")); add(bare.replace(MAKER, "")); return out; };
  Charts.fit = (s, max, font) => { s = String(s); if (fullLabels() || Charts.measure(s, font) <= max) return s;
    for (const alt of Charts.shorter(s)) if (Charts.measure(alt, font) <= max) return cut(alt, s);
    let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (Charts.measure(s.slice(0, m) + "…", font) <= max) lo = m; else hi = m - 1; } return lo ? cut(s.slice(0, lo) + "…", s) : ""; };
  /* Chinese line breaks: a line never starts with a particle or closing punctuation, and a label breaks after one
     of them where it can, so a word is not cut in half (全有或全无的 / 计分, not 全有或全 / 无的计分, and never a
     line holding only ）？). Without such a break it splits evenly, as before. */
  const NO_START = /[的地得了着吗呢吧和与或及，。、；：？！）］｝》」』”’·…%]/;
  const BREAK_AFTER = /[的了，。、；：？！）］｝》」』]/;
  // a label in two balanced lines, broken at a space (or between CJK characters): full text before any cut
  Charts.lines2 = (s, font, max) => { s = String(s); const cjk = /[\u2e80-\u9fff]/.test(s) && !/\s/.test(s), parts = cjk ? [...s] : s.split(" "), j = cjk ? "" : " ";
    if (parts.length < 2) return [s];
    const w2 = (a, b) => Charts.measure(parts.slice(a, b).join(j), font);
    const at = []; for (let i = 1; i < parts.length; i++) if (!cjk || !NO_START.test(parts[i])) at.push(i);
    if (!at.length) return [s];
    if (cjk && max) { const pref = at.filter((i) => BREAK_AFTER.test(parts[i - 1]) && w2(0, i) <= max && w2(i, parts.length) <= max);
      if (pref.length) { const i = pref[pref.length - 1]; return [parts.slice(0, i).join(j), parts.slice(i).join(j)]; } }
    let best = [s], bw = Infinity;
    for (const i of at) { const w = Math.max(w2(0, i), w2(i, parts.length)); if (w < bw) { bw = w; best = [parts.slice(0, i).join(j), parts.slice(i).join(j)]; } }
    return best; };
  // the lines a label needs in `max` px: one, else two (each cut only if still too long), at most `n` lines
  Charts.wrapLines = (s, max, font, n = 2) => { s = String(s); if (n < 2 || Charts.measure(s, font) <= max) return [Charts.fit(s, max, font)];
    const two = Charts.lines2(s, font, max); if (n < 3 || two.every((p) => Charts.measure(p, font) <= max)) return two.map((p) => Charts.fit(p, max, font));
    const more = Charts.linesIn(s, max, font); return more.length <= n ? more : two.map((p) => Charts.fit(p, max, font)); };
  // a label broken at spaces (or between CJK characters) into as many lines of at most `max` px as it needs
  Charts.linesIn = (s, max, font) => { s = String(s); const cjk = /[\u2e80-\u9fff]/.test(s) && !/\s/.test(s), parts = cjk ? [...s] : s.split(" "), j = cjk ? "" : " ", out = [];
    // a particle or closing punctuation hangs at the end of its line rather than opening the next one
    for (const w of parts) { const cur = out.length ? out[out.length - 1] + j + w : null;
      if (cur != null && (Charts.measure(cur, font) <= max || (cjk && NO_START.test(w)))) out[out.length - 1] = cur; else out.push(w); }
    return out; };

  // spread labels so they don't overlap: items [{y, h?}] -> sets .ly within [lo, hi]
  Charts.dodge = (items, gap = 13, lo = -Infinity, hi = Infinity) => {
    const s = items.slice().sort((a, b) => a.y - b.y);
    s.forEach((it, i) => { it.ly = Math.max(it.y, i ? s[i - 1].ly + gap : lo); });
    for (let i = s.length - 1; i >= 0; i--) { const max = i === s.length - 1 ? hi : s[i + 1].ly - gap; if (s[i].ly > max) s[i].ly = max; }
    if (s.length && s[0].ly < lo) { let y = lo; s.forEach((it) => { it.ly = Math.max(it.ly, y); y = it.ly + gap; }); }
    return items;
  };

  /* ---------------------------------------------------------------- numbers */
  const sep = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  // fmt(v, { dec, percent, compact, unit, sign })
  Charts.fmt = (v, o = {}) => {
    if (v == null || Number.isNaN(v)) return "n/a";
    if (typeof o === "function") return o(v);
    if (o.format) return o.format(v);
    let dec = o.dec ?? (Math.abs(v) >= 100 || Number.isInteger(v) ? 0 : Math.abs(v) >= 10 ? 1 : 2);
    let s;
    if (o.percent) s = (v * 100).toFixed(Math.max(0, dec - 2)) + "%";
    else if (o.compact && Math.abs(v) >= 1000) { const u = [[1e9, "B"], [1e6, "M"], [1e3, "k"]].find(([k]) => Math.abs(v) >= k); const x = v / u[0]; s = x.toFixed(Math.abs(x) >= 100 || Number.isInteger(x) ? 0 : 1) + u[1]; }
    else { const p = Math.abs(v).toFixed(dec).split("."); s = (v < 0 ? "−" : "") + sep(p[0]) + (p[1] ? "." + p[1] : ""); }
    if (o.sign && v > 0) s = "+" + s;
    return s + (o.unit || "");
  };

  /* ---------------------------------------------------------------- scales */
  const niceStep = (span, count) => { const raw = Math.abs(span) / Math.max(1, count); const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; };
  const decOf = (step) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const S = {};
  // linear: { domain:[a,b], range:[p,q], nice:true, count:5, zero:false, pad:0 (share of span added each side) }
  S.linear = (o) => {
    let [d0, d1] = o.domain; const count = o.count || 5;
    if (o.zero) { d0 = Math.min(0, d0); d1 = Math.max(0, d1); }
    if (d0 === d1) { d0 -= 1; d1 += 1; }
    // padding never carries a scale across zero: values that are all ≥ 0 (cost, time, counts) get no negative ticks
    if (o.pad) { const p = (d1 - d0) * o.pad; if (!(o.zero && d0 === 0)) d0 = d0 >= 0 ? Math.max(0, d0 - p) : d0 - p; d1 = d1 <= 0 ? Math.min(0, d1 + p) : d1 + p; }
    // nice ends land on a tick, and the ticks use the same step
    // o.integer: counts never get a step under 1 (no "0.5 items" ticks)
    let st = niceStep(d1 - d0, count); if (o.integer) st = Math.max(1, Math.round(st));
    if (o.nice !== false) { d0 = Math.floor(d0 / st + 1e-9) * st; d1 = Math.ceil(d1 / st - 1e-9) * st; }
    const [r0, r1] = o.range;
    const s = (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
    s.kind = "linear"; s.domain = [d0, d1]; s.range = [r0, r1]; s.count = count;
    s.invert = (p) => d0 + ((p - r0) / (r1 - r0)) * (d1 - d0);
    const stepFor = (n) => (n === count && o.nice !== false ? st : o.integer ? Math.max(1, Math.round(niceStep(d1 - d0, n))) : niceStep(d1 - d0, n));
    s.step = st;
    s.ticks = (n = count) => { const sp = stepFor(n), out = []; for (let v = Math.ceil(d0 / sp - 1e-9) * sp; v <= d1 + sp * 1e-6; v += sp) out.push(+v.toFixed(10)); return out; };
    s.tickFormat = (n = count, fo = {}) => { const dec = decOf(stepFor(n)); return (v) => Charts.fmt(v, { dec, ...fo }); };
    s.fmt = (v, fo = {}) => Charts.fmt(v, { dec: Math.min(4, decOf(stepFor(count)) + 1), ...fo });
    s.copy = (r) => S.linear({ ...o, domain: [d0, d1], nice: false, pad: 0, zero: false, range: r || [r0, r1] });
    return s;
  };
  // log: domain > 0; ticks at 1-2-5 per decade when there are few decades
  S.log = (o) => {
    let [d0, d1] = o.domain.map((v) => Math.max(v, 1e-12));
    if (o.nice !== false) { d0 = Math.pow(10, Math.floor(Math.log10(d0))); d1 = Math.pow(10, Math.ceil(Math.log10(d1))); }
    if (d0 === d1) d1 = d0 * 10;
    const [r0, r1] = o.range, l0 = Math.log10(d0), l1 = Math.log10(d1);
    const s = (v) => r0 + ((Math.log10(Math.max(v, 1e-12)) - l0) / (l1 - l0)) * (r1 - r0);
    s.kind = "log"; s.domain = [d0, d1]; s.range = [r0, r1]; s.count = o.count || 5;
    s.invert = (p) => Math.pow(10, l0 + ((p - r0) / (r1 - r0)) * (l1 - l0));
    s.ticks = (n = 5) => { const dec = l1 - l0, out = [], mult = dec <= n / 3 ? [1, 2, 5] : dec <= n ? [1] : [1];
      const every = Math.max(1, Math.ceil(dec / n));
      for (let e = Math.floor(l0); e <= Math.ceil(l1); e++) { if ((e - Math.floor(l0)) % every) continue; for (const m of mult) { const v = m * Math.pow(10, e); if (v >= d0 * 0.999 && v <= d1 * 1.001) out.push(v); } }
      return out; };
    s.tickFormat = (n, fo = {}) => (v) => Charts.fmt(v, { compact: true, dec: v < 1 ? decOf(v) : 0, ...fo });
    s.fmt = (v, fo = {}) => Charts.fmt(v, { compact: v >= 1e4, dec: v < 1 ? decOf(v) + 1 : v < 10 ? 2 : v < 100 ? 1 : 0, ...fo });
    s.copy = (r) => S.log({ ...o, domain: [d0, d1], nice: false, range: r || [r0, r1] });
    return s;
  };
  // time: domain of Dates or ms; ticks on calendar units
  const DAY = 864e5;
  const MON = { en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] };
  const UNITS = [["hour", 1, 36e5], ["hour", 3, 108e5], ["hour", 6, 216e5], ["hour", 12, 432e5], ["day", 1, DAY], ["day", 2, 2 * DAY], ["week", 1, 7 * DAY], ["week", 2, 14 * DAY],
    ["month", 1, 30 * DAY], ["month", 3, 91 * DAY], ["month", 6, 182 * DAY], ["year", 1, 365 * DAY], ["year", 2, 730 * DAY], ["year", 5, 1826 * DAY], ["year", 10, 3652 * DAY]];
  const floorTo = (t, u, k) => { const d = new Date(t);
    if (u === "hour") { d.setMinutes(0, 0, 0); d.setHours(Math.floor(d.getHours() / k) * k); }
    else { d.setHours(0, 0, 0, 0); if (u === "week") d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); if (u === "month") { d.setDate(1); d.setMonth(Math.floor(d.getMonth() / k) * k); } if (u === "year") { d.setMonth(0, 1); d.setFullYear(Math.floor(d.getFullYear() / k) * k); } }
    return d; };
  const addTo = (d, u, k) => { d = new Date(d); if (u === "hour") d.setHours(d.getHours() + k); else if (u === "day") d.setDate(d.getDate() + k); else if (u === "week") d.setDate(d.getDate() + 7 * k); else if (u === "month") d.setMonth(d.getMonth() + k); else d.setFullYear(d.getFullYear() + k); return d; };
  Charts.fmtDate = (t, unit = "day") => { const d = new Date(t), zh = Charts.lang() === "zh", m = d.getMonth();
    if (unit === "hour") return `${String(d.getHours()).padStart(2, "0")}:00`;
    if (unit === "year") return String(d.getFullYear());
    if (unit === "month") return m === 0 ? String(d.getFullYear()) : zh ? `${m + 1}月` : MON.en[m];
    return zh ? `${m + 1}月${d.getDate()}日` : `${MON.en[m]} ${d.getDate()}`; };
  S.time = (o) => {
    const d0 = +o.domain[0], d1 = +o.domain[1] === d0 ? d0 + DAY : +o.domain[1];
    const [r0, r1] = o.range;
    const s = (v) => r0 + ((+v - d0) / (d1 - d0)) * (r1 - r0);
    s.kind = "time"; s.domain = [d0, d1]; s.range = [r0, r1]; s.count = o.count || 6;
    s.invert = (p) => d0 + ((p - r0) / (r1 - r0)) * (d1 - d0);
    s.unit = (n = 6) => UNITS.find(([, , ms]) => (d1 - d0) / ms <= n) || UNITS[UNITS.length - 1];
    s.ticks = (n = 6) => { const [u, k] = s.unit(n), out = []; let t = floorTo(d0, u, k); if (+t < d0) t = addTo(t, u, k); for (let i = 0; +t <= d1 && i < 400; i++) { out.push(+t); t = addTo(t, u, k); } return out; };
    s.tickFormat = (n = 6) => { const [u] = s.unit(n); return (v) => Charts.fmtDate(v, u); };
    s.fmt = (v) => { const span = d1 - d0; return span < 3 * DAY ? Charts.fmtDate(v, "day") + " " + Charts.fmtDate(v, "hour") : span > 3 * 365 * DAY ? Charts.fmtDate(v, "day") + " " + new Date(v).getFullYear() : Charts.fmtDate(v, "day"); };
    s.copy = (r) => S.time({ ...o, range: r || [r0, r1] });
    return s;
  };
  // band: categories; { domain:[...], range:[p,q], padding:.28, outer:.14 }; s(v) = start, s.bw = band width, s.mid(v)
  S.band = (o) => {
    const dom = o.domain.slice(), n = Math.max(1, dom.length), pi = o.padding ?? 0.28, po = o.outer ?? 0.14;
    const [r0, r1] = o.range, step = (r1 - r0) / Math.max(1e-9, n - pi + 2 * po), bw = step * (1 - pi);
    const idx = new Map(dom.map((d, i) => [String(d), i]));
    const s = (v) => r0 + step * (po + (idx.get(String(v)) ?? 0));
    s.kind = "band"; s.domain = dom; s.range = [r0, r1]; s.bw = bw; s.step = step;
    s.mid = (v) => s(v) + bw / 2;
    s.ticks = () => dom; s.tickFormat = () => (v) => Charts.label(v); s.fmt = (v) => Charts.label(v);
    s.invert = (p) => dom[clamp(Math.floor((p - r0) / step - po + pi / 2), 0, n - 1)];
    s.copy = (r) => S.band({ ...o, range: r || [r0, r1] });
    return s;
  };
  Charts.scale = S;
  Charts.extent = (arr, f = (d) => d) => { let a = Infinity, b = -Infinity; for (const d of arr) { const v = f(d); if (v == null || Number.isNaN(+v)) continue; if (+v < a) a = +v; if (+v > b) b = +v; } return a === Infinity ? [0, 1] : [a, b]; };

  /* ---------------------------------------------------------------- curves and paths */
  const P = (x, y) => `${+x.toFixed(2)},${+y.toFixed(2)}`;
  const curves = {
    linear: (pts) => pts.length ? "M" + pts.map(([x, y]) => P(x, y)).join("L") : "",
    // monotone cubic in x (Fritsch–Butland): smooth, and it never overshoots the data — the house default
    monotone: (pts) => {
      const n = pts.length; if (n < 3) return curves.linear(pts);
      const m = [], t = [];
      for (let i = 0; i < n - 1; i++) { const dx = pts[i + 1][0] - pts[i][0]; m.push(dx ? (pts[i + 1][1] - pts[i][1]) / dx : 0); }
      t[0] = m[0]; t[n - 1] = m[n - 2];
      for (let i = 1; i < n - 1; i++) { const h0 = pts[i][0] - pts[i - 1][0], h1 = pts[i + 1][0] - pts[i][0];
        t[i] = m[i - 1] * m[i] <= 0 || !h0 || !h1 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / m[i - 1] + (h1 + 2 * h0) / m[i]); }
      // keep the end tangents inside the data too
      const end = (mm, tn) => { const v = (3 * mm - tn) / 2; return Math.sign(v) !== Math.sign(mm) ? 0 : Math.abs(v) > 3 * Math.abs(mm) ? 3 * mm : v; };
      t[0] = end(m[0], t[1]); t[n - 1] = end(m[n - 2], t[n - 2]);
      let d = "M" + P(pts[0][0], pts[0][1]);
      for (let i = 0; i < n - 1; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], h = (x1 - x0) / 3;
        d += "C" + P(x0 + h, y0 + t[i] * h) + " " + P(x1 - h, y1 - t[i + 1] * h) + " " + P(x1, y1); }
      return d;
    },
    // monotone along y, for vertical profiles (a line whose y is the category)
    monotoneY: (pts) => curves.monotone(pts.map(([x, y]) => [y, x])).replace(/(-?[\d.]+),(-?[\d.]+)/g, "$2,$1"),
    // Catmull–Rom (uniform, tension .5): rounder, can overshoot between points
    catmull: (pts) => {
      const n = pts.length; if (n < 3) return curves.linear(pts);
      let d = "M" + P(pts[0][0], pts[0][1]);
      for (let i = 0; i < n - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
        d += "C" + P(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6) + " " + P(p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6) + " " + P(p2[0], p2[1]); }
      return d;
    },
    // a step holds each value until the next point; mid steps change half way
    step: (pts) => { if (!pts.length) return ""; let d = "M" + P(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) d += "H" + +pts[i][0].toFixed(2) + "V" + +pts[i][1].toFixed(2); return d; },
    stepMid: (pts) => { if (!pts.length) return ""; let d = "M" + P(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) { const xm = (pts[i - 1][0] + pts[i][0]) / 2; d += "H" + +xm.toFixed(2) + "V" + +pts[i][1].toFixed(2); } return d + "H" + +pts[pts.length - 1][0].toFixed(2); },
    // a smooth S between two points with horizontal tangents (slope and bump charts, connectors)
    bump: (pts) => { if (!pts.length) return ""; let d = "M" + P(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], k = (x1 - x0) / 2; d += "C" + P(x0 + k, y0) + " " + P(x1 - k, y1) + " " + P(x1, y1); } return d; },
  };
  Charts.curves = curves;
  Charts.curve = (name) => curves[name] || curves.monotone;
  // closed area between a top line and a baseline (number) or a bottom line (points, same x order)
  Charts.areaPath = (top, bottom, curve = "monotone") => {
    if (!top.length) return "";
    const f = Charts.curve(curve), up = f(top);
    const bot = typeof bottom === "number" ? [[top[top.length - 1][0], bottom], [top[0][0], bottom]] : bottom.slice().reverse();
    const down = typeof bottom === "number" ? "L" + bot.map(([x, y]) => P(x, y)).join("L") : "L" + f(bot).slice(1);
    return up + down + "Z";
  };
  // a bar as a path with continuous-looking corners: ends "all" (3 px everywhere), "end" (value end only), "pill"
  // dir: "up" | "down" | "right" | "left" — which way the value grows (the "end" corners go there)
  Charts.barPath = (x, y, w, h, o = {}) => {
    if (w <= 0 || h <= 0) return "";
    const dir = o.dir || "up", ends = o.ends || "all";
    let r = ends === "none" ? 0 : ends === "pill" ? Math.min(w, h) / 2 : Math.min(o.r ?? (ends === "end" ? Charts.barR(dir === "up" || dir === "down" ? w : h) : 3), w / 2, h / 2);
    let [tl, tr, br, bl] = [r, r, r, r];
    if (ends === "end") { const z = 0; if (dir === "up") { br = bl = z; } else if (dir === "down") { tl = tr = z; } else if (dir === "right") { tl = bl = z; } else { tr = br = z; } }
    return `M${x + tl},${y}H${x + w - tr}${tr ? `Q${x + w},${y} ${x + w},${y + tr}` : ""}V${y + h - br}${br ? `Q${x + w},${y + h} ${x + w - br},${y + h}` : ""}H${x + bl}${bl ? `Q${x},${y + h} ${x},${y + h - bl}` : ""}V${y + tl}${tl ? `Q${x},${y} ${x + tl},${y}` : ""}Z`;
  };

  /* ---------------------------------------------------------------- one set of bar principles (c.bar)
     Every bar in the skill (bars, columns, groups, stacks, histogram bins, UpSet, bullet, KPI, meter, progress and
     in-cell bars) is drawn the same way. Each bar is its own thing: its colour fades along its own length, palest at
     its stem (the zero or baseline it grows from) and fullest at its value end; bars are never toned against each
     other by value, and colour stays a category where it is one. Two-sided and signed bars fade from the shared zero
     outward, a left bar mirroring a right one. The stem is square and only the value end is round (Charts.barR: half
     the thickness up to Charts.BAR.r; a stack is square between segments, round at its outer end). It grows in from
     its stem (the stemming entry), its thickness follows Charts.BAR, and it lights on hover with the shared glow.
     Tokens (references/tokens.css, light and dark): --bar-stem, --bar-r; HTML bars use .bar-fade or Charts.barCSS. */
  // the value end's corner for a bar of this thickness: half of it for a thin bar (a round end), Charts.BAR.r at most
  Charts.barR = (thick) => Math.max(0, Math.min(Charts.BAR.r, (+thick || 0) / 2));
  // a tone graded across bars by value is no longer part of the bar principles: these stay one release so older
  // callers keep drawing (every bar then gets its plain hue and the per-bar fade)
  let gradeNote = false;
  const noteGrade = () => { if (!gradeNote) { gradeNote = true; console.info("Charts: bar grading by value was removed; each bar fades from its stem (Charts.barGrade / barTone / grade are ignored)"); } };
  Charts.barGrade = () => { noteGrade(); return () => null; };
  Charts.barTone = (hue) => { noteGrade(); return hue; };
  // the same bar for HTML (an in-cell, KPI or progress bar): square at the stem, round at the value end, its colour,
  // and the fade from the stem (the .bar-fade mask of references/tokens.css). dir: where the value grows
  Charts.barCSS = (o = {}) => { const dir = o.dir || "right", r = o.r ?? "var(--bar-r, 5px)", R = { right: `0 ${r} ${r} 0`, left: `${r} 0 0 ${r}`, up: `${r} ${r} 0 0`, down: `0 0 ${r} ${r}` }[dir];
    const to = { right: "right", left: "left", up: "top", down: "bottom" }[dir], mask = `linear-gradient(to ${to}, rgb(0 0 0 / var(--bar-stem, 42%)), #000)`;
    if (o.k != null) noteGrade();
    return `border-radius:${R};background:${o.color || "var(--accent-fill)"};-webkit-mask:${mask};mask:${mask}`; };

  /* ---------------------------------------------------------------- bar proportions */
  // Bars take 50–80% of their band (64% is the house optimum: gaps about half a bar, as Few, Cleveland and most
  // chart style guides suggest). Thickness also answers to the label size: a bar in a list is about 0.85 × the label
  // font (10–11 px next to 12–12.5 px labels) and never over 1.4 × (≈ 17 px); a column is at most 2.8 × the font
  // (≈ 34 px). A horizontal bar is at most 80 × its thickness long. Extra room in a big block goes to gaps and
  // margins, never to fatter or longer bars.
  Charts.BAR = { share: 0.64, shareMin: 0.5, shareMax: 0.8, font: 12, list: 0.85, listMax: 1.4, column: 2.8, columnMax: 3.4, min: 4, maxLen: 80, maxColLen: 18, r: 5 };
  // thickness for a band step: kind "list" (horizontal rows), "column" (vertical), "stack" (stacked rows), "group" (one bar of a group)
  Charts.barThickness = (step, kind = "list", o = {}) => {
    const B = Charts.BAR, f = o.font || B.font;
    const cap = kind === "column" ? B.column * f : kind === "group" ? (o.vertical ? 1.2 * f : B.list * f) : kind === "stack" ? Math.max(B.list * f, 10) : B.list * f;
    return Math.round(clamp(step * B.share, B.min, Math.min(cap, (o.max ?? Infinity))) * 2) / 2;
  };

  /* ---------------------------------------------------------------- points on lines */
  // A crafted point, not a plain circle: a soft halo in the series hue (a little low, so it reads as a shadow), a
  // paper ring that lifts it off the line, and a core in the series fill. Shapes per series: circle, square, diamond,
  // triangle (all with softened corners). Styles: "layered" (house default), "ring" (hollow), "soft" (filled, shadow only).
  Charts.POINT_SHAPES = ["circle", "square", "diamond", "triangle"];
  Charts.shapePath = (shape, r) => {
    const f = (v) => +v.toFixed(2);
    if (shape === "square") { const a = r * 0.88, k = a * 0.35; return `M${f(-a + k)},${f(-a)}H${f(a - k)}Q${f(a)},${f(-a)} ${f(a)},${f(-a + k)}V${f(a - k)}Q${f(a)},${f(a)} ${f(a - k)},${f(a)}H${f(-a + k)}Q${f(-a)},${f(a)} ${f(-a)},${f(a - k)}V${f(-a + k)}Q${f(-a)},${f(-a)} ${f(-a + k)},${f(-a)}Z`; }
    if (shape === "diamond") { const a = r * 1.22, k = a * 0.28; return `M${f(-k)},${f(-a + k)}Q0,${f(-a)} ${f(k)},${f(-a + k)}L${f(a - k)},${f(-k)}Q${f(a)},0 ${f(a - k)},${f(k)}L${f(k)},${f(a - k)}Q0,${f(a)} ${f(-k)},${f(a - k)}L${f(-a + k)},${f(k)}Q${f(-a)},0 ${f(-a + k)},${f(-k)}Z`; }
    if (shape === "triangle") { const a = r * 1.25, k = 0.22; const P = [[0, -a], [a * 0.95, a * 0.72], [-a * 0.95, a * 0.72]]; let d = "";
      P.forEach((p, i) => { const nx = P[(i + 1) % 3], pv = P[(i + 2) % 3], s1 = [p[0] + (pv[0] - p[0]) * k, p[1] + (pv[1] - p[1]) * k], e1 = [p[0] + (nx[0] - p[0]) * k, p[1] + (nx[1] - p[1]) * k]; d += (i ? "L" : "M") + f(s1[0]) + "," + f(s1[1]) + "Q" + f(p[0]) + "," + f(p[1]) + " " + f(e1[0]) + "," + f(e1[1]); });
      return d + "Z"; }
    return `M${f(-r)},0A${f(r)},${f(r)} 0 1 0 ${f(r)},0A${f(r)},${f(r)} 0 1 0 ${f(-r)},0Z`;
  };
  // a legend swatch for a point shape: the flat shape in its colour, 12 px (bars, lines and dots keep their CSS swatch)
  // the one legend swatch (references/lines.css): the house marker for points, dots and lines, a flat chip for bars and areas
  Charts.legendSwatch = (shape, color) => { const SL = root.SlimLines, pt = Charts.POINT_SHAPES.includes(shape);
    if (SL && (pt || !shape || shape === "dot" || shape === "line")) { const s = SL.swatch(color, { shape: pt ? shape : "circle" }); s.classList.add("ch-sw-pt"); return s.outerHTML; }
    return pt ? Charts.swatch(shape, color) : `<i class="ch-sw ch-sw-${shape || "dot"}" style="background:${color}"></i>`; };
  Charts.swatch = (shape, color, z = 12) => `<svg class="ch-sw ch-sw-pt" width="${z}" height="${z}" viewBox="${-z / 2} ${-z / 2} ${z} ${z}" aria-hidden="true" style="background:none"><path d="${Charts.shapePath(shape, z * 0.36)}" style="fill:${color}"/></svg>`;
  // One size rule for every chart that draws a dot per item (strip, box dots, raincloud rain, QQ, scatter): the radius
  // at which the dots cover about `density` of the area they share (band height × span), so a row with many items gets
  // smaller dots and a sparse one larger; capped at 20% of the band and at 16% of a reference mark beside them (`ref`,
  // a box's height) so dots never outweigh it. Returns the visible radius in px.
  Charts.dotR = (o = {}) => {
    const n = Math.max(1, o.n || 1), band = Math.max(2, o.band || 24), span = Math.max(40, o.span || 320), lo = o.min ?? 1.5;
    const r = Math.sqrt(((o.density ?? 0.12) * band * span) / (n * Math.PI));
    const cap = Math.max(lo, Math.min(o.max ?? 4.8, band * 0.2, o.ref ? o.ref * 0.16 : Infinity));
    return Math.round(clamp(r, lo, cap) * 10) / 10;
  };
  // styles: "layered" (the house point, B on #/linestyle: a soft halo in the hue, a paper ring, a flat
  // core; matte; proportions C: big core, thin ring, faint halo), "flat" (the same a touch smaller: lollipop heads), "ring" (paper ring, coloured hollow, small centre),
  // "soft" (no ring: a wide glow and a larger core). layered and flat are drawn by SlimLines.dot when the page loads
  // templates/effects/lines.js, so a change of the shared pick or proportions reaches every chart; without it, with
  // the same numbers here. No filters: every filtered element is re-layerized on each animated frame of a replay.
  Charts.pointMark = (parent, x, y, o = {}) => {
    const r = o.r || 3.8, shape = o.shape || "circle", st = o.style || "layered", col = o.color || "var(--accent-fill)";
    const tag = (g) => { g.setAttribute("class", "ch-pt ch-pt-" + st); if (o.s != null) g.setAttribute("data-s", o.s); if (o.k != null) g.setAttribute("data-k", o.k); g.style.setProperty("--c", col); return g; };
    const P = (rr) => Charts.shapePath(shape, rr);
    if (st === "layered" || st === "flat") {
      const SL = root.SlimLines, rr = st === "flat" ? r * 0.94 : r;
      if (SL) { const g = SL.dot(parent, x, y, { style: (SL.PICK && SL.PICK.dot) || "B", r: rr, shape, color: col, ratio: o.ratio }); g.firstChild.setAttribute("class", "ch-pt-in"); return tag(g); }
      const g = el("g", { transform: `translate(${+x.toFixed(2)},${+y.toFixed(2)})` }, parent), inner = el("g", { class: "ch-pt-in" }, g);
      const c = rr * 1.14;
      el("path", { d: P(c + 3), class: "ch-pt-halo", style: `fill:color-mix(in srgb, ${col} calc(var(--ln-halo, 16%) * 0.7), var(--paper))` }, inner);
      el("path", { d: P(c + 1.1), class: "ch-pt-ring" }, inner); el("path", { d: P(c), class: "ch-pt-core", style: `fill:${col}` }, inner);
      return tag(g);
    }
    const g = el("g", { transform: `translate(${+x.toFixed(2)},${+y.toFixed(2)})` }, parent), inner = el("g", { class: "ch-pt-in" }, g);
    const shade = (rr, op, dx = 0.6, dy = 1.3) => el("path", { d: P(rr), transform: `translate(${dx},${dy})`, class: "ch-pt-shadow", style: `fill:${col};opacity:${op * 0.6}` }, inner);
    if (st === "soft") { el("path", { d: P(r + 4.6), class: "ch-pt-glow", style: `fill:${col}` }, inner); shade(r + 1.4, 0.5, 0.4, 1.8); el("path", { d: P(r + 1.1), class: "ch-pt-core", style: `fill:${col}` }, inner); }
    else { shade(r + 2.1, 0.32); el("path", { d: P(r + 1.7), class: "ch-pt-ring" }, inner); el("path", { d: P(r), class: "ch-pt-hollow", style: `stroke:${col}` }, inner); el("path", { d: P(r * 0.42), class: "ch-pt-core", style: `fill:${col}` }, inner); }
    return tag(g);
  };
  // the house marker for a line drawn pale until it is lit (bump, slope): o.on draws it in its colour; otherwise it
  // takes --ch-base and turns to its colour when the series is lit (.ch-quiet-dot.ch-lit in charts.css)
  Charts.quietDot = (parent, x, y, o = {}) => {
    if (o.on) return Charts.pointMark(parent, x, y, o);
    const g = Charts.pointMark(parent, x, y, Object.assign({}, o, { color: "var(--qd, var(--ch-base))" }));
    g.classList.add("ch-quiet-dot"); g.style.setProperty("--c0", o.color); return g;
  };

  /* ---------------------------------------------------------------- colour */
  // fills come from tokens; the chart palette (--ch-1…8 / --ch-ink-1…8) is defined in charts.css
  Charts.PALETTE = 10;
  // which series palette: "v2" (the verdict-free --series-* tokens, the default), "v1" (the
  // mint / lilac / apricot palette, for reference), "auto" (v2 when verdict colours are on the page, else v1)
  Charts.palette = "v2";
  // the order the palette is used in (proposal "palette-order"): "A" is the token order; "B", "C", "D" remap it in charts.css
  Charts.paletteOrder = "D";
  // the order applies to the default set (Fresh) only: another set of the colour library (templates/palettes/,
  // <html data-series>) or a reader's own order there (#pal-user) already is the order they chose
  Charts.orderFor = (spec = {}) => spec.paletteOrder || (document.documentElement.dataset.series || document.getElementById("pal-user") ? "A" : Charts.paletteOrder);
  const LIVE = new Set();
  // the library's palette event: CSS-coloured SVG follows by itself; only the order attribute needs a refresh
  document.addEventListener("palette", () => LIVE.forEach((ch) => { if (!ch.el.isConnected) return LIVE.delete(ch); const o = Charts.orderFor(ch.spec); if (o !== "A") ch.el.dataset.order = o; else delete ch.el.dataset.order; Charts.fewRemap(ch, ch._fewN); }));
  Charts.paletteSize = (p) => (p === "v2" ? 10 : 8);
  // types that read rows { cat, by, value } (cat defaults to label, value to value) and types that split series by `by`
  const AUTO_CAT = /^(bar|groupedBar|stackedBar|divergingBar|slope|dumbbell|lollipop|dot|waterfall|bullet|donut)$/;
  const AUTO_BY = /^(groupedBar|stackedBar|slope|dumbbell|dot|line|area|stackedArea|stream|band|step|cumulative)$/;
  // Series without colours of their own take them from Encode.plan (templates/encode/; SKILL.md §6 "Colour × shape is
  // decided, not picked"): one series → the accent; up to six → the palette in its order; more → the first five keep
  // theirs and the rest share the quiet tint. Parts of a whole (stacks, donuts, treemaps…) keep every colour: they fold
  // their smallest parts into Other themselves. spec.encode: false keeps the plain palette order.
  const PARTS = /^(stackedArea|stream|stackedBar|groupedBar|donut|rings|meters|treemap|icicle|sankey|funnel|waterfall|heatmap|calendar)$/;
  let encWarned = false;
  function encOf(chart) {
    const E = root.Encode, S = chart.series, sp = chart.spec;
    if (!E && !encWarned && S.length > 1 && sp.encode !== false && sp.palette !== "v1" && !S.some((s) => s.color)) { encWarned = true;
      console.warn("Charts: templates/encode/encode.js is not loaded, so series take the plain palette order (no colour plan, near hues not kept apart). Load encode.css and encode.js before the charts, as the charts README's Load list does."); }
    if (!E || sp.encode === false || sp.palette === "v1" || !S.length || S.some((s) => s.color)) return null;
    const keys = S.map((s) => String(s.key)), P = E.plan([{ key: "s", values: keys }], keys.map((s) => ({ s })), { max: 6 });
    return { mode: P.mode, hues: P.mode === "single" ? 0 : Math.min(keys.length, PARTS.test(sp.type) ? 10 : P.hues), quiet: new Set(PARTS.test(sp.type) ? [] : keys.filter((s) => P.of({ s }).quiet)), plan: P };
  }
  // Up to four colours in one chart: its --ch-1…4 follow Encode.few, so a hue near an earlier one (Fresh's Lilac fourth,
  // beside Wisteria second) gives way to the next one in the order that stands apart. Cards copy the same values.
  Charts.fewRemap = (chart, n) => {
    const E = root.Encode, el = chart.el, st = el.style; chart._fewN = n;
    for (let i = 1; i <= 4; i++) { st.removeProperty(`--ch-${i}`); st.removeProperty(`--ch-ink-${i}`); }
    if (!E || !E.few || !(n >= 2 && n <= 4) || chart.pal !== "v2" || chart.spec.encode === false || !el.isConnected) return;
    const cs = getComputedStyle(el), v = (p) => cs.getPropertyValue(p).trim().toLowerCase(), ser = [...Array(10)].map((_, j) => v(`--series-${j + 1}`));
    const order = [...Array(10)].map((_, i) => ser.indexOf(v(`--ch-${i + 1}`)) + 1);
    if (order.some((s) => !s)) return;
    const next = E.few(order, n);
    for (let i = 0; i < n; i++) if (next[i] !== order[i]) { st.setProperty(`--ch-${i + 1}`, `var(--series-${next[i]})`); st.setProperty(`--ch-ink-${i + 1}`, `var(--series-${next[i]}-ink)`); }
  };
  Charts.resolvePalette = (want, node) => { const p = want || Charts.palette; if (p !== "auto") return p;
    const ctx = node && node.closest && node.closest("[data-verdicts]");
    if (ctx) return "v2";
    // a page shows verdict colours when a verdict chip or a [data-verdicts] block is visible
    return [...document.querySelectorAll(".vchip, [data-verdicts]")].some((n) => n.offsetParent) ? "v2" : "v1"; };
  // a palette index, or an id from Charts.colorId (≥ 100): any CSS colour (an encode plan's hue-family step) given
  // to chart types that only take an index (scatter styles, pickers)
  const COLOR_IDS = [];
  Charts.colorId = (css, ink) => { let k = COLOR_IDS.findIndex((c) => c[0] === css); if (k < 0) k = COLOR_IDS.push([css, ink || "var(--ink-2)"]) - 1; return 100 + k; };
  Charts.color = (i) => (i >= 100 && COLOR_IDS[i - 100] ? COLOR_IDS[i - 100][0] : `var(--ch-${(i % Charts.PALETTE) + 1})`);
  Charts.ink = (i) => (i >= 100 && COLOR_IDS[i - 100] ? COLOR_IDS[i - 100][1] : `var(--ch-ink-${(i % Charts.PALETTE) + 1})`);
  // One colour per entity on the page: Charts.colorKeys(["GPT-6.3 Astra", "Grok 4.7", …]) (or { key: slot | CSS colour }) gives
  // each key a palette slot that every chart on the page uses, whatever its subset or order. Keys not listed keep the
  // chart's own colours, skipping the slots its listed keys hold; { add: true } gives each a free slot the first time a
  // chart shows it, kept after. spec.colorKeys: false opts a chart out.
  const KEYS = new Map(); let keysAdd = false;
  Charts.colorKeys = (list, o = {}) => { if (list === false) { KEYS.clear(); keysAdd = false; return KEYS; } if (o.add != null) keysAdd = !!o.add;
    if (Array.isArray(list)) list.forEach((k, i) => KEYS.set(String(k), i));
    else if (list) Object.entries(list).forEach(([k, v]) => KEYS.set(String(k), typeof v === "number" ? v : Charts.colorId(Charts.semColor(v), Charts.semInk(v))));
    return KEYS; };
  Charts.keySlot = (k) => { if (k == null || !KEYS.size) return null; k = String(k); if (KEYS.has(k)) return KEYS.get(k); if (!keysAdd) return null;
    const used = new Set([...KEYS.values()].filter((v) => v < 100).map((v) => v % Charts.PALETTE)); let i = 0;
    while (i < Charts.PALETTE && used.has(i)) i++; KEYS.set(k, i < Charts.PALETTE ? i : KEYS.size % Charts.PALETTE); return KEYS.get(k); };
  // The order control of a sortable chart (bar, lollipop, dot …): Highest first · Lowest first · Original order (the
  // Arrange bar's words), the sheet's ▾ / ▴ on the order applied, and O cycles it while the pointer is over the chart's
  // block or focus is inside it (never while typing). A pick sets spec.sort, so the bars glide to their places.
  const SORTS = { desc: ["Highest first", "从高到低", "▾"], asc: ["Lowest first", "从低到高", "▴"], name: ["A to Z", "按名称", ""], "": ["Original order", "原始顺序", ""] };
  Charts.sortControl = (box, api, o = {}) => {
    const chart = api.chart, orders = (o.orders || ["desc", "asc", ""]).filter((v) => SORTS[v]);
    // a page's own order control replaces the one a bar chart draws by default in its top row
    if (chart._sortAuto && !o.auto) { chart._sortAuto.el.remove(); chart._sortAuto = null; }
    let cur = o.value ?? (chart.spec.sort || ""); if (!orders.includes(cur)) cur = orders[0];
    const host = document.createElement("span"); host.className = "ch-sort"; host.setAttribute("aria-keyshortcuts", "o"); box.appendChild(host);
    const word = (v) => Charts.t(SORTS[v][0], SORTS[v][1]);
    const html = (v) => `<span class="ch-sortw">${esc(word(v))}</span>${SORTS[v][2] ? `<span class="ch-sortmk" aria-hidden="true">${root.Icons ? root.Icons.get(v === "asc" ? "chev-up" : "chev-down", { size: 12 }) : SORTS[v][2]}</span>` : ""}`;
    const pick = (v) => { cur = v; if (o.onChange) o.onChange(v); else api.set({ sort: v || null }); };
    let seg;
    if (root.Controls && root.Controls.seg) seg = root.Controls.seg(host, orders.map((v) => ({ v, label: SORTS[v][0], zh: SORTS[v][1] })), cur, pick, { size: o.size, label: Charts.t("Order", "顺序"), tx: (en) => html(orders.find((v) => SORTS[v][0] === en)) });
    else { host.classList.add("seg"); host.setAttribute("role", "radiogroup"); host.innerHTML = orders.map((v) => `<button type="button" role="radio" data-v="${v}">${html(v)}</button>`).join("");
      const set = (v) => host.querySelectorAll("button").forEach((b) => { const on = b.dataset.v === v; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
      host.onclick = (e) => { const b = e.target.closest("button"); if (b) { set(b.dataset.v); pick(b.dataset.v); } };
      set(cur); seg = { set }; }
    const scope = o.scope || chart.el.closest(".panel, .card, .ph-body") || box; let over = false;
    scope.addEventListener("pointerenter", () => (over = true)); scope.addEventListener("pointerleave", () => (over = false));
    const onKey = (e) => { if (!host.isConnected) { document.removeEventListener("keydown", onKey); return; }
      if (e.key.toLowerCase() !== "o" || e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("input,textarea,select,[contenteditable]"))) return;
      if (!over && !scope.contains(document.activeElement)) return;
      e.preventDefault(); const v = orders[(orders.indexOf(cur) + 1) % orders.length]; seg.set(v); pick(v); };
    document.addEventListener("keydown", onKey);
    const mo = new MutationObserver(() => { if (!host.isConnected) return mo.disconnect(); host.querySelectorAll("button").forEach((b) => { const w = b.querySelector(".ch-sortw"); if (w) w.textContent = word(b.dataset.v); }); if (seg.fit) seg.fit(true); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    return { el: host, set: (v) => { cur = v; seg.set(v); }, get: () => cur };
  };
  // semantic colours: verdicts, score directions, the accent
  Charts.SEM = { accept: ["--v-accept", "--ok"], revise: ["--v-revise", "--warn"], reject: ["--v-reject", "--bad"], pos: ["--fill-pos-hi", "--ok"], neg: ["--fill-neg-hi", "--bad"],
    accent: ["--accent-fill", "--accent"], mid: ["--d-mid", "--ink-2"], none: ["--v-none", "--ink-2"], base: ["--ch-base", "--ink-2"] };
  Charts.semColor = (k) => (Charts.SEM[k] ? `var(${Charts.SEM[k][0]})` : k);
  Charts.semInk = (k) => (Charts.SEM[k] ? `var(${Charts.SEM[k][1]})` : "var(--ink-2)");
  Charts.css = (name, node = document.documentElement) => getComputedStyle(node).getPropertyValue(name).trim();
  // the colour a CSS value actually paints (var(), color-mix…) as rgb(), for canvas and exports
  const probe = () => { let p = Charts._probe; if (!p || !p.isConnected) { p = Charts._probe = document.createElement("i"); p.style.cssText = "position:absolute;width:0;height:0;visibility:hidden"; document.body.appendChild(p); } return p; };
  Charts.resolve = (v) => { const p = probe(); p.style.color = ""; p.style.color = v; return getComputedStyle(p).color; };
  // the ink for text on a computed ground (a funnel block, a heat cell, a dot): a deep tone of the ground's own hue (a
  // luminous one on a dark ground) when it reads at `min` on every ground given, else the theme ink or the page ground,
  // whichever reads better. `prefer`: inks tried first; `muted`: a note's softer tone of the hue first. Grounds are
  // opaque CSS colours; `node` resolves var()s in a chart's scoped palette
  let inkPx = null; const inkMemo = new Map();
  const srgbOf = (css, node) => { let p = probe(); if (node) { p = node.querySelector(":scope > i.ch-inkprobe") || node.appendChild(Object.assign(document.createElement("i"), { className: "ch-inkprobe" })); p.style.cssText = "position:absolute;width:0;height:0;visibility:hidden;pointer-events:none"; }
    p.style.color = ""; p.style.color = css; const s = getComputedStyle(p).color;
    if (!inkPx) inkPx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    inkPx.clearRect(0, 0, 1, 1); inkPx.fillStyle = "#000"; inkPx.fillStyle = s; inkPx.fillRect(0, 0, 1, 1); return [...inkPx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const relLum = (p) => { const f = (x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]); };
  Charts.contrast = (a, b) => { const x = relLum(a), y = relLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  Charts.inkOn = (grounds, { node, min = 4.5, prefer = [], muted = false } = {}) => {
    const gs = [].concat(grounds), root = document.documentElement, key = node ? null : [gs.join("|"), min, prefer.join(","), muted, root.getAttribute("data-theme"), root.getAttribute("data-accent"), root.getAttribute("data-palette")].join("~");
    if (key && inkMemo.has(key)) return inkMemo.get(key);
    const px = gs.map((g) => srgbOf(g, node)), score = (k) => { const p = srgbOf(k, node); return Math.min(...px.map((g) => Charts.contrast(p, g))); };
    const light = Math.min(...px.map(relLum)) > 0.2, deep = (muted ? [0.5, 0.36, 0.24, 0.12] : [0.36, 0.24, 0.12]).map((k) => `oklch(from ${gs[0]} calc(l * ${k}) calc(c * 1.1 + .03) h)`), lum = (muted ? [0.86, 0.93, 0.985] : [0.93, 0.985]).map((k) => `oklch(from ${gs[0]} ${k} calc(c * .45 + .02) h)`);
    // a mid ground (OKLCH L near .55) reads only against near black or near white: the deep family ends in a near
    // black of the hue, and the other family is tried too
    const tried = prefer.concat(light ? deep.concat(lum) : lum.concat(deep), ["var(--ink)", "var(--bg)"]).map((k) => [k, score(k)]), ok = tried.find((t) => t[1] >= min);
    const ink = ok ? ok[0] : tried.sort((a, b) => b[1] - a[1])[0][0]; if (key) { if (inkMemo.size > 400) inkMemo.clear(); inkMemo.set(key, ink); } return ink; };
  // a numeric fill: an opaque mix from a pale tint to the full hue, x in [-1, 1] (same as G.softFill)
  Charts.softFill = (x) => { const k = Math.pow(Math.min(1, Math.abs(x)), 0.85); if (k < 0.02) return "var(--d-mid)"; const s = x > 0 ? "pos" : "neg"; return `color-mix(in oklch, var(--fill-${s}-hi) ${(k * 100).toFixed(1)}%, var(--fill-${s}-lo))`; };
  Charts.scoreFill = (s) => (s == null ? "var(--na-bg)" : Charts.softFill(2 * s - 1));
  // the same ramps for the cells of a rows × columns view (heatmap, difference matrix, heat table), read from the tile
  // tokens (tokens.css "tiles"): unchanged in light, calm deep tiles in dark. tileMix: one hue mixed into the paper
  Charts.tileSoft = (x) => { const k = Math.pow(Math.min(1, Math.abs(x)), 0.85); if (k < 0.02) return "var(--tile-mid)"; const s = x > 0 ? "pos" : "neg"; return `color-mix(in oklch, var(--tile-${s}-hi) ${(k * 100).toFixed(1)}%, var(--tile-${s}-lo))`; };
  Charts.tileFill = (s) => (s == null ? "var(--tile-na)" : Charts.tileSoft(2 * s - 1));
  Charts.tileMix = (hue, pct, space = "oklab") => `color-mix(in ${space}, oklch(from ${hue} calc(l * var(--tile-l) + var(--tile-l0)) min(c, var(--tile-c)) h) ${pct}%, var(--paper))`;
  // the corner of a cell in a rows × columns view (heatmap, calendar), the same as SlimCells.r: tokens.css "cells"
  let cellTk = null;
  Charts.cellR = (w, h) => {
    if (!cellTk) { const cs = getComputedStyle(document.documentElement), n = (k, d) => { const v = parseFloat(cs.getPropertyValue(k)); return Number.isFinite(v) ? v : d; };
      cellTk = { k: n("--cell-r-k", 0.16), lo: n("--cell-r-min", 2), hi: n("--cell-r-max", 4) }; }
    const s = Math.min(w, h ?? w); return Math.round((s < 8 ? s * 0.25 : Math.max(cellTk.lo, Math.min(cellTk.hi, s * cellTk.k))) * 100) / 100; };
  // the shared cell hover for a chart's cells (SlimCells.hover, templates/effects/effects.js; o as there): one lifted
  // tile glides between them and the pinned card locks it on its cell. Without SlimCells: null, the cells keep their
  // own CSS hover. Every draw starts without it (chart.draw), so only the types that ask for it have it.
  Charts.cellHover = (c, o) => {
    const kit = window.SlimCells, chart = c.chart; if (!kit) return null;
    const eng = kit.hover(chart.plotEl, Object.assign({ lock: "host" }, o));
    chart._cellsEng = eng; chart._cellsSel = o.cells;
    if (!chart._cellsSub) chart._cellsSub = chart.onPin(() => { const e = chart._cellsEng, p = chart.pinState; if (!e) return;
      if (p && p.node && p.node.matches(chart._cellsSel)) e.lock(p.node); else e.unlock(); });
    return eng;
  };

  /* ---------------------------------------------------------------- tooltip card */
  // one card for every chart and every kit that borrows it: it follows the pointer beside the mark, sized to its content
  // (charts.css), stays in the window and hides on scroll. Moving on to the next mark, the same card glides there with
  // the new content; leaving a mark hides it only after a short grace, and the first card after a rest waits a moment,
  // so a pointer crossing a chart on its way elsewhere does not flash cards.
  const Tip = { el: null, on: false, vis: false, warm: -1e9, side: [1, 1], xy: null };
  const TIP_GRACE = 240, TIP_INTENT = 70, TIP_WARM = 450, TIP_GLIDE = 24;
  Tip.ensure = () => { if (!Tip.el || !Tip.el.isConnected) { Tip.el = document.createElement("div"); Tip.el.className = "ch-tip"; Tip.el.setAttribute("role", "tooltip"); document.body.appendChild(Tip.el); addEventListener("scroll", Tip.hide, true); } return Tip.el; };
  // the card's size is measured once per content change, so following the pointer never forces a layout. It keeps the
  // side of the pointer it is on while it fits there (no flip back and forth near an edge). With r (a mark's box) it
  // sits beside the box instead of over it.
  Tip.place = (x, y, r) => { const t = Tip.el; if (!t) return; if (!Tip.size) { const b = t.getBoundingClientRect(); Tip.size = [b.width, b.height]; }
    const [w, h] = Tip.size, W = innerWidth, H = innerHeight, cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    if (!r && Tip.near(x, y, w, h)) return;
    const bx = r || { left: x, right: x, top: y, bottom: y }, gx = r ? 10 : 14;
    const fits = [(v) => v >= 8 && v + w <= W - 8, (v) => v >= 8 && v + h <= H - 8];
    const wide = r && !fits[0](bx.right + gx) && !fits[0](bx.left - w - gx);
    const at = wide ? [() => bx.left, (s) => (s > 0 ? bx.bottom + 8 : bx.top - h - 8)]
      : [(s) => (s > 0 ? bx.right + gx : bx.left - w - gx), (s) => (r ? (bx.top + bx.bottom) / 2 - h / 2 : s > 0 ? y + 16 : y - h - 14)];
    const side = Tip.side.map((s, i) => (fits[i](at[i](s)) || !fits[i](at[i](-s)) ? s : -s)); Tip.side = side;
    Tip.put(cl(at[0](side[0]), 8, Math.max(8, W - w - 8)), cl(at[1](side[1]), 8, Math.max(8, H - h - 8))); };
  Tip.put = (px, py, jump) => { const t = Tip.el; px = Math.round(px); py = Math.round(py);
    const q = Tip.xy; Tip.xy = [px, py];
    if (jump) { t.classList.remove("ch-glide"); clearTimeout(Tip.gt); }
    else if (Tip.vis && q && Math.hypot(px - q[0], py - q[1]) > TIP_GLIDE && !Charts.reduced()) { t.classList.add("ch-glide"); clearTimeout(Tip.gt); Tip.gt = setTimeout(() => t.classList.remove("ch-glide"), 260); }
    t.style.transform = `translate(${px}px, ${py}px)`; };
  // the card never covers what it describes: Tip.show notes the hovered mark and the labels of its figure (every SVG
  // text; Sankey node names, slope end labels, tree leaves), and the card takes the spot beside the pointer that covers
  // the least of them and stays inside the figure (not over the block's foot text). It keeps its spot while that stays
  // clear, so it does not hop as the pointer moves
  Tip.ctx = null;
  Tip.note = (e, owner) => { const tg = e && e.target && e.target.nodeType === 1 ? e.target : null;
    const svg = tg ? (tg.ownerSVGElement || (tg.closest && tg.closest("svg"))) : null, fig = owner || svg;
    if (!fig || !fig.getBoundingClientRect) {
      // an HTML mark (a name in a tree list, a cell): the card keeps clear of the element it describes, inside its block
      const m = tg && tg.getBoundingClientRect ? tg.getBoundingClientRect() : null, blk = tg && tg.closest && tg.closest(".panel, .pg-panel, [data-block]");
      Tip.ctx = m && blk && m.width && m.width * m.height < 40000 ? { fig: blk, box: blk.getBoundingClientRect(), labs: [m], sy: scrollY, sx: scrollX, html: true } : null; return; }
    const box = (svg && fig.contains(svg) ? svg : fig).getBoundingClientRect(), labs = [];
    if (box.width * box.height < 12000) { Tip.ctx = null; return; }
    const texts = fig.querySelectorAll("text, .an-pill, .ch-note"); if (texts.length <= 600) texts.forEach((n) => { const b = n.getBoundingClientRect(); if (b.width && b.bottom > 0 && b.top < innerHeight) labs.push(b); });
    // the block's controls (a tree's search, zoom and rotate) weigh more than a label
    const blk = fig.closest && fig.closest(".panel, .pg-panel, [data-block]");
    if (blk) blk.querySelectorAll("button, input, select").forEach((n) => { const b = n.getBoundingClientRect(); if (b.width && b.bottom > 0 && b.top < innerHeight) labs.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom, k: 4 }); });
    const m = tg && tg !== svg && tg.getBoundingClientRect ? tg.getBoundingClientRect() : null;
    if (m && m.width * m.height < 40000) labs.push(m);
    Tip.ctx = { fig, box, labs, sy: scrollY, sx: scrollX }; };
  Tip.near = (x, y, w, h) => { const c = Tip.ctx;
    if (!c || !c.labs.length || !c.fig.isConnected || c.sy !== scrollY || c.sx !== scrollX) return false;
    const W = innerWidth, H = innerHeight, b = c.box, ov = (l, t, r) => Math.max(0, Math.min(l + w, r.right) - Math.max(l, r.left)) * Math.max(0, Math.min(t + h, r.bottom) - Math.max(t, r.top));
    const cover = (l, t) => c.labs.reduce((a, r) => a + ov(l, t, r) * (r.k || 1), 0), outside = (l, t) => w * h - ov(l, t, b);
    const prev = Tip.rel, cands = [];
    [x + 14, x - w - 14].forEach((l, i) => { for (let t = y - h - 48; t <= y + 48; t += 8) cands.push([l, t, i]); });
    [y + 22, y - h - 22].forEach((t) => cands.push([x - w / 2, t, 2]));
    let best = null;
    // over an HTML list the card keeps its side and only slides up or down (a side change there reads as a jump)
    const pick = (stay) => cands.forEach(([l, t, s]) => { if (l < 8 || l + w > W - 8 || t < 8 || t + h > H - 8 || (stay && s !== prev[0])) return;
      const dy = t - y, home = s === 2 ? 0 : Math.min(Math.abs(dy - 16), Math.abs(dy + h + 14));
      const keep = prev && prev[0] === s ? Math.abs(dy - prev[1]) * 0.6 : prev ? Math.max(4000, w * h * 0.5) : 0;
      const sc = cover(l, t) * 3 + outside(l, t) * 0.6 + home * 2 + keep + (s === 2 ? 400 : s === 1 ? 60 : 0);
      if (!best || sc < best[3]) best = [l, t, s, sc]; });
    pick(!!(c.html && prev)); if (!best) pick(false);
    if (!best) return false;
    // a card centred on the pointer that swaps above ↔ below would glide across the pointer: it jumps instead
    const flip = !!prev && (prev[0] !== best[2] || (best[2] === 2 && prev[1] > 0 !== best[1] > y));
    Tip.rel = [best[2], best[1] - y]; Tip.side = [best[2] === 1 ? -1 : 1, best[1] > y ? 1 : -1];
    Tip.put(best[0], best[1], flip); return true; };
  // a card lives in <body>, so it copies the series colours its chart actually paints (palette set, order, a scoped
  // theme): swatches, legend, end labels and lines then all read from one mapping
  const SCOPED = [...Array(Charts.PALETTE)].flatMap((_, i) => [`--ch-${i + 1}`, `--ch-ink-${i + 1}`]).concat(["--ch-base"]);
  Tip.scope = (card, owner) => { if (!owner || !owner.isConnected) { SCOPED.forEach((v) => card.style.removeProperty(v)); return; }
    const cs = getComputedStyle(owner); SCOPED.forEach((v) => { const x = cs.getPropertyValue(v).trim(); if (x) card.style.setProperty(v, x); else card.style.removeProperty(v); }); };
  Tip.show = (html, e, style, pal, owner) => { const t = Tip.ensure(), st = style || "card"; if (pal !== undefined && t.dataset.palette !== (pal || "")) t.dataset.palette = pal || ""; t.dataset.order = Charts.orderFor();
    if (!Tip.on || Tip.owner !== (owner || null)) { Tip.owner = owner || null; Tip.scope(t, Tip.owner); }
    const fresh = Tip.html !== html;
    if (fresh || t.dataset.style !== st) { t.innerHTML = html; t.dataset.style = st; Tip.html = html; Tip.size = null; }
    if (!Tip.vis) Tip.rel = null;
    if (e) { if (fresh || !Tip.ctx || !Tip.ctx.fig.contains(e.target)) Tip.note(e, owner); } else Tip.ctx = null;
    clearTimeout(Tip.ht); Tip.ht = 0;
    if (!Tip.on) { Tip.on = true; const hand = { el: t, warm: false }; document.dispatchEvent(new CustomEvent("slim-tip", { detail: hand }));
      // shown again while it is still fading out: it glides on from where it is instead of jumping across
      if (!Tip.vis && performance.now() - (Tip.offT || 0) > 160) Tip.xy = null;
      if (Tip.vis || hand.warm || performance.now() - Tip.warm < TIP_WARM || Charts.reduced()) { t.classList.add("on"); Tip.vis = true; }
      else { Tip.side = [1, 1]; clearTimeout(Tip.st); Tip.st = setTimeout(() => { if (Tip.on) { Tip.el.classList.add("on"); Tip.vis = true; } }, TIP_INTENT); } }
    if (e) Tip.place(e.clientX, e.clientY); };
  Tip.at = (html, rect, style) => { Tip.show(html, null, style); Tip.place(0, 0, rect); };
  // a hide called while the pointer leaves a mark, moves off it or enters something that is not a mark waits TIP_GRACE ms (a show in that time keeps the card
  // and glides it); any other hide (scroll, redraw, pin, a script), or one before the card has appeared, is immediate. Read from window.event so every kit
  // that borrows the card gets it unchanged.
  Tip.hide = () => { if (!Tip.el || !Tip.on) return; const ev = window.event;
    if (Tip.vis && ev && /^(pointer|mouse)(leave|out|move|over|enter)$/.test(ev.type)) { if (!Tip.ht) Tip.ht = setTimeout(Tip.off, TIP_GRACE); return; }
    Tip.off(); };
  Tip.off = () => { clearTimeout(Tip.ht); Tip.ht = 0; clearTimeout(Tip.st); if (!Tip.el || !Tip.on) return; Tip.el.classList.remove("on", "ch-glide"); Tip.on = Tip.vis = false; Tip.warm = Tip.offT = performance.now(); };
  // one hover card at a time across kits: another kit's card (controls' [data-k-tip], the gallery's [data-tip]) showing
  // hides this one at once, and this one showing hides theirs; a card taking over from a visible one shows at once
  document.addEventListener("slim-tip", (e) => { const d = e.detail; if (d.el !== Tip.el && Tip.on) { if (Tip.vis) d.warm = true; Tip.off(); } });
  Charts.tip = Tip;

  /* ---------------------------------------------------------------- pinned cards: click a mark, the card stays */
  // A pinned card sits in the page (it scrolls with it), takes the pointer so its text can be selected, copies a value
  // on click or the whole card with ⧉, and closes with ×, Esc, or a press outside it. Nothing in the chart moves.
  const PINS = new Set();
  const copyIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A1.5 1.5 0 0 1 6.5 5H15"/></svg>';
  const copyText = async (text, btn) => { try { await navigator.clipboard.writeText(text); } catch (e) { /* clipboard may be blocked; the tick still shows */ }
    if (btn) { btn.classList.add("ok"); setTimeout(() => btn.classList.remove("ok"), 1100); }
    if (root.G && root.G.toast) root.G.toast(Charts.t("Copied", "已复制")); };
  Tip.pin = (html, at, o = {}) => {
    const card = document.createElement("div");
    card.className = "ch-tip ch-pincard on"; card.dataset.style = o.style || "card"; card.dataset.palette = o.palette || "";
    card.setAttribute("role", "dialog"); card.setAttribute("aria-label", Charts.t("Pinned details", "固定的详情"));
    card.innerHTML = `<div class="ch-pin-tools"><button type="button" class="ch-pin-copy" title="${Charts.t("Copy all", "全部复制")}">${copyIcon}</button><button type="button" class="ch-pin-x" title="${Charts.t("Close (Esc)", "关闭（Esc）")}">×</button></div>${html}`;
    card.dataset.order = Charts.orderFor(); Tip.scope(card, o.owner);
    // a hint that says how to pin ("· Click to pin and copy") has done its job once the card is pinned
    card.querySelectorAll(".ch-tl, .ch-hint, .tr-tfoot").forEach((n) => { if (/^[·\s]*(click|点击)/i.test(n.textContent)) n.remove(); });
    document.body.appendChild(card);
    // values copy on click; the row's label goes along in "copy all"
    card.querySelectorAll("td.r").forEach((td) => { td.title = Charts.t("Click to copy", "点击复制"); td.onclick = () => copyText(td.textContent.trim(), td); });
    card.querySelector(".ch-pin-copy").onclick = (e) => copyText([card.querySelector(".ch-tt")?.textContent.trim(), ...[...card.querySelectorAll("tr")].map((tr) => [...tr.cells].map((c) => c.textContent.trim()).join("\t"))].filter(Boolean).join("\n"), e.currentTarget);
    let x, y;
    if (at && at.clientX != null && (at.clientX || at.clientY)) { x = at.clientX; y = at.clientY; } else { const r = at && at.getBoundingClientRect ? at.getBoundingClientRect() : at || { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 }; x = r.left + r.width / 2; y = r.top + r.height / 2; }
    const w = card.offsetWidth, h = card.offsetHeight;
    // beside the pointer, on the side that fits, in the spot covering least of: the mark itself, every panel heading in
    // view and the page's own title (a pinned card never sits on the next block's title) and o.avoid (labels its view
    // must keep visible)
    const heads = [...document.querySelectorAll(".ph-head, .pg-ph, h1, h2")].map((n) => n.getBoundingClientRect()).filter((r) => r.width && r.bottom > 0 && r.top < innerHeight);
    const own = at && (at.currentTarget || at).getBoundingClientRect ? (at.currentTarget || at).getBoundingClientRect() : null;
    const mark = own && own.width * own.height < 80000 ? own : { left: x - 6, right: x + 6, top: y - 6, bottom: y + 6 };
    const marks = o.owner && o.owner.querySelectorAll ? [...o.owner.querySelectorAll("[data-k]")] : [];
    // labels, keys, box plots, hint pills and the block's foot ("Answers", "Use it when") count three times a mark:
    // a pinned card goes to free space, never onto what names or explains the figure
    const blk0 = (o.owner && o.owner.closest && o.owner.closest(".panel, .pg-panel, [data-block]")) || null, rc = (n) => n.getBoundingClientRect();
    const keyEls = o.owner && o.owner.querySelectorAll ? [...o.owner.querySelectorAll("text, .c2-box, .an-pill, .ch-hint, .ch-legend > *, [data-legend] > *")].slice(0, 600) : [];
    const footEls = blk0 ? [...blk0.querySelectorAll(".g-usec, [class$='-use'], [class*='-use '], .ph-foot, .ph-body > p, .expl")] : [];
    const keys = keyEls.concat(footEls).map(rc).filter((r) => r.width && r.bottom > 0 && r.top < innerHeight).map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, k: 3 }));
    const avoid = [mark, ...heads, ...(marks.length <= 300 ? marks.map(rc) : []), ...keys, ...(o.avoid ? o.avoid() : [])], cover = (l, t) => avoid.reduce((a, r) => a + Math.max(0, Math.min(l + w, r.right) - Math.max(l, r.left)) * Math.max(0, Math.min(t + h, r.bottom) - Math.max(t, r.top)) * (r.k || 1), 0);
    let px = x + 14, py = y + 16; if (px + w > innerWidth - 8) px = x - w - 14; if (py + h > innerHeight - 8) py = y - h - 14;
    // free space first: every height beside the mark (right, left, centred over it), covering least, then inside the
    // mark's own block (not over the next one's content), then nearest
    const blkEl = ((at && at.currentTarget && at.currentTarget.closest) ? at.currentTarget : at && at.closest ? at : o.owner);
    const blk = blkEl && blkEl.closest && blkEl.closest(".panel, .pg-panel"), br = blk ? blk.getBoundingClientRect() : null;
    const outside = (l, t) => (br ? w * h - Math.max(0, Math.min(l + w, br.right) - Math.max(l, br.left)) * Math.max(0, Math.min(t + h, br.bottom) - Math.max(t, br.top)) : 0);
    if (cover(px, py) > 0) { let best = null;
      [[mark.right + 10, 0], [mark.left - w - 10, 30], [x + 14, 10], [x - w - 14, 40], [x - w / 2, 60]].forEach(([l, k]) => { if (l < 8 || l + w > innerWidth - 8) return;
        for (let t = 8; t + h <= innerHeight - 8; t += 6) { const s = cover(l, t) * 4 + outside(l, t) * 3 + Math.abs(t + h / 2 - y) + k; if (!best || s < best[2]) best = [l, t, s]; } });
      if (best) [px, py] = best; }
    card.style.left = Math.max(8, px) + scrollX + "px"; card.style.top = Math.max(8, py) + scrollY + "px";
    if (!Charts.reduced()) card.animate([{ opacity: 0, transform: "translateY(4px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: EASE });
    const pin = { card, owner: o.owner || null, close() { if (!PINS.has(pin)) return; PINS.delete(pin); card.remove(); if (o.onClose) o.onClose(); } };
    card.querySelector(".ch-pin-x").onclick = () => pin.close();
    if (window.Controls && Controls.own) Controls.own(card, blkEl || o.owner, () => pin.close());
    PINS.add(pin); Tip.hide();
    return pin;
  };
  Tip.unpinAll = () => [...PINS].forEach((p) => p.close());
  addEventListener("keydown", (e) => { if (e.key !== "Escape" || !PINS.size) return; const last = [...PINS].pop(); e.stopPropagation(); last.close(); }, true);
  // a press outside every pinned card closes it, except presses inside its own chart (the chart decides: another mark moves the pin)
  const within = (el, e) => !!el && (window.Controls && Controls.within ? Controls.within(el, e) : el.contains(e.target));
  addEventListener("pointerdown", (e) => { [...PINS].forEach((p) => { if (within(p.card, e) || within(p.owner, e)) return; p.close(); }); }, true);
  // a scroll inside a block that holds the chart would leave the card floating off its mark: close it
  addEventListener("scroll", (e) => { if (e.target === document || !e.target.contains) return; [...PINS].forEach((p) => { if (p.owner && e.target.contains(p.owner) && !p.card.contains(e.target)) p.close(); }); }, true);
  // a standard tooltip body: title, optional subtitle, rows [[swatchColor|null, label, value, emphasis?]]
  Charts.tipHTML = (title, rows = [], sub) => `<div class="ch-tt">${esc(title)}${sub ? ` <span class="ch-tl">· ${esc(sub)}</span>` : ""}</div>` + (rows.length ? `<table>${rows.map(([c, l, v, em]) => `<tr${em ? ' class="em"' : ""}><td>${c ? `<i class="ch-sw" style="background:${c}"></i>` : ""}${esc(l)}</td><td class="r">${esc(v)}</td></tr>`).join("")}</table>` : "");

  /* ---------------------------------------------------------------- selection (shared between charts) */
  // Charts.selection() -> { keys:Set, range, source, set(keys, {range, source}), clear(), has(k), active(), on(fn) }
  Charts.selection = () => {
    const subs = new Set();
    const sel = { keys: new Set(), range: null, source: null, label: "",
      set(keys, o = {}) { sel.keys = new Set(keys); sel.range = o.range || null; sel.source = o.source || null; sel.label = o.label || ""; subs.forEach((f) => f(sel)); },
      clear() { if (!sel.keys.size && !sel.range) return; sel.keys = new Set(); sel.range = null; sel.source = null; sel.label = ""; subs.forEach((f) => f(sel)); },
      toggle(k, o) { const n = new Set(sel.keys); n.has(k) ? n.delete(k) : n.add(k); sel.set(n, o); },
      has: (k) => sel.keys.has(k), active: () => sel.keys.size > 0,
      on(fn) { subs.add(fn); return () => subs.delete(fn); } };
    return sel;
  };

  /* ---------------------------------------------------------------- register and mount */
  // the chart mounted in a node (its .ch root, or any element that contains one)
  const REG = new WeakMap();
  // live resize: a chart lays out per frame when its last layout took under LIVE_MS and all of them fit in FRAME_MS
  const CAT_FONT = "500 12px Inter, system-ui, sans-serif";   // the font of category names (.ch-tk-cat)
  const LIVE_MS = 9, FRAME_MS = 12, LIVE_GAP = 70, BUDGET = { ts: 0, spent: 0 }, PTR = { down: false };
  addEventListener("pointerdown", () => (PTR.down = true), true);
  ["pointerup", "pointercancel"].forEach((t) => addEventListener(t, () => (PTR.down = false), true));
  Charts.of = (node) => (node ? REG.get(node.classList && node.classList.contains("ch") ? node : node.closest && node.closest(".ch") || node.querySelector && node.querySelector(".ch")) || null : null);
  Charts.register = (type, def) => { TYPES[type] = typeof def === "function" ? { draw: def } : def; };
  Charts.types = () => Object.keys(TYPES);
  Charts.has = (type) => !!TYPES[type];

  // what a draw sees: c = { chart, spec, data, svg, plot, axes, marks, over, defs, W, H, w, h, m, animate, reason, t, … }
  function Frame(chart, reason) {
    const spec = chart.spec, svg = chart.svg;
    // the root group and its five layers keep their identity from one drawing to the next (a live resize redraws many
    // times a second); their contents, attributes and own animations start afresh, as new ones would
    const LAY = ["ch-axes", "ch-under", "ch-marks", "ch-labels", "ch-over"];
    let keep = svg.querySelector(":scope > g.ch-g");
    if (keep && !LAY.every((k, i) => keep.children[i] && keep.children[i].getAttribute("class") === k)) keep = null;
    // axis groups too (axisX / axisY take them back in order), with their number labels keyed by text
    chart._axOld = keep ? [...keep.children[0].children].filter((n) => n.hasAttribute("data-ax")) : null;
    for (let n = svg.firstChild; n;) { const nx = n.nextSibling; if (n !== keep) svg.removeChild(n); n = nx; }
    if (keep) {
      const fresh = (g, cls) => { g.getAnimations().forEach((a) => a.cancel()); [...g.attributes].forEach((a) => a.name !== "class" && g.removeAttribute(a.name)); g.setAttribute("class", cls); };
      fresh(keep, "ch-g");
      [...keep.children].forEach((g, i) => { if (i < LAY.length) { fresh(g, LAY[i]); g.replaceChildren(); } else keep.removeChild(g); });
    }
    chart.plotEl.querySelectorAll(".ch-layer").forEach((n) => n.remove());
    const W = chart.size.W, H = chart.size.H;
    svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const c = { chart, spec, data: chart.data, svg, W, H, reason, id: chart.id,
      animate: reason === "first" && chart.intro && !Charts.reduced(), t: Charts.t, label: Charts.label, fmt: Charts.fmt, el, esc };
    if (spec.title || spec.desc) { el("title", { text: Charts.label(spec.title) }, svg); if (spec.desc) el("desc", { text: Charts.label(spec.desc) }, svg); }
    c.defs = el("defs", null, svg);
    if (keep) svg.appendChild(keep);
    c.root = keep || el("g", { class: "ch-g" }, svg);
    c.m = { t: 10, r: 12, b: 10, l: 10, ...(spec.margin || {}) };
    const mk = (cls) => (keep ? keep.children[LAY.indexOf(cls)] : el("g", { class: cls }, c.root));
    c.axes = mk("ch-axes"); c.under = mk("ch-under"); c.marks = mk("ch-marks"); c.labels = mk("ch-labels"); c.over = mk("ch-over");
    c.setMargins = (m) => { Object.assign(c.m, m); c.w = Math.max(10, W - c.m.l - c.m.r); c.h = Math.max(10, H - c.m.t - c.m.b); c.root.setAttribute("transform", `translate(${c.m.l},${c.m.t})`); return c; };
    c.setMargins({});
    c.uid = (p = "g") => `ch${chart.id}-${p}${++uid}`;
    Object.defineProperty(c, "series", { get: () => chart.series, enumerable: true });
    c.color = (k) => chart.colorOf(k); c.ink = (k) => chart.inkOf(k);
    c.hidden = (k) => chart.state.hidden.has(k);
    c.text = (x, y, s, o = {}) => { const t = el("text", { x: +x.toFixed(1), y: +y.toFixed(1), class: o.cls || "ch-lab", "text-anchor": o.anchor, "dominant-baseline": o.baseline, style: o.style, "data-s": o.s, text: s }, o.parent || c.labels);
      const full = s != null && CUT.get(String(s)); if (full) { t.setAttribute("data-full", full); el("title", { text: full }, t); }
      return t; };
    // a row's label in full: one line, or two balanced lines when the row is at least 26 px tall; only a label that two
    // lines can't hold is cut (with its full text on hover). o as for c.text (baseline central)
    c.textWrap = (x, y, s, max, font, rowH, o = {}) => {
      const full = String(s ?? ""), ls = Charts.wrapLines(full, max, font, rowH >= 26 ? 2 : 1), t = c.text(x, y, ls.length > 1 ? "" : ls[0], o);
      if (ls.length > 1) ls.forEach((p, j) => el("tspan", { x: +x.toFixed(1), dy: j ? 13 : -6.5, text: p }, t));
      if (ls.join(" ") !== full && ls.join("") !== full && !t.querySelector("title")) { t.setAttribute("data-full", full); el("title", { text: full }, t); }
      return t; };
    // pieces, each documented in README
    c.frame = (o) => frame(c, o);
    c.axisX = (s, o) => axisX(c, s, o); c.axisY = (s, o) => axisY(c, s, o);
    // data → plot pixels for layers over any chart (annotations): the scales frame() and the axes built, kept on
    // c.scales (a type that re-centres its bands sets them again); polar and laid-out types may replace c.toPixel
    c.scales = {};
    c.toPixel = (d) => toPixel(c, d);
    c.gradient = (color, o) => gradient(c, color, o);
    // a bar's fill: a gradient along the bar's own length (dir = where the value grows), palest at its stem (the end
    // tone mixed into the paper at --bar-stem) and fullest at its value end. Tone "fresh" (default, user's pick): the
    // value end is the colour lifted toward white, light and calm, never glassy; tone "deeper" (spec.tone) when a
    // reader asks for stronger fills: the full colour. The gradient is in the bar's own box, so bars of one colour
    // share it and each still fades over its own length.
    const barFills = new Map();
    const deeper = spec.tone === "deeper";
    // o.raw: the colour is already the value end's tone (a kit's own pale fill), used as it is
    c.barFill = (color, dir = "up", o) => {
      if (typeof o === "number") noteGrade();
      const raw = !!(o && o.raw), end = deeper || raw ? color : `color-mix(in srgb, ${color} 78%, white)`;
      if (spec.barGradient === false) return end; const k = color + dir + (raw ? "=" : ""); if (barFills.has(k)) return barFills.get(k);
      const id = c.uid("bf"), v = { up: [0, 1, 0, 0], down: [0, 0, 0, 1], right: [0, 0, 1, 0], left: [1, 0, 0, 0] }[dir] || [0, 1, 0, 0];
      const g = el("linearGradient", { id, x1: v[0], y1: v[1], x2: v[2], y2: v[3], "data-bar-fade": dir }, c.defs);
      el("stop", { offset: 0, style: `stop-color:color-mix(in oklab, ${end} var(--bar-stem, 42%), var(--paper))` }, g);
      el("stop", { offset: 1, style: `stop-color:${end}` }, g);
      const u = `url(#${id})`; barFills.set(k, u); return u; };
    // one bar, drawn the one way (see "one set of bar principles"): o = { x, y, w, h, dir "up"|"down"|"right"|"left"
    // (where the value grows, away from the stem), ends "end" (default: the value end only) | "none" (a segment inside
    // a stack) | "all", r (the corner; default Charts.barR of the thickness), color, cls, s, glide, delay, dur, grow
    // (false: no entry), flat (one plain fill: only where a fade would mislead), fill (an explicit fill), style }.
    // Returns the path (empty for a zero bar).
    c.bar = (parent, o) => {
      const dir = o.dir || "up", thick = dir === "up" || dir === "down" ? o.w : o.h;
      if (o.grade != null) noteGrade();
      const d = Charts.barPath(o.x, o.y, o.w, o.h, { dir, ends: o.ends || spec.ends || "end", r: o.r ?? Charts.barR(thick) });
      const col = o.color || c.color(null), fill = o.fill || (o.flat ? col : c.barFill(col, dir));
      const n = el("path", { d, class: "ch-bar" + (o.cls ? " " + o.cls : ""), style: `fill:${fill}${o.style ? ";" + o.style : ""}`, "data-s": o.s, "data-glide": o.glide, "data-dir": dir }, parent);
      if (d && o.grow !== false) reveal(c, n, { dir: { up: "y", down: "-y", right: "x", left: "-x" }[dir], delay: o.delay, dur: o.dur });
      return n; };
    c.glow = (o) => glowFilter(c, o);
    c.legend = (items, o) => chart.setLegend(items, o);
    c.mark = (node, o) => mark(c, node, o);
    c.nearest = (items, o) => nearest(c, items, o);
    /* A dotted reference line (plans, targets, the Pareto frontier) in the house style: J on #/linestyle,
       round dots in a source → target gradient (o.to; one colour reads as plain round dots), o.pattern "dash" for short
       dashes. Drawn by SlimLines.line when the page has it: still at rest, drifting slowly only while the chart is
       hovered (one shared ticker, never a CSS dash animation). Without it the path keeps the plain .dotted look.
       Call it after the path is in its layer and before the points above it. */
    c.dotLine = (path, o = {}) => {
      const SL = root.SlimLines;
      if (!SL) { path.classList.add("dotted"); return null; }
      // lines from an earlier draw are gone from the DOM: let the shared ticker forget them
      chart._ln = (chart._ln || []).filter((q) => (q.g.isConnected ? true : (q.inst.destroy(), false)));
      const inst = SL.line(path, { style: (SL.PICK && SL.PICK.line) || "J", color: o.color || "var(--accent-fill)", to: o.to, pattern: o.pattern, width: o.width });
      chart._ln.push({ inst, g: path.nextSibling });
      if (!chart._lnHover && spec.motion !== "none") chart._lnHover = SL.hoverDrift(chart.el);
      return inst; };
    c.crosshair = (o) => crosshair(c, o);
    c.brushX = (s, o) => brushX(c, s, o);
    c.drawIn = (node, o) => drawIn(c, node, o);
    c.reveal = (node, o) => reveal(c, node, o);
    c.pop = (node, o) => pop(c, node, o);
    c.fade = (node, o) => fade(c, node, o);
    c.ambient = (node, kind) => { if (kind && !Charts.reduced() && spec.motion !== "none") node.classList.add(/^(drift|breathe|float)$/.test(kind) ? "ch-" + kind : kind); };
    // a separate SVG layer under the chart, for marks that move on their own (a floating shade): the browser can move
    // a whole layer on the compositor, so ambient motion costs no repaint of the chart. Returns its plot group.
    c.layer = (cls = "") => { const L = document.createElementNS(NS, "svg"); L.setAttribute("class", "ch-layer " + cls); L.setAttribute("width", W); L.setAttribute("height", H); L.setAttribute("viewBox", `0 0 ${W} ${H}`); L.setAttribute("aria-hidden", "true");
      chart.plotEl.insertBefore(L, svg); const d = el("defs", null, L), g = el("g", { transform: `translate(${c.m.l},${c.m.t})`, "clip-path": c._clip }, L); g.defs = d; g.svg = L; return g; };
    c.term = (node, term) => { if (term) { node.setAttribute("data-term", term); node.classList.add("ch-term"); } return node; };
    // a short line above the plot saying what the chart did with this data ("12 series: hover one to light it")
    c._notices = [];
    c.notice = (en, zh) => { c._notices.push(Charts.t(en, zh)); };
    // ask for a taller plot (it scrolls inside the block): rows that need a minimum height each
    c.grow = (H) => { c._growH = Math.max(c._growH || 0, H); };
    // say how much plot height the drawing leaves unused (a short list kept at its calm pitch): data-spare-h, which a
    // board that sizes blocks to their content may take back (page.js)
    c.spare = (h) => { c._spareH = Math.max(c._spareH || 0, h); };
    // one left-to-right reveal for every mark in a group: cheaper than a mask per line, and right for x-ordered lines
    c.sweep = (node, o = {}) => reveal(c, node, { dir: "x", dur: o.dur ?? 1100, delay: o.delay ?? 0 });
    c.note = (msg) => { const fo = el("text", { x: c.w / 2, y: c.h / 2, class: "ch-empty", "text-anchor": "middle", text: msg }, c.over); return fo; };
    // an empty view says so in one house line; spec.empty ({ en, zh }) says what will appear and when instead
    c.empty = (en, zh) => c.note(chart.spec.empty ? Charts.label(chart.spec.empty) : Charts.t(en || "No values to show yet", zh || "还没有可显示的数值"));
    c.place = (items, o) => placeLabels(c, items, o);
    // a circular figure that may turn (spec.rotate, with templates/effects/rotate.js loaded): o = Rotate's bind options
    // in plot units ({ cx, cy, figure, labels, grab, hold, column }); the controls sit in the chart's header row
    c.rotate = (o) => {
      const R = root.Rotate, rs = spec.rotate; if (!R || !rs) return null;
      if (!chart._rot) { const ro = typeof rs === "object" ? rs : {};
        chart._rot = R.attach({ key: ro.key || `chart:${spec.type}:${Charts.label(spec.title) || ""}`, controls: ro.controls || chart.topEl, speed: ro.speed });
        chart.onPin((k) => (k == null ? chart._rot.release("pin") : chart._rot.hold("pin"))); }
      return chart._rot.bind({ svg, frame: c.root, bounds: [-c.m.l, -c.m.t, c.w + c.m.r, c.h + c.m.b], ...o });
    };
    return c;
  }

  /* ---------------------------------------------------------------- labels in free space
     c.place([{ x, y, r, text, s, prio, dirs, bounds }], { cls, font, max, density, obstacles, leader, notice, reach }) puts each label,
     highest prio first, at the nearest spot around its anchor (8 directions, growing distance; item.dirs lists the
     preferred ones first, e.g. ["se", "e"]; bounds [x0, y0, x1, y1] replaces the plot box) whose box clears every mark, sampled line, text and earlier label by 3 px and
     stays in the plot. A spot more than 12 px out gets a thin leader, and a leader may not cross a line or a mark. A label
     with no free spot is left to its tooltip. Density threshold: at most `max` labels (default one per 9,000 px² of plot)
     and labels covering at most `density` (default 12%) of the plot; the rest go to hover, and a notice says how many. */
  const f2 = (v) => +v.toFixed(1);
  const DIRS = { n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0], nw: [-1, -1] };
  function placeLabels(c, items, o = {}) {
    const font = o.font || "600 11px Inter", H = 13, pad = 3, boxes = [], pts = [];
    const layers = [c.marks, c.labels, c.under, c.over, c.axes];
    const boxOf = (n) => { let b; try { b = n.getBBox(); } catch (e) { return null; } let x = b.x, y = b.y;
      for (let p = n; p && !layers.includes(p); p = p.parentNode) { const t = p.transform && p.transform.baseVal && p.transform.baseVal.consolidate(); if (t) { x += t.matrix.e; y += t.matrix.f; } }
      return { x, y, w: b.width, h: b.height }; };
    // what is drawn: lines as points every 5 px, marks and texts as boxes (big fills such as areas and bands are skipped)
    const curves = new Set([...c.marks.querySelectorAll(".ch-line"), ...(o.paths || [])]);
    curves.forEach((p) => { try { const n = p.getTotalLength(), k = Math.min(600, Math.max(1, Math.ceil(n / 3))), b0 = boxOf(p), bb = p.getBBox(); for (let i = 0; i <= k; i++) { const q = p.getPointAtLength((n * i) / k); pts.push([q.x + b0.x - bb.x, q.y + b0.y - bb.y]); } } catch (e) { /* no length */ } });
    c.under.querySelectorAll("line").forEach((l) => { const x1 = +l.getAttribute("x1"), y1 = +l.getAttribute("y1"), x2 = +l.getAttribute("x2"), y2 = +l.getAttribute("y2"), k = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 5); for (let i = 0; i <= k; i++) pts.push([x1 + ((x2 - x1) * i) / k, y1 + ((y2 - y1) * i) / k]); });
    c.marks.querySelectorAll(":scope > *, :scope > g > *").forEach((n) => { if (n.matches(".ch-line, g:not(.ch-mark)") || (n.tagName === "g" && !n.classList.contains("ch-mark"))) return; const b = boxOf(n); if (b && b.w * b.h < c.w * c.h * 0.2) boxes.push(b); });
    [c.labels, c.under, c.over].forEach((L) => L.querySelectorAll("text").forEach((t) => { const b = boxOf(t); if (b && b.w) boxes.push(b); }));
    c.axes.querySelectorAll("text.ch-at").forEach((t) => { const b = boxOf(t); if (b && b.w) boxes.push(b); });
    (o.obstacles || []).forEach((b) => (Array.isArray(b) ? pts.push(b) : boxes.push(b)));
    const hits = (b, B = [0, 0, c.w, c.h]) => b.x < B[0] || b.y < B[1] || b.x + b.w > B[2] || b.y + b.h > B[3]
      || boxes.some((q) => b.x < q.x + q.w + pad && q.x < b.x + b.w + pad && b.y < q.y + q.h + pad && q.y < b.y + b.h + pad)
      || pts.some(([px, py]) => px > b.x - pad && px < b.x + b.w + pad && py > b.y - pad && py < b.y + b.h + pad);
    const crosses = (x0, y0, x1, y1, self) => { const L = Math.hypot(x1 - x0, y1 - y0), k = Math.ceil(L / 3);
      for (let i = 1; i < k; i++) { const x = x0 + ((x1 - x0) * i) / k, y = y0 + ((y1 - y0) * i) / k;
        if (pts.some(([px, py]) => Math.abs(px - x) < 2 && Math.abs(py - y) < 2) || boxes.some((q) => q !== self && x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h)) return true; } return false; };
    // a view moved by hand names only what it shows
    const inView = (it) => !c.chart._view || (it.x >= 0 && it.x <= c.w && it.y >= 0 && it.y <= c.h);
    const list = items.map((it, i) => ({ ...it, i, w: Charts.measure(it.text, font) + 4 })).filter(inView).sort((a, b) => (b.prio || 0) - (a.prio || 0) || a.i - b.i);
    const max = o.max ?? Math.max(3, Math.floor((c.w * c.h) / 9000)), budget = (o.density ?? 0.12) * c.w * c.h;
    let area = 0; const placed = [], dropped = [];
    // the same labels at the same anchors in a chart of the same size get the same spots as last time: a redraw after
    // a control change, a theme switch or a rail fold that comes back to this size never moves a label (what else is
    // on screen at that moment, a fading mark or an old notice, cannot nudge it)
    const memo = c.chart && o.memo !== false ? (c.chart._placeMemo || (c.chart._placeMemo = new Map())) : null;
    const mk = [Math.round(c.w), Math.round(c.h), o.cls || "", font, ...items.map((it) => `${it.text}@${Math.round(it.x)},${Math.round(it.y)}`)].join("|");
    const prev = memo && memo.get(mk), rec = new Map();
    list.forEach((it) => {
      if (placed.length >= max || area + it.w * H > budget) return dropped.push(it);
      const r = it.r || 0, own = boxes.find((q) => Math.abs(q.x + q.w / 2 - it.x) < 1 && Math.abs(q.y + q.h / 2 - it.y) < 1) || null;
      const order = [...(it.dirs || []), "n", "ne", "e", "se", "s", "sw", "w", "nw"].filter((d, k, a) => a.indexOf(d) === k);
      let best = prev ? prev.get(it.i) || null : null;
      if (!prev) for (const d of [4, 9, 16, 26, 40, 58, 80, 110, 145, 190].filter((v) => v <= (o.reach || 80))) { for (const k of order) { const [dx, dy] = DIRS[k], u = dx && dy ? 0.71 : 1, ax = it.x + dx * (r + d) * u, ay = it.y + dy * (r + d) * u;
        const b = { x: dx > 0 ? ax : dx < 0 ? ax - it.w : ax - it.w / 2, y: dy < 0 ? ay - H : dy > 0 ? ay : ay - H / 2, w: it.w, h: H };
        if (hits(b, it.bounds)) continue;
        const far = d > 12 && o.leader !== false, ex = Math.max(b.x, Math.min(it.x, b.x + b.w)), ey = Math.max(b.y, Math.min(it.y, b.y + b.h)), len = Math.hypot(ex - it.x, ey - it.y) || 1;
        if (far && crosses(it.x + ((ex - it.x) / len) * (r + 2), it.y + ((ey - it.y) / len) * (r + 2), ex, ey, own)) continue;
        best = { b, far, ex, ey, len }; break; } if (best) break; }
      rec.set(it.i, best);
      if (!best) return dropped.push(it);
      boxes.push(best.b); area += it.w * H;
      const t = c.text(best.b.x + 2, best.b.y + H / 2, it.text, { cls: o.cls || "ch-val", baseline: "central", s: it.s });
      if (it.ink) t.style.fill = it.ink;
      let lead = null;
      // a placed leader is an obstacle too: later labels and leaders keep off it
      if (best.far) { const x0 = it.x + ((best.ex - it.x) / best.len) * (r + 2), y0 = it.y + ((best.ey - it.y) / best.len) * (r + 2), k = Math.ceil(best.len / 4); for (let i = 0; i <= k; i++) pts.push([x0 + ((best.ex - x0) * i) / k, y0 + ((best.ey - y0) * i) / k]); }
      if (best.far) lead = el("line", { x1: f2(it.x + ((best.ex - it.x) / best.len) * (r + 2)), y1: f2(it.y + ((best.ey - it.y) / best.len) * (r + 2)), x2: f2(best.ex), y2: f2(best.ey), class: "ch-flead", "data-s": it.s }, c.labels);
      placed.push({ ...it, node: t, lead, box: best.b });
    });
    if (memo && !prev) { memo.set(mk, rec); if (memo.size > 8) memo.delete(memo.keys().next().value); }
    if (dropped.length && o.notice !== false && !c.chart._view) c.notice(`${dropped.length} more name${dropped.length > 1 ? "s" : ""} on hover (no free space beside ${dropped.length > 1 ? "them" : "it"})`, `另有 ${dropped.length} 个名称在悬停时显示（旁边没有空位）`);
    return { placed, dropped };
  }

  Charts.mount = (host, spec) => {
    const def = TYPES[spec.type];
    if (!def) throw new Error(`Charts: unknown type "${spec.type}". Known: ${Object.keys(TYPES).join(", ")}`);
    const chart = { id: ++uid, spec: { ...(def.defaults || {}), ...spec }, def, data: spec.data, host, state: { hidden: new Set(), pinned: null, focus: null }, size: { W: 0, H: 0 }, intro: spec.intro !== false, introDone: spec.intro === false, prevPos: null };
    chart.selection = spec.selection || Charts.selection();
    const S0 = chart.spec;
    const rootEl = document.createElement("div");
    rootEl.className = "ch" + (S0.className ? " " + S0.className : "");
    rootEl.setAttribute("role", "figure");
    if (S0.title) rootEl.setAttribute("aria-label", Charts.label(S0.title));
    if (S0.tooltipStyle) rootEl.dataset.tip = S0.tooltipStyle;
    rootEl.innerHTML = `<div class="ch-top"><div class="ch-legend" role="list"></div><span class="ch-selchip" hidden></span></div><div class="ch-plot"><svg class="ch-svg" xmlns="${NS}" role="img" focusable="false"></svg></div>`
      + (S0.download === false ? "" : `<button type="button" class="ch-dl" aria-label="${Charts.t("Download", "下载")}" title=""><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button>`);
    host.appendChild(rootEl);
    chart.el = rootEl; chart.plotEl = rootEl.querySelector(".ch-plot"); chart.svg = rootEl.querySelector("svg"); chart.legendEl = rootEl.querySelector(".ch-legend"); chart.topEl = rootEl.querySelector(".ch-top");
    // Order on by default: a bar chart of 3+ categories draws Charts.sortControl at the right of its top row (before the
    // first draw, so the plot is measured with it), so every bar chart offers it in the same place; spec.sort: false
    // (bins, steps: the order is the meaning) or spec.sortControl: false leaves it out, a page's own Charts.sortControl replaces it
    if (SORT_AUTO.has(S0.type) && S0.sort !== false && S0.sortControl !== false) {
      const ck = S0.cat || "label", n = new Set((Array.isArray(S0.data) ? S0.data : []).map((d) => (typeof ck === "function" ? ck(d) : d[ck]))).size;
      if (n >= 3) { chart._sortAuto = Charts.sortControl(chart.topEl, { chart, set: (p) => chart.api.set(p) }, { auto: true }); chart._sortAuto.el.classList.add("ch-sort-auto"); }
    }
    // a heatmap's Order is the number matrix's (Original order · Highest first · A to Z), in the same place
    if (S0.type === "heatmap" && S0.sortControl !== false && Charts.heatOrderable && Charts.heatOrderable(S0)) {
      chart._sortAuto = Charts.sortControl(chart.topEl, { chart, set: (p) => chart.api.set(p) }, { auto: true, orders: ["", "desc", "name"] }); chart._sortAuto.el.classList.add("ch-sort-auto"); }
    if (S0.height) rootEl.style.height = typeof S0.height === "number" ? S0.height + "px" : S0.height;
    if (S0.aspect) rootEl.style.setProperty("--ch-aspect", S0.aspect);
    if (S0.title) chart.svg.setAttribute("aria-label", Charts.label(S0.title));

    // series and their colours: spec.series = [{ key, label, color?, ink? }] (colour by order otherwise)
    chart.setSeries = (list) => { chart.series = (list || []).map((s, i) => (typeof s === "object" ? { ...s } : { key: s, label: s })).map((s, i) => ({ ...s, i })); chart.sIndex = new Map(chart.series.map((s) => [String(s.key), s])); chart.enc = encOf(chart); };
    chart.setSeries(S0.series);
    // a key that is no series but a semantic name ("reject") or a CSS colour (var(--v-reject)) paints in it: colorBy(d) may return either
    const semLike = (k) => typeof k === "string" && (!!Charts.SEM[k] || /^(var\(|#|rgb|hsl|oklch|color-mix)/.test(k));
    const single = (k) => chart.enc && chart.enc.mode === "single", quiet = (k) => chart.enc && chart.enc.quiet.has(String(k));
    // a series not in the page map, beside series that are, takes the chart's next slot none of them holds
    const keyed = () => chart.spec.colorKeys !== false && KEYS.size > 0 && chart.series.some((x) => KEYS.has(String(x.key)));
    const slot = (k, s) => { if (chart.spec.colorKeys === false || k == null || k === "_" || (!s && semLike(k))) return null;
      const ks = s || KEYS.has(String(k)) ? Charts.keySlot(k) : null; if (ks != null || !s || !keyed()) return ks;
      const held = new Set(chart.series.map((x) => KEYS.get(String(x.key))).filter((v) => v != null && v < 100).map((v) => v % Charts.PALETTE));
      const free = [...Array(Charts.PALETTE).keys()].filter((i) => !held.has(i)), rest = chart.series.filter((x) => !KEYS.has(String(x.key)));
      return free.length ? free[rest.indexOf(s) % free.length] : null; };
    chart.colorOf = (k) => { const s = chart.sIndex.get(String(k)); if (s && s.color) return Charts.semColor(s.color); const ks = slot(k, s); if (ks != null) return Charts.color(ks); if (s && single()) return chart.spec.color ? Charts.semColor(chart.spec.color) : "var(--accent-fill)"; if (s && quiet(k)) return "var(--enc-quiet, var(--ch-base))"; if (s) return Charts.color(s.i); if (k == null || k === "_") return chart.spec.color ? Charts.semColor(chart.spec.color) : "var(--accent-fill)"; if (semLike(k)) return Charts.semColor(k); return Charts.color(typeof k === "number" ? k : 0); };
    chart.inkOf = (k) => { const s = chart.sIndex.get(String(k)); if (s && s.ink) return s.ink.startsWith("var") ? s.ink : `var(${s.ink})`; if (s && s.color) return Charts.semInk(s.color); const ks = slot(k, s); if (ks != null) return Charts.ink(ks); if (s && single()) return chart.spec.color ? Charts.semInk(chart.spec.color) : "var(--accent)"; if (s && quiet(k)) return "var(--ink-2)"; if (s) return Charts.ink(s.i); if (typeof k === "string" && Charts.SEM[k]) return Charts.semInk(k); if (chart.spec.color) return Charts.semInk(chart.spec.color); return "var(--accent)"; };

    /* drawing */
    let drawn = false;
    chart.draw = (reason = "redraw", pointFrom) => {
      if (!chart.size.W) return;
      if (!chart._grown && chart.measured) chart.size = { ...chart.measured };
      chart.pal = Charts.resolvePalette(chart.spec.palette, rootEl); rootEl.dataset.palette = chart.pal;
      const ord = Charts.orderFor(chart.spec); if (ord && ord !== "A") rootEl.dataset.order = ord; else delete rootEl.dataset.order; LIVE.add(chart);
      const restore = chart.spec.keepPointPin && chart.pinState?.node?.hasAttribute("data-point-id") ? chart.pinState.key : null;
      if (restore == null && chart.pinState && !chart._grown && !chart._refit) chart.unpin();
      if (chart._cellsEng) { chart._cellsEng.destroy(); chart._cellsEng = null; }
      const topH0 = chart._grown || chart._refit ? null : chart.topEl.offsetHeight;
      // only this chart's own hover card: the shared card may be up for a [data-tip] or another chart
      if (Tip.owner === rootEl) Tip.hide();
      // positions of glide-able marks before the redraw, so an update (re-sort, filter) can glide instead of regrow
      const prev = reason === "update" ? snapshot(chart.svg) : null;
      const points = pointFrom ?? (reason === "update" || reason === "redraw" ? pointPositions(chart.svg) : null);
      autoFields();
      const c = Frame(chart, reason);
      chart.frame = c; chart.marks = []; chart.lockHint = null;
      let failed = false;
      if (chart._rot) chart._rot.unbind();
      try { chart.def.draw(c); } catch (err) { failed = true; console.error(err); c.note("Chart error: " + err.message); }
      if (!failed && Array.isArray(chart.data) && !chart.data.length && !chart.marks.length && !c.over.querySelector(".ch-empty")) c.empty();
      Charts.fewRemap(chart, keyed() ? 0 : chart.enc ? chart.enc.hues : (chart.legendItems || []).length);
      // a type that needs more height than the block has (40 bars, 30 rows) gets it and the plot scrolls
      // the extra height is stated too, so a board that grows blocks to fit can give it (gallery.js fitSmall)
      if (c._growH && c._growH > chart.size.H + 1 && !chart._grown) { rootEl.dataset.growH = Math.ceil(c._growH - chart.size.H); chart._grown = true; chart.size = { W: chart.size.W, H: Math.ceil(c._growH) }; chart.draw(reason); chart._grown = false; return; }
      if (!chart._grown) delete rootEl.dataset.growH;
      const spareH = Math.max(c._spareH || 0, chart._aspectSpare || 0);
      if (spareH > 4) rootEl.dataset.spareH = Math.floor(spareH); else delete rootEl.dataset.spareH;
      if (!failed) fieldCheck(c);
      chart.notices = c._notices;
      chart.topEl.querySelectorAll(".ch-notice").forEach((n) => n.remove());
      c._notices.forEach((t) => chart.topEl.insertAdjacentHTML("beforeend", `<span class="ch-notice">${esc(t)}</span>`));
      if (c._notices.length) chart.topEl.classList.remove("empty");
      if (prev) glide(chart.svg, prev);
      chart.applyFocus(); chart.applySelection(); chart.wireKeys();
      drawn = true;
      // the legend and notices sit above the plot: if they changed height, the plot did too. Measure it now and draw
      // once more in this same frame, instead of drawing again 140 ms later when the observer notices
      if (topH0 != null && chart.topEl.offsetHeight !== topH0) { const s2 = measure(); if (s2 && (!chart.measured || s2.W !== chart.measured.W || s2.H !== chart.measured.H)) { chart.measured = s2; chart.size = { ...s2 }; chart._refit = true; chart.draw(reason, points); chart._refit = false; return; } }
      if (restore != null) {
        const n = chart.marks.find(({ node }) => node.getAttribute("data-point-id") === restore)?.node;
        if (n) chart.pin(n);
        else chart.unpin();
      }
      if (points?.size) glidePoints(chart.svg, points);
      shortfall();
      if (chart.spec.onDraw) chart.spec.onDraw(c);
    };
    /* field names a spec leaves out: rows { cat, by, value } read as they look (cat when rows have no label, by when they
       have a by field). A field the spec names that no row has, or rows that draw no mark, warn once in the console. */
    chart._auto = new Set();
    const rowsOf = () => (Array.isArray(chart.data) ? chart.data : []).filter((d) => d && typeof d === "object");
    const autoFields = () => {
      const r0 = rowsOf()[0], S = chart.spec, t = S.type;
      const want = { cat: AUTO_CAT.test(t) && r0 && !("label" in r0) && "cat" in r0, by: AUTO_BY.test(t) && r0 && "by" in r0 };
      Object.keys(want).forEach((f) => {
        if (S[f] != null && !chart._auto.has(f)) return;
        if (want[f]) { S[f] = f; chart._auto.add(f); } else if (chart._auto.has(f)) { delete S[f]; chart._auto.delete(f); }
      });
    };
    const fieldCheck = (c) => {
      const data = chart.data, rows = rowsOf(), S = chart.spec;
      const n = Array.isArray(data) ? data.length : data && typeof data === "object" ? Object.values(data).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0) : 0;
      if (!n) return;
      const ttl = Charts.label(S.title), who = `Charts: the ${S.type} chart${ttl ? ` "${ttl}"` : ""}`;
      const has = rows.length ? Object.keys(rows[0]).slice(0, 12).join(", ") : "";
      const warn = (msg) => { chart._warned = chart._warned || new Set(); if (chart._warned.has(msg)) return; chart._warned.add(msg); console.warn(msg); };
      if (rows.length) {
        const dflt = AUTO_CAT.test(S.type);
        const named = [["cat", S.cat ?? (dflt ? "label" : null)], ["by", S.by], ["value", S.value ?? (dflt ? "value" : null)], ["x.field", S.x && S.x.field], ["y.field", S.y && S.y.field]].filter(([, f]) => typeof f === "string");
        const miss = named.filter(([, f]) => !rows.some((d) => f in d));
        if (miss.length) warn(`${who} reads ${miss.map(([k, f]) => `${k}: "${f}"${S[k] == null ? " (the default)" : ""}`).join(", ")}, but no row has ${miss.length > 1 ? "these fields" : "that field"} (rows have: ${has}). Name the fields your rows use.`);
      }
      const drew = chart.marks.length || c.marks.childElementCount || chart.plotEl.querySelector("canvas");
      if (drew) return;
      let why = "";
      if (rows.length && typeof S.by === "string" && chart.series.length) {
        const vals = [...new Set(rows.map((d) => String(d[S.by])))], keys = chart.series.map((s) => String(s.key));
        if (!keys.some((k) => vals.includes(k))) why = ` Its series keys (${keys.slice(0, 6).join(", ")}) match none of the "${S.by}" values in the rows (${vals.slice(0, 6).join(", ")}).`;
      } else if (rows.length && S.series && S.by == null && AUTO_BY.test(S.type)) why = ` It has series but no by: name the row field that holds the series key (by: "…").`;
      const read = ["cat", "by", "value"].filter((k) => S[k] != null).map((k) => `${k} ${typeof S[k] === "string" ? `"${S[k]}"` : "(a function)"}`).join(", ");
      warn(`${who} has ${n} row${n > 1 ? "s" : ""} but drew no marks.${why}${read ? ` Fields read: ${read}.` : ""}${has ? ` Rows have: ${has}.` : ""}`);
    };
    /* the height drawn over what the plot has (the type's floor, data-need-h, or a type that grew to fit, data-grow-h):
       chart.short, a bubbling "ch:short" event (Page.panel({ grow: true }) grows by it), and in a page-starter block
       with a fixed height one console warning naming the height the block needs */
    const shortfall = () => {
      const need = Math.round(chart.size.H - chart.plotEl.clientHeight); chart.short = need > 2 ? need : 0;
      if (!chart.short) return;
      rootEl.dispatchEvent(new CustomEvent("ch:short", { bubbles: true, detail: { need, chart } }));
      const body = host.closest && host.closest(".pg-body");
      if (!body || body.classList.contains("pg-grow") || chart._warnedShort) return;
      clearTimeout(chart._shortT);
      chart._shortT = setTimeout(() => { const n = chart.short; if (!n || !rootEl.isConnected || chart._warnedShort) return; chart._warnedShort = true;
        const ttl = (body.parentElement.querySelector(":scope > .pg-ph h2") || {}).textContent || "";
        console.warn(`Charts: the ${chart.spec.type} chart${ttl ? ` in "${ttl}"` : ""} needs ${n} px more height than its block gives (plot ${chart.plotEl.clientHeight} px, drawn ${chart.size.H} px), so its plot scrolls or its axis is cut. Give the block at least ${body.clientHeight + n} px, or Page.panel(…, { height, grow: true }).`); }, 1200);
    };

    /* following the block live: during a drag a chart whose last layout took under LIVE_MS lays out again once per frame
       (while all charts together stay inside one frame's budget); a dearer one scales its last drawing down to the new
       box, so it is never wider than its shrinking panel, and lays out when the size has been still ~140 ms */
    // the narrowest board block is 240 px (a third of a 1280 window is ~310), so a plot under 200 px is the only one that scrolls
    // minW may be a function of the spec: a table-like type asks for the width its whole labels need
    const MINH = S0.minH || 160 + 36;
    const measure = () => {
      let W = chart.plotEl.clientWidth, H = chart.plotEl.clientHeight;
      if (!W) return null;
      const MINW = (typeof chart.spec.minW === "function" ? chart.spec.minW(chart.spec) : chart.spec.minW) || 200;
      chart._aspectSpare = 0;
      if (S0.maxAspect && H > W * S0.maxAspect) { chart._aspectSpare = H - Math.floor(W * S0.maxAspect); H = Math.floor(W * S0.maxAspect); }
      const small = W < MINW || H < MINH;
      rootEl.classList.toggle("ch-scroll", small);
      // the height it is short of, for a board that grows blocks to fit their content (gallery.js fitSmall)
      if (H < MINH) rootEl.dataset.needH = MINH - H; else delete rootEl.dataset.needH;
      return { W: Math.max(W, MINW), H: Math.max(H, MINH) };
    };
    let rt = 0, lf = 0;
    const svgs = () => chart.plotEl.querySelectorAll(":scope > svg");
    const unscale = () => { if (chart._scaled) { chart._scaled = false; svgs().forEach((n) => { n.style.transform = ""; n.style.transformOrigin = ""; }); } };
    const onSize = () => {
      const s = measure(); if (!s) return;
      const m = chart.measured;
      if (m && s.W === m.W && s.H === m.H) return unscale();
      const first = !drawn, t0 = performance.now();
      chart.measured = s; chart.size = { ...s };
      if (first) { chart.intro = chart.spec.intro !== false && !Charts.reduced(); chart.armed = chart.intro && !(inView() || seen); if (chart.intro && !chart.armed) chart.introEnd = t0 + 1300; chart.draw("first"); }
      else if (inIntro()) { chart.draw("resize"); unscale(); }
      else { chart.draw("resize"); unscale(); }
      chart.cost = performance.now() - t0;
    };
    // a dear chart still lays out every LIVE_GAP ms (or two of its own layouts), so a drag never shows one stale
    // drawing that snaps at the end, and a growing block is never left with the old, smaller drawing. A resize while
    // a pointer is held is the reader's drag, not the block settling: an intro still playing gives way to it.
    let lastLay = 0;
    const live = (ts) => {
      lf = 0; const s = measure(), m = chart.measured; if (!s || !m || (s.W === m.W && s.H === m.H)) return;
      if (BUDGET.ts !== ts) { BUDGET.ts = ts; BUDGET.spent = 0; }
      if (PTR.down && inIntro()) { chart.introEnd = 0; chart.introDone = true; }
      const now = performance.now(), cheap = (chart.cost ?? 99) < LIVE_MS && BUDGET.spent + chart.cost < FRAME_MS, due = now - lastLay > Math.max(LIVE_GAP, 2 * (chart.cost || 0));
      if (!inIntro() && (cheap || due) && !rootEl.classList.contains("ch-off")) { onSize(); lastLay = performance.now(); BUDGET.spent += lastLay - now; return; }
      const k = Math.min(1, s.W / m.W, s.H / m.H); chart._scaled = k < 1;
      svgs().forEach((n) => { n.style.transformOrigin = "0 0"; n.style.transform = k < 1 ? `scale(${k.toFixed(4)})` : ""; });
    };
    // a resize while the intro plays (the block settling its width) draws the intro at the settled size, carried on from
    // where it stands (chart.draw below); live redraws wait for the settle timer meanwhile
    const inIntro = () => performance.now() < (chart.introEnd || 0);
    // a size change before the drawing has ever been painted (its block took its height, a toolbar left it, in the task
    // that mounted it) draws it again in this same frame, before anyone sees it: 140 ms later, its intro would be playing
    let unpainted = true; requestAnimationFrame(() => requestAnimationFrame(() => (unpainted = false)));
    const ro = new ResizeObserver(() => { clearTimeout(rt); if (!drawn || unpainted) return onSize(); if (!lf) lf = requestAnimationFrame(live); rt = setTimeout(onSize, 140); });
    ro.observe(chart.plotEl);
    const inView = () => { const r = rootEl.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; };
    // first view plays the intro, once per page load. A chart drawn off screen is drawn with its intro armed (its
    // animations made and held at their first frame, .ch-armed), so scrolling it in only starts them: no drawing while
    // the page scrolls. If its intro ran before the board placed it below the fold, it is drawn again with its intro
    // when it scrolls in, once. A page hidden while the intro plays (the reader left, or went Back) has no box: coming
    // back shows the chart as the intro ended
    let seen = false, retried = false;
    const introAnims = () => chart.plotEl.getAnimations({ subtree: true }).filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity);
    const io = new IntersectionObserver((en) => {
      const vis = (seen = en[0].isIntersecting); rootEl.classList.toggle("ch-off", !vis);
      if (vis && drawn && chart.armed && !chart.introDone) { chart.armed = false; rootEl.classList.remove("ch-armed"); chart.introEnd = performance.now() + 1300;
        chart.introT0 = performance.now(); chart.introDone = true; introAnims().forEach((a) => a.play()); return; }
      if (!vis && !retried && chart.introDone && en[0].boundingClientRect.height > 0 && performance.now() < (chart.introEnd || 0)) retried = chart.introAgain = true;
      if (vis && drawn && (chart.introAgain || !chart.introDone)) { const again = chart.introAgain; chart.introAgain = false;
        if (!again || performance.now() > (chart.introEnd || 0)) { chart.intro = true; chart.introT0 = null; chart.introEnd = performance.now() + 1300; chart.draw("first"); } }
    }, { threshold: 0.35 });
    io.observe(rootEl);
    // A drawing while the intro plays (the block settling its size, a second render just after the first, a theme or
    // language redraw) carries the intro on from where it stands, never starting it again nor cutting it short; an
    // armed chart that draws again stays armed. replay() and reset() start the intro afresh (introT0 = null).
    const origDraw = chart.draw;
    chart.draw = (reason, pointFrom) => {
      const armed = chart.armed && !chart.introDone;
      // (an intro's animations all start together: the new ones take the start time of one still running, or start
      // with them on the next frame if they have not started yet)
      const live = !armed && chart.introT0 != null && inIntro() && reason !== "update" && reason !== "view" ? introAnims() : [];
      const run = live.find((a) => a.startTime != null && a.playState === "running"), cont = !!run || live.some((a) => a.pending), st0 = run ? run.startTime : null;
      if (armed || cont) { reason = "first"; chart.intro = true; }
      origDraw(reason, pointFrom);
      if (reason !== "first" || !chart.intro) return;
      if (armed) { rootEl.classList.add("ch-armed"); introAnims().forEach((a) => a.pause()); return; }
      if (st0 != null) introAnims().forEach((a) => (a.startTime = st0));
      else if (!cont) chart.introT0 = performance.now();
      chart.introDone = true;
    };

    /* theme, accent and language: colours are CSS variables already; redraw for measured text and resolved mixes */
    let tt = 0;
    const mo = new MutationObserver((recs) => { if (!drawn) return; clearTimeout(tt); tt = setTimeout(() => chart.draw(recs.some((r) => r.attributeName === "lang") ? "lang" : "theme"), 60); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent", "lang", "data-labels"] });

    /* legend: counts; hover lights a series and fades the others; click pins (or filters, with legend: "filter") */
    chart.setLegend = (items, o = {}) => {
      const L = chart.legendEl; chart.legendItems = items;
      if (!items || !items.length || S0.legend === false) { L.innerHTML = ""; chart.topEl.classList.toggle("empty", !chart.topEl.querySelector(".ch-selchip:not([hidden]), .ch-sort")); return; }
      chart.topEl.classList.remove("empty");
      const mode = o.mode || (S0.legend === "filter" ? "filter" : "pin");
      L.innerHTML = items.map((it) => `<button type="button" class="ch-li${chart.state.hidden.has(String(it.key)) ? " off" : ""}${chart.state.pinned === String(it.key) ? " pin" : ""}" role="listitem" data-k="${esc(it.key)}">${Charts.legendSwatch(it.shape, it.color || chart.colorOf(it.key))}<span>${esc(Charts.label(it.label ?? it.key))}</span>${it.count != null ? `<b class="ch-n">${esc(typeof it.count === "number" ? Charts.fmt(it.count) : it.count)}</b>` : ""}</button>`).join("");
      L.querySelectorAll(".ch-li").forEach((b) => {
        const k = b.dataset.k;
        b.title = mode === "filter" ? Charts.t("Click to show or hide", "点击显示或隐藏") : Charts.t("Hover to light, click to pin", "悬停高亮，点击固定");
        b.onpointerenter = () => chart.focus(k); b.onpointerleave = () => chart.focus(null);
        b.onclick = () => {
          if (mode === "filter") { const h = chart.state.hidden; h.has(k) ? h.delete(k) : (h.size < items.length - 1 && h.add(k)); chart.state.focus = null; chart.draw("update"); }
          else { chart.state.pinned = chart.state.pinned === k ? null : k; chart.applyFocus(); L.querySelectorAll(".ch-li").forEach((x) => x.classList.toggle("pin", x.dataset.k === chart.state.pinned)); }
          b.animate([{ transform: "scale(.94)" }, { transform: "scale(1)" }], { duration: 260, easing: SPRING });
        };
      });
    };
    chart.focus = (k) => { if (chart.pinState && k != null) return; chart.state.focus = k == null ? null : String(k); chart.applyFocus(); };
    /* click pins the card: one per chart; the chart itself stays exactly as it is */
    chart.pinState = null; const pinSubs = new Set();
    chart.onPin = (fn) => { pinSubs.add(fn); return () => pinSubs.delete(fn); };
    chart.unpin = (silent) => { const p = chart.pinState; if (!p) return; chart.pinState = null; if (p.node) p.node.classList.remove("ch-pinned"); rootEl.classList.remove("ch-pinning"); p.handle.close(); if (p.cross) p.cross.release();
      chart.svg.querySelectorAll(".ch-hover").forEach((n) => n.classList.remove("ch-hover"));
      if (!silent && chart.state.focus != null) { chart.state.focus = null; chart.applyFocus(); }
      if (p.node && p.returnFocus) p.node.focus({ preventScroll: true }); if (!silent) pinSubs.forEach((f) => f(null)); if (chart.spec.onPin) chart.spec.onPin(null); };
    // target: a mark node, a data-k key, or { cross, html, at } from the crosshair
    chart.pin = (target, html, at, o = {}) => {
      let node = null, cross = null;
      if (target && target.cross) cross = target.cross; else node = typeof target === "string" ? chart.svg.querySelector(`[data-k="${CSS.escape(target)}"]`) : target;
      const entry = node && chart.marks.find((m) => m.node === node);
      // spec.pin: "mark" locks the mark (its glow and the lighting hold) with no card: the page shows the detail elsewhere (onPin)
      const markOnly = chart.spec.pin === "mark" && !!node && !html;
      const body = markOnly ? "" : html || (entry && entry.o.tip && entry.o.tip());
      if (!body && !markOnly) return null;
      if (chart.pinState) chart.unpin(true);
      Tip.hide();
      const key = node ? node.getAttribute("data-k") ?? node.getAttribute("data-s") : target && target.key;
      const handle = markOnly ? { close() {}, card: null } : Tip.pin(body, at || node, { owner: rootEl, avoid: () => [...rootEl.querySelectorAll(".an-pill, .an-box, text.ch-lab, .ch-note")].map((n) => n.getBoundingClientRect()), palette: chart.pal, style: chart.spec.tooltipStyle, onClose: () => { if (chart.pinState && chart.pinState.handle === handle) chart.unpin(); } });
      chart.pinState = { node, key, handle, cross, returnFocus: !!o.keyboard };
      // a mark whose click has a second action (lock a range) offers it in the card: c.mark(n, { act: { label, run } })
      const act = entry && entry.o.act;
      if (act && handle.card) { const b = document.createElement("button"); b.type = "button"; b.className = "ch-pin-act"; b.textContent = act.label; b.onclick = () => { chart.unpin(); act.run(); }; handle.card.appendChild(b); }
      if (node) node.classList.add("ch-pinned");
      rootEl.classList.add("ch-pinning");
      pinSubs.forEach((f) => f(key ?? null)); if (chart.spec.onPin) chart.spec.onPin(key ?? null);
      return handle;
    };
    // a click on empty plot area unpins (marks and the crosshair handle their own clicks first)
    chart.svg.addEventListener("click", (e) => { if (chart._clickTaken) { chart._clickTaken = false; return; } if (chart.pinState) chart.unpin(); });
    chart.applyFocus = () => {
      let k = chart.state.focus ?? chart.state.pinned;
      if (k != null && chart.state.hidden.has(k)) k = null;
      chart.svg.classList.toggle("ch-focusing", k != null);
      chart.svg.querySelectorAll("[data-s]").forEach((n) => n.classList.toggle("ch-lit", k != null && n.getAttribute("data-s") === k));
      chart.legendEl.querySelectorAll(".ch-li").forEach((x) => x.classList.toggle("lit", k != null && x.dataset.k === k));
    };

    /* selection: marks with data-k in the selection stay, the rest dim; a chip says what is selected */
    const chip = rootEl.querySelector(".ch-selchip");
    chart.applySelection = () => {
      const sel = chart.selection, on = sel.active();
      chart.svg.classList.toggle("ch-selecting", on);
      chart.svg.querySelectorAll("[data-k]").forEach((n) => n.classList.toggle("ch-sel", on && sel.has(n.getAttribute("data-k"))));
      // a chart that can lock a range keeps the chip's row with a quiet hint, so locking never moves the plot
      const hint = !on && chart.lockHint;
      chip.hidden = !on && !hint; chip.classList.toggle("hint", !!hint);
      if (on) { chip.innerHTML = `${esc(sel.label || Charts.t(`${sel.keys.size} selected`, `已选 ${sel.keys.size} 项`))} · <button type="button">${Charts.t("Clear", "清除")}</button>`; chip.querySelector("button").onclick = () => sel.clear(); }
      else if (hint) chip.textContent = hint;
      chart.topEl.classList.toggle("empty", chip.hidden && !chart.legendEl.childElementCount && !chart.topEl.querySelector(".ch-notice, .ch-sort"));
    };
    const offSel = chart.selection.on(() => chart.applySelection());
    rootEl.addEventListener("keydown", (e) => { if (e.key === "Escape" && chart.selection.active()) { chart.selection.clear(); e.stopPropagation(); } });

    /* keyboard: marks are one tab stop; arrows move between them, Enter clicks */
    chart.wireKeys = () => {
      const list = chart.marks.filter((m) => m.node.isConnected);
      list.forEach((m, i) => m.node.setAttribute("tabindex", i === 0 ? "0" : "-1"));
    };
    chart.svg.addEventListener("keydown", (e) => {
      if (e.altKey && chart.handKey && chart.handKey(e)) return;
      const list = chart.marks.filter((m) => m.node.isConnected); if (!list.length) return;
      const i = list.findIndex((m) => m.node === document.activeElement); if (i < 0) return;
      let j = i;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") j = Math.min(list.length - 1, i + 1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = Math.max(0, i - 1);
      else if (e.key === "Home") j = 0; else if (e.key === "End") j = list.length - 1;
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); list[i].node.dispatchEvent(new MouseEvent("click", { bubbles: true })); return; }
      else return;
      e.preventDefault(); list[i].node.setAttribute("tabindex", "-1"); list[j].node.setAttribute("tabindex", "0"); list[j].node.focus();
    });

    /* downloads */
    const name = () => String(Charts.label(S0.title) || S0.type).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "chart";
    const api = {
      chart,
      update(data, o = {}) { if (data !== undefined) chart.data = data; if (o.series) chart.setSeries(o.series); if (o.spec) { Object.keys(o.spec).forEach((k) => chart._auto.delete(k)); Object.assign(chart.spec, o.spec); } chart.draw(o.animate === false ? "redraw" : "update"); return api; },
      set(specPatch, reason = "update") { if (specPatch.type && TYPES[specPatch.type]) chart.def = TYPES[specPatch.type]; Object.keys(specPatch).forEach((k) => chart._auto.delete(k)); Object.assign(chart.spec, specPatch); if (specPatch.series) chart.setSeries(specPatch.series); chart.draw(reason); return api; },
      replay() { chart.intro = true; chart.introT0 = null; chart.introEnd = performance.now() + 1300; chart.draw("first"); return api; },
      // replace the whole spec (type, data, series) and play the intro again: used by "Cases" controls and the view switcher
      reset(spec, o = {}) { const d = TYPES[spec.type] || chart.def; chart.def = d; chart.spec = { ...(d.defaults || {}), ...spec }; chart._auto.clear(); chart.data = spec.data; chart.setSeries(spec.series); chart.state.hidden.clear(); chart.state.pinned = null; chart.state.focus = null;
        if (o.intro === false || spec.intro === false) chart.draw("redraw"); else { chart.intro = true; chart.introT0 = null; chart.introEnd = performance.now() + 1300; chart.draw("first"); } return api; },
      redraw() { chart.draw("redraw"); return api; },
      // pin the card of a mark (its data-k key or node) from outside, e.g. a side list; unpin; listen to pins
      pin(target, html) { return chart.pin(target, html); }, unpin() { chart.unpin(); return api; }, onPin(fn) { return chart.onPin(fn); },
      get pinned() { return chart.pinState ? chart.pinState.key ?? null : null; },
      // the last drawing's scales ({ x, y, y2 }, plot pixels) and data → plot pixels; add api.margins for SVG pixels
      get scales() { return chart.frame ? chart.frame.scales : {}; },
      get margins() { return chart.frame ? { ...chart.frame.m } : null; },
      toPixel(d) { return chart.frame ? chart.frame.toPixel(d) : null; },
      exportSVG(o = {}) { const s = svgOut(chart); if (o.download) save(name() + ".svg", "image/svg+xml", s); return s; },
      async exportPNG(o = {}) { const blob = await pngOut(chart, o.scale || 2); if (o.download) save(name() + ".png", "image/png", blob); return blob; },
      exportCSV(o = {}) { const s = csvOut(chart); if (o.download) save(name() + ".csv", "text/csv", s); return s; },
      destroy() { LIVE.delete(chart); chart.unpin(true); if (chart._rot) chart._rot.destroy(); ro.disconnect(); io.disconnect(); mo.disconnect(); offSel(); clearTimeout(rt); cancelAnimationFrame(lf); clearTimeout(tt); if (Tip.owner === rootEl) Tip.hide(); rootEl.remove(); },
    };
    chart.api = api; REG.set(rootEl, api);
    const dl = rootEl.querySelector(".ch-dl");
    if (dl) { dl.title = Charts.t("Download this chart or its data", "下载这张图或它的数据"); dl.onclick = (e) => { e.stopPropagation(); dlMenu(dl, api); }; }
    wireHand(chart);
    onSize();
    return api;
  };
  const SORT_AUTO = new Set(["bar"]);

  /* ---------------------------------------------------------------- frame: margins, scales, axes in one call */
  // o = { x: axisSpec, y: axisSpec, y2?: axisSpec, grid: "y"|"x"|"both"|"none", legendRight?, right?: px, top?: px }
  // axisSpec = { type: "linear"|"log"|"time"|"band", domain, label, term, format, zero, nice, pad, padding, ticks, hide, reverse }
  function frame(c, o) {
    const spec = c.spec, grid = o.grid ?? spec.grid ?? "y";
    const X = o.x || {}, Y = o.y || {}, Y2 = o.y2;
    const font = "500 11px Inter, system-ui, sans-serif";
    let t = o.top ?? (Y.label && !Y.hide ? 22 : 10), b = X.hide ? 8 : X.label ? 40 : 24, r = o.right ?? 12, l = 10;
    const hBand = Y.type === "band";
    // y labels decide the left margin
    const mkY = (A, hgt) => {
      if (A.type === "band") return S.band({ domain: A.domain, range: A.reverse ? [hgt, 0] : [0, hgt], padding: A.padding, outer: A.outer });
      const f = A.type === "log" ? S.log : A.type === "time" ? S.time : S.linear;
      return f({ domain: A.domain, range: A.reverse ? [0, hgt] : [hgt, 0], nice: A.nice, zero: A.zero, pad: A.pad, integer: A.integer, count: Math.max(2, Math.round(hgt / (A.density || 46))) });
    };
    let hgt = c.H - t - b;
    let ys = mkY(Y, hgt);
    const ylabs = Y.hide ? [] : (ys.ticks(ys.count).map(Y.format ? (v) => Charts.fmt(v, Y.format) : ys.tickFormat(ys.count, Y.fo || {})));
    const capL = hBand ? Math.min(Y.maxLabel || 180, c.W * 0.38) : 120;
    // category names are drawn at 12 px (.ch-tk-cat), so they are measured at 12 px; numbers at the 11 px tick size
    if (!Y.hide) l = Math.min(capL, Math.max(16, ...ylabs.map((s) => Charts.measure(s, hBand ? CAT_FONT : font)))) + (hBand ? 12 : 10);
    if (Y2 && !Y2.hide) { const y2s = mkY(Y2, hgt); r = Math.max(r, Math.max(...y2s.ticks(y2s.count).map((v) => Charts.measure(Y2.format ? Charts.fmt(v, Y2.format) : y2s.tickFormat(y2s.count)(v), font))) + 12); }
    c.setMargins({ t, r, b, l: l + (o.left || 0) });
    let w = c.w, h = c.h;
    if (X.type === "band" && !X.hide && bandLines(S.band({ domain: X.domain, range: [0, w], padding: X.padding, outer: X.outer }), X.domain.map((v) => (X.format ? Charts.fmt(v, X.format) : Charts.label(v)))).wrap) { c.setMargins({ b: c.m.b + 13 }); h = c.h; }
    ys = mkY(Y, h);
    const mkX = (A) => { if (A.type === "band") return S.band({ domain: A.domain, range: A.reverse ? [w, 0] : [0, w], padding: A.padding, outer: A.outer });
      const f = A.type === "log" ? S.log : A.type === "time" ? S.time : S.linear; return f({ domain: A.domain, range: A.reverse ? [w, 0] : [0, w], nice: A.nice ?? (A.type !== "time" ? true : undefined), zero: A.zero, pad: A.pad, count: Math.max(A.type === "time" ? 3 : 2, Math.round(w / (A.density || (A.type === "time" ? 80 : 90)))) }); };
    let xs = mkX(X);
    // a view the reader moved to by hand: the first view's margins, its axes over the view's range
    const hv = handView(c, xs, ys), exact = { nice: false, pad: 0, zero: false };
    if (hv && hv.x) xs = mkX({ ...X, ...exact, domain: hv.x });
    if (hv && hv.y) ys = mkY({ ...Y, ...exact, domain: hv.y }, h);
    const y2s = Y2 ? mkY(Y2, h) : null;
    // grid: "y" | "x" | "both" | "none", or an object { y, x, faint, dotX, dotY } from a chart type's grid rule
    const G2 = typeof grid === "object" ? grid : { y: grid === "y" || grid === "both", x: grid === "x" || grid === "both" };
    if (!X.hide) axisX(c, xs, { ...X, grid: !!G2.x, gridCls: (G2.faint ? " faint" : "") + (G2.dotX ? " dot" : "") });
    if (!Y.hide) axisY(c, ys, { ...Y, grid: !!G2.y, gridCls: (G2.faint ? " faint" : "") + (G2.dotY ? " dot" : "") });
    if (y2s && !Y2.hide) axisY(c, y2s, { ...Y2, side: "right", grid: false });
    Object.assign(c.scales, { x: xs, y: ys, y2: y2s || undefined });
    return { x: xs, y: ys, y2: y2s };
  }

  // one value on one scale, in plot pixels (NaN when the scale can't place it: an unknown category, ≤ 0 on a log axis)
  const atScale = (s, v) => {
    if (!s || v == null || v === "") return NaN;
    if (s.kind === "band") return s.domain.some((d) => String(d) === String(v)) ? s.mid(v) : NaN;
    if (s.kind === "time") return s(+new Date(v));
    if (s.kind === "log" && !(+v > 0)) return NaN;
    return s.kind === "point" ? s(v) : s(+v);
  };
  // datum: { k } (a mark's data-k: its centre), { x, y, y2 } data values, or a row read through spec.x / spec.y fields
  Charts.toPixel = (c, d) => toPixel(c, d);
  function toPixel(c, d) {
    if (d == null) return null;
    if (d.k != null) {
      const n = c.svg.querySelector(`.ch-marks [data-k="${CSS.escape(String(d.k))}"]`); if (!n) return null;
      const r = n.getBoundingClientRect(), b = c.svg.getBoundingClientRect();
      return { x: r.left + r.width / 2 - b.left - c.m.l, y: r.top + r.height / 2 - b.top - c.m.t };
    }
    const get = (A, key) => (d[key] !== undefined ? d[key] : A && A.field != null ? (typeof A.field === "function" ? A.field(d) : d[A.field]) : undefined);
    const S2 = c.scales || {};
    return { x: atScale(S2.x, get(c.spec.x, "x")), y: d.y2 !== undefined ? atScale(S2.y2, d.y2) : atScale(S2.y, get(c.spec.y, "y")) };
  }

  // how band labels fit: { wrap: two lines needed, every: show every n-th }
  const bandLines = (s, labels) => {
    const wmax = Math.max(0, ...labels.map((t) => Charts.measure(t))), room = s.step - 6;
    if (wmax <= room) return { wrap: false, every: 1 };
    const w2 = Math.max(0, ...labels.map((t) => Math.max(...wrap2(t, 1e9).map((p) => Charts.measure(p)))));
    if (w2 <= room) return { wrap: true, every: 1 };
    return { wrap: false, every: Math.max(1, Math.ceil((wmax + 8) / s.step)) };
  };
  // split a label into two balanced lines at a space (the second cut with … to fit)
  function wrap2(t, room) {
    const words = String(t).split(" ");
    if (words.length < 2) return [Charts.fit(t, room)];
    let best = [t, ""], bw = Infinity;
    for (let i = 1; i < words.length; i++) { const a = words.slice(0, i).join(" "), b = words.slice(i).join(" "), w = Math.max(Charts.measure(a), Charts.measure(b)); if (w < bw) { bw = w; best = [a, b]; } }
    return [Charts.fit(best[0], room), Charts.fit(best[1], room)];
  }
  // an axis group from the last drawing is taken back, so a live resize moves its number labels instead of
  // rebuilding them: a label that leaves fades out (and is taken back if it returns meanwhile), a new one fades in
  function axisG(c, cls, key) {
    const L = c.reason !== "first" && c.chart._axOld, i = L ? L.findIndex((n) => n.getAttribute("data-ax") === key) : -1;
    if (i < 0) return el("g", { class: cls, "data-ax": key }, c.axes);
    const g = L.splice(i, 1)[0], was = new Map();
    [...g.children].forEach((n) => { if (n.hasAttribute("data-tv")) was.set(n.textContent, n); });
    [...g.attributes].forEach((a) => a.name !== "data-ax" && g.removeAttribute(a.name)); g.setAttribute("class", cls);
    g.replaceChildren(); g._was = was; c.axes.appendChild(g); return g;
  }
  const FADE = { duration: 220, easing: "ease-out" };
  const fadeTo = (n, to, o) => { const op = +getComputedStyle(n).opacity; n.getAnimations().forEach((a) => a.cancel()); return Math.abs(op - to) < 0.01 ? null : n.animate([{ opacity: op }, { opacity: to }], o); };
  function numTick(c, g, v, x, y, str, o) {
    const was = g._was, n = was && was.get(str), soft = !Charts.reduced();
    if (!n) { const t = c.text(x, y, str, { ...o, parent: g }); t.setAttribute("data-tv", v); if (was && soft) t.animate([{ opacity: 0 }, { opacity: 1 }], FADE); return t; }
    was.delete(str); g.appendChild(n);
    if (n._out) { n._out = n._gone = null; n.style.pointerEvents = ""; n.style.display = ""; n.removeAttribute("aria-hidden"); if (soft) fadeTo(n, 1, { ...FADE, duration: 160 }); else n.getAnimations().forEach((a) => a.cancel()); }
    const at = { x: +x.toFixed(1), y: +y.toFixed(1), class: o.cls, "text-anchor": o.anchor, "dominant-baseline": o.baseline, "data-tv": v };
    for (const k in at) at[k] == null ? n.removeAttribute(k) : n.setAttribute(k, at[k]);
    return n;
  }
  function leaveTicks(c, g, pos) {
    const was = g._was; g._was = null; if (!was) return;
    if (Charts.reduced()) return;
    // a label that has faded out stays (display: none, so it takes no room in a box) for 2.5 s more: one that returns
    // later in the same resize is the same element fading back in; then it goes
    was.forEach((n) => { if (n._gone && performance.now() - n._gone > 2500) return void n.remove();
      const p = pos(+n.getAttribute("data-tv")); if (p != null) n.setAttribute(p[0], +p[1].toFixed(1));
      g.appendChild(n); if (n._out) return;
      n.style.pointerEvents = "none"; n.setAttribute("aria-hidden", "true");
      const op = +getComputedStyle(n).opacity; n.getAnimations().forEach((a) => a.cancel());
      n._out = n.animate([{ opacity: op }, { opacity: 0 }], { ...FADE, endDelay: 300, fill: "forwards" });
      const out = n._out; out.finished.then(() => { n._gone = performance.now(); n.style.display = "none"; setTimeout(() => { if (n._out === out) n.remove(); }, 2520); }, () => {}); });
  }
  // quiet axes: no frame, light gridlines in a pale accent tint, ticks as 11 px tabular labels
  function axisX(c, s, o = {}) {
    const g = axisG(c, "ch-ax ch-ax-x", "x"), y0 = o.at ?? c.h;
    if (c.scales) c.scales.x = s;
    const n = s.count || Math.max(2, Math.round(c.w / 90));
    let ticks = o.ticks || s.ticks(n);
    const f = o.format ? (v) => Charts.fmt(v, o.format) : s.tickFormat(n, o.fo || {});
    if (s.kind === "band") {
      // long category labels wrap to two lines; if they still collide, every other one is shown; cut ones keep the full text on hover
      const lines = bandLines(s, ticks.map(f)), every = lines.every;
      const room = s.step * every - 6;
      ticks.forEach((v, i) => { if (i % every) return; const full = f(v), parts = lines.wrap ? wrap2(full, room) : [Charts.fit(full, Math.max(room, 30))];
        const tx = c.text(s.mid(v), y0 + 16, "", { cls: "ch-tk", anchor: "middle", parent: g });
        parts.forEach((p, j) => el("tspan", { x: +s.mid(v).toFixed(1), dy: j ? 13 : 0, text: p }, tx));
        if (parts.join(" ") !== full) el("title", { text: full }, tx); });
    } else {
      if (o.grid) ticks.forEach((v) => { const x = s(v); if (x < 0.5 || x > c.w + 0.5) return; el("line", { class: "ch-grid" + (o.gridCls || ""), x1: x, x2: x, y1: 0, y2: c.h }, g); });
      // drop labels that would overlap their neighbour
      let last = -Infinity;
      ticks.forEach((v, i) => { const x = s(v); if (x < -1 || x > c.w + 1) return; const str = f(v), wd = Charts.measure(str);
        const anchor = x - wd / 2 < -c.m.l + 2 ? "start" : x + wd / 2 > c.w + c.m.r - 2 ? "end" : "middle";
        const left = anchor === "start" ? x : anchor === "end" ? x - wd : x - wd / 2;
        if (left < last + 8) return; last = left + wd;
        numTick(c, g, v, x, y0 + 16, str, { cls: "ch-tk", anchor }); });
      leaveTicks(c, g, (v) => { const x = s(v); return x >= 0 && x <= c.w ? ["x", x] : null; });
    }
    g._was = null;
    if (o.baseline !== false) el("line", { class: "ch-base", x1: 0, x2: c.w, y1: y0, y2: y0 }, g);
    if (o.label) { const lt = c.text(c.w, c.h + c.m.b - 6, Charts.label(o.label) + (o.arrow === false ? "" : " →"), { cls: "ch-at", anchor: "end", parent: g }); c.term(lt, o.term); }
    return g;
  }
  function axisY(c, s, o = {}) {
    const right = o.side === "right", g = axisG(c, "ch-ax ch-ax-y", right ? "y2" : "y"), x0 = right ? c.w : 0;
    if (c.scales) c.scales[right ? "y2" : "y"] = s;
    const n = s.count || Math.max(2, Math.round(c.h / 46));
    const ticks = o.ticks || s.ticks(n);
    const f = o.format ? (v) => Charts.fmt(v, o.format) : s.tickFormat(n, o.fo || {});
    if (s.kind === "band") {
      const room = c.m.l - 12;
      ticks.forEach((v) => { const full = f(v), ls = Charts.wrapLines(full, room, CAT_FONT, s.step >= 26 ? 2 : 1), tx = c.text(-10, s.mid(v), ls.length > 1 ? "" : ls[0], { cls: "ch-tk ch-tk-cat", anchor: "end", baseline: "central", parent: g });
        if (ls.length > 1) ls.forEach((p, j) => el("tspan", { x: -10, dy: j ? 13 : -6.5, text: p }, tx));
        if (ls.join(" ") !== full && ls.join("") !== full && !tx.querySelector("title")) el("title", { text: full }, tx); });
    } else {
      ticks.forEach((v) => { const y = s(v); if (y < -0.5 || y > c.h + 0.5) return;
        if (o.grid && Math.abs(y - c.h) > 0.5) el("line", { class: "ch-grid" + (o.gridCls || ""), x1: 0, x2: c.w, y1: y, y2: y }, g);
        numTick(c, g, v, right ? x0 + 8 : -8, y, f(v), { cls: "ch-tk", anchor: right ? "start" : "end", baseline: "central" }); });
      leaveTicks(c, g, (v) => { const y = s(v); return y >= 0 && y <= c.h ? ["y", y] : null; });
      if (o.zeroLine && s.domain[0] < 0 && s.domain[1] > 0) el("line", { class: "ch-zero", x1: 0, x2: c.w, y1: s(0), y2: s(0) }, g);
    }
    g._was = null;
    if (o.label) { const lt = c.text(right ? c.w + c.m.r : -c.m.l + 2, -12, (o.arrow === false ? "" : right ? "" : "↑ ") + Charts.label(o.label) + (right && o.arrow !== false ? " ↑" : ""), { cls: "ch-at", anchor: right ? "end" : "start", parent: g });
      if (o.labelColor) lt.style.fill = o.labelColor; c.term(lt, o.term); }
    return g;
  }

  /* ---------------------------------------------------------------- fills */
  // a vertical gradient of a fill colour fading toward the paper: gradient(color, { from: .42, to: 0, y0, y1 })
  function gradient(c, color, o = {}) {
    const id = c.uid("gr");
    const g = el("linearGradient", { id, x1: 0, y1: 0, x2: o.horizontal ? 1 : 0, y2: o.horizontal ? 0 : 1 }, c.defs);
    if (o.y0 != null) { g.setAttribute("gradientUnits", "userSpaceOnUse"); g.setAttribute("y1", o.y0); g.setAttribute("y2", o.y1); g.setAttribute("x1", 0); g.setAttribute("x2", 0); }
    // top .30 (.36 on dark paper), a third of that at 55%, nothing at the baseline: the shade fades into the paper
    const top = o.from ?? (document.documentElement.dataset.theme === "dark" ? 0.36 : 0.3);
    const stops = o.stops || [[0, top], [o.mid ?? 0.55, top / 3], [1, o.to ?? 0]];
    stops.forEach(([off, op]) => el("stop", { offset: off, style: `stop-color:${color};stop-opacity:${op}` }, g));
    return `url(#${id})`;
  }
  // a soft glow filter for a copy of a line drawn under it
  function glowFilter(c, o = {}) {
    const id = c.uid("gl"), f = el("filter", { id, x: "-10%", y: "-30%", width: "120%", height: "160%" }, c.defs);
    el("feGaussianBlur", { stdDeviation: o.blur ?? 5 }, f);
    return `url(#${id})`;
  }

  /* ---------------------------------------------------------------- marks: tooltip, hover, keyboard, selection */
  // c.mark(node, { s: seriesKey, k: recordKey, tip: () => html, label: "aria text", onClick, hot: "pop"|"glow"|"none", glide: key })
  function mark(c, node, o = {}) {
    const chart = c.chart;
    if (o.s != null) node.setAttribute("data-s", String(o.s));
    if (o.k != null) node.setAttribute("data-k", String(o.k));
    if (o.glide != null) node.setAttribute("data-glide", String(o.glide));
    if (o.pointId != null) node.setAttribute("data-point-id", String(o.pointId));
    node.classList.add("ch-mark");
    if (o.hot) node.classList.add("ch-hot-" + o.hot);
    if (o.label || o.tip) {
      node.setAttribute("role", "graphics-symbol"); node.setAttribute("aria-label", o.label || "");
      chart.marks.push({ node, o });
    }
    const style = c.spec.tooltipStyle;
    if (o.tip) {
      node._chNearestTip = o.tip;
      // while a card is pinned the chart stays still: no hover cards, no lighting
      node.addEventListener("pointerenter", (e) => { if (chart.pinState) return; Tip.show(o.tip(), e, style, chart.pal, chart.el); if (o.s != null && c.spec.hoverFocus !== false) chart.focus(o.s); });
      node.addEventListener("pointermove", (e) => { if (!chart.pinState) Tip.place(e.clientX, e.clientY); });
      node.addEventListener("pointerleave", () => { if (chart.pinState) return; Tip.hide(); if (o.s != null && c.spec.hoverFocus !== false) chart.focus(null); });
      node.addEventListener("focus", () => { if (chart.pinState) return; const r = node.getBoundingClientRect(); Tip.show(o.tip(), null, style, chart.pal, chart.el); Tip.place(0, 0, r); if (o.s != null) chart.focus(o.s); });
      node.addEventListener("blur", () => { if (chart.pinState) return; Tip.hide(); chart.focus(null); });
    }
    // click pins the card (again on the same mark unpins); selection by click only when the spec asks for it (select: true)
    const pinnable = o.tip && o.pin !== false && c.spec.pin !== false;
    const click = o.onClick || (o.k != null && c.spec.select === true ? () => chart.selection.toggle(String(o.k), { source: chart.id }) : null);
    if (click || pinnable) { node.style.cursor = "pointer"; node.addEventListener("click", (e) => { chart._clickTaken = true;
      if (pinnable) { if (chart.pinState && chart.pinState.node === node) chart.unpin(); else chart.pin(node, null, e.detail === 0 ? node : e, { keyboard: e.detail === 0 }); }
      if (click) click(e); }); }
    return node;
  }

  /* ---------------------------------------------------------------- hover by nearest point */
  // For dense dots (regression, many overlapping points): the dots take no pointer; one hit layer finds the closest
  // within `radius` px (a bucket grid, one lookup per frame) and keeps the current one until another is clearly closer
  // (3 px hysteresis), so moving through a crowd never flickers between overlapping dots or re-dims the series.
  // items: [{ x, y, node }] where node is a c.mark'ed dot (its tip and pin come from there); a click pins the nearest.
  function nearest(c, items, o = {}) {
    const chart = c.chart, R = o.radius || 16, grid = new Map(), K = (i, j) => i * 100003 + j;
    items.forEach((it) => { it.node.style.pointerEvents = "none"; const k = K(Math.floor(it.x / R), Math.floor(it.y / R)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(it); });
    const hit = el("rect", { class: "ch-hit ch-near-hit", x: 0, y: 0, width: c.w, height: c.h }, c.over);
    const tipOf = (it) => it.node._chNearestTip?.() || "";
    let cur = null, raf = 0, last = null;
    const find = (x, y) => { const i0 = Math.floor(x / R), j0 = Math.floor(y / R); let best = null, bd = R * R;
      for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) { const b = grid.get(K(i, j)); if (b) for (const it of b) { const d = (it.x - x) ** 2 + (it.y - y) ** 2; if (d < bd) { bd = d; best = it; } } }
      return best; };
    const dist = (it, x, y) => Math.hypot(it.x - x, it.y - y);
    const set = (it, e) => {
      if (it === cur) return;
      if (cur) cur.node.classList.remove("ch-hover"); cur = it;
      if (!it) { Tip.hide(); return; }
      it.node.classList.add("ch-hover"); Tip.show(tipOf(it), e, c.spec.tooltipStyle, chart.pal, chart.el); };
    const at = (e) => { const b = hit.getBoundingClientRect(); return [(e.clientX - b.left) * c.w / b.width, (e.clientY - b.top) * c.h / b.height]; };
    const pick = (x, y) => {
      let it = find(x, y);
      if (cur && it !== cur) { const dc = dist(cur, x, y); if (dc <= R + 4 && (!it || dist(it, x, y) > dc - 3)) it = cur; }
      return it; };
    const step = () => { raf = 0; if (last && hit.isConnected && !chart.pinState) set(pick(...at(last)), last); };
    hit.addEventListener("pointermove", (e) => { last = e; if (!raf) raf = requestAnimationFrame(step); });
    hit.addEventListener("pointerleave", () => { last = null; cancelAnimationFrame(raf); raf = 0; if (!chart.pinState) set(null); });
    hit.addEventListener("click", (e) => { const it = pick(...at(e)); if (!it) return;
      set(null); it.node.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientX: e.clientX, clientY: e.clientY })); e.stopPropagation(); chart._clickTaken = false; });
    return hit;
  }

  /* ---------------------------------------------------------------- crosshair */
  // c.crosshair({ xs: [px…] sorted, tip: (i) => html, points: (i) => [{ y, color, s }], snap: true, label: (i) => text })
  // a vertical line in a pale accent, a dot on each series that pops, and the record in the tooltip; arrows step it
  function crosshair(c, o) {
    const chart = c.chart, g = el("g", { class: "ch-cross" }, c.over);
    const line = el("line", { class: "ch-cross-line", x1: 0, x2: 0, y1: 0, y2: c.h }, g);
    const dots = el("g", null, g), dotOf = new Map();
    const hit = el("rect", { class: "ch-hit", x: 0, y: 0, width: c.w, height: c.h, tabindex: 0, role: "graphics-symbol", "aria-label": Charts.t("Plot area: use the arrow keys to step through the values", "绘图区：用方向键逐个查看数值") }, c.over);
    let cur = -1, tipFor = -1, tipHtml = "";
    const nearest = (px) => { const xs = o.xs; let lo = 0, hi = xs.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] < px) lo = m; else hi = m; } return Math.abs(xs[lo] - px) <= Math.abs(xs[hi] - px) ? lo : hi; };
    const show = (i, e) => {
      if (i < 0 || i >= o.xs.length) return;
      const x = o.xs[i];
      if (i !== cur) {
        const fresh = cur < 0; cur = i; g.classList.add("on"); g.classList.toggle("jump", fresh);
        line.style.transform = `translate(${x}px, 0)`;
        const pts = o.points ? o.points(i) : [], seen = new Set();
        pts.forEach((p, k) => { if (p.y == null || Number.isNaN(p.y)) return; const key = p.s ?? k; seen.add(key);
          let d = dotOf.get(key);
          if (!d) { d = el("g", { class: "ch-cross-pt", "data-s": p.s }, dots); el("circle", { class: "ch-cross-halo", r: 11, style: `fill:${p.color}` }, d); el("circle", { class: "ch-cross-dot", r: 4.5, style: `fill:${p.color}` }, d); dotOf.set(key, d); d.classList.add("jump"); }
          else d.classList.remove("jump");
          d.style.display = ""; d.style.transform = `translate(${x}px, ${p.y}px)`;
          if (fresh || d.classList.contains("jump")) { d.classList.add("jump"); requestAnimationFrame(() => d.classList.remove("jump")); } });
        dotOf.forEach((d, k) => { if (!seen.has(k)) d.style.display = "none"; });
        if (fresh) requestAnimationFrame(() => g.classList.remove("jump"));
        if (o.onMove) o.onMove(i);
      }
      if (tipFor !== i) { tipFor = i; tipHtml = o.tip(i); }
      const html = tipHtml;
      if (e) Tip.show(html, e, c.spec.tooltipStyle, chart.pal, chart.el); else { const r = hit.getBoundingClientRect(); Tip.show(html, null, c.spec.tooltipStyle, chart.pal, chart.el); Tip.place(r.left + x, r.top + 8); }
    };
    const hide = () => { cur = -1; tipFor = -1; g.classList.remove("on"); Tip.hide(); if (o.onMove) o.onMove(-1); };
    // with many series, the line nearest the pointer lights up (others fade), so one can be followed through the tangle
    let litNear = null, frozen = false;
    const near = (i, py) => { if (!o.lightNearest || !o.points) return; let best = null, bd = 28; (o.nearPoints || o.points)(i).forEach((p) => { if (p.y == null) return; const d = Math.abs(p.y - py); if (d < bd) { bd = d; best = p.s; } }); if (best !== litNear) { litNear = best; chart.focus(best); } };
    hit.addEventListener("pointermove", (e) => { if (frozen) return; const r = hit.getBoundingClientRect(), i = nearest(e.clientX - r.left); near(i, e.clientY - r.top); show(i, e); });
    hit.addEventListener("pointerleave", () => { if (frozen) return; if (litNear != null) { litNear = null; chart.focus(null); } hide(); });
    // click pins the card at this value: the guide and dots stay where they are until the pin is released
    const release = () => { frozen = false; if (litNear != null) { litNear = null; chart.state.focus = null; chart.applyFocus(); } hide(); };
    const pinAt = (i, at) => { if (i < 0) return; if (chart.pinState) chart.unpin(true); cur = -1; show(i); frozen = true; chart.pin({ cross: { release }, key: String(i) }, tipHtml, at); };
    // a press that slides along a chart the hand does not move (a sparkline) scrubs: the guide follows the pointer past
    // the plot's edges until release, and the release pins nothing
    let press = null;
    hit.addEventListener("pointerdown", (e) => { if (e.button || handMode(chart)) return; press = { x: e.clientX, moved: false }; try { hit.setPointerCapture(e.pointerId); } catch (err) { /* gone */ } });
    hit.addEventListener("pointermove", (e) => { if (press && Math.abs(e.clientX - press.x) > 4) press.moved = true; });
    hit.addEventListener("pointerup", () => { if (press && press.moved) chart._scrubbed = true; press = null; });
    hit.addEventListener("click", (e) => { chart._clickTaken = true; const r = hit.getBoundingClientRect(), i = nearest(e.clientX - r.left);
      if (chart._scrubbed) { setTimeout(() => (chart._scrubbed = false)); return; }
      if (frozen && chart.pinState && chart.pinState.key === String(i)) { chart.unpin(); return; }
      pinAt(i, e); });
    hit.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && cur >= 0) { e.preventDefault(); pinAt(cur, hit); } });
    hit.addEventListener("blur", () => { if (!frozen) hide(); });
    hit.addEventListener("keydown", (e) => { if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" || frozen) return; e.preventDefault(); show(clamp((cur < 0 ? 0 : cur) + (e.key === "ArrowRight" ? 1 : -1), 0, o.xs.length - 1)); });
    if (o.onClick) hit.addEventListener("click", () => cur >= 0 && !chart._scrubbed && o.onClick(cur));
    return { show, hide, node: hit };
  }

  /* ---------------------------------------------------------------- brush (range on x) feeding the shared selection */
  // c.brushX(xScale, { keysIn: (lo, hi) => keys, label: (lo, hi) => text }) — drag across the plot; Esc or Clear releases
  function brushX(c, s, o) {
    const chart = c.chart, g = el("g", { class: "ch-brush" }, c.under);
    const band = el("rect", { class: "ch-brush-band", y: 0, height: c.h, rx: 6, x: 0, width: 0 }, g);
    const hit = c.over.querySelector(".ch-hit") || el("rect", { class: "ch-hit", x: 0, y: 0, width: c.w, height: c.h }, c.over);
    const sel = chart.selection;
    const paint = () => { const r = sel.range && sel.source === chart.id + ":brush" ? sel.range : null; band.style.display = r ? "" : "none"; if (r) { const a = s(r[0]), b = s(r[1]); band.setAttribute("x", Math.min(a, b)); band.setAttribute("width", Math.abs(b - a)); } };
    paint(); const off = sel.on(paint);
    let x0 = null;
    hit.addEventListener("pointerdown", (e) => { if (e.button) return; const r = hit.getBoundingClientRect(); x0 = e.clientX - r.left; hit.setPointerCapture(e.pointerId); band.style.display = ""; band.setAttribute("x", x0); band.setAttribute("width", 0); });
    hit.addEventListener("pointermove", (e) => { if (x0 == null) return; const r = hit.getBoundingClientRect(), x1 = clamp(e.clientX - r.left, 0, c.w); band.setAttribute("x", Math.min(x0, x1)); band.setAttribute("width", Math.abs(x1 - x0)); });
    hit.addEventListener("pointerup", (e) => { if (x0 == null) return; const r = hit.getBoundingClientRect(), x1 = clamp(e.clientX - r.left, 0, c.w), a = x0; x0 = null;
      if (Math.abs(x1 - a) < 4) { if (sel.source === chart.id + ":brush") sel.clear(); return; }
      const lo = s.invert(Math.min(a, x1)), hi = s.invert(Math.max(a, x1));
      sel.set(o.keysIn(lo, hi), { range: [lo, hi], source: chart.id + ":brush", label: o.label ? o.label(lo, hi) : "" }); });
    return { destroy: off };
  }

  /* ---------------------------------------------------------------- by hand (templates/effects/gesture.js)
     A type says what a hand does with it in def.hand (spec.hand overrides it; false turns it off):
       "xy"     a drag pans both value axes and a flick coasts; the engaged wheel or a pinch zooms about the pointer
       "x"      the same along x; at the first view a drag across the plot zooms to that range
       "order"  while the order is free (no sort), a bar or a column dragged along its axis takes a new place: the
                others make way and it lands with a soft spring
     A view spans 100–800 % of the first one (VIEW: zooming out past the data shows nothing) and stays inside it: a pan
     past an edge stretches by a third of the pointer's way and springs back. Zoomed, a drag pans and Shift + drag does
     what a drag does at the first view (the chart's own rectangle, the range zoom). Double-click, 0 or Esc glide back;
     keys on the engaged plot: + − zoom, , . (← → when no mark has focus) pan, Alt + arrows move a focused bar.
     Reduced motion: every result, no coast, spring or glide. */
  const VIEW = Object.freeze({ min: 1, max: 8 });
  const handMode = (chart) => { const h = chart.spec.hand !== undefined ? chart.spec.hand : chart.def.hand; return h === "xy" || h === "x" || h === "order" ? h : null; };
  const tf = (kind) => (kind === "log" ? [Math.log10, (v) => Math.pow(10, v)] : [(v) => v, (v) => v]);
  // a range inside the first view's: its span from 1/VIEW.max of the first to all of it, slid back inside the edges;
  // rubber keeps a third of the overshoot (a pan past an edge, before it springs back)
  function fitRange(d, h, rubber) {
    const [fw, iv] = tf(h.kind), H0 = fw(h.d[0]), H1 = fw(h.d[1]), hs = H1 - H0;
    let a = fw(Math.min(d[0], d[1])), b = fw(Math.max(d[0], d[1]));
    const sp = clamp(b - a, hs / VIEW.max, hs), mid = (a + b) / 2; a = mid - sp / 2; b = mid + sp / 2;
    const over = a < H0 ? a - H0 : b > H1 ? b - H1 : 0, back = rubber ? (over * 2) / 3 : over;
    return [iv(a - back), iv(b - back)];
  }
  function handView(c, xs, ys) {
    const chart = c.chart, m = handMode(chart); if (m !== "xy" && m !== "x") return null;
    const one = (s) => (s && s.kind !== "band" && s.kind !== "point" ? { d: s.domain.slice(), kind: s.kind } : null);
    const home = chart._home = { x: one(xs), y: m === "xy" ? one(ys) : null }, v = chart._view;
    if (!v) return null;
    const out = {}; ["x", "y"].forEach((a) => { if (v[a] && home[a]) out[a] = chart._free ? v[a].slice() : fitRange(v[a], home[a]); });
    if (!out.x && !out.y) return null;
    // def.handClip false: the type clips its own data groups with c._clip (its names and words sit outside the plot)
    if (!c._clip) { const cp = el("clipPath", { id: c.uid("vw") }, c.defs); el("rect", { x: 0, y: 0, width: c.w, height: c.h }, cp); c._clip = `url(#${cp.id})`; if (chart.def.handClip !== false) [c.under, c.marks].forEach((g) => g.setAttribute("clip-path", c._clip)); }
    return out;
  }
  const HAND_HINT = { x: ["Scroll to zoom · drag across to zoom a range", "滚动缩放 · 横向拖动放大一段"], rect: ["Scroll to zoom · drag to select", "滚动缩放 · 拖动框选"],
    order: ["Drag a bar to move it · double-click restores", "拖动条形换位置 · 双击还原"] };
  // an element's own SVG translate as CSS, so a moving bar keeps it
  const cssOf = (n) => { const t = n.getAttribute("transform"), m = t && /translate\(\s*([-\d.e]+)[ ,]*([-\d.e]*)\s*\)/.exec(t); return m ? `translate(${m[1]}px, ${m[2] || 0}px)` : ""; };
  function wireHand(chart) {
    const G = root.Gesture; if (!G) return;
    const svg = chart.svg, api = chart.api, mode = () => handMode(chart), F = () => chart.frame;
    const pans = () => { const m = mode(); return (m === "xy" || m === "x") && !!chart._home && !!F(); };
    let owned = null, anim = 0, coastStop = null, raf = 0;
    // a type's own drag on the plot (the scatter's rectangle) asks first: zoomed, a plain drag is the hand's
    chart.hand = { takes(e) { const t = pans() && !!chart._view && !e.shiftKey; if (!t) owned = e; return t; } };
    const local = (e) => { const r = svg.getBoundingClientRect(), f = F(); return [(e.clientX - r.left) * (f.W / (r.width || 1)) - f.m.l, (e.clientY - r.top) * (f.H / (r.height || 1)) - f.m.t]; };
    const axes = () => ["x", "y"].filter((a) => chart._home && chart._home[a]);
    const span = (a, v) => { const h = chart._home[a], [fw] = tf(h.kind), d = (v && v[a]) || h.d; return [fw(d[0]), fw(d[1])]; };
    const level = () => { const a = axes()[0], H = span(a), V = span(a, chart._view); return (H[1] - H[0]) / Math.max(1e-12, V[1] - V[0]); };
    const same = (v, w) => axes().every((a) => { const H = span(a), p = span(a, v), q = span(a, w), e = (H[1] - H[0]) * 1e-5; return Math.abs(p[0] - q[0]) < e && Math.abs(p[1] - q[1]) < e; });
    const show = (v, now) => { chart._view = !v || same(v, null) ? null : v;
      if (now) { cancelAnimationFrame(raf); raf = 0; chart.draw("view"); } else if (!raf) raf = requestAnimationFrame(() => { raf = 0; chart.draw("view"); }); };
    const stop = () => { cancelAnimationFrame(anim); anim = 0; if (coastStop) { const s = coastStop; coastStop = null; s(); } chart._free = false; };
    const strict = (v) => { const o = {}; axes().forEach((a) => { if (v && v[a]) o[a] = fitRange(v[a], chart._home[a]); }); return o; };
    // the view after zooming by f about plot pixel (px, py), or after moving the content by (dx, dy) pixels
    const zoomedAt = (f, px, py, v0) => { const fr = F(), v = {};
      axes().forEach((a) => { const h = chart._home[a], iv = tf(h.kind)[1], r = fr.scales[a].range, d = span(a, v0), c0 = d[0] + (((a === "x" ? px : py) - r[0]) / (r[1] - r[0])) * (d[1] - d[0]);
        v[a] = fitRange(d.map((x) => iv(c0 + (x - c0) / f)), h); });
      return v; };
    const moved = (dx, dy, v0, rubber) => { const fr = F(), v = {};
      axes().forEach((a) => { const h = chart._home[a], iv = tf(h.kind)[1], r = fr.scales[a].range, d = span(a, v0), sh = (-(a === "x" ? dx : dy) / (r[1] - r[0])) * (d[1] - d[0]);
        v[a] = fitRange(d.map((x) => iv(x + sh)), h, rubber); });
      return v; };
    // glide (a firm spring, ~2 % past the target) from the view on screen to v (null: the first view)
    const glideTo = (v) => {
      stop(); if (!pans()) return;
      if (G.reduced()) { show(v && strict(v), true); return; }
      // the spring runs in hundredths of the first view's span, whatever the axis unit (ms, dollars, log decades)
      const A = axes(), to = {}, st = {}, H = {};
      A.forEach((a) => { const h = span(a); H[a] = [h[0], (h[1] - h[0]) / 100]; to[a] = span(a, v).map((x) => (x - h[0]) / H[a][1]); st[a] = span(a, chart._view).map((x) => [(x - h[0]) / H[a][1], 0]); });
      let last = performance.now();
      const f = (now) => { const dt = Math.min(0.05, (now - last) / 1000), cur = {}; last = now; let done = true;
        A.forEach((a) => { const iv = tf(chart._home[a].kind)[1]; cur[a] = st[a].map((p, i) => { const r = G.spring(p[0], p[1], to[a][i], dt, 170, 0.8); p[0] = r[0]; p[1] = r[1]; if (!r[2]) done = false; return iv(H[a][0] + p[0] * H[a][1]); }); });
        if (done) { anim = 0; chart._free = false; show(v && strict(v), true); return; }
        chart._free = true; show(cur, true); anim = requestAnimationFrame(f); };
      anim = requestAnimationFrame(f);
    };

    /* order: the band axis whose categories may move, the nodes drawn for each (glide keys "b:k", "l:k" …, column names) */
    const orderAxis = () => { const fr = F(); if (!fr || !fr.scales) return null; const { x, y } = fr.scales, s = y && y.kind === "band" ? y : x && x.kind === "band" ? x : null;
      return s && s.domain.length > 1 && s.domain.every((d) => typeof d === "string" || typeof d === "number") ? { s, rows: s === y } : null; };
    const orderFree = () => mode() === "order" && !chart.spec.sort && Array.isArray(chart.data) && !!orderAxis();
    const glideKey = (n) => n.getAttribute("data-glide").replace(/^[^:]*:/, "");
    const groupsOf = (A) => { const by = new Map(A.s.domain.map((k) => [String(k), []]));
      svg.querySelectorAll(".ch-g [data-glide]").forEach((n) => { const g = by.get(glideKey(n)); if (g) g.push(n); });
      if (!A.rows) svg.querySelectorAll(".ch-ax-x text.ch-tk").forEach((t) => { const x = +(t.getAttribute("x") ?? (t.querySelector("tspan") || t).getAttribute("x")), k = A.s.domain.find((d) => Math.abs(A.s.mid(d) - x) < A.s.step / 2); if (k != null) by.get(String(k)).push(t); });
      return A.s.domain.map((k) => by.get(String(k))); };
    const flipKey = (n) => (n.hasAttribute("data-glide") ? "g|" + n.getAttribute("data-glide") : "t|" + n.textContent);
    const FLIP = ".ch-g [data-glide], .ch-ax-x text.ch-tk";
    // redraw in the new order; every bar, name and value glides from where it was and lands with a soft spring
    const flip = (data, refocus) => {
      const before = new Map(); svg.querySelectorAll(FLIP).forEach((n) => before.set(flipKey(n), n.getBoundingClientRect()));
      chart.data = data; chart.unpin(); Tip.hide(); chart.draw("redraw");
      if (refocus) { const m = svg.querySelector(`[data-glide="${CSS.escape(refocus)}"]`); if (m && m.hasAttribute("tabindex")) { svg.querySelectorAll(".ch-mark[tabindex='0']").forEach((x) => x.setAttribute("tabindex", "-1")); m.setAttribute("tabindex", "0"); m.focus({ preventScroll: true }); } }
      if (G.reduced()) return;
      svg.querySelectorAll(FLIP).forEach((n) => { const b = before.get(flipKey(n)); if (!b) return; const r = n.getBoundingClientRect(), dx = b.left - r.left, dy = b.top - r.top; if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
        const base = cssOf(n); n.animate([{ transform: `translate(${dx}px, ${dy}px) ${base}` }, { transform: base || "none" }], { duration: 460, easing: SPRING }); });
    };
    const catAcc = () => { const f = chart.spec.cat; return f == null ? (d) => (d.label !== undefined ? d.label : d.cat) : typeof f === "function" ? f : (d) => d[f]; };
    const reorder = (dom, refocus) => { if (!chart._order0) chart._order0 = chart.data; const pos = new Map(dom.map((k, i) => [String(k), i])), cat = catAcc();
      flip(chart.data.slice().sort((a, b) => (pos.get(String(cat(a))) ?? 1e9) - (pos.get(String(cat(b))) ?? 1e9)), refocus); };
    const restore = () => { if (!chart._order0) return; const d = chart._order0; chart._order0 = null; flip(d); };
    const orderStart = (e) => { if (!orderFree()) return null; const A = orderAxis(), p = local(e)[A.rows ? 1 : 0], dom = A.s.domain;
      const i = dom.findIndex((d) => Math.abs(A.s.mid(d) - p) <= A.s.step / 2); return i < 0 ? null : { k: "order", A, i, j: i, n: dom.length }; };
    const orderMove = (s, dx, dy) => {
      if (!s.groups) { s.groups = groupsOf(s.A); chart.unpin(); Tip.hide(); svg.classList.add("ch-reordering"); s.groups[s.i].forEach((n) => n.classList.add("ch-lifted")); }
      const d = s.A.rows ? dy : dx, st = s.A.s.step * (s.A.s.range[1] < s.A.s.range[0] ? -1 : 1);
      s.j = clamp(s.i + Math.round(d / st), 0, s.n - 1);
      s.groups.forEach((g, m) => { const off = m === s.i ? d : s.i < m && m <= s.j ? -st : s.j <= m && m < s.i ? st : 0;
        g.forEach((n) => { n.classList.toggle("ch-making-way", m !== s.i); n.style.transform = off ? `${s.A.rows ? `translate(0px, ${off}px)` : `translate(${off}px, 0px)`} ${cssOf(n)}` : ""; }); });
    };
    const orderEnd = (s) => {
      if (!s.groups) return; svg.classList.remove("ch-reordering");
      const all = s.groups.flat(); all.forEach((n) => n.classList.remove("ch-lifted", "ch-making-way"));
      if (s.j !== s.i) { all.forEach((n) => (n.style.transform = "")); const dom = s.A.s.domain.slice(); dom.splice(s.j, 0, dom.splice(s.i, 1)[0]); return reorder(dom); }
      all.forEach((n) => { const from = n.style.transform; if (!from) return; n.style.transform = ""; if (!G.reduced()) n.animate([{ transform: from }, { transform: cssOf(n) || "none" }], { duration: 420, easing: SPRING }); });
    };
    chart.handKey = (e) => {
      if (!orderFree()) return false; const A = orderAxis(), dir = (A.rows ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 })[e.key]; if (!dir) return false;
      const a = document.activeElement, n = a && a.closest && a.closest("[data-glide]"); if (!n || !svg.contains(n)) return false;
      e.preventDefault(); const dom = A.s.domain.map(String), i = dom.indexOf(glideKey(n)), j = clamp(i + dir, 0, dom.length - 1);
      if (i >= 0 && i !== j) { dom.splice(j, 0, dom.splice(i, 1)[0]); reorder(dom, n.getAttribute("data-glide")); }
      return true;
    };

    G.drag(svg, {
      start(e) {
        if (owned === e || e.target.closest(".ch-li, .c2-hd, button, a")) return null;
        if (pans()) { stop(); const z = !!chart._view && !e.shiftKey, m = mode();
          if (m === "x" && !z) return { k: "range", x0: local(e)[0] };
          return z || (m === "xy" && !svg.querySelector(".c2-lockg")) ? { k: "pan", v0: chart._view } : null; }
        return orderStart(e);
      },
      move(s, dx, dy) {
        if (s.k === "order") return orderMove(s, dx, dy);
        if (!s.on) { s.on = true; chart.unpin(); Tip.hide(); }
        if (s.k === "pan") { chart._free = true; show(moved(dx, mode() === "x" ? 0 : dy, s.v0, true)); return; }
        const fr = F(); s.band = s.band && s.band.isConnected ? s.band : el("rect", { class: "ch-zoomband", y: 0, height: fr.h, rx: 6 }, fr.over);
        s.a = clamp(s.x0, 0, fr.w); s.b = clamp(s.x0 + dx, 0, fr.w); s.band.setAttribute("x", f2(Math.min(s.a, s.b))); s.band.setAttribute("width", f2(Math.abs(s.b - s.a)));
      },
      end(s, vx, vy) {
        if (s.k === "order") return orderEnd(s);
        if (s.k === "range") { if (s.band) s.band.remove(); if (s.a == null || Math.abs(s.b - s.a) < 8) return; const sx = F().scales.x; glideTo({ ...(chart._view || {}), x: [sx.invert(Math.min(s.a, s.b)), sx.invert(Math.max(s.a, s.b))].sort((p, q) => p - q) }); return; }
        const v = chart._view; chart._free = false;
        if (v && !same(v, strict(v))) return glideTo(strict(v));
        if (!vx && !vy) return show(v, true);
        let cur = v;
        coastStop = G.coast(vx, mode() === "x" ? 0 : vy, (ddx, ddy) => { const n = moved(ddx, ddy, cur, false), still = same(n, cur); cur = n; show(n, true); return !still; }, { tau: 0.35, done: () => (coastStop = null) });
      },
    });
    const g = G.surface(svg, {
      kind: "pan", key: "chart:" + (mode() || "none"), hintHost: chart.plotEl,
      hint: () => (mode() === "order" ? HAND_HINT.order : mode() === "x" ? HAND_HINT.x : svg.querySelector(".c2-lockg") ? HAND_HINT.rect : null),
      active: () => pans() || orderFree(),
      wheel(d, e) {
        if (!pans()) return false; stop();
        const [px, py] = local(e);
        if (!d.zoom && Math.abs(d.dx) > Math.abs(d.dy)) { if (!chart._view) return false; show(moved(-d.dx, 0, chart._view, false)); return; }
        if (G.zoomEnd(level(), d.dy, VIEW)) return false;
        chart.unpin(); show(zoomedAt(Math.exp(-d.dy * (d.zoom ? 0.01 : 0.002)), px, py, chart._view));
      },
      keys(name) {
        if (!pans()) return false; const fr = F();
        if (name === "in" || name === "out") { glideTo(zoomedAt(name === "in" ? 1.5 : 1 / 1.5, fr.w / 2, fr.h / 2, chart._view)); return true; }
        if ((name === "next" || name === "prev") && chart._view) { glideTo(moved((name === "next" ? -0.2 : 0.2) * fr.w, 0, chart._view, false)); return true; }
        return false;
      },
      reset() { if (mode() === "order") restore(); else glideTo(null); },
      away: () => !!chart._view || !!chart._order0,
    });
    // after every drawing: what a drag does here, for the cursor (CSS)
    const draw0 = chart.draw;
    chart.draw = (reason, p) => { const had = svg.contains(document.activeElement); draw0(reason, p);
      // keys keep reaching the figure when the drawing replaced the element that had focus
      if (had && g.engaged && !svg.contains(document.activeElement)) { if (!svg.hasAttribute("tabindex")) svg.setAttribute("tabindex", "-1"); svg.focus({ preventScroll: true }); }
      const on = pans() || orderFree(); svg.classList.toggle("ch-hand", on); svg.classList.toggle("ch-zoomed", !!chart._view && pans());
      svg.classList.toggle("ch-hand-pan", pans() && (!!chart._view || (mode() === "xy" && !svg.querySelector(".c2-lockg")))); };
    // new data, a new spec or a case starts from the first view and the data's own order
    ["update", "reset"].forEach((n) => { const f = api[n]; api[n] = (...a) => { if (n === "reset" || a[0] !== undefined) { stop(); chart._view = null; chart._order0 = null; } return f(...a); }; });
    const d0 = api.destroy; api.destroy = () => { stop(); cancelAnimationFrame(raf); g.destroy(); d0(); };
  }

  /* ---------------------------------------------------------------- motion */
  // a line draws itself along its own direction through a mask (works for dotted lines too); returns a promise
  // and, through o.at(share) -> ms, the moment the pen reaches a share of the path (to pop markers on time)
  function drawIn(c, node, o = {}) {
    const dur = o.dur ?? 1100, delay = o.delay ?? 0;
    if (!c.animate) return { at: () => 0, done: Promise.resolve() };
    const d = node.getAttribute("d"); if (!d) return { at: () => 0, done: Promise.resolve() };
    const id = c.uid("mk"), m = el("mask", { id, maskUnits: "userSpaceOnUse", x: -c.m.l, y: -c.m.t, width: c.W, height: c.H }, c.defs);
    const sw = parseFloat(o.width ?? (getComputedStyle(node).strokeWidth || 2));
    const p = el("path", { d, fill: "none", stroke: "#fff", "stroke-width": sw + 10, "stroke-linecap": "round", "stroke-linejoin": "round" }, m);
    node.setAttribute("mask", `url(#${id})`);
    const L = p.getTotalLength() || 1;
    const a = p.animate([{ strokeDasharray: `${L} ${L}`, strokeDashoffset: L }, { strokeDasharray: `${L} ${L}`, strokeDashoffset: 0 }], { duration: dur, delay, easing: o.easing || EASE, fill: "backwards" });
    const done = a.finished.then(() => { node.removeAttribute("mask"); m.remove(); }, () => {});
    // invert the easing roughly: cubic-bezier(.22,.8,.24,1) reaches share s at about t = s^1.9 of its time
    return { at: (share) => delay + dur * Math.pow(clamp(share, 0, 1), 1.9), done };
  }
  // reveal a full-size mark by clip-path (never width or scaleX): dir "x" grows left→right, "-x" right→left, "y" bottom→top, "-y" top→bottom
  function reveal(c, node, o = {}) {
    if (!c.animate) return;
    const dir = o.dir || "y", from = { x: "inset(0 100% 0 0)", "-x": "inset(0 0 0 100%)", y: "inset(100% 0 0 0)", "-y": "inset(0 0 100% 0)" }[dir];
    node.animate([{ clipPath: from }, { clipPath: "inset(0 0 0 0)" }], { duration: o.dur ?? 700, delay: o.delay ?? 0, easing: EASE, fill: "backwards" });
  }
  function pop(c, node, o = {}) {
    if (!c.animate) return;
    node.style.transformBox = "fill-box"; node.style.transformOrigin = "center";
    node.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1.2)", opacity: 1, offset: 0.6 }, { transform: "scale(1)", opacity: 1 }], { duration: o.dur ?? 420, delay: o.delay ?? 0, easing: SPRING, fill: "backwards" });
  }
  function fade(c, node, o = {}) {
    if (!c.animate) return;
    const r = o.rise ?? 4;
    node.animate(r ? [{ opacity: 0, transform: `translateY(${r}px)` }, { opacity: 1, transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }], { duration: o.dur ?? 500, delay: o.delay ?? 0, easing: EASE, fill: "backwards" });
  }
  // FLIP for redraws caused by data changes: marks with data-glide move from where they were
  function snapshot(svg) { const m = new Map(); svg.querySelectorAll("[data-glide]").forEach((n) => { try { const b = n.getBBox(); m.set(n.getAttribute("data-glide"), b); } catch (e) {} }); return m; }
  // a re-sort or filter moves at the house reorder speed (Change.DUR, tokens.css --dur-change)
  function glide(svg, prev) {
    if (Charts.reduced()) return;
    const D = (root.Change && root.Change.DUR) || 260;
    svg.querySelectorAll("[data-glide]").forEach((n) => {
      const k = n.getAttribute("data-glide"), a = prev.get(k);
      if (!a) { n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: EASE, fill: "backwards" }); return; }
      let b; try { b = n.getBBox(); } catch (e) { return; }
      const dx = a.x - b.x, dy = a.y - b.y, sx = b.width ? a.width / b.width : 1, sy = b.height ? a.height / b.height : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
      const mode = n.getAttribute("data-glide-mode") || "move";
      n.style.transformBox = "view-box"; n.style.transformOrigin = "0 0";
      // bars that change length grow from their old length by clip, not by stretching
      if (mode === "move" || n.tagName === "text" || n.tagName === "g") n.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: D, easing: EASE });
      else n.animate([{ transform: `translate(${dx}px, ${dy}px)`, opacity: 0.85 }, { transform: "none", opacity: 1 }], { duration: D, easing: EASE });
    });
  }

  // Use the rendered centre so an interrupted field switch starts where the same point is on screen.
  function pointPositions(svg) {
    const m = new Map(), toScreen = svg.getScreenCTM();
    if (!toScreen) return m;
    svg.querySelectorAll("[data-point-id]").forEach((n) => { const t = n.getScreenCTM(); if (t) m.set(n.getAttribute("data-point-id"), new DOMPoint(t.e, t.f)); });
    return m;
  }
  // a point drawn before glides from there; a point new to this drawing fades in where it lands
  function glidePoints(svg, prev) {
    if (Charts.reduced()) return;
    svg.querySelectorAll("[data-point-id]").forEach((n) => {
      const a = prev.get(n.getAttribute("data-point-id")), p = n.parentNode.getScreenCTM();
      if (!a) { n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: 160, easing: EASE, fill: "backwards" }); return; }
      if (!p || !n.transform.baseVal.numberOfItems) return;
      const to = n.transform.baseVal.getItem(0).matrix, from = a.matrixTransform(p.inverse());
      if (!(Math.hypot(from.x - to.e, from.y - to.f) > 0.5)) return;
      n.animate([{ transform: `translate(${from.x}px,${from.y}px)` }, { transform: `translate(${to.e}px,${to.f}px)` }], { duration: 540, easing: Charts.EASE });
    });
  }

  /* ---------------------------------------------------------------- downloads */
  const save = (fname, type, data) => { const a = document.createElement("a"); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = fname; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400); if (root.G && root.G.toast) root.G.toast(Charts.t(`Downloaded ${fname}`, `已下载 ${fname}`)); };
  Charts.save = save;
  // the SVG with every colour written in, so it looks the same outside the page; the legend goes along as text
  function svgOut(chart) {
    const svg = chart.svg, cl = svg.cloneNode(true), src = [svg, ...svg.querySelectorAll("*")], dst = [cl, ...cl.querySelectorAll("*")];
    const props = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "font-family", "font-size", "font-weight", "stop-color", "stop-opacity", "text-anchor", "dominant-baseline"];
    const drop = [];
    src.forEach((n, i) => { const cs = getComputedStyle(n), d = dst[i]; if (i && (cs.display === "none" || n.classList.contains("ch-hit") || n.closest(".ch-cross"))) { drop.push(d); return; }
      props.forEach((k) => { const v = cs.getPropertyValue(k); if (v && v !== "normal" && v !== "auto") d.setAttribute(k, v); });
      ["style", "class", "tabindex", "mask", "role", "data-s", "data-k", "data-glide"].forEach((a) => d.removeAttribute(a)); });
    drop.forEach((d) => d.remove());
    const W = chart.size.W, bg = Charts.resolve("var(--paper)"), ink = Charts.resolve("var(--ink-2)");
    let legendH = 0, leg = "";
    // the one legend swatch, as on the page (Charts.legendSwatch): the house marker for points, dots and lines (core,
    // paper ring, faint halo), a flat chip for bars and areas
    const sw = (it, x) => { const col = Charts.resolve(it.color || chart.colorOf(it.key)), sh = it.shape, pt = Charts.POINT_SHAPES.includes(sh);
      if (!pt && sh && sh !== "dot" && sh !== "line") return `<rect x="${x}" y="8" width="10" height="10" rx="3" fill="${col}"/>`;
      const c = 3 * 1.14, d = (r) => Charts.shapePath(pt ? sh : "circle", r);
      return `<g transform="translate(${x + 5},13)"><path d="${d(c + 3)}" fill="${col}" fill-opacity=".12"/><path d="${d(c + 1.1)}" fill="${bg}"/><path d="${d(c)}" fill="${col}"/></g>`; };
    if (chart.legendItems && chart.legendItems.length) {
      let x = 10; legendH = 26;
      chart.legendItems.forEach((it) => { const lab = Charts.label(it.label ?? it.key) + (it.count != null ? `  ${it.count}` : ""); leg += `${sw(it, x)}<text x="${x + 15}" y="17" font-size="12" font-family="Inter, sans-serif" fill="${ink}">${esc(lab)}</text>`; x += 30 + Charts.measure(lab, "500 12px Inter"); });
    }
    const H = chart.size.H + legendH;
    cl.setAttribute("xmlns", NS); cl.setAttribute("width", W); cl.setAttribute("height", H); cl.setAttribute("viewBox", `0 ${-legendH} ${W} ${H}`);
    cl.insertAdjacentHTML("afterbegin", `<rect x="0" y="${-legendH}" width="${W}" height="${H}" fill="${bg}"/>` + (leg ? `<g transform="translate(0,${-legendH})">${leg}</g>` : ""));
    return new XMLSerializer().serializeToString(cl);
  }
  function pngOut(chart, scale) {
    const s = svgOut(chart), img = new Image(), W = chart.size.W, H = chart.size.H + (chart.legendItems && chart.legendItems.length ? 26 : 0);
    return new Promise((res, rej) => { img.onload = () => { const cv = document.createElement("canvas"); cv.width = W * scale; cv.height = H * scale; const x = cv.getContext("2d"); x.scale(scale, scale); x.drawImage(img, 0, 0, W, H); cv.toBlob(res, "image/png"); }; img.onerror = rej; img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s); });
  }
  // the data shown, as CSV: the type's own csv(chart) when it has one, else the rows as given
  Charts.csv = (head, rows) => [head, ...rows].map((r) => r.map((v) => { const t = v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}` : String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(",")).join("\n") + "\n";
  function csvOut(chart) {
    if (chart.def.csv) { const r = chart.def.csv(chart); return typeof r === "string" ? r : Charts.csv(r[0], r.slice(1)); }
    const d = Array.isArray(chart.data) ? chart.data : [];
    if (!d.length) return "";
    if (typeof d[0] !== "object") return Charts.csv(["value"], d.map((v) => [v]));
    const head = [...new Set(d.flatMap((r) => Object.keys(r)))].filter((k) => typeof d[0][k] !== "object" || d[0][k] instanceof Date);
    return Charts.csv(head, d.map((r) => head.map((k) => r[k])));
  }
  function dlMenu(btn, api) {
    document.querySelectorAll(".ch-menu").forEach((m) => m.remove());
    const m = document.createElement("div"); m.className = "ch-menu"; m.setAttribute("role", "menu");
    const items = [["svg", Charts.t("Image (SVG)", "图片（SVG）"), Charts.t("Colours written in", "颜色已写入")], ["png", Charts.t("Image (PNG)", "图片（PNG）"), Charts.t("2× for slides", "2 倍，适合幻灯片")], ["csv", Charts.t("Data (CSV)", "数据（CSV）"), Charts.t("The values shown", "图上显示的数值")]];
    m.innerHTML = `<div class="ch-mh">${Charts.t("Download", "下载")}</div>` + items.map(([k, a, b]) => `<button type="button" role="menuitem" data-k="${k}"><b>${a}</b><span>${b}</span></button>`).join("");
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect(); m.style.left = Math.min(innerWidth - m.offsetWidth - 10, Math.max(10, r.right - m.offsetWidth)) + "px"; m.style.top = (r.bottom + 6 + m.offsetHeight > innerHeight ? r.top - m.offsetHeight - 6 : r.bottom + 6) + "px";
    const close = () => { m.classList.add("out"); setTimeout(() => m.remove(), 160); document.removeEventListener("pointerdown", off, true); removeEventListener("keydown", esc_, true); };
    const off = (e) => { if (!m.contains(e.target) && e.target !== btn) close(); };
    const esc_ = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    if (window.Controls && Controls.own) Controls.own(m, btn, close);
    setTimeout(() => { document.addEventListener("pointerdown", off, true); addEventListener("keydown", esc_, true); });
    m.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; close(); const k = b.dataset.k; if (k === "svg") api.exportSVG({ download: true }); else if (k === "png") api.exportPNG({ download: true }); else api.exportCSV({ download: true }); };
    m.querySelector("button").focus();
  }

  // for views that are not a mounted chart: call draw({ W, H }) once the host's size has been still ~140 ms
  Charts.follow = (host, draw, ms = 140) => {
    let t = 0, last = "";
    const run = () => { if (!host.isConnected || !host.clientWidth) return; const W = host.clientWidth, H = host.clientHeight, k = `${W}x${H}`; if (k === last) return; last = k; draw({ W, H }); };
    const ro = new ResizeObserver(() => { clearTimeout(t); if (!last) return run(); t = setTimeout(run, ms); });
    ro.observe(host);
    return { destroy() { ro.disconnect(); clearTimeout(t); }, now() { last = ""; run(); } };
  };

  /* ---------------------------------------------------------------- small multiples */
  // Charts.facets(host, { data, by: (row) => facetKey, order?, spec, share: "both"|"x"|"y"|"none", minW: 220, cell: 200 })
  // one chart per facet in a grid that wraps by width; shared scales by default so the panels compare
  Charts.facets = (host, o) => {
    const wrap = document.createElement("div"); wrap.className = "ch-facets"; wrap.style.setProperty("--ch-fw", (o.minW || 220) + "px"); if (o.cell) wrap.style.setProperty("--ch-fh", o.cell + "px");
    host.appendChild(wrap);
    const groups = new Map(); (o.data || []).forEach((r) => { const k = o.by(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    const keys = o.order || [...groups.keys()];
    const share = o.share || "both", sel = o.spec.selection || Charts.selection();
    const xs = o.xOf ? Charts.extent(o.data, o.xOf) : null, ys = o.yOf ? Charts.extent(o.data, o.yOf) : null;
    const charts = keys.map((k) => {
      const cell = document.createElement("div"); cell.className = "ch-facet"; cell.innerHTML = `<div class="ch-ft">${esc(Charts.label(o.labelOf ? o.labelOf(k) : k))}</div>`; wrap.appendChild(cell);
      // each chart's least size is its cell's (a lone chart's 200 × 196 px floor, or its type's, would make every cell's
      // plot scroll and hide its axes); the height is what the cell leaves under the facet title
      const spec = { minW: o.minW || 220, minH: Math.max(100, (o.cell || 180) - 26), ...o.spec, data: groups.get(k) || [], selection: sel, title: o.labelOf ? o.labelOf(k) : k, legend: false };
      if (xs && (share === "both" || share === "x")) spec.xDomain = xs;
      if (ys && (share === "both" || share === "y")) spec.yDomain = ys;
      return Charts.mount(cell, spec);
    });
    return { charts, selection: sel, destroy() { charts.forEach((c) => c.destroy()); wrap.remove(); } };
  };

  root.Charts = Charts;
})(typeof window !== "undefined" ? window : this);
