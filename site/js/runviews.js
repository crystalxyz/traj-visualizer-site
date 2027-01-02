/* "Other views of the run" on the Analysis tab: eight diagrams of one run, each answering its own question, each made by
   its own prompt (skill views/<id>.md, analyze.py analyze_view) and drawn with one slim-web-design template inside
   run-flow.html (same frame as the main flow, so the template's tokens stay out of the app's CSS). The converters below
   turn a view's JSON into its template's data; they are defensive, since the JSON comes from a model. */
'use strict';

const RunViews = (() => {
  // the order of the switch, and the template each view is drawn with
  const ORDER = ['roles'];  // the other views (checklist, funnel, decisions, beliefs, modes, calls, turns) are hidden for now
  const SHORT = { checklist: 'Task checklist', funnel: 'Requirements funnel', decisions: 'Decisions', beliefs: 'Beliefs and evidence',
    modes: 'Modes of work', roles: 'What the work was', calls: 'Calls', turns: 'Turning points' };
  // asked in the page's own words where the drawing answers something other than the view's prompt asked
  const ASKS = { roles: 'What was each piece of work for, and did it succeed?' };
  // a key for colours and frames the template's legend (statuses) does not name
  const sw = (c, dashed) => `<i style="display:inline-block;width:11px;height:11px;border-radius:3px;vertical-align:-1px;margin:0 4px 0 10px;background:${dashed ? 'transparent' : c};${dashed ? 'outline:1.5px dashed var(--ink-3, #8792a2);outline-offset:-1.5px' : ''}"></i>`;
  const KEYS = { roles: `${sw('#BDA2EC')}Checked against the task${sw('#7CCAD3')}Checked against itself${sw('', true)}Subagent, beside the lead's work at the time` };
  const arr = v => (Array.isArray(v) ? v : []);
  // steps come as [first, last] or as every step in turn
  const range = st => { st = arr(st); const last = st[st.length - 1]; return st.length ? (last !== st[0] ? `#${st[0]}–#${last}` : `#${st[0]}`) : ''; };
  const first = st => (Array.isArray(st) ? st[0] : st) || null;

  /* each converter returns { draw(w, host, onStep) → api } ; onStep(step) moves the file flow chart there */
  const C = {};

  /* the stepper words its head "Stopped at X", "Stage 3 of 8" and "67% of the plan" (with part credit for X). Here a
     requirement that is not met is not a stop, and the numbers count requirements: the head is rewritten after every
     redraw (resize, theme, a click) */
  const rewordHead = (w, host, met, total) => {
    host._mo?.disconnect();
    const put = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
    const fix = () => host.querySelectorAll('.sq-stp-head').forEach(h => {
      const b = h.querySelector('.sq-stp-hl b'), s = h.querySelector('.sq-stp-hl span'), bar = h.querySelector('.sq-meter');
      put(b, (b?.textContent || '').replace(/^Stopped at /, 'Not met: '));
      put(s, (s?.textContent || '').replace(/^Stage (?=\d+ of \d+$)/, 'Requirement ').replace('All stages done', 'All requirements met').replace(/^(\d+) stages$/, '$1 requirements'));
      put(h.querySelector('.sq-stp-pct'), `${met} of ${total}`);
      put(h.querySelector('.sq-stp-of'), 'met');
      bar?.setAttribute('aria-valuenow', Math.round((met / total) * 100));
      bar?.querySelector('i')?.style.setProperty('--p', `${(met / total) * 100}%`);
    });
    host._mo = new w.MutationObserver(fix);
    host._mo.observe(host, { childList: true, subtree: true, characterData: true });
    fix();
  };

  /* let a drawing be as tall as it needs at the panel's width, and the frame scroll. The template says how tall that is
     (data-want-h); it depends on the width only, so setting the height does not start a resize loop. mount() runs twice:
     once to measure, once at the right height, so the drawing does not open small and then grow */
  const tall = (w, host, mount) => {
    const size = api => { const h = +api.el.dataset.wantH || 0, top = api.el.clientHeight - (api.el.querySelector('.fl-view')?.clientHeight || 0);
      const next = h + top > w.innerHeight ? `${h + top}px` : '';
      if (Math.abs((parseFloat(next) || 0) - (parseFloat(host.style.height) || 0)) < 2) return false;
      host.style.height = next; return true; };
    host.classList.add('tall');
    let api = mount();
    if (size(api)) { api.destroy(); api = mount(); size(api); }
    host._mo = new w.ResizeObserver(() => w.requestAnimationFrame(() => size(api)));
    host._mo.observe(w.document.documentElement); host._mo.observe(api.el);
    return api;
  };

  /* the opposite for a long left-to-right drawing (What the work was): use the panel's full height, draw at the scale that
     height allows (never above 100 %), and make the drawing as wide as it then needs; the frame scrolls sideways.
     The drawing's own pan and zoom are off, so the wheel and the trackpad scroll the frame */
  const wide = (w, host, mount) => {
    const size = api => {
      const view = api.el.querySelector('.fl-view'), P = [...(api.positions?.() || new Map()).values()];
      if (!view || !P.length) return false;
      const x0 = Math.min(...P.map(q => q.x)), x1 = Math.max(...P.map(q => q.x + q.w));
      const y0 = Math.min(...P.map(q => q.y)), y1 = Math.max(...P.map(q => q.y + q.h + (q.foot || 0)));
      const lanes = api.layout()?.lanes, ly0 = lanes ? Math.min(y0, lanes[0].c0) : y0, ly1 = lanes ? Math.max(y1, lanes[lanes.length - 1].c1) : y1;
      const k = Math.min(1, (view.clientHeight - 44) / Math.max(1, ly1 - ly0));
      const need = Math.ceil((api.el.clientWidth - view.clientWidth) + 116 + 44 + (x1 - x0) * k + 40);
      const room = w.document.body.clientWidth - 28;   // #seq's side margins
      const next = need > room + 2 ? `${need}px` : '';
      if (Math.abs((parseFloat(next) || 0) - (parseFloat(host.style.width) || 0)) < 8) return false;
      host.style.width = next; return true;
    };
    host.classList.add('wide');
    // the lane names stay at the left edge while the frame scrolls; the cards slide under them
    const pin = () => { const l = host.querySelector('.fl-lanel'); if (l) l.style.transform = `translateX(${w.document.scrollingElement.scrollLeft}px)`; };
    w.removeEventListener('scroll', w._pinLanes); w._pinLanes = pin; w.addEventListener('scroll', pin, { passive: true });
    let api = mount();
    if (size(api)) { api.destroy(); api = mount(); }
    let last = w.innerHeight;
    host._mo = new w.ResizeObserver(() => w.requestAnimationFrame(() => {
      if (Math.abs(w.innerHeight - last) < 2) return; last = w.innerHeight;   // the height sets the scale; width follows from it
      host.style.width = ''; api.destroy(); api = mount(); if (size(api)) { api.destroy(); api = mount(); } pin();
    }));
    host._mo.observe(w.document.documentElement);
    return { get el() { return api.el; }, clear: () => api.clear?.(), destroy: () => api.destroy() };
  };

  C.checklist = d => {
    const st = s => (['done', 'blocked', 'skipped', 'current', 'upcoming'].includes(s) ? s : s === 'partial' ? 'blocked' : 'upcoming');
    const events = arr(d.requirements).map((r, i) => ({
      id: r.id || `r${i}`, title: r.title || `Requirement ${i + 1}`, status: st(r.status), reason: r.reason || undefined, step: first(r.steps),
      steps: arr(r.checks).map(c => ({ title: `${c.title}${c.step ? ` · #${c.step}` : ''}${c.how ? ` · ${c.how}` : ''}`, status: st(c.status) })),
    }));
    const open = (events.find(e => e.status === 'blocked') || {}).id;
    return { n: events.length, draw: (w, host, onStep) => {
      const api = w.Sequence.mount(host, { layout: 'stepper', replay: false, intro: false, open,
        data: { ordered: true, events }, onSelect: ev => { const e = ev && events.find(x => x.id === ev.id); if (e?.step) onStep(e.step); } });
      rewordHead(w, host, events.filter(e => e.status === 'done').length, events.length);
      return api;
    } };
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
    const edges = [...pairs].map(([k, v]) => { const [a, b] = k.split('>'); return { source: a, target: b, value: v, label: why.get(k) || undefined }; });
    // a line shows how often the move happened; its reason, a whole sentence, is in the card of the line: written on the
    // lines, the reasons stretched the drawing until it was too small to read
    return { n: nodes.length, draw: (w, host, onStep) => w.Flows.mount(host, { view: 'states', replay: false, intro: false, edgeLabels: 'value', data: { nodes, edges,
      cats: [{ id: 'st', label: 'Mode of work' }, { id: 'warn', label: 'Debugging' }] }, onSelect: n => n?.step && onStep(n.step) }) };
  };

  /* What the work was. The saved view sorts its cards by actor and tool (agent, files, shell, tests); the lanes here say what
     each card was for, in the words of "What the steps were for". A card's title decides where it starts with a clear
     verb, else the most common type of its steps (ctx.types), else its tool. Checks share one row in two colours: checked
     against the task (its tests, spec, real output, the grader) or against itself (its own tests or simulation).
     Subagents have no row of their own: their cards sit in the row of what they did, dashed, from their launch step. */
  const WORK = [['look', 'Understand'], ['decide', 'Decide'], ['write', 'Write'], ['run', 'Run'], ['check', 'Check'], ['web', 'Web'], ['user', 'User']];
  // the colour of a card: its row's, except checks, which say what they checked against
  const CATS = [['look', 'Understand'], ['decide', 'Decide'], ['write', 'Write'], ['run', 'Run'], ['check-task', 'Checked against the task'],
    ['check-self', 'Checked against itself'], ['web', 'Web'], ['user', 'User']];
  // the colors of "What the steps were for" (css/steptypes.css), plus one each for the lanes it does not have
  const WORK_COLOR = { decide: '#F0A3BC', look: '#6ACB98', write: '#F5BF62', run: '#B7C1D0', 'check-task': '#BDA2EC', 'check-self': '#7CCAD3', web: '#A9B8E8', user: '#C9B79C' };
  function workOf(card, types = []) {
    if (card.lane === 'agent' || card.lane === 'subagent') return 'decide';   // (views saved before subagents had no row)
    const title = String(card.title || '');
    if (card.lane === 'tests') return 'check';
    if (card.lane !== 'shell' && card.lane !== 'files') return card.lane;
    if (/^(re)?(write|patch|fix|add|edit|tidy|trim|cap|optimi[sz]e|speed up|implement|refactor)\b|\bfix$/i.test(title)) return 'write';
    if (/^(re)?(list|read|peek|inspect|profile|explore|sample|find|probe|look|trace)\b/i.test(title)) return 'look';
    if (/\b(full|final|first) (corpus )?run\b|^(re)?run\b/i.test(title)) return 'run';
    const st = arr(card.steps), n = {};
    for (let i = st[0]; i <= st[st.length - 1]; i++) {
      const t = { find: 'look', read: 'look' }[types[i - 1]?.type] || types[i - 1]?.type;
      if (t && t !== 'other' && !(t === 'write' && card.lane === 'shell')) n[t] = (n[t] || 0) + 1;
    }
    return Object.keys(n).sort((x, y) => n[y] - n[x])[0] || (card.lane === 'files' ? 'write' : 'run');
  }

  // what a check was checked against: the saved view says so; older views are read from the card's words
  const againstOf = c => (c.against === 'self' || c.against === 'task' ? c.against
    : /^(the )?(task'?s?( own)? tests?|verifier|grader|official|spec)\b|\b(reference|pristine|untouched|real output)\b/i.test(String(c.title || '')) ? 'task'
    : /\b(own|my|self|simulat|sanity|re-?run|regression)\b/i.test(String(c.title || '')) ? 'self' : 'task');

  C.roles = (d, ctx = {}) => {
    const cards = arr(d.cards).filter(c => c.id && c.lane).map(c => ({ ...c, by: c.by || (c.lane === 'subagent' ? 'Subagent' : null), lane: workOf(c, ctx.types) }));
    const known = new Map(WORK), laneIds = WORK.map(([id]) => id).concat(cards.map(c => c.lane).filter(l => !known.has(l)))
      .filter((l, i, all) => all.indexOf(l) === i && cards.some(c => c.lane === l));
    const catOf = c => (c.lane === 'check' ? `check-${againstOf(c)}` : c.lane);
    const cats = CATS.filter(([id]) => cards.some(c => catOf(c) === id)).concat(laneIds.filter(l => l !== 'check' && !CATS.some(([id]) => id === l)).map(l => [l, l]));
    // a run with subagents places cards by their first step, so a subagent's card stands in the column where it was
    // launched while the lead's own cards go on beside it; without subagents, cards keep their order one per column
    const subs = cards.some(c => c.by);
    // a subagent's card takes the column of the lead's first card after its launch, so the two stand side by side
    const leadStarts = cards.filter(c => !c.by).map(c => first(c.steps)).filter(x => x != null).sort((a, b) => a - b);
    const colOf = c => (c.by ? leadStarts.find(x => x > first(c.steps)) ?? first(c.steps) : first(c.steps));
    const nodes = cards.map((c, i) => ({ id: c.id, lane: c.lane, cat: catOf(c), label: c.title, kind: c.by ? 'sub' : undefined,
      sub: [c.by ? `${c.by} (subagent)` : '', range(c.steps)].filter(Boolean).join(' · ') || undefined,
      text: c.note || undefined, step: subs ? (colOf(c) ?? i) : i,
      at: first(c.steps), status: ['passed', 'failed', 'skipped'].includes(c.status) ? c.status : 'passed' }));
    const ids = new Set(nodes.map(n => n.id)), lead = nodes.filter((n, i) => !cards[i].by);
    // the lead's cards hand off in order; a subagent forks from the card that launched it and joins where its answer arrived
    const edges = lead.slice(1).map((n, i) => ({ source: lead[i].id, target: n.id }))
      .concat(cards.filter(c => c.by).flatMap(c => {
        const from = ids.has(c.launch) ? c.launch : [...lead].reverse().find(n => n.at != null && n.at <= first(c.steps))?.id;
        const to = c.returns_to === null ? null : ids.has(c.returns_to) ? c.returns_to : lead.find(n => n.at != null && n.at >= arr(c.steps)[arr(c.steps).length - 1])?.id;
        return [from && { source: from, target: c.id }, to && { source: c.id, target: to }].filter(Boolean);
      }))
      .concat(arr(d.back).filter(b => ids.has(b.from) && ids.has(b.to)).map(b => ({ source: b.from, target: b.to, label: b.label, back: true })));
    // lanes are rows and time runs left to right, like the flow chart beside it; a long run pans (drag, zoom, Fit).
    // A card shows its title and steps; its note is in the card that opens on hover
    return { n: nodes.length, draw: (w, host, onStep) => {
      host.classList.add('work');   // run-flow.html styles the cards; the template colors lane i with --series-i
      cats.forEach(([id], i) => { host.style.setProperty(`--series-${i + 1}`, WORK_COLOR[id] || '#C3CBD8'); host.style.setProperty(`--series-${i + 1}-ink`, 'var(--ink)'); });
      return wide(w, host, () => w.Flows.mount(host, { view: 'lanes', orient: 'lr', responsive: false, zoom: false, drag: false, detail: 'summary', lanePad: 7, replay: false, intro: false, byStep: subs, stagger: !subs,   // the staircase packs a lone card leftward, out of its step's column
        data: { nodes, edges, cats: cats.map(([id, label]) => ({ id, label })), lanes: laneIds.map(id => ({ id, label: known.get(id) || id })) }, onSelect: n => n?.at && onStep(n.at) }));
    } };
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
  async function mount(panel, { task, trial, onStep, onMade, secondsAt, typesOf }) {
    const body = panel.body;
    body.innerHTML = `<div data-bar style="flex:none;display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-bottom:1px solid var(--line)">
        <div data-tabs role="tablist" style="display:flex;gap:4px;flex-wrap:wrap"></div>
        <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;font-size:12.5px"><span data-q style="flex:1;min-width:16em"></span><span data-act></span></div></div>
      <iframe src="run-flow.html?v=d5297eace5" title="Other views of the run" style="flex:1;border:0;width:100%;min-height:0;background:transparent"></iframe>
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
      const host = w.document.getElementById('seq'); host._mo?.disconnect(); host.innerHTML = ''; host.className = ''; host.removeAttribute('style'); return host;
    };
    ARB.cleanup.push(() => { mo.disconnect(); try { api?.destroy?.(); } catch (e) { /* gone */ } });
    const meta = Object.fromEntries((index?.views || []).map(v => [v.id, v]));
    const have = index?.have || {};
    const ids = ORDER.filter(v => meta[v] || STATIC);
    let cur = ids.find(v => have[v]) || ids[0];
    const drawTabs = () => {
      tabs.hidden = ids.length < 2;  // one view: its title says what it is, no switch needed
      tabs.innerHTML = ids.map(v => `<button class="btn ${v === cur ? 'on' : 'ghost'}" role="tab" aria-selected="${v === cur}" data-v="${v}" style="font-size:12px;padding:3px 9px">${esc(SHORT[v] || meta[v]?.title || v)}${have[v] ? '' : ' <span class="faint">·</span>'}</button>`).join('');
      tabs.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { cur = b.dataset.v; show(); });
    };
    const button = (made, older) => (STATIC ? '' : `<button class="btn" data-gen data-tip="Ask Claude for this view with its own prompt (skill views/${esc(cur)}.md), through your local Claude Code login. Saved in analyses/views/.">${made ? (older ? 'Regenerate (prompt changed)' : 'Regenerate') : 'Generate this view'} <span class="faint">(~$0.17, 10–20 s)</span></button>`);
    async function show() {
      drawTabs();
      const m = meta[cur] || {};
      qBox.innerHTML = `<b>${esc(ASKS[cur] || m.question || SHORT[cur] || cur)}</b>${KEYS[cur] ? ` <span class="muted" style="white-space:nowrap">${KEYS[cur]}</span>` : ` <span class="muted">· ${esc(m.template || '')}</span>`}`;
      const hit = have[cur] ? await fetch(`${REPO}api/run-view?trial=${enc}&view=${cur}`).then(r => (r.ok ? r.json() : null)).catch(() => null) : null;
      act.innerHTML = button(!!hit, hit && !hit.current_prompt);
      act.querySelector('[data-gen]')?.addEventListener('click', e => generate(e.currentTarget));
      panel.setTitle(ids.length > 1 ? `Other views · ${SHORT[cur] || cur}` : (SHORT[cur] || cur));
      if (!hit) {
        clear(); frame.hidden = true; empty.hidden = false;
        empty.innerHTML = `<div class="empty-note">${STATIC ? 'This view was not made for this run.' : 'Not made for this run yet. <b>Generate this view</b> asks Claude for exactly the structure this diagram draws.'}</div>`;
        panel.setSub(''); return;
      }
      const v = C[cur]?.(hit.data || {}, { secondsAt, types: cur === 'roles' ? await typesOf?.() : undefined });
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
        onMade?.(view);
        if (body.isConnected && cur === view) show();
      } catch (err) { clearInterval(tick); btn.disabled = false; btn.textContent = 'Generate this view'; }
    }
    if (!ids.length) { frame.hidden = true; empty.hidden = false; empty.innerHTML = '<div class="empty-note">No views are defined.</div>'; return; }
    show();
  }

  return { mount, convert: C, workOf, ORDER };
})();
