/* "Other views of the run" on the Analysis tab: eight diagrams of one run, each answering its own question, each made by
   its own prompt (skill views/<id>.md, analyze.py analyze_view) and drawn with one slim-web-design template inside
   run-flow.html (same frame as the main flow, so the template's tokens stay out of the app's CSS). The converters below
   turn a view's JSON into its template's data; they are defensive, since the JSON comes from a model. */
'use strict';

const RunViews = (() => {
  // the order of the switch, and the template each view is drawn with
  const ORDER = ['checklist', 'funnel', 'decisions', 'beliefs', 'modes', 'roles', 'calls', 'turns'];
  const SHORT = { checklist: 'Task checklist', funnel: 'Requirements funnel', decisions: 'Decisions', beliefs: 'Beliefs and evidence',
    modes: 'Modes of work', roles: 'Who did what', calls: 'Calls', turns: 'Turning points' };
  const arr = v => (Array.isArray(v) ? v : []);
  const range = st => { st = arr(st); return st.length ? (st[1] && st[1] !== st[0] ? `#${st[0]}–#${st[1]}` : `#${st[0]}`) : ''; };
  const first = st => (Array.isArray(st) ? st[0] : st) || null;

  /* each converter returns { draw(w, host, onStep) → api } ; onStep(step) moves the file flow chart there */
  const C = {};

  C.checklist = d => {
    const st = s => (['done', 'blocked', 'skipped', 'current', 'upcoming'].includes(s) ? s : s === 'partial' ? 'blocked' : 'upcoming');
    const events = arr(d.requirements).map((r, i) => ({
      id: r.id || `r${i}`, title: r.title || `Requirement ${i + 1}`, status: st(r.status), reason: r.reason || undefined, step: first(r.steps),
      steps: arr(r.checks).map(c => ({ title: `${c.title}${c.step ? ` · #${c.step}` : ''}${c.how ? ` · ${c.how}` : ''}`, status: st(c.status) })),
    }));
    const open = (events.find(e => e.status === 'blocked') || {}).id;
    return { n: events.length, draw: (w, host, onStep) => w.Sequence.mount(host, { layout: 'stepper', replay: false, intro: false, open,
      data: { ordered: true, events }, onSelect: ev => { const e = ev && events.find(x => x.id === ev.id); if (e?.step) onStep(e.step); } }) };
  };

  C.funnel = d => {
    const S = arr(d.stages);
    const nodes = S.map((s, i) => ({ id: s.id || `s${i}`, label: s.title || s.id, sub: s.note || undefined, in: s.in, out: i === S.length - 1 ? undefined : s.out,
      cat: i === S.length - 1 ? 'out' : 'st', reasons: arr(s.reasons).map(r => ({ label: `${r.label}${r.steps?.length ? ` (${range(r.steps)})` : ''}`, n: r.n })),
      step: first(arr(s.reasons)[0]?.steps) }));
    nodes.length && (nodes[nodes.length - 1].in = S[S.length - 1].out ?? S[S.length - 1].in);
    const edges = nodes.slice(1).map((n, i) => ({ source: nodes[i].id, target: n.id, value: S[i].out }));
    return { n: nodes.length, draw: (w, host, onStep) => w.Flows.mount(host, { view: 'stages', replay: false, intro: false, data: { nodes, edges,
      cats: [{ id: 'st', label: 'Stage' }, { id: 'out', label: 'Passed the grader' }] }, onSelect: n => n?.step && onStep(n.step) }) };
  };

  C.decisions = d => {
    const Q = arr(d.questions), O = arr(d.outcomes);
    const nodes = [
      ...Q.map(q => ({ id: q.id, label: q.title, kind: 'question', cat: 'q', sub: q.step ? `#${q.step}` : undefined, step: q.step })),
      ...O.map(o => ({ id: o.id, label: o.title, kind: 'outcome', cat: 'o', verdict: ['accept', 'reject', 'revise'].includes(o.verdict) ? o.verdict : undefined,
        sub: [o.step ? `#${o.step}` : '', o.inferred ? 'inferred' : ''].filter(Boolean).join(' · ') || undefined, step: o.step })),
    ];
    const ids = new Set(nodes.map(n => n.id)), edges = [];
    Q.forEach(q => arr(q.options).forEach((op, j) => {
      let target = op.next || op.outcome;
      if (!ids.has(target)) { target = `${q.id}-x${j}`; nodes.push({ id: target, label: 'Not followed up', kind: 'outcome', cat: 'o' }); ids.add(target); }
      edges.push({ source: q.id, target, label: `${op.label}${op.taken ? ' · taken' : ''}`, tentative: op.tried === false });
    }));
    return { n: Q.length, draw: (w, host, onStep) => w.Flows.mount(host, { view: 'decision', replay: false, intro: false, data: { nodes, edges,
      cats: [{ id: 'q', label: 'Decision' }, { id: 'o', label: 'Where it led' }] }, onSelect: n => n?.step && onStep(n.step) }) };
  };

  C.beliefs = d => {
    const ST = { held: 'passed', refuted: 'failed', unknown: 'pending' };
    const nodes = arr(d.nodes).map(n => ({
      id: n.id, label: n.title, cat: ['belief', 'evidence', 'action'].includes(n.kind) ? n.kind : 'evidence', step: n.step,
      sub: [n.step ? `#${n.step}` : '', n.kind === 'belief' && n.status === 'refuted' ? (n.noticed ? 'noticed' : 'never noticed') : '', n.ignored ? 'ignored' : ''].filter(Boolean).join(' · ') || undefined,
      status: n.kind === 'belief' ? ST[n.status] || 'pending' : n.ignored ? 'blocked' : undefined,
    }));
    const ids = new Set(nodes.map(n => n.id));
    const edges = arr(d.edges).filter(e => ids.has(e.from) && ids.has(e.to))
      .map(e => ({ source: e.from, target: e.to, label: e.rel, kind: e.rel, tentative: e.rel === 'revised' }));
    return { n: nodes.length, draw: (w, host, onStep) => w.Flows.mount(host, { view: 'dag', replay: false, intro: false, edgeLabels: 'label',
      statusLabels: { passed: 'Held', failed: 'Refuted', pending: 'Unclear', blocked: 'Ignored' },
      data: { nodes, edges, cats: [{ id: 'belief', label: 'Belief' }, { id: 'evidence', label: 'Evidence' }, { id: 'action', label: 'Action' }],
        kinds: { supports: { label: 'supports' }, refutes: { label: 'refutes', color: 'var(--v-reject)' }, 'led-to': { label: 'led to' }, revised: { label: 'revised', tentative: true } } },
      onSelect: n => n?.step && onStep(n.step) }) };
  };

  C.modes = d => {
    const seg = arr(d.segments).filter(s => s.mode && arr(s.steps).length);
    const title = id => (arr(d.modes).find(m => m.id === id)?.title) || id.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
    const count = {}, firstAt = {};
    seg.forEach(s => { count[s.mode] = (count[s.mode] || 0) + (s.steps[1] ?? s.steps[0]) - s.steps[0] + 1; firstAt[s.mode] ??= s.steps[0]; });
    const nodes = Object.keys(count).map(m => ({ id: m, label: title(m), count: count[m], sub: `${count[m]} steps`, cat: m === 'debug' ? 'warn' : 'st', step: firstAt[m] }));
    if (seg.length) { nodes.find(n => n.id === seg[0].mode).initial = true; nodes.find(n => n.id === seg[seg.length - 1].mode).final = true; }
    const pairs = new Map();
    seg.slice(1).forEach((s, i) => { const k = `${seg[i].mode}>${s.mode}`; pairs.set(k, (pairs.get(k) || 0) + 1); });
    const why = new Map(arr(d.moves).map(m => [`${m.from}>${m.to}`, m.why]));
    const edges = [...pairs].map(([k, v]) => { const [a, b] = k.split('>'); return { source: a, target: b, value: v, label: why.get(k) ? `${v}× · ${why.get(k)}` : undefined }; });
    return { n: nodes.length, draw: (w, host, onStep) => w.Flows.mount(host, { view: 'states', replay: false, intro: false, edgeLabels: 'both', data: { nodes, edges,
      cats: [{ id: 'st', label: 'Mode of work' }, { id: 'warn', label: 'Debugging' }] }, onSelect: n => n?.step && onStep(n.step) }) };
  };

  C.roles = d => {
    const LANE = { agent: 'Agent', shell: 'Shell', files: 'Files', tests: 'Tests', subagent: 'Sub-agent', web: 'Web', user: 'User' };
    const cards = arr(d.cards).filter(c => c.id && c.lane);
    const laneIds = [...new Set([...arr(d.lanes), ...cards.map(c => c.lane)])].filter(l => cards.some(c => c.lane === l));
    const nodes = cards.map((c, i) => ({ id: c.id, lane: c.lane, cat: c.lane, label: c.title, sub: range(c.steps) || undefined, text: c.note || undefined, step: i,
      at: first(c.steps), status: ['passed', 'failed', 'skipped'].includes(c.status) ? c.status : 'passed' }));
    const ids = new Set(nodes.map(n => n.id));
    const edges = nodes.slice(1).map((n, i) => ({ source: nodes[i].id, target: n.id }))
      .concat(arr(d.back).filter(b => ids.has(b.from) && ids.has(b.to)).map(b => ({ source: b.from, target: b.to, label: b.label, back: true })));
    return { n: nodes.length, draw: (w, host, onStep) => w.Flows.mount(host, { view: 'lanes', replay: false, intro: false, smallK: 1, data: { nodes, edges,
      lanes: laneIds.map(id => ({ id, label: LANE[id] || id })) }, onSelect: n => n?.at && onStep(n.at) }) };
  };

  C.calls = (d, ctx = {}) => {
    const actors = arr(d.actors).map(a => ({ id: a.id, label: a.title || a.id }));
    const ids = new Set(actors.map(a => a.id));
    const messages = arr(d.messages).filter(m => ids.has(m.from) && ids.has(m.to)).map((m, i) => ({
      // t is real time (seconds since the run started, from the step's timestamp); the step number goes in the label
      from: m.from, to: m.to, kind: ['call', 'return', 'error'].includes(m.kind) ? m.kind : 'call', dur: m.dur ?? null, t: ctx.secondsAt?.(m.step) ?? i,
      label: `${m.step && m.kind === 'call' ? `#${m.step} ` : ''}${m.label}${m.repeat > 1 ? ` × ${m.repeat}` : ''}${m.ignored ? ' · ignored' : ''}`,
      text: [m.step ? `Step #${m.step}` : '', m.note || ''].filter(Boolean).join(' · ') || undefined,
    }));
    return { n: messages.length, draw: (w, host) => {
      // template bug: flows.js sets Flows.fmtDur only inside Flows.mount, and flows-seq.js needs it, so a sequence drawn
      // first in a frame fails; one throwaway mount defines it (the template itself is never edited here)
      if (!w.Flows.fmtDur) { const tmp = w.document.createElement('div'); tmp.style.cssText = 'position:absolute;left:-9999px;width:200px;height:100px;display:flex';
        w.document.body.appendChild(tmp); try { w.Flows.mount(tmp, { view: 'dag', data: { nodes: [{ id: 'a', label: 'a' }], edges: [] } })?.destroy?.(); } finally { tmp.remove(); } }
      return w.Flows.sequence(host, { data: { actors, messages }, replay: false, intro: false });
    } };
  };

  C.turns = d => {
    const KIND = { insight: 'Insight', mistake: 'Mistake', 'missed-signal': 'Missed signal', fix: 'Fix', check: 'Check', claim: 'Claim', stall: 'Stall' };
    const ms = arr(d.moments).filter(m => m.step).sort((a, b) => a.step - b.step);
    const events = ms.map((m, i) => ({
      id: `m${i}`, t: m.step, step: m.step, cat: KIND[m.kind] ? m.kind : 'insight', weight: m.decisive ? 3 : m.effect === 'hurt' ? 2 : 1,
      title: `${m.decisive ? 'Decisive: ' : ''}${m.title}`,
      text: [m.before && m.after ? `${m.before} → ${m.after}` : m.before || m.after, m.quote ? `“${m.quote}”` : ''].filter(Boolean).join('\n'),
      meta: { Step: `#${m.step}`, Effect: m.effect || 'neutral' },
      ...(m.effect === 'hurt' && m.decisive ? { status: 'blocked', reason: m.after || '' } : {}),
    }));
    const used = new Set(events.map(e => e.cat));
    return { n: events.length, draw: (w, host, onStep) => w.Sequence.mount(host, { layout: 'spine', replay: false, intro: false, legend: true,
      data: { ordered: true, ordinal: true, events, categories: Object.keys(KIND).filter(k => used.has(k)).map(k => ({ id: k, label: KIND[k] })) },
      onSelect: ev => { const e = ev && events.find(x => x.id === ev.id); if (e) onStep(e.step); } }) };
  };

  /* the panel: a switch of views, the view's question and summary, a Generate button (local server only), the frame */
  async function mount(panel, { task, trial, onStep, secondsAt }) {
    const body = panel.body;
    body.innerHTML = `<div data-bar style="flex:none;display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-bottom:1px solid var(--line)">
        <div data-tabs role="tablist" style="display:flex;gap:4px;flex-wrap:wrap"></div>
        <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;font-size:12.5px"><span data-q style="flex:1;min-width:16em"></span><span data-act></span></div></div>
      <iframe src="run-flow.html" title="Other views of the run" style="flex:1;border:0;width:100%;min-height:0;background:transparent"></iframe>
      <div data-empty hidden style="flex:1;min-height:0;overflow:auto;padding:16px 14px"></div>`;
    const frame = body.querySelector('iframe'), tabs = body.querySelector('[data-tabs]'), qBox = body.querySelector('[data-q]'),
      act = body.querySelector('[data-act]'), empty = body.querySelector('[data-empty]');
    const enc = encodeURIComponent(trial.id);
    const [index, w] = await Promise.all([
      fetch(`${REPO}api/run-view?trial=${enc}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
      new Promise(res => frame.addEventListener('load', () => res(frame.contentWindow), { once: true })),
    ]);
    const html = w.document.documentElement, sync = () => { html.dataset.theme = currentTheme(); };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    let api = null;
    const clear = () => {
      try { api?.clear?.(); api?.destroy?.(); } catch (e) { /* first */ }
      api = null;
      w.document.querySelectorAll('.ch-pin-x').forEach(x => x.click());
      w.document.querySelectorAll('.ch-pincard').forEach(n => n.remove());
      const host = w.document.getElementById('seq'); host.innerHTML = ''; host.className = ''; return host;
    };
    ARB.cleanup.push(() => { mo.disconnect(); try { api?.destroy?.(); } catch (e) { /* gone */ } });
    const meta = Object.fromEntries((index?.views || []).map(v => [v.id, v]));
    const have = index?.have || {};
    const ids = ORDER.filter(v => meta[v] || STATIC).concat((index?.views || []).map(v => v.id).filter(v => !ORDER.includes(v)));
    let cur = ids.find(v => have[v]) || ids[0];
    const drawTabs = () => {
      tabs.innerHTML = ids.map(v => `<button class="btn ${v === cur ? '' : 'ghost'}" role="tab" aria-selected="${v === cur}" data-v="${v}" style="font-size:12px;padding:3px 9px">${esc(SHORT[v] || meta[v]?.title || v)}${have[v] ? '' : ' <span class="faint">·</span>'}</button>`).join('');
      tabs.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { cur = b.dataset.v; show(); });
    };
    const button = (made, older) => (STATIC ? '' : `<button class="btn" data-gen data-tip="Ask Claude for this view with its own prompt (skill views/${esc(cur)}.md), through your local Claude Code login. Saved in analyses/views/.">${made ? (older ? 'Regenerate (prompt changed)' : 'Regenerate') : 'Generate this view'} <span class="faint">(~$0.17, 10–20 s)</span></button>`);
    async function show() {
      drawTabs();
      const m = meta[cur] || {};
      qBox.innerHTML = `<b>${esc(m.question || SHORT[cur] || cur)}</b> <span class="muted">· ${esc(m.template || '')}</span>`;
      const hit = have[cur] ? await fetch(`${REPO}api/run-view?trial=${enc}&view=${cur}`).then(r => (r.ok ? r.json() : null)).catch(() => null) : null;
      act.innerHTML = button(!!hit, hit && !hit.current_prompt);
      act.querySelector('[data-gen]')?.addEventListener('click', e => generate(e.currentTarget));
      panel.setTitle(`Other views · ${SHORT[cur] || cur}`);
      if (!hit) {
        clear(); frame.hidden = true; empty.hidden = false;
        empty.innerHTML = `<div class="empty-note">${STATIC ? 'This view was not made for this run.' : 'Not made for this run yet. <b>Generate this view</b> asks Claude for exactly the structure this diagram draws.'}</div>`;
        panel.setSub(''); return;
      }
      const v = C[cur]?.(hit.data || {}, { secondsAt });
      panel.setSub(`${hit.data?.summary ? esc(hit.data.summary) + ' · ' : ''}${esc(hit.model || '')} ${esc(hit.effort || '')}${hit.current_prompt ? '' : ' · <b>made with an older prompt</b>'}`);
      if (!v || !v.n) { clear(); frame.hidden = true; empty.hidden = false; empty.innerHTML = '<div class="empty-note">The saved view has nothing to draw; regenerate it.</div>'; return; }
      frame.hidden = false; empty.hidden = true;
      const host = clear();
      try { api = v.draw(w, host, onStep); } catch (err) {
        frame.hidden = true; empty.hidden = false; empty.innerHTML = `<div class="empty-note">Could not draw this view: ${esc(err.message)}</div>`;
      }
    }
    async function generate(btn) {
      const t0 = Date.now(), view = cur; btn.disabled = true;
      const tick = setInterval(() => { btn.textContent = `Generating… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
      try {
        const res = await fetch(`${REPO}api/run-view`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, trial: trial.id, view, force: true }) });
        const data = await res.json().catch(() => ({}));
        clearInterval(tick);
        if (!res.ok) { btn.disabled = false; btn.textContent = 'Generate this view'; qBox.insertAdjacentHTML('beforeend', ` <span class="muted">· failed: ${esc(data.error || 'HTTP ' + res.status)}</span>`); return; }
        have[view] = { current_prompt: true };
        if (body.isConnected && cur === view) show();
      } catch (err) { clearInterval(tick); btn.disabled = false; btn.textContent = 'Generate this view'; }
    }
    if (!ids.length) { frame.hidden = true; empty.hidden = false; empty.innerHTML = '<div class="empty-note">No views are defined.</div>'; return; }
    show();
  }

  return { mount, convert: C, ORDER };
})();
