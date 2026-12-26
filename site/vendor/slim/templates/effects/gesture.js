/* Gesture: one set of conventions for every figure the reader moves by hand (a ring that turns, a galaxy, a time
   axis that pans and zooms). The page always comes first: until a figure is engaged (clicked, tapped or focused) the
   wheel and a touch drag scroll the page; once engaged, a quiet chip says what the wheel does, the wheel spins or
   zooms the figure, a touch drag moves it, and a press outside (or Tab away) lets it go. Needs gesture.css.

     const g = Gesture.surface(el, { kind, key, hint, hintHost, focus, wheel, pinch, keys, reset, away, onEngage })
       kind      "spin" (hint "Scroll to spin · drag to turn") or "pan" ("Scroll to zoom · drag to pan"); hint: other
                 text ([en, zh]), false, or a function returning either (asked at each engage)
       wheel(d, e)   engaged wheel: d = { dx, dy (pixels), zoom (a trackpad pinch or Ctrl / ⌘), x, y }; return false
                     to leave the event to the page. pinch: true lets a pinch through before engaging
       keys(name, e) engaged keys, after the figure's own (a key another listener took is skipped): "next" (→ ↓ .)
                     "prev" (← ↑ ,) "in" (+) "out" (−) "reset" (0) "play" (Space) "esc"; return true when handled
       reset(why)    double-click (not on a button or a mark that takes its own double-click), 0, and Esc when away()
                     says the figure has moved; Esc on a figure at home lets it go
       active()      false while the figure has nothing to move (it then never engages: the page keeps every gesture)
     g.engaged · g.pressEngaged (the press that is under way began on an engaged figure) · g.engage() · g.release()
     g.used()  the reader has used the wheel or a drag here: the hint stays away for the rest of the visit
     g.movable()  active() as asked now (true without it)
     g.destroy()
     el carries data-gesture="<kind>" and el.__gesture = g: check_truncation treats a movable pan surface like a scroll
     box (a label it clips can be panned into view); a pan view made by hand can carry data-gesture="pan" itself

     Gesture.drag(el, { start(e) → state | null, move(state, dx, dy, e), end(state, vx, vy, e), threshold })
       a press that moves 4 px becomes a drag: pointer capture, no text selection, the click that ends it is
       swallowed; vx / vy are the release speed in px/s over the last 100 ms (0 under reduced motion)
     Gesture.coast(vx, vy, step(dx, dy) → false to stop, { tau, done })   inertia: the flick slows exponentially
     Gesture.scrollCoast(el, vx, vy)    the same for a scroll container (whole pixels, stops at its edges)
     Gesture.spring(x, v, to, dt, k, z)   one step of the soft settle (a small overshoot, ~0.5 s); returns [x, v, done]
     Gesture.nearest(targets, value, period)   the target nearest value (period 360 for angles: unwrapped near value)
     Gesture.ripple(clientX, clientY)   one soft ring where a step happened
     Gesture.wheel(e) → { dx, dy }      wheel deltas in pixels (line and page modes normalised)
     Gesture.ZOOM                       { min: 0.25, max: 3 }: one zoom range for every figure that zooms (25 % to 300 %)
     Gesture.zoomTo(k, factor, range)   k × factor kept inside the range (default ZOOM)
     Gesture.zoomEnd(k, dy, range)      true when the engaged wheel at zoom k goes back to the page: out at the min, in at the max
     Gesture.reduced()                  prefers-reduced-motion or the page's calm switch: results, no flourish */
