/* Router and page shell (adapted from autoreview/visualization). Routes:
     #/?bench=<id>                   overview of a benchmark's tasks and configurations
     #/task/<bench.task>/task        the task: files, sandbox (agent view), metadata and run statistics
     #/task/<bench.task>/trajectories   trajectories: flow chart + terminal replay + verifier output, A/B comparison
     #/task/<bench.task>/analysis    one run: its high-level flow (phases, key moments) beside the file flow chart
     #/patterns                      behavior patterns across every task that has decision points
   Query parameters: trial=<job>/<trial>, b=<second trial>, file=<path>. */
'use strict';

const TABS = [['task', 'Task'], ['trajectories', 'Trajectories'], ['analysis', 'Analysis']];

let lastRouteKey = null;

async function route() {
  const seq = ARB.routeSeq = (ARB.routeSeq || 0) + 1;
  const { parts, params } = parseHash();
  const view = $('#view');
  ARB.board?.destroy?.();
  ARB.board = null;
  ARB.cleanup?.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
  ARB.cleanup = [];
  const catalog = await loadCatalog().catch(e => null);
  if (!catalog) {
    view.innerHTML = `<div class="note warn" style="margin:20px;max-width:760px">The data could not be loaded. Start the visualizer with its launcher: double-click <code>traj-visualizer/open.command</code> (or run <code>python3 build.py serve --open</code> in traj-visualizer/). It builds the data, starts a local server and opens this page at the right address. Opening index.html directly as a file does not work, because the page reads the downloaded files over HTTP.</div>`;
    return;
  }
  ARB.catalog = catalog;
  Comments.init(catalog.comments);
  if (parts[0] === 'patterns') {
    renderChrome(catalog, null, null);
    $('#crumbs').innerHTML = `<a href="#/">All benchmarks</a><span class="sep">/</span><b>Behavior patterns</b>`;
    lastRouteKey = 'patterns';
    Patterns.render(view);
    return;
  }
  if (parts[0] === 'task' && parts[1]) {
    const id = parts[1];
    const tab = TABS.some(t => t[0] === parts[2]) ? parts[2] : 'task';
    renderChrome(catalog, id, tab);
    view.innerHTML = '<div class="loading">Loading task</div>';
    let task;
    try { task = await loadTask(id); if (seq !== ARB.routeSeq) return; } catch (e) { view.innerHTML = `<div class="note warn" style="margin:20px">Unknown task ${esc(id)}: ${esc(e.message)}</div>`; return; }
    ARB.task = task;
    const key = `${id}/${tab}`;
    lastRouteKey = key;
    view.innerHTML = '';
    ({ task: TaskPage, trajectories: TrajectoryPage, analysis: AnalysisPage }[tab]).render(view, task, params, catalog);
  } else {
    renderChrome(catalog, null, null);
    lastRouteKey = 'overview';
    Overview.render(view, catalog);
  }
}

function renderChrome(catalog, taskId, tab) {
  const crumbs = $('#crumbs');
  if (taskId) {
    const bench = taskId.split('.')[0];
    const options = catalog.tasks.filter(t => t.bench === bench).map(t => `<option value="${esc(t.id)}" ${t.id === taskId ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    const btitle = (catalog.benches.find(b => b.id === bench) || {}).title || bench;
    crumbs.innerHTML = `<a href="#/?bench=${encodeURIComponent(bench)}">${esc(btitle)}</a><span class="sep">/</span><select id="taskPick" aria-label="Task">${options}</select>`;
    $('#taskPick').onchange = e => { const { params } = parseHash(); setHash(['task', e.target.value, tab], { }); };
  } else {
    crumbs.innerHTML = `<b>All benchmarks</b> <a class="btn" href="#/patterns" style="margin:0 6px">Behavior patterns</a><span class="muted">· ${catalog.benches.length} benchmarks · ${catalog.tasks.length} tasks · ${catalog.jobs.length} configurations · built ${esc(fmt.date(catalog.built_at))}</span>`;
  }
  const tabs = $('#tabs');
  tabs.hidden = !taskId;
  tabs.innerHTML = taskId ? TABS.map(([k, label]) => `<button role="tab" aria-selected="${k === tab}" data-tab="${k}">${label}</button>`).join('') : '';
  tabs.querySelectorAll('button').forEach(b => {
    b.onclick = () => {
      const { params } = parseHash();
      const keep = {};
      if (params.trial) keep.trial = params.trial;
      if (params.b && b.dataset.tab === 'trajectories') keep.b = params.b;
      setHash(['task', taskId, b.dataset.tab], keep);
    };
  });
}

ARB.rerender = () => route();

function showHelp() {
  openModal(`<h2>How to use the visualizer</h2><div class="md">
  <p>Every section is a board of <b>panels</b>. Drag a panel by its header, drag the edge between two panels to resize both, double-click a header (or ⤢) to maximize it, and × to hide it. <b>Panels</b> in the top bar brings hidden panels back and resets the layout. Layouts are remembered per section in this browser.</p>
  <ul>
    <li><b>Overview</b>: pick a benchmark; the tasks table shows each task's downloaded runs and pass rate, the configurations table each leaderboard row (agent · model · effort) with the Hub's accuracy and the downloaded runs' numbers.</li>
    <li><b>Task</b>: the task package the runs used (files, with previews), the agent's sandbox derived from environment/Dockerfile and task.toml, and per-configuration statistics. Click a configuration to open its best run.</li>
    <li><b>Analysis</b>: one run at a time, in two levels. Level 1: the run's stages along the main line and the branches the agent tried off it, wrong branches flagged and left unconnected (from the run's analysis; without one, phases inferred from the tool calls). Click a stage or branch for level 2: its steps one by one, with key moments named; <b>‹ All stages</b> goes back. The file flow chart on the right follows every click.</li>
    <li><b>Trajectories</b>: one run as a flow chart of the container files the agent read and wrote, a terminal replay on the same clock, and the verifier's output. Pick a B run to compare side by side or stacked.</li>
  </ul>
  <h3>Terms</h3>
  <dl class="kv terms">${TERMS.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>
  <p>Data: the public Harbor Hub leaderboards, downloaded by <code>fetch_hub.py</code> into <code>data/</code>. Reads and writes in the flow chart are inferred from tool calls and shell commands.</p>
  <p>Keyboard: <code>Esc</code> closes a maximized panel or dialog. In a replay, <code>Space</code> plays/pauses and <code>←</code>/<code>→</code> step.</p></div>`);
}

window.addEventListener('hashchange', route);
window.addEventListener('DOMContentLoaded', () => {
  $('#themeBtn').onclick = () => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  $('#panelsBtn').onclick = e => {
    if (ARB.board) ARB.board.menu(e.currentTarget);
    else openMenu(e.currentTarget, '<div class="empty">This page has no panels to rearrange. Open a task to get panel boards.</div>', () => {});
  };
  $('#helpBtn').onclick = showHelp;
  $('#commentBtn').onclick = () => Comments.setMode(!Comments.state.mode);
  $('#threadsBtn').onclick = () => Comments.openDrawer();
  route();
});
