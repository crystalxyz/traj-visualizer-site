/* RelSeq: the options every relationship and sequence view shares (relationship timeline, related-work map, sequence
   rails / spine / metro / stem, lineage, staged journeys, flows over time). README.md beside this file.

     detail   "rich" (the block's full text) · "summary" (its name and one short line) · "title" (the name only);
              a kit sizes its shapes to the chosen text, so nothing is cut
     replay   starts from a blank canvas: blocks arrive (fade + slight grow) in story order, each line draws along its
              path, a label follows its block; with reduced motion each step lands without animation; the end is the
              full figure

     RelSeq.control({ value, onChange, replay, lang }) → element   the quiet "Text: Rich · Summary · Title" switch (+ Replay)
     RelSeq.pick(level, { title, line, body }) → { title, line, body }   what a block shows at a level
     RelSeq.short(text, max) → one short line (the first sentence, cut at a word with …)
     RelSeq.enter(el, { delay, dur }) · RelSeq.draw(path, { delay, dur }) · RelSeq.label(el, { delay })
     RelSeq.transport({ n, onStep(k, animate), labelOf(k), lang }) → { el, play, pause, set(k), relabel, destroy }
              k blocks shown, 0 = blank, n = the full figure; ⏮ ▶/⏸ ⏭, a scrubber, n / N and the speed (0.25–16 per s)
     RelSeq.get(key, fallback) · RelSeq.set(key, value)   the reader's choice, kept per view */
