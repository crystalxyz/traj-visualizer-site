/* Slim sequences — the HTML layouts: spine (vertical, long text, sticky dates) and stepper (stages with status,
   plus a compact header strip). They lay out in normal flow, so long and CJK text wrap naturally; a re-layout glides
   (FLIP by key) and a replay shows the first k entries. */
(function (root) {
  "use strict";
  const Seq = root.Sequence; if (!Seq) return;
  const { esc, clamp, L, DAY } = Seq;
  const T = (en, zh) => Seq.t(en, zh);
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WDZ = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  // FLIP: entries keep their place on screen while the list changes, then glide to the new one
  const flipFrom = (host, sel) => { const m = new Map(); host.querySelectorAll(sel).forEach((n) => m.set(n.dataset.k, n.getBoundingClientRect())); return m; };
  const flipTo = (host, sel, old, fresh) => {
    if (Seq.reduced()) return;
    host.querySelectorAll(sel).forEach((n) => { const a = old.get(n.dataset.k), b = n.getBoundingClientRect();
      if (!a) { if (old.size) n.animate([{ opacity: 0, transform: "translateY(8px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 460, easing: Seq.EASE }); return; }
      const dx = a.left - b.left, dy = a.top - b.top; if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      n.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 520, easing: Seq.EASE }); });
  };
  const flowHost = (S, cls) => { let f = S.stage.querySelector(":scope > .sq-flow"); if (!f) { f = Seq.h(`<div class="sq-flow"></div>`); S.stage.append(f); } f.className = "sq-flow " + cls; S.stage.classList.add("sq-stage-flow"); return f; };
  const ck = (st) => st === "done" ? `<svg viewBox="0 0 16 16"><path d="m4 8.4 2.6 2.5L12 5.4"/></svg>` : st === "blocked" ? `<svg viewBox="0 0 16 16"><path d="M8 4.2v4.6M8 11.6v.1"/></svg>` : st === "skipped" ? `<svg viewBox="0 0 16 16"><path d="M5 8h6"/></svg>` : "";
  const paras = (s) => esc(s).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");

  /* ================================================================ 5. spine: a vertical timeline for long text */
  Seq.layouts.spine = {
    render(S, box, how) {
      const E = S.vis, M = S.M, n = E.length, W = box.w;
      const avg = n ? E.reduce((s, e) => s + L(e.text).length, 0) / n : 0;
      const alt = S.o.spine !== "one" && (S.o.spine === "alt" || (avg < 240 && n > 2 && S.past("spine:alt", W, 900)));
      // very narrow: no date gutter; the date moves into the card
      const tight = !alt && !S.past("spine:gutter", W, 440);
      // alternating cards stagger: each starts beside its neighbour instead of under it, the date moves into the card
      const stag = alt && S.o.stagger !== false;
      const dated = E.filter((e) => e.t != null), span = dated.length > 1 ? Math.abs(dated[dated.length - 1].t - dated[0].t) : 0;
      const unit = M.ordinal || !dated.length ? "none" : span <= 45 * DAY ? "day" : span <= 3 * 365 * DAY ? "month" : "year";
      const zh = Seq.zh();
      const gKey = (e) => { if (unit === "none" || e.t == null) return e.t == null && unit !== "none" ? "undated" : "all"; const d = new Date(e.t); return unit === "day" ? d.toISOString().slice(0, 10) : unit === "month" ? d.toISOString().slice(0, 7) : String(d.getUTCFullYear()); };
      const gName = (e) => { if (e.t == null) return T("Date unknown", "日期未知"); const d = new Date(e.t), y = d.getUTCFullYear(), m = d.getUTCMonth();
        return unit === "day" ? (zh ? `${m + 1}月${d.getUTCDate()}日 ${WDZ[d.getUTCDay()]}` : `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[m].slice(0, 3)}`) : unit === "month" ? (zh ? `${y}年${m + 1}月` : `${MONTHS[m]} ${y}`) : zh ? `${y}年` : String(y); };
      const groups = []; E.forEach((e) => { const k = gKey(e), g = groups[groups.length - 1]; if (g && g.k === k) g.list.push(e); else groups.push({ k, name: gName(e), list: [e] }); });
      // where today falls: before the first entry after it
      // where today falls: before the first entry after it (newest first: before the first entry up to it); the
      // filled part of the spine is the past, so newest first fills from today down
      const rev = M.newestFirst;
      let todayBefore = null; if (M.now != null) { const f = E.find((e) => e.t != null && (rev ? e.t <= M.now : e.t > M.now)); todayBefore = f && (!rev || f !== E[0]) ? f.id : null; }
      let fillTo = null; if (M.now != null) fillTo = rev ? "past" : todayBefore ? "today" : E.length ? E[E.length - 1].id : null; else if (M.hasStatus) { const l = [...E].reverse().find((e) => e.status === "done" || e.status === "current"); fillTo = l ? l.id : null; }
      const dateCell = (e, i) => {
        if (unit === "none" || !e.pt) return `<b>${String(e.num ?? i + 1).padStart(2, "0")}</b>`;
        const d = new Date(e.t);
        if (e.pt.p === "year") return `<b>${d.getUTCFullYear()}</b>`;
        if (e.pt.p === "month") return `<b>${zh ? `${d.getUTCMonth() + 1}月` : MONTHS[d.getUTCMonth()].slice(0, 3)}</b>`;
        return `<b>${zh ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`}</b><span>${unit === "year" ? "" : zh ? WDZ[d.getUTCDay()] : WD[d.getUTCDay()]}${e.pt.p === "time" ? " · " + Seq.fmtT(e.pt).split(" ").pop() : ""}</span>`;
      };
      const item = (e, i) => {
        const side = alt ? (i % 2 ? "l" : "r") : "r", text = L(e.text), long = text.length > 320, st = e.status;
        const cat = e.cat != null && M.hasCats ? `<span class="sq-tag${Seq.warmIx(e.c, M.cats.length) ? " sq-warm" : ""}">${esc(L(M.cats[e.c].label))}</span>` : "";
        const stc = st ? `<span class="sq-st-chip" data-st="${st}">${esc(Seq.statusName(st))}</span>` : "";
        const range = e.ongoing ? `<span class="sq-sp-range">${esc(T("ongoing", "进行中"))}</span>` : e.pe ? `<span class="sq-sp-range">${esc(T("until", "至"))} ${esc(Seq.fmtT(e.pe, { short: true, oneYear: M.oneYear }))}</span>` : "";
        const logo = e.logo && root.brandIcon ? `<span class="sq-logo">${root.brandIcon(e.logo, { badge: true, size: 20 })}</span>` : "";
        const tags = e.tags && e.tags.length ? `<div class="sq-tags">${e.tags.map((t) => `<span class="sq-tag sq-tag-q">${esc(L(t))}</span>`).join("")}</div>` : "";
        const today = e.id === todayBefore ? `<div class="sq-sp-today" data-side="${side}"><span class="sq-todaychip">${esc(T("Today", "今天"))}</span></div>` : "";
        return `${today}<article class="sq-sp-it${e.weight >= 3 ? " sq-big" : ""}" data-k="${esc(e.id)}" data-side="${side}"${st ? ` data-st="${st}"` : ""} style="${Seq.styleOf(S, e)}">
          <div class="sq-sp-date">${dateCell(e, i)}</div>
          <div class="sq-sp-node">${st === "current" ? `<i class="sq-pulse sq-pulse-in" style="--d:26px"></i>` : ""}<svg data-glyph viewBox="-13 -13 26 26" width="26" height="26" aria-hidden="true">${Seq.dot(4.6 + (e.weight - 1) * 1.3, S.o.dot)}</svg></div>
          <div class="sq-sp-card${Seq.isCJK(text + L(e.title)) ? " sq-cjk" : ""}">${e.img ? `<img class="sq-img" src="${esc(e.img)}" alt="">` : ""}
            ${cat || stc || range || tight || stag ? `<div class="sq-sp-meta">${(tight || stag) && e.pt ? `<span class="sq-sp-dm">${esc(Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear }))}</span>` : ""}${cat}${stc}${range}</div>` : ""}<h5>${logo}${esc(L(e.title))}</h5>
            ${text ? `<div class="sq-sp-text${long ? " sq-clamp" : ""}">${paras(text)}</div>${long ? `<button type="button" class="sq-more-btn sq-nosel">${esc(T("Show more", "展开"))}</button>` : ""}` : ""}${tags}
          </div></article>`;
      };
      const host = flowHost(S, "sq-spine" + (alt ? " sq-alt" : "") + (stag ? " sq-stag" : "") + (tight ? " sq-tight" : ""));
      const old = how.glide ? flipFrom(host, ".sq-sp-it") : new Map();
      let i = 0;
      host.innerHTML = `<div class="sq-sp-line"><i class="sq-sp-fill"></i><i class="sq-sp-trace"></i></div>` + groups.map((g) => `<section class="sq-sp-g">${unit !== "none" ? `<h4 class="sq-sp-head"><span>${esc(g.name)}</span><b>${g.list.length}</b></h4>` : ""}${g.list.map((e) => item(e, i++)).join("")}</section>`).join("") +
        (n ? "" : `<p class="sq-empty">${esc(T("Nothing to show with these filters.", "按当前筛选没有内容。"))}</p>`);
      host.querySelectorAll(".sq-more-btn").forEach((b) => (b.onclick = (ev) => { ev.stopPropagation(); const t = b.previousElementSibling, open = t.classList.toggle("sq-open"); b.textContent = open ? T("Show less", "收起") : T("Show more", "展开"); }));
      // "Show more" only where the four-line clamp actually cuts the note at this width
      const fitMore = () => host.querySelectorAll(".sq-sp-text.sq-clamp").forEach((t) => { const b = t.nextElementSibling;
        if (b && b.classList.contains("sq-more-btn")) b.hidden = !t.classList.contains("sq-open") && t.scrollHeight <= t.clientHeight + 1; });
      fitMore(); if (document.fonts) document.fonts.ready.then(fitMore);
      /* Staggered placement, a masonry in reading order: cards alternate sides, each goes as high as its own side
         allows, but its node stays at least STEP px below the previous one so the spine reads in order. Month heads,
         "Today" and fold chips ride just above the next card, on its side, so nothing crosses the spine. */
      const STEP = 44, GAP = 6;
      const sizeIt = (el, cx) => { const r = el.dataset.side !== "l", l = r ? Math.round(cx - 13) : 0, w = r ? Math.round(host.clientWidth - l) : Math.round(cx + 13);
        if (el.style.left !== l + "px") el.style.left = l + "px"; if (el.style.width !== w + "px") el.style.width = w + "px"; };
      const stagger = () => {
        if (!stag || !host.isConnected) return;
        const W2 = host.clientWidth, cx = W2 / 2, cw = Math.max(120, cx - 25), shown = (el) => el.getClientRects().length > 0;
        const blocks = []; [...host.children].forEach((c) => { if (c.classList.contains("sq-sp-g")) { if (shown(c.querySelector(":scope > *") || c)) blocks.push(...[...c.children].filter(shown)); } else if (!c.classList.contains("sq-sp-line") && shown(c)) blocks.push(c); });
        const y = { l: 0, r: 0 }; let prev = -1e9, side = "l", lead = [];
        // lead blocks share one line beside the spine when they fit ("2 more routine entries · October 2026"), else stack
        const box = () => { lead.forEach((el) => (el.style.maxWidth = cw + "px")); const ws = lead.map((el) => el.offsetWidth), hs = lead.map((el) => el.offsetHeight);
          const tw = ws.reduce((a, b) => a + b, 0) + 8 * Math.max(0, lead.length - 1), one = tw <= cw;
          return { ws, hs, tw, one, h: !lead.length ? 0 : one ? Math.max(...hs) + GAP : hs.reduce((a, b) => a + b + GAP, 0) }; };
        const place = (s, top, B) => { let x = s === "r" ? cx + 25 : cx - 25 - B.tw, t = top;
          lead.forEach((el, j) => { if (B.one) { el.style.left = Math.round(x) + "px"; el.style.top = Math.round(top + (B.h - GAP - B.hs[j]) / 2) + "px"; x += B.ws[j] + 8; }
            else { el.style.left = Math.round(s === "r" ? cx + 25 : cx - 25 - B.ws[j]) + "px"; el.style.top = Math.round(t) + "px"; t += B.hs[j] + GAP; } }); };
        blocks.forEach((el) => {
          if (!el.classList.contains("sq-sp-it")) { lead.push(el); return; }
          // each card takes the side where it can start higher (the other side on a tie), so the columns stay even
          sizeIt(el, cx);
          const B = box(), hl = B.h, nodeOff = el.querySelector(".sq-sp-node").offsetTop, at = (s) => Math.max(y[s] + hl, prev + STEP - nodeOff);
          const other = side === "r" ? "l" : "r"; side = at(side) < at(other) - 1 ? side : other;
          if (el.dataset.side !== side) { el.dataset.side = side; sizeIt(el, cx); }
          const top = at(side);
          place(side, top - hl, B); lead = [];
          el.style.top = Math.round(top) + "px"; prev = top + nodeOff; y[side] = top + el.offsetHeight + GAP;
        });
        if (lead.length) { const s = side === "r" ? "l" : "r", B = box(), top = Math.max(y[s], prev + STEP / 2); place(s, top, B); y[s] = top + B.h; }
        const H = Math.ceil(Math.max(y.l, y.r)) + "px";
        if (host.style.height !== H) { host.style.height = H; if (root.Controls && root.Controls.fold && root.Controls.fold.fit) requestAnimationFrame(() => root.Controls.fold.fit(host, 300)); }
      };
      if (stag) { const cx0 = host.clientWidth / 2; host.querySelectorAll(".sq-sp-it").forEach((el) => sizeIt(el, cx0)); }
      // fold by importance: milestones, the current or blocked entry, the one at today, the first and the last stay;
      // each run of routine entries between them is one chip that opens in place
      if (S.o.fold !== false && root.Controls && root.Controls.fold && n > 8) {
        const its = [...host.querySelectorAll(".sq-sp-it")], last = its.length - 1;
        // weight 2 and up stay, unless what stays would be taller than about one window height: then milestones only
        const stays = (b) => its.reduce((s, el, j) => { const e = M.byId.get(el.dataset.k); return s + (j === 0 || j === last || !e || e.weight >= b || e.status === "current" || e.status === "blocked" || e.id === todayBefore ? el.offsetHeight : 0); }, 0);
        const big = n > 20 || stays(2) * (stag ? 0.55 : 1) > (root.innerHeight || 900) * 0.8 ? 3 : 2;
        S._spOpen = S._spOpen || new Set();
        root.Controls.fold({ items: its, group: ".sq-sp-g", open: S._spOpen, key: (el) => el.dataset.k, less: T("Fold", "收起"),
          keep: (el, i) => { const e = M.byId.get(el.dataset.k); return i === 0 || i === last || !e || e.weight >= big || e.status === "current" || e.status === "blocked" || e.id === todayBefore; },
          label: (k) => esc(T(`${k} more routine ${k === 1 ? "entry" : "entries"}`, `还有 ${k} 条常规条目`)) });
      }
      stagger();
      if (how.glide) flipTo(host, ".sq-sp-it", old);
      // staggered blocks read their placed position, not offsetTop / offsetLeft (those lag while a re-placement glides)
      const posL = (el) => (stag ? parseFloat(el.style.left) || 0 : 0), posT = (el) => (stag ? parseFloat(el.style.top) || 0 : el.offsetTop);
      const nodeY = (k) => { const a = host.querySelector(`.sq-sp-it[data-k="${Seq.cssEsc(k)}"] .sq-sp-node`); return a ? a.offsetTop + posT(a.closest(".sq-sp-it")) + (a.closest(".sq-sp-g") ? a.closest(".sq-sp-g").offsetTop : 0) + 13 : 0; };
      const layoutLine = () => {
        const its = host.querySelectorAll(".sq-sp-it"); if (!its.length) return;
        const first = its[0], node = first.querySelector(".sq-sp-node"), x = node.offsetLeft + posL(first) + 13;
        const y0 = nodeY(first.dataset.k), y1 = nodeY(its[its.length - 1].dataset.k);
        const line = host.querySelector(".sq-sp-line"); line.style.left = x - 2 + "px"; line.style.top = y0 + "px"; line.style.height = Math.max(0, y1 - y0) + "px";
        const tEl = host.querySelector(".sq-sp-today"), tY = tEl ? posT(tEl) + (tEl.closest(".sq-sp-g") ? tEl.closest(".sq-sp-g").offsetTop : 0) + tEl.offsetHeight / 2 : null;
        let fy = null, top = 0; if (fillTo === "today") fy = tY; else if (fillTo === "past") { top = tY == null ? 0 : Math.max(0, tY - y0); fy = y1; } else if (fillTo) fy = nodeY(fillTo);
        S._spFill = fy == null ? 0 : Math.max(0, fy - y0); S._spFillTop = top; S._spY0 = y0; S._spLen = Math.max(1, y1 - y0);
        const f = host.querySelector(".sq-sp-fill"); f.style.top = top + "px"; f.style.height = Math.max(0, (S._spShown == null ? S._spFill : Math.min(S._spFill, S._spShown)) - top) + "px";
      };
      layoutLine();
      if (S._spRo) S._spRo.disconnect();
      // staggered cards are placed by hand, so a card that grows (Show more, a fold opening) re-places the rest
      let raf = 0;
      S._spRo = new ResizeObserver(() => { fitMore(); if (!stag) { layoutLine(); return; } if (!raf) raf = requestAnimationFrame(() => { raf = 0; stagger(); layoutLine(); }); });
      S._spRo.observe(host);
      if (stag) { requestAnimationFrame(() => requestAnimationFrame(() => { stagger(); layoutLine(); host.classList.add("sq-glide"); })); if (document.fonts) document.fonts.ready.then(() => { stagger(); layoutLine(); }); }
      if (stag) host.querySelectorAll(".sq-sp-it, .sq-sp-head, .sq-sp-today, .k-fold").forEach((el) => S._spRo.observe(el));
      const lay = {
        noPin: true, noTip: true, prevK: null,
        related: () => new Set(E.map((e) => e.id)),
        focus(sel) { const t = host.querySelector(".sq-sp-trace"); if (!sel) { t.classList.remove("on"); return; } t.style.height = Math.max(0, nodeY(sel) - S._spY0) + "px"; t.classList.add("on");
          host.querySelectorAll(".sq-sp-it").forEach((it) => { const c = it.querySelector(".sq-sp-text.sq-clamp"); if (c && it.dataset.k === sel && !c.classList.contains("sq-open")) { c.classList.add("sq-open", "sq-auto"); const b = it.querySelector(".sq-more-btn"); if (b) b.textContent = T("Show less", "收起"); } else if (c && it.dataset.k !== sel && c.classList.contains("sq-auto")) { c.classList.remove("sq-open", "sq-auto"); const b = it.querySelector(".sq-more-btn"); if (b) b.textContent = T("Show more", "展开"); } }); },
        reveal(k, animate, done) {
          const its = [...host.querySelectorAll(".sq-sp-it")], from = lay.prevK ?? its.length; lay.prevK = k;
          const ms = animate === true ? 600 : animate || 0, span = Math.max(1, Math.abs(k - from));
          its.forEach((it, j) => { it.style.transitionDelay = ms && j >= Math.min(from, k) && j < Math.max(from, k) ? Math.min(1400, ((j - Math.min(from, k)) / span) * ms * 0.9) + "ms" : "0ms"; it.classList.toggle("sq-off", j >= k); });
          host.querySelectorAll(".sq-sp-g").forEach((g) => g.classList.toggle("sq-off", !!g.querySelector(".sq-sp-it") && g.querySelector(".sq-sp-it").classList.contains("sq-off")));
          host.querySelectorAll(".sq-sp-today").forEach((t) => t.classList.toggle("sq-off", (t.nextElementSibling && t.nextElementSibling.classList.contains("sq-off")) && k < its.length));
          const line = host.querySelector(".sq-sp-line"), shown = k >= its.length ? null : k <= 0 ? 0 : nodeY(its[k - 1].dataset.k) - S._spY0;
          S._spShown = shown;
          line.style.transitionDuration = ms ? Math.min(1600, ms) + "ms" : "0ms";
          line.style.setProperty("--shown", shown == null ? "100%" : Math.max(0, shown) + "px");
          host.querySelector(".sq-sp-fill").style.height = Math.max(0, (shown == null ? S._spFill : Math.min(S._spFill, Math.max(0, shown))) - (S._spFillTop || 0)) + "px";
          if (done) setTimeout(done, ms);
        },
        destroy() { if (S._spRo) S._spRo.disconnect(); S._spRo = null; },
      };
      return lay;
    },
  };

  /* ================================================================ 6. stepper: stages with status */
  const fracOf = (e) => (e.steps && e.steps.length ? e.steps.filter((s) => s.status === "done").length / e.steps.length : e.status === "done" ? 1 : 0);
  const stLine = (S, e, st, why) => {
    const M = S.M, eta = e.eta ? L(e.eta) : "", nS = e.steps ? e.steps.length : 0, dS = e.steps ? e.steps.filter((s) => s.status === "done").length : 0;
    if (st === "done") return e.pt ? T(`Done · ${Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear })}`, `已完成 · ${Seq.fmtT(e.pt, { short: true, oneYear: M.oneYear })}`) : T("Done", "已完成");
    if (st === "current") return [nS ? T(`${dS} of ${nS}`, `${dS} / ${nS}`) : T("In progress", "进行中"), eta ? T(`ETA ${eta}`, `预计 ${eta}`) : ""].filter(Boolean).join(" · ");
    if (st === "blocked") return T("Blocked", "受阻") + (why && e.reason ? " · " + L(e.reason) : "");
    if (st === "skipped") return T("Skipped", "已跳过");
    return eta ? T(`ETA ${eta}`, `预计 ${eta}`) : T("Not started", "未开始");
  };
  Seq.layouts.stepper = {
    narrow: (S, box) => (!S.o.compact && !S.past("stepper:wide", box.w, Math.max(440, S.vis.length * 108)) ? { orient: "v", note: T("Narrow block: the stages are listed downwards.", "区块较窄：阶段改为向下排列。") } : null),
    render(S, box, how) {
      const E = S.vis, n = E.length;
      const k = S._stpK == null ? n : S._stpK;
      const stOf = (e) => (e.vi >= k ? "upcoming" : e.status || "upcoming");
      const curI = E.findIndex((e) => ["current", "blocked"].includes(stOf(e))), cur = curI >= 0 ? E[curI] : null;
      const doneN = E.filter((e) => stOf(e) === "done").length;
      const pct = n ? Math.round(((doneN + (cur ? fracOf(cur) : 0)) / n) * 100) : 0;
      const etaAll = S.o.eta ? L(S.o.eta) : [...E].reverse().find((e) => e.eta) ? L([...E].reverse().find((e) => e.eta).eta) : "";
      const node = (e, st, i) => `<span class="sq-stp-node">${st === "current" ? `<i class="sq-stp-halo"></i>` : ""}<span class="sq-stp-disc">${ck(st) || `<b>${esc(e.num ?? i + 1)}</b>`}</span></span>`;
      const headLine = cur ? T(`Stage ${curI + 1} of ${n}`, `第 ${curI + 1} / ${n} 阶段`) : doneN === n ? T("All stages done", "全部阶段已完成") : T(`${n} stages`, `${n} 个阶段`);
      // a blocked current stage is a stop, not progress: "Stopped at …" in the blocked hue; the percent is the whole plan's
      const stop = cur && stOf(cur) === "blocked", curTitle = cur ? (stop ? T(`Stopped at ${L(cur.title)}`, `停在：${L(cur.title)}`) : L(cur.title)) : "";
      const head = `<div class="sq-stp-head${stop ? " sq-stp-stop" : ""}"><div class="sq-stp-hl"><b>${esc(cur ? curTitle : doneN === n ? T("Complete", "已完成") : L(E[0] ? E[0].title : ""))}</b><span>${esc(headLine)}</span></div><div class="sq-stp-hr"><b class="sq-stp-pct">${pct}%</b><span class="sq-stp-of">${esc(T("of the plan", "全程"))}</span>${etaAll ? `<span>${esc(T(`ETA ${etaAll}`, `预计 ${etaAll}`))}</span>` : ""}</div><div class="sq-meter" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="--p:${pct}%"></i></div></div>`;
      // compact strip for a page header
      if (S.o.compact) {
        const host = flowHost(S, "sq-strip");
        const roomy = S.past("strip:names", box.w / Math.max(1, n), 84, 6);
        host.innerHTML = `<div class="sq-strip-top"><b>${esc(cur ? L(cur.title) : T("Complete", "已完成"))}</b><span>${esc([headLine, pct + "%", etaAll ? T(`ETA ${etaAll}`, `预计 ${etaAll}`) : ""].filter(Boolean).join(" · "))}</span></div>
          <div class="sq-strip-bar">${E.map((e) => { const st = stOf(e); return `<span class="sq-seg" data-k="${esc(e.id)}" data-st="${st}" style="--f:${st === "done" ? 1 : st === "current" || st === "blocked" ? Math.max(0.08, fracOf(e)) : 0}"><i></i></span>`; }).join("")}</div>
          ${roomy ? `<div class="sq-strip-names">${E.map((e) => `<span data-k="${esc(e.id)}" data-st="${stOf(e)}">${esc(L(e.title))}</span>`).join("")}</div>` : ""}`;
        return stepLay(S, host, E, k);
      }
      if (S.orient === "v") {
        const host = flowHost(S, "sq-stp sq-stp-v");
        const open = S.sel || openOf(S) || (cur && cur.id);
        host.innerHTML = head + `<ol class="sq-stp-col">${E.map((e, i) => { const st = stOf(e), prev = E[i - 1] ? stOf(E[i - 1]) : null;
          return `<li class="sq-stp-s${e.id === open ? " sq-open" : ""}" data-k="${esc(e.id)}" data-st="${st}" style="--f:${prev === "done" ? 1 : 0}">${node(e, st, i)}<div class="sq-stp-body"><span class="sq-stp-name">${esc(L(e.title))}</span><span class="sq-stp-sub">${esc(stLine(S, e, st))}</span>${detailHTML(S, e, st, true)}</div></li>`; }).join("")}</ol>`;
        return stepLay(S, host, E, k);
      }
      const host = flowHost(S, "sq-stp sq-stp-h");
      const shown = S._stpHov || S.sel || openOf(S) || (cur ? cur.id : E[n - 1] && E[n - 1].id);
      host.innerHTML = head + `<ol class="sq-stp-row" style="--n:${n}">${E.map((e, i) => { const st = stOf(e), prev = E[i - 1] ? stOf(E[i - 1]) : null, f = prev === "done" ? 1 : prev === "current" || prev === "blocked" ? fracOf(E[i - 1]) : 0;
        return `<li class="sq-stp-s${e.id === shown ? " sq-shown" : ""}" data-k="${esc(e.id)}" data-st="${st}">${i ? `<span class="sq-stp-conn" data-from="${prev}"><i style="--f:${f}"></i></span>` : ""}${node(e, st, i)}<span class="sq-stp-name">${esc(L(e.title))}</span><span class="sq-stp-sub">${esc(stLine(S, e, st))}</span></li>`; }).join("")}</ol>
        <div class="sq-stp-detail sq-nosel" aria-live="polite">${E.length ? detailHTML(S, S.M.byId.get(shown) || E[0], stOf(S.M.byId.get(shown) || E[0])) : ""}</div>`;
      return stepLay(S, host, E, k);
    },
  };
  // o.open: the stage whose detail shows when nothing is hovered or locked (a page's own selection), without dimming the rest
  const openOf = (S) => (S.o.open && S.M.byId.get(S.o.open) ? S.o.open : null);
  function detailHTML(S, e, st, inline) {
    if (!e) return "";
    const steps = e.steps || [], text = L(e.text);
    return `<div class="sq-stp-dt${inline ? " sq-inline" : ""}">${inline ? "" : `<div class="sq-stp-dh"><span class="sq-st-chip" data-st="${st}">${esc(Seq.statusName(st))}</span><b>${esc(L(e.title))}</b><span>${esc(stLine(S, e, st))}</span></div>`}
      ${st === "blocked" && e.reason ? `<div class="sq-stp-why"><b>${esc(T("Why it is blocked", "受阻原因"))}</b> ${esc(L(e.reason))}</div>` : ""}
      ${text ? `<p class="sq-stp-text">${esc(text)}</p>` : ""}
      ${steps.length ? `<ol class="sq-stp-steps">${steps.map((s) => `<li data-st="${s.status || "upcoming"}"><i class="sq-ck">${ck(s.status) || ""}</i><span>${esc(L(s.title))}</span>${s.meta ? `<em>${esc(L(s.meta))}</em>` : ""}</li>`).join("")}</ol>` : ""}</div>`;
  }
  function stepLay(S, host, E, k) {
    const lay = {
      noPin: !S.o.compact, noTip: !S.o.compact, selfReveal: true,
      related: (id) => new Set([id]),
      hover(id) { if (S.o.compact || S.orient === "v" || S.sel) return; if ((S._stpHov || null) === (id || null)) return; S._stpHov = id || null; swapDetail(); },
      focus() { if (S.o.compact) return; if (S.orient === "v") { const open = S.sel || openOf(S) || (E.find((e) => ["current", "blocked"].includes(e.vi >= k ? "upcoming" : e.status)) || {}).id; host.querySelectorAll(".sq-stp-s").forEach((li) => li.classList.toggle("sq-open", li.dataset.k === open)); return; } S._stpHov = null; swapDetail(); },
      reveal(kk, animate, done) {
        const n = E.length, from = S._stpK == null ? n : S._stpK;
        const ms = animate === true ? 600 : animate || 0;
        if (kk === from && !ms) return;
        const go = (x) => { S._stpK = x >= n ? null : x; S.render({}); };
        if (!ms || Seq.reduced() || Math.abs(kk - from) <= 1) { go(kk); done && setTimeout(done, ms); return; }
        let x = from; const dir = kk > from ? 1 : -1, per = ms / Math.abs(kk - from);
        clearInterval(S._stpT); S._stpT = setInterval(() => { x += dir; go(x); if (x === kk) { clearInterval(S._stpT); done && done(); } }, per);
      },
      destroy() { clearInterval(S._stpT); },
    };
    const swapDetail = () => {
      const d = host.querySelector(".sq-stp-detail"); if (!d) return;
      const cur = E.find((e) => ["current", "blocked"].includes(e.vi >= k ? "upcoming" : e.status));
      const id = S._stpHov || S.sel || openOf(S) || (cur ? cur.id : E[E.length - 1].id), e = S.M.byId.get(id); if (!e) return;
      host.querySelectorAll(".sq-stp-s").forEach((li) => li.classList.toggle("sq-shown", li.dataset.k === id));
      const html = detailHTML(S, e, e.vi >= k ? "upcoming" : e.status || "upcoming");
      if (d.__html === html) return; d.__html = html; d.innerHTML = html;
      if (!Seq.reduced()) d.firstElementChild.animate([{ opacity: 0.2, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: Seq.EASE });
    };
    return lay;
  }
})(typeof window !== "undefined" ? window : this);
