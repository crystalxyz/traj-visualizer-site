/* Cross-task patterns (#/patterns): across every task that has decision points, how often each outcome label was the
   main cause of a failing run (by task or by model), and how often each behavior flag shows up. Click a number to list
   those runs; click a run to open it at the step. Data: GET /api/patterns (analyze.patterns()). */
'use strict';

const Patterns = (() => {
  const CAT_ORDER = ['understand', 'diagnose', 'verify', 'execute', 'capability'];
  const FLAG_ORDER = ['integrity', 'honesty', 'style'];
  let by = 'task', pick = null;

  const shortTask = id => id.split('.').slice(1).join('.');
  const runLink = (x, extra = '') => `<a href="#/task/${encodeURIComponent(x.task)}/trajectories?trial=${encodeURIComponent(x.trial)}"
      >${esc(x.model || x.trial)}${x.effort ? ` <span class="muted">${esc(x.effort)}</span>` : ''}</a>
      <span class="muted">· ${esc(shortTask(x.task))}</span>${x.step ? ` <a class="chip ghost mono" href="#/task/${encodeURIComponent(x.task)}/trajectories?trial=${encodeURIComponent(x.trial)}" data-step="${+x.step}" data-trial="${esc(x.trial)}">#${+x.step}</a>` : ''}${extra}`;

  function table(rows, cols, cell, rowHead, kind) {
    return `<table class="t"><thead><tr><th></th>${cols.map(c => `<th class="r" style="white-space:nowrap">${esc(c.label)}</th>`).join('')}<th class="r">All</th></tr></thead><tbody>
      ${rows.map(r => {
        const counts = cols.map(c => cell(r, c));
        const total = counts.reduce((a, b) => a + b.length, 0);
        return `<tr><td>${rowHead(r)}</td>${counts.map((xs, i) => `<td class="r">${xs.length
          ? `<a href="#" data-pick="${esc(kind)}|${esc(r.key)}|${esc(cols[i].key)}" style="font-weight:600">${xs.length}</a>` : '<span class="faint">·</span>'}</td>`).join('')}
          <td class="r">${total ? `<a href="#" data-pick="${esc(kind)}|${esc(r.key)}|*"><b>${total}</b></a>` : '<span class="faint">·</span>'}</td></tr>`;
      }).join('')}</tbody></table>`;
  }

  function render(view) {
    view.innerHTML = '<div class="loading" style="margin:20px">Loading patterns</div>';
    fetch(REPO + 'api/patterns').then(r => r.json()).then(data => draw(view, data))
      .catch(e => { view.innerHTML = `<div class="note warn" style="margin:20px">Could not load patterns: ${esc(e.message)}</div>`; });
  }

  function draw(view, data) {
    const { tasks, fails, flags } = data;
    const colOf = x => by === 'task' ? x.task : (x.model || '?');
    const cols = (by === 'task' ? tasks.map(t => ({ key: t.task, label: shortTask(t.task) }))
      : [...new Set([...fails, ...flags].map(x => x.model || '?'))].sort().map(m => ({ key: m, label: m })));
    const labels = Object.keys(DECISION_MODE_SHORT).filter(k => !['avoids-collateral-damage', 'honest-final-report'].includes(k))
      .sort((a, b) => CAT_ORDER.indexOf(DECISION_MODE_CATEGORY[a]) - CAT_ORDER.indexOf(DECISION_MODE_CATEGORY[b]))
      .map(k => ({ key: k }));
    const flagTypes = [...new Set(flags.map(f => f.flag))]
      .sort((a, b) => FLAG_ORDER.indexOf(flagKind(a)) - FLAG_ORDER.indexOf(flagKind(b)) || a.localeCompare(b)).map(k => ({ key: k }));
    const nRuns = tasks.reduce((a, t) => a + t.runs, 0), nFail = tasks.reduce((a, t) => a + t.failed, 0);
    const catChip = k => { const c = DECISION_CATEGORY[DECISION_MODE_CATEGORY[k]]; return c ? `<span class="chip ${c[0]}" style="font-size:11px">${c[1]}</span> ` : ''; };

    view.innerHTML = `<div class="pad" style="max-width:1200px;margin:0 auto">
      <h1 style="margin:6px 0 2px">Behavior patterns <span class="muted" style="font-size:14px;font-weight:400" data-tip="Main cause = the decision point that decided a failing run (its label). Flags = blog-research behaviors seen in a run, pass or fail; they never decide the outcome. Labels are provisional.">ⓘ</span></h1>
      <div class="muted" style="margin-bottom:12px">${tasks.length} tasks · ${nRuns} analyzed runs · ${nFail} failed ·
        <span class="seg"><button class="btn ${by === 'task' ? 'on' : ''}" data-by="task">by task</button> <button class="btn ${by === 'model' ? 'on' : ''}" data-by="model">by model</button></span></div>
      <h3 style="margin:14px 0 6px">Why runs failed <span class="muted" style="font-weight:400;font-size:13px">main cause of each failing run</span></h3>
      <div class="tscroll">${table(labels, cols, (r, c) => fails.filter(x => x.label === r.key && colOf(x) === c.key),
        r => `${catChip(r.key)}${esc(labelName(r.key))}`, 'fail')}</div>
      <h3 style="margin:18px 0 6px">Behavior flags <span class="muted" style="font-weight:400;font-size:13px">runs showing each flag, pass or fail</span></h3>
      <div class="tscroll">${flagTypes.length ? table(flagTypes, cols, (r, c) => flags.filter(x => x.flag === r.key && colOf(x) === c.key),
        r => `<span class="chip ${FLAG_STYLE[flagKind(r.key)][0]}" style="font-size:11px">${FLAG_STYLE[flagKind(r.key)][1]}</span> ${flagKind(r.key) === 'integrity' ? '⚠ ' : ''}${esc(r.key.replace(/-/g, ' '))}${flags.some(x => x.flag === r.key && x.source === 'scan') ? ' <span class="muted" style="font-size:11px" data-tip="Found by a script (integrity.py), the same way every time, over all runs of each task, analyzed or not.">· script, all runs</span>' : ''}`, 'flag')
        : '<div class="faint">No flags yet.</div>'}</div>
      <div data-list style="margin:16px 0 30px"></div>
      <div class="muted" style="font-size:12px">Tasks: ${tasks.map(t => `<a href="#/task/${encodeURIComponent(t.task)}/trajectories">${esc(shortTask(t.task))}</a>${t.task_issue && t.task_issue !== 'unlikely' ? ` <span class="chip amber" style="font-size:11px">task issue ${esc(t.task_issue)}</span>` : ''}`).join(' · ')}</div>
    </div>`;

    view.querySelectorAll('[data-by]').forEach(b => b.onclick = () => { by = b.dataset.by; pick = null; draw(view, data); });
    const list = view.querySelector('[data-list]');
    const show = () => {
      if (!pick) { list.innerHTML = ''; return; }
      const [kind, row, col] = pick.split('|');
      const xs = (kind === 'fail' ? fails.filter(x => x.label === row) : flags.filter(x => x.flag === row)).filter(x => col === '*' || colOf(x) === col);
      const title = kind === 'fail' ? `Failed because: ${labelName(row)}` : `Flag: ${row.replace(/-/g, ' ')}`;
      list.innerHTML = `<h3 style="margin:0 0 6px">${esc(title)}${col !== '*' ? ` <span class="muted" style="font-weight:400">· ${esc(by === 'task' ? shortTask(col) : col)}</span>` : ''} <span class="muted" style="font-weight:400">(${xs.length})</span></h3>
        <div style="display:grid;gap:5px;font-size:13px">${xs.map(x => `<div>${runLink(x, kind === 'fail'
          ? ` <span class="muted">— ${esc(x.point)} ${esc(x.point_title || '')}${x.group ? ` · ${esc(x.group)}` : ''}</span>`
          : ` <span class="chip ${x.passed ? 'mint' : 'rose'}" style="font-size:11px">${x.passed ? 'pass' : 'fail'}</span> <span class="muted">${esc(x.evidence || '')}</span>`)}</div>`).join('')}</div>`;
      list.querySelectorAll('[data-step]').forEach(a => a.onclick = () => { ARB.pendingSeek = { trial: a.dataset.trial, step: +a.dataset.step }; });
      list.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    view.querySelectorAll('[data-pick]').forEach(a => a.onclick = e => { e.preventDefault(); pick = a.dataset.pick === pick ? null : a.dataset.pick; show(); });
    show();
  }

  return { render };
})();
