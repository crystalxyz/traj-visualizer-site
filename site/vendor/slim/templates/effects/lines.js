/* Dotted lines and point markers: one family for every chart, timeline, graph and legend. No dependencies.
   SlimLines.line(pathEl, { style, color, to, width, speed })   draws a dotted / dashed style along an SVG path that is in
                                                                the DOM (the path itself becomes the guide); → { setSpeed, destroy }
   SlimLines.dot(parentG, x, y, { style, r, shape, color, state, ratio }) draws a point marker; → the <g>
   SlimLines.LINES, SlimLines.DOTS   the styles with their names; SlimLines.shapePath(shape, r)
   SlimLines.setSpeed(root, speed)    "still" | "slow" | "medium" for every line inside root
   SlimLines.hoverDrift(el)           lines inside el drift (slow) while it is hovered or focused; → undo
   SlimLines.swatch(color, { shape, r, style })   a legend swatch: the marker (r 3) in its own 16 px <svg>
   SlimLines.dotSVG(x, y, o)          the same marker as markup, for templates that build their SVG as a string
   SlimLines.legend(items, o)         the one legend as HTML: items [{ label, color, count, kind: "point" | "area", shape }];
                                      points and lines get the marker, areas a flat chip (references/lines.css .sl-legend)
   SlimLines.gradient(svg, a, b, from, to)        a userSpaceOnUse source → target gradient (J); → "url(#id)"
   The defaults live in two objects, so a change is one edit: SlimLines.PICK = { line: "J", dot: "B" },
   SlimLines.B (the B marker's proportions: ratio C of SlimLines.RATIOS; ratio "D" per call where it fits) and
   SlimLines.J (the J dash, width, period).
   Pages styled only in CSS use the same J numbers through --ln-j-dash and --ln-j-w (references/lines.css).
   Colours are tokens (pass var(--series-…) etc.). Lines are still by default; motion runs only while a line is on
   screen, never under reduced motion, and moves dots toward the target (source → target). */
