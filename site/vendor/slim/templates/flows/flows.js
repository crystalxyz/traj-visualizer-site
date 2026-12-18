/* Flows: processes and logic as diagrams (templates/flows/). One engine for node-and-edge processes — layered
   layout, smart routing, zoom / pan, drag, fold, hover / lock / pin, replay, live status, narrow switch — and five
   views on it: "dag" (build and experiment steps), "stages" (a pipeline with counts and drop-offs), "states" (a state
   machine with transition counts), "lanes" (swimlanes: who does what, in order) and "decision" (questions → branches
   → outcomes with counts). Sequence diagrams of calls over time are flows-seq.js (Flows.sequence).
   Plain JS, no dependencies; needs references/tokens.css and flows.css. Cards are the charts' own (Charts.tip) when
   templates/charts/charts-core.js is on the page. */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const Flows = {};
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") || document.documentElement.classList.contains("swap");
  const isZh = () => /^zh/i.test(document.documentElement.lang || "");
  const RS = window.RelSeq || null;   // templates/relseq: the Text switch shared by every relationship / sequence view
  const tx = (en, zh) => (isZh() ? zh : en);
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
  const L = SlimText.for("Flows");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const sv = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); if (attrs) for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const f1 = (v) => Math.round(v * 10) / 10;
  const num = (n) => (n == null || Number.isNaN(+n) ? "–" : Math.round(+n).toLocaleString("en-US"));
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "–");
  const hasCJK = (s) => /[\u3000-\u9fff\uff00-\uffef]/.test(s);
  let ctx2d = null;
  const textW = (s, font) => { ctx2d = ctx2d || document.createElement("canvas").getContext("2d"); ctx2d.font = font || "600 11px system-ui, -apple-system, 'PingFang SC', sans-serif"; return ctx2d.measureText(s).width; };
  Flows.t = tx; Flows.L = L; Flows.esc = esc;

  // the house glide, cubic-bezier(.22,.8,.24,1), for motion driven from script (edges follow positions every frame)
  function bezier(p1x, p1y, p2x, p2y) {
    const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx, cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
    const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, D = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => { let t = x; for (let i = 0; i < 7; i++) { const e = X(t) - x, d = D(t); if (Math.abs(e) < 1e-4 || Math.abs(d) < 1e-6) break; t -= e / d; } return Y(clamp(t, 0, 1)); };
  }
  const EASE = bezier(0.22, 0.8, 0.24, 1);
  Flows.ease = EASE;

  /* ---------------------------------------------------------------- statuses and colours */
  // statuses are verdicts on a step, so they take the verdict family; categories take the verdict-free series palette
  const STATUS = {
    failed: { en: "Failed", zh: "失败", sev: 5 },
    blocked: { en: "Blocked", zh: "受阻", sev: 4 },
    running: { en: "Running", zh: "运行中", sev: 3 },
    pending: { en: "Waiting", zh: "等待", sev: 2 },
    passed: { en: "Passed", zh: "通过", sev: 1 },
    skipped: { en: "Skipped", zh: "跳过", sev: 0 },
  };
  Flows.STATUS = STATUS;
  // categories and lanes take the colour plan's hues (templates/encode/, Encode.hues): the reader's designer order, and
  // with four or fewer values no two near hues (Fresh order D skips its second violet). n is the length of the field's
  // value list (data.cats, the lanes), not what one view shows, so views passing the same list give a value the same
  // colour. One value carries no meaning: it takes the accent.
  const pal = (n) => { const E = root.Encode, hs = E && E.hues ? E.hues(clamp(n, 1, 10)) : null;
    return hs && hs.length ? hs : Array.from({ length: 10 }, (_, k) => ({ color: `var(--series-${k + 1})`, ink: `var(--series-${k + 1}-ink)` })); };
  const ser = (i, n = 10) => { if (n <= 1) return "var(--accent-fill)"; const p = pal(n); return p[i % p.length].color; };
  const serInk = (i, n = 10) => { if (n <= 1) return "var(--accent)"; const p = pal(n); return `${p[i % p.length].ink.slice(0, -1)}, var(--ink))`; };
  // the hue's on-fill ink (--series-N-on) for text on a near-solid card; hues without one fall back to flows.css's mix
  const serOn = (i, n = 10) => { const m = n > 1 && /^var\((--[\w-]+)-ink\)$/.exec(pal(n)[i % pal(n).length].ink); return m ? `var(${m[1]}-on, color-mix(in oklab, var(--c) 42%, #000))` : ""; };
  const VERDICT_ON = { accept: "var(--ok-on)", revise: "var(--warn-on)", reject: "var(--bad-on)" };
  Flows.ser = ser; Flows.serInk = serInk;
  // warm and yellow-green hues (reds, pinks, oranges, yellows, limes) need a near-solid fill in dark (§4); read the
  // colour the token resolves to, once per colour
  const warmCache = new Map();
  Flows.isWarm = (col, ctx) => {
    if (warmCache.has(col)) return warmCache.get(col);
    const p = document.createElement("i"); p.style.cssText = `position:absolute;width:0;height:0;visibility:hidden;color:${col}`; (ctx || document.body).appendChild(p);
    const m = getComputedStyle(p).color.match(/[\d.]+/g); p.remove(); if (!m) return false;
    const [r, g, b] = m.slice(0, 3).map((v) => +v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let hh = 0; if (d) hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh = (hh * 60 + 360) % 360;
    const warm = d > 0.08 && (hh < 150 || hh > 300); warmCache.set(col, warm); return warm;
  };

  /* ---------------------------------------------------------------- model */
  function model(data) {
    const nodes = (data.nodes || []).map((n, i) => Object.assign({}, n, { id: String(n.id ?? "n" + i), i }));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const edges = (data.edges || []).filter((e) => byId.has(String(e.source)) && byId.has(String(e.target)))
      .map((e, i) => Object.assign({}, e, { source: String(e.source), target: String(e.target), i, id: String(e.id || "e" + i) }));
    const groups = new Map((data.groups || []).map((g) => [String(g.id), Object.assign({}, g, { id: String(g.id) })]));
    const catIdx = new Map(); (data.cats || []).forEach((c, i) => catIdx.set(c.id, i));
    // nodes whose category is their lane: the lanes' order is the value order, so a lane and its steps share a colour
    (data.lanes || []).forEach((l) => { const id = typeof l === "object" ? l.id : l; if (!catIdx.has(id) && nodes.some((n) => n.cat === id)) catIdx.set(id, catIdx.size); });
    nodes.forEach((n) => { if (n.cat != null && !catIdx.has(n.cat)) catIdx.set(n.cat, catIdx.size); });
    groups.forEach((g) => { if (g.cat != null && !catIdx.has(g.cat)) catIdx.set(g.cat, catIdx.size); });
    const lanes = data.lanes ? data.lanes.map((l) => (typeof l === "object" ? l : { id: l, label: l })) : null;
    if (lanes) nodes.forEach((n) => { if (n.lane != null && !lanes.some((l) => l.id === n.lane)) lanes.push({ id: n.lane, label: n.lane }); });
    return { data, nodes, byId, edges, groups, catIdx, lanes, kinds: data.kinds || null };
  }

  // the visible graph: folded groups become one node, wide fan-outs fold their quiet leaves into "+ n more"
  const FAN = 12;
  // a graph of SMALL_N cards or fewer never opens under SMALL_K zoom (o.smallK) when it can avoid it: it wraps into
  // rows, turns or asks for height instead
  const SMALL_N = 20, SMALL_K = 0.85;
  // the row of a wrapped layout a rank sits in (0 when the layout is not wrapped)
  const wrapRow = (lay, q) => { const c = lay.wrapCuts || []; let i = 0; while (i < c.length && q.rank >= c[i]) i++; return i; };
  function visible(M, S) {
    const rep = new Map(), vn = [], gnodes = new Map();
    M.nodes.forEach((n) => {
      const g = n.group != null && S.folded.has(String(n.group)) ? String(n.group) : null;
      if (!g) { vn.push(n); rep.set(n.id, n.id); return; }
      let G = gnodes.get(g);
      if (!G) { const gd = M.groups.get(g) || { id: g, label: g };
        G = { id: "g:" + g, label: gd.label ?? g, sub: gd.sub, kind: "group", groupId: g, members: [], cat: gd.cat ?? n.cat, lane: n.lane, i: n.i, t: n.t };
        gnodes.set(g, G); vn.push(G); }
      G.members.push(n); rep.set(n.id, G.id); if (n.t != null && (G.t == null || n.t < G.t)) G.t = n.t;
    });
    gnodes.forEach((G) => {
      let worst = null; G.members.forEach((m) => { if (m.status && (!worst || STATUS[m.status].sev > STATUS[worst].sev)) worst = m.status; });
      const done = G.members.filter((m) => m.status === "passed" || m.status === "skipped").length;
      // a group that is partly done and partly waiting reads as running only if one of its steps runs
      G.status = worst; G.done = done; G.dur = G.members.reduce((s, m) => s + (m.dur || 0), 0) || null;
      const lanes = {}; G.members.forEach((m) => (lanes[m.lane] = (lanes[m.lane] || 0) + 1)); G.lane = Object.keys(lanes).sort((a, b) => lanes[b] - lanes[a])[0] ?? G.lane;
    });
    const em = new Map();
    M.edges.forEach((e) => {
      const s = rep.get(e.source), t = rep.get(e.target); if (!s || !t) return;
      if (s === t && s.startsWith("g:")) return;
      const k = s + ">" + t; let E = em.get(k);
      if (!E) { E = Object.assign({}, e, { source: s, target: t, id: k, members: [e] }); em.set(k, E); }
      else { E.members.push(e); if (e.value != null) E.value = (E.value || 0) + e.value; if (!e.tentative) E.tentative = false; }
    });
    let edges = [...em.values()];
    // fan-out: a node with many leaf children keeps the ones that matter and folds the rest
    const outs = new Map(), indeg = new Map(), outdeg = new Map();
    edges.forEach((e) => { (outs.get(e.source) || outs.set(e.source, []).get(e.source)).push(e); indeg.set(e.target, (indeg.get(e.target) || 0) + 1); outdeg.set(e.source, (outdeg.get(e.source) || 0) + 1); });
    const byV = new Map(vn.map((n) => [n.id, n]));
    // siblings with one parent and the same children (leaves, or a map step that joins again) fold together
    const outT = new Map(); edges.forEach((e) => (outT.get(e.source) || outT.set(e.source, []).get(e.source)).push(e.target));
    outs.forEach((list, src) => {
      if (S.moreOpen.has(src)) return;
      const sig = new Map();
      // siblings fold together only within one sub-flow
      list.forEach((e) => { if (e.target === src || (indeg.get(e.target) || 0) !== 1) return; const k = (byV.get(e.target).group ?? "") + "§" + (outT.get(e.target) || []).slice().sort().join("|"); (sig.get(k) || sig.set(k, []).get(k)).push(e); });
      const fan = S.fan || FAN;
      sig.forEach((same, gk) => {
        const k = gk.slice(gk.indexOf("§") + 1);
        if (same.length <= fan) return;
        const imp = (e) => { const n = byV.get(e.target); return (n.status ? STATUS[n.status].sev * 10 : 0) + (n.weight || 0) * 5 + (e.value || 0) / 1e6; };
        const fold = same.slice().sort((a, b) => imp(b) - imp(a)).slice(fan - 1), ids = new Set(fold.map((e) => e.target));
        const mid = "more:" + src + ":" + gk;
        const more = { id: mid, kind: "more", src, label: { en: `+ ${fold.length} more`, zh: `另外 ${fold.length} 个` }, members: fold.map((e) => byV.get(e.target)), i: byV.get(src).i + 0.5, cat: byV.get(fold[0].target).cat, lane: byV.get(fold[0].target).lane, group: byV.get(fold[0].target).group };
        for (let i = vn.length - 1; i >= 0; i--) if (ids.has(vn[i].id)) vn.splice(i, 1);
        vn.push(more);
        const outsOf = edges.filter((e) => ids.has(e.source));
        edges = edges.filter((e) => !ids.has(e.target) && !ids.has(e.source));
        edges.push({ id: src + ">" + mid, source: src, target: mid, value: fold.reduce((s, e) => s + (e.value || 0), 0) || null, members: fold });
        (k ? k.split("|") : []).forEach((t) => edges.push({ id: mid + ">" + t, source: mid, target: t, value: outsOf.filter((e) => e.target === t).reduce((s, e) => s + (e.value || 0), 0) || null, members: outsOf.filter((e) => e.target === t) }));
        ids.forEach((id) => rep.set(id, mid));
      });
    });
    return { nodes: vn, edges, rep };
  }

  // open questions → which groups to fold first: plain, finished ones (fold by importance, not by position)
  function autoFold(M, S, limit) {
    if (!M.groups.size) return;
    const size = new Map(), imp = new Map();
    M.nodes.forEach((n) => { if (n.group == null) return; const g = String(n.group); size.set(g, (size.get(g) || 0) + 1);
      const s = n.status ? STATUS[n.status].sev : 0; imp.set(g, Math.max(imp.get(g) || 0, s >= 3 ? s : 0, n.weight || 0)); });
    let vis = M.nodes.length;
    M.groups.forEach((g) => { if (g.folded) { S.folded.add(g.id); vis -= (size.get(g.id) || 1) - 1; } });
    const order = [...size.keys()].filter((g) => !S.folded.has(g)).sort((a, b) => (imp.get(a) || 0) - (imp.get(b) || 0) || size.get(b) - size.get(a));
    // quiet groups fold first; a group with something running, failed or blocked folds only when the view is far over
    for (const g of order) { if (vis <= limit || (imp.get(g) && vis <= limit * 1.6)) break; S.folded.add(g); vis -= size.get(g) - 1; }
  }

  /* ---------------------------------------------------------------- layered layout (abstract axes) */
  // r runs along the flow (x when left → right), c across it. Ranks by longest path after breaking cycles, long edges
  // get placeholder slots so they keep a clear channel, order by barycentre sweeps, positions by a weighted 1-D
  // placement (pool-adjacent-violators) that pulls nodes toward their neighbours and straightens long edges.
  function place(items, gapFn) {
    const n = items.length; if (!n) return; const off = new Array(n); off[0] = 0;
    for (let i = 1; i < n; i++) off[i] = off[i - 1] + (items[i - 1].size + items[i].size) / 2 + gapFn(items[i - 1], items[i]);
    const B = [];
    for (let i = 0; i < n; i++) { B.push({ v: items[i].want - off[i], w: items[i].wt, s: i, e: i });
      while (B.length > 1 && B[B.length - 2].v > B[B.length - 1].v) { const b2 = B.pop(), b1 = B.pop(), w = b1.w + b2.w; B.push({ v: (b1.v * b1.w + b2.v * b2.w) / w, w, s: b1.s, e: b2.e }); } }
    B.forEach((b) => { for (let i = b.s; i <= b.e; i++) items[i].c = b.v + off[i]; });
  }

  function layoutGraph(V, o) {
    const lr = o.orient !== "tb", lenR = (n) => (lr ? n.w : n.h), lenC = (n) => (lr ? n.h : n.w);
    const ids = V.nodes.map((n) => n.id), N = new Map(V.nodes.map((n) => [n.id, n]));
    const out = new Map(ids.map((i) => [i, []])), inn = new Map(ids.map((i) => [i, []]));
    V.edges.forEach((e) => { if (e.source === e.target) return; out.get(e.source).push(e); inn.get(e.target).push(e); });
    // components (lanes keep one frame so every lane lines up)
    let comps;
    if (o.lanes) comps = [ids];
    else { const par = new Map(ids.map((i) => [i, i])), find = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
      V.edges.forEach((e) => { const a = find(e.source), b = find(e.target); if (a !== b) par.set(a, b); });
      const m = new Map(); ids.forEach((i) => { const r = find(i); (m.get(r) || m.set(r, []).get(r)).push(i); });
      comps = [...m.values()].sort((a, b) => b.length - a.length || N.get(a[0]).i - N.get(b[0]).i); }
    const R = { lr, nodes: new Map(), back: new Set(), chains: new Map(), comps: [], lanes: null, w: 0, h: 0 };
    const laneIdx = o.lanes ? new Map(o.lanes.map((l, i) => [l.id, i])) : null, lane = (n) => (laneIdx ? laneIdx.get(n.lane) ?? 0 : 0);
    const groupOf = (n) => (n.group != null && n.kind !== "group" ? String(n.group) : null);
    let cOff = 0;
    const compLayouts = [];
    for (const comp of comps) {
      const set = new Set(comp);
      // 1. break cycles: a DFS from the sources, in input order; an edge to a node still on the stack goes back
      const st = new Map();
      const roots = comp.filter((i) => !inn.get(i).some((e) => set.has(e.source))).concat(comp);
      for (const s0 of roots) { if (st.has(s0)) continue; const stack = [[s0, 0]]; st.set(s0, 1);
        while (stack.length) { const top = stack[stack.length - 1], list = out.get(top[0]);
          if (top[1] >= list.length) { st.set(top[0], 2); stack.pop(); continue; }
          const e = list[top[1]++]; if (!set.has(e.target)) continue;
          if (e.back) { R.back.add(e.id); continue; }
          const s = st.get(e.target); if (s === 1) R.back.add(e.id); else if (!s) { st.set(e.target, 1); stack.push([e.target, 0]); } } }
      // 2. ranks: longest path (or the order the data gives)
      const rank = new Map(), fw = (e) => !R.back.has(e.id) && e.source !== e.target && set.has(e.source) && set.has(e.target);
      const given = o.rankOf && comp.every((i) => o.rankOf(N.get(i)) != null);
      if (given) { const vals = [...new Set(comp.map((i) => +o.rankOf(N.get(i))))].sort((a, b) => a - b), at = new Map(vals.map((v, k) => [v, k])); comp.forEach((i) => rank.set(i, at.get(+o.rankOf(N.get(i))))); }
      else {
        const deg = new Map(comp.map((i) => [i, inn.get(i).filter(fw).length])), q = comp.filter((i) => !deg.get(i));
        comp.forEach((i) => rank.set(i, 0));
        for (let qi = 0; qi < q.length; qi++) { const i = q[qi]; out.get(i).filter(fw).forEach((e) => { rank.set(e.target, Math.max(rank.get(e.target), rank.get(i) + 1)); deg.set(e.target, deg.get(e.target) - 1); if (!deg.get(e.target)) q.push(e.target); }); }
        // sources sit just before their first target instead of all at the start
        comp.forEach((i) => { const ins = inn.get(i).filter(fw), outs = out.get(i).filter(fw); if (!ins.length && outs.length) rank.set(i, Math.max(0, Math.min(...outs.map((e) => rank.get(e.target))) - 1)); });
      }
      const nR = Math.max(0, ...comp.map((i) => rank.get(i))) + 1;
      // 3. layers with placeholder slots for long edges
      const layers = Array.from({ length: nR }, () => []);
      const item = new Map();
      comp.forEach((i) => { const n = N.get(i), it = { id: i, n, size: lenC(n) + (n.foot || 0), len: lenR(n), wt: 1, up: [], dn: [], lane: lane(n), grp: groupOf(n) }; item.set(i, it); layers[rank.get(i)].push(it); });
      V.edges.forEach((e) => {
        if (!fw(e)) return; const a = rank.get(e.source), b = rank.get(e.target); if (b <= a) return;
        let prev = item.get(e.source); const ch = [];
        if (!o.lanes) for (let k = a + 1; k < b; k++) { const d = { id: e.id + "#" + k, dummy: true, edge: e, size: o.slotOf ? o.slotOf(e) : o.slot || 6, len: 0, wt: 0.6, up: [], dn: [], lane: 0, grp: null }; layers[k].push(d); ch.push(d); prev.dn.push(d); d.up.push(prev); prev = d; }
        const t = item.get(e.target); prev.dn.push(t); t.up.push(prev);
        if (ch.length) R.chains.set(e.id, ch);
      });
      // 4. order: barycentre sweeps; groups stay together; lanes are the first key
      layers.forEach((Ly) => { Ly.sort((p, q) => (p.dummy ? N.get(p.edge.source).i : p.n.i) - (q.dummy ? N.get(q.edge.source).i : q.n.i)); Ly.forEach((it, k) => (it.ord = k)); });
      for (let it = 0; it < 10; it++) {
        const down = it % 2 === 0, ks = down ? [...Array(nR).keys()].slice(1) : [...Array(nR).keys()].reverse().slice(1);
        for (const k of ks) { const Ly = layers[k];
          Ly.forEach((x) => { const nb = down ? x.up : x.dn; x.bary = nb.length ? nb.reduce((s, y) => s + y.ord, 0) / nb.length : x.ord; });
          const gm = new Map(); Ly.forEach((x) => { if (!x.grp) return; const g = gm.get(x.grp) || { s: 0, n: 0 }; g.s += x.bary; g.n++; gm.set(x.grp, g); });
          Ly.forEach((x) => (x.key = (x.lane * 1e5) + (x.grp ? gm.get(x.grp).s / gm.get(x.grp).n + x.bary * 1e-3 : x.bary)));
          Ly.sort((p, q) => p.key - q.key || p.ord - q.ord); Ly.forEach((x, i) => (x.ord = i)); }
      }
      // 5. positions across the flow
            // sub-flow areas need room for their padding and title between neighbours
      const gapC = o.gapC, gap = (p, q) => (p.dummy && q.dummy ? 8 : p.dummy || q.dummy ? (p.grp || q.grp ? 30 : 16) : p.grp === q.grp ? gapC : p.grp && q.grp ? gapC + 36 : p.grp || q.grp ? gapC + 26 : gapC);
      let lanesOut = null;
      if (o.lanes) {
        const nl = o.lanes.length, H = new Array(nl).fill(0);
        layers.forEach((Ly) => { for (let l = 0; l < nl; l++) { const xs = Ly.filter((x) => x.lane === l); const s = xs.reduce((a, x) => a + x.size, 0) + Math.max(0, xs.length - 1) * gapC; H[l] = Math.max(H[l], s); } });
        let top = 0; lanesOut = o.lanes.map((l, i) => { const hh = Math.max(o.laneMin || 58, H[i] + 2 * (o.lanePad || 13)); const r = { id: l.id, label: l.label, i, c0: top, c1: top + hh }; top += hh; return r; });
        layers.forEach((Ly) => { for (let l = 0; l < nl; l++) { const xs = Ly.filter((x) => x.lane === l); const s = xs.reduce((a, x) => a + x.size, 0) + Math.max(0, xs.length - 1) * gapC;
          let c = (lanesOut[l].c0 + lanesOut[l].c1) / 2 - s / 2; xs.forEach((x) => { x.c = c + x.size / 2; c += x.size + gapC; }); } });
      } else {
        layers.forEach((Ly) => { let c = 0; Ly.forEach((x, i) => { if (i) c += gap(Ly[i - 1], x); x.c = c + x.size / 2; c += x.size; }); const mid = c / 2; Ly.forEach((x) => (x.c -= mid)); });
        for (let it = 0; it < 14; it++) {
          const down = it % 2 === 0, both = it >= 4, ks = down ? [...Array(nR).keys()] : [...Array(nR).keys()].reverse();
          for (const k of ks) { const Ly = layers[k];
            Ly.forEach((x) => { const nb = both ? x.up.concat(x.dn) : down ? x.up : x.dn; let s = 0, w = 0;
              nb.forEach((y) => { const ww = x.dummy && y.dummy ? 4 : x.dummy || y.dummy ? 2 : 1; s += y.c * ww; w += ww; });
              x.want = w ? s / w : x.c; });
            place(Ly, gap); }
        }
        // averaging leaves a slope along long chains; a last top-down pass puts a card that is its parent's only child
        // straight in line with it, and others at the median of their parents
        for (let k = 1; k < nR; k++) { const Ly = layers[k];
          Ly.forEach((x) => { if (x.up.length === 1 && x.up[0].dn.length === 1) x.want = x.up[0].c;
            else if (x.up.length) { const cs = x.up.map((y) => y.c).sort((a, b) => a - b), m = cs.length >> 1; x.want = cs.length % 2 ? cs[m] : (cs[m - 1] + cs[m]) / 2; } else x.want = x.c; });
          place(Ly, gap); }
      }
      // 6. along the flow: each rank as long as its longest node, gaps that give labels and curves room
      const lens = layers.map((Ly) => Math.max(0, ...Ly.map((x) => x.len)));
      // where a sub-flow's frame starts or ends (drawHulls: 12 px padding, and a 24 px title above a top-to-bottom
      // frame) the gap holds the frame and still keeps a free gutter of 30 px, where edges between ranks gather
      const members = new Map(); layers.forEach((Ly) => Ly.forEach((x) => { if (x.grp != null) members.set(x.grp, (members.get(x.grp) || 0) + 1); }));
      const framed = (k) => new Set(layers[k].filter((x) => x.grp != null && members.get(x.grp) > 1).map((x) => x.grp));
      const gaps = []; for (let k = 0; k < nR - 1; k++) {
        let need = o.gapR; V.edges.forEach((e) => { if (e._lw && set.has(e.source) && rank.get(e.source) === k && rank.get(e.target) === k + 1) need = Math.max(need, e._lw + 44); });
        const g0 = framed(k), g1 = framed(k + 1), ends = [...g0].some((g) => !g1.has(g)), starts = [...g1].some((g) => !g0.has(g));
        if (ends || starts) need = Math.max(need, (ends ? 12 : 0) + (starts ? (lr ? 12 : 36) : 0) + 30);
        gaps.push(need); }
      const natural = lens.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
      if (o.availR && nR > 1 && natural < o.availR) { const extra = Math.min((o.availR - natural) / (nR - 1), o.spreadMax ?? 90); for (let k = 0; k < gaps.length; k++) gaps[k] += extra; }
      const Rk = []; let r = 0; for (let k = 0; k < nR; k++) { Rk.push(r); r += lens[k] + (gaps[k] || 0); }
      // swimlanes: a hand-off to the next lane may start before the previous card ends (a staircase), so a long
      // chain of hand-offs stays readable in a wide block; same-lane steps and far hand-offs advance a full gap
      if (o.lanes && o.stagger !== false) {
        const placed = [], gs = o.gapR;
        layers.forEach((Ly) => Ly.forEach((x) => {
          let r0 = 0;
          x.up.forEach((p) => { if (p.r0 == null) return;
            // a hand-off across several lanes staggers too when no card in the lanes between sits where it crosses
            const cand = p.r0 + p.len * 0.5 + 8, lo = Math.min(p.lane, x.lane), hi = Math.max(p.lane, x.lane);
            const clear = p.lane !== x.lane && !placed.some((q) => q.lane > lo && q.lane < hi && q.r0 < cand + 44 && q.r0 + q.len > cand - 8);
            r0 = Math.max(r0, clear ? cand : p.r0 + p.len + gs); });
          placed.forEach((q) => { if (q.lane === x.lane && q.c - q.size / 2 < x.c + x.size / 2 && q.c + q.size / 2 > x.c - x.size / 2) r0 = Math.max(r0, q.r0 + q.len + 18); });
          x.r0 = r0; placed.push(x);
        }));
        r = Math.max(...placed.map((x) => x.r0 + x.len));
        if (o.availR && r < o.availR) { const k = Math.min(1.6, o.availR / r); placed.forEach((x) => (x.r0 *= k)); r = Math.max(...placed.map((x) => x.r0 + x.len)); }
        r += gs;
      }
      const all = layers.flat(), cmin = lanesOut ? 0 : Math.min(...all.map((x) => x.c - x.size / 2)), cmax = lanesOut ? lanesOut[lanesOut.length - 1].c1 : Math.max(...all.map((x) => x.c + x.size / 2));
      compLayouts.push({ comp, layers, lens, Rk, rank, cmin, cmax, rlen: r - (gaps[nR - 1] || 0), lanesOut, item });
    }
    // stack the parts across the flow; every part starts at r = 0
    compLayouts.forEach((C, ci) => {
      const dc = cOff - C.cmin;
      C.layers.forEach((Ly, k) => Ly.forEach((x) => {
        const c = x.c + dc;
        if (x.dummy) { x.cc = c; x.rank = k; return; }
        R.nodes.set(x.id, { rc: x.r0 != null ? x.r0 + x.len / 2 : C.Rk[k] + C.lens[k] / 2, cc: c - (x.n.foot || 0) / 2, lenR: x.len, lenC: x.size - (x.n.foot || 0), rank: k, ord: x.ord, comp: ci });
      }));
      C.dc = dc;
      if (C.lanesOut) R.lanes = C.lanesOut.map((l) => Object.assign({}, l, { c0: l.c0 + dc, c1: l.c1 + dc }));
      R.comps.push({ c0: cOff, c1: cOff + C.cmax - C.cmin, r1: C.rlen, n: C.comp.length, Rk: C.Rk, lens: C.lens });
      cOff += C.cmax - C.cmin + (o.compGap || 48);
      R.w = Math.max(R.w, C.rlen);
    });
    R.h = Math.max(0, cOff - (o.compGap || 48));
    // chains → waypoints in absolute coordinates
    R.chains.forEach((ch, id) => { const C = compLayouts.find((c) => c.comp.includes(ch[0].edge.source)); R.chains.set(id, ch.map((d) => ({ r0: C.Rk[d.rank], r1: C.Rk[d.rank] + C.lens[d.rank], c: d.cc }))); });
    return R;
  }
  Flows.layoutGraph = layoutGraph;

  /* ---------------------------------------------------------------- routing */
  // Direct smooth curves first; a long edge whose direct curve would cross a card follows its reserved channel and
  // bends only where it must. Ports on the facing sides, ordered by where each edge goes so edges leaving one side
  // never cross; arrivals keep a head width apart (Arrow.spread) and five or more of one kind, or any that cannot,
  // join one trunk with one head, which starts above a sub-flow's frame. Same-rank edges: a gentle S between
  // neighbours, a round C out into the gap for others. Edges that go back: a rounded U under (or over) the cards
  // they span. Self-loops: a small arc on the card's top.
  function cubicPts(a, b, c, d, n) { const pts = []; for (let i = 1; i < n; i++) { const t = i / n, u = 1 - t; pts.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]]); } return pts; }

  function routeAll(S, fast, only) {
    const lay = S.lay, lr = lay.lr, V = S.V;
    const P = (r, c) => (lr ? [r, c] : [c, r]);
    const box = (id) => { const p = S.pos.get(id); return lr ? { r0: p.x, r1: p.x + p.w, c0: p.y, c1: p.y + p.h } : { r0: p.y, r1: p.y + p.h, c0: p.x, c1: p.x + p.w }; };
    const B = new Map(); V.nodes.forEach((n) => B.set(n.id, box(n.id)));
    const info = (id) => lay.nodes.get(id);
    const W = (e) => S.widthOf(e);
    const res = new Map();
    // each open sub-flow's frame along the flow (drawHulls: 12 px padding, and a 24 px title above a top-to-bottom one)
    const frames = new Map();
    V.nodes.forEach((n) => { if (n.group == null || n.kind === "group") return; const g = String(n.group), q = B.get(n.id), f = frames.get(g); frames.set(g, f ? { r0: Math.min(f.r0, q.r0), r1: Math.max(f.r1, q.r1), n: f.n + 1 } : { r0: q.r0, r1: q.r1, n: 1 }); });
    const nodeOf = new Map(V.nodes.map((n) => [n.id, n]));
    const frameOf = (id) => { const n = nodeOf.get(id), f = n && n.group != null && n.kind !== "group" && frames.get(String(n.group)); return f && f.n > 1 ? f : null; };
    const frameStart = (id) => { const f = frameOf(id); return f && Math.abs(B.get(id).r0 - f.r0) < 0.5 ? f.r0 - (lr ? 12 : 36) : B.get(id).r0; };
    const frameEnd = (id) => { const f = frameOf(id); return f ? f.r1 + 12 : B.get(id).r1; };
    const clearFrame = (id) => (lr ? 0 : B.get(id).r0 - frameStart(id) + (frameOf(id) ? 6 : 0));
    // arrivals merged into one trunk gather on one line in the free gutter before the target's frame
    const busLine = new Map();
    const busOf = (x) => {
      if (!busLine.has(x.trunkT)) {
        const mates = cls.filter((y) => y.trunkT === x.trunkT && y.b.rank - y.a.rank === 1), rT = frameStart(x.e.target);
        const rS = Math.max(...mates.map((y) => frameEnd(y.e.source)));
        busLine.set(x.trunkT, rT - rS >= 12 ? (rS + rT) / 2 : null);
      }
      return busLine.get(x.trunkT);
    };
    const sides = new Map(); const side = (id, s) => { const k = id + s; let l = sides.get(k); if (!l) { l = []; sides.set(k, l); } return l; };
    const cls = V.edges.map((e) => {
      const a = info(e.source), b = info(e.target);
      let kind = e.source === e.target ? "self" : b.comp !== a.comp ? "fwd" : b.rank > a.rank ? "fwd" : b.rank < a.rank ? "back" : "same";
      if (kind === "fwd" && lay.wrapCuts && wrapRow(lay, a) !== wrapRow(lay, b)) kind = "wrap";
      // a hand-off between cards that overlap along the flow (swimlane staircase) goes across, side to side
      if (kind === "fwd" && lay.lanes) { const A = B.get(e.source), Bb = B.get(e.target); if (Bb.r0 < A.r1 + 16) kind = "hand"; }
      return { e, a, b, kind };
    });
    // same-rank neighbours: nothing between them across the flow
    cls.forEach((x) => { if (x.kind !== "same") return; const A = B.get(x.e.source), Bb = B.get(x.e.target), lo = Math.min(A.c1, Bb.c1), hi = Math.max(A.c0, Bb.c0);
      x.adj = !V.nodes.some((n) => { if (n.id === x.e.source || n.id === x.e.target) return false; const q = B.get(n.id); return q.c0 < hi && q.c1 > lo && q.r1 > Math.min(A.r0, Bb.r0) && q.r0 < Math.max(A.r1, Bb.r1); }); });
    cls.forEach((x) => {
      const ch = lay.chains.get(x.e.id), cA = (B.get(x.e.source).c0 + B.get(x.e.source).c1) / 2, cB = (B.get(x.e.target).c0 + B.get(x.e.target).c1) / 2;
      if (x.kind === "fwd") { side(x.e.source, "o").push({ x, end: "s", key: ch ? ch[0].c : cB, w: W(x.e) }); side(x.e.target, "i").push({ x, end: "t", key: ch ? ch[ch.length - 1].c : cA, w: W(x.e) }); }
      else if (x.kind === "same" && !x.adj) { side(x.e.source, "o").push({ x, end: "s", key: cB, w: W(x.e) }); side(x.e.target, "o").push({ x, end: "t", key: cA, w: W(x.e) }); }
    });
    sides.forEach((list, k) => {
      const id = k.slice(0, -1), bx = B.get(id), mid = (bx.c0 + bx.c1) / 2, len = bx.c1 - bx.c0;
      list.sort((p, q) => p.key - q.key || (p.x.e.i ?? 0) - (q.x.e.i ?? 0));
      if (S.o.ports === "stack") { const tot = list.reduce((s, p) => s + p.w, 0); let c = mid - tot / 2; list.forEach((p) => { p.c = c + p.w / 2; c += p.w; }); }
      else if (list.some((p) => p.end === "t" || p.x.e.both)) {
        // arrivals: a head width apart, or one trunk and one head when they share a meaning and cannot fit
        const meaning = (p) => `${p.x.e.kind || ""}|${p.x.e.tentative ? 1 : 0}|${p.x.e.both ? 1 : 0}|${p.end}`;
        const plan = root.Arrow.spread(list.length, len, Math.max(...list.map((p) => p.w)), { merge: S.o.bundle === false || new Set(list.map(meaning)).size > 1 ? false : "auto" });
        list.forEach((p, j) => { p.c = bx.c0 + plan.offsets[j]; p.x[p.end === "s" ? "headS" : "headT"] = plan.maxLength; if (plan.merge) p.x[p.end === "s" ? "trunkS" : "trunkT"] = k; });
      } else { const g = Math.min(14, (len * 0.72) / Math.max(1, list.length - 1), Math.max(...list.map((p) => p.w)) + 6);
        const c0 = list.length > 4 && S.o.bundle !== false ? null : mid - (g * (list.length - 1)) / 2;
        list.forEach((p, j) => (p.c = c0 == null ? mid : c0 + j * g)); }
      list.forEach((p) => (p.x[p.end === "s" ? "ps" : "pt"] = p.c));
    });
    // back edges stack outward when their spans overlap
    const backs = cls.filter((x) => x.kind === "back").sort((p, q) => Math.abs(p.a.rank - p.b.rank) - Math.abs(q.a.rank - q.b.rank));
    const placed = [];
    backs.forEach((x) => {
      const A = B.get(x.e.source), Bb = B.get(x.e.target), lo = Math.min(x.a.rank, x.b.rank), hi = Math.max(x.a.rank, x.b.rank);
      let below = -Infinity, above = Infinity;
      V.nodes.forEach((n) => { const q = info(n.id); if (q.comp !== x.a.comp || q.rank < lo || q.rank > hi) return; const bb = B.get(n.id); below = Math.max(below, bb.c1); above = Math.min(above, bb.c0); });
      const dB = below - Math.max(A.c1, Bb.c1), dA = Math.min(A.c0, Bb.c0) - above;
      x.sideB = !(dA + 2 < dB) || S.o.backSide === "below";
      const same = placed.filter((p) => p.sideB === x.sideB && !(Math.max(p.a.rank, p.b.rank) < lo || Math.min(p.a.rank, p.b.rank) > hi));
      x.depth = x.sideB ? below + 22 + same.length * 11 : above - 22 - same.length * 11; placed.push(x);
    });
    const blockers = (pts, skip, rlo, rhi) => { const hit = []; V.nodes.forEach((n) => { if (skip.includes(n.id)) return; const q = B.get(n.id); if (q.r1 < rlo || q.r0 > rhi) return;
      for (const p of pts) { const r = lr ? p[0] : p[1], c = lr ? p[1] : p[0]; if (r > q.r0 - 5 && r < q.r1 + 5 && c > q.c0 - 5 && c < q.c1 + 5) { hit.push(q); break; } } }); return hit; };
    const fmt = (p) => f1(p[0]) + "," + f1(p[1]);
    cls.forEach((x) => {
      if (only && !only.has(x.e.source) && !only.has(x.e.target)) return;
      const e = x.e, A = B.get(e.source), Bb = B.get(e.target);
      let d, end, prev, mid;
      if (x.kind === "fwd") {
        const r0 = A.r1, c0 = x.ps, r3 = Bb.r0, c3 = x.pt;
        // across sub-flow frames the curve does its sideways travel in the gutter between them, straight through a
        // frame's padding and title
        const fA = frameOf(e.source), fZ = frameOf(e.target), same = fA && fA === fZ;
        const rA = fA && !same && fA.r1 <= r0 + 0.5 ? frameEnd(e.source) : r0, rZ = fZ && !same ? frameStart(e.target) : r3;
        const g0 = rZ - rA >= 12 ? rA : r0, g3 = rZ - rA >= 12 ? rZ : r3, dr = Math.max(10, g3 - g0), k = Math.min(dr * 0.5, 170);
        const p0 = P(r0, c0), p1 = P(g0 + k, c0), p2 = P(g3 - k, c3), p3 = P(r3, c3);
        d = `M${fmt(p0)}${g0 > r0 ? `L${fmt(P(g0, c0))}` : ""}C${fmt(p1)} ${fmt(p2)} ${fmt(P(g3, c3))}${g3 < r3 ? `L${fmt(p3)}` : ""}`; end = p3; prev = g3 < r3 ? P(g3, c3) : p2;
        // the alternative look: right-angled steps with rounded turns, the turn in the middle of the gap
        if (S.o.edge === "elbow" && Math.abs(c3 - c0) > 1) { const m = r0 + Math.max(8, Math.min(dr / 2, 40)), s = c3 > c0 ? 1 : -1, rr = Math.max(2, Math.min(10, Math.abs(c3 - c0) / 2, (m - r0) - 2));
          d = `M${fmt(p0)}L${fmt(P(m - rr, c0))}Q${fmt(P(m, c0))} ${fmt(P(m, c0 + s * rr))}L${fmt(P(m, c3 - s * rr))}Q${fmt(P(m, c3))} ${fmt(P(m + rr, c3))}L${fmt(p3)}`; prev = P(m + rr, c3); }
        if (!fast) {
          const hit = blockers(cubicPts(P(g0, c0), p1, p2, P(g3, c3), 22), [e.source, e.target], r0, r3);
          const ch = lay.chains.get(e.id), moved = S.moved.has(e.source) || S.moved.has(e.target);
          if (hit.length && ch && !moved) {
            const pts = [[r0, c0]]; ch.forEach((w) => { pts.push([w.r0, w.c]); pts.push([w.r1, w.c]); }); pts.push([r3, c3]);
            let s = `M${fmt(P(r0, c0))}`;
            for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i];
              if (Math.abs(a[1] - b[1]) < 1) s += `L${fmt(P(b[0], b[1]))}`;
              else { const hh = Math.max(4, (b[0] - a[0]) / 2); s += `C${fmt(P(a[0] + hh, a[1]))} ${fmt(P(b[0] - hh, b[1]))} ${fmt(P(b[0], b[1]))}`; prev = P(b[0] - hh, b[1]); } }
            const last = pts[pts.length - 2]; if (Math.abs(last[1] - c3) < 1) prev = P(last[0], last[1]);
            d = s; x.detour = true;
          } else if (hit.length) {
            // one detour around the cards in the way, as little as it can
            const lo = Math.min(...hit.map((q) => q.c0)) - 14, hi = Math.max(...hit.map((q) => q.c1)) + 14, ra = Math.min(...hit.map((q) => q.r0)) - 8, rb = Math.max(...hit.map((q) => q.r1)) + 8;
            const cw = Math.abs(lo - (c0 + c3) / 2) < Math.abs(hi - (c0 + c3) / 2) ? lo : hi;
            const h1 = Math.max(6, (ra - r0) / 2), h2 = Math.max(6, (r3 - rb) / 2);
            d = `M${fmt(P(r0, c0))}C${fmt(P(r0 + h1, c0))} ${fmt(P(ra - h1, cw))} ${fmt(P(ra, cw))}L${fmt(P(rb, cw))}C${fmt(P(rb + h2, cw))} ${fmt(P(r3 - h2, c3))} ${fmt(P(r3, c3))}`;
            prev = P(r3 - h2, c3); x.detour = true;
          }
        }
        // merged arrivals: down out of the card and its frame, along the gather line, then the trunk into the target
        const rB = x.trunkT && x.b.rank - x.a.rank === 1 && (!frameOf(e.source) || frameOf(e.source).r1 <= A.r1 + 0.5) ? busOf(x) : null;
        if (rB != null) {
          const s = Math.sign(c3 - c0), rr = Math.max(2, Math.min(9, (rB - r0) / 2, Math.abs(c3 - c0) / 2, (r3 - rB) / 2));
          d = Math.abs(c3 - c0) < 1 ? `M${fmt(p0)}L${fmt(p3)}`
            : `M${fmt(p0)}L${fmt(P(rB - rr, c0))}Q${fmt(P(rB, c0))} ${fmt(P(rB, c0 + s * rr))}L${fmt(P(rB, c3 - s * rr))}Q${fmt(P(rB, c3))} ${fmt(P(rB + rr, c3))}L${fmt(p3)}`;
          prev = P(rB + rr, c3); x.bus = true; x.detour = false;
        }
      } else if (x.kind === "wrap") {
        // down from the card's foot, along the gap between the rows, down into the next row's card
        const gi = wrapRow(lay, x.a), mates = cls.filter((y) => y.kind === "wrap" && wrapRow(lay, y.a) === gi), k = mates.indexOf(x), cG = lay.wrapCs[gi] + (k - 0.5 * (mates.length - 1)) * 7;
        // a card below the source in its rank: leave by the side, down a channel past the rank's end
        const under = V.nodes.filter((n) => n.id !== e.source && info(n.id).rank === x.a.rank && B.get(n.id).c0 >= A.c1 - 1);
        const rT = (Bb.r0 + Bb.r1) / 2;
        if (under.length) {
          const rC = Math.max(A.r1, ...under.map((n) => B.get(n.id).r1)) + 16, cA = (A.c0 + A.c1) / 2, rr = Math.max(2, Math.min(10, (cG - cA) / 2, (rC - A.r1) / 2, Bb.c0 - cG - 2));
          d = `M${fmt(P(A.r1, cA))}L${fmt(P(rC - rr, cA))}Q${fmt(P(rC, cA))} ${fmt(P(rC, cA + rr))}L${fmt(P(rC, cG - rr))}Q${fmt(P(rC, cG))} ${fmt(P(rC - rr, cG))}L${fmt(P(rT + rr, cG))}Q${fmt(P(rT, cG))} ${fmt(P(rT, cG + rr))}L${fmt(P(rT, Bb.c0))}`;
        } else {
          const rS = (A.r0 + A.r1) / 2, s = rT < rS ? -1 : 1, rr = Math.max(2, Math.min(12, Math.abs(rT - rS) / 2, cG - A.c1 - 2, Bb.c0 - cG - 2));
          d = `M${fmt(P(rS, A.c1))}L${fmt(P(rS, cG - rr))}Q${fmt(P(rS, cG))} ${fmt(P(rS + s * rr, cG))}L${fmt(P(rT - s * rr, cG))}Q${fmt(P(rT, cG))} ${fmt(P(rT, cG + rr))}L${fmt(P(rT, Bb.c0))}`;
        }
        end = P(rT, Bb.c0); prev = P(rT, Bb.c0 - 8);
      } else if (x.kind === "hand") {
        // cards that overlap along the flow hand over on one straight line; otherwise a soft step down
        const inset = root.Arrow.size(W(e)).half + 4, lo = Math.max(A.r0, Bb.r0) + inset, hi = Math.min(A.r1, Bb.r1) - inset;
        const down = (A.c0 + A.c1) / 2 < (Bb.c0 + Bb.c1) / 2, rs = hi >= lo ? (lo + hi) / 2 : Math.min(A.r1 - 12, Math.max(A.r0 + 12, Bb.r0 + 10)), rt = hi >= lo ? rs : Math.max(Bb.r0 + 14, Math.min(Bb.r1 - 12, rs + 16));
        const cs = down ? A.c1 : A.c0, ct = down ? Bb.c0 : Bb.c1, hh = (ct - cs) / 2;
        const p0 = P(rs, cs), p1 = P(rs, cs + hh), p2 = P(rt, ct - hh), p3 = P(rt, ct);
        d = `M${fmt(p0)}C${fmt(p1)} ${fmt(p2)} ${fmt(p3)}`; end = p3; prev = p2;
      } else if (x.kind === "same") {
        if (x.adj) {
          const down = (A.c0 + A.c1) / 2 < (Bb.c0 + Bb.c1) / 2, ra = (A.r0 + A.r1) / 2, rb = (Bb.r0 + Bb.r1) / 2;
          const c0 = down ? A.c1 : A.c0, c3 = down ? Bb.c0 : Bb.c1, hh = (c3 - c0) / 2;
          const p0 = P(ra, c0), p1 = P(ra, c0 + hh), p2 = P(rb, c3 - hh), p3 = P(rb, c3);
          d = `M${fmt(p0)}C${fmt(p1)} ${fmt(p2)} ${fmt(p3)}`; end = p3; prev = p2;
        } else {
          let rM = Math.max(A.r1, Bb.r1); const clo = Math.min(x.ps, x.pt), chi = Math.max(x.ps, x.pt);
          V.nodes.forEach((n) => { const q = B.get(n.id); if (q.c1 > clo && q.c0 < chi && q.r0 < rM + 40 && q.r1 > Math.min(A.r0, Bb.r0)) rM = Math.max(rM, q.r1); });
          const bulge = 20 + 0.16 * (chi - clo), rc = rM + bulge / 0.75;
          const p0 = P(A.r1, x.ps), p1 = P(rc, x.ps), p2 = P(rc, x.pt), p3 = P(Bb.r1, x.pt);
          d = `M${fmt(p0)}C${fmt(p1)} ${fmt(p2)} ${fmt(p3)}`; end = p3; prev = p2;
        }
      } else if (x.kind === "back") {
        const sB = x.sideB, cs = sB ? A.c1 : A.c0, ct = sB ? Bb.c1 : Bb.c0, ra = (A.r0 + A.r1) / 2 - 8, D = x.depth;
        // the leg back into the target passes the source's side: keep it 8 px clear of the source card (staircases)
        let rb = (Bb.r0 + Bb.r1) / 2 + 8;
        if (rb > A.r0 - 8 && rb < A.r1 + 8) { const up = (Bb.r0 + Bb.r1) / 2 < (A.r0 + A.r1) / 2, rc = up ? A.r0 - 8 : A.r1 + 8; if (rc >= Bb.r0 + 6 && rc <= Bb.r1 - 6) rb = rc; }
        const dir = sB ? 1 : -1, rad = Math.max(4, Math.min(20, Math.abs(D - cs) - 2, Math.abs(D - ct) - root.Arrow.size(W(e)).run - 3, Math.abs(ra - rb) / 2)), rs = ra > rb ? -1 : 1;
        d = `M${fmt(P(ra, cs))}L${fmt(P(ra, D - dir * rad))}Q${fmt(P(ra, D))} ${fmt(P(ra + rs * rad, D))}L${fmt(P(rb - rs * rad, D))}Q${fmt(P(rb, D))} ${fmt(P(rb, D - dir * rad))}L${fmt(P(rb, ct))}`;
        end = P(rb, ct); prev = P(rb, D - dir * rad); mid = P((ra + rb) / 2, D);
      } else {
        const rc = (A.r0 + A.r1) / 2, c0 = A.c0, p0 = P(rc - 11, c0), p1 = P(rc - 11, c0 - 36), p2 = P(rc + 11, c0 - 36), p3 = P(rc + 11, c0);
        d = `M${fmt(p0)}C${fmt(p1)} ${fmt(p2)} ${fmt(p3)}`; end = p3; prev = p2; mid = P(rc, c0 - 28);
      }
      if (!end) { const m = d.match(/(-?[\d.]+),(-?[\d.]+)$/); end = [+m[1], +m[2]]; }
      let head, headB;
      if (S.o.ports !== "stack") {
        // a two-way edge keeps both heads; on a short edge both shrink until they no longer touch
        const finish = (cap) => {
          const f = root.Arrow.finishPath(d, W(e), { gap: 2.8, maxLength: Math.min(x.headT ?? Infinity, cap), run: x.trunkT && !x.bus ? clearFrame(e.target) : 0 });
          const b = e.both ? root.Arrow.finishPath(f.d, W(e), { gap: 2.8, reverse: true, maxLength: Math.min(x.headS ?? Infinity, cap) }) : null;
          return [f, b];
        };
        let [f, b] = finish(Infinity);
        if (b && f.head && b.head) { const D = Math.hypot(b.head.tip[0] - f.head.tip[0], b.head.tip[1] - f.head.tip[1]); if (D < f.head.length + b.head.length + 2) [f, b] = finish(Math.max(0.5, (D - 2) / 2)); }
        d = (b || f).d; head = f.head; headB = b && b.head;
        if (head) end = f.tip;
      }
      res.set(e.id, { d, end, prev, head, headB, trunkT: x.trunkT, trunkS: x.trunkS, mid, kind: x.kind, detour: !!x.detour, x0: lr ? A.r1 : (A.c0 + A.c1) / 2 });
    });
    return res;
  }
  Flows.routeAll = routeAll;

  /* ---------------------------------------------------------------- the component */
  const VIEWS = {
    dag: { orient: "lr", gapR: 64, gapC: 20, edgeLabels: false, ports: "spread" },
    stages: { orient: "lr", gapR: 84, gapC: 28, edgeLabels: false, ports: "stack", edgeWidth: "value", drops: true, spreadMax: 120 },
    states: { orient: "lr", gapR: 80, gapC: 34, edgeLabels: "value", ports: "spread", edgeWidth: "value", maxW: 5 },
    lanes: { orient: "lr", gapR: 34, gapC: 14, edgeLabels: false, ports: "spread", lanes: true },
    decision: { orient: "tb", gapR: 58, gapC: 18, edgeLabels: "both", ports: "spread", edgeWidth: "value", maxW: 9 },
  };
  Flows.VIEWS = VIEWS;

  Flows.mount = function (host, opts = {}) {
    const view = opts.view || "dag", base = VIEWS[view] || VIEWS.dag;
    const o = Object.assign({ legend: true, replay: "auto", intro: true, zoom: true, drag: true, responsive: true, limit: "auto" }, base, opts);
    // the replay bar is for a run: on when steps carry their order or time (t), or with replay: true; a static diagram has none
    const replayOn = () => o.replay === true || (o.replay === "auto" && ((S.M && S.M.nodes) || (o.data && o.data.nodes) || []).some((n) => n.t != null));
    // Text: rich (the default: everything a step carries, its text too), summary (name and one line), title (the name)
    const dKey = `flows.${o.storeKey || view}.detail`;
    let detail = RS ? RS.level(o.detail || RS.get(dKey, "rich")) : "rich";
    host.innerHTML = "";
    const el = h(`<div class="fl fl-v-${view}${o.foldLook === "plain" ? " fl-fold-plain" : ""}${o.still ? " fl-still" : ""} fl-d-${detail}" data-view="${view}">
      <div class="fl-top"><div class="fl-legend"></div><span class="fl-sp"></span><div class="fl-tools"></div></div>
      <div class="fl-note" aria-live="polite"></div>
      <div class="fl-view" tabindex="0"><div class="fl-stage"><svg class="fl-svg"><defs></defs><g class="fl-lanes"></g><g class="fl-hulls"></g><g class="fl-edges"></g><g class="fl-trace"></g><g class="fl-elabels"></g></svg><div class="fl-nodes"></div><div class="fl-hits"></div></div><div class="fl-lanel"></div></div>
      <div class="fl-bar"></div></div>`);
    host.appendChild(el);
    const $ = (s) => el.querySelector(s);
    const viewEl = $(".fl-view"), stage = $(".fl-stage"), svgEl = $(".fl-svg"), gH = $(".fl-hulls"), gE = $(".fl-edges"), gT = $(".fl-trace"), gL = $(".fl-elabels"), nodesEl = $(".fl-nodes"), hitsEl = $(".fl-hits"), laneEl = $(".fl-lanel");
    const S = { o, view, M: null, V: null, lay: null, pos: new Map(), moved: new Set(), folded: new Set(), moreOpen: new Set(), k: 1, tx: 0, ty: 0, userZoom: false,
      hover: null, lock: null, pin: null, rp: -1, playing: false, nodeEl: new Map(), edgeEl: new Map(), routes: new Map(), orient: o.orient, note: [], destroyed: false };
    S.widthOf = (e) => 1.6;

    /* ---------- cards: the charts' own when present ---------- */
    const CT = () => (root.Charts && root.Charts.tip && root.Charts.tip.pin ? root.Charts.tip : null);
    const own = Flows._own || (Flows._own = { el: null });
    const card = {
      show(html, e) { const c = CT(); if (c) return c.show(html, e, "card"); if (!own.el) { own.el = h(`<div class="ch-tip fl-owntip"></div>`); document.body.appendChild(own.el); } own.el.innerHTML = html; own.el.classList.add("on"); this.move(e); },
      move(e) { const c = CT(); if (c) return c.place(e.clientX, e.clientY); if (!own.el) return; const r = own.el.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 16; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; own.el.style.transform = `translate(${Math.max(8, x)}px,${Math.max(8, y)}px)`; },
      hide() { const c = CT(); if (c) return c.hide(); if (own.el) own.el.classList.remove("on"); },
      pin(html, at, onClose) { const c = CT(); if (c) return c.pin(html, at, { owner: el, onClose });
        const cd = h(`<div class="ch-tip ch-pincard fl-owntip on"><div class="ch-pin-tools"><button type="button" class="ch-pin-x">×</button></div>${html}</div>`); document.body.appendChild(cd);
        const r = at.getBoundingClientRect(); cd.style.left = Math.min(innerWidth - cd.offsetWidth - 8, r.right + 10) + scrollX + "px"; cd.style.top = Math.max(8, r.top) + scrollY + "px";
        const p = { card: cd, close() { if (!cd.isConnected) return; cd.remove(); onClose && onClose(); } }; cd.querySelector(".ch-pin-x").onclick = () => p.close(); return p; },
    };
    const tipHTML = (title, rows, sub) => (root.Charts && root.Charts.tipHTML ? root.Charts.tipHTML(title, rows, sub)
      : `<div class="ch-tt">${esc(title)}${sub ? ` <span class="ch-tl">· ${esc(sub)}</span>` : ""}</div><table>${rows.map(([c, l, v]) => `<tr><td>${c ? `<i class="ch-sw" style="background:${c}"></i>` : ""}${esc(l)}</td><td class="r">${esc(v)}</td></tr>`).join("")}</table>`);

    /* ---------- colours ---------- */
    const catI = (n) => (n.cat != null && S.M.catIdx.has(n.cat) ? S.M.catIdx.get(n.cat) : null);
    const nCat = () => S.M.catIdx.size;
    const catCol = (i) => ser(i, nCat()), catInk = (i) => serInk(i, nCat());
    const nodeCol = (n) => { const i = catI(n); return i == null ? "var(--accent-fill)" : catCol(i); };
    // edge kinds are a second field: the categories already hold the colour, so (Encode.plan, shape channel) the edges
    // stay the neutral dotted relation line and each kind takes a small shape at the line's middle. A kind with its
    // own colour keeps it. kindShape(k) → "circle" | "square" | "triangle" | "diamond" (the fifth kind on shares Other)
    const kindColOf = (k) => { const v = S.M.kinds && S.M.kinds[k]; return v && v.color ? v.color : null; };
    const kindCol = (e) => (e.kind ? kindColOf(e.kind) : null);
    const shapeKinds = () => (S.M.kinds ? Object.keys(S.M.kinds).filter((k) => !S.M.kinds[k].color) : []);
    let kindPlan = null, kindPlanFor = null;
    const kindShape = (k) => { const ks = shapeKinds(); if (!ks.includes(k)) return null; const E = root.Encode, SH = ["circle", "square", "triangle", "diamond"];
      if (!E || !E.plan) return SH[Math.min(ks.indexOf(k), 3)];
      if (kindPlanFor !== S.M) { kindPlanFor = S.M; kindPlan = E.plan([{ key: "kind", label: { en: "Kind", zh: "类型" }, values: ks.map((x) => ({ key: x, label: S.M.kinds[x].label })) }], S.M.edges.filter((e) => ks.includes(e.kind)), { prefer: "shape" }); }
      if (!kindPlan.shape) return SH[Math.min(ks.indexOf(k), 3)];
      const v = kindPlan.shape.values.find((x) => x.key === k) || kindPlan.shape.other;
      return kindPlan.shapeName(v ? v.shape : 0, "chart"); };
    const glyphPath = (shape, r) => (root.Encode && root.Encode.shapePath ? root.Encode.shapePath(shape, r) : `M${-r},0A${r},${r} 0 1 0 ${r},0A${r},${r} 0 1 0 ${-r},0Z`);

    /* ---------- node cards ---------- */
    // status words: o.statusLabels { passed: { en, zh } | [en, zh] | "word", … } names them for this flow (default Flows.STATUS)
    const SL = (s) => { const v = (o.statusLabels && o.statusLabels[s]) || STATUS[s]; return Array.isArray(v) ? String((isZh() && v[1]) || v[0]) : L(v); };
    const statusDot = (s) => (s ? `<i class="fl-st" data-s="${s}" title="${esc(SL(s))}"></i>` : "");
    function nodeHTML(n) {
      const lab = L(n.label), sub = L(n.sub);
      if (n.kind === "more") return `<div class="fl-nh"><b class="fl-nl">${esc(lab)}</b></div><div class="fl-ns">${tx("click to show", "点击展开")}</div>`;
      if (n.kind === "group") {
        const tot = n.members.length, done = n.done;
        return `<div class="fl-nh">${statusDot(n.status)}<b class="fl-nl">${esc(lab)}</b><span class="fl-gx" aria-hidden="true">+</span></div><div class="fl-ns">${tx(`${tot} steps`, `${tot} 步`)}${n.status ? ` · ${tx(`${done} done`, `完成 ${done}`)}` : ""}</div>${n.status ? `<div class="fl-meter"><i style="width:${(100 * done) / tot}%"></i></div>` : ""}`;
      }
      if (view === "stages") {
        const inn = n.in ?? n.count, out = n.out, drop = n.drop ?? (inn != null && out != null ? inn - out : null);
        return `<div class="fl-nh">${statusDot(n.status)}<b class="fl-nl">${esc(lab)}</b></div>${sub ? `<div class="fl-ns">${esc(sub)}</div>` : ""}
          <div class="fl-cnt"><span class="fl-big">${inn == null ? `<em class="fl-na">${tx("not counted", "未计数")}</em>` : num(inn)}</span>${out != null && inn != null && out !== inn ? `<span class="fl-out">→ ${num(out)}</span>` : ""}</div>
          ${inn != null && out != null ? `<div class="fl-meter"><i style="width:${clamp((100 * out) / (inn || 1), 0, 100)}%"></i></div>` : ""}`;
      }
      if (view === "decision" && n.kind === "outcome") return `<div class="fl-nh"><b class="fl-nl">${esc(lab)}</b></div>${n.count != null ? `<div class="fl-ns"><b>${num(n.count)}</b>${S.total ? ` · ${pct(n.count, S.total)}` : ""}</div>` : ""}`;
      // swimlane cards stay narrow: the duration moves under the title
      const metaTxt = n.dur != null ? fmtDur(n.dur) : n.count != null ? num(n.count) : "", under = view === "lanes";
      const role = under && S.lanesOff && S.M.lanes ? L((S.M.lanes.find((l) => l.id === n.lane) || {}).label) : "";
      const meta = metaTxt && !under ? `<span class="fl-dur">${metaTxt}</span>` : "", sub2 = [role, sub, under ? metaTxt : ""].filter(Boolean).join(" · ");
      const body = detail === "rich" && L(n.text) ? `<div class="fl-nt">${esc(L(n.text))}</div>` : "";
      return `<div class="fl-nh">${n.kind === "question" ? `<i class="fl-q">?</i>` : statusDot(n.status)}${n.logo ? `<i class="fl-logo">${esc(String(n.logo).slice(0, 1).toUpperCase())}</i>` : ""}<b class="fl-nl">${esc(lab)}</b>${meta}</div>${sub2 ? `<div class="fl-ns">${esc(sub2)}</div>` : ""}${body}`;
    }
    const fmtDur = (s) => { if (s == null) return ""; if (s < 1) return Math.round(s * 1000) + " ms"; if (s < 60) return (s < 10 ? s.toFixed(1) : Math.round(s)) + " s";
      if (s < 3600) { const m = Math.floor(s / 60), r = Math.round(s % 60); return r ? `${m} min ${r} s` : `${m} min`; }
      const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return m ? `${h} h ${m} min` : `${h} h`; };
    Flows.fmtDur = fmtDur;
    function makeNode(n) {
      let d = S.nodeEl.get(n.id);
      const shape = n.shape || (n.kind === "tool" || n.kind === "outcome" || n.kind === "more" ? "pill" : n.kind === "store" ? "store" : view === "states" ? "state" : "card");
      const cls = `fl-n fl-sh-${shape}${n.kind ? " fl-k-" + n.kind : ""}${n.status ? " fl-s-" + n.status : ""}${n.featured ? " fl-feat" : ""}${n.initial ? " fl-init" : ""}${n.final ? " fl-final" : ""}${hasCJK(L(n.label)) ? " fl-cjk" : ""}${S.compact ? " fl-compact" : ""}`;
      // the card lifts on hover; a still box above it takes the pointer, so the target never moves under the pointer
      if (!d) { d = h(`<div></div>`); d.dataset.k = n.id; nodesEl.appendChild(d); S.nodeEl.set(n.id, d); d.__new = true;
        const hb = h(`<div class="fl-hitbox" role="button" tabindex="-1"></div>`); hb.dataset.k = n.id; hitsEl.appendChild(hb); d.__hit = hb; }
      d.className = cls;
      const ci = catI(n);
      d.style.setProperty("--c", nodeCol(n)); d.style.setProperty("--ci", ci == null ? "var(--accent-ink, var(--accent))" : catInk(ci));
      const on = n.verdict ? VERDICT_ON[n.verdict] || "" : ci == null ? "" : serOn(ci, nCat());
      if (on) d.style.setProperty("--con", on); else d.style.removeProperty("--con");
      if (n.verdict) d.style.setProperty("--c", `var(--v-${n.verdict})`);
      d.classList.toggle("fl-warm", Flows.isWarm(n.verdict ? `var(--v-${n.verdict})` : nodeCol(n), el));
      d.innerHTML = nodeHTML(n);
      d.__hit.setAttribute("aria-label", L(n.label) + (n.status ? ", " + SL(n.status) : ""));
      d.__n = n;
      return d;
    }

    /* ---------- measure, choose the orientation, lay out ---------- */
    function measure() {
      // every stage reserves the drop-off room under it, so a straight pipeline stays on one line
      const foot = view === "stages" && o.drops && S.V.nodes.some((n) => dropOf(n) > 0) ? 40 : 0;
      S.V.nodes.forEach((n) => { const d = S.nodeEl.get(n.id); n.w = Math.ceil(d.offsetWidth); n.h = Math.ceil(d.offsetHeight); n.foot = foot; });
      // edge labels need room in the gap
      S.V.edges.forEach((e) => { const t = edgeText(e); e._lw = t ? textW(t) + 14 : 0; e._lt = t; });
    }
    const dropOf = (n) => (n.drop != null ? n.drop : n.in != null && n.out != null ? n.in - n.out : 0);
    function edgeText(e) {
      const lab = o.edgeLabels; if (!lab) return "";
      const v = e.value != null ? num(e.value) : "", l = L(e.label);
      return lab === "value" ? (l && !v ? l : v) : lab === "label" ? l : [l, v].filter(Boolean).join(" · ");
    }
    function doLayout(orient) {
      const W = viewEl.clientWidth || 800, H = viewEl.clientHeight || 500;
      const lr = orient !== "tb";
      const go = Object.assign({}, o, { orient, lanes: o.lanes && !S.lanesOff && S.M.lanes, availR: (lr ? W : H) - 40 - (o.lanes && lr ? 110 : 0), rankOf: o.rankOf || (o.lanes && o.byStep ? (n) => n.step : null) });
      if (!lr) { go.gapR = Math.round(o.gapR * 0.8); go.gapC = Math.max(o.gapC, 18); go.availR = 0; }
      // lanes as columns share the block's width (up to 280 px each) instead of leaving its sides empty
      if (!lr && go.lanes && W >= 440) go.laneMin = Math.max(o.laneMin || 58, Math.min(280, Math.floor((W - 48) / go.lanes.length)));
      if (o.edgeWidth === "value") { const mx = Math.max(1, ...S.V.edges.map((e) => e.value || 0)), k = (o.maxW || 26) / mx; go.slotOf = (e) => clamp((e.value || 0) * k, 6, 30); }
      return layoutGraph(S.V, go);
    }
    // the zoom a layout would open at: w runs along the flow, h across it, so top-to-bottom swaps them on screen
    const fitOf = (lay, W, H) => { const sw = lay.lr ? lay.w : lay.h, sh = lay.lr ? lay.h : lay.w, lanes = o.lanes && lay.lr ? 116 : 0;
      return Math.min((W - 44 - lanes) / Math.max(1, sw), (H - 44) / Math.max(1, sh)); };
    /* a long left → right flow in a wide, short block wraps into rows (read left to right, then on from the start of
       the next row) instead of shrinking: 2 to 4 rows, cut where the rows come out most even, each row under the one
       before, and the edges that cross over run down, along the gap between the rows and down again (kind "wrap").
       Single part, no edges going back; each cut crossed by at most 3 edges, and only into the next row (a fan of 4
       moves the cut, it does not stop the wrap); o.wrap: false = never. */
    const WRAP_GAP = 56;
    function wrapLay(lay, rows = 2) {
      if (!lay.lr || lay.lanes || lay.comps.length !== 1 || lay.back.size) return null;
      const ns = [...lay.nodes.entries()], nR = Math.max(...ns.map(([, q]) => q.rank)) + 1; if (nR < Math.max(4, rows + 1)) return null;
      const r0 = [], r1 = []; ns.forEach(([, q]) => { const a = q.rc - q.lenR / 2, b = q.rc + q.lenR / 2; r0[q.rank] = Math.min(r0[q.rank] ?? Infinity, a); r1[q.rank] = Math.max(r1[q.rank] ?? -Infinity, b); });
      const rowAt = (cuts, k) => { let i = 0; while (i < cuts.length && k >= cuts[i]) i++; return i; };
      const ends = (cuts) => [0, ...cuts].map((s0, i) => [s0, (cuts[i] ?? nR) - 1]);
      const ok = (cuts) => { const cnt = cuts.map(() => 0);
        for (const e of S.V.edges) { const a = lay.nodes.get(e.source), b = lay.nodes.get(e.target); if (!a || !b) continue; const ia = rowAt(cuts, a.rank), ib = rowAt(cuts, b.rank);
          if (ib - ia > 1) return false; if (ib > ia && ++cnt[ia] > 3) return false; } return true; };
      let best = null, bestL = Infinity;
      const pick = (from, left, cuts) => {
        if (!left) { const L = Math.max(...ends(cuts).map(([a, b]) => r1[b] - r0[a])); if (L < bestL && ok(cuts)) { bestL = L; best = cuts.slice(); } return; }
        for (let k = from + 1; k <= nR - left; k++) { cuts.push(k); pick(k, left - 1, cuts); cuts.pop(); } };
      pick(0, rows - 1, []);
      if (!best) return null;
      const rowOf = (q) => rowAt(best, q.rank), grp = best.map(() => []).concat([[]]); ns.forEach(([id, q]) => grp[rowOf(q)].push(q));
      const dR = [0, ...best].map((k) => r0[k] - r0[0]), dC = [], gaps = []; let bottom = 0, top = 0;
      grp.forEach((g, i) => { const c0 = Math.min(...g.map((q) => q.cc - q.lenC / 2)), c1 = Math.max(...g.map((q) => q.cc + q.lenC / 2));
        if (i) { gaps.push(bottom + WRAP_GAP / 2); dC[i] = bottom + WRAP_GAP - c0; } else { dC[i] = 0; top = c0; } bottom = c1 + dC[i]; });
      const nodes = new Map(ns.map(([id, q]) => { const i = rowOf(q); return [id, i ? Object.assign({}, q, { rc: q.rc - dR[i], cc: q.cc + dC[i] }) : q]; }));
      const chains = new Map(); lay.chains.forEach((ch, id) => { const e = S.V.edges.find((x) => x.id === id); if (!e) return; const a = lay.nodes.get(e.source), b = lay.nodes.get(e.target), i = rowOf(a);
        if (i !== rowOf(b)) return; chains.set(id, i ? ch.map((w) => ({ r0: w.r0 - dR[i], r1: w.r1 - dR[i], c: w.c + dC[i] })) : ch); });
      const w = bestL;
      return Object.assign({}, lay, { nodes, chains, w, h: bottom - top, wrapAt: best[0], wrapCuts: best, wrapCs: gaps, wrapKey: best.join(","), comps: [Object.assign({}, lay.comps[0], { r1: w })] });
    }
    function chooseOrient() {
      const W = viewEl.clientWidth || 800, H = viewEl.clientHeight || 500;
      if (o.orient !== "auto" && !o.responsive) return { orient: o.orient, lay: doLayout(o.orient) };
      const pref = o.orient === "auto" ? "lr" : o.orient, alt = pref === "lr" ? "tb" : "lr";
      const a = doLayout(pref), sa = fitOf(a, W, H);
      // narrow: under ~440 px a left → right flow cannot stay readable; swimlanes become one column, each step tagged
      // with its role (lanes as columns would leave each lane a few pixels wide)
      if (pref === "lr" && W < 440) { const b = doLayout("tb"); return { orient: "tb", lay: b, why: o.lanes ? "narrowLanes" : "narrow" }; }
      // a graph of 12 cards or fewer is never opened under ~85 % (its names would be ~8 px high)
      const enough = S.V.nodes.length <= SMALL_N ? (o.smallK || SMALL_K) : 0.82;
      if (sa >= enough) return { orient: pref, lay: a };
      const b = doLayout(alt), sb = fitOf(b, W, H);
      const pick = sb > sa * 1.3 ? { orient: alt, lay: b, why: alt === "tb" ? "taller" : "wide", k: sb } : { orient: pref, lay: a, k: sa };
      // wrapped and turned flows are judged with the height a host board may still give them (a small flow asks with
      // data-need-h; the page starter's block and the gallery board grant it, a bare host does not unless o.growH says
      // so); the fewest rows that reach the floor win, else the largest zoom; turning beats shrinking
      const grows = S.V.nodes.length <= SMALL_N && (o.growH != null ? o.growH > 1 : !!el.closest(".pg-body, .ph-body"));
      const gH = grows ? H * (o.growH ?? 1.6) : H;
      let best = pick;
      if (pref === "lr" && o.wrap !== false && pick.k < enough) for (let rows = 2; rows <= 4; rows++) {
        const wl = wrapLay(a, rows); if (!wl) continue; const kw = Math.min(1, fitOf(wl, W, gH));
        if (kw > best.k * 1.1) best = { orient: "lr", lay: wl, why: "wrapped", k: kw };
        if (kw >= enough) break; }
      if (best.k < enough && pref === "lr" && best.orient === "lr") { const kb = Math.min(1, fitOf(b, W, gH)); if (kb > best.k * 1.05) best = { orient: "tb", lay: b, why: "taller", k: kb }; }
      return best;
    }
    function positions(lay) {
      const P = new Map(), lr = lay.lr, ox = lr && o.lanes ? 0 : 0;
      S.V.nodes.forEach((n) => { const q = lay.nodes.get(n.id); const x = lr ? q.rc - q.lenR / 2 : q.cc - q.lenC / 2, y = lr ? q.cc - q.lenC / 2 : q.rc - q.lenR / 2; P.set(n.id, { x: x + ox, y, w: n.w, h: n.h }); });
      return P;
    }

    /* ---------- edges ---------- */
    function widthSetup() {
      if (o.edgeWidth !== "value") { S.widthOf = (e) => (e.tentative ? 2.6 : 1.6); return; }
      const vals = S.V.edges.map((e) => e.value || 0), mx = Math.max(1, ...vals);
      let k = (o.maxW || 26) / mx;
      if (o.ports === "stack") { const side = new Map(); S.V.edges.forEach((e) => { if (e.source === e.target) return; side.set(e.source + "o", (side.get(e.source + "o") || 0) + (e.value || 0)); side.set(e.target + "i", (side.get(e.target + "i") || 0) + (e.value || 0)); });
        const lr = S.lay.lr; side.forEach((v, key) => { const n = S.V.nodes.find((x) => x.id === key.slice(0, -1)); const len = lr ? n.h : n.w; if (v) k = Math.min(k, (0.86 * len) / v); }); }
      S.widthOf = (e) => (e.value ? Math.max(o.ports === "stack" ? 2 : 1.2, e.value * k) : 1.4);
      S.wk = k;
    }
    function buildEdges() {
      gE.innerHTML = ""; gL.innerHTML = ""; S.edgeEl.clear();
      const defs = svgEl.querySelector("defs"); defs.innerHTML = "";
      S.V.edges.forEach((e, i) => {
        const ksh = e.kind ? kindShape(e.kind) : null;
        const g = sv("g", { class: "fl-e" + (e.tentative ? " fl-tent" : "") + (ksh ? " fl-rel" : "") + (o.ports === "stack" ? " fl-ribbon" : ""), "data-k": "e:" + e.id }, gE);
        const a = S.V.nodes.find((n) => n.id === e.source), b = S.V.nodes.find((n) => n.id === e.target);
        const tint = !ksh && (o.ports === "stack" || e.tentative), ca = kindCol(e) || (tint ? nodeCol(a) : null), cb = kindCol(e) || (tint ? nodeCol(b) : null);
        let stroke = kindCol(e) || null, grad = null;
        if (ca && cb && ca !== cb) { grad = sv("linearGradient", { id: `flg${S.uid}-${i}`, gradientUnits: "userSpaceOnUse" }, defs); sv("stop", { offset: 0, style: `stop-color:${ca}` }, grad); sv("stop", { offset: 1, style: `stop-color:${cb}` }, grad); stroke = `url(#flg${S.uid}-${i})`; }
        else if (ca) stroke = ca;
        const hit = sv("path", { class: "fl-hit" }, g);
        const p = sv("path", { class: "fl-p" }, g);
        if (stroke) p.style.stroke = stroke;
        p.style.strokeWidth = S.widthOf(e);
        const arrow = o.ports === "stack" ? null : sv("path", { class: "fl-a" }, g);
        if (arrow && (cb || kindCol(e))) arrow.style.fill = kindCol(e) || cb;
        if (arrow && e.both) { const a2 = sv("path", { class: "fl-a fl-a2" }, g); if (ca || kindCol(e)) a2.style.fill = kindCol(e) || ca; }
        const kg = ksh ? sv("path", { class: "fl-kg", d: glyphPath(ksh, 3.4) }, g) : null;
        let lab = null;
        if (e._lt) { lab = sv("g", { class: "fl-el", "data-k": "e:" + e.id }, gL); sv("rect", { rx: 8, height: 17, width: e._lw, x: -e._lw / 2, y: -8.5 }, lab); const t = sv("text", { "text-anchor": "middle", dy: "0.35em" }, lab); t.textContent = e._lt; }
        S.edgeEl.set(e.id, { g, p, hit, arrow, grad, lab, kg, e });
        g.__e = e; hit.__e = e; if (lab) lab.__e = e;
      });
    }
    function drawEdges(fast, only) {
      const R = routeAll(S, fast, only);
      R.forEach((r, id) => {
        const E = S.edgeEl.get(id); if (!E) return; S.routes.set(id, r);
        E.p.setAttribute("d", r.d); E.hit.setAttribute("d", r.d);
        if (E.grad) { const m = r.d.match(/^M(-?[\d.]+),(-?[\d.]+)/); E.grad.setAttribute("x1", m[1]); E.grad.setAttribute("y1", m[2]); E.grad.setAttribute("x2", r.end[0]); E.grad.setAttribute("y2", r.end[1]); }
        if (E.arrow && r.head) root.Arrow.paint(E.arrow, r.head, { shaft: E.p, trunk: r.trunkT });
        const a2 = E.g.querySelector(".fl-a2");
        if (a2) { if (r.headB) root.Arrow.paint(a2, r.headB, { shaft: E.p, at: 0, reverse: true, trunk: r.trunkS }); else a2.removeAttribute("d"); }
        if (E.lab) { const L0 = E.p.getTotalLength(), q = E.p.getPointAtLength(L0 * (E.labT ?? 0.5)); E.lab.setAttribute("transform", `translate(${f1(q.x)},${f1(q.y)})`); }
        if (E.kg) { const L0 = E.p.getTotalLength(), q = E.p.getPointAtLength(L0 * (E.lab ? 0.28 : 0.5)); E.kg.setAttribute("transform", `translate(${f1(q.x)},${f1(q.y)})`); }
      });
      if (S.dropEls) S.dropEls.forEach((D, id) => placeDrop(id, D));
      if (!fast && !only) placeLabels();
    }
    // Edge labels: try spots along each edge (middle first) and keep the one with the most room from cards, other
    // edges and labels already placed; with no clear spot the label shows only while its edge is pointed at or locked.
    const rectGap = (a, b) => { const dx = Math.max(b[0] - a[2], a[0] - b[2], 0), dy = Math.max(b[1] - a[3], a[1] - b[3], 0);
      return dx || dy ? Math.hypot(dx, dy) : -Math.min(a[2] - b[0], b[2] - a[0], a[3] - b[1], b[3] - a[1]); };
    function placeLabels() {
      const labs = [...S.edgeEl.values()].filter((E) => E.lab); let hidden = 0;
      if (labs.length) {
        const boxes = []; S.pos.forEach((q) => boxes.push([q.x, q.y, q.x + q.w, q.y + q.h]));
        S.dropEls && S.dropEls.forEach((D) => { const r = D.chip.getBoundingClientRect(), v = stage.getBoundingClientRect(); boxes.push([(r.left - v.left) / S.k, (r.top - v.top) / S.k, (r.right - v.left) / S.k, (r.bottom - v.top) / S.k]); });
        // heads are drawn about their tip and placed by their own transform, which getBBox leaves out
        S.edgeEl.forEach((E) => [E.arrow, E.g.querySelector(".fl-a2")].forEach((a) => { if (!a || !a.getAttribute("d")) return; const b = a.getBBox(); if (!b.width && !b.height) return;
          const m = (a.transform.baseVal.consolidate() || { matrix: new DOMMatrix() }).matrix, xs = [], ys = [];
          [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].forEach(([x, y]) => { const q = new DOMPoint(x, y).matrixTransform(m); xs.push(q.x); ys.push(q.y); });
          boxes.push([Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1]); }));
        const samp = new Map(); S.edgeEl.forEach((E, id) => { const len = E.p.getTotalLength(), n = Math.max(2, Math.ceil(len / 9)), pts = [];
          for (let i = 0; i <= n; i++) { const q = E.p.getPointAtLength((len * i) / n); pts.push(q.x, q.y); } samp.set(id, { pts, hw: S.widthOf(E.e) / 2 }); });
        const placed = [], T = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82];
        labs.sort((a, b) => (b.e.value || 0) - (a.e.value || 0));
        labs.forEach((E) => {
          const own = samp.get(E.e.id), n = own.pts.length / 2 - 1, hw = E.e._lw / 2 + 3, hh = 11;
          let best = null;
          T.forEach((t, k) => {
            const i = Math.round(t * n), x = own.pts[2 * i], y = own.pts[2 * i + 1], R = [x - hw, y - hh, x + hw, y + hh];
            let c = 40;
            for (const b of boxes) c = Math.min(c, rectGap(R, b));
            for (const P of placed) c = Math.min(c, rectGap(R, P));
            samp.forEach((o, id) => { if (id === E.e.id || c < -4) return; const p = o.pts;
              for (let j = 0; j < p.length; j += 2) { const dx = Math.max(R[0] - p[j], p[j] - R[2], 0), dy = Math.max(R[1] - p[j + 1], p[j + 1] - R[3], 0); c = Math.min(c, (dx || dy ? Math.hypot(dx, dy) : -2) - o.hw); } });
            const score = c - k * 0.35; if (!best || score > best.score) best = { score, c, x, y, R, t };
          });
          const hid = best.c < 1.5; E.lab.classList.toggle("fl-el-hid", hid); if (hid) hidden++; else placed.push(best.R);
          E.lab.setAttribute("transform", `translate(${f1(best.x)},${f1(best.y)})`); E.labT = best.t;
        });
      }
      if (hidden !== (S.hiddenLabels || 0)) { S.hiddenLabels = hidden; note(S.why); }
    }

    /* ---------- drop-offs (stages) ---------- */
    function buildDrops() {
      S.dropEls = new Map();
      if (view !== "stages" || !o.drops) return;
      S.V.nodes.forEach((n) => {
        const v = dropOf(n); if (!(v > 0)) return;
        const p = sv("path", { class: "fl-drop-p" }, gE); p.style.strokeWidth = Math.max(2, v * (S.wk || 0.01));
        const chip = h(`<div class="fl-drop" data-k="d:${n.id}"><b>−${num(v)}</b><span>${tx("dropped", "流失")}</span></div>`);
        nodesEl.appendChild(chip); chip.__n = n;
        S.dropEls.set(n.id, { p, chip, v });
      });
    }
    function placeDrop(id, D) {
      const q = S.pos.get(id); if (!q) return; const lr = S.lay.lr;
      const cw = D.chip.offsetWidth || 70, chh = D.chip.offsetHeight || 22;
      let sx, sy, ex, ey, d;
      // the chip sits under its own card, so it never lands on the next stage
      if (lr) { sx = q.x + Math.min(q.w * 0.3, 34); sy = q.y + q.h; ex = sx + 14; ey = q.y + q.h + 20; d = `M${f1(sx)},${f1(sy)}C${f1(sx)},${f1(ey)} ${f1(sx + 4)},${f1(ey)} ${f1(ex)},${f1(ey)}`; D.chip.style.transform = `translate(${f1(ex + 2)}px,${f1(ey - chh / 2)}px)`; }
      else { sx = q.x + q.w; sy = q.y + q.h * 0.5; ex = q.x + q.w + 22; ey = q.y + q.h + 12; d = `M${f1(sx)},${f1(sy)}C${f1(ex)},${f1(sy)} ${f1(ex)},${f1(sy + 8)} ${f1(ex)},${f1(ey)}`; D.chip.style.transform = `translate(${f1(ex - cw / 2)}px,${f1(ey + 2)}px)`; }
      D.p.setAttribute("d", d);
    }

    /* ---------- group areas (expanded sub-flows) ---------- */
    function drawHulls() {
      gH.innerHTML = ""; S.hullBtns && S.hullBtns.forEach((b) => b.remove()); S.hullBtns = [];
      if (S.lay && S.lay.lanes && S.lanesFor !== S.lay) { drawLanes(); S.lanesFor = S.lay; }
      else if (S.lay && !S.lay.lanes && laneEl.firstChild) { laneEl.innerHTML = ""; $(".fl-lanes").innerHTML = ""; }
      const by = new Map(); S.V.nodes.forEach((n) => { if (n.group == null || n.kind === "group") return; const g = String(n.group); (by.get(g) || by.set(g, []).get(g)).push(n.id); });
      by.forEach((ids, g) => {
        if (ids.length < 2) return; const gd = S.M.groups.get(g) || { label: g };
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; ids.forEach((id) => { const q = S.pos.get(id); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x + q.w); y1 = Math.max(y1, q.y + q.h); });
        const pad = 12, top = 24, i = gd.cat != null && S.M.catIdx.has(gd.cat) ? S.M.catIdx.get(gd.cat) : null;
        const r = sv("rect", { class: "fl-hull", x: f1(x0 - pad), y: f1(y0 - pad - top), width: f1(x1 - x0 + 2 * pad), height: f1(y1 - y0 + 2 * pad + top), rx: 16 }, gH);
        r.style.setProperty("--c", i == null ? "var(--accent-fill)" : catCol(i)); r.dataset.g = g; if (i != null && Flows.isWarm(catCol(i), el)) r.classList.add("fl-warm");
        const b = h(`<button type="button" class="fl-hb" title="${esc(tx("Fold into one step", "折叠成一步"))}"><span>${esc(L(gd.label))}</span><i>−</i></button>`);
        b.style.transform = `translate(${f1(x0 - pad + 8)}px,${f1(y0 - pad - top + 4)}px)`; b.style.maxWidth = Math.max(150, x1 - x0 + 2 * pad - 16) + "px";
        b.onclick = (ev) => { ev.stopPropagation(); fold(g); };
        nodesEl.appendChild(b); S.hullBtns.push(b);
      });
    }
    function drawLanes() {
      const lay = S.lay, lr = lay.lr, gLn = $(".fl-lanes"); laneEl.innerHTML = ""; gLn.innerHTML = "";
      const r1 = lay.w + 40, nl = lay.lanes.length;
      lay.lanes.forEach((l, i) => {
        const r = lr ? sv("rect", { class: "fl-lane", x: -130, y: l.c0, width: r1 + 150, height: l.c1 - l.c0 }, gLn) : sv("rect", { class: "fl-lane", x: l.c0, y: -70, width: l.c1 - l.c0, height: r1 + 90 }, gLn);
        const ci = S.M.catIdx.get(l.id), lc = ci != null ? catCol(ci) : ser(i, nl), lk = ci != null ? catInk(ci) : serInk(i, nl);
        r.style.setProperty("--c", lc); r.classList.toggle("odd", i % 2 === 1);
        const lab = h(`<div class="fl-ll" style="--c:${lc};--ci:${lk}"><i></i><span>${esc(L(l.label))}</span></div>`); laneEl.appendChild(lab); lab.__l = l;
      });
      laneEl.classList.toggle("tb", !lr);
      placeLaneLabels();
    }
    function placeLaneLabels() {
      if (!S.lay || !S.lay.lanes) return; const lr = S.lay.lr;
      [...laneEl.children].forEach((lab) => { const l = lab.__l;
        if (lr) { lab.style.transform = `translate(6px,${f1(S.ty + S.k * l.c0)}px)`; lab.style.height = f1(S.k * (l.c1 - l.c0)) + "px"; lab.style.width = ""; }
        else { lab.style.transform = `translate(${f1(S.tx + S.k * l.c0)}px,4px)`; lab.style.width = f1(S.k * (l.c1 - l.c0)) + "px"; lab.style.height = ""; } });
    }

    /* ---------- apply positions ---------- */
    function applyNode(id) { const d = S.nodeEl.get(id), q = S.pos.get(id); if (!d || !q) return; const t = `translate(${f1(q.x)}px,${f1(q.y)}px)`; d.style.transform = t; const hb = d.__hit; if (hb) { hb.style.transform = t; hb.style.width = q.w + "px"; hb.style.height = q.h + "px"; } }
    function applyAll() { S.pos.forEach((_, id) => applyNode(id)); }
    function applyView() { stage.style.transform = `translate(${f1(S.tx)}px,${f1(S.ty)}px) scale(${S.k})`; stage.style.setProperty("--fl-k", Math.max(0.3, S.k).toFixed(3)); placeLaneLabels(); const z = $(".fl-zr"); if (z) z.textContent = Math.round(S.k * 100) + "%"; }
    function bounds() { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; S.pos.forEach((q) => { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x + q.w); y1 = Math.max(y1, q.y + q.h + (q.foot || 0)); });
      if (S.dropEls && S.dropEls.size) y1 += S.lay.lr ? 32 : 30, x1 += S.lay.lr ? 24 : 40;
      gH.querySelectorAll(".fl-hull").forEach((r) => { const x = +r.getAttribute("x"), y = +r.getAttribute("y"); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + +r.getAttribute("width")); y1 = Math.max(y1, y + +r.getAttribute("height")); });
      S.routes.forEach((r) => { if (r.kind === "back" || r.kind === "self" || r.kind === "same") { const m = r.d.match(/-?[\d.]+,-?[\d.]+/g); m.forEach((p) => { const [x, y] = p.split(",").map(Number); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }); } });
      if (S.lay && S.lay.lanes) { const ls = S.lay.lanes; if (S.lay.lr) { y0 = Math.min(y0, ls[0].c0); y1 = Math.max(y1, ls[ls.length - 1].c1); } else { x0 = Math.min(x0, ls[0].c0); x1 = Math.max(x1, ls[ls.length - 1].c1); } }
      return { x0, y0, x1, y1 }; }
    function fitView(apply = true, all = S.fitAll) {
      const W = viewEl.clientWidth, H = viewEl.clientHeight, b = bounds(), lanesL = S.lay && S.lay.lanes && S.lay.lr ? 116 : 0, lanesT = S.lay && S.lay.lanes && !S.lay.lr ? 34 : 0;
      const pad = 22, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
      const kW = (W - 2 * pad - lanesL) / bw, kH = (H - 2 * (o.fitPadY ?? pad) - lanesT) / bh;
      let k = clamp(Math.min(kW, kH, o.maxFit || 1), 0.3, 1.25);
      // the view height past which more height no longer shows it larger (page.js stretches a last row only into blocks that can use it)
      if (bh > 0 && kW > 0) el.dataset.wantH = Math.ceil(bh * Math.min(kW, o.maxFit || 1) + 2 * (o.fitPadY ?? pad) + lanesT);
      // turned for a narrow block: fit the width and scroll the length (the wheel pans), never squash
      const tall = (S.why === "narrow" || S.why === "narrowLanes") && k < 0.75; if (tall) k = clamp(Math.min((W - 2 * pad) / bw, 0.85), 0.3, 1);
      // still too small to read (a phone, a wide rank): open at a readable size at the start of the flow, centred
      // across it; the note says how to pan, and Fit shows all of it (o.readableZoom, default 0.8; false = off)
      // a graph of 12 cards or fewer short of height for ~85 % asks for it ([data-need-h]; the page starter's block and
      // the gallery board take it); wrapping and turning are tried in chooseOrient; what still cannot reach 85 % stays
      // whole at its fit (never cut to keep the zoom)
      const small = !tall && !!S.V && S.V.nodes.length <= SMALL_N;
      const sk = o.smallK || SMALL_K, needH = small && bh > 0 && k < sk && kW >= sk ? Math.ceil(bh * sk + 2 * (o.fitPadY ?? pad) + lanesT - H) : 0;
      if (needH > 2 && needH <= H * 0.6) el.dataset.needH = needH; else delete el.dataset.needH;   // a thumbnail-sized view does not ask
      const readK = o.readableZoom === false ? 0 : o.readableZoom || 0.8, read = !all && tall && k < readK;
      if (read) k = readK;
      if ((read ? k : 0) !== (S.readable || 0)) { S.readable = read ? k : 0; if (S.lay) note(S.why); }
      // read: the first rank (the flow's start) is centred across, not the whole layout
      let fx = null; if (read) { let y0 = Infinity; S.pos.forEach((q) => { y0 = Math.min(y0, q.y); }); const top = [...S.pos.values()].filter((q) => q.y < y0 + 4);
        fx = top.length ? (Math.min(...top.map((q) => q.x)) + Math.max(...top.map((q) => q.x + q.w))) / 2 : null; }
      const tx = fx != null ? W / 2 - fx * k : lanesL + pad + (W - 2 * pad - lanesL - bw * k) / 2 - b.x0 * k, ty = tall ? pad - b.y0 * k : lanesT + pad + (H - 2 * pad - lanesT - bh * k) / 2 - b.y0 * k;
      const v = { k, tx: lanesL ? lanesL + pad - b.x0 * k + Math.max(0, (W - 2 * pad - lanesL - bw * k) / 2) : tx, ty: lanesT ? lanesT + pad - b.y0 * k : ty };
      S.fitK = tall ? Math.min(k, (H - 2 * pad) / bh) : k; if (apply) { S.k = v.k; S.tx = v.tx; S.ty = v.ty; applyView(); S.userZoom = false; }
      return v;
    }

    // a rank taller than the block folds more sub-flows, quietest first, until the busiest rank fits
    function fitFold() {
      const H = viewEl.clientHeight || 500, W = viewEl.clientWidth || 900, cap = Math.max(6, Math.floor((o.orient === "tb" ? W / 140 : H / 44) * 1.25));
      S.fan = Math.min(FAN, cap);
      if (!S.M.groups.size || o.fitFold === false) return;
      const imp = new Map(); S.M.nodes.forEach((n) => { if (n.group == null) return; const g = String(n.group), s = n.status ? STATUS[n.status].sev : 0; imp.set(g, Math.max(imp.get(g) || 0, s >= 3 ? s : 0, n.weight || 0)); });
      for (let guard = 0; guard < 60; guard++) {
        const V = visible(S.M, S), id = new Map(V.nodes.map((n, i) => [n.id, i])), deg = V.nodes.map(() => 0), rk = V.nodes.map(() => 0), out = V.nodes.map(() => []);
        V.edges.forEach((e) => { if (e.source === e.target) return; out[id.get(e.source)].push(id.get(e.target)); deg[id.get(e.target)]++; });
        const q = deg.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0); for (let k = 0; k < q.length; k++) out[q[k]].forEach((t) => { rk[t] = Math.max(rk[t], rk[q[k]] + 1); if (!--deg[t]) q.push(t); });
        const cnt = new Map(); rk.forEach((r) => cnt.set(r, (cnt.get(r) || 0) + 1));
        const top = Math.max(...cnt.values()); if (top <= cap) return;
        const busy = [...cnt.keys()].find((r) => cnt.get(r) === top), inBusy = new Set(V.nodes.filter((n, i) => rk[i] === busy && n.group != null && n.kind !== "group").map((n) => String(n.group)));
        const next = [...inBusy].filter((g) => !S.folded.has(g)).sort((a, b) => (imp.get(a) || 0) - (imp.get(b) || 0))[0];
        if (next == null) return; S.folded.add(next);
      }
    }

    /* ---------- render (first time, after data, folds or orientation change) ---------- */
    S.uid = Math.random().toString(36).slice(2, 7);
    function render(o2 = {}) {
      const first = !S.lay;
      if (first && !S.fitPass) { S.M = model(o.data || { nodes: [], edges: [] });
        // how many cards the block can show readably: about one per 22,000 px² at full size
        const lim = typeof o.limit === "number" ? o.limit : clamp(Math.round(((viewEl.clientWidth || 900) * (viewEl.clientHeight || 500)) / 22000), 12, 64);
        autoFold(S.M, S, lim); fitFold(); }
      S.V = visible(S.M, S);
      const deg = new Map(); S.V.edges.forEach((e) => { deg.set(e.source + "o", (deg.get(e.source + "o") || 0) + 1); deg.set(e.target + "i", (deg.get(e.target + "i") || 0) + 1); });
      S.compact = o.compact ?? (S.V.nodes.length > 48 || Math.max(0, ...deg.values()) > 9);
      S.total = view === "decision" ? Math.max(0, ...S.V.nodes.filter((n) => n.count != null).map((n) => (S.V.edges.some((e) => e.target === n.id) ? 0 : n.count))) : 0;
      const keep = new Set(S.V.nodes.map((n) => n.id));
      const leaving = [];
      S.nodeEl.forEach((d, id) => { if (!keep.has(id)) { leaving.push([id, d]); S.nodeEl.delete(id); } });
      S.lanesOff = !!o.lanes && o.responsive !== false && (viewEl.clientWidth || 900) < 440;
      S.V.nodes.forEach((n) => makeNode(n));
      measure();
      const ch = chooseOrient();
      // the first view must read: while its step names would show under 11 screen px, fold the next quietest open sub-flow
      if (first && o.fitFold !== false && (S.fitPass || 0) < 12) {
        const open = [...new Set(S.V.nodes.filter((n) => n.group != null && n.kind !== "group" && n.kind !== "more").map((n) => String(n.group)))];
        // an open sub-flow's frame adds 12 px padding round it and a 24 px title above; the note line saying what is
        // folded takes its height from the block first
        S.lay = ch.lay; note(ch.why); S.lay = null; const fr = open.length ? [24, 48] : [0, 0], L0 = ch.lay, nl = viewEl.querySelector(".fl-n .fl-nl");
        const est = fitOf({ lr: L0.lr, w: L0.w + (L0.lr ? fr[0] : fr[1]), h: L0.h + (L0.lr ? fr[1] : fr[0]) }, viewEl.clientWidth || 900, viewEl.clientHeight || 500);
        const minK = o.minZoom || Math.min(1, 11 / ((nl && parseFloat(getComputedStyle(nl).fontSize)) || 12.5)) - 0.005;
        if (est < minK && open.length) {
          const sev = (n) => (n.status && STATUS[n.status].sev >= 3 ? STATUS[n.status].sev : 0), of = (g) => S.M.nodes.filter((n) => String(n.group) === g);
          const imp = (g) => of(g).reduce((m, n) => Math.max(m, sev(n), n.weight || 0), 0), live = (g) => of(g).filter((n) => sev(n)).length;
          const size = (g) => S.V.nodes.filter((n) => String(n.group) === g).length;
          open.sort((a, b) => imp(a) - imp(b) || live(a) - live(b) || size(b) - size(a)); S.folded.add(open[0]); S.fitPass = (S.fitPass || 0) + 1;
          leaving.forEach(([, d]) => { d.remove(); d.__hit && d.__hit.remove(); });
          return render(o2);
        }
      }
      S.lay = ch.lay; S.orient = ch.orient; S.why = ch.why;
      const prevPos = S.pos, target = positions(S.lay);
      S.moved.forEach((id) => { if (!target.has(id)) S.moved.delete(id); else if (prevPos.has(id) && !o2.reset) { const p = prevPos.get(id), t = target.get(id); t.x = p.x; t.y = p.y; } });
      if (o2.reset) S.moved.clear();
      widthSetup();
      S.dropEls && S.dropEls.forEach((D) => D.chip.remove());
      buildEdges(); buildDrops();
      note(ch.why);
      legend(); tools();
      if (first || reduced() || o2.instant) {
        S.pos = target; applyAll(); drawEdges(); drawHulls(); leaving.forEach(([, d]) => { d.remove(); d.__hit && d.__hit.remove(); });
        S.V.nodes.forEach((n) => (S.nodeEl.get(n.id).__new = false));
        fitView(!S.userZoom || first);
        if (first && o.intro && !reduced()) intro();
        refreshLit();
        return;
      }
      glide(prevPos, target, leaving, o2.from);
    }
    // positions glide; edges, hulls and drop-offs follow every frame
    function glide(prev, target, leaving, from) {
      const start = new Map();
      target.forEach((t, id) => { let p = prev.get(id);
        if (!p && from) { const f = typeof from === "function" ? from(id) : from; if (f) p = { x: f.x + (f.w - t.w) / 2, y: f.y + (f.h - t.h) / 2, w: t.w, h: t.h }; }
        if (!p) { const d = S.nodeEl.get(id); d.classList.add("fl-bloom"); setTimeout(() => d.classList.remove("fl-bloom"), 700); p = t; }
        start.set(id, Object.assign({}, p, { w: t.w, h: t.h })); });
      leaving.forEach(([id, d]) => { d.classList.add("fl-leave"); d.__hit && d.__hit.remove(); setTimeout(() => d.remove(), 360); });
      S.V.nodes.forEach((n) => (S.nodeEl.get(n.id).__new = false));
      const v0 = { k: S.k, tx: S.tx, ty: S.ty };
      S.pos = new Map(target); const v1 = S.userZoom ? v0 : fitView(false);
      S.pos = new Map(start);
      const t0 = performance.now(), dur = 560;
      cancelAnimationFrame(S.gl);
      gE.style.opacity = 0.35;
      const step = (now) => {
        const p = clamp((now - t0) / dur, 0, 1), e = EASE(p);
        target.forEach((t, id) => { const a = start.get(id); S.pos.set(id, { x: a.x + (t.x - a.x) * e, y: a.y + (t.y - a.y) * e, w: t.w, h: t.h }); });
        S.k = v0.k + (v1.k - v0.k) * e; S.tx = v0.tx + (v1.tx - v0.tx) * e; S.ty = v0.ty + (v1.ty - v0.ty) * e;
        applyAll(); applyView(); drawEdges(p < 1); drawHulls();
        gE.style.opacity = 0.35 + 0.65 * e;
        if (p < 1) S.gl = requestAnimationFrame(step); else { gE.style.opacity = ""; refreshLit(); }
      };
      S.gl = requestAnimationFrame(step);
    }

    /* ---------- the first view: edges draw in along the flow, cards bloom as they are reached ---------- */
    function intro() {
      const go = () => {
        const order = rankOrder(), n = order.length, total = clamp(500 + n * 30, 800, 1700);
        const at = new Map(order.map((id, i) => [id, (S.lay.nodes.get(id).rank / Math.max(1, maxRank())) * total * 0.7]));
        // while a card blooms, its own opacity transition is held (fl-intro): one animation owns the property at a time
        order.forEach((id) => { const d = S.nodeEl.get(id); d.classList.add("fl-intro");
          d.animate([{ opacity: 0, transform: d.style.transform + " scale(.92)" }, { opacity: 1, transform: d.style.transform }], { duration: 420, delay: at.get(id), easing: "cubic-bezier(.22,.8,.24,1)", fill: "backwards" })
            .finished.then(() => d.classList.remove("fl-intro"), () => d.classList.remove("fl-intro")); });
        S.edgeEl.forEach((E, id) => { const r = S.routes.get(id); if (!r) return; const len = E.p.getTotalLength(); const dl = at.get(E.e.source) + 180;
          E.p.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: 520, delay: dl, easing: "cubic-bezier(.22,.8,.24,1)", fill: "backwards" });
          if (E.arrow) E.arrow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: dl + 420, fill: "backwards" });
          if (E.lab) E.lab.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: dl + 380, fill: "backwards" }); });
        S.dropEls && S.dropEls.forEach((D, id) => { D.chip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: at.get(id) + 520, fill: "backwards" }); D.p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: at.get(id) + 400, fill: "backwards" }); });
      };
      if (!("IntersectionObserver" in root)) return go();
      // hold the entrance until the block is on screen
      S.nodeEl.forEach((d) => (d.style.opacity = 0)); gE.style.opacity = 0; gL.style.opacity = 0;
      const io = new IntersectionObserver((es) => { if (!es.some((x) => x.isIntersecting)) return; io.disconnect(); S.nodeEl.forEach((d) => (d.style.opacity = "")); gE.style.opacity = ""; gL.style.opacity = ""; go(); }, { threshold: 0.15 });
      io.observe(viewEl); S.io = io;
    }
    const maxRank = () => Math.max(0, ...[...S.lay.nodes.values()].map((q) => q.rank));
    function rankOrder() {
      const ids = S.V.nodes.map((n) => n.id);
      const tOf = (id) => { const n = S.V.nodes.find((x) => x.id === id); return n.t ?? null; };
      const allT = ids.every((id) => tOf(id) != null);
      return ids.sort((a, b) => (allT ? tOf(a) - tOf(b) : 0) || S.lay.nodes.get(a).rank - S.lay.nodes.get(b).rank || S.lay.nodes.get(a).comp - S.lay.nodes.get(b).comp || S.lay.nodes.get(a).cc - S.lay.nodes.get(b).cc);
    }

    /* ---------- legend, tools, note ---------- */
    function legend() {
      // one status on every step (a method diagram where all "passed") says nothing: no dots, no legend entry
      const sts = new Set(), steps = S.V.nodes.flatMap((n) => (n.kind === "group" ? n.members : [n])); steps.forEach((m) => m.status && sts.add(m.status));
      const one = sts.size === 1 && steps.every((m) => m.status); el.classList.toggle("fl-1st", one);
      const lg = $(".fl-legend"); if (!o.legend) { lg.innerHTML = ""; return; }
      const items = [];
      const cats = new Map(); S.V.nodes.forEach((n) => { const i = catI(n); if (i != null) cats.set(n.cat, i); });
      const catLabel = (id) => { const c = (S.M.data.cats || []).find((x) => x.id === id); if (c) return L(c.label); const ln = S.M.lanes && S.M.lanes.find((l) => l.id === id); return ln ? L(ln.label) : String(id); };
      if (cats.size > 1 && (!o.lanes || S.lanesOff)) cats.forEach((i, id) => items.push(`<span class="fl-li" data-cat="${esc(id)}"><i class="fl-sw sl-sw" style="--c:${catCol(i)}"></i>${esc(catLabel(id))}</span>`));
      if (!one) Object.keys(STATUS).filter((s) => sts.has(s)).forEach((s) => { const c = S.V.nodes.filter((n) => n.status === s && n.kind !== "group").length + S.V.nodes.filter((n) => n.kind === "group").reduce((a, g) => a + g.members.filter((m) => m.status === s).length, 0);
        items.push(`<span class="fl-li" data-st="${s}"><i class="fl-st" data-s="${s}"></i>${esc(SL(s))} <b>${c}</b></span>`); });
      if (S.M.kinds) Object.entries(S.M.kinds).forEach(([k, v]) => { if (!S.V.edges.some((e) => e.kind === k)) return; const sh = kindShape(k);
        items.push(`<span class="fl-li" data-kind="${esc(k)}"><svg class="fl-lsw" viewBox="0 0 22 10">${sh ? `<path class="fl-lsw-d fl-lsw-n" d="M2,5H20"/><path class="fl-kg" transform="translate(11,5)" d="${glyphPath(sh, 3.4)}"/>` : `<path d="M2,5H20" style="stroke:${kindColOf(k) || "var(--accent-fill)"}"${v.tentative ? ' class="fl-lsw-d"' : ""}/>`}</svg>${esc(L(v.label))}</span>`); });
      if (S.V.edges.some((e) => e.tentative) && !(S.M.kinds && Object.values(S.M.kinds).some((v) => v.tentative))) items.push(`<span class="fl-li fixed"><svg class="fl-lsw" viewBox="0 0 22 10"><path class="fl-lsw-d" d="M2,5H20"/></svg>${tx("inferred", "推断")}</span>`);
      if (S.routes && [...S.V.edges].some((e) => S.lay.nodes.get(e.target).rank < S.lay.nodes.get(e.source).rank && e.source !== e.target)) items.push(`<span class="fl-li fixed"><svg class="fl-lsw" viewBox="0 0 22 12"><path d="M18,2V6Q18,10 14,10H8Q4,10 4,6V3" style="stroke:var(--fl-edge)"/></svg>${tx("goes back", "返回")}</span>`);
      // what a node's colour means (its stage) and what its dot means (its status) are two keys, read apart
      const grp = (sel, k) => { const g = items.filter((x) => x.includes(sel)); return g.length ? `<span class="fl-lg" data-legend="${k}">${g.join("")}</span>` : ""; };
      lg.innerHTML = grp('data-cat="', "colour") + grp('data-st="', "status") + items.filter((x) => !x.includes('data-cat="') && !x.includes('data-st="')).join("");
      lg.querySelectorAll(".fl-li:not(.fixed)").forEach((li) => {
        const ids = () => S.V.nodes.filter((n) => (li.dataset.cat != null ? String(n.cat) === li.dataset.cat : li.dataset.st ? n.status === li.dataset.st || (n.kind === "group" && n.members.some((m) => m.status === li.dataset.st)) : false)).map((n) => n.id);
        const eids = () => (li.dataset.kind ? S.V.edges.filter((e) => e.kind === li.dataset.kind) : []);
        li.onpointerenter = () => { if (S.lock) return; const n = new Set(ids()), es = new Set(eids().map((e) => e.id)); eids().forEach((e) => { n.add(e.source); n.add(e.target); }); preview(n, es); };
        li.onpointerleave = () => { if (!S.lock) preview(null); };
        li.onclick = () => { const n = new Set(ids()), es = new Set(eids().map((e) => e.id)); eids().forEach((e) => { n.add(e.source); n.add(e.target); }); lockSet(n, es, null); };
      });
    }
    const HOUSE = { fit: "fit", play: "play", pause: "pause", first: "step-back", last: "step" };
    const icon0 = { fit: '<svg viewBox="0 0 24 24"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>', play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>', first: '<svg viewBox="0 0 24 24"><path d="M6 5v14M18 6l-8.5 6 8.5 6z"/></svg>', last: '<svg viewBox="0 0 24 24"><path d="M18 5v14M6 6l8.5 6L6 18z"/></svg>' };
    const icon = Object.fromEntries(Object.entries(icon0).map(([k, v]) => [k, (window.Icons && Icons.bare && Icons.bare(HOUSE[k])) || v]));
    const spdIc = (window.Icons && Icons.bare && Icons.bare("gauge")) || '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 16a7.5 7.5 0 1 1 15 0M12 16l4-5"/></svg>';
    function tools() {
      const t = $(".fl-tools"); const parts = [];
      if (S.M.groups.size) parts.push(`<button type="button" class="fl-tb fl-tbw js-fold">${S.folded.size ? tx("Expand all", "全部展开") : tx("Fold all", "全部折叠")}</button>`);
      if (S.moved.size) parts.push(`<button type="button" class="fl-tb fl-tbw js-reset">${tx("Reset positions", "复位")}</button>`);
      if (o.zoom) parts.push(`<div class="fl-zoom"><button type="button" class="fl-tb js-zo" aria-label="${tx("Zoom out", "缩小")}">−</button><span class="fl-zr">${Math.round(S.k * 100)}%</span><button type="button" class="fl-tb js-zi" aria-label="${tx("Zoom in", "放大")}">+</button><button type="button" class="fl-tb js-fit" title="${tx("Fit", "适应")}">${icon.fit}</button></div>`);
      t.innerHTML = parts.join("");
      if (textCtl) { textCtl.relabel(); t.prepend(textCtl); }
      const on = (s, f) => { const b = t.querySelector(s); if (b) b.onclick = f; };
      on(".js-fold", () => { if (S.folded.size) { S.folded.clear(); render(); } else { S.M.groups.forEach((g) => S.folded.add(g.id)); render(); } });
      on(".js-reset", () => render({ reset: true }));
      on(".js-zo", () => zoomAt(S.k / 1.25)); on(".js-zi", () => zoomAt(S.k * 1.25)); on(".js-fit", () => { S.fitAll = true; animView(fitView(false)); });
      if (replayOn() && !$(".fl-bar").children.length) bar();
    }
    const textCtl = RS && (o.textSwitch ?? o.replay !== false) ? RS.control({ value: detail, lang: () => (isZh() ? "zh" : "en"), onChange: (v) => setDetail(v) }) : null;
    function setDetail(v) { detail = RS ? RS.level(v) : "rich"; if (RS) RS.set(dKey, detail); el.classList.remove("fl-d-rich", "fl-d-summary", "fl-d-title"); el.classList.add("fl-d-" + detail); if (textCtl && textCtl.value() !== detail) textCtl.setValue(detail); S.V.nodes.forEach(makeNode); render(); }
    function note(why) {
      const parts = [];
      if (why === "narrowLanes") parts.push(tx("Narrow block: one column top to bottom, each step tagged with its role; scroll inside it for the rest.", "区块较窄：改为从上到下的一列，每一步标出角色；在框内滚动查看其余部分。"));
      if (why === "narrow" && !S.readable) parts.push(tx("Narrow block: the flow runs top to bottom; scroll inside it for the rest.", "区块较窄：流程改为从上到下；在框内滚动查看其余部分。"));
      if (S.readable) parts.push(tx(`Shown at ${Math.round(S.readable * 100)}% from the start so the names stay readable: drag to pan, or press Fit (top right) to see the whole flow.`, `为保证名称可读，从起点按 ${Math.round(S.readable * 100)}% 显示：拖动可平移，点右上角“适应”可看完整流程。`));
      if (why === "wide") parts.push(tx("Wide block: the flow runs left to right.", "区块较宽：流程改为从左到右。"));
      const fc = [...S.folded].filter((g) => S.V.nodes.some((n) => n.id === "g:" + g)).length;
      if (fc) parts.push(tx(fc === 1 ? "1 finished or quiet sub-flow is folded; click it to open it." : `${fc} finished or quiet sub-flows are folded; click one to open it.`, `${fc} 个已完成或不重要的子流程已折叠；点击展开。`));
      const mo = S.V.nodes.filter((n) => n.kind === "more"); if (mo.length) parts.push(tx(`Wide fan-out: ${mo.reduce((s, n) => s + n.members.length, 0)} quiet branches folded into "+ more".`, `分支太多：${mo.reduce((s, n) => s + n.members.length, 0)} 个次要分支收进了“另外 n 个”。`));
      if (S.lay.comps.length > 1) parts.push(tx(`${S.lay.comps.length} separate parts, stacked.`, `${S.lay.comps.length} 个互不相连的部分，上下排列。`));
      if (S.hiddenLabels) parts.push(tx(S.hiddenLabels === 1 ? "1 count has no clear spot; it shows when you point at its line." : `${S.hiddenLabels} counts have no clear spot; they show when you point at their line.`, `${S.hiddenLabels} 个数字没有空位显示；指向它的连线时出现。`));
      if (o.notes) parts.push(...o.notes.map(L));
      $(".fl-note").innerHTML = parts.map((p) => `<span>${esc(p)}</span>`).join("");
    }

    /* ---------- zoom and pan ---------- */
    function zoomAt(k, cx, cy) {
      const W = viewEl.clientWidth, H = viewEl.clientHeight; cx = cx ?? W / 2; cy = cy ?? H / 2; k = window.Gesture ? window.Gesture.zoomTo(k, 1) : clamp(k, 0.25, 3);
      const sx = (cx - S.tx) / S.k, sy = (cy - S.ty) / S.k; S.k = k; S.tx = cx - sx * k; S.ty = cy - sy * k; S.userZoom = true; applyView();
    }
    function animView(v) { const v0 = { k: S.k, tx: S.tx, ty: S.ty }, t0 = performance.now(); if (reduced()) { Object.assign(S, v); applyView(); S.userZoom = false; return; }
      const st = (now) => { const p = clamp((now - t0) / 420, 0, 1), e = EASE(p); S.k = v0.k + (v.k - v0.k) * e; S.tx = v0.tx + (v.tx - v0.tx) * e; S.ty = v0.ty + (v.ty - v0.ty) * e; applyView(); if (p < 1) requestAnimationFrame(st); else S.userZoom = false; }; requestAnimationFrame(st); }
    /* by hand (templates/effects/gesture.js): once the flow is clicked or focused, the wheel zooms about the pointer
       (sideways scrolls pan; at either end of Gesture.ZOOM the wheel goes back to the page), + − zoom, 0 / Esc / a double-click on
       the background fit; a flick on the background coasts. Cards keep the place they are dragged to (Reset positions) */
    const GK = window.Gesture; let stopCoast = () => {};
    if (GK) GK.surface(viewEl, { kind: "pan", key: "flow", pinch: true, active: () => !!o.zoom,
      wheel: (d) => { if (!o.zoom) return false; stopCoast(); const r = viewEl.getBoundingClientRect();
        if (!d.zoom && Math.abs(d.dx) > Math.abs(d.dy)) { S.tx -= d.dx; applyView(); return true; }
        if (!d.zoom && GK.zoomEnd(S.k, d.dy)) return false;
        zoomAt(S.k * Math.exp(-d.dy * 0.0022), d.x - r.left, d.y - r.top); return true; },
      keys: (name) => { if (!o.zoom || (name !== "in" && name !== "out")) return false; zoomAt(name === "in" ? S.k * 1.25 : S.k / 1.25); return true; },
      reset: () => { stopCoast(); S.fitAll = true; animView(fitView(false)); }, away: () => !!S.userZoom,
      dbl: (e) => !nodeOf(e.target) && !edgeOf(e.target) && !e.target.closest(".fl-tools, .fl-bar, button") });
    viewEl.addEventListener("wheel", (e) => {
      // the hand surface above has taken it (an engaged flow, a pinch)
      if (!o.zoom || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = viewEl.getBoundingClientRect(); zoomAt(S.k * Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top); return; }
      // zoomed in past the fit: the wheel pans; otherwise the page scrolls
      if (S.k > (S.fitK || 1) * 1.04) {
        // at either end the page takes the wheel again
        const b = bounds(), H = viewEl.clientHeight, W = viewEl.clientWidth, span = (a, z) => [Math.min(a, z), Math.max(a, z)];
        const [ylo, yhi] = span(22 - b.y0 * S.k, H - 22 - b.y1 * S.k), [xlo, xhi] = span(22 - b.x0 * S.k, W - 22 - b.x1 * S.k);
        const ty = clamp(S.ty - e.deltaY, ylo, yhi), tx = clamp(S.tx - e.deltaX, xlo, xhi);
        if (Math.abs(ty - S.ty) < 0.5 && Math.abs(tx - S.tx) < 0.5) return;
        e.preventDefault(); S.tx = tx; S.ty = ty; applyView(); }
    }, { passive: false });

    /* ---------- pointer: hover previews, click locks, drag moves, empty click returns ---------- */
    const nodeOf = (t) => t.closest && t.closest(".fl-hitbox, .fl-n");
    const setHov = (id) => { if (S.hovEl) S.hovEl.classList.remove("fl-hov"); S.hovEl = id ? S.nodeEl.get(id) : null; if (S.hovEl) S.hovEl.classList.add("fl-hov"); };
    const edgeOf = (t) => { const g = t.closest && (t.closest(".fl-e") || t.closest(".fl-el")); return g && (g.__e || (g.querySelector(".fl-hit") || {}).__e); };
    let drag = null;
    viewEl.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest(".fl-hb")) return;
      const n = nodeOf(e.target), id = n && n.dataset.k;
      stopCoast(); drag = { id, x: e.clientX, y: e.clientY, moved: false, tx: S.tx, ty: S.ty, p: id && S.pos.get(id) ? Object.assign({}, S.pos.get(id)) : null, edge: edgeOf(e.target), drop: e.target.closest(".fl-drop"), smp: [[performance.now(), e.clientX, e.clientY]] };
      viewEl.setPointerCapture(e.pointerId);
    });
    viewEl.addEventListener("pointermove", (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        if (!drag.moved) { drag.moved = true; card.hide(); if (drag.id) S.nodeEl.get(drag.id).classList.add("fl-drag"); else viewEl.classList.add("fl-panning"); }
        if (drag.id && o.drag) { const q = S.pos.get(drag.id); q.x = drag.p.x + dx / S.k; q.y = drag.p.y + dy / S.k; S.moved.add(drag.id); applyNode(drag.id); if (!drag.raf) { const id = drag.id; drag.raf = requestAnimationFrame(() => { if (drag) drag.raf = 0; drawEdges(false, new Set([id])); drawHulls(); if (S.lock) { cancelAnimationFrame(S.tr); gT.innerHTML = ""; } }); } }
        else if (!drag.id) { S.tx = drag.tx + dx; S.ty = drag.ty + dy; applyView(); const now = performance.now(); drag.smp.push([now, e.clientX, e.clientY]); while (drag.smp.length > 2 && now - drag.smp[0][0] > 100) drag.smp.shift(); }
        return;
      }
      const n = nodeOf(e.target), ed = !n && edgeOf(e.target), dp = !n && e.target.closest(".fl-drop");
      if (n) { const id = n.dataset.k; if (S.hover !== id) { S.hover = id; setHov(id); if (!S.lock) preview(neigh(id)); } card.show(nodeCard(S.V.nodes.find((x) => x.id === id)), e); }
      else if (ed) { if (S.hover !== "e:" + ed.id) { S.hover = "e:" + ed.id; setHov(null); if (!S.lock) preview(new Set([ed.source, ed.target]), new Set([ed.id])); } card.show(edgeCard(ed), e); }
      else if (dp) { card.show(dropCard(dp.__n), e); }
      else if (S.hover) { S.hover = null; setHov(null); card.hide(); if (!S.lock) preview(null); }
    });
    viewEl.addEventListener("pointerleave", () => { if (drag) return; S.hover = null; setHov(null); card.hide(); if (!S.lock) preview(null); });
    viewEl.addEventListener("pointerup", (e) => {
      const d = drag; drag = null; if (!d) return;
      viewEl.classList.remove("fl-panning");
      if (d.moved) { if (d.id) { S.nodeEl.get(d.id).classList.remove("fl-drag"); settleDrop(d.id); drawEdges(); drawHulls(); tools(); if (S.lock) trace(); }
        // a flick on the background keeps the flow moving and slows (none under reduced motion)
        else if (GK && !GK.reduced()) { const a = d.smp[0], q = d.smp[d.smp.length - 1], dt = (q[0] - a[0]) / 1000;
          if (dt > 0.01 && performance.now() - q[0] < 60) stopCoast = GK.coast((q[1] - a[1]) / dt, (q[2] - a[2]) / dt, (dx, dy) => { S.tx += dx; S.ty += dy; applyView(); }); }
        return; }
      if (d.id) { const n = S.V.nodes.find((x) => x.id === d.id);
        if (n.kind === "group") { expand(n.groupId); return; }
        if (n.kind === "more") { S.moreOpen.add(n.src); render({ from: S.pos.get(n.id) }); return; }
        lockNode(d.id); return; }
      if (d.edge) { lockSet(new Set([d.edge.source, d.edge.target]), new Set([d.edge.id]), null, edgeCard(d.edge), e); return; }
      clearLock();
    });
    // a dropped card never rests on another
    function settleDrop(id) {
      const q = S.pos.get(id);
      for (let it = 0; it < 8; it++) { let hit = null; S.pos.forEach((p, k) => { if (k === id || hit) return; if (q.x < p.x + p.w + 8 && q.x + q.w + 8 > p.x && q.y < p.y + p.h + 8 && q.y + q.h + 8 > p.y) hit = p; }); if (!hit) break;
        const dy1 = hit.y + hit.h + 10 - q.y, dy2 = q.y + q.h + 10 - hit.y; q.y += dy1 < dy2 ? dy1 : -dy2; }
      applyNode(id);
    }
    viewEl.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { if (S.lock) { clearLock(); e.stopPropagation(); } return; }
      const ord = rankOrder(); if (!ord.length) return;
      const cur = S.lock && S.lock.id ? ord.indexOf(S.lock.id) : -1;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); lockNode(ord[Math.min(ord.length - 1, cur + 1)]); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); lockNode(ord[Math.max(0, cur - 1)]); }
      else if (e.key === "Home") { e.preventDefault(); lockNode(ord[0]); } else if (e.key === "End") { e.preventDefault(); lockNode(ord[ord.length - 1]); }
      else if (e.key === " " && replayOn()) { e.preventDefault(); togglePlay(); }
    });

    function neigh(id) { const s = new Set([id]); S.V.edges.forEach((e) => { if (e.source === id) s.add(e.target); if (e.target === id) s.add(e.source); }); return s; }
    function lineage(id) {
      const up = new Set([id]), dn = new Set([id]), es = new Set();
      const walk = (start, dir, seen) => { const q = [start]; while (q.length) { const c = q.shift(); S.V.edges.forEach((e) => { const a = dir ? e.source : e.target, b = dir ? e.target : e.source; if (a === c) { es.add(e.id); if (!seen.has(b)) { seen.add(b); q.push(b); } } }); } };
      walk(id, true, dn); walk(id, false, up);
      return { ids: new Set([...up, ...dn]), es };
    }
    function preview(ids, es) {
      el.classList.toggle("fl-previewing", !!ids);
      S.nodeEl.forEach((d, id) => d.classList.toggle("fl-pv", !!ids && ids.has(id)));
      S.edgeEl.forEach((E, id) => { const on = !!ids && (es ? es.has(id) : ids.has(E.e.source) && ids.has(E.e.target) && (S.hover && !S.hover.startsWith("e:") ? E.e.source === S.hover || E.e.target === S.hover : true)); E.g.classList.toggle("fl-pv", on); if (E.lab) E.lab.classList.toggle("fl-pv", on); });
    }
    function lockNode(id) {
      const lin = lineage(id); const n = S.V.nodes.find((x) => x.id === id);
      lockSet(lin.ids, lin.es, id, nodeCard(n), S.nodeEl.get(id));
    }
    function lockSet(ids, es, id, html, at) {
      if (S.pin) { const p = S.pin; S.pin = null; p.close(); }
      S.lock = { ids, es, id };
      el.classList.add("fl-locked"); preview(null);
      refreshLit();
      if (html && at) S.pin = card.pin(html, at, () => { if (S.pin) { S.pin = null; clearLock(true); } });
      if (id) { const d = S.nodeEl.get(id); d.classList.remove("fl-pop"); void d.offsetWidth; d.classList.add("fl-pop"); }
      trace();
      if (o.onSelect) o.onSelect(id ? S.V.nodes.find((x) => x.id === id) : null);
    }
    function clearLock(fromPin) {
      if (!S.lock) return; S.lock = null; el.classList.remove("fl-locked");
      if (S.pin && !fromPin) { const p = S.pin; S.pin = null; p.close(); }
      refreshLit(); trace();
      if (o.onSelect) o.onSelect(null);
    }
    function refreshLit() {
      const L0 = S.lock;
      S.nodeEl.forEach((d, id) => { d.classList.toggle("fl-lit", !!L0 && L0.ids.has(id)); d.classList.toggle("fl-sel", !!L0 && L0.id === id); });
      S.edgeEl.forEach((E, id) => { const on = !!L0 && L0.es.has(id); E.g.classList.toggle("fl-lit", on); if (E.lab) E.lab.classList.toggle("fl-lit", on); });
      S.dropEls && S.dropEls.forEach((D, id) => D.chip.classList.toggle("fl-lit", !!L0 && L0.ids.has(id)));
      if (S.rp !== -1) replayPaint(false);
    }
    // a click traces its lineage with small dots that travel the lit edges, source → target; nothing else moves
    function trace() {
      cancelAnimationFrame(S.tr); gT.innerHTML = "";
      if (!S.lock || reduced() || o.trace === false) return;
      // points every 3 px, read once: sampling the path every frame is far too slow
      const list = [...S.lock.es].slice(0, 24).map((id) => S.edgeEl.get(id)).filter(Boolean).map((E) => { const len = E.p.getTotalLength(), n = Math.max(2, Math.ceil(len / 3)), tab = new Float32Array(2 * n + 2);
        for (let i = 0; i <= n; i++) { const q = E.p.getPointAtLength((len * i) / n); tab[2 * i] = q.x; tab[2 * i + 1] = q.y; }
        const c = sv("circle", { r: 2.6, class: "fl-dot" }, gT); const col = E.p.style.stroke; if (col && !col.startsWith("url")) c.style.fill = col; return { len, n, tab, c, off: Math.random() * len }; });
      let last = 0;
      const tick = (now) => { if (!S.lock || S.destroyed) return; if (last && now - last < 33) { S.tr = requestAnimationFrame(tick); return; } const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now;
        list.forEach((t) => { t.off = (t.off + dt * 46) % Math.max(1, t.len); const i = Math.min(t.n, Math.round((t.off / t.len) * t.n)); t.c.setAttribute("cx", f1(t.tab[2 * i])); t.c.setAttribute("cy", f1(t.tab[2 * i + 1])); t.c.setAttribute("opacity", f1(Math.min(1, t.off / 14, (t.len - t.off) / 14))); });
        S.tr = requestAnimationFrame(tick); };
      S.tr = requestAnimationFrame(tick);
    }

    /* ---------- cards ---------- */
    function nodeCard(n) {
      if (!n) return "";
      const rows = [];
      if (n.status) rows.push([null, tx("Status", "状态"), SL(n.status)]);
      if (n.kind === "group") { rows.push([null, tx("Steps", "步骤"), String(n.members.length)]); if (n.status) rows.push([null, tx("Done", "完成"), `${n.done} / ${n.members.length}`]); const bad = n.members.filter((m) => m.status === "failed" || m.status === "blocked"); if (bad.length) rows.push([null, tx("Needs attention", "需要处理"), bad.slice(0, 3).map((m) => L(m.label)).join(", ") + (bad.length > 3 ? " …" : "")]); }
      if (n.kind === "more") rows.push([null, tx("Folded", "已折叠"), n.members.slice(0, 4).map((m) => L(m.label)).join(", ") + " …"]);
      if (view === "stages") { const inn = n.in ?? n.count; if (inn != null) rows.push([null, tx("In", "进入"), num(inn)]); if (n.out != null) rows.push([null, tx("Passed on", "传到下一步"), `${num(n.out)} (${pct(n.out, inn)})`]); const dv = dropOf(n); if (dv > 0) rows.push([null, tx("Dropped", "流失"), num(dv)]); }
      else if (n.count != null) rows.push([null, view === "decision" ? tx("Items", "条目") : tx("Count", "数量"), num(n.count) + (S.total && view === "decision" ? ` (${pct(n.count, S.total)})` : "")]);
      if (n.dur != null) rows.push([null, tx("Duration", "耗时"), fmtDur(n.dur)]);
      if (n.lane != null && S.M.lanes) { const l = S.M.lanes.find((x) => x.id === n.lane); rows.push([null, tx("Who", "谁"), l ? L(l.label) : String(n.lane)]); }
      if (n.meta) Object.entries(n.meta).forEach(([k, v]) => rows.push([null, k, L(v)]));
      const ins = S.V.edges.filter((e) => e.target === n.id).length, outs = S.V.edges.filter((e) => e.source === n.id).length;
      if (n.kind !== "group" && n.kind !== "more" && (ins || outs) && view !== "stages") rows.push([null, tx("Links", "连线"), tx(`${ins} in · ${outs} out`, `进 ${ins} · 出 ${outs}`)]);
      return tipHTML(L(n.label), rows, n.sub ? L(n.sub) : null) + (n.text ? `<p class="fl-tp">${esc(L(n.text))}</p>` : "") + (n.reason ? `<p class="fl-tp fl-why">${esc(L(n.reason))}</p>` : "");
    }
    function edgeCard(e) {
      const a = S.V.nodes.find((n) => n.id === e.source), b = S.V.nodes.find((n) => n.id === e.target), rows = [];
      if (e.value != null) rows.push([null, view === "states" ? tx("Transitions", "次数") : tx("Items", "条目"), num(e.value) + (view === "stages" && (a.out ?? a.in) ? ` (${pct(e.value, a.in ?? a.count)})` : "")]);
      if (e.kind && S.M.kinds && S.M.kinds[e.kind]) rows.push([null, tx("Kind", "类型"), L(S.M.kinds[e.kind].label)]);
      if (e.label && o.edgeLabels !== "label") rows.push([null, tx("Branch", "分支"), L(e.label)]);
      if (e.tentative) rows.push([null, tx("Certainty", "确定性"), tx("inferred, not recorded", "推断的，没有记录")]);
      if (e.dur != null) rows.push([null, tx("Median wait", "等待中位数"), fmtDur(e.dur)]);
      const r = S.routes.get(e.id); if (r && r.kind === "back") rows.push([null, tx("Direction", "方向"), tx("goes back to an earlier step", "回到前面的步骤")]);
      return tipHTML(`${L(a.label)} → ${L(b.label)}`, rows);
    }
    function dropCard(n) {
      const v = dropOf(n), rows = [[null, tx("Dropped here", "在此流失"), `${num(v)} (${pct(v, n.in ?? n.count)})`]];
      if (n.reasons) n.reasons.forEach((r) => rows.push([null, L(r.label), num(r.n)]));
      return tipHTML(tx(`Dropped at ${L(n.label)}`, `在「${L(n.label)}」流失`), rows);
    }

    /* ---------- fold and expand sub-flows ---------- */
    function fold(g) { if (!S.M.groups.has(g) && !S.M.nodes.some((n) => String(n.group) === g)) return;
      const ids = S.M.nodes.filter((n) => String(n.group) === g).map((n) => n.id).filter((id) => S.pos.has(id));
      let cx = 0, cy = 0; ids.forEach((id) => { const q = S.pos.get(id); cx += q.x + q.w / 2; cy += q.y + q.h / 2; }); cx /= ids.length || 1; cy /= ids.length || 1;
      S.folded.add(g); if (S.lock) clearLock(); render({ from: { x: cx - 60, y: cy - 20, w: 120, h: 40 } }); }
    function expand(g) { const from = S.pos.get("g:" + g); S.folded.delete(g); if (S.lock) clearLock(); render({ from }); }

    /* ---------- replay: from a blank canvas, steps arrive in order and each line draws once both its ends are there ---------- */
    // S.rp: -1 the full figure, BLANK nothing yet, i ≥ 0 steps 0..i drawn
    const BLANK = -2, spdTxt = (v) => (v < 1 ? v.toFixed(2).replace(/0$/, "") : v.toFixed(v < 10 ? 1 : 0)) + "×";
    S.speed = clamp(RS ? RS.get("flows.speed", 1.6) : 1.6, 0.25, 16);
    function bar() {
      const b = $(".fl-bar");
      b.innerHTML = `<button type="button" class="fl-tb js-first" aria-label="${tx("Blank canvas", "空白画布")}">${icon.first}</button><button type="button" class="fl-tb fl-play js-play" aria-label="${tx("Play", "播放")}">${icon.play}</button><button type="button" class="fl-tb js-last" aria-label="${tx("The full figure", "完整的图")}">${icon.last}</button><input type="range" class="fl-scrub" min="-1" value="0" aria-label="${tx("Move through the replay", "在回放中前后移动")}"><span class="fl-rpn"></span><span class="fl-rpl"></span>`
        + `<label class="rs-spd" title="${tx("Replay speed: drag (0.25 to 16 steps per second)", "回放速度：拖动调整（每秒 0.25 到 16 步）")}">${spdIc}<input type="range" min="0" max="1" step="0.001" value="${(Math.log(S.speed / 0.25) / Math.log(64)).toFixed(3)}"><output>${spdTxt(S.speed)}</output></label>`;
      b.querySelector(".js-play").onclick = togglePlay;
      b.querySelector(".js-first").onclick = () => { stopPlay(); setStep(BLANK); };
      b.querySelector(".js-last").onclick = () => { stopPlay(); setStep(-1); };
      b.querySelector(".fl-scrub").oninput = (e) => { const v = +e.target.value; stopPlay(); setStep(v < 0 ? BLANK : v >= S.order.length - 1 ? -1 : v); };
      b.querySelector(".rs-spd input").oninput = (e) => { S.speed = 0.25 * Math.pow(64, +e.target.value); if (RS) RS.set("flows.speed", S.speed); b.querySelector(".rs-spd output").textContent = spdTxt(S.speed); };
      updBar();
    }
    function updBar() { const b = $(".fl-bar"); if (!b.children.length) return; const n = rankOrder().length; const sc = b.querySelector(".fl-scrub"); sc.max = Math.max(0, n - 1); sc.value = S.rp === -1 ? n - 1 : S.rp === BLANK ? -1 : S.rp;
      // the replay moves card by card; where folded sub-flows hold several steps each, the end says both counts
      const steps = S.V.nodes.reduce((a, x) => a + (x.kind === "group" && x.members ? x.members.length : 1), 0);
      b.querySelector(".fl-rpn").textContent = S.rp === -1
        ? (steps === n ? tx(`all ${n} steps`, `全部 ${n} 步`) : tx(`all ${n} cards · ${steps} steps`, `全部 ${n} 张卡片 · ${steps} 步`))
        : `${S.rp === BLANK ? 0 : S.rp + 1} / ${n}`;
      const cur = S.rp >= 0 && S.order ? S.V.nodes.find((x) => x.id === S.order[S.rp]) : null; b.querySelector(".fl-rpl").textContent = cur ? L(cur.label) : "";
      b.querySelector(".js-play").innerHTML = S.playing ? icon.pause : icon.play; }
    function setStep(i) { S.order = rankOrder(); S.rp = i; replayPaint(true); updBar(); }
    function replayPaint(anim) {
      const on = S.rp !== -1, move = anim && !reduced(); el.classList.toggle("fl-replaying", on);
      const idx = new Map((S.order || []).map((id, i) => [id, i]));
      S.nodeEl.forEach((d, id) => { const i = idx.get(id) ?? 0, fut = on && i > S.rp, was = d.classList.contains("fl-fut"); d.classList.toggle("fl-fut", fut);
        if (!fut && was && move && RS) RS.enter(d); d.classList.toggle("fl-now", on && i === S.rp); });
      S.edgeEl.forEach((E) => { const a = idx.get(E.e.source) ?? 0, b = idx.get(E.e.target) ?? 0, seen = !on || (Math.max(a, b) <= S.rp); const was = !E.g.classList.contains("fl-fut");
        E.g.classList.toggle("fl-fut", !seen); if (E.lab) E.lab.classList.toggle("fl-fut", !seen);
        if (seen && !was && move) { const len = E.p.getTotalLength(); E.p.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: 460, delay: 120, easing: "cubic-bezier(.22,.8,.24,1)", fill: "backwards" }); if (E.lab && RS) RS.label(E.lab, { delay: 520 }); } });
      S.dropEls && S.dropEls.forEach((D, id) => { const i = idx.get(id) ?? 0; D.chip.classList.toggle("fl-fut", on && i > S.rp); D.p.classList.toggle("fl-fut", on && i > S.rp); });
    }
    function togglePlay() { if (S.playing) return stopPlay(); S.order = rankOrder(); if (S.rp === -1 || S.rp >= S.order.length - 1) setStep(BLANK); S.playing = true; updBar();
      const tick = () => { if (!el.isConnected || !S.playing) return stopPlay(); if (S.rp >= S.order.length - 1) { stopPlay(); setStep(-1); return; } setStep(S.rp === BLANK ? 0 : S.rp + 1); S.timer = setTimeout(tick, 1000 / S.speed); };
      S.timer = setTimeout(tick, 280); }
    function stopPlay() { clearTimeout(S.timer); S.playing = false; updBar(); }

    /* ---------- resize: refit live, lay out again when the shape changes ---------- */
    let rzT = 0, lastW = 0, lastH = 0;
    const ro = new ResizeObserver(() => {
      const W = viewEl.clientWidth, H = viewEl.clientHeight; if (!W || !H || (W === lastW && H === lastH)) return; lastW = W; lastH = H;
      if (!S.lay) { if (usable()) render(); return; }
      if (!S.userZoom) fitView(true);
      clearTimeout(rzT); rzT = setTimeout(() => { if (S.destroyed) return; const ch = chooseOrient(); if (ch.orient !== S.orient || (ch.lay.wrapKey || "") !== (S.lay.wrapKey || "") || Math.abs((ch.lay.w || 0) - (S.lay.w || 0)) > 24) render(); }, 140);
    });

    /* ---------- live updates ---------- */
    function update(id, patch) {
      if (!S.M || !S.lay) return;
      const n = S.M.byId.get(String(id)); if (!n) return;
      const before = { status: n.status, label: L(n.label), in: n.in, out: n.out, count: n.count, dur: n.dur };
      Object.assign(n, patch);
      const vid = S.V.rep.get(n.id); const vn = S.V.nodes.find((x) => x.id === vid);
      if (vn && vn.kind === "group") { S.V = visible(S.M, S); }
      const d = S.nodeEl.get(vid); if (!d) return;
      const sizeChange = L(n.label) !== before.label || (view === "stages" && (n.in !== before.in || n.out !== before.out));
      if (sizeChange) { render(); return; }
      makeNode(S.V.nodes.find((x) => x.id === vid));
      if (patch.status && patch.status !== before.status && !reduced()) { d.classList.remove("fl-ripple"); void d.offsetWidth; d.classList.add("fl-ripple"); }
      refreshLit(); legend();
    }

    const api = {
      el, get view() { return view; }, get orient() { return S.orient; }, state: S,
      set(data) { o.data = data; S.lay = null; S.fitPass = 0; S.pos = new Map(); S.moved.clear(); S.folded.clear(); S.moreOpen.clear(); S.nodeEl.forEach((d) => { d.remove(); d.__hit && d.__hit.remove(); }); S.nodeEl.clear(); clearLock(); if (usable()) render(); },
      update, select(id) { if (id == null) clearLock(); else lockNode(String(S.V.rep.get(String(id)) || id)); }, clear: () => clearLock(),
      fold, expand, foldAll() { S.M.groups.forEach((g) => S.folded.add(g.id)); render(); }, expandAll() { S.folded.clear(); render(); },
      replay() { stopPlay(); setStep(-1); togglePlay(); }, step: setStep, blank: () => { stopPlay(); setStep(BLANK); },
      detail(v) { if (v == null) return detail; setDetail(v); }, fit: () => { S.fitAll = true; animView(fitView(false)); }, relayout: () => render(),
      intro, layout: () => S.lay, positions: () => S.pos, routes: () => S.routes,
      destroy() { S.destroyed = true; ro.disconnect(); stopPlay(); cancelAnimationFrame(S.gl); cancelAnimationFrame(S.tr); if (S.io) S.io.disconnect(); if (S.pin) S.pin.close(); card.hide(); el.remove(); },
    };
    el.__flows = api;
    // lay out once the block has its real size (a panel may still be opening): every first-view decision depends on it
    const usable = () => viewEl.clientWidth >= 160 && viewEl.clientHeight >= 100;
    if (usable()) render();
    lastW = viewEl.clientWidth; lastH = viewEl.clientHeight;
    ro.observe(viewEl);
    return api;
  };

  /* ---------------------------------------------------------------- describe / fits / suggest / fromShape */
  Flows.describe = function (data) {
    const M = model(data), n = M.nodes.length, e = M.edges.length;
    const out = new Map(); M.edges.forEach((x) => out.set(x.source, (out.get(x.source) || 0) + 1));
    const S0 = { folded: new Set(), moreOpen: new Set() }, V = visible(M, S0);
    const ids = new Set(); let back = 0;
    try { const lay = layoutGraph(V.nodes.map((x) => Object.assign(x, { w: 120, h: 40 })) && V, { orient: "lr", gapR: 60, gapC: 20 }); back = lay.back.size; ids.add(lay.comps.length); } catch (err) { /* stats only */ }
    const labels = M.nodes.map((x) => L(x.label));
    return { nodes: n, edges: e, maxFan: Math.max(0, ...out.values()), selfLoops: M.edges.filter((x) => x.source === x.target).length, cycles: back,
      parts: [...ids][0] || 1, stageCounts: M.nodes.some((x) => x.in != null), counts: M.edges.some((x) => x.value != null) || M.nodes.some((x) => x.in != null || x.count != null), drops: M.nodes.some((x) => x.drop != null || (x.in != null && x.out != null && x.in > x.out)),
      lanes: !!M.lanes || M.nodes.some((x) => x.lane != null), status: M.nodes.some((x) => x.status), groups: M.groups.size,
      questions: M.nodes.some((x) => x.kind === "question"), labelMax: Math.max(0, ...labels.map((s) => s.length)), cjk: labels.some(hasCJK) };
  };
  const W = (en, zh) => ({ en, zh });
  Flows.fits = function (view, s) {
    if (!s.nodes) return { ok: false, score: 0, why: W("no steps", "没有步骤") };
    switch (view) {
      case "stages": return s.stageCounts && s.cycles === 0 && s.nodes <= 14 ? { ok: true, score: s.drops ? 10 : 7, why: W("a pipeline with counts: in, out and where items drop", "带计数的流水线：进入、流出和流失的位置") } : { ok: false, score: 1, why: s.cycles ? W("items loop back; use a state machine", "条目会回流；用状态机") : s.nodes > 14 ? W("more than ~14 stages; group them or use the DAG", "超过约 14 个阶段；分组或用 DAG") : W("no counts to show", "没有计数") };
      case "states": return s.cycles || s.selfLoops ? { ok: true, score: 9, why: W("statuses that move back and forth, with transition counts", "状态来回变化，带转移次数") } : { ok: s.nodes <= 20, score: 3, why: W("no transitions go back; a DAG or stage flow reads more simply", "没有回退的转移；DAG 或阶段流程更简单") };
      case "lanes": return s.lanes ? { ok: true, score: 9, why: W("each step has an owner: hand-offs between roles are the point", "每一步都有负责人：重点是角色之间的交接") } : { ok: false, score: 0, why: W("steps have no lane (role, team or system)", "步骤没有泳道（角色、团队或系统）") };
      case "decision": return s.questions ? { ok: true, score: 9, why: W("questions with branches and outcomes", "带分支和结果的判断问题") } : { ok: false, score: 1, why: W("no question nodes", "没有判断节点") };
      default: return s.nodes <= 400 ? { ok: true, score: s.status ? 8 : 6, why: s.nodes > 64 ? W("large: quiet sub-flows fold so the first view fits", "较大：不重要的子流程会折叠，首屏放得下") : W("steps that depend on each other", "互相依赖的步骤") } : { ok: false, score: 2, why: W("over ~400 steps: a network cloud or an adjacency matrix reads better", "超过约 400 步：网络云或邻接矩阵更好读") };
    }
  };
  Flows.suggest = function (data) { const s = Flows.describe(data); const best = ["decision", "lanes", "states", "stages", "dag"].map((v) => ({ v, f: Flows.fits(v, s) })).filter((x) => x.f.ok).sort((a, b) => b.f.score - a.f.score)[0]; return best ? { view: best.v, why: best.f.why } : { view: "dag", why: W("steps and links", "步骤和连线") }; };
  // shapes (notes/dataviews-shapes.md): network (nodes, edges), flow (rows: source, target, value), process (rows with
  // id, label, lane, status, after / parent, count) — the envelope's own nodes / edges win when present
  Flows.fromShape = function (view, env) {
    const r = env.roles || {}, rows = env.rows || [];
    if (env.nodes && env.edges) return { view, data: { title: env.title, nodes: env.nodes.map((n) => Object.assign({ cat: n.group }, n)), edges: env.edges.map((e) => Object.assign({ kind: e.type }, e)), lanes: env.lanes, groups: env.groups } };
    if (r.source && r.target) {
      const ids = new Map(); const node = (v) => { if (!ids.has(v)) ids.set(v, { id: String(v), label: String(v) }); return ids.get(v); };
      const edges = rows.map((x) => { node(x[r.source]); node(x[r.target]); return { source: String(x[r.source]), target: String(x[r.target]), value: r.value ? x[r.value] : null }; });
      if (view === "stages") { const ins = new Map(), outs = new Map(); edges.forEach((e) => { outs.set(e.source, (outs.get(e.source) || 0) + (e.value || 0)); ins.set(e.target, (ins.get(e.target) || 0) + (e.value || 0)); }); ids.forEach((n, id) => { n.in = ins.get(id) ?? outs.get(id); n.out = outs.get(id) ?? n.in; }); }
      return { view, data: { title: env.title, nodes: [...ids.values()], edges } };
    }
    const id = r.id || r.item || "id", nodes = rows.map((x, i) => ({ id: String(x[id] ?? i), label: x[r.label || "label"], lane: r.lane ? x[r.lane] : undefined, status: x[r.status || "status"], count: r.value ? x[r.value] : undefined, cat: r.category ? x[r.category] : undefined, group: r.group ? x[r.group] : undefined }));
    const after = r.after || r.parent, edges = [];
    if (after) rows.forEach((x, i) => { const p = x[after]; (Array.isArray(p) ? p : p != null ? [p] : []).forEach((s) => edges.push({ source: String(s), target: nodes[i].id })); });
    else nodes.forEach((n, i) => { if (i) edges.push({ source: nodes[i - 1].id, target: n.id }); });
    return { view, data: { title: env.title, nodes, edges, lanes: r.lane ? [...new Set(nodes.map((n) => n.lane))].map((l) => ({ id: l, label: l })) : undefined } };
  };
  Flows.fitsShape = function (view, env) { const d = Flows.fromShape(view, env).data; return Flows.fits(view, Flows.describe(d)); };

  root.Flows = Flows;
})(window);
