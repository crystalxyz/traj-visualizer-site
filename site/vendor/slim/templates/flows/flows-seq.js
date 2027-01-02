/* Flows.sequence: a sequence diagram of calls over time (agent ↔ tools ↔ environment from a trajectory, or a
   request ↔ response chain). Lifelines as columns, one message per row, calls solid and returns lighter, activation
   bars where a participant is busy, durations in the right gutter, runs of the same call folded into one row
   ("read_file × 6"), quiet phases folded into one summary row. Hover previews, click locks the call with its
   return and pins the card, an empty click or Esc returns; drag a participant's header to reorder (lifelines follow
   every frame); a pinch or Ctrl / ⌘ + wheel (+ − once clicked, 0 back to 100 %) changes the row height; ▶ replays the messages in order; add() streams new ones.
   Needs flows.js first (shared helpers). */
(function (root) {
  "use strict";
  const F = root.Flows; if (!F) throw new Error("flows-seq.js needs flows.js first");
  const NS = "http://www.w3.org/2000/svg", { t: tx, L, esc } = F;
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") || document.documentElement.classList.contains("swap");
  const sv = (tag, a, p) => { const e = document.createElementNS(NS, tag); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
  const h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), f1 = (v) => Math.round(v * 10) / 10;
  const mmss = (s) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
  const key = (m) => m.from + ">" + m.to + ">" + String(L(m.label)).replace(/[(\s:].*$/, "");
  let ctx = null; const textW = (s, font) => { ctx = ctx || document.createElement("canvas").getContext("2d"); ctx.font = font || "500 11.5px system-ui, -apple-system, 'PingFang SC', sans-serif"; return ctx.measureText(s).width; };

  F.sequence = function (host, opts = {}) {
    const o = Object.assign({ replay: true, fold: "auto", rowH: 30, minCol: 82 }, opts);
    // Text (templates/relseq): rich lets a long label take two lines, summary keeps one (full on hover), title the call's name
    const RS = window.RelSeq || null;
    let detail = RS ? RS.level(o.detail || RS.get("flows.seq.detail", "rich")) : "rich";
    const callOf = (s) => String(s).replace(/[(\s:].*$/, "") || String(s);
    // a call's name before "(" or ":" (search(…) → search, 1 failed: … → 1 failed); prose keeps its first words
    const nameOf = (s) => { s = String(s); const m = s.match(/^([^(:]+?)\s*[(:]/); return m ? m[1] : RS ? RS.short(s, 22) : s; };
    const textOf = (m) => (detail === "title" ? nameOf(L(m.label)) : L(m.label));
    const full = (t, s) => { if (t.textContent !== s) sv("title", {}, t).textContent = s; };
    host.innerHTML = "";
    const el = h(`<div class="fl fls">
      <div class="fl-top"><div class="fl-legend"></div><span class="fl-sp"></span><div class="fl-tools"></div></div>
      <div class="fl-note" aria-live="polite"></div>
      <div class="fls-view" tabindex="0"><div class="fls-head"></div><div class="fls-body"><svg class="fls-svg"><g class="fls-bands"></g><g class="fls-life"></g><g class="fls-act"></g><g class="fls-rows"></g><line class="fls-ph" x1="0" x2="0"/></svg></div></div>
      <div class="fl-bar"></div></div>`);
    host.appendChild(el);
    const $ = (s) => el.querySelector(s), view = $(".fls-view"), head = $(".fls-head"), body = $(".fls-body"), svg = $(".fls-svg");
    const gB = $(".fls-bands"), gLf = $(".fls-life"), gA = $(".fls-act"), gR = $(".fls-rows"), ph = $(".fls-ph");
    const S = { data: null, rows: [], x: new Map(), order: [], openRep: new Set(), openPh: new Set(), foldedPh: new Set(), lock: null, pin: null, rp: -1, playing: false, scale: 1, narrow: false };
    const CT = () => (root.Charts && root.Charts.tip && root.Charts.tip.pin ? root.Charts.tip : null);
    const card = { show(html, e) { const c = CT(); if (c) c.show(html, e, "card"); }, hide() { const c = CT(); if (c) c.hide(); }, pin(html, at, onClose) { const c = CT(); return c ? c.pin(html, at, { owner: el, onClose }) : null; } };
    const tipHTML = (t, rows, sub) => (root.Charts && root.Charts.tipHTML ? root.Charts.tipHTML(t, rows, sub) : `<b>${esc(t)}</b>`);
    const actorI = (id) => S.data.actors.findIndex((a) => a.id === id);
    const colI = (a, i) => (a.cat != null ? a.cat : i), nCol = () => Math.max(0, ...S.data.actors.map(colI)) + 1;
    const col = (id) => { const a = S.data.actors.find((x) => x.id === id); const i = a && a.cat != null ? a.cat : actorI(id); return F.ser(i, nCol()); };

    /* ---------- rows: fold runs of the same call, fold quiet phases ---------- */
    function buildRows(H) {
      const ms = S.data.messages, units = [];
      for (let i = 0; i < ms.length; i++) { const m = ms[i], n = ms[i + 1];
        if (m.kind !== "return" && n && n.kind === "return" && n.from === m.to && n.to === m.from) { units.push({ i, ms: [m, n], k: key(m), phase: m.phase }); i++; }
        else units.push({ i, ms: [m], k: m.kind === "return" ? null : key(m), phase: m.phase }); }
      // runs of three or more identical calls fold into one row
      const rows = []; let lastPh;
      const phases = new Map((S.data.phases || []).map((p) => [p.id, p]));
      for (let u = 0; u < units.length;) {
        const U = units[u];
        if (U.phase !== lastPh && U.phase != null) { lastPh = U.phase; rows.push({ type: "phase", phase: U.phase, label: phases.get(U.phase) ? L(phases.get(U.phase).label) : String(U.phase) }); }
        let j = u + 1; while (j < units.length && U.k && units[j].k === U.k && units[j].phase === U.phase) j++;
        const id = "r" + U.i;
        if (j - u >= 3 && !S.openRep.has(id)) { rows.push({ type: "rep", id, units: units.slice(u, j), phase: U.phase }); u = j; continue; }
        for (let q = u; q < j; q++) units[q].ms.forEach((m, mi) => rows.push({ type: "msg", m, id: "m" + (units[q].i + mi), idx: units[q].i + mi, phase: U.phase, open: j - u >= 3 ? id : null }));
        u = j;
      }
      // too long for the block: fold phases with nothing wrong in them, longest first
      const budget = Math.max(12, Math.floor(H / (o.rowH * S.scale)) - 1);
      S.foldedPh = new Set();
      if (o.fold === "auto" && rows.length > budget * 1.15) {
        const per = new Map(); rows.forEach((r) => { if (r.type === "phase") return; const p = per.get(r.phase) || { n: 0, bad: false }; p.n++; if (rowBad(r)) p.bad = true; per.set(r.phase, p); });
        let n = rows.length; const cand = [...per.entries()].filter(([p, v]) => !v.bad && !S.openPh.has(p) && v.n > 2).sort((a, b) => b[1].n - a[1].n);
        for (const [p, v] of cand) { if (n <= budget) break; S.foldedPh.add(p); n -= v.n; }
      }
      return rows.filter((r) => r.type === "phase" || !S.foldedPh.has(r.phase)).map((r) => r);
    }
    const rowBad = (r) => (r.type === "msg" ? r.m.kind === "error" : r.type === "rep" ? r.units.some((u) => u.ms.some((m) => m.kind === "error")) : false);
    const msgsOf = (r) => (r.type === "msg" ? [r.m] : r.type === "rep" ? r.units.flatMap((u) => u.ms) : S.data.messages.filter((m) => m.phase === r.phase));

    /* ---------- columns ---------- */
    function columns() {
      const W = view.clientWidth, A = S.data.actors, gutL = 50, gutR = 64, n = A.length;
      const avail = W - gutL - gutR;
      S.narrow = avail / n < o.minCol;
      if (S.narrow) { A.forEach((a, i) => S.x.set(a.id, 16 + i * 14)); S.gutL = 16 + n * 14 + 10; return; }
      const span = Math.min(avail, n * 260), x0 = gutL + (avail - span) / 2 + span / n / 2;
      if (!S.dragging) S.order.forEach((id, i) => S.x.set(id, x0 + (i * span) / n));
      S.gutL = gutL; S.colW = span / n;
    }

    /* ---------- draw ---------- */
    function draw() {
      const W = view.clientWidth, H = view.clientHeight - 40;
      S.rows = buildRows(H); columns();
      const rh = o.rowH * S.scale, top = 10;
      gB.innerHTML = ""; gLf.innerHTML = ""; gA.innerHTML = ""; gR.innerHTML = ""; head.innerHTML = "";
      el.classList.toggle("fls-narrow", S.narrow);
      // participants
      S.data.actors.forEach((a) => {
        const c = h(`<div class="fls-actor${F.isWarm(col(a.id), el) ? " fl-warm" : ""}" data-a="${esc(a.id)}" style="--c:${col(a.id)}"><span class="fls-av"><i></i><span>${esc(L(a.label))}</span></span></div>`);
        head.appendChild(c); c.__a = a;
      });
      // a message label too long for its arrow takes two lines above it (more when two cannot hold it), and its row grows a line each (never "…")
      // a command written the same in both languages ("pytest -q", "edit dates.py:12") is shown as it is: translate="no"
      const asIs = (m) => !!(m && m.label && typeof m.label === "object" && m.label.en && m.label.en === m.label.zh);
      const labOf = (r) => { const m = r.type === "msg" ? r.m : r.units[0].ms[0]; return r.type === "rep" ? `${callOf(L(m.label))} × ${r.units.length}` : textOf(m); };
      // lines of at most `room` px: Chinese breaks between characters, a Latin word or a file name stays whole
      const linesIn = (str, room) => { const out = []; for (const t of str.match(/[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]|[^\s\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]+|\s+/g) || []) {
        const cur = out.length ? out[out.length - 1] + t : null; if (cur != null && (textW(cur.trim()) <= room || /^\s+$/.test(t))) out[out.length - 1] = cur; else out.push(t); } return out.map((x) => x.trim()).filter(Boolean); };
      // narrow: the "who → whom:" line, then the message on as many lines as it needs, never "…"
      const narrowOf = (r) => { const m = r.type === "msg" ? r.m : r.units[0].ms[0], room = W - S.gutL - 50;
        const who = `${r.type === "rep" ? "× " + r.units.length + "  " : ""}${L(actor(m.from).label)} → ${L(actor(m.to).label)}:`, msg = textOf(m);
        if (textW(`${who} ${msg}`) <= room) return null;
        if (textW(msg) <= room) return [who, msg];
        return [who, ...linesIn(msg, room).map((x) => clip(x, room))]; };
      const twoOf = (r) => { if (S.narrow && r.type !== "phase") return narrowOf(r); if (S.narrow || r.type === "phase" || detail !== "rich") return null; const m = r.type === "msg" ? r.m : r.units[0].ms[0]; if (m.from === m.to) return null;
        const room = Math.abs(S.x.get(m.to) - S.x.get(m.from)) - 14, s = labOf(r); if (textW(s) <= room) return null;
        const sp = /\s/.test(s) ? " " : "", w = sp ? s.split(" ") : [...s]; let best = null, bw = Infinity; for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(sp), b = w.slice(i).join(sp), x = Math.max(textW(a), textW(b)); if (x < bw) { bw = x; best = [a, b]; } }
        if (best && Math.max(textW(best[0]), textW(best[1])) > room) { const out = linesIn(s, room); if (out.length <= 4) return out.map((x) => clip(x, room)); }
        return best && [clip(best[0], room), clip(best[1], room)]; };
      let y = top; S.rows.forEach((r) => { r.two = twoOf(r); const ex = r.two ? 13 * (r.two.length - 1) : 0; r.y = y + rh / 2 + ex; r.ex = ex; y += (r.type === "phase" ? rh * 0.9 : rh) + ex; });
      const total = y + 12; svg.setAttribute("width", W); svg.setAttribute("height", total); svg.style.height = total + "px";
      S.data.actors.forEach((a) => sv("line", { class: "fls-ll", x1: S.x.get(a.id), x2: S.x.get(a.id), y1: 0, y2: total, "data-a": a.id, style: `--c:${col(a.id)}` }, gLf));
      // activation bars: a participant is busy from a call to it until it returns
      const stack = new Map();
      S.rows.forEach((r) => { if (r.type === "phase") { stack.forEach((list) => list.forEach((s) => (s.cut = true))); return; }
        const ms = msgsOf(r);
        ms.forEach((m) => { if (m.kind !== "return" && m.from !== m.to) { (stack.get(m.to) || stack.set(m.to, []).get(m.to)).push({ y0: r.y, a: m.to }); }
          else if (m.kind === "return") { const list = stack.get(m.from); const s = list && list.pop(); if (s) bar(s.a, s.y0, r.y); } });
        if (r.type === "rep") { /* a folded run is busy for its whole row */ }
      });
      stack.forEach((list) => list.forEach((s) => bar(s.a, s.y0, s.y0 + rh * 0.6)));
      function bar(a, y0, y1) { const x = S.x.get(a); sv("rect", { class: "fls-actbar" + (F.isWarm(col(a), el) ? " fl-warm" : ""), x: f1(x - 4), y: f1(y0 - 7), width: 8, height: f1(Math.max(12, y1 - y0 + 14)), rx: 4, style: `--c:${col(a)}` }, gA); }
      const maxDur = Math.max(1, ...S.data.messages.map((m) => m.dur || 0));
      // a trace shorter than a minute shows seconds; longer ones minutes:seconds
      const span = Math.max(0, ...S.data.messages.map((m) => m.t || 0)), tfmt = (t) => (t == null ? "" : span < 60 ? (t < 10 ? t.toFixed(2) : t.toFixed(1)) + " s" : mmss(t));
      S.rows.forEach((r, ri) => {
        const g = sv("g", { class: "fls-row fls-" + r.type + (rowBad(r) ? " fls-bad" : ""), "data-r": ri }, gR); r.g = g;
        sv("rect", { class: "fls-hit", x: 0, y: f1(r.y - rh / 2 - (r.ex || 0)), width: W, height: rh + (r.ex || 0) }, g);
        if (r.type === "phase") {
          const folded = S.foldedPh.has(r.phase), ms = S.data.messages.filter((m) => m.phase === r.phase), calls = ms.filter((m) => m.kind !== "return").length;
          const t0 = ms[0] && ms[0].t, t1 = ms.length ? ms[ms.length - 1].t + (ms[ms.length - 1].dur || 0) : null;
          sv("rect", { class: "fls-band", x: 4, y: f1(r.y - rh * 0.38), width: W - 8, height: f1(rh * 0.76), rx: 9 }, g);
          const t = sv("text", { class: "fls-pt", x: 16, y: f1(r.y), dy: ".35em" }, g);
          t.textContent = `${folded ? "▸" : "▾"}  ${r.label}`;
          const s = sv("text", { class: "fls-ps", x: 22 + textW(`${folded ? "▸" : "▾"}  ${r.label}`, "650 12px system-ui") + 10, y: f1(r.y), dy: ".35em" }, g);
          const dur = t0 != null ? " · " + F.fmtDur(t1 - t0) : "";
          // the summary drops its tail parts to stay on the band; a shortened one keeps the whole line on hover
          const nCalls = `${calls} ${calls === 1 ? "call" : "calls"}`;
          const forms = [tx(`${nCalls}${dur}${folded ? " · folded, nothing failed" : ""}`, `${calls} 次调用${dur}${folded ? " · 已折叠，没有失败" : ""}`), tx(`${nCalls}${dur}`, `${calls} 次调用${dur}`), tx(nCalls, `${calls} 次调用`)];
          const room = W - 14 - +s.getAttribute("x"), fit = forms.find((f) => textW(f) <= room) || forms[forms.length - 1];
          s.textContent = fit; full(s, forms[0]);
          return;
        }
        const m = r.type === "msg" ? r.m : r.units[0].ms[0], xa = S.x.get(m.from), xb = S.x.get(m.to), y0 = r.y + 4;
        const ret = m.kind === "return" || m.kind === "error";
        const c = m.kind === "error" ? "var(--v-reject)" : col(ret ? m.to : m.from);
        if (r.type === "msg" && m.time !== false) { const tt = sv("text", { class: "fls-time", x: S.narrow ? W - 8 : 8, y: f1(r.y), dy: ".35em", "text-anchor": S.narrow ? "end" : "start" }, g); tt.textContent = tfmt(m.t); }
        if (S.narrow) {
          // mini lifelines: a dot at each end, the message as text beside them
          sv("line", { class: "fls-mini", x1: xa, x2: xb, y1: r.y, y2: r.y, style: `stroke:${c}` }, g);
          sv("circle", { class: "fls-md", cx: xa, cy: r.y, r: 3, style: `fill:${col(m.from)}` }, g); sv("circle", { class: "fls-md", cx: xb, cy: r.y, r: 3, style: `fill:${col(m.to)}` }, g);
          const t = sv("text", { class: "fls-lab fls-nl" + (ret ? " fls-ret" : ""), x: S.gutL, y: f1(r.y), dy: ".35em" }, g);
          const who = `${L(actor(m.from).label)} → ${L(actor(m.to).label)}`;
          const line = `${r.type === "rep" ? "× " + r.units.length + "  " : ""}${who}: ${textOf(m)}`;
          if (r.two) { t.removeAttribute("dy"); r.two.forEach((p, j) => { const ts = sv("tspan", { x: S.gutL, dy: j ? 13 : 4 - r.ex }, t); ts.textContent = p; }); }
          else t.textContent = clip(line, W - S.gutL - 50);
          full(t, `${who}: ${L(m.label)}`);
          return;
        }
        if (m.from === m.to) {
          const d = `M${xa + 4},${y0 - 6}C${xa + 33},${y0 - 6} ${xa + 34},${y0 + 7} ${xa + 6},${y0 + 7}`;
          const r = root.Arrow.finishPath(d,1.7,{dir:[-1,0],gap:0,maxLength:5.7});
          const shaft = sv("path", { class: "fls-msg fls-self", d:r.d, style: `stroke:${c}` }, g);
          root.Arrow.create(g,r.head,{shaft,color:c,className:"fls-ar"});
          const t = sv("text", { class: "fls-lab", x: xa + 40, y: f1(y0), dy: ".35em" }, g); if (asIs(m)) t.setAttribute("translate", "no"); t.textContent = clip(textOf(m), (S.colW || 160) - 46); full(t, L(m.label));
        } else {
          const dir = xb > xa ? 1 : -1, x1 = xa + dir * 5, x2 = xb - dir * 6;
          if (r.type === "rep") { sv("line", { class: "fls-msg fls-rep2", x1, x2, y1: y0 - 3.5, y2: y0 - 3.5, style: `stroke:${c}` }, g); }
          const shaft = sv("line", { class: "fls-msg" + (ret ? " fls-ret" : ""), x1, x2, y1: y0, y2: y0, style: `stroke:${c}` }, g);
          root.Arrow.create(g,root.Arrow.head([x2,y0],[dir,0],root.Arrow.size(ret ? 1.4 : 1.7,Math.abs(x2-x1)/2.5)),{shaft,color:c,className:"fls-ar"});
          const lab = labOf(r);
          const t = sv("text", { class: "fls-lab" + (ret ? " fls-ret" : ""), x: f1((xa + xb) / 2), y: f1(y0 - 10), "text-anchor": "middle" }, g);
          if (asIs(m)) t.setAttribute("translate", "no");
          if (r.two) r.two.forEach((p, j) => { const ts = sv("tspan", { x: f1((xa + xb) / 2), dy: j ? 13 : -13 * (r.two.length - 1) }, t); ts.textContent = p; });
          else { t.textContent = clip(lab, Math.abs(xb - xa) - 14); full(t, r.type === "rep" ? lab : L(m.label)); }
          if (r.type === "rep") { const cx = (xa + xb) / 2 + textW(t.textContent) / 2 + 14; const pc = sv("g", { class: "fls-chip", transform: `translate(${f1(cx)},${f1(y0 - 11)})` }, g); sv("rect", { x: -2, y: -7, width: 30, height: 14, rx: 7 }, pc); const tt = sv("text", { x: 13, y: 0, dy: ".35em", "text-anchor": "middle" }, pc); tt.textContent = tx("open", "展开"); }
        }
        // duration in the right gutter, with a hairline bar on a log scale
        const dur = r.type === "rep" ? r.units.reduce((s, u) => s + (u.ms[0].dur || 0), 0) : m.kind !== "return" ? m.dur : null;
        if (dur != null) { const bw = 4 + 26 * Math.log1p(dur) / Math.log1p(maxDur); sv("rect", { class: "fls-db", x: W - 10 - bw, y: f1(r.y + 6), width: f1(bw), height: 2.5, rx: 1.25, style: `fill:${c}` }, g); const dt = sv("text", { class: "fls-dur", x: W - 10, y: f1(r.y - 1), dy: ".35em", "text-anchor": "end" }, g); dt.textContent = F.fmtDur(dur); }
      });
      placeHead(); legend(); notes(); tools(); paintLock(); if (S.rp !== -1) paintReplay();
    }
    const actor = (id) => S.data.actors.find((a) => a.id === id) || { label: id };
    function clip(s, w) { s = String(s); if (w < 20) return ""; if (textW(s) <= w) return s; let lo = 0, hi = s.length; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (textW(s.slice(0, mid) + "…") <= w) lo = mid; else hi = mid - 1; } return s.slice(0, lo) + "…"; }
    function placeHead() { [...head.children].forEach((c) => { const x = S.x.get(c.__a.id); if (S.narrow) { c.style.transform = ""; return; } c.style.transform = `translate(${f1(x - c.offsetWidth / 2)}px,0)`; }); }

    function legend() {
      const kinds = new Set(S.data.messages.map((m) => m.kind || "call"));
      $(".fl-legend").innerHTML = (S.narrow ? S.data.actors.map((a) => `<span class="fl-li fixed"><i class="fl-sw sl-sw" style="--c:${col(a.id)}"></i>${esc(L(a.label))}</span>`).join("") : "")
        + `<span class="fl-li fixed"><svg class="fl-lsw" viewBox="0 0 22 10"><path d="M2,5H16" style="stroke:var(--accent-fill)"/><path d="M14,2L20,5L14,8Z" style="fill:var(--accent-fill)"/></svg>${tx("call", "调用")}</span>`
        + (kinds.has("return") ? `<span class="fl-li fixed"><svg class="fl-lsw" viewBox="0 0 22 10"><path d="M20,5H6" class="fls-ret" style="stroke:var(--accent-fill)"/><path d="M8,2L2,5L8,8" class="fls-aro" style="stroke:var(--accent-fill);fill:none"/></svg>${tx("returns", "返回")}</span>` : "")
        + (kinds.has("error") ? `<span class="fl-li fixed"><svg class="fl-lsw" viewBox="0 0 22 10"><path d="M20,5H4" style="stroke:var(--v-reject)"/></svg>${tx("error", "出错")}</span>` : "")
        + `<span class="fl-li fixed"><svg class="fl-lsw" viewBox="0 0 22 12"><rect x="8" y="1" width="6" height="10" rx="3" style="fill:color-mix(in oklab, var(--accent-fill) 30%, var(--paper))"/></svg>${tx("busy", "忙碌")}</span>`;
    }
    function notes() {
      const p = [];
      if (S.narrow) p.push(tx("Narrow block: one line per message, with small lifelines on the left.", "区块较窄：每条消息一行，左侧是缩小的生命线。"));
      const reps = S.rows.filter((r) => r.type === "rep"); if (reps.length) p.push(tx(`${reps.reduce((s, r) => s + r.units.length, 0)} repeated calls folded into ${reps.length === 1 ? "1 row" : reps.length + " rows"}; click one to open it.`, `${reps.reduce((s, r) => s + r.units.length, 0)} 次重复调用折叠成 ${reps.length} 行；点击展开。`));
      if (S.foldedPh.size) p.push(tx(S.foldedPh.size === 1 ? "1 phase where nothing failed is folded; click it to open it." : `${S.foldedPh.size} phases where nothing failed are folded; click a phase to open it.`, `${S.foldedPh.size} 个没有失败的阶段已折叠；点击阶段展开。`));
      $(".fl-note").innerHTML = p.map((x) => `<span>${esc(x)}</span>`).join("");
    }
    const textCtl = RS && (o.textSwitch ?? o.replay !== false) ? RS.control({ value: detail, lang: () => tx("en", "zh"), onChange: (v) => { detail = RS.level(v); RS.set("flows.seq.detail", detail); draw(); } }) : null;
    function tools() {
      const t = $(".fl-tools");
      t.innerHTML = `<div class="fl-zoom"><button type="button" class="fl-tb js-zo" aria-label="${tx("Shorter rows", "行更矮")}">−</button><span class="fl-zr">${Math.round(S.scale * 100)}%</span><button type="button" class="fl-tb js-zi" aria-label="${tx("Taller rows", "行更高")}">+</button></div>`
        + (S.openRep.size || S.openPh.size ? `<button type="button" class="fl-tb fl-tbw js-refold">${tx("Fold again", "重新折叠")}</button>` : "");
      t.querySelector(".js-zo").onclick = () => zoom(S.scale / 1.15); t.querySelector(".js-zi").onclick = () => zoom(S.scale * 1.15);
      const rf = t.querySelector(".js-refold"); if (rf) rf.onclick = () => { S.openRep.clear(); S.openPh.clear(); glideDraw(); };
      if (textCtl) { textCtl.relabel(); t.prepend(textCtl); }
      if (o.replay && !$(".fl-bar").children.length) bar();
    }
    function zoom(s) { S.scale = clamp(s, 0.7, 1.6); draw(); }
    // by hand (templates/effects/gesture.js): a pinch or Ctrl / ⌘ + wheel sets the row height, the plain wheel keeps
    // scrolling the page; once clicked or focused, + − change it and 0, Esc or a double-click off a row bring 100 % back
    const GK = root.Gesture;
    if (GK) GK.surface(view, { kind: "pan", key: "flow-seq", pinch: true,
      hint: ["Pinch or Ctrl + scroll for row height · + − keys", "捏合或 Ctrl + 滚动调整行高 · + − 键"],
      wheel: (d) => { if (!d.zoom) return false; zoom(S.scale * Math.exp(-d.dy * 0.002)); },
      keys: (name) => { if (name !== "in" && name !== "out") return false; zoom(name === "in" ? S.scale * 1.15 : S.scale / 1.15); return true; },
      reset: () => zoom(1), away: () => S.scale !== 1, dbl: (e) => !rowOf(e.target) });
    else view.addEventListener("wheel", (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoom(S.scale * Math.exp(-e.deltaY * 0.002)); }, { passive: false });

    // rows glide to their new places after a fold changes (old y → new y, by message id)
    function glideDraw() {
      const before = new Map(); S.rows.forEach((r) => before.set(r.id || "p" + r.phase, r.y));
      draw(); if (reduced()) return;
      S.rows.forEach((r) => { const k = r.id || "p" + r.phase; let y0 = before.get(k); if (y0 == null && r.open) y0 = before.get(r.open); if (y0 == null && r.phase != null) y0 = before.get("p" + r.phase);
        if (y0 == null) return; const dy = y0 - r.y; if (Math.abs(dy) < 1) return;
        r.g.animate([{ transform: `translateY(${dy}px)`, opacity: before.has(k) ? 1 : 0.2 }, { transform: "none", opacity: 1 }], { duration: 480, easing: "cubic-bezier(.22,.8,.24,1)" }); });
    }

    /* ---------- reading: hover, lock, pin ---------- */
    const rowOf = (t) => { const g = t.closest && t.closest(".fls-row"); return g ? S.rows[+g.dataset.r] : null; };
    function pairOf(r) { if (r.type !== "msg") return [r]; const i = S.rows.indexOf(r), m = r.m;
      if (m.kind !== "return") { const n = S.rows.slice(i + 1).find((x) => x.type === "msg" && x.m.kind === "return" && x.m.from === m.to && x.m.to === m.from); return n ? [r, n] : [r]; }
      const p = S.rows.slice(0, i).reverse().find((x) => x.type === "msg" && x.m.kind !== "return" && x.m.from === m.to && x.m.to === m.from); return p ? [p, r] : [r]; }
    function rowCard(r) {
      if (r.type === "phase") { const ms = S.data.messages.filter((m) => m.phase === r.phase); return tipHTML(r.label, [[null, tx("Messages", "消息"), String(ms.length)], [null, tx("Failed", "失败"), String(ms.filter((m) => m.kind === "error").length)]]); }
      if (r.type === "rep") { const ms = r.units.map((u) => u.ms[0]); return tipHTML(`${String(L(ms[0].label)).replace(/[(\s:].*$/, "")} × ${ms.length}`, [[null, tx("From → to", "从 → 到"), `${L(actor(ms[0].from).label)} → ${L(actor(ms[0].to).label)}`], [null, tx("Total time", "总耗时"), F.fmtDur(ms.reduce((s, m) => s + (m.dur || 0), 0))], ...ms.slice(0, 5).map((m) => [null, mmss(m.t), L(m.label)]), ...(ms.length > 5 ? [[null, "…", tx(`${ms.length - 5} more`, `另外 ${ms.length - 5} 个`)]] : [])]) + `<p class="fl-tp">${tx("Click to open the run.", "点击展开这一串。")}</p>`; }
      const m = r.m, rows = [[null, tx("From → to", "从 → 到"), `${L(actor(m.from).label)} → ${L(actor(m.to).label)}`], [null, tx("At", "时间"), mmss(m.t)]];
      if (m.dur != null) rows.push([null, tx("Took", "耗时"), F.fmtDur(m.dur)]);
      return tipHTML(L(m.label), rows, m.kind === "return" ? tx("returns", "返回") : m.kind === "error" ? tx("error", "出错") : null) + (m.text ? `<p class="fl-tp">${esc(L(m.text))}</p>` : "");
    }
    let hov = null;
    view.addEventListener("pointermove", (e) => { if (S.drag) return; const r = rowOf(e.target);
      if (r !== hov) { hov = r; gR.querySelectorAll(".fls-pv").forEach((g) => g.classList.remove("fls-pv")); if (r && !S.lock) pairOf(r).forEach((x) => x.g.classList.add("fls-pv")); el.classList.toggle("fls-previewing", !!r && !S.lock); }
      if (r) card.show(rowCard(r), e); else card.hide(); });
    view.addEventListener("pointerleave", () => { hov = null; card.hide(); el.classList.remove("fls-previewing"); gR.querySelectorAll(".fls-pv").forEach((g) => g.classList.remove("fls-pv")); });
    view.addEventListener("click", (e) => {
      if (S.justDragged) { S.justDragged = false; return; }
      const r = rowOf(e.target);
      if (!r) return clear();
      if (r.type === "phase") { if (S.foldedPh.has(r.phase)) S.openPh.add(r.phase); else { S.openPh.delete(r.phase); } clear(); glideDraw(); return; }
      if (r.type === "rep") { S.openRep.add(r.id); if (r.phase != null) S.openPh.add(r.phase); clear(); glideDraw(); return; }
      lock(pairOf(r).map((x) => x.id), r, e);
    });
    view.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.lock) { clear(); e.stopPropagation(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const ms = S.rows.filter((r) => r.type === "msg"); const i = S.lock ? ms.findIndex((r) => r.id === S.lock.main) : -1; const n = ms[clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, ms.length - 1)]; if (n) { lock(pairOf(n).map((x) => x.id), n); n.g.scrollIntoView({ block: "nearest" }); } } });
    function lock(ids, r, e) { if (S.pin) { const p = S.pin; S.pin = null; p.close(); } S.lock = { ids: new Set(ids), main: r.id }; paintLock();
      S.pin = card.pin(rowCard(r), r.g.querySelector(".fls-lab") || r.g, () => { if (S.pin) { S.pin = null; clear(true); } }); }
    function clear(fromPin) { if (!S.lock) return; S.lock = null; if (S.pin && !fromPin) { const p = S.pin; S.pin = null; p.close(); } paintLock(); }
    function paintLock() { el.classList.toggle("fls-locked", !!S.lock); S.rows.forEach((r) => r.g && r.g.classList.toggle("fls-lit", !!S.lock && S.lock.ids.has(r.id))); }

    /* ---------- drag a participant to reorder; lifelines and messages follow every frame ---------- */
    head.addEventListener("pointerdown", (e) => { const c = e.target.closest(".fls-actor"); if (!c || S.narrow) return; S.drag = { id: c.__a.id, x0: e.clientX, sx: S.x.get(c.__a.id), moved: false }; head.setPointerCapture(e.pointerId); });
    head.addEventListener("pointermove", (e) => { const d = S.drag; if (!d) return; const dx = e.clientX - d.x0; if (!d.moved && Math.abs(dx) < 4) return; d.moved = true; S.dragging = true; S.x.set(d.id, d.sx + dx); head.querySelector(`[data-a="${CSS.escape(d.id)}"]`).classList.add("fl-drag"); if (!d.raf) d.raf = requestAnimationFrame(() => { d.raf = 0; draw(); }); });
    head.addEventListener("pointerup", () => { const d = S.drag; S.drag = null; S.dragging = false; if (!d || !d.moved) return; S.justDragged = true;
      const before = new Map(S.x); S.order.sort((a, b) => S.x.get(a) - S.x.get(b)); draw();
      if (!reduced()) { const after = new Map(S.x), t0 = performance.now(); S.dragging = true; const st = (now) => { const p = clamp((now - t0) / 380, 0, 1), k = F.ease(p); after.forEach((x, id) => S.x.set(id, before.get(id) + (x - before.get(id)) * k)); draw(); if (p < 1) requestAnimationFrame(st); else S.dragging = false; }; requestAnimationFrame(st); } });

    /* ---------- replay ---------- */
    const ico0 = { play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>', first: '<svg viewBox="0 0 24 24"><path d="M6 5v14M18 6l-8.5 6 8.5 6z"/></svg>', last: '<svg viewBox="0 0 24 24"><path d="M18 5v14M6 6l8.5 6L6 18z"/></svg>', speed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 16a7.5 7.5 0 1 1 15 0M12 16l4-5"/></svg>' };
    const HOUSE = { play: "play", pause: "pause", first: "step-back", last: "step", speed: "gauge" };
    const ico = Object.fromEntries(Object.entries(ico0).map(([k, v]) => [k, (window.Icons && Icons.bare && Icons.bare(HOUSE[k])) || v]));
    // S.rp: -1 the full figure, BLANK nothing yet, i ≥ 0 rows 0..i drawn; each row arrives (fade + slight grow), its arrow draws
    const BLANK = -2, nRows = () => S.rows.filter((r) => r.type !== "phase").length, spdTxt = (v) => (v < 1 ? v.toFixed(2).replace(/0$/, "") : v.toFixed(v < 10 ? 1 : 0)) + "×";
    S.speed = clamp(window.RelSeq ? RelSeq.get("flows.seq.speed", 2) : 2, 0.25, 16);
    function bar() { const b = $(".fl-bar");
      b.innerHTML = `<button type="button" class="fl-tb js-first" aria-label="${tx("Blank canvas", "空白画布")}">${ico.first}</button><button type="button" class="fl-tb fl-play js-play">${ico.play}</button><button type="button" class="fl-tb js-last" aria-label="${tx("The full figure", "完整的图")}">${ico.last}</button><input type="range" class="fl-scrub" min="-1" value="0"><span class="fl-rpn"></span><span class="fl-rpl"></span>`
        + `<label class="rs-spd" title="${tx("Replay speed: drag (0.25 to 16 steps per second)", "回放速度：拖动调整（每秒 0.25 到 16 步）")}">${ico.speed}<input type="range" min="0" max="1" step="0.001" value="${(Math.log(S.speed / 0.25) / Math.log(64)).toFixed(3)}"><output>${spdTxt(S.speed)}</output></label>`;
      b.querySelector(".js-play").onclick = toggle; b.querySelector(".js-first").onclick = () => { stop(); step(BLANK); }; b.querySelector(".js-last").onclick = () => { stop(); step(-1); };
      b.querySelector(".fl-scrub").oninput = (e) => { const v = +e.target.value; stop(); step(v < 0 ? BLANK : v >= nRows() - 1 ? -1 : v); };
      b.querySelector(".rs-spd input").oninput = (e) => { S.speed = 0.25 * Math.pow(64, +e.target.value); if (window.RelSeq) RelSeq.set("flows.seq.speed", S.speed); b.querySelector(".rs-spd output").textContent = spdTxt(S.speed); }; updBar(); }
    function updBar() { const b = $(".fl-bar"); if (!b.children.length) return; const n = nRows(), sc = b.querySelector(".fl-scrub"); sc.max = Math.max(0, n - 1); sc.value = S.rp === -1 ? n - 1 : S.rp === BLANK ? -1 : S.rp;
      b.querySelector(".fl-rpn").textContent = S.rp === -1 ? tx(`all ${n} rows`, `全部 ${n} 行`) : `${S.rp === BLANK ? 0 : S.rp + 1} / ${n}`;
      const cur = S.rp >= 0 ? S.rows.filter((r) => r.type !== "phase")[S.rp] : null; b.querySelector(".fl-rpl").textContent = cur ? (cur.type === "rep" ? `${String(L(cur.units[0].ms[0].label)).replace(/[(\s:].*$/, "")} × ${cur.units.length}` : L(cur.m.label)) : "";
      b.querySelector(".js-play").innerHTML = S.playing ? ico.pause : ico.play; }
    function step(i) { S.rp = i; paintReplay(true); updBar(); }
    function paintReplay(follow) {
      const on = S.rp !== -1, move = follow && !reduced() && window.RelSeq; el.classList.toggle("fl-replaying", on); let k = -1, cur = null;
      S.rows.forEach((r) => { if (r.type !== "phase") k++; const fut = on && (r.type === "phase" ? k + 1 > S.rp : k > S.rp), was = r.g.classList.contains("fl-fut"); r.g.classList.toggle("fl-fut", fut);
        if (!fut && was && move) { RelSeq.enter(r.g, { dur: 360 }); r.g.querySelectorAll("path").forEach((p) => RelSeq.draw(p, { dur: 380 })); r.g.querySelectorAll("text, .fls-lab").forEach((t) => RelSeq.label(t, { delay: 240 })); }
        const now = on && r.type !== "phase" && k === S.rp; r.g.classList.toggle("fls-now", now); if (now) cur = r; });
      ph.style.opacity = on && cur ? 1 : 0;
      if (cur) { ph.setAttribute("y1", cur.y + 12); ph.setAttribute("y2", cur.y + 12); ph.setAttribute("x2", view.clientWidth);
        if (follow) { const vr = view.getBoundingClientRect(), gr = cur.g.getBoundingClientRect(); if (gr.bottom > vr.bottom - 30 || gr.top < vr.top + 40) view.scrollTo({ top: view.scrollTop + gr.top - vr.top - view.clientHeight * 0.55, behavior: reduced() ? "auto" : "smooth" }); } }
    }
    function toggle() { if (S.playing) return stop(); if (S.rp === -1 || S.rp >= nRows() - 1) step(BLANK); S.playing = true; updBar();
      const tick = () => { if (!el.isConnected || !S.playing) return stop(); if (S.rp >= nRows() - 1) { stop(); step(-1); return; } step(S.rp === BLANK ? 0 : S.rp + 1); S.timer = setTimeout(tick, 1000 / S.speed); };
      S.timer = setTimeout(tick, 280); }
    function stop() { clearTimeout(S.timer); S.playing = false; updBar(); }

    /* ---------- size ---------- */
    let rz = 0, lw = 0;
    const ro = new ResizeObserver(() => { const w = view.clientWidth; if (!w || w === lw) return; lw = w; cancelAnimationFrame(rz); rz = requestAnimationFrame(draw); });

    const api = {
      el, state: S,
      set(data) { S.data = { actors: (data.actors || []).map((a) => (typeof a === "object" ? a : { id: a, label: a })), messages: (data.messages || []).slice(), phases: data.phases || [] };
        S.order = S.data.actors.map((a) => a.id); S.openRep.clear(); S.openPh.clear(); clear(); S.rp = -1; draw(); },
      add(m) { const list = Array.isArray(m) ? m : [m]; S.data.messages.push(...list); const atEnd = view.scrollTop + view.clientHeight >= view.scrollHeight - 40; draw();
        const last = S.rows[S.rows.length - 1]; if (last && last.g && !reduced()) last.g.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.22,.8,.24,1)" });
        if (atEnd) view.scrollTo({ top: view.scrollHeight, behavior: reduced() ? "auto" : "smooth" }); },
      replay() { stop(); step(-1); toggle(); }, blank() { stop(); step(BLANK); },
      detail(v) { if (v == null) return detail; detail = RS ? RS.level(v) : "rich"; if (textCtl) textCtl.setValue(detail); draw(); }, clear: () => clear(), refold() { S.openRep.clear(); S.openPh.clear(); glideDraw(); },
      destroy() { ro.disconnect(); stop(); if (S.pin) S.pin.close(); card.hide(); el.remove(); },
    };
    el.__flows = api;
    api.set(o.data || { actors: [], messages: [] });
    ro.observe(view);
    return api;
  };

  // shape (notes/dataviews-shapes.md): messages — rows with from, to, label, t (seconds), dur, kind, phase
  F.sequenceFromShape = (env) => { const r = env.roles || {}, rows = env.rows || [];
    const msgs = rows.map((x) => ({ from: String(x[r.source || "from"]), to: String(x[r.target || "to"]), label: x[r.label || "label"], t: x[r.time || "t"], dur: x[r.value || "dur"], kind: x[r.kind || "kind"], phase: x[r.phase || "phase"] }));
    const ids = [...new Set(msgs.flatMap((m) => [m.from, m.to]))]; return { actors: env.actors || ids.map((id) => ({ id, label: id })), messages: msgs, phases: env.phases }; };
  F.sequenceFits = (env) => { const d = env.messages ? env : F.sequenceFromShape(env); const n = d.actors.length;
    return n < 2 ? { ok: false, why: { en: "needs at least two participants", zh: "至少需要两个参与者" } } : n > 9 ? { ok: false, why: { en: "more than ~9 participants: group them (all tools as one) or use swimlanes", zh: "参与者超过约 9 个：合并（比如所有工具算一个）或用泳道图" } } : { ok: true, why: { en: "messages between a few participants, in time order", zh: "少数参与者之间按时间顺序的消息" } }; };
})(window);
