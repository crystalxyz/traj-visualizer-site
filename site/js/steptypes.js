/* "What the steps were for" on the Analysis tab: one square per step, in a row per type (find, read, write, run, check,
   other), all in the order of the run, or their share as a donut. The types come from Traj.stepTypes: rules on the tool calls, plus the run's saved
   "Modes of work" view when there is one. */
'use strict';

const StepTypes = (() => {
  const T = Traj.STEP_TYPES;

  /* the run's saved "Modes of work" view as { step: mode }, or null when it was not made */
  async function loadModes(trial) {
    const url = `${REPO}api/run-view?trial=${encodeURIComponent(trial.id)}`;
    const get = u => fetch(u).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const index = await get(url);
    return index?.have?.modes ? Traj.modesByStep((await get(`${url}&view=modes`))?.data) : null;
  }

  /* what a step did, in one line: the analysis' note, the agent's own words, or the command */
  function about(step, note) {
    const c = step.calls[0], line = t => String(t || '').trim().split('\n')[0];
    return (note || line(step.message) || (c ? `${c.tool} ${line(c.label)}` : step.source)).slice(0, 180);
  }

  /* panel: board panel API; parsed: Traj.parse result; notes: { step: text }; player: the flow chart's playhead.
     scheme (optional): other types for the squares, { key, types: [{ id, label, note, tip }], classify(steps), sub, tools(step) };
     without it, the types are what the steps were for (Traj.STEP_TYPES) */
  function mount(panel, { trial, parsed, notes, player, onStep, scheme }) {
    const T = scheme?.types || Traj.STEP_TYPES, orderKey = scheme?.key || 'arb.steptypes';
    let modes = null, types = [];
    const body = panel.body, N = parsed.steps.length;
    const square = i => {
      const t = T.find(x => x.id === types[i].type);
      const tools = scheme?.tools?.(parsed.steps[i]);   // the exact tools the step called (the by-tool scheme)
      return `<button class="st-sq st-${t.id}" data-step="${i + 1}" aria-label="Step ${i + 1}, ${t.label}${tools ? `, ${tools}` : ''}" data-tip="${esc(`Step ${i + 1} · ${t.label}${tools ? ` · ${tools}` : ''}\n${about(parsed.steps[i], notes?.[i + 1])}`)}">${i + 1}</button>`;
    };
    const mark = head => {
      body.querySelector('.st-sq.now')?.classList.remove('now');
      body.querySelector(`.st-sq[data-step="${Math.floor(head)}"]`)?.classList.add('now');
    };
    function draw() {
      const order = ['order', 'share'].includes(store.get(orderKey, 'type')) ? store.get(orderKey, 'type') : 'type';
      const by = new Map(T.map(t => [t.id, []]));
      types.forEach((x, i) => by.get(x.type).push(i));
      const pct = n => `${Math.round((n / N) * 100)}%`;
      const shown = scheme ? T.filter(t => by.get(t.id).length) : T;   // the tool kinds: only those the run used
      body.innerHTML = `<div class="st${order === 'share' ? ' st-share' : ''}">
        <div class="st-bar"><div class="seg small" role="group" aria-label="How to arrange the steps">
          <button data-order="type" aria-pressed="${order === 'type'}">By type</button>
          <button data-order="order" aria-pressed="${order === 'order'}">In run order</button>
          <button data-order="share" aria-pressed="${order === 'share'}">Share</button></div>
          <span class="muted">${order === 'share' ? `Share of the ${N} steps by type. Hover a slice for its count.` : 'Each square is a step. Click one to go to it.'}</span></div>
        ${order === 'share'
          ? `<div class="st-donut"><iframe src="run-flow.html?v=d5297eace5" title="Share of steps by type"></iframe></div>`
          : order === 'type'
          ? `<div class="st-rows">${shown.map(t => { const own = by.get(t.id); return `<div class="st-name" data-tip="${esc(t.tip)}"><b>${t.label}</b><span>${esc(t.note)}</span></div>
              <div class="st-cells">${own.length ? own.map(square).join('') : '<span class="faint">none</span>'}</div>
              <div class="st-n"><b>${own.length}</b><span>${pct(own.length)}</span></div>`; }).join('')}</div>`
          : `<div class="st-key">${shown.map(t => `<span data-tip="${esc(t.tip)}"><i class="st-${t.id}"></i>${t.label} <b>${by.get(t.id).length}</b></span>`).join('')}</div>
             <div class="st-cells">${types.map((x, i) => square(i)).join('')}</div>`}</div>`;
      body.querySelectorAll('[data-order]').forEach(b => b.onclick = () => { store.set(orderKey, b.dataset.order); draw(); body.querySelector(`[data-order="${b.dataset.order}"]`).focus(); });
      if (order === 'share') donut(body.querySelector('.st-donut iframe'), shown.map(t => ({ id: t.id, label: t.label, value: by.get(t.id).length })));
      mark(player?.head ?? N);
    }
    /* the share view: the shared Charts donut (in run-flow.html, where the chart templates load), each slice in its
       squares' colour for the current theme; the theme switch redraws it */
    function donut(frame, parts) {
      const colorOf = id => { const p = document.createElement('i'); p.className = `st-${id}`; p.hidden = true; body.appendChild(p);
        const c = getComputedStyle(p).getPropertyValue('--c').trim(); p.remove(); return c || undefined; };
      frame.addEventListener('load', () => {
        const w = frame.contentWindow;
        w.document.documentElement.dataset.theme = document.documentElement.dataset.theme || '';
        // past six kinds the smallest join one "Other" slice that names them (merged here, so the chart adds no note)
        const used = parts.filter(p => p.value).sort((a, b) => b.value - a.value), keep = used.length > 6 ? used.slice(0, 5) : used, rest = used.slice(keep.length);
        const data = keep.map(p => ({ label: p.label, value: p.value, color: colorOf(p.id) }));
        if (rest.length) data.push({ label: `Other (${rest.map(p => p.label).join(', ')})`, value: rest.reduce((a, p) => a + p.value, 0), color: colorOf('other') });
        w.Charts.mount(w.document.getElementById('seq'), { type: 'donut', maxParts: 12, labels: 'outside', data });
      });
    }
    new MutationObserver((_, mo) => { if (!body.isConnected) return mo.disconnect(); if (body.querySelector('.st-share')) draw(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    function classify() {
      if (scheme) { types = scheme.classify(parsed.steps); panel.setSub(scheme.sub); draw(); return; }
      types = Traj.stepTypes(parsed.steps, modes);
      panel.setSub(`${N} steps · ${modes ? 'sorted by rules and the AI view <b>Modes of work</b>' : 'sorted by rules only, so <b>less exact</b>: the view Modes of work was not made for this run'}`);
      draw();
    }
    body.onclick = e => { const s = e.target.closest('[data-step]'); if (s) onStep(+s.dataset.step); };
    player?.on(head => body.isConnected && mark(head));
    const reload = async () => { modes = scheme ? null : await loadModes(trial); if (body.isConnected) classify(); };
    return { ready: reload(), reload };
  }

  /* the type of every step ([{ type, by }]), for the views that group steps the same way */
  const typesOf = async (trial, parsed) => Traj.stepTypes(parsed.steps, await loadModes(trial));

  return { mount, typesOf };
})();
