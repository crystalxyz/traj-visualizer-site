/* Change kit: every data change animates, nothing swaps in one frame. No dependencies; styles in change.css.

     Change.flip(container, mutate, { items, key, dur, ease })  reorder / filter / resize / size switch: every item glides
                                                         (items: a selector or a function returning the elements)
                                                         from where it was (FLIP), new ones fade in, removed ones
                                                         fade out where they stood, the container's height glides;
                                                         a change of formation passes { dur: Change.MORPH, ease: Change.MORPH_EASE }
     Change.swap(el, htmlOrFn, { dur })                  content swap (file, tab, case, view): the old content fades
                                                         out over the new one while the height glides
     Change.count(el, to, { dec, suffix, dur })          a number counts to its new value
     Change.reveal(lines, { stagger, kind })             diff lines arrive one after another (added ones washed)
     Change.auto(root, { scope })                        a click, key or select inside root that replaces content
                                                         gets the swap treatment without code (opt out: data-change="off")
     Change.scroll(box, { top, left }, { done })        a jump inside a scroll box glides on the house ease (260–520 ms)
     Change.fold(details, open)                          a <details> opens / closes with its height gliding (auto wires
                                                         every summary click inside its root)
     Change.reduced()                                    true under prefers-reduced-motion, body.calm, html.swap

   ~180–320 ms on the house glide; reduced motion = instant; a new change on the same element cancels the running one
   and starts from where it is; only transform, opacity and (for the glide) the changed block's height move. */
