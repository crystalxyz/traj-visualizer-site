/* Overview: one benchmark's tasks and configurations (leaderboard rows), from site/data/catalog.json. */
'use strict';

const Overview = (() => {
  function sortable(table, rows, cols, renderRow, initial) {
    let key = initial?.key, dir = initial?.dir || -1;
    const draw = () => {
      const sorted = key ? [...rows].sort((a, b) => {
        const va = cols.find(c => c.key === key).val(a), vb = cols.find(c => c.key === key).val(b);
        if (va == null) return 1; if (vb == null) return -1;
        return (va > vb ? 1 : va < vb ? -1 : 0) * dir;
      }) : rows;
      table.innerHTML = `<thead><tr>${cols.map(c => `<th class="${c.val ? 'sortable' : ''} ${c.r ? 'r' : ''}" data-key="${c.key}" ${c.tip && !c.m ? `data-tip="${esc(c.tip)}"` : ''}>${c.m ? metricLabel(c.m, c.label) : esc(c.label)}${key === c.key ? ` <span class="arrow">${dir > 0 ? '▴' : '▾'}</span>` : ''}</th>`).join('')}</tr></thead><tbody>${sorted.map(renderRow).join('')}</tbody>`;
      table.querySelectorAll('th.sortable').forEach(th => th.onclick = () => {
        if (key === th.dataset.key) dir = -dir; else { key = th.dataset.key; dir = -1; }
        draw();
      });
    };
    draw();
  }

  const rangeBar = (s, lo = 0, hi = 1) => {
    if (!s) return '<span class="faint">–</span>';
    const x = v => `${clamp((v - lo) / (hi - lo), 0, 1) * 100}%`;
    return `<div class="bar-cell" style="${toneStyle(s.mean, lo, hi)}"><div class="range-bar" data-tip="min ${fmt.f3(s.min)} · mean ${fmt.f3(s.mean)} · max ${fmt.f3(s.max)} (n=${s.n})"><div class="track"></div><div class="span" style="left:${x(s.min)};width:calc(${x(s.max)} - ${x(s.min)})"></div><div class="mean" style="left:${x(s.mean)}"></div></div>${mv(s.mean, fmt.f3(s.mean))}</div>`;
  };
  const pct = v => v == null ? '–' : `${(+v).toFixed(1)}%`;

  function render(view, catalog) {
    const { params } = parseHash();
    if (!catalog.benches.length) {
      view.innerHTML = `<div class="note warn" style="margin:20px;max-width:760px">No data yet. Download some trials first, e.g. <code>python3 fetch_hub.py fetch tbsci --tasks 10 --per-task 1</code>, then rebuild (<code>python3 build.py serve --open</code>).</div>`;
      return;
    }
    const bench = catalog.benches.find(b => b.id === params.bench) || catalog.benches.find(b => b.id === 'tbsci') || catalog.benches[0];
    const tasks = catalog.tasks.filter(t => t.bench === bench.id);
    const jobs = catalog.jobs.filter(j => j.bench === bench.id);
    view.innerHTML = `<div class="hero"><div class="seg" style="margin-bottom:10px">${catalog.benches.map(b => `<button data-bench="${esc(b.id)}" aria-pressed="${b.id === bench.id}">${esc(b.title)}</button>`).join('')}</div>
      <h1>${esc(bench.title)}</h1><p>${esc(bench.description || '')} Official Harbor Hub leaderboard <span class="mono">${esc(bench.leaderboard || '')}</span>: ${bench.rows} configurations, ${fmt.num(bench.listed_trials)} public trials over ${bench.listed_tasks} tasks. Downloaded here: <b>${fmt.num(bench.downloaded_trials)}</b> trials, <b>${bench.downloaded_tasks}</b> task packages. Pick a task to see its files, sandbox and trajectories.</p></div><div id="board"></div>`;
    view.querySelectorAll('[data-bench]').forEach(b => b.onclick = () => setHash([], { bench: b.dataset.bench }));
    new Board($('#board', view), {
      key: 'overview',
      panels: [
        { id: 'tasks', title: 'Tasks', icon: 'list', x: 0, y: 0, w: 12, h: 16, render: (body, api) => {
          api.setSub(`${tasks.length} tasks with downloaded runs or files · click a row to open it`);
          api.tools(glossaryButton(['reward', 'passed']));
          body.innerHTML = '<table class="t freeze"></table>';
          const cols = [
            { key: 'name', label: 'Task', val: t => t.name },
            { key: 'category', label: 'Category', val: t => t.category },
            { key: 'difficulty', label: 'Difficulty', val: t => t.difficulty },
            { key: 'files', label: 'Files', r: true, val: t => t.files, tip: 'Files in the task package, and its size' },
            { key: 'jobs', label: 'Configs', r: true, val: t => t.jobs, tip: 'Configurations with a downloaded run of this task' },
            { key: 'trials', label: 'Runs', r: true, val: t => t.trials },
            { key: 'passed', label: 'Pass rate', m: 'passed', val: t => t.passed?.mean },
          ];
          sortable(body.firstElementChild, tasks, cols, t => `<tr class="clickable" data-task="${esc(t.id)}">
            <td><a href="#/task/${encodeURIComponent(t.id)}/task"><b>${esc(t.name)}</b></a>${t.versions > 1 ? ` <span class="chip ghost" data-tip="Downloaded runs used ${t.versions} versions of this task">${t.versions} versions</span>` : ''}</td>
            <td class="muted">${esc(t.category || '')}</td><td class="muted">${esc(t.difficulty || '')}</td>
            <td class="r num" style="white-space:nowrap">${t.has_files ? `${t.files} <span class="muted">· ${fmt.bytes(t.bytes)}</span>` : '<span class="faint" data-tip="Task package not downloaded">–</span>'}</td>
            <td class="r num">${t.jobs}</td><td class="r num">${t.trials}</td><td>${rangeBar(t.passed)}</td></tr>`, { key: 'name', dir: 1 });
          body.addEventListener('click', e => { const tr = e.target.closest('tr[data-task]'); if (tr && !e.target.closest('a')) location.hash = `#/task/${encodeURIComponent(tr.dataset.task)}/task`; });
        } },
        { id: 'jobs', title: 'Configurations (leaderboard rows)', icon: 'chart', x: 0, y: 16, w: 12, h: 14, render: (body, api) => {
          api.setSub('Hub accuracy covers every trial of the row; the other columns only the downloaded ones');
          api.tools(glossaryButton());
          body.innerHTML = '<table class="t freeze"></table>';
          const cols = [
            { key: 'label', label: 'Configuration', val: j => j.label },
            { key: 'hub', label: 'Hub accuracy', r: true, val: j => j.hub_accuracy, tip: 'The leaderboard\'s accuracy for this row (all trials, from the Hub)' },
            { key: 'reward', label: 'Pass rate (downloaded)', m: 'passed', val: j => j.reward_task_mean },
            { key: 'trials', label: 'Runs', r: true, val: j => j.trials },
            { key: 'tasks', label: 'Tasks', r: true, val: j => j.tasks },
            { key: 'minutes', label: 'Agent min', m: 'agent_minutes', r: true, val: j => j.stats.agent_minutes?.mean },
            { key: 'out', label: 'Output tokens', m: 'output_tokens', r: true, val: j => j.stats.output_tokens?.mean },
            { key: 'cost', label: 'Cost / run', r: true, val: j => j.stats.cost_usd?.mean, tip: 'Mean reported cost of the downloaded runs' },
            { key: 'steps', label: 'Steps', m: 'steps', r: true, val: j => j.stats.steps?.mean },
            { key: 'issues', label: 'Refusals / timeouts / errors', m: 'failures', r: true, val: j => j.errors + j.timeouts + j.refusals },
          ];
          const fails = j => (j.refusals + j.timeouts + j.errors) / Math.max(1, j.trials);
          sortable(body.firstElementChild, jobs, cols, j => `<tr>
            <td data-tip="${esc(j.job)}">${runLabel({ model: j.model_display || j.model, agent: j.agent, effort: j.effort })}</td>
            <td class="r num"><b>${pct(j.hub_accuracy)}</b>${j.hub_metrics?.accuracy_stderr != null ? ` <span class="muted">± ${(+j.hub_metrics.accuracy_stderr).toFixed(1)}</span>` : ''}</td>
            <td><div class="bar-cell" style="${toneStyle(j.reward_task_mean)}"><div class="minibar" data-tip="${fmt.f3(j.reward_task_mean)} ± ${fmt.f3(j.reward_se)} over ${j.tasks} tasks"><i style="width:${(j.reward_task_mean || 0) * 100}%"></i></div><span class="num">${mv(j.reward_task_mean, fmt.f3(j.reward_task_mean))}</span></div></td>
            <td class="r">${j.trials}</td><td class="r">${j.tasks}</td><td class="r">${fmt.num(j.stats.agent_minutes?.mean, 1)}</td><td class="r">${fmt.tokens(j.stats.output_tokens?.mean)}</td>
            <td class="r">${j.stats.cost_usd ? fmt.usd(j.stats.cost_usd.mean) : '–'}</td><td class="r">${fmt.num(j.stats.steps?.mean, 1)}</td>
            <td class="r">${mv(fails(j), `${j.refusals} / ${j.timeouts} / ${j.errors}`, { lo: 0, hi: .15, dir: -1, tip: 'share of failed runs: fewer is better' })}</td></tr>`, { key: 'hub', dir: -1 });
        } },
        { id: 'about', title: 'Data', icon: 'doc', x: 0, y: 30, w: 12, h: 10, render: async (body, api) => {
          body.classList.add('pad');
          api.setSub('README.md');
          try { body.innerHTML = `<div class="md" style="max-width:1000px">${md(await fetchText('README.md'))}</div>`; }
          catch (e) { body.innerHTML = `<div class="note warn">${esc(e.message)}</div>`; }
        } },
      ],
    });
  }

  return { render, sortable, rangeBar };
})();
