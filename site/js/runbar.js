/* Run progress: one wide bar over a whole run, driven by the same clock as the flow chart and the terminal replay.
   Each block is a few steps and shows the mix of tools they used, in the colors of "What the steps did, by tool"
   (js/toolkinds.js, css/steptypes.css). The dots above are the key moments of the saved "Turning points" view, when
   the run has one: helped, hurt or no effect, a star on the decisive step. Drag, click a dot, or use the arrow keys. */
'use strict';

function RunBar(container, { parsed, player, moments = [] }) {
  const N = parsed.steps.length, BLOCK = 14, DOT = 17;   // the smallest block, and the least room between two dots, in pixels
  const types = ToolKinds.STEP_KINDS, kinds = ToolKinds.stepKinds(parsed.steps).map(k => k.type);
  const label = Object.fromEntries(types.map(t => [t.id, t.label]));
  const EFFECT = { hurt: 'Hurt', helped: 'Helped', neutral: 'No effect' };
  const effect = m => (EFFECT[m.effect] ? m.effect : 'neutral');
  const tidy = list => (list || []).filter(m => m.step >= 1 && m.step <= N).sort((a, b) => a.step - b.step);
  const at = s => (s - .5) / N * 100;
  let marks = tidy(moments), shown = 0;

  container.innerHTML = `<div class="runbar">
    <div class="rb-top"><button type="button" class="rb-play"></button><b class="num"></b><span class="rb-cap"></span></div>
    <div class="rb-rail"></div>
    <div class="rb-bar" role="slider" tabindex="0" aria-label="Step" aria-valuemin="1" aria-valuemax="${N}"><svg aria-hidden="true"></svg><i class="rb-head"></i></div>
    <div class="rb-ends"><span>Step 1</span><span>${fmt.num(N)}</span></div>
    <div class="rb-key"></div></div>`;
  const $$ = s => container.querySelector(s);
  const bar = $$('.rb-bar'), rail = $$('.rb-rail'), play = $$('.rb-play'), head = $$('.rb-head');
  const go = s => { player.pause(); player.seek(Math.max(1, Math.min(N, Math.round(s)))); };

  function draw() {
    const W = Math.max(200, bar.clientWidth), H = 34, size = Math.ceil(N / Math.floor(W / BLOCK));
    let svg = '';
    for (let a = 0, z; a < N; a = z) {
      z = a + size + size / 2 > N ? N : a + size;   // a short rest joins the last block
      const x = a / N * W, w = Math.max(1, (z - a) / N * W - 1.5), part = kinds.slice(a, z), mix = [];
      let y = H;
      for (const t of types) {
        const n = part.filter(k => k === t.id).length, h = n / part.length * H;
        if (!n) continue;
        y -= h; mix.push(`${t.label} ${n}`);
        svg += `<rect class="st-${t.id}" x="${x.toFixed(1)}" y="${y.toFixed(2)}" width="${w.toFixed(1)}" height="${h.toFixed(2)}"/>`;
      }
      svg += `<rect class="rb-hit" x="${x.toFixed(1)}" y="0" width="${(w + 1.5).toFixed(1)}" height="${H}" data-tip="${esc(`${z - a > 1 ? `Steps ${a + 1}–${z}` : `Step ${z}`}: ${mix.join(', ')}`)}"/>`;
    }
    const el = bar.querySelector('svg');
    el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.innerHTML = svg;

    // dots that would overlap become one with a count; the decisive step always keeps its own
    const groups = [];
    for (const m of marks) {
      const g = groups[groups.length - 1];
      if (g && !m.decisive && !g[0].decisive && (m.step - g[0].step) / N * W < DOT) g.push(m); else groups.push([m]);
    }
    rail.innerHTML = groups.map((g, i) => {
      const e = ['hurt', 'helped', 'neutral'].find(k => g.some(m => effect(m) === k));
      const tip = g.map(m => `Step ${m.step}: ${m.title}`).join('\n');
      return `<button type="button" data-g="${i}" class="rb-${e}${g[0].decisive ? ' rb-star' : ''}" style="left:${at(g[0].step)}%" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${g[0].decisive ? '★' : g.length > 1 ? g.length : ''}</button>`;
    }).join('');
    // a dot for several moments goes through them, one click each
    rail.querySelectorAll('button').forEach(b => b.onclick = () => { const g = groups[+b.dataset.g]; go(g[(g.findIndex(m => m.step === shown) + 1) % g.length].step); });
    rail.hidden = !marks.length;

    const used = types.filter(t => kinds.includes(t.id)), eff = Object.keys(EFFECT).filter(k => marks.some(m => effect(m) === k));
    $$('.rb-key').innerHTML = used.map(t => `<span class="st-${t.id}"><i></i>${t.label}</span>`).join('')
      + eff.map(k => `<span><i class="rb-${k}"></i>${EFFECT[k]}</span>`).join('') + (marks.some(m => m.decisive) ? '<span>★ Decisive step</span>' : '');
  }

  function show() {
    const s = Math.floor(player.head), st = parsed.steps[s - 1];
    head.style.left = `${Math.max(at(1), Math.min(at(N), at(player.head)))}%`;
    if (s === shown || !st) return;
    shown = s;
    const m = marks.find(x => x.step === s), text = m ? `${m.decisive ? 'Decisive step: ' : ''}${m.title}` : [label[kinds[s - 1]], ToolKinds.toolsOf(st)].filter(Boolean).join(' · ');
    $$('.rb-top b').textContent = `Step ${fmt.num(s)} / ${fmt.num(N)}`;
    $$('.rb-cap').textContent = text; $$('.rb-cap').title = text;
    bar.setAttribute('aria-valuenow', s); bar.setAttribute('aria-valuetext', `Step ${s}: ${text}`);
  }
  function playing() {
    play.textContent = player.playing ? '⏸' : '▶';
    play.setAttribute('aria-label', player.playing ? 'Pause' : 'Play the run');
  }

  let want = 0, frame = 0;
  const drag = e => {
    const r = bar.getBoundingClientRect();
    want = (e.clientX - r.left) / r.width * N + .5;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; go(want); });
  };
  bar.onpointerdown = e => { if (e.button) return; bar.setPointerCapture(e.pointerId); bar.onpointermove = drag; drag(e); };
  bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; };
  bar.onkeydown = e => {
    const to = { ArrowLeft: shown - 1, ArrowRight: shown + 1, Home: 1, End: N }[e.key];
    if (to != null) { e.preventDefault(); go(to); }
  };
  play.onclick = () => player.toggle();
  const off = player.on(() => { show(); playing(); });
  draw(); show(); playing();
  return {
    draw,
    setMoments(list) { marks = tidy(list); shown = 0; draw(); show(); },
    destroy() { off(); cancelAnimationFrame(frame); },
  };
}
