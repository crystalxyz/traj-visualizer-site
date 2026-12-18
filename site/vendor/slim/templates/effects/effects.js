/* Effects helpers for references/effects.css. No dependencies.
   SlimFx.pointerWash(el, {follow})   a soft glow that follows the pointer inside a .fx-wash (the default wash)
   SlimFx.tilt(el, {max})   a .fx-sem.tilt block leans toward the pointer
   SlimFx.curve(host, opts) small shaded-curve chart (demo for the chart library: monotone or bump curve, shade,
                            draw-in, optional breathing shade, gliding crosshair)
   SlimFx.monotonePath(pts), SlimFx.bumpPath(pts)   SVG path strings for [[x, y], …]
   SlimFx.auto(root)        binds the pointer washes and .fx-sem.tilt inside root, and pauses loops off screen
   SlimFx.cards({cards, panels})   .fx-card / .fx-glow (and these selectors) lift and glow in their own colour
   SlimFx.keepLoops(root) / resumeLoops(root)   around hiding and showing root: infinite loops carry on where they stood
   Every helper reads the pointer, writes once per animation frame, moves things with transform, and does nothing
   (or draws the final state) under prefers-reduced-motion. */
(function (global) {
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") || document.documentElement.classList.contains("swap");
  const f = (n) => Math.round(n * 10) / 10;
  const GLIDE = "cubic-bezier(.22,.8,.24,1)", SPRING = "cubic-bezier(.34,1.56,.64,1)";

  function pointerWash(el, o = {}) {
    if (reduced()) return { destroy() {} };
    let spot = el.querySelector(":scope > .fx-spot");
    if (!spot) { spot = document.createElement("i"); spot.className = "fx-spot"; el.prepend(spot); }
    const lag = o.lag ?? 0.14;   // share of the remaining distance covered each frame: lower = softer follow
    let r = null, tx = 0, ty = 0, x = 0, y = 0, raf = 0;
    const step = () => {
      x += (tx - x) * lag; y += (ty - y) * lag;
      spot.style.transform = `translate(${f(x)}px, ${f(y)}px)`;
      raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.6 ? requestAnimationFrame(step) : 0;
    };
    // o.follow: listen on another element (a page behind which a fixed backdrop sits); the spot still moves in el
    const src = o.follow || el;
    const enter = (e) => { r = el.getBoundingClientRect(); x = tx = e.clientX - r.left; y = ty = e.clientY - r.top; step(); el.classList.add("on"); };
    const move = (e) => { if (!r) enter(e); tx = e.clientX - r.left; ty = e.clientY - r.top; if (!raf) raf = requestAnimationFrame(step); };
    const leave = () => { r = null; el.classList.remove("on"); };
    src.addEventListener("pointerenter", enter); src.addEventListener("pointermove", move); src.addEventListener("pointerleave", leave);
    return { destroy() { cancelAnimationFrame(raf); src.removeEventListener("pointerenter", enter); src.removeEventListener("pointermove", move); src.removeEventListener("pointerleave", leave); spot.remove(); } };
  }

  function tilt(el, o = {}) {
    if (reduced()) return { destroy() {} };
    const max = o.max ?? 4, lift = o.lift ?? 3;
    let sheen = el.querySelector(":scope > .fx-sheen");
    if (!sheen) { sheen = document.createElement("i"); sheen.className = "fx-sheen"; el.append(sheen); }
    let r = null, px = 0, py = 0, raf = 0;
    const write = () => {
      raf = 0; if (!r) return;
      const dx = px / r.width - 0.5, dy = py / r.height - 0.5;
      el.style.transform = `perspective(700px) rotateX(${f(-dy * max * 2)}deg) rotateY(${f(dx * max * 2)}deg) translateY(-${lift}px) scale(1.02)`;
      sheen.style.transform = `translate(${f(px)}px, ${f(py)}px)`;
    };
    const move = (e) => { if (!r) { r = el.getBoundingClientRect(); el.classList.add("tilting"); } px = e.clientX - r.left; py = e.clientY - r.top; if (!raf) raf = requestAnimationFrame(write); };
    const leave = () => { r = null; cancelAnimationFrame(raf); raf = 0; el.classList.remove("tilting"); el.style.transform = ""; };
    el.addEventListener("pointermove", move); el.addEventListener("pointerleave", leave);
    return { destroy() { leave(); el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); sheen.remove(); } };
  }

  /* ---------- curves ---------- */
  // monotone cubic (Fritsch–Carlson, the same tangents as d3.curveMonotoneX): never overshoots between points
  function monotonePath(p) {
    const n = p.length; if (!n) return ""; if (n === 1) return `M${f(p[0][0])},${f(p[0][1])}`;
    const h = [], s = [], t = new Array(n);
    for (let i = 0; i < n - 1; i++) { h[i] = p[i + 1][0] - p[i][0]; s[i] = h[i] ? (p[i + 1][1] - p[i][1]) / h[i] : 0; }
    for (let i = 1; i < n - 1; i++) {
      const q = (s[i - 1] * h[i] + s[i] * h[i - 1]) / (h[i - 1] + h[i]);
      t[i] = (Math.sign(s[i - 1]) + Math.sign(s[i])) * Math.min(Math.abs(s[i - 1]), Math.abs(s[i]), 0.5 * Math.abs(q)) || 0;
    }
    t[0] = n > 2 ? (3 * s[0] - t[1]) / 2 : s[0]; t[n - 1] = n > 2 ? (3 * s[n - 2] - t[n - 2]) / 2 : s[0];
    let d = `M${f(p[0][0])},${f(p[0][1])}`;
    for (let i = 0; i < n - 1; i++) {
      const k = h[i] / 3;
      d += `C${f(p[i][0] + k)},${f(p[i][1] + k * t[i])} ${f(p[i + 1][0] - k)},${f(p[i + 1][1] - k * t[i + 1])} ${f(p[i + 1][0])},${f(p[i + 1][1])}`;
    }
    return d;
  }
  // the bump curve: both control points at the midpoint x, so the line is flat at every point (d3.curveBumpX)
  function bumpPath(p) {
    if (!p.length) return "";
    let d = `M${f(p[0][0])},${f(p[0][1])}`;
    for (let i = 0; i < p.length - 1; i++) { const m = (p[i][0] + p[i + 1][0]) / 2; d += `C${f(m)},${f(p[i][1])} ${f(m)},${f(p[i + 1][1])} ${f(p[i + 1][0])},${f(p[i + 1][1])}`; }
    return d;
  }
  // about three gridlines at round steps (1, 2, 5 × 10ⁿ), so counts get whole-number ticks
  const niceStep = (v) => { const raw = (v || 1) / 3, e = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e; };

  let uid = 0;
  /* opts: { series: [{ name, values: [n…], fill: "var(--series-1)" }], labels: [x label…], curve: "monotone" | "bump",
             drawIn: true, breathe: false, readout: element (default: none), base: (i) => text for the readout,
             t: (en, zh) => text, height } */
  function curve(host, opts) {
    const o = Object.assign({ curve: "monotone", drawIn: true, breathe: false }, opts);
    const id = "fxc" + ++uid;
    host.classList.add("fx-curve");
    let drawn = false, idx = -1, W = 0, H = 0, geo = null, rT = 0;

    function draw(animate) {
      W = Math.max(240, host.clientWidth); H = Math.max(160, o.height || host.clientHeight || 200);
      const pad = { t: 12, r: 14, b: 24, l: 34 }, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
      const n = o.labels.length, top = Math.max(1, ...o.series.flatMap((s) => s.values)), step = niceStep(top), max = Math.ceil(top / step) * step;
      const X = (i) => pad.l + (n > 1 ? (i / (n - 1)) * iw : iw / 2), Y = (v) => pad.t + ih - (v / max) * ih;
      const mk = o.curve === "bump" ? bumpPath : monotonePath;
      const ticks = []; for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
      geo = { X, Y, pad, ih, n };
      // the shades live in their own SVG layer under the chart, so the optional breathing animates the opacity of one
      // HTML element (composited) instead of restyling SVG paths on the main thread every frame
      host.innerHTML = `<svg class="fx-sl${o.breathe ? " breathe" : ""}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
        <defs>${o.series.map((s, k) => `<linearGradient id="${id}g${k}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style="stop-color:${s.fill};stop-opacity:var(--fx-shade-a)"/><stop offset=".55" style="stop-color:${s.fill};stop-opacity:calc(var(--fx-shade-a) / 3)"/><stop offset="1" style="stop-color:${s.fill};stop-opacity:0"/></linearGradient>`).join("")}
          <clipPath id="${id}c"><rect class="rv" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>
        <g class="shades" clip-path="url(#${id}c)">${o.series.map((s, k) => { const pts = s.values.map((v, i) => [X(i), Y(v)]);
          return `<path class="shade" data-k="${k}" d="${mk(pts)}L${f(X(n - 1))},${f(Y(0))}L${f(X(0))},${f(Y(0))}Z" fill="url(#${id}g${k})"/>`; }).join("")}</g></svg>
        <svg class="fx-main" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${o.label || "Trend"}">
        <g class="grid">${ticks.map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${f(Y(v))}" y2="${f(Y(v))}"/><text x="${pad.l - 8}" y="${f(Y(v)) + 4}" text-anchor="end">${+v.toFixed(1)}</text>`).join("")}</g>
        <g class="ax"><text x="${pad.l}" y="${H - 6}">${o.labels[0]}</text><text x="${W - pad.r}" y="${H - 6}" text-anchor="end">${o.labels[n - 1]}</text></g>
        <g class="lines">${o.series.map((s, k) => `<path class="line" data-k="${k}" pathLength="1" d="${mk(s.values.map((v, i) => [X(i), Y(v)]))}" style="stroke:${s.fill}"/>`).join("")}</g>
        <g class="xh"><line x1="0" x2="0" y1="${pad.t}" y2="${pad.t + ih}"/>${o.series.map((s, k) => `<g class="pt" data-k="${k}"><circle class="halo" r="11" style="fill:${s.fill}"/><circle class="dot" r="4.5" style="fill:${s.fill}"/></g>`).join("")}</g>
        <rect class="hit" x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}"/></svg>`;
      const svg = host.querySelector(".fx-main"), sl = host.querySelector(".fx-sl");
      host.classList.toggle("pre", animate === "pre");
      if (animate && animate !== "pre" && !reduced()) {
        const ease = GLIDE, dur = 1100;
        svg.querySelectorAll(".line").forEach((l) => l.animate([{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], { duration: dur, easing: ease }));
        sl.querySelector(".rv").animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: dur, easing: ease });
        sl.querySelector(".shades").animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: dur + 200, easing: ease });
      }
      const hit = svg.querySelector(".hit"), xh = svg.querySelector(".xh");
      hit.addEventListener("pointermove", (e) => {
        const r = svg.getBoundingClientRect(), i = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left - pad.l) / iw)) * (n - 1));
        if (i === idx) return; idx = i;
        const first = !svg.classList.contains("on");
        if (first) xh.classList.add("jump");
        xh.style.transform = `translateX(${f(X(i))}px)`;
        xh.querySelectorAll(".pt").forEach((g) => (g.style.transform = `translateY(${f(Y(o.series[g.dataset.k].values[i]))}px)`));
        if (first) { svg.classList.add("on"); requestAnimationFrame(() => requestAnimationFrame(() => xh.classList.remove("jump"))); }
        if (o.readout) o.readout.innerHTML = o.base ? o.base(i) : `<b>${o.series.map((s) => s.values[i]).join(" · ")}</b> · ${o.labels[i]}`;
      });
      hit.addEventListener("pointerleave", () => { svg.classList.remove("on"); idx = -1; if (o.readout) o.readout.innerHTML = o.rest || ""; });
    }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting && e.intersectionRatio >= 0.35) && !drawn) { drawn = true; draw(o.drawIn); io.disconnect(); } }, { threshold: [0, 0.35, 1] });
    draw(o.drawIn && !reduced() ? "pre" : false); io.observe(host);
    let lw = host.clientWidth, lh = host.clientHeight;
    const ro = new ResizeObserver(() => { clearTimeout(rT); rT = setTimeout(() => { if (host.clientWidth === lw && host.clientHeight === lh) return; lw = host.clientWidth; lh = host.clientHeight; draw(drawn || !o.drawIn || reduced() ? false : "pre"); }, 140); });
    ro.observe(host);
    return {
      replay() { draw(true); },
      set(next) { Object.assign(o, next); draw(false); },
      destroy() { io.disconnect(); ro.disconnect(); host.innerHTML = ""; },
    };
  }

  /* ---------- ambient motion holds still while the reader drags or resizes, and while it is off screen ----------
     Each running ambient loop restyles its own layer every frame, and during a drag that work competes with the drag
     (gallery, CPU ×4: ~250 ms of style work per panel drag with the washes running, 68 ms with them paused).
     The pause is a class on each effect element, never on <body>; pause()/play() from script would take the
     animations away from CSS for good, and the off-screen pause would stop working. */
  const FXSEL = ".fx-wash, .fx-feature, .fx-curve";
  function hold(on) { document.querySelectorAll(FXSEL).forEach((el) => el.classList.toggle("fx-hold", on)); }
  (function holdDuringDrags() {
    let x0 = 0, y0 = 0, down = false, on = false;
    addEventListener("pointerdown", (e) => { down = true; on = false; x0 = e.clientX; y0 = e.clientY; }, true);
    addEventListener("pointermove", (e) => { if (down && !on && e.buttons && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 6) { on = true; hold(true); } }, { capture: true, passive: true });
    const up = () => { down = false; if (on) { on = false; hold(false); } };
    addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
  })();
  const offIO = "IntersectionObserver" in global ? new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("fx-off", !e.isIntersecting)), { rootMargin: "60px" }) : null;
  function pauseOffscreen(root = document) { if (offIO) root.querySelectorAll(FXSEL).forEach((el) => offIO.observe(el)); }

  /* Loops that carry on. display: none (a page or block hidden and shown again) restarts every CSS animation from 0, so
     a sway, a breathing dot or a shimmer would snap back. keepLoops(root) notes where each infinite CSS loop inside root
     stands and pauses running script loops: call it just before hiding root. resumeLoops(root) right after showing it
     (in the same task, before a frame is painted) puts each loop back where it stood. CSS loops only get currentTime
     written: play() / pause() would take them away from CSS (and from the off-screen pause) for good.
     key(el) → a stable name (e.g. el => el.dataset.id) keeps phases by name instead, for a redraw that re-creates the
     looping elements: keepLoops(layer, key) before clearing it, resumeLoops(layer, key) once it is built again. */
  const LOOPS = new WeakMap(), NAMED = new WeakMap(), HELD = new WeakMap();
  const loopsIn = (root) => (root.getAnimations ? root.getAnimations({ subtree: true }) : []).filter((a) => a.effect && a.effect.target && a.effect.getComputedTiming().endTime === Infinity);
  const isCSS = (a) => global.CSSAnimation && a instanceof CSSAnimation;
  const loopKey = (a) => (a.effect.pseudoElement || "") + "|" + a.animationName;
  function keepLoops(root, key) {
    const held = [], named = key && (NAMED.get(root) || new Map());
    loopsIn(root).forEach((a) => {
      if (!isCSS(a)) { if (a.playState === "running") { a.pause(); held.push(a); } return; }
      if (a.currentTime == null) return;
      const t = a.effect.target;
      if (named) { const k = key(t); if (k != null) named.set(k + "|" + loopKey(a), a.currentTime); return; }
      let m = LOOPS.get(t); if (!m) LOOPS.set(t, (m = new Map())); m.set(loopKey(a), a.currentTime);
    });
    if (named) NAMED.set(root, named);
    if (held.length) HELD.set(root, held);
  }
  function resumeLoops(root, key) {
    const named = key && NAMED.get(root);
    loopsIn(root).forEach((a) => {
      if (!isCSS(a)) return;
      const t = a.effect.target, v = named ? named.get(key(t) + "|" + loopKey(a)) : LOOPS.has(t) ? LOOPS.get(t).get(loopKey(a)) : null;
      if (v != null) a.currentTime = v;
    });
    (HELD.get(root) || []).forEach((a) => { if (a.playState === "paused") a.play(); }); HELD.delete(root);
  }

  function auto(root = document) {
    const out = [];
    // the default wash (a bare .fx-wash, or .pointer) follows the pointer; a fixed page backdrop follows it over the whole page
    root.querySelectorAll('[data-fx="pointer"], .fx-wash.pointer, .fx-wash:not(.drift, .tide, .turn, .still)').forEach((el) =>
      out.push(pointerWash(el, el.classList.contains("fx-backdrop") ? { follow: document.documentElement } : {})));
    root.querySelectorAll(".fx-sem.tilt").forEach((el) => out.push(tilt(el)));
    pauseOffscreen(root);
    return { destroy() { out.forEach((x) => x.destroy()); } };
  }

  /* ---------- cards: lift and a glow in the card's own colour (effects.css §3b) ----------
     SlimFx.cards({ cards: [selector…], panels: [selector…] }) adds selectors to .fx-card / .fx-glow; call it any time.
     One capture pointermove for the page, read in the next animation frame. A card is set up the first time the
     pointer reaches it (classes, glow layer, composed transition) and its colour is resolved on every enter. */
  const CARDS = [".fx-card"], PANELS = [".fx-glow"], SKIP = ".fx-sem, .fx-feature, [data-fx='none']";
  let cardSel = CARDS.join(","), panelSel = PANELS.join(","), bound = false;
  const GLOW_BG = "radial-gradient(var(--fx-glow-r, 360px) circle at var(--mx, 50%) var(--my, 30%), var(--fx-gl), transparent 68%)";
  const OURS = `translate .22s ${SPRING}, box-shadow .22s ${GLIDE}, --fx-ga .28s ${GLIDE}`;
  let probe = null;
  // chroma of any computed colour (rgb, color(srgb), oklch, oklab), or -1 when (nearly) transparent
  function chroma(css) {
    if (!css || css === "none" || css === "transparent") return -1;
    const n = (css.match(/-?[\d.]+(e-?\d+)?%?/g) || []).map((x) => parseFloat(x) / (x.endsWith("%") ? 100 : 1));
    const a = /\/|rgba|,\s*[\d.]+\s*\)$/.test(css) && n.length >= 4 ? n[3] : 1;
    if (a < 0.25) return -1;
    if (css.startsWith("oklch")) return n[1] * 2.5;           // on the rgb max − min scale below (a clear pastel ≈ .25)
    if (css.startsWith("oklab")) return Math.hypot(n[1], n[2]) * 2.5;
    const k = css.startsWith("color(") ? 1 : 255, [r, g, b] = n.slice(0, 3).map((v) => v / k);
    return Math.max(r, g, b) - Math.min(r, g, b);
  }
  function asColour(v) {
    if (!probe) { probe = document.createElement("i"); probe.style.display = "none"; }
    if (!probe.isConnected) document.documentElement.append(probe);
    probe.style.color = ""; probe.style.color = v;
    return probe.style.color ? getComputedStyle(probe).color : "";
  }
  const VARS = ["--card-accent", "--co-c", "--c", "--tint", "--hue", "--cat", "--sw", "--col", "--clr", "--color", "--accent-c"];
  // verdict and status words a card may carry as data (data-f="Accept") or as a class (.vt.reject, .ok)
  const WORDS = [[/^(accept(ed)?|pass(ed|ing)?|ok|done|success|good|met)$/i, "--v-accept"], [/^(revise|revision|review|warn(ing)?|partial|pending|at-risk)$/i, "--v-revise"],
    [/^(reject(ed)?|fail(ed|ing)?|error|bad|blocked|missed)$/i, "--v-reject"], [/^disagree(ment)?$/i, "--v-disagree"]];
  const verdict = (v) => { v = String(v || "").trim(); for (const [re, tok] of WORDS) if (re.test(v)) return `var(${tok})`; return ""; };
  function colourOf(el) {
    const ds = el.dataset;
    if (ds.fxC) return ds.fxC;
    if (ds.series) return `var(--series-${ds.series})`;
    for (const k of ["verdict", "status", "state", "v", "f", "k", "kind", "value"]) { const c = verdict(ds[k]); if (c) return c; }
    for (const k of el.classList) { const c = verdict(k); if (c) return c; }
    const cs = getComputedStyle(el), pcs = el.parentElement ? getComputedStyle(el.parentElement) : null;
    const names = new Set(VARS);
    for (let i = 0; i < el.style.length; i++) if (el.style[i].startsWith("--") && !el.style[i].startsWith("--fx-")) names.add(el.style[i]);
    for (const p of names) {
      const v = cs.getPropertyValue(p).trim();
      if (!v || (pcs && pcs.getPropertyValue(p).trim() === v && !el.style.getPropertyValue(p))) continue;
      const c = asColour(v); if (chroma(c) >= 0.06) return c;
    }
    // the first small swatch, dot, verdict or status chip, or icon tile inside the card; the theme's grounds (paper steps, wash) are not
    // meaning colours, though dark navy paper looks saturated by this measure
    const rgb = (c) => { const n = (c.match(/[\d.]+/g) || []).map(Number); return c.startsWith("color(") ? n.slice(0, 3).map((v) => v * 255) : n.slice(0, 3); };
    const grounds = ["--paper", "--paper-2", "--paper-3", "--wash", "--bg"].map((v) => cs.getPropertyValue(v).trim()).filter(Boolean).map(asColour)
      .concat(cs.backgroundColor, pcs ? pcs.backgroundColor : "").filter(Boolean).map(rgb);
    const ground = (c) => { const a = rgb(c); return grounds.some((g) => Math.abs(g[0] - a[0]) + Math.abs(g[1] - a[1]) + Math.abs(g[2] - a[2]) < 30); };
    const meaning = (c, k) => chroma(c) >= k && !ground(c);
    const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT); let seen = 0, node;
    while ((node = w.nextNode()) && seen++ < 90) {
      const r = node.getBoundingClientRect(); if (!r.width || !((r.width <= 44 && r.height <= 44) || (r.height <= 30 && r.width <= 180))) continue;
      const s = getComputedStyle(node);
      const c = node instanceof SVGElement ? s.fill : s.backgroundColor;
      if (meaning(c, 0.08)) return c;
    }
    if (parseFloat(cs.borderLeftWidth) >= 2 && meaning(cs.borderLeftColor, 0.08)) return cs.borderLeftColor;
    grounds.splice(-2);   // the card's own tint counts, unless it is plain paper
    if (meaning(cs.backgroundColor, 0.05)) return cs.backgroundColor;
    return "";
  }
  function setup(el, panel) {
    if (el._fxc) return el._fxc;
    const cs = getComputedStyle(el), f = (el._fxc = {});
    el.classList.add(panel ? "fx-glow" : "fx-card");
    let positioned = cs.position !== "static";
    if (!positioned && !panel) {
      // making the card a containing block must not re-anchor anything inside it that is placed against an outer box
      const outer = [...el.querySelectorAll("*")].slice(0, 300).some((d) => { const p = getComputedStyle(d).position; return (p === "absolute") && d.offsetParent && !el.contains(d.offsetParent); });
      if (!outer) { el.classList.add("fx-rel"); positioned = true; }
    }
    if (cs.backgroundImage === "none") el.style.backgroundImage = GLOW_BG;
    else if (!panel && positioned && getComputedStyle(el, "::before").content === "none") el.classList.add("fx-pb");
    if (panel) { el.style.transition = (cs.transition && !/^all 0s/.test(cs.transition) ? cs.transition + ", " : "") + `--fx-ga .28s ${GLIDE}`; return f; }
    // set up while already hovered, so cs.transform may be the card's own hover lift; only placed cards (absolute,
    // fixed) keep a transform of their own
    if (cs.transform === "none" || !/absolute|fixed/.test(cs.position)) el.classList.add("fx-tn");
    if (positioned && cs.zIndex === "auto") el.classList.add("fx-z");
    if (positioned && getComputedStyle(el, "::after").content === "none") el.classList.add("fx-pad");
    el.style.transition = (cs.transition && !/^all 0s/.test(cs.transition) ? cs.transition + ", " : "") + OURS;
    return f;
  }
  function enter(el, panel) {
    setup(el, panel);
    if (!el.style.getPropertyValue("--fx-c")) {
      const c = colourOf(el);
      if (c) { el.style.setProperty("--fx-auto", c); el.classList.remove("fx-n"); } else { el.style.removeProperty("--fx-auto"); el.classList.add("fx-n"); }
    }
    // a card the size of a panel (a theme or page preview) glows like one and does not lift
    if (!panel) { const r = el.getBoundingClientRect(); el.classList.toggle("fx-big", r.width > 560 && r.height > 420); }
    if (!panel) { const sh = getComputedStyle(el).boxShadow; el.style.setProperty("--fx-rest-sh", sh && sh !== "none" ? sh : "0 0 #0000"); }
    if (reduced()) { el.style.setProperty("--mx", "50%"); el.style.setProperty("--my", "30%"); }
    el.classList.add("fx-on");
  }
  function leave(el) { if (!el) return; el.classList.remove("fx-on"); if (el.classList.contains("lean")) el.style.transform = ""; }
  function restOf(el) {
    const r = el.getBoundingClientRect(), t = getComputedStyle(el).translate, ty = t && t !== "none" ? parseFloat(t.split(" ")[1] || 0) || 0 : 0;
    return { l: r.left, t: r.top - ty, r: r.right, b: r.bottom - ty };
  }
  let cur = null, curP = null, rest = null, lx = 0, ly = 0, tgt = null, raf = 0;
  // a card answers a little before the pointer reaches it (NEAR px), without taking the pointer from the element under it
  const NEAR = 8, PROBES = [[NEAR, 0], [-NEAR, 0], [0, NEAR], [0, -NEAR], [6, 6], [-6, 6], [6, -6], [-6, -6]];
  const inside = (b, x, y, m = 0) => b && x >= b.l - m && x <= b.r + m && y >= b.t - m && y <= b.b + m;
  function near(x, y) {
    let best = null, bd = NEAR + 0.5;
    for (const [dx, dy] of PROBES) {
      const e = document.elementFromPoint(x + dx, y + dy), k = e && e.closest ? e.closest(cardSel) : null;
      if (!k || k === best || k.matches(SKIP)) continue;
      const r = k.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  function frame() {
    raf = 0;
    if (!tgt || !tgt.isConnected) tgt = document.elementFromPoint(lx, ly);
    const t = tgt && tgt.closest ? tgt : null;
    let c = t ? t.closest(cardSel) : null;
    if (c && c.matches(SKIP)) c = null;
    if (cur && c !== cur && cur.isConnected && inside(rest, lx, ly, NEAR) && (!c || c.contains(cur))) c = cur;
    if (!c && !reduced()) c = near(lx, ly);
    if (c !== cur) { leave(cur); cur = c; rest = null; if (c) enter(c, false); }
    let p = t ? t.closest(panelSel) : null;
    if (p && p.matches(SKIP)) p = null;
    if (p !== curP) { leave(curP); curP = p; if (p) enter(p, true); }
    if (reduced()) return;
    if (cur) {
      if (!rest) rest = restOf(cur);
      const x = lx - rest.l, y = ly - rest.t;
      cur.style.setProperty("--mx", f(x) + "px"); cur.style.setProperty("--my", f(y) + "px");
      if (cur.classList.contains("lean") && cur.classList.contains("fx-tn")) {
        // at most 1.2° to each side on a 320 px card, less on wider ones (a wide card's far edge would rise visibly)
        const w = rest.r - rest.l, h = rest.b - rest.t, dx = x / w - 0.5, dy = y / h - 0.5;
        cur.style.transform = `perspective(900px) rotateX(${f(-dy * 2.4 * Math.min(1, 160 / h))}deg) rotateY(${f(dx * 2.4 * Math.min(1, 320 / w))}deg)`;
      }
    }
    if (curP) { const r = curP.getBoundingClientRect(); curP.style.setProperty("--mx", f(lx - r.left) + "px"); curP.style.setProperty("--my", f(ly - r.top) + "px"); }
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function cards(o = {}) {
    (o.cards || []).forEach((s) => CARDS.includes(s) || CARDS.push(s));
    (o.panels || []).forEach((s) => PANELS.includes(s) || PANELS.push(s));
    cardSel = CARDS.join(","); panelSel = PANELS.join(",");
    if (bound) return; bound = true;
    addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; lx = e.clientX; ly = e.clientY; tgt = e.target; kick(); }, { capture: true, passive: true });
    addEventListener("scroll", () => { if (cur || curP) { rest = null; tgt = null; kick(); } }, { capture: true, passive: true });
    document.addEventListener("pointerout", (e) => { if (!e.relatedTarget) { leave(cur); leave(curP); cur = curP = null; } });
    addEventListener("blur", () => { leave(cur); leave(curP); cur = curP = null; });
  }

  global.SlimFx = { pointerWash, tilt, curve, monotonePath, bumpPath, auto, hold, pauseOffscreen, keepLoops, resumeLoops, reduced, cards, cardSelector: () => cardSel, panelSelector: () => panelSel, GLIDE, SPRING };
  cards();
})(window);

