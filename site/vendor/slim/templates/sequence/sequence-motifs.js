/* Progress motifs: one staged project drawn as a picture of a journey. Vanilla JS, offline; needs
   references/tokens.css and sequence-motifs.css.

     SequenceMotifs.mount(el, { data, motif, intro, fit, scrub }) → { destroy, intro, relayout }
       intro: false shows the picture already walked (a motif seen before); fit: the view takes the motif's own height;
       scrub: false turns off the drag (with the Gesture kit loaded, a drag across the picture keeps the nearest stage)
     SequenceMotifs.demo()   a 9-stage project with 2 milestones, 1 blocked stage, today inside stage 6, 4 dropped tries
     SequenceMotifs.list     [{ id, en, zh, h }]: rail, stem, footprints, prints, stairs, climb, garden, dfs, stones, trail

   Data: { title, now: "2026-12-11", stages: [{ id, title, start, end, status: done | current | upcoming | blocked,
   milestone, note, reason, tries: [{ title, start, end, why }] }] } (labels "text" or { en, zh }). The first upcoming
   stage after the current one reads as "next". Every motif carries the same meaning: done / current (breathing, with
   its share done) / next / blocked (and why) / milestones / dates; where the picture has a length, length is time.
   tries are ways tried during a stage and dropped; the maze of tries (dfs) draws each as a walked dead end.
   Reading: hover previews a stage (its card follows), click locks it (the card stays to be read and copied, the rest
   fades while the current stage keeps breathing), an empty click or Esc returns; ← / → walk the stages.
   Motion: the walked part draws itself in once when the block comes into view (Replay plays it again): a figure hops
   up the stairs or across the stones, the maze replays its search; at rest the current stage's halo moves, leaves
   sway and water drifts, all switched off by reduced motion.
   Narrow: below a motif's minW (600 px unless it says) every motif is drawn as one downward rail and a note says so. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const EASE = "cubic-bezier(.22,.8,.24,1)", SPRING = "cubic-bezier(.34,1.56,.64,1)";
  const zh = () => /^zh/i.test(document.documentElement.lang || "");
  const T = (en, z) => (zh() && z ? z : en);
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
  const L = SlimText.for("Sequence");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const f1 = (v) => Math.round(v * 10) / 10;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm");
  const DAY = 864e5, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const ms = (s) => { const [y, m, d] = String(s).split("-").map(Number); return Date.UTC(y, m - 1, d || 1); };
  const fmt = (t) => { const d = new Date(t); return zh() ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日` : `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
  const range = (a, b) => {
    const A = new Date(a), B = new Date(b), same = A.getUTCMonth() === B.getUTCMonth();
    if (zh()) return same ? `${A.getUTCMonth() + 1}月${A.getUTCDate()}–${B.getUTCDate()}日` : `${fmt(a)} – ${fmt(b)}`;
    return same ? `${A.getUTCDate()}–${B.getUTCDate()} ${MON[B.getUTCMonth()]}` : `${fmt(a)} – ${fmt(b)}`;
  };
  const span = (days) => days < 15 ? T(`${days} days`, `${days} 天`) : T(`${Math.round(days / 7)} weeks`, `${Math.round(days / 7)} 周`);

  /* ---------------------------------------------------------------- the demo project */
  const demo = () => ({
    title: { en: "Benchmark v4 annotation", zh: "基准 v4 标注" }, now: "2026-12-11",
    stages: [
      { id: "s1", title: { en: "Scope the questions", zh: "确定问题" }, start: "2026-09-01", end: "2026-09-12", status: "done", note: { en: "Six questions the benchmark must answer, agreed with the partners.", zh: "和合作方商定基准必须回答的六个问题。" } },
      { id: "s2", title: { en: "Collect tasks", zh: "收集任务" }, start: "2026-09-13", end: "2026-10-03", status: "done", note: { en: "1,340 candidate tasks from three partner pools; 140 duplicates dropped.", zh: "从三个合作方题库收集 1,340 个候选任务，去掉 140 个重复。" },
        tries: [{ title: { en: "Scrape public forums", zh: "抓取公开论坛" }, start: "2026-09-13", end: "2026-09-21", why: { en: "The licences of most threads were unclear.", zh: "大多数帖子的许可不清楚。" } },
          { title: { en: "Model-written tasks", zh: "模型生成任务" }, start: "2026-09-22", end: "2026-09-26", why: { en: "Too easy: the baseline solved 92% of them.", zh: "太简单：基线模型能解出其中 92%。" } }] },
      { id: "s3", title: { en: "Write guidelines", zh: "撰写指南" }, start: "2026-10-04", end: "2026-10-17", status: "done", note: { en: "Guideline v4 with 22 worked examples.", zh: "指南 v4，含 22 个示例。" } },
      { id: "s4", title: { en: "Pilot annotation", zh: "试标注" }, start: "2026-10-18", end: "2026-10-31", status: "done", milestone: { en: "Pilot passed", zh: "试标通过" }, note: { en: "Two annotators on 60 items; agreement 0.81, above the 0.75 bar.", zh: "两名标注员标 60 条；一致性 0.81，高于 0.75 的门槛。" },
        tries: [{ title: { en: "Crowd annotators", zh: "众包标注员" }, start: "2026-10-18", end: "2026-10-23", why: { en: "Agreement 0.52, far below the 0.75 bar.", zh: "一致性只有 0.52，远低于 0.75 的门槛。" } }] },
      { id: "s5", title: { en: "Annotate 1,200 items", zh: "标注 1,200 条" }, start: "2026-11-01", end: "2026-12-04", status: "done", note: { en: "Two annotators per item, in ten batches.", zh: "每条两名标注员，分十批完成。" } },
      { id: "s6", title: { en: "Adjudicate", zh: "仲裁" }, start: "2026-12-05", end: "2026-12-18", status: "current", note: { en: "A senior reviewer settles 214 disagreements and writes why.", zh: "资深审阅人裁定 214 处分歧并写明理由。" },
        tries: [{ title: { en: "Majority vote", zh: "多数投票" }, start: "2026-12-05", end: "2026-12-08", why: { en: "38% of the disagreements were ties.", zh: "38% 的分歧是平票。" } }] },
      { id: "s7", title: { en: "Write the report", zh: "撰写报告" }, start: "2026-12-19", end: "2027-01-08", status: "upcoming", note: { en: "Agreement tables, the final labels and a changelog.", zh: "一致性表格、最终标签和更新记录。" } },
      { id: "s8", title: { en: "Partner review", zh: "合作方审阅" }, start: "2027-01-09", end: "2027-01-22", status: "blocked", reason: { en: "Waiting for the licence review of 40 source repositories.", zh: "等待 40 个来源仓库的许可审查。" }, note: { en: "Four partner labs read the report and a sample of items.", zh: "四家合作实验室审阅报告和抽样条目。" } },
      { id: "s9", title: { en: "Publish", zh: "发布" }, start: "2027-01-23", end: "2027-02-02", status: "upcoming", milestone: { en: "Public release", zh: "公开发布" }, note: { en: "Release with the dataset card and the method.", zh: "随数据集说明和方法一起发布。" } },
    ],
  });

  // the model: times, shares of the whole span, the current stage and how far into it today is
  function model(data) {
    const S = data.stages.map((s, i) => ({ ...s, i, s: ms(s.start), e: ms(s.end) + DAY }));
    const t0 = S[0].s, t1 = S[S.length - 1].e, now = data.now ? ms(data.now) + DAY / 2 : null, tot = t1 - t0;
    let cur = S.findIndex((s) => s.status === "current");
    let seenCur = false;
    S.forEach((s) => { s.days = Math.round((s.e - s.s) / DAY); s.f0 = (s.s - t0) / tot; s.f1 = (s.e - t0) / tot;
      if (s.status === "current") seenCur = true; else if (seenCur && s.status === "upcoming" && !S.some((x) => x.st === "next")) s.st = "next";
      s.st = s.st || s.status; });
    if (cur < 0) cur = S.reduce((a, s) => (s.status === "done" ? s.i : a), -1);
    const c = S[cur] || null, p = c && now != null ? clamp((now - c.s) / (c.e - c.s), 0, 1) : 0;
    const fNow = now != null ? clamp((now - t0) / tot, 0, 1) : c ? c.f1 : 0;
    const days = S.map((s) => s.days), dMin = Math.min(...days), dMax = Math.max(...days);
    S.forEach((s) => (s.w = dMax > dMin ? (s.days - dMin) / (dMax - dMin) : 0.5));
    S.forEach((s) => (s.tries = (s.tries || []).map((t, j) => { const a = ms(t.start || s.start), b = ms(t.end || t.start || s.start) + DAY;
      return { ...t, i: s.i, j, key: `${s.i}.${j}`, s: a, e: b, days: Math.max(1, Math.round((b - a) / DAY)) }; })));
    return { S, n: S.length, cur, p, fNow, now, t0, t1, title: data.title };
  }

  const STATUS = { done: ["Done", "已完成"], current: ["In progress", "进行中"], next: ["Next", "下一步"], upcoming: ["Not started", "未开始"], blocked: ["Blocked", "受阻"] };
  const stWord = (st) => T(...STATUS[st]);

  /* ---------------------------------------------------------------- small svg helpers */
  const svgEl = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs || {}) if (attrs[k] != null) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
  const pts2d = (P) => P.map((p, i) => `${i ? "L" : "M"}${f1(p[0])},${f1(p[1])}`).join("");
  // a polyline with round corners of radius r
  const roundPath = (P, r) => {
    let d = `M${f1(P[0][0])},${f1(P[0][1])}`;
    for (let i = 1; i < P.length - 1; i++) {
      const [ax, ay] = P[i - 1], [bx, by] = P[i], [cx, cy] = P[i + 1];
      const l1 = Math.hypot(bx - ax, by - ay), l2 = Math.hypot(cx - bx, cy - by), rr = Math.min(r, l1 / 2, l2 / 2);
      const p1 = [bx - ((bx - ax) / l1) * rr, by - ((by - ay) / l1) * rr], p2 = [bx + ((cx - bx) / l2) * rr, by + ((cy - by) / l2) * rr];
      d += `L${f1(p1[0])},${f1(p1[1])}Q${f1(bx)},${f1(by)} ${f1(p2[0])},${f1(p2[1])}`;
    }
    const z = P[P.length - 1]; return d + `L${f1(z[0])},${f1(z[1])}`;
  };
  // a smooth curve through points (Catmull-Rom as cubic Béziers)
  const smooth = (P) => {
    let d = `M${f1(P[0][0])},${f1(P[0][1])}`;
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)},${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)},${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])},${f1(p2[1])}`;
    }
    return d;
  };
  // the same through points that close on themselves
  const smoothClosed = (P) => {
    const n = P.length; let d = `M${f1(P[0][0])},${f1(P[0][1])}`;
    for (let i = 0; i < n; i++) {
      const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
      d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)},${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)},${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])},${f1(p2[1])}`;
    }
    return d + "Z";
  };
  // a monotone curve through points with rising x (never overshoots a step)
  const monotone = (P) => {
    const n = P.length, dx = [], sl = [], m = [];
    for (let i = 0; i < n - 1; i++) { dx.push(P[i + 1][0] - P[i][0]); sl.push((P[i + 1][1] - P[i][1]) / (dx[i] || 1)); }
    m.push(sl[0]); for (let i = 1; i < n - 1; i++) m.push(sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2); m.push(sl[n - 2]);
    for (let i = 0; i < n - 1; i++) { if (!sl[i]) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / sl[i], b = m[i + 1] / sl[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * sl[i]; m[i + 1] = t * b * sl[i]; } }
    let d = `M${f1(P[0][0])},${f1(P[0][1])}`;
    for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += `C${f1(P[i][0] + h)},${f1(P[i][1] + m[i] * h)} ${f1(P[i + 1][0] - h)},${f1(P[i + 1][1] - m[i + 1] * h)} ${f1(P[i + 1][0])},${f1(P[i + 1][1])}`; }
    return d;
  };
  // a band of varying width along sampled points [{ x, y, a }] (a closed outline)
  const ribbon = (Q, wAt) => {
    const A = [], B = [];
    Q.forEach((q, k) => { const w = wAt(q, k) / 2, nx = -Math.sin(q.a), ny = Math.cos(q.a); A.push([q.x + nx * w, q.y + ny * w]); B.push([q.x - nx * w, q.y - ny * w]); });
    return pts2d(A) + pts2d(B.reverse()).replace(/^M/, "L") + "Z";
  };
  // a seeded random source, so a picture is the same on every draw
  const rng = (seed) => { let s = (seed * 9301 + 49297) % 233280 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
  // a rough skyline between key points: each span split in two again and again, the middle nudged less each time
  const ridge = (K, amp, depth, rnd) => {
    let P = K.map((p) => p.slice());
    for (let d = 0, a = amp; d < depth; d++, a *= 0.52) {
      const Q = [P[0]];
      for (let k = 0; k < P.length - 1; k++) { const [ax, ay] = P[k], [bx, by] = P[k + 1]; Q.push([(ax + bx) / 2 + (rnd() - 0.5) * a * 0.4, (ay + by) / 2 + (rnd() - 0.5) * a], P[k + 1]); }
      P = Q;
    }
    return P;
  };
  // x positions kept at least gap apart and inside [lo, hi], moved as little as possible
  const spread = (X, gap, lo, hi) => {
    for (let i = 0; i < X.length; i++) X[i] = Math.max(X[i], i ? X[i - 1] + gap : lo);
    for (let i = X.length - 1; i >= 0; i--) X[i] = Math.min(X[i], i < X.length - 1 ? X[i + 1] - gap : hi);
    for (let i = 0; i < X.length; i++) X[i] = Math.max(X[i], i ? X[i - 1] + gap * 0.8 : lo);
    return X;
  };
  // the house ease (.22, .8, .24, 1) as a function, for walkers that follow a line drawing itself in
  const easeOut = (t) => { let lo = 0, hi = 1, u = t; for (let k = 0; k < 18; k++) { u = (lo + hi) / 2; const x = 3 * (1 - u) * (1 - u) * u * 0.22 + 3 * (1 - u) * u * u * 0.24 + u * u * u; if (x < t) lo = u; else hi = u; }
    return 3 * (1 - u) * (1 - u) * u * 0.8 + 3 * (1 - u) * u * u + u * u * u; };
  const easeIO = (v) => (v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2);
  // a small matte figure standing at (0, 0) on its feet; .sqm-fig-in squashes when it lands
  const FIG = `<g class="sqm-fig-in"><ellipse class="sqm-fig-sh" rx="6.4" ry="2"/><path class="sqm-fig-b" d="M-1.9,-0.4L-1.5,-5.6H1.5L1.9,-0.4M-3.4,-5.2C-3.6,-9 -3,-12.4 0,-12.6S3.6,-9 3.4,-5.2Z"/><circle class="sqm-fig-h" cy="-15.9" r="3.1"/></g>`;
  // a figure hopping through points [[x, y]]: it settles, crouches, flies an arc and lands with a small squash.
  // o: { live(), rest, fly (ms), lift(h, a, b) → px, onLand(h), onFly(h, e), delay }
  function hopper(fig, pts, o) {
    const inner = fig.querySelector(".sqm-fig-in"), per = o.rest + o.fly, n = pts.length - 1, t0 = performance.now() + (o.delay || 0);
    const place = (x, y, sx = 1, sy = 1, rot = 0) => { fig.setAttribute("transform", `translate(${f1(x)},${f1(y)})`); inner.setAttribute("transform", `rotate(${f1(rot)}) scale(${sx.toFixed(3)},${sy.toFixed(3)})`); };
    let landed = 0; place(pts[0][0], pts[0][1]);
    const step = (now) => {
      if (!o.live()) return;
      const t = now - t0; if (t < 0) { requestAnimationFrame(step); return; }
      const h = Math.min(n, Math.floor(t / per)), u = t - h * per;
      while (landed < h) { landed++; if (o.onLand) o.onLand(landed); }
      if (h >= n) { const r = Math.min(1, u / 240), sq = 1 - 0.13 * Math.sin(r * Math.PI); place(pts[n][0], pts[n][1], 2 - sq, sq); if (r < 1) requestAnimationFrame(step); else place(pts[n][0], pts[n][1]); return; }
      const [ax, ay] = pts[h], [bx, by] = pts[h + 1];
      if (u < o.rest) {
        const r = u / o.rest, land = h ? Math.max(0, 1 - r / 0.45) : 0, crouch = Math.max(0, (r - 0.6) / 0.4);
        const sq = 1 - 0.13 * Math.sin(land * Math.PI) - 0.1 * Math.sin(crouch * Math.PI / 2);
        place(ax, ay, 2 - sq, sq);
      } else {
        const v = (u - o.rest) / o.fly, e = easeIO(v), lift = o.lift(h, pts[h], pts[h + 1]);
        const s = 1 + 0.07 * Math.sin(v * Math.PI);
        place(ax + (bx - ax) * e, ay + (by - ay) * e - lift * 4 * e * (1 - e), 2 - s, s, (bx >= ax ? 1 : -1) * 7 * Math.sin(v * Math.PI));
        if (o.onFly) o.onFly(h, e);
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return per * n + (o.delay || 0);
  }
  const CHECK = (s) => `M${-s * 0.45},${s * 0.02}L${-s * 0.12},${s * 0.34}L${s * 0.48},${-s * 0.32}`;
  // a milestone pennant planted at (x, y): pole up, a small warm flag
  const flag = (x, y, s = 1) => `<g class="sqm-flag" transform="translate(${f1(x)},${f1(y)}) scale(${s})"><path class="sqm-pole" d="M0,0V-22"/><path class="sqm-pen" d="M0.6,-22C5,-21 9,-19.6 13,-17.6C9,-15.4 5,-14.2 0.6,-13.6Z"/><ellipse class="sqm-foot" cx="0" cy="0.6" rx="3.4" ry="1.3"/></g>`;
  // the house's matte dot: soft halo, paper ring, flat core, a glyph for the status
  const dot = (x, y, r, st, num) => `<g transform="translate(${f1(x)},${f1(y)})"><circle class="sqm-halo" r="${r + 5}"/><circle class="sqm-ring" r="${r + 2.2}"/><circle class="sqm-core" r="${r}"/>${
    st === "done" ? `<path class="sqm-glyph" d="${CHECK(r * 0.95)}"/>` : st === "blocked" ? `<text class="sqm-num sqm-bang" y="0.5">!</text>` : st === "current" ? `<circle class="sqm-mid" r="${f1(r * 0.36)}"/>` : `<text class="sqm-num" y="0.5">${num}</text>`}</g>`;

  // a dropped try's end: a small paper disc with a soft hand-drawn cross
  const XMARK = `<g class="sqm-xm"><path class="sqm-xm-halo" d="M-4.6,-4.8C-1.7,-1.8 1.8,1.6 4.8,4.7M4.7,-4.8C1.8,-1.7 -1.7,1.8 -4.8,4.7"/><path d="M-4.6,-4.8C-1.7,-1.8 1.8,1.6 4.8,4.7M4.7,-4.8C1.8,-1.7 -1.7,1.8 -4.8,4.7"/></g>`;

  // the stem's milestone blossom, for its key
  const BLOOM = `<g class="sqm-bloom">${[0, 72, 144, 216, 288].map((r) => `<path d="M0,0C2.5,-3.6 8,-3.8 9.4,0C8,3.8 2.5,3.6 0,0Z" transform="rotate(${r + 18})"/>`).join("")}<circle class="sqm-bloom-c" r="2.3"/></g>`;

  /* ---------------------------------------------------------------- the motifs
     Each draws into ctx: ctx.under / ctx.track / ctx.marks / ctx.over (svg layers), ctx.group(i) (a stage's svg
     group), ctx.path(d, cls, layer) → a sampler { len, at(l), near(x, y) }, ctx.walk(d, len) (the walked part,
     drawn in), ctx.label(i, x, y, anchor, maxW), ctx.pulse(x, y, size, kind), ctx.node(i, x, y) (where the card
     points). Lengths along a path follow time where the picture has a length. */
  const MOTIFS = {};

  // 1. the classic straight rail: evenly spaced stations, labels below, milestones flagged above
  MOTIFS.rail = { h: 144, walkMs: 900, draw(c) {
    const { W, H, M } = c, n = M.n, px = clamp(W * 0.055, 48, 90), y = Math.round(clamp(H * 0.3, 42, 80)), gap = (W - 2 * px) / (n - 1);
    const X = (i) => px + i * gap, d = `M${f1(X(0))},${y}H${f1(X(n - 1))}`;
    c.path(d, "sqm-tr-base"); c.path(d, "sqm-tr-plan");
    c.walk(d, gap * M.cur + gap * M.p);
    M.S.forEach((s, i) => { const g = c.group(i), r = i === M.cur ? 10 : 8.5;
      g.insertAdjacentHTML("beforeend", dot(X(i), y, r, s.st, i + 1) + (s.milestone ? flag(X(i) + 1, y - r - 6) : ""));
      c.label(i, X(i), y + r + 12, "s", gap - 14); c.node(i, X(i), y, r);
      if (i === M.cur) c.pulse(X(i), y, 2 * r + 16); });
    c.today(px + gap * M.cur + gap * M.p, y - 14);
  } };

  // 2. the leaf-stem timeline: a vine in a calm, flowing wave with its leaves set along it, left and right in turn
  //    (stages placed by time, leaf length = duration), thick at the root and thin toward the curling tip; the walked
  //    part is the deeper tint, sap runs along it up to today and the leaves sway in a breeze that travels the stem.
  //    Growth carries the status: done and current leaves are open, the next is opening, later ones still folded,
  //    a blocked leaf droops in pink.
  MOTIFS.stem = { h: 290, bloom: true, draw(c) {
    const { W, H, M } = c, n = M.n, x0 = 18, x1 = W - 40, k = clamp(H / 300, 0.8, 1.3);
    const A = clamp(H * 0.1, 18, 34), up = (i) => i % 2 === 0;
    const lo = x0 + 54, hi = x1 - 40, X = spread(M.S.map((s) => lo + (hi - lo) * ((s.f0 + s.f1) / 2)), ((hi - lo) / (n - 1)) * 0.7, lo, hi);
    // the wave keeps one bend per ~500 px whatever the number of stages, so it never turns sharply; it rises
    // from the root and eases off toward the root and the tip
    const lam = clamp((x1 - x0) / 2, 420, 620), wave = (x) => { const u = (x - x0) / (x1 - x0);
      return A * (0.72 + 0.28 * Math.sin(Math.PI * u)) * Math.sin((2 * Math.PI * (x - x0)) / lam + Math.PI / 2); };
    // centred on what it carries: the leaf tips and their labels (about 44 px), above and below
    let t = 1e9, b = -1e9;
    X.forEach((x, i) => { const a = Math.atan2(wave(x + 1) - wave(x - 1), 2), dir = a + (up(i) ? -1 : 1) * (Math.PI / 2 - 0.58);
      const ty = wave(x) + Math.sin(dir) * (16 + (38 + 38 * M.S[i].w) * k); if (up(i)) t = Math.min(t, ty - 44); else b = Math.max(b, ty + 44); });
    const mid = clamp(H / 2 - (t + b) / 2, A + 24, H - A - 24), yAt = (x) => mid + wave(x);
    const P = []; for (let x = x0; x <= x1 + 0.1; x += 12) P.push([x, yAt(x)]);
    const Y = X.map(yAt);
    const d = smooth(P), sm = c.sample(d), len = sm.len, Ln = X.map((x, i) => sm.near(x, Y[i]));
    // time → length along the stem, piecewise between the stage nodes
    const fx = [0, ...M.S.map((s) => (s.f0 + s.f1) / 2), 1], lx = [0, ...Ln, len];
    const Lof = (f) => { for (let j = 0; j < fx.length - 1; j++) if (f <= fx[j + 1]) return lx[j] + (lx[j + 1] - lx[j]) * ((f - fx[j]) / ((fx[j + 1] - fx[j]) || 1)); return len; };
    const Lt = Lof(M.fNow), wAt = (q) => (2.2 + 6.8 * Math.pow(1 - q.l / len, 0.9)) * k, rib = ribbon(sm.every(3), wAt);
    const af = "var(--af)", pap = "var(--paper)";
    svgEl("path", { d: rib, class: "sqm-stem", fill: c.grad([[0, `color-mix(in oklab, ${af} 40%, ${pap})`], [1, `color-mix(in oklab, ${af} 32%, ${pap})`]]) }, c.track);
    // the root: a few fine rootlets where the stem begins
    const r0 = sm.at(0), rk = (u, v) => `${f1(r0.x + u * k)},${f1(r0.y + v * k)}`;
    svgEl("path", { d: `M${rk(2, 0)}C${rk(-4, 4)} ${rk(-7, 9)} ${rk(-9, 15)}M${rk(1, 1)}C${rk(-2, 6)} ${rk(-1, 11)} ${rk(-3, 17)}M${rk(3, 1)}C${rk(0, 5)} ${rk(4, 9)} ${rk(3, 14)}`, class: "sqm-p sqm-rootlet" }, c.track);
    svgEl("path", { d: rib, class: "sqm-stem-walked", fill: c.grad([[0, `color-mix(in oklab, ${af} 84%, ${pap})`], [0.7, `color-mix(in oklab, ${af} 70%, ${pap})`], [1, `color-mix(in oklab, ${af} 58%, ${pap})`]]), mask: c.maskWalk(d, Lt, 18 * k) }, c.track);
    // sap: a soft bead of light running from the root to today, again and again (transform keyframes only, so the
    // compositor moves it and the page stays idle)
    if (Lt > 40 && !reduced()) {
      const bead = document.createElement("div"), N = 48, frames = [];
      bead.className = "sqm-sapdot"; bead.style.setProperty("--s", `${f1(7 * k)}px`); c.fxLayer.appendChild(bead);
      for (let j = 0; j <= N; j++) { const u = j / N, q = sm.at(Lt * easeIO(u)), op = u < 0.12 ? u / 0.12 : u > 0.86 ? (1 - u) / 0.14 : 1;
        frames.push({ transform: `translate(${f1(q.x)}px,${f1(q.y)}px) rotate(${f1((q.a * 180) / Math.PI)}deg)`, opacity: +(op * 0.85).toFixed(2), offset: u * 0.78 }); }
      frames.push({ transform: frames[N].transform, opacity: 0, offset: 1 });
      bead.animate(frames, { duration: 6800, delay: 1800, iterations: Infinity });
    }
    // the tip curls on into a tendril: the work goes on past the plan
    const e = sm.at(len), ca = Math.cos(e.a), sa = Math.sin(e.a), R = (u, v) => `${f1(e.x + u * ca - v * sa)},${f1(e.y + u * sa + v * ca)}`;
    svgEl("path", { d: `M${R(0, 0)}C${R(9 * k, -1 * k)} ${R(15 * k, -9 * k)} ${R(10 * k, -14 * k)}C${R(6 * k, -18 * k)} ${R(0, -13 * k)} ${R(4 * k, -10 * k)}`, class: "sqm-p sqm-tendril" }, c.track);
    const grads = {
      done: c.grad([[0, `color-mix(in oklab, ${af} 82%, ${pap})`], [1, `color-mix(in oklab, ${af} 46%, ${pap})`]]),
      current: c.grad([[0, `color-mix(in oklab, ${af} 96%, var(--ink) 4%)`], [1, `color-mix(in oklab, ${af} 62%, ${pap})`]]),
      next: c.grad([[0, `color-mix(in oklab, ${af} 28%, ${pap})`], [1, `color-mix(in oklab, ${af} 12%, ${pap})`]]),
      upcoming: c.grad([[0, `color-mix(in oklab, ${af} 20%, ${pap})`], [1, `color-mix(in oklab, ${af} 8%, ${pap})`]]),
      blocked: c.grad([[0, `color-mix(in oklab, var(--m-block) 62%, ${pap})`], [1, `color-mix(in oklab, var(--m-block) 30%, ${pap})`]]),
      bloom: c.grad([[0, `color-mix(in oklab, var(--apricot, #f2b38a) 96%, ${pap})`], [1, `color-mix(in oklab, var(--apricot, #f2b38a) 48%, ${pap})`]]),
    };
    M.S.forEach((s, i) => {
      const x = X[i], y = Y[i], isUp = up(i), st = s.st, g = c.group(i), ta = sm.at(Ln[i]).a;
      let dir = ta + (isUp ? -Math.PI / 2 + 0.58 : Math.PI / 2 - 0.58);
      if (st === "blocked") dir += isUp ? 0.42 : -0.42;
      const len2 = (38 + 38 * s.w) * k, wid = len2 * ({ done: 0.36, current: 0.37, next: 0.25, upcoming: 0.16, blocked: 0.3 }[st] || 0.3);
      const pet = 9 * k, bx = x + Math.cos(dir) * pet, by = y + Math.sin(dir) * pet;
      // the blade: fuller on one side, its tip turning a little, a midrib and side veins
      const leaf = `M0,0C${f1(len2 * 0.2)},${f1(-wid * 1.02)} ${f1(len2 * 0.66)},${f1(-wid * 0.86)} ${f1(len2)},${f1(-len2 * 0.05)}C${f1(len2 * 0.72)},${f1(wid * 0.5)} ${f1(len2 * 0.3)},${f1(wid * 0.8)} 0,0Z`;
      const ribD = `M1.5,0Q${f1(len2 * 0.5)},${f1(-wid * 0.12)} ${f1(len2 * 0.95)},${f1(-len2 * 0.048)}`;
      const veins = st === "upcoming" ? "" : [0.28, 0.48, 0.68].map((t) => { const vx = len2 * t, vy = -wid * 0.11 * Math.sin(t * Math.PI);
        return `M${f1(vx)},${f1(vy)}Q${f1(vx + len2 * 0.09)},${f1(vy - wid * 0.3)} ${f1(vx + len2 * 0.16)},${f1(vy - wid * (0.62 - 0.3 * t))}M${f1(vx)},${f1(vy)}Q${f1(vx + len2 * 0.08)},${f1(vy + wid * 0.25)} ${f1(vx + len2 * 0.15)},${f1(vy + wid * (0.5 - 0.25 * t))}`; }).join("");
      const fold = st === "upcoming" || st === "next" ? `<path class="sqm-fold" d="${ribD}"/>` : `<path class="sqm-rib" d="${ribD}"/><path class="sqm-vein" d="${veins}"/>`;
      const dl = -(1 - x / W) * 6;
      g.insertAdjacentHTML("beforeend", `<path class="sqm-twig" d="M${f1(x)},${f1(y)}Q${f1(x + Math.cos(dir) * pet * 0.3)},${f1(y + Math.sin(dir) * pet * 0.8)} ${f1(bx)},${f1(by)}"/>`
        + `<g transform="translate(${f1(bx)},${f1(by)}) rotate(${f1((dir * 180) / Math.PI)})"><g class="sqm-sway" style="animation-delay:${f1(dl)}s"><path class="sqm-leaf" fill="${grads[st] || grads.upcoming}" d="${leaf}"/>${fold}${st === "blocked" ? `<text class="sqm-num sqm-bang sqm-leaf-bang" x="${f1(len2 * 0.45)}" y="1" transform="rotate(${f1((-dir * 180) / Math.PI)} ${f1(len2 * 0.45)} 0)">!</text>` : ""}</g></g>`
        + `<circle class="sqm-bud" cx="${f1(x)}" cy="${f1(y)}" r="${f1(3 * k)}"/>`);
      if (s.milestone) { const oa = ta + (isUp ? Math.PI / 2 + 0.55 : -Math.PI / 2 - 0.55), fx2 = x + Math.cos(oa) * 17 * k, fy2 = y + Math.sin(oa) * 17 * k;
        g.insertAdjacentHTML("beforeend", `<path class="sqm-twig" d="M${f1(x)},${f1(y)}L${f1(fx2)},${f1(fy2)}"/><g class="sqm-bloom" transform="translate(${f1(fx2)},${f1(fy2)}) scale(${f1(k)})">${[0, 72, 144, 216, 288].map((r) => `<path fill="${grads.bloom}" d="M0,0C2.5,-3.6 8,-3.8 9.4,0C8,3.8 2.5,3.6 0,0Z" transform="rotate(${r + 18})"/>`).join("")}<circle class="sqm-bloom-c" r="2.3"/></g>`); }
      const tx = bx + Math.cos(dir) * (len2 + 7), ty = by + Math.sin(dir) * (len2 + 7), a = isUp ? "n" : "s";
      c.label(i, tx, ty, a, 2 * ((hi - lo) / (n - 1)) - 16, false, false, [[tx + 24, ty, a], [tx - 20, ty, a], [x, ty, a]]);
      c.node(i, x, y, 7);
      c.block(bx - 4, Math.min(by, ty) - 2, Math.abs(tx - bx) + 8, Math.abs(ty - by) + 4);
    });
    const q = sm.at(Lt); c.pulse(q.x, q.y, 30 * k);
    // today: a swelling bud where the walked stem ends
    svgEl("path", { d: `M-5.5,0C-5.5,-4.2 1,-5.6 7,0C1,5.6 -5.5,4.2 -5.5,0Z`, class: "sqm-tip", transform: `translate(${f1(q.x)},${f1(q.y)}) rotate(${f1((q.a * 180) / Math.PI)}) scale(${f1(k)})` }, c.over);
  } };

  // 3. footprints along a winding path: distance = time, so a long stage leaves more prints; stage ends are resting
  //    spots; prints stop at today; a fence across the path marks the blocked stage
  MOTIFS.footprints = { h: 300, draw(c) {
    const { W, H, M } = c, x0 = 36, x1 = W - 36, mid = H * 0.5, amp = H * 0.13;
    const P = []; for (let x = x0; x <= x1 + 0.1; x += 6) P.push([x, mid + amp * Math.sin(((x - x0) / (x1 - x0)) * Math.PI * 2.4 + 2.2)]);
    const d = pts2d(P); const sm = c.path(d, "sqm-ribbon", c.under); c.path(d, "sqm-tr-plan sqm-fp-plan");
    const L0 = 10, L1 = sm.len - 10, Lof = (f) => L0 + f * (L1 - L0), Lt = Lof(M.fNow);
    // prints: a stride of 17 px, left and right of the centre line, each in its stage's group
    const stride = 21; let k = 0;
    for (let l = L0 + 8; l < Lt - 4; l += stride, k++) {
      const p = sm.at(l), f = (l - L0) / (L1 - L0), si = M.S.findIndex((s) => f < s.f1), side = k % 2 ? 1 : -1;
      const ox = -Math.sin(p.a) * 6 * side, oy = Math.cos(p.a) * 6 * side, deg = (p.a * 180) / Math.PI + side * 6;
      const age = 0.5 + 0.5 * (l / Lt);
      c.group(si < 0 ? M.n - 1 : si).insertAdjacentHTML("beforeend", `<g class="sqm-print" style="opacity:${f1(age * 100) / 100}" transform="translate(${f1(p.x + ox)},${f1(p.y + oy)}) rotate(${f1(deg)}) scale(1.2)"><ellipse cx="2.6" rx="4.8" ry="3.2"/><ellipse cx="-5.1" rx="2.6" ry="2.5"/></g>`);
    }
    // labels on the outer side of each bend; a neighbour too close on the same side flips it
    const sides = []; let lastX = { n: -1e9, s: -1e9 };
    M.S.forEach((s, i) => { const p = sm.at(Lof(s.f1)); let a = p.y < mid ? "n" : "s"; if (p.x - lastX[a] < 168) a = a === "n" ? "s" : "n"; lastX[a] = p.x; sides.push(a); });
    M.S.forEach((s, i) => {
      const l = Lof(s.f1), p = sm.at(l), g = c.group(i), above = sides[i] === "n";
      g.insertAdjacentHTML("beforeend", `<g transform="translate(${f1(p.x)},${f1(p.y)})"><ellipse class="sqm-rest-sh" cy="2.2" rx="11" ry="5"/><ellipse class="sqm-rest" rx="9.5" ry="6.4"/>${s.st === "done" ? `<path class="sqm-glyph" d="${CHECK(7)}"/>` : s.st === "blocked" ? `<text class="sqm-num sqm-bang" y="0.5">!</text>` : `<text class="sqm-num" y="0.5">${i + 1}</text>`}</g>${s.milestone ? flag(p.x + 3, p.y - 7) : ""}`);
      if (s.st === "blocked") { const q = sm.at(Lof(s.f0) + 12), nx = -Math.sin(q.a), ny = Math.cos(q.a), e1 = [q.x + nx * 15, q.y + ny * 15], e2 = [q.x - nx * 15, q.y - ny * 15];
        g.insertAdjacentHTML("beforeend", `<g class="sqm-fence"><path d="M${f1(e1[0])},${f1(e1[1])}L${f1(e2[0])},${f1(e2[1])}"/><circle cx="${f1(e1[0])}" cy="${f1(e1[1])}" r="3"/><circle cx="${f1(e2[0])}" cy="${f1(e2[1])}" r="3"/></g>`); }
      c.label(i, p.x, p.y + (above ? -20 : 18) - (s.milestone && above ? 14 : 0), above ? "n" : "s", 160); c.node(i, p.x, p.y, 9);
    });
    const pt = sm.at(Lt); c.pulse(pt.x, pt.y, 30);
  } };

  // 3b. footprints only: one big print per stage, left and right in turn along a gentle path, placed by time. A done
  //     stage is a print pressed in, the current one fills from the heel by its share done, prints ahead are
  //     outlines (the next one dashed), the blocked one pink behind a little fence; a pennant marks a milestone.
  //     The sole points along +x with its big toe on the inner side (+y for a left foot; a right foot is mirrored).
  const SOLE = "M14,11.5C6,11.5 1,6 1,-1C1,-8 6,-12.5 14,-12.5C24,-12.5 34,-13.5 46,-15.5C56,-17.5 66,-18 72,-15.5C78,-13 80.5,-7 80,-1C79.5,6 76,12.5 69,14.5C62,16.5 55,14 50,10C45,6.5 40,3.5 33,3C26,2.5 22,8 18,10.8C16.5,11.5 15,11.5 14,11.5Z";
  const TOES = [[88.6, 8.4, 8, 6.4, 10], [89.6, -2.2, 4.9, 4.4, 2], [87.2, -9.4, 4.3, 3.8, -8], [83.4, -15, 3.8, 3.3, -16], [78.6, -19.2, 3.3, 2.9, -24]];
  MOTIFS.prints = { h: 300, stagger: "order", enterMs: 640, enter: [{ opacity: 0, transform: "scale(1.16)" }, { opacity: 1, transform: "none" }], draw(c) {
    const { W, H, M } = c, n = M.n, x0 = 40, x1 = W - 40, mid = H * 0.5, amp = H * 0.1;
    const fl = clamp(Math.min(W / 11, H / 3.2), 44, 96), s = fl / 100, off = fl * 0.2;
    const lo = x0 + fl * 0.6, hi = x1 - fl * 0.6;
    const X = spread(M.S.map((st) => lo + (hi - lo) * ((st.f0 + st.f1) / 2)), fl * 1.12, lo, hi);
    const yAt = (x) => mid + amp * Math.sin(((x - x0) / (x1 - x0)) * Math.PI * 1.7 + 0.5);
    const aAt = (x) => Math.atan2(yAt(x + 2) - yAt(x - 2), 4);
    const toes = TOES.map(([x, y, rx, ry, r]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${r} ${x} ${y})"/>`).join("");
    // pressure: heel and ball pressed deeper than the arch, as a foot leaves it in sand
    const press = (c1, c2) => c.grad([[0, c1], [0.24, c1], [0.44, c2], [0.7, c1], [1, c1]]);
    const PR = { done: press("color-mix(in oklab, var(--af) 70%, var(--paper))", "color-mix(in oklab, var(--af) 42%, var(--paper))"),
      blocked: press("color-mix(in oklab, var(--m-block) 46%, var(--paper))", "color-mix(in oklab, var(--m-block) 24%, var(--paper))"),
      current: press("var(--af)", "color-mix(in oklab, var(--af) 66%, var(--paper))") };
    M.S.forEach((st, i) => {
      const g = c.group(i), left = i % 2 === 0, a = aAt(X[i]), nx = -Math.sin(a), ny = Math.cos(a), side = left ? -1 : 1;
      const px = X[i] + nx * off * side, py = yAt(X[i]) + ny * off * side, deg = (a * 180) / Math.PI + side * 9;
      const mir = left ? "" : " scale(1,-1)", body = `<path d="${SOLE}"/>${toes}`, fillBody = (pr) => `<path d="${SOLE}" style="fill:${pr}"/>${toes}`;
      let inner = "";
      if (st.st === "current") {
        const cid = c.id("heel");
        c.defs.insertAdjacentHTML("beforeend", `<clipPath id="${cid}"><rect x="-4" y="-30" width="${f1(4 + 96 * M.p)}" height="60"/></clipPath>`);
        inner = `<g class="sqm-fp-out">${body}</g><g class="sqm-fp-fill" clip-path="url(#${cid})">${fillBody(PR.current)}</g>`;
      } else inner = `<g class="sqm-fp">${PR[st.st] ? fillBody(PR[st.st]) : body}</g>`;
      // the check or "!" sits upright on the sole's middle, wherever the foot points
      const cx2 = px - Math.cos(a) * fl * 0.08, cy2 = py - Math.sin(a) * fl * 0.08;
      const glyph = st.st === "blocked" ? `<text class="sqm-num sqm-bang sqm-fp-bang" x="${f1(cx2)}" y="${f1(cy2 + 0.5)}">!</text>` : "";
      g.insertAdjacentHTML("beforeend", `<g transform="translate(${f1(px)},${f1(py)}) rotate(${f1(deg)}) scale(${f1(s * 100) / 100}) translate(-48,0)${mir}"><ellipse class="sqm-fp-sh" cx="46" cy="3" rx="47" ry="17"/>${inner}</g>${glyph}`);
      // the pennant is planted on the inner side, by the heel, clear of the toes and the label
      if (st.milestone) g.insertAdjacentHTML("beforeend", flag(px - Math.cos(a) * fl * 0.22 - nx * side * fl * 0.3, py - Math.sin(a) * fl * 0.22 - ny * side * fl * 0.3 + 4, 1));
      // a low hurdle across the way, just before the blocked step
      if (st.st === "blocked") { const fx2 = px - Math.cos(a) * fl * 0.7, fy2 = py - Math.sin(a) * fl * 0.7 + 7, hw = Math.max(8, fl * 0.11);
        g.insertAdjacentHTML("beforeend", `<g class="sqm-hurdle"><ellipse class="sqm-hurdle-sh" cx="${f1(fx2)}" cy="${f1(fy2 + 1)}" rx="${f1(hw + 4)}" ry="2.4"/><path class="sqm-hurdle-post" d="M${f1(fx2 - hw)},${f1(fy2)}V${f1(fy2 - 15)}M${f1(fx2 + hw)},${f1(fy2)}V${f1(fy2 - 15)}"/><path class="sqm-hurdle-bar" d="M${f1(fx2 - hw - 3)},${f1(fy2 - 11)}H${f1(fx2 + hw + 3)}"/></g>`); }
      const ly = left ? py - fl * 0.3 - 8 : py + fl * 0.3 + 8, an = left ? "n" : "s";
      c.label(i, px, ly, an, Math.max(110, 2 * (hi - lo) / (n - 1) - 18), false, false, [[px, ly + (left ? -14 : 14), an], [px + 26, ly, an], [px - 26, ly, an]]);
      c.node(i, px, py, fl * 0.28);
      c.block(px - fl * 0.5, py - fl * 0.24, fl, fl * 0.48);
      if (st.st === "current") c.pulse(px, py, fl * 0.7);
    });
  } };

  // 4. a 2.5D staircase: one step per stage, each step higher (height = progress), the current one tinted to its
  //    share done with a small figure on it; dates on the risers, names above the treads. On first view (and Replay)
  //    the figure climbs: it hops from tread to tread, each tread lights where it lands and the step it leaves gets
  //    its check
  MOTIFS.stairs = { h: 360, draw(c) {
    const { W, H, M } = c, n = M.n, dx = 22, dy = -13, x0 = 18, base = H - 18, sw = (W - x0 * 2 - dx) / n;
    const hMin = 30, hMax = H - 18 - 74 + dy, hs = (hMax - hMin) / (n - 1), stand = [], checks = [], flashes = [];
    c.under.insertAdjacentHTML("beforeend", `<path class="sqm-floor" d="M${x0 - 6},${base + 4}L${f1(x0 + n * sw + dx + 10)},${base + 4 + dy}L${f1(x0 + n * sw + dx + 10)},${base + 9 + dy}L${x0 - 6},${base + 9}Z"/>`);
    let fig = null, pulse = null;
    M.S.forEach((s, i) => {
      const x = x0 + i * sw, h = hMin + i * hs, top = base - h, g = c.group(i);
      const front = `M${f1(x)},${f1(top)}H${f1(x + sw)}V${base}H${f1(x)}Z`;
      const tread = `M${f1(x)},${f1(top)}L${f1(x + dx)},${f1(top + dy)}H${f1(x + sw + dx)}L${f1(x + sw)},${f1(top)}Z`;
      const side = `M${f1(x + sw)},${f1(top)}L${f1(x + sw + dx)},${f1(top + dy)}V${f1(base + dy)}L${f1(x + sw)},${base}Z`;
      let html = `<path class="sqm-side" d="${side}"/><path class="sqm-front" d="${front}"/><path class="sqm-tread" d="${tread}"/>`;
      if (i === M.cur) html += `<path class="sqm-front-done" d="M${f1(x)},${f1(top)}H${f1(x + sw * M.p)}V${base}H${f1(x)}Z"/><path class="sqm-tread-done" d="M${f1(x)},${f1(top)}L${f1(x + dx)},${f1(top + dy)}H${f1(x + sw * M.p + dx)}L${f1(x + sw * M.p)},${f1(top)}Z"/>`;
      html += `<path class="sqm-flash" d="${tread}"/>`;
      html += `<text class="sqm-riser" x="${f1(x + 9)}" y="${f1(base - 9)}">${esc(range(s.s, s.e - DAY))}</text>`;
      if (s.st === "done") html += `<g transform="translate(${f1(x + sw - 14)},${f1(top + 13)})"><path class="sqm-glyph sqm-stair-ck" d="${CHECK(8)}"/></g>`;
      if (s.st === "blocked") html += `<text class="sqm-num sqm-bang sqm-stair-bang" x="${f1(x + sw - 14)}" y="${f1(top + 14)}">!</text>`;
      if (s.milestone) html += flag(x + sw * 0.72 + dx * 0.5, top + dy * 0.5, 1);
      g.insertAdjacentHTML("beforeend", html);
      checks.push(g.querySelector(".sqm-stair-ck")); flashes.push(g.querySelector(".sqm-flash"));
      c.label(i, x + sw * 0.5 - 2, top + dy - 10 - (i === M.cur ? 14 : 0) - (s.milestone ? 16 : 0), "n", sw + 14, false, true); c.node(i, x + sw / 2, top + dy / 2, 10);
      if (i < M.cur) stand.push([x + sw * 0.5 + dx * 0.45, top + dy * 0.45]);
      if (i === M.cur) { const fx2 = x + sw * M.p + dx * 0.45, fy2 = top + dy * 0.45; stand.push([fx2, fy2]);
        fig = svgEl("g", { class: "sqm-figure", transform: `translate(${f1(fx2)},${f1(fy2)})` }, c.over); fig.innerHTML = `<g transform="scale(1.4)">${FIG}</g>`;
        pulse = c.pulse(fx2, fy2 - 10, 40); }
    });
    if (!fig) return;
    c.onIntro(({ reduced: rd, live }) => {
      if (rd || stand.length < 2) return;
      checks.forEach((ck, i) => ck && i < M.cur && (ck.style.opacity = 0));
      pulse.style.opacity = 0;
      const total = hopper(fig, stand, { live, delay: 420, rest: 170, fly: 400, lift: (h, a, b) => Math.max(14, (a[1] - b[1]) * 0.5 + 15),
        onLand: (h) => {
          const fl = flashes[h]; if (fl) fl.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.25 }, { opacity: 0 }], { duration: 620, easing: "ease-out" });
          const ck = checks[h - 1]; if (ck) { ck.style.opacity = ""; ck.animate([{ opacity: 0, transform: "scale(.2)" }, { opacity: 0.75, transform: "none" }], { duration: 420, easing: SPRING }); }
        } });
      pulse.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: total, fill: "backwards", easing: EASE }).onfinish = () => (pulse.style.opacity = "");
    });
  } };

  // 4b. stairs with a climbing line: each step as wide as its stage is long (time runs left to right), each stage one
  //     step higher; a smooth line over the step noses is the hill being climbed (steep where stages went fast), walked
  //     and shaded up to today, dotted beyond; a figure walks up it on first view and stands at today
  MOTIFS.climb = { h: 360, walkMs: 2400, draw(c) {
    const { W, H, M } = c, n = M.n, dx = 13, dy = -8, x0 = 18, x1 = W - 64 - dx, base = H - 16;
    const hs = clamp((base - 112) / n, 14, 40), X = (f) => x0 + (x1 - x0) * f, topOf = (i) => base - (i + 1) * hs;
    c.under.insertAdjacentHTML("beforeend", `<path class="sqm-floor" d="M${x0 - 6},${base + 3}L${f1(x1 + dx + 8)},${base + 3 + dy}L${f1(x1 + dx + 8)},${base + 8 + dy}L${x0 - 6},${base + 8}Z"/>`);
    const P = M.S.map((s, i) => [X(s.f0), topOf(i)]).concat([[X(1), topOf(n - 1)]]);
    const d = monotone(P), xt = X(M.fNow);
    // the hill: what lies between the climbing line and the step tops, shaded up to today
    const cid = c.id("upto"), tops = [];
    M.S.forEach((s, i) => tops.push([X(s.f0), topOf(i)], [X(s.f1), topOf(i)]));
    c.defs.insertAdjacentHTML("beforeend", `<clipPath id="${cid}"><rect x="0" y="0" width="${f1(xt)}" height="${H}"/></clipPath>`);
    svgEl("path", { d: `${d}L${f1(X(1))},${f1(topOf(n - 1))}` + tops.slice().reverse().map(([x, y]) => `L${f1(x)},${f1(y)}`).join("") + "Z", class: "sqm-hill", "clip-path": `url(#${cid})` }, c.over);
    M.S.forEach((s, i) => {
      const x = X(s.f0), w2 = X(s.f1) - x, top = topOf(i), g = c.group(i);
      const front = `M${f1(x)},${f1(top)}H${f1(x + w2)}V${base}H${f1(x)}Z`;
      const tread = `M${f1(x)},${f1(top)}L${f1(x + dx)},${f1(top + dy)}H${f1(x + w2 + dx)}L${f1(x + w2)},${f1(top)}Z`;
      const side = `M${f1(x + w2)},${f1(top)}L${f1(x + w2 + dx)},${f1(top + dy)}V${f1(base + dy)}L${f1(x + w2)},${base}Z`;
      let html = `<path class="sqm-side" d="${side}"/><path class="sqm-front" d="${front}"/><path class="sqm-tread" d="${tread}"/>`;
      if (i === M.cur) html += `<path class="sqm-front-done" d="M${f1(x)},${f1(top)}H${f1(x + w2 * M.p)}V${base}H${f1(x)}Z"/><path class="sqm-tread-done" d="M${f1(x)},${f1(top)}L${f1(x + dx)},${f1(top + dy)}H${f1(x + w2 * M.p + dx)}L${f1(x + w2 * M.p)},${f1(top)}Z"/>`;
      if (s.st === "done" && w2 > 26) html += `<g transform="translate(${f1(x + w2 - 12)},${f1(top + 12)})"><path class="sqm-glyph sqm-stair-ck" d="${CHECK(8)}"/></g>`;
      if (s.st === "blocked") html += `<text class="sqm-num sqm-bang sqm-stair-bang" x="${f1(x + w2 - 12)}" y="${f1(top + 13)}">!</text>`;
      g.insertAdjacentHTML("beforeend", html);
    });
    const sm = c.path(d, "sqm-climb-plan", c.over), Lt = sm.atX(xt).l;
    c.walk(d, Lt, "sqm-climb-walk", c.over);
    M.S.forEach((s, i) => {
      const xm = X((s.f0 + s.f1) / 2), q = sm.atX(xm), g = c.group(i);
      if (s.milestone) { const qe = sm.atX(X(s.f1) - 3); g.insertAdjacentHTML("beforeend", flag(qe.x, qe.y - 3, 1)); }
      const nd = sm.atX(X(s.f0)); g.insertAdjacentHTML("beforeend", `<circle class="sqm-nose" cx="${f1(nd.x)}" cy="${f1(nd.y)}" r="3.2"/>`);
      const w2 = X(s.f1) - X(s.f0), ly = q.y - 12;
      const xe = X(s.f1) + dx + 8, ye = topOf(i) + dy - 6;
      c.label(i, xm, ly, "n", Math.max(84, w2 + 24), false, false, [[xm, ly - 18, "n"], [xm + 18, ly - 34, "n"], [xm - 18, ly - 34, "n"], [xe, ye, "e"], [X(s.f0) - 6, q.y - 10, "w"]]);
      c.node(i, xm, q.y, 9);
    });
    sm.every(14).forEach((p) => c.block(p.x - 3, p.y - 3, 6, 6));
    const qt = sm.at(Lt), fig = svgEl("g", { class: "sqm-figure", transform: `translate(${f1(qt.x)},${f1(qt.y)})` }, c.over); fig.innerHTML = FIG;
    c.block(qt.x - 8, qt.y - 22, 16, 24);
    const pulse = c.pulse(qt.x, qt.y - 7, 36);
    c.onIntro(({ reduced: rd, live, dur }) => {
      if (rd) return;
      pulse.style.opacity = 0; const t0 = performance.now();
      const step = (now) => { if (!live()) return; const u = Math.min(1, (now - t0) / dur), l = Lt * easeOut(u), p = sm.at(l), bob = u < 1 ? Math.abs(Math.sin(l / 6.5)) * 1.6 : 0;
        fig.setAttribute("transform", `translate(${f1(p.x)},${f1(p.y - bob)})`); if (u < 1) requestAnimationFrame(step); else pulse.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: EASE }).onfinish = () => (pulse.style.opacity = ""); };
      requestAnimationFrame(step);
    });
  } };

  // 5. a garden maze: corridors carved through a hedge toward the goal gate, one stage per stretch (spaced by order);
  //    the walked part inked, the rest faint; a dead end that was tried, and a detour around the blocked stage
  MOTIFS.garden = { h: 380, draw(c) {
    const { W, H, M } = c, cw = W / 14, top = 74, ch = (H - top - 26) / 2, C = (x, y) => [cw * x, top + ch * y];
    const route = [[-0.2, 1], [1.6, 1], [1.6, 0], [4, 0], [4, 2], [6.4, 2], [6.4, 1], [8.2, 1], [8.2, 0], [10.4, 0], [10.4, 2], [12.2, 2], [12.2, 1], [13.5, 1]].map(([x, y]) => C(x, y));
    const dead = [C(4, 0), C(5.3, 0)], detour = [C(10.4, 1), C(12.2, 1)];
    // stage spots: on the straight stretches, two on the uprights (their names sit to the right)
    const SPOT = [[0.7, 1, "n"], [2.8, 0, "n"], [4, 1, "e"], [5.2, 2, "n"], [7.3, 1, "n"], [9.3, 0, "n"], [10.4, 0.45, "e"], [11.3, 2, "n"], [13.5, 1, "n"]];
    const d = roundPath(route, 22);
    c.under.insertAdjacentHTML("beforeend", `<rect class="sqm-hedge" x="0" y="0" width="${W}" height="${H}" rx="16"/>`
      + [d, roundPath(dead, 10), roundPath(detour, 10)].map((p, k) => `<path class="sqm-corr${k ? " sqm-corr-side" : ""}" d="${p}"/>`).join(""));
    const sm = c.path(d, "sqm-tr-plan sqm-maze-plan");
    c.path(roundPath(dead, 10), "sqm-dead"); c.path(roundPath(detour, 10), "sqm-tr-plan sqm-detour");
    c.over.insertAdjacentHTML("beforeend", `<g class="sqm-x" transform="translate(${f1(dead[1][0] + 4)},${f1(dead[1][1])})"><path d="M-4,-4L4,4M4,-4L-4,4"/></g>`);
    const Ln = SPOT.map(([x, y]) => { const [px, py] = C(x, y); return sm.near(px, py); });
    const nx = M.cur + 1 < M.n ? Ln[M.cur + 1] : sm.len, Lt = Ln[M.cur] + M.p * (nx - Ln[M.cur]);
    c.walk(d, Lt);
    const [gx, gy] = route[route.length - 1];
    c.over.insertAdjacentHTML("beforeend", `<g class="sqm-gate" transform="translate(${f1(gx - 34)},${f1(gy)})"><path d="M-10,13V-3A10,10 0 0 1 10,-3V13"/><path class="sqm-gate-in" d="M-6,13V-2A6,6 0 0 1 6,-2V13"/></g>`);
    c.aside(dead[1][0] + 14, dead[1][1], "e", T("Tried: scraping forums · dropped 28 Sep", "尝试过：抓取论坛 · 9月28日放弃"), 140);
    c.aside((detour[0][0] + detour[1][0]) / 2, detour[0][1] - 14, "n", T("Detour if the review stays blocked", "审阅一直受阻时的绕行路线"), 160);
    M.S.forEach((s, i) => {
      const [x, y, a] = SPOT[i], p = sm.at(Ln[i]), g = c.group(i), last = i === M.n - 1;
      g.insertAdjacentHTML("beforeend", last ? "" : dot(p.x, p.y, 7.5, s.st, i + 1) + (s.milestone ? flag(p.x + 1, p.y - 10) : ""));
      if (s.st === "blocked") { const q = sm.at(Ln[i] - 30), ex = -Math.sin(q.a), ey = Math.cos(q.a);
        g.insertAdjacentHTML("beforeend", `<g class="sqm-fence"><path d="M${f1(q.x + ex * 12)},${f1(q.y + ey * 12)}L${f1(q.x - ex * 12)},${f1(q.y - ey * 12)}"/><circle cx="${f1(q.x + ex * 12)}" cy="${f1(q.y + ey * 12)}" r="2.6"/><circle cx="${f1(q.x - ex * 12)}" cy="${f1(q.y - ey * 12)}" r="2.6"/></g>`); }
      if (last) c.label(i, gx - 34, gy + 20, "s", 150, true);
      else if (a === "e") c.label(i, p.x + 18, p.y, "e", 150, true);
      else c.label(i, p.x, p.y - 20 - (s.milestone ? 12 : 0), "n", 1.9 * cw, true);
      c.node(i, last ? gx - 34 : p.x, p.y, 8);
      void x; void y;
    });
    const pt = sm.at(Lt); c.pulse(pt.x, pt.y, 28);
  } };

  // 5b. a maze of tries: the way the project went is a corridor through a hedge maze to the gate; every way tried
  //     during a stage and dropped is a side passage walked to its dead end and crossed out. The search replays on
  //     first view as a depth-first search does: into a passage, a cross at its end, back to the fork, the next way.
  //     Stages are spaced by order; tries come from stage.tries (only stages reached so far draw theirs).
  // h: the whole maze, hedge and labels, stays inside one view with its panel header (it was 470, the tallest motif)
  MOTIFS.dfs = { h: 380, tries: true, ownIntro: true, draw(c) {
    const { W, H, M } = c, n = M.n, top = 40, bot = H - 36;
    const padL = 22, padR = 70, gx = (W - padL - padR - 26) / (n - 1), SX = (i) => padL + 26 + i * gx, rnd = rng(23);
    // the layout in rows first (the way runs on row 0, jogs and passages above and below), then rows to pixels;
    // the way starts inside the hedge, so nothing of the maze runs past the picture's edge
    const main = [[12, 0]], seg = [], tries = [];
    let side = -1;
    M.S.forEach((s, i) => {
      const xa = i ? SX(i - 1) : padL, xb = SX(i), T = i <= M.cur ? s.tries || [] : [], a = main.length - 1;
      if (T.length) {
        const xj = xa + gx * 0.42, ts = side; side = -side;
        main.push([xj, 0]); const jk = main.length - 1;
        T.forEach((t, j) => { const row = ts * (j + 1), dir = j % 2 ? -1 : 1, xe = xj + dir * gx * (j ? 0.4 : 0.5);
          tries.push({ i, j, t, pts: [[xj, 0], [xj, row], [xe, row]], dir, row, xe, jk }); });
        main.push([xj, -ts], [xb - gx * 0.2, -ts], [xb - gx * 0.2, 0], [xb, 0]);
      } else if (i === 0) main.push([xb, 0]);
      else main.push([xb, 0]);
      seg.push([a, main.length - 1]);
    });
    const gateX = SX(n - 1) + 30; main.push([gateX, 0]);
    const rows = [...main, ...tries.flatMap((t) => t.pts)].map((p) => p[1]), r0 = Math.min(...rows), r1 = Math.max(...rows);
    const rh = (bot - top) / Math.max(2, r1 - r0), cw = clamp(rh * 0.3, 16, 30), rr = cw * 0.4, RY = (r) => top + (r - r0) * rh + (r1 - r0 < 2 ? rh * 0.5 : 0);
    main.forEach((p) => (p[1] = RY(p[1]))); tries.forEach((t) => { t.pts.forEach((p) => (p[1] = RY(p[1]))); t.y = RY(t.row); });
    const yMain = RY(0);
    const dMain = roundPath(main, rr), dTries = tries.map((t) => roundPath(t.pts, rr * 0.8));
    // the hedge: a leafy ground in two tones; the paths sit lower, the hedge's shadow along their upper left edge
    // leafy clumps: each a few overlapping rounds, some a shade darker, some lighter, all close to the hedge's own green
    let dots = "", dots2 = ""; for (let k = 0; k < Math.round((W * H) / 900); k++) { const x = rnd() * W, y = rnd() * H, r = 2.5 + rnd() * 4.5;
      let cl = ""; for (let j = 0; j < 3; j++) cl += `<circle cx="${f1(x + (rnd() - 0.5) * r * 1.4)}" cy="${f1(y + (rnd() - 0.5) * r * 1.1)}" r="${f1(r * (0.55 + rnd() * 0.45))}"/>`;
      if (k % 3) dots += cl; else dots2 += cl; }
    const all = [dMain, ...dTries];
    c.under.insertAdjacentHTML("beforeend", `<rect class="sqm-hedge" x="0" y="0" width="${W}" height="${H}" rx="16"/><g class="sqm-hedge-dots">${dots}</g><g class="sqm-hedge-dots2">${dots2}</g>`
      + all.map((p) => `<path class="sqm-hedge-rim" style="stroke-width:${f1(cw + 4)}px" d="${p}"/>`).join("")
      + all.map((p) => `<path class="sqm-corr-sh" style="stroke-width:${f1(cw)}px" d="${p}"/>`).join("")
      + all.map((p) => `<path class="sqm-corr" transform="translate(1.6,2.2)" style="stroke-width:${f1(cw - 1.5)}px" d="${p}"/>`).join(""));
    const sm = c.path(dMain, "sqm-tr-plan sqm-maze-plan"), total = sm.len;
    const Ls = M.S.map((s, i) => sm.near(SX(i), yMain));
    tries.forEach((t) => (t.Lj = sm.near(t.pts[0][0], t.pts[0][1])));
    const cs = M.S[M.cur], tj = tries.filter((t) => t.i === M.cur), L0 = M.cur ? Ls[M.cur - 1] : 0;
    const Lt = tj.length ? tj[0].Lj + (Ls[M.cur] - tj[0].Lj) * clamp(M.p, 0.18, 0.9) : L0 + (Ls[M.cur] - L0) * M.p;
    void cs;
    const mw = svgEl("path", { d: dMain, class: "sqm-p sqm-walk sqm-maze-walk" }, c.track);
    const showMain = (l) => (mw.style.strokeDasharray = `${f1(l)} ${f1(total + 40)}`);
    showMain(c.played ? Lt : 0);
    // the tries: a dashed walked line, a cross at the dead end, the name beside it
    tries.forEach((t, k) => {
      const g = c.tgroup(t.i, t.j), p = svgEl("path", { d: dTries[k], class: "sqm-p sqm-tried" }, g), len = p.getTotalLength();
      t.len = len; t.p = p; t.sm = c.sample(dTries[k]);
      svgEl("path", { d: dTries[k], class: "sqm-p sqm-hit", style: `stroke-width:${f1(cw)}px` }, g);
      const ex = t.xe + t.dir * (cw * 0.5 - 8), ey = t.y;
      t.x = svgEl("g", { transform: `translate(${f1(ex)},${f1(ey)}) rotate(-8)` }, g); t.x.innerHTML = XMARK;
      const lx = t.xe + t.dir * (cw * 0.5 + 6), ly = ey, a = t.dir > 0 ? "e" : "w", tw = Math.max(90, gx * 0.9);
      t.lab = c.tlabel(t.i, t.j, lx, ly, a, tw, [[t.xe, ey - cw * 0.5 - 5, "n"], [t.xe, ey + cw * 0.5 + 5, "s"]]);
      c.node(`${t.i}.${t.j}`, ex, ey, 9);
      if (!c.played) { p.style.strokeDasharray = `0 ${f1(len + 20)}`; t.x.style.opacity = 0; t.lab.style.opacity = 0; }
    });
    // stages: a spot on the corridor where the stage was done, a fence before the blocked one, the gate at the end
    M.S.forEach((s, i) => {
      const g = c.group(i), x = SX(i), y = yMain, last = i === n - 1, [a, b] = seg[i];
      // the stage's stretch of corridor answers hover too, from a layer under every mark (so it never covers a dot)
      const hg = svgEl("g", { class: "sqm-n sqm-hitg", "data-k": i }, c.track);
      svgEl("path", { d: roundPath(main.slice(a, b + 1), rr), class: "sqm-p sqm-hit", style: `stroke-width:${f1(cw)}px` }, hg);
      if (!last) g.insertAdjacentHTML("beforeend", dot(x, y, 7.5, s.st, i + 1) + (s.milestone ? flag(x + 1, y - 10) : ""));
      if (s.st === "blocked") { const q = sm.at(Ls[i] - cw * 1.4), ex = -Math.sin(q.a), ey = Math.cos(q.a), hw = cw * 0.5 - 1;
        g.insertAdjacentHTML("beforeend", `<g class="sqm-fence"><path d="M${f1(q.x + ex * hw)},${f1(q.y + ey * hw)}L${f1(q.x - ex * hw)},${f1(q.y - ey * hw)}"/><circle cx="${f1(q.x + ex * hw)}" cy="${f1(q.y + ey * hw)}" r="2.6"/><circle cx="${f1(q.x - ex * hw)}" cy="${f1(q.y - ey * hw)}" r="2.6"/></g>`); }
      if (last) g.insertAdjacentHTML("beforeend", `<g class="sqm-gate" transform="translate(${f1(gateX - 8)},${f1(y)})"><path d="M-11,${f1(cw * 0.5)}V-4A11,11 0 0 1 11,-4V${f1(cw * 0.5)}"/><path class="sqm-gate-in" d="M-6.5,${f1(cw * 0.5)}V-3A6.5,6.5 0 0 1 6.5,-3V${f1(cw * 0.5)}"/></g>`);
      const lx = last ? gateX - 8 : x, up = y - cw * 0.5 - 6, dn = y + cw * 0.5 + 6;
      c.label(i, lx, up, "n", Math.min(gx * 1.5, 2 * (lx - 4), 2 * (c.W - lx - 4)), true, false, [[lx, dn, "s"], [lx - gx * 0.3, up, "n"], [lx + gx * 0.3, up, "n"], [lx - gx * 0.3, dn, "s"], [lx + gx * 0.3, dn, "s"]]).classList.add("sqm-maplab");
      c.node(i, last ? gateX - 8 : x, y, 9);
    });
    sm.every(12).forEach((p) => c.block(p.x - cw * 0.3, p.y - cw * 0.3, cw * 0.6, cw * 0.6));
    tries.forEach((t) => t.sm.every(12).forEach((p) => c.block(p.x - cw * 0.3, p.y - cw * 0.3, cw * 0.6, cw * 0.6)));
    // the walker
    const q0 = sm.at(Lt), walker = svgEl("g", { class: "sqm-explorer", transform: `translate(${f1(q0.x)},${f1(q0.y)})` }, c.over);
    walker.innerHTML = `<circle class="sqm-ex-h" r="9"/><circle class="sqm-ex-c" r="5"/>`;
    const pulse = c.pulse(q0.x, q0.y, 30);
    if (!c.played) walker.style.opacity = 0;
    c.onIntro(({ reduced: rd, live }) => {
      const groups = [...c.marks.querySelectorAll(".sqm-n:not(.sqm-try)")], labsS = groups.length ? [...c.marks.ownerSVGElement.parentNode.querySelectorAll(".sqm-labs .sqm-l:not(.sqm-tl)")] : [];
      const finish = () => { showMain(Lt); tries.forEach((t) => { t.p.style.strokeDasharray = ""; t.x.style.opacity = ""; t.lab.style.opacity = ""; }); walker.style.opacity = ""; walker.setAttribute("transform", `translate(${f1(q0.x)},${f1(q0.y)})`); pulse.style.opacity = ""; };
      if (rd) { finish(); return; }
      [...groups, ...labsS].forEach((e) => e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: EASE, fill: "backwards" }));
      // the search as a list of moves, each with its own time
      const V = 380, VM = 780, moves = []; let l = 0;
      const upto = (to) => { if (to > l) { moves.push({ k: "main", a: l, b: to, ms: Math.max(220, ((to - l) / VM) * 1000) }); l = to; } };
      M.S.forEach((s, i) => { if (i > M.cur) return;
        tries.filter((t) => t.i === i).forEach((t) => { upto(t.Lj); moves.push({ k: "try", t, ms: (t.len / V) * 1000 }, { k: "x", t, ms: 380 }, { k: "back", t, ms: (t.len / (V * 2.6)) * 1000 }); });
        upto(i === M.cur ? Lt : Ls[i]); });
      tries.forEach((t) => { t.p.style.strokeDasharray = `0 ${f1(t.len + 20)}`; t.x.style.opacity = 0; t.lab.style.opacity = 0; });
      showMain(0); walker.style.opacity = 1; pulse.style.opacity = 0;
      const t0 = performance.now() + 380, at = (p) => walker.setAttribute("transform", `translate(${f1(p.x)},${f1(p.y)})`);
      let mi = 0, mStart = 0;
      const step = (now) => {
        if (!live()) return;
        let t = now - t0; if (t < 0) { at(sm.at(0)); requestAnimationFrame(step); return; }
        while (mi < moves.length && t - mStart >= moves[mi].ms) { const m = moves[mi];
          if (m.k === "main") showMain(m.b); else if (m.k === "try") m.t.p.style.strokeDasharray = "";
          else if (m.k === "x") { m.t.x.style.opacity = ""; m.t.x.firstElementChild.animate([{ transform: "scale(.1)", opacity: 0 }, { transform: "scale(1.18)", opacity: 1, offset: 0.6 }, { transform: "none" }], { duration: 420, easing: "ease-out" }); m.t.lab.style.opacity = ""; m.t.lab.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360 }); }
          mStart += m.ms; mi++; }
        if (mi >= moves.length) { finish(); pulse.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: EASE }); return; }
        const m = moves[mi], u = easeIO(clamp((t - mStart) / m.ms, 0, 1));
        if (m.k === "main") { const ll = m.a + (m.b - m.a) * u; showMain(ll); at(sm.at(ll)); }
        else if (m.k === "try") { const ll = m.t.len * u; m.t.p.style.strokeDasharray = `${f1(ll)} ${f1(m.t.len + 20)}`; at(m.t.sm.at(ll)); }
        else if (m.k === "x") at(m.t.sm.at(m.t.len));
        else at(m.t.sm.at(m.t.len * (1 - u)));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  } };

  // 6. stepping stones across a stream: one river stone per stage (its size = the stage's length), each irregular and
  //    shaded: a lit top, a darker side, a wet rim at the waterline, a shadow in the water and broken ripples round it.
  //    Stones walked are dry and take the journey tint, stones ahead are wet grey, the blocked one lies under the
  //    water behind a pink buoy. Hops are arcs of dots, walked up to the stone you stand on; on first view (and
  //    Replay) the figure hops across from the bank, slowly, each landing rippling the water
  MOTIFS.stones = { h: 300, draw(c) {
    const { W, H, M } = c, n = M.n, k = clamp(H / 300, 0.85, 1.3), x0 = 112, x1 = W - 132, gap = (x1 - x0) / (n - 1), mid = H * 0.5;
    const Y = (i) => mid + H * 0.1 * Math.sin(i * 1.05 + 0.6), X = (i) => x0 + i * gap, rnd = rng(5);
    // water with drifting glints, two banks
    let glints = "";
    for (let j = 0; j < Math.round(W / 46); j++) { const gx2 = rnd() * W, gy = 18 + rnd() * (H - 36), gl = 18 + rnd() * 46;
      glints += `<path class="sqm-glint" style="animation-delay:${f1(-rnd() * 9)}s;animation-duration:${f1(7 + rnd() * 5)}s" d="M${f1(gx2)},${f1(gy)}q${f1(gl / 4)},-2.4 ${f1(gl / 2)},0t${f1(gl / 2)},0"/>`; }
    const eL = `C${f1(70 * k)},${f1(H * 0.22)} ${f1(40 * k)},${f1(H * 0.42)} ${f1(58 * k)},${f1(H * 0.62)}S${f1(44 * k)},${f1(H * 0.9)} ${f1(56 * k)},${H}`, eL0 = `${f1(46 + 8 * k)},0`;
    const eR = `C${f1(W - 36 * k)},${f1(H * 0.26)} ${f1(W - 82 * k)},${f1(H * 0.5)} ${f1(W - 58 * k)},${f1(H * 0.7)}S${f1(W - 70 * k)},${f1(H * 0.92)} ${f1(W - 52 * k)},${H}`, eR0 = `${f1(W - 60 * k)},0`;
    const bankL = `M0,0L${eL0}${eL}H0Z`, bankR = `M${W},0L${eR0}${eR}H${W}Z`;
    let tufts = ""; [[18, 0.2], [30, 0.36], [14, 0.78], [W - 24, 0.18], [W - 18, 0.84], [W - 34, 0.6]].forEach(([tx, ty]) => { const yy = H * ty;
      tufts += `<path class="sqm-tuft" d="M${f1(tx - 5)},${f1(yy)}q2,-7 1,-11M${f1(tx)},${f1(yy)}q0,-9 -1.5,-13M${f1(tx + 5)},${f1(yy)}q-1,-7 1.5,-10"/>`; });
    // pebbles along each waterline, smaller toward the water
    let pebbles = "";
    [[`M${eL0}${eL}`, -1], [`M${eR0}${eR}`, 1]].forEach(([e, sd]) => { const es = c.sample(e);
      for (let l = 10; l < es.len - 6; l += 13 + rnd() * 16) { const q = es.at(l), o = (5 + rnd() * 14) * k, rx2 = (1.8 + rnd() * 2.6) * k;
        pebbles += `<ellipse cx="${f1(q.x + sd * o)}" cy="${f1(q.y)}" rx="${f1(rx2)}" ry="${f1(rx2 * 0.66)}" transform="rotate(${f1((rnd() - 0.5) * 50)} ${f1(q.x + sd * o)} ${f1(q.y)})"/>`; } });
    c.under.insertAdjacentHTML("beforeend", `<rect class="sqm-water" x="0" y="0" width="${W}" height="${H}" rx="16" fill="${c.grad([[0, "var(--st-water-1)"], [0.5, "var(--st-water-2)"], [1, "var(--st-water-1)"]], 0, 1)}"/><g class="sqm-glints">${glints}</g>
      <path class="sqm-bank-wet" transform="translate(4,0)" d="${bankL}"/><path class="sqm-bank" d="${bankL}"/><path class="sqm-bank-wet" transform="translate(-4,0)" d="${bankR}"/><path class="sqm-bank" d="${bankR}"/>
      <path class="sqm-foam-edge" transform="translate(6,0)" d="M${eL0}${eL}"/><path class="sqm-foam-edge" transform="translate(-6,0)" d="M${eR0}${eR}"/><g class="sqm-pebbles">${pebbles}</g>${tufts}`);
    // hops: arcs from the bank, stone to stone, to the far bank
    const tops = M.S.map((s, i) => { const rx = (25 + 20 * s.w) * k, hr = rng(91 + i * 13)(); return { x: X(i), y: Y(i), rx, ry: rx * 0.5, t: rx * 0.5 * (0.42 + 0.4 * hr) }; });
    const startP = [34 * k, mid - 2], endP = [W - 34 * k, Y(n - 1) - 2], cs = tops[M.cur], fx2 = cs.x + (M.p - 0.5) * cs.rx * 0.8, fy2 = cs.y - cs.ry * 0.12;
    const land = (i) => (i < 0 ? startP : i >= n ? endP : i === M.cur ? [fx2, fy2] : [tops[i].x, tops[i].y - tops[i].ry * 0.12]);
    // a quadratic arc whose top is hgt above the higher end (the figure's parabola matches it exactly)
    const arc = (h) => { const [ax, ay] = land(h - 1), [bx, by] = land(h), hgt = Math.abs(bx - ax) * 0.2 + 12 * k; return { ax, ay, bx, by, cx: (ax + bx) / 2, cy: Math.min(ay, by) - 2 * hgt }; };
    const bez = (a, t) => [(1 - t) * (1 - t) * a.ax + 2 * t * (1 - t) * a.cx + t * t * a.bx, (1 - t) * (1 - t) * a.ay + 2 * t * (1 - t) * a.cy + t * t * a.by];
    const plan = []; for (let h = M.cur + 1; h <= n; h++) { const a = arc(h); plan.push(`M${f1(a.ax)},${f1(a.ay)}Q${f1(a.cx)},${f1(a.cy)} ${f1(a.bx)},${f1(a.by)}`); }
    if (plan.length) svgEl("path", { d: plan.join(""), class: "sqm-p sqm-hop-plan" }, c.track);
    const trails = [];
    for (let h = 0; h <= M.cur; h++) { const a = arc(h), L2 = Math.hypot(a.bx - a.ax, a.by - a.ay) * 1.25, nd = Math.max(5, Math.round(L2 / 9)), gH = svgEl("g", { class: "sqm-hop-dots" }, c.track), dl = [];
      for (let j = 1; j < nd; j++) { const t = j / nd, [px, py] = bez(a, t); dl.push([t, svgEl("circle", { cx: f1(px), cy: f1(py), r: f1((1.5 + 1.1 * t) * k) }, gH)]); }
      trails.push(dl); }
    // the stones
    const parts = []; let ripW = null;
    M.S.forEach((s, i) => {
      const { x, y, rx, ry, t } = tops[i], g = c.group(i), sunk = s.st === "blocked", r2 = rng(31 + i * 7), N = 11;
      // a craggy outline: uneven radii, one flatter side, a corner or two
      const P = [], flat = r2() * Math.PI * 2; for (let j = 0; j < N; j++) { const a = (j / N) * Math.PI * 2 + (r2() - 0.5) * 0.36, rr = 1 + (r2() - 0.5) * 0.3 - 0.12 * Math.max(0, Math.cos(a - flat)) ** 3; P.push([Math.cos(a) * rx * rr, Math.sin(a) * ry * rr]); }
      const blob = smoothClosed(P), cid = c.id("st"); c.defs.insertAdjacentHTML("beforeend", `<clipPath id="${cid}"><path d="${blob}"/></clipPath>`);
      let specks = ""; for (let j = 0; j < 5; j++) specks += `<circle cx="${f1((r2() - 0.5) * rx * 1.1)}" cy="${f1((r2() - 0.5) * ry * 0.9)}" r="${f1(0.7 + r2() * 0.9)}"/>`;
      const dy2 = sunk ? t * 1.25 : 0;
      const stone = `<g class="sqm-stone-g"><g transform="translate(0,${f1(dy2)})">`
        + `<path class="sqm-st-wet" transform="translate(0,${f1(t)})" d="${blob}"/><path class="sqm-st-side" transform="translate(0,${f1(t * 0.55)})" d="${blob}"/>`
        + `<path class="sqm-st-top" d="${blob}"/><g clip-path="url(#${cid})"><path class="sqm-st-facet" d="M${f1(-rx * 0.95)},${f1(-ry * (0.05 + r2() * 0.2))}Q${f1(-rx * 0.1)},${f1(-ry * (0.5 + r2() * 0.3))} ${f1(rx * 0.95)},${f1(-ry * (0.1 + r2() * 0.3))}L${f1(rx)},${f1(-ry * 1.2)}L${f1(-rx)},${f1(-ry * 1.2)}Z"/><path class="sqm-st-crease" d="M${f1(-rx * 0.5)},${f1(ry * 0.25)}q${f1(rx * 0.3)},${f1(-ry * 0.18)} ${f1(rx * 0.62)},${f1(-ry * 0.04)}"/><ellipse class="sqm-st-lit" cx="${f1(-rx * 0.22)}" cy="${f1(-ry * 0.34)}" rx="${f1(rx * 0.62)}" ry="${f1(ry * 0.5)}"/><ellipse class="sqm-st-dark" cx="${f1(rx * 0.3)}" cy="${f1(ry * 0.62)}" rx="${f1(rx * 0.9)}" ry="${f1(ry * 0.42)}"/><g class="sqm-st-speck">${specks}</g></g>`
        + (sunk ? `<path class="sqm-st-sheet" transform="translate(0,${f1(-t * 0.2)}) scale(1.06)" d="${blob}"/><path class="sqm-foam" d="M${f1(-rx * 0.9)},${f1(-ry * 0.1)}q${f1(rx * 0.22)},-3 ${f1(rx * 0.45)},0t${f1(rx * 0.45)},0t${f1(rx * 0.45)},0t${f1(rx * 0.45)},0"/>` : "")
        + `</g></g>`;
      // a walked stone carries a small blue check badge; the stones themselves stay stone-coloured
      const glyph = s.st === "done" ? `<g class="sqm-on-stone" transform="translate(${f1(rx * 0.18)},${f1(-ry * 0.16)})"><circle r="${f1(6.6 * k)}"/><path class="sqm-glyph" d="${CHECK(7 * k)}"/></g>` : s.st === "current" || sunk ? "" : `<text class="sqm-num sqm-stone-num" y="${f1(-ry * 0.08)}">${i + 1}</text>`;
      const buoy = sunk ? `<g class="sqm-buoy" transform="translate(${f1(rx * 1.02)},${f1(-ry * 0.05)}) scale(${f1(1.8 * k)})"><path class="sqm-buoy-b" d="M-5,2C-5,-6 -3.4,-10 0,-10S5,-6 5,2Z"/><path class="sqm-buoy-r" d="M-6.2,2.2H6.2"/><text class="sqm-num sqm-bang" y="-3.6">!</text></g>` : "";
      g.insertAdjacentHTML("beforeend", `<g transform="translate(${f1(x)},${f1(y)})"><path class="sqm-st-shadow" transform="translate(${f1(3 * k)},${f1(t * 1.5)}) scale(1.14,0.9)" d="${blob}"/>`
        + `<ellipse class="sqm-st-ring" cx="0" cy="${f1(t * 0.95 + dy2 * 0.5)}" rx="${f1(rx * 1.24)}" ry="${f1(ry * 1.08)}" style="stroke-dasharray:${f1(rx * 0.9)} ${f1(rx * 0.35)} ${f1(rx * 0.5)} ${f1(rx * 0.6)};stroke-dashoffset:${f1(r2() * rx * 2)}"/>`
        + `<ellipse class="sqm-st-ring sqm-st-ring2" cx="0" cy="${f1(t * 1.1 + dy2 * 0.5)}" rx="${f1(rx * 1.5)}" ry="${f1(ry * 1.36)}" style="stroke-dasharray:${f1(rx * 0.5)} ${f1(rx * 0.7)} ${f1(rx * 0.3)} ${f1(rx)};stroke-dashoffset:${f1(r2() * rx * 3)}"/>`
        + stone + glyph + buoy + `</g>${s.milestone && i < n - 1 ? flag(x + rx * 0.4, y - ry * 0.55, 1) : ""}`);
      parts.push({ g: g.querySelector(".sqm-stone-g"), ck: g.querySelector(".sqm-on-stone"), x, y, rx, ry, t });
      const above = y < mid, ly = above ? y - ry - 12 : y + ry + t + 12, an = above ? "n" : "s";
      c.label(i, x, ly, an, 2 * gap - 18, false, false, [[x, above ? y + ry + t + 12 : y - ry - 12, above ? "s" : "n"], [x, ly + (above ? -16 : 16), an]]);
      c.node(i, x, y, rx * 0.6);
      c.block(x - rx, y - ry, rx * 2, ry * 2 + t);
      if (i === M.cur) { ripW = c.pulse(x, y + t * 0.6, rx * 2.5, "ripple"); c.block(fx2 - 7, fy2 - 21, 14, 22); }
      if (s.st === "next") g.insertAdjacentHTML("afterbegin", `<ellipse class="sqm-st-next" cx="${f1(x)}" cy="${f1(y + t)}" rx="${f1(rx * 1.38)}" ry="${f1(ry * 1.3)}"/>`);
    });
    for (let h = M.cur + 1; h <= n; h++) { const a = arc(h); for (let j = 2; j < 9; j += 2) { const [px, py] = bez(a, j / 10); c.block(px - 3, py - 3, 6, 6); } }
    for (let h = 0; h <= M.cur; h++) trails[h].forEach(([, d0]) => c.block(+d0.getAttribute("cx") - 3, +d0.getAttribute("cy") - 3, 6, 6));
    c.over.insertAdjacentHTML("beforeend", flag(endP[0] + 6, endP[1] + 2, 1.2).replace("sqm-flag", "sqm-flag sqm-goal"));
    // the figure on the current stone, at its share of the way across
    const fig = svgEl("g", { class: "sqm-figure", transform: `translate(${f1(fx2)},${f1(fy2)})` }, c.over); fig.innerHTML = FIG;
    c.onIntro(({ reduced: rd, live }) => {
      if (rd) return;
      const pts = [startP, ...tops.slice(0, M.cur).map((p, i) => land(i)), [fx2, fy2]];
      trails.forEach((dl) => dl.forEach(([, d0]) => (d0.style.opacity = 0)));
      const rip = ripW; if (rip) rip.style.opacity = 0;
      const total = hopper(fig, pts, { live, delay: 500, rest: 240, fly: 640,
        lift: (h) => { const a = arc(h); return (a.ay + a.by - 2 * a.cy) / 4; },
        onFly: (h, e) => trails[h] && trails[h].forEach(([t, d0]) => { if (t <= e + 0.02 && d0.style.opacity) d0.style.opacity = ""; }),
        onLand: (h) => {
          const p = parts[h - 1] || (h - 1 === M.cur ? parts[M.cur] : null); if (!p) return;
          const ring = svgEl("ellipse", { class: "sqm-land-ring", cx: f1(p.x), cy: f1(p.y + p.t), rx: f1(p.rx), ry: f1(p.ry) }, c.under);
          ring.animate([{ transform: "scale(.9)", opacity: 0.9 }, { transform: "scale(1.7)", opacity: 0 }], { duration: 1100, easing: "cubic-bezier(.2,.7,.3,1)" }).onfinish = () => ring.remove();
          p.g.animate([{ transform: "none" }, { transform: `translateY(${f1(1.8 * k)}px)`, offset: 0.3 }, { transform: "none" }], { duration: 480, easing: "ease-out" });
          const prev = parts[h - 2]; if (prev && prev.ck) [...prev.ck.children].forEach((e) => e.animate([{ transform: "none" }, { transform: "scale(1.25)", offset: 0.4 }, { transform: "none" }], { duration: 420, easing: "ease-out" }));
        } });
      if (rip) rip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: total, easing: EASE, fill: "backwards" }).onfinish = () => (rip.style.opacity = "");
    });
  } };

  // 7. a mountain trail: a mountain lit from the left (a light face and a shaded one, snow on the summit, gullies),
  //    paler ranges behind it and foothills with trees in front. The trail is a path bed in the slope, zigzagging up
  //    the lit face; it narrows and its turns tighten as it climbs away from us, so markers shrink with it. Distance
  //    along the trail is time: each stage ends at a waypoint, the summit is the release; the walked part is trodden
  //    in the journey tint, the rest dotted. A hiker climbs to today on first view
  MOTIFS.trail = { h: 440, walkMs: 2800, draw(c) {
    const { W, H, M } = c, rnd = rng(11), k = clamp(Math.min(W / 1000, H / 440), 0.8, 1.4);
    const PX = W * 0.6, PY = H * 0.075;
    const KL = [[-W * 0.03, H * 0.96], [W * 0.1, H * 0.8], [W * 0.22, H * 0.64], [W * 0.33, H * 0.5], [W * 0.43, H * 0.34], [W * 0.52, H * 0.18], [PX, PY]];
    const KR = [[PX, PY], [W * 0.655, H * 0.14], [W * 0.71, H * 0.23], [W * 0.79, H * 0.28], [W * 0.87, H * 0.37], [W * 0.95, H * 0.42], [W * 1.03, H * 0.5]];
    const KC = [[PX, PY], [W * 0.615, H * 0.22], [W * 0.645, H * 0.38], [W * 0.685, H * 0.55], [W * 0.72, H * 0.72], [W * 0.77, H * 1.02]];
    const xAt = (K, y) => { const S2 = [...K].sort((a, b) => a[1] - b[1]); if (y <= S2[0][1]) return S2[0][0]; for (let j = 0; j < S2.length - 1; j++) if (y <= S2[j + 1][1]) return S2[j][0] + (S2[j + 1][0] - S2[j][0]) * ((y - S2[j][1]) / (S2[j + 1][1] - S2[j][1])); return S2[S2.length - 1][0]; };
    const amp = H * 0.028, rL = ridge(KL, amp, 4, rnd), rR = ridge(KR, amp, 4, rnd), rC = ridge(KC, amp * 0.8, 4, rnd);
    rL[rL.length - 1] = [PX, PY]; rR[0] = [PX, PY]; rC[0] = [PX, PY];
    const mount = pts2d([...rL, ...rR.slice(1), [W * 1.03, H + 4], [-W * 0.03, H + 4]]) + "Z";
    const shade = pts2d([...rC, [W * 1.03, H + 4], ...rR.slice().reverse()]) + "Z";
    const range = (K, a2) => { const r = ridge(K.map(([x, y]) => [x * W, y * H]), a2, 5, rnd); return pts2d([...r, [W, H], [0, H]]) + "Z"; };
    const far2 = range([[0, 0.47], [0.14, 0.37], [0.27, 0.43], [0.4, 0.34], [0.52, 0.41], [0.7, 0.33], [0.84, 0.39], [1, 0.31]], H * 0.05);
    const far1 = range([[0, 0.6], [0.1, 0.52], [0.22, 0.57], [0.33, 0.49], [0.46, 0.58], [0.64, 0.5], [0.82, 0.56], [1, 0.51]], H * 0.04);
    // snow above a ragged line that runs further down the gullies
    const ys = H * 0.235, sn = [[-10, -10], [W + 10, -10]], sx0 = xAt(KL, ys) - 20, sx1 = xAt(KR, ys) + 20;
    const snowEdge = []; for (let j = 0; j <= 16; j++) { const x = sx1 + (sx0 - sx1) * (j / 16); snowEdge.push([x, ys + (rnd() - 0.4) * H * 0.05 + (j % 3 === 1 ? H * 0.045 : 0)]); }
    const snow = pts2d([...sn, [sx1, ys], ...snowEdge, [sx0, ys]]) + "Z";
    const cM = c.clip(mount), cS = c.clip(shade);
    // gullies: soft creases from the crest down the lit face, and lighter ribs on the shaded one
    let gul = "", rib = "";
    for (let j = 0; j < 9; j++) { const yy = H * (0.13 + j * 0.085), x = xAt(KC, yy), l = H * (0.1 + rnd() * 0.1), a = Math.PI * (0.62 + rnd() * 0.12);
      gul += `<path d="M${f1(x)},${f1(yy)}q${f1(Math.cos(a) * l * 0.5 + 6)},${f1(Math.sin(a) * l * 0.5)} ${f1(Math.cos(a) * l)},${f1(Math.sin(a) * l)}" style="stroke-width:${f1(1 + rnd() * 1.4)}px"/>`; }
    for (let j = 0; j < 6; j++) { const yy = H * (0.15 + j * 0.11), x = xAt(KC, yy) + 4, l = H * (0.08 + rnd() * 0.08), a = Math.PI * (0.22 + rnd() * 0.1);
      rib += `<path d="M${f1(x)},${f1(yy)}q${f1(Math.cos(a) * l * 0.5)},${f1(Math.sin(a) * l * 0.5 - 4)} ${f1(Math.cos(a) * l)},${f1(Math.sin(a) * l)}"/>`; }
    const hillL = smooth([[-12, H * 0.83], [W * 0.1, H * 0.815], [W * 0.21, H * 0.87], [W * 0.33, H * 0.94], [W * 0.45, H + 8]]) + `L-12,${H + 8}Z`;
    const hillR = smooth([[W * 0.52, H + 8], [W * 0.64, H * 0.935], [W * 0.79, H * 0.885], [W * 0.91, H * 0.9], [W + 12, H * 0.865]]) + `L${W + 12},${H + 8}Z`;
    c.under.insertAdjacentHTML("beforeend", `<rect class="sqm-sky" x="0" y="0" width="${W}" height="${H}" rx="16" fill="${c.grad([[0, "var(--tr-sky1)"], [1, "var(--tr-sky2)"]], 0, 1)}"/>
      <circle class="sqm-sun" cx="${f1(W * 0.16)}" cy="${f1(H * 0.2)}" r="${f1(24 * k)}"/>
      <path class="sqm-far2" d="${far2}"/><path class="sqm-far1" d="${far1}"/><rect class="sqm-mist" x="0" y="${f1(H * 0.46)}" width="${W}" height="${f1(H * 0.3)}" fill="${c.grad([[0, "var(--tr-sky2)", 0], [0.55, "var(--tr-sky2)", 0.75], [1, "var(--tr-sky2)", 0]], 0, 1)}"/>
      <path class="sqm-lit" d="${mount}" fill="${c.grad([[0, "var(--tr-lit1)"], [1, "var(--tr-lit2)"]], 0, 1)}"/><path class="sqm-shade" d="${shade}" fill="${c.grad([[0, "var(--tr-sh1)"], [1, "var(--tr-sh2)"]], 0, 1)}"/>
      <g clip-path="${cM}"><g class="sqm-gully">${gul}</g><g class="sqm-rib">${rib}</g><path class="sqm-snow" d="${snow}"/><g clip-path="${cS}"><path class="sqm-snow-sh" d="${snow}"/></g></g>
      <path class="sqm-hill2" d="${hillR}"/><path class="sqm-hill1" d="${hillL}"/>`);
    // the trail: from the meadow, then legs that run across the lit face between its left edge and the crest
    const yB = H * 0.805, yT = PY + H * 0.11, NL = 5, lev = Array.from({ length: NL }, (_, j) => yT + (yB - yT) * Math.pow(1 - j / (NL - 1), 1.15));
    const P = [[W * 0.035, H * 1.0], [W * 0.13, H * 0.925]];
    for (let j = 0; j < NL; j++) {
      const y = lev[j], dep = (y - PY) / (H - PY), m = (16 + 26 * dep) * k, xl = Math.max(W * 0.2, xAt(KL, y) + m * 1.7), xr = xAt(KC, y) - m * 1.5, rise = (j < NL - 1 ? lev[j] - lev[j + 1] : H * 0.06) * 0.3;
      const right = j % 2 === 0, a = right ? xl : xr, b = right ? xr : xl, wob = () => (rnd() - 0.5) * Math.max(4, rise * 0.7);
      // a footpath follows the ground: each leg dips and rises a little on its way across
      P.push([a, y + rise / 2], [a + (b - a) * 0.36, y + rise / 6 + wob()], [a + (b - a) * 0.7, y - rise / 6 + wob()], [b, y - rise / 2]);
      const ny = j < NL - 1 ? lev[j + 1] + (lev[j] - lev[j + 1]) * 0.15 : PY + H * 0.05;
      if (j < NL - 1) P.push([b + (right ? 1 : -1) * (lev[j] - lev[j + 1]) * 0.18, (y - rise / 2 + ny) / 2]);
    }
    P.push([PX - 6 * k, PY + H * 0.045], [PX, PY + 3]);
    const d = smooth(P), sm = c.sample(d), len = sm.len, Q = sm.every(3);
    const dep = (y) => clamp((y - PY) / (H - PY), 0, 1), wAt = (q) => (2.6 + 9.5 * Math.pow(dep(q.y), 1.25)) * k;
    const bed = ribbon(Q, wAt), Lt = clamp(M.fNow, 0, 1) * len;
    svgEl("path", { d: bed, class: "sqm-bed-edge", transform: `translate(0,${f1(1.6 * k)})` }, c.track);
    svgEl("path", { d: bed, class: "sqm-bed" }, c.track);
    const mw = c.maskWalk(d, Lt, 18 * k);
    svgEl("path", { d: bed, class: "sqm-bed-trod", mask: mw }, c.track);
    svgEl("path", { d: ribbon(Q, (q) => Math.max(1.6, wAt(q) * 0.3)), class: "sqm-trod", mask: mw }, c.track);
    const ahead = sm.every(3, Lt, len); if (ahead.length > 1) svgEl("path", { d: pts2d(ahead.map((q) => [q.x, q.y])), class: "sqm-p sqm-tr-plan sqm-trail-plan" }, c.track);
    // trees on the foothills and the mountain's foot, never on the trail
    const near = (x, y, r) => Q.some((q) => (q.x - x) ** 2 + (q.y - y) ** 2 < r * r);
    let trees = "";
    const tree = (x, y, h) => { const t = `M${f1(x)},${f1(y - h)}L${f1(x + h * 0.25)},${f1(y - h * 0.5)}L${f1(x + h * 0.12)},${f1(y - h * 0.5)}L${f1(x + h * 0.34)},${f1(y - h * 0.08)}L${f1(x - h * 0.34)},${f1(y - h * 0.08)}L${f1(x - h * 0.12)},${f1(y - h * 0.5)}L${f1(x - h * 0.25)},${f1(y - h * 0.5)}Z`;
      const lit = `M${f1(x)},${f1(y - h)}L${f1(x - h * 0.25)},${f1(y - h * 0.5)}L${f1(x - h * 0.12)},${f1(y - h * 0.5)}L${f1(x - h * 0.34)},${f1(y - h * 0.08)}L${f1(x)},${f1(y - h * 0.08)}Z`;
      return `<path class="sqm-trunk" d="M${f1(x)},${f1(y - h * 0.1)}V${f1(y)}"/><path class="sqm-tree" d="${t}"/><path class="sqm-tree-lit" d="${lit}"/>`; };
    // trees grow in small stands: a few on each foothill and along the mountain's foot
    const spots = [];
    [[0.05, 0.86], [0.17, 0.87], [0.3, 0.935], [0.42, 0.79], [0.56, 0.74], [0.66, 0.955], [0.8, 0.915], [0.9, 0.93], [0.97, 0.9], [0.84, 0.68], [0.36, 0.72]].forEach(([cx, cy]) => {
      const nT = 3 + Math.floor(rnd() * 4); for (let j = 0; j < nT; j++) spots.push([W * cx + (rnd() - 0.5) * 54 * k, H * cy + (rnd() - 0.5) * 16 * k]); });
    // a mix of firs and round broadleaf trees, each its own height and girth
    const round = (x, y, h) => `<path class="sqm-trunk" d="M${f1(x)},${f1(y - h * 0.3)}V${f1(y)}"/><ellipse class="sqm-tree" cx="${f1(x)}" cy="${f1(y - h * 0.62)}" rx="${f1(h * 0.34)}" ry="${f1(h * 0.4)}"/><path class="sqm-tree-lit" d="M${f1(x)},${f1(y - h * 1.02)}A${f1(h * 0.34)},${f1(h * 0.4)} 0 0 0 ${f1(x)},${f1(y - h * 0.22)}Z"/>`;
    spots.sort((a, b) => a[1] - b[1]).forEach(([x, y]) => { const h = (8 + 13 * dep(y)) * k * (0.75 + rnd() * 0.55); if (near(x, y - h * 0.4, wAt({ y }) + h * 0.5)) return; trees += rnd() < 0.3 ? round(x, y, h * 0.85) : tree(x, y, h); });
    c.track.insertAdjacentHTML("afterbegin", `<g class="sqm-trees">${trees}</g>`);
    spots.forEach(([x, y]) => c.block(x - 6, y - 16, 12, 16));
    // a stand of trees in front of the trail where it leaves the meadow: the path passes behind them
    const qf = sm.at(len * 0.035); let front = "";
    [[-10, 3, 15], [2, 6, 19], [13, 2, 13]].forEach(([dx2, dy2, h]) => (front += tree(qf.x + dx2 * k, qf.y + dy2 * k + 6, h * k)));
    c.track.insertAdjacentHTML("beforeend", `<g class="sqm-trees">${front}</g>`);
    Q.filter((q, j) => j % 3 === 0).forEach((q) => c.block(q.x - 4, q.y - 4, 8, 8));
    // waypoints where each stage ends, a fence before the blocked one, the release flag on the summit
    M.S.forEach((s, i) => {
      const last = i === M.n - 1, q = last ? { x: PX, y: PY + 3, a: 0 } : sm.at(s.f1 * len), sc = 0.62 + 0.45 * dep(q.y), g = c.group(i), r = 7 * sc;
      if (!last) g.insertAdjacentHTML("beforeend", `<g transform="translate(${f1(q.x)},${f1(q.y)}) scale(${sc.toFixed(3)})">${dot(0, 0, 7, s.st, i + 1)}</g>` + (s.milestone ? flag(q.x + 1, q.y - r - 2, sc) : ""));
      else g.insertAdjacentHTML("beforeend", flag(PX + 1, PY + 4, 1.25));
      if (s.st === "blocked") { const qb = sm.at(s.f1 * len - 26 * sc), ex = -Math.sin(qb.a), ey = Math.cos(qb.a), hw = 10 * sc;
        g.insertAdjacentHTML("beforeend", `<g class="sqm-fence"><path d="M${f1(qb.x + ex * hw)},${f1(qb.y + ey * hw)}L${f1(qb.x - ex * hw)},${f1(qb.y - ey * hw)}"/><circle cx="${f1(qb.x + ex * hw)}" cy="${f1(qb.y + ey * hw)}" r="2.4"/><circle cx="${f1(qb.x - ex * hw)}" cy="${f1(qb.y - ey * hw)}" r="2.4"/></g>`); }
      const gap2 = r + 7;
      if (last) c.label(i, PX + 26, PY + 10, "e", 170, true, false);
      else c.label(i, q.x, q.y - gap2, "n", 170, true, false, [[q.x, q.y + gap2, "s"], [q.x + gap2, q.y, "e"], [q.x - gap2, q.y, "w"], [q.x + 30, q.y - gap2, "n"], [q.x - 30, q.y - gap2, "n"], [q.x + 30, q.y + gap2, "s"], [q.x - 30, q.y + gap2, "s"]]);
      c.node(i, q.x, q.y, Math.max(8, r + 2));
    });
    const qt = sm.at(Lt), st = 0.75 + 0.4 * dep(qt.y), fig = svgEl("g", { class: "sqm-figure sqm-hiker" }, c.over);
    fig.innerHTML = `<g transform="scale(${st.toFixed(3)})">${FIG}</g>`; fig.setAttribute("transform", `translate(${f1(qt.x)},${f1(qt.y)})`);
    const pulse = c.pulse(qt.x, qt.y - 6 * st, 30 * st);
    c.onIntro(({ reduced: rd, live, dur }) => {
      if (rd) return;
      pulse.style.opacity = 0; const t0 = performance.now();
      const step = (now) => { if (!live()) return; const u = Math.min(1, (now - t0) / dur), l = Lt * easeOut(u), p = sm.at(l), s2 = 0.75 + 0.4 * dep(p.y), bob = u < 1 ? Math.abs(Math.sin(l / 5)) * 1.3 * s2 : 0;
        fig.setAttribute("transform", `translate(${f1(p.x)},${f1(p.y - bob)})`); fig.firstElementChild.setAttribute("transform", `scale(${s2.toFixed(3)})`);
        if (u < 1) requestAnimationFrame(step); else pulse.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: EASE }).onfinish = () => (pulse.style.opacity = ""); };
      requestAnimationFrame(step);
    });
  } };

  const LIST = [["rail", "Straight rail", "直线轨道"], ["stem", "Leaf-stem timeline", "叶茎时间线"], ["footprints", "Footprints on a path", "小路上的脚印"], ["prints", "Footprints, one per stage", "一步一个阶段的脚印"],
    ["stairs", "A 2.5D staircase", "2.5D 台阶"], ["climb", "Stairs with a climbing line", "带爬坡曲线的台阶"], ["garden", "A garden maze", "花园迷宫"], ["dfs", "A maze of tries", "试错迷宫"],
    ["stones", "Stepping stones", "过河的踏脚石"], ["trail", "A mountain trail", "山间小径"]].map(([id, en, z]) => ({ id, en, zh: z, h: MOTIFS[id].h }));

  // a block too narrow for the picture: one downward rail, the same stages, status, milestones and today
  const ROW = 68, COLUMN = { draw(c) {
    const { W, H, M } = c, n = M.n, x = 62, y0 = 22, gap = (H - 2 * y0) / (n - 1);
    const Y = (i) => y0 + i * gap, d = `M${x},${f1(Y(0))}V${f1(Y(n - 1))}`;
    c.path(d, "sqm-tr-base"); c.path(d, "sqm-tr-plan");
    c.walk(d, gap * M.cur + gap * M.p);
    M.S.forEach((s, i) => { const g = c.group(i), r = i === M.cur ? 10 : 8.5;
      g.insertAdjacentHTML("beforeend", dot(x, Y(i), r, s.st, i + 1) + (s.milestone ? flag(x - r - 20, Y(i) + 9, 0.85) : ""));
      c.label(i, x + r + 14, Y(i), "e", W - x - r - 22); c.node(i, x, Y(i), r);
      if (i === M.cur) c.pulse(x, Y(i), 2 * r + 16); });
    c.today(x - 14, Y(M.cur) + gap * M.p, false, "w");
  } };

  /* ---------------------------------------------------------------- the engine */
  let UID = 0;
  function mount(host, o = {}) {
    const motif = MOTIFS[o.motif] ? o.motif : "rail", data = o.data || demo(), uid = ++UID;
    let MO = MOTIFS[motif], narrow = false;
    const el = document.createElement("div");
    el.className = "sqm"; el.dataset.motif = motif;
    el.innerHTML = `<div class="sqm-top"><div class="sqm-sum"></div><div class="sqm-key"></div><button type="button" class="sqm-rp" aria-label="Replay">${(window.Icons && Icons.bare && Icons.bare("play")) || '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3.2v9.6L12.6 8z"/></svg>'}<span></span></button><p class="sqm-note" hidden></p></div>
      <div class="sqm-view" tabindex="0"><svg class="sqm-svg" aria-hidden="true"></svg><div class="sqm-fx"></div><div class="sqm-labs"></div><div class="sqm-card" hidden></div></div>`;
    host.appendChild(el);
    const view = el.querySelector(".sqm-view"), svg = el.querySelector(".sqm-svg"), fx = el.querySelector(".sqm-fx"), labs = el.querySelector(".sqm-labs"), card = el.querySelector(".sqm-card");
    // keys: a stage is "i", a dropped try "i.j"
    let M, nodes = {}, walks = [], intros = [], blocks = [], W = 0, H = 0, locked = null, hover = null, played = o.intro === false, alive = true, gen = 0, run = 0, seen = false;
    const ALTS = new WeakMap();

    function top() {
      const c = M.S[M.cur];
      el.querySelector(".sqm-sum").innerHTML = c ? `<b>${esc(T(`Stage ${M.cur + 1} of ${M.n}`, `第 ${M.cur + 1} / ${M.n} 阶段`))}</b><span>${esc(L(c.title))} · ${Math.round(M.p * 100)}%</span><span class="sqm-muted">${esc(T(`today ${fmt(M.now)} · ends ${fmt(M.t1 - DAY)}`, `今天 ${fmt(M.now)} · ${fmt(M.t1 - DAY)} 结束`))}</span>` : "";
      el.querySelector(".sqm-key").innerHTML = [["done", "Done", "已完成"], ["current", "In progress", "进行中"], ["next", "Next", "下一步"], ["blocked", "Blocked", "受阻"]].map(([k, en, z]) => `<span class="sqm-ki" data-st="${k}"><i></i>${esc(T(en, z))}</span>`).join("")
        + (MO.tries ? `<span class="sqm-ki sqm-ki-x"><svg viewBox="-9 -9 18 18" aria-hidden="true">${XMARK}</svg>${esc(T("Tried, dropped", "试过，放弃"))}</span>` : "")
        + (MO.bloom ? `<span class="sqm-ki sqm-ki-ms sqm-ki-bloom"><svg viewBox="-11 -11 22 22" aria-hidden="true">${BLOOM}</svg>${esc(T("Milestone", "里程碑"))}</span>`
          : `<span class="sqm-ki sqm-ki-ms"><svg viewBox="-2 -24 18 26" aria-hidden="true">${flag(0, 0)}</svg>${esc(T("Milestone", "里程碑"))}</span>`);
      el.querySelector(".sqm-rp span").textContent = T("Replay", "重放");
      const nt = el.querySelector(".sqm-note"), one = LIST.find((x) => x.id === motif), name = o.name || [one.en.replace(/^A /, "").toLowerCase(), one.zh];
      nt.hidden = !narrow || !o.layoutNote;
      if (narrow && o.layoutNote) nt.textContent = motif === "rail" ? T("Narrow block: the rail runs downwards.", "区块较窄：轨道改为向下。")
        : T(`Narrow block: the ${name[0]} picture becomes a downward rail with the same stages.`, `区块较窄：${name[1]}改为向下的轨道，阶段不变。`);
    }

    function draw() {
      W = Math.round(view.clientWidth);
      narrow = W < (MOTIFS[motif].minW || 600); MO = narrow ? COLUMN : MOTIFS[motif];
      el.classList.toggle("sqm-narrow", narrow);
      if (o.fit) view.style.height = (narrow ? ROW * (data.stages.length - 1) + 44 : MO.h) + "px";
      H = Math.round(view.clientHeight); if (W < 60 || H < 60) return;
      const g = ++gen;
      M = model(data); nodes = {}; walks = []; intros = []; blocks = [];
      // a redraw keeps each breathing halo where it was in its breath
      const phase = [...fx.querySelectorAll(".sqm-pulse")].map((p) => { const a = p.getAnimations()[0]; return a ? a.currentTime : null; });
      svg.innerHTML = ""; fx.innerHTML = ""; labs.innerHTML = "";
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("width", W); svg.setAttribute("height", H);
      const defs = svgEl("defs", {}, svg), under = svgEl("g", { class: "sqm-under" }, svg), track = svgEl("g", { class: "sqm-track" }, svg), marks = svgEl("g", { class: "sqm-marks" }, svg), over = svgEl("g", { class: "sqm-over" }, svg);
      const groups = M.S.map((s, i) => svgEl("g", { class: "sqm-n", "data-k": i, "data-st": s.st }, marks)), tg = {};
      let ids = 0;
      const sampler = (p) => {
        const len = p.getTotalLength(), N = Math.max(60, Math.min(700, Math.round(len / 3))), pts = [];
        for (let j = 0; j <= N; j++) { const q = p.getPointAtLength((j / N) * len); pts.push([q.x, q.y]); }
        const at = (l) => { l = clamp(l, 0, len); const q = p.getPointAtLength(l), q2 = p.getPointAtLength(Math.min(len, l + 1.5)), q1 = p.getPointAtLength(Math.max(0, l - 1.5)); return { x: q.x, y: q.y, a: Math.atan2(q2.y - q1.y, q2.x - q1.x), l }; };
        const near = (x, y) => { let b = 0, bd = 1e12; pts.forEach(([px, py], j) => { const dd = (px - x) ** 2 + (py - y) ** 2; if (dd < bd) { bd = dd; b = j; } }); return (b / N) * len; };
        // evenly spaced points with their direction, for ribbons and textures
        const every = (step, a = 0, b = len) => { const out = []; for (let l = a; l < b; l += step) out.push(at(l)); out.push(at(b)); return out; };
        // the point whose x is nearest (for a line that runs left to right)
        const atX = (x) => { let b = 0, bd = 1e12; pts.forEach(([px], j) => { const dd = Math.abs(px - x); if (dd < bd) { bd = dd; b = j; } }); return at((b / N) * len); };
        return { el: p, len, at, near, every, atX };
      };
      const ctx = { W, H, M, defs, under, track, marks, over, uid, played, fxLayer: fx,
        live: () => alive && g === gen,
        id: (s) => `sqm${uid}-${s || "x"}-${++ids}`,
        group: (i) => groups[i],
        tgroup(i, j) { const k = `${i}.${j}`; return tg[k] || (tg[k] = svgEl("g", { class: "sqm-n sqm-try", "data-k": k, "data-st": "tried" }, marks)); },
        path(d, cls, layer) { const p = svgEl("path", { d, class: "sqm-p " + cls }, layer || track); return sampler(p); },
        sample(d) { return sampler(svgEl("path", { d }, defs)); },
        walk(d, len, cls, layer) { const p = svgEl("path", { d, class: "sqm-p sqm-walk " + (cls || "") }, layer || track); const total = p.getTotalLength(); const L = len == null ? total : len;
          p.style.strokeDasharray = `${f1(L)} ${f1(total + 40)}`; walks.push({ p, L }); return p; },
        // a mask that shows what lies under a line drawn in up to len (for walked parts that are shapes, not lines)
        maskWalk(d, len, width) { const id = ctx.id("mw"), m = svgEl("mask", { id, maskUnits: "userSpaceOnUse", x: -40, y: -40, width: W + 80, height: H + 80 }, defs);
          const p = svgEl("path", { d, fill: "none", stroke: "#fff", "stroke-width": width, "stroke-linecap": "butt", "stroke-linejoin": "round" }, m), total = p.getTotalLength(), L = len == null ? total : len;
          p.style.strokeDasharray = `${f1(L)} ${f1(total + 40)}`; walks.push({ p, L }); return `url(#${id})`; },
        grad(stops, x2 = 1, y2 = 0) { const id = ctx.id("g"); defs.insertAdjacentHTML("beforeend", `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o2, col, op]) => `<stop offset="${o2}" style="stop-color:${col}${op != null ? `;stop-opacity:${op}` : ""}"/>`).join("")}</linearGradient>`); return `url(#${id})`; },
        clip(d) { const id = ctx.id("c"); defs.insertAdjacentHTML("beforeend", `<clipPath id="${id}"><path d="${d}"/></clipPath>`); return `url(#${id})`; },
        // a stage's label; alts are other places [x, y, anchor] tried when this one covers another label or mark
        label(i, x, y, a, maxW, compact, noDate, alts) { const s = M.S[i];
          const tag = s.st === "current" ? `<em class="sqm-tag">${esc(T(`In progress · ${Math.round(M.p * 100)}%`, `进行中 · ${Math.round(M.p * 100)}%`))}</em>` : s.st === "blocked" ? `<em class="sqm-tag">${esc(stWord("blocked"))}</em>` : s.st === "next" ? `<em class="sqm-tag">${esc(stWord("next"))}</em>` : "";
          const ms = s.milestone ? `<em class="sqm-ms">${esc(L(s.milestone))}</em>` : "";
          const n = document.createElement("div"); n.className = "sqm-l" + (compact ? " sqm-compact" : ""); n.dataset.k = i; n.dataset.st = s.st; n.dataset.a = a;
          n.style.cssText = `left:${f1(x)}px;top:${f1(y)}px;max-width:${f1(Math.max(70, maxW))}px`;
          n.innerHTML = `<b>${esc(L(s.title))}</b>${noDate ? "" : `<span>${esc(range(s.s, s.e - DAY))}</span>`}${tag}${ms}`;
          if (alts) ALTS.set(n, alts); labs.appendChild(n); return n; },
        // a dropped try's label: its name, small, on a paper ground
        tlabel(i, j, x, y, a, maxW, alts) { const t = M.S[i].tries[j], n = document.createElement("div");
          n.className = "sqm-l sqm-tl"; n.dataset.k = t.key; n.dataset.st = "tried"; n.dataset.a = a; n.style.cssText = `left:${f1(x)}px;top:${f1(y)}px;max-width:${f1(maxW)}px`;
          n.innerHTML = `<b>${esc(L(t.title))}</b>`; if (alts) ALTS.set(n, alts); labs.appendChild(n); return n; },
        aside(x, y, a, text, maxW) { const n = document.createElement("div"); n.className = "sqm-l sqm-aside"; n.dataset.a = a; n.style.cssText = `left:${f1(x)}px;top:${f1(y)}px;max-width:${maxW}px`; n.textContent = text; labs.appendChild(n); return n; },
        // the breathing halo; intros fade the wrapper returned here, never the halo (a script animation on the halo
        // itself takes its breathing off the compositor and costs a repaint every frame)
        pulse(x, y, size, kind) { const w = document.createElement("div"); w.className = "sqm-pw"; w.style.cssText = `left:${f1(x)}px;top:${f1(y)}px;--d:${f1(size)}px`;
          w.innerHTML = kind === "ripple" ? `<div class="sqm-ripple"><i></i><i></i></div>` : `<div class="sqm-pulse"></div>`; fx.appendChild(w);
          const a = phase.length && w.firstElementChild.getAnimations ? w.firstElementChild.getAnimations()[0] : null, t = phase.shift(); if (a && t != null) a.currentTime = t;
          return w; },
        node(i, x, y, r) { nodes[String(i)] = { x, y, r }; },
        // a place labels should not cover (part of a line, a mark without a key)
        block(x, y, w, h) { blocks.push({ l: x, t: y, r: x + w, b: y + h }); },
        today(x, y, small, a) { const n = document.createElement("div"); n.className = "sqm-today"; n.dataset.a = a || "n"; n.style.cssText = `left:${f1(x)}px;top:${f1(y)}px`; n.textContent = T("Today", "今天"); if (!small) labs.appendChild(n); },
        onIntro: (fn) => intros.push(fn),
      };
      MO.draw(ctx);
      declutter();
      // keep every label inside the block
      labs.querySelectorAll(".sqm-l, .sqm-today").forEach((n) => { const r = n.getBoundingClientRect(), v = view.getBoundingClientRect();
        const dxL = v.left + 2 - r.left, dxR = r.right - (v.right - 2); if (dxL > 0) n.style.marginLeft = f1(dxL) + "px"; else if (dxR > 0) n.style.marginLeft = f1(-dxR) + "px"; });
      top();
      if (locked != null) lock(locked, true);
      if (!played) walks.forEach((w) => (w.p.style.strokeDashoffset = f1(w.L)));
      if (!played && seen) requestAnimationFrame(() => { if (!played && seen && alive) { intro(); io.disconnect(); } });
    }

    // labels that cover another label, a mark or a blocked place try their other places; the least covered one wins
    function declutter() {
      const v = view.getBoundingClientRect(), placed = [];
      const obst = Object.entries(nodes).map(([k, n]) => ({ k, l: n.x - n.r, t: n.y - n.r, r: n.x + n.r, b: n.y + n.r })).concat(blocks);
      const rectOf = (n) => { const r = n.getBoundingClientRect(); return { l: r.left - v.left, t: r.top - v.top, r: r.right - v.left, b: r.bottom - v.top }; };
      const ov = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      const out = (a) => (Math.max(0, 2 - a.l) + Math.max(0, a.r - W + 2)) * (a.b - a.t) + (Math.max(0, 2 - a.t) + Math.max(0, a.b - H + 2)) * (a.r - a.l);
      const pad = (a) => ({ l: a.l - 7, t: a.t - 2, r: a.r + 7, b: a.b + 2 });
      const cost = (a, k) => { const p = pad(a); return placed.reduce((s, q) => s + ov(p, q), 0) * 10 + obst.reduce((s, o) => s + (o.k === k ? 0 : ov(a, o)), 0) + out(a) * 6; };
      labs.querySelectorAll(".sqm-l:not(.sqm-aside)").forEach((n) => {
        const alts = ALTS.get(n);
        if (alts && alts.length) {
          const opts = [[n.style.left, n.style.top, n.dataset.a], ...alts.map(([x, y, a]) => [f1(x) + "px", f1(y) + "px", a])];
          let best = opts[0], bc = Infinity;
          for (const o2 of opts) { [n.style.left, n.style.top, n.dataset.a] = o2; const c0 = cost(rectOf(n), n.dataset.k); if (c0 < bc - 0.5) { bc = c0; best = o2; } if (c0 < 1) break; }
          [n.style.left, n.style.top, n.dataset.a] = best;
        }
        placed.push(rectOf(n));
      });
    }

    function intro() {
      played = true; const my = ++run, g = gen, live = () => alive && my === run && g === gen;
      // a replay first ends what the last intro started (the motif's own included), so nothing runs twice
      el.getAnimations({ subtree: true }).forEach((a) => { if (!(typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) && a.effect && a.effect.getComputedTiming().endTime !== Infinity) a.cancel(); });
      const anim = (n, kf, o2) => n.animate(kf, o2);
      if (reduced()) { walks.forEach((w) => (w.p.style.strokeDashoffset = 0)); intros.forEach((fn) => fn({ reduced: true, live })); return; }
      const dur = MO.walkMs || 1500;
      walks.forEach((w) => { w.p.style.strokeDashoffset = 0; anim(w.p, [{ strokeDashoffset: w.L }, { strokeDashoffset: 0 }], { duration: dur, easing: EASE }); });
      if (!MO.ownIntro) {
        const delay = (i) => (MO.stagger === "order" ? 160 + i * Math.min(300, 2200 / M.n) : 120 + M.S[i].f0 * dur * 0.9);
        [...svg.querySelectorAll(".sqm-n:not(.sqm-try)")].forEach((gn) => { const i = +gn.dataset.k;
          anim(gn, MO.enter || [{ opacity: 0, transform: "translateY(5px) scale(.94)" }, { opacity: 1, transform: "none" }], { duration: MO.enterMs || 520, delay: delay(i), easing: SPRING, fill: "backwards" }); });
        labs.querySelectorAll(".sqm-l:not(.sqm-tl)").forEach((n) => { const k = n.dataset.k; anim(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: (k != null ? delay(+k) : dur) + 140, easing: EASE, fill: "backwards" }); });
      }
      intros.forEach((fn) => fn({ reduced: false, live, dur }));
    }

    // reading: hover previews, click locks, empty click or Esc returns
    const mark = (k, cls, on) => el.querySelectorAll(`[data-k="${k}"]`).forEach((n) => n.classList.toggle(cls, on));
    const tryOf = (k) => { const m = /^(\d+)\.(\d+)$/.exec(String(k)); return m ? (M.S[+m[1]].tries || [])[+m[2]] : null; };
    function cardHTML(k) {
      const t = tryOf(k);
      if (t) {
        const s = M.S[t.i];
        return `<div class="sqm-ch"><b>${esc(T("Tried: ", "试过："))}${esc(L(t.title))}</b><span class="sqm-chip" data-st="tried">${esc(T("Dropped", "已放弃"))}</span></div>
          <div class="sqm-cd">${esc(T(`During stage ${t.i + 1}, ${L(s.title)}`, `第 ${t.i + 1} 阶段「${L(s.title)}」中`))} · ${esc(range(t.s, t.e - DAY))} · ${esc(span(t.days))}</div>
          ${t.why ? `<p class="sqm-why sqm-why-x"><b>${esc(T("Why it was dropped: ", "放弃原因："))}</b>${esc(L(t.why))}</p>` : ""}`;
      }
      const i = +k, s = M.S[i]; if (!s) return "";
      const tries = s.tries && s.tries.length ? `<p class="sqm-ctr">${esc(T("Tried and dropped: ", "试过又放弃："))}${s.tries.map((x) => esc(L(x.title))).join(T(" · ", "、"))}</p>` : "";
      return `<div class="sqm-ch"><b>${esc(L(s.title))}</b><span class="sqm-chip" data-st="${s.st}">${esc(s.st === "current" ? `${stWord("current")} · ${Math.round(M.p * 100)}%` : stWord(s.st))}</span></div>
          <div class="sqm-cd">${esc(T(`Stage ${i + 1} of ${M.n}`, `第 ${i + 1} / ${M.n} 阶段`))} · ${esc(range(s.s, s.e - DAY))} · ${esc(span(s.days))}</div>
          ${s.note ? `<p>${esc(L(s.note))}</p>` : ""}${s.reason ? `<p class="sqm-why"><b>${esc(T("Why it is blocked: ", "受阻原因："))}</b>${esc(L(s.reason))}</p>` : ""}${tries}${s.milestone ? `<p class="sqm-cms">${esc(T("Milestone: ", "里程碑："))}${esc(L(s.milestone))}</p>` : ""}`;
    }
    // with the charts kit loaded the card is the page's one card (Charts.tip beside the stage, Charts.tip.pin when
    // kept); without it, the card below inside the block
    const chartTip = () => (root.Charts && root.Charts.tip && root.Charts.tip.pin ? root.Charts.tip : null);
    let pinned = null;
    const markAt = (nd) => { const v = view.getBoundingClientRect(), b = { left: v.left + nd.x - nd.r, right: v.left + nd.x + nd.r, top: v.top + nd.y - nd.r, bottom: v.top + nd.y + nd.r, width: 2 * nd.r, height: 2 * nd.r };
      return { getBoundingClientRect: () => b, closest: (q) => view.closest(q) }; };
    const closePin = () => { if (pinned) { const p = pinned; pinned = null; p.close(); } };
    const hideCard = () => { card.hidden = true; const ct = chartTip(); if (ct && !pinned) ct.hide(); };
    function showCard(k, pin) {
      const nd = nodes[k]; if (!nd) return;
      const html = cardHTML(k); if (!html) return;
      const ct = chartTip();
      if (ct) {
        const body = `<div class="sqm-cbody">${html}</div>`, at = markAt(nd);
        if (!pin) { ct.at(body, at.getBoundingClientRect()); return; }
        closePin(); const me = ct.pin(body, at, { owner: el, onClose: () => { if (pinned === me) { pinned = null; unlock(); } } }); pinned = me;
        return;
      }
      card.innerHTML = html;
      card.hidden = false; card.classList.toggle("pinned", !!pin);
      const cw = card.offsetWidth, chh = card.offsetHeight, below = nd.y < H * 0.45;
      let x = clamp(nd.x - cw / 2, 4, W - cw - 4), y = below ? nd.y + nd.r + 14 : nd.y - nd.r - 14 - chh;
      if (y < 2) y = Math.min(H - chh - 2, nd.y + nd.r + 14);
      if (y + chh > H + 40) y = Math.max(2, nd.y - nd.r - 14 - chh);
      // a short view (the rail) has room neither below nor above: the card sits beside the mark
      if (nd.y + nd.r + 14 + chh > H + 6 && nd.y - nd.r - 14 - chh < -6) {
        const gap = nd.r + 14; x = nd.x + gap + cw <= W - 4 ? nd.x + gap : Math.max(4, nd.x - gap - cw);
        y = H >= chh ? clamp(nd.y - chh / 2, 0, H - chh) : 0;
      }
      card.style.transform = `translate(${f1(x)}px,${f1(y)}px)`;
    }
    function preview(k) { if (hover === k) return; if (hover != null) mark(hover, "on", false); hover = k; if (k != null) { mark(k, "on", true); if (locked == null) showCard(k); } else if (locked == null) hideCard(); }
    function lock(k, keep) { if (!keep && locked != null) mark(locked, "lk", false); locked = k; el.classList.toggle("sqm-locked", k != null); if (k != null) { mark(k, "lk", true); showCard(k, true); } else { closePin(); hideCard(); } }
    function unlock() { if (locked != null) mark(locked, "lk", false); locked = null; el.classList.remove("sqm-locked"); closePin(); hideCard(); if (hover != null) showCard(hover); }
    const kOf = (t) => { const n = t.closest && t.closest("[data-k]"); return n && view.contains(n) ? n.dataset.k : null; };
    view.addEventListener("pointermove", (e) => { if (e.target.closest(".sqm-card")) return; preview(kOf(e.target)); });
    view.addEventListener("pointerleave", () => preview(null));
    view.addEventListener("click", (e) => { if (e.target.closest(".sqm-card")) return; const k = kOf(e.target); if (k != null) { if (k === locked) unlock(); else lock(k); } else unlock(); });
    const onKey = (e) => {
      if (e.key === "Escape" && locked != null) { unlock(); return; }
      if (document.activeElement !== view) return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const from = locked == null ? M.cur : parseInt(locked, 10); lock(String(clamp(from + (e.key === "ArrowRight" ? 1 : -1), 0, M.n - 1))); }
    };
    document.addEventListener("keydown", onKey);
    el.querySelector(".sqm-rp").onclick = () => intro();
    // drag across the picture: the stage nearest the pointer is kept and its card follows (scrubbing along the journey)
    const G2 = root.Gesture;
    if (G2 && o.scrub !== false) {
      view.classList.add("sqm-scrub");
      const nearest = (e) => { const v = view.getBoundingClientRect(), x = e.clientX - v.left, y = e.clientY - v.top; let b = null, bd = Infinity;
        for (const k in nodes) { if (k.includes(".")) continue; const d = (nodes[k].x - x) ** 2 + (nodes[k].y - y) ** 2; if (d < bd) { bd = d; b = k; } } return b; };
      G2.drag(view, { start: (e) => (e.target.closest(".sqm-card") ? null : { k: null }),
        move: (s, dx, dy, e) => { const k = nearest(e); if (k != null && k !== s.k) { s.k = k; if (k !== locked) lock(k); } } });
    }

    let raf = 0, lastW = 0, lastH = 0;
    const ro = new ResizeObserver(() => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const w = Math.round(view.clientWidth), h = Math.round(view.clientHeight); if (w === lastW && h === lastH) return; lastW = w; lastH = h; draw(); }); });
    ro.observe(view);
    // a block already on screen is reported before its first draw (no size yet): it plays once that draw is done
    const io = new IntersectionObserver((es) => { const vis = es.some((x) => x.isIntersecting); seen = vis; if (vis && !played && M) { intro(); io.disconnect(); } }, { threshold: 0.35 });
    io.observe(view);
    const mo = new MutationObserver(() => { if (M) draw(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    draw();
    return { el, intro, relayout: draw, get model() { return M; },
      destroy() { if (!alive) return; alive = false; closePin(); hideCard(); ro.disconnect(); io.disconnect(); mo.disconnect(); document.removeEventListener("keydown", onKey); el.remove(); } };
  }

  root.SequenceMotifs = { mount, demo, model, list: LIST, motifs: MOTIFS };
})(typeof window !== "undefined" ? window : globalThis);