(function () {
  "use strict";
  const GLIDE = "cubic-bezier(.22,.8,.24,1)";
  const DUR = 260;                                          // one reorder speed for every view (tokens.css --dur-change)
  const MORPH = 520, MORPH_EASE = "cubic-bezier(.65,0,.35,1)"; // formation changes (--dur-morph)
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("calm") ||
    document.documentElement.classList.contains("swap");
  const running = new WeakMap(); // element -> [Animation]
  const own = new WeakSet();     // animations auto started (auto leaves elements that anything else animates alone)
  const stop = (el) => { const a = running.get(el); if (a) { a.forEach((x) => x.cancel()); running.delete(el); } };
  const keep = (el, a) => { if (!a) return a; const l = running.get(el) || []; l.push(a); running.set(el, l);
    a.addEventListener("finish", () => { const m = running.get(el); if (m) { const i = m.indexOf(a); if (i >= 0) m.splice(i, 1); if (!m.length) running.delete(el); } }); return a; };
  const anim = (el, kf, o) => keep(el, el.animate(kf, Object.assign({ duration: DUR, easing: GLIDE }, o)));

  // While a block's height glides, its children keep the height they have after the change (the block clips them), so the
  // new content is laid out once, at its size, not again on every frame: a chart filling the block would rescale each
  // frame and draw again, mid-entrance, when the glide ends. Returns the undo.
  function holdKids(el) {
    const kids = [...el.children].filter((c) => c instanceof HTMLElement && !c.classList.contains("chg-ghost"));
    if (!kids.length || kids.length > 40) return () => {};
    const ecs = getComputedStyle(el), col = /flex/.test(ecs.display) && ecs.flexDirection.startsWith("column");
    const held = kids.map((c) => [c, getComputedStyle(c)]).filter(([, cs]) => !/absolute|fixed/.test(cs.position) && !/^(contents|inline|none)$/.test(cs.display))
      .map(([c, cs]) => ({ c, h: cs.height, was: c.style.height, flex: c.style.flex }));
    held.forEach((k) => { k.c.style.height = k.h; if (col) k.c.style.flex = "none"; });
    return () => held.forEach((k) => { if (k.c.style.height !== k.h) return; k.c.style.height = k.was; if (col) k.c.style.flex = k.flex; });
  }

  // the height an element shows right now (mid-glide included), then its natural height after a change
  function glideHeight(el, from, dur, ease = GLIDE) {
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - from) < 3) return null;
    el.classList.add("chg-glide");
    const free = holdKids(el);
    const a = anim(el, [{ height: from + "px" }, { height: to + "px" }], { duration: dur, easing: ease });
    const done = () => { el.classList.remove("chg-glide"); free(); };
    a.addEventListener("finish", done); a.addEventListener("cancel", done);
    return a;
  }

  function flip(container, mutate, o = {}) {
    const dur = o.dur || DUR, ease = o.ease || GLIDE;
    const items = () => (typeof o.items === "function" ? o.items() : o.items ? [...container.querySelectorAll(o.items)] : [...container.children]).filter((e) => !e.classList.contains("chg-ghost"));
    const keyOf = o.key || ((e) => e);
    if (reduced()) { mutate(); return; }
    container.querySelectorAll(":scope > .chg-ghost").forEach((g) => g.remove());
    const h0 = container.getBoundingClientRect().height;
    const before = new Map();
    for (const e of items()) { stop(e); before.set(keyOf(e), { el: e, r: e.getBoundingClientRect() }); }
    stop(container);
    mutate();
    const cr = container.getBoundingClientRect();
    const seen = new Set();
    for (const e of items()) {
      const k = keyOf(e), b = before.get(k), r = e.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      seen.add(k);
      // new, or shown again after being hidden (it had no box to glide from): it fades in
      if (!b || (!b.r.width && !b.r.height)) { anim(e, [{ opacity: 0, transform: "scale(.94)" }, { opacity: 1, transform: "none" }], { duration: dur, delay: dur * 0.25, fill: "backwards" }); continue; }
      const dx = b.r.left - r.left, dy = b.r.top - r.top, sx = r.width ? b.r.width / r.width : 1, sy = r.height ? b.r.height / r.height : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
      const scale = o.scale === false || (Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) ? "" : ` scale(${sx}, ${sy})`;
      anim(e, [{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px)${scale}` }, { transformOrigin: "0 0", transform: "none" }], { duration: dur, easing: ease });
    }
    // removed items: a still copy fades out where it stood
    if (getComputedStyle(container).position === "static") container.style.position = "relative";
    for (const [k, b] of before) {
      if (seen.has(k) || (b.el.isConnected && container.contains(b.el) && b.el.getClientRects().length)) continue;
      const g = b.el.cloneNode(true);
      g.classList.add("chg-ghost"); g.removeAttribute("id"); g.setAttribute("aria-hidden", "true");
      Object.assign(g.style, { position: "absolute", left: b.r.left - cr.left + container.scrollLeft + "px", top: b.r.top - cr.top + container.scrollTop + "px", width: b.r.width + "px", height: b.r.height + "px", margin: 0, pointerEvents: "none" });
      container.append(g);
      const a = g.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.94)" }], { duration: dur * 0.8, easing: GLIDE });
      a.onfinish = a.oncancel = () => g.remove();
    }
    glideHeight(container, h0, dur, ease);
  }

  function swap(el, content, o = {}) {
    const dur = o.dur || DUR;
    const put = () => (typeof content === "function" ? content(el) : (el.innerHTML = content));
    if (reduced() || !el.getClientRects().length) { put(); return; }
    const h0 = el.getBoundingClientRect().height;
    stop(el);
    el.querySelectorAll(":scope > .chg-ghost").forEach((g) => g.remove());
    // the old content, as it looks now, laid over the new one while it fades out
    const ghost = document.createElement("div");
    ghost.className = "chg-ghost chg-xfade";
    ghost.setAttribute("aria-hidden", "true");
    const cs = getComputedStyle(el);
    for (const n of [...el.childNodes]) ghost.append(n.cloneNode(true));
    Object.assign(ghost.style, { display: cs.display === "grid" || cs.display === "flex" ? cs.display : "block", gridTemplateColumns: cs.gridTemplateColumns, gap: cs.gap, flexDirection: cs.flexDirection,
      padding: cs.padding, height: h0 + "px" });
    put();
    if (cs.position === "static") el.style.position = "relative";
    el.append(ghost);
    const kids = [...el.children].filter((c) => c !== ghost && !c.classList.contains("cl-layer"));
    kids.forEach((c) => anim(c, [{ opacity: 0 }, { opacity: 1 }], { duration: dur, delay: dur * 0.15, fill: "backwards" }));
    const g = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur * 0.75, easing: "ease-out" });
    g.onfinish = g.oncancel = () => ghost.remove();
    keep(el, g);
    ghost.style.position = "absolute";
    glideHeight(el, h0, dur);
  }

  function count(el, to, o = {}) {
    const dec = o.dec || 0, suffix = o.suffix || "", dur = o.dur || 420;
    const fmt = (v) => (o.fmt ? o.fmt(v) : Number(v).toFixed(dec).replace(/\B(?=(\d{3})+(?!\d))/g, dec ? "" : ",") + suffix);
    const from = parseFloat(el.dataset.chgV ?? String(el.textContent).replace(/[^0-9.-]/g, "")) || 0;
    el.dataset.chgV = to;
    cancelAnimationFrame(el._chgRaf || 0);
    if (reduced() || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e); if (k < 1) el._chgRaf = requestAnimationFrame(step); };
    el._chgRaf = requestAnimationFrame(step);
  }

  function reveal(lines, o = {}) {
    const list = [...lines].filter((l) => !l.closest(".chg-ghost"));
    if (reduced() || !list.length) return;
    const stagger = Math.min(o.stagger || 28, 320 / Math.max(1, list.length));
    list.forEach((l, i) => {
      stop(l);
      const added = o.kind ? o.kind(l) === "add" : /\b(add|ins|plus|new)\b/.test(l.className);
      anim(l, [{ opacity: 0, transform: "translateX(-6px)" }, { opacity: 1, transform: "none" }], { duration: 220, delay: i * stagger, fill: "backwards" });
      if (added) anim(l, [{ boxShadow: "inset 3px 0 0 var(--ok, #4caf7d)" }, { boxShadow: "inset 0 0 0 transparent" }], { duration: 900, delay: i * stagger + 120, fill: "backwards" });
    });
  }

  /* auto: watch a click / key / select inside root; content a handler replaces fades in and the block glides.
     Arm window matches the motion walk (~900 ms): handlers often redraw after rAF / short timers, and a click
     in one panel may redraw a neighbour. Attribute redraws on SVG (chart paths) are covered too. Opt out:
     data-change="off". Elements the handler animates itself are left alone. */
  const TRIG = "button, [role=tab], [role=radio], [role=option], [aria-pressed], [aria-selected], [data-case], [data-file], [data-k], [data-v], [data-p], th, li, summary, label, a[href^='#']";
  // the last line is motion that runs every frame (a turning figure, its labels, the hover crosshair): never a redraw
  const SKIP = ".chg-ghost, .k-tip, .ch-tip, .ch-card, .nb-tip, .dt-pop, .k-pop, .pop, .k-toast, .k-toasts, .tour-card, .menu, .k-menu, [data-change=off], .seg, .tabs, [role=tablist], [role=radiogroup], .rz, .cl-layer, " +
    ".rot-fig, .rot-lab, .ch-cross, [data-live]";
  const ATTRS = ["style", "d", "transform", "x", "y", "width", "height", "cx", "cy", "r", "opacity", "points", "x1", "x2", "y1", "y2"];
  const ARM_MAX = 1000;   // longest a click may keep watching (ms)
  const ARM_QUIET = 420;  // disconnect after this quiet stretch after the last mutation
  const armed = new Map(); // root -> { heights, mo, timer, until }
  function snapshot(root) {
    const m = new WeakMap(); let n = 0;
    const walk = (el, d) => { for (const c of el.children) { if (n++ > 900) return; m.set(c, c.getBoundingClientRect().height); if (d < 7) walk(c, d + 1); } };
    m.set(root, root.getBoundingClientRect().height); walk(root, 0);
    return m;
  }
  // animated by its owner: the block, its ancestors or content the change added (a control's own glide nearby doesn't count)
  function busy(el, root, st) {
    const mine = (a) => a.playState === "running" && !own.has(a) && a.effect && a.effect.getComputedTiming().endTime !== Infinity;
    if (el.getAnimations({ subtree: true }).some((a) => mine(a) && (a.effect.target === el || !st.heights.has(a.effect.target)))) return true;
    for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) if (p.getAnimations().some(mine)) return true;
    return false;
  }
  function settle(root, recs, st) {
    const roots = new Set();
    for (const r of recs) {
      if (r.type === "attributes") {
        let t = r.target;
        if (!t || t.nodeType !== 1 || !t.isConnected) continue;
        if (t.closest(SKIP)) continue;
        // chart / SVG redraws change path attributes; lift to the svg so one fade covers the plot, once per arm (a
        // tween that writes attributes every frame must not restart the fade each frame)
        if (t.closest("svg")) { t = t.closest("svg"); if (st.svgs.has(t)) continue; st.svgs.add(t); }
        else if (t.tagName && /^(PATH|CIRCLE|RECT|LINE|POLYLINE|POLYGON|G|TEXT)$/i.test(t.tagName)) continue;
        roots.add(t);
        continue;
      }
      let t = r.type === "characterData" ? r.target.parentElement : r.target;
      if (!t || t.nodeType !== 1 || !t.isConnected) continue;
      if (r.type === "childList" && ![...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim()))) continue;
      if (t.closest(SKIP) || [...r.addedNodes].some((n) => n.nodeType === 1 && n.matches && n.matches(".chg-ghost"))) continue;
      roots.add(t);
    }
    const list = [...roots].filter((t) => ![...roots].some((o) => o !== t && o.contains(t)));
    for (const t of list.slice(0, 6)) {
      const r = t.getBoundingClientRect();
      if (r.width * r.height < 2400 || busy(t, root, st)) continue;
      if (t.closest("svg") && t.tagName.toLowerCase() !== "svg") continue;
      const was = running.get(t) ? r.height : st.heights.get(t);
      stop(t);
      const kids = [...t.children].filter((c) => !c.classList.contains("chg-ghost") && !c.classList.contains("cl-layer"));   // a cell view's hover layer is not content
      const fresh = kids.filter((c) => !st.heights.has(c));
      const targets = fresh.length && fresh.length <= 40 ? fresh : [t];
      targets.forEach((c) => own.add(anim(c, [{ opacity: 0.12, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }], { duration: DUR, fill: "backwards" })));
      if (was != null) { const a = glideHeight(t, was, DUR); if (a) own.add(a); }
    }
  }
  function disarm(root) {
    const st = armed.get(root); if (!st) return;
    clearTimeout(st.timer); st.mo.disconnect(); armed.delete(root);
  }
  function bump(root) {
    const st = armed.get(root); if (!st) return;
    clearTimeout(st.timer);
    const left = st.until - performance.now();
    if (left <= 0) { disarm(root); return; }
    st.timer = setTimeout(() => disarm(root), Math.min(ARM_QUIET, left));
  }
  function arm(root) {
    if (reduced() || !root) return;
    let st = armed.get(root);
    if (st) {
      // still watching: refresh heights for nodes that settled since last arm, extend the window
      st.heights = snapshot(root); st.svgs = new WeakSet();
      st.until = Math.max(st.until, performance.now() + ARM_MAX);
      bump(root);
      return;
    }
    st = { heights: snapshot(root), until: performance.now() + ARM_MAX, svgs: new WeakSet() };
    st.mo = new MutationObserver((recs) => {
      if (reduced()) return;
      settle(root, recs, st);
      bump(root);
    });
    st.mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    armed.set(root, st);
    st.timer = setTimeout(() => disarm(root), ARM_MAX);
  }
  /* fold(details, open): a <details> opens and closes with its height gliding (the blocks under it move with it instead of
     jumping) and the opened content fading in; a close plays out before the element closes. Change.auto does this for
     every summary click inside its root (opt out: data-change="off" on the details, or a handler that prevents it). */
  const folding = new WeakMap(); // details -> { a: Animation, open: the state it is heading to }
  function fold(d, open) {
    if (!d) return;
    const run = folding.get(d); if (open == null) open = run ? !run.open : !d.open;
    if (!run && open === d.open) return;
    const h0 = d.getBoundingClientRect().height;
    if (run) { run.a.cancel(); folding.delete(d); }
    if (reduced() || !d.getClientRects().length) { d.open = open; return; }
    // the closed height from the summary and the box's own edges: no measuring toggle for scroll anchoring to answer
    const s = d.querySelector(":scope > summary"), cs = getComputedStyle(d), ss = s ? getComputedStyle(s) : null;
    const hShut = (s ? s.getBoundingClientRect().height + parseFloat(ss.marginTop) + parseFloat(ss.marginBottom) : 0) +
      ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce((a, k) => a + (parseFloat(cs[k]) || 0), 0);
    d.open = true; const hOpen = d.getBoundingClientRect().height;
    const to = open ? hOpen : hShut;
    if (Math.abs(to - h0) < 2) { d.open = open; return; }
    const a = d.animate([{ height: h0 + "px", overflow: "clip" }, { height: to + "px", overflow: "clip" }], { duration: DUR, easing: GLIDE });
    folding.set(d, { a, open });
    if (open && !run) [...d.children].filter((c) => c.tagName !== "SUMMARY").forEach((c) => c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR, delay: DUR * 0.2, easing: GLIDE, fill: "backwards" }));
    a.onfinish = () => { folding.delete(d); d.open = open; };
  }
  const onSummary = (e) => {
    if (e.defaultPrevented || e.button) return;
    const s = e.target.closest && e.target.closest("summary"), d = s && s.parentElement;
    if (!d || d.tagName !== "DETAILS" || d.firstElementChild !== s || d.closest("[data-change=off]")) return;
    const ctl = e.target.closest("a, button, input, select, textarea, label"); if (ctl && s.contains(ctl)) return;
    e.preventDefault(); fold(d);
  };
  const roots = [];
  // o.scope: each block a change may redraw (default the whole root). A trigger arms its own block and every
  // other scoped block on the same page, so a case click that redraws a neighbour still fades in.
  function auto(root, o = {}) {
    if (roots.includes(root)) return;
    roots.push(root);
    const boxOf = (t) => (o.scope ? t.closest(o.scope) : root);
    const pageBoxes = (box) => {
      if (!o.scope || !box) return box ? [box] : [];
      const page = box.closest(".page") || root;
      const all = [...page.querySelectorAll(o.scope)].filter((el) => el === box || page.contains(el));
      return all.length ? all : [box];
    };
    const go = (e) => {
      const t = e.target.closest && e.target.closest(TRIG);
      if (!t || !root.contains(t) || e.target.closest(".chg-ghost, [data-change=off]")) return;
      const box = boxOf(t);
      pageBoxes(box).forEach(arm);
    };
    root.addEventListener("click", go, true);
    root.addEventListener("click", onSummary);
    root.addEventListener("keydown", (e) => { if (/^(Arrow|Enter$| $|Home$|End$)/.test(e.key)) go(e); }, true);
    root.addEventListener("change", (e) => {
      if (!(e.target.matches && e.target.matches("select, input[type=checkbox], input[type=radio]"))) return;
      const box = boxOf(e.target);
      pageBoxes(box).forEach(arm);
    }, true);
  }

  /* scroll(box, { top, left }, { dur, done }): a jump inside a scroll box (to a file, a line, a section, a mark) glides
     on the house ease instead of snapping or taking the browser's own curve: ~260 ms for a short hop up to 520 ms
     across many screens, so the reader sees which way the text went. The reader's wheel, a press or a key takes over at
     once; a new jump starts from where the running one is. Reduced motion: it lands at once. Returns a stop function. */
  const bez = (x1, y1, x2, y2) => { const A = (a, b) => 1 - 3 * b + 3 * a, B = (a, b) => 3 * b - 6 * a, C = (a) => 3 * a;
    const at = (t, a, b) => ((A(a, b) * t + B(a, b)) * t + C(a)) * t, slope = (t, a, b) => 3 * A(a, b) * t * t + 2 * B(a, b) * t + C(a);
    return (x) => { let t = x; for (let i = 0; i < 6; i++) { const s = slope(t, x1, x2); if (Math.abs(s) < 1e-6) break; t -= (at(t, x1, x2) - x) / s; } return at(Math.max(0, Math.min(1, t)), y1, y2); }; };
  const houseEase = bez(0.22, 0.8, 0.24, 1);
  const scrolling = new WeakMap();
  function scroll(box, to, o = {}) {
    if (!box) return () => {};
    const win = box === document.scrollingElement || box === document.documentElement || box === window;
    const el = win ? document.scrollingElement : box;
    const maxT = el.scrollHeight - el.clientHeight, maxL = el.scrollWidth - el.clientWidth;
    const T = to.top == null ? el.scrollTop : Math.max(0, Math.min(maxT, Math.round(to.top))), L = to.left == null ? el.scrollLeft : Math.max(0, Math.min(maxL, Math.round(to.left)));
    const prev = scrolling.get(el); if (prev) prev();
    const t0 = el.scrollTop, l0 = el.scrollLeft, d = Math.max(Math.abs(T - t0), Math.abs(L - l0));
    const put = (t, l) => { if (win) window.scrollTo(l, t); else { el.scrollTop = t; el.scrollLeft = l; } };
    if (reduced() || d < 2) { put(T, L); if (o.done) o.done(); return () => {}; }
    const view = Math.max(200, el.clientHeight || innerHeight);
    const dur = o.dur || Math.round(Math.min(MORPH, DUR + 90 * Math.log2(1 + d / view)));
    const start = performance.now(); let raf = 0, over = false;
    const off = () => { over = true; cancelAnimationFrame(raf); scrolling.delete(el); ["wheel", "touchstart", "pointerdown", "keydown"].forEach((k) => (win ? window : el).removeEventListener(k, off, true)); };
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((k) => (win ? window : el).addEventListener(k, off, { capture: true, passive: true }));
    const step = (now) => { if (over) return; const k = Math.min(1, (now - start) / dur), e = houseEase(k);
      put(t0 + (T - t0) * e, l0 + (L - l0) * e); if (k < 1) raf = requestAnimationFrame(step); else { off(); if (o.done) o.done(); } };
    raf = requestAnimationFrame(step); scrolling.set(el, off);
    return off;
  }

  // A grid whose items rewrap when its block is resized (a column more or less) glides each item from where it was
  // instead of jumping; moves under `min` px (the steady follow of a drag) are left alone. Positions are read as
  // offsets in the grid, so a glide already running is joined from where it shows.
  const reflowing = new WeakSet();
  function reflow(container, o = {}) {
    if (!container || reflowing.has(container)) return; reflowing.add(container);
    const min = o.min || 24, dur = o.dur || DUR;
    const items = () => (o.items ? [...container.querySelectorAll(o.items)] : [...container.children]);
    if (getComputedStyle(container).position === "static") container.style.position = "relative";
    const read = () => { const m = new Map(); for (const e of items()) if (e.offsetParent) m.set(e, [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]); return m; };
    let last = read();
    const ro = new ResizeObserver(() => {
      if (!container.isConnected) { ro.disconnect(); reflowing.delete(container); return; }
      const now = read();
      if (!reduced()) for (const [e, [x, y, w, h]] of now) {
        const p = last.get(e); if (!p) continue;
        const dx = p[0] - x, dy = p[1] - y; if (Math.abs(dx) < min && Math.abs(dy) < min) continue;
        // a rewrap usually resizes the items too (four columns become three): the size glides with the place
        const cur = running.get(e) ? new DOMMatrixReadOnly(getComputedStyle(e).transform) : null;
        const ox = dx + (cur ? cur.m41 : 0), oy = dy + (cur ? cur.m42 : 0), sx = w ? (p[2] / w) * (cur ? cur.a : 1) : 1, sy = h ? (p[3] / h) * (cur ? cur.d : 1) : 1;
        const sc = Math.abs(sx - 1) > 0.02 || Math.abs(sy - 1) > 0.02 ? ` scale(${sx.toFixed(3)}, ${sy.toFixed(3)})` : "";
        stop(e); anim(e, [{ transformOrigin: "0 0", transform: `translate(${ox}px, ${oy}px)${sc}` }, { transformOrigin: "0 0", transform: "none" }], { duration: dur });
      }
      last = now;
    });
    ro.observe(container);
  }

  window.Change = { flip, swap, count, reveal, auto, reflow, scroll, fold, reduced, GLIDE, DUR, MORPH, MORPH_EASE };
})();
