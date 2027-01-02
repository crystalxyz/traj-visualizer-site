/* Slim sequences — the SVG layouts: rail, snake, metro, stem. Each returns a scene for Sequence.scene (sequence.js).
   Geometry first, then labels packed where they touch nothing, then the scene with a reveal position (`at`, 0–1
   along the path) on every mark, so draw-in, replay and the playhead share one mechanism. */
(function (root) {
  "use strict";
  const Seq = root.Sequence; if (!Seq) return;
  const { esc, clamp, f1, L, DAY } = Seq;
  const T = (en, zh) => Seq.t(en, zh);
  const PI = Math.PI;

  /* ---------------------------------------------------------------- shared: a time scale with labelled breaks */
  // Long quiet stretches shrink to a short labelled break ("⋯ 7 months") so the busy parts stay readable.
  // Undated events sit after the dated ones in their own short zone. Ordinal data is spaced evenly.
  function timeScale(S, E, x0, x1, o = {}) {
    const M = S.M, dated = E.filter((e) => e.t != null), undated = E.filter((e) => e.t == null);
    if (M.ordinal || dated.length < 2) {
      const n = E.length, xs = new Map(E.map((e, i) => [e.id, n < 2 ? (x0 + x1) / 2 : x0 + (i / (n - 1)) * (x1 - x0)]));
      return { ordinal: true, ex: (e) => xs.get(e.id), x: () => NaN, segs: [], breaks: [] };
    }
    let tmin = Math.min(...dated.map((e) => e.t)), tmax = Math.max(...dated.map((e) => Math.max(e.t, e.end ?? e.t)));
    const span0 = tmax - tmin, now = M.now;
    if (now != null && now >= tmin - span0 * 0.1 && now <= tmax + span0 * 0.35) { tmin = Math.min(tmin, now); tmax = Math.max(tmax, now); }
    if (E.some((e) => e.ongoing)) tmax = Math.max(tmax, (now ?? tmax) + (tmax - tmin) * 0.04);
    if (tmax - tmin < DAY) { tmin -= DAY; tmax += DAY; }
    const span = tmax - tmin;
    const uniq = [...new Set(dated.map((e) => e.t))].sort((a, b) => a - b);
    const gaps = uniq.slice(1).map((t, i) => [uniq[i], t, t - uniq[i]]);
    const med = gaps.map((g) => g[2]).sort((a, b) => a - b)[gaps.length >> 1] || 0;
    const br = o.noBreaks || uniq.length < 6 ? [] : gaps.filter((g) => g[2] > Math.max(6 * med, 0.18 * span)).sort((a, b) => b[2] - a[2]).slice(0, 3).sort((a, b) => a[0] - b[0]);
    const BR = 40, undW = undated.length ? Math.min(220, 30 + 32 * undated.length) : 0;
    const live = span - br.reduce((s, g) => s + g[2], 0);
    const k = Math.max(1e-12, (x1 - x0 - br.length * BR - undW) / Math.max(1, live));
    const segs = []; let t = tmin, x = x0;
    for (const g of br) { segs.push({ t0: t, t1: g[0], x0: x, x1: x + (g[0] - t) * k }); x += (g[0] - t) * k; segs.push({ t0: g[0], t1: g[1], x0: x, x1: x + BR, br: true, span: g[2] }); x += BR; t = g[1]; }
    segs.push({ t0: t, t1: tmax, x0: x, x1: x + (tmax - t) * k });
    const xOf = (tt) => { if (tt <= tmin) return x0 - (tmin - tt) * k; for (const s of segs) if (tt <= s.t1) return s.br ? s.x0 + ((tt - s.t0) / (s.t1 - s.t0)) * (s.x1 - s.x0) : s.x0 + (tt - s.t0) * k; const l = segs[segs.length - 1]; return l.x1 + (tt - tmax) * k; };
    const undX0 = x1 - undW + 30, ux = new Map(undated.map((e, i) => [e.id, undX0 + i * 32]));
    return { ordinal: false, ex: (e) => (e.t == null ? ux.get(e.id) : xOf(e.t)), x: xOf, segs, breaks: segs.filter((s) => s.br), k, tmin, tmax, undW, undX0, endX: x1 - undW };
  }
  Seq.timeScale = timeScale;

  // a straight polyline made of pieces [a, b] (gaps between pieces are breaks); lengths, x ↔ fraction
  const pieces = (ps) => { const tot = ps.reduce((s, [a, b]) => s + (b - a), 0) || 1;
    return { tot, d: (y) => ps.map(([a, b]) => `M${f1(a)},${y}H${f1(b)}`).join(""),
      at: (x) => { let s = 0; for (const [a, b] of ps) { if (x <= a) return s / tot; if (x <= b) return (s + x - a) / tot; s += b - a; } return 1; },
      x: (p) => { let s = p * tot; for (const [a, b] of ps) { if (s <= b - a) return a + s; s -= b - a; } return ps.length ? ps[ps.length - 1][1] : 0; } }; };

  const hasText = (E) => E.some((e) => L(e.text));
  const statusOf = (S, e) => e.status || (S.M.now != null && e.t != null && e.t > S.M.now ? "upcoming" : null);
  // a crowd's card stands for several events, so it is placed before single labels
  const prio = (S) => (a, b) => (b.e ? b.e.weight : 4) - (a.e ? a.e.weight : 4) || (b.e && b.e.status === "current") - (a.e && a.e.status === "current") || a.i - b.i;
  const ticksSvg = (S, sc, y, W, avoid = []) => {
    if (sc.ordinal) return "";
    const u = Seq.tickUnit(S, "ticks", sc.k * DAY, 72);
    const tk = Seq.ticks(sc.tmin, sc.tmax, sc.k * DAY, 72, u).filter((t) => !sc.breaks.some((b) => t.t > b.t0 && t.t < b.t1));
    // during a resize a tick label can leave but not come back (the same hold as event labels)
    const ss = S.sess; if (ss && ss.tickU !== u) { ss.tickU = u; ss.ticks = S._tkU === u && S._tkShown ? new Set(S._tkShown) : null; }
    let out = "", last = -1e9;
    let yPrev = null; const shown = [];
    tk.forEach((t) => { const x = sc.x(t.t), yr = new Date(t.t).getUTCFullYear(), lab = Seq.tickLabel(t, yPrev !== yr), w = Seq.measure(lab, 10.5, 500);
      if (x - w / 2 < last + 12 || x - w / 2 < 2 || x + w / 2 > W - 2 || avoid.some((a) => (Array.isArray(a) ? Math.abs(a[0] - x) < w / 2 + a[1] : Math.abs(a - x) < w / 2 + 30))) return;
      if (ss && ss.ticks && !ss.ticks.has(t.t)) { ss.held = true; return; }
      last = x + w / 2; yPrev = yr; shown.push(t.t); out += `<line class="sq-tk" x1="${f1(x)}" x2="${f1(x)}" y1="${y - 12}" y2="${y - 8}"/><text class="sq-tick" x="${f1(x)}" y="${y + 1}">${esc(lab)}</text>`; });
    S._tkU = u; S._tkShown = shown; if (ss) ss.ticks = new Set(shown);
    return out;
  };
  const setTrace = (S, at) => { const n = S.stage.querySelector(".sq-p.sq-trace"); if (!n) return; if (at == null) { n.classList.remove("on"); return; } n.style.strokeDasharray = `${clamp(at, 0, 1)} 2`; n.classList.add("on"); };
  const markAt = (S, id) => { const m = S.stage.querySelector(`.sq-m[data-k="${Seq.cssEsc(id)}"]`); return m ? m.__at : null; };

  /* ================================================================ 1. rail: a horizontal time rail */
  Seq.layouts.rail = {
    zoomable: true,
    narrow: (S, box) => (!S.past("rail:wide", box.w, 520) ? { layout: "spine", note: T("Narrow block: shown as a vertical timeline. Widen it to see the horizontal timeline.", "区块较窄：改用竖向时间线。加宽后显示横向时间轨道。") } : null),
    render(S, box, how) {
      const E = S.vis, M = S.M, n = E.length, many = n > 120;
      const W = Math.round(box.w * S.zoom), H = Math.max(220, box.h);
      const x0 = 34, x1 = W - 34, sc = timeScale(S, E, x0, x1);
      const AX = sc.ordinal ? 6 : 24, y0 = Math.round(10 + (H - 20 - AX) / 2);
      const rOf = (e) => (many ? 3.3 : 4.6) + (e.weight - 1) * (many ? 0.9 : 1.25);
      // events close together become beads side by side; a crowd of 9+ becomes one count pill
      const groups = [];
      E.forEach((e) => { const x = sc.ex(e), g = groups[groups.length - 1]; if (!many && g && x - g.xl < 11) { g.list.push(e); g.xl = x; } else groups.push({ list: [e], xs: x, xl: x }); });
      const pos = new Map();
      groups.forEach((g) => { const m = g.list.length; g.cx = (g.xs + g.xl) / 2; if (m === 1) pos.set(g.list[0].id, g.xs); else if (m <= 8) g.list.forEach((e, j) => pos.set(e.id, g.cx + (j - (m - 1) / 2) * 11)); else { g.pill = true; g.list.forEach((e) => pos.set(e.id, g.cx)); } });
      // the rail: pieces between breaks, then the undated zone
      const ps = []; let a = x0;
      sc.breaks.forEach((b) => { ps.push([a, b.x0 + 4]); a = b.x1 - 4; });
      ps.push([a, sc.ordinal ? x1 : Math.max(a + 1, sc.endX)]);
      if (!sc.ordinal && sc.undW) ps.push([sc.undX0 - 14, x1]);
      const PL = pieces(ps), atX = (x) => PL.at(x);
      // labels: cards when there is text and room, else tinted chips; a crowd of 3+ beads shares one card
      const room = W / Math.max(1, n), cards = S.o.labels === "card" || (S.o.labels === "auto" && hasText(E) && n <= 16 && S.past("rail:cards", room, 110, 8));
      const items = [];
      groups.forEach((g, gi) => {
        if (g.list.length >= 3) {
          const k = "__cl:" + g.list[0].id, top = g.list.slice(0, 3), d0 = g.list[0].pt ? Seq.fmtT(g.list[0].pt, { short: true, oneYear: M.oneYear }) : "";
          items.push({ k, ev: k, i: g.list[0].vi, e: null, n: g.list.length, ax: g.cx, w: 186, at: atX(g.cx), r: rOf(g.list[0]), pref: gi % 2 ? 1 : -1, cls: "sq-l-cl",
            html: `<div class="sq-lab sq-chip sq-cluster"><span class="sq-dt">${esc(d0)}${d0 ? " · " : ""}${esc(T(`${g.list.length} events`, `${g.list.length} 个事件`))}</span><ul>${top.map((e) => `<li data-k="${esc(e.id)}" style="${Seq.styleOf(S, e)}"><i class="sq-sw"></i>${esc(L(e.title))}</li>`).join("")}</ul>${g.list.length > 3 ? `<span class="sq-more">${esc(T(`+${g.list.length - 3} more · click to zoom in`, `还有 ${g.list.length - 3} 个 · 点击放大`))}</span>` : ""}</div>` });
        } else g.list.forEach((e) => {
          const t = L(e.title), cjk = Seq.isCJK(t);
          const dl = (e.pt ? Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear }) : "") + (e.ongoing ? " – " + T("ongoing", "进行中") : e.pe ? " – " + Seq.fmtT(e.pe, { short: true, oneYear: M.oneYear, from: e.pt }) : "");
          const w = cards ? (S.past("rail:cardw", room, 190, 10) ? 214 : 186) : clamp(Math.max(Seq.measure(t, 12, 600), Seq.measure(dl, 10.5)) + 28, 60, 180);
          items.push({ k: e.id, ev: e.id, i: e.vi, e, ax: pos.get(e.id), w, at: atX(pos.get(e.id)), r: rOf(e), pref: e.vi % 2 ? 1 : -1, style: Seq.styleOf(S, e), cls: cards ? "sq-l-card" : "sq-l-chip", html: Seq.labelHTML(S, e, cards ? "card" : "chip") });
        });
      });
      const hs = S.measure(items);
      // two ways to pack: centred labels by importance, or flags (left edge at the anchor) placed right to left, where
      // a leader can never cross a label; keep whichever labels more (weighted by importance)
      const packRail = (mode) => {
        const P = Seq.packer(); P.add({ x: -1e4, y: y0 - 11, w: 2e4, h: 22 + AX });
        const placed = [], leaders = []; let score = 0;
        const order = mode === "flags" ? items.slice().sort((a, b) => b.ax - a.ax || b.i - a.i) : items.slice().sort(prio(S));
        order.forEach((it) => {
          const h = hs.get(it.k) || 30, cands = [];
          for (const side of [it.pref, -it.pref]) for (const f of mode === "flags" ? [Math.min(0.5, 13 / it.w)] : [0.5, 0.16, 0.84]) cands.push([side, f]);
          let best = null;
          for (const [side, f] of cands) {
            const r0 = { x: clamp(it.ax - it.w * f, 4, W - 4 - it.w), w: it.w, h, y: side < 0 ? y0 - 16 - h : y0 + 14 + AX };
            const r = P.stack(r0, side, side < 0 ? 4 : H - 4, 8); if (!r) continue;
            const ld = side < 0 ? { x: it.ax - 1.5, y: r.y + r.h, w: 3, h: y0 - 11 - (r.y + r.h) } : { x: it.ax - 1.5, y: y0 + 11 + AX, w: 3, h: r.y - (y0 + 11 + AX) };
            if (ld.h > 1 && P.hit(ld, 0)) continue;
            const tier = Math.abs(r.y - r0.y);
            if (mode === "flags") { if (!best || tier < best.tier - 1) best = { side, r, ld, tier }; continue; }
            if (f !== 0.5 && tier > 1) continue;
            best = { side, r, ld }; break;
          }
          if (!best) return;
          const { side, r, ld } = best;
          P.add(r); if (ld.h > 1) P.add(ld);
          placed.push({ k: it.k, x: r.x, y: r.y, w: it.w, at: it.at, side: side < 0 ? "up" : "down" });
          leaders.push({ key: "ld:" + it.k, k: it.ev, cls: "sq-leader", d: side < 0 ? `M${f1(it.ax)},${f1(y0 - it.r - 3)}V${f1(r.y + r.h + 2)}` : `M${f1(it.ax)},${f1(y0 + it.r + 3)}V${f1(r.y - 2)}`, at: it.at, style: it.style });
          score += it.e ? 1 + (it.e.weight - 1) * 0.6 : it.n * 0.8;
        });
        return { placed, leaders, score };
      };
      const pA = packRail("centre"), pB = pA.placed.length < items.length ? packRail("flags") : null;
      const { placed, leaders } = pB && S.past("rail:flags", pB.score - pA.score, 0.5, 1) ? pB : pA;
      const nLab = placed.reduce((s, p) => s + (p.k.startsWith("__cl:") ? groups.find((g) => "__cl:" + g.list[0].id === p.k).list.length : 1), 0);
      S.extraNote = nLab < n ? T(`${nLab} of ${n} events labelled; hover a dot for any event, or zoom in (+, Ctrl / ⌘ + wheel) to label more.`, `${n} 个事件中标注了 ${nLab} 个；悬停圆点可看任一事件，或放大（+、Ctrl / ⌘ + 滚轮）显示更多标签。`) : "";
      // scene
      const uid = S.uid, nowX = M.now != null && !sc.ordinal ? sc.x(M.now) : null;
      let fillTo = null;
      if (nowX != null && nowX >= x0 - 1 && nowX <= x1 + 1) fillTo = atX(nowX);
      else if (M.hasStatus) { const last = [...E].reverse().find((e) => e.status === "done" || e.status === "current"); if (last) fillTo = atX(pos.get(last.id)); }
      // "dotted": the part after today is planned, a floating dotted line that appears once the draw-in reaches today
      const dotted = (S.o.line === "dotted" || S.o.line === "dash") && fillTo != null && nowX != null;
      const paths = [{ key: "trace", cls: "sq-trace", d: PL.d(y0), reveal: "trace" }, dotted ? { key: "base", cls: "sq-track", d: PL.d(y0), reveal: "fill", to: fillTo } : { key: "base", cls: "sq-track", d: PL.d(y0), reveal: "draw" }];
      if (fillTo != null) paths.push({ key: "fill", cls: "sq-fill", d: PL.d(y0), reveal: "fill", to: fillTo, style: `stroke:url(#${uid}-fg)` });
      if (dotted) { const fut = ps.map(([a2, b2]) => [Math.max(a2, nowX + 7), b2]).filter(([a2, b2]) => b2 > a2 + 2); if (fut.length) paths.push({ key: "future", cls: "sq-future" + (S.o.line === "dash" ? " sq-future-dash" : ""), d: pieces(fut).d(y0), at: fillTo + 0.002, j: { a: [fut[0][0], y0], b: [fut[fut.length - 1][1], y0], from: "var(--accent-fill)", to: "var(--accent-pastel)" } }); }
      // ranges: an event with an end (or ongoing) draws a soft capsule along the rail
      const lanesEnd = [];
      let defs = `<linearGradient id="${uid}-fg" gradientUnits="userSpaceOnUse" x1="${x0}" x2="${f1(nowX ?? x1)}" y1="0" y2="0"><stop offset="0" stop-color="var(--accent-pastel)"/><stop offset="1" stop-color="var(--accent-fill)"/></linearGradient>`;
      E.forEach((e) => {
        if (!(e.end != null || e.ongoing) || e.t == null || sc.ordinal) return;
        const xs = pos.get(e.id), xe = e.ongoing ? Math.max(xs + 24, (nowX ?? x1) + 18) : sc.x(e.end);
        let ln = lanesEnd.findIndex((end) => end < xs - 6); if (ln < 0) { ln = lanesEnd.length; lanesEnd.push(0); } lanesEnd[ln] = xe; if (ln > 2) return;
        const y = y0 + [0, -8, 8][ln];
        if (e.ongoing) defs += `<linearGradient id="${uid}-rg-${e.vi}" gradientUnits="userSpaceOnUse" x1="${f1(xs)}" x2="${f1(xe)}" y1="0" y2="0"><stop offset="0" stop-color="var(--c)" stop-opacity=".55"/><stop offset=".7" stop-color="var(--c)" stop-opacity=".32"/><stop offset="1" stop-color="var(--c)" stop-opacity="0"/></linearGradient>`;
        paths.push({ key: "rg:" + e.id, k: e.id, cls: "sq-range" + (e.ongoing ? " sq-ongoing" : ""), d: `M${f1(xs)},${y}H${f1(xe)}`, at: atX(xs), style: Seq.styleOf(S, e) + (e.ongoing ? `;stroke:url(#${uid}-rg-${e.vi})` : "") });
      });
      paths.push(...leaders);
      const marks = [];
      groups.forEach((g) => {
        if (g.pill) { const k = "__cl:" + g.list[0].id, w = 14 + String(g.list.length).length * 7; marks.push({ key: k, k, x: g.cx, y: y0, at: atX(g.cx), cls: "sq-pillm", style: Seq.styleOf(S, g.list[0]), svg: `<rect class="sq-dhalo" x="${-w / 2 - 4.2}" y="-12.2" width="${w + 8.4}" height="24.4" rx="12.2"/><rect class="sq-dring" x="${-w / 2 - 1.5}" y="-9.5" width="${w + 3}" height="19" rx="9.5"/><rect class="sq-dcore" x="${-w / 2}" y="-8" width="${w}" height="16" rx="8"/><text class="sq-num" y=".36em">${g.list.length}</text>` }); return; }
        g.list.forEach((e) => marks.push({ k: e.id, x: pos.get(e.id), y: y0, at: atX(pos.get(e.id)), st: statusOf(S, e), style: Seq.styleOf(S, e), svg: Seq.dot(rOf(e), S.o.dot), pulse: e.status === "current" ? rOf(e) + 7 : 0, title: L(e.title) }));
      });
      // background: ticks, breaks, today
      const downLd = placed.filter((p2) => p2.side === "down").map((p2) => { const it = items.find((x) => x.k === p2.k); return [it.ax, 4]; });
      let bg = ticksSvg(S, sc, y0 + 22, W, (nowX != null ? [nowX] : []).concat(downLd)), over = "";
      sc.breaks.forEach((b) => { const cx = (b.x0 + b.x1) / 2; bg += `<path class="sq-brk" d="M${f1(cx - 6)},${y0 + 5}L${f1(cx - 2)},${y0 - 5}M${f1(cx + 2)},${y0 + 5}L${f1(cx + 6)},${y0 - 5}"/><text class="sq-tick sq-brkt" x="${f1(cx)}" y="${y0 + 23}">⋯ ${esc(Seq.fmtSpan(b.span))}</text>`; });
      if (!sc.ordinal && sc.undW) bg += `<text class="sq-tick" x="${f1(sc.undX0 + (Math.min(x1, sc.undX0 + (E.filter((e) => e.t == null).length - 1) * 32) - sc.undX0) / 2)}" y="${y0 + 23}">${esc(T("date unknown", "日期未知"))}</text>`;
      if (nowX != null && nowX >= x0 - 2 && nowX <= x1 + 2) { bg = `<line class="sq-today" x1="${f1(nowX)}" x2="${f1(nowX)}" y1="8" y2="${H - 8}"/>` + bg; over += `<span class="sq-todaychip" style="left:${f1(nowX)}px;top:${y0 + 12}px">${esc(T("Today", "今天"))}</span>`; }
      Seq.scene(S, { w: W, h: H, defs, bg, over, paths, marks, labels: placed, head: (p) => ({ x: PL.x(p), y: y0 }) }, how);
      const lay = { zoomable: true, reveal: Seq.svgReveal(S),
        focus: (sel) => setTrace(S, sel ? markAt(S, sel) : null),
        tipFor: (k) => { const g = groups.find((x) => "__cl:" + x.list[0].id === k); if (!g) return ""; return `<div class="ch-tt">${esc(T(`${g.list.length} events`, `${g.list.length} 个事件`))} <span class="ch-tl">· ${esc(g.list[0].pt ? Seq.fmtT(g.list[0].pt) : "")}</span></div><table>${g.list.slice(0, 12).map((e) => `<tr><td><i class="ch-sw" style="background:${Seq.colorOf(S, e).c}"></i>${esc(L(e.title))}</td><td class="r">${esc(e.pt ? Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear }) : "")}</td></tr>`).join("")}</table>${g.list.length > 12 ? `<div class="sq-tt-foot">${esc(T(`+${g.list.length - 12} more`, `还有 ${g.list.length - 12} 个`))}</div>` : ""}<div class="sq-tt-foot">${esc(T("Click to zoom in", "点击放大"))}</div>`; },
        click: (k, ev) => { if (!k.startsWith("__cl:")) return; const g = groups.find((x) => "__cl:" + x.list[0].id === k); if (!g) return false; const vr = S.view.getBoundingClientRect(); S.zoomBy(Math.min(4, 24 / S.zoom), vr.left + g.cx - S.view.scrollLeft); return false; } };
      return lay;
    },
  };

  /* ================================================================ 2. snake: stations on a serpentine path */
  Seq.layouts.snake = {
    narrow: (S, box) => (!S.past("snake:wide", box.w, 360) ? { layout: "spine", note: T("Narrow block: the steps are listed as a vertical timeline.", "区块较窄：步骤改为竖向列表。") } : null),
    render(S, box, how) {
      const E = S.vis, n = E.length, W = box.w, H = Math.max(160, box.h), M = S.M;
      const compact = n > 40, tiny = n > 100;
      const r = tiny ? 4.2 : compact ? 5.6 : 12.5, pad = 18, lead = compact ? 10 : 20;
      const titleW = E.map((e) => Seq.measure(L(e.title), 12, 600)).sort((a, b) => a - b);
      const sMin = compact ? (tiny ? 22 : 28) : clamp((titleW[Math.floor(titleW.length * 0.7)] || 80) / 1.7 + 30, 104, 160);
      const labelsFor = compact ? E.filter((e, i) => e.weight >= 2 || e.status === "current" || i === 0 || i === n - 1) : E;
      const mk = (w) => labelsFor.map((e) => ({ k: e.id, ev: e.id, w, cls: "sq-l-st", html: Seq.labelHTML(S, e, "text", { cls: "sq-st-lab", extra: compact ? "" : "" }) }));
      // label width, row gap (= the U-turn's diameter) and station spacing depend on each other: settle them in turn
      let lw = compact ? 128 : sMin - 14, hs, maxH = 0;
      const fit = (w) => { hs = S.measure(mk(w)); maxH = Math.max(0, ...hs.values()); return compact ? 2 * r + 12 + maxH + 8 : 2 * r + 10 + maxH + 22; };
      let rowGap = fit(lw), R = rowGap / 2;
      const labBelow = compact ? maxH + 10 : 0, sCap = compact ? 46 : 196;
      // the fewest columns that still fit the height: a tall block gets more rows, a wide one longer rows
      const cMax = Math.max(2, Math.floor((W - 2 * pad - 2 * R) / sMin) + 1);
      const geo = (c0) => { const rw = Math.ceil(n / c0), cc = Math.max(2, Math.ceil(n / rw)); return { rows: rw, c: cc, s: (W - 2 * pad - 2 * R) / Math.max(1, cc - 1), need: (rw - 1) * rowGap + 2 * r + (compact ? labBelow : maxH + 10) + 36 }; };
      let g = geo(cMax);
      for (let c0 = Math.min(3, cMax); c0 <= cMax; c0++) { const t = geo(c0); if (t.s <= sCap && t.need <= H - 8) { g = t; break; } }
      const rows = g.rows; let c = g.c;
      const sOf = () => Math.min((W - 2 * pad - 2 * R) / Math.max(1, c - 1), compact ? 42 : 220);
      let s = sOf();
      if (!compact) { lw = Math.min(200, s - 22); rowGap = fit(lw); R = rowGap / 2; s = sOf(); if (s - 22 < lw) { lw = s - 22; rowGap = fit(lw); R = rowGap / 2; s = sOf(); } }
      let need = (rows - 1) * rowGap + 2 * r + (compact ? labBelow : maxH + 10) + 36;
      // spare height: a little taller rows, but never so tall that the turns squeeze the labels
      const eMax = Math.max(0, W - 2 * pad - (compact ? 22 : lw + 22) * (c - 1) - 2 * R);
      if (rows > 1 && need < H) { const extra = Math.min((H - need) / (rows - 1), rowGap * 0.35, eMax); rowGap += extra; R = rowGap / 2; need += extra * (rows - 1); }
      s = sOf();
      const top = Math.round(18 + r + Math.max(0, (H - need) / 2)), xL = Math.round((W - (c - 1) * s) / 2), xR = xL + (c - 1) * s;
      const Y = (k) => top + k * rowGap, rowLen = xR - xL, turn = PI * R;
      const posOf = (i) => { const k = Math.floor(i / c), j = i % c; return { x: k % 2 === 0 ? xL + j * s : xR - j * s, y: Y(k), k }; };
      const along = (i) => { const k = Math.floor(i / c), j = i % c; return lead + k * (rowLen + turn) + j * s; };
      const total = along(n - 1) + lead;
      let d = `M${f1(xL - lead)},${f1(Y(0))}`;
      for (let k = 0; k < rows; k++) {
        const dir = k % 2 === 0 ? 1 : -1, xe = dir > 0 ? xR : xL;
        if (k < rows - 1) d += `H${f1(xe)}A${f1(R)},${f1(R)} 0 0 ${dir > 0 ? 1 : 0} ${f1(xe)},${f1(Y(k + 1))}`;
        else { const p = posOf(n - 1); d += `H${f1(p.x + dir * lead)}`; }
      }
      const head = (p) => {
        let l = p * total; if (l <= lead) return { x: xL - lead + l, y: Y(0) }; l -= lead;
        const k = Math.min(rows - 1, Math.floor(l / (rowLen + turn))), w = l - k * (rowLen + turn), dir = k % 2 === 0 ? 1 : -1;
        if (w <= rowLen || k === rows - 1) return { x: dir > 0 ? xL + w : xR - w, y: Y(k) };
        const th = (w - rowLen) / R; return dir > 0 ? { x: xR + R * Math.sin(th), y: Y(k) + R - R * Math.cos(th) } : { x: xL - R * Math.sin(th), y: Y(k) + R - R * Math.cos(th) };
      };
      // progress: up to the current station (or the last done one)
      let cur = -1; E.forEach((e, i) => { if (e.status === "done" || e.status === "current" || (!M.hasStatus && M.now != null && e.t != null && e.t <= M.now)) cur = i; });
      const uid = S.uid;
      const paths = [{ key: "trace", cls: "sq-trace sq-trace-snake", d, reveal: "trace" }, { key: "base", cls: "sq-track sq-track-snake", d, reveal: "draw" }];
      if (cur >= 0) paths.push({ key: "fill", cls: "sq-fill sq-fill-snake", d, reveal: "fill", to: along(cur) / total, style: `stroke:url(#${uid}-fg)` });
      const marks = E.map((e, i) => { const p = posOf(i), st = e.status || (cur >= 0 ? (i <= cur ? "done" : "upcoming") : null);
        const num = e.num ?? i + 1;
        const rr = compact ? r + (e.weight - 1) * 1.2 : r, svg = Seq.dot(rr, S.o.dot, false, compact ? "" : `<text class="sq-num" y=".36em">${esc(num)}</text>`);
        return { k: e.id, x: p.x, y: p.y, at: along(i) / total, st, pulse: e.status === "current" ? rr + (compact ? 6 : 8) : 0, style: S.colorBy === "category" && M.hasCats ? Seq.styleOf(S, e) : `--c:${Seq.statusColor(st || "done")};--ink-c:${Seq.statusInk(st || "done")}`, cls: compact ? "" : "sq-station", svg, title: L(e.title) }; });
      // labels under their station; ends of a row stay clear of the U-turn
      const P = Seq.packer(), labels = [];
      labelsFor.forEach((e) => { const i = E.indexOf(e), p = posOf(i), h = hs.get(e.id) || 30, w = lw;
        // a turn runs down beside the row's last station (right on even rows, left on odd ones), except on the last row
        let x = p.x - w / 2; const turnR = p.k < rows - 1 && p.k % 2 === 0, turnL = p.k < rows - 1 && p.k % 2 === 1, dy = r + 8, room = Math.sqrt(Math.max(0, R * R - (R - dy) * (R - dy))) - 8;
        if (turnR) x = Math.min(x, xR + room - w); if (turnL) x = Math.max(x, xL - room); x = clamp(x, 2, W - 2 - w);
        const rc = { x, y: p.y + r + (compact ? 6 : 8), w, h };
        if (compact && P.hit(rc, 6)) return; P.add(rc);
        labels.push({ k: e.id, x: rc.x, y: rc.y, w, at: along(i) / total + 1e-4 }); });
      S.extraNote = compact ? T(`${n} steps: labels for milestones only; hover any station.`, `${n} 步：只标注里程碑；悬停任一站点查看。`) : "";
      const defs = `<linearGradient id="${uid}-fg" gradientUnits="userSpaceOnUse" x1="0" x2="${W}" y1="0" y2="${f1(Y(rows - 1) + 1)}"><stop offset="0" stop-color="var(--accent-pastel)"/><stop offset="1" stop-color="var(--accent-fill)"/></linearGradient>`;
      Seq.scene(S, { w: W, h: Math.max(H, Math.ceil(need + 10)), defs, bg: "", paths, marks, labels, head }, how);
      S.stage.classList.toggle("sq-compact", compact);
      // a block holding the snake hugs its rows: the panel is asked for the height the rows need (no empty band
      // above and below, no inner scroll); a board grants it only when the panel is alone in its row
      const pnl = S.stage.closest(".panel"), gap = Math.ceil(need + 10) - box.h;
      if (pnl && Math.abs(gap) > 24) pnl.dispatchEvent(new CustomEvent("panel:prefer-height", { bubbles: true, cancelable: true, detail: { height: pnl.offsetHeight + gap, source: "snake" } }));
      return { reveal: Seq.svgReveal(S), introMs: clamp(600 + n * 55, 900, 2000), focus: (sel) => setTrace(S, sel ? markAt(S, sel) : null) };
    },
  };

  /* ================================================================ 3. metro: tracks that fork and merge */
  // Lanes: the main track is lane 0; each branch takes the nearest free lane (alternating above and below), and a
  // lane is reused once its branch has ended, like a git graph. Lines bend in smooth S-curves, never elbows.
  function metroModel(S) {
    const M = S.M, E = S.vis;
    const tracks = M.tracks.length ? M.tracks : [{ id: "_", label: "", i: 0 }];
    const evOf = new Map(tracks.map((t) => [t.id, []]));
    E.forEach((e) => { const tid = e.track ?? tracks[0].id; if (!evOf.has(tid)) evOf.set(tid, []); evOf.get(tid).push(e); });
    const T0 = tracks.filter((t) => (evOf.get(t.id) || []).length);
    const main = T0[0] || tracks[0];
    const parentOf = (t) => { if (t.parent) return t.parent; if (t.from && M.byId.has(t.from)) return M.byId.get(t.from).track ?? main.id; return main.id; };
    return { tracks: T0, main, evOf, parentOf };
  }
  Seq.layouts.metro = {
    zoomable: true,
    narrow: (S, box) => (!S.past("metro:wide", box.w, 640) ? { orient: "v", note: T("Narrow block: the tracks run downwards as a commit graph, one row per event.", "区块较窄：线路改为向下的提交图，每个事件一行。") } : null),
    render(S, box, how) { return S.orient === "v" ? metroV(S, box, how) : metroH(S, box, how); },
  };
  // a curve as a chain of small boxes, so labels may sit close beside it without touching it
  function curveObs(P, x0, y0, x1, y1, x2, y2, x3, y3) {
    const pt = (t) => { const u = 1 - t; return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]; };
    let [px, py] = pt(0);
    for (let i = 1; i <= 12; i++) { const [qx, qy] = pt(i / 12); P.add({ x: Math.min(px, qx) - 3, y: Math.min(py, qy) - 3, w: Math.abs(qx - px) + 6, h: Math.abs(qy - py) + 6 }); px = qx; py = qy; }
  }
  function laneAssign(tracks, span, parentOf, mainId, alternate) {
    const lanes = new Map([[mainId, 0]]), busy = new Map([[0, [[-Infinity, Infinity]]]]);
    const free = (ln, a, b) => !(busy.get(ln) || []).some(([p, q]) => a < q + 1 && b > p - 1);
    tracks.filter((t) => t.id !== mainId).sort((a, b) => span(a)[0] - span(b)[0]).forEach((t) => {
      const [a, b] = span(t), pl = lanes.get(parentOf(t)) ?? 0;
      const cand = []; for (let k = 1; k < 20; k++) { if (alternate) cand.push(pl + k, pl - k); else cand.push(pl + k); }
      const ln = cand.find((c) => c !== 0 && free(c, a, b)) ?? cand[0];
      lanes.set(t.id, ln); if (!busy.has(ln)) busy.set(ln, []); busy.get(ln).push([a, b]);
    });
    return lanes;
  }
  function metroH(S, box, how) {
    const M = S.M, E = S.vis, mm = metroModel(S), { tracks, main, evOf, parentOf } = mm;
    const W0 = box.w, H = Math.max(240, box.h);
    // columns: one per distinct time (or per event when undated), evenly spaced
    const keyOf = (e) => (M.ordinal || e.t == null ? "o" + e.vi : "t" + e.t);
    const cols = [...new Set(E.map(keyOf))], colIx = new Map(cols.map((c, i) => [c, i])), col = (e) => colIx.get(keyOf(e));
    // fit the block's width by default (labels thin out when columns get tight); zoom in for detail
    const nC = cols.length, padL = 30, ongo = tracks.some((t) => t.ongoing), Wz = W0 * S.zoom;
    const s = clamp((Wz - padL - (ongo ? 90 : 46)) / Math.max(1, nC - 1), 18, 170), padR = ongo ? s * 0.6 + 34 : 46, W = Math.max(Wz, Math.round(padL + padR + (nC - 1) * s));
    const X = (c) => padL + c * s;
    const fork = (t) => (t.from && M.byId.has(t.from) && M.byId.get(t.from).vi != null && E.includes(M.byId.get(t.from)) ? col(M.byId.get(t.from)) : Math.max(0, col(evOf.get(t.id)[0]) - 1));
    const merge = (t) => (t.to && M.byId.has(t.to) && E.includes(M.byId.get(t.to)) ? col(M.byId.get(t.to)) : null);
    const span = (t) => { const ev = evOf.get(t.id); return [fork(t), merge(t) ?? col(ev[ev.length - 1]) + (t.ongoing ? 0.6 : 0)]; };
    const lanes = laneAssign(tracks, span, parentOf, main.id, true);
    const lv = [...lanes.values()], lo = Math.min(...lv), hi = Math.max(...lv);
    // lanes share the height: as roomy as it allows (up to 96 px), never tighter than 50 px
    // room above the top lane and below the bottom one for a label each, then the date axis
    // 158 = the 74 px the centring leaves above the top lane at this gap + 84 below the bottom one, so the scene fits
    let gap = hi > lo ? clamp((H - 158) / (hi - lo), 50, 96) : 70;
    const top = Math.round(Math.max(58, (H - (hi - lo) * gap - 70) / 2 + 30)), Y = (ln) => top + (ln - lo) * gap;
    const Hc = Math.max(H, Math.round(top + (hi - lo) * gap + 84));
    const b = clamp(s * 0.82, 30, 62), uid = S.uid;
    const paths = [], marks = [], P = Seq.packer(), over = [];
    const trackColor = (t) => Seq.color(t.i, M.tracks.length), trackInk = (t) => Seq.ink(t.i, M.tracks.length);
    const xs = new Map(), ys = new Map(), xEnds = [];
    tracks.forEach((t) => {
      const ev = evOf.get(t.id), y = Y(lanes.get(t.id)), isMain = t.id === main.id;
      const pY = Y(lanes.get(parentOf(t)) ?? 0), fc = fork(t), mc = merge(t);
      ev.forEach((e) => { xs.set(e.id, Math.max(X(col(e)), isMain ? 0 : X(fc) + b * 0.92)); ys.set(e.id, y); });
      // a stopped track whose last station is not its stop runs on a short way and ends in a cross
      const lastEv = ev[ev.length - 1], stub = t.stopped && mc == null && !lastEv.stop;
      const xEnd = mc != null ? X(mc) : xs.get(lastEv.id) + (t.ongoing ? s * 0.55 : stub ? Math.min(28, s * 0.45) : 0);
      if (stub) xEnds.push({ x: xEnd, y, t });
      let d;
      if (isMain) d = `M${f1(xs.get(ev[0].id) - 12)},${y}H${f1(xEnd + 12)}`;
      else {
        const xf = X(fc); d = `M${f1(xf)},${pY}C${f1(xf + b * 0.55)},${pY} ${f1(xf + b * 0.45)},${y} ${f1(xf + b)},${y}`;
        curveObs(P, xf, pY, xf + b * 0.55, pY, xf + b * 0.45, y, xf + b, y);
        if (mc != null) { const xm = X(mc); d += `H${f1(Math.max(xf + b, xm - b))}C${f1(xm - b * 0.45)},${y} ${f1(xm - b * 0.55)},${pY} ${f1(xm)},${pY}`; curveObs(P, xm - b, y, xm - b * 0.45, y, xm - b * 0.55, pY, xm, pY); }
        else d += `H${f1(xEnd)}`;
      }
      const st = `--c:${trackColor(t)};--ink-c:${trackInk(t)}`;
      paths.push({ key: "tk:" + t.id, cls: "sq-line" + (isMain ? " sq-main" : "") + (t.ongoing ? " sq-ongoing" : "") + (t.stopped ? " sq-stopped" : ""), d, sweep: true, style: st + (t.ongoing ? `;stroke:url(#${uid}-og-${t.i})` : ""), tk: t.id });
      P.add({ x: (isMain ? xs.get(ev[0].id) - 12 : X(fc) + b) - 2, y: y - 4, w: xEnd - (isMain ? xs.get(ev[0].id) - 12 : X(fc) + b) + 4, h: 8 });
      // the track's name sits on its line, before its first station
      const nm = L(t.label);
      if (nm) { const w = Seq.measure(nm, 11, 600) + 18, x = isMain ? Math.max(4, xs.get(ev[0].id) - 12) : X(fc) + b + 4, rc = { x, y: y - 31, w, h: 21 }; P.add(rc); over.push(`<span class="sq-trk${Seq.warmIx(t.i, M.tracks.length) ? " sq-warm" : ""}" style="left:${f1(rc.x)}px;top:${f1(rc.y)}px;--c:${trackColor(t)};--ink-c:${trackInk(t)}" data-tk="${esc(t.id)}" data-at="${(Math.max(0, rc.x) / W).toFixed(4)}">${esc(nm)}</span>`); }
    });
    // stations: forks and merges are interchanges (a larger mark), unless the page sets interchange: false (one size)
    const inter = new Set(); tracks.forEach((t) => { if (t.from) inter.add(t.from); if (t.to) inter.add(t.to); });
    E.forEach((e) => { const t = M.tracks.find((x) => x.id === (e.track ?? main.id)) || main, big = inter.has(e.id) && S.o.interchange !== false;
      const r = big ? (S.o.evenDots ? 6 : 6.6) : S.o.evenDots ? 3.9 : 4.4 + (e.weight - 1) * 1.1, x = xs.get(e.id), y = ys.get(e.id);
      P.add({ x: x - r - 2, y: y - r - 2, w: 2 * r + 4, h: 2 * r + 4 });
      // a station marked stop on a stopped track is where that way was dropped: drawn as the cross
      const x0 = e.stop && t.stopped;
      marks.push({ k: e.id, x, y, at: x / W, cls: (big ? "sq-inter" : "") + (t.id === main.id ? " sq-onmain" : "") + (x0 ? " sq-xstop" : ""), st: statusOf(S, e), style: `--c:${trackColor(t)};--ink-c:${trackInk(t)}`, svg: x0 ? Seq.xmark(r) : Seq.dot(r, S.o.dot), pulse: e.status === "current" ? r + 7 : 0, title: L(e.title) }); });
    // stopped tracks without a stop station end in a cross of their own (not an event: nothing to click)
    xEnds.forEach(({ x, y, t }) => { P.add({ x: x - 8, y: y - 8, w: 16, h: 16 });
      const at = (dx, dy) => `${f1(x + dx)},${f1(y + dy)}`;
      const d = `M${at(-4.6, -4.8)}C${at(-1.7, -1.8)} ${at(1.8, 1.6)} ${at(4.8, 4.7)}M${at(4.7, -4.8)}C${at(1.8, -1.7)} ${at(-1.7, 1.8)} ${at(-4.8, 4.7)}`;
      const st = `--c:${trackColor(t)};--ink-c:${trackInk(t)}`;
      paths.push({ key: "txh:" + t.id, cls: "sq-xend sq-xend-halo", d, style: st, tk: t.id }, { key: "tx:" + t.id, cls: "sq-xend", d, style: st, tk: t.id }); });
    // labels: below the station, else above, else hover only
    // labels alternate below / above by column, so neighbours never compete for the same strip
    const items = E.map((e) => { const w = clamp(Math.max(Seq.measure(L(e.title), 12, 600), Seq.measure(e.pt ? Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear }) : "", 10.5), 40) + 8, 54, Math.min(168, Math.max(84, s * 1.85))); return { k: e.id, ev: e.id, i: e.vi, e, w, cls: "sq-l-met", html: Seq.labelHTML(S, e, "text", { cls: "sq-met-lab" }) }; });
    const hs = S.measure(items);
    const labels = [];
    items.sort((a, c) => inter.has(c.k) - inter.has(a.k) || c.e.weight - a.e.weight || a.i - c.i).forEach((it) => {
      const x = xs.get(it.k), y = ys.get(it.k), h = hs.get(it.k) || 28, pref = col(it.e) % 2 ? -1 : 1;
      // centred, slid along, then wholly beside the station (where a fork or merge curve takes the space next to it)
      const xs0 = [x - it.w / 2, x - it.w * 0.12, x - it.w * 0.88, x + 4, x - it.w - 4];
      for (const side of [pref, -pref]) for (const x0 of xs0) { const rc = { x: clamp(x0, 2, W - 2 - it.w), w: it.w, h, y: side > 0 ? y + 14 : y - 14 - h };
        if (rc.y < 2 || rc.y + rc.h > Hc - 22 || P.hit(rc, 4)) continue; P.add(rc); labels.push({ k: it.k, x: rc.x, y: rc.y, w: it.w, at: x / W + 1e-4, side: side > 0 ? "down" : "up" }); it.done = true; return; }
    });
    // second pass for what is left (usually stations at a fork or merge): the free side of the track first (away from
    // the curves that leave or join there), moved out a tier or sideways, with a leader back to the station. Past a
    // density threshold (columns under 34 px) the rest stay hover-only and the note says so.
    const leaders = [], dense = s < 34;
    const curveSide = (e) => { let up = 0, dn = 0; const y = ys.get(e.id);
      tracks.forEach((t) => { if (t.from !== e.id && t.to !== e.id) return; const ty = Y(lanes.get(t.id)); if (ty < y) up++; else if (ty > y) dn++; });
      if (e.track && e.track !== main.id) { const t = M.tracks.find((x) => x.id === e.track), py = Y(lanes.get(parentOf(t)) ?? 0); if (py < y) up += 0.5; else dn += 0.5; }
      return up === dn ? 0 : up > dn ? 1 : -1; };
    if (!dense) items.filter((it) => !it.done).forEach((it) => {
      const x = xs.get(it.k), y = ys.get(it.k), h = hs.get(it.k) || 28, r0 = inter.has(it.k) ? 8 : 6, free = curveSide(it.e) || (col(it.e) % 2 ? -1 : 1);
      const xs0 = [x - it.w / 2, x - it.w * 0.12, x - it.w * 0.88, x + 10, x - it.w - 10, x + 26, x - it.w - 26];
      for (const side of [free, -free]) for (let tier = 0; tier < 3; tier++) for (const x0 of xs0) {
        const rc = { x: clamp(x0, 2, W - 2 - it.w), w: it.w, h, y: side > 0 ? y + 14 + tier * (h + 8) : y - 14 - h - tier * (h + 8) };
        if (rc.y < 2 || rc.y + rc.h > Hc - 22 || P.hit(rc, 4)) continue;
        const tx = clamp(x, rc.x + 8, rc.x + it.w - 8), ty = side > 0 ? rc.y - 2 : rc.y + rc.h + 2, sy = y + side * (r0 + 2);
        const far = Math.hypot(tx - x, ty - sy) > 12, seg = [];
        if (far) { let ok = true; const nS = Math.max(4, Math.ceil(Math.hypot(tx - x, ty - sy) / 3)); for (let i = 1; i < nS && ok; i++) { const k = i / nS, px = x + (tx - x) * k, py = sy + (ty - sy) * k, b = { x: px - 1.5, y: py - 1.5, w: 3, h: 3 }; if (P.hit(b, 0)) ok = false; else seg.push(b); } if (!ok) continue; }
        P.add(rc); seg.forEach((b) => P.add(b)); it.done = true;
        labels.push({ k: it.k, x: rc.x, y: rc.y, w: it.w, at: x / W + 1e-4, side: side > 0 ? "down" : "up" });
        const t = M.tracks.find((q) => q.id === (it.e.track ?? main.id)) || main;
        if (far) leaders.push({ key: "ld:" + it.k, k: it.k, cls: "sq-leader", d: `M${f1(x)},${f1(sy)}L${f1(tx)},${f1(ty)}`, at: x / W + 1e-4, style: `--c:${trackColor(t)}` });
        return;
      }
    });
    const nLeft = E.length - labels.length;
    S.extraNote = nLeft ? (dense ? T(`${nLeft} of ${E.length} stations are too close together to label at this zoom; hover them, or zoom in (+).`, `${E.length} 个站点中有 ${nLeft} 个太密，这个缩放下无法标注；悬停查看，或放大（+）。`)
      : T(`${labels.length} of ${E.length} stations labelled; hover a station for the rest.`, `${E.length} 个站点中标注了 ${labels.length} 个；悬停站点查看其余。`)) : "";
    paths.push(...leaders);
    // dates along the bottom, one per column where they fit
    let bg = "", last = -1e9;
    const ss = S.sess, allow = ss ? (ss.mdates || (ss.mdates = new Set(S._mDates || []))) : null, shownD = [];
    if (!M.ordinal) cols.forEach((c, i) => { const e = E.find((x) => col(x) === i); if (!e || !e.pt) return; const lab = Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear }), w = Seq.measure(lab, 10.5); const x = X(i); if (x - w / 2 < last + 14) return;
      if (allow && !allow.has(e.id)) { ss.held = true; return; }
      last = x + w / 2; shownD.push(e.id); bg += `<text class="sq-tick" x="${f1(x)}" y="${Hc - 12}">${esc(lab)}</text>`; });
    S._mDates = shownD; if (ss) ss.mdates = new Set(shownD);
    const defs = tracks.filter((t) => t.ongoing).map((t) => { const ev = evOf.get(t.id), x1 = xs.get(ev[ev.length - 1].id); return `<linearGradient id="${uid}-og-${t.i}" gradientUnits="userSpaceOnUse" x1="${f1(x1)}" x2="${f1(x1 + s * 0.55)}" y1="0" y2="0"><stop offset="0" stop-color="${trackColor(t)}"/><stop offset="1" stop-color="${trackColor(t)}" stop-opacity="0"/></linearGradient>`; }).join("");
    const mainY = Y(0);
    Seq.scene(S, { w: W, h: Hc, defs, bg, over: over.join(""), paths, marks, labels, sweep: "x", head: (p) => ({ x: p * W, y: mainY }) }, how);
    S.stage.querySelectorAll(".sq-p.sq-line").forEach((n) => { const p = paths.find((x) => x.key === n.dataset.key); if (p) n.dataset.tk = p.tk; });
    return Object.assign(metroLay(S, mm, col, fork), { zoomable: true });
  }
  // lit set: the event, what came before it on its track, and its parent tracks up to where it forked
  function metroLay(S, mm, col, fork) {
    const M = S.M;
    const chain = (tid) => { const out = []; let t = M.tracks.find((x) => x.id === tid); let guard = 0; while (t && guard++ < 12) { out.push(t); const p = mm.parentOf(t); if (p === t.id) break; t = M.tracks.find((x) => x.id === p); if (!t || out.includes(t)) break; } return out; };
    return {
      reveal: Seq.svgReveal(S), introMs: 1400,
      related(id) { const e = M.byId.get(id), out = new Set([id]); if (!e) return out; const ch = chain(e.track ?? mm.main.id); let lim = col(e);
        ch.forEach((t, i) => { (mm.evOf.get(t.id) || []).forEach((x) => { if (col(x) <= lim) out.add(x.id); }); if (ch[i + 1] || i === 0) lim = Math.min(lim, fork(t)); });
        return out; },
      focus(sel) { const e = sel && M.byId.get(sel), ch = e ? new Set(chain(e.track ?? mm.main.id).map((t) => t.id)) : null;
        S.stage.querySelectorAll("[data-tk]").forEach((n) => n.classList.toggle("sq-dim", !!ch && !ch.has(n.dataset.tk))); },
      hover(k) { const e = k && M.byId.get(k); S.stage.querySelectorAll("[data-tk]").forEach((n) => n.classList.toggle("sq-tkhov", !!e && n.dataset.tk === (e.track ?? mm.main.id))); },
    };
  }
  // narrow: a commit graph — one row per event, lanes as thin columns on the left, the text on the right
  function metroV(S, box, how) {
    const M = S.M, E = S.vis, mm = metroModel(S), { tracks, main, evOf, parentOf } = mm, W = box.w;
    const rowH = 50, top = 22, laneW = 18;
    const row = (e) => e.vi, Yr = (i) => top + i * rowH + rowH / 2;
    const fork = (t) => (t.from && M.byId.has(t.from) && E.includes(M.byId.get(t.from)) ? row(M.byId.get(t.from)) : Math.max(0, row(evOf.get(t.id)[0]) - 1));
    const merge = (t) => (t.to && M.byId.has(t.to) && E.includes(M.byId.get(t.to)) ? row(M.byId.get(t.to)) : null);
    const span = (t) => { const ev = evOf.get(t.id); return [fork(t), merge(t) ?? row(ev[ev.length - 1])]; };
    const lanes = laneAssign(tracks, span, parentOf, main.id, false);
    const nL = Math.max(...lanes.values()) + 1, X = (ln) => 22 + ln * laneW, textX = X(nL - 1) + 22, H = top + E.length * rowH + 16;
    const b = rowH * 0.7, paths = [], marks = [], labels = [];
    tracks.forEach((t) => { const ev = evOf.get(t.id), x = X(lanes.get(t.id)), isMain = t.id === main.id, px = X(lanes.get(parentOf(t)) ?? 0), fr = fork(t), mr = merge(t);
      const yEnd = mr != null ? Yr(mr) : Yr(row(ev[ev.length - 1])) + (t.ongoing ? rowH * 0.6 : 0);
      let d; if (isMain) d = `M${x},${f1(Yr(row(ev[0])) - 10)}V${f1(yEnd + 10)}`;
      else { const yf = Yr(fr); d = `M${px},${f1(yf)}C${px},${f1(yf + b * 0.55)} ${x},${f1(yf + b * 0.45)} ${x},${f1(yf + b)}`; if (mr != null) { const ym = Yr(mr); d += `V${f1(Math.max(yf + b, ym - b))}C${x},${f1(ym - b * 0.45)} ${px},${f1(ym - b * 0.55)} ${px},${f1(ym)}`; } else d += `V${f1(yEnd)}`; }
      paths.push({ key: "tk:" + t.id, cls: "sq-line sq-line-v" + (t.id === main.id ? " sq-main" : "") + (t.ongoing ? " sq-ongoing" : ""), d, sweep: true, style: `--c:${Seq.color(t.i, M.tracks.length)};--ink-c:${Seq.ink(t.i, M.tracks.length)}`, tk: t.id }); });
    const inter = new Set(); tracks.forEach((t) => { if (t.from) inter.add(t.from); if (t.to) inter.add(t.to); });
    const items = E.map((e) => { const t = M.tracks.find((x) => x.id === (e.track ?? main.id)) || main;
      const chip = M.tracks.length > 1 ? ` <span class="sq-trk sq-trk-in${Seq.warmIx(t.i, M.tracks.length) ? " sq-warm" : ""}" style="--c:${Seq.color(t.i, M.tracks.length)};--ink-c:${Seq.ink(t.i, M.tracks.length)}">${esc(L(t.label))}</span>` : "";
      return { k: e.id, ev: e.id, e, t, w: Math.max(120, W - textX - 12), cls: "sq-l-git", html: Seq.labelHTML(S, e, "text", { cls: "sq-git-lab", extra: chip }) }; });
    S.measure(items);
    items.forEach((it) => { const e = it.e, x = X(lanes.get(it.t.id)), y = Yr(row(e)), big = inter.has(e.id) && S.o.interchange !== false, r = big ? (S.o.evenDots ? 4.8 : 5.6) : S.o.evenDots ? 3.6 : 4.2;
      const x0 = e.stop && it.t.stopped;
      marks.push({ k: e.id, x, y, at: y / H, cls: (big ? "sq-inter" : "") + (it.t.id === main.id ? " sq-onmain" : "") + (x0 ? " sq-xstop" : ""), st: statusOf(S, e), style: `--c:${Seq.color(it.t.i, M.tracks.length)};--ink-c:${Seq.ink(it.t.i, M.tracks.length)}`, svg: x0 ? Seq.xmark(r) : Seq.dot(r, S.o.dot), pulse: e.status === "current" ? r + 6 : 0, title: L(e.title) });
      labels.push({ k: e.id, x: textX, y: y - 17, w: it.w, at: y / H + 1e-4 }); });
    S.extraNote = "";
    Seq.scene(S, { w: W, h: H, bg: E.map((e, i) => (i % 2 ? `<rect class="sq-zebra" x="0" y="${top + i * rowH}" width="${W}" height="${rowH}" rx="8"/>` : "")).join(""), paths, marks, labels, sweep: "y", head: (p) => ({ x: X(0), y: p * H }) }, how);
    S.stage.querySelectorAll(".sq-p.sq-line").forEach((n) => { const p = paths.find((x) => x.key === n.dataset.key); if (p) n.dataset.tk = p.tk; });
    return metroLay(S, mm, row, fork);
  }

  /* ================================================================ 4. stem: an organic stem with leaves */
  const leafSVG = (Lf, Wd, style, r) => style === "bud" ? Seq.dot(r, "layered") :
    `<path class="sq-leaf-sh" d="M0,0C${f1(Lf * 0.25)},${f1(-Wd)} ${f1(Lf * 0.7)},${f1(-Wd * 0.85)} ${f1(Lf)},0C${f1(Lf * 0.7)},${f1(Wd * 0.85)} ${f1(Lf * 0.25)},${f1(Wd)} 0,0Z" transform="translate(.6,1.6)"/>` +
    `<path class="sq-leaf-a" d="M0,0C${f1(Lf * 0.25)},${f1(-Wd)} ${f1(Lf * 0.7)},${f1(-Wd * 0.85)} ${f1(Lf)},0Q${f1(Lf * 0.5)},${f1(Wd * 0.08)} 0,0Z"/>` +
    `<path class="sq-leaf-b" d="M0,0Q${f1(Lf * 0.5)},${f1(Wd * 0.08)} ${f1(Lf)},0C${f1(Lf * 0.7)},${f1(Wd * 0.85)} ${f1(Lf * 0.25)},${f1(Wd)} 0,0Z"/>`;
  Seq.layouts.stem = {
    narrow: (S, box) => (!S.past("stem:wide", box.w, 640) ? { orient: "v", note: T("Narrow block: the stem grows downwards.", "区块较窄：茎改为向下生长。") } : null),
    render(S, box, how) { return S.orient === "v" ? stemV(S, box, how) : stemH(S, box, how); },
  };
  const stemPath = (pts, th0, th1) => {
    // a tapered ribbon along the points: thick at the root, fine at the tip
    const N = pts.length - 1, up = [], dn = [];
    pts.forEach(([x, y], i) => { const [xa, ya] = pts[Math.max(0, i - 1)], [xb, yb] = pts[Math.min(N, i + 1)], dx = xb - xa, dy = yb - ya, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, h = (th0 + (th1 - th0) * Math.pow(i / N, 0.9)) / 2;
      up.push([x + nx * h, y + ny * h]); dn.push([x - nx * h, y - ny * h]); });
    const sm = (P) => P.map((p, i) => (i === 0 ? `${f1(p[0])},${f1(p[1])}` : `Q${f1(P[i - 1][0])},${f1(P[i - 1][1])} ${f1((P[i - 1][0] + p[0]) / 2)},${f1((P[i - 1][1] + p[1]) / 2)}`)).join(" ");
    const r0 = th0 / 2;
    return `M${sm(up)}L${f1(up[N][0])},${f1(up[N][1])}L${f1(pts[N][0])},${f1(pts[N][1])}L${f1(dn[N][0])},${f1(dn[N][1])}L${sm(dn.slice().reverse()).replace(/^/, "")}A${f1(r0)},${f1(r0)} 0 0 1 ${f1(up[0][0])},${f1(up[0][1])}Z`;
  };
  function stemH(S, box, how) {
    const E = S.vis, M = S.M, n = E.length, W = box.w, H = Math.max(240, box.h), many = n > 36;
    const x0 = 30, x1 = W - 44, sc = timeScale(S, E, x0 + 26, x1 - 34), z = clamp(H / 380, 1, 1.4);
    const y0 = Math.round(H * 0.5), A = clamp(H * 0.032, 5, 12), lam = clamp((x1 - x0) / 2.3, 240, 480);
    const sy = (x) => y0 + A * Math.sin((2 * PI * (x - x0)) / lam), slope = (x) => ((A * 2 * PI) / lam) * Math.cos((2 * PI * (x - x0)) / lam);
    const pts = []; for (let i = 0; i <= 90; i++) { const x = x0 + ((x1 - x0) * i) / 90; pts.push([x, sy(x)]); }
    const P = Seq.packer(), uid = S.uid, leafStyle = S.o.leaf;
    P.add({ x: x0 - 4, y: y0 - A - 6, w: x1 - x0 + 8, h: 2 * A + 12 });
    const nowX0 = M.now != null && !sc.ordinal ? clamp(sc.x(M.now), x0, x1) : null;
    if (nowX0 != null && nowX0 < x1 - 4) P.add({ x: nowX0 - 30, y: sy(nowX0) + A + 10, w: 60, h: 24 });
    sc.breaks.forEach((b2) => { const cx = (b2.x0 + b2.x1) / 2; P.add({ x: cx - 42, y: sy(cx) + A + 6, w: 84, h: 20 }); });
    const marks = [], paths = [], items = [];
    E.forEach((e) => {
      const x = sc.ex(e), y = sy(x), side = e.vi % 2 ? 1 : -1, w = e.weight, ang = Math.atan(slope(x));
      const tw = ((many ? 8 : 12) + (w - 1) * 3) * z, ta = ang + side * (PI / 2 - 0.5);
      const bx = x + tw * Math.cos(ta), by = y + tw * Math.sin(ta);
      const Lf = (many ? [12, 16, 22] : [19, 26, 35])[w - 1] * z, Wd = Lf * 0.4, phi = ang + side * 0.72, r = (3.4 + w * 1.4) * Math.min(z, 1.2);
      const tx = bx + (leafStyle === "bud" ? r : Lf) * Math.cos(phi), ty = by + (leafStyle === "bud" ? r : Lf) * Math.sin(phi);
      const at = (x - x0) / (x1 - x0);
      paths.push({ key: "tw:" + e.id, k: e.id, cls: "sq-twig", d: `M${f1(x)},${f1(y)}Q${f1(x + tw * 0.08)},${f1(y + side * tw * 0.75)} ${f1(bx)},${f1(by)}`, at });
      marks.push({ k: e.id, x: bx, y: by, at: at + 0.002, st: statusOf(S, e), style: Seq.styleOf(S, e), cls: "sq-leafm", svg: `<g class="sq-sway" style="animation-delay:${-(e.vi * 0.9) % 7}s"><g transform="rotate(${f1((phi * 180) / PI)})">${leafSVG(Lf, Wd, leafStyle, r)}</g></g>`, title: L(e.title) });
      const xs = [bx, tx, bx + Wd * Math.sin(phi), bx - Wd * Math.sin(phi)], ys = [by, ty, by - Wd * Math.cos(phi), by + Wd * Math.cos(phi)];
      P.add({ x: Math.min(...xs) - 2, y: Math.min(...ys) - 2, w: Math.max(...xs) - Math.min(...xs) + 4, h: Math.max(...ys) - Math.min(...ys) + 4 });
      const big = w >= 3 && !many, lab = Seq.labelHTML(S, e, big ? "chip" : "text", { cls: "sq-stem-lab", body: big });
      const tW = Math.max(Seq.measure(L(e.title), big ? 13 : 12, 600), Seq.measure(e.pt ? Seq.fmtT(e.pt) : "", 10.5), big && L(e.text) ? Seq.measure(L(e.text), 11.5, 400) / 1.8 : 0);
      items.push({ k: e.id, ev: e.id, e, i: e.vi, tx, ty, side, at, style: Seq.styleOf(S, e), w: big ? clamp(tW + 26, 150, 250) : clamp(tW + 6, 50, 168), html: big ? Seq.labelHTML(S, e, "card") : lab, cls: big ? "sq-l-card sq-l-stem" : "sq-l-stem" });
    });
    const hs = S.measure(items);
    const labels = [], lead = [];
    items.sort(prio(S)).forEach((it) => { const h = hs.get(it.k) || 30;
      for (const side of [it.side, -it.side]) for (const f of [0.3, 0.08, 0.7]) {
        if (side !== it.side && Math.abs(it.ty - y0) > 30) continue;
        const r0 = { x: clamp(it.tx - it.w * (it.side === side ? f : 0.5), 4, W - 4 - it.w), w: it.w, h, y: side < 0 ? it.ty - 6 - h : it.ty + 6 };
        const r = P.stack(r0, side, side < 0 ? 4 : H - 22, 7); if (!r) continue;
        P.add(r); labels.push({ k: it.k, x: r.x, y: r.y, w: it.w, at: it.at + 0.003 });
        const ey = side < 0 ? r.y + r.h : r.y; if (Math.abs(ey - it.ty) > 12 && side === it.side) lead.push({ key: "ld:" + it.k, k: it.k, cls: "sq-leader sq-leader-stem", d: `M${f1(it.tx)},${f1(it.ty)}L${f1(clamp(it.tx, r.x + 8, r.x + it.w - 8))},${f1(ey + (side < 0 ? 2 : -2))}`, at: it.at + 0.003, style: Seq.styleOf(S, it.e) });
        return; } });
    S.extraNote = labels.length < n ? T(`${labels.length} of ${n} leaves labelled; hover a leaf for the rest.`, `${n} 片叶子中标注了 ${labels.length} 片；悬停叶子查看其余。`) : "";
    const nowX = M.now != null && !sc.ordinal ? clamp(sc.x(M.now), x0, x1) : null, nf = nowX != null ? (nowX - x0) / (x1 - x0) : 1;
    const defs = `<linearGradient id="${uid}-stem" gradientUnits="userSpaceOnUse" x1="${x0}" x2="${x1}" y1="0" y2="0"><stop offset="0" stop-color="var(--accent-fill)"/><stop offset="${f1(nf * 0.97)}" stop-color="var(--accent-pastel)"/><stop offset="${f1(Math.min(1, nf * 0.97 + 0.02))}" stop-color="var(--accent-pastel)" stop-opacity=".55"/><stop offset="1" stop-color="var(--accent-pastel)" stop-opacity=".35"/></linearGradient>`;
    paths.unshift({ key: "stem", cls: "sq-stem", d: stemPath(pts, 7 * z, 1.6), sweep: true, style: `fill:url(#${uid}-stem)` });
    paths.push(...lead);
    let bg = ticksSvg(S, sc, H - 6, W), over = "";
    sc.breaks.forEach((b2) => { const cx = (b2.x0 + b2.x1) / 2, cy = sy(cx); bg += `<path class="sq-brk" d="M${f1(cx - 6)},${f1(cy + 7)}L${f1(cx - 1)},${f1(cy - 7)}M${f1(cx + 1)},${f1(cy + 7)}L${f1(cx + 6)},${f1(cy - 7)}"/><text class="sq-tick sq-brkt" x="${f1(cx)}" y="${f1(cy + A + 20)}">⋯ ${esc(Seq.fmtSpan(b2.span))}</text>`; });
    if (nowX != null && nowX < x1 - 4) over += `<span class="sq-todaychip sq-today-stem" style="left:${f1(nowX)}px;top:${f1(sy(nowX) + A + 12)}px">${esc(T("Today", "今天"))}</span>`;
    Seq.scene(S, { w: W, h: H, defs, bg, over, paths, marks, labels, sweep: "x", head: (p) => { const x = x0 + p * (x1 - x0); return { x, y: sy(x) }; } }, how);
    return { reveal: Seq.svgReveal(S), introMs: clamp(900 + n * 50, 1200, 2200) };
  }
  // narrow: the stem runs down the left edge, leaves to the right, one row per event
  function stemV(S, box, how) {
    const E = S.vis, n = E.length, W = box.w, x0 = 26, A = 5, lam = 260, leafStyle = S.o.leaf;
    const sx = (y) => x0 + A * Math.sin((2 * PI * y) / lam);
    const textX = 84, tw = Math.max(110, W - textX - 10);
    const items = E.map((e) => ({ k: e.id, ev: e.id, e, w: tw, cls: "sq-l-stemv" + (e.weight >= 3 ? " sq-l-card" : ""), style: Seq.styleOf(S, e), html: Seq.labelHTML(S, e, e.weight >= 3 ? "card" : "text", { cls: "sq-stem-lab", body: e.weight >= 2 }) }));
    const hs = S.measure(items);
    // spaced by date like the rail (same scale, same labelled breaks), on a length that leaves room for every label;
    // where labels would overlap they push the next ones down, so order and rough spacing survive
    const need = items.reduce((t, it) => t + Math.max(hs.get(it.k) || 30, 30) + 14, 0);
    const Lh = Math.max(box.h - 36, need * 1.25), sc = timeScale(S, E, 18, 18 + Lh);
    const seq = items.map((it) => ({ it, t: sc.ex(it.e), h: Math.max(hs.get(it.k) || 30, 30) }))
      .concat(sc.breaks.map((b2) => ({ brk: b2, t: (b2.x0 + b2.x1) / 2 - 11, h: 22 }))).sort((p, q) => p.t - q.t);
    let bottom = 6; seq.forEach((r) => { r.y = Math.max(r.t, bottom + (r.brk ? 6 : 12)); bottom = r.y + r.h; });
    const rows = seq.filter((r) => r.it), brks = seq.filter((r) => r.brk);
    const H = Math.max(box.h, bottom + 18), marks = [], paths = [], labels = [];
    const pts = []; for (let i = 0; i <= 80; i++) { const yy = 6 + ((H - 18) * i) / 80; pts.push([sx(yy), yy]); }
    rows.forEach(({ it, y: ry, h }, i) => { const e = it.e, cy = ry + Math.min(h, 40) / 2, x = sx(cy), w = e.weight;
      const Lf = [19, 25, 32][w - 1], Wd = Lf * 0.4, r = 3.4 + w * 1.4, bx = x + 12, by = cy + 2, phi = -0.32 + (i % 2) * 0.5;
      paths.push({ key: "tw:" + e.id, k: e.id, cls: "sq-twig", d: `M${f1(x)},${f1(cy - 6)}Q${f1(x + 4)},${f1(cy)} ${f1(bx)},${f1(by)}`, at: cy / H });
      marks.push({ k: e.id, x: bx, y: by, at: cy / H + 0.002, st: statusOf(S, e), style: Seq.styleOf(S, e), cls: "sq-leafm", svg: `<g class="sq-sway" style="animation-delay:${-(i * 0.9) % 7}s"><g transform="rotate(${f1((phi * 180) / PI)})">${leafSVG(Lf, Wd, leafStyle, r)}</g></g>`, title: L(e.title) });
      labels.push({ k: e.id, x: textX, y: ry, w: tw, at: cy / H + 0.004 }); });
    paths.unshift({ key: "stem", cls: "sq-stem", d: stemPath(pts, 6, 1.6), sweep: true, style: `fill:url(#${S.uid}-stemv)` });
    const defs = `<linearGradient id="${S.uid}-stemv" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="${H}"><stop offset="0" stop-color="var(--accent-fill)"/><stop offset="1" stop-color="var(--accent-pastel)"/></linearGradient>`;
    S.extraNote = "";
    // a quiet stretch: two short slants across the stem and "⋯ 2 years" in the text column
    const bg = brks.map((r) => { const cy = r.y + 11, cx = sx(cy); return `<path class="sq-brk" d="M${f1(cx - 6)},${f1(cy + 1)}L${f1(cx + 6)},${f1(cy - 4)}M${f1(cx - 6)},${f1(cy + 5)}L${f1(cx + 6)},${f1(cy)}"/><text class="sq-tick sq-brkt" x="${textX}" y="${f1(cy + 4)}" style="text-anchor:start">⋯ ${esc(Seq.fmtSpan(r.brk.span))}</text>`; }).join("");
    Seq.scene(S, { w: W, h: H, defs, bg, paths, marks, labels, sweep: "y", head: (p) => ({ x: sx(p * H), y: p * H }) }, how);
    return { reveal: Seq.svgReveal(S), introMs: clamp(900 + n * 50, 1200, 2200) };
  }
})(typeof window !== "undefined" ? window : this);
