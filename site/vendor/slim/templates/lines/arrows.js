/* Arrow: solid arrowheads and the connectors that carry them (README.md beside this file).
   A head is its own filled path, not an SVG marker, so it follows the true end tangent of its line. Connectors
   leave and enter blocks along the side's normal and end in a straight stretch of 2.5 head lengths; arrows that
   share a side spread in source order, or join one trunk with one head when a head width apart does not fit. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const NORMAL = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] };
  const OPPOSITE = { l: "r", r: "l", t: "b", b: "t" };
  const RUN = 2.5;      // the straight last stretch, in head lengths
  const MIN_RUN = 1.4;  // between close blocks it shortens to this before the head shrinks (some shaft still shows)
  const FLOOR = 0.72;   // different relations crowded on one side: heads shrink no further than this
  const BLOCKED = 1e5;

  const add = (a, v, s = 1) => [a[0] + v[0] * s, a[1] + v[1] * s];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const unit = (a) => { const m = Math.hypot(a[0], a[1]); return m ? [a[0] / m, a[1] / m] : [1, 0]; };
  const neg = (a) => [-a[0], -a[1]];
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const fmt = (n) => +n.toFixed(3);
  const xy = (p) => `${fmt(p[0])},${fmt(p[1])}`;
  const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2];
  const upright = (s) => s === "l" || s === "r";   // the side runs top to bottom
  const sideLen = (b, s) => (upright(s) ? b.h : b.w);
  const same = (a, b) => a === b || (a.id != null && a.id === b.id);

  /* ---------------------------------------------------------------- heads */

  // The head a stroke calls for: 7.2 px for 1.7 px lines, never under 4 or over 17.
  function size(stroke = 1.6, maxLength = Infinity, scale = 1) {
    const length = Math.max(0, Math.min(clamp(3.2 + 2.35 * Math.max(0, stroke), 4, 17) * scale, maxLength));
    return { length, half: length * 0.53, run: length * RUN };
  }
  // A head and straight stretch inside `room` px, after `reserve` head lengths for the curve that turns into it.
  function fit(room, stroke, { maxLength = Infinity, scale = 1, reserve = 0 } = {}) {
    const want = size(stroke, maxLength, scale).length;
    let length = Math.min(want, room / (RUN + reserve));
    if (length < want) length = Math.min(want, room / (MIN_RUN + reserve));
    return { length, half: length * 0.53, run: clamp(room - reserve * length, 0, RUN * length) };
  }
  // A filled head with a slightly rounded tip at (0,0) and a soft concave base, turned to `direction`.
  function head(tip, direction, dim) {
    const u = unit(direction), l = dim.length, w = dim.half;
    const d = `M${fmt(-l)},${fmt(-w)}Q${fmt(-l * 0.87)},0 ${fmt(-l)},${fmt(w)}` +
      `L${fmt(-l * 0.11)},${fmt(w * 0.21)}Q${fmt(l * 0.11)},0 ${fmt(-l * 0.11)},${fmt(-w * 0.21)}Z`;
    const turn = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
    return { d, transform: `translate(${xy(tip)}) rotate(${fmt(turn)})`, tip, dir: u, length: l, half: w, run: dim.run ?? l * RUN };
  }
  // data-arrow-* attributes are what scripts/check_arrows.py measures.
  function headAttrs(h, opt = {}) {
    const a = { d: h.d, transform: h.transform, "data-arrow-head": fmt(h.length) };
    if (Math.abs(h.run - h.length * RUN) > 0.01) a["data-arrow-run"] = fmt(h.run);
    if (opt.at != null) a["data-arrow-at"] = opt.at;
    if (opt.reverse) a["data-arrow-reverse"] = "1";
    if (opt.inline) a["data-arrow-role"] = "inline";
    if (opt.trunk != null) a["data-arrow-trunk"] = opt.trunk;
    a["aria-hidden"] = "true";
    return a;
  }
  const OPTIONAL = ["data-arrow-run", "data-arrow-at", "data-arrow-reverse", "data-arrow-role", "data-arrow-trunk"];
  function paint(el, h, { shaft, color, ...opt } = {}) {
    const attrs = headAttrs(h, opt);
    for (const k of OPTIONAL) if (!(k in attrs)) el.removeAttribute(k);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (shaft) el.__arrowShaft = shaft;
    if (color) el.style.fill = color;
    return el;
  }
  function create(parent, h, opt = {}) {
    const el = document.createElementNS(NS, "path");
    if (opt.className) el.setAttribute("class", opt.className);
    parent.appendChild(el);
    return paint(el, h, { color: "currentColor", ...opt });
  }
  const escape = (s) => String(s).replace(/[&"<>]/g, (c) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c]);
  function markup(h, { color = "currentColor", className = "", ...opt } = {}) {
    const attrs = Object.entries(headAttrs(h, opt)).map(([k, v]) => `${k}="${escape(v)}"`).join(" ");
    return `<path ${attrs}${className ? ` class="${escape(className)}"` : ""} fill="${escape(color)}"/>`;
  }
  // A direction mark part-way along a drawn path (fraction 0..1), pointing the way the path travels.
  function onPath(path, fraction, stroke, { reverse = false, scale = 1, maxLength = Infinity, gap = 0 } = {}) {
    const L = path.getTotalLength(), pos = L * fraction, sg = reverse ? -1 : 1;
    const p = path.getPointAtLength(pos), q = path.getPointAtLength(clamp(pos + sg * 0.5, 0, L)), r = path.getPointAtLength(clamp(pos - sg * 0.5, 0, L));
    const dir = unit([q.x - r.x, q.y - r.y]);
    return head(add([p.x, p.y], dir, -gap), dir, size(stroke, maxLength, scale));
  }

  /* ---------------------------------------------------------------- finishing a layout's own route */

  const parse = (d) => [...d.matchAll(/([MLQC])\s*([^MLQC]+)/g)].map(([, k, s]) => [k, ...(s.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number)]);
  const print = (segs) => segs.map(([k, ...v]) => k + v.map((n, i) => (i ? (i % 2 ? "," : " ") : "") + fmt(n)).join("")).join("");
  function reversed(segs) {
    const out = [["M", ...segs[segs.length - 1].slice(-2)]];
    for (let i = segs.length - 1; i > 0; i--) {
      const [k, ...p] = segs[i], ctrl = [];
      for (let j = p.length - 4; j >= 0; j -= 2) ctrl.push(p[j], p[j + 1]);
      out.push([k, ...ctrl, ...segs[i - 1].slice(-2)]);
    }
    return out;
  }
  // Give an absolute M/L/Q/C route a straight last stretch and a head, keeping its interior waypoints.
  // reverse: fit the head at the start instead; the returned path still runs start to end. run: a longer
  // straight stretch where there is room (a merged trunk that should start clear of a frame or label).
  function finishPath(d, stroke, opt = {}) {
    let segs = parse(d);
    if (segs.length < 2) return { d, head: null, tip: null };
    if (opt.reverse) segs = reversed(segs);
    const last = segs[segs.length - 1], B = last.slice(-2), A = segs[segs.length - 2].slice(-2);
    const C = last.length > 3 ? last.slice(-4, -2) : A;
    const v = opt.dir ? unit(opt.dir) : unit(sub(B, C));
    const reach = dot(sub(B, A), v), room0 = reach > 0.01 ? reach : Math.abs(dot(sub(B, C), v));
    const tip = add(B, v, -Math.min(opt.gap ?? 3, room0 * 0.2));
    const ctrl = Array.from({ length: (last.length - 3) / 2 }, (_, i) => last.slice(1 + i * 2, 3 + i * 2));
    const straight = reach > 0.01 && [A, ...ctrl].every((p) => Math.abs(cross(sub(B, p), v)) < 0.02 && dot(sub(B, p), v) >= -0.02);
    const room = reach > 0.01 ? Math.max(0.05, dot(sub(tip, A), v)) : Math.max(0.05, room0 * 0.8);
    const dim = fit(room, stroke, { maxLength: opt.maxLength, scale: opt.scale, reserve: straight ? 0 : 2 });
    if (opt.run > dim.run) dim.run = Math.max(dim.run, Math.min(opt.run, room - (straight ? 0 : 2 * dim.length)));
    if (straight) {
      last.splice(0, last.length, "L", ...tip);
      dim.run = Math.min(Math.max(RUN * dim.length, opt.run || 0), room);
    } else {
      // the last handle keeps at least half its length, or the curve hooks just before the straight stretch;
      // only a forward curve limits it, so it cannot loop behind its start
      const end = add(tip, v, -dim.run), handle = Math.max(0.05, dot(sub(B, C), v) * 0.6), span = dot(sub(end, A), v);
      const pull = span > 0.05 ? Math.min(handle, Math.max(span * 0.62, handle * 0.5)) : handle;
      // a first handle reaching past the new end would make the curve overshoot and come back
      if (last[0] === "C" && span > 0.05) {
        const c1 = [last[1], last[2]], reach1 = dot(sub(c1, A), v);
        if (reach1 > span * 0.5) last.splice(1, 2, ...add(A, sub(c1, A), (span * 0.5) / reach1));
      }
      last.splice(-2, 2, ...end);
      if (last[0] === "C" || last[0] === "Q") last.splice(-4, 2, ...add(end, v, -pull));
      else if (dist(end, A) > 0.02) last.splice(0, 1, "Q", ...add(end, v, -pull));
      segs.push(["L", ...tip]);
    }
    return { d: print(opt.reverse ? reversed(segs) : segs), head: head(tip, v, dim), tip };
  }

  /* ---------------------------------------------------------------- ports */

  function port(b, s, offset = sideLen(b, s) / 2) {
    return s === "l" ? [b.x, b.y + offset] : s === "r" ? [b.x + b.w, b.y + offset] : s === "t" ? [b.x + offset, b.y] : [b.x + offset, b.y + b.h];
  }
  // The facing sides for two blocks: across the wider gap; a self-loop leaves and returns on top.
  function sides(from, to) {
    if (same(from, to)) return ["t", "t"];
    const dx = to.x + to.w / 2 - from.x - from.w / 2, dy = to.y + to.h / 2 - from.y - from.h / 2;
    const s = Math.abs(dx) - (from.w + to.w) / 2 > Math.abs(dy) - (from.h + to.h) / 2 ? (dx >= 0 ? "r" : "l") : (dy >= 0 ? "b" : "t");
    return [s, OPPOSITE[s]];
  }
  // Landing offsets along a side of length `len` for n arrows in source order: up to maxSpread (4) a head width
  // apart over the middle of the side; more than that, or fewer that cannot keep that distance, merge (all at the
  // centre: one trunk, one head). merge: "auto" (default), true or false; with false a crowded side shrinks its
  // heads, never under FLOOR of their size.
  function spread(n, len, stroke = 1.6, opt = {}) {
    const L = size(stroke, Infinity, opt.scale).length, half = L * 0.53;
    const spacing = Math.max(opt.spacing ?? 0, 2 * half + 3), inset = Math.min(len / 2, half + 4), span = Math.max(0, len - 2 * inset);
    if (n < 2) return { merge: false, crowded: false, step: 0, offsets: [len / 2], maxLength: Infinity };
    const crowded = (n - 1) * spacing > span;
    const merge = opt.merge === true || (opt.merge !== false && (crowded || n > (opt.maxSpread ?? 4)));
    const step = crowded ? span / (n - 1) : Math.min(span / (n - 1), Math.max(spacing, (len * 0.6) / (n - 1)));
    return {
      merge, crowded, step,
      offsets: Array.from({ length: n }, (_, j) => (merge ? len / 2 : len / 2 + (j - (n - 1) / 2) * step)),
      maxLength: crowded && !merge ? Math.max(FLOOR * L, (step - 1) / 1.06) : Infinity,
    };
  }

  /* ---------------------------------------------------------------- routing between blocks */

  // Keep the first and last segment exactly straight; round the interior corners without overshooting.
  function rounded(points, radius = 12) {
    points = points.filter((p, i) => !i || dist(p, points[i - 1]) > 0.01);
    let d = `M${xy(points[0])}`;
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i - 1], b = points[i], c = points[i + 1], u = unit(sub(a, b)), v = unit(sub(c, b));
      if (dot(u, v) < -0.999) continue;
      const r = Math.min(radius, dist(a, b) * 0.45, dist(b, c) * 0.45);
      d += `L${xy(add(b, u, r))}Q${xy(b)} ${xy(add(b, v, r))}`;
    }
    return d + `L${xy(points[points.length - 1])}`;
  }
  // Does the segment a-b pass through the block (grown by pad)?
  function hits(a, b, rect, pad = 0) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 2; i++) {
      const min = (i ? rect.y : rect.x) - pad, max = (i ? rect.y + rect.h : rect.x + rect.w) + pad, d = b[i] - a[i];
      if (!d) { if (a[i] <= min || a[i] >= max) return false; continue; }
      const t0 = (min - a[i]) / d, t1 = (max - a[i]) / d;
      lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
      if (hi <= lo) return false;
    }
    return true;
  }
  const lengthOf = (ps) => ps.slice(1).reduce((sum, p, i) => sum + dist(p, ps[i]), 0);
  function score(ps, blocks, pad) {
    let out = lengthOf(ps) + ps.length * 3;
    for (const b of blocks) for (let j = 1; j < ps.length; j++) if (hits(ps[j - 1], ps[j], b, pad)) out += BLOCKED;
    return out;
  }
  // The cheapest right-angled path from A (leaving along ns) to B (arriving against nt) around the blocks.
  function orthogonal(A, B, ns, nt, blocks, pad, outside, radius) {
    const margin = pad + radius + outside;
    if (dot(ns, nt) > 0.99) {   // both on the same side (a return): one channel just outside the farther one
      const channel = Math.max(dot(A, ns), dot(B, ns)) + radius + outside;
      const points = [A, add(A, ns, channel - dot(A, ns)), add(B, ns, channel - dot(B, ns)), B];
      if (score(points, blocks, pad + 0.35 * radius) < BLOCKED) return points;
    }
    const minX = Math.min(A[0], B[0], ...blocks.map((b) => b.x)), maxX = Math.max(A[0], B[0], ...blocks.map((b) => b.x + b.w));
    const minY = Math.min(A[1], B[1], ...blocks.map((b) => b.y)), maxY = Math.max(A[1], B[1], ...blocks.map((b) => b.y + b.h));
    // channels: the midline, around everything, and the middle of every free gap between blocks
    const gaps = (lo, len) => {
      const iv = blocks.map((b) => [b[lo] - pad, b[lo] + b[len] + pad]).sort((p, q) => p[0] - q[0]), mids = [];
      let end = -Infinity;
      for (const [a, b] of iv) { if (a > end && end > -Infinity) mids.push((end + a) / 2); end = Math.max(end, b); }
      return mids;
    };
    const xs = [(A[0] + B[0]) / 2, minX - margin, maxX + margin, ...gaps("x", "w")], ys = [(A[1] + B[1]) / 2, minY - margin, maxY + margin, ...gaps("y", "h")];
    const list = [[A, B]];
    if (ns[0] !== 0 && nt[1] !== 0) list.push([A, [B[0], A[1]], B]);
    if (ns[1] !== 0 && nt[0] !== 0) list.push([A, [A[0], B[1]], B]);
    for (const x of xs) list.push([A, [x, A[1]], [x, B[1]], B]);
    for (const y of ys) list.push([A, [A[0], y], [B[0], y], B]);
    for (const x of xs.slice(1)) for (const y of ys.slice(1)) list.push([A, [x, A[1]], [x, y], [B[0], y], B], [A, [A[0], y], [x, y], [x, B[1]], B]);
    let best = [A, B], cost = Infinity;
    for (const ps of list) {
      const points = ps.filter((p, i) => !i || dist(p, ps[i - 1]) > 0.01);
      if (points.length < 2) continue;
      if (points.length === 2 && unit(sub(B, A)).some((n) => Math.abs(n) > 0.001 && Math.abs(n) < 0.999)) continue;
      const d0 = unit(sub(points[1], A)), d1 = unit(sub(B, points[points.length - 2]));
      const c = score(points, blocks, pad + 0.35 * radius) + (dot(d0, ns) < -0.01 ? 3 * BLOCKED : 0) + (dot(d1, nt) > 0.01 ? 3 * BLOCKED : 0);
      if (c < cost) { best = points; cost = c; }
    }
    return best;
  }
  function route(from, to, opt, pair) {
    const [sa, sb] = pair, ns = NORMAL[sa], nt = NORMAL[sb], self = same(from, to);
    const stroke = opt.stroke ?? 1.6, pad = opt.clearance ?? 3, radius = opt.radius ?? 12;
    const others = (opt.obstacles || []).filter((b) => !same(b, from) && !same(b, to));
    let fromPort = opt.fromPort, toPort = opt.toPort;
    // facing sides that overlap along their length meet on one line: the arrow runs straight across
    if (!self && OPPOSITE[sa] === sb && fromPort == null && toPort == null && !opt.start && !opt.target) {
      const k = upright(sa) ? "y" : "x", n = upright(sa) ? "h" : "w", inset = size(stroke).half + 4;
      const lo = Math.max(from[k], to[k]) + inset, hi = Math.min(from[k] + from[n], to[k] + to[n]) - inset;
      if (hi >= lo) { const c = (lo + hi) / 2; fromPort = c - from[k]; toPort = c - to[k]; }
    }
    const sLen = sideLen(from, sa), tLen = sideLen(to, sb);
    const A = opt.start || port(from, sa, fromPort ?? (self ? sLen * 0.29 : sLen / 2));
    const B = opt.target || port(to, sb, toPort ?? (self ? tLen * 0.71 : tLen / 2));
    const along = Math.min(dot(sub(B, A), ns), dot(sub(A, B), nt));
    const ahead = !self && dot(ns, nt) < 0 && along > 0;   // the target side faces the source side, beyond it
    const gap = opt.target ? 0 : ahead ? Math.min(opt.gap ?? 3, along * 0.16) : opt.gap ?? 3;
    const start = opt.start || add(A, ns, ahead ? Math.min(opt.sourceGap ?? 1, along * 0.08) : opt.sourceGap ?? 1);
    const tip = add(B, nt, gap), dir = neg(nt);
    const inLine = ahead && Math.abs(upright(sa) ? A[1] - B[1] : A[0] - B[0]) < 0.02;
    const room = ahead ? Math.max(0, dot(sub(tip, start), ns)) : Infinity;
    const dim = fit(room, stroke, { maxLength: opt.maxLength, scale: opt.headScale, reserve: inLine ? 0 : 2 });
    if (inLine) dim.run = Math.min(RUN * dim.length, room);
    const run = opt.run ?? dim.run, headless = opt.head === false || dim.length < 0.35;
    const out = (d, points, r = run) => ({ d, points, head: headless ? null : head(tip, dir, { ...dim, run: r }), start, tip, dir, sides: pair, run: r, source: from, target: to, stroke, color: opt.color });
    // the direct line first (straight, a soft S, or a rounded Z); a detour around other blocks has to pay for its
    // length, so a long loop never wins over passing under a block
    let direct = null;
    const take = (d, points, r = run) => { const c = out(d, points, r); if (!direct) direct = c; return score(points, others, pad) < BLOCKED ? c : null; };
    let found = inLine ? take(`M${xy(start)}L${xy(tip)}`, [start, tip]) : null;
    if (found) return found;
    const depart = Math.min(Math.max(3, dim.length * 0.8), room * 0.17);
    const startAnchor = add(start, ns, depart), endAnchor = add(tip, nt, run);
    if (!self && opt.curve !== "step" && along > 0) {
      const spare = Math.min(dot(sub(endAnchor, startAnchor), ns), dot(sub(startAnchor, endAnchor), nt));
      const sideways = Math.abs(cross(sub(endAnchor, startAnchor), ns));
      // a steeper S would pinch into a hook; it becomes a rounded Z instead
      if (spare > 0.01 && (!ahead || sideways <= 2.2 * spare)) {
        const k = spare * 0.52, a = add(startAnchor, ns, k), b = add(endAnchor, nt, k);
        const points = Array.from({ length: 17 }, (_, i) => {
          const t = i / 16, u = 1 - t;
          return [0, 1].map((j) => u * u * u * startAnchor[j] + 3 * u * u * t * a[j] + 3 * u * t * t * b[j] + t * t * t * endAnchor[j]);
        });
        found = take(`M${xy(start)}L${xy(startAnchor)}C${xy(a)} ${xy(b)} ${xy(endAnchor)}${run > 0.01 ? `L${xy(tip)}` : ""}`, [start, ...points, tip]);
        if (found) return found;
      }
    }
    if (ahead) {
      // a rounded Z: the corner before the head at least ~1.15 head lengths round (the straight stretch gives way
      // down to MIN_RUN for it); in a tight gutter the corner at the source takes what is left
      const want = Math.min(radius, Math.max(dim.length * 1.15, 4));
      const zRun = opt.run ?? clamp(room - depart - 2 * want, Math.min(run, MIN_RUN * dim.length), run);
      const lo = dot(start, ns) + depart, hi = dot(tip, ns) - zRun, span = hi - lo;
      const across = cross(ns, sub(tip, start)), lateral = Math.abs(across);
      let r2 = Math.min(radius, span / 2 >= want ? span / 2 : Math.min(want, span)), r1 = Math.min(radius, span - r2);
      if (r1 + r2 > lateral) { const k = lateral / (r1 + r2); r1 *= k; r2 *= k; }
      if (span > 0.5) {
        const mid = span / 2 >= want ? (lo + hi) / 2 : hi - r2, sideV = [-ns[1] * Math.sign(across), ns[0] * Math.sign(across)];
        const p1 = add(start, ns, mid - dot(start, ns)), p2 = add(tip, ns, mid - dot(tip, ns));
        const d = `M${xy(start)}L${xy(add(p1, ns, -r1))}Q${xy(p1)} ${xy(add(p1, sideV, r1))}L${xy(add(p2, sideV, -r2))}Q${xy(p2)} ${xy(add(p2, ns, r2))}L${xy(tip)}`;
        found = take(d, [start, p1, p2, tip], zRun);
        if (found) return found;
      }
    }
    // around the blocks with right angles, leaving room for the corner before the final stretch; where the full
    // stretch does not fit between the blocks, it gives way down to MIN_RUN head lengths
    const around = (r) => {
      const bend = Math.max(0.25, Math.min(radius, ahead ? Math.max(0, room - r - depart) * 0.45 : radius));
      const a = add(startAnchor, ns, bend), b = add(add(tip, nt, r), nt, bend);
      const pts = [start, ...orthogonal(a, b, ns, nt, self ? [from, ...others] : [from, to, ...others], pad, opt.outside ?? 8, bend), tip];
      return { pts, bend, r, clear: score(pts, others, pad) < BLOCKED };
    };
    let best = around(run);
    if (!best.clear && opt.run == null && run > MIN_RUN * dim.length) { const tight = around(MIN_RUN * dim.length); if (tight.clear) best = tight; }
    if (direct && (!best.clear || lengthOf(best.pts) > 1.8 * lengthOf(direct.points))) return direct;
    return out(rounded(best.pts, best.bend), best.pts, best.r);
  }
  // One connector between two blocks {x, y, w, h, id?}. sides: "auto" or [fromSide, toSide] (l, r, t, b); with
  // "auto", a pair of sides whose line would cross another block gives way to the cheapest clear pair, and
  // prefer: [fromSide, toSide] is tried first (a reading direction, such as end to start on a timeline).
  function connect(from, to, opt = {}) {
    if (Array.isArray(opt.sides)) return route(from, to, opt, opt.sides);
    const pair = Array.isArray(opt.prefer) ? opt.prefer : sides(from, to), blocks = opt.obstacles || [];
    const base = route(from, to, opt, pair);
    if (same(from, to) || !blocks.length) return base;
    const others = blocks.filter((b) => !same(b, from) && !same(b, to)), pad = opt.clearance ?? 3;
    const cost = (r) => score(r.points, others, pad) + (r.head && others.some((b) => hits(add(r.tip, r.dir, -r.head.length), r.tip, b, r.head.half)) ? 10 * BLOCKED : 0);
    let best = base, c = cost(base);
    if (c < BLOCKED) return best;
    for (const s of Object.keys(NORMAL)) for (const t of Object.keys(NORMAL)) {
      if (s === pair[0] && t === pair[1]) continue;
      const r = route(from, to, opt, [s, t]), cc = cost(r) + 16;
      if (cc < c) { best = r; c = cc; }
    }
    return best;
  }
  // Many connectors at once. Arrivals on one side spread in source order; a crowded side whose arrows share a
  // meaning (same colour and mergeKey) joins one trunk with one head. Returns {routes, trunks}: one route per
  // edge (a merged branch has head: null) and one trunk per merged side, trunk.members its edges.
  function batch(edges, opt = {}) {
    const items = edges.map((e, i) => {
      const o = { ...opt, ...e };
      return { e, i, o, pair: Array.isArray(o.sides) ? o.sides : (o.obstacles || []).length ? connect(e.from, e.to, { ...o, sides: "auto" }).sides : o.prefer || sides(e.from, e.to) };
    });
    const groups = new Map();
    for (const it of items) {
      const key = it.e.to.id ?? it.e.to;
      if (!groups.has(key)) groups.set(key, new Map());
      const bySide = groups.get(key);
      if (!bySide.has(it.pair[1])) bySide.set(it.pair[1], []);
      bySide.get(it.pair[1]).push(it);
    }
    const routes = [], trunks = [];
    for (const bySide of groups.values()) for (const [s, g] of bySide) {
      const to = g[0].e.to, len = sideLen(to, s), k = upright(s) ? 1 : 0;
      g.sort((a, b) => centre(a.e.from)[k] - centre(b.e.from)[k] || a.i - b.i);
      const stroke = Math.max(...g.map((x) => x.o.stroke ?? 1.6));
      const alike = g.every((x) => (x.e.mergeKey ?? null) === (g[0].e.mergeKey ?? null) && x.o.color === g[0].o.color);
      const plan = spread(g.length, len, stroke, { spacing: opt.spacing, merge: alike ? opt.merge ?? "auto" : false });
      if (plan.merge) {
        const n = NORMAL[s], tip = add(port(to, s), n, opt.gap ?? 3);
        const free = Math.min(...g.map((x) => dot(sub(port(x.e.from, x.pair[0]), tip), n)));
        const dim = fit(Math.max(1, free * 0.55), stroke), join = add(tip, n, dim.run);
        for (const x of g) routes.push({ ...route(x.e.from, to, { ...x.o, target: join, run: 0, head: false }, x.pair), edge: x.e, index: x.i });
        trunks.push({ d: `M${xy(join)}L${xy(tip)}`, head: head(tip, neg(n), dim), start: join, tip, dir: neg(n), run: dim.run,
          members: g.map((x) => x.e), color: g[0].o.color, stroke });
      } else {
        // a lone arrival keeps connect's own ports (facing blocks that overlap meet on one straight line)
        g.forEach((x, j) => routes.push({ ...route(x.e.from, to, { ...x.o, toPort: x.o.toPort ?? (g.length > 1 ? plan.offsets[j] : undefined), maxLength: Math.min(x.o.maxLength ?? Infinity, plan.maxLength) }, x.pair), edge: x.e, index: x.i }));
      }
    }
    return { routes: routes.sort((a, b) => a.index - b.index), trunks };
  }

  root.Arrow = { size, fit, head, headAttrs, paint, create, markup, onPath, finishPath, port, sides, spread, rounded, connect, batch };
})(typeof window === "undefined" ? globalThis : window);