(function (root) {
  "use strict";
  const LEVELS = ["rich", "summary", "title"];
  const EASE = "cubic-bezier(.22,.8,.24,1)";
  const NAMES = { rich: ["Rich", "完整"], summary: ["Summary", "摘要"], title: ["Title", "标题"] };
  const TIPS = { rich: ["Each block shows its full text", "每个块显示完整文字"], summary: ["Each block shows its name and one short line", "每个块显示名称和一句话"], title: ["Each block shows its name only", "每个块只显示名称"] };
  const zh = (lang) => /^zh/i.test((typeof lang === "function" ? lang() : lang) || (root.G && root.G.lang) || "");
  const T = (pair, lang) => pair[zh(lang) ? 1 : 0];
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const reduced = () => (root.Gesture && root.Gesture.reduced ? root.Gesture.reduced() : !!(root.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches));
  const get = (k, d) => { try { const v = localStorage.getItem("relseq." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const set = (k, v) => { try { localStorage.setItem("relseq." + k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const level = (v, d = "rich") => (LEVELS.includes(v) ? v : d);

  function short(text, max = 64) {
    const s = String(text || "").replace(/\s+/g, " ").trim(); if (!s) return "";
    const first = (s.match(/^.+?[.!?。！？](?=\s|$)/) || [s])[0];
    if (first.length <= max) return first;
    const cut = first.slice(0, max); const sp = /[\u3000-\u9fff]/.test(cut) ? cut.length - 1 : cut.lastIndexOf(" ");
    return cut.slice(0, sp > max * 0.5 ? sp : max - 1).replace(/[,;:，；：、\s]+$/, "") + "…";
  }
  const pick = (lv, t) => { const lvl = level(lv); const title = t.title || "";
    if (lvl === "title") return { title, line: "", body: "" };
    if (lvl === "summary") return { title, line: t.line || short(t.body), body: "" };
    return { title, line: t.line || "", body: t.body || "" }; };

  function control(o = {}) {
    let v = level(o.value);
    const el = document.createElement("div"); el.className = "rs-ctl"; el.setAttribute("role", "group");
    const paint = () => {
      el.setAttribute("aria-label", T(["Text in each block", "每个块里的文字"], o.lang));
      el.innerHTML = `<span class="rs-lab">${esc(T(["Text", "文字"], o.lang))}</span><span class="rs-seg">${LEVELS.map((k) => `<button type="button" class="rs-b" data-v="${k}" aria-pressed="${k === v}" title="${esc(T(TIPS[k], o.lang))}">${esc(T(NAMES[k], o.lang))}</button>`).join("")}</span>`
        + (o.replay ? `<button type="button" class="rs-b rs-rp" title="${esc(T(["Replay: draw the figure again from a blank canvas", "回放：从空白画布重新画出整张图"], o.lang))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>${esc(T(["Replay", "回放"], o.lang))}</button>` : "");
    };
    paint();
    el.addEventListener("click", (e) => { const b = e.target.closest(".rs-b"); if (!b) return;
      if (b.classList.contains("rs-rp")) { o.replay(); return; }
      if (b.dataset.v === v) return; v = b.dataset.v; el.querySelectorAll(".rs-seg .rs-b").forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === v)); o.onChange && o.onChange(v); });
    el.relabel = paint; el.value = () => v; el.setValue = (x) => { v = level(x); paint(); };
    return el;
  }

  /* ---------- replay from a blank canvas ---------- */
  // an SVG group only fades: a CSS scale on it would grow from the drawing's origin, not from its own middle
  function enter(el, o = {}) { if (!el || !el.animate || reduced()) return null; const svg = root.SVGElement && el instanceof SVGElement;
    return el.animate(svg ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "scale(.9)" }, { opacity: 1, transform: "none" }], { duration: o.dur || 420, delay: o.delay || 0, easing: EASE, fill: "backwards" }); }
  function draw(path, o = {}) { if (!path || !path.animate || reduced() || !path.getTotalLength) return null;
    let len = 0; try { len = path.getTotalLength(); } catch (e) { return null; } if (!len) return null;
    return path.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: o.dur || 520, delay: o.delay || 0, easing: EASE, fill: "backwards" }); }
  function label(el, o = {}) { if (!el || !el.animate || reduced()) return null;
    return el.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: o.dur || 260, delay: o.delay == null ? 220 : o.delay, easing: EASE, fill: "backwards" }); }

  const ICON = { first: '<path d="M7 6v12M18 6.5 10 12l8 5.5z"/>', last: '<path d="M17 6v12M6 6.5 14 12l-8 5.5z"/>', play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M8 6v12M16 6v12"/>', speed: '<path d="M4.5 16a7.5 7.5 0 1 1 15 0M12 16l4-5"/>' };
  const HOUSE = { first: "step-back", last: "step", play: "play", pause: "pause", speed: "gauge" };
  const ic = (k) => (root.Icons && root.Icons.bare && root.Icons.bare(HOUSE[k])) || `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  const SPD = [0.25, 16], toS = (x) => SPD[0] * Math.pow(SPD[1] / SPD[0], x), toX = (s) => Math.log(s / SPD[0]) / Math.log(SPD[1] / SPD[0]);

  function transport(o) {
    const el = document.createElement("div"); el.className = "rs-tp";
    let n = Math.max(0, o.n | 0), k = n, playing = false, timer = 0, speed = Math.min(16, Math.max(0.25, get((o.key || "tp") + ".speed", 1.25)));
    el.innerHTML = `<button type="button" class="rs-tb" data-a="first">${ic("first")}</button><button type="button" class="rs-tb rs-play" data-a="play">${ic("play")}</button><button type="button" class="rs-tb" data-a="last">${ic("last")}</button>`
      + `<input type="range" class="rs-scrub" min="0" step="1"><span class="rs-pos"></span><span class="rs-cur"></span><label class="rs-spd">${ic("speed")}<input type="range" min="0" max="1" step="0.001"><output></output></label>`;
    const sc = el.querySelector(".rs-scrub"), sp = el.querySelector(".rs-spd input");
    const sync = () => { sc.max = n; sc.value = k; el.querySelector(".rs-pos").textContent = k >= n ? T([`all ${n}`, `全部 ${n} 个`], o.lang) : `${k} / ${n}`;
      el.querySelector(".rs-cur").textContent = k > 0 && k < n && o.labelOf ? o.labelOf(k - 1) || "" : "";
      const pb = el.querySelector(".rs-play"); pb.innerHTML = ic(playing ? "pause" : "play"); pb.setAttribute("aria-label", T(playing ? ["Pause", "暂停"] : ["Replay from a blank canvas", "从空白开始回放"], o.lang));
      el.querySelector('[data-a="first"]').setAttribute("aria-label", T(["Blank canvas", "空白画布"], o.lang)); el.querySelector('[data-a="last"]').setAttribute("aria-label", T(["The full figure", "完整的图"], o.lang));
      sc.setAttribute("aria-label", T(["Move through the replay", "在回放中前后移动"], o.lang));
      sp.value = toX(speed); el.querySelector(".rs-spd output").textContent = (speed < 1 ? speed.toFixed(2).replace(/0$/, "") : speed.toFixed(speed < 10 ? 1 : 0)) + "×";
      el.querySelector(".rs-spd").title = T(["Replay speed: drag (0.25 to 16 steps per second)", "回放速度：拖动调整（每秒 0.25 到 16 步）"], o.lang); };
    const go = (to, anim) => { k = Math.max(0, Math.min(n, to)); o.onStep(k, anim && !reduced()); sync(); };
    const tick = () => { if (!el.isConnected && timer) return pause(); if (k >= n) return pause(); go(k + 1, true); if (k >= n) pause(); else timer = setTimeout(tick, 1000 / speed); };
    function play() { if (playing) return; if (k >= n) go(0, false); playing = true; sync(); timer = setTimeout(tick, reduced() ? 1000 / speed : 260); }
    function pause() { clearTimeout(timer); timer = 0; playing = false; sync(); }
    el.addEventListener("click", (e) => { const b = e.target.closest(".rs-tb"); if (!b) return; const a = b.dataset.a;
      if (a === "play") return playing ? pause() : play(); pause(); go(a === "first" ? 0 : n, false); });
    sc.oninput = () => { const to = +sc.value; pause(); go(to, false); };
    sp.oninput = () => { speed = toS(+sp.value); set((o.key || "tp") + ".speed", speed); sync(); };
    sync();
    return { el, play, pause, get k() { return k; }, get playing() { return playing; }, set(to, anim) { pause(); go(to, anim); }, setN(m) { const end = k >= n; n = Math.max(0, m | 0); k = end ? n : Math.min(k, n); sync(); }, relabel: sync, destroy() { pause(); el.remove(); } };
  }

  root.RelSeq = { LEVELS, short, pick, level, control, enter, draw, label, transport, reduced, get, set, NAMES };
})(typeof window !== "undefined" ? window : this);
