/* Slim charts: relationships, trade-offs, hierarchies and flows, on charts-core.js and charts-dist.js —
   scatter with marginal boxes (brushing, logo markers, restyle picker), bubble, connected scatter, hexbin,
   regression with a band, calibration curve, parallel coordinates, radar, dense heatmap, Pareto frontier,
   treemap, icicle, sankey and funnel; plus Charts.rel.assoc / correlation measures for a correlation matrix.
   Options per type: README-dist-rel.md. */
(function () {
  "use strict";
  const C = window.Charts;
  if (!C || !C.dist) throw new Error("charts-rel.js needs charts-core.js and charts-dist.js first");
  const { el, esc, clamp } = C;
  const D = C.dist, { five, boxG, boxTip, groups, keyOf, tl, acc, num, quantile, mean, sum } = D;
  const L = (v) => C.label(v);
  const f2 = (v) => +(+v).toFixed(2);
  const fmtOf = (A, sc) => (v) => (A.format ? C.fmt(v, A.format) : sc && sc.fmt ? sc.fmt(v) : C.fmt(v));
  // a value axis: a given domain as it is; otherwise the data's extent, padded a little but never below 0 for data that isn't
  const valAxis = (A, ext, pad = 0.05) => { if (A.domain) return { type: A.type || "linear", nice: false, ...A, pad: 0 };
    const d = (ext[1] - ext[0]) * pad || Math.abs(ext[1]) * 0.1 || 1, lo = ext[0] >= 0 ? Math.max(0, ext[0] - d) : ext[0] - d; return { type: "linear", ...A, pad: 0, domain: [lo, ext[1] + d] }; };

  /* ================================================================ markers and the reader's styles (§11)
     A point is one <g transform="translate(x,y)"> holding a paper disc (so a line passing under it disappears),
     an optional ring, and either a shape or the group's logo badge — all in the chart's own coordinates, so logo,
     ring and point share one centre. No outline unless it encodes a field the reader chose. */
  function roundedPoly(P, k) {
    let d = ""; const n = P.length;
    for (let i = 0; i < n; i++) { const p = P[i], a = P[(i - 1 + n) % n], b = P[(i + 1) % n], da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
      d += `${i ? "L" : "M"}${f2(p[0] + ((a[0] - p[0]) * k) / da)},${f2(p[1] + ((a[1] - p[1]) * k) / da)}Q${f2(p[0])},${f2(p[1])} ${f2(p[0] + ((b[0] - p[0]) * k) / db)},${f2(p[1] + ((b[1] - p[1]) * k) / db)}`; }
    return d + "Z";
  }
  const SHAPES = {
    circle: { en: "Circle", zh: "圆形", d: (r) => `M${-r},0a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z` },
    square: { en: "Rounded square", zh: "圆角方块", d: (r) => roundedPoly([[-r * 0.9, -r * 0.9], [r * 0.9, -r * 0.9], [r * 0.9, r * 0.9], [-r * 0.9, r * 0.9]], r * 0.34) },
    triangle: { en: "Soft triangle", zh: "圆角三角", d: (r) => roundedPoly([[0, -r * 1.15], [r * 1.1, r * 0.78], [-r * 1.1, r * 0.78]], r * 0.34) },
    leaf: { en: "Leaf", zh: "叶形", d: (r) => { const s = r * 0.92, k = s * 0.3; return `M${-s},0A${s},${s} 0 0 1 0,${-s}H${s - k}Q${s},${-s} ${s},${-s + k}V0A${s},${s} 0 0 1 0,${s}H${-s + k}Q${-s},${s} ${-s},${s - k}Z`; } },
    hexagon: { en: "Soft hexagon", zh: "圆角六边形", d: (r) => roundedPoly([0, 1, 2, 3, 4, 5].map((k) => [Math.cos(((60 * k - 90) * Math.PI) / 180) * r * 1.08, Math.sin(((60 * k - 90) * Math.PI) / 180) * r * 1.08]), r * 0.3) },
  };
  const SHAPE_ORDER = ["circle", "triangle", "hexagon", "square", "leaf"];
  // a brand logo as SVG parts (inner markup + its measured square viewBox), or null for a name without one
  const LOGO = {};
  function logoParts(name) {
    const B = window.BRAND, I = window.BRAND_ICONS; if (!B || !I) return null;
    const k = B.match(name); if (!k || !I[k]) return null; if (LOGO[k]) return LOGO[k];
    const svg = I[k].svg, vb = (B.VB && B.VB[k]) || (svg.match(/viewBox="([^"]+)"/) || [0, "0 0 24 24"])[1];
    const attrs = (svg.match(/^<svg([^>]*)>/) || [0, ""])[1].replace(/\s(style|viewBox|xmlns|width|height|class)="[^"]*"/g, "");
    return (LOGO[k] = { vb, inner: svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, ""), attrs, color: B.color(name) });
  }
  const RINGS = { solid: ["Solid ring", "实线圈", ""], dotted: ["Dotted ring", "点线圈", "0.01 3.4"], dashed: ["Dashed ring", "虚线圈", "3.5 3"], none: ["No ring", "无圈", ""] };

  // the reader's choices per group: colour ("logo" or a palette index) and marker ("logo" or a shape), kept in
  // localStorage under one key; every chart that uses the same key redraws when it changes
  const STORES = {};
  C.styles = (key, defaults = {}) => {
    if (STORES[key]) return STORES[key];
    const read = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; } };
    const write = (v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} dispatchEvent(new CustomEvent("c2style", { detail: key })); };
    const st = {
      key, defaults,
      raw: () => read(),
      // a group's marker follows the page's point style unless the reader picked one for it: a logo only under "logo"
      get(g, i = 0) { const all = read(), d = defaults[g] || {}, mode = all.points || "soft", group = all.g?.[g] || {};
        const fb = d.fb || SHAPE_ORDER[i % SHAPE_ORDER.length], v = { c: "logo", fb, ...d, ...group };
        v.s = group.marks?.[mode] ?? (mode === "logo" ? "logo" : group.s === "logo" && all.points ? fb : group.s ?? d.s ?? fb);
        const lp = logoParts(g); v.logoMissing = v.s === "logo" && !lp;
        if (v.c === "logo" && !lp) v.c = i % C.PALETTE; if (v.logoMissing) v.s = v.fb;
        v.color = v.c === "logo" ? lp.color : C.color(+v.c); v.shape = v.s === "logo" ? v.fb : v.s; v.logo = v.s === "logo" && !!lp; return v; },
      set(g, { s, ...patch }) { const all = read(); all.g = all.g || {}; const old = all.g[g] || {};
        all.g[g] = { ...old, ...patch, ...(s == null ? {} : { marks: { ...old.marks, [all.points || "soft"]: s } }) }; write(all); },
      setAll(groupsList, s) { const all = read(); all.g = all.g || {}; groupsList.forEach((g, i) => { const old = all.g[g] || {}, mark = s === "shapes" ? defaults[g]?.fb || SHAPE_ORDER[i % SHAPE_ORDER.length] : s;
        all.g[g] = { ...old, marks: { ...old.marks, [all.points || "soft"]: mark } }; }); write(all); },
      outline: () => read().outline || null,                 // the field whose values get rings, or null
      setOutline(field) { const all = read(); all.outline = field; write(all); },
      ring(v, i = 0) { const r = (read().rings || {})[v]; return r || ["solid", "dotted", "dashed"][i % 3]; },
      setRing(v, r) { const all = read(); all.rings = { ...(all.rings || {}), [v]: r }; write(all); },
      reset() { write({}); },
      // the page's point style: "soft" (filled tint, the house default) | "rings" | "logo" (every group's logo where it has one)
      pointStyle: () => read().points || "soft",
      setPointStyle(v) { const all = read(); all.points = v; write(all); },
    };
    return (STORES[key] = st);
  };
  // the store a chart uses: spec.styles (a key) or one per chart
  // without styleDefaults a group's colour is the chart's series colour (the one every chart type gives this series, so
  // a scatter or frontier agrees with the dots and bars beside it; never a brand colour of its own), and with a plan
  // (Encode.plan, through the core) one field is colour only, so every group takes the same round marker; the
  // reader's own picks still win
  const storeOf = (c) => { const sd = c.spec.styleDefaults, st = C.styles(c.spec.styles || `charts.styles.${c.spec.type}.${c.chart.id}`, sd || {});
    if (!sd) c.chart.series.forEach((s) => { const d = st.defaults[s.key] || (st.defaults[s.key] = {}); d.c = C.colorId(c.color(s.key), c.ink(s.key)); if (c.chart.enc) d.fb = "circle"; });
    return st; };
  function wireStyles(c) { const ch = c.chart; if (ch._c2st) return; ch._c2st = true; addEventListener("c2style", (e) => { if (e.detail === storeOf(ch.frame).key && ch.el.isConnected) ch.draw("redraw"); }); }

  function pointStyle(c, st, G, n, limit, hex = false) {
    const ps = c.spec.pointStyle || st.pointStyle(), hiddenLogos = n > limit;
    ["rings", "solid"].forEach((k) => c.svg.classList.toggle("c2-pts-" + k, ps === k));
    if (hex) {
      c.notice(`${C.fmt(n)} points · hexagons show counts${ps === "logo" ? "; no individual logos" : ""}`,
        `${C.fmt(n)} 个点 · 六边形表示数量${ps === "logo" ? "，不单独显示 Logo" : ""}`);
      return true;
    }
    const groups = G.filter((g) => g.rows.length);
    if (hiddenLogos && (ps === "logo" || groups.some((g, i) => st.get(g.key, i).logo))) {
      c.notice(`${C.fmt(n)} points · shapes keep dense marks readable`, `${C.fmt(n)} 个点 · 密集时用形状代替 Logo`);
    } else {
      const missing = groups.filter((g, i) => st.get(g.key, i).logoMissing).map((g) => g.label).join(" · ");
      if (missing) c.notice(`Shapes for groups without a logo: ${missing}`, `没有 Logo 的组用形状：${missing}`);
    }
    return hiddenLogos;
  }

  // one marker; size = radius of the shape (logo badges are a little larger)
  function marker(c, parent, { x, y, g, gi, st, size = 5.6, ring = null, disc = false, cls = "", noLogo = false }) {
    const v = st.get(g, gi); if (noLogo) v.logo = false;
    const node = el("g", { class: `c2-pt ${cls}`, transform: `translate(${f2(x)},${f2(y)})`, style: `--c:${v.color}` }, parent);
    const pi = el("g", { class: "pi" }, node), lp = v.logo ? logoParts(g) : null;
    // a logo badge scales with the point size (18 px at a full-size point, 10 px when many points share the plot)
    const LS = clamp(size * 3.2, 10, 18);
    if (disc) el("circle", { class: "bk", r: lp ? LS / 2 + 3.5 : size + 3.5 }, pi);
    if (ring && ring !== "none") el("circle", { class: "ring", r: lp ? LS / 2 + 2 : size + 2.6, "stroke-dasharray": RINGS[ring][2] || null }, pi);
    if (lp) { const li = LS * 0.62; el("circle", { class: "lt", r: LS / 2 }, pi); const s = el("svg", { x: -li / 2, y: -li / 2, width: li, height: li, viewBox: lp.vb }, pi); s.innerHTML = lp.inner; lp.attrs.replace(/([\w-]+)="([^"]*)"/g, (_, k, val) => s.setAttribute(k, val)); }
    else if (houseDot(c, v.shape)) { const g2 = window.SlimLines.dot(pi, 0, 0, { style: "B", r: size * 0.86, shape: v.shape, color: v.color, ratio: c.svg.classList.contains("c2-dense") ? "D" : undefined }); g2.classList.add("mk-h"); }
    else el("path", { class: "mk", d: SHAPES[v.shape].d(size) }, pi);
    return node;
  }
  // the house marker (SlimLines.dot: flat core, paper ring, faint halo) for the default soft points; the reader's
  // "rings" and "solid" styles and the shapes it has no form for (hexagon, leaf) keep the outlined shape
  const HOUSE = new Set(["circle", "square", "triangle", "diamond"]);
  const houseDot = (c, shape) => !!(window.SlimLines && HOUSE.has(shape) && !c.svg.classList.contains("c2-pts-rings") && !c.svg.classList.contains("c2-pts-solid"));
  // a small marker swatch as an inline SVG string (legend, picker)
  function swatch(g, gi, st, size = 22, over = {}) {
    const v = { ...st.get(g, gi), ...over }, lp = logoParts(g), logo = (over.s ?? v.s) === "logo" && lp && !over.noLogo, col = over.c != null ? (over.c === "logo" ? (lp ? lp.color : v.color) : C.color(+over.c)) : v.color;
    if (logo) { const li = size * 0.62; return `<svg width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" style="--c:${col}"><circle class="c2-lt" r="${size / 2}"/><svg x="${-li / 2}" y="${-li / 2}" width="${li}" height="${li}" viewBox="${lp.vb}"${lp.attrs}>${lp.inner}</svg></svg>`; }
    const shp = (over.s && over.s !== "logo") ? over.s : v.shape;
    if (!over.picker && window.SlimLines && HOUSE.has(shp) && st.pointStyle() === "soft") return window.SlimLines.swatch(col, { shape: shp }).outerHTML;
    return `<svg width="${size}" height="${size}" viewBox="-11 -11 22 22" style="--c:${col}"><path class="c2-sw-mk" d="${SHAPES[shp].d(6.5)}"/></svg>`;
  }
  // the restyle picker: colour (the logo's own, or the series palette) and marker (logo or a shape) for one group,
  // "Set every group to", and Reset. Changes apply to every chart sharing the store, and are remembered. o.colourOnly:
  // the chart draws no point markers (lines, areas, violins), so it offers colours only: every choice shown must show
  function picker(anchor, g, gi, st, allGroups, o = {}) {
    document.querySelectorAll(".c2-pop").forEach((p) => p.remove());
    const pop = document.createElement("div"); pop.className = "c2-pop"; pop.setAttribute("role", "dialog");
    const paint = () => { const v = st.get(g, gi), lp = logoParts(g);
      pop.innerHTML = `<div class="c2-pop-h">${window.brandIcon ? window.brandIcon(g, { size: 16 }) : ""}<b>${esc(g)}</b></div>
        <div class="c2-pop-l">${C.t("Colour: the logo's own, or one from the chart palette", "颜色：用 logo 自己的颜色，或从图表色板里选")}</div>
        <div class="c2-cols">${lp ? `<button type="button" class="c2-c logo${v.c === "logo" ? " on" : ""}" data-c="logo" title="${C.t("Logo colour", "Logo 颜色")}" style="--av:${lp.color}"></button>` : ""}${Array.from({ length: C.PALETTE }, (_, i) => `<button type="button" class="c2-c${String(v.c) === String(i) ? " on" : ""}" data-c="${i}" style="--av:${C.color(i)}"></button>`).join("")}</div>
        ${o.colourOnly ? "" : `<div class="c2-pop-l">${C.t("Marker: its logo or a shape", "标记：用 logo 或形状")}</div>
        <div class="c2-shapes">${(lp ? ["logo"] : []).concat(Object.keys(SHAPES)).map((k) => `<button type="button" class="c2-s${(k === "logo" ? v.logo : !v.logo && v.shape === k) ? " on" : ""}" data-s="${k}" title="${k === "logo" ? "Logo" : C.t(SHAPES[k].en, SHAPES[k].zh)}">${swatch(g, gi, st, 22, { s: k })}</button>`).join("")}</div>`}
        ${allGroups && allGroups.length > 1 ? `<div class="c2-pop-l">${o.colourOnly ? "" : C.t("Set every group to", "所有组都用")}</div><div class="c2-pop-row">${o.colourOnly ? "" : `<button type="button" class="c2-b" data-all="logo">${C.t("Logos", "Logo")}</button><button type="button" class="c2-b" data-all="shapes">${C.t("Shapes", "形状")}</button>`}<span style="flex:1"></span><button type="button" class="c2-b" data-reset="1">${C.t("Reset styles", "恢复默认样式")}</button></div>` : ""}
        <div class="c2-pop-n">${C.t("Applies to every chart on this page that shows these groups, and is remembered.", "本页显示这些组的图表都会一起变，并会记住。")}</div>`; };
    paint(); document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect(); pop.style.left = Math.min(innerWidth - pop.offsetWidth - 12, Math.max(12, r.left)) + "px"; pop.style.top = (r.bottom + 8 + pop.offsetHeight > innerHeight - 12 ? Math.max(12, r.top - pop.offsetHeight - 8) : r.bottom + 8) + "px";
    pop.onclick = (e) => { const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.c != null) st.set(g, { c: b.dataset.c }); else if (b.dataset.s) st.set(g, { s: b.dataset.s }); else if (b.dataset.all) st.setAll(allGroups, b.dataset.all); else if (b.dataset.reset) st.reset();
      b.animate([{ transform: "scale(.88)" }, { transform: "scale(1)" }], { duration: 260, easing: C.SPRING }); paint(); };
    const close = () => { pop.classList.add("out"); setTimeout(() => pop.remove(), 160); document.removeEventListener("pointerdown", off, true); removeEventListener("keydown", key, true); };
    const off = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    if (window.Controls && Controls.own) Controls.own(pop, anchor, close);
    setTimeout(() => { document.addEventListener("pointerdown", off, true); addEventListener("keydown", key, true); });
  }
  // a legend of groups whose entries open the picker; hover lights the group's points
  function styleLegend(c, G, st, { counts, extra = "", noLogo = false } = {}) {
    const ch = c.chart, Lg = ch.legendEl; c.legend([]);
    if (c.spec.legend === false) return;
    ch.topEl.classList.remove("empty");
    Lg.innerHTML = G.map((g, i) => `<button type="button" class="ch-li c2-li" data-k="${esc(g.key)}" title="${C.t("Hover to light, click to change its colour or marker", "悬停高亮，点击可换颜色或标记")}">${swatch(g.key, i, st, 20, noLogo ? { noLogo: true } : {})}<span>${esc(g.label)}</span>${counts ? `<b class="ch-n">${esc(counts(g))}</b>` : ""}</button>`).join("") + extra;
    Lg.querySelectorAll(".c2-li").forEach((b, i) => { b.onpointerenter = () => ch.focus(b.dataset.k); b.onpointerleave = () => ch.focus(null); b.onclick = () => picker(b, b.dataset.k, i, st, G.map((g) => g.key)); });
  }

  /* ================================================================ a 2-D selection: brushed rectangle and locked box ranges
     range = [x0, x1, y0, y1] (open sides ±Infinity) in the chart's selection, source "rect:<x>:<y>". Dragging on empty
     plot area draws a rectangle; a marginal box locks its P25–P75 on its axis (two boxes = a rectangle, AND); the
     handles move one side; Esc, Clear, a click on empty area or a second click on the same box releases. */
  function rectSel(c, { sx, sy, rows, xf, yf, xName, yName, F }) {
    const chart = c.chart, sel = chart.selection, key = keyOf(c), src = `rect:${xName}:${yName}`;
    const mine = () => sel.range && sel.source === src ? sel.range : null;
    const inR = (r, d) => { const x = num(xf(d)), y = num(yf(d)); return x != null && y != null && x >= r[0] && x <= r[1] && y >= r[2] && y <= r[3]; };
    const lab = (r) => [isFinite(r[0]) || isFinite(r[1]) ? `${xName} ${isFinite(r[0]) ? F.x(r[0]) : "…"}–${isFinite(r[1]) ? F.x(r[1]) : "…"}` : "", isFinite(r[2]) || isFinite(r[3]) ? `${yName} ${isFinite(r[2]) ? F.y(r[2]) : "…"}–${isFinite(r[3]) ? F.y(r[3]) : "…"}` : ""].filter(Boolean).join(C.t(" and ", " 且 "));
    const set = (r) => { if (!r || r.every((v, i) => (i % 2 ? v === Infinity : v === -Infinity))) { if (mine()) sel.clear(); return; } sel.set(rows.filter((d) => inR(r, d)).map((d) => String(key(d))), { range: r, source: src, label: lab(r) }); };
    const [X0, X1] = sx.domain, [Y0, Y1] = sy.domain;
    const px = (r) => [sx(Math.max(r[0], X0)), sx(Math.min(r[1], X1)), sy(Math.min(r[3], Y1)), sy(Math.max(r[2], Y0))];
    const bandG = el("g", { class: "c2-lockg" }, c.under), pv = el("g", { class: "c2-pv" }, c.under), top = el("g", { class: "c2-handles" }, c.over);
    const paint = (r) => { if (!r) { bandG.innerHTML = top.innerHTML = ""; return; } const [a, b, t, u] = px(r);
      bandG.innerHTML = `<rect class="c2-lock" x="${f2(a)}" y="${f2(t)}" width="${f2(Math.max(0, b - a))}" height="${f2(Math.max(0, u - t))}" rx="8"/>`;
      const hx = (end, at) => `<g class="c2-hd x" data-end="${end}"><line class="hit" x1="${f2(at)}" x2="${f2(at)}" y1="${f2(t)}" y2="${f2(u)}"/><line class="ed" x1="${f2(at)}" x2="${f2(at)}" y1="${f2(t + 4)}" y2="${f2(u - 4)}"/><rect class="kn" x="${f2(at - 3.5)}" y="${f2((t + u) / 2 - 12)}" width="7" height="24" rx="3.5"/></g>`;
      const hy = (end, at) => `<g class="c2-hd y" data-end="${end}"><line class="hit" y1="${f2(at)}" y2="${f2(at)}" x1="${f2(a)}" x2="${f2(b)}"/><line class="ed" y1="${f2(at)}" y2="${f2(at)}" x1="${f2(a + 4)}" x2="${f2(b - 4)}"/><rect class="kn" y="${f2(at - 3.5)}" x="${f2((a + b) / 2 - 12)}" height="7" width="24" rx="3.5"/></g>`;
      top.innerHTML = (isFinite(r[0]) ? hx("0", a) : "") + (isFinite(r[1]) ? hx("1", b) : "") + (isFinite(r[3]) ? hy("3", t) : "") + (isFinite(r[2]) ? hy("2", u) : ""); };
    paint(mine());
    const hit = D.hitRect(c);
    // the pointer in the plot's own coordinates (the plot group sits inside the chart's margins, and the block may be zoomed)
    const local = (e) => { const m = c.under.getScreenCTM(); if (!m) return [0, 0]; const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return [q.x, q.y]; };
    // drag on empty area: a rectangle; a click there releases
    hit.addEventListener("pointerdown", (e) => {
      if (e.button || (chart.hand && chart.hand.takes(e))) return; e.preventDefault(); C.tip.hide(); hit.setPointerCapture(e.pointerId);
      const [x0, y0] = local(e); let last = e, raf = 0, moved = false, r = null;
      const step = () => { raf = 0; const [x1, y1] = local(last); if (Math.abs(x1 - x0) + Math.abs(y1 - y0) > 4) moved = true; if (!moved) return;
        const a = sx.invert(clamp(Math.min(x0, x1), 0, c.w)), b = sx.invert(clamp(Math.max(x0, x1), 0, c.w)), t = sy.invert(clamp(Math.max(y0, y1), 0, c.h)), u = sy.invert(clamp(Math.min(y0, y1), 0, c.h));
        r = [a, b, t, u]; paint(r); };
      const mv = (m) => { last = m; if (!raf) raf = requestAnimationFrame(step); };
      hit.addEventListener("pointermove", mv);
      hit.addEventListener("pointerup", () => { hit.removeEventListener("pointermove", mv); cancelAnimationFrame(raf); if (moved && r) set(r); else if (mine()) sel.clear(); }, { once: true });
    });
    // handles move one side; the band follows every frame, the selection catches up every ~120 ms
    top.addEventListener("pointerdown", (e) => {
      const h = e.target.closest(".c2-hd"); if (!h || !mine()) return; e.preventDefault(); e.stopPropagation(); C.tip.hide(); top.setPointerCapture(e.pointerId);
      const k = +h.dataset.end; let r = mine().slice(), raf = 0, last = e, tm = 0;
      const step = () => { raf = 0; const [x, y] = local(last), v = k < 2 ? clamp(sx.invert(x), X0, X1) : clamp(sy.invert(y), Y0, Y1);
        if (k === 0) r[0] = Math.min(v, r[1]); else if (k === 1) r[1] = Math.max(v, r[0]); else if (k === 2) r[2] = Math.min(v, r[3]); else r[3] = Math.max(v, r[2]);
        paint(r); if (!tm) tm = setTimeout(() => { tm = 0; set(r.slice()); }, 120); };
      const mv = (m) => { last = m; if (!raf) raf = requestAnimationFrame(step); };
      top.addEventListener("pointermove", mv);
      top.addEventListener("pointerup", () => { top.removeEventListener("pointermove", mv); cancelAnimationFrame(raf); clearTimeout(tm); set(r); }, { once: true });
    });
    return {
      mine, set,
      on: (axis, lo, hi) => { const r0 = mine(); return !!r0 && (axis === "x" ? Math.abs(r0[0] - lo) < 1e-9 && Math.abs(r0[1] - hi) < 1e-9 : Math.abs(r0[2] - lo) < 1e-9 && Math.abs(r0[3] - hi) < 1e-9); },
      // a marginal box pins its card like every mark; the card's button locks its middle half on its axis, and the
      // same button on a locked box releases that axis
      act(axis, lo, hi) { const on = this.on(axis, lo, hi); return { label: on ? C.t("Release the middle half", "释放中间一半") : C.t("Keep the middle half", "保留中间一半"), run: () => { const r = (mine() || [-Infinity, Infinity, -Infinity, Infinity]).slice();
        if (axis === "x") { if (on) { r[0] = -Infinity; r[1] = Infinity; } else { r[0] = lo; r[1] = hi; } } else { if (on) { r[2] = -Infinity; r[3] = Infinity; } else { r[2] = lo; r[3] = hi; } }
        set(r); } }; },
      box(node, axis, lo, hi) {
        const on = this.on(axis, lo, hi);
        node.classList.add("c2-trig"); if (on) node.classList.add("locked");
        const pvRect = () => { const [a, b] = axis === "x" ? [sx(lo), sx(hi)] : [sy(hi), sy(lo)]; return axis === "x" ? `<rect class="c2-pvb" x="${f2(a)}" y="0" width="${f2(b - a)}" height="${c.h}" rx="8"/>` : `<rect class="c2-pvb" y="${f2(a)}" x="0" height="${f2(b - a)}" width="${c.w}" rx="8"/>`; };
        node.addEventListener("pointerenter", () => { if (c.chart.pinState) return; if (!node.classList.contains("locked")) pv.innerHTML = pvRect(); });
        node.addEventListener("pointerleave", () => (pv.innerHTML = ""));
      },
    };
  }
  D.wireSel = D.wireSel || (() => {});

  /* ================================================================ scatter with marginal boxes */
  // spec: x, y: { field, label, format, domain }, by, series, key, styles (store key), styleDefaults { group: { s, fb, c } },
  //   margins: true (a box per group on both margins), brush: true, outlineBy (field whose values get rings), size (marker radius), pointStyle: "soft" | "rings" | "solid"
  const typeScatter2 = {
    defaults: { grid: "y", maxAspect: 0.75, keepPointPin: true, hoverFocus: false }, hand: "xy",
    draw(c) {
      D.wireSel(c); wireStyles(c);
      const spec = c.spec, AX = spec.x || {}, AY = spec.y || {}, xf = acc(AX.field, (d) => d.x), yf = acc(AY.field, (d) => d.y), G = groups(c), key = keyOf(c), st = storeOf(c);
      const all = G.flatMap((g) => g.rows).filter((d) => num(xf(d)) != null && num(yf(d)) != null);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const mg = spec.margins !== false, nG = G.length;
      // diagonal: one shared domain on both axes and a dotted y = x line (a before–after scatter: above it, the value went up)
      let ex = C.extent(all, xf), ey = C.extent(all, yf);
      if (spec.diagonal && !AX.domain && !AY.domain) { const u = [Math.min(ex[0], ey[0]), Math.max(ex[1], ey[1])]; ex = u; ey = u; }
      const f = c.frame({ x: valAxis(AX, ex, 0.06), y: valAxis(AY, ey, 0.06), top: mg ? 26 + nG * 14 : undefined, right: mg ? 18 + nG * 14 : 14 });
      if (spec.diagonal) { const lo = Math.max(f.x.domain[0], f.y.domain[0]), hi = Math.min(f.x.domain[1], f.y.domain[1]), dg = el("path", { d: `M${f2(f.x(lo))},${f2(f.y(lo))}L${f2(f.x(hi))},${f2(f.y(hi))}`, class: "ch-guide c2-diag" }, c.under);
        c.drawIn(dg, { dur: 900 }); c.text(f.x(hi) - 4, f.y(hi) + 14, L(spec.diagonalLabel) || C.t("same on both", "两边相同"), { cls: "ch-note", anchor: "end" }); }
      const sx = f.x, sy = f.y, F = { x: fmtOf(AX, sx), y: fmtOf(AY, sy) }, xName = L(AX.label) || "x", yName = L(AY.label) || "y";
      // the y-axis title sits above the top boxes
      const yt = c.axes.querySelector(".ch-ax-y .ch-at"); if (yt && mg) yt.setAttribute("y", -14 - nG * 14);
      const rs = spec.brush !== false ? rectSel(c, { sx, sy, rows: all, xf, yf, xName, yName, F }) : null;
      const outline = spec.outlineBy !== undefined ? spec.outlineBy : st.outline(), ringVals = outline ? [...new Set(all.map(acc(outline)))] : [];
      /* Cases by number of points: logos where the reader chose them up to 300 points, the badge shrinking with the point
         size; past 300 logos are drawn as each group's shape (badges crowd and hide each other); the point size comes from
         the shared rule (Charts.dotR: full size when sparse, smaller as the plot fills); 500–2,500 small and lighter
         (an opacity budget so overlaps build up instead of blotting); past 2,500 one hexbin layer counts the points
         (boxes and brushing still work on every point). Each switch is said in the chart. */
      const N = all.length, hex = spec.hexbin !== false && N > (spec.hexbinAt || 2500), noLogo = pointStyle(c, st, G, N, spec.logoMax ?? 300, hex);
      const size = C.dotR({ n: N, band: c.h, span: c.w, density: 0.07, min: 2.4, max: 5.6 });
      c.svg.classList.toggle("c2-dense", N > 500 && !hex);
      if (hex) { const R = clamp(Math.min(c.w, c.h) / 30, 6, 12), bins = hexbin(all.map((d) => [sx(+xf(d)), sy(+yf(d))]), R), mx = Math.max(...bins.map((b) => b.idx.length)), hp = hexPath(R - 0.8);
        const clip = el("clipPath", { id: c.uid("sh") }, c.defs); el("rect", { x: 0, y: 0, width: c.w, height: c.h }, clip); const hg = el("g", { "clip-path": `url(#${clip.id})`, class: "c2-hexl" }, c.marks);
        bins.forEach((b) => { const n2 = b.idx.length, h2 = el("path", { d: hp, transform: `translate(${f2(b.x)},${f2(b.y)})`, class: "c2-hex", style: `fill:color-mix(in oklab, var(--accent-fill) ${Math.round(14 + Math.pow(n2 / mx, 0.6) * 86)}%, var(--paper))` }, hg);
          c.mark(h2, { hot: "glow", label: String(n2), tip: () => C.tipHTML(C.t(`${n2} points`, `${n2} 个点`), [[null, xName, `${F.x(sx.invert(b.x - R))}–${F.x(sx.invert(b.x + R))}`], [null, yName, `${F.y(sy.invert(b.y + R))}–${F.y(sy.invert(b.y - R))}`]]) }); });
        if (c.animate) hg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: C.EASE, fill: "backwards" }); }
      G.forEach((g, gi) => {
        const rows = g.rows.filter((d) => num(xf(d)) != null && num(yf(d)) != null), col = st.get(g.key, gi).color;
        if (mg && rows.length > 2) {
          const qx = five(rows.map((d) => +xf(d))), qy = five(rows.map((d) => +yf(d)));
          const bx = boxG(c, c.marks, { q: qx, S: sx, at: -12 - gi * 14, th: 10, color: col, style: spec.boxStyle }); bx.setAttribute("data-s", g.key);
          const by = boxG(c, c.marks, { orient: "v", q: qy, S: sy, at: c.w + 12 + gi * 14, th: 10, color: col, style: spec.boxStyle }); by.setAttribute("data-s", g.key);
          c.mark(bx, { s: g.key, label: `${g.label} ${xName}`, tip: () => boxTip(`${g.label} · ${xName}`, qx, rows.length, F.x) + (rs ? tl(C.t("Click to pin; keep its middle half on this axis from the card", "点击固定；在卡片里保留它在这个轴上的中间一半")) : ""), act: rs && rs.act("x", qx[1], qx[3]) });
          c.mark(by, { s: g.key, label: `${g.label} ${yName}`, tip: () => boxTip(`${g.label} · ${yName}`, qy, rows.length, F.y) + (rs ? tl(C.t("Click to pin; keep its middle half on this axis from the card", "点击固定；在卡片里保留它在这个轴上的中间一半")) : ""), act: rs && rs.act("y", qy[1], qy[3]) });
          if (rs) { rs.box(bx, "x", qx[1], qx[3]); rs.box(by, "y", qy[1], qy[3]); }
          c.fade(bx, { delay: 500 + gi * 60, rise: 0 }); c.fade(by, { delay: 500 + gi * 60, rise: 0 });
        }
        const pts = [];
        if (hex) return;
        rows.forEach((d) => {
          const ring = outline ? st.ring(acc(outline)(d), ringVals.indexOf(acc(outline)(d))) : null;
          const p = marker(c, c.marks, { x: sx(+xf(d)), y: sy(+yf(d)), g: g.key, gi, st, size: spec.size || size, ring, cls: "c2-sp", noLogo });
          c.mark(p, { s: g.key, k: key(d), pointId: key(d), label: `${key(d)}`, tip: () => C.tipHTML(String(key(d)), [[col, xName, F.x(+xf(d))], [col, yName, F.y(+yf(d))]], g.label) + (spec.extra ? tl(spec.extra(d)) : ""), onClick: spec.onItem ? () => spec.onItem(d) : () => {} });
          pts.push(p);
        });
        D.floatIn(c, pts.map((p) => p.firstChild), (n) => +n.parentNode.getAttribute("transform").match(/\(([-\d.]+)/)[1], 520);
      });
      const ringLegend = outline ? `<span class="c2-ringkey">${ringVals.map((v, i) => `<span class="c2-rk"><svg width="22" height="22" viewBox="-11 -11 22 22"><circle r="8" class="c2-rk-c" stroke-dasharray="${RINGS[st.ring(v, i)][2]}"/></svg>${esc(v)}</span>`).join("")}</span>` : "";
      styleLegend(c, G, st, { counts: (g) => g.rows.length, extra: ringLegend, noLogo });
    },
    csv: (chart) => { const sp = chart.spec, xf = acc((sp.x || {}).field, (d) => d.x), yf = acc((sp.y || {}).field, (d) => d.y), by = sp.by ? acc(sp.by) : () => "", key = acc(sp.key, (d) => d.id);
      return [["id", "group", typeof (sp.x || {}).field === "string" ? sp.x.field : "x", typeof (sp.y || {}).field === "string" ? sp.y.field : "y"], ...(chart.data || []).map((d) => [key(d), by(d), xf(d), yf(d)])]; },
  };
  C.register("scatter2", typeScatter2);

  /* ================================================================ bubble: two measures and a size */
  // spec: x, y, size: { field, label, format }, by, series, label (field shown beside the biggest bubbles), key
  const typeBubble = {
    defaults: { grid: "both", maxAspect: 0.75 }, hand: "xy",
    draw(c) {
      const spec = c.spec, AX = spec.x || {}, AY = spec.y || {}, AS = spec.size || {}, xf = acc(AX.field), yf = acc(AY.field), zf = acc(AS.field), G = groups(c), key = keyOf(c), lf = spec.label ? acc(spec.label) : key;
      const all = G.flatMap((g) => g.rows);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const rmax = clamp(Math.min(c.W, c.H) * 0.05, 11, 24);
      const f = c.frame({ x: valAxis(AX, C.extent(all, xf), 0.1), y: valAxis(AY, C.extent(all, yf), 0.12), right: Math.round(3.5 * rmax) + 56 });
      const sx = f.x, sy = f.y, zmax = Math.max(...all.map((d) => +zf(d))), R = (v) => Math.sqrt(Math.max(0, v) / zmax) * rmax;
      const F = { x: fmtOf(AX, sx), y: fmtOf(AY, sy), z: (v) => (AS.format ? C.fmt(v, AS.format) : C.fmt(v)) };
      /* guides: "median" draws a dotted line at the median of each axis and names the four corners (spec.quadrants:
         [top-left, top-right, bottom-left, bottom-right], in the reader's words), so the plot reads as a decision map */
      const quads = [];
      if (spec.guides === "median") { const mdn = (f) => { const v = all.map((d) => +f(d)).sort((a, b) => a - b); return v[v.length >> 1]; }, mx = sx(mdn(xf)), my = sy(mdn(yf)), gg = el("g", { class: "c2-bguide" }, c.under);
        el("line", { x1: f2(mx), x2: f2(mx), y1: 0, y2: c.h, class: "c2-bmed" }, gg); el("line", { x1: 0, x2: c.w, y1: f2(my), y2: f2(my), class: "c2-bmed" }, gg);
        const Q = spec.quadrants || []; [[2, 9, ["e", "se", "s", "ne"]], [c.w - 2, 9, ["w", "sw", "s", "nw"]], [2, c.h - 9, ["e", "ne", "n"]], [c.w - 2, c.h - 9, ["w", "nw", "n"]]].forEach(([x, y, dirs], i) => {
          // each note stays in its own quadrant (a top note may rise into the margin above the plot)
          const bounds = [i % 2 ? mx : 0, i < 2 ? -18 : my, i % 2 ? c.w : mx, i < 2 ? my : c.h];
          if (Q[i]) quads.push({ x, y, dirs, bounds, text: L(Q[i]) }); }); }
      // biggest first, so small bubbles stay on top and clickable
      const items = G.flatMap((g) => g.rows.map((d) => ({ d, g }))).sort((a, b) => zf(b.d) - zf(a.d));
      // named: the biggest six, plus the extremes on either axis (the ones a reader asks about first)
      const ext2 = (f, dir) => items.slice().sort((a, b) => dir * (+f(a.d) - +f(b.d)))[0].d;
      const top3 = new Set(items.slice(0, Math.min(6, items.length)).map((i) => i.d).concat(items.length > 8 ? [ext2(xf, 1), ext2(xf, -1), ext2(yf, 1), ext2(yf, -1)] : [])), placedB = [];
      items.forEach(({ d, g }, i) => {
        const x = sx(+xf(d)), y = sy(+yf(d)), r = R(+zf(d)), b = el("circle", { cx: f2(x), cy: f2(y), r: f2(r), class: "c2-bub", style: `--c:${g.color}` }, c.marks);
        c.mark(b, { s: g.key, k: key(d), glide: key(d), hot: "glow", label: `${lf(d)}`, tip: () => C.tipHTML(L(lf(d)), [[g.color, L(AX.label), F.x(+xf(d))], [g.color, L(AY.label), F.y(+yf(d))], [g.color, L(AS.label), F.z(+zf(d)), true]], g.label) });
        if (c.animate) { b.style.transformBox = "fill-box"; b.style.transformOrigin = "center"; b.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1.08)", opacity: 1, offset: 0.7 }, { transform: "none", opacity: 1 }], { duration: 640, delay: 120 + (x / c.w) * 420, easing: C.SPRING, fill: "backwards" }); }
        if (top3.has(d) && (r > 9 || items.length > 8) && c.w >= 300) placedB.push({ x, y, r, text: L(lf(d)), s: g.key, prio: +zf(d) });
      });
      // the corner notes slide along their edge off any bubble in the corner; then the names find room around everything
      const qo = { cls: "c2-bquad", font: "italic 500 11px Inter", leader: false, notice: false, max: 4, density: 1, reach: 190 };
      if (quads.length) c.place(c.place(quads, qo).dropped.filter((q) => q.y < c.h / 2).map((q) => ({ ...q, y: -9, dirs: [q.x < c.w / 2 ? "e" : "w"] })), qo);
      // names beside the bigger bubbles, in free space (off other bubbles, the corner notes and each other), leaders when moved
      c.place(placedB, { cls: "ch-val", max: 10 }).placed.forEach((p) => { c.fade(p.node, { delay: 700 }); if (p.lead) c.fade(p.lead, { delay: 700, rise: 0 }); });
      // size key: three reference circles side by side on one baseline, small to large, each value under its circle
      // (nested circles made the smaller values' lines cross the larger rings)
      const ref = [zmax / 16, zmax / 4, zmax], x0 = c.w + 16, base = c.h * 0.36 + 2 * rmax;
      const kg = el("g", { class: "c2-sizekey" }, c.labels);
      c.text(x0, base - 2 * rmax - 12, L(AS.label), { cls: "ch-note", parent: kg });
      let kxp = x0; ref.forEach((v) => { const r = Math.max(2, R(v)), cx = kxp + r; el("circle", { cx: f2(cx), cy: f2(base - r), r: f2(r) }, kg); c.text(cx, base + 12, F.z(v), { cls: "ch-note", anchor: "middle", parent: kg }); kxp = cx + r + Math.max(10, C.measure(F.z(v), "500 11px Inter") / 2 - r + 6); });
      c.legend(G.length > 1 ? G.map((g) => ({ key: g.key, label: g.label, count: g.rows.length })) : [], { mode: "pin" });
    },
    csv: (chart) => { const sp = chart.spec; return [["id", "group", "x", "y", "size"], ...(chart.data || []).map((d) => [acc(sp.key, (r) => r.id)(d), sp.by ? acc(sp.by)(d) : "", acc(sp.x.field)(d), acc(sp.y.field)(d), acc(sp.size.field)(d)])]; },
  };
  C.register("bubble", typeBubble);

  /* ================================================================ connected scatter: two measures over time */
  // spec: x, y, by (series), order (field giving the time order), stepLabel (field shown at the first and last point), key
  const typeConnected = {
    defaults: { grid: "both", maxAspect: 0.75, keepPointPin: true, hoverFocus: false }, hand: "xy",
    draw(c) {
      wireStyles(c);
      const spec = c.spec, AX = spec.x || {}, AY = spec.y || {}, xf = acc(AX.field), yf = acc(AY.field), of = acc(spec.order, (d, i) => i), sl = spec.stepLabel ? acc(spec.stepLabel) : null, G = groups(c), st = storeOf(c);
      const all = G.flatMap((g) => g.rows);
      if (!all.length) { c.legend([]); c.empty(); return; }
      const f = c.frame({ x: valAxis(AX, C.extent(all, xf), 0.08), y: valAxis(AY, C.extent(all, yf), 0.08) });
      const sx = f.x, sy = f.y, F = { x: fmtOf(AX, sx), y: fmtOf(AY, sy) };
      const noLogo = pointStyle(c, st, G, all.length, spec.logoMax ?? 60);
      G.forEach((g, gi) => {
        const rows = g.rows.slice().sort((a, b) => of(a) - of(b)), P = rows.map((d) => [sx(+xf(d)), sy(+yf(d))]);
        const col = st.get(g.key, gi).color;
        // the path may turn back on itself, so it is a Catmull–Rom curve (round, passes through every point)
        const ln = el("path", { d: C.curves.catmull(P), class: "ch-line", style: `stroke:${col}`, "data-s": g.key }, c.marks);
        const di = c.drawIn(ln, { delay: gi * 160, dur: 1300 });
        // Mid-line direction marks follow the true curve and leave close points and sharp bends unmarked.
        const pathLen = ln.getTotalLength(), meter = ln.cloneNode(), segments = ln.getAttribute("d").match(/[CL][^CL]+/g) || [];
        let traveled = 0;
        segments.forEach((seg,j)=>{
          if (!P[j] || !pathLen) return;
          meter.setAttribute("d",`M${P[j][0]},${P[j][1]}${seg}`);
          const len = meter.getTotalLength(), d = traveled + len*.53; traveled += len;
          if (len < 26) return;
          const fraction = Math.min(1,d/pathLen), A = window.Arrow;
          const h = A.onPath(ln,fraction,1.8,{scale:.63});
          const q = ln.getPointAtLength(Math.max(0,d-h.run));
          const aim = (h.tip[0]-q.x)*h.dir[0]+(h.tip[1]-q.y)*h.dir[1];
          if (aim < Math.hypot(h.tip[0]-q.x,h.tip[1]-q.y)*.979) return;
          const ar = A.create(c.marks,h,{shaft:ln,color:col,className:"c2-arrow",at:fraction,inline:true});
          ar.setAttribute("data-s",g.key); c.fade(ar,{delay:di.at(fraction),rise:0});
        });
        let cum = 0; const segL = P.map((p, i) => (i ? (cum += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1])) : 0)), tot = cum || 1;
        rows.forEach((d, i) => { const end = i === 0 || i === rows.length - 1, id = spec.key ? keyOf(c)(d) : JSON.stringify([g.key, of(d, i), i]);
          const p = marker(c, c.marks, { x: P[i][0], y: P[i][1], g: g.key, gi, st, size: end ? 4.6 : 3.4, noLogo });
          c.mark(p, { s: g.key, k: id, pointId: id, hot: "pop", label: `${g.label} ${sl ? sl(d) : i + 1}`, tip: () => C.tipHTML(`${g.label}${sl ? " · " + sl(d) : ""}`, [[col, L(AX.label), F.x(+xf(d))], [col, L(AY.label), F.y(+yf(d))]]) });
          c.pop(p.firstChild, { delay: di.at(segL[i] / tot) });
          if (end && sl) { const t = c.text(P[i][0] + (i ? 8 : -8), P[i][1] - 8, L(sl(d)), { cls: "ch-note", anchor: i ? "start" : "end", s: g.key }); c.fade(t, { delay: di.at(segL[i] / tot) + 120 }); } });
      });
      styleLegend(c, G, st, { noLogo });
    },
  };
  C.register("connected", typeConnected);

  /* ================================================================ hexbin: where thousands of points are */
  // spec: x, y, radius (px, 9), color, key. Hexagons coloured by count on one hue (a floor so 1 stays visible)
  const typeHexbin = {
    defaults: { grid: "none", legend: false, maxAspect: 0.75 }, hand: "xy",
    draw(c) {
      const spec = c.spec, AX = spec.x || {}, AY = spec.y || {}, xf = acc(AX.field), yf = acc(AY.field), rows = (c.data || []).filter((d) => num(xf(d)) != null && num(yf(d)) != null);
      if (!rows.length) { c.empty(); return; }
      const f = c.frame({ x: valAxis(AX, C.extent(rows, xf), 0.02), y: valAxis(AY, C.extent(rows, yf), 0.02), right: 70 });
      const sx = f.x, sy = f.y, F = { x: fmtOf(AX, sx), y: fmtOf(AY, sy) }, R = spec.radius || clamp(Math.min(c.w, c.h) / 26, 7, 14), col = spec.color ? C.semColor(spec.color) : "var(--accent-fill)";
      const bins = hexbin(rows.map((d) => [sx(+xf(d)), sy(+yf(d))]), R).filter((b) => b.x > -R && b.x < c.w + R && b.y > -R && b.y < c.h + R);
      const mx = Math.max(...bins.map((b) => b.idx.length)), hp = hexPath(R - 0.9);
      const clip = el("clipPath", { id: c.uid("hx") }, c.defs); el("rect", { x: 0, y: 0, width: c.w, height: c.h, rx: 6 }, clip);
      const g = el("g", { "clip-path": `url(#${clip.id})` }, c.marks);
      const lvl = (n) => Math.pow(n / mx, 0.6);
      bins.sort((a, b) => a.idx.length - b.idx.length).forEach((b) => {
        const n = b.idx.length, h = el("path", { d: hp, transform: `translate(${f2(b.x)},${f2(b.y)})`, class: "c2-hex", style: `fill:color-mix(in oklab, ${col} ${Math.round(14 + lvl(n) * 86)}%, var(--paper))` }, g);
        c.mark(h, { hot: "glow", label: `${n}`, tip: () => C.tipHTML(C.t(`${n} items`, `${n} 个`), [[null, L(AX.label), `${F.x(sx.invert(b.x - R))}–${F.x(sx.invert(b.x + R))}`], [null, L(AY.label), `${F.y(sy.invert(b.y + R))}–${F.y(sy.invert(b.y - R))}`]]) });
      });
      if (c.animate) g.childNodes.forEach((h, i) => h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 80 + (i / g.childNodes.length) * 600, easing: C.EASE, fill: "backwards" }));
      // key: fewer → more, five steps with their counts
      const kg = el("g", null, c.labels), kx = c.w + 26;
      c.text(kx, 4, C.t("Items", "个数"), { cls: "ch-note", anchor: "middle", parent: kg });
      [1, 0.75, 0.5, 0.25, 0.04].forEach((k, i) => { const n = Math.max(1, Math.round(Math.pow(k, 1 / 0.6) * mx)); el("path", { d: hexPath(8), transform: `translate(${kx},${22 + i * 20})`, style: `fill:color-mix(in oklab, ${col} ${Math.round(14 + lvl(n) * 86)}%, var(--paper))` }, kg); c.text(kx + 14, 22 + i * 20, String(n), { cls: "ch-note", baseline: "central", parent: kg }); });
      c.text(kx, 22 + 5 * 20 + 6, `n = ${C.fmt(rows.length)}`, { cls: "ch-note", anchor: "middle", parent: kg });
    },
  };
  C.register("hexbin", typeHexbin);
  function hexbin(pts, R) {
    const w = Math.sqrt(3) * R, h = 1.5 * R, m = new Map();
    pts.forEach((p, i) => { const row = Math.round(p[1] / h); let best = null, bd = Infinity;
      for (let dr = -1; dr <= 1; dr++) { const r = row + dr, col = Math.round(p[0] / w - (r & 1) / 2); for (let dc = -1; dc <= 1; dc++) { const cc = col + dc, cx = (cc + (r & 1) / 2) * w, cy = r * h, d = (cx - p[0]) ** 2 + (cy - p[1]) ** 2; if (d < bd) { bd = d; best = [r, cc, cx, cy]; } } }
      const k = best[0] + "," + best[1]; if (!m.has(k)) m.set(k, { x: best[2], y: best[3], idx: [] }); m.get(k).idx.push(i); });
    return [...m.values()];
  }
  // pointy-top hexagon with softly rounded corners
  const hexPath = (R) => roundedPoly([0, 1, 2, 3, 4, 5].map((k) => [Math.cos(((60 * k - 90) * Math.PI) / 180) * R, Math.sin(((60 * k - 90) * Math.PI) / 180) * R]), R * 0.18);

  /* ================================================================ regression: points, a fitted line and its 95% band */
  // spec: x, y, by (optional: colours only; one line for all), key. The band is the uncertainty of the line, not of single points
  function ols(xs, ys) {
    const n = xs.length, mx = mean(xs), my = mean(ys); let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
    const b = sxx ? sxy / sxx : 0, a = my - b * mx, res = xs.map((x, i) => ys[i] - (a + b * x)), ssr = sum(res.map((e) => e * e)), sst = sum(ys.map((y) => (y - my) ** 2)), se = Math.sqrt(ssr / Math.max(1, n - 2));
    const t = n > 30 ? 1.96 : [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05][Math.max(0, n - 3)] || 2.04;
    return { a, b, r2: sst ? 1 - ssr / sst : 0, n, at: (x) => a + b * x, half: (x) => t * se * Math.sqrt(1 / n + (sxx ? (x - mx) ** 2 / sxx : 0)) };
  }
  const typeRegression = {
    defaults: { grid: "y", maxAspect: 0.75, keepPointPin: true, hoverFocus: false }, hand: "xy",
    draw(c) {
      wireStyles(c);
      const spec = c.spec, AX = spec.x || {}, AY = spec.y || {}, xf = acc(AX.field), yf = acc(AY.field), G = groups(c), key = keyOf(c), st = storeOf(c);
      const all = G.flatMap((g) => g.rows).filter((d) => num(xf(d)) != null && num(yf(d)) != null);
      if (all.length < 3) { c.legend([]); c.note(C.t("A trend needs at least 3 points", "趋势线至少需要 3 个点")); return; }
      const f = c.frame({ x: valAxis(AX, C.extent(all, xf), 0.04), y: valAxis(AY, C.extent(all, yf), 0.08) });
      const sx = f.x, sy = f.y, F = { x: fmtOf(AX, sx), y: fmtOf(AY, sy) }, fit = ols(all.map((d) => +xf(d)), all.map((d) => +yf(d)));
      const [x0, x1] = sx.domain, N = 40, xs = Array.from({ length: N }, (_, i) => x0 + ((x1 - x0) * i) / (N - 1));
      const lineCol = spec.color ? C.semColor(spec.color) : "var(--accent-fill)";
      const band = el("path", { d: C.areaPath(xs.map((x) => [sx(x), sy(fit.at(x) + fit.half(x))]), xs.map((x) => [sx(x), sy(fit.at(x) - fit.half(x))])), class: "c2-band", style: `fill:${lineCol}` }, c.under);
      // dense points hover by nearest (one hit layer, hysteresis), sized by the shared rule
      const near = [], R = C.dotR({ n: all.length, band: c.h, span: c.w, density: 0.06, min: 2.2, max: 4.4 }), fitG = el("g", { class: "c2-fitg" }, c.marks);   // the line draws under the points
      const noLogo = pointStyle(c, st, G, all.length, spec.logoMax ?? 180);
      G.forEach((g, gi) => g.rows.forEach((d) => { if (num(xf(d)) == null || num(yf(d)) == null) return; const px = sx(+xf(d)), py = sy(+yf(d)), col = st.get(g.key, gi).color, p = marker(c, c.marks, { x: px, y: py, g: g.key, gi, st, size: R, noLogo }); near.push({ x: px, y: py, node: p });
        c.mark(p, { s: g.key, k: key(d), pointId: key(d), hot: "pop", label: String(key(d)), tip: () => { const pred = fit.at(+xf(d)); return C.tipHTML(String(key(d)), [[col, L(AX.label), F.x(+xf(d))], [col, L(AY.label), F.y(+yf(d)), true], [null, C.t("Line says", "趋势线给出"), F.y(pred)], [null, C.t("Above / below the line", "高于 / 低于趋势线"), (+yf(d) - pred >= 0 ? "+" : "−") + F.y(Math.abs(+yf(d) - pred))]], g.label); } }); }));
      D.floatIn(c, near.map(({ node }) => node.firstChild), (n) => +n.parentNode.getAttribute("transform").match(/\(([-\d.]+)/)[1], 420);
      c.nearest(near, { radius: 14 });
      const ln = el("path", { d: `M${f2(sx(x0))},${f2(sy(fit.at(x0)))}L${f2(sx(x1))},${f2(sy(fit.at(x1)))}`, class: "ch-line c2-fit", style: `stroke:${lineCol}` }, fitG);
      c.drawIn(ln, { delay: 450, dur: 1000 }); c.fade(band, { delay: 900, dur: 700, rise: 0 });
      // the arithmetic, in words
      const slope = fit.b, txt = C.t(`Each +1 in ${L(AX.label) || "x"}: ${slope >= 0 ? "+" : "−"}${F.y(Math.abs(slope))} ${L(AY.label) || "y"} · R² = ${fit.r2.toFixed(2)} · n = ${fit.n}`, `${L(AX.label) || "x"} 每增加 1：${L(AY.label) || "y"} ${slope >= 0 ? "+" : "−"}${F.y(Math.abs(slope))} · R² = ${fit.r2.toFixed(2)} · n = ${fit.n}`);
      const t = c.text(c.w, 10, txt, { cls: "ch-note", anchor: "end" }); c.fade(t, { delay: 1300 });
      styleLegend(c, G, st, { counts: (g) => g.rows.length, noLogo });
      c.chart.fit = fit;
    },
  };
  C.register("regression", typeRegression);

  /* ================================================================ calibration (reliability diagram) */
  // spec: conf (field: stated confidence 0–1), correct (field: true / false or 1 / 0), by, series, bins (10)
  const typeCalibration = {
    defaults: { grid: "both", maxAspect: 0.9 },
    draw(c) {
      const spec = c.spec, cf = acc(spec.conf, (d) => d.conf), kf = acc(spec.correct, (d) => d.correct), G = groups(c), nb = spec.bins || 10;
      if (!G.length) { c.legend([]); c.empty(); return; }
      // the counts strip under the plot takes ~16% of the height
      const f = c.frame({ x: { domain: [0, 1], nice: false, label: spec.xLabel || { en: "Stated confidence", zh: "预测置信度" }, format: { percent: true, dec: 2 } }, y: { domain: [0, 1], nice: false, label: spec.yLabel || { en: "Share that was right", zh: "实际正确率" }, format: { percent: true, dec: 2 } } });
      const sx = f.x, sy = f.y, stripH = clamp(c.h * 0.16, 22, 44);
      c.text(8, 14, C.t("↖ under-confident", "↖ 偏保守"), { cls: "ch-note" });
      c.text(c.w - 8, c.h - stripH - 12, C.t("over-confident ↘", "过度自信 ↘"), { cls: "ch-note", anchor: "end" });
      const S = G.map((g) => { const conf = g.rows.map((d) => +cf(d)), ok = g.rows.map((d) => !!(+kf(d) || kf(d) === true));
        const B = Array.from({ length: nb }, (_, i) => ({ lo: i / nb, hi: (i + 1) / nb, n: 0, cs: 0, k: 0 }));
        conf.forEach((p, i) => { const b = B[clamp(Math.floor(p * nb), 0, nb - 1)]; b.n++; b.cs += p; b.k += ok[i] ? 1 : 0; });
        B.forEach((b) => { b.conf = b.n ? b.cs / b.n : null; b.acc = b.n ? b.k / b.n : null; });
        const ece = sum(B.map((b) => (b.n ? (b.n / conf.length) * Math.abs(b.acc - b.conf) : 0)));
        return { ...g, B, ece, n: conf.length }; });
      const nmax = Math.max(...S.flatMap((s) => s.B.map((b) => b.n)));
      // every line under every point: lines in one layer, then all points above (each on a paper ring), so no series'
      // line ever crosses another series' point
      const lineL = el("g", { class: "c2-lines" }, c.marks), dotL = el("g", { class: "c2-dots" }, c.marks), points = new Map(), dis = new Map();
      const tooltipRows = (s, p) => [[s.color, C.t("Said (mean)", "声称（平均）"), C.fmt(p.b.conf, { percent: true, dec: 3 })],
        [s.color, C.t("Right", "答对"), `${C.fmt(p.b.acc, { percent: true, dec: 3 })} · ${p.b.k} / ${p.b.n}`, true]];
      const gapLine = (p) => tl(p.b.acc === p.b.conf ? C.t("Stated confidence matches accuracy", "置信度等于正确率")
        : p.b.acc < p.b.conf ? C.t(`Over-confident by ${Math.round((p.b.conf - p.b.acc) * 100)} points`, `过度自信 ${Math.round((p.b.conf - p.b.acc) * 100)} 个百分点`)
          : C.t(`Under-confident by ${Math.round((p.b.acc - p.b.conf) * 100)} points`, `偏保守 ${Math.round((p.b.acc - p.b.conf) * 100)} 个百分点`));
      S.forEach((s, si) => {
        const P = s.B.filter((b) => b.n >= (spec.minBin || 3)).map((b) => ({ b, x: sx(b.conf), y: sy(b.acc) }));
        // the gap between curve and diagonal, washed lightly: how far off the stated confidence is
        if (S.length === 1 && P.length > 1) el("path", { d: C.areaPath(P.map((p) => [p.x, p.y]), P.map((p) => [p.x, sy(p.b.conf)]), "monotone"), class: "c2-gap", style: `fill:${s.color}` }, c.under);
        const ln = el("path", { d: C.curve("monotone")(P.map((p) => [p.x, p.y])), class: "ch-line", style: `stroke:${s.color}`, "data-s": s.key }, lineL);
        dis.set(s.key, c.drawIn(ln, { delay: 200 + si * 140, dur: 1100 }));
        P.forEach((p, i) => { const k = `${f2(p.x)},${f2(p.y)}`; if (!points.has(k)) points.set(k, []); points.get(k).push({ s, p, at: i / Math.max(1, P.length - 1) }); });
      });
      // the 45° line, perfectly calibrated: drawn under everything, named where no bin sits near it
      const diag = el("path", { d: `M0,${c.h}L${c.w},0`, class: "ch-guide c2-diag" }, c.under); c.drawIn(diag, { dur: 900 });
      // the label's strip along the line (just above it) must hold no point, no curve and no count bar
      const dTxt = C.t("perfectly calibrated", "完全校准"), lw = C.measure(dTxt, "italic 500 11px Inter") + 10, DL = Math.hypot(c.w, c.h), u = [c.w / DL, -c.h / DL], nv = [-c.h / DL, -c.w / DL];
      const obst = [...points.values()].flat().map(({ p }) => [p.x, p.y]);
      lineL.querySelectorAll("path").forEach((ln) => { const n = ln.getTotalLength(); for (let d = 0; d <= n; d += 6) { const q = ln.getPointAtLength(d); obst.push([q.x, q.y]); } });
      const binN = Array.from({ length: nb }, (_, j) => sum(S.map((s) => s.B[j].n))), binMax = Math.max(1, ...binN);
      binN.forEach((n, j) => { if (!n) return; const top = c.h - Math.max(3, (n / binMax) * stripH); for (let x = (j * c.w) / nb; x <= ((j + 1) * c.w) / nb; x += 6) obst.push([x, top]); });
      const clear = (t) => { const a0 = t * DL;
        return obst.every(([x, y]) => { const a = x * u[0] + (y - c.h) * u[1], b2 = x * nv[0] + (y - c.h) * nv[1]; return a < a0 - 6 || a > a0 + lw + 6 || b2 < -4 || b2 > 22; }); };
      const t0 = [0.05, 0.24, 0.5, 0.82, 0.14, 0.38, 0.66, 0.74].find((t) => t * DL + lw < DL && clear(t)), lx = c.w * (t0 ?? 0.24) + 6, ly = c.h * (1 - (t0 ?? 0.24)) - 6;
      if (t0 != null) c.text(lx, ly, dTxt, { cls: "ch-note", style: "font-style:italic" }).setAttribute("transform", `rotate(${f2(-Math.atan2(c.h, c.w) * 180 / Math.PI)} ${f2(lx)} ${f2(ly)})`);
      // every line under every point; a bin where several models land on the same spot is one ring split into their colours
      points.forEach((group) => {
        const { p, s, at } = group[0], bin = `${Math.round(p.b.lo * 100)}–${Math.round(p.b.hi * 100)}%`, delay = dis.get(s.key).at(at);
        if (group.length === 1) {
          const dot = C.pointMark(dotL, p.x, p.y, { r: clamp(2.2 + Math.sqrt(p.b.n / nmax) * 3.2, 2.2, 5.4), color: s.color, style: "layered", defs: c.defs, s: s.key });
          c.mark(dot, { s: s.key, hot: "pop", label: `${s.label} ${Math.round(p.b.conf * 100)}%`, tip: () => C.tipHTML(`${s.label} · ${bin}`, tooltipRows(s, p)) + gapLine(p) });
          c.pop(dot.firstChild, { delay }); return;
        }
        const r = clamp(4.4 + Math.sqrt(Math.max(...group.map(({ p }) => p.b.n)) / nmax) * 2, 5, 6.6), arc = 100 / group.length, cut = Math.min(4, arc * 0.18);
        const dot = el("g", { class: "c2-cal-point", transform: `translate(${f2(p.x)},${f2(p.y)})` }, dotL), pi = el("g", null, dot);
        el("circle", { r, class: "c2-cal-core" }, pi);
        group.forEach(({ s }, i) => el("circle", { r, pathLength: 100, class: "c2-cal-outline", style: `stroke:${s.color}`, "stroke-dasharray": `${arc - cut} ${100 - arc + cut}`, "stroke-dashoffset": -arc * i }, pi));
        c.mark(dot, { hot: "pop", label: `${group.map(({ s }) => s.label).join(" · ")} ${bin}`,
          tip: () => C.tipHTML(bin, group.map(({ s, p }) => [s.color, s.label, `${C.fmt(p.b.conf, { percent: true, dec: 3 })} → ${C.fmt(p.b.acc, { percent: true, dec: 3 })} · ${p.b.k} / ${p.b.n}`]), C.t("Stated → actual", "声称 → 实际")) });
        c.pop(pi, { delay });
      });
      /* How many items each bin holds, along the bottom (spec.hist): "strip" one quiet bar per bin for all groups; "split" (the
         default, decided on #/chartstyle2) each bin's bar split into right (lower, the accent) and wrong (upper, a light rose), so volume and accuracy
         read together; "rows" one thin strip per group in its colour (who answers where); "none" (the counts live in a
         table beside the chart). */
      const hist = spec.hist || "split", strip = el("g", { class: "c2-strip" }, c.under), bw = c.w / nb, binLab = (i) => `${Math.round((i * 100) / nb)}–${Math.round(((i + 1) * 100) / nb)}%`;
      const cntTip = (i) => () => C.tipHTML(binLab(i), S.map((s) => [s.color, s.label, `${s.B[i].n}${s.B[i].n ? ` · ${C.t("right", "答对")} ${s.B[i].k}` : ""}`]), C.t("items in this bin", "这一档的条目数"));
      const tot = Math.max(1, ...Array.from({ length: nb }, (_, j) => sum(S.map((s) => s.B[j].n))));
      // each count bar fades from the axis like every bar (the kit's .c2-cnt tones as the value end)
      const cntFill = { all: c.barFill("color-mix(in oklab, var(--accent-fill) 45%, var(--paper))", "up", { raw: true }), right: c.barFill("color-mix(in oklab, var(--accent-fill) 62%, var(--paper))", "up", { raw: true }),
        wrong: c.barFill("color-mix(in oklab, var(--fill-neg-hi) 50%, var(--paper))", "up", { raw: true }) };
      if (hist === "strip" || hist === "split") for (let i = 0; i < nb; i++) { const n = sum(S.map((s) => s.B[i].n)), k = sum(S.map((s) => s.B[i].k)), h = n ? Math.max(3, (n / tot) * stripH) : 0; if (!h) continue;
        const g = el("g", null, strip);
        // right and wrong end to end, two opaque fills with a 1 px paper seam (never one translucent bar over the other)
        if (hist === "split") { const hk = (k / n) * h, hw = h - hk - (hk > 0.5 ? 1 : 0);
          if (hw > 0.5) el("path", { d: C.barPath(i * bw + 2, c.h - h, bw - 4, hw, { ends: "end" }), class: "c2-cnt wrong", style: `fill:${cntFill.wrong}` }, g);
          if (hk > 0.5) el("path", { d: hw > 0.5 ? `M${f2(i * bw + 2)},${f2(c.h - hk)}h${f2(bw - 4)}v${f2(hk)}h${f2(-(bw - 4))}Z` : C.barPath(i * bw + 2, c.h - hk, bw - 4, hk, { ends: "end" }), class: "c2-cnt right", style: `fill:${cntFill.right}` }, g); }
        else el("path", { d: C.barPath(i * bw + 2, c.h - h, bw - 4, h, { ends: "end" }), class: "c2-cnt", style: `fill:${cntFill.all}` }, g);
        c.mark(g, { tip: cntTip(i) }); }
      else if (hist === "rows") { const rh = stripH / S.length; S.forEach((s, si) => { const mx = Math.max(1, ...s.B.map((b) => b.n)), y1 = c.h - si * rh;
        s.B.forEach((b, i) => { if (!b.n) return; const h = Math.max(1.5, (b.n / mx) * (rh - 2)); const bar = el("path", { d: C.barPath(i * bw + 2, y1 - h, bw - 4, h, { ends: "end" }), class: "c2-cnt row", style: `--c:${s.color};fill:${c.barFill(`color-mix(in oklab, ${s.color} 55%, var(--paper))`, "up", { raw: true })}` }, strip); c.mark(bar, { tip: cntTip(i) }); }); }); }
      c.reveal(strip, { dir: "y", dur: 700 });
      c.chart.calBins = S.map((s) => ({ key: s.key, label: s.label, color: s.color, B: s.B.map((b, i) => ({ bin: binLab(i), n: b.n, said: b.conf, right: b.acc })) }));
      c.legend(S.map((s) => ({ key: s.key, label: s.label, count: `ECE ${(s.ece * 100).toFixed(1)}`, shape: "line" })), { mode: "pin" });
      c.chart.ece = S.map((s) => [s.key, s.ece]);
    },
  };
  C.register("calibration", typeCalibration);

  /* ================================================================ parallel coordinates (brushable axes) */
  // spec: dims: [{ field, label, format, domain, better: "max" | "min" }], by, series, key, order: "auto" | "given".
  // Lines are smooth S-curves between axes. Drag along an axis to keep a range (ranges on several axes combine), a click
  // on it clears that range and a double-click clears them all; drag an axis name sideways (or ← → on it) to move the
  // axis, and a double-click on a name brings back the automatic order.
  // the bump curve between two axes: x runs 1.5t(1−t) + t³ and y 3t² − 2t³ of the way across; t for a share u of the gap
  const bumpT = (u) => { let lo = 0, hi = 1; for (let k = 0; k < 18; k++) { const t = (lo + hi) / 2; if (1.5 * t * (1 - t) + t * t * t < u) lo = t; else hi = t; } return (lo + hi) / 2; };
  /* The automatic order: the first axis stays first, the rest follow so neighbours agree as much as possible (the sum of
     the rank correlations of neighbouring axes, highest wins: lines between two agreeing axes barely cross). Every order
     up to 9 axes, a greedy chain past that; the author's order stays unless another is clearly better (by .1). */
  const parOrder = (data, fs) => {
    const n = fs.length, given = fs.map((_, i) => i); if (n < 3) return given;
    const rank = (v) => { const r = new Array(v.length).fill(null); v.map((x, i) => [x, i]).filter((p) => p[0] != null).sort((a, b) => a[0] - b[0]).forEach((p, k) => (r[p[1]] = k)); return r; };
    const R = fs.map((f) => rank(data.map((d) => num(f(d)))));
    const corr = (a, b) => { let m = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (let i = 0; i < a.length; i++) { const x = a[i], y = b[i]; if (x == null || y == null) continue; m++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; }
      const va = saa - (sa * sa) / m, vb = sbb - (sb * sb) / m; return m > 2 && va > 0 && vb > 0 ? (sab - (sa * sb) / m) / Math.sqrt(va * vb) : 0; };
    const M = given.map(() => new Array(n).fill(0)); for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) M[i][j] = M[j][i] = corr(R[i], R[j]);
    const score = (o) => o.reduce((s, k, i) => (i ? s + M[o[i - 1]][k] : 0), 0);
    let best = given, bs = score(given);
    if (n <= 9) { const o = [0], used = new Array(n).fill(false); used[0] = true;
      const go = (s) => { if (o.length === n) { if (s > bs + 1e-9) { bs = s; best = o.slice(); } return; }
        for (let j = 1; j < n; j++) if (!used[j]) { used[j] = true; o.push(j); go(s + M[o[o.length - 2]][j]); o.pop(); used[j] = false; } };
      go(0); }
    else { const o = [0], left = new Set(given.slice(1)); while (left.size) { const p = o[o.length - 1]; let bj = -1, bv = -Infinity; left.forEach((j) => { if (M[p][j] > bv) { bv = M[p][j]; bj = j; } }); o.push(bj); left.delete(bj); }
      if (score(o) > bs) { best = o; bs = score(o); } }
    return bs > score(given) + 0.1 ? best : given;
  };
  const typeParallel = {
    // crowded axes (under 96 px apart) already alternate their names and keep ticks on the outer axes, so a third of a
    // board (~300 px) still draws whole instead of scrolling
    defaults: { grid: "none", minW: 260 },
    draw(c) {
      const spec = c.spec, dims = spec.dims || [], G = groups(c), key = keyOf(c), chart = c.chart, st = chart.state;
      const rows = G.flatMap((g) => g.rows.map((d) => ({ d, g })));
      if (!rows.length || dims.length < 2) { c.legend([]); c.note(C.t("Needs rows and at least two measures", "需要数据和至少两个指标")); return; }
      c.setMargins({ t: 34, b: 30, l: 18, r: 18 });
      c.svg.classList.remove("c2-plifting", "c2-pmoving");
      const fs = dims.map((A) => acc(A.field)), sig = dims.map((A) => String(A.field)).join("|");
      if (!chart._c2auto || chart._c2auto.data !== chart.data || chart._c2auto.sig !== sig || chart._c2auto.how !== spec.order) chart._c2auto = { data: chart.data, sig, how: spec.order, o: spec.order === "given" ? dims.map((_, i) => i) : parOrder(rows.map((r) => r.d), fs) };
      const order = st.c2ord && st.c2ord.sig === sig ? st.c2ord.o.slice() : chart._c2auto.o.slice();
      const n = dims.length, step = c.w / (n - 1);
      const ax = dims.map((A, i) => { const f = fs[i], ext = A.domain || C.extent(rows.map((r) => r.d), f); const s = C.scale.linear({ domain: ext, range: [c.h, 0], nice: !A.domain, count: 4 }); return { A, f, s, i, F: fmtOf(A, s) }; });
      const X = new Array(n); order.forEach((di, k) => (X[di] = k * step));
      const AX = order.map((di) => ax[di]);
      // ranges are kept per measure (spec.brush: { dimIndex: [lo, hi] } in the measure's units)
      const br = (st.c2br = st.c2br || (spec.brush ? { ...spec.brush } : {}));
      const keep = (d) => ax.every((a) => { const r = br[a.i]; if (!r) return true; const v = num(a.f(d)); return v != null && v >= r[0] && v <= r[1]; });
      const anyBr = Object.keys(br).length > 0;
      const Y = rows.map(({ d }) => ax.map((a) => { const v = num(a.f(d)); return v == null ? null : a.s(v); }));
      /* Displays (display: "auto" | "lines" | "density" | "strips"; auto = lines up to 60 items, density above; "bands" is
         the old name of density):
         lines — every item a curve, mixed toward the paper and opaque, so crossings occlude instead of stacking into dark
         knots; the groups are interleaved so none sits on top. Past 60 lines in this display they turn translucent on an
         ink budget (~.38 × √(60 / n), at least .04); past 500 there is no hover per line (brush the axes).
         density — one soft field of every item in a quiet neutral tint (a single layer straight on the paper: no colour
         ever overlaps another) with each group's median as a clear line; pointing at a median or its legend entry fades
         in that group's middle half (P25–P75) and its own lines; brushed items are drawn as lines in their group colour.
         strips — one thin row per item (sorted by group, then by the first measure), each axis a column tinted by the
         item's value on the score ramp (better = green), binned to one row per pixel. */
      const display = { bands: "density" }[spec.display] || (spec.display && spec.display !== "auto" ? spec.display : rows.length <= 60 ? "lines" : "density");
      const crowdAx = n > 8 || step < 96;
      const axClip = c.uid("pax"); el("rect", { x: 0, y: -4, width: f2(c.w), height: f2(c.h + 8) }, el("clipPath", { id: axClip }, c.defs));
      const noteY = c.h + 22, say = (en, zh) => { const t = c.text(c.w, noteY, C.fit(C.t(en, zh), c.w, "500 11px Inter"), { cls: "ch-note", anchor: "end" }); t.appendChild(el("title", {})).textContent = C.t(en, zh); };
      const shapes = [], cand = [];
      const seqNow = () => ax.slice().sort((p, q) => X[p.i] - X[q.i]);
      const dOf = (ys, sq) => C.curves.bump(sq.filter((a) => ys[a.i] != null).map((a) => [X[a.i], ys[a.i]]));
      const bandD = (up, lo, sq) => C.curves.bump(sq.map((a) => [X[a.i], up[a.i]])) + "L" + C.curves.bump(sq.slice().reverse().map((a) => [X[a.i], lo[a.i]])).slice(1) + "Z";
      const tipOf = (d, g) => () => C.tipHTML(String(key(d)), seqNow().map((a) => [g.color, L(a.A.label), a.F(+a.f(d))]), g.label);
      // interleave the groups (one item of each in turn) so no group is always drawn on top
      const offs = []; G.reduce((t, g, gi) => ((offs[gi] = t), t + g.rows.length), 0);
      const wovenRows = []; for (let k = 0; wovenRows.length < rows.length; k++) G.forEach((g, gi) => { if (k < g.rows.length) wovenRows.push(offs[gi] + k); });
      const lineAlpha = (m) => clamp(0.38 * Math.sqrt(60 / Math.max(60, m)), 0.04, 0.38);
      // a layer of item lines: idx into rows; o.hover adds each line to the nearest-line hover; o.solid (≤ 60) opaque
      const drawLines = (idx, parent, o = {}) => {
        const solid = idx.length <= 60, g = el("g", { class: "c2-par" + (solid ? "" : " thin") + (o.cls ? " " + o.cls : ""), style: solid ? null : `--pa:${lineAlpha(idx.length).toFixed(3)}`, "clip-path": `url(#${axClip})` }, parent);
        const sq = seqNow();
        idx.forEach((ri, j) => { const { d, g: grp } = rows[ri], ys = Y[ri];
          const p = el("path", { d: dOf(ys, sq), class: "c2-parl" + (o.out && o.out(d) ? " out" : ""), style: `--c:${grp.color}`, "data-i": ri }, g);
          shapes.push({ node: p, ys });
          if (o.hover) { c.mark(p, { s: grp.key, k: key(d), label: String(key(d)), tip: tipOf(d, grp) }); cand.push({ ys, node: p, s: grp.key, color: grp.color, tip: tipOf(d, grp) }); }
          else { p.setAttribute("data-s", grp.key); p.setAttribute("data-k", String(key(d))); }
          if (o.intro && c.animate && idx.length <= 500) c.reveal(p, { dir: "x", dur: 900, delay: 80 + (j % 30) * 12 }); });
        return g; };
      let densImg = null, lines = null; const medYs = [];
      if (display === "lines") {
        lines = drawLines(wovenRows, c.marks, { hover: rows.length <= 500, intro: true, out: (d) => anyBr && !keep(d) });
        if (anyBr) lines.classList.add("brushing");
        if (rows.length > 500) { c.reveal(lines, { dir: "x", dur: 1000 }); say(`${C.fmt(rows.length)} lines: hover is off; drag along an axis to keep a range`, `${C.fmt(rows.length)} 条线：不显示悬停信息；在轴上拖动可以保留一个范围`); }
      } else if (display === "density") {
        const qs2 = (a, p) => { const s2 = a.slice().sort((u, v) => u - v); return s2[Math.max(0, Math.min(s2.length - 1, Math.round(p * (s2.length - 1))))]; };
        densImg = densityImage(c, Y, X, AX, axClip);
        if (densImg) { if (anyBr) densImg.classList.add("dim"); c.reveal(densImg, { dir: "x", dur: 900 }); }
        const meds = el("g", { class: "c2-pmeds" + (anyBr ? " dim" : ""), "clip-path": `url(#${axClip})` }, c.marks);
        G.forEach((g, gi) => {
          const off = offs[gi], vs = ax.map((a) => g.rows.map((d) => num(a.f(d))).filter((v) => v != null));
          const Q = (p) => ax.map((a, i) => (vs[i].length ? a.s(qs2(vs[i], p)) : null)), up = Q(0.75), lo = Q(0.25), md = Q(0.5);
          // the lit group: its middle half (opaque, on the shade) and up to 240 of its own lines; shown by hover or legend
          const grp = el("g", { class: "c2-pgrp", "data-s": g.key, style: `--c:${g.color}`, "clip-path": `url(#${axClip})` }, c.under);
          const band = el("path", { d: bandD(up, lo, AX), class: "c2-pband" }, grp); shapes.push({ node: band, up, lo, lazy: true });
          const every = Math.max(1, Math.ceil(g.rows.length / 240)), mine = g.rows.map((_, k) => off + k).filter((_, k) => k % every === 0);
          mine.forEach((ri) => { const p = el("path", { d: dOf(Y[ri], AX), class: "c2-parl ghost" }, grp); shapes.push({ node: p, ys: Y[ri], lazy: true }); });
          const tip = () => C.tipHTML(g.label, seqNow().map((a) => [g.color, L(a.A.label), vs[a.i].length ? `${a.F(qs2(vs[a.i], 0.5))}  (${a.F(qs2(vs[a.i], 0.25))}–${a.F(qs2(vs[a.i], 0.75))})` : "–"]), `n = ${g.rows.length} · ${C.t("median (P25–P75)", "中位数（P25–P75）")}`);
          const ml = el("path", { d: dOf(md, AX), class: "c2-pmed", style: `--c:${g.color}`, "data-s": g.key }, meds); medYs.push(md);
          shapes.push({ node: ml, ys: md });
          c.mark(ml, { s: g.key, label: g.label, tip }); cand.push({ ys: md, node: ml, s: g.key, color: g.color, tip, med: true });
          c.drawIn(ml, { dur: 1000 }); });
        if (anyBr) { const idx = wovenRows.filter((ri) => keep(rows[ri].d)); lines = drawLines(idx, c.marks, { hover: idx.length <= 500, cls: "brushed" }); if (chart._c2brushed && !C.reduced()) lines.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" }); }
        // a narrow plot says it in short
        const nIn = rows.filter((r) => keep(r.d)).length, tight = c.w < 520;
        say(anyBr ? `${nIn} of ${C.fmt(rows.length)} items in the ranges` : tight ? `${C.fmt(rows.length)} items: shade and medians` : `${C.fmt(rows.length)} items: the shade is where most run, each line a group's median; point at a median for its middle half`,
          anyBr ? `范围内 ${nIn} / ${C.fmt(rows.length)} 个条目` : tight ? `${C.fmt(rows.length)} 个条目：底色与中位线` : `${C.fmt(rows.length)} 个条目：底色是多数条目经过的地方，每条线是一组的中位数；指向中位线看它的中间一半`);
      } else if (display === "strips") {
        const sorted2 = rows.slice().sort((a, b) => G.indexOf(a.g) - G.indexOf(b.g) || (+AX[0].f(b.d)) - (+AX[0].f(a.d))), per = Math.max(1, Math.ceil(sorted2.length / Math.max(40, c.h))), nb = Math.ceil(sorted2.length / per), rh = c.h / nb, cw = Math.min(step * 0.86, 90);
        const sg = el("g", { class: "c2-pstrips" }, c.under), norm = (a, v) => { const t = (v - a.s.domain[0]) / (a.s.domain[1] - a.s.domain[0] || 1); return a.A.better === "min" ? 1 - t : t; };
        const cols = ax.map((a) => { const g = el("g", { transform: `translate(${f2(X[a.i])},0)` }, sg); shapes.push({ node: g, col: a.i }); return g; });
        for (let b = 0; b < nb; b++) { const chunk = sorted2.slice(b * per, (b + 1) * per), kept = !anyBr || chunk.some((r) => keep(r.d));
          ax.forEach((a) => { const v = chunk.reduce((acc2, r) => acc2 + (+a.f(r.d) || 0), 0) / chunk.length; el("rect", { x: f2(-cw / 2), y: f2(b * rh), width: f2(cw), height: f2(Math.max(0.6, rh + 0.3)), class: "c2-pstrip" + (kept ? "" : " out"), style: `fill:${a.A.better ? C.scoreFill(norm(a, v)) : `color-mix(in oklab, var(--accent-fill) ${Math.round(12 + norm(a, v) * 80)}%, var(--paper))`}` }, cols[a.i]); }); }
        // group labels along the left edge
        let y = 0; G.forEach((g) => { const nG = Math.ceil(g.rows.length / per) * rh; el("rect", { x: -14, y: f2(y), width: 5, height: f2(Math.max(1, nG - 2)), rx: 2.5, style: `fill:${g.color}` }, c.axes); y += nG; });
        c.fade(sg, { rise: 0, dur: 600 });
        say(`${C.fmt(rows.length)} items as rows${per > 1 ? `, ${per} per pixel row` : ""}: green is better on axes with a direction`, `${C.fmt(rows.length)} 个条目各占一行${per > 1 ? `，每个像素行 ${per} 个` : ""}：有方向的轴上绿色表示更好`);
      }

      chart._c2brushed = false;
      /* hover: the nearest curve within 10 px (3 px hysteresis, so a crowd never flickers) lifts above the rest with a soft
         halo of its own hue while every other line fades; a click pins its card and the lift stays */
      const liftG = el("g", { class: "c2-plift", "clip-path": `url(#${axClip})` }, c.marks), halo = el("path", { class: "c2-phalo" }, liftG), top = el("path", { class: "c2-ptop" }, liftG);
      let lifted = null;
      const lift = (it) => { lifted = it; const on = !!it; c.svg.classList.toggle("c2-plifting", on); liftG.classList.toggle("on", on); liftG.classList.toggle("med", !!(it && it.med));
        if (it) { const d = dOf(it.ys, seqNow()); halo.setAttribute("d", d); top.setAttribute("d", d); liftG.style.setProperty("--c", it.color); } };
      cand.forEach((it) => { it.node.addEventListener("focus", () => !chart.pinState && lift(it)); it.node.addEventListener("blur", () => !chart.pinState && lift(null)); });
      chart._c2parLift = () => { const p = chart.pinState; lift(p && p.node ? cand.find((it) => it.node === p.node) || null : null); };
      if (!chart._c2parPin) chart._c2parPin = chart.onPin(() => chart._c2parLift && chart._c2parLift());
      if (cand.length) {
        const hit = el("rect", { class: "ch-hit c2-parhit", x: 0, y: -4, width: f2(c.w), height: f2(c.h + 8) }, c.marks); c.marks.appendChild(liftG);
        let cur = null, raf = 0, last = null;
        const local = (e) => { const m = c.marks.getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : { x: 0, y: 0 }; };
        const pick = (x, y) => { const sq = seqNow(); let k = 0; while (k < sq.length - 2 && X[sq[k + 1].i] < x) k++;
          const a0 = sq[k], a1 = sq[k + 1], x0 = X[a0.i], x1 = X[a1.i], t = bumpT(clamp((x - x0) / (x1 - x0 || 1), 0, 1)), s = 3 * t * t - 2 * t * t * t;
          const dist = (it) => { const y0 = it.ys[a0.i], y1 = it.ys[a1.i]; return y0 == null || y1 == null ? Infinity : Math.abs(y0 + (y1 - y0) * s - y); };
          let best = null, bd = 10; cand.forEach((it) => { if (it.node.classList.contains("out")) return; const dd = dist(it); if (dd < bd) { bd = dd; best = it; } });
          if (cur && best !== cur) { const dc = dist(cur); if (dc <= 13 && (!best || bd > dc - 3)) best = cur; }
          return best; };
        const set = (it, e) => { if (it === cur) { if (it) C.tip.place(e.clientX, e.clientY); return; } cur = it;
          if (!it) { C.tip.hide(); lift(null); chart.focus(null); return; }
          C.tip.show(it.tip(), e, spec.tooltipStyle, chart.pal, chart.el); lift(it); chart.focus(it.s); };
        const stepH = () => { raf = 0; if (!last || !hit.isConnected || chart.pinState || c.svg.classList.contains("c2-pmoving")) return; const p = local(last); set(pick(p.x, p.y), last); };
        hit.addEventListener("pointermove", (e) => { last = e; if (!raf) raf = requestAnimationFrame(stepH); });
        hit.addEventListener("pointerleave", () => { last = null; cancelAnimationFrame(raf); raf = 0; if (!chart.pinState) set(null); });
        hit.addEventListener("click", (e) => { if (!cur) return; chart._clickTaken = true; if (chart.pinState && chart.pinState.node === cur.node) chart.unpin(); else chart.pin(cur.node, null, e); });
      }
      if (chart.pinState && chart.pinState.node && !chart.pinState.node.isConnected) chart.unpin(true);

      /* axes: a title to drag sideways (the axis glides along, the others make way on a soft spring, lines follow), a
         line to brush; ← → on a focused title move it one place, a double-click on a title restores the automatic order */
      const axG = [], sp = (x, v, to, dt) => { const k = 230, z = 0.86, cc = 2 * z * Math.sqrt(k), m = Math.max(1, Math.ceil(dt / 0.008)), h = dt / m; for (let i = 0; i < m; i++) { v += (k * (to - x) - cc * v) * h; x += v * h; } return Math.abs(to - x) < 0.3 && Math.abs(v) < 3 ? [to, 0, true] : [x, v, false]; };
      const V = new Array(n).fill(0); let target = order.slice(), held = null, heldX = 0, glide = 0, tPrev = 0, settled = null;
      const relayout = () => { const sq = seqNow();
        shapes.forEach((s) => { if (s.lazy && !s.node.closest(".ch-lit")) return; if (s.col != null) s.node.setAttribute("transform", `translate(${f2(X[s.col])},0)`); else if (s.up) s.node.setAttribute("d", bandD(s.up, s.lo, sq)); else s.node.setAttribute("d", dOf(s.ys, sq)); });
        axG.forEach((g, i) => g.setAttribute("transform", `translate(${f2(X[i])},0)`));
        if (lifted) { const d = dOf(lifted.ys, sq); halo.setAttribute("d", d); top.setAttribute("d", d); } };
      const tick = (now) => { const dt = Math.min(0.05, (now - (tPrev || now - 16)) / 1000); tPrev = now; let moving = false;
        target.forEach((di, k) => { if (ax[di] === held) { X[di] = heldX; return; } if (C.reduced()) { X[di] = k * step; V[di] = 0; return; } const r = sp(X[di], V[di], k * step, dt); X[di] = r[0]; V[di] = r[1]; if (!r[2]) moving = true; });
        relayout(); if (moving || held) glide = requestAnimationFrame(tick); else { glide = 0; tPrev = 0; const f = settled; settled = null; if (f) f(); } };
      const run = (then) => { settled = then || null; if (C.reduced() && !held) { target.forEach((di, k) => (X[di] = k * step)); relayout(); settled = null; if (then) then(); return; } if (!glide) glide = requestAnimationFrame(tick); };
      const commit = (o, focusDim) => { st.c2ord = { sig, o: o.slice() }; c.svg.classList.remove("c2-pmoving"); chart.draw("redraw");
        if (focusDim != null) { const t = chart.svg.querySelector(`.c2-pathit[data-dim="${focusDim}"]`); if (t) t.focus({ preventScroll: true }); } };
      const moveTo = (o, focusDim) => { if (o.join() === order.join()) return; target = o; c.svg.classList.add("c2-pmoving"); chart.unpin(); C.tip.hide(); lift(null); run(() => commit(o, focusDim)); };
      const localX = (e) => { const m = c.over.getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()).x : 0; };
      const localY = (e) => { const m = c.over.getScreenCTM(); return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()).y : 0; };
      // a second press within 380 ms anywhere on the axes counts as a double-click (a single click may already have redrawn)
      const twice = (what) => { const now = performance.now(), p = chart._c2tap; chart._c2tap = p && p.what === what && now - p.t < 380 ? null : { what, t: now }; return !chart._c2tap; };
      AX.forEach((a, k) => {
        const g = el("g", { class: "c2-pax", transform: `translate(${f2(X[a.i])},0)` }, c.over); axG[a.i] = g;
        el("line", { class: "c2-paxl", x1: 0, x2: 0, y1: 0, y2: c.h }, g);
        const last = k === n - 1;
        // every tick keeps its number: a median crossing it reads through the number's paper halo (.c2-pax .ch-tk)
        const tks = a.s.ticks(4);
        tks.forEach((v) => { const y = a.s(v); el("line", { class: "c2-ptk", x1: -3, x2: 3, y1: f2(y), y2: f2(y) }, g);
          if (crowdAx && k !== 0 && !last) return;
          c.text(last ? -6 : 6, y, a.F(v), { cls: "ch-tk", anchor: last ? "end" : "start", baseline: "central", parent: g }); });
        const full = L(a.A.label) + (a.A.better ? (a.A.better === "max" ? " ↑" : " ↓") : ""), room = crowdAx ? (k === 0 || last ? step * 1.2 - 6 : step * 1.8 - 8) : step - 10, ty = crowdAx && k % 2 ? -6 : -18, anchor = k === 0 ? "start" : last ? "end" : "middle";
        const t = c.text(0, ty, C.fit(full, room, "600 11.5px Inter"), { cls: "ch-at", anchor, parent: g });
        if (t.textContent !== full && !t.querySelector("title")) t.appendChild(el("title", { text: full }));
        if (a.A.better) t.appendChild(el("title", { text: a.A.better === "max" ? C.t("Higher is better", "越高越好") : C.t("Lower is better", "越低越好") }));
        // the brushed range: a soft band on the axis; drag along the axis to set it, a click clears it, a double-click clears all
        const r = br[a.i]; let lock = null;
        const paintLock = (rr) => { if (!rr) { if (lock) lock.remove(); lock = null; return; } const y0 = clamp(a.s(rr[1]), 0, c.h), y1 = clamp(a.s(rr[0]), 0, c.h); if (!lock) lock = el("rect", { class: "c2-lock", x: -8, width: 16, rx: 2 }, g); lock.setAttribute("y", f2(y0)); lock.setAttribute("height", f2(Math.max(2, y1 - y0))); };
        paintLock(r);
        const hit = el("rect", { class: "c2-paxhit", x: -14, y: -4, width: 28, height: c.h + 8 }, g);
        hit.addEventListener("pointerdown", (e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); C.tip.hide(); hit.setPointerCapture(e.pointerId); const y0 = clamp(localY(e), 0, c.h); let moved = false, raf = 0, lastE = e;
          const step2 = () => { raf = 0; const y1 = clamp(localY(lastE), 0, c.h); if (!moved && Math.abs(y1 - y0) < 4) return; moved = true; br[a.i] = [a.s.invert(Math.max(y0, y1)), a.s.invert(Math.min(y0, y1))]; paintLock(br[a.i]); paintBr(); };
          const mv = (m) => { lastE = m; if (!raf) raf = requestAnimationFrame(step2); };
          hit.addEventListener("pointermove", mv);
          hit.addEventListener("pointerup", () => { hit.removeEventListener("pointermove", mv); cancelAnimationFrame(raf);
            if (moved) { chart._c2tap = null; return brushed(); }
            if (twice("axis")) { if (Object.keys(br).length) { Object.keys(br).forEach((q) => delete br[q]); brushed(); } }
            else if (br[a.i]) { delete br[a.i]; brushed(); } }, { once: true }); });
        hit.addEventListener("pointerenter", () => !chart.pinState && g.classList.add("hot")); hit.addEventListener("pointerleave", () => g.classList.remove("hot"));
        hit.addEventListener("dblclick", (e) => e.preventDefault());
        // the title's grab area
        const tw = Math.min(room, C.measure(t.textContent, "600 11.5px Inter") + 12), tx = anchor === "start" ? -6 : anchor === "end" ? -tw + 6 : -tw / 2;
        const th = el("rect", { class: "c2-pathit", x: f2(tx), y: ty - 14, width: f2(tw), height: 20, rx: 5, tabindex: "0", role: "button", "data-dim": a.i,
          "aria-label": C.t(`${full}: drag sideways or press ← → to move this axis`, `${full}：左右拖动或按 ← → 移动这根轴`) }, g);
        g.insertBefore(th, t); el("title", { text: full + (a.A.better ? ` · ${a.A.better === "max" ? C.t("Higher is better", "越高越好") : C.t("Lower is better", "越低越好")}` : "") }, th);
        th.addEventListener("pointerdown", (e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); th.setPointerCapture(e.pointerId); C.tip.hide();
          const x0 = localX(e), from = X[a.i]; let on = false;
          const mv = (m) => { const dx = localX(m) - x0; if (!on && Math.abs(dx) < 4) return;
            if (!on) { on = true; held = a; chart._c2tap = null; c.svg.classList.add("c2-pmoving"); g.classList.add("held"); chart.unpin(); lift(null); chart.focus(null); }
            heldX = clamp(from + dx, 0, c.w); const rest = target.filter((di) => di !== a.i), j = clamp(Math.round(heldX / step), 0, n - 1); rest.splice(j, 0, a.i); target = rest; run(); };
          const up = () => { th.removeEventListener("pointermove", mv); th.removeEventListener("pointerup", up); th.removeEventListener("pointercancel", up);
            if (on) { held = null; g.classList.remove("held"); const o = target.slice(); if (o.join() === order.join()) run(() => c.svg.classList.remove("c2-pmoving")); else run(() => commit(o)); }
            else if (twice("title") && st.c2ord) { st.c2ord = null; moveTo(chart._c2auto.o.slice()); } };
          th.addEventListener("pointermove", mv); th.addEventListener("pointerup", up); th.addEventListener("pointercancel", up); });
        th.addEventListener("keydown", (e) => { const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!dir) return; e.preventDefault(); e.stopPropagation();
          const o = order.slice(), j = clamp(k + dir, 0, n - 1); if (j === k) return; o.splice(j, 0, o.splice(k, 1)[0]); moveTo(o, a.i); });
        th.addEventListener("dblclick", (e) => e.preventDefault());
      });
      // while dragging only the lines' dimming updates; on release the chart redraws with the selection
      const paintBr = () => { if (display !== "lines" || !lines) return; lines.classList.toggle("brushing", Object.keys(br).length > 0); lines.querySelectorAll(".c2-parl").forEach((p) => p.classList.toggle("out", !keep(rows[+p.dataset.i].d))); };
      const brushed = () => { const ks = rows.filter((r) => keep(r.d)).map((r) => String(key(r.d))), m = Object.keys(br).length; chart._c2brushed = true;
        if (m) chart.selection.set(ks, { source: "parallel", label: C.t(`${ks.length} of ${rows.length} in the ranges`, `范围内 ${ks.length} / ${rows.length}`) }); else if (chart.selection.source === "parallel") chart.selection.clear(); chart.draw("redraw"); };
      if (!chart._c2parSel) { chart._c2parSel = chart.selection.on((s) => { if (!s.active() && Object.keys(chart.state.c2br || {}).length) { chart.state.c2br = {}; chart.draw("redraw"); } }); }
      c.legend(G.length > 1 ? G.map((g) => ({ key: g.key, label: g.label, count: g.rows.length, shape: "line" })) : [], { mode: "pin" });
      chart.c2par = { display, order: order.slice(), auto: chart._c2auto.o.slice(), move: (o) => moveTo(o), density: !!densImg };
    },
  };
  /* The density field: every item's curve splatted into a float grid (each sample weighted by how far it moves across,
     so steep stretches don't count double, with a floor so they stay continuous), blurred twice (box radius ~h/60, so it reads as a field, not strands),
     then mapped to one tint: alpha = peak × (v / P98.5)^0.85. One image, straight on the paper; --c2-dens and
     --c2-dens-a (charts-dist-rel.css) set the tint per theme. */
  function densityImage(c, Y, X, AX, clip) {
    const Wd = Math.max(4, Math.round(c.w)), Hd = Math.max(4, Math.round(c.h)), A = new Float32Array(Wd * Hd);
    const put = (x, y, w) => { const i = Math.floor(x), j = Math.floor(y); if (i < 0 || j < 0 || i >= Wd - 1 || j >= Hd - 1) return; const fx = x - i, fy = y - j, o = j * Wd + i;
      A[o] += w * (1 - fx) * (1 - fy); A[o + 1] += w * fx * (1 - fy); A[o + Wd] += w * (1 - fx) * fy; A[o + Wd + 1] += w * fx * fy; };
    Y.forEach((ys) => { const pts = AX.filter((a) => ys[a.i] != null).map((a) => [X[a.i], ys[a.i]]);
      for (let k = 1; k < pts.length; k++) { const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], dx = x1 - x0, dy = y1 - y0, m = Math.max(2, Math.ceil((Math.abs(dx) + Math.abs(dy)) * 1.2));
        for (let j = 0; j < m; j++) { const t = (j + 0.5) / m, sx = dx * (1.5 - 3 * t + 3 * t * t), sy = dy * (6 * t - 6 * t * t);
          put(x0 + dx * (1.5 * t * (1 - t) + t * t * t), y0 + dy * (3 * t * t - 2 * t * t * t), (Math.abs(sx) + 0.35 * Math.hypot(sx, sy)) / m); } } });
    const r = Math.max(3, Math.round(c.h / 60)), tmp = new Float32Array(A.length);
    const pass = (src, dst, along) => { const len = along ? Wd : Hd, lines = along ? Hd : Wd, st2 = along ? 1 : Wd, ln = along ? Wd : 1, k = 1 / (2 * r + 1);
      for (let L2 = 0; L2 < lines; L2++) { const base = L2 * ln; let acc2 = 0; for (let q = -r; q <= r; q++) acc2 += src[base + clamp(q, 0, len - 1) * st2];
        for (let p = 0; p < len; p++) { dst[base + p * st2] = acc2 * k; acc2 += src[base + Math.min(len - 1, p + r + 1) * st2] - src[base + Math.max(0, p - r) * st2]; } } };
    pass(A, tmp, true); pass(tmp, A, false); pass(A, tmp, true); pass(tmp, A, false);
    const vals = []; for (let i = 0; i < A.length; i += 5) if (A[i] > 1e-6) vals.push(A[i]); if (!vals.length) return null;
    vals.sort((p, q) => p - q); const top = vals[Math.floor(vals.length * 0.985)] || vals[vals.length - 1];
    const probe = document.createElement("i"); probe.hidden = true; (c.chart.el || document.body).appendChild(probe);
    const cs = getComputedStyle(probe), col = cs.getPropertyValue("--c2-dens").trim() || "#5d7190", peak = parseFloat(cs.getPropertyValue("--c2-dens-a")) || 0.45; probe.style.color = col; const resolved = getComputedStyle(probe).color; probe.remove();
    const cv = document.createElement("canvas"); cv.width = Wd; cv.height = Hd; const ctx = cv.getContext("2d"); if (!ctx) return null;
    ctx.fillStyle = resolved; ctx.fillRect(0, 0, 1, 1); const [R, Gc, B] = ctx.getImageData(0, 0, 1, 1).data; ctx.clearRect(0, 0, 1, 1);
    const img = ctx.createImageData(Wd, Hd), D2 = img.data;
    for (let i = 0; i < A.length; i++) { const v = A[i]; if (v <= 1e-6) continue; const o = i * 4; D2[o] = R; D2[o + 1] = Gc; D2[o + 2] = B; D2[o + 3] = Math.round(255 * peak * Math.pow(Math.min(1, v / top), 0.85)); }
    ctx.putImageData(img, 0, 0);
    return el("image", { class: "c2-pdens", href: cv.toDataURL("image/png"), x: 0, y: 0, width: f2(c.w), height: f2(c.h), preserveAspectRatio: "none", "clip-path": `url(#${clip})` }, c.under);
  }
  C.register("parallel", typeParallel);

  /* ================================================================ radar (with its caveat) */
  // spec: axes: [labels], by (series key field), values (field holding an array, one per axis), domain [0, 1], format
  // a label on at most two lines, each within max px: split at the space nearest the middle, then cut the middle of a
  // line that is still too long ("Instruction fol…ing" keeps both ends); returns the lines and their widest width
  function wrap2(str, max, font) {
    str = String(str); const w = (t) => C.measure(t, font);
    if (w(str) <= max) return { lines: [str], w: w(str) };
    const words = str.split(/\s+/); let best = null;
    for (let i = 1; i < words.length; i++) { const a = words.slice(0, i).join(" "), b = words.slice(i).join(" "), m = Math.max(w(a), w(b)); if (!best || m < best.m) best = { a, b, m }; }
    const mid = (t) => { if (w(t) <= max) return t; let k = t.length; while (k > 3 && w(t.slice(0, Math.ceil(k / 2)) + "…" + t.slice(t.length - Math.floor(k / 2))) > max) k--; return t.slice(0, Math.ceil(k / 2)) + "…" + t.slice(t.length - Math.floor(k / 2)); };
    const lines = best ? [mid(best.a), mid(best.b)] : [mid(str)];
    return { lines, w: Math.max(...lines.map(w)) };
  }
  C.rel_wrap2 = wrap2;
  /* Cases (series × axes):
     ≤ 3 series: light fill (.16, .09 at three) and 2 px strokes, dots at every corner.
     4–6 series: strokes only; a series fills when it is hovered or pinned; dots only on the lit series.
     7+ series (or layout: "multiples"): one radar per series, each at least ~110 px across, over a dotted outline of
       the median of all series; columns follow the block's width; names in full on up to two lines.
     Axis labels sit outside the outer ring, anchored by their angle, on up to two lines; the plot leaves exactly the
     margin the widest label needs. Ring values (0.5, 1) sit on one quiet spoke, the one pointing lower right. */
  const typeRadar = {
    defaults: { grid: "none", minW: 300, minH: 240 },
    draw(c) {
      const spec = c.spec, dom = spec.domain || (spec.valueAxis || {}).domain || [0, 1], fm = spec.format || (spec.valueAxis || {}).format || { dec: 2 };
      // long form too: { cat, value } per row → one array of values per series
      let axes = spec.axes || [], vf = acc(spec.values, (d) => d.v), G = groups(c);
      if (spec.cat) { const cf = acc(spec.cat), vv = acc(spec.value); axes = [...new Set((c.data || []).map(cf))]; vf = (d) => d._v; G.forEach((g) => { const m = new Map(g.rows.map((r) => [cf(r), num(vv(r))])); g.rows = [{ _v: axes.map((a) => m.get(a) ?? null) }]; }); }
      if (axes.length < 3 || !G.length) { c.legend([]); c.note(C.t("A radar needs at least 3 axes", "雷达图至少需要 3 个轴")); return; }
      const nS = G.length, n = axes.length, split = spec.layout === "split", multiples = split || spec.layout === "multiples" || (spec.layout !== "overlay" && nS >= 7);
      const small = n > 12;
      c.svg.classList.toggle("c2-r3", nS === 3);
      const ang = (i) => -Math.PI / 2 + (2 * Math.PI * i) / n;
      const kOf = (v) => (v == null ? 0 : clamp((v - dom[0]) / (dom[1] - dom[0]), 0, 1));
      const values = G.map((g) => vf(g.rows[0]));
      const font = small ? "500 11px Inter" : "500 12px Inter", lh = small ? 12 : 13.5;
      const ringAt = () => { let bi = 0, bd = Infinity; for (let i = 0; i < n; i++) { const a = (ang(i) + ang((i + 1) % n) + (i === n - 1 ? 2 * Math.PI : 0)) / 2, d = Math.abs(Math.atan2(Math.sin(a - Math.PI / 4), Math.cos(a - Math.PI / 4))); if (d < bd) { bd = d; bi = a; } } return bi; };
      const rings = (P, parent) => { [0.25, 0.5, 0.75, 1].forEach((k) => el("path", { d: "M" + axes.map((_, i) => P(i, dom[0] + k * (dom[1] - dom[0])).map(f2).join(",")).join("L") + "Z", class: "c2-rring" + (small ? " thin" : "") }, parent));
        axes.forEach((_, i) => { const [x, y] = P(i, dom[1]); const [x0, y0] = P(i, dom[0]); el("line", { x1: f2(x0), y1: f2(y0), x2: f2(x), y2: f2(y), class: "c2-rspoke" }, parent); }); };
      const keyOf = (a) => (a != null && typeof a === "object" ? a.en ?? L(a) : String(a));
      // { k } as everywhere; else { axis | cat | x, value | y, series | s } (series picks the radar in small multiples)
      const polar = (d, Pof) => { if (!d) return null; if (d.k != null) return C.toPixel(c, d);
        const a = d.axis ?? d.cat ?? d.x, i = axes.findIndex((x) => keyOf(x) === String(a) || L(x) === String(a)), val = num(d.value ?? d.y), P = Pof(d.series ?? d.s);
        if (i < 0 || val == null || !P) return { x: NaN, y: NaN }; const [x, y] = P(i, val); return { x, y }; };
      const tipAt = (i, me) => C.tipHTML(L(axes[i]), G.map((h) => [h.color, h.label, vf(h.rows[0])[i] == null ? "n/a" : C.fmt(vf(h.rows[0])[i], fm), h.key === me]).sort((x, y) => (y[3] ? 1 : 0) - (x[3] ? 1 : 0)));
      if (!multiples) {
        c.setMargins({ t: 14, b: 14, l: 12, r: 12 });
        // labels decide the radius: measure each (wrapped to two lines within a cap), then leave that much room
        const cap = n > 8 ? 104 : 128, labs = axes.map((a) => wrap2(L(a), cap, font));
        const sideW = Math.max(30, ...labs.map((l, i) => (Math.abs(Math.cos(ang(i))) > 0.2 ? l.w : 0))), topH = Math.max(lh, ...labs.map((l, i) => (Math.abs(Math.cos(ang(i))) <= 0.2 ? l.lines.length * lh : lh)));
        const cx = c.w / 2, cy = c.h / 2, R = Math.max(36, Math.min(c.w / 2 - sideW - 14, c.h / 2 - topH - 10));
        const crowded = (i) => values.some((a, j) => a[i] != null && values.slice(j + 1).some((b) => b[i] != null && Math.abs(kOf(a[i]) - kOf(b[i])) * R < 9));
        const overlapping = axes.map((_, i) => crowded(i));
        const mode = nS <= 3 && !overlapping.some(Boolean) ? "fill" : "stroke";
        const P = (i, v) => [cx + Math.cos(ang(i)) * R * kOf(v), cy + Math.sin(ang(i)) * R * kOf(v)];
        const fig = el("g", { class: "c2-rfig" }, c.axes), rotL = [];
        rings(P, fig);
        // ring values on one quiet spoke (lower right)
        const ra = ringAt(); [0.5, 1].forEach((k) => rotL.push({ mode: "point", r: R * k, a: ra, node: c.text(cx + Math.cos(ra) * R * k, cy + Math.sin(ra) * R * k + 3, C.fmt(dom[0] + k * (dom[1] - dom[0]), fm), { cls: "ch-tk c2-rv", anchor: "middle", baseline: "hanging", parent: c.axes }) }));
        labs.forEach((l, i) => { const ca = Math.cos(ang(i)), sa = Math.sin(ang(i)), lx = cx + ca * (R + 10), ly = cy + sa * (R + 10);
          const anchor = Math.abs(ca) <= 0.2 ? "middle" : ca > 0 ? "start" : "end", k = l.lines.length, y0 = sa < -0.3 ? ly - (k - 1) * lh : sa > 0.3 ? ly : ly - ((k - 1) * lh) / 2;
          const t = el("text", { x: f2(lx), y: f2(y0), class: "ch-tk ch-tk-cat c2-rlab" + (small ? " c2-rsmall" : ""), "text-anchor": anchor, "dominant-baseline": sa < -0.3 && k === 1 ? "auto" : "central" }, c.axes);
          rotL.push({ node: t, mode: "around", a: ang(i), r: R + 10 });
          l.lines.forEach((ln, j) => el("tspan", { x: f2(lx), dy: j ? lh : 0, text: ln }, t));
          if (l.lines.join(" ") !== L(axes[i])) el("title", { text: L(axes[i]) }, t); });
        // every outline under every point: polygons in one layer, all corner points above it on paper rings
        const polyL = el("g", { class: "c2-rpolys" }, c.marks), dotL = el("g", { class: "c2-rdots" }, c.marks);
        // a semantic fill name (mid, none, base: pale tints) given to a series draws its outline in that name's ink
        const lineOf = (g) => { const sc = (c.chart.sIndex.get(String(g.key)) || {}).color; return /^(mid|none|base)$/.test(sc || "") ? `var(${C.SEM[sc][1]})` : g.color; };
        G.forEach((g, gi) => { const v = vf(g.rows[0]), pts = axes.map((_, i) => P(i, v[i]));
          const poly = el("path", { d: "M" + pts.map((p) => p.map(f2).join(",")).join("L") + "Z", class: `c2-rpoly ${mode}`, style: `--c:${lineOf(g)};${mode === "stroke" && gi ? `stroke-dasharray:${["", "7 4", "2 4", "10 5 2 5", "14 4", "4 3 1 3", "1 3", "12 3 3 3", "6 6", "16 4 2 4"][gi % 10] || "none"}` : ""}`, "data-s": g.key }, polyL);
          c.mark(poly, { s: g.key, label: g.label, tip: () => C.tipHTML(g.label, axes.map((a, i) => [g.color, L(a), v[i] == null ? "n/a" : C.fmt(v[i], fm)])) });
          if (c.animate) { poly.style.transformBox = "view-box"; poly.style.transformOrigin = `${cx}px ${cy}px`; poly.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 760, delay: gi * 110, easing: C.EASE, fill: "backwards" }); }
          // each corner is its own record ("<axis>|<series>"): hover and lock land on the point, its outline stays lit for
          // context. No hot: "pop": its CSS transform would replace the dot's translate and pull it from under the pointer
          pts.forEach((p, i) => { if (v[i] == null) return; const dot = C.pointMark(dotL, p[0], p[1], { r: small ? 2.4 : 3, color: g.color, style: "layered", defs: c.defs, s: g.key }); dot.classList.add("c2-rdot", overlapping[i] ? "stroke" : mode);
            c.mark(dot, { s: g.key, k: `${keyOf(axes[i])}|${g.key}`, label: `${g.label} ${L(axes[i])}`, tip: () => tipAt(i, g.key) }); c.pop(dot.firstChild, { delay: 500 + gi * 110 + i * 20 });
            dot.addEventListener("pointerenter", () => { if (c.chart.pinState) return; dotL.classList.add("one"); dot.classList.add("on"); });
            dot.addEventListener("pointerleave", () => { dotL.classList.remove("one"); dot.classList.remove("on"); }); }); });
        c.toPixel = (d) => polar(d, () => P);
        c.legend(G.map((g) => ({ key: g.key, label: g.label, shape: mode === "fill" ? "dot" : "line" })), { mode: "pin" });
        // spec.rotate: rings, spokes, outlines and points turn as one; the axis names travel round it, upright
        c.rotate({ cx, cy, figure: [fig, polyL, dotL], labels: rotL, grab: { r0: 0, r1: R + 12 }, hold: ".c2-rdot, .c2-rpoly" });
        return;
      }
      // small multiples: columns from the block's width (each radar ≥ ~110 px across), filling the height
      c.setMargins({ t: 24, b: 6, l: 6, r: 6 });
      const med = axes.map((_, i) => { const xs = G.map((g) => vf(g.rows[0])[i]).filter((x) => x != null).sort((a, b) => a - b); return xs.length ? xs[Math.floor((xs.length - 1) / 2)] : null; });
      // after the radars, a key two cells wide names every spoke and carries the ring scale (all radars share it), so
      // no small radar is left without its axis names and values
      const keyAt = (k) => { const span = Math.min(2, k), start = k > 1 && nS % k === k - 1 ? nS + 1 : nS; return { start, span, total: start + span }; };
      const nameH = 30, rOf = (k) => Math.min(c.w / k / 2 - 10, (c.h - 2) / Math.ceil(keyAt(k).total / k) / 2 - nameH / 2 - 6);
      let cols = Math.max(1, Math.min(nS + 2, Math.floor(c.w / 130))); for (let k = 1; k <= nS + 2; k++) if (rOf(k) > rOf(cols) && c.w / k >= 130) cols = k;
      const KEY = keyAt(cols), rows = Math.ceil(KEY.total / cols), cw = c.w / cols, chh = (c.h - 2) / rows, R = Math.max(30, rOf(cols)), Ps = new Map();
      c.toPixel = (d) => polar(d, (s) => Ps.get(String(s)));
      c.text(0, -10, split ? C.t(`${nS} series, split: each radar shows one in colour with the other ${nS - 1} as faint outlines behind it.`, `${nS} 组，拆开看：每个雷达图用颜色画一组，其余 ${nS - 1} 组是后面的淡轮廓。`) : C.t(`${nS} series: one radar each; the dotted outline is the median of all ${nS}. Spokes run clockwise from ${L(axes[0])} at the top.`, `${nS} 组：每组一个雷达图；点线轮廓是全部 ${nS} 组的中位数。辐条从顶部的“${L(axes[0])}”开始顺时针排列。`), { cls: "ch-note" });
      G.forEach((g, gi) => {
        const col = gi % cols, row = Math.floor(gi / cols), cx = col * cw + cw / 2, cy = row * chh + nameH + (chh - nameH) / 2, gg = el("g", { "data-s": g.key }, c.marks), v = vf(g.rows[0]);
        const P = (i, val) => [cx + Math.cos(ang(i)) * R * kOf(val), cy + Math.sin(ang(i)) * R * kOf(val)];
        Ps.set(String(g.key), P);
        rings(P, gg);
        if (split) G.forEach((h) => { if (h !== g) { const hv = vf(h.rows[0]); el("path", { d: "M" + axes.map((_, i) => P(i, hv[i]).map(f2).join(",")).join("L") + "Z", class: "c2-rctx", style: `--c:${h.color}` }, gg); } });
        else el("path", { d: "M" + axes.map((_, i) => P(i, med[i]).map(f2).join(",")).join("L") + "Z", class: "c2-rmed" }, gg);
        const poly = el("path", { d: "M" + axes.map((_, i) => P(i, v[i]).map(f2).join(",")).join("L") + "Z", class: "c2-rpoly fill solo", style: `--c:${g.color}` }, gg);
        c.mark(poly, { s: g.key, label: g.label, tip: () => C.tipHTML(g.label, axes.map((a, i) => [g.color, L(a), v[i] == null ? "n/a" : C.fmt(v[i], fm) + (med[i] != null ? `  (${C.t("median", "中位数")} ${C.fmt(med[i], fm)})` : "")])) });
        if (R >= 42) axes.forEach((axis, i) => {
          if (v[i] == null) return;
          const [x, y] = P(i, v[i]);
          const dot = C.pointMark(gg, x, y, { r: 2.2, color: g.color, style: "layered", defs: c.defs, s: g.key });
          c.mark(dot, { s: g.key, k: `${keyOf(axis)}|${g.key}`, label: `${g.label} ${L(axis)}`, tip: () => tipAt(i, g.key) });
        });
        // the name in full, on up to two lines above its radar
        const nm = wrap2(g.label, cw - 14, "600 11.5px Inter"), t = el("text", { x: f2(cx), y: f2(cy - R - 8 - (nm.lines.length - 1) * 13), class: "ch-lab", "text-anchor": "middle" }, gg);
        nm.lines.forEach((ln, j) => el("tspan", { x: f2(cx), dy: j ? 13 : 0, text: ln }, t));
        if (c.animate) { poly.style.transformBox = "view-box"; poly.style.transformOrigin = `${cx}px ${cy}px`; poly.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 640, delay: gi * 50, easing: C.EASE, fill: "backwards" }); }
      });
      { const col = KEY.start % cols, row = Math.floor(KEY.start / cols), kw = KEY.span * cw, cy = row * chh + nameH + (chh - nameH) / 2, kg = el("g", { class: "c2-rkey" }, c.marks);
        const kf = "500 11px Inter", klh = 12, wOf = (left) => Math.max(0, ...axes.filter((_, i) => (Math.cos(ang(i)) < -0.2) === left).map((a) => C.measure(L(a), kf)));
        // the rings sit where both name columns fit in full: shrink the rings before cutting a name
        const wl = wOf(true), wr = wOf(false), Rk = Math.max(18, Math.min(R, (chh - nameH) / 2 - 6, (kw - wl - wr - 44) / 2)), cx = col * cw + (kw - (wl + wr + 44 + 2 * Rk)) / 2 + wl + 22 + Rk;
        const P = (i, val) => [cx + Math.cos(ang(i)) * Rk * kOf(val), cy + Math.sin(ang(i)) * Rk * kOf(val)];
        rings(P, kg);
        // ring values just left of the top spoke, inside the rings
        [0.5, 1].forEach((k) => c.text(cx - 4, cy - Rk * k + 1, C.fmt(dom[0] + k * (dom[1] - dom[0]), fm), { cls: "ch-tk c2-rv", anchor: "end", baseline: "hanging", parent: kg }));
        // spoke names in two aligned columns beside the rings (the top and bottom spokes join the right one), each at its
        // spoke's height and pushed apart to one line each, joined to its spoke end by a hairline
        const cap = Math.max(40, Math.max(wl, wr) + 2), top = row * chh + 20, bot = row * chh + chh - 4, sides = { l: [], r: [] };
        axes.forEach((a, i) => { const ca = Math.cos(ang(i)), sa = Math.sin(ang(i)); sides[ca < -0.2 ? "l" : "r"].push({ i, a, want: cy + sa * (Rk + 2), end: P(i, dom[1]) }); });
        Object.entries(sides).forEach(([sd, L2]) => { L2.sort((p, q) => p.want - q.want);
          L2.forEach((q, j) => { q.y = Math.max(q.want, j ? L2[j - 1].y + klh : top); });
          const over = L2.length ? L2[L2.length - 1].y - bot : 0; if (over > 0) L2.forEach((q) => { q.y -= over; }); for (let j = L2.length - 2; j >= 0; j--) L2[j].y = Math.min(L2[j].y, L2[j + 1].y - klh);
          const lx = sd === "r" ? cx + Rk + 18 : cx - Rk - 18;
          L2.forEach((q) => { el("path", { d: `M${f2(q.end[0])},${f2(q.end[1])}L${f2(lx + (sd === "r" ? -4 : 4))},${f2(q.y)}`, class: "c2-rkeylead" }, kg);
            const t = el("text", { x: f2(lx), y: f2(q.y), class: "ch-tk ch-tk-cat c2-rlab c2-rsmall", "text-anchor": sd === "r" ? "start" : "end", "dominant-baseline": "central" }, kg);
            t.textContent = C.fit(L(q.a), cap, kf); if (t.textContent !== L(q.a)) el("title", { text: L(q.a) }, t); }); });
        const kt = el("text", { x: f2(cx), y: f2(row * chh + 12), class: "ch-note", "text-anchor": "middle" }, kg); kt.textContent = C.t("Key: the spokes and the scale of every radar", "图例：每个雷达图的辐条和刻度");
        if (c.animate) c.fade(kg, { delay: 200, rise: 0 }); }
      c.legend([]);
    },
  };
  C.register("radar", typeRadar);

  /* ================================================================ heatmap for dense data (§6): one mosaic, the cells side by side with a 1 px
     paper seam and only the field's outer corners rounded (the number matrix's look); cell: "pillow" for small
     showcase grids: 2–4 px gaps, the house corner, a soft fall of light and a small shadow of the cell's own hue */
  // spec: rows: [labels], cols: [labels], value(r, c) → number, scale: "score" (0–1, rose ↔ green) | "one" (one hue, counts), format, numbers: "auto" | true | false, cell: "mosaic" | "pillow"
  //   key: true | { label, short } (a compact scale key above the grid instead of a legend block)
  //   sort: null (as given) | "desc" (rows and columns by their mean, highest first) | "name" (A to Z); a square grid (the
  //   same labels on both axes) keeps one order on both; ordered: { rows, cols } | true keeps an ordered axis as given
  const heatOrder = (spec) => { const R = spec.rows || [], Cc = spec.cols || [], how = spec.sort, vf = spec.value;
    if (how !== "desc" && how !== "name") return [R, Cc];
    const OD = spec.ordered === true ? { rows: true, cols: true } : spec.ordered || {}, lab = (k) => String(L(k));
    const mean = (vs) => { const n = vs.filter((v) => typeof v === "number" && isFinite(v)); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : -Infinity; };
    const by = (vals) => (how === "name" ? (a, b) => lab(a).localeCompare(lab(b), undefined, { numeric: true }) : (a, b) => vals(b) - vals(a));
    const sq = R.length === Cc.length && R.every((r) => Cc.some((k) => lab(k) === lab(r)));
    const sr = OD.rows ? R : R.slice().sort(by((r) => mean(Cc.map((k) => vf(r, k)))));
    const sc = sq && !OD.rows && !OD.cols ? sr.map((r) => Cc.find((k) => lab(k) === lab(r))) : OD.cols ? Cc : Cc.slice().sort(by((k) => mean(R.map((r) => vf(r, k)))));
    return [sr, sc]; };
  // a heatmap offers Order unless another order would mislead: under 3 rows and columns, both axes ordered, or a
  // triangle (the same labels on both axes with about half the cells empty: any other order scatters it)
  C.heatOrderable = (spec) => { const R = spec.rows || [], Cc = spec.cols || [], OD = spec.ordered === true ? { rows: true, cols: true } : spec.ordered || {}, lab = (k) => String(L(k));
    if (spec.sort === false || ((OD.rows || R.length < 3) && (OD.cols || Cc.length < 3))) return false;
    const shared = R.filter((r) => Cc.some((k) => lab(k) === lab(r))).length;
    if (shared < Math.min(R.length, Cc.length) - 1) return true;
    let nil = 0; R.forEach((r) => Cc.forEach((k) => { if (spec.value(r, k) == null) nil++; })); return nil < 0.3 * R.length * Cc.length; };
  const typeHeatmap = {
    defaults: { grid: "none", legend: false, minW: 260 },
    draw(c) {
      const spec = c.spec, [R, Cc] = heatOrder(spec), vf = spec.value, fm = spec.format || { dec: 2 }, chart = c.chart;
      if (!R.length || !Cc.length) { c.empty(); return; }
      const maxW = spec.maxCell ? spec.maxCell[0] : 120, maxH = spec.maxCell ? spec.maxCell[1] : 44, HF = "500 12px Inter", wide = Math.max(...Cc.map((k) => C.measure(L(k), HF)));
      // column heads share one look per grid, on one baseline: all level, else every head that needs it wrapped once
      // at a space, else all turned (narrow cells); the cell width is known before the frame (the row labels set the left)
      const rowW = Math.min(180, c.W * 0.38, Math.max(16, ...R.map((r) => C.measure(L(r), HF)))) + 22, cellW = Math.min(maxW, (c.W - rowW - 12) / Cc.length) - 6;
      const split = (s) => { if (C.measure(s, HF) <= cellW) return [s]; const ws = s.split(" "); let best = null;
        for (let i = 1; i < ws.length; i++) { const a = ws.slice(0, i).join(" "), b = ws.slice(i).join(" "), m = Math.max(C.measure(a, HF), C.measure(b, HF)); if (m <= cellW && (!best || m < best[2])) best = [a, b, m]; }
        return best && best.slice(0, 2); };
      const heads = Cc.map((k) => split(L(k))), headMode = heads.every((h) => h && h.length === 1) ? "level" : heads.every(Boolean) ? "wrap" : "turn", turnedAll = headMode === "turn";
      // a compact scale key above the grid (key: true or { label }), so no legend block is needed beside it
      const keyOn = !!spec.key, keyH = keyOn ? 30 : 0;
      let f = c.frame({ x: { type: "band", domain: Cc, padding: 0, outer: 0, hide: true }, y: { type: "band", domain: R, padding: 0, outer: 0 }, top: keyH + (turnedAll ? Math.min(90, Math.min(wide, 96) * 0.66 + 22) : headMode === "wrap" ? 40 : 26), right: turnedAll ? clamp(Math.min(wide, 96) * 0.79 - 14, 0, 64) : undefined, grid: "none", left: 10 });
      // cells stop at their natural size; the block's spare room stays to the right and below
      if (f.x.step > maxW || f.y.step > maxH) { const w = Math.min(c.w, maxW * Cc.length), h = Math.min(c.h, maxH * R.length); f = { x: C.scale.band({ domain: Cc, range: [0, w], padding: 0, outer: 0 }), y: C.scale.band({ domain: R, range: [0, h], padding: 0, outer: 0 }) };
        c.axes.querySelectorAll(".ch-tk-cat").forEach((t, i) => t.setAttribute("y", f2(f.y.mid(R[i])))); }
      const pillow = spec.cell === "pillow", sx = f.x, sy = f.y, gap = pillow ? clamp(Math.min(sx.step, sy.step) * 0.1, 2, 4) : 1, vals = R.flatMap((r) => Cc.map((k) => vf(r, k))).filter((v) => v != null), mx = Math.max(...vals), mn = Math.min(...vals);
      const fill = (v) => (v == null ? "var(--tile-na)" : spec.scale === "one" ? C.tileMix("var(--accent-fill)", Math.round(10 + Math.pow((v - mn) / (mx - mn || 1), 0.85) * 82)) : C.tileFill(v));
      const showNum = spec.numbers === true || (spec.numbers !== false && sx.step >= 34 && sy.step >= 22);
      // column labels, turned when they don't fit
      /* Cases: 5 × 5 cells carry their numbers; past ~40 × 22 px per cell numbers go to the tooltip; past 12 px per row
         or column only every k-th label is written (k = what fits), the rest name themselves on hover, and the lit row
         and column show where the pointer is. */
      const ky = Math.max(1, Math.ceil(13 / sy.step)), kx = Math.max(1, Math.ceil((turnedAll ? 24 : 14) / sx.step));
      if (ky > 1) c.axes.querySelectorAll(".ch-tk-cat").forEach((t, i) => { if (i % ky) t.remove(); });
      const colLab = [], rowTk = [...c.axes.querySelectorAll(".ch-tk-cat")], rowLab = (i) => (i % ky ? null : rowTk[i / ky]);
      Cc.forEach((k, ki) => { if (ki % kx) return; const x = sx.mid(k);
        if (!turnedAll) { const h = heads[ki], t = c.text(x, -10, h.length > 1 ? "" : h[0], { cls: "ch-tk ch-tk-cat", anchor: "middle", parent: c.axes });
          if (h.length > 1) h.forEach((line, j) => el("tspan", { x: f2(x), y: j ? -10 : -25, text: line }, t));
          colLab[ki] = t; return; }
        const t = c.text(x, -8, C.fit(L(k), 96, HF), { cls: "ch-tk ch-tk-cat", anchor: "start", parent: c.axes }); colLab[ki] = t; t.setAttribute("transform", `rotate(-38 ${f2(x)} -8)`); if (t.textContent !== L(k)) t.appendChild(el("title", { text: L(k) })); });
      if (keyOn) {
        const kg = el("g", { class: "c2-hkey", transform: `translate(0,${f2(-c.m.t + 10)})` }, c.labels), one = spec.scale === "one", stops = [0, 0.25, 0.5, 0.75, 1];
        const ends = one ? [C.fmt(mn, fm), C.fmt(mx, fm)] : ["0", "1"], lw = C.measure(ends[0], "500 11px Inter");
        el("text", { x: 0, y: 6, class: "c2-hkey-n", "dominant-baseline": "central", text: ends[0] }, kg);
        stops.forEach((s, j) => el("rect", { x: f2(lw + 5 + j * 15), y: 1, width: 13, height: 10, rx: 2.5, style: `fill:${one ? fill(mn + s * (mx - mn)) : C.tileFill(s)}` }, kg));
        const ex = lw + 5 + 75 + 4; el("text", { x: f2(ex), y: 6, class: "c2-hkey-n", "dominant-baseline": "central", text: ends[1] }, kg);
        // the words: the full label, its short form (key.short) where the block is narrow, or none
        const tx0 = ex + C.measure(ends[1], "500 11px Inter") + 12, room = c.w + c.m.r - tx0 - 4;
        const words = [spec.key.label, spec.key.short].filter(Boolean).map(L).find((s) => C.measure(s, "500 11.5px Inter") <= room);
        if (words) el("text", { x: f2(tx0), y: 6, class: "c2-hkey-t", "dominant-baseline": "central", text: words }, kg);
      }
      // roomy cells write their numbers in the number matrix's type (13 px)
      const g = el("g", { class: "c2-heat" + (pillow ? " pillow" : "") + (sx.step >= 44 && sy.step >= 28 ? " roomy" : "") }, c.marks), cr = C.cellR(sx.step - gap, sy.step - gap), fr = cr + 3;
      // the hover: SlimCells (templates/effects/effects.js) lifts one tile that glides between cells and dims the
      // other rows and columns; a click pins the card and locks it there. Without it, the lit row and column below
      const cellsKit = window.SlimCells, hl = cellsKit ? null : el("g", { class: "c2-heat-hl" }, c.under);
      // under ~1.5 px a gap at fractional positions shows on some columns and vanishes on others (stripes): dense tiles
      // sit on whole device pixels with a whole-pixel gap, drawn crisp, so every gap is the same
      const dp = window.devicePixelRatio || 1, dense = gap < 1.5, gd = Math.max(1, Math.round(gap * dp)) / dp, sn = (q) => Math.round(q * dp) / dp;
      const span = (p0, st) => (dense ? [sn(p0), sn(p0 + st) - sn(p0) - gd] : [p0 + gap / 2, st - gap]);
      // the mosaic rounds only its outer corners: the cells are square and the field is clipped to one rounded rectangle
      if (!pillow) { const [x0] = span(sx(Cc[0]), sx.step), [xl, wl] = span(sx(Cc[Cc.length - 1]), sx.step), [y0] = span(sy(R[0]), sy.step), [yl, hl2] = span(sy(R[R.length - 1]), sy.step), cid = c.uid("hc");
        el("rect", { x: f2(x0), y: f2(y0), width: f2(xl + wl - x0), height: f2(yl + hl2 - y0), rx: f2(fr) }, el("clipPath", { id: cid }, c.defs)); g.setAttribute("clip-path", `url(#${cid})`); }
      // the pillow's light: one gradient laid over every cell (lighter at the top, a breath of shade at the foot)
      let litId = null; if (pillow) { litId = c.uid("hp"); const lg = el("linearGradient", { id: litId, x1: 0, x2: 0, y1: 0, y2: 1 }, c.defs);
        [[0, "#fff", "var(--heat-lit, .3)"], [0.55, "#fff", "0"], [1, "#10243a", "var(--heat-foot, .05)"]].forEach(([o, col, a]) => el("stop", { offset: o, style: `stop-color:${col};stop-opacity:${a}` }, lg)); }
      R.forEach((r, ri) => Cc.forEach((k, ki) => { const v = vf(r, k), [x, w] = span(sx(k), sx.step), [y, h] = span(sy(r), sy.step);
        const cell = el("rect", { x: f2(x), y: f2(y), width: f2(w), height: f2(h), rx: pillow ? f2(cr) : 0, class: "c2-cell", "shape-rendering": dense ? "crispEdges" : null, style: `fill:${fill(v)};--cf:${fill(v)}` }, g);
        const lit = litId ? el("rect", { x: f2(x), y: f2(y), width: f2(w), height: f2(h), rx: f2(cr), class: "c2-cell-lit", style: `fill:url(#${litId})` }, g) : null;
        c.mark(cell, { hot: "glow", label: `${L(r)} · ${L(k)}: ${v == null ? "n/a" : C.fmt(v, fm)}`, tip: () => C.tipHTML(`${L(r)} · ${L(k)}`, [[fill(v), spec.valueLabel ? L(spec.valueLabel) : C.t("Value", "数值"), v == null ? "n/a" : C.fmt(v, fm), true]]), onClick: spec.onCell ? () => spec.onCell(r, k, v) : () => {} });
        cell.__rc = [ri, ki];
        if (hl) { cell.addEventListener("pointerenter", () => { if (c.chart.pinState) return; const gw = sx.range[1], gh = sy.range[1]; hl.innerHTML = `<rect class="c2-hl" x="${f2(sx(k))}" y="-6" width="${f2(sx.step)}" height="${f2(gh + 6)}" rx="8"/><rect class="c2-hl" x="-6" y="${f2(sy(r))}" width="${f2(gw + 6)}" height="${f2(sy.step)}" rx="8"/>`; });
          cell.addEventListener("pointerleave", () => (hl.innerHTML = "")); }
        if (showNum && v != null) { const t = c.text(x + w / 2, y + h / 2, C.fmt(v, fm), { cls: "c2-cellv", anchor: "middle", baseline: "central", parent: g }); t.style.pointerEvents = "none"; t.style.fill = C.inkOn(fill(v)); cell.__tv = t; }
        if (c.animate) [cell, lit].forEach((q) => { if (!q) return; q.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: Math.min(900, (ri + ki) * (R.length * Cc.length > 400 ? 6 : 22)), easing: C.SPRING, fill: "backwards" }); q.style.transformBox = "fill-box"; q.style.transformOrigin = "center"; });
      }));
      if (cellsKit) {
        const tf = (t) => { const s = getComputedStyle(t); return `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; };
        C.cellHover(c, { cells: ".c2-cell", cross: true, gridR: f2(pillow ? cr : fr) + "px", grid: () => g.getBoundingClientRect(),
          key: (n) => n.__rc && n.__rc.join(":"), text: (n) => (n.__tv ? n.__tv.textContent : ""), ink: (n) => (n.__tv ? n.__tv.style.fill : "var(--ink)"), font: (n) => (n.__tv ? tf(n.__tv) : ""),
          labels: (n) => (n.__rc ? [rowLab(n.__rc[0]), colLab[n.__rc[1]]].filter((t) => t && t.isConnected) : []) });
      }
      blockSel(c, g, { R, Cc, sx, sy, vf, fmt: (v) => C.fmt(v, fm) });
    },
  };
  C.register("heatmap", typeHeatmap);

  /* a block of cells by hand (with Gesture loaded): a drag from cell to cell outlines the block (the outline glides
     from cell to cell) and pins its summary: rows × columns, mean, lowest, highest; Shift + arrows from a focused cell
     grow the same block. The outline leaves with the card (Esc, a click away). A press that does not move still clicks. */
  function blockSel(c, g, o) {
    const chart = c.chart, G = window.Gesture; if (!G) return;
    const box = el("rect", { class: "c2-block", rx: 7 }, c.over); box.style.display = "none";
    const n = (a) => [Math.min(a[0], a[2]), Math.max(a[0], a[2]), Math.min(a[1], a[3]), Math.max(a[1], a[3])];
    const paint = (b) => { const [r0, r1, k0, k1] = n(b), x = o.sx(o.Cc[k0]), y = o.sy(o.R[r0]); box.style.display = "";
      [["x", x - 2], ["y", y - 2], ["width", (k1 - k0 + 1) * o.sx.step + 4], ["height", (r1 - r0 + 1) * o.sy.step + 4]].forEach(([k, v]) => box.setAttribute(k, f2(v))); };
    const pin = (b) => { const [r0, r1, k0, k1] = n(b), vs = [];
      for (let r = r0; r <= r1; r++) for (let k = k0; k <= k1; k++) { const v = o.vf(o.R[r], o.Cc[k]); if (v != null) vs.push(v); }
      const head = C.t(`${r1 - r0 + 1} × ${k1 - k0 + 1} cells`, `${r1 - r0 + 1} × ${k1 - k0 + 1} 个格子`), span = (a, z) => (a === z ? L(a) : `${L(a)} – ${L(z)}`);
      const rows = vs.length ? [[null, C.t("Mean", "平均"), o.fmt(mean(vs)), true], [null, C.t("Lowest", "最低"), o.fmt(Math.min(...vs))], [null, C.t("Highest", "最高"), o.fmt(Math.max(...vs))]] : [[null, C.t("Values", "数值"), "n/a"]];
      chart.pin({ cross: { release: () => (box.style.display = "none") }, key: "block" }, C.tipHTML(head, rows, `${span(o.R[r0], o.R[r1])} · ${span(o.Cc[k0], o.Cc[k1])}`), box); };
    chart._block = { c, paint, pin, o };
    if (!chart._blockDrag) chart._blockDrag = G.drag(chart.svg, {
      start(e) { const B = chart._block; if (!B || B.c !== chart.frame || !e.target.closest(".c2-cell")) return null; const r = chart.svg.getBoundingClientRect(), m = B.c.m, O = B.o;
        const at = (ev) => [clamp(Math.floor((ev.clientY - r.top - m.t - O.sy.range[0]) / O.sy.step), 0, O.R.length - 1), clamp(Math.floor((ev.clientX - r.left - m.l - O.sx.range[0]) / O.sx.step), 0, O.Cc.length - 1)];
        return { B, at, a: at(e) }; },
      move(q, dx, dy, e) { if (!q.on) { q.on = true; chart.unpin(); C.tip.hide(); chart.svg.classList.add("c2-blocking"); } q.b = [...q.a, ...q.at(e)]; q.B.paint(q.b); },
      end(q) { chart.svg.classList.remove("c2-blocking"); if (q.b) q.B.pin(q.b); },
    });
    let anchor = null, end = null;
    g.addEventListener("keydown", (e) => { const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], cell = document.activeElement;
      if (!e.shiftKey || !d || !cell || !cell.__rc) return; e.preventDefault(); e.stopPropagation();
      if (!anchor || !chart.pinState || chart.pinState.key !== "block") { anchor = cell.__rc.slice(); end = anchor.slice(); }
      end = [clamp(end[0] + d[0], 0, o.R.length - 1), clamp(end[1] + d[1], 0, o.Cc.length - 1)]; paint([...anchor, ...end]); pin([...anchor, ...end]); });
  }

  /* ================================================================ Pareto frontier (§11)
     Items no other item beats on both measures, joined by a smooth step in the accent fill: a floating dotted line
     (round dots, slow drift) that sits under every marker (each point carries a paper disc), with a soft wash on the
     dominated side. On first view the line draws itself from its bottom-left end to the top-right through a mask
     and frontier points pop in as the pen reaches them; then it only drifts. Hover a frontier point: what it beats
     and by how much. spec: x, y (axis specs + better: "max" | "min"), by, series, key, styles, line: "dotted" | "glow" */
  function frontierOf(rows, fx, fy, dx, dy) {
    const gx = (r) => (dx === "max" ? fx(r) : -fx(r)), gy = (r) => (dy === "max" ? fy(r) : -fy(r));
    const beats = (a, z) => gx(a) >= gx(z) && gy(a) >= gy(z) && (gx(a) > gx(z) || gy(a) > gy(z));
    const on = rows.filter((r) => !rows.some((o) => beats(o, r))).sort((a, z) => gy(a) - gy(z) || gx(z) - gx(a));
    return { on, set: new Set(on), beaten: new Map(rows.map((r) => [r, rows.filter((o) => beats(r, o))])), by: new Map(rows.map((r) => [r, on.filter((o) => beats(o, r))])) };
  }
  // a polyline with its corners rounded (a smooth step)
  const smoothStep = (V, r0 = 8) => V.map((p, i) => { if (!i) return `M${f2(p[0])},${f2(p[1])}`; if (i === V.length - 1) return `L${f2(p[0])},${f2(p[1])}`;
    const a = V[i - 1], b = V[i + 1], la = Math.hypot(p[0] - a[0], p[1] - a[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), r = Math.min(r0, la / 2, lb / 2); if (r < 0.5) return `L${f2(p[0])},${f2(p[1])}`;
    return `L${f2(p[0] + ((a[0] - p[0]) * r) / la)},${f2(p[1] + ((a[1] - p[1]) * r) / la)}Q${f2(p[0])},${f2(p[1])} ${f2(p[0] + ((b[0] - p[0]) * r) / lb)},${f2(p[1] + ((b[1] - p[1]) * r) / lb)}`; }).join("");
  const typePareto = {
    defaults: { grid: "y", maxAspect: 0.75, minW: 260 }, hand: "xy",
    draw(c) {
      wireStyles(c);
      const spec = c.spec, AX = spec.x || {}, AY = spec.y || {}, xf = acc(AX.field), yf = acc(AY.field), G = groups(c), key = keyOf(c), st = storeOf(c);
      const dx = AX.better || "min", dy = AY.better || "max", rows = G.flatMap((g) => g.rows).filter((d) => num(xf(d)) != null && num(yf(d)) != null);
      ["rings", "solid"].forEach((k) => c.svg.classList.toggle("c2-pts-" + k, (spec.pointStyle || st.pointStyle()) === k));
      if (!rows.length) { c.legend([]); c.empty(); return; }
      /* The shape decides the axis and the room: a cost-like x that spans over 12× with most points crowded at the low end
         gets a log axis (x.log: false keeps it linear), so the frontier's points and labels spread out; when the labels
         still need more height than the plot has (about 21 px each along the frontier, plus the frame's ~110 px), the
         chart grows to fit them. */
      const ex = C.extent(rows, xf), xs0 = rows.map((d) => +xf(d)).sort((a, b) => a - b), med = xs0[xs0.length >> 1];
      // decided once for the chart's life: an update (a filter, a budget slider) never flips the axis between log and linear
      const logX = AX.log ?? (c.chart._paretoLog ??= (!AX.domain && AX.type !== "log" && ex[0] > 0 && ex[1] / ex[0] > 12 && (med - ex[0]) / (ex[1] - ex[0]) < 0.3));
      const f = c.frame({ x: logX ? { ...AX, type: "log", domain: [ex[0] / 1.18, ex[1] * 1.18], nice: false } : valAxis(AX, ex, 0.07), y: valAxis(AY, C.extent(rows, yf), 0.07), top: 30, right: 20 });
      const sx = f.x, sy = f.y, F = { x: fmtOf(AX, sx), y: fmtOf(AY, sy) }, xN = L(AX.label) || "x", yN = L(AY.label) || "y";
      // a box dragged on empty plot area selects the configurations inside it (the scatter's rectangle selection)
      if (spec.brush !== false) rectSel(c, { sx, sy, rows, xf, yf, xName: xN, yName: yN, F });
      // spec.dim(row) → true: the point stays where it is (same axes, same place) but drawn faded, off the frontier and
      // unnamed: the way a filter or a budget shows what it leaves out
      const dimOf = spec.dim || (() => false), live = rows.filter((d) => !dimOf(d));
      const Fr = frontierOf(live, (d) => +xf(d), (d) => +yf(d), dx, dy), gOf = new Map(G.flatMap((g, gi) => g.rows.map((d) => [d, [g, gi]])));
      c.chart.frontier = Fr;
      const right = dx === "max", up = dy === "max";
      c.text(right ? c.w - 4 : 4, up ? 10 : c.h - 8, (right ? "" : up ? "↖ " : "↙ ") + C.t("better on both", "两方面都更好") + (right ? (up ? " ↗" : " ↘") : ""), { cls: "ch-note", anchor: right ? "end" : "start" });
      // the step through the frontier, and the wash over what it beats
      const pts = Fr.on.map((d) => [sx(+xf(d)), sy(+yf(d))]), V = [];
      pts.forEach((p, i) => { if (i) V.push([p[0], pts[i - 1][1]]); V.push(p); });
      const VV = V.filter((p, i) => !i || Math.hypot(p[0] - V[i - 1][0], p[1] - V[i - 1][1]) > 0.5);
      const xw = right ? 0 : c.w, yw = up ? c.h : 0;
      if (VV.length) { const wash = el("path", { d: `M${f2(VV[0][0])},${yw}L${smoothStep(VV).slice(1)}L${xw},${f2(VV[VV.length - 1][1])}L${xw},${yw}Z`, class: "c2-pwash" }, c.under); c.fade(wash, { delay: 500, dur: 600, rise: 0 }); }
      const Dp = VV.length > 1 && VV[0][0] > VV[VV.length - 1][0] ? VV.slice().reverse() : VV;
      let di = { at: () => 0 }, frontierPath;
      if (Dp.length > 1) {
        const d = smoothStep(Dp), ink = el("g", { class: "c2-pink" }, c.under);
        if (spec.line === "glow") { el("path", { d, class: "c2-pglow" }, ink); el("path", { d, class: "c2-psolid" }, ink); }
        // the floating dotted line: J, from the colour of the cheap end's model to the expensive end's (still at rest)
        else { const ends = Fr.on.slice().sort((p, q) => +xf(p) - +xf(q)), colAt = (d0) => st.get(gOf.get(d0)[0].key, gOf.get(d0)[1]).color, ln = el("path", { d, class: "c2-pline" }, ink);
          const a = colAt(dx === "min" ? ends[0] : ends[ends.length - 1]), b = colAt(dx === "min" ? ends[ends.length - 1] : ends[0]); c.dotLine(ln, Dp[0][0] <= Dp[Dp.length - 1][0] ? { color: a, to: b } : { color: b, to: a }); }
        frontierPath = ink.lastElementChild;
        di = revealAlong(c, ink, d, { dur: 1100, width: 18 });
      }
      const cum = [0]; for (let i = 1; i < Dp.length; i++) cum.push(cum[i - 1] + Math.hypot(Dp[i][0] - Dp[i - 1][0], Dp[i][1] - Dp[i - 1][1]));
      const tot = cum[cum.length - 1] || 1, share = (x, y) => { let best = 0, bd = Infinity; Dp.forEach((p, i) => { const dd = Math.hypot(p[0] - x, p[1] - y); if (dd < bd) { bd = dd; best = i; } }); return cum[best] / tot; };
      const diffTxt = (A, F1, v, better) => (C.lang() === "zh" ? `${L(A.label)}${better === "min" ? "低" : "高"} ${F1(Math.abs(v))}` : `${F1(Math.abs(v))} ${better === "min" ? "lower" : "higher"} ${(L(A.label) || "").toLowerCase()}`);
      // spec.extra(row): more lines for the card (a string, { en, zh }, or a list of either)
      const ext = (d) => { const v = spec.extra ? spec.extra(d) : null; return v == null || v === "" ? "" : [].concat(v).map((s) => tl(typeof s === "object" ? L(s) : String(s))).join(""); };
      /* which points carry a name: the frontier by default; spec.labels (ids) are named first, frontier or not;
         spec.labelPriority(row, { onFrontier }) → a number ranks the rest (higher first; 0 or less = tooltip only) */
      const keep = new Set((spec.labels || []).map(String)), prOf = spec.labelPriority;
      const tooMany = rows.length > (spec.logoMax || 60), logosUsed = G.some((g, gi) => st.get(g.key, gi).logo);
      // points: frontier ones larger and labelled, the rest quieter; every marker on a paper disc so the line passes under it
      const labelJobs = [];
      rows.forEach((d) => {
        const [g, gi] = gOf.get(d), on = Fr.set.has(d), dim = dimOf(d), x = sx(+xf(d)), y = sy(+yf(d));
        const p = marker(c, c.marks, { x, y, g: g.key, gi, st, size: on ? 6.4 : 5.2, disc: true, cls: on ? "c2-pon" : dim ? "c2-pdom c2-pdim" : "c2-pdom", noLogo: tooMany });
        c.mark(p, { s: g.key, k: key(d), pointId: key(d), label: String(key(d)), tip: () => {
          const head = C.tipHTML(String(key(d)), [[g.color, xN, F.x(+xf(d))], [g.color, yN, F.y(+yf(d))]], g.label);
          if (on) { const bt = Fr.beaten.get(d); if (!bt.length) return head + tl(C.t("On the frontier: it beats no item on both, and nothing beats it.", "在前沿上：它没有在两方面都胜过任何条目，也没有条目胜过它。")) + ext(d);
            const mxx = Math.max(...bt.map((q) => Math.abs(+xf(d) - +xf(q)))), myy = Math.max(...bt.map((q) => Math.abs(+yf(d) - +yf(q))));
            return head + `<div class="ch-tt" style="margin-top:6px">${C.t(`On the frontier · beats ${bt.length}`, `在前沿上 · 胜过 ${bt.length} 个`)}</div>` + tl(`${C.t("By up to", "最多领先")} ${diffTxt(AX, F.x, mxx, dx)} · ${diffTxt(AY, F.y, myy, dy)}`) + ext(d); }
          if (dim) return head + tl(spec.dimText ? L(spec.dimText) : C.t("Left out by the current filter", "被当前筛选排除")) + ext(d);
          const by = Fr.by.get(d); return head + tl(C.t(`Beaten on both by ${by.slice(0, 3).map((q) => key(q)).join(", ")}${by.length > 3 ? ` and ${by.length - 3} more` : ""}`, `在两方面都被 ${by.slice(0, 3).map((q) => key(q)).join("、")}${by.length > 3 ? ` 等 ${by.length} 个` : ""}胜过`)) + ext(d); },
          onClick: spec.onItem ? () => spec.onItem(d, { onFrontier: on, beats: Fr.beaten.get(d), beatenBy: Fr.by.get(d) }) : undefined });
        const named = !dim && keep.has(String(key(d))), pr = dim ? 0 : prOf ? +prOf(d, { onFrontier: on }) || 0 : null;
        if (on || named || pr > 0) labelJobs.push({ d, g, x, y, on, named, pr, t: L(spec.labelOf ? spec.labelOf(d) : String(key(d))), at: share(x, y) });
        if (on) c.pop(p.firstChild, { delay: di.at(share(x, y)) });
        else c.fade(p.firstChild, { delay: 40 + (hashN(key(d)) % 9) * 24, rise: 0 });
        // hovering a frontier point lights what it beats
        if (on) { p.addEventListener("pointerenter", () => { if (c.chart.pinState) return; const bt = new Set(Fr.beaten.get(d)); c.svg.classList.add("c2-pfocus"); c.marks.querySelectorAll(".c2-pt").forEach((n, i2) => n.classList.toggle("beat", bt.has(rowsByNode.get(n)))); p.classList.add("me"); });
          p.addEventListener("pointerleave", () => { if (c.chart.pinState) return; c.svg.classList.remove("c2-pfocus"); c.marks.querySelectorAll(".c2-pt.beat,.c2-pt.me").forEach((n) => n.classList.remove("beat", "me")); }); }
        rowsByNode.set(p, d);
      });
      /* Labels go into the empty side beyond the frontier (nothing can sit there: a point there would beat the
         frontier), diagonally out from their point first, through the free-space placer (c.place): off every point, the
         line and each other, a thin leader when moved, never across a line, a mark or another leader. Density threshold:
         the two ends first, then every other point on a crowded frontier (under ~34 px apart along the curve), at most
         one label per ~9,000 px² and 12% of the plot; the rest are named in their tooltips and a notice says how many. */
      const ox = right ? 1 : -1, oy = up ? -1 : 1, Vd = oy < 0 ? "n" : "s", Hd = ox > 0 ? "e" : "w";
      const cand = labelJobs.filter((j) => j.named || (prOf ? j.pr > 0 : j.on)), onJ = cand.filter((j) => j.on).sort((a, b) => a.at - b.at);
      const crowded = onJ.length > 1 && tot / onJ.length < 34;
      const jobs = cand.map((j) => { const i = onJ.indexOf(j);
        return { x: j.x, y: j.y, r: 9, text: j.t, ink: c.ink(j.g.key), s: j.g.key, at: j.on ? j.at : 1, dirs: j.on ? [Vd + Hd, Vd, Hd] : undefined,
          value: `${F.x(+xf(j.d))} · ${F.y(+yf(j.d))}`, key: String(key(j.d)),
          prio: (j.named ? 1000 : 0) + (prOf ? j.pr : i === 0 || i === onJ.length - 1 ? 3 : crowded && i % 2 ? 0 : 1) }; });
      const { placed, dropped } = c.place(jobs, { cls: "c2-plab", font: "600 11px Inter", paths: frontierPath ? [frontierPath] : [],
        memo: false, notice: false, reach: 110, max: keep.size ? Math.max(3, keep.size, Math.floor((c.w * c.h) / 9000)) : undefined });
      placed.forEach((p) => { c.fade(p.node, { delay: di.at(p.at) + 160, rise: 0 });
        if (p.lead) { p.lead.setAttribute("class", "c2-plead"); c.fade(p.lead, { delay: di.at(p.at) + 160, rise: 0 }); } });
      // an axis switch glides the points (keyed); the frontier, its wash and the names follow once they have landed
      if (c.reason === "update" && !C.reduced()) [frontierPath && frontierPath.parentNode, c.under.querySelector(".c2-pwash"), c.labels].forEach((n) => n && n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 420, easing: C.EASE, fill: "backwards" }));
      if (dropped.length) {
        const chart = c.chart, open = chart._frontierKeyOpen;
        const slot = document.createElement("details"); slot.className = "ch-frontier-key"; slot.open = !!open;
        slot.innerHTML = `<summary>${C.t(`${dropped.length} more labels · ${xN} / ${yN}`, `另 ${dropped.length} 个标签 · ${xN} / ${yN}`)}</summary><ul>${dropped.map((j) => `<li><button type="button" class="pill" data-pt="${esc(j.key)}">${esc(j.text)} <span class="tnum">${esc(j.value)}</span></button></li>`).join("")}</ul>`;
        slot.ontoggle = () => { if (slot.isConnected) chart._frontierKeyOpen = slot.open; };
        slot.onclick = (e) => { const btn = e.target.closest("button[data-pt]"); if (btn) chart.pin(btn.dataset.pt); };
        chart.topEl.querySelector(".ch-frontier-key")?.remove();
        chart.topEl.append(slot);
      } else c.chart.topEl.querySelector(".ch-frontier-key")?.remove();
      if (tooMany && logosUsed) c.text(c.w, -14, C.t(`${rows.length} points: logos are drawn as shapes`, `${rows.length} 个点：logo 改画成形状`), { cls: "ch-note", anchor: "end" });
      styleLegend(c, G, st, { noLogo: tooMany, counts: (g) => C.t(`${Fr.on.filter((d) => gOf.get(d)[0] === g).length} on it`, `${Fr.on.filter((d) => gOf.get(d)[0] === g).length} 个在前沿`) });
      if (dropped.length) c.chart.topEl.classList.remove("empty");
    },
    csv: (chart) => { const sp = chart.spec, xf = acc(sp.x.field), yf = acc(sp.y.field), key = acc(sp.key, (d) => d.id), Fr = chart.frontier;
      return [["id", "group", "x", "y", "on_frontier", "beats"], ...(chart.data || []).map((d) => [key(d), sp.by ? acc(sp.by)(d) : "", xf(d), yf(d), Fr ? Fr.set.has(d) : "", Fr ? (Fr.beaten.get(d) || []).length : ""])]; },
  };
  C.register("pareto", typePareto);
  // one mask reveals a whole group along a path (a dotted line can't be dash-drawn open); at(share) is the moment
  // the pen reaches that share of the path, from the inverse of the easing, so markers pop in on time
  const EZ = [0.22, 0.8, 0.24, 1], bz = (a, b) => (s) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
  const timeAt = (f) => { const bx = bz(EZ[0], EZ[2]), by = bz(EZ[1], EZ[3]); let lo = 0, hi = 1; for (let i = 0; i < 26; i++) { const s = (lo + hi) / 2; if (by(s) < f) lo = s; else hi = s; } return bx((lo + hi) / 2); };
  function revealAlong(c, node, d, o = {}) {
    const dur = o.dur ?? 1100, delay = o.delay ?? 0;
    if (!c.animate) return { at: () => 0 };
    const id = c.uid("rv"), m = el("mask", { id, maskUnits: "userSpaceOnUse", x: -c.m.l, y: -c.m.t, width: c.W, height: c.H }, c.defs);
    const p = el("path", { d, fill: "none", stroke: "#fff", "stroke-width": o.width || 16, "stroke-linecap": "round", "stroke-linejoin": "round" }, m);
    node.setAttribute("mask", `url(#${id})`);
    const len = p.getTotalLength() || 1;
    p.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: dur, delay, easing: `cubic-bezier(${EZ})`, fill: "backwards" })
      .finished.then(() => { node.removeAttribute("mask"); m.remove(); }, () => {});
    return { at: (s) => delay + dur * timeAt(clamp(s, 0, 1)) };
  }
  const rowsByNode = new WeakMap();
  const hashN = (s) => D.hash(s);

  /* ================================================================ hierarchy: treemap and icicle */
  const total = (n) => (n.children && n.children.length ? (n.value = sum(n.children.map(total))) : n.value || 0);
  // aspect > 1 asks for tiles that wide for each unit of height (long labels get flatter, longer tiles)
  function squarify(nodes, x, y, w, h, aspect = 1) {
    if (aspect !== 1) return squarify(nodes, x, 0, w, h * aspect).map((t) => ({ ...t, y: y + t.y / aspect, h: t.h / aspect }));
    const items = nodes.filter((n) => n.value > 0).sort((a, b) => b.value - a.value), tot = sum(items.map((n) => n.value)), out = [];
    if (!tot || w <= 0 || h <= 0) return out;
    const scale = (w * h) / tot; let rest = items.map((n) => ({ n, a: n.value * scale })), X = x, Y = y, W = w, H = h;
    const worst = (row, side) => { const s = sum(row.map((r) => r.a)), mx = Math.max(...row.map((r) => r.a)), mn = Math.min(...row.map((r) => r.a)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
    while (rest.length) {
      const side = Math.min(W, H); let row = [rest[0]], i = 1;
      while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) { row.push(rest[i]); i++; }
      rest = rest.slice(i); const s = sum(row.map((r) => r.a));
      if (W >= H) { const cw = s / H; let cy = Y; row.forEach((r) => { const ch = r.a / cw; out.push({ node: r.n, x: X, y: cy, w: cw, h: ch }); cy += ch; }); X += cw; W -= cw; }
      else { const rh = s / W; let cx = X; row.forEach((r) => { const cw = r.a / rh; out.push({ node: r.n, x: cx, y: Y, w: cw, h: rh }); cx += cw; }); Y += rh; H -= rh; }
    }
    return out;
  }
  // corner radius follows the tile's size (§12)
  const rr = (w, h) => clamp(Math.min(w, h) * 0.12, 2, 10);
  // warm hues mixed into navy paper turn brown (§4): on dark pages tiles stay near-solid
  const dark = () => document.documentElement.dataset.theme === "dark";
  // treemap: spec: data = a tree { name, children: [{ name, value | children }] }, format. Top-level groups take series colours;
  // click a group to zoom into it, Back (or Esc) to come out
  // a flat list [{ id, parent, value, label }] (the shared hierarchy shape) becomes a tree
  function treeFrom(data) {
    if (!Array.isArray(data)) return data;
    const by = new Map(data.map((d) => [d.id, { name: d.label ?? d.name ?? String(d.id), value: d.value, children: [] }]));
    const roots = []; data.forEach((d) => { const n = by.get(d.id), p = d.parent != null ? by.get(d.parent) : null; if (p) p.children.push(n); else roots.push(n); });
    by.forEach((n) => { if (!n.children.length) delete n.children; });
    return roots.length === 1 ? roots[0] : { name: "All", children: roots };
  }
  /* Cases: two levels on screen at a time (groups with their tiles). A deeper tree drills down: click a group and its
     children become the groups, with a crumb ("All › Grading › …") and Back. Tiles smaller than ~16 × 14 px fold into
     one "+ n smaller" tile per group, listed in its tooltip, so a long tail never turns into slivers. */
  // the largest size in [lo, hi] at which text wraps into at most 3 lines of width w within height h (words, or characters
  // for CJK); null when it cannot fit even at lo (the tile then shows no text and its tooltip carries the name)
  const NO_START = /[的地得了着吗呢吧和与或及，。、；：？！）］｝》」』”’·…%]/, BREAK_AFTER = /[的了，。、；：？！）］｝》」』]/;
  function wrapFit(text, w, h, hi, lo) {
    const cjk = /[\u3000-\u9fff]/.test(text), toks = cjk ? [...text] : text.split(/\s+/), sep = cjk ? "" : " ";
    // a Chinese label that holds a particle or a comma breaks after one, so a word is not cut in half: the strict
    // pass waits for such a point and a smaller size is tried until the line fits
    const soft = cjk && BREAK_AFTER.test(text.slice(0, -1));
    // first pass: no line of one or two characters left alone ("Instructions / a"); a smaller size is tried first
    for (const strict of [true, false]) for (let fs = Math.floor(hi); fs >= lo; fs -= 1) {
      const font = `650 ${fs}px Inter`, lines = []; let cur = "";
      for (const t of toks) { const nx = cur ? cur + sep + t : t;
        if (C.measure(nx, font) <= w || !cur) { cur = nx; continue; }
        // strict: wait for the end of a word; the line then overflows and a smaller size is tried
        if (strict && soft && !BREAK_AFTER.test(cur[cur.length - 1])) { cur = nx; continue; }
        // a line never starts with a particle or closing punctuation: the character before it comes down too
        if (cjk && NO_START.test(t) && cur.length > 1) { lines.push(cur.slice(0, -1)); cur = cur.slice(-1) + t; continue; }
        lines.push(cur); cur = t; }
      if (cur) lines.push(cur);
      // a line left with one Chinese character, or one or two Latin ones, is not a layout to keep
      if (strict && lines.length > 1 && lines.some((l) => l.length <= (cjk ? 1 : 2))) continue;
      if (lines.length <= 3 && lines.every((l) => C.measure(l, font) <= w) && lines.length * fs * 1.18 <= h) return { fs, lines };
    }
    return null;
  }
  const typeTreemap = {
    defaults: { grid: "none", legend: false, minW: 360 },
    draw(c) {
      const spec = c.spec, root = treeFrom(c.data), chart = c.chart;
      if (!root || !root.children) { c.empty(); return; }
      total(root); c.setMargins({ t: 28, b: 4, l: 2, r: 2 });
      // the zoom path: names from the root down; a stale path falls back to the root
      const path = []; let at = root; for (const nm of chart.state.c2zoom || []) { const k = (at.children || []).find((n) => n.name === nm); if (!k || !k.children) break; path.push(k); at = k; }
      // colour (the colour plan, templates/encode/): each group is a labelled frame, so the groups share one hue and a
      // tile's step says its share; spec.colorBy: "group" gives each top-level group its own series hue
      const E = window.Encode, one = spec.colorBy !== "group" && E ? E.plan([{ key: "group", label: { en: "group", zh: "组" }, of: (n) => n.name }], root.children, { named: true }) : null;
      const fm = spec.format || {}, top = (n) => (path.length ? root.children.indexOf(path[0]) : root.children.indexOf(n)), colOf = (n) => (one ? one.of(n).color : c.color(Math.max(0, top(n))));
      const go = (names) => { chart.state.c2zoom = names; chart.draw("update"); };
      // crumb: "All issues 584 › Grading 263 · Back"
      const crumb = el("g", { class: "c2-crumb" }, c.labels);
      const ct = c.text(0, -12, [root, ...path].map((n) => `${L(n.name)} ${C.fmt(n.value, fm)}`).join("  ›  "), { cls: "ch-at", parent: crumb });
      if (path.length) { const b2 = c.text(C.measure(ct.textContent, "600 11.5px Inter") + 14, -12, C.t("· Back", "· 返回"), { cls: "ch-at c2-back", parent: crumb }); b2.style.cursor = "pointer"; b2.addEventListener("click", () => go(path.slice(0, -1).map((n) => n.name))); }
      /* Variants: labels "corner" (name and count top-left, the default) or "center" (large centred text, chosen
         automatically with labels: "auto" when no tile holds over ~35% of its group and names are short); style "flat"
         (tinted group blocks) or "jigsaw" (no group block, more whitespace; tiles protrude with a soft shadow or sit inset
         by 4 or 8 px, so the field reads like a loose puzzle). */
      const jig = spec.style === "jigsaw", base = at.children, groupsL = squarify(base, 0, 0, c.w, c.h), gap = jig ? 6 : 3, minA = 16 * 14;
      const allTiles = base.flatMap((gN) => (gN.children || [gN]).map((k) => ({ k, share: total(k) / (gN.value || 1) })));
      const center = (spec.labels || "center") === "center" || (spec.labels === "auto" && Math.max(...allTiles.map((x) => x.share)) < 0.35 && Math.max(...allTiles.map((x) => L(x.k.name).length)) <= 40);
      // the base size for centred labels: what a typical tile allows (the median of every tile's fit), so sizes balance
      const fitOne = (k, w, h) => clamp(Math.min((w - 24) / (C.measure(L(k.name), "650 10px Inter") / 10), h * 0.24), 11, 20);
      const baseFs = center ? (() => { const v = groupsL.flatMap((G0) => squarify((G0.node.children || [G0.node]).map((k) => ({ ...k, value: total(k) })), 0, 0, G0.w, G0.h - 18).map((t) => fitOne(t.node, t.w, t.h))).sort((a, b) => a - b); return v.length ? clamp(v[v.length >> 1], 12, 17) : 14; })() : 14;
      groupsL.forEach((G0, gi) => {
        const col = colOf(G0.node), kids = (G0.node.children || [G0.node]).map((k) => ({ ...k, value: total(k) }));
        // the group's name and count; the count gives way first, then the name takes a second line (the header grows),
        // and it is cut only when two lines cannot hold it
        const gl = `${L(G0.node.name)} · ${C.fmt(G0.node.value, fm)}`, glFont = "600 11.5px Inter", glRoom = G0.w - 14;
        const glLines = C.measure(gl, glFont) <= glRoom ? [gl] : C.measure(L(G0.node.name), glFont) <= glRoom ? [L(G0.node.name)] : G0.h > 90 ? C.wrapLines(L(G0.node.name), glRoom, glFont, 2) : [C.fit(L(G0.node.name), glRoom, glFont)];
        const hdr = glLines.length > 1 ? 31 : 18;
        // fold the tiles that would be too small to see
        const area = Math.max(1, (G0.w - gap) * (G0.h - hdr)), small = kids.filter((k) => (k.value / G0.node.value) * area < minA), keep = kids.filter((k) => !small.includes(k));
        const items = small.length > 1 ? keep.concat([{ name: C.t(`+ ${small.length} smaller`, `另 ${small.length} 个较小的`), value: small.reduce((a, k) => a + k.value, 0), _other: small }]) : kids;
        // centred labels with long names: flatter, wider tiles instead of an ellipsis. Each tile shape (square up to
        // 3.2 : 1) is laid out and measured; the group takes the one where the most names fit in the balanced range
        // (ties: the squarer one), so the same size always gives the same picture
        const hiFs = clamp(baseFs * 1.3, 12, 20), loFs = Math.max(11, baseFs * 0.8);
        const layAt = (a) => squarify(items, G0.x + gap / 2, G0.y + hdr, G0.w - gap, G0.h - hdr - gap / 2, a);
        const named = (ts) => ts.filter((t) => t.w - gap > 40 && t.h - gap > 30 && wrapFit(L(t.node.name), t.w - gap - 24, t.h - gap - 14, hiFs, loFs)).length;
        const inner = center ? [1, 1.5, 2.2, 3.2].map((a) => { const ts = layAt(a); return { ts, n: named(ts) }; }).reduce((b, x) => (x.n > b.n ? x : b)).ts : layAt(1);
        const canZoom = (G0.node.children || []).some((k) => k.children) || !path.length;
        const gg = el("g", { class: "c2-tg", "data-s": G0.node.name, style: `--c:${col}` }, c.marks);
        const bg = el("rect", { x: f2(G0.x + 1), y: f2(G0.y + 1), width: f2(Math.max(0, G0.w - 2)), height: f2(Math.max(0, G0.h - 2)), rx: rr(G0.w, G0.h) + 2, class: "c2-tgbg" + (jig ? " jig" : "") }, gg);
        if (G0.w > 60) { const t = c.text(G0.x + 8, G0.y + 13, glLines.length > 1 ? "" : glLines[0], { cls: "c2-tgl", parent: gg });
          if (glLines.length > 1) { glLines.forEach((p, j) => el("tspan", { x: f2(G0.x + 8), dy: j ? 13 : 0, text: p }, t)); el("title", { text: gl }, t); } }
        const zoom = canZoom && G0.node.children ? () => go(path.map((n) => n.name).concat(G0.node.name)) : null;
        if (zoom) { bg.style.cursor = "zoom-in"; bg.addEventListener("click", zoom); }
        const maxShare = Math.max(1e-9, ...inner.filter((t) => !t.node._other).map((t) => t.node.value / G0.node.value));
        inner.forEach((t, ti) => {
          const other = t.node._other, share = t.node.value / G0.node.value;
          const inset = jig ? [0, 4, 8][D.hash(t.node.name) % 3] : 0, ins = Math.min(inset, Math.max(0, (Math.min(t.w, t.h) - gap) * 0.13));
          const tx0 = t.x + gap / 2 + ins, ty0 = t.y + gap / 2 + ins, tw = Math.max(0, t.w - gap - 2 * ins), th0 = Math.max(0, t.h - gap - 2 * ins);
          const tile = el("rect", { x: f2(tx0), y: f2(ty0), width: f2(tw), height: f2(th0), rx: rr(tw, th0), "data-lift": jig && !ins ? "1" : null, class: "c2-tile" + (other ? " other" : ""), style: `fill:color-mix(in oklab, ${col} ${Math.round(other ? (dark() ? DSTEP[0] : 26) : dark() ? DSTEP[dStep(share / maxShare)] : 46 + share * 46)}%, var(--paper))${dark() ? `;stroke:color-mix(in oklab, ${col} 70%, var(--paper));stroke-width:1` : ""}`, "data-glide": `${G0.node.name}/${t.node.name}`, "data-glide-mode": "move" }, gg);
          const rowsT = other ? other.slice(0, 8).map((k) => [col, L(k.name), C.fmt(k.value, fm)]).concat(other.length > 8 ? [[null, C.t(`and ${other.length - 8} more`, `另 ${other.length - 8} 个`), ""]] : [])
            : [[col, C.t("Count", "数量"), C.fmt(t.node.value, fm), true], [null, C.t(`Share of ${L(G0.node.name)}`, `占 ${L(G0.node.name)}`), `${Math.round(share * 100)}%`], [null, C.t("Share of all", "占全部"), `${((t.node.value / root.value) * 100).toFixed(t.node.value / root.value < 0.1 ? 1 : 0)}%`]];
          c.mark(tile, { s: G0.node.name, hot: "glow", label: `${L(t.node.name)} ${t.node.value}`, tip: () => C.tipHTML(L(t.node.name), rowsT) + (zoom ? tl(C.t("Click to open this group", "点击展开这一组")) : ""), onClick: zoom || undefined, pin: !zoom });
          if (center && tw > 40 && th0 > 30) {
            // large centred text in a balanced range: every tile's size stays within 0.8–1.3 × the chart's base size
            // (no tile shouts), with 12 px of air on each side; a long name wraps to up to three lines rather than an ellipsis
            // a name that cannot fit the balanced range may go a step smaller with less air before it is left to the card
            // the count stays with its name when a smaller size in the balanced range leaves room for it
            const nm = L(t.node.name), cy0 = ty0 + th0 / 2, roomN = (l) => l && th0 - 14 > l.fs * 1.18 * l.lines.length + l.fs * 0.9;
            const layN = wrapFit(nm, tw - 24, th0 - 14 - hiFs * 0.9, hiFs, loFs), lay = roomN(layN) ? layN : wrapFit(nm, tw - 24, th0 - 14, hiFs, loFs) || wrapFit(nm, tw - 14, th0 - 8, loFs, 10.5);
            if (lay) { const { fs, lines } = lay, lh = fs * 1.18, withN = roomN(lay), top = cy0 - ((lines.length - 1) * lh) / 2 - (withN ? fs * 0.42 : 0);
              // no room for the count under the name: it ends the last line instead ("too short · 22") when that fits
              const nTxt = C.fmt(t.node.value, fm), nFs = Math.max(11, fs * 0.66), inl = !withN && C.measure(lines[lines.length - 1], `650 ${f2(fs)}px Inter`) + C.measure(` · ${nTxt}`, `500 ${f2(nFs)}px Inter`) + 4 <= tw - 10;
              lines.forEach((ln, li) => { const tx = c.text(tx0 + tw / 2, top + li * lh, ln, { cls: "c2-tl big c2-ondim", anchor: "middle", baseline: "central", parent: gg, style: `font-size:${f2(fs)}px` }); tx.style.pointerEvents = "none";
                if (inl && li === lines.length - 1) el("tspan", { class: "c2-tv c2-ondim", dx: 4, text: `· ${nTxt}`, style: `font-size:${f2(nFs)}px;font-weight:500` }, tx); });
              if (withN) { const nv = c.text(tx0 + tw / 2, top + (lines.length - 1) * lh + fs * 1.12, C.fmt(t.node.value, fm), { cls: "c2-tv c2-ondim", anchor: "middle", baseline: "central", parent: gg, style: `font-size:${f2(Math.max(11, fs * 0.66))}px` }); nv.style.pointerEvents = "none"; } } }
          else if (tw > 54 && th0 > 30) {
            // the name wraps inside its tile (up to three lines, 11.5 → 10.5 px) and the count line gives way first;
            // only a tile too small for that cuts the name (full name in the card)
            const nm = L(t.node.name), lay = wrapFit(nm, tw - 14, th0 - 12, 11.5, 10.5), ls = lay ? lay.lines : [C.fit(nm, tw - 14, "600 11.5px Inter")], fs = lay ? lay.fs : 11.5, lh = fs * 1.22;
            const tx = c.text(tx0 + 8, ty0 + 16, ls.length > 1 ? "" : ls[0], { cls: "c2-tl c2-ondim", parent: gg, style: fs !== 11.5 ? `font-size:${f2(fs)}px` : null }); tx.style.pointerEvents = "none";
            if (ls.length > 1) ls.forEach((p, j) => el("tspan", { x: f2(tx0 + 8), dy: j ? f2(lh) : 0, text: p }, tx));
            if (th0 > 30 + (ls.length - 1) * lh + 14) { const nv = c.text(tx0 + 8, ty0 + 31 + (ls.length - 1) * lh, C.fmt(t.node.value, fm), { cls: "c2-tv c2-ondim", parent: gg }); nv.style.pointerEvents = "none"; } }
          if (c.animate) { tile.style.transformBox = "fill-box"; tile.style.transformOrigin = "center"; tile.animate([{ transform: "scale(.7)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 560, delay: Math.min(900, gi * 70 + ti * 30), easing: C.SPRING, fill: "backwards" }); }
        });
      });
      if (!chart._c2esc) { chart._c2esc = true; addEventListener("keydown", (e) => { const z = chart.state.c2zoom; if (e.key === "Escape" && z && z.length && chart.el.isConnected && !document.querySelector(".pop, .ch-menu, .c2-pop")) { chart.state.c2zoom = z.slice(0, -1); chart.draw("update"); } }); }
    },
    csv: (chart) => { const out = []; const walk = (n, path) => { const p = path.concat(n.name); if (n.children) n.children.forEach((k) => walk(k, p)); else out.push([p.join(" › "), n.value]); }; const r = treeFrom(chart.data); if (r) walk(r, []); return [["path", "value"], ...out]; },
  };
  C.register("treemap", typeTreemap);

  // icicle: levels left to right, each node as tall as its share; labels fit inside rectangles (unlike a sunburst's
  // wedges). Click a node to make it the whole height; click the root column (or Esc) to go back up.
  // dark one-hue tiles: four steps from near the dark paper toward the hue (a heavy bright field otherwise), by share
  // relative to the largest sibling; light ink on every step (labels take .c2-ondim)
  const DSTEP = [10, 21, 32, 44], dStep = (r) => (r >= 0.75 ? 3 : r >= 0.45 ? 2 : r >= 0.2 ? 1 : 0);
  const typeIcicle = {
    defaults: { grid: "none", legend: false, minW: 380 },
    draw(c) {
      const spec = c.spec, root = treeFrom(c.data), chart = c.chart;
      if (!root) { c.empty(); return; }
      total(root); c.setMargins({ t: 8, b: 4, l: 2, r: 2 });
      const nodes = []; const walk = (n, a0, a1, depth, top) => { nodes.push({ n, a0, a1, depth, top }); let a = a0; (n.children || []).forEach((k, i) => { const s = n.value ? ((a1 - a0) * k.value) / n.value : 0; walk(k, a, a + s, depth + 1, depth === 0 ? i : top); a += s; }); };
      walk(root, 0, 1, 0, -1);
      const depthN = Math.max(...nodes.map((x) => x.depth)) + 1, zoomPath = chart.state.c2ice || null, z = zoomPath ? nodes.find((x) => pathOf(x.n, root) === zoomPath) : null;
      const z0 = z ? z.a0 : 0, z1 = z ? z.a1 : 1, zd = z ? z.depth : 0, cols = depthN - zd, cw = c.w / cols, fm = spec.format || {};
      const Y = (a) => ((a - z0) / (z1 - z0)) * c.h;
      const E = window.Encode, one = spec.colorBy !== "branch" && E ? E.plan([{ key: "branch", label: { en: "branch", zh: "分支" }, of: (n) => n.name }], root.children || [], { named: true }) : null;
      nodes.forEach((x) => {
        if (x.depth < zd || x.a1 <= z0 + 1e-9 || x.a0 >= z1 - 1e-9) return;
        const y0 = clamp(Y(x.a0), 0, c.h), y1 = clamp(Y(x.a1), 0, c.h), h = y1 - y0, X0 = (x.depth - zd) * cw; if (h < 0.6) return;
        // colour (the colour plan): every node is named in its column, so one hue, a step deeper for a larger share of
        // all; spec.colorBy: "branch" gives each top branch its own series hue, lighter level by level
        const share = x.n.value / root.value, byBranch = !one;
        const col = x.depth === 0 ? (one && dark() && root.children && root.children.length ? `color-mix(in oklab, ${one.of(root.children[0]).color} ${DSTEP[3]}%, var(--paper))` : "var(--ch-base)") : byBranch ? c.color(x.top) : one.of(root.children[x.top]).color;
        const mix = byBranch ? (dark() ? 96 - x.depth * 5 : 88 - x.depth * 14) : dark() ? DSTEP[share >= 0.25 ? 3 : share >= 0.1 ? 2 : share >= 0.03 ? 1 : 0] : clamp(34 + share * 110, 34, 84);
        const edge = dark() && !byBranch && x.depth ? `;stroke:color-mix(in oklab, ${col} 70%, var(--paper));stroke-width:1` : "";
        const r = el("rect", { x: f2(X0 + 1.5), y: f2(y0 + 1.5), width: f2(cw - 3), height: f2(Math.max(0.5, h - 3)), rx: rr(cw, h), class: "c2-ice", style: `fill:${x.depth === 0 ? col : `color-mix(in oklab, ${col} ${Math.round(mix)}%, var(--paper))`}${edge}`, "data-glide": pathOf(x.n, root), "data-s": x.top >= 0 ? root.children[x.top].name : null }, c.marks);
        c.mark(r, { s: x.top >= 0 ? root.children[x.top].name : undefined, hot: "glow", label: `${L(x.n.name)} ${x.n.value}`, tip: () => C.tipHTML(pathOf(x.n, root).split("/").map(L).join(" › "), [[x.depth ? col : null, C.t("Count", "数量"), C.fmt(x.n.value, fm), true], [null, C.t("Share of all", "占全部"), `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`]]) + tl(x === z ? C.t("Click to go back up", "点击回到上一层") : x.n.children ? C.t("Click to open this branch", "点击展开这一支") : ""),
          onClick: x.n.children || x === z ? () => { chart.state.c2ice = x === z ? (x.depth ? pathOf(nodes.find((p) => p.n.children && p.n.children.includes(x.n)).n, root) : null) : x.n.children ? pathOf(x.n, root) : chart.state.c2ice; if (chart.state.c2ice === pathOf(root, root)) chart.state.c2ice = null; chart.draw("update"); } : undefined, pin: !x.n.children && x !== z });
        // labels stay inside their rectangle with room around them: the name alone (centred) from 19 px of inner height,
        // name and count from 42 px; both are cut to the column's width
        const ih = h - 3;
        if (ih >= 19 && cw > 50) { const two = ih >= 42, t = c.text(X0 + 10, two ? y0 + 1.5 + 14 : y0 + h / 2, C.fit(L(x.n.name), cw - 20, "600 11.5px Inter"), { cls: "c2-tl" + (one ? " c2-ondim" : ""), baseline: "central", parent: c.labels }); t.style.pointerEvents = "none";
          if (two) { const v = c.text(X0 + 10, y0 + 1.5 + 30, C.fit(`${C.fmt(x.n.value, fm)} · ${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`, cw - 20, "500 11px Inter"), { cls: "c2-tv" + (one ? " c2-ondim" : ""), baseline: "central", parent: c.labels }); v.style.pointerEvents = "none"; } }
        c.reveal(r, { dir: "x", dur: 620, delay: (x.depth - zd) * 160 });
      });
      if (!chart._c2esc) { chart._c2esc = true; addEventListener("keydown", (e) => { if (e.key === "Escape" && chart.state.c2ice && chart.el.isConnected && !document.querySelector(".pop, .ch-menu, .c2-pop")) { chart.state.c2ice = null; chart.draw("update"); } }); }
    },
    csv: (chart) => { const out = []; const walk = (n, path) => { const p = path.concat(n.name); out.push([p.join(" › "), p.length - 1, n.value ?? ""]); (n.children || []).forEach((k) => walk(k, p)); }; const r = treeFrom(chart.data); if (r) { total(r); walk(r, []); } return [["path", "level", "value"], ...out]; },
  };
  C.register("icicle", typeIcicle);
  function pathOf(n, root) { const find = (x, p) => { if (x === n) return p.concat(x.name); for (const k of x.children || []) { const r = find(k, p.concat(x.name)); if (r) return r; } return null; }; return (find(root, []) || []).join("/"); }

  /* ================================================================ sankey: smooth ribbons with soft gradients */
  // spec: data = { nodes: [{ id, col, name, color? (semantic: accept / revise / reject …) }], links: [{ source, target, value }] },
  //   ribbon: "gradient" (source colour fading into target colour, default) | "source" | "target", format.
  //   Hover a node: its paths light in sequence; hover a ribbon: it lights with its numbers.
  function sankeyLayout(nodesIn, linksIn, W, H, { nodeW = 12, pad = 16, iter = 32 } = {}) {
    const nodes = nodesIn.map((n) => ({ ...n, in: [], out: [] })), byId = new Map(nodes.map((n) => [n.id, n]));
    const links = linksIn.map((l) => ({ ...l, s: byId.get(l.source), t: byId.get(l.target) })).filter((l) => l.s && l.t && l.value > 0);
    links.forEach((l) => { l.s.out.push(l); l.t.in.push(l); });
    nodes.forEach((n) => (n.value = Math.max(sum(n.in.map((l) => l.value)), sum(n.out.map((l) => l.value)))));
    const ncol = Math.max(...nodes.map((n) => n.col)) + 1, COL = Array.from({ length: ncol }, (_, i) => nodes.filter((n) => n.col === i));
    const ky = Math.min(...COL.map((cc) => (H - (cc.length - 1) * pad) / Math.max(1e-9, sum(cc.map((n) => n.value)))));
    COL.forEach((cc, i) => { let y = (H - sum(cc.map((n) => n.value * ky)) - (cc.length - 1) * pad) / 2; cc.forEach((n) => { n.x0 = ncol > 1 ? (i * (W - nodeW)) / (ncol - 1) : 0; n.x1 = n.x0 + nodeW; n.h = Math.max(2, n.value * ky); n.y0 = y; n.y1 = y + n.h; y = n.y1 + pad; }); });
    const centre = (n) => (n.y0 + n.y1) / 2;
    const resolve = (cc) => { cc.sort((a, b) => a.y0 - b.y0); let y = 0; cc.forEach((n) => { if (n.y0 < y) { n.y0 = y; n.y1 = y + n.h; } y = n.y1 + pad; });
      let over = y - pad - H; for (let i = cc.length - 1; i >= 0 && over > 0; i--) { const n = cc[i]; n.y0 -= over; n.y1 -= over; over = i ? Math.max(0, cc[i - 1].y1 + pad - n.y0) : 0; } };
    for (let k = 0, a = 1; k < iter; k++, a *= 0.94) {
      [...COL.slice(1), ...COL.slice(0, -1).reverse()].forEach((cc, j) => { const fromLeft = j < ncol - 1;
        cc.forEach((n) => { const ls = fromLeft ? n.in : n.out; if (!ls.length) return; const w = sum(ls.map((l) => l.value)), y = sum(ls.map((l) => centre(fromLeft ? l.s : l.t) * l.value)) / w, d = (y - centre(n)) * a; n.y0 += d; n.y1 += d; });
        resolve(cc); });
    }
    nodes.forEach((n) => { n.out.sort((p, q) => p.t.y0 - q.t.y0); n.in.sort((p, q) => p.s.y0 - q.s.y0); let y = n.y0; n.out.forEach((l) => { l.w = Math.max(1, l.value * ky); l.y0 = y + l.w / 2; y += l.value * ky; }); y = n.y0; n.in.forEach((l) => { l.y1 = y + Math.max(1, l.value * ky) / 2; y += l.value * ky; }); });
    return { nodes, links, ncol };
  }
  // tuck: the ribbon starts and ends under the middle of its nodes (drawn above it), so it flows into rounded node
  // corners with no sliver of white between ribbon and node
  const ribbonPath = (l, tuck = false) => { const x0 = tuck ? (l.s.x0 + l.s.x1) / 2 : l.s.x1, x1 = tuck ? (l.t.x0 + l.t.x1) / 2 : l.t.x0, a = l.s.x1, b = l.t.x0, k = (b - a) * 0.5, h = l.w / 2;
    return `M${f2(x0)},${f2(l.y0 - h)}L${f2(a)},${f2(l.y0 - h)}C${f2(a + k)},${f2(l.y0 - h)} ${f2(b - k)},${f2(l.y1 - h)} ${f2(b)},${f2(l.y1 - h)}L${f2(x1)},${f2(l.y1 - h)}L${f2(x1)},${f2(l.y1 + h)}L${f2(b)},${f2(l.y1 + h)}C${f2(b - k)},${f2(l.y1 + h)} ${f2(a + k)},${f2(l.y0 + h)} ${f2(a)},${f2(l.y0 + h)}L${f2(x0)},${f2(l.y0 + h)}Z`; };
  /* a node by hand (with Gesture loaded): dragged up or down it takes its ribbons and name along, its flows lit; let
     go, it springs back to its place (Gesture.spring, one small overshoot). Alt + ↑ ↓ on a focused node nudges it the
     same way. A press that does not move still pins its card. Reduced motion: it returns at once. */
  function sankeyHand(c, S, ribs, tuck) {
    const chart = c.chart, G = window.Gesture; if (!G) return;
    if (chart._sk) cancelAnimationFrame(chart._sk.raf);
    const K = chart._sk = { c, S, ribs, tuck, raf: 0 };
    // Q: the drawing the node belongs to (a redraw starts a new one)
    const put = (Q, n, r, y) => { r.setAttribute("y", f2(n.y0 + y)); chart.svg.querySelectorAll(`[data-nl="${CSS.escape(String(n.id))}"]`).forEach((x) => (x.style.transform = y ? `translate(0px, ${f2(y)}px)` : ""));
      n.out.concat(n.in).forEach((l) => { const p = Q.ribs[Q.S.links.indexOf(l)]; if (p) p.setAttribute("d", ribbonPath({ ...l, y0: l.y0 + (l.s === n ? y : 0), y1: l.y1 + (l.t === n ? y : 0) }, Q.tuck)); }); };
    const home = (Q, n, r, y, v = 0) => { cancelAnimationFrame(Q.raf); if (G.reduced()) return put(Q, n, r, 0); let last = performance.now();
      const f = (now) => { if (chart._sk !== Q) return; const dt = Math.min(0.05, (now - last) / 1000); last = now; [y, v] = G.spring(y, v, 0, dt, 150, 0.62); put(Q, n, r, y); if (y || v) Q.raf = requestAnimationFrame(f); };
      Q.raf = requestAnimationFrame(f); };
    const nodeOf = (Q, r) => Q.S.nodes.find((m) => String(m.id) === r.dataset.n);
    c.marks.querySelector(".c2-nodes").addEventListener("keydown", (e) => { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key], r = e.target.closest(".c2-node"); if (!e.altKey || !d || !r) return;
      e.preventDefault(); e.stopPropagation(); const n = nodeOf(K, r); if (n) home(K, n, r, d * Math.min(28, c.h * 0.08)); });
    if (chart._skDrag) return;
    chart._skDrag = G.drag(chart.svg, {
      start(e) { const r = e.target.closest(".c2-node"), Q = chart._sk; if (!Q || Q.c !== chart.frame || !r) return null; const n = nodeOf(Q, r); if (!n) return null; cancelAnimationFrame(Q.raf); return { Q, n, r }; },
      move(q, dx, dy) { if (!q.on) { q.on = true; chart.unpin(); C.tip.hide(); q.r.dispatchEvent(new PointerEvent("pointerenter")); }
        if (chart._sk !== q.Q) return; q.y = clamp(dy, -q.n.y0 - q.n.h * 0.5, q.Q.c.h - q.n.y1 + q.n.h * 0.5); put(q.Q, q.n, q.r, q.y); },
      end(q, vx, vy) { if (q.y == null || chart._sk !== q.Q) return; home(q.Q, q.n, q.r, q.y, clamp(vy, -1200, 1200)); setTimeout(() => !chart.pinState && q.r.dispatchEvent(new PointerEvent("pointerleave")), 450); },
    });
  }
  const typeSankey = {
    defaults: { grid: "none", legend: false, minW: 260, minH: 260 },
    draw(c) {
      const spec = c.spec; let data = c.data || {};
      // a plain list of links ({ source, target, value }) is fine too: nodes and their columns come from the links
      if (Array.isArray(data)) { const links = data.filter((l) => l && l.value > 0), ids = [...new Set(links.flatMap((l) => [l.source, l.target]))], col = new Map(ids.map((i) => [i, 0]));
        for (let k = 0; k < ids.length; k++) links.forEach((l) => col.set(l.target, Math.max(col.get(l.target), col.get(l.source) + 1)));
        data = { nodes: ids.map((id) => ({ id, name: String(id), col: col.get(id) })), links }; }
      if (!data.nodes || !data.links || !data.links.length) { c.empty("No flows to show yet", "还没有可显示的流向"); return; }
      let labW = Math.min(150, Math.max(...data.nodes.filter((n) => n.col === Math.max(...data.nodes.map((m) => m.col))).map((n) => C.measure(L(n.name), "600 12px Inter")))) + 56;
      let labL = Math.min(150, Math.max(...data.nodes.filter((n) => n.col === 0).map((n) => C.measure(L(n.name), "600 12px Inter")))) + 56;
      // a narrow block: the end columns name their nodes inside the plot (on a matte card, over the ribbons), so the
      // ribbons keep the width instead of the plot scrolling sideways
      const inside = c.W - labL - labW < 220;
      if (inside) { labL = 6; labW = 6; }
      // stage names wrap to two lines when side by side they would run into each other
      const nStage = spec.stages ? spec.stages.length : 0, stageW = nStage > 1 ? ((c.W - labL - labW - 12) / (nStage - 1)) * 0.6 : 1e9;
      const stageLines = (spec.stages || []).map((s) => C.wrapLines(L(s), stageW, "600 11px Inter", 2)), stage2 = stageLines.some((ls) => ls.length > 1);
      c.setMargins({ t: spec.stages ? (stage2 ? 40 : 26) : 10, b: 8, l: labL, r: labW });
      // more nodes in a column → less space between them (3–20 px)
      const perCol = Math.max(...Object.values(data.nodes.reduce((m, n) => ((m[n.col] = (m[n.col] || 0) + 1), m), {})));
      /* node shape (proposal "sankeynode", default C): nodeW (bar width, 10), nodeR (corner radius, 2; null = half the
         width for pills), tuck (ribbons run under the nodes into their corners, no white sliver; on by default) */
      const nodeW = spec.nodeW || 10, tuck = spec.tuck !== false;
      const S = sankeyLayout(data.nodes, data.links, c.w, c.h, { nodeW, pad: clamp(Math.min(c.h * 0.05, (c.h * 0.3) / perCol), 3, 20) }), fm = spec.format || {}, mode = spec.ribbon || "gradient";
      /* Colours: nodes that carry a meaning keep it (verdicts: accept / revise / reject); every other node takes a
         hue that means nothing else — iris, turquoise, sky, peony, lemon — never the verdict green, amber or rose.
         Neighbouring columns start at different hues so a ribbon's two ends differ. */
      const NV = ["var(--ch-2)", "var(--ch-4)", "var(--ch-7)", "var(--ch-5)", "var(--ch-6)"], colIdx = new Map();
      data.nodes.forEach((n) => { const k = n.col; colIdx.set(n.id, (colIdx.get("_c" + k) || 0)); colIdx.set("_c" + k, (colIdx.get("_c" + k) || 0) + 1); });
      const colOf = (n) => (n.color ? C.semColor(n.color) : NV[(colIdx.get(n.id) + n.col * 2) % NV.length]);
      const total0 = sum(S.nodes.filter((n) => n.col === 0).map((n) => n.value));
      if (spec.stages) spec.stages.forEach((s, i) => { const x = S.ncol > 1 ? (i * (c.w - 12)) / (S.ncol - 1) + 6 : 6, ls = stageLines[i], t = c.text(x, stage2 ? -26 : -12, ls.length > 1 ? "" : ls[0], { cls: "ch-at", anchor: i === 0 ? "start" : i === S.ncol - 1 ? "end" : "middle" });
        if (ls.length > 1) ls.forEach((p, j) => el("tspan", { x, dy: j ? 14 : 0, text: p }, t)); if (ls.join(" ") !== L(s)) el("title", { text: L(s) }, t); });
      const rg = el("g", { class: "c2-ribbons" }, c.under), rib = (col) => `color-mix(in oklab, ${col} var(--c2-rib), var(--paper))`;   // opaque, so crossings occlude
      S.links.forEach((l, i) => {
        let fill;
        if (mode === "source") fill = rib(colOf(l.s)); else if (mode === "target") fill = rib(colOf(l.t));
        else { const id = c.uid("rb"), g = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: f2(l.s.x1), x2: f2(l.t.x0), y1: 0, y2: 0 }, c.defs); el("stop", { offset: 0, style: `stop-color:${rib(colOf(l.s))}` }, g); el("stop", { offset: 1, style: `stop-color:${rib(colOf(l.t))}` }, g); fill = `url(#${id})`; }
        const p = el("path", { d: ribbonPath(l, tuck), class: "c2-rib", style: `fill:${fill}`, "data-l": i }, rg);
        c.mark(p, { label: `${L(l.s.name)} → ${L(l.t.name)}: ${l.value}`, tip: () => C.tipHTML(`${L(l.s.name)} → ${L(l.t.name)}`, [[colOf(l.t), L(spec.valueLabel) || C.t("Items", "数量"), C.fmt(l.value, fm), true], [null, C.t(`Share of ${L(l.s.name)}`, `占 ${L(l.s.name)}`), `${Math.round((l.value / l.s.value) * 100)}%`], [null, C.t(`Share of ${L(l.t.name)}`, `占 ${L(l.t.name)}`), `${Math.round((l.value / l.t.value) * 100)}%`]]) });
        p.addEventListener("pointerenter", () => !c.chart.pinState && light(new Set([i]), new Set([l.s.id, l.t.id])));
        p.addEventListener("pointerleave", () => !c.chart.pinState && light(null));
      });
      // the intro is whole by 1.1 s (numbers.md rule 10): ribbons 180 + 920 ms, node columns spread over 580 ms
      c.reveal(rg, { dir: "x", dur: 920, delay: 180 });
      const ng = el("g", { class: "c2-nodes" }, c.marks);
      S.nodes.forEach((n) => {
        const col = colOf(n), r = el("rect", { x: f2(n.x0), y: f2(n.y0), width: f2(n.x1 - n.x0), height: f2(n.h), rx: f2(Math.min(spec.nodeR === null ? nodeW / 2 : spec.nodeR ?? 2, n.h / 2)), class: "c2-node", style: `fill:${col}`, "data-n": n.id }, ng);
        c.mark(r, { label: `${L(n.name)} ${n.value}`, tip: () => C.tipHTML(L(n.name), [[col, L(spec.valueLabel) || C.t("Items", "数量"), C.fmt(n.value, fm), true], [null, C.t("Share of all", "占全部"), `${Math.round((n.value / total0) * 100)}%`]].concat(n.out.map((l) => [colOf(l.t), `→ ${L(l.t.name)}`, C.fmt(l.value, fm)]))) });
        r.addEventListener("pointerenter", () => { if (c.chart.pinState) return; const ls = new Set(), ns = new Set([n.id]); const up = (m) => m.in.forEach((l) => { ls.add(S.links.indexOf(l)); ns.add(l.s.id); up(l.s); }); const down = (m) => m.out.forEach((l) => { ls.add(S.links.indexOf(l)); ns.add(l.t.id); down(l.t); }); up(n); down(n); light(ls, ns, n); });
        r.addEventListener("pointerleave", () => !c.chart.pinState && light(null));
        const left = n.col === 0, rightEnd = n.col === S.ncol - 1, flip = inside ? rightEnd && !left : left, tx = flip ? n.x0 - (inside ? 6 : 10) : n.x1 + (inside ? 6 : 10), anchor = flip ? "end" : "start";
        // labels: end columns name every node at least 11 px tall, middle columns only nodes over 26 px; the rest on hover
        const k0 = c.labels.childElementCount;
        if ((left || rightEnd) ? n.h >= 11 : n.h > 26) {
          // a label over ribbons (middle columns, or every column in a narrow block) sits on a small matte card of the
          // paper colour; labels beside the plot sit in free space and need no backing
          if (inside || !(left || rightEnd)) { const cy = (n.y0 + n.y1) / 2, two = n.h > 26, vs = `${C.fmt(n.value, fm)} · ${Math.round((n.value / total0) * 100)}%`;
            const w = Math.max(C.measure(two ? L(n.name) : `${L(n.name)} ${C.fmt(n.value, fm)}`, "600 12px Inter"), two ? C.measure(vs, "500 11px Inter") : 0) + 12;
            el("rect", { x: f2(anchor === "end" ? tx - w + 6 : tx - 6), y: f2(two ? cy - 16 : cy - 10), width: f2(w), height: two ? 33 : 20, rx: 5, class: "c2-nmat" }, c.labels); }
          const t = c.text(tx, (n.y0 + n.y1) / 2 - (n.h > 26 ? 6 : 0), L(n.name), { cls: "c2-nl", anchor, baseline: "central", parent: c.labels });
          if (n.h > 26) c.text(tx, (n.y0 + n.y1) / 2 + 9, `${C.fmt(n.value, fm)} · ${Math.round((n.value / total0) * 100)}%`, { cls: "c2-nv", anchor, baseline: "central", parent: c.labels });
          else t.textContent = `${L(n.name)} ${C.fmt(n.value, fm)}`;
        }
        [...c.labels.children].slice(k0).forEach((x) => x.setAttribute("data-nl", n.id));
        if (c.animate) r.animate([{ opacity: 0, transform: "scaleY(.3)" }, { opacity: 1, transform: "none" }], { duration: 520, delay: n.col * (S.ncol > 1 ? Math.min(260, 580 / (S.ncol - 1)) : 0), easing: C.SPRING, fill: "backwards" }), (r.style.transformBox = "fill-box"), (r.style.transformOrigin = "center");
      });
      // light a set of ribbons and nodes; lit ribbons come forward in the order they flow (left to right)
      const ribs = [...rg.children], nodesEl = [...ng.children];
      function light(ls, ns, from) {
        rg.classList.toggle("lit", !!ls); ng.classList.toggle("lit", !!ls);
        ribs.forEach((p, i) => { const on = !!ls && ls.has(i); p.classList.toggle("on", on); p.style.transitionDelay = on && from ? `${Math.abs(S.links[i].s.col - from.col) * 70}ms` : "0ms"; });
        nodesEl.forEach((r) => r.classList.toggle("on", !!ns && ns.has(r.dataset.n)));
      }
      sankeyHand(c, S, ribs, tuck);
    },
    csv: (chart) => [["source", "target", "value"], ...((chart.data || {}).links || []).map((l) => [l.source, l.target, l.value])],
  };
  C.register("sankey", typeSankey);

  /* ================================================================ funnel: what is left after each step
     Each step is its own rounded block (the house cell corner, Charts.cellR), as wide as its count; only the way down
     between two blocks is a neck: very light and translucent, its fill a gradient from the upper block's colour to the
     lower one's. Necks sit under the blocks and reach into both, so nothing between them shows paper at any zoom, and
     their sides meet the corners smoothly. join:
       "fillet" (default) a straight trapezoid side, tangent to the upper block's corner arc, ending in a concave fillet
                          that turns straight down into the lower block's side;
       "neck"             one smooth S curve from the upper block's side to the lower block's side;
       "shoulder"         a soft concave shoulder from the upper block's bottom edge down to the lower block's side.
     depth (default on): a soft shadow in the hue under each block, a breath of light along its top and a faint shade
     toward the neck's sides; depth: false draws it flat. align "center" | "left".
     Colour carries the value, scaled to the steps shown (the palest step to the strongest): colorBy "volume" (the
     count, the default), "quality" (how strictly the item has been
     filtered so far, on a log scale: the first step 0, the last 1) or "none" (one tint); direction "top" | "bottom" says
     which end is most intense (volume: top, quality: bottom), and the legend line says the mapping in words. One hue
     (color, a semantic key or a CSS colour; a row's own tone for verdict steps); the strongest fill stays a light
     pastel. Text takes the ink of its ground. Hover a step: its block and the neck above it light and its drop reads
     in full; a click keeps it (the pinned card), Esc or an empty click returns. Each drop sits at its join, beside the
     upper block's lower corner.
     spec: data [{ step, value, tone? }] in order, format, color, colorBy, direction, join, depth, align, unit
     ({ en, zh }: what is counted), colorKey (false hides the legend line) */
  // one side of a neck, in (u, y): u is the distance from the funnel's axis. From (u1, yb − ru) on the upper block's
  // side down to (u2, yEnd) inside the lower block. Segments: L { to }, A { r, sw, to }, C { c1, c2, to }
  const neckSide = (u1, yb, ru, u2, yt, rl, join) => {
    const yf = yt + rl, yEnd = yf + 1, P0 = [u1, yb - ru], segs = [];
    const sCurve = () => { const k = (yf - P0[1]) * 0.5; segs.push({ t: "C", c1: [u1, P0[1] + k], c2: [u2, yf - k], to: [u2, yf] }); };
    if (join === "shoulder" && u1 - ru - u2 > 1.5) {
      const k1 = 0.62 * (u1 - ru - u2), k2 = 0.62 * (yf - yb);
      segs.push({ t: "A", r: ru, sw: 1, to: [u1 - ru, yb] }, { t: "C", c1: [u1 - ru - k1, yb], c2: [u2, yf - k2], to: [u2, yf] });
    } else if (join === "fillet" || join === "shoulder") {
      // the internal tangent of the upper corner circle and a fillet circle that touches the lower block's side at yf
      const g = yt - yb, Cu = [u1 - ru, yb - ru];
      let done = false;
      for (let rho = Math.min(g * 0.55, 10); rho >= 1 && !done; rho *= 0.7) {
        const Cf = [u2 + rho, yf], dx = Cf[0] - Cu[0], dy = Cf[1] - Cu[1], Ld = Math.hypot(dx, dy);
        if (Ld <= ru + rho + 1e-6) continue;
        const a = Math.atan2(dy, dx) - Math.acos((ru + rho) / Ld), n = [Math.cos(a), Math.sin(a)];
        if (n[0] < -1e-6 || n[1] < -1e-6) continue;
        const Tu = [Cu[0] + ru * n[0], Cu[1] + ru * n[1]], Tf = [Cf[0] - rho * n[0], Cf[1] - rho * n[1]];
        segs.push({ t: "A", r: ru, sw: 1, to: Tu }, { t: "L", to: Tf }, { t: "A", r: rho, sw: 0, to: [u2, yf] }); done = true;
      }
      if (!done) sCurve();
    } else sCurve();
    segs.push({ t: "L", to: [u2, yEnd] });
    return { P0, segs, end: [u2, yEnd] };
  };
  // path commands for a side: X(u) maps to x, mirror flips the arcs; reversed walks it from its end back to its start
  const sideD = (s, X, mirror, reversed) => {
    const pts = [s.P0].concat(s.segs.map((g) => g.to)), P = (p) => `${f2(X(p[0]))},${f2(p[1])}`;
    const one = (g, from, to, back) => g.t === "L" ? `L${P(to)}` : g.t === "A" ? `A${f2(g.r)},${f2(g.r)} 0 0 ${(g.sw ^ (mirror ? 1 : 0) ^ (back ? 1 : 0))} ${P(to)}`
      : `C${P(back ? g.c2 : g.c1)} ${P(back ? g.c1 : g.c2)} ${P(to)}`;
    if (!reversed) return s.segs.map((g, i) => one(g, pts[i], pts[i + 1], false)).join("");
    let d = ""; for (let i = s.segs.length - 1; i >= 0; i--) d += one(s.segs[i], pts[i + 1], pts[i], true); return d;
  };
  // a block with circular corners (the necks' tangents are computed on circles)
  const blockD = (x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2);
    return `M${f2(x + r)},${f2(y)}H${f2(x + w - r)}A${f2(r)},${f2(r)} 0 0 1 ${f2(x + w)},${f2(y + r)}V${f2(y + h - r)}A${f2(r)},${f2(r)} 0 0 1 ${f2(x + w - r)},${f2(y + h)}H${f2(x + r)}A${f2(r)},${f2(r)} 0 0 1 ${f2(x)},${f2(y + h - r)}V${f2(y + r)}A${f2(r)},${f2(r)} 0 0 1 ${f2(x + r)},${f2(y)}Z`; };
  // how intense each step is, 0–1, from colorBy and direction
  const funnelRamp = (V, colorBy, direction) => {
    const top = V[0] || 1, last = V[V.length - 1] || 1, by = colorBy || "volume";
    if (by === "none") return V.map(() => 0.62);
    const t = by === "quality" ? V.map((v, i) => (V.length < 2 ? 1 : top > last ? Math.log(top / Math.max(v, 1e-9)) / Math.log(top / Math.max(last, 1e-9)) : i / (V.length - 1)))
      : ((lo) => V.map((v) => (top > lo ? clamp((v - lo) / (top - lo), 0, 1) : 1)))(Math.min(...V));
    const strong = direction || (by === "quality" ? "bottom" : "top");
    const natural = by === "quality" ? "bottom" : "top";
    return t.map((x) => clamp(strong === natural ? x : 1 - x, 0, 1));
  };
  /* two steps compared by hand (with Gesture loaded): a drag from one block to another lights both and draws a bracket
     beside them that glides from step to step; on release the card says what was kept and removed between them. Shift
     + ↑ ↓ from a focused block does the same. The bracket leaves with the card. A press that does not move still pins. */
  function funnelHand(c, o) {
    const chart = c.chart, G = window.Gesture; if (!G) return;
    const br = el("g", { class: "c2-fbr" }, c.labels), ln = el("path", { class: "c2-fbr-l" }, br), tx = el("text", { class: "c2-fbr-t" }, br); br.style.display = "none";
    const hide = () => { br.style.display = "none"; o.g.classList.remove("lit", "c2-fcmp"); chart.svg.classList.remove("c2-fcmping"); o.stages.forEach((s) => s.block.classList.remove("on")); };
    const show = (a, b) => { const i = Math.min(a, b), j = Math.max(a, b), y0 = o.yOf(i) + o.bh / 2, y1 = o.yOf(j) + o.bh / 2, x = c.w + 10;
      br.style.display = ""; ln.style.d = `path("M${f2(x - 4)},${f2(y0)}H${f2(x)}V${f2(y1)}H${f2(x - 4)}")`;
      const kept = o.V[i] ? Math.round((o.V[j] / o.V[i]) * 100) : 0;
      tx.style.transform = `translate(${f2(x + 8)}px, ${f2((y0 + y1) / 2)}px)`;
      tx.innerHTML = i === j ? "" : `<tspan x="0" dy="-0.3em">${esc(C.t(`kept ${kept}%`, `留下 ${kept}%`))}</tspan><tspan x="0" dy="1.25em" class="c2-fbr-s">−${esc(o.fmt(o.V[i] - o.V[j]))}</tspan>`;
      o.g.classList.add("lit", "c2-fcmp"); chart.svg.classList.add("c2-fcmping"); o.stages.forEach((s) => s.block.classList.toggle("on", s.i === i || s.i === j)); return [i, j]; };
    const pin = ([i, j]) => { if (i === j) return hide(); const kept = o.V[i] ? Math.round((o.V[j] / o.V[i]) * 100) : 0;
      chart.pin({ cross: { release: hide }, key: "compare" }, C.tipHTML(`${o.label(i)} → ${o.label(j)}`, [[null, C.t("Kept", "留下"), `${o.fmt(o.V[j])} · ${kept}%`, true],
        [null, C.t("Removed", "移除"), `${o.fmt(o.V[i] - o.V[j])} · ${100 - kept}%`], [null, C.t("Steps", "步骤"), String(j - i)]]), tx);
      o.g.classList.add("lit", "c2-fcmp"); chart.svg.classList.add("c2-fcmping"); o.stages.forEach((s) => s.block.classList.toggle("on", s.i === i || s.i === j)); };
    chart._fun = { c, o, show, pin };
    let anchor = null, end = null;
    o.g.addEventListener("keydown", (e) => { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key], b = e.target.closest(".c2-fblock"); if (!e.shiftKey || !d || !b) return;
      e.preventDefault(); e.stopPropagation(); if (!anchor || !chart.pinState || chart.pinState.key !== "compare") { anchor = +b.dataset.i; end = anchor; }
      end = clamp(end + d, 0, o.V.length - 1); pin(show(anchor, end)); });
    if (chart._funDrag) return;
    chart._funDrag = G.drag(chart.svg, {
      start(e) { const F = chart._fun, b = e.target.closest(".c2-fblock"); if (!F || F.c !== chart.frame || !b) return null; const r = chart.svg.getBoundingClientRect();
        return { F, a: +b.dataset.i, at: (ev) => clamp(Math.floor((ev.clientY - r.top - F.c.m.t) / F.o.step), 0, F.o.V.length - 1) }; },
      move(q, dx, dy, e) { if (!q.on) { q.on = true; chart.unpin(); C.tip.hide(); } q.b = q.F.show(q.a, q.at(e)); },
      end(q) { if (q.b) q.F.pin(q.b); },
    });
  }
  const typeFunnel = {
    defaults: { grid: "none", legend: false, minW: 300 },
    draw(c) {
      const spec = c.spec, rows = c.data || [], fm = spec.format || {}, sf = acc(spec.step, (d) => d.step), vf = acc(spec.value, (d) => d.value), chart = c.chart;
      if (!rows.length) { c.empty("No steps to show yet", "还没有可显示的步骤"); return; }
      const by = spec.colorBy || "volume", join = spec.join || "fillet", deep = spec.depth !== false, left = spec.align === "left", unit = spec.unit ? L(spec.unit) : C.t("items", "条");
      const legendOn = spec.colorKey !== false && by !== "none";
      const labW = Math.min(170, Math.max(...rows.map((d) => C.measure(L(sf(d)), "600 12px Inter")))) + 18;
      c.setMargins({ t: 6, b: legendOn ? 34 : 6, l: labW, r: 150 });
      const n = rows.length, V = rows.map((d) => +vf(d)), top = V[0] || 1, step = c.h / n;
      // the biggest drop: by count, or by share of the step before when colour follows quality (a filter's strictness)
      const drops = V.map((v, i) => (i ? V[i - 1] - v : 0)), lost = by === "quality" ? drops.map((x, i) => (i ? x / (V[i - 1] || 1) : 0)) : drops, big = n > 1 ? lost.indexOf(Math.max(...lost)) : -1;
      const ramp = funnelRamp(V, by, spec.direction), dk = dark();
      const hueOf = (d) => (d && d.tone ? C.semColor(d.tone) : spec.color ? C.semColor(spec.color) : "var(--accent-fill)");
      // the strongest step is a clearer tone of the hue (a little deeper and fuller on light paper, brighter on dark),
      // still a bright pastel (luminance ≥ .4 on light paper); the palest keeps 24% of it so it reads as a coloured block
      const fullOf = (hue) => (dk ? `oklch(from ${hue} calc(l + .04) calc(c * 1.2) h)` : `oklch(from ${hue} calc(l - .04) calc(c * 1.3) h)`);
      const pctOf = (k) => Math.round(24 + k * 76);
      // on dark paper the mix runs in OKLCH, so a pale step keeps its hue instead of passing through grey
      const mixK = (hue, k) => `color-mix(in ${dk ? "oklch" : "oklab"}, ${fullOf(hue)} ${pctOf(k)}%, var(--paper))`, tint = (i) => mixK(hueOf(rows[i]), ramp[i]);
      const bh = clamp(step * (join === "shoulder" ? 0.7 : 0.58), 14, join === "shoulder" ? 44 : 40);
      const W = (v) => Math.max(14, (v / top) * c.w), axis = left ? 0 : c.w / 2;
      const X0 = (w) => (left ? 0 : (c.w - w) / 2), yOf = (i) => i * step + (step - bh) / 2;
      const g = el("g", { class: "c2-funnel" + (deep ? " deep" : "") + (left ? " left" : ""), style: `--fh:${hueOf(null)}` }, c.marks);
      const necks = el("g", { class: "c2-fnecks" }, g), blocks = el("g", { class: "c2-fblocks" }, g);
      // the intro: a block grows from its middle (from its left edge when aligned left), then the neck below it flows down
      // into the next block, which starts growing as the neck arrives; the whole intro takes about 1.5 s at any length
      const S = Math.min(220, 880 / Math.max(1, n - 1)), blockAt = (i) => i * S, neckAt = (i) => (i - 1) * S + 0.9 * S;
      // depth: the neck a little deeper toward its sides (a deep tone of the hue, never grey), each block lit from the
      // top on light paper (on dark paper the light adds nothing and only costs the value its contrast)
      let shadeId = null, liftId = null;
      if (deep) { shadeId = c.uid("fs"); const sh = el("linearGradient", { id: shadeId, x1: 0, x2: 1, y1: 0, y2: 0 }, c.defs);
        [[0, 0.13], [0.24, 0.03], [0.5, 0], [0.76, 0.03], [1, 0.13]].forEach(([o, a]) => el("stop", { offset: o, style: `stop-color:oklch(from ${hueOf(null)} calc(l * .62) c h);stop-opacity:${a}` }, sh));
        if (!dk) { liftId = c.uid("fl"); const lt = el("linearGradient", { id: liftId, x1: 0, x2: 0, y1: 0, y2: 1 }, c.defs); [[0, 0.4], [0.5, 0]].forEach(([o, a]) => el("stop", { offset: o, style: `stop-color:#fff;stop-opacity:${a}` }, lt)); } }
      const stages = [];
      rows.forEach((d, i) => {
        const v = V[i], w = W(v), x = X0(w), y = yOf(i), r = C.cellR(w, bh), col = tint(i);
        const st = { i, block: null, neck: null, drop: null, rest: "", full: "" };
        if (i) {
          const pw = W(V[i - 1]), py = yOf(i - 1) + bh, pr = C.cellR(pw, bh);
          const s = neckSide(left ? pw : pw / 2, py, pr, left ? w : w / 2, y, r, join);
          const Xr = (u) => (left ? u : axis + u), Xl = (u) => axis - u;
          const dPath = left
            ? `M${f2(0)},${f2(s.P0[1])}H${f2(Xr(s.P0[0]))}${sideD(s, Xr, false, false)}H0Z`
            : `M${f2(Xr(s.P0[0]))},${f2(s.P0[1])}${sideD(s, Xr, false, false)}L${f2(Xl(s.end[0]))},${f2(s.end[1])}${sideD(s, Xl, true, true)}Z`;
          const gid = c.uid("fc"), gr = el("linearGradient", { id: gid, gradientUnits: "userSpaceOnUse", x1: 0, x2: 0, y1: f2(py), y2: f2(y) }, c.defs);
          el("stop", { offset: 0, style: `stop-color:${tint(i - 1)}` }, gr); el("stop", { offset: 1, style: `stop-color:${col}` }, gr);
          const ng = el("g", { class: "c2-fneck", "data-i": i, "data-jx": f2(Xr(pw / (left ? 1 : 2))), "data-jy": f2(py) }, necks);
          el("path", { d: dPath, class: "c2-ftrap", style: `fill:url(#${gid})` }, ng);
          if (shadeId) el("path", { d: dPath, class: "c2-fshade", style: `fill:url(#${shadeId})` }, ng);
          if (c.animate) ng.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 300, delay: neckAt(i), easing: C.EASE, fill: "backwards" });
          st.neck = ng;
          const share = Math.round((drops[i] / V[i - 1]) * 100);
          st.rest = `−${share}% · ${C.fmt(drops[i], fm)}`; st.full = C.t(`−${share}% · ${C.fmt(drops[i], fm)} removed`, `−${share}% · 移除 ${C.fmt(drops[i], fm)}`);
          // the drop sits at its join: beside the upper block's lower corner, level with the neck's middle
          const dt = c.text(Xr(pw / (left ? 1 : 2)) + 10, (py + y) / 2, st.rest, { cls: "c2-fdrop" + (i === big ? " big" : "") });
          if (i === big) dt.appendChild(el("title", { text: C.t("The biggest drop", "掉得最多的一步") }));
          c.fade(dt, { delay: neckAt(i) + 200, dur: 400 }); st.drop = dt;
        }
        const b = el("path", { d: blockD(x, y, w, bh, r), class: "c2-fblock", "data-i": i, style: `fill:${col}` }, blocks);
        if (liftId) el("path", { d: blockD(x, y, w, bh, r), class: "c2-flift", style: `fill:url(#${liftId})` }, blocks);
        c.mark(b, { hot: "glow", label: `${L(sf(d))} ${v}`, tip: () => C.tipHTML(L(sf(d)), [[col, C.t("Count", "数量"), C.fmt(v, fm), true], [null, C.t("Of the first step", "占第一步"), `${Math.round((v / top) * 100)}%`]].concat(i ? [[null, C.t("Of the step before", "占上一步"), `${Math.round((v / V[i - 1]) * 100)}%`], [null, C.t("Removed here", "这一步移除"), C.fmt(drops[i], fm)]] : [])) });
        c.text(-14, y + bh / 2, L(sf(d)), { cls: "ch-tk ch-tk-cat", anchor: "end", baseline: "central" });
        const txt = `${C.fmt(v, fm)} · ${Math.round((v / top) * 100)}%`, tw = C.measure(txt, "650 12px Inter") + 14, inside = tw <= w;
        const vt = c.text(inside ? x + w / 2 : x + w + 8, y + bh / 2, txt, { cls: "c2-fval", anchor: inside ? "middle" : "start", baseline: "central" });
        vt.style.pointerEvents = "none"; vt.style.fill = inside ? C.inkOn(liftId ? [col, `color-mix(in srgb, ${col}, #fff 20%)`] : col) : "var(--ink-2)";
        if (c.animate) { b.animate([{ clipPath: left ? "inset(0 100% 0 0)" : "inset(0 50% 0 50%)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 420, delay: blockAt(i), easing: C.EASE, fill: "backwards" }); c.fade(vt, { delay: blockAt(i) + 200, dur: 400 }); }
        st.block = b; stages.push(st);
      });
      // the legend line: a small ramp and the mapping in words
      if (legendOn) {
        const ly = c.h + 22, lg = el("g", { class: "c2-flegend" }, c.labels), hue = hueOf(null), strongEnd = spec.direction || (by === "quality" ? "bottom" : "top");
        [0, 0.25, 0.5, 0.75, 1].forEach((k, j) => el("rect", { x: j * 13, y: ly - 5, width: 11, height: 10, rx: 2.5, style: `fill:${mixK(hue, k)}` }, lg));
        const words = by === "quality"
          ? (strongEnd === "bottom" ? C.t("Stronger colour = higher quality: each step keeps the better part", "颜色越浓 = 质量越高：每一步留下更好的部分") : C.t("Stronger colour = less filtered: the first steps keep the most", "颜色越浓 = 筛得越少：前面的步骤留下的最多"))
          : (strongEnd === "top" ? C.t(`Stronger colour = more ${unit}`, `颜色越浓 = ${unit}越多`) : C.t(`Stronger colour = fewer ${unit}`, `颜色越浓 = ${unit}越少`));
        el("text", { x: 5 * 13 + 6, y: ly, class: "c2-flegt", "dominant-baseline": "central", text: words }, lg);
        lg.setAttribute("transform", `translate(${f2(-labW + 14)},0)`);
        c.fade(lg, { delay: 300, dur: 400 });
      }
      // hover previews a step (its block, the neck above it, its drop in full); the pinned card keeps it; Esc returns
      let locked = null;
      const light = (st) => {
        g.classList.toggle("lit", !!st);
        stages.forEach((x) => { const on = x === st; x.block.classList.toggle("on", on); if (x.neck) x.neck.classList.toggle("on", on);
          if (x.drop) { x.drop.classList.toggle("on", on); x.drop.firstChild.nodeValue = on ? x.full : x.rest; } });
      };
      stages.forEach((st) => {
        st.block.addEventListener("pointerenter", () => { if (!chart.pinState && !locked) light(st); });
        st.block.addEventListener("pointerleave", () => { if (!chart.pinState && !locked) light(null); });
      });
      chart._funnelPin = () => { const p = chart.pinState, st = p && p.node && stages.find((x) => x.block === p.node); locked = st || null; light(locked); };
      if (!chart._funnelSub) chart._funnelSub = chart.onPin(() => chart._funnelPin && chart._funnelPin());
      funnelHand(c, { g, stages, V, yOf, bh, step, label: (i) => L(sf(rows[i])), fmt: (v) => C.fmt(v, fm) });
    },
    csv: (chart) => [["step", "value"], ...(chart.data || []).map((d) => [acc(chart.spec.step, (r) => r.step)(d), acc(chart.spec.value, (r) => r.value)(d)])],
  };
  C.funnelGeometry = { neckSide, sideD, blockD, ramp: funnelRamp };
  C.register("funnel", typeFunnel);

  /* ================================================================ association measures for a correlation matrix (§11) */
  // Spearman ρ for two continuous fields, Cramér's V for two categories, the correlation ratio η for one of each.
  // fields: [{ k, t: "c" | "d" }]; returns { m: "spearman" | "cramer" | "eta", v, signed, n }
  const rank = (a) => { const ix = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length); for (let i = 0; i < ix.length;) { let j = i; while (j + 1 < ix.length && ix[j + 1][0] === ix[i][0]) j++; for (let k = i; k <= j; k++) r[ix[k][1]] = (i + j) / 2 + 1; i = j + 1; } return r; };
  const pearson = (x, y) => { const n = x.length, mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0; };
  function assoc(A, B, rows) {
    const n = rows.length, a = rows.map((r) => r[A.k]), b = rows.map((r) => r[B.k]);
    if (A.t === "c" && B.t === "c") return { m: "spearman", v: pearson(rank(a), rank(b)), signed: true, n };
    if (A.t === "d" && B.t === "d") { const la = [...new Set(a)], lb = [...new Set(b)], T = la.map((x) => lb.map((y) => a.filter((v, i) => v === x && b[i] === y).length)), R = T.map((r) => sum(r)), Cc = lb.map((_, j) => sum(T.map((r) => r[j]))); let chi = 0;
      T.forEach((r, i) => r.forEach((o, j) => { const e = (R[i] * Cc[j]) / n; if (e) chi += (o - e) ** 2 / e; })); const k = Math.min(la.length, lb.length) - 1; return { m: "cramer", v: k > 0 ? Math.sqrt(chi / (n * k)) : 0, signed: false, n }; }
    const [cat, nm] = A.t === "d" ? [a, b] : [b, a], mu = mean(nm); let ssb = 0;
    [...new Set(cat)].forEach((l) => { const g = nm.filter((_, i) => cat[i] === l); ssb += g.length * (mean(g) - mu) ** 2; });
    const sst = sum(nm.map((v) => (v - mu) ** 2)); return { m: "eta", v: sst ? Math.sqrt(ssb / sst) : 0, signed: false, n };
  }
  const MEASURE = { spearman: ["Spearman ρ", "Spearman ρ"], cramer: ["Cramér's V", "Cramér's V"], eta: ["correlation ratio η", "相关比 η"] };

  C.rel = { wireStyles, storeOf, SHAPES, SHAPE_ORDER, logoParts, marker, swatch, picker, styleLegend, rectSel, frontierOf, smoothStep, ols, hexbin, squarify, sankeyLayout, ribbonPath, assoc, MEASURE, rank, pearson };
})();
