/* Analysis tab: one run of the task, no A / B. Left, the run's high-level flow as an ordered sequence of phases
   (explore, plan, edit, run tests, ...) with the saved analysis's key moments as milestones, drawn by the
   slim-web-design `sequence/` template (structures.md §6.4) inside run-flow.html. Right, the file flow chart of the
   same run. One replay clock: clicking a phase or moment moves the flow chart there, and the flow chart's playhead
   marks the phase it is in. Phases are grouped from the tool calls by Traj.kindOf, so they are inferred. */
'use strict';

const AnalysisPage = (() => {
  const PHASE = {
    task: { label: 'Read the task' },
    explore: { label: 'Explore' },
    plan: { label: 'Plan' },
    edit: { label: 'Edit files' },
    test: { label: 'Run tests' },
    run: { label: 'Run commands' },
    finish: { label: 'Final message' },
    think: { label: 'Reasoning' },
    wrong: { label: 'On a wrong branch' },
    moment: { label: 'Key moment' },
  };
  const MOMENT = { mistake: 'Mistake', 'missed-signal': 'Missed signal', 'false-claim': 'False claim', good: 'Good move', 'task-issue': 'Task issue' };
  const TEST_CMD = /\b(pytest|unittest|tests?\b|verify|check(er)?\b|npm (run )?test|go test|cargo test|make (test|check)|jest|vitest|mocha|ctest)/i;
  const MAX_PHASES = 28;

  const short = (p, n = 3) => {
    const names = [...new Set(p)].map(x => x.split('/').filter(Boolean).pop() || x);
    return names.slice(0, n).join(', ') + (names.length > n ? ` and ${names.length - n} more` : '');
  };

  /* step kind → phase; a "say" step (reasoning or a reply between tool calls) belongs to the phase around it */
  function phaseOf(step, isLast) {
    const k = Traj.kindOf(step);
    if (k === 'user' || k === 'system') return 'task';
    if (k === 'read' || k === 'search') return 'explore';
    if (k === 'plan' || k === 'delegate') return 'plan';
    if (k === 'change') return 'edit';
    if (k === 'run') return step.calls.some(c => TEST_CMD.test(c.command || c.label || '')) ? 'test' : 'run';
    return isLast ? 'finish' : null;
  }

  function phases(parsed) {
    const steps = parsed.steps, out = [];
    steps.forEach((s, i) => {
      const n = i + 1, ph = phaseOf(s, i === steps.length - 1) || out[out.length - 1]?.phase || 'explore';
      const last = out[out.length - 1];
      if (last && last.phase === ph) { last.to = n; last.steps.push(s); } else out.push({ phase: ph, from: n, to: n, steps: [s] });
    });
    // too many short phases to read: fold one-step phases into the one before, then repeat
    while (out.length > MAX_PHASES) {
      const i = out.findIndex((p, j) => j > 0 && p.to === p.from);
      if (i < 0) break;
      const prev = out[i - 1];
      prev.to = out[i].to; prev.steps.push(...out[i].steps); out.splice(i, 1);
      if (out[i] && out[i].phase === prev.phase) { prev.to = out[i].to; prev.steps.push(...out[i].steps); out.splice(i, 1); }
    }
    return out;
  }

  function describe(p) {
    const calls = p.steps.flatMap(s => s.calls), failed = calls.filter(c => c.failed).length;
    const reads = calls.flatMap(c => c.reads), writes = calls.flatMap(c => c.writes.map(w => w.path));
    const cmds = calls.map(c => (c.command || '').trim()).filter(Boolean);
    let text = '';
    if (p.phase === 'explore' && reads.length) text = `Read ${short(reads)}`;
    else if (p.phase === 'edit' && writes.length) text = `Wrote ${short(writes)}`;
    else if ((p.phase === 'run' || p.phase === 'test') && cmds.length) text = cmds[0].split('\n')[0].slice(0, 90) + (cmds.length > 1 ? ` (and ${cmds.length - 1} more commands)` : '');
    else if (p.phase === 'finish' || p.phase === 'task') text = (p.steps[0].message || '').toString().split('\n').find(l => l.trim())?.slice(0, 120) || '';
    if (failed) text += `${text ? ' · ' : ''}${failed} failed ${failed === 1 ? 'call' : 'calls'}`;
    return text;
  }

  /* the sequence's data: phases in step order, the analysis's key moments placed where they happened */
  function toSequence(parsed, moments) {
    const ps = phases(parsed), total = parsed.steps.length, items = [];
    ps.forEach((p, i) => items.push({
      key: p.from, ev: {
        id: `p${i}`, t: p.from, cat: p.phase, step: p.from,
        title: p.to > p.from ? `${PHASE[p.phase].label} · ${p.to - p.from + 1} steps` : PHASE[p.phase].label,   // the step number is shown under the station
        text: describe(p), weight: (p.to - p.from + 1) >= total * 0.15 ? 2 : 1,
        meta: { Steps: p.from === p.to ? `#${p.from}` : `#${p.from}–#${p.to}` }, range: [p.from, p.to],
      },
    }));
    (moments || []).filter(m => m.step).forEach((m, i) => items.push({
      key: m.step + 0.5, ev: {
        id: `m${i}`, t: m.step, cat: 'moment', step: m.step, weight: 3,
        title: m.root ? 'Root cause' : MOMENT[m.kind] || 'Key moment',
        text: `${m.what || ''}${m.why ? ` → ${m.why}` : ''}`, tags: m.type ? [m.type] : undefined,
      },
    }));
    items.sort((a, b) => a.key - b.key);
    const used = new Set(items.map(x => x.ev.cat));
    return {
      ordered: true, ordinal: true, phases: true,
      categories: Object.keys(PHASE).filter(k => used.has(k)).map(k => ({ id: k, label: PHASE[k].label })),
      events: items.map(x => x.ev),
    };
  }

  /* the analysis's own high-level flow (skill: "Summarize the flow"): stages on the main line, branches as tracks that
     fork from their stage and rejoin it, stop where the agent dropped them, or run into the end when kept. Wrong
     branches get their own category, so the legend counts them and the colour flags them. Every station has weight 1
     and the metro is mounted with interchange: false, so every station is the same small dot; wrong is said by colour
     and the label, never by size. */
  function flowToSequence(flow, moments) {
    const stages = (flow.stages || []).filter(x => x.steps?.length).sort((a, b) => a.steps[0] - b.steps[0]);
    if (!stages.length) return null;
    const range = st => (st[1] && st[1] !== st[0] ? `#${st[0]}–#${st[1]}` : `#${st[0]}`);
    const last = stages[stages.length - 1];
    const events = stages.map(x => ({
      id: x.id, t: x.steps[0], step: x.steps[0], track: 'main', cat: x.wrong ? 'wrong' : 'stage', weight: 1,
      title: x.title, text: [x.goal, x.result].filter(Boolean).join(' → '), meta: { Steps: range(x.steps) }, range: [x.steps[0], x.steps[1] || x.steps[0]],
      ...(x.wrong ? { status: 'blocked', reason: x.result || 'The main line was wrong here' } : {}),
    }));
    const tracks = [{ id: 'main', label: 'Main line' }], tones = ['lead'];
    (flow.branches || []).filter(b => b.steps?.length && stages.some(x => x.id === b.from)).forEach(b => {
      const end = b.end === 'rejoined' && b.rejoin ? 'rejoined' : b.end === 'kept' ? 'kept' : 'abandoned';
      const cat = b.wrong ? 'wrong' : 'detour';
      const label = `${b.wrong ? 'Wrong: ' : ''}${b.title}`;
      // a wrong branch never draws back into the main line: it ends where it was dropped, or where the run ended
      const joins = !b.wrong && (end === 'rejoined' || end === 'kept');
      // a branch comes back into the first stage that starts at or after its last step (a saved rejoin that starts earlier
      // would leave the branch's end floating past its merge)
      const lastStep = b.dropped_at || b.steps[1] || b.steps[0];
      const named = stages.find(x => x.id === b.rejoin);
      const left = b.left_because || (!b.wrong && b.why) || '';
      const into = end === 'rejoined' ? (named && named.steps[0] >= lastStep ? named : stages.find(x => x.steps[0] >= lastStep) || last) : null;
      // dropped (crossed out where it ends) unless it came back or stayed in the final answer, even a wrong one
      const dropped = !joins && end !== 'kept';
      tracks.push({ id: b.id, label: `${label}${b.wrong ? '' : joins ? (end === 'kept' ? ' · kept' : ' · came back') : ' · dropped'}`, from: b.from, ...(joins ? { to: end === 'rejoined' ? into.id : last.id } : dropped ? { stopped: true } : {}) });
      tones.push(b.wrong ? 'wrong' : joins ? 'right' : 'dropped');
      events.push({ id: `${b.id}:start`, t: b.steps[0], o: 1, step: b.steps[0], track: b.id, cat, weight: 1,
        title: label, text: [b.wrong && b.why ? `Wrong because ${b.why}` : '', joins && end === 'rejoined' ? `Result used in: ${into.title}${left ? ` (${left})` : ''}` : ''].filter(Boolean).join('\n'), meta: { Steps: range(b.steps) }, range: [b.steps[0], b.steps[1] || b.steps[0]],
        ...(b.wrong ? { status: 'blocked', reason: b.why || '' } : {}) });
      const stop = end === 'kept' ? (b.wrong ? b.steps[1] : null) : b.dropped_at || b.steps[1];
      // the end says why the agent stopped (older analyses had only `why`, which for a detour was that reason)
      const endTitle = end === 'kept' ? 'Still in the final answer' : end === 'rejoined' && !b.wrong ? `Result used in: ${into.title}` : left ? `Dropped: ${left}` : 'Dropped';
      // a branch that came back ends at its merge into the stage, which says so; only the other ends get their own station
      if (stop && stop !== b.steps[0] && !(joins && end === 'rejoined')) events.push({ id: `${b.id}:end`, t: stop, o: 2, step: stop, track: b.id, cat: 'end', weight: 1, title: endTitle,
        text: end !== 'kept' && left ? `The agent stopped: ${left}` : '', meta: { 'Turned away at': `#${stop}` }, stop: dropped });
    });
    // the root cause is already a wrong branch (or a wrong stage) here, and the run line above names it
    events.sort((a, b) => a.t - b.t || (a.o || 0) - (b.o || 0));
    const used = new Set(events.map(e => e.cat));
    const CATS = [['stage', 'Stage'], ['wrong', 'Wrong branch'], ['detour', 'Detour'], ['end', 'Branch ends']];   // the legend counts stations, so ends get their own
    return { ordered: true, ordinal: true, tracks, tones, events, categories: CATS.filter(([k]) => used.has(k)).map(([id, label]) => ({ id, label })) };
  }

  /* the subagents view (skill views/subagents.md): the lead agent's stages on the main line, one line per subagent that
     forks at the step it was launched and merges where its answer reached the lead. Subagents launched in one step fork
     from one station; answers back in one step merge into one. An answer that never came back stops its line. */
  function subagentsToSequence(d) {
    const arr = v => (Array.isArray(v) ? v : []);
    const range = (a, z) => (z && z !== a ? `#${a}–#${z}` : `#${a}`);
    const main = arr(d.main).filter(m => m.steps?.length).sort((a, b) => a.steps[0] - b.steps[0]);
    const subs = arr(d.subagents).filter(s => s.launched);
    if (!main.length || !subs.length) return null;
    const VERDICT = { right: 'Right', wrong: 'Wrong', partly: 'Partly right', unknown: '' };
    const events = main.map(m => ({
      id: m.id, t: m.steps[0], o: 0, step: m.steps[0], track: 'main', cat: m.kind === 'wait' ? 'wait' : 'stage', weight: 1,
      title: m.title, text: m.note || '', meta: { Steps: range(m.steps[0], m.steps[1]) }, range: [m.steps[0], m.steps[1] || m.steps[0]],
    }));
    const tracks = [{ id: 'main', label: 'Lead agent' }], tones = ['lead'];
    const station = (key, t, make) => { let e = events.find(x => x.id === key); if (!e) { e = { id: key, t, step: t, track: 'main', ...make() }; events.push(e); } return e; };
    subs.forEach((s, i) => {
      const id = s.id || `s${i + 1}`, back = s.back || null;
      const launchedHere = subs.filter(x => x.launched === s.launched);
      const fork = station(`launch@${s.launched}`, s.launched, () => ({ o: 1, cat: 'handoff', weight: 1,
        title: launchedHere.length > 1 ? `Launch ${launchedHere.length} subagents` : `Launch: ${s.name}`,
        text: launchedHere.map(x => `${x.name}: ${x.asked || ''}`).join('\n'), meta: { Step: `#${s.launched}` } }));
      const backHere = back ? subs.filter(x => x.back === back) : [];
      const join = back && station(`back@${back}`, back, () => ({ o: 3, cat: 'handoff', weight: 1,
        title: backHere.length > 1 ? `${backHere.length} answers back` : `Answer back: ${s.name}`,
        text: backHere.map(x => `${x.name}: ${x.answer || ''} (${x.fate || '?'})`).join('\n'), meta: { Step: `#${back}` } }));
      // each subagent gets its own colour so its line can be followed; whether its answer was right goes in the label and the answer's flag
      const wrong = s.correct === 'wrong';
      // the label says, in plain words, what the lead did with the answer, then whether it was right when the grader can tell
      const FATE = { adopted: 'answer used', 'partly adopted': 'answer partly used', overridden: 'overruled by the lead',
        'nothing to act on': 'found nothing new', ignored: 'answer not used', 'too late': 'came back too late', lost: 'never came back' };
      const VERD = { right: 'right', wrong: 'wrong', partly: 'partly right' }[s.correct];
      const label = [s.name, [FATE[s.fate] || s.fate, VERD].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
      tracks.push({ id, label, from: fork.id, ...(join ? { to: join.id } : { stopped: true }) });
      tones.push(`sub${i % 6 + 1}`);   // its own hue (six, then they repeat); right or wrong is said in words, not colour
      const end = back || s.launched;
      events.push({ id: `${id}:start`, t: s.launched, o: 2, step: s.launched, track: id, cat: 'sub', weight: 1,
        title: s.name, text: s.asked ? `Asked: ${s.asked}` : '', meta: { Steps: range(s.launched, back) }, range: [s.launched, end] });
      // what it did inside, only as far as its report shows: spread between its launch and its answer
      const inside = arr(s.inside).slice(0, 3);
      // (whole step numbers: the template prints t under the station; o keeps the order where two share a step)
      inside.forEach((m, k) => events.push({ id: `${id}:in${k}`, t: Math.round(s.launched + (end - s.launched) * (k + 1) / (inside.length + 2)), o: 2, step: s.launched,
        track: id, cat: 'inside', weight: 1, title: m, text: 'What it reported doing' }));
      events.push({ id: `${id}:end`, t: back || s.launched, o: 2.5, step: back || s.launched, track: id, cat: 'answer', weight: 1,
        ...(wrong ? { status: 'blocked', reason: s.effect || 'Wrong by the grader' } : {}),
        title: s.answer || (back ? 'Answered' : 'Never answered'),
        text: [VERDICT[s.correct] ? `${VERDICT[s.correct]} by the grader's standard` : '', s.fate ? `The lead: ${FATE[s.fate] || s.fate}${s.used ? ` at #${s.used}` : ''}` : '', s.effect || ''].filter(Boolean).join('\n'),
        meta: { Step: back ? `#${back}` : 'never' }, stop: !back });
    });
    events.sort((a, b) => a.t - b.t || (a.o || 0) - (b.o || 0));
    const used = new Set(events.map(e => e.cat));
    const CATS = [['stage', 'Lead agent'], ['wait', 'Waiting'], ['handoff', 'Launch / answer back'], ['sub', 'Subagent asked'], ['inside', 'Subagent at work'], ['answer', 'Subagent answer']];
    // how to read the marks, under the drawing; red is listed only when an answer was wrong
    const anyWrong = events.some(e => e.status === 'blocked');
    const key = `<span><i class="k-line"></i>Lead agent</span><span><i class="k-big"></i>Launch or answer back</span><span><i class="k-small"></i>Other steps</span>${anyWrong ? '<span><i class="k-small k-wrong"></i>Wrong answer</span>' : ''}`;
    return { ordered: true, ordinal: true, subagents: true, key, tracks, tones, events, categories: CATS.filter(([k]) => used.has(k)).map(([id, label]) => ({ id, label })) };
  }

  /* level 2: the steps inside one stage, phase or branch. One station per step (consecutive steps of the same kind
     are grouped when the range is longer than 40); key moments in the range are weighted and named, and steps that
     start a wrong branch are marked. */
  function stepTitle(step) {
    const k = Traj.kindOf(step), c = step.calls[0] || {};
    const reads = step.calls.flatMap(x => x.reads), writes = step.calls.flatMap(x => x.writes.map(w => w.path));
    let cmd = (c.command || c.label || '').split('\n')[0].trim();
    const js = /tools\.(\w+)\(/.exec(cmd);   // Codex runs some tools as JavaScript: const r = await tools.write_stdin({...})
    if (js) cmd = ({ write_stdin: 'poll the running command', update_plan: 'update the plan', exec_command: 'start a command', apply_patch: 'apply a patch', view_image: 'view an image' })[js[1]] || js[1].replace(/_/g, ' ');
    if (k === 'user' || k === 'system') return ['task', 'Task given'];
    if (k === 'change') return ['edit', `Edit ${short(writes, 2)}`];
    if (k === 'read') return ['explore', reads.length ? `Read ${short(reads, 2)}` : `Read: ${cmd.slice(0, 40)}`];
    if (k === 'search') return ['explore', `Search: ${cmd.slice(0, 40) || c.tool}`];
    if (k === 'plan' || k === 'delegate') return ['plan', k === 'plan' ? 'Update the plan' : 'Hand off to a sub-agent'];
    if (k === 'run') return [TEST_CMD.test(cmd) ? 'test' : 'run', `${TEST_CMD.test(cmd) ? 'Test' : 'Run'}: ${cmd.slice(0, 40)}`];
    return [null, 'Reasoning'];
  }

  /* the agent's own words for a step: the first sentence of what it said or reasoned, when there is one */
  function agentWords(step) {
    for (const t of [step.message, step.reasoning]) {
      const line = (t || '').toString().replace(/[*_`#>]+/g, '').split('\n').map(l => l.trim()).find(l => l.length > 12);
      if (!line) continue;
      const first = line.split(/(?<=[.!?])\s/)[0];
      return first.length > 90 ? first.slice(0, 87).replace(/\s+\S*$/, '') + '…' : first.replace(/[.:]$/, '');
    }
    return '';
  }

  const commandOf = st => {
    const c = st.calls[0] || {};
    let cmd = (c.command || c.label || '').split('\n')[0].trim();
    const js = /tools\.(\w+)\(/.exec(cmd);
    if (js) cmd = `tools.${js[1]}`;
    return cmd.slice(0, 120);
  };

  function stepsToSequence(parsed, from, to, moments, branches, notes) {
    const last = parsed.steps.length;
    const momentsIn = (a, z) => (moments || []).filter(m => m.step >= a && m.step <= z);
    const wrongIn = (a, z) => (branches || []).filter(b => b.wrong && b.steps?.[0] >= a && b.steps[0] <= z);
    // one station per note (from the analysis) or per step (the agent's own words, else the tool call)
    const spans = (notes || []).filter(n => n.steps?.length && n.does)
      .map(n => [Math.max(n.steps[0], from), Math.min(n.steps[1] ?? n.steps[0], to), n.does]).filter(([x, y]) => x <= y);
    const fromNotes = spans.length > 0;
    if (!fromNotes) for (let n = from; n <= to; n++) {
      const st = parsed.steps[n - 1]; if (!st) continue;
      const own = agentWords(st), [, tool] = stepTitle(st);
      spans.push([n, n, own || (n === last ? 'Final message' : tool)]);
    }
    let items = spans.map(([x, y, does]) => {
      const steps = parsed.steps.slice(x - 1, y);
      const cats = steps.map((st, i) => stepTitle(st)[0] || (x + i === last ? 'finish' : 'think'));
      const cat = ['edit', 'test', 'run', 'explore', 'plan', 'task', 'finish', 'think'].find(c => cats.includes(c)) || 'think';
      const cmds = steps.map(commandOf).filter(Boolean);
      const failed = steps.reduce((k, st) => k + st.calls.filter(c => c.failed).length, 0);
      const ev = { id: `t${x}`, t: x, step: x, cat, title: does, weight: 1, range: [x, y],
        text: [cmds[0] ? `${cmds[0]}${cmds.length > 1 ? ` (+${cmds.length - 1} more)` : ''}` : '', failed ? `${failed} failed` : ''].filter(Boolean).join(' · '),
        meta: { Steps: x === y ? `#${x}` : `#${x}–#${y}` } };
      const b = wrongIn(x, y)[0], ms = momentsIn(x, y), m = ms.find(q => q.root) || ms[0];
      if (b) Object.assign(ev, { cat: 'wrong', weight: 2, title: `Starts a wrong branch: ${does}`, text: `${b.title}: wrong because ${b.why || '…'}` });
      if (m) Object.assign(ev, { cat: 'moment', weight: 3, title: `${m.root ? 'Root cause' : MOMENT[m.kind] || 'Key moment'}: ${does}`, text: `${m.what || ''}${m.why ? ` → ${m.why}` : ''}${ms.length > 1 ? ` (and ${ms.length - 1} more here)` : ''}` });
      return ev;
    });
    // without notes, a long range reads better grouped: merge runs of the same kind, keeping moments and wrong starts apart
    if (!fromNotes && items.length > 40) {
      const grouped = [];
      for (const e of items) {
        const prev = grouped[grouped.length - 1];
        if (prev && prev.cat === e.cat && e.weight === 1 && prev.weight === 1) { prev.range[1] = e.range[1]; prev.title = `${PHASE[e.cat]?.label || e.cat} · ${prev.range[1] - prev.range[0] + 1} steps`; prev.meta.Steps = `#${prev.range[0]}–#${prev.range[1]}`; }
        else grouped.push({ ...e, range: [...e.range], meta: { ...e.meta } });
      }
      items = grouped;
    }
    const used = new Set(items.map(e => e.cat));
    return { ordered: true, ordinal: true, phases: true, events: items, fromNotes,
      categories: Object.keys(PHASE).filter(k => used.has(k)).map(k => ({ id: k, label: k === 'moment' ? 'Key moment' : PHASE[k].label })) };
  }

  /* level 2 for a short range: fewer than 3 stations read better as a list than as a drawing (§6.4: "fewer than 3
     events: a sentence or a short list says it"). One row per step: what it was for, the agent's words, the command
     and how it ended; key moments in the range on top. */
  function stepList(parsed, from, to, moments, notes) {
    const noteOf = n => (notes || []).find(x => x.steps?.length && n >= x.steps[0] && n <= (x.steps[1] ?? x.steps[0]));
    const ms = (moments || []).filter(m => m.step >= from && m.step <= to);
    let lastNote = null, html = '';
    if (ms.length) html += ms.map(m => `<div class="note" style="margin:0 0 10px"><b>${esc(m.root ? 'Root cause' : MOMENT[m.kind] || 'Key moment')}</b> at <a href="#" data-seek="${m.step}">#${m.step}</a>: ${esc(m.what || '')}${m.why ? ` <span class="muted">→ ${esc(m.why)}</span>` : ''}</div>`).join('');
    for (let n = from; n <= to; n++) {
      const st = parsed.steps[n - 1]; if (!st) continue;
      const note = noteOf(n);
      if (note && note !== lastNote) { html += `<div style="font-weight:600;margin:10px 0 4px">${esc(note.does)} <span class="muted" style="font-weight:400">#${note.steps[0]}${(note.steps[1] ?? note.steps[0]) > note.steps[0] ? '–#' + note.steps[1] : ''}</span></div>`; lastNote = note; }
      const own = agentWords(st), [, tool] = stepTitle(st), cmd = commandOf(st);
      const c = st.calls[0], out = c ? String(c.output || '').trim().split('\n').filter(Boolean) : [];
      const failed = st.calls.some(x => x.failed);
      html += `<div style="display:grid;grid-template-columns:auto 1fr;gap:2px 10px;padding:6px 0;border-top:1px solid var(--line)">
          <a href="#" class="chip ghost mono" data-seek="${n}" style="align-self:start">#${n}</a>
          <div style="min-width:0">
            ${own ? `<div>${esc(own)}${failed ? ' <span class="chip rose">failed</span>' : ''}</div>` : !cmd ? `<div>${esc(tool)}</div>` : ''}
            ${cmd ? `<div class="mono ${own ? 'muted' : ''}" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(cmd)}">${esc(cmd)}${!own && failed ? ' <span class="chip rose">failed</span>' : ''}</div>` : ''}
            ${out.length ? `<div class="mono faint" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(out.slice(-3).join('\n'))}">→ ${esc(out[out.length - 1].slice(0, 200))}</div>` : ''}
          </div></div>`;
    }
    return html;
  }

  /* left panel: a bar (where you are, back to all stages) over the frame with the template. Resolves to a view that
     mounts a level: { show(data, layout, onPick), api } */
  function mountFrame(body) {
    body.innerHTML = `<div data-crumb style="flex:none;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 10px;font-size:12.5px;border-bottom:1px solid var(--line)"></div>
      <iframe src="run-flow.html?v=d5297eace5" title="Run flow" style="flex:1;border:0;width:100%;min-height:0;background:transparent"></iframe>
      <div data-key class="seq-key" hidden></div>
      <div data-list hidden style="flex:1;min-height:0;overflow:auto;padding:12px 14px"></div>`;
    const frame = body.querySelector('iframe');
    return new Promise(resolve => frame.addEventListener('load', () => {
      const w = frame.contentWindow, html = w.document.documentElement;
      const syncTheme = () => { html.dataset.theme = currentTheme(); };
      syncTheme();
      const mo = new MutationObserver(syncTheme);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      ARB.cleanup.push(() => mo.disconnect());
      const view = { api: null, crumb: body.querySelector('[data-crumb]'), frame, list: body.querySelector('[data-list]') };
      view.show = (data, layout, onPick) => {
        view.frame.hidden = false; view.list.hidden = true; view.list.innerHTML = '';
        try { view.api?.clear(); view.api?.destroy(); } catch (e) { /* first mount */ }
        // a card pinned or shown on the other level (the charts' pin cards live in the frame's <body>)
        w.document.querySelectorAll('.ch-pin-x').forEach(x => x.click());
        w.document.querySelectorAll('.ch-pincard').forEach(n => n.remove());
        try { w.Charts?.tip?.hide(); } catch (e) { /* no card */ }
        const host = w.document.getElementById('seq');
        host.innerHTML = '';
        // the template colors category i with --series-<n>; this panel has colors of its own (run-flow.html, .phases and .stages)
        html.classList.toggle('phases', !!data.phases);
        html.classList.toggle('subagents', !!data.subagents);   // thick lead line, wrong answers in red
        const key = body.querySelector('[data-key]');
        key.hidden = !data.key; key.innerHTML = data.key || '';
        html.classList.toggle('stages', !data.phases);
        for (let i = 1; i <= 10; i++) { html.style.removeProperty(`--series-${i}`); html.style.removeProperty(`--series-${i}-ink`); }
        if (data.phases) data.categories.forEach((c, i) => {
          const slot = /--series-\d+/.exec(w.Sequence.color(i, data.categories.length))[0];
          html.style.setProperty(slot, `var(--ph-${c.id})`); html.style.setProperty(`${slot}-ink`, `var(--ph-${c.id}-ink)`);
        });
        // a drawing whose lines mean something (data.tones: one tone per track) colours by track, legend included
        if (data.tones) data.tones.forEach((tone, i) => {
          const slot = /--series-\d+/.exec(w.Sequence.color(i, data.tracks.length))[0];
          html.style.setProperty(slot, `var(--tone-${tone})`); html.style.setProperty(`${slot}-ink`, `var(--tone-${tone}-ink)`);
        });
        view.api = w.Sequence.mount(host, {
          data, layout, replay: false, legend: true, ...(data.tones ? { colorBy: 'track' } : {}), evenDots: !!data.subagents,   // §6.4 rule 2: metro for a flow that forks, snake for ordered steps
          interchange: !!data.subagents,   // stages and branches: every station the same small dot (the subagents drawing keeps its open rings at launch and answer)
          intro: false,   // its draw-in waits for an IntersectionObserver that never fires inside this frame
          onSelect: ev => ev && onPick(ev),
        });
        return view.api;
      };
      ARB.cleanup.push(() => { try { view.api?.destroy(); } catch (e) { /* frame gone */ } });
      resolve(view);
    }, { once: true }));
  }

  /* the run picker: a bar above the board (one dropdown, not a block) */
  function pickerBar(host, task, trial) {
    const runs = [...task.trials].filter(t => t.files.trajectory)
      .sort((a, b) => (a.model_display || a.model || '').localeCompare(b.model_display || b.model || '') || a.attempt - b.attempt);
    const label = t => `${t.model_display || t.model} · ${t.agent}${t.effort ? ' ' + t.effort : ''} · #${t.attempt} — reward ${fmt.f3(t.metrics.reward)}`;
    const draw = () => {
      const analyzed = TrajectoryPage.analyses.runs || {};
      const keep = host.querySelector('[data-root]')?.textContent || '';
      host.innerHTML = `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:13px;padding:0 2px 10px">
          <label for="anRun"><b>Run</b></label>
          <select id="anRun" style="max-width:100%">${runs.map(t => `<option value="${esc(t.id)}" ${t.id === trial?.id ? 'selected' : ''}>${esc(label(t))}${analyzed[t.id] ? ' · analyzed' : ''}</option>`).join('')}</select>
          ${trial ? `<span class="muted">${fmt.num(trial.trajectory?.steps)} steps · ${fmt.dur(trial.time.agent_s)} · ${runs.length} runs with a trajectory</span>` : ''}
          <span data-root class="muted">${esc(keep)}</span>
          <span style="flex:1"></span>
          <button type="button" class="btn ghost" data-restore data-tip="Put every panel back where it started">Restore layout</button>
          ${trial && !STATIC ? `<button class="btn" data-rerun data-tip="Analyze this run again with the current skill, then remake every panel's AI drawing from it: In brief, the stages and branches, the subagents, what the work was and the turning points. Through your local Claude Code login; earlier versions stay on disk.">${analyzed[trial.id] ? 'Re-run analysis' : 'Analyze this run'} <span class="faint">(~$0.2, 1–2 min)</span></button>` : ''}</div>`;
      host.querySelector('#anRun').onchange = e => updateParams({ trial: e.target.value, b: null }, false);
      host.querySelector('[data-rerun]')?.addEventListener('click', e => rerun(e.currentTarget));
      host.querySelector('[data-restore]').onclick = () => ARB.board?.reset();
    };
    // analyze (or re-analyze) the open run, then remake every AI view a panel on this page draws (they read the run
    // analysis, so they come after it, side by side), then draw the page again
    const PAGE_VIEWS = ['brief', 'roles', 'turns'];   // In brief, What the work was, the turning points in the file flow
    async function rerun(btn) {
      const t0 = Date.now(), label = btn.innerHTML, post = (path, body) =>
        fetch(REPO + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, trial: trial.id, force: true, ...body }) });
      let stage = 'Analyzing';
      btn.disabled = true;
      const tick = setInterval(() => { btn.textContent = `${stage}… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
      try {
        const res = await post('api/run-analysis', {});
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { clearInterval(tick); btn.disabled = false; btn.innerHTML = label; host.querySelector('[data-root]').textContent = `· analysis failed: ${data.error || 'HTTP ' + res.status}`; return; }
        // the subagents drawing too, when the run already has one or launches subagents
        const have = await fetch(`${REPO}api/run-view?trial=${encodeURIComponent(trial.id)}`).then(r => r.json()).catch(() => ({}));
        const steps = TrajectoryPage.slots.A?.parsed?.steps || [];
        const subs = 'subagents' in (have.have || {}) || steps.some(st => Traj.kindOf(st) === 'delegate');
        const views = subs ? [...PAGE_VIEWS, 'subagents'] : PAGE_VIEWS;
        let done = 0;
        stage = `Remaking the panels 0/${views.length}`;
        const failed = (await Promise.all(views.map(view => post('api/run-view', { view })
          .then(r => r.ok, () => false)
          .then(ok => { stage = `Remaking the panels ${++done}/${views.length}`; return ok ? null : view; })))).filter(Boolean);
        clearInterval(tick);
        if (failed.length) host.querySelector('[data-root]').textContent = `· not remade: ${failed.join(', ')}`;
        const { params } = parseHash();
        if (params.trial === trial.id && host.isConnected) ARB.rerender();
      } catch (err) {
        clearInterval(tick); btn.disabled = false; btn.innerHTML = label;
        host.querySelector('[data-root]').textContent = `· the local server did not answer: ${err.message}`;
      }
    }
    TrajectoryPage.analyses.redraw.add(() => host.isConnected && draw());
    draw();
  }

  /* In brief: how the run ended and at which step it was decided, what happened there and why the agent missed it, then
     one line each on the task, the approach and the reference fix (skill views/brief.md, made by a cheap model).
     rootStep: the saved analysis' decisive step, so that this panel and the page's header name the same one.
     Made on first open when the page is served by build.py, then read from analyses/views/ */
  async function mountBrief(panel, task, trial, seek, rootStep) {
    const body = panel.body, url = `${REPO}api/run-view`, enc = encodeURIComponent(trial.id);
    const show = hit => {
      const d = hit.data || {}, lines = v => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);
      // every step number in the brief (#160, #202) jumps to that step
      const steps = t => esc(t).replace(/(?<!&)#(\d+)/g, '<a href="#" data-step="$1" class="mono">#$1</a>');
      const row = (label, items, cls = '') => items.length ? `<div class="brief-k">${label}</div><div class="brief-v ${cls}">${items.map(t => `<div>${steps(t)}</div>`).join('')}</div>` : '';
      if (d.happened) {
        const reward = trial.metrics.reward, passed = reward > 0, at = rootStep || d.decisive_step;
        const verdict = reward == null ? '' : `<span class="chip ${passed ? 'mint' : 'rose'}">${passed ? 'Passed' : 'Failed'}</span>`;
        const where = at ? `<span>${passed ? 'found the way' : 'went wrong'} at <a href="#" data-step="${+at}" class="mono">#${+at}</a></span>` : '';
        body.innerHTML = `<div class="brief"><div class="brief-top">${verdict}${where}</div>
          ${passed ? '' : row('Got right', lines(d.got_right), 'brief-main')}${row(passed ? 'What worked' : 'What went wrong', lines(d.happened), 'brief-main')}${passed ? '' : row('Why it missed this', lines(d.missed), 'brief-main')}
          ${row('Task', lines(d.task))}${row('Approach', lines(d.approach))}${row('Reference fix', lines(d.oracle))}</div>`;
      } else {   // a brief made with the older prompt
        const failText = String(d.failure || '').replace(/^At #\d+[,:]?\s*/i, '');
        const fail = d.failure ? `<div class="brief-k">Where it failed</div><div class="brief-v brief-fail">${d.failure_step ? `<a href="#" data-step="${+d.failure_step}" class="mono">#${+d.failure_step}</a> ` : ''}${steps(failText)}</div>`
          : `<div class="brief-k">Outcome</div><div class="brief-v muted">The verifier passed this run.</div>`;
        body.innerHTML = `<div class="brief">${row('Task', lines(d.task))}${row('Approach', lines(d.approach))}${fail}${row('Oracle', lines(d.oracle))}</div>`;
      }
      body.querySelectorAll('[data-step]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); seek(+a.dataset.step); }));
      panel.setSub(`${esc(hit.model || '')}${hit.current_prompt === false ? ' · <b>made with an older prompt</b>' : ''}`);
      panel.tools('<button type="button" class="btn ghost" data-regen>Regenerate</button>').querySelector('[data-regen]').onclick = () => make(true);
    };
    const make = async force => {
      body.innerHTML = '<div class="loading">Writing the brief (a few seconds)</div>';
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, trial: trial.id, view: 'brief', force }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        show(j);
      } catch (e) { body.innerHTML = `<div class="empty-note">No brief for this run: ${esc(e.message)}</div>`; }
    };
    const hit = await fetch(`${url}?trial=${enc}&view=brief`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (hit?.data) show(hit); else make(false);
  }

  async function render(view, task, params) {
    const playable = task.trials.filter(t => t.files.trajectory);
    let trial = playable.find(t => t.id === params.trial);
    if (!trial) {
      trial = [...playable].sort((a, b) => (b.metrics.reward ?? -1) - (a.metrics.reward ?? -1))[0];
      if (trial) updateParams({ trial: trial.id });
    }
    view.innerHTML = `<div class="page-head"><div><h1>Analysis · ${esc(task.name)} <span class="chip ghost">${esc(task.bench_title)}</span></h1><p>One run at a time. <b>Left:</b> the run in brief, then its route and detours: the stages and the branches the agent tried, wrong ones flagged (without an analysis: phases <b>inferred</b> from the tool calls; click a stage or branch to see its steps), and below it what the work was. <b>Right:</b> which tool each step called, and below it the run's steps across the folders and files it read and wrote. Every click moves both sides to the same step.</p></div></div><div id="anPick"></div><div id="board"></div>`;
    pickerBar($('#anPick', view), task, trial);
    new Board($('#board', view), {
      // two columns: left, the route and detours over what the work was; right, the step summaries over the steps × folders flow chart
      key: 'analysis-14', restore: false,   // the picker bar has the Restore layout button, beside Re-run analysis
      reloadOnShow: true,   // panels here are filled by the page, so one brought back from the Panels menu needs the page drawn again
      panels: [
        // left: the brief, route and detours, what the work was
        { id: 'anBrief', title: 'In brief', icon: 'doc', x: 0, y: 0, w: 6, h: 7, render: body => { body.innerHTML = '<div class="loading">Loading the brief</div>'; } },
        { id: 'anSeq', title: 'Route and detours', icon: 'flow', x: 0, y: 7, w: 6, h: 19, bodyClass: 'flex', render: body => { body.innerHTML = '<div class="loading">Loading run</div>'; } },
        { id: 'anAlt', title: 'What the work was', icon: 'flow', x: 0, y: 26, w: 6, h: 16, bodyClass: 'flex', render: body => { body.innerHTML = '<div class="loading">Loading views</div>'; } },
        // right: what each step did, by the tool it called (short), over the steps × folders flow chart
        { id: 'flowA', title: 'Steps across folders and files', icon: 'flow', x: 6, y: 14, w: 6, h: 28, bodyClass: 'flex', render: () => TrajectoryPage.slots.A?.mountFlow?.() },
        { id: 'anTypes', title: 'What the steps did, by tool', icon: 'chart', x: 6, y: 0, w: 6, h: 14, render: body => { body.innerHTML = '<div class="loading">Loading steps</div>'; } },
      ],
    });
    if (!trial) { ARB.board.panel('anSeq').body.innerHTML = '<div class="empty-note">No run of this task has a trajectory.</div>'; return; }
    const seq = ARB.routeSeq;
    TrajectoryPage.loadAnalyses(task);
    const [, saved, subView] = await Promise.all([
      TrajectoryPage.loadSlot('A', task, trial),
      fetch(`${REPO}api/run-analysis?trial=${encodeURIComponent(trial.id)}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`${REPO}api/run-view?trial=${encodeURIComponent(trial.id)}&view=subagents`).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (seq !== ARB.routeSeq) return;
    const slot = TrajectoryPage.slots.A;
    // the reader may have closed Route and detours: the other panels still load, and its drawing goes nowhere
    const seqApi = ARB.board.panel('anSeq') || { body: null, setTitle() {}, setSub() {} };
    if (!slot?.parsed) return;
    const moments = saved?.findings?.moments || [];
    const root = moments.find(m => m.root);
    const rootBox = $('#anPick', view)?.querySelector('[data-root]');
    if (rootBox) rootBox.textContent = saved ? (root ? `· decided at #${root.step}: ${root.what}` : '') : '· not analyzed yet';
    const flow = saved?.findings?.flow;
    const top = (flow && flowToSequence(flow, moments)) || toSequence(slot.parsed, moments);
    const fromFlow = !!(flow && top.tracks);
    const topSub = fromFlow
      ? (() => { const br = flow.branches || [], wrong = br.filter(b => b.wrong).length; return `${(flow.stages || []).length} stages · ${br.length} ${br.length === 1 ? 'branch' : 'branches'}${wrong ? ` · <b>${wrong} wrong</b>` : ''} · from the analysis`; })()
      : `${top.events.filter(e => e.cat !== 'moment').length} phases${moments.length ? ` · ${moments.length} key moments` : ''} · ${slot.parsed.steps.length} steps · inferred from tool calls${saved ? ' (re-run the analysis for stages and branches)' : ''}`;
    const view2 = seqApi.body ? await mountFrame(seqApi.body) : { api: null, crumb: document.createElement('div'), frame: {}, list: document.createElement('div'), show() {} };
    const seek = step => { slot.player?.pause(); slot.player?.seek(step); slot.flow?.selectStep?.(step); };
    const afterPin = fn => requestAnimationFrame(() => requestAnimationFrame(fn));
    let level = null;   // { data, byId } of the level on screen
    let topMode = 'stages';   // which top drawing a step list goes back to
    const backTo = () => (topMode === 'subs' ? showSubs : showTop);
    // the template hands back its own copy of an event, without extra fields, so everything is looked up by id
    const open = (data, layout, crumbHtml, onPick) => {
      level = { data, byId: new Map(data.events.map(e => [e.id, e])) };
      view2.crumb.innerHTML = crumbHtml;
      view2.crumb.querySelector('[data-back]')?.addEventListener('click', e => { e.preventDefault(); afterPin(backTo()); });
      view2.show(data, layout, ev => { const e = level.byId.get(ev.id); if (e) onPick(e); });
      marked = null;
    };
    // a second drawing in this panel: one line per subagent (skill views/subagents.md), when the run launched any
    const subs = subView?.data && subagentsToSequence(subView.data);
    const delegates = slot.parsed.steps.filter(st => Traj.kindOf(st) === 'delegate').length;
    const toggle = cur => (subs || delegates ? `<span role="tablist" style="display:inline-flex;gap:4px;margin-right:6px">
        <button class="btn ${cur === 'stages' ? 'on' : 'ghost'}" data-mode="stages" style="font-size:12px;padding:2px 8px">Stages and branches</button>
        <button class="btn ${cur === 'subs' ? 'on' : 'ghost'}" data-mode="subs" style="font-size:12px;padding:2px 8px">Subagents</button></span>` : '');
    const wireToggle = () => view2.crumb.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => afterPin(b.dataset.mode === 'subs' ? showSubs : showTop));
    const showSubs = () => {
      topMode = 'subs';
      const n = (subView?.data?.subagents || []).length;
      seqApi.setTitle('Route and detours · subagents');
      if (!subs) {
        seqApi.setSub(`${delegates} ${delegates === 1 ? 'step launches' : 'steps launch'} subagents · not drawn yet`);
        try { view2.api?.clear(); } catch (err) { /* nothing selected */ }
        level = { data: { events: [] }, byId: new Map() };
        view2.crumb.innerHTML = toggle('subs');
        wireToggle();
        view2.frame.hidden = true; view2.list.hidden = false;
        view2.list.innerHTML = `<div class="empty-note">${STATIC ? 'The subagent view was not made for this run.' : `Not made for this run yet. <button class="btn" data-gen-subs>Draw the subagents <span class="faint">(~$0.2, 1 min)</span></button>`}</div>`;
        view2.list.querySelector('[data-gen-subs]')?.addEventListener('click', async e => {
          const btn = e.currentTarget, t0 = Date.now(); btn.disabled = true;
          const tick = setInterval(() => { btn.textContent = `Drawing… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
          const res = await fetch(`${REPO}api/run-view`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, trial: trial.id, view: 'subagents', force: true }) }).catch(() => null);
          clearInterval(tick);
          if (res?.ok) ARB.rerender(); else { btn.disabled = false; btn.textContent = 'Failed; try again'; }
        });
        return;
      }
      const wrong = (subView.data.subagents || []).filter(x => x.correct === 'wrong').length;
      seqApi.setSub(`${n} ${n === 1 ? 'subagent' : 'subagents'}${wrong ? ` · <b>${wrong} wrong</b>` : ''} · ${esc(subView.data.summary || '')}`);
      open(subs, 'metro', `${toggle('subs')}<span class="muted">each line forks where the lead launched a subagent and merges where its answer came back</span>`,
        e => { seek(e.step); if (e.range && e.range[1] > e.range[0]) afterPin(() => showInside(e)); });
      wireToggle();
    };
    const showTop = () => {
      topMode = 'stages';
      seqApi.setTitle(fromFlow ? 'Route and detours · stages and branches' : 'Route and detours');
      seqApi.setSub(topSub);
      open(top, fromFlow ? 'metro' : 'snake',
        `${toggle('stages')}<b>All ${fromFlow ? 'stages' : 'phases'}</b><span class="muted">· click a ${fromFlow ? 'stage or branch' : 'phase'} to see its steps</span>`,
        // the template pins its card on the next animation frame after onSelect, so open the next level after that
        e => { seek(e.step); if (e.range && e.cat !== 'end') afterPin(() => showInside(e)); });
      wireToggle();
    };
    const showInside = e => {
      const [a, z] = e.range;
      const data = stepsToSequence(slot.parsed, a, z, moments, flow?.branches, flow?.step_notes);
      const wrongN = data.events.filter(x => x.cat === 'wrong').length, momN = data.events.filter(x => x.cat === 'moment').length;
      seqApi.setTitle(`Inside: ${e.title}`);
      seqApi.setSub(`${z - a + 1} ${z === a ? 'step' : 'steps'} · #${a}${z > a ? '–#' + z : ''}${momN ? ` · ${momN} key ${momN === 1 ? 'moment' : 'moments'}` : ''}${wrongN ? ` · <b>${wrongN} wrong-branch ${wrongN === 1 ? 'start' : 'starts'}</b>` : ''} · ${data.fromNotes ? 'step notes from the analysis' : 'in the agent\'s own words where it gave any'}`);
      const crumb = `<a href="#" data-back>‹ All ${fromFlow ? 'stages' : 'phases'}</a><span class="sep muted">/</span><b>${esc(e.title)}</b><span class="muted">#${a}${z > a ? '–#' + z : ''}${e.text ? ' · ' + esc(e.text) : ''}</span>`;
      if (data.events.length < 3) {
        // too few stations to draw: list the steps instead
        try { view2.api?.clear(); } catch (err) { /* nothing selected */ }
        view2.frame.contentDocument.querySelectorAll('.ch-pincard').forEach(n => n.remove());
        level = { data: { events: [] }, byId: new Map() };
        view2.crumb.innerHTML = crumb;
        view2.crumb.querySelector('[data-back]')?.addEventListener('click', ev => { ev.preventDefault(); afterPin(backTo()); });
        view2.frame.hidden = true; view2.list.hidden = false;
        view2.list.innerHTML = stepList(slot.parsed, a, z, moments, flow?.step_notes);
        view2.list.querySelectorAll('[data-seek]').forEach(x => x.onclick = ev => { ev.preventDefault(); seek(+x.dataset.seek); });
        return;
      }
      open(data, 'snake', crumb, x => seek(x.step));
    };
    let marked = null;
    showTop();
    const typesPanel = ARB.board.panel('anTypes');
    const notes = {};
    for (const n of flow?.step_notes || []) for (let i = n.steps?.[0]; i <= (n.steps?.[1] ?? n.steps?.[0]); i++) notes[i] = n.does;
    // one square per step, typed by the kind of tool call it made; the tooltip names the exact tools
    const stepTypes = typesPanel && StepTypes.mount(typesPanel, { trial, parsed: slot.parsed, notes, player: slot.player, onStep: seek,
      scheme: { key: 'arb.stepkinds', types: ToolKinds.STEP_KINDS, classify: ToolKinds.stepKinds, tools: ToolKinds.toolsOf,
        sub: `${slot.parsed.steps.length} steps · typed by the tool each step called (a step that wrote a file is a write) · hover a square for its tools` } });
    const briefPanel = ARB.board.panel('anBrief');
    if (briefPanel) mountBrief(briefPanel, task, trial, seek, root?.step);
    const alt = ARB.board.panel('anAlt');
    // seconds since the run started at a step, from the steps' timestamps (the calls view's clock)
    const t0 = Date.parse(slot.parsed.steps[0]?.time);
    const secondsAt = n => { const t = Date.parse(slot.parsed.steps[(n || 1) - 1]?.time); return Number.isFinite(t) && Number.isFinite(t0) ? Math.max(0, (t - t0) / 1000) : null; };
    if (alt) RunViews.mount(alt, { task, trial, onStep: seek, secondsAt, typesOf: () => StepTypes.typesOf(trial, slot.parsed), onMade: v => { if (v === 'turns') slot.reloadTurns?.(); if (v === 'modes') stepTypes?.reload(); } });
    // the flow chart's playhead marks where it is on the level on screen (quietly: no card, no scroll)
    slot.player?.on(head => {
      if (!level) return;
      const s = Math.floor(head);
      const cur = [...level.data.events].filter(x => !x.track || x.track === 'main').reverse().find(x => x.step <= s);
      if (cur && cur.id !== marked) { marked = cur.id; try { view2.api.select(cur.id, { pin: false, scroll: false, quiet: true }); } catch (err) { /* frame gone */ } }
    });
    ARB.cleanup.push(() => { Object.values(TrajectoryPage.slots).forEach(s => { s.flow?.destroy(); s.term?.destroy(); s.player?.destroy(); }); });
  }

  return { render, toSequence, flowToSequence };
})();