/* SlimCells: one corner and one hover for every rows × columns view of coloured cells (heatmap, number matrix, score
   cells in a sheet, calendar, item matrix; tokens.css "cells", references/effects.css "cells").
     SlimCells.r(w, h)           corner radius in px for a w × h cell (--cell-r-k of the shorter side, --cell-r-min…max)
     SlimCells.hover(field, o)   one highlight layer inside `field`, the positioned element that holds the cells:
       cells      selector of the cells inside field
       key(c)     a stable key, so a redraw keeps the lock (default: data-k, else data-r + data-c)
       fill(c), text(c), ink(c), font(c)   what the lifted cell shows (default: the cell's own colour, text and font;
                  text: null writes nothing)
       rect(c)    the cell's box in client px (default: its bounding box); skip(c): a cell that takes no hover
       shape(c)   "round" (a circle), or SVG markup drawn as the face (item-matrix shapes); default a rounded tile
       cross      dim the cells outside the hovered one's row and column; grid() their box in client px (default:
                  every cell), gridR the field's outer corner
       labels(c)  the row and column labels to light
       lock       "self": a click locks the cell, a click on it again, an empty click or Esc returns; "host": the
                  view calls lock / unlock (a chart's pinned card); "none"
       onLock(c | null), onHover(c | null), glow (false: a small shadow only), lift (a scale or () => scale; --cell-lift)
     returns { lock(c), unlock(), refresh(), hide(), destroy(), locked, layer }
   The layer glides from cell to cell (transform and opacity, --cell-glide) instead of every cell animating on its
   own, so a fast pointer never sets cells twitching and nothing in the view moves; the value blooms only when the
   pointer arrives from rest. Under reduced motion it only changes colour: no scale, glide, bloom or ripple. */
