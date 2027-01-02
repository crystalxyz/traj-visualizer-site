/* Rotate: turn a circular figure (a donut, a radar, a radial tree) with a button, a drag, or both. The figure turns as
   one; its labels stay upright, follow it every frame, keep their side and their leader lines, and fade where they
   would collide. Motion is opt-in: off by default, remembered per view, never automatic under reduced motion (a drag
   still turns it). Nothing runs while the figure is still.

     const rot = Rotate.attach({ key, controls, speed })     one per view; it outlives redraws
     rot.bind({ svg, frame, cx, cy, figure, labels, grab, hold, bounds, column, exclusive, onDragEnd })   after each drawing
     rot.unbind()                       the view drew something that does not turn (the controls go quiet)
     rot.play() · rot.pause() · rot.toggle() · rot.reset() · rot.speed = "slow" | "medium" | "fast" · rot.angle (degrees)
     rot.hold(reason) / rot.release(reason)   slow to a stop while something is locked or hovered; resume after
     rot.destroy()

   attach: key (the view's name, for the remembered state), controls (an element: the toggle, one speed button that
   cycles slow → medium → fast, and reset go in it, at its end), speed (the first speed, "slow"). Speeds turn 4, 10 and
   24 degrees a second; a press on the speed button while the figure is still starts it at the speed it shows.
   bind: svg (pointer events), frame (the group cx / cy are in), figure (nodes turned by a transform attribute in front
   of their own), grab ({ r0, r1 } in frame units, or (point, r, event) => bool: where a drag turns the figure), hold
   (a selector: hovering one of these slows the turn to a stop), bounds ([x0, y0, x1, y1]: a label outside fades),
   column ({ colX, ry, step, lo, hi, r0, rc, tail, gap }: donut names), exclusive (a drag in the grab zone stops other
   pointerdown listeners on svg, e.g. a pan), onDragEnd (after a drag, before its click is swallowed).
   labels: [{ node | nodes, a, r, mode, prio, lead, origin, collide }]. a: the anchor's angle (radians, 0 = three o'clock,
   clockwise), r: its radius. Modes:
     "around"  a horizontal label outside its anchor: it travels with the anchor and turns its box to face outwards
     "column"  donut names: two columns, pushed apart per side each frame, the leader (lead) redrawn to the label
     "point"   a label on the figure (a share on the ring): moves with its point, upright
     "ray"     text along its ray inside the figure (radial tree leaves): flips on the left half, never upside down
     "still"   inside the figure, kept still and upright (the centre's label, a pill node)
   origin [x, y]: the label lives inside the turning figure, in a node at that point (frame units, unturned).

   By hand (with templates/effects/gesture.js; its conventions): a click or focus engages the figure, then the wheel
   spins it at the reader's pace (faster or slower while it turns by itself), a flick coasts and slows, and a coast
   that would stop within 18° of a part lands on it with a soft settle (a slow release snaps within 9°).
   A click on the figure away from its marks steps to the next part (Shift: the one before), with a ripple; ← / →
   (or , / . where the arrows move the focus between marks) do the same; + / − speed up or slow down, Space plays or
   pauses, 0 or a double-click settles back to the reading position, Esc does too and then lets the figure go.
   Parts: bind's parts (angles, radians) or the labels: the donut's names, the outermost-ranked "around" names (radar
   axes, a tree's first branches), else the "ray" names; the part drawn first sits at the front (bind's front). */