(function (global) {
  const NS = "http://www.w3.org/2000/svg";
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") || document.documentElement.classList.contains("swap");
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const f = (v) => Math.round(v * 100) / 100;
  const SPEED = { still: 0, slow: 6, medium: 14 };   // px per second along the path
  let uid = 0;

  /* ---------------------------------------------------------------- shapes (soft corners) */
  function shapePath(shape, r) {
    if (shape === "square") { const a = r * 0.88, k = a * 0.35; return `M${f(-a + k)},${f(-a)}H${f(a - k)}Q${f(a)},${f(-a)} ${f(a)},${f(-a + k)}V${f(a - k)}Q${f(a)},${f(a)} ${f(a - k)},${f(a)}H${f(-a + k)}Q${f(-a)},${f(a)} ${f(-a)},${f(a - k)}V${f(-a + k)}Q${f(-a)},${f(-a)} ${f(-a + k)},${f(-a)}Z`; }
    if (shape === "diamond") { const a = r * 1.22, k = a * 0.28; return `M${f(-k)},${f(-a + k)}Q0,${f(-a)} ${f(k)},${f(-a + k)}L${f(a - k)},${f(-k)}Q${f(a)},0 ${f(a - k)},${f(k)}L${f(k)},${f(a - k)}Q0,${f(a)} ${f(-k)},${f(a - k)}L${f(-a + k)},${f(k)}Q${f(-a)},0 ${f(-a + k)},${f(-k)}Z`; }
    if (shape === "triangle") { const a = r * 1.25, k = 0.22, P = [[0, -a], [a * 0.95, a * 0.72], [-a * 0.95, a * 0.72]]; let d = "";
      P.forEach((p, i) => { const nx = P[(i + 1) % 3], pv = P[(i + 2) % 3], s1 = [p[0] + (pv[0] - p[0]) * k, p[1] + (pv[1] - p[1]) * k], e1 = [p[0] + (nx[0] - p[0]) * k, p[1] + (nx[1] - p[1]) * k]; d += (i ? "L" : "M") + f(s1[0]) + "," + f(s1[1]) + "Q" + f(p[0]) + "," + f(p[1]) + " " + f(e1[0]) + "," + f(e1[1]); });
      return d + "Z"; }
    if (shape === "pill") { const w = r * 1.45, h = r * 0.95; return `M${f(-w + h)},${f(-h)}H${f(w - h)}A${f(h)},${f(h)} 0 0 1 ${f(w - h)},${f(h)}H${f(-w + h)}A${f(h)},${f(h)} 0 0 1 ${f(-w + h)},${f(-h)}Z`; }
    return `M${f(-r)},0A${f(r)},${f(r)} 0 1 0 ${f(r)},0A${f(r)},${f(r)} 0 1 0 ${f(-r)},0Z`;
  }

  /* ---------------------------------------------------------------- point markers: layered, matte, calm */
  const mix = (c, p, base = "var(--paper)") => `color-mix(in srgb, ${c} ${typeof p === "number" ? p + "%" : p}, ${base})`;
  // the defaults (#/linestyle): gradient dots and the haloed point
  const PICK = { line: "J", dot: "B" };
  // B's proportions: core (× r), the paper ring and the halo (px beyond the core), and how strong the halo is
  // (× --ln-halo, which is 16% in light and 24% in dark). C is the default for every marker.
  // D is the one allowed variant: { ratio: "D" } where a paper ring would read as a white hole — markers on a tinted
  // tile, band or fill rather than on paper, and dense clouds of points with no line passing under them. Keep C
  // wherever a line runs under the marker (the paper ring is what keeps the line off the core).
  const RATIOS = {
    A: { name: "Small core, wide halo", zh: "小芯、宽光晕", core: 0.8, ring: 1.4, halo: 5.4, haloK: 0.8 },
    B: { name: "Balanced", zh: "均衡", core: 1, ring: 1.6, halo: 4.2, haloK: 1 },
    C: { name: "Big core, thin ring, faint halo", zh: "大芯、细环、淡光晕", core: 1.14, ring: 1.1, halo: 3, haloK: 0.7 },
    D: { name: "Halo only, no ring", zh: "只有光晕、没有纸环", core: 1, ring: 0, halo: 3.4, haloK: 1.35 },
    E: { name: "Ring-heavy", zh: "纸环为主", core: 0.88, ring: 2.6, halo: 4.6, haloK: 0.75 },
  };
  const B = Object.assign({}, RATIOS.C);
  const DOTS = {
    A: { name: "Current: hue shadow, ring, shine", zh: "现在：同色阴影、纸色环、高光" },
    B: { name: "Flat core, paper ring, soft halo", zh: "纯色芯、纸色环、淡光晕" },
    C: { name: "Flat core, offset print shadow", zh: "纯色芯、错位印影" },
    D: { name: "Two-tone: light body, deeper centre", zh: "双色：浅色身、深一点的芯" },
    E: { name: "Tinted ring", zh: "着色环" },
    F: { name: "Mini badge", zh: "小徽章" },
    G: { name: "Paper outline, navy drop", zh: "纸色描边、淡深蓝投影" },
    H: { name: "Lozenge for dense rows", zh: "密集行用的胶囊形" },
  };
  // state: "normal" | "hover" (grows 1.3×) | "pinned" (grows, a flat same-hue disc behind it with a paper gap)
  function dot(parent, x, y, o = {}) {
    const r = o.r || 3.8, st = o.style || "B", col = o.color || "var(--accent-fill)", state = o.state || "normal";
    const shape = st === "H" && (!o.shape || o.shape === "circle") ? "pill" : o.shape || "circle", P = (rr) => shapePath(shape, rr);
    const g = el("g", { class: `ln-dot ln-dot-${st}${state !== "normal" ? " is-" + state : ""}`, transform: `translate(${f(x)},${f(y)})`, style: `--ln-c:${col}` }, parent);
    if (state === "pinned") { el("path", { d: P(r * 1.3 + 6), style: `fill:${mix(col, 22, "transparent")}` }, g); el("path", { d: P(r * 1.3 + 3.2), style: "fill:var(--paper)" }, g); }
    const s = el("g", { class: "ln-dot-in", transform: state === "normal" ? null : "scale(1.3)" }, g);
    const p = (d, style, extra) => el("path", Object.assign({ d, style }, extra || {}), s);
    if (st === "A") {      // the current chartsA "layered" point, for reference: blurred hue shadow, paper ring, shining core
      p(P(r + 2.4), `fill:${col};opacity:.5`, { transform: "translate(.5,1.6)", filter: `url(#${blurDef(parent)})` });
      p(P(r + 1.9), "fill:var(--paper)"); p(P(r), `fill:url(#${shineDef(parent, col)})`);
    } else if (st === "B") { const q = (typeof o.ratio === "string" ? RATIOS[o.ratio] : o.ratio) || global.SlimLines.B, c = r * q.core;
      // with a paper ring the halo is opaque (mixed toward the paper), so two markers that touch occlude instead of
      // stacking two translucent hues; ratio D (no ring, for tinted grounds) keeps its one translucent halo
      // the halo mixes toward --ln-hb: the paper in light; in dark a deep step of the marker's own hue (lines.css), since
      // a warm hue mixed toward navy cancels to grey
      p(P(c + q.halo), `fill:${mix(col, `calc(var(--ln-halo, 16%) * ${q.haloK})`, q.ring ? "var(--ln-hb, var(--paper))" : "transparent")}`);
      p(P(c + (q.ring || 0.6)), q.ring ? "fill:var(--paper)" : `fill:${mix(col, `calc(var(--ln-halo, 16%) * ${q.haloK * 1.6})`)}`); p(P(c), `fill:${col}`); }
    else if (st === "C") { p(P(r + 1.6), `fill:${mix(col, 34, "transparent")}`, { transform: "translate(.9,1.3)" }); p(P(r + 1.6), "fill:var(--paper)"); p(P(r), `fill:${col}`); }
    else if (st === "D") { p(P(r + 2.2), "fill:var(--paper)"); p(P(r + 0.6), `fill:${mix(col, "var(--ln-body, 46%)")}`); p(P(Math.max(1.4, r * 0.56)), `fill:${col}`); }
    else if (st === "E") { p(P(r + 1.4), "fill:var(--paper)"); p(P(r - 0.2), `fill:${mix(col, "var(--ln-tint, 26%)")};stroke:${col};stroke-width:1.5`); }
    else if (st === "F") { p(P(r + 2.6), `fill:${mix(col, "var(--ln-disc, 22%)")}`); p(P(r * 0.66), `fill:${col}`); }
    else if (st === "G") { p(P(r + 1), "fill:color-mix(in srgb, var(--ink) 16%, transparent)", { transform: "translate(0,1.3)" }); p(P(r), `fill:${col};stroke:var(--paper);stroke-width:1.2`); }
    else { p(P(r + 1.5), "fill:var(--paper)"); p(P(r), `fill:${mix(col, 88)}`); }
    return g;
  }
  // per-SVG defs for the reference style (A) only; the matte styles need none
  const defsOf = (node) => { const svg = node.ownerSVGElement || node; let d = svg.querySelector(":scope > defs"); if (!d) { d = el("defs", {}, null); svg.insertBefore(d, svg.firstChild); } return d; };
  function blurDef(node) { const d = defsOf(node); let e = d.querySelector(".ln-blur"); if (!e) { e = el("filter", { id: "lnb" + ++uid, class: "ln-blur", x: "-60%", y: "-60%", width: "220%", height: "220%" }, d); el("feGaussianBlur", { stdDeviation: 1.5 }, e); } return e.id; }
  function shineDef(node, col) { const d = defsOf(node), key = "lns-" + col.replace(/[^a-z0-9]/gi, ""); let e = d.querySelector("." + key);
    if (!e) { e = el("radialGradient", { id: key + ++uid, class: key, cx: 0.36, cy: 0.3, r: 0.78 }, d); el("stop", { offset: 0, style: `stop-color:color-mix(in srgb, ${col} 42%, white)` }, e); el("stop", { offset: 0.55, style: `stop-color:${col}` }, e); el("stop", { offset: 1, style: `stop-color:${col}` }, e); }
    return e.id; }

  /* ---------------------------------------------------------------- dotted and dashed lines */
  const LINES = {
    A: { name: "Round dots, tuned", zh: "圆点（调整间距）" },
    B: { name: "Dots that taper toward the target", zh: "朝终点逐渐变小的点" },
    C: { name: "Dots that fade toward the target", zh: "朝终点逐渐变淡的点" },
    D: { name: "Short soft dashes", zh: "柔和短划" },
    E: { name: "Long dash and dot", zh: "长划加点" },
    F: { name: "Beads on a hairline", zh: "细线串珠" },
    G: { name: "Soft line with a travelling light", zh: "柔线加流动的光" },
    H: { name: "Double fine line", zh: "双细线" },
    I: { name: "Comet over faint dots", zh: "淡点上的彗星" },
    J: { name: "Dots in a source → target gradient", zh: "从起点到终点渐变的点" },
  };
  const live = new Set();
  let raf = 0, last = 0;
  // off-screen lines stop: their drifts pause and the sampled ones skip their frames
  const io = "IntersectionObserver" in global ? new IntersectionObserver((es) => es.forEach((e) => { const L = e.target.__ln; if (!L) return;
    L.visible = e.isIntersecting; if (L.visible && L.speed) kick(); }), { rootMargin: "80px" }) : null;
  // one ticker for every line, at most 25 frames a second: at drift speed a dot moves under half a pixel per frame,
  // and a dash offset animated per frame (CSS or WAAPI) repaints the whole SVG 60 times a second
  function tick(now) {
    raf = 0; if (last && now - last < 40) { raf = requestAnimationFrame(tick); return; }
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
    let any = false;
    live.forEach((L) => { if (!L.speed) return; any = true; if (L.visible !== false) L.frame(dt); });
    if (any) raf = requestAnimationFrame(tick); else last = 0;
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };

  // J: round dots, or short soft dashes (pattern: "dash") in the same source → target gradient
  const J = { dots: { array: ".1 6.5", width: 2.6, period: 6.6 }, dash: { array: "3.4 5.2", width: 2, period: 8.6 } };
  function gradient(svg, a, b, from, to) {
    const id = "lng" + ++uid, gr = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: f(a.x ?? a[0]), y1: f(a.y ?? a[1]), x2: f(b.x ?? b[0]), y2: f(b.y ?? b[1]) }, defsOf(svg));
    el("stop", { offset: 0, style: `stop-color:${from}` }, gr); el("stop", { offset: 1, style: `stop-color:${to}` }, gr);
    return `url(#${id})`;
  }
  const escH = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function legendSw(color, o = {}) { return o.kind === "area" ? `<i class="sl-chip" style="--c:${color}"></i>` : swatch(color, { shape: o.shape }).outerHTML; }
  function legend(items, o = {}) {
    return `<span class="sl-legend${o.cls ? " " + o.cls : ""}">${items.map((it) => `<span class="sl-li"${it.key != null ? ` data-k="${escH(it.key)}"` : ""}>${legendSw(it.color, it)}<span>${escH(it.label)}</span>${it.count != null ? `<b class="sl-n">${escH(it.count)}</b>` : ""}</span>`).join("")}</span>`;
  }
  function dotSVG(x, y, o = {}) { const g = el("g", {}, null); dot(g, x, y, o); return g.innerHTML; }
  function swatch(color, o = {}) {
    const z = o.size || 16, sv = el("svg", { class: "ln-sw", width: z, height: z, viewBox: `${-z / 2} ${-z / 2} ${z} ${z}`, "aria-hidden": "true" }, null);
    dot(sv, 0, 0, { style: o.style || PICK.dot, r: o.r || 3, shape: o.shape, color });
    return sv;
  }
  // o: { style, color, to (end colour, J), width, pattern ("dash": J as short dashes), speed: "still" | "slow" | "medium" }
  function line(path, o = {}) {
    const st = o.style || "A", col = o.color || "var(--accent-fill)", to = o.to || col, svg = path.ownerSVGElement;
    const L = path.getTotalLength(), g = el("g", { class: `ln ln-${st}` }, null);
    path.parentNode.insertBefore(g, path.nextSibling);
    path.setAttribute("class", (path.getAttribute("class") || "") + " ln-guide"); path.setAttribute("fill", "none"); path.style.stroke = "none";
    const d = path.getAttribute("d"), stroke = (attrs) => el("path", Object.assign({ d, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" }, attrs), g);
    const anims = [], inst = { speed: 0, visible: true, loop: null };
    // points along the path every pixel, read once: getPointAtLength is far too slow to call per frame
    let tab = null; const at = (s) => { if (!tab) { const n = Math.ceil(L); tab = new Float32Array(2 * n + 2); for (let i = 0; i <= n; i++) { const q = path.getPointAtLength(Math.min(L, i)); tab[2 * i] = q.x; tab[2 * i + 1] = q.y; } }
      const i = Math.min(Math.floor(s), Math.ceil(L) - 1), k = s - i; return { x: tab[2 * i] + (tab[2 * i + 2] - tab[2 * i]) * k, y: tab[2 * i + 1] + (tab[2 * i + 3] - tab[2 * i + 1]) * k }; };
    const drift = (node, period) => anims.push({ node, period });     // dash patterns drift by their own period
    let circles = null;
    const sample = (gap, fn) => { const n = Math.max(2, Math.floor(L / gap)); circles = []; for (let i = 0; i <= n; i++) circles.push(el("circle", fn(i / n), g)); return n; };
    const place = (phase, gap, fn) => { const n = circles.length - 1; for (let i = 0; i <= n; i++) { let s = i * gap + phase; if (s > L) s -= L; const t = s / L, p = at(s), c = circles[i]; c.setAttribute("cx", f(p.x)); c.setAttribute("cy", f(p.y)); fn(c, t); } };
    if (st === "A") { const n = stroke({ style: `stroke:${col}`, "stroke-width": o.width || 2.6, "stroke-dasharray": ".1 6.5" }); drift(n, 6.6); }
    else if (st === "D") { const n = stroke({ style: `stroke:${col}`, "stroke-width": 1.8, "stroke-dasharray": "4.5 5", opacity: 0.9 }); drift(n, 9.5); }
    else if (st === "E") { const n = stroke({ style: `stroke:${col}`, "stroke-width": 1.7, "stroke-dasharray": "10 4.2 .1 4.2", opacity: 0.9 }); drift(n, 18.5); }
    else if (st === "F") { stroke({ style: `stroke:${col}`, "stroke-width": 0.9, opacity: 0.4 }); const n = stroke({ style: `stroke:${col}`, "stroke-width": 3.2, "stroke-dasharray": ".1 11" }); drift(n, 11.1); }
    else if (st === "H") { stroke({ style: `stroke:${col}`, "stroke-width": 3.6, opacity: 0.8 }); stroke({ style: "stroke:var(--paper)", "stroke-width": 1.5 }); }
    else if (st === "G") { stroke({ style: `stroke:${col}`, "stroke-width": 1.6, opacity: 0.55 });
      const pulse = stroke({ class: "ln-pulse", style: `stroke:${mix(col, 70, "white")}`, "stroke-width": 2.6, "stroke-dasharray": `16 ${f(L + 40)}`, "stroke-dashoffset": f(16 - L * 0.45) });
      inst.pulse = { node: pulse, L }; }
    else if (st === "J") { const J = global.SlimLines.J, pt = J[o.pattern === "dash" ? "dash" : "dots"];
      const n = stroke({ stroke: gradient(svg, path.getPointAtLength(0), path.getPointAtLength(L), col, to), "stroke-width": o.width || pt.width, "stroke-dasharray": pt.array }); drift(n, pt.period); }
    else if (st === "B" || st === "C") { const gap = 7, rr = st === "B" ? (t) => 1.75 - t * 0.95 : () => 1.3, op = st === "C" ? (t) => 1 - t * 0.72 : () => 1;
      sample(gap, () => ({ r: 1.3, style: `fill:${col}` }));
      const set = (phase) => place(phase, gap, (c, t) => { c.setAttribute("r", f(rr(t))); c.setAttribute("opacity", f(op(t))); });
      let ph = 0; set(0); inst.loop = (dt) => { ph = (ph + inst.speed * dt) % gap; set(ph); }; }
    else if (st === "I") { const base = stroke({ style: `stroke:${col}`, "stroke-width": 1.5, "stroke-dasharray": ".1 5.5", opacity: 0.4 }); drift(base, 5.6);
      const K = 7, gap = 5; circles = []; for (let i = 0; i < K; i++) circles.push(el("circle", { r: f(2.3 - i * 0.24), style: `fill:${col}`, opacity: f(1 - i / K) }, g));
      const set = (head) => circles.forEach((c, i) => { let s = head - i * gap; if (s < 0) s += L; const p = at(s); c.setAttribute("cx", f(p.x)); c.setAttribute("cy", f(p.y)); });
      let head = L * 0.62; set(head); inst.loop = (dt) => { head = (head + inst.speed * 4 * dt) % L; set(head); }; }
    let off = 0, pul = 0;
    inst.frame = (dt) => {
      off += inst.speed * dt; anims.forEach(({ node, period }) => node.setAttribute("stroke-dashoffset", f(-(off % period))));
      if (inst.pulse) { const { node, L: len } = inst.pulse; pul = (pul + inst.speed * 6 * dt) % (len + 40); node.setAttribute("stroke-dashoffset", f(16 - pul)); }
      if (inst.loop) inst.loop(dt);
    };
    const moves = anims.length || st === "G" || inst.loop;
    inst.setSpeed = (sp) => { const was = inst.speed > 0; inst.speed = reduced() ? 0 : SPEED[sp] ?? 0;
      if (moves && was !== inst.speed > 0) { svg.__lnLive = (svg.__lnLive || 0) + (was ? -1 : 1); svg.classList.toggle("ln-live", svg.__lnLive > 0); }
      if (inst.speed && moves) kick(); };
    inst.destroy = () => { inst.setSpeed("still"); live.delete(inst); if (io) io.unobserve(g); g.remove(); path.style.stroke = ""; };
    g.__ln = inst; if (io) io.observe(g); live.add(inst); g.__inst = inst;
    inst.setSpeed(o.speed || "still");
    return inst;
  }
  function setSpeed(root, sp) { root.querySelectorAll(".ln").forEach((g) => g.__inst && g.__inst.setSpeed(sp)); }
  // the default: lines stay still and drift only while the reader is on them (a hovered chart, a highlighted relation);
  // every drifting line costs paint each frame, so a page never has many moving at once
  function hoverDrift(el, sp = "slow") {
    const on = () => setSpeed(el, sp), off = () => setSpeed(el, "still");
    el.addEventListener("pointerenter", on); el.addEventListener("pointerleave", off); el.addEventListener("focusin", on); el.addEventListener("focusout", off);
    return () => { off(); el.removeEventListener("pointerenter", on); el.removeEventListener("pointerleave", off); el.removeEventListener("focusin", on); el.removeEventListener("focusout", off); };
  }

  global.SlimLines = { line, dot, dotSVG, legend, legendSw, shapePath, setSpeed, hoverDrift, swatch, gradient, LINES, DOTS, SPEED, PICK, RATIOS, B, J };
})(window);