(function (global) {
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm");
  const num = (n, d) => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)); return Number.isFinite(v) ? v : d; };
  const f1 = (n) => Math.round(n * 100) / 100;
  let TK = null;
  const tokens = () => TK || (TK = { k: num("--cell-r-k", 0.16), lo: num("--cell-r-min", 2), hi: num("--cell-r-max", 4), lift: num("--cell-lift", 1.06) });
  function r(w, h) { const s = Math.min(w, h ?? w), t = tokens(); return f1(s < 8 ? s * 0.25 : Math.max(t.lo, Math.min(t.hi, s * t.k))); }
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const isSvg = (c) => c instanceof SVGElement;
  const paintOf = (c) => { const cs = getComputedStyle(c), v = isSvg(c) ? cs.fill : cs.backgroundColor;
    return !v || v === "none" || /^rgba\(0, 0, 0, 0\)$|transparent/.test(v) ? "var(--paper-2)" : v; };
  const ALIGN = { right: "end", end: "end", left: "start", start: "start", center: "center" };

  function hover(field, o = {}) {
    if (field.__cells) field.__cells.destroy();
    const sel = o.cells || "[data-cell]", mode = o.lock || "self";
    if (getComputedStyle(field).position === "static") field.style.position = "relative";
    const layer = document.createElement("div");
    layer.className = "cl-layer"; layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = `${o.cross ? `<div class="cl-veils"><i class="cl-v tl"></i><i class="cl-v tr"></i><i class="cl-v bl"></i><i class="cl-v br"></i></div>` : ""}<div class="cl-lift${o.glow === false ? " no-glow" : ""}"><span class="cl-t"></span></div><i class="cl-rip"></i>`;
    field.prepend(layer);   // first: sticky labels later in the field paint over it
    field.setAttribute("data-cells", "");   // states are attributes, so a cell view's class list never changes
    const lift = layer.querySelector(".cl-lift"), txt = lift.firstChild, rip = layer.querySelector(".cl-rip"), veils = layer.querySelector(".cl-veils");
    const V = veils ? [...veils.children] : [];
    let cur = null, curKey = null, locked = null, lockedKey = null, shown = false, hiddenAt = 0, lastSwap = 0, leaveT = 0, grid = null, lastXY = null, labs = [], box = null, gridSig = "";

    const keyOf = (c) => (o.key ? o.key(c) : c.dataset && c.dataset.k != null ? c.dataset.k : c.dataset && c.dataset.r != null ? c.dataset.r + "\u0001" + c.dataset.c : c.getAttribute("data-k"));
    const origin = () => { const b = field.getBoundingClientRect(); return [b.left + field.clientLeft - field.scrollLeft, b.top + field.clientTop - field.scrollTop]; };
    const boxOf = (c) => { const b = o.rect ? o.rect(c) : c.getBoundingClientRect(), [ox, oy] = origin(); return { x: b.left - ox, y: b.top - oy, w: b.width, h: b.height }; };
    const scaleOf = () => (reduced() ? 1 : (typeof o.lift === "function" ? o.lift() : o.lift) || tokens().lift);
    const at = (b, k) => `translate(${f1(b.x)}px, ${f1(b.y)}px) scale(${k})`;
    function gridOf() {
      if (o.grid) { const g = o.grid(), [ox, oy] = origin(); return { x: g.left - ox, y: g.top - oy, w: g.width, h: g.height }; }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      field.querySelectorAll(sel).forEach((c) => { const b = boxOf(c); if (!b.w) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
      return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
    }
    // the veils cover the cells' box from the start (measured once the view has laid out, and after each redraw)
    function sizeVeils() {
      if (!veils) return null;
      if (!grid) grid = gridOf();
      const g = grid; if (!g || !g.w || !g.h) return null;
      const sig = `${f1(g.x)},${f1(g.y)},${f1(g.w)},${f1(g.h)}`;
      if (sig !== gridSig) { gridSig = sig; veils.style.cssText = `left:${f1(g.x)}px;top:${f1(g.y)}px;width:${f1(g.w)}px;height:${f1(g.h)}px;border-radius:${o.gridR || 0}`; }
      return g;
    }
    // measured once the cells' entrance has played (a tile still growing in would size the veils too small)
    let sizeRaf = 0;
    const sizeSoon = (tries = 0) => { if (!veils || sizeRaf) return; sizeRaf = requestAnimationFrame(() => { sizeRaf = 0; if (!field.isConnected) return;
      const busy = field.getAnimations({ subtree: true }).some((a) => a.playState === "running" && a.effect && a.effect.getTiming().iterations !== Infinity && !layer.contains(a.effect.target));
      if (busy && tries < 20) { sizeRaf = setTimeout(() => { sizeRaf = 0; sizeSoon(tries + 1); }, 150); return; }
      grid = null; gridSig = ""; sizeVeils(); }); };
    function crossAt(b) {
      const g = sizeVeils(); if (!g) return;
      const L = clamp01((b.x - g.x) / g.w), R = clamp01((g.x + g.w - b.x - b.w) / g.w), U = clamp01((b.y - g.y) / g.h), D = clamp01((g.y + g.h - b.y - b.h) / g.h);
      [[L, U], [R, U], [L, D], [R, D]].forEach(([sx, sy], i) => { V[i].style.transform = `scale(${f1(sx * 1000) / 1000}, ${f1(sy * 1000) / 1000})`; });
    }
    function lightLabels(c) {
      const next = c && o.labels ? (o.labels(c) || []).filter(Boolean) : [];
      labs.forEach((l) => { if (!next.includes(l)) l.removeAttribute("data-cell-lab"); });
      next.forEach((l) => l.setAttribute("data-cell-lab", "")); labs = next;
    }
    // place the lift on cell c; snap: from nothing (appear in place, no glide from where it last stood)
    function place(c, snap) {
      const b = boxOf(c); box = b;
      const fill = o.fill ? o.fill(c) : paintOf(c), sh = o.shape ? o.shape(c) : null;
      const t = o.text === null ? "" : o.text ? o.text(c) : (c.textContent || "").trim();
      const cs = isSvg(c) ? null : getComputedStyle(c);
      if (snap) { layer.toggleAttribute("data-snap", true); lift.style.transform = at(b, 1); }
      lift.style.width = f1(b.w) + "px"; lift.style.height = f1(b.h) + "px";
      lift.style.borderRadius = sh === "round" ? "50%" : sh ? "0" : r(b.w, b.h) + "px";
      lift.toggleAttribute("data-shaped", !!sh && sh !== "round");
      lift.style.setProperty("--cl-c", fill);
      lift.style.setProperty("--cl-ink", o.ink ? o.ink(c) : cs ? cs.color : "var(--ink)");
      if (sh && sh !== "round") { if (lift.dataset.face !== sh) { lift.dataset.face = sh; lift.innerHTML = sh; } }
      else {
        if (lift.dataset.face) { delete lift.dataset.face; lift.innerHTML = ""; lift.append(txt); }
        const font = o.font ? o.font(c) : cs ? `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}` : "";
        if (font && lift.style.font !== font) lift.style.font = font;
        // the text sits where the cell puts it: centred by a grid or flex cell, else by its text-align and padding
        if (cs) { const mid = /grid|flex/.test(cs.display) && /center/.test(cs.justifyItems + cs.justifyContent), al = mid ? "center" : ALIGN[cs.textAlign] || "center";
          lift.style.justifyItems = al; lift.style.paddingInline = al === "center" ? "0" : `${cs.paddingLeft} ${cs.paddingRight}`; }
        if (txt.textContent !== t) {
          txt.textContent = t;
          const now = performance.now();
          if (!snap && now - lastSwap > 140 && !reduced() && t) txt.animate([{ opacity: 0.35, transform: "scale(.9)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: "cubic-bezier(.22,.8,.24,1)" });
          lastSwap = now;
        }
      }
      crossAt(b); lightLabels(c);
      if (snap) { void lift.offsetWidth; layer.toggleAttribute("data-snap", false); }
      lift.style.transform = at(b, scaleOf());
    }
    // from nothing the lift appears in place; still fading out (the pointer crossed a gap or an edge) it glides back
    function go(c) {
      if (shown && c === cur) return;
      const first = !shown && performance.now() - hiddenAt > 200; cur = c; curKey = keyOf(c);
      place(c, first); shown = true; layer.toggleAttribute("data-on", true);
      if (o.onHover) o.onHover(c);
    }
    function hide(now) {
      clearTimeout(leaveT); if (locked || !shown) return;
      shown = false; cur = null; curKey = null; hiddenAt = now ? 0 : performance.now(); layer.toggleAttribute("data-on", false);
      if (box) { if (now) layer.toggleAttribute("data-snap", true); lift.style.transform = at(box, 1); if (now) { void lift.offsetWidth; layer.toggleAttribute("data-snap", false); } }
      lightLabels(null); if (o.onHover) o.onHover(null);
    }
    function ripple() {
      if (reduced() || !box) return;
      rip.style.cssText = `width:${f1(box.w)}px;height:${f1(box.h)}px;border-radius:${lift.style.borderRadius};--cl-c:${lift.style.getPropertyValue("--cl-c")}`;
      rip.animate([{ opacity: 0.6, transform: at(box, 1) }, { opacity: 0, transform: at(box, 1.45) }], { duration: 560, easing: "cubic-bezier(.22,.8,.24,1)" });
    }
    const onKey = (e) => { if (e.key === "Escape" && locked && mode === "self" && !e.defaultPrevented) { e.preventDefault(); unlock(); } };   // first Esc: the lock only (Page.max sees defaultPrevented)
    const onDown = (e) => { if (!locked || mode !== "self" || field.contains(e.target)) return;
      if (e.target.closest && e.target.closest(".nm-tip, .ch-tip, .imx-tip, .dt-tip, .cl-keep")) return; unlock(); };
    function lock(c, quiet) {
      if (!c) { unlock(); return; }
      if (locked === c) return;
      const was = !!locked; locked = null; go(c); locked = c; lockedKey = keyOf(c);
      layer.toggleAttribute("data-lock", true);
      if (!quiet) ripple();
      if (!was) { addEventListener("keydown", onKey, true); document.addEventListener("pointerdown", onDown, true); }
      if (o.onLock && !quiet) o.onLock(c);
    }
    function unlock(quiet) {
      if (!locked) return;
      locked = null; lockedKey = null; layer.toggleAttribute("data-lock", false);
      removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onDown, true);
      // the pointer still on a cell keeps it lit as a hover; anywhere else the view returns whole
      const el = lastXY && field.matches(":hover") ? document.elementFromPoint(lastXY[0], lastXY[1]) : null, c = el && el.closest ? el.closest(sel) : null;
      if (c && field.contains(c)) { cur = null; go(c); } else hide();
      if (o.onLock && !quiet) o.onLock(null);
    }
    const cellAt = (e) => { const c = e.target && e.target.closest ? e.target.closest(sel) : null; return c && field.contains(c) && !(o.skip && o.skip(c)) ? c : null; };
    const onOver = (e) => { if (e.pointerType === "touch") return; const c = cellAt(e); lastXY = [e.clientX, e.clientY];
      if (c) { clearTimeout(leaveT); if (!locked) go(c); } else if (!locked && shown) { clearTimeout(leaveT); leaveT = setTimeout(() => hide(), 90); } };
    const onMove = (e) => { lastXY = [e.clientX, e.clientY]; };
    const onLeave = () => { if (locked) return; clearTimeout(leaveT); leaveT = setTimeout(() => hide(), 60); };
    const onClick = (e) => { if (mode !== "self") return; const c = cellAt(e);
      if (c) { if (locked && keyOf(c) === lockedKey) unlock(); else lock(c); } else if (locked) unlock(); };
    field.addEventListener("pointerover", onOver); field.addEventListener("pointermove", onMove, { passive: true });
    field.addEventListener("pointerleave", onLeave); field.addEventListener("click", onClick);
    // a resize moves every cell: the lift follows the locked cell at once and a hover lets go
    let rw = field.clientWidth, rh = field.clientHeight;
    const ro = new ResizeObserver(() => { if (field.clientWidth === rw && field.clientHeight === rh) return; rw = field.clientWidth; rh = field.clientHeight; api.refresh(); });
    ro.observe(field);
    const api = {
      layer, get locked() { return locked; }, get hovered() { return cur; },
      lock: (c) => lock(c), unlock: () => unlock(true), hide: () => hide(true),
      // after the view redraws its cells: find the locked one again by its key (or let go), drop a hover
      refresh() {
        grid = null; gridSig = ""; sizeSoon();
        if (locked) { const c = [...field.querySelectorAll(sel)].find((x) => keyOf(x) === lockedKey);
          if (c) { locked = c; cur = c; place(c, true); } else unlock(true); return; }
        if (shown) { if (cur && cur.isConnected) { const k = keyOf(cur); const c = [...field.querySelectorAll(sel)].find((x) => keyOf(x) === k); if (c) { cur = c; place(c, true); return; } } hide(true); }
      },
      destroy() {
        clearTimeout(leaveT); cancelAnimationFrame(sizeRaf); clearTimeout(sizeRaf); ro.disconnect(); unlock(true);
        field.removeEventListener("pointerover", onOver); field.removeEventListener("pointermove", onMove);
        field.removeEventListener("pointerleave", onLeave); field.removeEventListener("click", onClick);
        labs.forEach((l) => l.removeAttribute("data-cell-lab")); layer.remove(); field.removeAttribute("data-cells"); field.__cells = null;
      },
    };
    field.__cells = api; sizeSoon();
    return api;
  }
  global.SlimCells = { r, hover, reduced };
})(window);
