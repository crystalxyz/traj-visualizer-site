/* Slim charts: sets, networks and time spans, on charts-core.js (+ charts-dist.js / charts-rel.js helpers) —
   UpSet plot (sets and memberships), network graph (nodes and typed edges; an adjacency matrix past a density),
   Gantt / event timeline (events with a start and an end). Options: README-dist-rel.md ("Sets, networks, time spans"). */
(function () {
  "use strict";
  const C = window.Charts;
  if (!C || !C.dist) throw new Error("charts-sets-graph-time.js needs charts-core.js and charts-dist.js first");
  const { el, esc, clamp } = C;
  const D = C.dist, { tl, acc } = D;
  const L = (v) => C.label(v);
  const f2 = (v) => +(+v).toFixed(2);
  const dark = () => document.documentElement.dataset.theme === "dark";
  // hues that carry no other meaning (never the verdict green, amber or rose): iris, turquoise, sky, peony, lemon, lime, orchid
  const NV = ["var(--ch-2)", "var(--ch-4)", "var(--ch-7)", "var(--ch-5)", "var(--ch-6)", "var(--ch-8)", "var(--rc-orchid)"];

  /* ================================================================ UpSet: sets and memberships
     Columns are exact intersections (items in exactly these sets), sorted by size, bars on top; the dot matrix below
     says which sets each column is; set sizes are bars on the left, growing leftward from the names. Hover a column to
     read it, hover a set to light every column it is in, click a column to select its items (onSelect lists them).
     Cases: 3 sets (≤ 7 columns, each named in full); 6 sets; 12 sets (columns past the block's width fold into
     "+ n smaller combinations"); long set names cut to the name column with the full name on hover.
     spec: data [{ item, sets: [...] }] (item / sets: field names or functions), sets (order), maxCols, minCount, onSelect(items) */
  const typeUpset = {
    defaults: { grid: "none", legend: false, minW: 380, minH: 240 },
    draw(c) {
      const spec = c.spec, itf = acc(spec.item, (d) => d.item), stf = acc(spec.sets, (d) => d.sets), rows = (c.data || []).filter((d) => Array.isArray(stf(d)));
      if (!rows.length) { c.empty("No memberships to show yet", "还没有可显示的归属"); return; }
      const size = new Map(); rows.forEach((d) => stf(d).forEach((s) => size.set(s, (size.get(s) || 0) + 1)));
      const sets = spec.setOrder || [...size.keys()].sort((a, b) => size.get(b) - size.get(a)), idx = new Map(sets.map((s, i) => [s, i]));
      const combos = new Map(); rows.forEach((d) => { const ks = [...new Set(stf(d))].filter((s) => idx.has(s)).sort((a, b) => idx.get(a) - idx.get(b)), k = ks.join("\u0001"); if (!combos.has(k)) combos.set(k, { sets: ks, items: [] }); combos.get(k).items.push(d); });
      let cols = [...combos.values()].filter((x) => x.items.length >= (spec.minCount || 1)).sort((a, b) => b.items.length - a.items.length || a.sets.length - b.sets.length);
      // the name column takes a set's whole name, up to 30 % of the block (then two lines, then a cut)
      const nameW = Math.min(Math.max(170, c.W * 0.3), Math.max(60, ...sets.map((s) => C.measure(L(s), "500 12px Inter")))) + 12, setBarW = clamp(c.W * 0.14, 50, 120);
      c.setMargins({ t: 10, b: 8, l: setBarW + nameW, r: 12 });
      const colW = clamp(c.w / Math.max(1, cols.length), 14, 30), maxCols = spec.maxCols || Math.max(3, Math.floor(c.w / 18));
      let rest = null; if (cols.length > maxCols) { const r = cols.slice(maxCols - 1); rest = { n: r.length, items: r.flatMap((x) => x.items) }; cols = cols.slice(0, maxCols - 1); }
      const nC = cols.length + (rest ? 1 : 0), cw = Math.min(30, c.w / nC), rowH = clamp((c.h * 0.48) / sets.length, 13, 26), mTop = c.h - rowH * sets.length, barH = mTop - 22;
      const yMax = Math.max(...cols.map((x) => x.items.length), rest ? 0 : 1), sy = (v) => (v / yMax) * barH, col = spec.color ? C.semColor(spec.color) : "var(--accent-fill)", N = rows.length, key = D.keyOf(c);
      const chart = c.chart, sel = chart.selection;
      /* colorBy (a field): one more dimension — every column's bar and every set's bar split into stacked segments by that
         field's values in series hues, with the key in the top-left corner (the empty space above the set sizes). With
         one colour the corner holds the reading summary instead: how many items, how many carry two or more sets, the
         largest exact combination and the items in no set — the overview a dashboard reader wants before the columns. */
      const cbf = spec.colorBy ? acc(spec.colorBy) : null, cv = cbf ? (spec.colorOrder || [...new Set(rows.map((d) => String(cbf(d))))]) : [], cCol = (i) => c.color(i);
      const split = (items) => cv.map((v) => items.filter((d) => String(cbf(d)) === v).length);
      const segs = (x0, yBase, w, h, items, dir, parent) => { const tot = items.length || 1; let acc2 = 0; split(items).forEach((n, vi) => { if (!n) return; const hh = (n / tot) * h, first = acc2 === 0, last = acc2 + n === items.length;
        const d = dir === "left" ? C.barPath(x0 + w - (acc2 / tot) * w - (n / tot) * w, yBase, (n / tot) * w, h2(yBase), { r: last ? C.barR(h2(yBase)) : 0, ends: "end", dir: "left" }) : C.barPath(x0, yBase - (acc2 / tot) * h - hh, w, hh, { r: last ? C.barR(w) : 0, ends: "end", dir: "up" });
        el("path", { d, class: "c2-ubar seg", style: `fill:${c.barFill(C.color ? cCol(vi) : col, dir === "left" ? "left" : "up")}` }, parent); acc2 += n; }); };
      let h2 = () => 0;
      // set rows: a soft band on every other row, the name, the set-size bar to the left
      const smax = Math.max(...size.values());
      sets.forEach((s, i) => { const y = mTop + i * rowH;
        if (i % 2 === 0) el("rect", { x: -nameW + 4, y: f2(y), width: f2(c.w + nameW - 4), height: f2(rowH), rx: 6, class: "c2-uband" }, c.under);
        const g = el("g", { class: "c2-uset", "data-set": s }, c.labels);
        const ls = C.wrapLines(L(s), nameW - 14, "500 12px Inter", rowH >= 24 ? 2 : 1), t = c.text(-10, y + rowH / 2, ls.length > 1 ? "" : ls[0], { cls: "ch-tk ch-tk-cat", anchor: "end", baseline: "central", parent: g });
        if (ls.length > 1) ls.forEach((p, j) => el("tspan", { x: -10, dy: j ? 13 : -6.5, text: p }, t));
        if (ls.join(" ") !== L(s)) el("title", { text: L(s) }, t);
        const bw = (size.get(s) / smax) * (setBarW - 34), bh = Math.min(12, rowH * 0.6);
        const b = c.bar(g, { x: -nameW - bw, y: y + (rowH - bh) / 2, w: bw, h: bh, dir: "left", color: col, cls: "c2-ubar set", fill: cbf ? "transparent" : null, delay: Math.min(400, i * 40), dur: 600 });
        if (cbf) { h2 = () => bh; segs(-nameW - bw, y + (rowH - bh) / 2, bw, bh, rows.filter((d) => stf(d).includes(s)), "left", g); }
        c.text(-nameW - bw - 5, y + rowH / 2, C.fmt(size.get(s)), { cls: "ch-note", anchor: "end", baseline: "central", parent: g });
        c.mark(b, { label: `${L(s)} ${size.get(s)}`, tip: () => C.tipHTML(L(s), [[col, C.t("Items in this set", "这个集合的条目"), C.fmt(size.get(s)), true], [null, C.t("Share of all items", "占全部条目"), `${Math.round((size.get(s) / N) * 100)}%`]]) + tl(C.t("Hover lights every column that includes it", "悬停会点亮包含它的每一列")) });
        g.addEventListener("pointerenter", () => { if (c.chart.pinState) return; c.svg.classList.add("c2-ulit"); c.marks.querySelectorAll(".c2-ucol").forEach((x) => x.classList.toggle("on", x.dataset.sets.split("\u0001").includes(s))); });
        g.addEventListener("pointerleave", () => { if (c.chart.pinState) return; c.svg.classList.remove("c2-ulit"); c.marks.querySelectorAll(".c2-ucol.on").forEach((x) => x.classList.remove("on")); });
      });
      c.text(-nameW - 4, mTop - 8, C.t("Set size", "集合大小"), { cls: "ch-note", anchor: "end" });
      c.text(-10, 4, C.t("Items in exactly these sets →", "恰好属于这些集合的条目 →"), { cls: "ch-note", anchor: "end", baseline: "hanging" });
      const cx0 = -nameW - setBarW + 4, cg = el("g", { class: "c2-ucorner" }, c.labels), lineH = 17, room = mTop - 30;
      if (cbf) { c.text(cx0, 26, L(spec.colorLabel) || C.t("Colour", "颜色"), { cls: "ch-at", parent: cg });
        cv.forEach((v, vi) => { if (44 + vi * lineH > room) return; const y = 44 + vi * lineH; el("rect", { x: cx0, y: y - 5, width: 10, height: 10, rx: 3, style: `fill:${cCol(vi)}` }, cg); c.text(cx0 + 16, y, `${L(v)}  ${C.fmt(rows.filter((d) => String(cbf(d)) === v).length)}`, { cls: "ch-note", baseline: "central", parent: cg }); }); }
      else if (room > 60) { const multi = rows.filter((d) => new Set(stf(d)).size >= 2).length, none = rows.filter((d) => !stf(d).length).length, topC = cols.find((x) => x.sets.length);
        const L1 = [[C.fmt(N), C.t("items", "个条目")], [`${Math.round((multi / N) * 100)}%`, C.t("in two or more sets", "属于两个以上集合")], topC ? [C.fmt(topC.items.length), C.t(`largest: ${topC.sets.map(L).join(" ∩ ")}${topC.sets.length < sets.length ? " only" : ""}`, `最大：${topC.sets.map(L).join(" ∩ ")}${topC.sets.length < sets.length ? "（仅）" : ""}`)] : null, none ? [C.fmt(none), C.t("in no set", "不属于任何集合")] : null].filter(Boolean);
        L1.forEach(([big, small], i) => { const y = 18 + i * 38; if (y + 18 > room) return; c.text(cx0, y, big, { cls: "c2-ubig", baseline: "hanging", parent: cg }); c.text(cx0, y + 20, C.fit(small, nameW + setBarW - 30, "500 11px Inter"), { cls: "ch-note", baseline: "hanging", parent: cg }); }); }
      const all = cols.map((x) => ({ ...x, k: x.sets.join("\u0001") })).concat(rest ? [{ sets: [], items: rest.items, k: "_rest", rest: rest.n }] : []);
      all.forEach((x, ci) => {
        const cx = ci * cw + cw / 2, n = x.items.length, h = Math.max(3, sy(Math.min(n, yMax))), bw = Math.min(18, cw * 0.62);
        const g = el("g", { class: "c2-ucol" + (x.rest ? " rest" : ""), "data-sets": x.sets.join("\u0001") }, c.marks);
        el("rect", { x: f2(ci * cw + 1), y: 0, width: f2(cw - 2), height: f2(c.h), rx: 6, class: "c2-uhit" }, g);
        const bar = c.bar(g, { x: cx - bw / 2, y: mTop - 14 - h, w: bw, h, dir: "up", color: col, cls: "c2-ubar", fill: cbf ? "transparent" : null, dur: 600, delay: Math.min(500, ci * 30) });
        if (cbf) { const sg = el("g", null, g); segs(cx - bw / 2, mTop - 14, bw, h, x.items, "up", sg); c.reveal(sg, { dir: "y", dur: 600, delay: Math.min(500, ci * 30) }); }
        if (cw >= 22 || n === yMax) c.text(cx, mTop - 18 - h, C.fmt(n), { cls: "ch-val", anchor: "middle", parent: g });
        if (x.rest) { c.text(cx, mTop + rowH * sets.length / 2, "…", { cls: "ch-tk", anchor: "middle", baseline: "central", parent: g }); }
        else {
          const ys = x.sets.map((s) => mTop + idx.get(s) * rowH + rowH / 2);
          if (ys.length > 1) el("line", { x1: f2(cx), x2: f2(cx), y1: f2(Math.min(...ys)), y2: f2(Math.max(...ys)), class: "c2-ulink", style: `stroke:${col}` }, g);
          sets.forEach((s, i) => { const uy = mTop + i * rowH + rowH / 2, ur = clamp(Math.min(cw, rowH) * 0.26, 3, 6);
            if (x.sets.includes(s)) C.pointMark(g, cx, uy, { r: ur / 1.14, color: col, defs: c.defs }); else el("circle", { cx: f2(cx), cy: f2(uy), r: f2(ur), class: "c2-udot" }, g); });
        }
        const name = x.rest ? C.t(`${x.rest} smaller combinations`, `另 ${x.rest} 种较小的组合`) : x.sets.length ? x.sets.map(L).join(" ∩ ") + (x.sets.length < sets.length ? C.t(" only", "（仅这些）") : "") : C.t("In no set", "不属于任何集合");
        c.mark(g, { label: `${name}: ${n}`, tip: () => C.tipHTML(name, [[col, C.t("Items", "条目数"), C.fmt(n), true], [null, C.t("Share of all items", "占全部条目"), `${((n / N) * 100).toFixed(n / N < 0.1 ? 1 : 0)}%`]].concat(cbf ? split(x.items).map((k, vi) => [cCol(vi), L(cv[vi]), C.fmt(k)]) : [])) + tl(C.t("Click to select these items", "点击选中这些条目")),
          onClick: () => { const ks = x.items.map((d) => String(key(d) ?? itf(d))); const same = sel.source === "upset" && sel.label === `${name} · ${n}`; if (same) sel.clear(); else sel.set(ks, { source: "upset", label: `${name} · ${n}` }); if (spec.onSelect) spec.onSelect(same ? null : { name, items: x.items }); } });
        if (sel.source === "upset" && sel.label === `${name} · ${n}`) g.classList.add("picked");
      });
      if (!chart._c2usel) { chart._c2usel = chart.selection.on(() => chart.el.isConnected && chart.draw("redraw")); }
    },
    csv: (chart) => { const sp = chart.spec, stf = acc(sp.sets, (d) => d.sets), m = new Map(); (chart.data || []).forEach((d) => { const k = [...new Set(stf(d) || [])].sort().join(" & "); m.set(k, (m.get(k) || 0) + 1); }); return [["sets", "items"], ...[...m].sort((a, b) => b[1] - a[1])]; },
  };
  C.register("upset", typeUpset);

  /* ================================================================ network graph: nodes and typed edges
     A force layout runs to rest before the first paint (no jiggling on screen); nodes start grouped by cluster so they
     settle quickly. Edges are soft curves coloured by type (legend with counts); nodes are sized by degree and coloured by
     cluster (the given group, or communities found by label propagation). Hover a node: its neighbours and edges light,
     the rest fade. Drag a node: it moves and its edges follow. Ctrl / ⌘ + wheel zooms about the pointer; drag the
     background to pan; double-click resets the view.
     Cases: ~20 nodes (every node named); ~200 (the best-connected named, the rest on hover); past 300 nodes or an edge
     density over ~6% a node-link drawing is a hairball, so it draws an adjacency matrix ordered by cluster and says so.
     Use it for "what connects to what" without stages or time; a result built from producers in stages is a lineage
     graph (§11); relations between items ordered in time are the relation timeline (templates/relation-timeline/).
     spec: nodes [{ id, label, group }], edges [{ source, target, type, value }], types: { type: { label, color } }, layout: "auto" | "graph" | "matrix" */
  function communities(ids, edges) {
    const lab = new Map(ids.map((id) => [id, id])), nb = new Map(ids.map((id) => [id, []]));
    edges.forEach((e) => { if (nb.has(e.source) && nb.has(e.target)) { nb.get(e.source).push(e.target); nb.get(e.target).push(e.source); } });
    for (let it = 0; it < 12; it++) { let changed = false; ids.forEach((id) => { const cnt = new Map(); nb.get(id).forEach((m) => cnt.set(lab.get(m), (cnt.get(lab.get(m)) || 0) + 1)); if (!cnt.size) return; let best = lab.get(id), bc = -1; cnt.forEach((v, k) => { if (v > bc || (v === bc && k < best)) { bc = v; best = k; } }); if (best !== lab.get(id)) { lab.set(id, best); changed = true; } }); if (!changed) break; }
    return lab;
  }
  function settle(nodes, edges, W, H) {
    const n = nodes.length, byId = new Map(nodes.map((d, i) => [d.id, i])), E = edges.map((e) => [byId.get(e.source), byId.get(e.target)]).filter(([a, b]) => a != null && b != null && a !== b);
    const groups = [...new Set(nodes.map((d) => d.cluster))], gi = new Map(groups.map((g, i) => [g, i])), k = Math.sqrt((W * H) / Math.max(1, n)) * 0.9;
    // start each cluster on its own spot of a circle, so clusters don't have to untangle
    nodes.forEach((d, i) => { const a = (2 * Math.PI * gi.get(d.cluster)) / groups.length, r = Math.min(W, H) * (groups.length > 1 ? 0.28 : 0), j = (i * 2.399) % (2 * Math.PI); d.x = W / 2 + Math.cos(a) * r + Math.cos(j) * k * 0.6; d.y = H / 2 + Math.sin(a) * r + Math.sin(j) * k * 0.6; });
    let t = Math.min(W, H) / 8; const iters = n > 150 ? 220 : 300;
    for (let it = 0; it < iters; it++) {
      const dx = new Float64Array(n), dy = new Float64Array(n);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { let x = nodes[i].x - nodes[j].x, y = nodes[i].y - nodes[j].y, d2 = x * x + y * y + 0.01; const f = (k * k) / d2; x *= f; y *= f; dx[i] += x; dy[i] += y; dx[j] -= x; dy[j] -= y; }
      E.forEach(([a, b]) => { const x = nodes[a].x - nodes[b].x, y = nodes[a].y - nodes[b].y, d = Math.sqrt(x * x + y * y) + 0.01, f = d / k; dx[a] -= x * f * 0.9; dy[a] -= y * f * 0.9; dx[b] += x * f * 0.9; dy[b] += y * f * 0.9; });
      for (let i = 0; i < n; i++) { dx[i] += (W / 2 - nodes[i].x) * 0.02 * k / 10; dy[i] += (H / 2 - nodes[i].y) * 0.02 * k / 10; const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 1, m = Math.min(d, t); nodes[i].x += (dx[i] / d) * m; nodes[i].y += (dy[i] / d) * m; }
      t *= 0.985;
    }
    // fit into the box by the middle 92% of nodes (a few loose nodes would otherwise squeeze the rest), each axis on
    // its own scale, loose nodes held at the edge
    const q = (a, p) => { const s2 = a.slice().sort((u, v) => u - v); return s2[Math.round(p * (s2.length - 1))]; };
    const xs = nodes.map((d) => d.x), ys = nodes.map((d) => d.y), x0 = q(xs, 0.04), x1 = q(xs, 0.96), y0 = q(ys, 0.04), y1 = q(ys, 0.96), m = 34;
    nodes.forEach((d) => { d.x = clamp(m + ((d.x - x0) / (x1 - x0 || 1)) * (W - 2 * m), 14, W - 14); d.y = clamp(m * 0.7 + ((d.y - y0) / (y1 - y0 || 1)) * (H - 1.4 * m), 12, H - 12); });
  }
  const typeNetwork = {
    defaults: { grid: "none", minW: 300, minH: 260 },
    draw(c) {
      const spec = c.spec, chart = c.chart, data = c.data && !Array.isArray(c.data) ? c.data : {}, nodesIn = spec.nodes || data.nodes || [], edgesIn = spec.edges || data.edges || [];
      if (!nodesIn.length) { c.legend([]); c.empty("No nodes to show yet", "还没有可显示的节点"); return; }
      const ids = nodesIn.map((d) => d.id), idset = new Set(ids), edges = edgesIn.filter((e) => idset.has(e.source) && idset.has(e.target) && e.source !== e.target);
      const n = ids.length, density = n > 1 ? edges.length / ((n * (n - 1)) / 2) : 0, nebula = spec.layout === "nebula" || (!spec.layout || spec.layout === "auto") && n > 300, matrix = !nebula && (spec.layout === "matrix" || (spec.layout !== "graph" && n > 40 && density > 0.06));
      const comm = nodesIn.some((d) => d.group != null) ? null : communities(ids, edges), clusterOf = (d) => (d.group != null ? d.group : comm.get(d.id));
      const clusters = [...new Set(nodesIn.map(clusterOf))], cCol = (k) => NV[clusters.indexOf(k) % NV.length];
      const types = [...new Set(edges.map((e) => e.type || "link"))], T = spec.types || {}, tCol = (t) => (T[t] && T[t].color ? C.semColor(T[t].color) : NV[(types.indexOf(t) + 1) % NV.length]), tLab = (t) => (T[t] && T[t].label ? L(T[t].label) : String(t));
      const deg = new Map(ids.map((id) => [id, 0])); edges.forEach((e) => { deg.set(e.source, deg.get(e.source) + 1); deg.set(e.target, deg.get(e.target) + 1); });
      const nb = new Map(ids.map((id) => [id, new Set()])); edges.forEach((e) => { nb.get(e.source).add(e.target); nb.get(e.target).add(e.source); });
      const labOf = (d) => L(d.label ?? d.id);
      c.legend(types.length > 1 ? types.map((t) => ({ key: "t:" + t, label: tLab(t), count: edges.filter((e) => (e.type || "link") === t).length, color: tCol(t), shape: "line" })) : [], { mode: "pin" });
      if (nebula) {
        /* Past ~300 nodes single lines are a hairball: a nebula instead. Each cluster is a soft cloud (a radial shade in
           its hue, as large as its share of the nodes) with its nodes as faint specks; the links between two clusters are
           one soft band, as thick as how many links run between them; links inside a cluster are the cloud itself.
           Hover a cloud or a band for its counts. layout: "graph" or "matrix" draws the other ways. */
        c.setMargins({ t: 30, b: 6, l: 6, r: 6 }); c.legend([]);
        const K = clusters.map((k) => ({ k, ids: nodesIn.filter((d) => clusterOf(d) === k).map((d) => d.id) })).sort((a, b) => b.ids.length - a.ids.length);
        const ci = new Map(); K.forEach((q, i) => q.ids.forEach((id) => ci.set(id, i)));
        const between = new Map(), inside = new Array(K.length).fill(0);
        edges.forEach((e) => { const a = ci.get(e.source), b = ci.get(e.target); if (a === b) inside[a]++; else { const kk = a < b ? `${a}|${b}` : `${b}|${a}`; between.set(kk, (between.get(kk) || 0) + 1); } });
        // cloud centres on a golden-angle spiral, biggest in the middle, radius ∝ √ nodes; then pushed apart a little
        const area = c.w * c.h * 0.5, unit = Math.sqrt(area / (Math.PI * n));
        K.forEach((q, i) => { const a = i * 2.399, rr = i ? Math.sqrt(i / K.length) * Math.min(c.w, c.h) * 0.42 : 0; q.R = Math.max(10, Math.sqrt(q.ids.length) * unit); q.x = c.w / 2 + Math.cos(a) * rr * (c.w / Math.min(c.w, c.h)) * 0.9; q.y = c.h / 2 + Math.sin(a) * rr; });
        for (let it = 0; it < 80; it++) K.forEach((p2, i) => K.forEach((q, j) => { if (j <= i) return; const dx = q.x - p2.x, dy = q.y - p2.y, d = Math.hypot(dx, dy) || 1, need = (p2.R + q.R) * 0.95; if (d < need) { const m = (need - d) / 2; p2.x -= (dx / d) * m; p2.y -= (dy / d) * m; q.x += (dx / d) * m; q.y += (dy / d) * m; } }));
        K.forEach((q) => { q.x = clamp(q.x, q.R * 0.7, c.w - q.R * 0.7); q.y = clamp(q.y, q.R * 0.7, c.h - q.R * 0.7); });
        const name = (q) => { const top = q.ids.slice().sort((a, b) => deg.get(b) - deg.get(a))[0], d = nodesIn.find((x) => x.id === top); const lb = labOf(d); return lb.includes("/") ? lb.split("/")[0] + "/" : String(q.k); };
        const bandG = el("g", { class: "c2-nbands" }, c.under), cloudG = el("g", { class: "c2-nclouds" }, c.marks), speckG = el("g", { class: "c2-nspecks" }, c.marks), labG = el("g", null, c.labels);
        const bmax = Math.max(1, ...between.values());
        // the strongest links only (at least a quarter of the strongest, at most 28 bands); the rest stay in each cloud's card
        [...between].filter(([, cnt]) => cnt >= bmax * 0.25).sort((a, b) => b[1] - a[1]).slice(0, 28).reverse().forEach(([kk, cnt]) => { const [a, b] = kk.split("|").map(Number), p2 = K[a], q = K[b], mx = (p2.x + q.x) / 2, my = (p2.y + q.y) / 2, dx = q.x - p2.x, dy = q.y - p2.y;
          const id = c.uid("nb"), gr = el("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: f2(p2.x), y1: f2(p2.y), x2: f2(q.x), y2: f2(q.y) }, c.defs); el("stop", { offset: 0, style: `stop-color:${cCol(p2.k)}` }, gr); el("stop", { offset: 1, style: `stop-color:${cCol(q.k)}` }, gr);
          const band = el("path", { d: `M${f2(p2.x)},${f2(p2.y)}Q${f2(mx - dy * 0.12)},${f2(my + dx * 0.12)} ${f2(q.x)},${f2(q.y)}`, class: "c2-nband", style: `stroke:url(#${id});stroke-width:${f2(1 + Math.pow(cnt / bmax, 1.4) * 9)}` }, bandG);
          c.mark(band, { hot: "glow", label: `${name(p2)} — ${name(q)}: ${cnt}`, tip: () => C.tipHTML(`${name(p2)} ↔ ${name(q)}`, [[null, C.t("Links between them", "之间的连接"), C.fmt(cnt), true]]) }); });
        K.forEach((q, i) => { const id = c.uid("nc"), gr = el("radialGradient", { id }, c.defs);
          [[0, dark() ? 0.6 : 0.5], [0.55, dark() ? 0.3 : 0.22], [1, 0]].forEach(([o, a]) => el("stop", { offset: o, style: `stop-color:${cCol(q.k)};stop-opacity:${a}` }, gr));
          const cloud = el("circle", { cx: f2(q.x), cy: f2(q.y), r: f2(q.R * 1.35), class: "c2-ncloud", style: `fill:url(#${id})`, "data-s": "c:" + q.k }, cloudG);
          const out = [...between].filter(([kk]) => kk.split("|").map(Number).includes(i)).sort((a, b) => b[1] - a[1]);
          c.mark(cloud, { hot: "glow", label: `${name(q)} ${q.ids.length}`, tip: () => C.tipHTML(name(q), [[cCol(q.k), C.t("Nodes", "节点"), C.fmt(q.ids.length), true], [null, C.t("Links inside", "内部连接"), C.fmt(inside[i])], [null, C.t("Links out", "对外连接"), C.fmt(out.reduce((s2, x) => s2 + x[1], 0))]].concat(out.slice(0, 3).map(([kk, cnt]) => { const o = kk.split("|").map(Number).find((j) => j !== i); return [cCol(K[o].k), `→ ${name(K[o])}`, C.fmt(cnt)]; }))) });
          // the nodes as specks inside their cloud (seeded, denser toward the middle)
          let dd = ""; q.ids.forEach((nid) => { const h = Math.abs(D.hash(nid)), a = (h % 6283) / 1000, u = ((h >>> 7) % 1000) / 1000, rr = Math.sqrt(-2 * Math.log(1 - u * 0.97)) * q.R * 0.42, x = q.x + Math.cos(a) * rr, y = q.y + Math.sin(a) * rr, r0 = 0.8 + Math.min(1.6, Math.sqrt(deg.get(nid)) * 0.35); dd += `M${f2(x - r0)},${f2(y)}a${f2(r0)},${f2(r0)} 0 1,0 ${f2(2 * r0)},0a${f2(r0)},${f2(r0)} 0 1,0 ${f2(-2 * r0)},0`; });
          el("path", { d: dd, class: "c2-nspeck", style: `fill:${cCol(q.k)}` }, speckG);
          if (q.R > 16) c.text(q.x, Math.max(10, q.y - q.R * 1.1 - 4), `${name(q)} · ${C.fmt(q.ids.length)}`, { cls: "c2-nclab", anchor: "middle", parent: labG }); });
        if (c.animate) { cloudG.animate([{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 800, easing: C.EASE, fill: "backwards" }); bandG.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 350, fill: "backwards" }); speckG.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 200, fill: "backwards" }); }
        c.text(c.w / 2, -10, C.t(`${C.fmt(n)} nodes, ${C.fmt(edges.length)} links: drawn as a nebula — each cluster a cloud, the links between clusters as bands (single lines would be a hairball).`, `${C.fmt(n)} 个节点、${C.fmt(edges.length)} 条连接：画成星云——每个聚类一团云，聚类之间的连接画成带子（逐条画线会乱成一团）。`), { cls: "ch-note", anchor: "middle" });
        return;
      }
      if (matrix) {
        // adjacency matrix: nodes ordered by cluster then degree; a filled tile per edge, coloured by its type
        c.setMargins({ t: 34, b: 8, l: 18, r: 12 });
        const order = nodesIn.slice().sort((a, b) => clusters.indexOf(clusterOf(a)) - clusters.indexOf(clusterOf(b)) || deg.get(b.id) - deg.get(a.id)), pos = new Map(order.map((d, i) => [d.id, i]));
        const side = Math.min(c.w, c.h), cell = side / n, x0 = (c.w - side) / 2;
        c.text(c.w / 2, -18, C.t(`${C.fmt(n)} nodes, ${C.fmt(edges.length)} edges: drawn as an adjacency matrix (a node-link drawing would be a hairball). Nodes are ordered by cluster; a coloured tile is an edge.`, `${C.fmt(n)} 个节点、${C.fmt(edges.length)} 条边：画成邻接矩阵（画成节点连线会乱成一团）。节点按聚类排序；有颜色的格子表示一条边。`), { cls: "ch-note", anchor: "middle" });
        // cluster bands along both sides
        let start = 0; clusters.forEach((k) => { const cnt = order.filter((d) => clusterOf(d) === k).length; if (!cnt) return; el("rect", { x: f2(x0 - 10), y: f2(start * cell), width: 6, height: f2(cnt * cell), rx: 3, style: `fill:${cCol(k)}` }, c.axes); el("rect", { x: f2(x0 + start * cell), y: -10, width: f2(cnt * cell), height: 6, rx: 3, style: `fill:${cCol(k)}` }, c.axes);
          el("rect", { x: f2(x0 + start * cell), y: f2(start * cell), width: f2(cnt * cell), height: f2(cnt * cell), class: "c2-ablock" }, c.under); start += cnt; });
        const g = el("g", { class: "c2-adj" }, c.marks), gap = cell > 4 ? 0.6 : 0;
        edges.forEach((e) => { const i = pos.get(e.source), j = pos.get(e.target), t = e.type || "link";
          [[i, j], [j, i]].forEach(([a, b]) => { const r = el("rect", { x: f2(x0 + b * cell + gap / 2), y: f2(a * cell + gap / 2), width: f2(Math.max(0.6, cell - gap)), height: f2(Math.max(0.6, cell - gap)), rx: f2(Math.min(2, cell * 0.2)), style: `fill:${tCol(t)}`, "data-s": "t:" + t }, g);
            if (n <= 400) c.mark(r, { s: "t:" + t, tip: () => C.tipHTML(`${labOf(nodesIn.find((d) => d.id === e.source))} — ${labOf(nodesIn.find((d) => d.id === e.target))}`, [[tCol(t), C.t("Edge", "边"), tLab(t)]]) }); }); });
        c.fade(g, { delay: 120, rise: 0 });
        return;
      }
      // node-link: positions settle once per data and size (kept on the chart, so a redraw doesn't move anything)
      c.setMargins({ t: 6, b: 6, l: 6, r: 6 });
      // new data settles from scratch; a new size keeps every position (a node dragged without the Gesture kit too), scaled
      const net = chart._c2net;
      if (net && net.data === nodesIn && net.n === n && net.e === edges.length && (net.W !== c.w || net.H !== c.h)) { const sxk = c.w / net.W, syk = c.h / net.H; net.pos.forEach((p2, id) => net.pos.set(id, [clamp(p2[0] * sxk, 12, c.w - 12), clamp(p2[1] * syk, 12, c.h - 12)])); net.W = c.w; net.H = c.h; }
      else if (!net || net.data !== nodesIn || net.n !== n || net.e !== edges.length) { const N = nodesIn.map((d) => ({ id: d.id, cluster: clusterOf(d) })); settle(N, edges, c.w, c.h); chart._c2net = { data: nodesIn, n, e: edges.length, W: c.w, H: c.h, pos: new Map(N.map((d) => [d.id, [d.x, d.y]])), view: { k: 1, x: 0, y: 0 } }; }
      const P = chart._c2net.pos, V = chart._c2net.view;
      const view = el("g", { class: "c2-netv", transform: `translate(${f2(V.x)},${f2(V.y)}) scale(${f2(V.k)})` }, c.marks);
      const eg = el("g", { class: "c2-nedges" }, view), ng = el("g", { class: "c2-nnodes" }, view), lg = el("g", { class: "c2-nlabs" }, view);
      const rOf = (id) => clamp(3 + Math.sqrt(deg.get(id)) * 1.6, 3.5, n > 80 ? 8 : 11);
      const curve = (a, b) => { const [x1, y1] = P.get(a), [x2, y2] = P.get(b), mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, k = 0.12; return `M${f2(x1)},${f2(y1)}Q${f2(mx - dy * k)},${f2(my + dx * k)} ${f2(x2)},${f2(y2)}`; };
      const eEls = edges.map((e) => { const t = e.type || "link", p = el("path", { d: curve(e.source, e.target), class: "c2-nedge", style: `stroke:${tCol(t)}`, "data-s": "t:" + t }, eg); p._e = e; return p; });
      const named = new Set(nodesIn.slice().sort((a, b) => deg.get(b.id) - deg.get(a.id)).slice(0, n <= 30 ? n : 14).map((d) => d.id));
      const nEls = new Map();
      nodesIn.forEach((d) => { const [x, y] = P.get(d.id), r = rOf(d.id), g = el("g", { class: "c2-nnode", transform: `translate(${f2(x)},${f2(y)})`, "data-id": d.id }, ng);
        C.pointMark(g, 0, 0, { r: r / 1.14, color: cCol(clusterOf(d)), defs: c.defs }); nEls.set(d.id, g);
        c.mark(g, { k: d.id, label: labOf(d), tip: () => { const byT = new Map(); edges.forEach((e) => { if (e.source === d.id || e.target === d.id) { const t = e.type || "link"; byT.set(t, (byT.get(t) || 0) + 1); } });
          return C.tipHTML(labOf(d), [[cCol(clusterOf(d)), C.t("Cluster", "聚类"), String(clusterOf(d))], [null, C.t("Connections", "连接数"), String(deg.get(d.id)), true], ...[...byT].map(([t, k]) => [tCol(t), tLab(t), String(k)])]) + tl(C.t("Drag to move; its neighbours light on hover", "可拖动；悬停时点亮相邻节点")); }, onClick: () => {} });
        g.addEventListener("pointerenter", () => !c.chart.pinState && light(d.id)); g.addEventListener("pointerleave", () => !c.chart.pinState && light(null));
      });
      /* the names: best connected first, each beside its node on the side with room (it flips left near the right
         edge) and stepping up or down until its box clears every node and every name already placed; a long name
         wraps to two lines of up to 120 px rather than being cut, and a name with no free spot stays on hover */
      const NF = "600 11px Inter", LW = 120;
      const taken = nodesIn.map((d) => { const [x, y] = P.get(d.id), r = rOf(d.id) + 3; return { x: x - r, y: y - r, w: 2 * r, h: 2 * r }; });
      const free = (b) => b.x > -6 && b.y > -2 && b.x + b.w < c.w + 6 && b.y + b.h < c.h + 2
        && !taken.some((q) => b.x < q.x + q.w + 3 && q.x < b.x + b.w + 3 && b.y < q.y + q.h + 2 && q.y < b.y + b.h + 2);
      const SPOTS = [0, -14, 14, -28, 28, -44, 44].flatMap((dy) => [{ dy, left: false }, { dy, left: true }]);
      let unnamed = 0;
      nodesIn.filter((d) => named.has(d.id)).sort((a, b) => deg.get(b.id) - deg.get(a.id)).forEach((d) => {
        const [x, y] = P.get(d.id), r = rOf(d.id), full = labOf(d), tw = C.measure(full, NF), w = Math.min(LW, tw), h = (tw > LW ? 2 : 1) * 13;
        const box = (s) => ({ x: s.left ? x - r - 5 - w : x + r + 5, y: y + s.dy - h / 2, w, h });
        const spot = SPOTS.find((s) => free(box(s)));
        if (!spot) { unnamed++; return; }
        const t = c.textWrap(spot.left ? x - r - 4 : x + r + 4, y + spot.dy, full, LW, NF, 26, { cls: "c2-nlab", anchor: spot.left ? "end" : "start", baseline: "central", parent: lg });
        t.dataset.id = d.id; t.dataset.left = spot.left ? "1" : ""; t.dataset.dy = String(spot.dy);
        taken.push(box(spot));
      });
      function light(id) { c.svg.classList.toggle("c2-nlit", !!id); const nn = id ? nb.get(id) : null;
        nEls.forEach((g, k) => g.classList.toggle("on", !!id && (k === id || nn.has(k))));
        eEls.forEach((p) => p.classList.toggle("on", !!id && (p._e.source === id || p._e.target === id)));
        lg.querySelectorAll(".c2-nlab").forEach((t) => t.classList.toggle("on", !!id && (t.dataset.id === id || nn.has(t.dataset.id)))); }
      // intro: edges fade in, nodes pop in by cluster
      if (c.animate) { eg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 250, easing: C.EASE, fill: "backwards" }); let i = 0; nEls.forEach((g) => { const ci = g.firstChild; ci.style.transformBox = "fill-box"; ci.style.transformOrigin = "center"; ci.animate([{ transform: "scale(0)" }, { transform: "scale(1.2)", offset: 0.6 }, { transform: "none" }], { duration: 420, delay: Math.min(500, i++ * (n > 60 ? 2 : 14)), easing: C.SPRING, fill: "backwards" }); }); lg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 600, fill: "backwards" }); }
      // drag a node (edges follow every frame; with the Gesture kit it springs back to its place on release); drag the
      // background to pan (a flick coasts); Ctrl / ⌘ + wheel zooms, and the plain wheel once the graph is engaged;
      // double-click, 0 or Esc reset the view
      const GK = window.Gesture;
      const hit = el("rect", { x: 0, y: 0, width: c.w, height: c.h, class: "c2-nhit" }, c.under);
      const local = (e) => { const R = c.root.getBoundingClientRect(); return [(e.clientX - R.left - V.x) / V.k, (e.clientY - R.top - V.y) / V.k]; };
      const putView = () => view.setAttribute("transform", `translate(${f2(V.x)},${f2(V.y)}) scale(${f2(V.k)})`);
      const placeNode = (id, g, x, y) => { P.set(id, [x, y]); g.setAttribute("transform", `translate(${f2(x)},${f2(y)})`); eEls.forEach((p) => { if (p._e.source === id || p._e.target === id) p.setAttribute("d", curve(p._e.source, p._e.target)); }); const t = lg.querySelector(`[data-id="${CSS.escape(id)}"]`); if (t) { const tx = f2(t.dataset.left ? x - rOf(id) - 4 : x + rOf(id) + 4); t.setAttribute("x", tx); t.setAttribute("y", f2(y + (+t.dataset.dy || 0))); t.querySelectorAll("tspan").forEach((s) => s.setAttribute("x", tx)); } };
      // a node let go glides home on the soft settle (one small overshoot); reduced motion puts it back at once
      const springHome = (id, g, home) => { let [x, y] = P.get(id), vx = 0, vy = 0, last = performance.now();
        if (GK.reduced()) { placeNode(id, g, home[0], home[1]); return; }
        const f = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; const a = GK.spring(x, vx, home[0], dt), b = GK.spring(y, vy, home[1], dt); [x, vx] = a; [y, vy] = b; placeNode(id, g, x, y); if (!(a[2] && b[2])) g._home = requestAnimationFrame(f); };
        g._home = requestAnimationFrame(f); };
      ng.addEventListener("pointerdown", (e) => { const g = e.target.closest(".c2-nnode"); if (!g) return; e.preventDefault(); e.stopPropagation(); C.tip.hide(); ng.setPointerCapture(e.pointerId); const id = g.dataset.id; let raf = 0, last = e;
        cancelAnimationFrame(g._home); const home = g._homeAt || (g._homeAt = P.get(id).slice());
        const step = () => { raf = 0; const [x, y] = local(last); placeNode(id, g, x, y); };
        const mv = (m) => { last = m; if (!raf) raf = requestAnimationFrame(step); };
        ng.addEventListener("pointermove", mv);
        // pointer capture keeps the click off the node, so a press without a drag pins its card here
        ng.addEventListener("pointerup", (u) => { ng.removeEventListener("pointermove", mv); cancelAnimationFrame(raf);
          if (Math.hypot(u.clientX - e.clientX, u.clientY - e.clientY) > 3) { if (GK) springHome(id, g, home); else g._homeAt = null; return; }
          const ch = c.chart; ch._clickTaken = true; if (ch.pinState && ch.pinState.node === g) ch.unpin(); else ch.pin(g, null, u); }, { once: true }); });
      hit.addEventListener("pointerdown", (e) => { e.preventDefault(); hit.setPointerCapture(e.pointerId); if (H.stop) H.stop(); const x0 = e.clientX - V.x, y0 = e.clientY - V.y, smp = [[performance.now(), e.clientX, e.clientY]]; let raf = 0, last = e;
        const step = () => { raf = 0; V.x = last.clientX - x0; V.y = last.clientY - y0; putView(); };
        const mv = (m) => { last = m; if (!raf) raf = requestAnimationFrame(step); const now = performance.now(); smp.push([now, m.clientX, m.clientY]); while (smp.length > 2 && now - smp[0][0] > 100) smp.shift(); };
        hit.addEventListener("pointermove", mv);
        hit.addEventListener("pointerup", (u) => { hit.removeEventListener("pointermove", mv); const a = smp[0], q = smp[smp.length - 1], dt = (q[0] - a[0]) / 1000;
          if (GK && !GK.reduced() && dt > 0.01 && performance.now() - q[0] < 60) H.stop = GK.coast((q[1] - a[1]) / dt, (q[2] - a[2]) / dt, (dx, dy) => { V.x += dx; V.y += dy; putView(); }); }, { once: true }); });
      const zoomAt = (dy, cx, cy) => { const R = c.root.getBoundingClientRect(), px = cx - R.left, py = cy - R.top, k2 = clamp(V.k * Math.exp(-dy * 0.002), 0.4, 5);
        V.x = px - ((px - V.x) * k2) / V.k; V.y = py - ((py - V.y) * k2) / V.k; V.k = k2; putView(); };
      const resetView = () => { if (H.stop) H.stop(); const from = view.getAttribute("transform").replace(/([\d.-]+),([\d.-]+)/, "$1px,$2px"); V.x = 0; V.y = 0; V.k = 1;
        if (!(GK && GK.reduced())) view.animate([{ transform: from }, { transform: "none" }], { duration: 360, easing: C.EASE }); putView(); };
      hit.addEventListener("dblclick", resetView);
      // the svg outlives each drawing: its wheel and hand surface are wired once and act on the drawing in hand
      const H = chart._c2hand || (chart._c2hand = {}); H.cur = { V, view, zoomAt, resetView };
      if (!H.wired) { H.wired = true;
        if (GK) GK.surface(c.svg, { kind: "pan", key: "network", pinch: true, active: () => !!(H.cur && H.cur.view.isConnected),
          wheel: (d) => { const cur = H.cur; if (!cur || !cur.view.isConnected) return false; if (H.stop) H.stop();
            if (!d.zoom && Math.abs(d.dx) > Math.abs(d.dy)) { cur.V.x -= d.dx; cur.view.setAttribute("transform", `translate(${f2(cur.V.x)},${f2(cur.V.y)}) scale(${f2(cur.V.k)})`); return true; }
            if (!d.zoom && ((d.dy > 0 && cur.V.k <= 0.401) || (d.dy < 0 && cur.V.k >= 4.99))) return false;
            cur.zoomAt(d.dy, d.x, d.y); return true; },
          keys: (name) => { const cur = H.cur; if (!cur || (name !== "in" && name !== "out")) return false; const R = c.root.getBoundingClientRect(); cur.zoomAt(name === "in" ? -110 : 110, R.left + R.width / 2, R.top + R.height / 2); return true; },
          reset: () => H.cur && H.cur.resetView(), away: () => !!H.cur && (H.cur.V.k !== 1 || H.cur.V.x !== 0 || H.cur.V.y !== 0), dbl: () => false });
        else c.svg.addEventListener("wheel", (e) => { const cur = H.cur; if (!(e.ctrlKey || e.metaKey) || !cur || !cur.view.isConnected) return; e.preventDefault(); cur.zoomAt(e.deltaY, e.clientX, e.clientY); }, { passive: false }); }
      const shown = named.size - unnamed;
      if (n > 30 || unnamed) c.text(c.w - 4, c.h - 4, C.t(`${n} nodes: ${shown} named where there is room, the rest on hover.${n > 30 ? " Click, then the wheel zooms." : ""}`,
        `${n} 个节点：有位置的 ${shown} 个标出名称，其余悬停可见。${n > 30 ? "点一下后用滚轮缩放。" : ""}`), { cls: "ch-note", anchor: "end" });
    },
    csv: (chart) => { const d = chart.data && !Array.isArray(chart.data) ? chart.data : {}; return [["source", "target", "type"], ...(chart.spec.edges || d.edges || []).map((e) => [e.source, e.target, e.type || ""])]; },
  };
  C.register("network", typeNetwork);

  /* ================================================================ Gantt / event timeline: events with a start and an end
     Rows are categories (lanes); events that overlap within a lane stack into sub-rows; bars have 3 px corners and the
     lane's colour; an event with no end is open-ended: its bar runs to today and fades out, labelled "ongoing"; an event
     with start = end (or milestone: true) is a soft diamond. A dotted line marks today. Labels sit inside a bar when they
     fit, beside it when the space before the next bar allows, otherwise on hover.
     Cases: 5 events (every one named); 50 (names where they fit); 500 (thin bars, no names, lanes keep their order);
     long names (whole beside the bar, or only on hover); open-ended events; spans under a day (times and length).
     spec: data [{ lane, start, end, label, milestone, status, ev, cat }] (fields or functions), lanes (order), cats, today (Date | false), key */
  const typeGantt = {
    // by hand (charts-core): the engaged wheel zooms time, a drag pans it once zoomed, a drag across zooms a range
    hand: "x",
    // the key shows only what the lanes and names do not: categories (cat, colorField), statuses ("status") and the
    // planned / stopped bar styles; a mono or lane gantt of finished work has none
    defaults: { grid: "x", minW: 380, minH: 220 },
    draw(c) {
      const spec = c.spec, lf = acc(spec.lane, (d) => d.lane), sf = acc(spec.start, (d) => d.start), ef = acc(spec.end, (d) => d.end), nf = acc(spec.labelField || spec.label, (d) => d.label), key = D.keyOf(c);
      const T = (v) => (v == null || v === "" ? null : +new Date(v));
      const rows = (c.data || []).map((d) => ({ d, lane: String(lf(d)), s: T(sf(d)), e: T(ef(d)), label: nf(d) })).filter((r) => r.s != null);
      if (!rows.length) { c.empty("No events to show yet", "还没有可显示的事件"); return; }
      const today = spec.today === false ? null : spec.today ? T(spec.today) : Date.now();
      rows.forEach((r) => { r.ms = r.d.milestone || (r.e != null && r.e === r.s); r.open = !r.ms && r.e == null; r.e2 = r.ms ? r.s : r.open ? Math.max(r.s, today || r.s) : r.e; });
      const lanes = spec.lanes || [...new Set(rows.map((r) => r.lane))];
      // stack overlaps inside each lane: the first sub-row whose last bar ended before this one starts
      const span = Math.max(...rows.map((r) => r.e2)) - Math.min(...rows.map((r) => r.s)) || 864e5, gapT = span * 0.004;
      const sub = new Map(); lanes.forEach((ln) => { const ends = []; rows.filter((r) => r.lane === ln).sort((a, b) => a.s - b.s).forEach((r) => { let k = ends.findIndex((e) => e + gapT <= r.s); if (k < 0) { k = ends.length; ends.push(0); } ends[k] = Math.max(r.e2, r.s + span * 0.012); r.k = k; }); sub.set(ln, Math.max(1, ends.length)); });
      const d0 = Math.min(...rows.map((r) => r.s), today && spec.today !== false ? Math.min(today, Infinity) : Infinity), d1 = Math.max(...rows.map((r) => r.e2), today || 0);
      const f = c.frame({ x: { type: "time", domain: [d0 - (d1 - d0) * 0.02, d1 + (d1 - d0) * 0.03] }, y: { type: "band", domain: lanes, padding: 0.12, outer: 0.04 }, grid: "x", left: 14 });
      const sx = f.x, sy = f.y, many = rows.length > 150, fmtD = (t) => C.fmtDate(t, "day");
      lanes.forEach((ln, i) => { if (i % 2 === 0) el("rect", { x: -6, y: f2(sy(ln) - sy.step * 0.06), width: f2(c.w + 6), height: f2(sy.step), rx: 7, class: "c2-uband" }, c.under); });
      /* Colours (spec.palette, proposal "ganttcolour"): "mono" (default) one hue, done events lighter than running ones;
         "lane" each lane a series hue in the fresh bar fill (light, a short fade toward the start); "status" done a soft
         green, running sky, planned a pale outline; spec.colorBy: "none" is "mono". The lanes are already named rows, so
         by the colour plan (templates/encode/, Encode.plan) a hue per lane says nothing new: colour waits for a field
         the rows do not show (colorField: who ran it) or a status. */
      // "cat": each row takes its category's hue (spec.cat: field or function, default the `cat` field, else its lane),
      // the family pastels of the colour plan; spec.cats gives the order, names and colours ([key] or [{ key, label, color }]).
      // Rows that carry a cat colour by it unless a palette is named. In every coloured palette the status changes only
      // the bar's style: done and running solid, planned a pale fill with a dashed outline, stopped hatched.
      // spec.statusWords: { done: [en, zh], planned: …, running: …, stopped: … } names the states in the domain's words ("Released")
      const SW = (k, en, zh) => (spec.statusWords && spec.statusWords[k] ? L(spec.statusWords[k]) : C.t(en, zh));
      const catf = acc(spec.cat, (d) => d.cat), hasCat = spec.cat != null || (c.data || []).some((d) => d && d.cat != null);
      const pal = spec.colorBy === "none" ? "mono" : spec.colorField ? "field" : spec.palette || (hasCat ? "cat" : "mono"), now = today ?? Date.now();
      // colorField: colour by another field of the record (who did it), with a legend; lanes still give the rows
      const cats = (spec.cats || []).map((k) => (k && typeof k === "object" ? k : { key: k })), catOf = (k) => cats.find((x) => String(x.key) === k);
      const cfv = spec.colorField ? acc(spec.colorField) : pal === "cat" ? (d) => { const v = catf(d); return v == null ? lf(d) : v; } : null;
      const cvals = cfv ? [...new Set(cats.map((x) => String(x.key)).concat(rows.map((r) => String(cfv(r.d)))))].filter((v) => rows.some((r) => String(cfv(r.d)) === v)) : [];
      // a value keeps its colour whichever values are in view or left after an update: the index comes from spec.cats,
      // then every value the chart has been given, in the order first seen
      const cstable = c.chart._gcats || (c.chart._gcats = []);
      if (cfv) cats.map((x) => String(x.key)).concat((c.data || []).filter(Boolean).map((d) => String(cfv(d)))).forEach((v) => { if (!cstable.includes(v)) cstable.push(v); });
      const ci = (v) => Math.max(0, cstable.indexOf(v));
      const fcol = (v) => { const x = catOf(v); return x && x.color ? C.semColor(x.color) : c.color(ci(v)); }, fink = (v) => { const x = catOf(v); return x && x.color ? C.semInk(x.color) : c.ink(ci(v)); };
      // a row's own status (spec.status: field or function, default the `status` field) wins when it is done, running or
      // planned; a row whose evidence (spec.ev, default the `ev` field) is a plan nobody has checked (proposed, unverified,
      // invented, simulated) stays planned whatever the date says: a date that has passed does not make a plan run
      // stopped (cancelled, abandoned, halted, killed): a run that ended without finishing, never drawn as running
      const stf = acc(spec.status, (d) => d.status), evf = acc(spec.ev, (d) => d.ev), ST = /^(done|running|planned|stopped)$/, UNCHECKED = /^(proposed|unverified|invented|simulated)$/;
      const status = (r) => { const own = stf(r.d); if (/^(stopped|cancell?ed|abandoned|halted|killed)$/.test(own || "")) return "stopped"; if (ST.test(own)) return own; if (UNCHECKED.test(evf(r.d) || "")) return "planned";
        return r.open || (r.s <= now && r.e2 >= now) ? "running" : r.s > now ? "planned" : "done"; };
      const byField = pal === "field" || pal === "cat", styled = pal !== "mono" && pal !== "status";
      const colOf = (ln, r) => (pal === "mono" ? "var(--accent-fill)" : byField && r ? fcol(String(cfv(r.d))) : pal === "status" && r ? { done: "var(--fill-pos-hi)", running: "var(--ch-5)", planned: "var(--ch-6)", stopped: "var(--fill-neg-hi)" }[status(r)] : c.color(lanes.indexOf(ln)));
      const inkOf = (ln, r) => (pal === "lane" ? c.ink(lanes.indexOf(ln)) : byField ? fink(String(cfv(r.d))) : "var(--ink-2)");
      const stN = (k) => rows.filter((r) => status(r) === k).length, catLab = (v) => { const x = catOf(v); return x && x.label != null ? x.label : v; };
      const styleKey = styled ? [["planned", C.t("Planned · dashed outline", "计划中 · 虚线框")], ["stopped", C.t("Stopped · hatched", "中断 · 斜纹")]].filter(([k]) => stN(k)).map(([k, lb]) => ({ key: "st:" + k, label: lb, color: "var(--ink-3)", count: stN(k) })) : [];
      c.legend(byField ? cvals.map((v) => ({ key: "f:" + v, label: catLab(v), color: fcol(v), count: rows.filter((r) => String(cfv(r.d)) === v).length })).concat(styleKey) : pal === "status" ? [["done", SW("done", "Done", "已完成"), "var(--fill-pos-hi)"], ["running", SW("running", "Running", "进行中"), "var(--ch-5)"], ["planned", SW("planned", "Planned", "计划中"), "var(--ch-6)"], ["stopped", SW("stopped", "Stopped", "中断"), "var(--fill-neg-hi)"]].filter(([k]) => stN(k)).map(([k, lb, cl]) => ({ key: "st:" + k, label: lb, color: cl, count: stN(k) })) : styleKey, { mode: "pin" });
      // stopped: diagonal stripes of the bar's hue over its pale fill (one pattern per colour, in the chart's own defs)
      const svgR = c.marks.ownerSVGElement, hatches = new Map(), uid = Math.random().toString(36).slice(2, 7);
      const hatch = (col) => { if (hatches.has(col)) return hatches.get(col); const defs = svgR.querySelector(":scope > defs") || svgR.insertBefore(document.createElementNS("http://www.w3.org/2000/svg", "defs"), svgR.firstChild);
        const id = `c2gh-${uid}-${hatches.size}`, pt = el("pattern", { id, patternUnits: "userSpaceOnUse", width: 7, height: 7, patternTransform: "rotate(45)" }, defs);
        el("rect", { width: 7, height: 7, style: `fill:color-mix(in srgb, ${col} 30%, var(--paper))` }, pt); el("rect", { width: 2.6, height: 7, style: `fill:color-mix(in srgb, ${col} 62%, var(--paper))` }, pt);
        hatches.set(col, `url(#${id})`); return `url(#${id})`; };
      const fillOf = (col, r) => { const st = status(r);
        if (st === "stopped") return hatch(col);
        if (pal === "mono") return st === "running" ? c.barFill(col, "right") : `color-mix(in srgb, ${col} 46%, var(--paper))`;
        if (st === "planned") return `color-mix(in srgb, ${col} 26%, var(--paper))`;
        return c.barFill(col, "right"); };
      // the colour a detail pane outside the chart shows: the bar's own paint, resolved here (the chart's palette order
      // remaps --ch-N inside .ch only, so a raw var() would turn into another hue out there)
      const paintOf = (n) => { const cs = getComputedStyle(n), fl = cs.fill; return fl && !fl.startsWith("url") && fl !== "none" ? fl : cs.getPropertyValue("--c").trim() || "var(--accent-fill)"; };
      // a name inside a bar takes the ink that reads on that bar: the bar's paint where the name sits (over the paper),
      // resolved to a colour, against the theme's ink and the page ground; the higher of the worse contrasts wins
      const home = c.chart.el || document.body, probe = home.querySelector(":scope > i.c2-probe") || home.appendChild(Object.assign(document.createElement("i"), { className: "c2-probe" }));
      probe.style.cssText = "position:absolute;width:0;height:0;visibility:hidden;pointer-events:none";
      const rgb = (css) => { probe.style.color = ""; probe.style.color = css; const s = getComputedStyle(probe).color, v = (s.match(/-?[\d.]+/g) || []).map(Number);
        return /^color\(/.test(s) ? v.slice(0, 3).map((x) => x * 255) : v.slice(0, 3); };
      const lum = (p) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]); };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const grounds = (col, r) => {
        if (r.open) return [`color-mix(in srgb, ${col} 70%, var(--paper))`, `color-mix(in srgb, ${col} 50%, var(--paper))`];
        if (status(r) === "stopped") return [`color-mix(in srgb, ${col} 30%, var(--paper))`, `color-mix(in srgb, ${col} 62%, var(--paper))`];
        if (pal !== "mono" && status(r) === "planned") return [`color-mix(in srgb, ${col} 26%, var(--paper))`];
        if (pal === "mono" && status(r) !== "running") return [`color-mix(in srgb, ${col} 46%, var(--paper))`];
        return spec.barGradient === false ? [`color-mix(in srgb, ${col} 78%, white)`] : [`color-mix(in srgb, ${col} 50%, white)`, `color-mix(in srgb, ${col} 78%, white)`]; };
      // first choice: a deep (light in dark mode) tone of the bar's own hue, the house "text takes its ground's ink";
      // then the theme's ink or the page ground, whichever reads better
      const inkIn = (col, r) => { const gs = grounds(col, r).map(rgb), hue = dark() ? `color-mix(in oklab, ${col}, white 62%)` : `color-mix(in oklab, ${col}, black 58%)`;
        const score = (k) => { const p = rgb(k); return Math.min(...gs.map((g) => ratio(p, g))); };
        if (score(hue) >= 4.5) return hue;
        return ["var(--ink)", "var(--bg)"].map((k) => [k, score(k)]).sort((a, b) => b[1] - a[1])[0][0]; };
      const g = el("g", { class: "c2-gantt" + (pal === "status" ? " st" : "") }, c.marks), placed = new Map(), labBoxes = [];
      let unnamed = 0;
      // every bar's box first, so a label placed early never lands on a bar drawn later
      const barBoxes = rows.map((r) => { const n = sub.get(r.lane), rh = sy.bw / n, h = clamp(rh * 0.6, many ? 2 : 4, 26); const b = { x0: sx(r.s) - (r.ms ? 8 : 0), x1: r.ms ? sx(r.s) + 8 : sx(r.e2), y: sy(r.lane) + r.k * rh + (rh - h) / 2, h }; r._box = b; return b; });
      // typography follows the bar: bars up to 26 px tall, the name 10.5–12.5 px at about half the bar's height, inside
      // only with 4 px of air above and below; otherwise above the bar (in the lane's ink) when the sub-row has room, or
      // after it when the row is free up to the next bar; else on hover
      // a gate or milestone is never left unnamed: above or under its diamond, then on two lines beside it, above or
      // under, then beside it on the side with more room even if it touches another name
      const msLabel = (r, txt, x0, yc, h, fs, font, ink, free, put) => {
        const s2 = clamp(h * 0.75, 4, 8), w1 = C.measure(txt, font), fit = (x, w) => clamp(x, 0, Math.max(0, c.w - w));
        const ya = yc - s2 - fs * 0.75, yb = yc + s2 + fs * 0.75, xa = fit(x0 - w1 / 2, w1);
        for (const y2 of [ya, yb]) if (y2 > fs * 0.5 && y2 < c.h - fs * 0.3 && free(xa, y2, txt, "start")) { put(xa, y2, txt, "c2-glab out ms").style.fill = ink; return; }
        const sp = [...txt.matchAll(/\s/g)].map((m) => m.index), cut = sp.length ? sp.sort((a, b) => Math.abs(a - txt.length / 2) - Math.abs(b - txt.length / 2))[0] : -1;
        if (cut > 0) { const l1 = txt.slice(0, cut), l2 = txt.slice(cut + 1), w3 = Math.max(C.measure(l1, font), C.measure(l2, font)), dy = fs * 0.58;
          const spots = [[x0 + s2 + 6, yc, "start"], [x0 - s2 - 6, yc, "end"], [fit(x0 - w3 / 2, w3), yc - s2 - fs * 1.3, "start"], [fit(x0 - w3 / 2, w3), yc + s2 + fs * 1.3, "start"]];
          for (const [x, y2, an] of spots) { const xs = an === "end" ? x - w3 : x; if (xs < 0 || xs + w3 > c.w + 4 || y2 - dy < 0 || y2 + dy > c.h) continue;
            if (free(x, y2 - dy, l1, an) && free(x, y2 + dy, l2, an)) { put(x, y2 - dy, l1, "c2-glab out ms", an).style.fill = ink; put(x, y2 + dy, l2, "c2-glab out ms", an).style.fill = ink; return; } } }
        const right = c.w - x0 >= x0; put(right ? fit(x0 + s2 + 6, w1) : Math.max(w1, x0 - s2 - 6), yc, txt, "c2-glab out ms", right ? "start" : "end", true).style.fill = ink; };
      rows.sort((a, b) => a.s - b.s).forEach((r, i) => {
        const n = sub.get(r.lane), rh = sy.bw / n, h = clamp(rh * 0.6, many ? 2 : 4, 26), y = sy(r.lane) + r.k * rh + (rh - h) / 2, x0 = sx(r.s), x1 = sx(r.e2), col = colOf(r.lane, r);
        let node;
        if (r.ms) { const s2 = clamp(h * 0.75, 4, 8); node = el("path", { d: `M${f2(x0)},${f2(y + h / 2 - s2)}Q${f2(x0 + s2 * 0.3)},${f2(y + h / 2 - s2 * 0.3)} ${f2(x0 + s2)},${f2(y + h / 2)}Q${f2(x0 + s2 * 0.3)},${f2(y + h / 2 + s2 * 0.3)} ${f2(x0)},${f2(y + h / 2 + s2)}Q${f2(x0 - s2 * 0.3)},${f2(y + h / 2 + s2 * 0.3)} ${f2(x0 - s2)},${f2(y + h / 2)}Q${f2(x0 - s2 * 0.3)},${f2(y + h / 2 - s2 * 0.3)} ${f2(x0)},${f2(y + h / 2 - s2)}Z`, class: "c2-gms", style: `fill:${col}` }, g); }
        else {
          const w = Math.max(2, x1 - x0), fill = r.open ? c.gradient(col, { horizontal: true, stops: [[0, dark() ? 0.92 : 0.7], [0.7, dark() ? 0.85 : 0.5], [1, 0.05]] }) : fillOf(col, r);
          const st = status(r), line = st === "planned" && styled ? `;stroke:color-mix(in srgb, ${col} 78%, var(--ink-3));stroke-width:1.2;stroke-dasharray:3 2.5` : st === "stopped" ? `;stroke:color-mix(in srgb, ${col} 70%, var(--ink-3));stroke-width:1` : "";
          node = el("path", { d: C.barPath(x0, y, w, h, { r: Math.min(4, h * 0.22, w / 2) }), class: "c2-gbar" + (r.open ? " open" : "") + " " + st, style: `fill:${fill};--c:${col}${line}` }, g);
        }
        // the card: dates and days, or for a span under a day (or one with times of day) the times and its duration
        const dur = r.ms ? null : Math.round((r.e2 - r.s) / 864e5);
        const hm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
        const timed = (t) => { const d = new Date(t); return d.getHours() || d.getMinutes(); };
        const short = !r.ms && (r.e2 - r.s < 864e5 || timed(r.s) || (!r.open && timed(r.e2)));
        const mins = Math.round((r.e2 - r.s) / 6e4), length = mins < 60 ? C.t(`${mins} min`, `${mins} 分钟`) : mins < 2880 ? C.t(`${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}`, `${Math.floor(mins / 60)} 小时${mins % 60 ? ` ${mins % 60} 分钟` : ""}`) : C.t(`${Math.round(mins / 1440)} days`, `${Math.round(mins / 1440)} 天`);
        const sameDay = new Date(r.s).toDateString() === new Date(r.e2).toDateString();
        const when = r.ms ? [[null, C.t("On", "日期"), fmtD(r.s) + (timed(r.s) ? " " + hm(r.s) : "")]]
          : short ? [[null, C.t("From", "开始"), `${fmtD(r.s)} ${hm(r.s)}`], [null, C.t("To", "结束"), r.open ? C.t("ongoing", "进行中") : sameDay ? hm(r.e2) : `${fmtD(r.e2)} ${hm(r.e2)}`], [null, C.t("Length", "时长"), `${length}${r.open ? "+" : ""}`, true]]
          : [[null, C.t("From", "开始"), fmtD(r.s)], [null, C.t("To", "结束"), r.open ? C.t("ongoing", "进行中") : fmtD(r.e2)], [null, C.t("Days", "天数"), `${dur}${r.open ? "+" : ""}`, true]];
        if (spec.onItem) node.addEventListener("click", () => { g.querySelectorAll(".picked").forEach((x) => x.classList.remove("picked")); node.classList.add("picked"); spec.onItem(r.d, { lane: r.lane, start: r.s, end: r.open ? null : r.e2, color: paintOf(node), status: status(r) }); });
        c.mark(node, { k: key(r.d) ?? i, label: L(r.label ?? ""), pin: !spec.onItem, tip: () => C.tipHTML(L(r.label ?? ""), [[col, spec.laneLabel ? L(spec.laneLabel) : C.t("Lane", "分组"), L(r.lane)], ...when, ...(pal !== "mono" || stf(r.d) != null ? [[null, C.t("Status", "状态"), { done: SW("done", "Done", "已完成"), running: SW("running", "Running", "进行中"), planned: SW("planned", "Planned", "计划中"), stopped: SW("stopped", "Stopped", "中断") }[status(r)]]] : [])]) });
        // labels: inside when the bar holds them, beside when the row is free up to the next bar, else on hover
        if (!many && r.label != null && h >= 6) { const txt = L(r.label), fs = clamp(h * 0.5, 10.5, 12.5), font = `560 ${fs}px Inter`, w2 = C.measure(txt, font), nextS = Math.min(...rows.filter((q) => q !== r && q.lane === r.lane && q.k === r.k && q.s > r.s).map((q) => sx(q.s)), c.w + 4), prevE = Math.max(...rows.filter((q) => q !== r && q.lane === r.lane && q.k === r.k && q.e2 < r.s).map((q) => sx(q.e2)), -6);
          const inside = !r.ms && h >= fs + 8 && x1 - x0 >= w2 + 16, above = (rh - h) / 2 >= fs - 1 && !rows.some((q) => q !== r && q.lane === r.lane && q.k === r.k - 1 && sx(q.s) < x0 + w2 && sx(q.e2) > x0), ink = inkOf(r.lane, r);
          // every label keeps clear of the others (and of bars it would sit on): a free spot or none, never an overlap
          const free = (x, y2, t2, anchor) => { const w3 = C.measure(t2, font), a = anchor === "end" ? x - w3 : x, b = a + w3; return !labBoxes.some((q) => a < q[1] + 4 && b > q[0] - 4 && Math.abs(q[2] - y2) < fs + 1) && !barBoxes.some((q) => q !== r._box && a < q.x1 && b > q.x0 && y2 > q.y - 1 && y2 < q.y + q.h + 1); };
          const put = (x, y2, t2, cls, anchor = "start", force) => { if (cls !== "c2-glab in" && !force && !free(x, y2, t2, anchor)) return { style: {} }; const w3 = C.measure(t2, font); labBoxes.push([anchor === "end" ? x - w3 : x, anchor === "end" ? x : x + w3, y2]); const t = c.text(x, y2, t2, { cls, baseline: "central", anchor, parent: g, style: `font-size:${f2(fs)}px` }); t.style.pointerEvents = "none"; return t; };
          if (inside) put(x0 + 8, y + h / 2 + 0.5, txt, "c2-glab in").style.fill = inkIn(col, r);
          else { const room = nextS - (r.ms ? x0 + 9 : x1) - 10, label2 = txt + (r.open ? C.t(" · ongoing", " · 进行中") : "");
            const wl = C.measure(label2, font) + 4, roomL = (r.ms ? x0 - 9 : x0) - prevE - 10;
            // a name is shown whole or not at all (never cut with "…"): beside, before, above, the plain name beside;
            // one with no room anywhere stays in the bar's card (and its aria label)
            const yc = y + h / 2 + 0.5, xr = (r.ms ? x0 + 9 : x1) + 6, xl = (r.ms ? x0 - 9 : x0) - 6, ya = y - fs * 0.62;
            if (room >= wl && free(xr, yc, label2, "start")) put(xr, yc, label2, "c2-glab out").style.fill = ink;
            else if (roomL >= wl && free(xl, yc, label2, "end")) put(xl, yc, label2, "c2-glab out", "end").style.fill = ink;
            else if (above && !r.ms && x0 + 2 + w2 <= c.w + 4 && free(x0 + 2, ya, txt, "start")) put(x0 + 2, ya, txt, "c2-glab out").style.fill = ink;
            else if (r.open && room >= w2 + 4 && free(xr, yc, txt, "start")) put(xr, yc, txt, "c2-glab out").style.fill = ink;
            else if (r.ms) msLabel(r, txt, x0, yc, h, fs, font, ink, free, put);
            else unnamed++; } }
        if (c.animate && !many) c.reveal(node, { dir: "x", dur: 520, delay: Math.min(700, i * 25) });
      });
      if (c.animate && many) c.reveal(g, { dir: "x", dur: 900 });
      // names left to the cards are counted for the page (chart.unnamed), not in a notice row: that row would take the
      // plot's height and push a fixed block under the gantt's floor
      c.chart.unnamed = unnamed;
      if (today && today >= sx.domain[0] && today <= sx.domain[1]) { const x = sx(today); el("line", { x1: f2(x), x2: f2(x), y1: 0, y2: c.h, class: "c2-today" }, c.over); c.text(x + 5, 12, C.t("Today", "今天"), { cls: "ch-note c2-today-t", anchor: "start", parent: c.over }); }
      if (many) c.text(c.w, c.h + 34, C.t(`${C.fmt(rows.length)} events: names on hover`, `${C.fmt(rows.length)} 个事件：名称悬停可见`), { cls: "ch-note", anchor: "end" });
    },
    csv: (chart) => [["lane", "start", "end", "label"], ...(chart.data || []).map((d) => [d.lane, d.start, d.end ?? "", d.label ?? ""])],
  };
  C.register("gantt", typeGantt);
})();