(function (root) {
  "use strict";
  const RMQ = matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = () => RMQ.matches || document.body.classList.contains("calm");
  const zh = () => /^zh/i.test(document.documentElement.lang || "");
  const txt = (v) => (Array.isArray(v) ? (zh() ? v[1] || v[0] : v[0]) : String(v || ""));
  const HINT = { spin: ["Scroll to spin · drag to turn", "滚动旋转 · 拖动转动"], pan: ["Scroll to zoom · drag to pan", "滚动缩放 · 拖动平移"] };
  const KEYS = { ArrowRight: "next", ArrowDown: "next", ".": "next", ">": "next", ArrowLeft: "prev", ArrowUp: "prev", ",": "prev", "<": "prev",
    "+": "in", "=": "in", "-": "out", "_": "out", "0": "reset", " ": "play", Escape: "esc" };
  const typing = (n) => n && n.closest && !!n.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']");
  const ZOOM = Object.freeze({ min: 0.25, max: 3 });
  const zoomTo = (k, f, r = ZOOM) => Math.max(r.min, Math.min(r.max, k * f));
  const zoomEnd = (k, dy, r = ZOOM) => (dy > 0 && k <= r.min * 1.002) || (dy < 0 && k >= r.max * 0.998);
  const wheel = (e) => { const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1; return { dx: e.deltaX * k, dy: e.deltaY * k }; };
  const store = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k) { try { sessionStorage.setItem(k, "1"); } catch (e) { /* private mode */ } } };

  // pages that load the kit say so: templates whose own CSS takes every touch (a tree's stage) give it back to the page
  document.documentElement.classList.add("ges-kit");
  const LIVE = new Set();
  let wired = false;
  const wire = () => { if (wired) return; wired = true;
    // a press anywhere outside an engaged figure lets it go
    document.addEventListener("pointerdown", (e) => LIVE.forEach((g) => { if (g.engaged && !g._has(e.target)) g.release(); }), true);
    // bubbling to the document: the figure's own keys (a chart's marks, a tree's cursor) have had their turn
    document.addEventListener("keydown", (e) => LIVE.forEach((g) => g._key(e))); };

  function surface(el, o = {}) {
    wire();
    const focusEl = o.focus || el, used = "slim.gesture.used:" + (o.key || o.kind || "figure");
    let engaged = false, chip = null, chipT = 0, pressEngaged = false;
    const host = () => o.hintHost || (el instanceof SVGElement ? el.parentElement : el);
    const showHint = () => {
      const hint = typeof o.hint === "function" ? o.hint() : o.hint;
      if (hint === false || store.get(used)) return; const h = host(); if (!h) return;
      if (getComputedStyle(h).position === "static") h.classList.add("ges-host");
      if (!chip || chip.parentNode !== h) { chip = document.createElement("span"); chip.className = "ges-hint"; chip.setAttribute("aria-hidden", "true"); h.appendChild(chip); }
      chip.textContent = txt(hint || HINT[o.kind] || HINT.spin);
      requestAnimationFrame(() => chip && chip.classList.add("in"));
      clearTimeout(chipT); chipT = setTimeout(hideHint, 2800);
    };
    const hideHint = () => { clearTimeout(chipT); if (chip) chip.classList.remove("in"); };
    const g = {
      el, get engaged() { return engaged; }, get pressEngaged() { return pressEngaged; },
      _has: (n) => !!n && (el.contains(n) || (focusEl !== el && focusEl.contains(n))),
      engage(why) {
        if (engaged || (o.active && !o.active())) return g; engaged = true; el.classList.add("ges-on");
        // keys reach the figure: focus it without scrolling (a figure that takes no focus of its own gets tabindex -1)
        if (why !== "focus" && !focusEl.contains(document.activeElement)) {
          if (!focusEl.hasAttribute("tabindex")) focusEl.setAttribute("tabindex", "-1");
          try { focusEl.focus({ preventScroll: true }); } catch (err) { /* not focusable */ } }
        showHint(); if (o.onEngage) o.onEngage(true); return g; },
      release() { if (!engaged) return g; engaged = false; el.classList.remove("ges-on"); hideHint(); if (o.onEngage) o.onEngage(false); return g; },
      used() { store.set(used); hideHint(); return g; },
      movable: () => !o.active || !!o.active(),
      _key(e) {
        if (!engaged || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || !g._has(e.target)) return;
        const name = KEYS[e.key]; if (!name) return;
        if (o.keys && o.keys(name, e)) { e.preventDefault(); return; }
        if (name === "reset" && o.reset) { e.preventDefault(); o.reset("key"); }
        else if (name === "esc") { e.preventDefault(); if (o.reset && o.away && o.away()) o.reset("esc"); else g.release(); }
      },
      destroy() { g.release(); LIVE.delete(g); clearTimeout(chipT); if (chip) chip.remove(); chip = null; delete el.dataset.gesture; delete el.__gesture;
        el.removeEventListener("pointerdown", onDown, true); el.removeEventListener("wheel", onWheel); el.removeEventListener("dblclick", onDbl);
        el.removeEventListener("mousedown", onMouse); el.removeEventListener("selectstart", onSelect); focusEl.removeEventListener("focusin", onFocus); focusEl.removeEventListener("focusout", onBlur); },
    };
    // a press on blank figure can anchor the browser's selection in text outside the figure (a link beside it), where
    // onSelect does not hear it: until the release, a selection that starts outside is refused too
    function onDown(e) { pressEngaged = engaged; if (!engaged) g.engage("press");
      const out = (s) => { if (!el.contains(s.target)) s.preventDefault(); }, end = () => { document.removeEventListener("selectstart", out, true); removeEventListener("pointerup", end, true); removeEventListener("pointercancel", end, true); };
      document.addEventListener("selectstart", out, true); addEventListener("pointerup", end, true); addEventListener("pointercancel", end, true); }
    function onWheel(e) {
      // a figure inside this one (a radial tree's ring inside its stage) has already taken it
      if (!o.wheel || e.defaultPrevented) return;
      const pinch = e.ctrlKey || e.metaKey; if (!engaged && !(pinch && o.pinch)) return;
      const d = wheel(e); if (o.wheel({ dx: d.dx, dy: d.dy, zoom: pinch, x: e.clientX, y: e.clientY }, e) === false) return;
      e.preventDefault(); if (engaged) g.used();
    }
    function onDbl(e) { if (!o.reset || e.target.closest("button, a, input, select, textarea, [data-dbl]")) return; if (o.dbl && o.dbl(e) === false) return; o.reset("dblclick"); }
    // a double-click never selects the labels under it, nor does a drag that starts on the figure itself (only one
    // that starts on a label's text selects, for copying)
    function onMouse(e) { if (e.detail > 1) e.preventDefault(); }
    function onSelect(e) { const t = e.target; if (t && t.nodeType !== 3 && !(t.closest && t.closest("text, foreignObject, input, textarea, [contenteditable]"))) e.preventDefault(); }
    function onFocus() { g.engage("focus"); }
    function onBlur(e) { if (e.relatedTarget && !g._has(e.relatedTarget)) g.release(); }
    el.addEventListener("pointerdown", onDown, true); el.addEventListener("wheel", onWheel, { passive: false }); el.addEventListener("dblclick", onDbl);
    el.addEventListener("mousedown", onMouse); el.addEventListener("selectstart", onSelect); focusEl.addEventListener("focusin", onFocus); focusEl.addEventListener("focusout", onBlur);
    el.dataset.gesture = o.kind || "spin"; el.__gesture = g;
    LIVE.add(g); return g;
  }

  /* a press that moves becomes a drag; its release speed feeds a coast */
  function drag(el, o = {}) {
    const th = o.threshold ?? 4; let P = null, swallow = false;
    const down = (e) => {
      if (e.button !== 0 || P) return; const s = o.start ? o.start(e) : {}; if (s == null || s === false) return;
      P = { id: e.pointerId, x: e.clientX, y: e.clientY, s, moved: false, smp: [[performance.now(), e.clientX, e.clientY]] };
    };
    const move = (e) => {
      if (!P || e.pointerId !== P.id) return; const dx = e.clientX - P.x, dy = e.clientY - P.y;
      if (!P.moved) { if (Math.hypot(dx, dy) < th) return; P.moved = true; try { el.setPointerCapture(e.pointerId); } catch (err) { /* released */ }
        el.classList.add("ges-dragging"); const sel = getSelection(); if (sel && !sel.isCollapsed) sel.removeAllRanges(); }
      const now = performance.now(); P.smp.push([now, e.clientX, e.clientY]); while (P.smp.length > 2 && now - P.smp[0][0] > 100) P.smp.shift();
      if (o.move) o.move(P.s, dx, dy, e);
    };
    const up = (e) => {
      if (!P || e.pointerId !== P.id) return; const p = P; P = null; if (!p.moved) return;
      el.classList.remove("ges-dragging"); swallow = true; setTimeout(() => (swallow = false), 0);
      const a = p.smp[0], z = p.smp[p.smp.length - 1], dt = (z[0] - a[0]) / 1000, fresh = performance.now() - z[0] < 60;
      const ok = !reduced() && dt > 0.01 && fresh && e.type !== "pointercancel", cap = 4000;
      const vx = ok ? Math.max(-cap, Math.min(cap, (z[1] - a[1]) / dt)) : 0, vy = ok ? Math.max(-cap, Math.min(cap, (z[2] - a[2]) / dt)) : 0;
      if (o.end) o.end(p.s, vx, vy, e);
    };
    const click = (e) => { if (swallow) { swallow = false; e.stopImmediatePropagation(); e.preventDefault(); } };
    const sel = (e) => { if (P) e.preventDefault(); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("click", click, true); el.addEventListener("selectstart", sel);
    return { get active() { return !!(P && P.moved); }, off() { el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up); el.removeEventListener("click", click, true); el.removeEventListener("selectstart", sel); } };
  }

  /* inertia: the speed falls by e every tau seconds; stops under 12 px/s, or when step says it hit an edge */
  function coast(vx, vy, step, o = {}) {
    const tau = o.tau || 0.32; let raf = 0, last = performance.now(), stopped = false;
    const stop = () => { if (stopped) return; stopped = true; cancelAnimationFrame(raf); if (o.done) o.done(); };
    if (reduced() || Math.hypot(vx, vy) < 40) { stop(); return stop; }
    const f = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; const k = Math.exp(-dt / tau), dx = vx * tau * (1 - k), dy = vy * tau * (1 - k);
      vx *= k; vy *= k; if (step(dx, dy) === false || Math.hypot(vx, vy) < 12) { stop(); return; } raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f); return stop;
  }

  /* a scroll container coasting: whole pixels only (a sub-pixel step would not move it and read as an edge), the
     remainder carried to the next frame; stops at the edges it is moving towards, or when it slows */
  function scrollCoast(el, vx, vy, o = {}) {
    let ax = 0, ay = 0;
    return coast(vx, vy, (dx, dy) => {
      ax += dx; ay += dy; const nx = Math.trunc(ax), ny = Math.trunc(ay); ax -= nx; ay -= ny;
      const mx = el.scrollWidth - el.clientWidth, my = el.scrollHeight - el.clientHeight;
      const edgeX = !vx || (vx < 0 ? el.scrollLeft <= 0 : el.scrollLeft >= mx - 1), edgeY = !vy || (vy < 0 ? el.scrollTop <= 0 : el.scrollTop >= my - 1);
      if (nx) el.scrollLeft += nx; if (ny) el.scrollTop += ny;
      return !(edgeX && edgeY);
    }, o);
  }

  /* the soft settle: a spring with a little overshoot (damping z 0.62: one ~8 % swing past the target, then rest;
     0.78: ~2 %). k is the stiffness (150: ~0.5 s; 60: ~0.8 s); x and v in any unit (pixels, degrees) */
  function spring(x, v, to, dt, k = 150, z = 0.62) {
    const c = 2 * z * Math.sqrt(k), n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { v += (k * (to - x) - c * v) * h; x += v * h; }
    const done = Math.abs(to - x) < 0.04 && Math.abs(v) < 0.6; return done ? [to, 0, true] : [x, v, false];
  }
  function nearest(targets, value, period) {
    let best = null, bd = Infinity;
    for (const t0 of targets) { let t = t0; if (period) t = t0 + Math.round((value - t0) / period) * period; const d = Math.abs(t - value); if (d < bd) { bd = d; best = t; } }
    return best;
  }
  function ripple(x, y) {
    if (reduced()) return; const r = document.createElement("span"); r.className = "ges-ripple"; r.style.left = x + "px"; r.style.top = y + "px"; document.body.appendChild(r);
    const a = r.animate([{ transform: "scale(.35)", opacity: 0.55 }, { transform: "scale(1.5)", opacity: 0 }], { duration: 520, easing: "cubic-bezier(.22,.8,.24,1)" });
    a.onfinish = a.oncancel = () => r.remove();
  }

  root.Gesture = { surface, drag, coast, scrollCoast, spring, nearest, ripple, wheel, reduced, HINT, ZOOM, zoomTo, zoomEnd };
})(window);
