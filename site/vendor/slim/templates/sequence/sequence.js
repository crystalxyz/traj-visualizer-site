/* Slim sequences: one ordered path of events (timelines, progress, changelogs, version lines), possibly with branches.
   Vanilla JS, no dependencies, offline. Needs references/tokens.css and sequence.css.

   sequence.js          the model (dates, categories, status, tracks), describe / fits / suggest / fromShape, cards
                        (hover, pinned), the shared SVG scene renderer, label packing, reveal (draw-in, replay),
                        selection (hover previews, click locks, empty click returns to the overview), keys, legend,
                        live updates and the automatic switch for narrow blocks
   sequence-paths.js    SVG layouts: rail (horizontal time rail), snake (serpentine stations), metro (forking tracks;
                        a git-log column when narrow), stem (organic stem with leaves)
   sequence-flow.js     HTML layouts: spine (vertical, long text, sticky dates), stepper (stages with status)

   Sequence.mount(el, { events, tracks, categories, now, layout }) → api; see README.md for the schema.
   Cards use the charts core (Charts.tip) when it is on the page, so a pinned card looks like a chart's. */
(function (root) {
  "use strict";
  const Seq = (root.Sequence = root.Sequence || {});
  const NS = "http://www.w3.org/2000/svg";
  const EASE = (Seq.EASE = "cubic-bezier(.22,.8,.24,1)"), SPRING = (Seq.SPRING = "cubic-bezier(.34,1.56,.64,1)");

  /* ---------------------------------------------------------------- small helpers */
  const esc = (Seq.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
  const clamp = (Seq.clamp = (v, a, b) => Math.max(a, Math.min(b, v)));
  const f1 = (Seq.f1 = (v) => Math.round(v * 10) / 10);
  Seq.reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") || document.documentElement.classList.contains("swap");
  Seq.zh = () => /^zh/i.test(document.documentElement.lang || "");
  Seq.t = (en, zh) => (Seq.zh() && zh ? zh : en);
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
  const L = (Seq.L = SlimText.for("Sequence", (en, zh) => Seq.t(en, zh)));
  Seq.h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  Seq.svgEl = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); if (attrs) for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
  Seq.isCJK = (s) => CJK.test(s || "");

  // text width for layout (canvas); lines() wraps by words, CJK by characters
  const mctx = document.createElement("canvas").getContext("2d");
  const FONT = (Seq.FONT = "Inter, 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC', system-ui, sans-serif");
  Seq.measure = (s, size = 12, weight = 500) => { mctx.font = `${weight} ${size}px ${FONT}`; return mctx.measureText(String(s ?? "")).width; };
  Seq.lines = (s, maxW, size = 12, weight = 500) => {
    s = String(s ?? ""); if (!s) return 0; mctx.font = `${weight} ${size}px ${FONT}`;
    const toks = s.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]|[^\s\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]+\s*|\s+/g) || [];
    let n = 1, w = 0;
    for (const t of toks) { const tw = mctx.measureText(t).width; if (w + tw > maxW && w > 0) { n++; w = mctx.measureText(t.trimStart()).width; } else w += tw; }
    return n;
  };

  /* ---------------------------------------------------------------- dates */
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DAY = 864e5;
  Seq.DAY = DAY;
  // "2026", "2026-03", "2026-03-04", "2026-03-04T10:20", a Date, ms since 1970, or a plain number (a step, an epoch)
  Seq.parseT = (v) => {
    if (v == null || v === "") return null;
    if (v instanceof Date) return { t: v.getTime(), p: "day" };
    if (typeof v === "number") return v > 1e11 ? { t: v, p: "day" } : v >= 1000 && v <= 3000 && Number.isInteger(v) ? { t: Date.UTC(v, 0, 1), p: "year" } : { t: v, p: "num" };
    const s = String(v).trim(); let m;
    if ((m = /^(\d{4})$/.exec(s))) return { t: Date.UTC(+m[1], 0, 1), p: "year" };
    if ((m = /^(\d{4})-(\d{1,2})$/.exec(s))) return { t: Date.UTC(+m[1], +m[2] - 1, 1), p: "month" };
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) return { t: Date.UTC(+m[1], +m[2] - 1, +m[3]), p: "day" };
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})/.exec(s))) return { t: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]), p: "time" };
    const d = Date.parse(s); return isNaN(d) ? null : { t: d, p: "day" };
  };
  // full: "4 Mar 2026" / "2026年3月4日"; short drops the year when the whole sequence sits in one year
  Seq.fmtT = (pt, o = {}) => {
    if (!pt) return Seq.t("date unknown", "日期未知");
    if (pt.p === "num") return String(pt.t);
    // from: the start of a range, so its end drops a year it repeats ("1 Jul 2026 – 28 Jul")
    const d = new Date(pt.t), y = d.getUTCFullYear(), mo = d.getUTCMonth(), da = d.getUTCDate(), zh = Seq.zh(), noY = o.short && (o.oneYear || (o.from && new Date(o.from.t).getUTCFullYear() === y));
    const hm = pt.p === "time" ? ` ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}` : "";
    if (pt.p === "year") return zh ? `${y}年` : String(y);
    if (pt.p === "month") return zh ? (noY ? `${mo + 1}月` : `${y}年${mo + 1}月`) : noY ? MON[mo] : `${MON[mo]} ${y}`;
    return zh ? (noY ? `${mo + 1}月${da}日` : `${y}年${mo + 1}月${da}日`) + hm : (noY ? `${da} ${MON[mo]}` : `${da} ${MON[mo]} ${y}`) + hm;
  };
  Seq.fmtSpan = (ms) => {
    const d = ms / DAY;
    if (d < 1.5) return Seq.t("1 day", "1 天");
    if (d < 45) return Seq.t(`${Math.round(d)} days`, `${Math.round(d)} 天`);
    if (d < 540) { const m = Math.round(d / 30.4); return Seq.t(`${m} month${m > 1 ? "s" : ""}`, `${m} 个月`); }
    const y = Math.round((d / 365.25) * 2) / 2; return Seq.t(`${y} years`, `${y} 年`);
  };
  // time ticks: the smallest unit whose labels sit at least `minPx` apart; x(t) maps time to pixels
  const TICK_UNITS = [["day", 1], ["week", 7], ["month", 30.4], ["quarter", 91.3], ["year", 365.25], ["2y", 730.5], ["5y", 1826], ["10y", 3652]];
  // the tick unit of a mounted sequence, with the same hysteresis as its other size-driven choices (S.past)
  Seq.tickUnit = (S, key, pxPerDay, minPx = 64) => (TICK_UNITS.find(([u, d]) => (S && S.past ? S.past(key + ":" + u, d * pxPerDay, minPx, minPx * 0.12) : d * pxPerDay >= minPx)) || TICK_UNITS[TICK_UNITS.length - 1])[0];
  Seq.ticks = (t0, t1, pxPerDay, minPx = 64, unit) => {
    const units = TICK_UNITS;
    const u = unit || (units.find(([, d]) => d * pxPerDay >= minPx) || units[units.length - 1])[0];
    const out = [], d0 = new Date(t0);
    let y = d0.getUTCFullYear(), m = d0.getUTCMonth(), day = d0.getUTCDate();
    let cur;
    if (u === "day") cur = Date.UTC(y, m, day);
    else if (u === "week") { cur = Date.UTC(y, m, day); const wd = new Date(cur).getUTCDay(); cur -= ((wd + 6) % 7) * DAY; }
    else if (u === "month") cur = Date.UTC(y, m, 1);
    else if (u === "quarter") cur = Date.UTC(y, m - (m % 3), 1);
    else { const step = u === "year" ? 1 : parseInt(u, 10); cur = Date.UTC(y - (y % step), 0, 1); }
    let guard = 0;
    while (cur <= t1 && guard++ < 400) {
      if (cur >= t0) out.push({ t: cur, u });
      const c = new Date(cur);
      if (u === "day") cur += DAY; else if (u === "week") cur += 7 * DAY;
      else if (u === "month") cur = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1);
      else if (u === "quarter") cur = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 3, 1);
      else cur = Date.UTC(c.getUTCFullYear() + (u === "year" ? 1 : parseInt(u, 10)), 0, 1);
    }
    return out;
  };
  Seq.tickLabel = (tk, first) => {
    const d = new Date(tk.t), y = d.getUTCFullYear(), m = d.getUTCMonth(), zh = Seq.zh();
    if (/y$|year/.test(tk.u)) return zh ? `${y}` : String(y);
    if (tk.u === "month" || tk.u === "quarter") return m === 0 || first ? (zh ? `${y}年${m + 1}月` : `${MON[m]} ${y}`) : zh ? `${m + 1}月` : MON[m];
    return zh ? `${m + 1}月${d.getUTCDate()}日` : `${d.getUTCDate()} ${MON[m]}`;
  };

  /* ---------------------------------------------------------------- the model */
  const STATUS = ["done", "current", "upcoming", "blocked", "skipped"];
  Seq.STATUS = STATUS;
  Seq.statusName = (s) => ({ done: Seq.t("Done", "已完成"), current: Seq.t("In progress", "进行中"), upcoming: Seq.t("Upcoming", "未开始"), blocked: Seq.t("Blocked", "受阻"), skipped: Seq.t("Skipped", "已跳过") }[s] || s);
  // the verdict-free series palette for categories and tracks, in the reader's designer order through the colour plan
  // (templates/encode/: n = how many the view shows; up to four, no two near hues); status keeps its own small set
  const slotOf = (i, n) => { const E = root.Encode, s = E && E.few ? E.few(E.slots(), n || 10) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; return s[i % s.length]; };
  Seq.color = (i, n) => `var(--series-${slotOf(i, n)})`;
  Seq.ink = (i, n) => `var(--series-${slotOf(i, n)}-ink)`;
  Seq.statusColor = (s) => ({ done: "var(--accent-fill)", current: "var(--accent-fill)", upcoming: "var(--sq-up)", blocked: "var(--series-4)", skipped: "var(--iris)" }[s] || "var(--accent-fill)");
  Seq.statusInk = (s) => ({ blocked: "var(--series-4-ink)", skipped: "var(--iris-deep)" }[s] || "var(--accent)");

  Seq.model = (data) => {
    data = data || {};
    const cats = (data.categories || []).map((c, i) => ({ id: String(c.id), label: c.label ?? c.id, i }));
    const catIx = new Map(cats.map((c) => [c.id, c]));
    const tracks = (data.tracks || []).map((t, i) => ({ id: String(t.id), label: t.label ?? t.id, from: t.from != null ? String(t.from) : null, to: t.to != null ? String(t.to) : null, ongoing: !!t.ongoing, stopped: !!t.stopped, parent: t.parent != null ? String(t.parent) : null, i }));
    const trIx = new Map(tracks.map((t) => [t.id, t]));
    const evs = (data.events || []).map((e, k) => {
      const pt = Seq.parseT(e.t ?? e.date ?? e.start), pe = e.end === "ongoing" ? null : Seq.parseT(e.end);
      const cat = e.cat ?? e.category ?? null;
      if (cat != null && !catIx.has(String(cat))) { const c = { id: String(cat), label: String(cat), i: cats.length }; cats.push(c); catIx.set(c.id, c); }
      const tr = e.track != null ? String(e.track) : null;
      if (tr != null && !trIx.has(tr)) { const t = { id: tr, label: tr, i: tracks.length }; tracks.push(t); trIx.set(tr, t); }
      return { id: String(e.id ?? "e" + k), src: e, k, pt, t: pt ? pt.t : null, pe, end: pe ? pe.t : null, ongoing: e.end === "ongoing" || !!e.ongoing,
        title: e.title ?? e.label ?? "", text: e.text ?? e.body ?? "", cat: cat != null ? String(cat) : null, status: STATUS.includes(e.status) ? e.status : null,
        weight: clamp(+e.weight || 1, 1, 3), track: tr, img: e.img || null, logo: e.logo || null, tags: e.tags || [], steps: e.steps || null, eta: e.eta ?? null,
        reason: e.reason ?? null, meta: e.meta ?? null, num: e.num ?? null, merge: e.merge != null ? String(e.merge) : null, stop: !!e.stop };
    });
    if (!data.ordered) evs.sort((a, b) => (a.t == null) - (b.t == null) || (a.t ?? 0) - (b.t ?? 0) || a.k - b.k);
    // changelogs read newest first; undated entries stay at the end
    if (data.newestFirst) { const d = evs.filter((e) => e.t != null).reverse(), u = evs.filter((e) => e.t == null); evs.length = 0; evs.push(...d, ...u); }
    evs.forEach((e, i) => { e.i = i; e.c = e.cat != null ? catIx.get(e.cat).i : 0; e.tr = e.track != null ? trIx.get(e.track).i : 0; });
    const now = Seq.parseT(data.now);
    const dated = evs.filter((e) => e.t != null);
    const years = new Set(dated.map((e) => new Date(e.t).getUTCFullYear()));
    return { events: evs, byId: new Map(evs.map((e) => [e.id, e])), cats, tracks, now: now ? now.t : null, nowPt: now, title: data.title ?? "", ordinal: !!data.ordinal || dated.length < evs.length * 0.5 || dated.some((e) => e.pt.p === "num"),
      newestFirst: !!data.newestFirst, oneYear: years.size === 1 && (!now || new Date(now.t).getUTCFullYear() === [...years][0]), hasStatus: evs.some((e) => e.status), hasCats: cats.length > 1 };
  };

  /* ---------------------------------------------------------------- describe, fits, suggest, fromShape */
  Seq.describe = (data) => {
    const M = data.events && data.events[0] && data.events[0].i != null && data.byId ? data : Seq.model(data);
    const E = M.events, n = E.length, txt = E.map((e) => L(e.text).length), ttl = E.map((e) => L(e.title).length);
    const dated = E.filter((e) => e.t != null), perDay = new Map();
    dated.forEach((e) => { const d = Math.floor(e.t / DAY); perDay.set(d, (perDay.get(d) || 0) + 1); });
    const ts = dated.map((e) => e.t), gaps = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b), med = gaps[gaps.length >> 1] || 0, span = ts.length ? ts[ts.length - 1] - ts[0] : 0;
    return { n, dated: n ? dated.length / n : 0, ordinal: M.ordinal, avgText: n ? txt.reduce((a, b) => a + b, 0) / n : 0, maxText: Math.max(0, ...txt), maxTitle: Math.max(0, ...ttl),
      cjk: E.some((e) => Seq.isCJK(L(e.title))), tracks: M.tracks.length, cats: M.cats.length, statuses: E.filter((e) => e.status).length, steps: E.some((e) => e.steps && e.steps.length),
      weights: E.some((e) => e.weight > 1), sameDay: Math.max(0, ...perDay.values()), gap: gaps.length > 3 && gaps[gaps.length - 1] > Math.max(6 * med, 0.18 * span), ongoing: E.some((e) => e.ongoing) };
  };
  // which layout fits this content; { ok, why } per layout
  Seq.fits = (st, layout) => {
    const T = Seq.t, R = {
      rail: st.n < 3 ? [false, T("fewer than 3 events: a sentence or a short list says it", "少于 3 个事件：一句话或短列表即可")] : st.dated < 0.5 ? [false, T("most events have no date: use the snake or the spine", "大多数事件没有日期：用蛇形或竖向时间线")] : st.avgText > 160 ? [true, T("fits, but the text is long: labels show titles only; the spine reads better", "可以，但文字较长：标签只显示标题；竖向时间线更好读")] : [true, T("dated events, short labels", "有日期的事件，标签较短")],
      spine: st.n > 400 ? [true, T("fits; 400+ entries read best with a search and month folds", "可以；超过 400 条最好配搜索和按月折叠")] : [true, T("any ordered text, best for long text", "任何有序文字，最适合长文字")],
      snake: st.n > 150 ? [false, T("over 150 steps: stations get too small; use the rail or the spine", "超过 150 步：站点太小；用横向轨道或竖向时间线")] : st.avgText > 140 ? [false, T("long text does not fit under a station: use the spine", "长文字放不进站点下方：用竖向时间线")] : [true, T("ordered steps where the count matters more than the dates", "有序步骤，步数比日期更重要")],
      metro: st.tracks < 2 ? [false, T("one track: nothing forks, use the rail", "只有一条线：没有分叉，用横向轨道")] : st.tracks > 9 ? [true, T("fits, but 9+ tracks: group minor branches", "可以，但超过 9 条线：把次要分支归组")] : [true, T("parallel tracks that fork and merge", "会分叉、合并的平行线")],
      stem: st.n > 60 ? [false, T("over 60 events: leaves crowd; use the rail", "超过 60 个事件：叶子太挤；用横向轨道")] : [true, T("a story with a few important moments", "有几个重要节点的故事")],
      stepper: st.n > 14 ? [false, T("over 14 stages: group them, or use the snake", "超过 14 个阶段：先归组，或用蛇形")] : st.statuses < st.n * 0.5 ? [false, T("stages need a status (done, current, upcoming, blocked)", "阶段需要状态（已完成、进行中、未开始、受阻）")] : [true, T("named stages with a status", "有状态的命名阶段")],
    };
    const r = R[layout] || [true, ""]; return { ok: r[0], why: r[1] };
  };
  Seq.suggest = (data, width = 900) => {
    const st = Seq.describe(data), T = Seq.t;
    if (st.tracks >= 2) return { layout: "metro", why: T("tracks fork and merge", "有分叉和合并的线") };
    if (st.statuses >= st.n * 0.6 && st.n <= 12) return { layout: "stepper", why: T("a few stages with a status each", "几个带状态的阶段") };
    if (st.avgText > 140) return { layout: "spine", why: T("long text per event reads top to bottom", "每个事件文字较长，从上往下读") };
    if (st.weights && st.n <= 30 && st.avgText > 20) return { layout: "stem", why: T("a story with important moments", "有重要节点的故事") };
    if (st.dated >= 0.5 && st.n >= 6) return { layout: width < 520 ? "spine" : "rail", why: T("dated events with short labels", "有日期、标签较短的事件") };
    if (st.n <= 150) return { layout: "snake", why: T("ordered steps without dates", "没有日期的有序步骤") };
    return { layout: "spine", why: T("many entries", "条目很多") };
  };
  // shared data shapes (notes/dataviews-shapes.md): `events` (start, lane, end, title, text), `textRecords`
  // (title, text, time), or a plain ordered list (rows with a label, in order)
  Seq.fromShape = (shape) => {
    if (!shape) return { events: [] };
    if (shape.events && !shape.rows) return shape;
    const r = shape.roles || {}, rows = shape.rows || [];
    const get = (row, k) => (k == null ? null : Array.isArray(k) ? row[k[0]] : row[k]);
    return { title: shape.title, ordered: !(r.start || r.time), events: rows.map((row, i) => ({ id: get(row, r.id || r.item) ?? "r" + i, t: get(row, r.start || r.time), end: get(row, r.end),
      title: get(row, r.title || r.label) ?? "", text: get(row, r.text) ?? "", cat: get(row, r.category || r.lane || r.group), track: get(row, r.track), status: get(row, r.status), weight: get(row, r.value) })) };
  };
  Seq.fitsShape = (shape) => { const d = Seq.fromShape(shape); if (!d.events || d.events.length < 2) return { ok: false, why: Seq.t("needs at least two ordered items", "至少需要两个有序条目") }; const s = Seq.suggest(d); return { ok: true, why: s.why, layout: s.layout }; };

  /* ---------------------------------------------------------------- cards: hover and pinned */
  const CT = () => (root.Charts && root.Charts.tip && root.Charts.tip.pin ? root.Charts.tip : null);
  const own = { el: null, on: false, pins: new Set() };
  Seq.card = {
    show(html, e) { const c = CT(); if (c) return c.show(html, e, "card");
      if (!own.el) { own.el = document.createElement("div"); own.el.className = "ch-tip sq-owntip"; document.body.appendChild(own.el); addEventListener("scroll", () => Seq.card.hide(), true); }
      if (own.html !== html) { own.el.innerHTML = html; own.html = html; } own.el.classList.add("on"); own.on = true; this.move(e); },
    move(e) { const c = CT(); if (c) return e && c.place(e.clientX, e.clientY); if (!own.el || !e) return; const r = own.el.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 16; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; own.el.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`; },
    at(html, el) { const r = el.getBoundingClientRect(); this.show(html, { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); },
    hide() { const c = CT(); if (c) return c.hide(); if (own.el && own.on) { own.el.classList.remove("on"); own.on = false; } },
    pin(html, at, o = {}) { const c = CT(); if (c) return c.pin(html, at, { owner: o.owner, onClose: o.onClose });
      const card = document.createElement("div"); card.className = "ch-tip ch-pincard sq-owntip sq-pincard on";
      card.innerHTML = `<div class="ch-pin-tools"><button type="button" class="ch-pin-x" title="${Seq.t("Close (Esc)", "关闭（Esc）")}">×</button></div>${html}`; document.body.appendChild(card);
      const r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.clientX, top: at.clientY, width: 0, height: 0 }, x = r.left + r.width / 2, y = r.top + r.height / 2;
      const w = card.offsetWidth, h = card.offsetHeight; let px = x + 14, py = y + 16; if (px + w > innerWidth - 8) px = x - w - 14; if (py + h > innerHeight - 8) py = y - h - 14;
      card.style.left = Math.max(8, px) + scrollX + "px"; card.style.top = Math.max(8, py) + scrollY + "px";
      const p = { card, owner: o.owner, close() { if (!own.pins.has(p)) return; own.pins.delete(p); card.remove(); o.onClose && o.onClose(); } };
      card.querySelector(".ch-pin-x").onclick = () => p.close(); own.pins.add(p); this.hide();
      if (window.Controls && Controls.own) Controls.own(card, (at && at.nodeType === 1 ? at : at && at.currentTarget) || o.owner, () => p.close());
      return p; },
  };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && own.pins.size) { e.stopPropagation(); [...own.pins].pop().close(); } }, true);
  const within = (el, e) => !!el && (window.Controls && Controls.within ? Controls.within(el, e) : el.contains(e.target));
  addEventListener("pointerdown", (e) => { [...own.pins].forEach((p) => { if (within(p.card, e) || within(p.owner, e)) return; p.close(); }); }, true);

  // the card of one event: title · date, the text, then its facts in rows
  Seq.cardHTML = (S, e) => {
    const M = S.M, rows = [];
    if (e.cat != null && M.hasCats) rows.push([Seq.color(e.c, M.cats.length), Seq.t("Category", "类别"), L(M.cats[e.c].label)]);
    if (e.track != null && M.tracks.length > 1) rows.push([Seq.color(e.tr, M.tracks.length), Seq.t("Track", "线"), L(M.tracks[e.tr].label)]);
    if (e.status) rows.push([Seq.statusColor(e.status), Seq.t("Status", "状态"), Seq.statusName(e.status)]);
    if (e.pe || e.ongoing) rows.push([null, Seq.t("Until", "截至"), e.ongoing ? Seq.t("ongoing", "进行中") : Seq.fmtT(e.pe)]);
    if (e.eta) rows.push([null, Seq.t("ETA", "预计"), String(L(e.eta))]);
    if (e.steps && e.steps.length) rows.push([null, Seq.t("Sub-steps", "子步骤"), `${e.steps.filter((s) => s.status === "done").length} / ${e.steps.length}`]);
    if (e.meta) Object.entries(e.meta).forEach(([k, v]) => rows.push([null, k, String(L(v))]));
    const n = S.vis.indexOf(e);
    const text = L(e.text), reason = L(e.reason);
    return `<div class="ch-tt">${esc(L(e.title))} <span class="ch-tl">· ${esc(e.pt ? Seq.fmtT(e.pt) : M.ordinal ? Seq.t(`step ${n + 1}`, `第 ${n + 1} 步`) : Seq.fmtT(null))}</span></div>` +
      (text ? `<div class="sq-tt-text">${esc(text.length > 520 ? text.slice(0, 500) + "…" : text)}</div>` : "") +
      (reason ? `<div class="sq-tt-text sq-tt-why">${esc(reason)}</div>` : "") +
      (rows.length ? `<table>${rows.map(([c, l, v]) => `<tr><td>${c ? `<i class="ch-sw" style="background:${c}"></i>` : ""}${esc(l)}</td><td class="r">${esc(v)}</td></tr>`).join("")}</table>` : "") +
      `<div class="sq-tt-foot">${esc(Seq.t(`${n + 1} of ${S.vis.length}`, `第 ${n + 1} / ${S.vis.length} 个`))}</div>`;
  };

  /* ---------------------------------------------------------------- marks and labels */
  // a point: the user's dotmark B (flat core, paper ring, soft halo; matte), with its proportions read from
  // SlimLines.B (templates/effects/lines.js) so a later pick of the ratio changes every mark here. A pinned disc and
  // its paper gap wait underneath and show only for the locked event. "ring" (a hollow ring) stays for contrast.
  // Drawn at 0,0, coloured by --c; `text` (a station number) sits on the core.
  const RATIO0 = { core: 1.14, ring: 1.1, halo: 3, haloK: 0.7 };
  Seq.ratio = () => (root.SlimLines && root.SlimLines.B) || RATIO0;
  Seq.dot = (r, style = "layered", halo = false, text = "") => {
    if (style === "ring") return `<circle class="sq-dsh" r="${f1(r + 2.2)}" cx=".4" cy="1.5"/><circle class="sq-dring" r="${f1(r + 1.8)}"/><circle class="sq-dcore sq-dhollow" r="${f1(r - 0.4)}"/><circle class="sq-dcore" r="${f1(r * 0.46)}"/>${text}`;
    const q = Seq.ratio(), c = r * q.core, pin = `<circle class="sq-dpin" r="${f1(c + 4.8)}"/><circle class="sq-dgap" r="${f1(c + 2.6)}"/>`;
    // the shared marker (SlimLines.dot) when the page has it; its layers keep this file's classes, and a status
    // changes the core through --sq-fill (sequence.css), since the marker paints its layers inline
    const SL = root.SlimLines;
    if (style === "layered" && SL && SL.dotSVG) { const cls = q.ring ? ["sq-dhalo", "sq-dring", "sq-dcore"] : ["sq-dhalo", "sq-dhalo", "sq-dcore"]; let k = 0;
      return pin + SL.dotSVG(0, 0, { style: "B", r, color: "var(--sq-fill, var(--c))", ratio: q }).replace(/<path /g, () => `<path class="${cls[k++] || ""}" `) + text; }
    return pin +
      `<circle class="sq-dhalo" r="${f1(c + q.halo)}" style="--hk:${q.haloK}"/>` +
      (q.ring ? `<circle class="sq-dring" r="${f1(c + q.ring)}"/>` : `<circle class="sq-dhalo" r="${f1(c + 0.6)}" style="--hk:${f1(q.haloK * 1.6)}"/>`) +
      `<circle class="sq-dcore" r="${f1(c)}"/>${text}`;
  };
  // where a dropped way ends (a stopped track): the same soft hand-drawn cross as the journey's dead ends
  // (sequence-motifs.js), in the track's ink on a paper halo, scaled to the station; the pin disc waits underneath
  // as for a dot, and a clear disc keeps the whole mark easy to hover and click.
  Seq.xmark = (r) => { const k = Math.max(0.8, r / 4.4), q = Seq.ratio(), c = r * q.core,
      d = "M-4.6,-4.8C-1.7,-1.8 1.8,1.6 4.8,4.7M4.7,-4.8C1.8,-1.7 -1.7,1.8 -4.8,4.7";
    return `<circle class="sq-dpin" r="${f1(c + 4.8)}"/><circle class="sq-dgap" r="${f1(c + 2.6)}"/><circle class="sq-xhit" r="${f1(6.5 * k)}"/>` +
      `<g class="sq-xm" transform="scale(${f1(k)})"><path class="sq-xm-halo" d="${d}"/><path d="${d}"/></g>`; };
  // the colour an event is drawn in, as CSS custom properties on its elements
  Seq.colorOf = (S, e) => { const nc = S.M ? S.M.cats.length : 0, nt = S.M ? S.M.tracks.length : 0;
    return S.colorBy === "status" ? { c: Seq.statusColor(e.status || "done"), ink: Seq.statusInk(e.status || "done") } : S.colorBy === "track" ? { c: Seq.color(e.tr, nt), ink: Seq.ink(e.tr, nt) } : { c: Seq.color(e.c, nc), ink: Seq.ink(e.c, nc) }; };
  Seq.styleOf = (S, e) => { const k = Seq.colorOf(S, e); return `--c:${k.c};--ink-c:${k.ink}`; };
  // warm series hues (yellow, pink, lime) turn olive or brown when mixed toward navy: in dark they are filled near-solid
  const WARM = new Set([3, 4, 7, 10]);
  Seq.warmIx = (i, n) => WARM.has(slotOf(i, n));
  Seq.isWarm = (S, e) => (S.colorBy === "status" ? e.status === "blocked" : S.colorBy === "track" ? Seq.warmIx(e.tr, S.M && S.M.tracks.length) : Seq.warmIx(e.c, S.M && S.M.cats.length));
  // label content by mode: chip (title + date, tinted), card (date, title, text; paper with a soft shadow), text (no box)
  Seq.labelHTML = (S, e, mode, o = {}) => {
    const M = S.M, dt = e.pt ? Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear }) : M.ordinal ? "" : Seq.fmtT(null);
    const range = e.ongoing ? ` – ${Seq.t("ongoing", "进行中")}` : e.pe ? ` – ${Seq.fmtT(e.pe, { short: true, oneYear: M.oneYear, from: e.pt })}` : "";
    const logo = e.logo && root.brandIcon ? `<span class="sq-logo">${root.brandIcon(e.logo, { badge: true, size: 18 })}</span>` : "";
    const ttl = esc(L(e.title)), cjk = (Seq.isCJK(L(e.title)) ? " sq-cjk" : "") + (Seq.isWarm(S, e) ? " sq-warm" : "");
    // Text (templates/relseq): title is the name alone; summary keeps the date and one short line of the text
    if (S.detail === "title") return `<div class="sq-lab ${mode === "chip" ? "sq-chip" : "sq-text"}${cjk}${mode === "chip" || !o.cls ? "" : " " + o.cls}"><b>${logo}${ttl}</b></div>`;
    if (S.detail === "summary" && L(e.text)) { const one = root.RelSeq ? RelSeq.short(L(e.text), 64) : L(e.text);
      if (mode === "card") return `<div class="sq-lab sq-card${cjk}"><span class="sq-dt">${esc(dt + range)}${o.extra || ""}</span><b>${logo}${ttl}</b><p class="sq-one" title="${esc(L(e.text))}">${esc(one)}</p></div>`;
      if (o.body) o = Object.assign({}, o, { body: false, one }); }
    if (mode === "card") return `<div class="sq-lab sq-card${cjk}">${e.img ? `<img class="sq-img" src="${esc(e.img)}" alt="">` : ""}<span class="sq-dt">${esc(dt + range)}${o.extra || ""}</span><b>${logo}${ttl}</b>${L(e.text) ? `<p>${esc(L(e.text))}</p>` : ""}</div>`;
    if (mode === "chip") return `<div class="sq-lab sq-chip${cjk}"><b>${logo}${ttl}</b>${dt || range ? `<span class="sq-dt">${esc(dt + range)}</span>` : ""}</div>`;
    return `<div class="sq-lab sq-text${cjk}${o.cls ? " " + o.cls : ""}"><b>${logo}${ttl}</b>${dt || range || o.extra ? `<span class="sq-dt">${esc(dt + range)}${o.extra || ""}</span>` : ""}${o.body && L(e.text) ? `<p>${esc(L(e.text))}</p>` : o.one ? `<p class="sq-one" title="${esc(L(e.text))}">${esc(o.one)}</p>` : ""}</div>`;
  };

  // packing labels: a rectangle is placed only where it touches no other (margin m); stackOut moves a label away
  // from its anchor until it is free or runs out of room
  Seq.packer = () => {
    const R = [];
    const hit = (r, m) => R.find((q) => r.x < q.x + q.w + m && r.x + r.w + m > q.x && r.y < q.y + q.h + m && r.y + r.h + m > q.y);
    return {
      rects: R, hit, add(r) { R.push(r); return r; },
      // dir -1: upwards from y (r.y is the bottom edge start), +1: downwards; returns the placed rect or null
      stack(r, dir, limit, m = 6) {
        const c = Object.assign({}, r); let guard = 0;
        for (;;) {
          if (guard++ > 60) return null;
          if ((dir < 0 && c.y < limit) || (dir > 0 && c.y + c.h > limit)) return null;
          const q = hit(c, m); if (!q) return c;
          c.y = dir < 0 ? q.y - m - c.h : q.y + q.h + m;
        }
      },
      // sideways along x (for vertical layouts)
      stackX(r, dir, limit, m = 6) {
        const c = Object.assign({}, r); let guard = 0;
        for (;;) {
          if (guard++ > 60) return null;
          if ((dir < 0 && c.x < limit) || (dir > 0 && c.x + c.w > limit)) return null;
          const q = hit(c, m); if (!q) return c;
          c.x = dir < 0 ? q.x - m - c.w : q.x + q.w + m;
        }
      },
    };
  };

  /* ---------------------------------------------------------------- the SVG scene renderer */
  // A layout returns a scene; this draws it, keeping elements by key so a re-layout glides instead of jumping.
  //   { w, h, defs, bg (svg), over (html), paths: [{ key, d, cls, k?, at?, reveal?: "draw"|"fill"|"trace", to? }],
  //     marks: [{ k, x, y, svg, cls, at, st }], labels: [{ k, x, y, w, at }], head(p) → {x, y}, sweep?: "x"|"y" }
  Seq.scene = (S, sc, how = {}) => {
    const st = S.stage;
    if (S.sess) {
      const ss = S.sess, n0 = sc.labels.length;
      sc.labels = sc.labels.filter((l) => ss.shown.has(l.k)); if (sc.labels.length < n0) ss.held = true;
      ss.shown = new Set(sc.labels.map((l) => l.k));
      sc.paths = sc.paths.filter((p) => !(p.key && p.key.startsWith("ld:")) || ss.shown.has(p.key.slice(3)));
    }
    let svg = st.__svg;
    if (!svg || !svg.isConnected) {
      st.querySelectorAll(":scope > svg.sq-svg").forEach((n) => n.remove());
      svg = st.__svg = Seq.svgEl("svg", { class: "sq-svg", "aria-hidden": "true" });
      st.prepend(svg);
      svg.innerHTML = `<defs class="sq-defs"></defs><g class="sq-bg"></g><g class="sq-paths"></g><g class="sq-marks"></g><g class="sq-headg"><circle class="sq-head-glow" r="11"/><circle class="sq-head" r="4.2"/></g>`;
    }
    st.style.width = sc.w + "px"; st.style.height = sc.h + "px";
    svg.setAttribute("width", sc.w); svg.setAttribute("height", sc.h); svg.setAttribute("viewBox", `0 0 ${sc.w} ${sc.h}`);
    const uid = S.uid;
    // soft shadows as a radial gradient in the mark's own colour: no blur filter to re-rasterise while the path draws
    svg.querySelector(".sq-defs").innerHTML = (sc.defs || "") + `<clipPath id="${uid}-sw"><rect class="sq-sweep" x="0" y="0" width="${sc.w}" height="${sc.h}"/></clipPath><radialGradient id="${uid}-sh"><stop offset="0" stop-color="currentColor" stop-opacity=".5"/><stop offset=".55" stop-color="currentColor" stop-opacity=".26"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>`;
    svg.querySelector(".sq-bg").innerHTML = sc.bg || "";
    let over = st.querySelector(":scope > .sq-over"); if (!over) { over = Seq.h(`<div class="sq-over"></div>`); st.append(over); }
    over.innerHTML = sc.over || "";
    // the breathing glow of a current event is HTML under the SVG: a transform / opacity animation the compositor
    // runs alone, where an animated SVG circle would repaint the whole drawing every frame
    let under = st.querySelector(":scope > .sq-under"); if (!under) { under = Seq.h(`<div class="sq-under"></div>`); st.prepend(under); }
    under.innerHTML = sc.marks.filter((m) => m.pulse).map((m) => `<i class="sq-pulse" data-k="${esc(m.k)}" style="left:${f1(m.x)}px;top:${f1(m.y)}px;--d:${f1(m.pulse * 2)}px;${m.style || ""}"></i>`).join("");
    under.querySelectorAll(".sq-pulse").forEach((n, i) => (n.__at = sc.marks.filter((m) => m.pulse)[i].at || 0));
    const glide = how.glide && !Seq.reduced();
    // (what leaves fades out even without a glide, e.g. on a live resize, so it can be taken back if it returns)
    // paths
    const gP = svg.querySelector(".sq-paths"), oldP = new Map([...gP.children].map((n) => [n.__fade ? n.__gk : n.dataset.key, n]));
    sc.paths.forEach((p) => {
      let n = revive(oldP.get(p.key)); const fresh = !n; oldP.delete(p.key);
      if (fresh) { n = Seq.svgEl(p.fill ? "path" : "path", { "data-key": p.key }); }
      gP.appendChild(n);
      n.setAttribute("class", "sq-p " + (p.cls || "")); n.__off = undefined; n.__dk = undefined;
      const prev = n.getAttribute("d");
      if (prev !== p.d) {
        n.setAttribute("d", p.d);
        if (glide && prev && !fresh && sameCmds(prev, p.d)) { try { n.animate([{ d: `path("${prev}")` }, { d: `path("${p.d}")` }], { duration: 520, easing: EASE }); } catch (err) { /* no path morph in this browser */ } }
        else if (glide && prev && !fresh) n.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 420, easing: EASE });
      }
      if (p.k != null) n.dataset.k = p.k; else delete n.dataset.k;
      n.__at = p.at ?? 0; n.__rv = p.reveal || null; n.__to = p.to ?? 1;
      if (p.reveal) n.setAttribute("pathLength", "1"); else n.removeAttribute("pathLength");
      if (p.sweep) n.setAttribute("clip-path", `url(#${uid}-sw)`); else n.removeAttribute("clip-path");
      if (p.style != null) n.setAttribute("style", p.style); else n.removeAttribute("style");
      // the user's dotline J: source → target gradient through the shared helper (dash and width come from lines.css)
      if (p.j) n.style.stroke = root.SlimLines ? root.SlimLines.gradient(svg, p.j.a, p.j.b, p.j.from, p.j.to) : p.j.from;
      if (fresh && glide) n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: EASE });
    });
    oldP.forEach((n) => fadeOut(n));
    // marks
    const gM = svg.querySelector(".sq-marks"), oldM = new Map([...gM.children].map((n) => [n.__fade ? n.__gk : n.dataset.key, n]));
    sc.marks.forEach((m) => {
      const key = m.key || m.k;
      let g = revive(oldM.get(key)); const fresh = !g; oldM.delete(key);
      if (fresh) { g = Seq.svgEl("g", { "data-key": key }); g.innerHTML = `<g class="sq-mi"></g>`; g.__x = m.x; g.__y = m.y; }
      gM.appendChild(g);
      g.setAttribute("class", "sq-m " + (m.cls || "")); g.__off = undefined;
      if (m.k != null) g.dataset.k = m.k;
      if (m.st) g.dataset.st = m.st; else delete g.dataset.st;
      g.setAttribute("style", `${m.style || ""};transform:translate(${f1(m.x)}px,${f1(m.y)}px)`);
      if (glide && !fresh && (Math.abs(g.__x - m.x) > 0.5 || Math.abs(g.__y - m.y) > 0.5)) g.animate([{ transform: `translate(${f1(g.__x)}px,${f1(g.__y)}px)` }, { transform: `translate(${f1(m.x)}px,${f1(m.y)}px)` }], { duration: 520, easing: EASE });
      g.__x = m.x; g.__y = m.y; g.__at = m.at ?? 0;
      const inner = g.firstChild; if (inner.__svg !== m.svg) { inner.innerHTML = m.svg.replace(/class="sq-dsh" r="([\d.]+)"/g, (x, r) => `class="sq-dsh" fill="url(#${uid}-sh)" r="${f1(+r + 1.2)}"`); inner.__svg = m.svg; }
      if (fresh && how.bloom !== false && (glide || how.fresh === m.k)) bloom(inner);
      if (m.title) g.setAttribute("aria-label", m.title);
    });
    oldM.forEach((n) => fadeOut(n, true));
    // labels (HTML; created and measured by S.measure)
    const keep = new Set(sc.labels.map((l) => l.k));
    S.labelsEl.querySelectorAll(":scope > .sq-l").forEach((n) => { if (!keep.has(n.dataset.key)) fadeOut(n, true); });
    sc.labels.forEach((l) => {
      const n = S.labelEls.get(l.k); if (!n) return;
      n.style.width = l.w + "px";
      n.dataset.side = l.side || "";
      const tr = `translate(${f1(l.x)}px,${f1(l.y)}px)`;
      if (glide && n.__placed && (Math.abs(n.__x - l.x) > 0.5 || Math.abs(n.__y - l.y) > 0.5)) n.animate([{ transform: `translate(${f1(n.__x)}px,${f1(n.__y)}px)` }, { transform: tr }], { duration: 520, easing: EASE });
      else if (glide && !n.__placed) bloom(n.firstChild, true);
      n.style.transform = tr; n.style.visibility = ""; n.__placed = true; n.__x = l.x; n.__y = l.y; n.__at = l.at ?? 0;
    });
    S.labelEls.forEach((n, k) => { if (!keep.has(k) && !(n.__fade && n.isConnected)) S.labelEls.delete(k); });
    S.sc = sc;
    S.head = svg.querySelector(".sq-headg");
    S.sweepRect = svg.querySelector(".sq-sweep");
  };
  const sameCmds = (a, b) => a.replace(/[^A-Za-z]/g, "") === b.replace(/[^A-Za-z]/g, "");
  // a faded-out path, mark or label stays (display: none) 2.5 s more, so a drawing in that time can take it back
  const fadeOut = (n, shrink) => { if (n.__fade) return;
    n.__gk = n.dataset.key; n.dataset.key = "__gone" + Math.random(); delete n.dataset.k; if (Seq.reduced()) return n.remove();
    const op = +getComputedStyle(n).opacity; if (n.__rva) { n.__rva.cancel(); n.__rva = null; }
    const a = (n.__fade = n.animate([{ opacity: op }, { opacity: 0 }], { duration: 300, easing: EASE, fill: "forwards" })); n.style.pointerEvents = "none";
    a.onfinish = () => { n.style.display = "none"; setTimeout(() => { if (n.__fade === a) n.remove(); }, 2500); }; };
  // a path, mark or label that comes back while it fades out, or after (a live resize crossing a width and back), is taken back
  const revive = (n) => { if (!n || !n.__fade) return n; const op = +getComputedStyle(n).opacity; n.__fade.onfinish = null; n.__fade.cancel(); n.__fade = null; n.dataset.key = n.__gk; n.style.pointerEvents = ""; n.style.display = "";
    if (op < 0.99 && !Seq.reduced()) n.__rva = n.animate([{ opacity: op }, { opacity: 1 }], { duration: 200, easing: EASE }); return n; };
  const bloom = (el, label) => { if (Seq.reduced() || !el) return; el.animate(label ? [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0, transform: "scale(.3)" }, { opacity: 1, transform: "scale(1)" }], { duration: label ? 420 : 520, easing: label ? EASE : SPRING }); };
  Seq.bloom = bloom;

  // create (or reuse) the label elements and measure them in one read pass: items [{ k, html, w }] → Map k → height
  const measure = (S, items) => {
    const out = new Map(), els = [];
    for (const it of items) {
      let n = revive(S.labelEls.get(it.k));
      if (!n || !n.isConnected) { n = Seq.h(`<div class="sq-l" data-key="${esc(it.k)}"><div class="sq-lin"></div></div>`); S.labelsEl.append(n); S.labelEls.set(it.k, n); n.style.visibility = "hidden"; if (S.preIntro) n.classList.add("sq-off"); }
      n.dataset.k = it.ev || it.k;
      if (n.__html !== it.html) { n.firstChild.innerHTML = it.html; n.__html = it.html; }
      n.className = "sq-l" + (it.cls ? " " + it.cls : "") + (n.classList.contains("sq-off") ? " sq-off" : ""); n.__off = undefined;
      if (it.style !== n.__st) { n.__st = it.style; n.style.removeProperty("--c"); n.style.removeProperty("--ink-c"); (it.style || "").split(";").forEach((kv) => { const i = kv.indexOf(":"); if (i > 0) n.style.setProperty(kv.slice(0, i).trim(), kv.slice(i + 1).trim()); }); }
      n.style.width = it.w + "px"; els.push([it.k, n]);
    }
    for (const [k, n] of els) out.set(k, n.offsetHeight);
    return out;
  };

  /* ---------------------------------------------------------------- mount */
  let UID = 0;
  Seq.layouts = Seq.layouts || {};
  Seq.mount = (el, opts = {}) => {
    const o = Object.assign({ layout: "auto", responsive: true, legend: true, replay: true, intro: true, labels: "auto", dot: "layered", line: "soft", leaf: "leaf", ambient: true, zoom: true, keys: true }, opts);
    const RS = root.RelSeq || null, dKey = `sequence.${o.storeKey || o.layout}.detail`;
    const S = { el, o, uid: "sq" + ++UID, detail: RS ? RS.level(o.detail || RS.get(dKey, "rich")) : "rich", hidden: new Set(), sel: null, hov: null, zoom: 1, rp: { k: null, playing: false, speed: +(localStorage.getItem("sq.speed") || 1) }, p: 1, firstDone: false };
    el.classList.add("sq"); el.innerHTML = `<div class="sq-top"><div class="sq-legend" role="list"></div><span class="sq-sp"></span><div class="sq-tools"></div></div>
      <div class="sq-note" hidden></div>
      <div class="sq-view" tabindex="0" role="group"><div class="sq-stage"><div class="sq-labels"></div></div></div>
      <div class="sq-bar"></div><div class="sq-live" aria-live="polite"></div>`;
    S.view = el.querySelector(".sq-view"); S.stage = el.querySelector(".sq-stage"); S.labelsEl = el.querySelector(".sq-labels"); S.labelEls = new Map();
    S.noteEl = el.querySelector(".sq-note"); S.legendEl = el.querySelector(".sq-legend"); S.toolsEl = el.querySelector(".sq-tools"); S.barEl = el.querySelector(".sq-bar");
    S.measure = (items) => measure(S, items);
    const setData = (d) => { S.data = d; S.M = Seq.model(d); S.colorBy = o.colorBy || (S.M.hasCats ? "category" : S.M.hasStatus ? "status" : S.M.tracks.length > 1 ? "track" : "category"); };
    setData(o.data || { events: o.events, tracks: o.tracks, categories: o.categories, now: o.now, title: o.title, ordered: o.ordered, ordinal: o.ordinal, newestFirst: o.newestFirst });
    S.vis = [];

    /* layout choice */
    const want = () => (o.layout === "auto" ? Seq.suggest(S.M, S.view.clientWidth).layout : o.layout);
    let lastName = null, lastMs = 0, lastW = 0, lastH = 0;
    function render(how = {}) {
      const box = { w: Math.max(0, S.view.clientWidth), h: Math.max(0, S.view.clientHeight) };
      if (!box.w) return;
      lastW = box.w; lastH = box.h;
      S.vis = S.M.events.filter((e) => !(e.cat != null && S.hidden.has(e.cat)) && !(e.track != null && S.hiddenTracks && S.hiddenTracks.has(e.track)));
      S.vis.forEach((e, i) => (e.vi = i));
      let name = want(), note = "", orient = "h";
      const Lay0 = Seq.layouts[name];
      if (o.responsive && Lay0 && Lay0.narrow) { const alt = Lay0.narrow(S, box); if (alt) { note = alt.note || ""; if (alt.layout) name = alt.layout; if (alt.orient) orient = alt.orient; } }
      S.orient = orient;
      const Lay = Seq.layouts[name]; if (!Lay) return;
      if (name !== lastName) {
        if (S.lay && S.lay.destroy) S.lay.destroy();
        S.stage.querySelectorAll(":scope > :not(.sq-labels)").forEach((n) => n.remove()); S.stage.__svg = null; S.labelsEl.innerHTML = ""; S.labelEls.clear(); S.stage.removeAttribute("style");
        S.stage.className = "sq-stage"; S.view.scrollLeft = 0; S.view.scrollTop = 0;
        if (lastName) how.glide = false, how.swap = true;
        el.dataset.layout = name; lastName = name; S.name = name; buildTools();
      }
      el.dataset.orient = orient;
      el.classList.toggle("sq-many", S.vis.length > 120);
      const t0 = performance.now();
      S.extraNote = "";
      S.lay = Lay.render(S, box, how) || {};
      lastMs = performance.now() - t0;
      // the narrow-layout note talks about the layout, so a reader sees it only where the page asks (layoutNote: true)
      const notes = [o.layoutNote ? note : "", S.extraNote].filter(Boolean);
      // the note's lines keep their elements (a count that changes with the width changes its text, not its node)
      S.noteEl.hidden = !notes.length;
      if (notes.length) { const ns = S.noteEl.children; while (ns.length > notes.length) ns[ns.length - 1].remove();
        notes.forEach((s, i) => { const n = ns[i] || S.noteEl.appendChild(document.createElement("span")); if (n.textContent !== s) n.textContent = s; }); }
      if (S.sel && !S.M.byId.has(S.sel)) S.sel = null;
      if (S.lay.reveal && !S.lay.selfReveal) { if (S.rp.k != null) S.lay.reveal(S.rp.k, false); else if (!S.preIntro) S.lay.reveal(S.vis.length, false); }
      applyFocus();
      if (how.swap && S._swapA) S._swapA.cancel();
      if (how.swap && !Seq.reduced()) S._swapA = S.stage.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: EASE });
      buildLegend(); syncBar();
      if (S.sel && S.pinned) placePinAgain();
      if (o.onRender) o.onRender(S);
    }
    S.render = render;

    /* reveal: p in [0, 1] along the scene's path; elements with at > p are off */
    S.revealP = (p, dur = 0, done) => {
      const sc = S.sc; if (!sc) return;
      const from = S.p ?? 1, to = p;
      cancelAnimationFrame(S._rvRaf);
      // one query per reveal; each frame writes only what changed
      const drawn = [], gated = [];
      S.stage.querySelectorAll(".sq-p").forEach((n) => (n.__rv === "draw" || n.__rv === "fill" ? drawn : gated).push(n));
      S.stage.querySelectorAll(".sq-m, .sq-l, .sq-pulse").forEach((n) => gated.push(n));
      // a track's name badge appears when the drawing reaches the track, not ahead of it
      S.stage.querySelectorAll(".sq-trk[data-at]").forEach((n) => { n.__at = +n.dataset.at; gated.push(n); });
      const step = (q) => {
        S.p = q;
        for (const n of drawn) { const v = n.__rv === "draw" ? clamp(q, 0, 1) : clamp(Math.min(q, n.__to), 0, 1), k = Math.round(v * 2000); if (n.__dk !== k) { n.__dk = k; n.style.strokeDasharray = `${v} 2`; } }
        if (sc.sweep && S.sweepRect) { if (sc.sweep === "x") S.sweepRect.setAttribute("width", Math.max(0, q * sc.w + 0.5)); else S.sweepRect.setAttribute("height", Math.max(0, q * sc.h + 0.5)); }
        for (const n of gated) { const off = n.__at > q + 1e-6; if (n.__off !== off) { n.__off = off; n.classList.toggle("sq-off", off); } }
        if (S.head && sc.head) { const on = dur > 0 && q < 0.999 && q > 0.001; S.head.classList.toggle("on", on); if (on) { const h = sc.head(q); S.head.setAttribute("transform", `translate(${f1(h.x)},${f1(h.y)})`); } }
      };
      if (!dur || Seq.reduced()) { step(to); if (S.head) S.head.classList.remove("on"); done && done(); return; }
      const t0 = performance.now();
      const tick = (now) => { const k = Math.min(1, (now - t0) / dur), e = k < 1 ? 1 - Math.pow(1 - k, 2.2) : 1; step(from + (to - from) * e); if (k < 1) S._rvRaf = requestAnimationFrame(tick); else { if (S.head) S.head.classList.remove("on"); done && done(); } };
      S._rvRaf = requestAnimationFrame(tick);
    };
    // the reveal position of the k-th event (k events shown)
    S.atOfK = (k) => { if (k >= S.vis.length) return 1; if (k <= 0) return 0; const e = S.vis[k - 1]; const m = S.stage.querySelector(`.sq-m[data-k="${cssEsc(e.id)}"]`); return m ? m.__at + 1e-4 : k / S.vis.length; };

    /* selection: hover previews, click locks, empty click returns to the overview */
    S.related = (id) => { if (S.lay && S.lay.related) return S.lay.related(id); const e = S.M.byId.get(id); return new Set(S.vis.filter((x) => x.vi <= e.vi).map((x) => x.id)); };
    function applyFocus() {
      const lit = S.sel ? S.related(S.sel) : null;
      el.classList.toggle("sq-locked", !!S.sel);
      S.stage.querySelectorAll("[data-k]").forEach((n) => {
        const k = n.dataset.k;
        n.classList.toggle("sq-sel", k === S.sel); n.classList.toggle("sq-lit", !!lit && lit.has(k)); n.classList.toggle("sq-hov", k === S.hov);
      });
      if (S.lay && S.lay.focus) S.lay.focus(S.sel, lit);
    }
    S.applyFocus = applyFocus;
    const anchorOf = (id) => S.stage.querySelector(`.sq-l[data-k="${cssEsc(id)}"]`) || S.stage.querySelector(`.sq-m[data-k="${cssEsc(id)}"]`) || S.stage.querySelector(`[data-k="${cssEsc(id)}"]`);
    function pin(id, at) {
      const e = S.M.byId.get(id); if (!e) return;
      if (S.pinned) { const p = S.pinned; S.pinned = null; p.close(); }
      if (S.lay && S.lay.noPin) return;
      const a = at || anchorOf(id); if (!a) return;
      S.pinned = Seq.card.pin(Seq.cardHTML(S, e), a, { owner: el, onClose: () => { if (S.pinned) { S.pinned = null; if (S.sel === id) select(null, { fromPin: true }); } } });
    }
    function placePinAgain() { if (!S.pinned || !S.sel) return; const id = S.sel; const p = S.pinned; S.pinned = null; p.close(); S.sel = id; pin(id); }
    function select(id, how = {}) {
      if (id === S.sel && !how.force) return;
      S.sel = id; applyFocus();
      if (!id) { if (S.pinned && !how.fromPin) { const p = S.pinned; S.pinned = null; p.close(); } announce(Seq.t("Overview", "总览")); if (!how.quiet) o.onSelect && o.onSelect(null); return; }
      const e = S.M.byId.get(id);
      if (how.scroll !== false) reveal(id);
      if (!how.noPin) requestAnimationFrame(() => pin(id, how.at)); else if (S.pinned) { const p = S.pinned; S.pinned = null; p.close(); }
      announce(`${L(e.title)} · ${e.pt ? Seq.fmtT(e.pt) : ""}`);
      if (!how.quiet) o.onSelect && o.onSelect(e);
    }
    S.select = select;
    const announce = (s) => { const n = el.querySelector(".sq-live"); if (n) n.textContent = s; };
    // bring an event into view inside the scroll area
    function reveal(id) {
      const a = anchorOf(id); if (!a) return;
      const vr = S.view.getBoundingClientRect(), r = a.getBoundingClientRect();
      let dx = 0, dy = 0;
      if (r.left < vr.left + 20) dx = r.left - vr.left - 40; else if (r.right > vr.right - 20) dx = r.right - vr.right + 40;
      if (r.top < vr.top + 10) dy = r.top - vr.top - 30; else if (r.bottom > vr.bottom - 10) dy = r.bottom - vr.bottom + 30;
      if (dx || dy) S.view.scrollBy({ left: dx, top: dy, behavior: Seq.reduced() ? "auto" : "smooth" });
    }
    S.view.addEventListener("pointerover", (e) => { const n = e.target.closest("[data-k]"); const k = n && S.stage.contains(n) ? n.dataset.k : null; if (k === S.hov) return; S.hov = k; applyHover(); if (k) { const ev = S.M.byId.get(k); const html = S.lay && S.lay.noTip ? "" : ev ? Seq.cardHTML(S, ev) : S.lay && S.lay.tipFor ? S.lay.tipFor(k) : ""; if (html && !(S.pinned && S.sel === k)) Seq.card.show(html, e); else Seq.card.hide(); } else Seq.card.hide(); });
    S.view.addEventListener("pointermove", (e) => { if (S.hov) Seq.card.move(e); });
    S.view.addEventListener("pointerleave", () => { S.hov = null; applyHover(); Seq.card.hide(); });
    const applyHover = () => { S.stage.querySelectorAll(".sq-hov").forEach((n) => n.classList.remove("sq-hov")); if (S.hov) S.stage.querySelectorAll(`[data-k="${cssEsc(S.hov)}"]`).forEach((n) => n.classList.add("sq-hov")); if (S.lay && S.lay.hover) S.lay.hover(S.hov); };
    S.view.addEventListener("click", (e) => {
      if (S._panned) { S._panned = false; return; }
      if (String(root.getSelection ? root.getSelection() : "").length) return;
      if (e.target.closest(".sq-nosel, button, a, summary, input")) return;
      const n = e.target.closest("[data-k]"); const k = n && S.stage.contains(n) ? n.dataset.k : null;
      if (k && S.lay && S.lay.click && S.lay.click(k, e) === false) return;
      if (k && !S.M.byId.has(k)) return;
      Seq.card.hide();
      if (k) { if (k === S.sel) select(null); else select(k, { at: e.detail === 0 ? null : e, scroll: false }); } else select(null);
    });
    // keys: ← / → (↑ / ↓) walk the events, Home / End, Esc back to the overview, Space plays the replay
    S.view.addEventListener("keydown", (e) => {
      if (!o.keys || e.target.closest("input, textarea")) return;
      const fwd = ["ArrowRight", "ArrowDown"].includes(e.key), back = ["ArrowLeft", "ArrowUp"].includes(e.key);
      if (fwd || back || e.key === "Home" || e.key === "End") {
        e.preventDefault(); if (!S.vis.length) return;
        const cur = S.sel ? S.vis.findIndex((x) => x.id === S.sel) : -1;
        let i = e.key === "Home" ? 0 : e.key === "End" ? S.vis.length - 1 : cur < 0 ? (fwd ? 0 : S.vis.length - 1) : clamp(cur + (fwd ? 1 : -1), 0, S.vis.length - 1);
        select(S.vis[i].id, { force: true });
      } else if (e.key === "Escape" && S.sel) { e.preventDefault(); select(null); }
      else if (e.key === " " && o.replay) { e.preventDefault(); togglePlay(); }
      else if (e.key === "Enter" && S.sel) { e.preventDefault(); pin(S.sel); }
    });

    /* pan (drag the background) and zoom (Ctrl / ⌘ + wheel, about the pointer) for layouts that zoom. With the Gesture
       kit (templates/effects/gesture.js): a click or focus engages the view, then the wheel zooms time about the
       pointer (sideways scrolls pan), a flick coasts, + / − zoom, a double-click on the background or 0 fits the
       whole span; at the widest or narrowest the wheel goes back to the page */
    const GK = root.Gesture, zoomable = () => !!(S.lay && S.lay.zoomable);
    const fit = () => { if (S.zoom === 1) return; S.zoom = 1; render({ glide: true }); syncZoom(); };
    let stopCoast = () => {};
    if (GK) {
      GK.surface(S.view, { kind: "pan", key: "sequence", pinch: true, active: zoomable,
        wheel: (d) => { if (!zoomable()) return false; stopCoast();
          if (!d.zoom && Math.abs(d.dx) > Math.abs(d.dy)) { const l = S.view.scrollLeft; S.view.scrollLeft += d.dx; return S.view.scrollLeft !== l; }
          if ((d.dy > 0 && S.zoom <= 1.001) || (d.dy < 0 && S.zoom >= 23.99)) return false;
          zoomBy(Math.exp(-d.dy * 0.0022), d.x); return true; },
        keys: (name) => { if (!zoomable() || (name !== "in" && name !== "out")) return false; zoomBy(name === "in" ? 1.25 : 0.8); return true; },
        reset: () => { stopCoast(); fit(); }, away: () => zoomable() && S.zoom > 1.001,
        dbl: (e) => zoomable() && !e.target.closest("[data-k], .sq-nosel") });
      GK.drag(S.view, {
        start: (e) => { if (e.target.closest("[data-k], button, a, input, .sq-nosel")) return null;
          const canX = S.view.scrollWidth > S.view.clientWidth + 2, canY = S.view.scrollHeight > S.view.clientHeight + 2; if (!canX && !canY) return null;
          stopCoast(); return { l0: S.view.scrollLeft, t0: S.view.scrollTop }; },
        move: (s, dx, dy) => { S.view.classList.add("sq-panning"); S.view.scrollLeft = s.l0 - dx; S.view.scrollTop = s.t0 - dy; },
        end: (s, vx, vy) => { S.view.classList.remove("sq-panning");
          stopCoast = GK.scrollCoast(S.view, -vx, -vy); } });
    }
    if (!GK) S.view.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("[data-k], button, a, input, .sq-nosel")) return;
      const canX = S.view.scrollWidth > S.view.clientWidth + 2, canY = S.view.scrollHeight > S.view.clientHeight + 2; if (!canX && !canY) return;
      const x0 = e.clientX, y0 = e.clientY, l0 = S.view.scrollLeft, t0 = S.view.scrollTop; let moved = false;
      const mv = (ev) => { const dx = ev.clientX - x0, dy = ev.clientY - y0; if (!moved && Math.hypot(dx, dy) < 4) return; if (!moved) { moved = true; S.view.setPointerCapture(e.pointerId); S.view.classList.add("sq-panning"); } S.view.scrollLeft = l0 - dx; S.view.scrollTop = t0 - dy; };
      const up = () => { S.view.removeEventListener("pointermove", mv); S.view.removeEventListener("pointerup", up); S.view.removeEventListener("pointercancel", up); S.view.classList.remove("sq-panning"); if (moved) S._panned = true; };
      S.view.addEventListener("pointermove", mv); S.view.addEventListener("pointerup", up); S.view.addEventListener("pointercancel", up);
    });
    if (!GK) S.view.addEventListener("wheel", (e) => {
      if (!(e.ctrlKey || e.metaKey) || !(S.lay && S.lay.zoomable)) return;
      e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0022), e.clientX);
    }, { passive: false });
    function zoomBy(f, clientX) {
      const z0 = S.zoom, z = clamp(z0 * f, 1, 24); if (Math.abs(z - z0) < 1e-3) return;
      const vr = S.view.getBoundingClientRect(), px = clientX == null ? vr.width / 2 : clientX - vr.left;
      const cx = (S.view.scrollLeft + px) / (S.stage.offsetWidth || 1);
      S.zoom = z; render({});
      S.view.scrollLeft = cx * S.stage.offsetWidth - px;
      syncZoom();
    }
    S.zoomBy = zoomBy;
    const syncZoom = () => { const r = S.toolsEl.querySelector(".sq-zr"); if (r) r.textContent = Math.round(S.zoom * 100) + "%"; };

    /* tools: zoom for layouts that zoom */
    const textCtl = RS && (o.textSwitch ?? o.replay !== false) ? RS.control({ value: S.detail, lang: () => (Seq.t("en", "zh")), onChange: (v) => setDetail(v) }) : null;
    function setDetail(v) { S.detail = RS ? RS.level(v) : "rich"; if (RS) RS.set(dKey, S.detail); if (textCtl && textCtl.value() !== S.detail) textCtl.setValue(S.detail);
      // a running entrance ends first: the new layout would otherwise restart its reveal from nothing
      if (!S.rp.playing) { S.rp.k = null; S.preIntro = false; } render({ glide: true }); if (S.lay && S.lay.reveal && S.rp.k == null) S.lay.reveal(S.vis.length, false); syncBar(); }
    function buildTools() {
      const z = Seq.layouts[S.name] && Seq.layouts[S.name].zoomable && o.zoom;
      if (textCtl) textCtl.remove();
      S.toolsEl.innerHTML = z ? `<div class="sq-zoom sq-nosel"><button type="button" class="sq-tb js-sqzo" aria-label="${esc(Seq.t("Zoom out", "缩小"))}" data-tip="Zoom out" data-tip-zh="缩小">−</button><span class="sq-zr">100%</span><button type="button" class="sq-tb js-sqzi" aria-label="${esc(Seq.t("Zoom in", "放大"))}" data-tip="Zoom in (+, or the wheel once the view is clicked)" data-tip-zh="放大（+，或点一下视图后用滚轮）">+</button><button type="button" class="sq-tb sq-tbw js-sqzf" data-tip="Show the whole time span" data-tip-zh="显示整个时间范围">${esc(Seq.t("Fit", "适合"))}</button></div>` : "";
      if (textCtl) { textCtl.relabel(); S.toolsEl.prepend(textCtl); }
      if (!z) return;
      S.toolsEl.querySelector(".js-sqzo").onclick = () => zoomBy(1 / 1.6);
      S.toolsEl.querySelector(".js-sqzi").onclick = () => zoomBy(1.6);
      S.toolsEl.querySelector(".js-sqzf").onclick = () => { S.zoom = 1; render({ glide: true }); syncZoom(); };
      syncZoom();
    }

    /* legend: counts per category (or status / track); hover previews, click hides or shows */
    function buildLegend() {
      // a stepper's header already says what each status means and how many there are
      if (!o.legend || (S.name === "stepper" && S.colorBy === "status")) { S.legendEl.innerHTML = ""; S.legendEl.__sig = ""; return; }
      const M = S.M, by = S.colorBy;
      let items = [];
      if (by === "category" && M.hasCats) items = M.cats.map((c) => ({ k: c.id, label: L(c.label), color: Seq.color(c.i, M.cats.length), n: M.events.filter((e) => e.cat === c.id).length, off: S.hidden.has(c.id), kind: "cat" }));
      else if (by === "track") items = M.tracks.map((t) => ({ k: t.id, label: L(t.label), color: Seq.color(t.i, M.tracks.length), n: M.events.filter((e) => e.track === t.id).length, off: !!(S.hiddenTracks && S.hiddenTracks.has(t.id)), kind: "track", lock: t.i === 0 }));
      else if (by === "status") items = STATUS.map((s) => ({ k: s, label: Seq.statusName(s), color: Seq.statusColor(s), n: M.events.filter((e) => e.status === s).length, kind: "status", fixed: true })).filter((x) => x.n);
      items = items.filter((it) => it.n > 0 || it.off);
      const sig = JSON.stringify(items) + Seq.zh();
      if (S.legendEl.__sig === sig) return; S.legendEl.__sig = sig;
      S.legendEl.innerHTML = items.map((it) => `<button type="button" class="sq-li${it.off ? " off" : ""}${it.fixed ? " fixed" : ""}" role="listitem" data-lk="${esc(it.k)}" data-kind="${it.kind}"${it.lock ? " data-lock=1" : ""} title="${esc(it.fixed ? Seq.t("Hover to light", "悬停高亮") : Seq.t("Hover to light, click to show or hide", "悬停高亮，点击显示或隐藏"))}"><i class="sq-sw sl-sw" style="--c:${it.color}"></i><span>${esc(it.label)}</span><b>${it.n}</b></button>`).join("") +
        (S.hidden.size || (S.hiddenTracks && S.hiddenTracks.size) ? `<button type="button" class="sq-li sq-all">${esc(Seq.t("Show all", "全部显示"))}</button>` : "");
      S.legendEl.querySelectorAll(".sq-li").forEach((b) => {
        b.onmouseenter = () => { if (b.classList.contains("sq-all") || b.classList.contains("off")) return; const k = b.dataset.lk, kind = b.dataset.kind; el.classList.add("sq-preview"); S.stage.querySelectorAll("[data-k]").forEach((n) => { const ev = S.M.byId.get(n.dataset.k); n.classList.toggle("sq-pv", !!ev && (kind === "cat" ? ev.cat === k : kind === "track" ? ev.track === k : ev.status === k)); }); };
        b.onmouseleave = () => { el.classList.remove("sq-preview"); S.stage.querySelectorAll(".sq-pv").forEach((n) => n.classList.remove("sq-pv")); };
        b.onclick = () => {
          if (b.classList.contains("sq-all")) { S.hidden.clear(); if (S.hiddenTracks) S.hiddenTracks.clear(); }
          else if (b.dataset.kind === "cat") { const k = b.dataset.lk; if (S.hidden.has(k)) S.hidden.delete(k); else if (S.hidden.size < M.cats.length - 1) S.hidden.add(k); }
          else if (b.dataset.kind === "track" && !b.dataset.lock) { S.hiddenTracks = S.hiddenTracks || new Set(); const k = b.dataset.lk; if (S.hiddenTracks.has(k)) S.hiddenTracks.delete(k); else S.hiddenTracks.add(k); }
          else return;
          el.classList.remove("sq-preview"); S.stage.querySelectorAll(".sq-pv").forEach((n) => n.classList.remove("sq-pv"));
          S.legendEl.__sig = ""; render({ glide: true });
        };
      });
    }

    /* replay: ⏮ ▶/⏸ ⏭, step n / N, a scrubber, speed */
    const SPEEDS = [0.5, 1, 2, 4];
    function buildBar() {
      if (!o.replay) { S.barEl.hidden = true; return; }
      const SQI = (n, own, cls = "") => (window.Icons && Icons.bare && Icons.bare(n, cls)) || own;
      S.barEl.innerHTML = `<div class="sq-rp sq-nosel"><button type="button" class="sq-tb js-first" aria-label="${esc(Seq.t("Back to the start", "回到开头"))}" data-tip="Back to the start" data-tip-zh="回到开头">${SQI("step-back", '<svg viewBox="0 0 24 24"><path d="M7 6v12M18 6.5 10 12l8 5.5z"/></svg>')}</button>
        <button type="button" class="sq-tb sq-play js-play" aria-label="${esc(Seq.t("Replay in order", "按顺序回放"))}" data-tip="Replay in order (Space)" data-tip-zh="按顺序回放（空格）">${SQI("play", '<svg class="i-play" viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>', "i-play")}${SQI("pause", '<svg class="i-pause" viewBox="0 0 24 24"><path d="M8.5 6v12M15.5 6v12"/></svg>', "i-pause")}</button>
        <button type="button" class="sq-tb js-last" aria-label="${esc(Seq.t("Show everything", "全部显示"))}" data-tip="Show everything" data-tip-zh="全部显示">${SQI("step", '<svg viewBox="0 0 24 24"><path d="M17 6v12M6 6.5 14 12l-8 5.5z"/></svg>')}</button>
        <input type="range" class="sq-scrub" min="0" max="1" step="1" value="1" aria-label="${esc(Seq.t("Step", "步"))}"><span class="sq-step"></span>
        <span class="sq-spd" role="group" aria-label="${esc(Seq.t("Speed", "速度"))}">${SPEEDS.map((v) => `<button type="button" data-v="${v}">${v}×</button>`).join("")}</span></div>`;
      S.barEl.querySelector(".js-play").onclick = togglePlay;
      S.barEl.querySelector(".js-first").onclick = () => { stop(); goK(0, false); };
      S.barEl.querySelector(".js-last").onclick = () => { stop(); goK(S.vis.length, true, () => { S.rp.k = null; syncBar(); }); };
      S.barEl.querySelector(".sq-scrub").oninput = (e) => { stop(); goK(+e.target.value, false); if (+e.target.value >= S.vis.length) { S.rp.k = null; syncBar(); } };
      S.barEl.querySelectorAll(".sq-spd button").forEach((b) => (b.onclick = () => { S.rp.speed = +b.dataset.v; try { localStorage.setItem("sq.speed", b.dataset.v); } catch (err) { /* private mode */ } syncBar(); if (S.rp.playing) { stop(); play(); } }));
    }
    function syncBar() {
      if (!o.replay || !S.barEl.firstChild) return;
      const N = S.vis.length, k = S.rp.k == null ? N : S.rp.k;
      const sc = S.barEl.querySelector(".sq-scrub"); sc.max = N; sc.value = k; sc.style.setProperty("--p", N ? (k / N) * 100 + "%" : "100%");
      S.barEl.querySelector(".sq-step").textContent = Seq.t(`${k} / ${N}`, `${k} / ${N}`);
      S.barEl.querySelector(".js-play").classList.toggle("on", S.rp.playing);
      S.barEl.querySelectorAll(".sq-spd button").forEach((b) => b.classList.toggle("on", +b.dataset.v === S.rp.speed));
    }
    function goK(k, animate, done) {
      S.rp.k = k; syncBar();
      if (S.lay && S.lay.reveal) S.lay.reveal(k, animate, done);
      if (k > 0 && animate && S.vis[k - 1]) { const id = S.vis[k - 1].id; const a = anchorOf(id); if (a) reveal(id); }
    }
    function play() {
      if (S.rp.k == null || S.rp.k >= S.vis.length) { goK(0, false); }
      S.rp.playing = true; syncBar(); if (S.sel) select(null);
      // about nine seconds for the whole path at 1×, never slower than 0.7 s a step
      const N = S.vis.length, per = clamp(9000 / Math.max(1, N), 50, 700) / S.rp.speed;
      const next = () => {
        if (!S.rp.playing) return;
        const k = S.rp.k + 1;
        if (k > N) { S.rp.playing = false; S.rp.k = null; syncBar(); return; }
        goK(k, Math.min(per * 0.85, 700));
        S.rp.timer = setTimeout(next, per);
      };
      next();
    }
    function stop() { S.rp.playing = false; clearTimeout(S.rp.timer); syncBar(); }
    function togglePlay() { if (S.rp.playing) stop(); else play(); }
    S.play = play; S.stop = stop;
    buildBar();

    /* first view: the path draws in along its direction and the events bloom as it reaches them */
    const intro = () => {
      if (S.firstDone) return; S.firstDone = true;
      if (!o.intro || Seq.reduced() || !S.lay || !S.lay.reveal) { S.preIntro = false; S.lay && S.lay.reveal && S.lay.reveal(S.vis.length, false); return; }
      if (o.introStyle === "fade") { S.preIntro = false; S.lay.reveal(S.vis.length, false); S.stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: EASE }); return; }
      // at most a second, so a still taken 1.2 s after arrival shows the whole picture; the step count follows the
      // drawing instead of claiming every step while half of it is still to come
      const N = S.vis.length, ms = Math.min(1000, S.lay.introMs || clamp(600 + N * 25, 700, 1000)), ats = S.vis.map((e, i) => S.atOfK(i + 1));
      S.preIntro = false; S.lay.reveal(0, false); S.rp.k = 0; syncBar();
      let mine = 0;
      const follow = () => { if (S.rp.k !== mine || S.rp.playing) return; const k = ats.filter((a) => a <= (S.p ?? 1) + 1e-6).length; if (k !== mine) { S.rp.k = mine = k; syncBar(); } if (k < N) requestAnimationFrame(follow); };
      requestAnimationFrame(() => { S.lay.reveal(N, ms, () => { if (S.rp.k === mine && !S.rp.playing) { S.rp.k = null; syncBar(); } }); requestAnimationFrame(follow); });
    };
    S.preIntro = o.intro && !Seq.reduced();

    /* size: lay out again live while the block is resized, as long as one layout stays cheap */
    // A size-driven choice (fold to a narrow layout, cards or chips, which packing, the tick unit) flips during a
    // resize only once the size is past its threshold by a margin, and at most once in that resize; labels can leave
    // but not come back, so nothing blinks. When the resize settles, one layout from the plain thresholds: a size
    // always settles to the same picture, whichever way the reader came to it.
    S.past = (key, v, thr, m = 24) => {
      const H = S.hyst || (S.hyst = {}), was = H[key];
      let on = was == null || !S.sess ? v >= thr : was ? v >= thr - m : v >= thr + m;
      if (S.sess && was != null && on !== was) { if (S.sess.flipped.has(key)) { on = was; S.sess.held = true; } else S.sess.flipped.add(key); }
      H[key] = on; return on;
    };
    const endSess = () => { const s = S.sess; S.sess = null; if (s && el.isConnected) render({}); };
    let rq = 0, rt = 0;
    const ro = new ResizeObserver(() => {
      const w = S.view.clientWidth, h = S.view.clientHeight; if (!w || (w === lastW && h === lastH)) return;
      if (!S.sess) S.sess = { flipped: new Set(), shown: new Set([...S.labelEls].filter(([, n]) => n.__placed && n.isConnected).map(([k]) => k)), held: false };
      clearTimeout(S.sessT); S.sessT = setTimeout(endSess, 360);
      if (lastMs < 12) { cancelAnimationFrame(rq); rq = requestAnimationFrame(() => render({})); }
      else { clearTimeout(rt); rt = setTimeout(() => render({}), 140); }
    });
    ro.observe(S.view);
    const io = new IntersectionObserver((ents) => { const vis = ents.some((x) => x.isIntersecting); el.classList.toggle("sq-offscreen", !vis); if (vis && S.preIntro) requestAnimationFrame(intro); }, { threshold: 0.2 });
    io.observe(el);
    const mo = new MutationObserver(() => { S.legendEl.__sig = ""; render({}); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    render({});
    if (S.preIntro && S.lay && S.lay.reveal) S.lay.reveal(0, false);
    // labels are measured with the web font; lay out again once it has loaded
    if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(() => { if (el.isConnected && S.lay) render({}); });

    /* api */
    const api = {
      el, state: S, get lastMs() { return lastMs; },
      set(d) { if (d && (d.events || d.tracks)) setData(d); S.hidden.clear(); render({ glide: true }); return api; },
      add(evs) { const list = Array.isArray(evs) ? evs : [evs]; S.data.events = (S.data.events || []).concat(list); setData(S.data); render({ glide: true, fresh: String(list[list.length - 1].id) }); list.forEach((e) => flashNew(String(e.id))); return api; },
      update(id, patch) { const e = (S.data.events || []).find((x) => String(x.id) === String(id)); if (e) Object.assign(e, patch); setData(S.data); render({ glide: true }); flashNew(String(id)); return api; },
      remove(id) { S.data.events = (S.data.events || []).filter((x) => String(x.id) !== String(id)); setData(S.data); render({ glide: true }); return api; },
      // select(id, { pin: false, scroll: false, quiet: true }): mark the current station from a clock (a replay) without a
      // card, a scroll or a call back into onSelect
      select(id, how = {}) { select(id == null ? null : String(id), { force: true, scroll: how.scroll, noPin: how.pin === false, quiet: !!how.quiet }); return api; },
      clear() { select(null); return api; },
      layout(name) { o.layout = name; render({ swap: true }); return api; },
      replay() { play(); return api; },
      detail(v) { if (v == null) return S.detail; setDetail(v); return api; },
      // play the first-view entrance again (for demos of the motion)
      intro() { stop(); S.rp.k = null; S.firstDone = false; S.preIntro = true; if (S.lay && S.lay.reveal) S.lay.reveal(0, false); requestAnimationFrame(intro); return api; },
      setOptions(p) { Object.assign(o, p); S.legendEl.__sig = ""; lastName = null; render({ swap: true }); return api; },
      get layoutName() { return S.name; }, get orient() { return S.orient; },
      relayout() { render({}); return api; },
      destroy() { stop(); ro.disconnect(); io.disconnect(); mo.disconnect(); cancelAnimationFrame(S._rvRaf); if (S.pinned) S.pinned.close(); if (S.lay && S.lay.destroy) S.lay.destroy(); Seq.card.hide(); el.innerHTML = ""; el.classList.remove("sq"); },
    };
    el.__sequence = api;
    function flashNew(id) { requestAnimationFrame(() => S.stage.querySelectorAll(`[data-k="${cssEsc(id)}"]`).forEach((n) => { n.classList.remove("sq-new"); void n.getBoundingClientRect(); n.classList.add("sq-new"); setTimeout(() => n.classList.remove("sq-new"), 1700); })); }
    return api;
  };
  const cssEsc = (s) => (root.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/"/g, '\\"'));
  Seq.cssEsc = cssEsc;

  /* ---------------------------------------------------------------- the common reveal for SVG scenes */
  // used by the SVG layouts: reveal(k, animate) shows the first k events (k = all: the whole picture)
  Seq.svgReveal = (S) => (k, animate, done) => { const p = S.atOfK(k); S.revealP(p, animate === true ? 600 : animate || 0, done); };
})(typeof window !== "undefined" ? window : this);
