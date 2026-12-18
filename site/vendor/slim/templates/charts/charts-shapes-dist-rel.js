/* Slim charts from the shared data shapes, for the types in charts-dist.js and charts-rel.js
   (shapes: notes/dataviews-shapes.md, templates/dataviews/shapes.js). Adds to Charts.adapters (charts-shapes.js), so
   Charts.fromShape(type, envelope) -> spec, Charts.fits(type, stats) -> { ok, why } and Charts.viewsFor(envelope) cover
   these types too. Load after charts-shapes.js, charts-dist.js and charts-rel.js. */
(function () {
  "use strict";
  const C = window.Charts;
  if (!C || !C.dist || !C.rel) return;
  const T = (en, zh) => ({ en, zh });
  const ok = (en, zh) => ({ ok: true, why: T(en, zh) }), no = (en, zh) => ({ ok: false, why: T(en, zh) });
  const field = (env, role) => (env.roles || {})[role];
  const fieldsOf = (env) => [].concat(field(env, "fields") || []);
  const lab = (env) => { const m = env.measure || {}; return m.label ? { en: m.label, zh: m.zh || m.label } : undefined; };
  const axisOf = (env) => { const m = env.measure || {}; return { field: field(env, "value"), label: lab(env), format: m.format, domain: m.domain }; };
  const base = (env, type, extra) => ({ type, title: env.title, data: env.rows || [], key: field(env, "item") || undefined, intro: env.intro, ...extra });
  const groupBy = (env) => field(env, "group") || field(env, "series") || field(env, "category");
  const series = (env, role) => { const o = (env.order || {})[role]; return o ? o.map((k) => ({ key: k, label: k })) : undefined; };
  const better = (env, f) => { const b = ((env.better || {})[f]) || ((env.measure || {}).better); return b === "down" ? "min" : "max"; };
  const A = C.adapters || (C.adapters = {});

  /* ---------------- distributions ---------------- */
  A.histogram = { shapes: ["values", "distribution"], fromShape: (env) => base(env, "histogram", { x: axisOf(env) }),
    fits: (s) => (s.nG > 2 ? no("Several groups: one histogram can't compare them; use boxes or ridgelines.", "多组时一张直方图比不了；改用箱线图或山脊图。") : (s.nI || s.n) < 20 ? no("Under 20 values: a strip plot shows each one.", "少于 20 个值：点带图能显示每一个。")
      : ok(s.outliers ? "Shape of one measure; the long tail folds into one bin." : s.logNeeded ? "Shape of one measure, on a log axis (values span over 1,000×)." : "Shape, gaps and tails of one measure.", s.outliers ? "一个指标的分布形状；长尾合并成一箱。" : s.logNeeded ? "一个指标的分布，用对数轴（跨度超过 1,000 倍）。" : "一个指标的形状、空档和尾部。")) };
  A.strip = { shapes: ["values", "distribution"], fromShape: (env) => base(env, "strip", { x: axisOf(env), by: groupBy(env), series: series(env, "group"), mode: (env.rows || []).length > 300 ? "jitter" : "swarm" }),
    fits: (s) => ((s.nI || s.n) > 600 ? no("Over 600 dots merge; use a histogram, violin or hexbin.", "超过 600 个点会糊在一起；改用直方图、小提琴图或六边形分箱。") : ok("Every item visible and clickable.", "每个条目都看得见、点得开。")) };
  A.boxplot = { shapes: ["distribution", "values"], fromShape: (env) => base(env, "boxplot", { x: axisOf(env), by: groupBy(env), series: series(env, "group"), dots: (env.rows || []).length <= 600 }),
    fits: (s) => ((s.nG || 1) > 40 ? no("Over 40 groups: rows get too thin; show the top groups and a table.", "超过 40 组，行太窄；只显示主要几组，其余放表格。") : s.minGroup != null && s.minGroup < 5 ? ok("Some groups have under 5 items: their dots matter more than their box.", "有的组少于 5 个：点比箱体更有说服力。") : ok("Median and spread per group at a glance.", "一眼看到每组的中位数和离散程度。")) };
  A.violin = { shapes: ["distribution"], fromShape: (env) => base(env, "violin", { y: Object.assign(axisOf(env), { cut: (env.measure || {}).domain }), by: groupBy(env), series: series(env, "group") }),
    fits: (s) => (s.minGroup != null && s.minGroup < 30 ? no("Groups under 30 items: the smoothing invents shape; use boxes.", "每组少于 30 个：平滑会造出形状；改用箱线图。") : (s.nG || 1) > 12 ? no("Over 12 violins get thin; use a box plot.", "超过 12 个小提琴会很窄；改用箱线图。") : ok("Shape per group: two humps, heavy tails.", "每组的形状：双峰、长尾。")) };
  A.raincloud = { shapes: ["distribution"], fromShape: (env) => base(env, "raincloud", { x: axisOf(env), by: groupBy(env), series: series(env, "group") }),
    fits: (s) => ((s.nG || 1) > 8 ? no("Over 8 rows get tall; use a box plot.", "超过 8 行会很高；改用箱线图。") : s.maxGroup != null && s.maxGroup > 400 ? no("Over 400 items in a group: the rain merges; use a violin.", "一组超过 400 个：雨点会糊在一起；改用小提琴图。") : ok("Shape, summary and every item per group.", "每组的形状、概括和每个条目。")) };
  A.ridgeline = { shapes: ["distribution"], fromShape: (env) => base(env, "ridgeline", { x: Object.assign(axisOf(env), { cut: (env.measure || {}).domain }), by: groupBy(env), series: series(env, "group") }),
    fits: (s) => (!(s.ordered || {}).group ? no("The groups have no order; a ridgeline implies one. Use boxes.", "这些组没有顺序，山脊图暗示有顺序；改用箱线图。") : (s.nG || 1) < 4 ? no("Fewer than 4 groups: overlay densities instead.", "少于 4 组：改用叠加的密度曲线。") : ok("How the shape shifts across ordered groups.", "形状在有序分组之间怎么移动。")) };
  A.density = { shapes: ["distribution", "values"], fromShape: (env) => base(env, "density", { x: Object.assign(axisOf(env), { cut: (env.measure || {}).domain }), by: groupBy(env), series: series(env, "group") }),
    fits: (s) => ((s.nG || 1) > 4 ? no("Over 4 curves overlap; use ridgelines or boxes.", "超过 4 条曲线会重叠；改用山脊图或箱线图。") : s.discrete ? no("Few distinct values: smoothing invents values between them; use bars.", "取值很少：平滑会在中间造出数值；改用条形图。") : ok("Where values are likely, smoothed, for up to 4 groups.", "平滑后数值最可能落在哪，最多 4 组。")) };
  A.ecdf = { shapes: ["values", "distribution"], fromShape: (env) => base(env, "ecdf", { x: axisOf(env), by: groupBy(env), series: series(env, "group") }),
    fits: (s) => ((s.nG || 1) > 8 ? no("Over 8 step lines tangle.", "超过 8 条阶梯线会缠在一起。") : ok("Shares at or below any threshold, no bins to choose.", "任一阈值以下的比例，不用选分箱。")) };
  A.qq = { shapes: ["distribution", "values"], fromShape: (env) => { const g = groupBy(env), lv = g ? [...new Set((env.rows || []).map((r) => r[g]))] : []; return base(env, "qq", { y: axisOf(env), by: g, a: lv[0] ?? "_", b: lv[1] ?? "normal" }); },
    fits: (s) => ((s.nG || 1) > 2 ? ok("Compares the first two groups; pick others in the panel.", "对比前两组；可以在面板里换。") : ok("Quantile by quantile: where two distributions differ.", "逐个分位数：两个分布在哪里不同。")) };

  /* ---------------- relationships ---------------- */
  const pair = (env) => { const f = fieldsOf(env); return { x: { field: f[0], label: f[0] }, y: { field: f[1], label: f[1] } }; };
  A.scatter2 = { shapes: ["multivariate", "paired"], fromShape: (env) => (env.shape === "paired" ? base(env, "scatter2", { x: { field: field(env, "before"), label: T("Before", "之前") }, y: { field: field(env, "after"), label: T("After", "之后") }, margins: false, diagonal: true, diagonalLabel: T("no change", "没有变化") })
      : base(env, "scatter2", { ...pair(env), by: field(env, "group"), series: series(env, "group") })),
    fits: (s, env) => (env && env.shape === "multivariate" && (s.nF || 0) < 2 ? no("Needs two numeric fields.", "需要两个数值字段。") : (s.nI || s.n) > 2500 ? ok("Over 2,500 points: drawn as hexagons; brushing still works.", "超过 2,500 个点：画成六边形；框选照常可用。") : ok("How items spread on two measures, by group.", "条目在两个指标上怎么分布，按组看。")) };
  A.hexbin = { shapes: ["multivariate"], fromShape: (env) => base(env, "hexbin", pair(env)),
    fits: (s) => ((s.nI || s.n) < 800 ? no("Under ~800 points each hexagon holds a few; use a scatter.", "少于约 800 个点，每格只有几个；改用散点图。") : ok("Where thousands of points concentrate.", "上千个点集中在哪里。")) };
  A.regression = { shapes: ["multivariate"], fromShape: (env) => base(env, "regression", { ...pair(env), by: field(env, "group") }),
    fits: (s) => ((s.nI || s.n) < 8 ? no("Under 8 points a fitted line says little.", "少于 8 个点，拟合线说明不了什么。") : ok("A trend and how sure we are of it (never a cause).", "趋势及其可信程度（不是因果）。")) };
  A.bubble = { shapes: ["multivariate"], fromShape: (env) => { const f = fieldsOf(env); return base(env, "bubble", { x: { field: f[0], label: f[0] }, y: { field: f[1], label: f[1] }, size: { field: f[2], label: f[2] }, by: field(env, "group"), label: field(env, "item") }); },
    fits: (s) => ((s.nF || 0) < 3 ? no("A bubble needs a third numeric field for its size.", "气泡图需要第三个数值字段表示大小。") : (s.nI || s.n) > 60 ? no("Over 60 bubbles overlap; use a scatter.", "超过 60 个气泡会重叠；改用散点图。") : ok("Two measures and a size per item.", "每个条目两个指标加一个规模。")) };
  A.parallel = { shapes: ["multivariate"], fromShape: (env) => base(env, "parallel", { dims: fieldsOf(env).map((f) => ({ field: f, label: f, better: (env.better || {})[f] ? better(env, f) : undefined })), by: field(env, "group"), series: series(env, "group") }),
    fits: (s) => ((s.nF || 0) < 3 ? no("Fewer than 3 fields: use a scatter.", "少于 3 个字段：改用散点图。") : (s.nF || 0) > 15 ? no("Over 15 axes: pick the fields that matter, or use a correlation matrix.", "超过 15 根轴：先挑重要的字段，或改用相关矩阵。") : (s.nI || s.n) > 500 ? ok("Over 500 lines: drawn faint without hover; brush the axes.", "超过 500 条线：画得很淡、不显示悬停；在轴上框选。") : ok("Each item across many measures; brush any axis.", "每个条目在多个指标上的表现；任一轴可框选。")) };
  A.radar = { shapes: ["seriesByCategory"], fromShape: (env) => base(env, "radar", { by: field(env, "series"), cat: field(env, "category"), value: field(env, "value"), domain: (env.measure || {}).domain || [0, 1], format: (env.measure || {}).format, series: series(env, "series") }),
    fits: (s) => (s.nC < 3 ? no("Fewer than 3 dimensions: use bars.", "少于 3 个维度：改用条形图。") : s.nC > 14 ? no("Over 14 axes: use a heat matrix or grouped dots.", "超过 14 根轴：改用热力矩阵或分组点图。") : s.sameScale === false ? no("Dimensions on different scales can't share a radar.", "量纲不同的维度不能共用一张雷达图。")
      : s.nS >= 7 ? ok("7+ series: one small radar each over the median outline.", "7 组以上：每组一个小雷达图，叠在中位数轮廓上。") : s.nS >= 4 ? ok("4–6 series: outlines only; hover or pin one to fill it.", "4–6 组：只画轮廓；悬停或固定某一组时填充。") : ok("A profile across dimensions; read the numbers, not the area.", "各维度上的轮廓；看数字，别看面积。")) };
  A.heatmap = { shapes: ["seriesByCategory", "contingency", "pairwise"], fromShape: (env) => { const r = field(env, "row") || field(env, "category"), cc = field(env, "col") || field(env, "series"), v = field(env, "value"), rows = env.rows || [];
      const R = [...new Set(rows.map((d) => d[r]))], Cc = [...new Set(rows.map((d) => d[cc]))], at = new Map(rows.map((d) => [d[r] + "\u0000" + d[cc], v ? d[v] : 1]));
      return { type: "heatmap", title: env.title, data: [], rows: R.map(String), cols: Cc.map(String), value: (a, b) => at.get(a + "\u0000" + b) ?? null, scale: (env.measure || {}).domain && (env.measure || {}).domain[1] === 1 ? "score" : "one", format: (env.measure || {}).format }; },
    fits: (s) => (s.density != null && s.density < 0.5 ? no("Most cells would be empty: use a bar chart (§11).", "大部分格子会是空的：改用条形图（§11）。") : ok((s.nR || s.nC) > 30 ? "A dense grid; labels thin out and name themselves on hover." : "Where a full grid is high or low.", (s.nR || s.nC) > 30 ? "满格的大表；标签按间隔显示，悬停时显示全名。" : "满格的表里哪里高、哪里低。")) };
  A.pareto = { shapes: ["multivariate"], fromShape: (env) => { const f = fieldsOf(env); return base(env, "pareto", { x: { field: f[0], label: f[0], better: better(env, f[0]) }, y: { field: f[1], label: f[1], better: better(env, f[1]) }, by: field(env, "group") }); },
    fits: (s, env) => ((s.nF || 0) < 2 ? no("Needs two measures that trade off.", "需要两个此消彼长的指标。") : !(env && env.better) ? ok("Set which way is better on each axis in the panel.", "在面板里设定每个轴哪个方向更好。") : ok("Which items nothing beats on both measures.", "哪些条目在两个指标上都没被同时胜过。")) };

  /* ---------------- hierarchy and flow ---------------- */
  const tree = (env) => { const id = field(env, "id"), p = field(env, "parent"), v = field(env, "value"), l = field(env, "label"); return (env.rows || []).map((r) => ({ id: r[id], parent: r[p], value: v ? r[v] : undefined, label: l ? r[l] : r[id] })); };
  A.treemap = { shapes: ["hierarchy"], fromShape: (env) => ({ type: "treemap", title: env.title, data: tree(env) }),
    fits: (s) => (!s.hasValue ? no("Needs a size per leaf.", "每个叶子需要一个大小。") : s.leaves > 400 ? no("Over 400 leaves: use an indented tree with bars.", "超过 400 个叶子：改用带条形的缩进树。") : ok(s.depth > 2 ? "Two levels at a time; click a group to go deeper." : "Which parts make up the whole.", s.depth > 2 ? "一次显示两层；点一组往下钻。" : "整体由哪些部分组成。")) };
  A.icicle = { shapes: ["hierarchy"], fromShape: (env) => ({ type: "icicle", title: env.title, data: tree(env) }),
    fits: (s) => (!s.hasValue ? no("Needs a size per leaf.", "每个叶子需要一个大小。") : s.depth > 6 ? no("Over 6 levels: use an indented tree.", "超过 6 层：改用缩进树。") : ok("How the whole splits, level by level.", "整体逐层怎么拆分。")) };
  A.sankey = { shapes: ["flow"], fromShape: (env) => { const sf = field(env, "source"), tf = field(env, "target"), vf = field(env, "value"); return { type: "sankey", title: env.title, data: (env.rows || []).map((r) => ({ source: r[sf], target: r[tf], value: vf ? r[vf] : 1 })), stages: env.stages }; },
    fits: (s) => (s.nNodes > 25 ? no("Over 25 nodes turn into noodles: use a source × target matrix.", "超过 25 个节点会乱成一团：改用来源 × 去向矩阵。") : s.nLinks > 12 && s.linkFill > 0.7 ? no("Nearly every source feeds every target: the ribbons cross into a tangle; use a source × target matrix or heatmap.", "几乎每个来源都流向每个去向：带子交叉成一团；改用来源 × 去向矩阵或热力图。") : ok("Where items went, stage by stage.", "条目一步步去了哪里。")) };
  A.funnel = { shapes: ["byCategory"], fromShape: (env) => base(env, "funnel", { step: field(env, "category"), value: field(env, "value") }),
    fits: (s, env) => (!(s.ordered || {}).category ? no("A funnel needs steps in a fixed order.", "漏斗图需要固定顺序的步骤。") : env && env.rows && env.rows.some((r, i, a) => i && +r[field(env, "value")] > +a[i - 1][field(env, "value")]) ? no("Counts rise somewhere, so items skip or repeat steps: use a sankey.", "有一步的数量变多了，说明有跳过或重复：改用桑基图。") : ok("What is left after each step, and the biggest drop.", "每一步之后还剩多少，哪一步掉得最多。")) };

  /* ---------------- sets, networks, time spans (charts-sets-graph-time.js) ---------------- */
  A.upset = { shapes: ["sets"], fromShape: (env) => base(env, "upset", { item: field(env, "item"), sets: field(env, "sets") }),
    fits: (s) => ((s.nSets || 0) < 2 ? no("One set has no intersections; use bars.", "只有一个集合，没有交集；改用条形图。") : (s.nSets || 0) <= 3 ? ok("2–3 sets: a Venn diagram also works; UpSet gives exact counts.", "2–3 个集合：韦恩图也可以；UpSet 给出准确数量。") : (s.nSets || 0) > 15 ? no("Over 15 sets: show the largest 15, the rest as \"other\".", "超过 15 个集合：只显示最大的 15 个，其余合为“其他”。") : ok("Which combinations of sets items share, by size.", "条目同时属于哪些集合，按数量排序。")) };
  A.network = { shapes: ["network"], fromShape: (env) => ({ type: "network", title: env.title, nodes: env.nodes || [], edges: env.edges || [], types: env.types }),
    fits: (s) => ((s.nNodes || 0) < 3 ? no("Fewer than 3 nodes: a list says it.", "少于 3 个节点：列表就够了。") : (s.nNodes || 0) > 300 || ((s.nNodes || 0) > 40 && (s.edgeDensity || 0) > 0.06) ? ok("Dense or large: drawn as an adjacency matrix ordered by cluster.", "密集或节点多：画成按聚类排序的邻接矩阵。") : ok("What connects to what, coloured by cluster and edge type.", "谁和谁相连，按聚类和边的类型着色。")) };
  A.gantt = { shapes: ["events"], fromShape: (env) => base(env, "gantt", { lane: field(env, "lane"), start: field(env, "start"), end: field(env, "end"), label: field(env, "label") || field(env, "title") }),
    fits: (s) => (!s.hasEnd ? ok("Events without an end are drawn as milestones; give an end to see spans.", "没有结束时间的事件画成里程碑；有结束时间才能看到时长。") : (s.nI || 0) > 800 ? no("Over 800 events: use a calendar of counts per day.", "超过 800 个事件：改用按天计数的日历。") : ok("Who did what when, overlaps stacked within each row.", "谁在什么时候做了什么，同一行里的重叠会叠开。")) };

  // fallbacks when charts-shapes.js isn't loaded
  if (!C.fromShape) C.fromShape = (type, env) => { const a = A[type]; if (!a) throw new Error(`Charts.fromShape: no adapter for "${type}"`); return a.fromShape(env); };
  if (!C.fits) C.fits = (type, s, env) => { const a = A[type]; return a ? a.fits(s || {}, env) : no("No such chart type.", "没有这种图表。"); };
})();
