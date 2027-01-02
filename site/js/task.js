/* Task section: the task package's files, a file viewer, the agent's sandbox derived from the Dockerfile (agent
   view), and metadata with statistics of the downloaded runs. */
'use strict';

/* A collapsible file tree. files: [{path, size, lines, binary, ...}] (paths relative to the tree root). */
function FileTree(container, files, opts = {}) {
  const collapsed = new Set(opts.collapsed || []);
  let filter = '', selected = opts.selected || null;
  const root = { name: '', path: '', dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    let node = root, prefix = '';
    for (const part of parts.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      if (!node.dirs.has(part)) node.dirs.set(part, { name: part, path: prefix, dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push({ ...f, name: parts[parts.length - 1] });
  }
  const agg = node => {
    let size = 0, lines = 0, count = 0;
    for (const d of node.dirs.values()) { const a = agg(d); size += a.size; lines += a.lines; count += a.count; }
    for (const f of node.files) { size += f.size || 0; lines += f.lines || 0; count++; }
    node.agg = { size, lines, count };
    return node.agg;
  };
  agg(root);
  const matches = f => !filter || f.path.toLowerCase().includes(filter);
  const visible = node => node.files.some(matches) || [...node.dirs.values()].some(visible);

  function rows(node, depth, out) {
    for (const d of [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      if (!visible(d)) continue;
      const open = filter ? true : !collapsed.has(d.path);
      const zone = opts.zone ? opts.zone(d.path + '/', true) : '';
      out.push(`<div class="tree-row dir ${open ? '' : 'closed'}" data-dir="${esc(d.path)}" style="padding-left:${6 + depth * 14}px" title="${esc(d.path)}/">
        ${CARET}${folderIcon(open)}<span class="tname">${esc(d.name)}</span>${zone}
        <span class="tmeta"><span>${d.agg.count} files</span><span class="loc">${d.agg.lines ? fmt.num(d.agg.lines) + ' L' : ''}</span><span class="sz">${d.agg.size ? fmt.bytes(d.agg.size) : ''}</span></span></div>`);
      if (open) rows(d, depth + 1, out);
    }
    for (const f of [...node.files].sort((a, b) => a.name.localeCompare(b.name))) {
      if (!matches(f)) continue;
      const zone = opts.zone ? opts.zone(f.path, false, f) : '';
      const extra = opts.extra ? opts.extra(f) : '';
      out.push(`<div class="tree-row file ${f.path === selected ? 'sel' : ''} ${f.muted ? 'muted-row' : ''}" data-file="${esc(f.path)}" style="padding-left:${18 + depth * 14}px" title="${esc(f.title || f.path)}">
        ${fileIcon(f.name)}<span class="tname">${esc(f.name)}</span>${zone}${extra}
        <span class="tmeta">${f.binary ? '<span>binary</span>' : ''}<span class="loc">${f.lines != null ? fmt.num(f.lines) + ' L' : ''}</span><span class="sz">${f.size != null ? fmt.bytes(f.size) : ''}</span></span></div>`);
    }
  }
  function draw() {
    const out = [];
    rows(root, 0, out);
    list.innerHTML = out.join('') || '<div class="empty-note">No files match.</div>';
  }
  container.innerHTML = `${opts.noFilter ? '' : `<div class="tree-filter"><input type="search" placeholder="Filter ${root.agg.count} files…" aria-label="Filter files"><button class="btn" data-collapse data-tip="Collapse all folders">Collapse</button><button class="btn" data-expand data-tip="Expand all folders">Expand</button></div>`}<div class="tree"></div>`;
  const list = container.querySelector('.tree');
  container.querySelector('input')?.addEventListener('input', debounce(e => { filter = e.target.value.trim().toLowerCase(); draw(); }, 100));
  container.querySelector('[data-collapse]')?.addEventListener('click', () => {
    const all = []; const walk = n => { for (const d of n.dirs.values()) { all.push(d.path); walk(d); } }; walk(root);
    all.forEach(p => collapsed.add(p)); draw();
  });
  container.querySelector('[data-expand]')?.addEventListener('click', () => { collapsed.clear(); draw(); });
  list.addEventListener('click', e => {
    const dir = e.target.closest('[data-dir]');
    if (dir) { const p = dir.dataset.dir; collapsed.has(p) ? collapsed.delete(p) : collapsed.add(p); draw(); return; }
    const file = e.target.closest('[data-file]');
    if (file) { selected = file.dataset.file; draw(); opts.onOpen?.(files.find(f => f.path === selected)); }
  });
  draw();
  return { select(path) { selected = path; const parts = path.split('/'); for (let i = 1; i < parts.length; i++) collapsed.delete(parts.slice(0, i).join('/')); draw(); list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); } };
}

const TaskPage = (() => {
  function statTile(label, s, f = fmt.f3, tone, key) {
    const head = key ? `${esc(label)}${dirMark(key)}` : esc(label);
    if (!s) return `<div class="tile"><div class="k">${head}</div><div class="v faint">–</div></div>`;
    return `<div class="tile ${tone ? 'tone' : ''}" style="${tone ? toneStyle(s.mean, tone.lo ?? 0, tone.hi ?? 1, tone.dir ?? 1) : ''}" data-tip="${esc(`${key ? metricTip(key) + '\n\n' : label + '\n'}min ${f(s.min)} · median ${f(s.median)} · max ${f(s.max)}\nmean ${f(s.mean)} · sd ${f(s.sd)} · n=${s.n}`)}"><div class="k">${head}</div><div class="v">${f(s.mean)}</div><div class="s">${f(s.min)} – ${f(s.max)}</div></div>`;
  }

  function metaPanel(task, catalog) {
    return (body, api) => {
      body.classList.add('pad');
      const s = task.stats, cfg = task.config || {}, tcfg = cfg.task || {}, meta = cfg.metadata || {};
      const env = cfg.environment || {}, agent = cfg.agent || {}, ver = cfg.verifier || {};
      api.setSub(`${task.trials.length} downloaded runs`);
      api.tools(glossaryButton());
      const jobs = Object.entries(task.stats_by_job).map(([job, st]) => ({ job, st, t: task.trials.find(t => t.job === job) || {} }))
        .sort((a, b) => (b.st.reward?.mean ?? -1) - (a.st.reward?.mean ?? -1));
      const versions = task.versions.length > 1 ? `<dt>Versions</dt><dd>${task.versions.map(v => `<span class="chip ${v.hash === task.main_hash ? 'mint' : 'ghost'}" data-tip="${esc(v.hash)}">r${esc(v.revision ?? '?')} · ${esc(v.hash.slice(0, 8))} · ${v.trials} runs${v.hash === task.main_hash ? ' (shown)' : ''}</span>`).join(' ')}</dd>` : '';
      body.innerHTML = `
        <div class="section-title">Task</div>
        <dl class="kv">
          <dt>Hub package</dt><dd class="mono">${esc(task.task_name)}${task.main_hash ? ` <span class="muted">· content ${esc(task.main_hash.slice(0, 12))}${task.versions.find(v => v.hash === task.main_hash)?.revision != null ? ` · r${task.versions.find(v => v.hash === task.main_hash).revision}` : ''}</span>` : ''}</dd>
          ${versions}
          ${tcfg.description || cfg.description ? `<dt>Description</dt><dd>${esc(tcfg.description || cfg.description)}</dd>` : ''}
          <dt>Category</dt><dd>${esc([meta.category, meta.field, meta.subfield, meta.difficulty && `difficulty ${meta.difficulty}`].filter(Boolean).join(' · ') || '–')}</dd>
          <dt>Authors</dt><dd>${esc((tcfg.authors || []).map(a => a.name || a).join(', ') || meta.author_name || '–')}${meta.author_organization ? ` <span class="muted">· ${esc(meta.author_organization)}</span>` : ''}</dd>
          <dt>Agent timeout</dt><dd>${agent.timeout_sec != null ? fmt.dur(agent.timeout_sec) : '–'} · verifier ${ver.timeout_sec != null ? fmt.dur(ver.timeout_sec) : '–'}${ver.environment_mode ? ` · verifier mode ${esc(ver.environment_mode)}` : ''}</dd>
          <dt>Resources</dt><dd>${esc([env.cpus && `${env.cpus} CPU`, env.memory_mb && `${env.memory_mb} MB RAM`, env.memory && `${env.memory} RAM`, env.storage_mb && `${env.storage_mb} MB disk`, env.gpus ? `${env.gpus} GPU` : null].filter(Boolean).join(' · ') || '–')}</dd>
          <dt>Network</dt><dd>${env.allow_internet === true ? '<span class="chip amber">allow_internet = true</span>' : env.allow_internet === false ? '<span class="chip mint">no internet</span>' : '<span class="muted">not set</span>'}</dd>
          <dt>Image</dt><dd class="mono" style="font-size:11px">${env.docker_image ? esc(env.docker_image) + ' <span class="muted">(prebuilt)</span>' : 'built from environment/Dockerfile'}</dd>
          ${(tcfg.keywords || meta.tags || []).length ? `<dt>Keywords</dt><dd>${(tcfg.keywords || meta.tags).map(k => `<span class="chip ghost">${esc(k)}</span>`).join(' ')}</dd>` : ''}
        </dl>
        ${task.root ? `<details class="cfg-all"><summary class="muted">Every field of task.toml</summary><div class="cfg-tree">${Viewer.jsonHTML(task.config)}</div></details>` : '<div class="note warn">The task package was not downloaded; run <code>fetch_hub.py fetch … --tasks-only</code>.</div>'}
        <div class="section-title">Downloaded runs</div>
        <div class="tiles">
          ${statTile('Pass rate', s.passed, fmt.f3, {}, 'passed')}${statTile('Reward', s.reward, fmt.f3, {}, 'reward')}
          ${statTile('Output tokens', s.output_tokens, fmt.tokens, null, 'output_tokens')}${statTile('Input tokens', s.input_tokens, fmt.tokens, null, 'input_tokens')}
          ${statTile('Agent time', s.agent_minutes ? { ...s.agent_minutes } : null, v => fmt.dur(v * 60), null, 'agent_minutes')}
          ${statTile('Steps', s.steps, v => fmt.num(v), null, 'steps')}${statTile('Tool calls', s.tool_calls, v => fmt.num(v), null, 'tool_calls')}
          ${statTile('Cost (reported)', s.cost_usd, fmt.usd)}
        </div>
        <div class="section-title">Per configuration <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">· click a row to open its best run</span></div>
        <div class="tscroll" style="max-height:62vh;border:1px solid var(--line);border-radius:9px"><table class="t freeze" id="perJob"><thead><tr><th>Configuration</th><th class="r">Runs</th><th>${metricLabel('passed')}</th><th class="r">${metricLabel('steps')}</th><th class="r">${metricLabel('tool_calls', 'Tools')}</th><th class="r">${metricLabel('output_tokens', 'Out tok')}</th><th class="r">Cost</th><th class="r">${metricLabel('agent_minutes', 'Agent time')}</th></tr></thead><tbody>
        ${jobs.map(({ job, st, t }) => `<tr class="clickable" data-job="${esc(job)}"><td>${runLabel({ ...t, model: t.model_display || t.model })}</td><td class="r">${st.reward?.n ?? 0}</td><td>${Overview.rangeBar(st.passed, 0, 1)}</td>
          <td class="r">${fmt.num(st.steps?.mean, 0)}</td><td class="r">${fmt.num(st.tool_calls?.mean, 0)}</td><td class="r">${fmt.tokens(st.output_tokens?.mean)}</td><td class="r">${st.cost_usd ? fmt.usd(st.cost_usd.mean) : '–'}</td><td class="r">${st.agent_minutes ? fmt.dur(st.agent_minutes.mean * 60) : '–'}</td></tr>`).join('')}
        </tbody></table></div>`;
      const cfgAll = body.querySelector('.cfg-all');
      if (cfgAll) Viewer.bindJson(cfgAll);
      body.querySelector('#perJob').addEventListener('click', e => {
        const tr = e.target.closest('tr[data-job]');
        if (!tr) return;
        const best = task.trials.filter(t => t.job === tr.dataset.job).sort((a, b) => (b.metrics.reward ?? -1) - (a.metrics.reward ?? -1))[0];
        if (best) setHash(['task', task.id, 'trajectories'], { trial: best.id });
      });
    };
  }

  const ZONES = {
    'environment/': ['peach', 'container build context', 'environment/: the Dockerfile and the files it copies into the agent\'s container (see the sandbox panel for where each lands).'],
    'tests/': ['ghost', 'verifier', 'tests/: run by the verifier after the agent stops. Never visible to the agent.'],
    'solution/': ['ghost', 'oracle', 'solution/: the reference solution (run in place of the agent by the oracle). Never visible to the agent.'],
  };

  function render(view, task, params, catalog) {
    view.innerHTML = `<div class="page-head"><div><h1>${esc(task.name)} <span class="chip ghost">${esc(task.bench_title)}</span></h1><p>Hub task <span class="mono">${esc(task.task_name)}</span>${task.root ? ` · stored in <span class="mono">${esc(task.root)}/</span>` : ' · task package not downloaded'}. ${task.trials.length} downloaded runs; open <a href="#/task/${encodeURIComponent(task.id)}/trajectories">Trajectories</a> to replay them.</p></div></div><div id="board"></div>`;
    if (!task.root) return;
    let current = params.file || (task.files.some(f => f.path === 'instruction.md') ? 'instruction.md' : task.files[0]?.path);
    const openFile = (path, opts = {}) => {
      current = path;
      updateParams({ file: path });
      const api = ARB.board.show('viewer');
      const f = task.files.find(x => x.path === path);
      Viewer.open(api.body, { task, path: `${task.root}/${path}`, file: f, title: path, ...opts });
      api.setSub(path);
    };
    ARB.openTaskFile = openFile;
    new Board($('#board', view), {
      key: 'task',
      panels: [
        { id: 'human', title: 'Files — task package', icon: 'tree', x: 0, y: 0, w: 3, h: 20, bodyClass: 'flex', render: (body, api) => {
          api.setSub(`${task.files.length} files · ${task.root}/`);
          const tree = FileTree(body, task.files, {
            selected: current,
            collapsed: task.files.length > 60 ? [...new Set(task.files.map(f => f.path.split('/').slice(0, 2).join('/')).filter(p => p.includes('/')))] : [],
            zone: (path, isDir) => isDir && ZONES[path] ? `<span class="zone chip ${ZONES[path][0]}" data-tip="${esc(ZONES[path][2])}">${ZONES[path][1]}</span>` : '',
            onOpen: f => openFile(f.path),
          });
          body.querySelector('.tree-filter').style.position = 'sticky';
          const t = body.querySelector('.tree'); t.style.overflow = 'auto'; t.style.flex = '1';
          ARB.humanTree = tree;
        } },
        { id: 'viewer', title: 'File viewer', icon: 'file', x: 3, y: 0, w: 5, h: 20, bodyClass: 'flex', render: (body, api) => {
          const f = task.files.find(x => x.path === current);
          Viewer.open(body, { task, path: `${task.root}/${current}`, file: f, title: current });
          api.setSub(current);
        } },
        { id: 'agent', title: 'Sandbox — agent view', icon: 'box', x: 8, y: 0, w: 4, h: 20, bodyClass: 'flex', render: (body, api) => AgentView(body, api, task, openFile) },
        { id: 'meta', title: 'Task metadata & run statistics', icon: 'info', x: 0, y: 20, w: 12, h: 18, render: metaPanel(task, catalog) },
      ],
    });
  }

  return { render };
})();

/* Agent view: what the task's container holds, derived from environment/Dockerfile and task.toml. */
function AgentView(body, api, task, openFile) {
  const which = 'task';
  const draw = () => {
    const av = task.agent_view;
    const tcfg = task.config || {};
    const files = [];
    for (const m of av.mounts) {
      for (const f of m.files) {
        const meta = task.files.find(x => x.path === f.from) || {};
        files.push({ path: f.to.replace(/^\//, ''), size: meta.size, lines: meta.lines, binary: meta.binary, from: f.from, line: m.line, title: `${f.to}\n← ${f.from} (Dockerfile line ${m.line})` });
      }
    }
    const art = Array.isArray(av.artifacts) ? av.artifacts : [];
    for (const a of art) {
      const p = typeof a === 'string' ? a : a.source;
      if (p && !files.some(f => '/' + f.path === p)) files.push({ path: p.replace(/^\//, ''), output: true, title: `${p}\nwritten by the agent; collected after the run` });
    }
    const hidden = av.hidden.map(h => `<li><span class="mono">${esc(h.path)}</span> <span class="muted">(${h.files} files) — ${esc(h.why)}</span></li>`).join('');
    const net = av.network || {};
    const netTxt = net.allow_internet === true ? '<span class="chip amber">internet allowed</span>' : net.allow_internet === false ? '<span class="chip mint">no internet</span>' : '<span class="muted">network not restricted in task.toml</span>';
    const steps = av.steps.map(s => `<div class="dstep" data-line="${s.line}" style="display:grid;grid-template-columns:30px 70px minmax(0,1fr);gap:6px;padding:2px 10px;cursor:pointer;font-size:11.5px" data-tip="Open the Dockerfile at line ${s.line}"><span class="faint num" style="text-align:right">${s.line}</span><b class="mono" style="color:var(--tk-keyword)">${esc(s.op)}</b><span class="mono" style="overflow-wrap:anywhere;white-space:pre-wrap">${esc(s.args.length > 400 ? s.args.slice(0, 400) + ' …' : s.args)}${s.note ? ` <span class="muted">(${esc(s.note)})</span>` : ''}</span></div>`).join('');
    body.innerHTML = `
      ${task.container_rule !== 'dockerfile' ? `<div class="note warn" style="margin:8px 10px">The Dockerfile copies no files that could be resolved; the trajectory view assumes <code>environment/&lt;x&gt;</code> lands at <code>/app/&lt;x&gt;</code>.</div>` : ''}
      <div style="overflow:auto;flex:1;min-height:0">
        <div style="padding:8px 10px;display:grid;gap:6px;font-size:12px">
          ${av.docker_image ? `<div class="note warn">task.toml sets <code>docker_image = ${esc(av.docker_image)}</code>: Harbor starts this prebuilt image, so the Dockerfile below may not be what runs.</div>` : ''}
          <dl class="kv"><dt>Base image</dt><dd class="mono" style="font-size:11px">${esc(av.base || '–')}</dd>
          <dt>Working dir</dt><dd class="mono">${esc(av.workdir)}</dd><dt>User</dt><dd class="mono">${esc(av.user)}</dd>
          <dt>Network</dt><dd>${netTxt}${net.network_mode ? ` <span class="chip ghost">${esc(net.network_mode)}</span>` : ''}</dd>
          ${Object.keys(av.resources).length ? `<dt>Resources</dt><dd>${esc(Object.entries(av.resources).map(([k, v]) => `${k} ${v}`).join(' · '))}</dd>` : ''}
          ${av.mcp_servers.length ? `<dt>MCP servers</dt><dd>${av.mcp_servers.map(m => `<span class="chip lav">${esc(m)}</span>`).join(' ')}</dd>` : ''}
          ${av.verifier ? `<dt>Verifier</dt><dd>${esc(av.verifier)} container</dd>` : ''}</dl>
        </div>
        <div class="section-title" style="padding:0 10px">Filesystem the agent can read <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">· from COPY/ADD (plus files baked into the base image, not listed)</span></div>
        <div class="agent-tree"></div>
        <div class="section-title" style="padding:0 10px">Not in the sandbox</div>
        <ul style="margin:0 0 8px;padding:0 10px 0 28px;font-size:12px">${hidden || '<li class="muted">nothing withheld</li>'}${av.context_not_copied.length ? `<li><span class="muted">${av.context_not_copied.length} build-context files not copied by the Dockerfile:</span> <span class="mono" style="font-size:11px">${av.context_not_copied.slice(0, 12).map(esc).join(', ')}${av.context_not_copied.length > 12 ? ' …' : ''}</span></li>` : ''}</ul>
        <div class="section-title" style="padding:0 10px">Dockerfile <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:400">· ${esc(av.dockerfile || 'none')}</span></div>
        <div style="padding-bottom:10px">${steps || '<div class="empty-note">No Dockerfile</div>'}</div>
      </div>`;
    const treeBox = body.querySelector('.agent-tree');
    if (files.length) {
      FileTree(treeBox, files, {
        noFilter: files.length < 30,
        collapsed: files.length > 60 ? [...new Set(files.map(f => f.path.split('/').slice(0, 3).join('/')).filter(p => p.split('/').length === 3))] : [],
        extra: f => f.output ? '<span class="chip mint" data-tip="Written by the agent and collected as an artifact">output</span>' : '',
        onOpen: f => { if (f.from) openFile(f.from); },
      });
    } else treeBox.innerHTML = '<div class="empty-note">The Dockerfile copies no files from the build context.</div>';
    body.querySelectorAll('.dstep').forEach(el => el.onclick = () => {
      const p = av.dockerfile.replace(task.root + '/', '');
      openFile(p, { ranges: [[+el.dataset.line, +el.dataset.line]] });
    });
    api.setSub(`${files.length} paths · what the agent's container holds`);
  };
  draw();
}

