/* Slim charts from the shared data shapes (templates/dataviews, notes/dataviews-shapes.md).
   Charts.fromShape(type, envelope) -> spec for Charts.mount; Charts.fits(type, stats) -> { ok, why }; Charts.viewsFor(shape).
   Needs charts-core.js and charts-basic.js. DataShapes.describe() supplies the stats when it is loaded. */
(function () {
  "use strict";
  const C = window.Charts;
  if (!C) return;
  const T = (en, zh) => ({ en, zh });
  const ok = (en, zh) => ({ ok: true, why: T(en, zh) }), no = (en, zh) => ({ ok: false, why: T(en, zh) });
  const field = (env, role) => (env.roles || {})[role];
  const measure = (env) => { const m = env.measure || {}; return { label: m.label ? { en: m.label, zh: m.zh || m.label } : undefined, format: m.format, domain: m.domain }; };
  const better = (env) => ((env.measure || {}).better === "down" ? "down" : undefined);
  const stats = (env) => (env.stats ? env.stats : window.DataShapes && window.DataShapes.describe ? window.DataShapes.describe(env).stats : {});
  const base = (env, type, extra) => ({ type, title: env.title, data: env.rows || [], intro: env.intro, ...extra });
  // long rows for before / after pairs: { item, when: "before" | "after", value }
  const pairsLong = (env) => { const it = field(env, "item"), bf = field(env, "before"), af = field(env, "after");
    return (env.rows || []).flatMap((r) => [{ item: r[it], when: "Before", value: r[bf] }, { item: r[it], when: "After", value: r[af] }]); };
  const pairSeries = (env) => [{ key: "Before", label: T(env.beforeLabel || "Before", env.beforeLabelZh || "之前"), color: "base" }, { key: "After", label: T(env.afterLabel || "After", env.afterLabelZh || "之后") }];

  /* ---------------------------------------------------------------- one adapter per chart type */
  const A = {};
  const timeLine = (type, extra = {}) => (env) => { const m = measure(env);
    return base(env, type, { x: { field: field(env, "time"), type: "time" }, y: { field: field(env, "value"), label: m.label, format: m.format, domain: m.domain }, by: field(env, "series"), key: field(env, "item") || undefined, ...extra }); };
  A.line = { shapes: ["timeSeries", "seriesByCategory"], fromShape: (env) => {
      if (env.shape === "seriesByCategory") { const m = measure(env); return base(env, "line", { x: { field: field(env, "category") }, y: { field: field(env, "value"), label: m.label, format: m.format, domain: m.domain }, by: field(env, "series") }); }
      return timeLine("line")(env); },
    fits: (s, env) => { if (env && env.shape === "seriesByCategory" && !(s.ordered || {}).category) return no("Categories have no order, so a line would invent a trend.", "类别没有顺序，连线会造出趋势。");
      return s.nS > 10 ? no("Over 10 lines tangle; small multiples show each one.", "超过 10 条线会缠在一起；小图组能分开显示。") : s.nS > 6 ? ok("7–10 lines: drawn thinner, hover one to light it.", "7–10 条线：画得更细，悬停一条可高亮。") : ok("Up to 6 lines, each named at its end.", "最多 6 条线，名字写在线尾。"); } };
  A.area = { shapes: ["timeSeries"], fromShape: timeLine("area"), fits: (s) => (s.nS > 1 ? no("Several shaded series cover each other; use lines.", "几组阴影会互相遮挡；改用折线。") : ok("One series: the shade gives the level weight.", "一组序列：阴影让高低更有分量。")) };
  A.stackedArea = { shapes: ["timeSeries"], fromShape: timeLine("stackedArea"), fits: (s) => (s.nS < 2 ? no("One series has nothing to stack.", "只有一组，没什么可堆叠。") : s.negatives ? no("Negative values can't be stacked.", "负值不能堆叠。") : ok(s.nS > 6 ? "Over 6 layers: the smallest join \"Other\"." : "Parts of a total over time.", s.nS > 6 ? "超过 6 层：最小的合并为“其他”。" : "随时间变化的总量与构成。")) };
  A.stream = { shapes: ["timeSeries"], fromShape: timeLine("stream"), fits: (s) => (s.nS < 5 ? no("A stream needs 5 or more layers; stack them instead.", "流图至少要 5 层；改用堆叠面积图。") : ok("Many layers whose overall rhythm matters; amounts can't be read.", "层数多、看整体节奏；读不出具体数量。")) };
  A.step = { shapes: ["timeSeries"], fromShape: timeLine("step"), fits: (s) => (s.nS > 6 ? no("Over 6 step lines overlap on their flat runs.", "超过 6 条阶梯线，水平段会重叠。") : ok("Values that hold until an event changes them.", "数值保持到某个事件才改变。")) };
  A.cumulative = { shapes: ["timeSeries"], fromShape: timeLine("cumulative", { points: false }), fits: (s) => (s.negatives ? no("Running sums of negative values are hard to read.", "含负值的累计很难读。") : s.nS > 6 ? no("Over 6 running totals tangle.", "超过 6 条累计线会缠在一起。") : ok("Progress toward a total or a plan.", "朝着总量或计划的进度。")) };
  A.sparkline = { shapes: ["timeSeries"], fromShape: timeLine("sparkline", { area: "gradient" }), fits: (s) => (s.nS > 1 ? no("A sparkline holds one series.", "迷你走势图只放一组。") : ok("The recent trend beside a number.", "数字旁边的近期走势。")) };
  A.calendar = { shapes: ["timeSeries", "events"], fromShape: (env) => {
      if (env.shape === "events") { const st = field(env, "start"), by = new Map(); (env.rows || []).forEach((r) => { const d = new Date(r[st]); d.setHours(0, 0, 0, 0); by.set(+d, (by.get(+d) || 0) + 1); });
        return base(env, "calendar", { data: [...by].map(([t, n]) => ({ date: new Date(t), value: n })), valueLabel: T("Events", "事件") }); }
      return base(env, "calendar", { date: field(env, "time"), value: field(env, "value"), valueLabel: measure(env).label }); },
    fits: (s, env) => (env && env.shape === "timeSeries" && s.nS > 1 ? no("A calendar shows one daily series.", "日历只显示一组每日数据。") : s.spanDays != null && s.spanDays < 42 ? no("Under 6 weeks: use columns per day.", "不到 6 周：用每天一根柱子。") : ok("Daily rhythm over months.", "几个月的每日节奏。")) };

  const catSpec = (type, extra = {}) => (env) => { const m = measure(env); return base(env, type, { cat: field(env, "category") || field(env, "item"), value: field(env, "value"), key: field(env, "category") || field(env, "item"), valueAxis: { label: m.label, format: m.format, domain: m.domain }, sort: env.shape === "ranked" || !(env.ordered || []).includes("category") ? "desc" : undefined, ...extra }); };
  A.bar = { shapes: ["byCategory", "ranked", "partWhole"], fromShape: catSpec("bar"), fits: (s) => (s.nC > 60 ? no("Over 60 bars: show the top 20 and a table.", "超过 60 根：显示前 20 名，其余放表格。") : ok(s.nC > 8 || s.labelMax > 10 ? "Sorted horizontal bars; long lists scroll inside the block." : "Bars compare lengths exactly.", s.nC > 8 || s.labelMax > 10 ? "排序的横向条形；列表长时在区块内滚动。" : "条形能精确比较长度。")) };
  A.column = { type: "bar", shapes: ["byCategory"], fromShape: catSpec("bar", { horizontal: false }), fits: (s) => (s.nC > 12 || s.labelMax > 10 ? no("Many or long labels: turn the bars horizontal.", "标签多或长：改用横向条形。") : ok("A few short categories or ordered bins.", "少量短类别或有序分档。")) };
  A.lollipop = { shapes: ["byCategory", "ranked"], fromShape: catSpec("lollipop"), fits: (s) => (s.nC < 6 ? no("Few rows: plain bars read better.", "行数少：普通条形更好读。") : ok("Many rows with less ink than bars.", "行数多，比条形更轻。")) };
  A.divergingBar = { shapes: ["byCategory", "paired"], fromShape: (env) => { if (env.shape === "paired") { const it = field(env, "item"), bf = field(env, "before"), af = field(env, "after"); return base(env, "divergingBar", { data: (env.rows || []).map((r) => ({ label: r[it], value: r[af] - r[bf] })), valueAxis: { label: T("Change", "变化"), format: measure(env).format } }); } return catSpec("divergingBar")(env); },
    fits: (s, env) => (env && env.shape === "byCategory" && !s.negatives ? no("All values are positive: plain bars read better.", "数值全为正：普通条形更好读。") : ok("Change against a baseline, gains right and losses left.", "相对基线的变化，增向右、减向左。")) };
  A.donut = { shapes: ["partWhole"], fromShape: (env) => base(env, "donut", { cat: field(env, "category"), value: field(env, "value") }), fits: (s) => (s.negatives ? no("Parts of a whole can't be negative.", "部分不能为负。") : s.nC > 5 ? no("More than 5 parts: angles are hard to compare; use bars.", "超过 5 份：角度难比较；改用条形。") : ok("2–5 parts, the total in the middle.", "2–5 份，中间放总数。")) };
  A.waterfall = { shapes: ["byCategory"], fromShape: catSpec("waterfall", { sort: undefined }), fits: (s, env) => (!(env && env.waterfall) ? no("Needs a start total and signed steps.", "需要起始总量和带正负的变化。") : ok("How a total moved, step by step.", "总量一步步怎么变。")) };
  A.bullet = { shapes: ["byCategory"], fromShape: catSpec("bullet", { sort: undefined }), fits: (s, env) => (!(env && env.target) ? no("Needs a target per row.", "每行需要一个目标值。") : ok("A value against its target and bands.", "数值对照目标和区间。")) };
  A.meters = { shapes: ["byCategory"], fromShape: catSpec("meters", { sort: undefined }), fits: (s, env) => (!(env && (env.measure || {}).domain) ? no("Meters need a maximum.", "进度条需要一个上限。") : ok("Progress per row toward a maximum.", "每行朝上限的进度。")) };
  A.rings = { shapes: ["byCategory"], fromShape: (env) => ({ ...catSpec("rings", { sort: undefined })(env), max: ((env.measure || {}).domain || [0, 1])[1] }), fits: (s, env) => (!(env && (env.measure || {}).domain) ? no("Rings need a maximum.", "进度环需要一个上限。") : s.nC > 6 ? no("Over 6 rings: use meters.", "超过 6 个：改用进度条。") : ok("Progress of a few items toward a goal.", "少数几项朝目标的进度。")) };

  const sbc = (type, extra = {}) => (env) => { const m = measure(env); return base(env, type, { cat: field(env, "category") || field(env, "row"), by: field(env, "series") || field(env, "col"), value: field(env, "value"), valueAxis: { label: m.label, format: m.format, domain: m.domain }, ...extra }); };
  A.groupedBar = { shapes: ["seriesByCategory", "contingency"], fromShape: sbc("groupedBar"), fits: (s) => (s.nS > 6 ? no("Over 6 bars per group can't be told apart; it draws a dot plot instead.", "每组超过 6 根柱分不清；会改画成点图。") : s.nC > 10 ? no("Over 10 groups is too dense; use the dot plot.", "超过 10 组太密；改用点图。") : ok("A few series inside each category.", "每个类别里比较少数几个序列。")) };
  A.stackedBar = { shapes: ["contingency", "seriesByCategory", "partWhole"], fromShape: (env) => (env.shape === "partWhole" ? base(env, "stackedBar", { cat: () => "", by: field(env, "category"), value: field(env, "value"), percent: true, horizontal: true }) : sbc("stackedBar")(env)),
    fits: (s, env) => (env && env.shape === "seriesByCategory" && !(env.measure || {}).additive ? no("Scores don't add up; stacking them misleads. Use grouped bars or dots.", "分数不能相加，堆叠会误导。改用分组柱或点图。") : s.negatives ? no("Negative values can't be stacked.", "负值不能堆叠。") : ok(s.nS > 6 ? "Over 6 parts: the smallest join \"Other\"." : "Parts of each total, or the mix per row (100%).", s.nS > 6 ? "超过 6 部分：最小的合并为“其他”。" : "每行总量的构成，或每行的比例（100%）。")) };
  A.dot = { shapes: ["seriesByCategory"], fromShape: sbc("dot"), fits: (s) => (s.nS > 10 ? no("Over 10 dots per row overlap.", "每行超过 10 个点会重叠。") : ok("Several values per row on one scale.", "每行几个数值放在同一刻度上。")) };
  A.dumbbell = { shapes: ["paired", "seriesByCategory"], fromShape: (env) => (env.shape === "paired" ? base(env, "dumbbell", { data: pairsLong(env), cat: "item", by: "when", value: "value", series: pairSeries(env), better: better(env), valueAxis: { label: measure(env).label, format: measure(env).format } }) : sbc("dumbbell")(env)),
    fits: (s, env) => (env && env.shape === "seriesByCategory" && s.nS !== 2 ? no("A dumbbell joins exactly two values per row.", "哑铃图每行只连两个值。") : s.nI > 60 ? no("Over 60 rows: show the biggest changes and a table.", "超过 60 行：显示变化最大的几行和表格。") : ok("Before and after per row, sorted by change.", "每行前后对比，按变化排序。")) };
  A.slope = { shapes: ["paired", "seriesByCategory"], fromShape: (env) => (env.shape === "paired" ? base(env, "slope", { data: pairsLong(env), cat: "item", by: "when", value: "value", series: pairSeries(env), better: better(env), valueAxis: { format: measure(env).format } })
      : base(env, "slope", { cat: field(env, "series"), by: field(env, "category"), value: field(env, "value"), valueAxis: { format: measure(env).format } })),
    fits: (s, env) => (env && env.shape === "seriesByCategory" && s.nC !== 2 ? no("A slope chart needs exactly two moments.", "坡度图只能有两个时刻。") : (s.nI || s.nS) > 30 ? no("Over 30 items: a dumbbell sorted by change reads better.", "超过 30 项：按变化排序的哑铃图更好读。") : ok((s.nI || s.nS) > 12 ? "13–30 items: the biggest changes are named, the rest pale." : "Each item's two values, named on both sides.", (s.nI || s.nS) > 12 ? "13–30 项：只标出变化最大的，其余变浅。" : "每项的两个值，两侧都标名字。")) };
  A.bump = { shapes: ["timeSeries", "seriesByCategory"], fromShape: (env) => base(env, "bump", { x: { field: field(env, "time") || field(env, "category") }, by: field(env, "series"), value: field(env, "value"), better: better(env), valueFormat: measure(env).format }),
    fits: (s) => (s.nS < 3 ? no("Ranks of fewer than 3 items say little.", "少于 3 项的名次没什么信息。") : s.nP != null && s.nP > 20 ? no("Over 20 moments: ranks flicker; use a line chart.", "超过 20 个时刻，名次来回跳；改用折线。") : ok(s.nS > 8 ? "Over 8 items: the top 3 coloured, hover any other." : "How ranks change over time.", s.nS > 8 ? "超过 8 项：前 3 名着色，悬停看其他。" : "名次随时间怎么变。")) };
  A.combo = { shapes: [], fromShape: (env) => base(env, "combo", env.combo || {}), fits: () => no("Needs a count and a rate chosen by hand.", "需要手动指定一个数量和一个比率。") };

  /* ---------------------------------------------------------------- public */
  C.adapters = A;
  C.fromShape = (type, env) => { const a = A[type]; if (!a) throw new Error(`Charts.fromShape: no adapter for "${type}"`); return a.fromShape(env); };
  C.fits = (type, statsOrEnv, env) => { const a = A[type]; if (!a) return no("No such chart type.", "没有这种图表。"); const s = statsOrEnv && (statsOrEnv.rows || statsOrEnv.shape) ? stats(statsOrEnv) : statsOrEnv || {}; return a.fits(s, env || (statsOrEnv && statsOrEnv.rows ? statsOrEnv : null)); };
  // every chart type of this file that can draw a shape, with fits() for this data
  C.viewsFor = (env) => { const s = stats(env); return Object.keys(A).filter((k) => A[k].shapes.includes(env.shape)).map((k) => ({ type: A[k].type || k, view: k, ...A[k].fits(s, env) })); };
})();