(function (root) {
  "use strict";
  const SPEEDS = { slow: 4, medium: 10, fast: 24 }, ORDER = ["slow", "medium", "fast"], DEG = 180 / Math.PI;
  // by hand: degrees a second added per wheel pixel (a mouse notch ≈ 40° with its coast), the speed under which a coast
  // lands on a part, the stiffness of that settle (~0.8 s), how near a slow release snaps, the wait for a double-click
  // lands on a part only when it would stop within 18° of one (far from every part it rests where the hand left it)
  // a landing glides on from the coast's own speed to just past its part (a smooth curve, 0.45–1.6 s) and settles back;
  // a step springs firmer (~2 % overshoot) than a settle
  // a coast: τ 0.6 s from at most 360°/s, over by 2°/s (about 3 s and 216° at the most)
  const WHEEL = 0.6, LAND = 90, LANDR = 18, SETTLE = [60, 0.62], STEP = [90, 0.78], SNAP = 9, DBL = 230, TAU = 0.6, VMAX = 360;
  // a change of speed (play, pause, a speed step, a hover hold, the end of a coast) eases the angular speed on a
  // critically damped spring: it starts on the next frame and arrives in ~0.45 s without overshooting
  const WN = 13;
  const norm = (d) => ((d % 360) + 360) % 360;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // the reader's setting only (the media query, or the page's calm switch); a theme cross-fade's html.swap is not one
  const RMQ = matchMedia("(prefers-reduced-motion: reduce)"), reduced = () => RMQ.matches || document.body.classList.contains("calm");
  const zh = () => /^zh/i.test(document.documentElement.lang || "");
  const t = (en, z) => (zh() ? z : en);
  const f2 = (v) => Math.round(v * 100) / 100;
  // smooth both ways: a turn in degrees to (-180, 180]
  const wrap180 = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
  const smooth = (k) => k * k * (3 - 2 * k);
  const store = { get(k) { try { return JSON.parse(localStorage.getItem("slim.rotate:" + k) || "null"); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem("slim.rotate:" + k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
  const LIVE = new Set();
  // one observer for every instance: the language of the controls
  let langMo = null;
  let lastRm = null;
  const watchLang = () => { if (langMo) return;
    langMo = new MutationObserver((recs) => { const rm = reduced(), lang = recs.some((r) => r.attributeName === "lang"); if (!lang && rm === lastRm) return; lastRm = rm; LIVE.forEach((r) => r._paint(true)); });
    langMo.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] }); langMo.observe(document.body, { attributes: true, attributeFilter: ["class"] }); lastRm = reduced(); };
  // the house glyph when templates/icons is loaded; these drawings only stand in without it
  const house = (name, fb) => (root.Icons && root.Icons.bare && root.Icons.bare(name)) || fb;
  const ICON0 = {
    play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.2 3.6v8.8a.6.6 0 0 0 .9.5l7-4.4a.6.6 0 0 0 0-1L6.1 3.1a.6.6 0 0 0-.9.5Z"/></svg>',
    pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.2" y="3.4" width="2.6" height="9.2" rx="1.1"/><rect x="9.2" y="3.4" width="2.6" height="9.2" rx="1.1"/></svg>',
    reset: '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 8a4.4 4.4 0 1 0 1.3-3.1"/><path d="M4.6 2.4v2.8h2.8"/></svg>',
  };
  const ICON = { get play() { return house("play", ICON0.play); }, get pause() { return house("pause", ICON0.pause); }, get reset() { return house("undo", ICON0.reset); } };

  function attach(o = {}) {
    const key = o.key || "view", saved = store.get(key) || {};
    const st = { th: 0, v: 0, a: 0, caught: false, on: !!saved.on, speed: SPEEDS[saved.speed] ? saved.speed : SPEEDS[o.speed] ? o.speed : "slow",
      holds: new Set(), b: null, raf: 0, last: 0, press: null, drag: false, glide: null, inertia: false, seen: true, swallow: false,
      spring: null, sk: null, land: null, coast: false, clickT: 0 };
    const rot = { key };

    /* ---------------- controls: [▶ Rotate] [Slow ⟳] [↺] */
    let bar = null;
    if (o.controls) {
      bar = document.createElement("span"); bar.className = "rot-bar"; bar.setAttribute("role", "group"); bar.dataset.change = "off";
      bar.innerHTML = `<button type="button" class="rot-play"><i class="rot-ic"></i><span class="rot-pl"></span></button><span class="rot-speed"><button type="button" class="rot-sp"></button></span><button type="button" class="rot-reset">${ICON.reset}</button>`;
      o.controls.appendChild(bar);
      bar.querySelector(".rot-play").onclick = () => rot.toggle();
      bar.querySelector(".rot-sp").onclick = () => { if (!st.on) rot.play(); else rot.speed = ORDER[(ORDER.indexOf(st.speed) + 1) % ORDER.length]; };
      bar.querySelector(".rot-reset").onclick = () => rot.reset();
    }
    const save = () => store.set(key, { on: st.on, speed: st.speed });
    // writes only what changed: a redraw re-binds the figure, and an unchanged header must not look swapped
    const put = (el, k, v) => { if (k === "text") { if (el.textContent !== v) el.textContent = v; } else if (k === "html") { if (el._rotH !== v) { el._rotH = v; el.innerHTML = v; } } else if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
    const flag = (el, c, on) => { if (el.classList.contains(c) !== on) el.classList.toggle(c, on); };
    const paint = () => {
      if (!bar) return;
      const rm = reduced(), play = bar.querySelector(".rot-play"), on = st.on && !rm, off = rm || !st.b ? "true" : "false";
      flag(bar, "on", on); flag(bar, "idle", !st.b);
      put(bar, "aria-label", t("Rotate the figure", "旋转图形"));
      put(play, "aria-pressed", on ? "true" : "false"); put(play, "aria-disabled", off);
      put(play.querySelector(".rot-ic"), "html", on ? ICON.pause : ICON.play);
      put(play.querySelector(".rot-pl"), "text", t("Rotate", "旋转"));
      put(play, "title", rm ? t("Reduced motion is on: drag the ring to turn it", "已开启“减少动态”：拖动圆环来转动") : on ? t("Pause the rotation", "暂停旋转") : t("Rotate the figure slowly; drag the ring to turn it by hand", "让图形慢慢旋转；也可以拖动圆环手动转"));
      const names = { slow: t("Slow", "慢"), medium: t("Medium", "中"), fast: t("Fast", "快") };
      const sp = bar.querySelector(".rot-sp"), nm = names[st.speed], nx = names[ORDER[(ORDER.indexOf(st.speed) + 1) % ORDER.length]];
      put(sp, "text", nm); put(sp, "data-s", st.speed); put(sp, "aria-disabled", off);
      put(sp, "title", on ? t(`Rotation speed: ${nm.toLowerCase()} · click for ${nx.toLowerCase()} (+ / −)`, `旋转速度：${nm} · 点击改为${nx}（+ / −）`) : t(`Rotate at ${nm.toLowerCase()} speed`, `以${nm}速旋转`));
      put(sp, "aria-label", t(`Rotation speed: ${nm.toLowerCase()}`, `旋转速度：${nm}`));
      const rs = bar.querySelector(".rot-reset"), away = Math.abs(wrap180(st.th)) > 0.05, tt = t("Back to the reading position (Esc while dragging)", "回到阅读位置（拖动时按 Esc）");
      put(rs, "title", tt); put(rs, "aria-label", tt); put(rs, "aria-disabled", away || on ? "false" : "true");
    };
    rot._paint = (wakeToo) => { paint(); if (wakeToo) wake(); };

    /* ---------------- the loop: runs only while something moves */
    const target = () => (st.on && !reduced() && !st.holds.size && st.seen && !st.drag && !st.caught && !st.glide && st.spring == null ? SPEEDS[st.speed] : 0);
    const kick = () => { if (!st.raf && st.b && st.seen) { st.last = performance.now(); st.raf = requestAnimationFrame(tick); } };
    // only when something should move: a still figure schedules no frame at all
    const wake = () => { if (target() || st.v || st.a || st.glide || st.drag || st.pending || st.spring != null || st.land) kick(); };
    let wasAway = false;
    function tick(now) {
      st.raf = 0;
      // the first frame after a press can carry a timestamp from before it: it still counts as half a frame
      const dt = clamp((now - st.last) / 1000, 1 / 120, 0.05); st.last = now;
      let busy = false;
      if (st.glide) {
        // home the short way, leaving at the speed it had (a cubic from (from, v0) to (0, 0)): no stop before it starts
        const g = st.glide, T = g.dur / 1000, u = clamp((now - g.t0) / g.dur, 0, 1), u2 = u * u, u3 = u2 * u;
        st.th = (2 * u3 - 3 * u2 + 1) * g.from + (u3 - 2 * u2 + u) * T * g.v0;
        st.v = ((6 * u2 - 6 * u) * g.from) / T + (3 * u2 - 4 * u + 1) * g.v0; st.a = 0;
        if (u >= 1) { st.th = 0; st.v = 0; st.glide = null; } else busy = true;
      } else if (st.spring != null && !st.drag) {
        // the soft settle onto a part (or home): the speed it arrives with carries into the spring
        const k = st.sk || SETTLE, r = root.Gesture ? root.Gesture.spring(st.th, st.v, st.spring, dt, k[0], k[1]) : [st.spring, 0, true];
        st.th = r[0]; st.v = r[1]; st.a = 0;
        if (r[2]) { st.th = norm(st.spring); st.spring = null; st.v = 0; st.inertia = false; st.coast = false; if (st.b && st.b.onSettle) st.b.onSettle(st.th); } else busy = true;
      } else if (st.land && !st.drag) {
        // the landing: a cubic from where it is, at the speed it has, to just past the part; then the settle back
        const L = st.land, u = clamp((now - L.t0) / 1000 / L.T, 0, 1), u2 = u * u, u3 = u2 * u;
        const x = (2 * u3 - 3 * u2 + 1) * L.p0 + (u3 - 2 * u2 + u) * L.T * L.v0 + (3 * u2 - 2 * u3) * L.p1;
        st.v = ((6 * u2 - 6 * u) * (L.p0 - L.p1)) / L.T + (3 * u2 - 4 * u + 1) * L.v0;
        st.a = 0; if (u >= 1) { st.land = null; st.v = 0; st.th = x; st.spring = x - L.o; st.sk = STEP; } else st.th = norm(x);
        busy = true;
      } else if (!st.drag) {
        if (reduced()) { st.v = 0; st.a = 0; st.inertia = false; st.coast = false; }
        // a flick or the wheel coasts on its own time (an exponential decay), whatever the pointer hovers; everything
        // else eases the speed on the spring
        const tg = target(), loose = st.inertia || st.coast;
        // a coast that would stop within 18° of a part lands on it (far from every part it rests where it stops)
        if (st.coast && !tg && Math.abs(st.v) < LAND) { st.coast = false; const rest = st.th + st.v * TAU, to = partNear(rest);
          if (to != null && Math.abs(to - rest) <= LANDR) { const rem = wrap180(to - st.th), sg = Math.sign(rem);
            if (sg && sg === Math.sign(st.v)) { const o = sg * Math.min(1.5, 0.03 * Math.abs(rem)); st.land = { p0: st.th, p1: st.th + rem + o, o, v0: st.v, t0: now, T: clamp((3 * Math.abs(rem)) / Math.abs(st.v), 0.45, 1.6) }; } }
          // far from every part it coasts on to rest where it stops
          if (!st.land) st.inertia = true; }
        if (!st.land) {
          const v0 = st.v;
          if (loose) {
            st.v += (tg - st.v) * (1 - Math.exp(-dt / TAU)); st.a = dt ? (st.v - v0) / dt : 0;
            // the last 6°/s of a coast (under 1° from rest, or from the auto speed) go to the spring: no long tail, no stop
            if (Math.abs(st.v - tg) < 6) { st.inertia = false; st.coast = false; }
          } else {
            const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
            for (let i = 0; i < n; i++) { st.a += (WN * WN * (tg - st.v) - 2 * WN * st.a) * h; st.v += st.a * h; }
            if (Math.abs(st.v - tg) < 0.02 && Math.abs(st.a) < 0.5) { st.v = tg; st.a = 0; }
          }
          // integrate with the mean speed of the frame (the first frame after a press already turns)
          st.th = (st.th + ((v0 + st.v) / 2) * dt) % 360; if (st.th < 0) st.th += 360;
        }
        busy = busy || !!st.land || st.v !== 0 || st.a !== 0 || tg !== 0;
      }
      const settling = render(dt);
      const away = Math.abs(wrap180(st.th)) > 0.05; if (away !== wasAway) { wasAway = away; paint(); }
      if (busy || settling || st.drag) st.raf = requestAnimationFrame(tick);
    }

    /* ---------------- parts: the turns that bring each part to the front (degrees, sorted) */
    const partTurns = () => { const b = st.b; return (b && b.turns) || []; };
    // the part's turn nearest an angle, unwrapped near it
    const partNear = (deg) => { const T = partTurns(); return T.length && root.Gesture ? root.Gesture.nearest(T, deg, 360) : null; };
    function step(dir, at) {
      const b = st.b; if (!b) return rot;
      const T = partTurns().length ? partTurns() : Array.from({ length: 12 }, (_, i) => i * 30), p = st.spring ?? st.th;
      // the next part comes to the front: the figure turns back by one part (forward for the one before)
      let to = null;
      for (let k = -1; k <= 1; k++) T.forEach((t0) => { const t = t0 + k * 360 + Math.round((p - t0) / 360) * 360;
        if (dir > 0 ? t < p - 0.5 && (to == null || t > to) : t > p + 0.5 && (to == null || t < to)) to = t; });
      if (to == null) return rot;
      st.glide = null; st.coast = false; st.inertia = false;
      if (reduced()) { st.spring = null; st.v = 0; st.th = norm(to); render(0); paint(); if (b.onSettle) b.onSettle(st.th); return rot; }
      st.land = null; st.spring = to; st.sk = STEP; if (root.Gesture) { const c = at || centreOnScreen(); if (c) root.Gesture.ripple(c[0], c[1]); }
      paint(); kick(); return rot;
    }
    const centreOnScreen = () => { const b = st.b; try { const m = b.frame.getScreenCTM(); return [m.a * b.cx + m.c * b.cy + m.e, m.b * b.cx + m.d * b.cy + m.f]; } catch (e) { return null; } };
    // back to the reading position with the soft settle (a double-click, 0, Esc); the ↺ button keeps its glide
    function settleHome() {
      st.on = false; st.inertia = false; st.coast = false; save(); clearTimeout(st.clickT);
      if (reduced() || Math.abs(wrap180(st.th)) < 0.05) { rot.reset(); return; }
      st.glide = null; st.land = null; st.th = wrap180(st.th); st.spring = 0; st.sk = STEP; paint(); kick();
    }
    function wheel(d) {
      // a pinch is a zoom: it goes on to the page or to the view around the ring (a tree's stage)
      if (!st.b || st.drag || d.zoom) return false;
      const px = Math.abs(d.dx) > Math.abs(d.dy) ? d.dx : d.dy; if (!px) return true;
      st.glide = null;
      // reduced motion: the wheel turns the figure by its own amount, no coast and no settle
      if (reduced()) { st.spring = null; st.th = norm(st.th + px * WHEEL * TAU); render(0); paint(); return true; }
      st.spring = null; st.land = null;
      st.v = clamp(st.v + px * WHEEL, -VMAX, VMAX); st.coast = true; paint(); kick(); return true;
    }
    function keys(name, e) {
      const b = st.b; if (!b) return false;
      if (name === "next" || name === "prev") { step(name === "next" ? 1 : -1); return true; }
      if (name === "in" || name === "out") { const i = ORDER.indexOf(st.speed), up = name === "in";
        if (up) { if (!rot.on) { if (!reduced()) rot.play(); } else if (i < ORDER.length - 1) rot.speed = ORDER[i + 1]; }
        else if (rot.on) { if (i > 0) rot.speed = ORDER[i - 1]; else rot.pause(); }
        return true; }
      if (name === "play") { rot.toggle(); return true; }
      if (name === "reset") { settleHome(); return true; }
      // a pinned card takes Esc first (the charts close it); with none, Esc settles home, then lets the figure go
      return false;
    }

    /* ---------------- labels */
    const nodesOf = (it) => (it.nodes || [it.node]).filter(Boolean);
    const unionBox = (ns) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      ns.forEach((n) => { let b; try { b = n.getBBox(); } catch (e) { return; } if (!b.width && !b.height) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height); });
      return x0 === Infinity ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
    // where an "around" label's box sits (top left) for an anchor at angle phi: outside it, facing away from the centre
    const aroundAt = (it, phi, cx, cy) => { const c = Math.cos(phi), s = Math.sin(phi), kx = clamp(c / 0.35, -1, 1), ky = clamp(s / 0.35, -1, 1);
      return [cx + it.r * c + ((kx - 1) * it.box.w) / 2, cy + it.r * s + ((ky - 1) * it.box.h) / 2]; };
    const setOff = (it, off) => { if (it.off === off) return; it.off = off; nodesOf(it).concat(it.lead ? [it.lead] : []).forEach((n) => n.classList.toggle("rot-off", off)); };
    const prep = (b) => {
      b.fig = (b.figure || []).filter(Boolean).map((n) => { if (n._rtT0 == null) n._rtT0 = n.getAttribute("transform") || ""; n.classList.add("rot-fig"); return { n, t0: n._rtT0 }; });
      b.items = (b.labels || []).filter((it) => nodesOf(it).length).map((it) => {
        const ns = nodesOf(it);
        ns.forEach((n) => { if (!n._rt0) n._rt0 = { t: n.getAttribute("transform") || "", x: n.getAttribute("x"), anchor: n.getAttribute("text-anchor") }; n.classList.add("rot-lab"); });
        if (it.lead) { it.lead.classList.add("rot-lab"); if (it.lead._rtD == null) it.lead._rtD = it.lead.getAttribute("d"); }
        const x = { ...it, ns, mode: it.mode || "around", prio: it.prio ?? 0, off: false, inside: !!it.origin };
        if (x.mode !== "ray" && x.mode !== "still") x.box = unionBox(ns);
        if (x.mode === "ray") x.flip0 = Math.cos(x.a) < 0;
        return x; });
      // donut names: their side, the gap between the column and the text (glyph bearing), their place at angle 0
      const col = b.column;
      if (col) { b.items.forEach((it) => { if (it.mode !== "column") return; const sd = Math.cos(it.a) >= 0 ? 1 : -1; it.bear = sd > 0 ? it.box.x - (b.cx + col.colX) : b.cx - col.colX - (it.box.x + it.box.w); });
        const T0 = columnTargets(b, 0, true); b.items.forEach((it) => { if (it.mode === "column") it.t0 = T0.get(it) || [it.box.x, it.box.y]; }); }
      b.items.forEach((it) => { if (it.mode === "around") it.t0 = aroundAt(it, it.a, it.inside ? 0 : b.cx, it.inside ? 0 : b.cy); });
      // the parts a step or a landing brings to the front: the donut's names, the top-ranked names around (radar
      // axes, a tree's first branches), else the names along rays
      let parts = b.parts;
      if (!parts) { const of = (m) => b.items.filter((it) => it.mode === m), col = of("column"), ar = of("around"), top = Math.max(...ar.map((it) => it.prio));
        parts = (col.length ? col : ar.length ? ar.filter((it) => it.prio === top) : of("ray")).map((it) => it.a); }
      const front = b.front ?? (parts.length ? parts[0] : 0);
      b.turns = [...new Set(parts.map((a) => Math.round(norm((front - a) * DEG) * 100) / 100))].sort((p, q) => p - q);
    };
    // donut names at a turn: per side, as many as fit (biggest first), pushed apart. A name keeps its side until its
    // slice is clearly past the top or the bottom (so a still figure never hides one there), then fades out, changes
    // sides and fades back in
    function columnTargets(b, rad, rest) {
      const col = b.column, out = new Map(), sides = { 1: [], "-1": [] }, now = performance.now();
      b.items.forEach((it) => { if (it.mode !== "column") return; const phi = it.a + rad, c = Math.cos(phi), want = c >= 0 ? 1 : -1;
        if (rest || it._sd == null) { it._sd = want; it._swap = 0; } else if (want !== it._sd && Math.abs(c) >= 0.12) { it._sd = want; it._swap = now + 260; }
        it._want = b.cy + col.ry * Math.sin(phi); if (!(it._swap > now)) sides[it._sd].push(it); });
      const cap = Math.max(1, Math.floor((col.hi - col.lo) / col.step) + 1);
      Object.values(sides).forEach((L) => {
        const s = L.slice().sort((p, q) => q.prio - p.prio).slice(0, cap).sort((p, q) => p._want - q._want);
        s.forEach((it, i) => { it._ly = Math.max(it._want, i ? s[i - 1]._ly + col.step : col.lo); });
        for (let i = s.length - 1; i >= 0; i--) { const mx = i === s.length - 1 ? col.hi : s[i + 1]._ly - col.step; if (s[i]._ly > mx) s[i]._ly = mx; }
        if (s.length && s[0]._ly < col.lo) { let y = col.lo; s.forEach((it) => { it._ly = Math.max(it._ly, y); y = it._ly + col.step; }); }
        s.forEach((it) => out.set(it, [it._sd > 0 ? b.cx + col.colX + it.bear : b.cx - col.colX - it.bear - it.box.w, it._ly - it.box.h / 2]));
      });
      return out;
    }
    function render(dt) {
      const b = st.b; if (!b) return false;
      const th = st.th, rest = Math.abs(wrap180(th)) < 0.005, rad = th / DEG, cs = Math.cos(rad), sn = Math.sin(rad);
      const rotS = `rotate(${f2(th)} ${f2(b.cx)} ${f2(b.cy)})`;
      b.fig.forEach((f) => { const v = rest ? f.t0 : f.t0 ? rotS + " " + f.t0 : rotS; if (v) f.n.setAttribute("transform", v); else f.n.removeAttribute("transform"); });
      // the place of the reading position fades out over the first 25° of a turn (and back in before it ends)
      const w = smooth(clamp(1 - Math.abs(wrap180(th)) / 25, 0, 1));
      const counter = `rotate(${f2(-th)})`;
      const boxes = [], ease = dt && !reduced() ? 1 - Math.exp(-dt / 0.12) : 1;
      let settling = false;
      const colT = b.column ? columnTargets(b, rad, rest) : null;
      if (colT && b.items.some((it) => it._swap > performance.now())) settling = true;
      const bounds = b.bounds;
      b.items.forEach((it) => {
        const cx = it.inside ? 0 : b.cx, cy = it.inside ? 0 : b.cy, phi = it.a + rad;
        if (it.mode === "ray") {
          const flip = Math.cos(phi) < 0;
          if (it.flip !== flip) { it.flip = flip;
            it.ns.forEach((n) => { const o0 = n._rt0, ch = flip !== it.flip0, v = ch ? `${o0.t} rotate(180)`.trim() : o0.t;
              if (v) n.setAttribute("transform", v); else n.removeAttribute("transform");
              if (o0.x != null) n.setAttribute("x", ch ? String(-parseFloat(o0.x)) : o0.x);
              if (o0.anchor) n.setAttribute("text-anchor", ch ? (o0.anchor === "start" ? "end" : o0.anchor === "end" ? "start" : o0.anchor) : o0.anchor); }); }
          return;
        }
        if (it.mode === "still") { it.ns.forEach((n) => { const o0 = n._rt0; const v = rest ? o0.t : `${counter} ${o0.t}`.trim(); if (v) n.setAttribute("transform", v); else n.removeAttribute("transform"); }); return; }
        let D;
        if (it.mode === "point") { const dx = it.r * (Math.cos(phi) - Math.cos(it.a)), dy = it.r * (Math.sin(phi) - Math.sin(it.a)); D = [it.box.x + dx, it.box.y + dy]; }
        else if (it.mode === "column") {
          // a name crossing the top or the bottom, or with no room on its side, fades where it is and comes back on its
          // new side; one that stays glides to its place (the names pushed apart move smoothly, not in steps)
          const T = colT.get(it);
          if (!T) { setOff(it, true); D = [it.xd ?? it.box.x, it.yd ?? it.box.y]; }
          else { const Dx = T[0] + (it.box.x - it.t0[0]) * w, Dy = T[1] + (it.box.y - it.t0[1]) * w;
            if (it.off || it.yd == null) it.yd = Dy; else { it.yd += (Dy - it.yd) * ease; if (Math.abs(Dy - it.yd) > 0.05) settling = true; else it.yd = Dy; }
            it.xd = Dx; D = [it.xd, it.yd]; setOff(it, false); }
        } else { const A = aroundAt(it, phi, cx, cy); D = [A[0] + (it.box.x - it.t0[0]) * w, A[1] + (it.box.y - it.t0[1]) * w]; }
        const dx = D[0] - it.box.x, dy = D[1] - it.box.y, moved = Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01;
        it.ns.forEach((n) => { const o0 = n._rt0, tr = moved ? `translate(${f2(dx)},${f2(dy)})` : "", v = [it.inside && !rest ? counter : "", tr, o0.t].filter(Boolean).join(" "); if (v) n.setAttribute("transform", v); else n.removeAttribute("transform"); });
        if (it.mode === "column" && it.lead && !it.off) {
          const col = b.column, sd = it._sd, edge = sd > 0 ? D[0] - it.bear : D[0] + it.box.w + it.bear, yc = D[1] + it.box.h / 2;
          const p0 = [b.cx + col.r0 * Math.cos(phi), b.cy + col.r0 * Math.sin(phi)], pc = [b.cx + col.rc * Math.cos(phi), b.cy + col.rc * Math.sin(phi)], e2 = edge - sd * col.gap, e1 = e2 - sd * col.tail;
          it.lead.setAttribute("d", rest && !moved ? it.lead._rtD : `M${f2(p0[0])},${f2(p0[1])}Q${f2(pc[0])},${f2(pc[1])} ${f2(e1)},${f2(yc)}L${f2(e2)},${f2(yc)}`);
        }
        // the box on screen (frame units) for collisions: a label inside the figure sits at its node, turned
        if (it.collide === false || it.mode === "column" || (it.mode === "point" && !it.collide)) return;
        let X = D[0], Y = D[1];
        if (it.inside) { const ox = it.origin[0] - b.cx, oy = it.origin[1] - b.cy; X += b.cx + ox * cs - oy * sn; Y += b.cy + ox * sn + oy * cs; }
        boxes.push({ it, x: X, y: Y, w: it.box.w, h: it.box.h });
      });
      // collisions: the more important label stays; one that hides must clear by 3 px more before it comes back
      boxes.sort((p, q) => q.it.prio - p.it.prio);
      const kept = [];
      boxes.forEach((B) => {
        const pad = B.it.off ? 4 : 1, hit = (q) => B.x < q.x + q.w + pad && q.x < B.x + B.w + pad && B.y < q.y + q.h + pad && q.y < B.y + B.h + pad;
        const out = bounds && !rest && (B.x < bounds[0] - 1 || B.y < bounds[1] - 1 || B.x + B.w > bounds[2] + 1 || B.y + B.h > bounds[3] + 1);
        const off = !rest && (out || kept.some(hit));
        if (!off) kept.push(B);
        setOff(B.it, off);
      });
      if (b.onFrame) b.onFrame(th);
      st.pending = settling;
      return settling;
    }

    /* ---------------- pointer: drag to turn, with inertia; hover and locks hold it */
    const toFrame = (b, e, m) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [p.x, p.y]; };
    const angleAt = (b, p) => Math.atan2(p[1] - b.cy, p[0] - b.cx);
    const grabAt = (b, e) => { let m; try { m = b.frame.getScreenCTM().inverse(); } catch (err) { return null; }
      const p = toFrame(b, e, m), r = Math.hypot(p[0] - b.cx, p[1] - b.cy), g = b.grab;
      return (typeof g === "function" ? g(p, r, e) : g ? r >= (g.r0 || 0) && r <= g.r1 : false) ? { m, p } : null; };
    function onDown(e) {
      const b = st.b; if (!b || e.button !== 0 || st.press) return;
      // a finger on a figure that is not engaged scrolls the page (the touch engages it for the next one)
      if (e.pointerType === "touch" && G && !G.pressEngaged) return;
      const at = grabAt(b, e); if (!at) return;
      const m = at.m, p = at.p;
      if (b.exclusive) e.stopImmediatePropagation();
      // the hand catches the ring like a wheel: it stops under the pointer at once and from then on follows it 1:1
      // (a click that does not move lets it go again on the spring)
      const ring = !e.target.closest("button, a, input, foreignObject");
      if (ring) { st.caught = true; st.v = 0; st.a = 0; st.glide = null; st.spring = null; st.land = null; st.coast = false; st.inertia = false; }
      st.press = { id: e.pointerId, x: e.clientX, y: e.clientY, m, a: angleAt(b, p), th0: st.th, moved: false, ring, samples: [[performance.now(), st.th]], unwrapped: st.th };
    }
    function onMove(e) {
      const pr = st.press, b = st.b; if (!pr || !b || e.pointerId !== pr.id) return;
      if (!pr.moved) { if (Math.hypot(e.clientX - pr.x, e.clientY - pr.y) >= 4) {
        pr.moved = true; st.drag = true; st.glide = null; st.spring = null; st.land = null; st.coast = false; clearTimeout(st.clickT); st.v = 0; st.a = 0; st.inertia = false; st.holds.add("drag");
        try { b.svg.setPointerCapture(e.pointerId); } catch (err) { /* already released */ }
        b.svg.classList.add("rot-grabbing"); if (G) G.used(); if (root.Charts && root.Charts.tip) root.Charts.tip.hide(); const sel = getSelection(); if (sel && !sel.isCollapsed) sel.removeAllRanges(); }
        else if (!pr.ring) return; }
      // the angle follows the pointer about the centre from its first pixel (no catch-up step at the drag threshold);
      // the step between two events is taken the short way, so crossing ±180° never jumps
      const a = angleAt(b, toFrame(b, e, pr.m)); let d = a - pr.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; pr.a = a;
      pr.unwrapped += d * DEG; st.th = ((pr.unwrapped % 360) + 360) % 360;
      const now = performance.now(); pr.samples.push([now, pr.unwrapped]); while (pr.samples.length > 2 && now - pr.samples[0][0] > 100) pr.samples.shift();
      if (pr.moved) kick(); else { render(0); }
    }
    function onUp(e) {
      const pr = st.press, b = st.b; if (!pr || (e && e.pointerId !== pr.id)) return;
      st.press = null; st.caught = false; if (!pr.moved) { wake(); return; }
      st.drag = false; st.holds.delete("drag"); if (b) b.svg.classList.remove("rot-grabbing");
      const s = pr.samples, a = s[0], z = s[s.length - 1], dt = (z[0] - a[0]) / 1000, fresh = performance.now() - z[0] < 60;
      st.v = !reduced() && dt > 0.01 && fresh && e && e.type !== "pointercancel" ? clamp((z[1] - a[1]) / dt, -VMAX, VMAX) : 0; st.a = 0;
      // the release speed coasts down (or over to the auto speed); a hand that stopped before letting go eases on the spring
      st.inertia = Math.abs(st.v - target()) >= 6;
      // a flick coasts and lands on a part; a slow release near one snaps to it
      if (Math.abs(st.v) >= LAND) st.coast = true;
      else if (!reduced() && !target()) { const to = partNear(st.th + st.v * TAU); if (to != null && Math.abs(to - st.th) <= SNAP) { st.spring = to; st.sk = SETTLE; } }
      st.swallow = true; setTimeout(() => (st.swallow = false), 0);
      if (b && b.onDragEnd) b.onDragEnd();
      paint(); kick();
    }
    // a press in the grab zone, or anywhere on the figure but a label, never starts a text selection (the drag would
    // select the labels it passes); a drag that starts on a label still selects it, for copying
    function onSelect(e) { const t = e.target; if (st.press || (t && t.nodeType !== 3 && !(t.closest && t.closest("text, foreignObject")))) e.preventDefault(); }
    function onClick(e) {
      if (st.swallow) { st.swallow = false; e.stopImmediatePropagation(); e.preventDefault(); return; }
      // a click on an engaged figure, away from its marks, steps to the next part (after the wait for a double-click)
      const b = st.b; if (!b || !G || !G.pressEngaged || e.button !== 0) return;
      if (e.detail > 1) { clearTimeout(st.clickT); return; }
      if (e.target.closest("button, a, input, foreignObject") || (b.hold && e.target.closest(b.hold)) || !grabAt(b, e)) return;
      const at = [e.clientX, e.clientY], dir = e.shiftKey ? -1 : 1;
      clearTimeout(st.clickT); st.clickT = setTimeout(() => step(dir, at), DBL);
    }
    function onOver(e) { const b = st.b; if (!b || !b.hold || st.drag) return; const m = e.target.closest && e.target.closest(b.hold); if (m && b.svg.contains(m)) rot.hold("hover"); else rot.release("hover"); }
    function onLeave() { rot.release("hover"); }
    function onKey(e) { if (e.key !== "Escape" || !st.press || !st.press.moved) return; e.stopPropagation(); const pr = st.press; st.press = null; st.drag = false; st.caught = false; st.holds.delete("drag"); st.v = 0; st.a = 0; st.th = pr.th0; if (st.b) st.b.svg.classList.remove("rot-grabbing"); paint(); kick(); }
    let wired = null, io = null, G = null;
    const wire = (svg) => {
      if (wired === svg) return; unwire(); wired = svg; if (!svg) return;
      // the hand conventions (templates/effects/gesture.js): engage first, then the wheel, clicks and keys; the
      // surface goes first so a press knows whether the figure was engaged before it
      if (root.Gesture) { const par = svg.parentElement;
        G = root.Gesture.surface(svg, { kind: "spin", key: "rotate:" + key, focus: par && par.getAttribute("tabindex") === "0" ? par : svg,
          wheel, keys, reset: settleHome, away: () => Math.abs(wrap180(st.th)) > 0.05 || st.on,
          dbl: (e) => !(st.b && st.b.hold && e.target.closest(st.b.hold)) }); }
      svg.addEventListener("pointerdown", onDown, true); svg.addEventListener("pointermove", onMove); svg.addEventListener("pointerup", onUp); svg.addEventListener("pointercancel", onUp);
      svg.addEventListener("click", onClick, true); svg.addEventListener("pointerover", onOver); svg.addEventListener("pointerleave", onLeave); svg.addEventListener("selectstart", onSelect);
      // off screen: no frames at all; back on screen it eases in again
      io = new IntersectionObserver((en) => { st.seen = en[en.length - 1].isIntersecting; if (!st.seen) { cancelAnimationFrame(st.raf); st.raf = 0; st.v = 0; st.a = 0; } else wake(); }); io.observe(svg);
    };
    const unwire = () => { const svg = wired; if (!svg) return; wired = null; if (G) { G.destroy(); G = null; } clearTimeout(st.clickT);
      svg.removeEventListener("pointerdown", onDown, true); svg.removeEventListener("pointermove", onMove); svg.removeEventListener("pointerup", onUp); svg.removeEventListener("pointercancel", onUp);
      svg.removeEventListener("click", onClick, true); svg.removeEventListener("pointerover", onOver); svg.removeEventListener("pointerleave", onLeave); svg.removeEventListener("selectstart", onSelect); if (io) io.disconnect(); io = null; };
    const onVis = () => { if (document.hidden) { st.seen = false; cancelAnimationFrame(st.raf); st.raf = 0; st.v = 0; st.a = 0; } else { st.seen = true; wake(); } };
    document.addEventListener("visibilitychange", onVis);
    addEventListener("keydown", onKey, true);
    // a press that lets go outside the figure before it became a drag (no capture yet) still lets the ring go
    addEventListener("pointerup", onUp, true); addEventListener("pointercancel", onUp, true);
    const onRm = () => { paint(); wake(); };
    if (RMQ.addEventListener) RMQ.addEventListener("change", onRm);

    // descriptors, not Object.assign: angle and speed are live accessors
    Object.defineProperties(rot, Object.getOwnPropertyDescriptors({
      bind(b) {
        st.b = b; b.cx = +b.cx || 0; b.cy = +b.cy || 0; prep(b); wire(b.svg); b.svg.classList.add("rot-svg");
        render(0); paint(); wake(); return rot; },
      unbind() { const b = st.b;
        if (b) { b.svg.classList.remove("rot-svg", "rot-grabbing"); b.fig.forEach((f) => { if (f.t0) f.n.setAttribute("transform", f.t0); else f.n.removeAttribute("transform"); f.n.classList.remove("rot-fig"); }); }
        st.b = null; st.press = null; st.drag = false; st.holds.delete("drag"); cancelAnimationFrame(st.raf); st.raf = 0;
        // a chart unbinds and binds again within one drawing: paint once that drawing is done
        queueMicrotask(paint); return rot; },
      play() { if (reduced() || !st.b) { paint(); return rot; } st.on = true; st.glide = null; save(); paint(); kick(); return rot; },
      pause() { st.on = false; save(); paint(); wake(); return rot; },
      toggle() { return st.on && !reduced() ? rot.pause() : rot.play(); },
      // back to the reading position: the rotation stops and the figure glides home the short way
      reset() { const v0 = reduced() ? 0 : clamp(st.v, -VMAX, VMAX); st.on = false; st.v = 0; st.a = 0; st.inertia = false; st.spring = null; st.land = null; st.coast = false; save(); const d = wrap180(st.th);
        if ((Math.abs(d) < 0.05 && !v0) || reduced()) { st.th = 0; st.glide = null; render(0); paint(); return rot; }
        st.glide = { from: d, v0, t0: performance.now(), dur: clamp(260 + Math.abs(d) * 4, 300, 900) }; st.th = d; paint(); kick(); return rot; },
      hold(r) { if (!st.holds.has(r)) { st.holds.add(r); wake(); } return rot; },
      release(r) { if (st.holds.delete(r)) wake(); return rot; },
      get angle() { return st.th; }, set angle(d) { st.glide = null; st.spring = null; st.land = null; st.coast = false; st.th = ((d % 360) + 360) % 360; render(0); paint(); kick(); },
      get speed() { return st.speed; }, set speed(s) { if (SPEEDS[s]) { st.speed = s; save(); paint(); kick(); } },
      get on() { return st.on && !reduced(); },
      get running() { return !!st.raf; },
      get velocity() { return st.v; },
      // by hand: step to the next part (dir 1) or the one before (-1); the turns that put each part in front
      step(dir = 1) { return step(dir); }, settle() { settleHome(); return rot; },
      get parts() { return partTurns().slice(); }, get settling() { return st.spring != null; }, get engaged() { return !!(G && G.engaged); }, get gesture() { return G; },
      el: bar,
      destroy() { rot.unbind(); unwire(); document.removeEventListener("visibilitychange", onVis); removeEventListener("keydown", onKey, true); removeEventListener("pointerup", onUp, true); removeEventListener("pointercancel", onUp, true); if (RMQ.removeEventListener) RMQ.removeEventListener("change", onRm); if (bar) bar.remove(); LIVE.delete(rot); },
    }));
    LIVE.add(rot); watchLang(); paint();
    return rot;
  }

  root.Rotate = { attach, SPEEDS, reduced };
})(window);
