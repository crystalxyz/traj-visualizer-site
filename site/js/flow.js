/* Flow chart of one trajectory: every file is a stream whose width is its size, the agent's steps run along the top
   and feed changes into the streams. Adapted from visualization/prompts/template_Task Trajectory Flow Vis.html and
   wrapped in a factory so that several charts can live on one page (ids are prefixed per instance) and so that an
   external replay clock (opts.player) can drive the playhead in sync with the terminal replay.

   FlowChart(root, RUNS, opts) -> api
     opts.player      { head, toggle(), seek(step), playing } — when set, play/seek go through the shared clock
     opts.mode        'all' | 'critical' (initial step mode)
     opts.pick        id of the initial choice of run.picks (what counts as a critical step); falls back to the first
     opts.onPick(id)  called when the user picks another one
     opts.onAsk(fresh)  called to ask AI for steps: a new question (true), or a change to the one shown (false)
     opts.collapsed   folder paths to start collapsed when nothing is hidden (see startFold)
     opts.onStepClick(step)  called when the user clicks a step, a change or a read mark */
'use strict';
let FLOW_SEQ = 0;

function FlowChart(root, RUNS, opts = {}) {
const UID = `fc${++FLOW_SEQ}-`;
let destroyed = false;
root.classList.add('flow');
root.innerHTML = `
  <div style="display:none"><h1 id="${UID}taskTitle"></h1><div id="${UID}runs" class="seg"></div><p id="${UID}instruction"></p></div>
  <div class="flow-main ${opts.side === false ? 'no-side' : ''}">
    <section class="card" aria-label="File changes across steps">
      <div class="bar">
        <button class="play" id="${UID}play" aria-label="Replay the run"></button>
        <div class="readout" id="${UID}readout" aria-live="off"></div>
        <div class="track" id="${UID}track"><svg id="${UID}stepbar" aria-label="Step bar. Drag to move through the run."></svg></div>
        <div class="bar-tools">
          ${opts.player ? speedControl() : ''}
          <label class="pick" id="${UID}pickBox"><span>Show critical steps by</span><select id="${UID}pick" aria-label="What counts as a critical step"></select></label>
          <button class="pick-ask" id="${UID}pickAsk" title="Describe the steps you want to see, and an AI model finds them in this run, with your own API key" ${opts.onAsk ? '' : 'hidden'}>+ Ask AI</button>
          <button class="pick-edit" id="${UID}pickEdit" title="Change the prompt" hidden>Edit prompt</button>
          <span class="pick-by" id="${UID}pickBy" hidden></span>
          <div class="seg" id="${UID}modes" role="group" aria-label="Choose which steps to show"></div>
          <div class="seg" id="${UID}zoom" role="group" aria-label="Zoom"></div>
        </div>
      </div>
      <p class="how">Each row is a file, each column a step. A mark on a row is the step that changed that file.</p>
      <div class="stats" id="${UID}stats" style="padding:0 12px 6px"></div>
      <details class="found" id="${UID}found" hidden><summary></summary><ol></ol></details>
      <div class="wrap">
        <div class="matrix" id="${UID}matrix">
          <div id="${UID}inner">
            <div class="m-head">
              <div class="corner" id="${UID}corner">Agent steps</div>
              <svg id="${UID}head" role="img" aria-label="Agent steps and what happened at each one"></svg>
            </div>
            <div class="m-body">
              <div class="tree" id="${UID}tree"></div>
              <div class="stage" id="${UID}stage">
                <svg id="${UID}grid" aria-hidden="true"></svg>
                <svg id="${UID}marks" aria-label="File version map"></svg>
              </div>
            </div>
          </div>
        </div>
        <canvas id="${UID}fx" aria-hidden="true"></canvas>
      </div>
      <details class="key"><summary>Legend and file filters<span id="${UID}hiding"></span></summary><div class="key-in" id="${UID}key"></div></details>
    </section>
    <aside class="card" id="${UID}panel" aria-label="Change details" aria-live="polite"></aside>
  </div>`;

const ICONS = {"file-braces":"<path class=\"page\" d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1\" /> <path d=\"M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0-1-1\" />","file-check":"<path class=\"page\" d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"m9 15 2 2 4-4\" />","file-code":"<path class=\"page\" d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"M10 12.5 8 15l2 2.5\" /> <path d=\"m14 12.5 2 2.5-2 2.5\" />","file-cog":"<path class=\"page\" d=\"M15 8a1 1 0 0 1-1-1V2a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8z\" /> <path d=\"M20 8v12a2 2 0 0 1-2 2h-4.182\" /> <path d=\"m3.305 19.53.923-.382\" /> <path d=\"M4 10.592V4a2 2 0 0 1 2-2h8\" /> <path d=\"m4.228 16.852-.924-.383\" /> <path d=\"m5.852 15.228-.383-.923\" /> <path d=\"m5.852 20.772-.383.924\" /> <path d=\"m8.148 15.228.383-.923\" /> <path d=\"m8.53 21.696-.382-.924\" /> <path d=\"m9.773 16.852.922-.383\" /> <path d=\"m9.773 19.148.922.383\" /> <circle cx=\"7\" cy=\"18\" r=\"3\" />","file-spreadsheet":"<path class=\"page\" d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"M8 13h2\" /> <path d=\"M14 13h2\" /> <path d=\"M8 17h2\" /> <path d=\"M14 17h2\" />","file-terminal":"<path class=\"page\" d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"m8 16 2-2-2-2\" /> <path d=\"M12 18h4\" />","file-text":"<path class=\"page\" d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"M10 9H8\" /> <path d=\"M16 13H8\" /> <path d=\"M16 17H8\" />","file":"<path class=\"page\" d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" />","folder-open":"<path class=\"page\" d=\"m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2\" />","folder":"<path class=\"page\" d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\" />"};
const CODE_FILES = /\.(go|py|js|jsx|ts|tsx|java|rs|rb|c|h|cc|cpp|cs|php|swift|kt|scala|lua|sql|html|css)$/;
const TEST_FILES = /(^|\/)(test_[^/]*|[^/]*_test\.[^/]*|[^/]*\.(test|spec)\.[^/]*)$/;

const FILE_H = 26, FOLDER_H = 20, PAD = 12, HEAD_H = 62, TAG_Y = 8, SPINE_Y = 46, NODE_R = 6.5;
const OP_NAME = { A: 'File added', M: 'File modified', D: 'File deleted', R: 'File renamed' };
const KIND_NAME = {
  user: 'Instruction', read: 'Read', search: 'Search', run: 'Run', plan: 'Plan', delegate: 'Delegate',
  change: 'File change', say: 'Message', system: 'System',
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = id => document.getElementById(UID + id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const round = v => Math.round(v * 10) / 10;

const S = {
  run: 0, mode: opts.mode || 'critical', pick: opts.pick || 'files', zoom: 1, view: 'preview', selection: null, head: 1, playing: false,
  collapsed: new Set(),
  fold: false, more: new Set(),   // fold the files that did not change; the folders ('' = the top) whose folded files are shown
  filter: { 'art-src': true, 'art-new': true, 'other-src': true, 'other-new': true },
};

/* Everything derived from the active run */
let D, R, cur = null, treeEls = new Map(), morphId = 0;

function loadRun(index) {
  D = RUNS[index];
  const files = new Map(D.files.map(f => [f.path, f]));
  const stepMap = new Map(D.steps.map(s => [s.step, s]));
  const byFile = new Map(), byStep = new Map(), reads = new Map();
  for (const c of D.changes) {
    for (const p of touched(c)) (byFile.get(p) || byFile.set(p, []).get(p)).push(c);
    (byStep.get(c.step) || byStep.set(c.step, []).get(c.step)).push(c);
  }
  for (const s of D.steps) for (const p of s.reads) (reads.get(p) || reads.set(p, []).get(p)).push(s.step);
  R = {
    files, stepMap, byFile, byStep, reads, N: D.totalSteps, changes: D.changes,
    changeMap: new Map(D.critical.map(c => [c.step, c])),   // what each step changed, whatever counts as critical
    root: buildTree(),
  };
  // the files to look at first: what changed or, when nothing did, what was read
  R.focus = new Set(byFile.size ? byFile.keys() : reads.keys());
  R.focusWord = byFile.size ? 'changed' : 'read';
  usePick();
}

/* The steps that count as critical: the user's choice from D.picks, or the first one when this run does not have it. */
function usePick() {
  const picks = D.picks || [{ id: 'files', label: 'Any file change', count: D.critical.length, critical: D.critical }];
  const p = picks.find(x => x.id === S.pick && x.count) || (/^custom/.test(S.pick) && picks.find(x => x.current && x.count)) || picks[0];
  R.pick = p;
  R.critical = p.critical;
  R.criticalSet = new Set(p.critical.map(c => c.step));
  R.criticalMap = new Map(p.critical.map(c => [c.step, c]));
  $('pickBox').hidden = !D.picks;
  const option = x => `<option value="${x.id}" ${x === p ? 'selected' : ''} ${x.count ? '' : 'disabled'}>${esc(x.label)} · ${x.count || esc(x.why || 0)}</option>`;
  const asked = picks.filter(x => x.custom);
  $('pick').innerHTML = picks.filter(x => !x.custom).map(option).join('') + (asked.length ? `<optgroup label="Your questions">${asked.map(option).join('')}</optgroup>` : '');
  $('pickBox').title = p.hint || '';
  $('pickEdit').hidden = !(p.custom && opts.onAsk);
  $('pickBy').hidden = !p.by;
  $('pickBy').textContent = p.by ? `found by ${p.by}` : '';
  renderFound(p);
}

/* What AI found, as a list above the chart: the answer in a sentence, then each step and why. Click one to go to it. */
function renderFound(p) {
  const box = $('found'), rows = p.critical.filter(c => c.moments);
  box.hidden = !rows.length;
  if (!rows.length) return;
  if (box.dataset.pick !== p.id) { box.dataset.pick = p.id; box.open = !!p.custom; }
  box.querySelector('summary').innerHTML = `${p.prompt ? `<b>“${esc(p.prompt)}”</b> ` : `<b>${esc(p.label)}</b> `}${esc(p.summary || '')}${p.spent ? ` <small>${esc(p.spent)}</small>` : ''}`;
  box.querySelector('ol').innerHTML = rows.map(c => `<li><button data-found="${c.step}"><b>${c.step}</b><span>${c.moments.map(m =>
    `<strong>${esc(m.title || 'Critical step')}</strong> ${esc([m.before, m.after].filter(Boolean).join(' → '))}`).join('<br>')}</span></button></li>`).join('');
}
function setPick(id) {
  S.pick = id;
  usePick();
  renderStats();
  drawBar();
  transition(computeLayout());
  if (S.selection?.type === 'step') renderStepPanel(S.selection.step);
  else if (S.selection?.type === 'change') renderChangePanel(R.changes[S.selection.id]);
}

function touched(c) { return c.toPath ? [c.path, c.toPath] : [c.path]; }
const fileKey = f => `${f.artifact ? 'art' : 'other'}-${f.source ? 'src' : 'new'}`;
const hue = f => (f.artifact ? 'c-art' : 'c-other');
const thick = lines => (lines <= 0 ? 2.5 : Math.min(17, 3 + Math.sqrt(lines) * 1.15));

function stepClass(s) {
  const c = R.criticalMap.get(s);
  if (!c) return 'plain';
  if (c.moments) return c.moments.some(m => m.decisive) ? 'turn decisive' : 'turn';
  if (s === R.N && !c.artifact && !c.other) return 'final';
  if (c.artifact && c.other) return 'both';
  return c.artifact ? 'art' : c.other ? 'other' : 'plain';
}

/* Tree structure */
function buildTree() {
  const root = { name: '', path: '', folders: new Map(), files: [] };
  for (const f of D.files) {
    const parts = f.path.split('/');
    let node = root, prefix = '';
    for (const part of parts.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      if (!node.folders.has(part)) node.folders.set(part, { name: part, path: prefix, folders: new Map(), files: [] });
      node = node.folders.get(part);
    }
    node.files.push({ ...f, name: parts[parts.length - 1] });
  }
  compact(root);
  return root;
}
function compact(node) {
  for (const folder of node.folders.values()) {
    while (folder.folders.size === 1 && !folder.files.length) {
      const child = [...folder.folders.values()][0];
      folder.name = `${folder.name}/${child.name}`;
      folder.path = child.path;
      folder.folders = child.folders;
      folder.files = child.files;
    }
    compact(folder);
  }
}
/* The list shows only the files the run changed (or, in a run that changed nothing, the files it read): the others are
   hidden, and folders with nothing to show are left out. "Expand all" shows every file with every folder open. */
function startFold(on) {
  S.fold = on && !!R.focus.size && D.files.length > R.focus.size;
  S.more.clear();
  S.collapsed.clear();
  if (!on) return;
  if (!S.fold) (opts.collapsed || []).forEach(p => S.collapsed.add(p));
}
function allFolders(node, fn) { for (const f of node.folders.values()) { fn(f); allFolders(f, fn); } }
/* how many files a folder holds (that the filters let through), and how many of them changed */
function tally(node) {
  const t = { all: 0, focus: 0 };
  for (const f of node.files) if (S.filter[fileKey(f)]) { t.all++; if (R.focus.has(f.path)) t.focus++; }
  for (const f of node.folders.values()) { const c = tally(f); t.all += c.all; t.focus += c.focus; }
  return t;
}
const visible = node => node.files.some(f => S.filter[fileKey(f)]) || [...node.folders.values()].some(visible);
function flatten(node, depth, out) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const folders = [...node.folders.values()].filter(visible).sort(byName).map(folder => ({ folder, ...tally(folder) }));
  const files = node.files.filter(f => S.filter[fileKey(f)]).sort(byName);
  const quiet = S.fold ? folders.reduce((n, f) => n + (f.focus ? 0 : f.all), 0) + files.filter(f => !R.focus.has(f.path)).length : 0;
  const hide = quiet > 0;
  for (const { folder, all, focus } of folders) {
    if (hide && !focus) continue;
    const open = !S.collapsed.has(folder.path);
    out.push({ key: folder.path, kind: 'folder', path: folder.path, name: folder.name, depth, open, all, focus, h: FOLDER_H });
    if (open) flatten(folder, depth + 1, out);
  }
  for (const f of files) if (!hide || R.focus.has(f.path)) out.push({ key: f.path, kind: 'file', ...f, depth, h: FILE_H });
}

/* Layout: one x position for every step, one y for every row */
function computeLayout() {
  const rows = [];
  flatten(R.root, 0, rows);
  let y = 0;
  for (const r of rows) { r.y = y; y += r.h; r.alpha = 1; }
  const longest = Math.max(0, ...rows.map(r => 14 + r.depth * 12 + r.name.length * 6.7 + (r.kind === 'file' ? 74 : 52)));
  const narrow = innerWidth < 760;
  const box = $('matrix').clientWidth;
  const treeW = narrow ? 150 : Math.round(Math.min(Math.max(210, longest), 320, box * .34));
  const view = box - treeW - PAD * 2;
  const X = new Float64Array(R.N + 2);
  let col;
  if (S.mode === 'all') {
    col = Math.max(11, view / R.N) * S.zoom;
    for (let s = 1; s <= R.N; s++) X[s] = PAD + (s - .5) * col;
  } else {
    const list = R.critical;
    col = Math.max(24, view / list.length) * S.zoom;
    list.forEach((c, i) => { X[c.step] = PAD + (i + .5) * col; });
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1].step, b = list[i].step;
      for (let s = a + 1; s < b; s++) X[s] = lerp(X[a], X[b], (s - a) / (b - a));
    }
  }
  const gridW = S.mode === 'all' ? R.N * col + PAD * 2 : R.critical.length * col + PAD * 2;
  return { X, col, gridW, rows, map: new Map(rows.map(r => [r.key, r])), treeW, height: y, m: S.mode === 'all' ? 1 : 0 };
}

function anchorY(layout, key, fallback) {
  let path = key;
  while (path.includes('/')) {
    path = path.slice(0, path.lastIndexOf('/'));
    const r = layout.map.get(path);
    if (r) return r.y;
  }
  return fallback;
}

function mix(a, b, t) {
  const X = new Float64Array(a.X.length);
  for (let i = 0; i < X.length; i++) X[i] = lerp(a.X[i], b.X[i], t);
  const rows = b.rows.map(r => {
    const old = a.map.get(r.key);
    return { ...r, y: lerp(old ? old.y : anchorY(a, r.key, r.y), r.y, t), alpha: old ? 1 : t };
  });
  for (const r of a.rows) {
    if (!b.map.has(r.key)) rows.push({ ...r, y: lerp(r.y, anchorY(b, r.key, r.y), t), alpha: (1 - t) * r.alpha });
  }
  return {
    X, rows, map: new Map(rows.map(r => [r.key, r])), col: lerp(a.col, b.col, t), gridW: lerp(a.gridW, b.gridW, t),
    treeW: lerp(a.treeW, b.treeW, t), height: lerp(a.height, b.height, t), m: lerp(a.m, b.m, t),
  };
}

function transition(next, ms = 620) {
  cancelAnimationFrame(morphId);
  if (!cur || reduced || !ms || document.hidden) {
    cur = next;
    settle();
    return;
  }
  const from = cur, start = performance.now();
  tracks = [];
  renderTree(mix(from, next, 0).rows);
  const frame = now => {
    const t = clamp((now - start) / ms, 0, 1);
    cur = mix(from, next, easeInOut(t));
    placeTree();
    paint();
    if (t < 1) morphId = requestAnimationFrame(frame);
    else { cur = next; settle(); }
  };
  morphId = requestAnimationFrame(frame);
}

function settle() {
  renderTree(cur.rows);
  paint();
  sizeFx();
  buildTracks();
  drawBar();
  syncBrush();
}

/* Tree column */
function renderTree(rows) {
  treeEls = new Map();
  $('tree').innerHTML = rows.map(r => {
    const indent = 14 + r.depth * 12;
    if (r.kind === 'folder') {
      return `<div class="row folder ${r.open ? '' : 'closed'}" data-folder="${esc(r.path)}" data-key="${esc(r.key)}" role="button" tabindex="0" aria-expanded="${r.open}" title="${esc(r.path)} · ${r.all} ${r.all === 1 ? 'file' : 'files'}, ${r.focus} ${R.focusWord}" style="height:${r.h}px;padding-left:${indent}px">
        <svg class="caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.2 5 6.8 8 3.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        ${folderIcon(r.path, r.open)}<span class="name">${esc(r.name)}/</span>${r.open ? '' : `<span class="count">${r.focus ? `${r.focus} of ${r.all}` : r.all}</span>`}</div>`;
    }
    if (r.kind === 'more') {
      return `<div class="row more" data-more="${esc(r.path)}" data-key="${esc(r.key)}" role="button" tabindex="0" aria-expanded="${r.open}" title="${r.open ? 'Hide' : 'Show'} the files here that were not ${R.focusWord}" style="height:${r.h}px;padding-left:${indent + 15}px"><span class="name">${esc(r.name)}</span></div>`;
    }
    const fate = fileFate(r.path);
    return `<div class="row file ${r.artifact ? 'art' : 'other'} ${fate ? 'gone' : ''}" data-file="${esc(r.path)}" data-key="${esc(r.key)}" role="button" tabindex="0" title="${esc(r.path)}" style="height:${r.h}px;padding-left:${indent + 4}px">
      ${fileIcon(r.path, r.artifact, r.source)}<span class="name">${esc(r.name)}</span>${fate ? `<span class="state">${fate}</span>` : ''}</div>`;
  }).join('');
  $('tree').querySelectorAll('.row').forEach(el => treeEls.set(el.dataset.key, el));
  placeTree();
  applySelection();
}
function placeTree() {
  for (const r of cur.rows) {
    const el = treeEls.get(r.key);
    if (el) { el.style.transform = `translateY(${r.y}px)`; el.style.opacity = r.alpha; }
  }
}
function fileFate(path) {
  const list = R.byFile.get(path);
  const last = list && list[list.length - 1];
  if (!last) return '';
  if (last.op === 'D') return 'deleted';
  return last.op === 'R' && last.path === path ? 'renamed' : '';
}
function iconName(path) {
  if (TEST_FILES.test(path)) return 'file-check';
  if (CODE_FILES.test(path)) return 'file-code';
  if (/\.(csv|tsv|xlsx?)$/.test(path)) return 'file-spreadsheet';
  if (/\.(md|markdown|rst|txt|log)$/.test(path)) return 'file-text';
  if (/\.json$/.test(path)) return 'file-braces';
  if (/\.(ya?ml|toml|ini|cfg|conf|env)$/.test(path)) return 'file-cog';
  if (/\.(sh|bash|zsh)$/.test(path)) return 'file-terminal';
  return 'file';
}
/* The icon shows the file type, its color the artifact status, and its corner badge the origin. */
function fileIcon(path, artifact, source) {
  const badge = source
    ? '<circle cx="5" cy="5" r="3.8"/>'
    : '<rect x="2" y="2" width="6" height="6" rx="1.2" transform="rotate(45 5 5)"/>';
  return `<span class="ficon ${artifact ? 'art' : 'other'}" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[iconName(path)]}</svg><svg class="badge" viewBox="0 0 10 10">${badge}</svg></span>`;
}
const iconFor = path => { const f = R.files.get(path); return f ? fileIcon(path, f.artifact, f.source) : ''; };
function folderIcon(path, open) {
  const art = D.files.some(f => f.artifact && f.path.startsWith(`${path}/`));
  return `<span class="ficon folder ${art ? 'art' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[open ? 'folder-open' : 'folder']}</svg></span>`;
}

/* Geometry of a file's stream */
function ribbonGeometry(c) {
  const x1 = cur.X[c.step];
  const span = Math.max(cur.col * 2.2, 76);
  const lower = c.fromStep ? cur.X[c.fromStep] + NODE_R + 10 : 0;
  return { x0: Math.max(x1 - span, lower), x1 };
}

function lifecycle(f) {
  const X = cur.X, N = R.N;
  const spans = [], segs = [], nodes = [], gaps = [];
  let pts = null, last = null, w = 0, end = 0;
  if (f.source) {
    w = thick(f.lines);
    pts = [[X[1], w]];
    nodes.push({ x: X[1], kind: 'init' });
    last = X[1];
  }
  for (const c of R.byFile.get(f.path) || []) {
    const x = X[c.step];
    if (c.op === 'R' && c.path === f.path) {
      const { x0 } = ribbonGeometry(c);
      pts.push([x0, w]);
      spans.push(pts);
      segs.push({ c, rename: true, x0: last, x1: x0, w0: w, w1: w });
      pts = null; end = x0;
    } else if (c.op === 'R') {
      w = thick(c.toLines);
      pts = [[x, w]];
      nodes.push({ x, kind: 'R', c });
      last = x;
    } else if (c.op === 'A') {
      const room = x - NODE_R - end - 4;
      const stub = clamp(room * .35, 10, 24);
      const sx = x - stub, w1 = thick(c.toLines);
      if (end) gaps.push([end + NODE_R + 2, sx - 2]);
      pts = [[sx, 0], [x, w1]];
      segs.push({ c, add: true, x0: sx, x1: x, w0: 0, w1, room: room - stub - 3 });
      nodes.push({ x, kind: 'A', c });
      w = w1; last = x;
    } else {
      const w1 = c.op === 'D' ? 0 : thick(c.toLines);
      pts.push([x, w1]);
      segs.push({ c, x0: last, x1: x, w0: w, w1 });
      nodes.push({ x, kind: c.op, c });
      w = w1; last = x;
      if (c.op === 'D') { spans.push(pts); pts = null; end = x; }
    }
  }
  if (pts) {
    if (X[N] > pts[pts.length - 1][0]) pts.push([X[N], w]);
    spans.push(pts);
    nodes.push({ x: X[N], kind: 'final' });
  }
  return { spans, segs, nodes, gaps };
}

function outline(pts, y) {
  let top = `M${round(pts[0][0])} ${round(y - pts[0][1] / 2)}`;
  let bottom = '';
  for (let i = 1; i < pts.length; i++) {
    const [x, w] = pts[i], [px, pw] = pts[i - 1];
    const d = Math.min(34, (x - px) * .7), hx = x - d, mx = x - d / 2;
    const step = w === pw
      ? [` L${round(x)} ${round(y - w / 2)}`, ` L${round(px)} ${round(y + pw / 2)}`]
      : [` L${round(hx)} ${round(y - pw / 2)} C${round(mx)} ${round(y - pw / 2)} ${round(mx)} ${round(y - w / 2)} ${round(x)} ${round(y - w / 2)}`,
         ` C${round(mx)} ${round(y + w / 2)} ${round(mx)} ${round(y + pw / 2)} ${round(hx)} ${round(y + pw / 2)} L${round(px)} ${round(y + pw / 2)}`];
    top += step[0];
    bottom = step[1] + bottom;
  }
  const [lx, lw] = pts[pts.length - 1];
  return `${top} L${round(lx)} ${round(y + lw / 2)}${bottom} Z`;
}

function rowCenter(path) {
  const r = cur.map.get(path);
  if (r) return r.y + r.h / 2;
  if (!S.filter[fileKey(R.files.get(path))]) return null;
  const y = anchorY(cur, path, null);
  return y === null ? null : y + FOLDER_H / 2;
}

function ribbonPoints(c) {
  const y0 = rowCenter(c.path), y1 = rowCenter(c.toPath);
  if (y0 === null || y1 === null || Math.abs(y0 - y1) < 1) return null;
  const { x0, x1 } = ribbonGeometry(c);
  return { x0, x1, y0, y1, w0: thick(c.fromLines), w1: thick(c.toLines), mx: (x0 + x1) / 2 };
}

/* Labels shrink as the room between two versions shrinks */
function pillParts(c) {
  const adds = c.added ? [{ t: `+${c.added}`, c: 'a' }] : [];
  const dels = c.removed ? [{ t: `−${c.removed}`, c: 'd' }] : [];
  const letter = { t: c.op, c: 'l' };
  if (c.op === 'R') {
    const sim = { t: `${c.similarity}%`, c: '' };
    return [[letter, sim, ...adds, ...dels], [letter, sim], [letter]];
  }
  return [[letter, ...adds, ...dels], [...adds, ...dels], [letter]];
}
const pillWidth = parts => parts.map(p => p.t).join(' ').length * 5.75 + 12;
function pillMarkup(c, cx, y, tier) {
  const w = pillWidth(tier);
  const spans = tier.map((p, i) => `<tspan class="${p.c}"${i ? ' dx="5.75"' : ''}>${esc(p.t)}</tspan>`).join('');
  return `<g class="pill" data-change="${c.id}" data-tip="${tipFor(c)}"><g>
    <rect x="${round(cx - w / 2)}" y="${round(y - 8)}" width="${round(w)}" height="16" rx="8"/><text x="${round(cx)}" y="${round(y + .5)}">${spans}</text></g></g>`;
}
function tipFor(c) {
  return esc(`${c.fromStep ? `Step ${c.fromStep} → ${c.step}` : `Step ${c.step}`}: ${c.action}`);
}

function nodeMarkup(f, n, y) {
  const { x, kind, c } = n;
  const data = c ? `data-change="${c.id}" data-tip="${tipFor(c)}"` : '';
  const shape = (r, cls = 'shape') => (f.source
    ? `<circle class="${cls}" cx="${round(x)}" cy="${y}" r="${r}"/>`
    : `<rect class="${cls}" x="${round(x - r * .82)}" y="${y - r * .82}" width="${r * 1.64}" height="${r * 1.64}" rx="2" transform="rotate(45 ${round(x)} ${y})"/>`);
  if (kind === 'init') return `<g class="node static ${hue(f)}"><g class="pop">${shape(3.2, 'solid')}</g></g>`;
  if (kind === 'final') {
    if (!f.artifact) return `<g class="node static ${hue(f)}" data-tip="In the final workspace"><g class="pop">${shape(3.2, 'solid')}</g></g>`;
    return `<g class="node static ${hue(f)}" data-tip="Graded at submission"><circle class="halo" cx="${round(x)}" cy="${y}" r="10.5"/>
      <g class="pop">${shape(6.8, 'solid')}<path class="tick-mark" d="M${round(x - 2.8)} ${y + .2} l2 2.1 l3.6 -4"/></g></g>`;
  }
  let inner = '';
  if (kind === 'M') inner = shape(2.6, 'core');
  if (kind === 'A') inner = `<path class="sym" d="M${round(x - 2.8)} ${y} h5.6 M${round(x)} ${y - 2.8} v5.6"/>`;
  if (kind === 'D') inner = `<path class="sym x" d="M${round(x - 2.5)} ${y - 2.5} l5 5 M${round(x + 2.5)} ${y - 2.5} l-5 5"/>`;
  if (kind === 'R') inner = `<path class="sym" d="M${round(x - 3)} ${y} h5.2 m-2.2 -2.2 l2.2 2.2 l-2.2 2.2"/>`;
  return `<g class="node ${hue(f)}" ${data}><g class="pop">${shape(NODE_R)}${inner}</g></g>`;
}

/* Paint all layers from the current layout */
function paint() {
  const L = cur;
  $('inner').style.width = `${L.treeW + L.gridW}px`;
  $('tree').style.width = $('corner').style.width = `${L.treeW}px`;
  $('tree').style.height = $('stage').style.height = `${L.height}px`;
  $('stage').style.width = `${L.gridW}px`;
  $('corner').style.height = `${HEAD_H}px`;
  for (const id of ['grid', 'marks']) {
    $(id).setAttribute('width', L.gridW);
    $(id).setAttribute('height', L.height);
  }
  paintHead();
  paintGrid();
  applySelection();
  updateHead();
}

function paintGrid() {
  const L = cur, bands = [], lanes = [], streams = [], active = [], ribbons = [], defs = [], marks = [], pills = [], nodes = [], reads = [];
  defs.push(`<linearGradient id="${UID}bandArt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--art-band)"/><stop offset="1" stop-color="transparent"/></linearGradient>
    <linearGradient id="${UID}bandOther" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--other-band)"/><stop offset="1" stop-color="transparent"/></linearGradient>`);

  const bandW = clamp(L.col * .62, 7, 30);
  for (const c of R.critical) {
    if (!c.artifact && !c.other) continue;
    const fill = c.artifact ? 'bandArt' : 'bandOther';
    bands.push(`<rect x="${round(L.X[c.step] - bandW / 2)}" y="0" width="${round(bandW)}" height="${round(L.height)}" rx="${round(Math.min(bandW / 2, 10))}" fill="url(#${UID}${fill})"/>`);
  }

  for (const r of L.rows) {
    if (r.alpha <= .01) continue;
    if (r.kind === 'more') continue;
    const y = round(r.y + r.h / 2);
    if (r.kind === 'folder') {
      if (!r.open) marks.push(...folderTicks(r, y));
      continue;
    }
    lanes.push(`<rect class="lane ${r.artifact ? 'art' : 'other'}" data-lane="${esc(r.path)}" x="-12" y="${round(r.y + 2)}" width="${round(L.gridW + 6)}" height="${r.h - 4}" rx="9" opacity="${r.alpha}"/>`);
    const life = lifecycle(r);
    const cls = hue(r);
    for (const pts of life.spans) streams.push(`<path class="stream ${cls} ${R.byFile.has(r.path) ? '' : 'quiet'}" d="${outline(pts, y)}" opacity="${r.alpha}"/>`);
    for (const [a, b] of life.gaps) streams.push(`<line class="absent" x1="${round(a)}" y1="${y}" x2="${round(b)}" y2="${y}"/>`);
    for (const seg of life.segs) {
      if (seg.rename) continue;
      const c = seg.c;
      active.push(`<path class="active-seg ${cls}" data-change="${c.id}" d="${outline([[seg.x0, seg.w0], [seg.x1, seg.w1]], y)}" opacity="${r.alpha}"/>`);
      marks.push(`<rect class="hit" data-change="${c.id}" data-tip="${tipFor(c)}" x="${round(seg.x0)}" y="${round(r.y)}" width="${round(Math.max(seg.x1 - seg.x0, 2))}" height="${r.h}" tabindex="0" role="button" aria-label="${esc(OP_NAME[c.op])} ${esc(c.path)} at step ${c.step}"/>`);
      if (seg.add) {
        const tier = pillParts(c).find(p => pillWidth(p) <= seg.room);
        if (tier) pills.push(pillMarkup(c, seg.x0 - pillWidth(tier) / 2 - 2, y, tier));
      } else {
        const room = seg.x1 - seg.x0 - 18;
        const tier = pillParts(c).find(p => pillWidth(p) <= room);
        if (tier) pills.push(pillMarkup(c, (seg.x0 + seg.x1 - NODE_R) / 2, y, tier));
      }
    }
    nodes.push(...life.nodes.map(n => nodeMarkup(r, n, y)));
    if (L.m > .05) {
      for (const s of R.reads.get(r.path) || []) {
        if (!existsAt(r, s)) continue;
        reads.push(`<circle class="read-mark" data-step="${s}" data-tip="Step ${s}: read this file" cx="${round(L.X[s])}" cy="${y}" r="${round(2.7 * L.m)}" opacity="${L.m * r.alpha}"/>`);
      }
    }
  }

  for (const c of R.changes) {
    if (c.op !== 'R') continue;
    const g = ribbonPoints(c);
    if (!g) continue;
    const from = R.files.get(c.path), to = R.files.get(c.toPath);
    defs.push(`<linearGradient id="${UID}flow-${c.id}" gradientUnits="userSpaceOnUse" x1="${round(g.x0)}" y1="0" x2="${round(g.x1)}" y2="0">
      <stop offset="0" style="stop-color:var(--${from.artifact ? 'art' : 'other'})"/><stop offset="1" style="stop-color:var(--${to.artifact ? 'art' : 'other'})"/></linearGradient>`);
    const d = `M${round(g.x0)} ${round(g.y0 - g.w0 / 2)} C${round(g.mx)} ${round(g.y0 - g.w0 / 2)} ${round(g.mx)} ${round(g.y1 - g.w1 / 2)} ${round(g.x1)} ${round(g.y1 - g.w1 / 2)}
      L${round(g.x1)} ${round(g.y1 + g.w1 / 2)} C${round(g.mx)} ${round(g.y1 + g.w1 / 2)} ${round(g.mx)} ${round(g.y0 + g.w0 / 2)} ${round(g.x0)} ${round(g.y0 + g.w0 / 2)} Z`;
    ribbons.push(`<g class="ribbon" data-change="${c.id}" data-tip="${tipFor(c)}" tabindex="0" role="button" aria-label="Renamed ${esc(c.path)} to ${esc(c.toPath)} at step ${c.step}"><path d="${d}" fill="url(#${UID}flow-${c.id})"/></g>`);
    const left = c.fromStep ? L.X[c.fromStep] + NODE_R : 0;
    const tier = pillParts(c).find(p => pillWidth(p) <= g.x0 - left - 8);
    if (tier) pills.push(pillMarkup(c, g.x0 - pillWidth(tier) / 2 - 2, g.y0, tier));
  }

  $('grid').innerHTML = `<defs>${defs.join('')}</defs>${lanes.join('')}${bands.join('')}
    <rect id="${UID}hoverRow" class="hover-row" x="0" width="${round(L.gridW)}" visibility="hidden"/>
    <rect id="${UID}hoverCol" class="hover-col" y="0" height="${round(L.height)}" visibility="hidden"/>
    <rect id="${UID}selFrom" class="sel-col" y="0" height="${round(L.height)}" visibility="hidden"/>
    <rect id="${UID}selTo" class="sel-col" y="0" height="${round(L.height)}" visibility="hidden"/>
    ${streams.join('')}${active.join('')}`;
  $('marks').innerHTML = `${marks.join('')}${ribbons.join('')}${reads.join('')}${nodes.join('')}${pills.join('')}
    <rect id="${UID}dim" class="dim" y="0" height="${round(L.height)}" visibility="hidden"/>
    <line id="${UID}headBeam" class="head-beam" y1="0" y2="${round(L.height)}" visibility="hidden"/>`;
}

function existsAt(f, step) {
  const list = R.byFile.get(f.path) || [];
  let alive = f.source;
  for (const c of list) {
    if (c.step > step) break;
    alive = !(c.op === 'D' || (c.op === 'R' && c.path === f.path));
  }
  return alive;
}

function folderTicks(row, y) {
  const seen = new Set(), out = [];
  for (const c of R.changes) {
    const hit = touched(c).find(p => p.startsWith(`${row.path}/`) && S.filter[fileKey(R.files.get(p))]);
    if (!hit) continue;
    const f = R.files.get(hit), key = `${c.step}-${f.artifact}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`<g class="tick ${hue(f)}" data-change="${c.id}" data-tip="${tipFor(c)}"><circle cx="${round(cur.X[c.step])}" cy="${y + (f.artifact ? -3 : 3)}" r="2.8"/></g>`);
  }
  return out;
}

function beadClass(rec, s) {
  if (rec.kind !== 'change') return `k-${rec.kind}`;
  const c = R.changeMap.get(s);
  return c && c.artifact ? 'k-art' : 'k-other';
}

function paintHead() {
  const L = cur, parts = [];
  parts.push(`<line class="spine" x1="${round(L.X[1])}" y1="${SPINE_Y}" x2="${round(L.X[R.N])}" y2="${SPINE_Y}"/>`);
  if (!reduced) parts.push(`<line class="spine-flow" x1="${round(L.X[1])}" y1="${SPINE_Y}" x2="${round(L.X[R.N])}" y2="${SPINE_Y}"/>`);
  for (const rec of D.steps) {
    const s = rec.step, x = L.X[s], critical = R.criticalSet.has(s);
    if (!critical && L.m < .02) continue;
    const r = critical ? Math.max(3.4, Math.min(L.col * .3, 5.2)) : Math.min(L.col * .3, 3.6) * L.m;
    const cls = stepClass(s);
    const a = critical ? 1 : L.m;
    let label = '';
    if (critical) {
      const w = Math.min(L.col - 1.5, 26);
      label = `<rect class="tag" x="${round(x - w / 2)}" y="${TAG_Y}" width="${w}" height="18" rx="7"/><text x="${round(x)}" y="${TAG_Y + 9.5}">${s}</text>`;
    } else if (s % 10 === 0 && L.col * 10 >= 26 && !nearCritical(s)) {
      label = `<text x="${round(x)}" y="${TAG_Y + 9.5}" opacity="${L.m * .75}">${s}</text>`;
    }
    parts.push(`<g class="stop ${cls}" data-step="${s}" tabindex="${critical ? 0 : -1}" role="button" aria-label="Step ${s}" data-tip="${esc(`Step ${s}: ${stepSummary(rec)}`)}" opacity="${a}">
      <rect class="area" x="${round(x - L.col / 2)}" y="0" width="${round(L.col)}" height="${HEAD_H}"/>${label}
      <circle class="bead ${beadClass(rec, s)}" cx="${round(x)}" cy="${SPINE_Y}" r="${round(r)}"/></g>`);
  }
  const svg = $('head');
  svg.setAttribute('width', L.gridW);
  svg.setAttribute('height', HEAD_H);
  svg.innerHTML = parts.join('');
}
function nearCritical(s) {
  for (let d = -3; d <= 3; d++) if (R.criticalSet.has(s + d)) return true;
  return false;
}
function stepSummary(rec) {
  const moments = R.criticalMap.get(rec.step)?.moments;
  if (moments) return moments.map(m => m.title).join(' / ');
  if (rec.calls.length) return rec.message ? firstLine(rec.message) : `${rec.calls[0].tool} ${rec.calls[0].detail}`.slice(0, 110);
  return firstLine(rec.message) || KIND_NAME[rec.kind];
}
const firstLine = text => (text || '').split('\n')[0].slice(0, 120);

/* Selection */
function applySelection() {
  root.querySelectorAll('.sel, .stop.on').forEach(el => el.classList.remove('sel', 'on'));
  const sel = S.selection;
  const band = (id, step) => {
    const el = $(id);
    if (!el) return;
    if (!step) { el.setAttribute('visibility', 'hidden'); return; }
    const w = clamp(cur.col * .9, 10, 46);
    el.setAttribute('x', round(cur.X[step] - w / 2));
    el.setAttribute('width', round(w));
    el.setAttribute('visibility', 'visible');
  };
  band('selFrom', null); band('selTo', null);
  if (!sel) return;
  const stop = s => root.querySelector(`.stop[data-step="${s}"]`)?.classList.add('on');
  if (sel.type === 'change') {
    const c = R.changes[sel.id];
    root.querySelectorAll(`#${UID}marks [data-change="${c.id}"], #${UID}grid [data-change="${c.id}"]`).forEach(el => el.classList.add('sel'));
    touched(c).forEach(p => {
      treeEls.get(p)?.classList.add('sel');
      root.querySelector(`[data-lane="${CSS.escape(p)}"]`)?.classList.add('sel');
    });
    if (c.fromStep) { stop(c.fromStep); band('selFrom', c.fromStep); }
    stop(c.step); band('selTo', c.step);
  } else if (sel.type === 'step') {
    stop(sel.step); band('selTo', sel.step);
  } else if (sel.type === 'file') {
    treeEls.get(sel.path)?.classList.add('sel');
  }
}

/* While only changed files are shown: when a step's changes all sit in one folder, close the other folders on the way
   down to it, so the step's files stand out; a step that touches several folders opens them all again. A step with no
   change leaves the folders as they are. Returns whether anything opened or closed. */
function focusStep(step) {
  const list = S.fold && R.byStep.get(step);
  if (!list) return false;
  const paths = list.flatMap(touched);
  if (!paths.length) return false;
  const want = new Set();
  const inside = (folder, p) => p.startsWith(`${folder.path}/`);
  for (let node = R.root; ;) {
    const kids = [...node.folders.values()].filter(visible);
    const hit = kids.filter(f => paths.some(p => inside(f, p)));
    const here = paths.some(p => !kids.some(f => inside(f, p)));   // a changed file directly in this folder
    if (hit.length !== 1 || here) break;
    kids.forEach(f => { if (f !== hit[0]) want.add(f.path); });
    node = hit[0];
  }
  if (want.size === S.collapsed.size && [...want].every(k => S.collapsed.has(k))) return false;
  S.collapsed = want;
  return true;
}
function selectChange(id, opts = {}) {
  const c = R.changes[id];
  S.selection = { type: 'change', id };
  let expanded = focusStep(c.step);
  for (const p of touched(c)) {
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i++) {
      for (const key of [...S.collapsed]) if (key === parts.slice(0, i).join('/')) { S.collapsed.delete(key); expanded = true; }
    }
  }
  if (expanded) transition(computeLayout());
  renderChangePanel(c, opts);
  applySelection();
  if (opts.reveal) revealStep(c.step);
}
function selectStep(step, opts = {}) {
  S.selection = { type: 'step', step };
  if (focusStep(step)) transition(computeLayout());
  renderStepPanel(step);
  applySelection();
  if (opts.reveal) revealStep(step);
}
function selectFile(path) {
  const list = R.byFile.get(path);
  if (list) { selectChange(list[list.length - 1].id, { reveal: true }); return; }
  S.selection = { type: 'file', path };
  renderFilePanel(path);
  applySelection();
}

/* Smooth scrolling */
let scrollId = 0;
function glideTo(left, top, ms = 480) {
  const m = $('matrix');
  const x0 = m.scrollLeft, y0 = m.scrollTop;
  const x1 = left ?? x0, y1 = top ?? y0;
  cancelAnimationFrame(scrollId);
  if (reduced) { m.scrollLeft = x1; m.scrollTop = y1; return; }
  const start = performance.now();
  const frame = now => {
    const t = clamp((now - start) / ms, 0, 1), e = easeInOut(t);
    m.scrollLeft = lerp(x0, x1, e);
    m.scrollTop = lerp(y0, y1, e);
    if (t < 1) scrollId = requestAnimationFrame(frame);
  };
  scrollId = requestAnimationFrame(frame);
}
function revealStep(step) {
  const m = $('matrix');
  const x = cur.treeW + cur.X[step], margin = 90;
  const view = m.clientWidth - cur.treeW;
  if (x - cur.treeW < m.scrollLeft + margin || x > m.scrollLeft + cur.treeW + view - margin) {
    glideTo(clamp(x - cur.treeW - view / 2, 0, m.scrollWidth - m.clientWidth), null);
  }
}

/* Canvas effects: particles along streams, drops from the agent line, and click rings */
const fx = $('fx'), ctx = fx.getContext('2d');
let tracks = [], rings = [], drops = [], palette = {}, lastPulse = 0;
function readPalette() {
  const css = getComputedStyle(root);
  const get = name => css.getPropertyValue(name).trim();
  palette = { art: get('--art-strong'), other: get('--other-strong'), focus: get('--focus'), dot: get('--dot') };
}
function sizeFx() {
  const m = $('matrix'), dpr = devicePixelRatio || 1;
  const w = Math.max(1, m.clientWidth - cur.treeW), h = Math.max(1, m.clientHeight - HEAD_H);
  fx.style.left = `${cur.treeW}px`;
  fx.style.top = `${HEAD_H}px`;
  fx.style.width = `${w}px`;
  fx.style.height = `${h}px`;
  if (fx.width !== Math.round(w * dpr) || fx.height !== Math.round(h * dpr)) {
    fx.width = Math.round(w * dpr);
    fx.height = Math.round(h * dpr);
  }
  readPalette();
}
function buildTracks() {
  tracks = [];
  for (const r of cur.rows) {
    if (r.kind !== 'file') continue;
    const y = r.y + r.h / 2;
    for (const seg of lifecycle(r).segs) {
      if (seg.rename) continue;
      const len = seg.x1 - seg.x0;
      if (len < 18) continue;
      const tier = pillParts(seg.c).find(p => pillWidth(p) <= len - 18);
      const center = (seg.x0 + seg.x1 - NODE_R) / 2, half = tier && !seg.add ? pillWidth(tier) / 2 + 5 : 0;
      tracks.push({
        id: seg.c.id, len, artifact: r.artifact, w: Math.max(seg.w0, seg.w1), skip: [center - half, center + half],
        at: u => [lerp(seg.x0, seg.x1, u), y], minX: seg.x0, maxX: seg.x1, phase: (seg.c.id * .37) % 1,
      });
    }
    const life = lifecycle(r);
    for (const pts of life.spans) {
      const start = pts[0][0], end = pts[pts.length - 1][0], w = Math.max(...pts.map(p => p[1]));
      if (end - start < 30) continue;
      tracks.push({
        id: -1, idle: true, len: end - start, artifact: r.artifact, w, skip: [0, 0],
        at: u => [lerp(start, end, u), y], minX: start, maxX: end, phase: (y * .013) % 1,
      });
    }
  }
  for (const c of R.changes) {
    if (c.op !== 'R') continue;
    const g = ribbonPoints(c);
    if (!g) continue;
    const bez = (a, b, c2, d, u) => {
      const v = 1 - u;
      return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c2 + u * u * u * d;
    };
    const len = (g.x1 - g.x0) + Math.abs(g.y1 - g.y0);
    tracks.push({
      id: c.id, len, artifact: R.files.get(c.toPath).artifact, w: Math.max(g.w0, g.w1), minX: g.x0, maxX: g.x1, skip: [0, 0], dense: true,
      at: u => [bez(g.x0, g.mx, g.mx, g.x1, u), bez(g.y0, g.y0, g.y1, g.y1, u)], phase: (c.id * .61) % 1,
    });
  }
}
function ring(x, y, color) { if (!reduced) rings.push({ x, y, color, born: performance.now() }); }
function drop(c) {
  const path = c.toPath || c.path, y = rowCenter(path);
  if (y === null || reduced) return;
  const f = R.files.get(path);
  drops.push({ x: cur.X[c.step], y, color: f.artifact ? palette.art : palette.other, born: performance.now() });
}

function drawFx(now) {
  if (destroyed) return;
  requestAnimationFrame(drawFx);
  if (!cur || reduced) return;
  const m = $('matrix'), dpr = devicePixelRatio || 1;
  const viewW = fx.width / dpr, viewH = fx.height / dpr;
  const offX = m.scrollLeft, offY = m.scrollTop;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewW, viewH);
  ctx.translate(-offX, -offY);
  const headX = S.head >= R.N ? Infinity : headPosition();
  const selected = S.selection && S.selection.type === 'change' ? S.selection.id : -1;

  for (const t of tracks) {
    if (t.maxX < offX - 10 || t.minX > offX + viewW + 10) continue;
    const sel = t.id === selected;
    const speed = t.idle ? 13 : (t.artifact ? 54 : 40) * (sel ? 1.7 : 1);
    const count = Math.max(1, Math.round(t.len / (t.idle ? 150 : sel || t.dense ? 34 : 64)));
    const size = t.idle ? clamp(t.w * .13, 1, 1.5) : clamp(t.w * .19, 1.4, 2.6) * (sel ? 1.15 : 1);
    const light = t.w > 5.5;
    for (let i = 0; i < count; i++) {
      const u = (now / 1000 * speed / t.len + i / count + t.phase) % 1;
      const fade = Math.sin(Math.PI * u);
      for (let trail = 0; trail < (t.idle ? 1 : 3); trail++) {
        const v = u - trail * 5 / t.len;
        if (v < 0) continue;
        const [x, y] = t.at(v);
        if (x > headX || (x > t.skip[0] && x < t.skip[1])) continue;
        ctx.globalAlpha = fade * (1 - trail * .3) * (t.idle ? .5 : .92);
        ctx.fillStyle = sel ? palette.focus : light ? palette.dot : (t.artifact ? palette.art : palette.other);
        if (sel && light) ctx.fillStyle = palette.dot;
        ctx.beginPath();
        ctx.arc(x, y, size * (1 - trail * .22), 0, 6.283);
        ctx.fill();
      }
    }
  }

  if (selected >= 0 && !S.playing && now - lastPulse > 2200) {
    lastPulse = now;
    drop(R.changes[selected]);
  }
  drops = drops.filter(d => now - d.born < 620);
  for (const d of drops) {
    const t = clamp((now - d.born) / 460, 0, 1), e = t * t;
    const top = offY, y = lerp(top, d.y, e);
    const grad = ctx.createLinearGradient(0, Math.max(top, y - 70), 0, y);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, d.color);
    ctx.globalAlpha = 1 - clamp((now - d.born - 460) / 160, 0, 1);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(d.x, Math.max(top, y - 70));
    ctx.lineTo(d.x, y);
    ctx.stroke();
    if (t === 1 && !d.hit) { d.hit = true; ring(d.x, d.y, d.color); }
  }

  rings = rings.filter(r => now - r.born < 640);
  for (const r of rings) {
    const t = clamp((now - r.born) / 640, 0, 1), e = easeOut(t);
    ctx.globalAlpha = (1 - t) * .75;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 2 * (1 - t) + .4;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 6 + e * 22, 0, 6.283);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/* Step bar and replay */
function drawBar() {
  const w = $('track').clientWidth, h = 30;
  const unit = w / R.N, parts = [];
  for (const rec of D.steps) {
    const s = rec.step, critical = R.criticalSet.has(s);
    const height = critical ? 18 : 7;
    const width = Math.max(1.2, Math.min(unit * .68, 3.4));
    parts.push(`<rect class="bar-tick ${beadClass(rec, s)}" x="${round((s - .5) * unit - width / 2)}" y="${round(h / 2 - height / 2)}" width="${round(width)}" height="${height}" rx="${round(width / 2)}"/>`);
  }
  const svg = $('stepbar');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `<line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" style="stroke:var(--line)" stroke-width="1.5" stroke-linecap="round"/>
    <rect id="${UID}brush" class="brush" y="1" height="${h - 2}" rx="6"/>${parts.join('')}
    <line id="${UID}barHead" class="head-line" y1="2" y2="${h - 2}"/><circle id="${UID}barKnob" class="head-knob" cy="${h / 2}" r="5"/>`;
  updateHead();
  syncBrush();
}
function syncBrush() {
  if (destroyed) return;   // a scroll event can still arrive after the chart is closed
  const b = $('brush'), m = $('matrix');
  if (!b || !cur) return;
  const w = $('track').clientWidth, total = m.scrollWidth;
  if (total <= m.clientWidth + 2) { b.setAttribute('visibility', 'hidden'); return; }
  const inv = px => {
    let s = 1;
    while (s < R.N && cur.X[s] < px) s++;
    return s;
  };
  const a = inv(m.scrollLeft), z = inv(m.scrollLeft + m.clientWidth - cur.treeW);
  b.setAttribute('visibility', 'visible');
  b.setAttribute('x', round((a - 1) / R.N * w));
  b.setAttribute('width', round(Math.max(10, (z - a + 1) / R.N * w)));
}
function headPosition() {
  const s = clamp(S.head, 1, R.N), a = Math.floor(s), b = Math.min(R.N, a + 1);
  return lerp(cur.X[a], cur.X[b], s - a);
}
function updateHead() {
  if (!cur || destroyed) return;
  if (!opts.player && opts.onHead) opts.onHead(S.head);
  const w = $('track').clientWidth, x = (S.head - .5) / R.N * w;
  const line = $('barHead'), knob = $('barKnob');
  if (line) { line.setAttribute('x1', x); line.setAttribute('x2', x); knob.setAttribute('cx', x); }
  const step = clamp(Math.round(S.head), 1, R.N), rec = R.stepMap.get(step);
  const text = S.head >= R.N ? 'Whole run' : KIND_NAME[rec.kind];
  if ($('readout').dataset.step !== String(step) || $('readout').dataset.text !== text) {
    $('readout').dataset.step = step;
    $('readout').dataset.text = text;
    $('readout').innerHTML = `<b>Step ${step} / ${R.N}</b>${esc(text)}`;
  }
  const dim = $('dim'), beam = $('headBeam');
  if (!dim) return;
  if (S.head >= R.N) {
    dim.setAttribute('visibility', 'hidden'); beam.setAttribute('visibility', 'hidden');
    return;
  }
  const hx = headPosition();
  dim.setAttribute('x', round(hx));
  dim.setAttribute('width', round(Math.max(0, cur.gridW - hx)));
  dim.setAttribute('visibility', 'visible');
  beam.setAttribute('x1', round(hx)); beam.setAttribute('x2', round(hx));
  beam.setAttribute('visibility', 'visible');
}
function fireStep(step, follow) {
  const list = R.byStep.get(step);
  if (!list) return false;
  list.forEach(drop);
  if (follow) selectChange(list[0].id, { quiet: true });
  return true;
}
function setPlayIcon() {
  $('play').innerHTML = S.playing
    ? '<svg width="12" height="12" viewBox="0 0 12 12"><rect x="2" y="1.5" width="3" height="9" rx="1" fill="currentColor"/><rect x="7" y="1.5" width="3" height="9" rx="1" fill="currentColor"/></svg>'
    : '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 1.6v8.8c0 .5.5.8 1 .5l6.6-4.4c.4-.3.4-.8 0-1.1L4 1.1c-.5-.3-1 0-1 .5z" fill="currentColor"/></svg>';
  $('play').setAttribute('aria-label', S.playing ? 'Pause the replay' : 'Replay the run');
}
let playId = 0;
function play() {
  if (reduced) { S.head = R.N; updateHead(); return; }
  S.playing = true;
  setPlayIcon();
  if (S.head >= R.N) { S.head = 1; glideTo(0, null, 360); }
  let last = performance.now(), hold = 0;
  const speed = R.N / (S.mode === 'all' ? 12 : 8);
  const frame = now => {
    if (!S.playing) return;
    const dt = Math.min(now - last, 60);
    last = now;
    if (hold > 0) hold -= dt;
    else {
      const before = Math.floor(S.head);
      S.head = Math.min(R.N, S.head + dt / 1000 * speed);
      for (let s = before + 1; s <= Math.floor(S.head); s++) if (fireStep(s, true)) hold = 460;
    }
    updateHead();
    followHead();
    if (S.head >= R.N) { stop(); return; }
    playId = requestAnimationFrame(frame);
  };
  playId = requestAnimationFrame(frame);
}
function stop() {
  S.playing = false;
  cancelAnimationFrame(playId);
  setPlayIcon();
}
function followHead() {
  const m = $('matrix');
  const view = m.clientWidth - cur.treeW;
  const target = clamp(headPosition() - view * .45, 0, m.scrollWidth - m.clientWidth);
  m.scrollLeft = lerp(m.scrollLeft, target, .08);
}

function seek(clientX) {
  const box = $('track').getBoundingClientRect();
  const step = clamp((clientX - box.left) / box.width * R.N + .5, 1, R.N);
  if (opts.player) { opts.player.seek(step); return; }
  stop();
  cancelAnimationFrame(scrollId);
  const before = Math.floor(S.head);
  S.head = step;
  const after = Math.floor(step);
  if (after !== before && R.byStep.has(after)) fireStep(after, false);
  updateHead();
  const m = $('matrix');
  const view = m.clientWidth - cur.treeW;
  m.scrollLeft = clamp(headPosition() - view / 2, 0, m.scrollWidth - m.clientWidth);
}

function introSweep() {
  if (reduced) { S.head = R.N; updateHead(); return; }
  S.head = 1;
  const start = performance.now(), ms = 1500;
  const frame = now => {
    if (S.playing) return;
    const t = clamp((now - start) / ms, 0, 1);
    S.head = lerp(1, R.N, easeInOut(t));
    updateHead();
    if (t < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* Panels */
function pathMarkup(path) {
  const i = path.lastIndexOf('/');
  return `${i >= 0 ? `<span class="dir">${esc(path.slice(0, i + 1))}</span>` : ''}<span class="base">${esc(path.slice(i + 1))}</span>`;
}
function lineCode(segments) {
  return segments.map(([text, cls, changed]) => {
    const inner = cls ? `<span class="tk-${cls}">${esc(text)}</span>` : esc(text);
    return changed ? `<mark>${inner}</mark>` : inner;
  }).join('') || ' ';
}
function renderTabs(c) {
  const tabs = c.preview ? [['preview', 'Rendered']] : [];
  tabs.push(['stacked', 'Before / After'], ['unified', 'Unified']);
  const active = activeView(c);
  return `<div class="seg" id="${UID}viewTabs" role="group" aria-label="Patch layout" style="justify-self:start">${tabs.map(([k, label]) => `<button id="${UID}view-${k}" data-view="${k}" aria-pressed="${k === active}">${label}</button>`).join('')}</div>`;
}
const activeView = c => (S.view === 'preview' && !c.preview ? 'stacked' : S.view);

function renderChangePanel(c, opts = {}) {
  const f = R.files.get(c.toPath || c.path);
  const family = R.changes.filter(x => x.lineage === c.lineage);
  const at = family.indexOf(c);
  const pathHtml = c.op === 'R'
    ? `${pathMarkup(c.path)} <span class="arrow">→</span> ${pathMarkup(c.toPath)}` : pathMarkup(c.path);
  const span = c.fromStep ? `Step ${c.fromStep} → ${c.step}` : `Step ${c.step}`;
  const versions = c.op === 'A' ? `new, v${c.toVersion}` : c.op === 'D' ? `v${c.fromVersion}, removed` : `v${c.fromVersion} → v${c.toVersion}`;
  const total = c.added + c.removed;
  const stat = total ? `<span class="stat" aria-hidden="true"><i class="a" style="flex:${c.added || .001}"></i><i class="d" style="flex:${c.removed || .001}"></i></span>
    <span><span class="a">+${c.added}</span> <span class="d">−${c.removed}</span></span>` : '';
  const sim = c.op === 'R' ? `<span>${c.similarity}% similar</span>` : '';
  const title = c.op === 'R' && total ? 'Renamed with edits' : OP_NAME[c.op];
  const cls = f.artifact ? 'art' : 'other';
  const became = c.op === 'R' && R.files.get(c.path).artifact !== f.artifact
    ? `<span class="tag focus">Became ${f.artifact ? 'an artifact' : 'a non-artifact'} here</span>` : '';
  const key = keyChanges(c);
  const anim = opts.quiet ? '' : 'enter';
  $('panel').innerHTML = `<div class="panel-body ${anim}"><div class="panel-head">
      <div class="panel-row">
        <span class="op ${c.op}"><i>${c.op}</i>${title}</span>
        <span class="nav">
          <button id="${UID}prevChange" aria-label="Previous change to this file" ${at ? '' : 'disabled'}>‹</button>
          <span>${at + 1} of ${family.length}</span>
          <button id="${UID}nextChange" aria-label="Next change to this file" ${at < family.length - 1 ? '' : 'disabled'}>›</button>
        </span>
      </div>
      <div class="path-line">${iconFor(c.toPath || c.path)}<div class="path">${pathHtml}</div></div>
      <div class="meta"><span>${span}</span><span>${versions}</span>${stat}${sim}</div>
      <div class="tags"><span class="tag ${cls}">${f.artifact ? 'Artifact' : 'Non-artifact'}</span><span class="tag ${cls}">${f.source ? 'Source file' : 'Additional file'}</span>${became}</div>
      ${momentCards(c.step)}
      <p class="action">${esc(c.action)}</p>
      ${key}
      ${renderTabs(c)}
    </div>
    <div id="${UID}patch"></div></div>`;
  $('prevChange').onclick = () => selectChange(family[at - 1].id, { reveal: true });
  $('nextChange').onclick = () => selectChange(family[at + 1].id, { reveal: true });
  root.querySelectorAll(`#${UID}viewTabs button`).forEach(b => {
    b.onclick = () => {
      S.view = b.dataset.view;
      root.querySelectorAll(`#${UID}viewTabs button`).forEach(x => x.setAttribute('aria-pressed', x === b));
      thumb($('viewTabs'));
      renderPatch(c, true);
    };
  });
  root.querySelectorAll('[data-hunk-jump]').forEach(b => { b.onclick = () => jumpToHunk(Number(b.dataset.hunkJump)); });
  segInit($('viewTabs'));
  renderPatch(c, !opts.quiet);
}

function keyChanges(c) {
  if (c.preview && activeView(c) === 'preview') {
    return c.preview.summary.length ? `<div class="chips"><span>Key changes:</span> ${c.preview.summary.map(t => `<span class="tag focus">${esc(t)}</span>`).join('')}</div>` : '';
  }
  if (!c.hunks.length) return '';
  const seen = new Set(), chips = [];
  c.hunks.forEach((h, i) => {
    const label = h.symbol || `line ${h.line}`;
    if (seen.has(label)) return;
    seen.add(label);
    if (chips.length < 5) chips.push(`<button data-hunk-jump="${i}">${esc(label)}</button>`);
  });
  return `<div class="chips"><span>Changed in:</span> ${chips.join('')}</div>`;
}

/* Unchanged lines hidden between, before and after the hunks; clicking a gap shows the whole file. */
function gapRow(c, count, where) {
  if (!c.expand || count <= 0) return '';
  return `<div class="dgap" data-expand><span>⋯ ${count === Infinity ? 'unchanged lines' : `${count} unchanged line${count === 1 ? '' : 's'}`} ${where}</span><button>Show the whole file</button></div>`;
}
function codeLines(c, kind) {
  let i = 0, lastN = 0;
  const firstN = h => (h.lines.find(l => l[2] != null) || [])[2];
  const out = c.hunks.map((h, index) => {
    const fn = firstN(h);
    const gap = fn != null ? gapRow(c, fn - lastN - 1, index ? 'between changes' : 'above') : '';
    for (const l of h.lines) if (l[2] != null) lastN = l[2];
    const head = gap + `<div class="hunk-head" data-hunk="${index}"><span>${esc(h.header)}</span><span>${esc(h.symbol || '')}</span></div>`;
    const lines = h.lines.filter(l => !kind || l[0] === ' ' || l[0] === kind).map(([k, o, n, segments]) => {
      const cls = k === '+' ? 'add' : k === '-' ? 'del' : '';
      const nums = kind
        ? `<span class="n">${(kind === '-' ? o : n) ?? ''}</span>`
        : `<span class="n">${o ?? ''}</span><span class="n">${n ?? ''}</span>`;
      return `<div class="dl ${kind ? 'one' : ''} ${cls}" style="--i:${i++}">${nums}<span class="s">${k.trim()}</span><span class="t">${lineCode(segments)}</span></div>`;
    }).join('');
    return head + lines;
  }).join('');
  return out + (c.hunks.length ? gapRow(c, (c.toLines || 0) - lastN, 'below') : '');
}

const asNumber = v => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : null);
function sheetMarkup(p, side) {
  const rows = p.rows.filter(r => r[side]);
  const letters = p.columns.map((_, i) => String.fromCharCode(65 + (i % 26)));
  const isNum = p.columns.map((_, i) => rows.length && rows.every(r => asNumber(r[side][i]) !== null));
  const head = `<thead><tr><th class="rn"></th>${letters.map(l => `<th>${l}</th>`).join('')}</tr></thead>`;
  const title = `<tr class="title"><td class="rn">1</td>${p.columns.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`;
  const body = rows.map((r, index) => {
    const cells = r[side].map((v, i) => {
      const hit = r.changed.includes(i);
      let delta = '';
      if (hit && side === 'after') {
        const a = asNumber(r.before?.[i]), b = asNumber(v);
        if (a !== null && b !== null) {
          const diff = Math.round((b - a) * 100) / 100;
          if (diff) delta = `<span class="delta">${diff > 0 ? '+' : ''}${diff.toLocaleString('en-US')}</span>`;
        }
      }
      return `<td class="${isNum[i] ? 'num' : ''} ${hit ? 'hit-cell' : ''}">${esc(v)}${delta}</td>`;
    }).join('');
    return `<tr class="${r.state}" style="--i:${index}"><td class="rn">${index + 2}</td>${cells}</tr>`;
  }).join('');
  return `<table class="sheet">${head}<tbody>${title}${body}</tbody></table>`;
}
function markdownMarkup(blocks) {
  return `<div class="md">${blocks.map(b => (b.state === 'gap'
    ? `<div class="md-gap">${b.count} unchanged ${b.count === 1 ? 'block' : 'blocks'}</div>`
    : `<div class="md-block ${b.state}">${b.html}</div>`)).join('')}</div>`;
}

function renderPatch(c, animate) {
  const view = activeView(c), box = $('patch');
  if (!box) return;
  box.onclick = e => {
    if (!e.target.closest('[data-expand]') || !c.expand) return;
    c.hunks = c.expand();
    c.expand = null;
    renderPatch(c, false);
  };
  const empty = `<div class="empty">${esc(c.note || 'The content is identical. Only the path changed.')}</div>`;
  if (view === 'unified') {
    box.innerHTML = `<div class="scroll ${animate ? 'stagger' : ''}" id="${UID}diff">${c.hunks.length ? codeLines(c, null) : empty}</div>`;
    return;
  }
  const previewing = view === 'preview';
  const body = side => {
    if (!previewing) return c.hunks.length ? codeLines(c, side === 'before' ? '-' : '+') : empty;
    return c.preview.type === 'sheet' ? sheetMarkup(c.preview, side) : markdownMarkup(c.preview[side]);
  };
  const pane = (name, label, detail, missing) => (missing
    ? `<section class="pane ${name} none"><div class="pane-head"><b>${label}</b><span>${missing}</span></div></section>`
    : `<section class="pane ${name}"><div class="pane-head"><b>${label}</b><span>${detail}</span></div>
       <div class="scroll ${animate ? 'stagger' : ''}" id="${UID}scroll-${name}">${body(name)}</div></section>`);
  box.innerHTML = `<div class="pane-stack" id="${UID}diff" style="display:contents">
    ${pane('before', 'Before', `v${c.fromVersion}, step ${c.fromStep}`, c.op === 'A' ? `The file did not exist before step ${c.step}` : '')}
    ${pane('after', 'After', `v${c.toVersion}, step ${c.step}`, c.op === 'D' ? `The file was removed at step ${c.step}` : '')}</div>`;
  const a = $('scroll-before'), b = $('scroll-after');
  if (a && b) {
    let lock = null;
    const link = (from, to) => from.addEventListener('scroll', () => {
      if (lock === to) { lock = null; return; }
      lock = from;
      const range = Math.max(1, from.scrollHeight - from.clientHeight);
      to.scrollTop = from.scrollTop / range * (to.scrollHeight - to.clientHeight);
    });
    link(a, b); link(b, a);
  }
}
function jumpToHunk(index) {
  root.querySelectorAll(`#${UID}patch [data-hunk="${index}"]`).forEach(el => {
    const box = el.closest('.scroll');
    box.scrollTo({ top: el.offsetTop - box.offsetTop, behavior: reduced ? 'auto' : 'smooth' });
    el.classList.remove('flash');
    void el.getBoundingClientRect();
    el.classList.add('flash');
  });
}

/* Why AI picked this step (only while turning points or a custom prompt decide what is critical) */
function momentCards(step) {
  return (R.criticalMap.get(step)?.moments || []).map(m => `<div class="moment ${m.effect === 'hurt' ? 'hurt' : m.effect === 'helped' ? 'helped' : ''}">
      <b>${esc(m.title || 'Critical step')}</b><small>${[m.kind, m.effect, m.decisive ? 'decided the run' : ''].filter(Boolean).map(x => esc(String(x).replace(/-/g, ' '))).join(' · ')}</small>
      ${m.before || m.after ? `<p>${esc([m.before, m.after].filter(Boolean).join(' → '))}</p>` : ''}${m.quote ? `<q>${esc(m.quote)}</q>` : ''}</div>`).join('');
}

function renderStepPanel(step) {
  const rec = R.stepMap.get(step);
  const list = R.byStep.get(step) || [];
  const color = rec.kind === 'change' ? (R.changeMap.get(step)?.artifact ? 'var(--art-strong)' : 'var(--other-strong)') : `var(--k-${rec.kind}, var(--ink))`;
  const edits = list.map(x => {
    const label = x.toPath ? `${x.path} → ${x.toPath}` : x.path;
    const counts = [x.added ? `+${x.added}` : '', x.removed ? `−${x.removed}` : ''].filter(Boolean).join(' ');
    return `<button class="step-item" data-change="${x.id}"><span class="path-line">${iconFor(x.toPath || x.path)}<span class="path">${esc(label)}</span></span><small>${OP_NAME[x.op]}${counts ? `, ${counts}` : ''}</small></button>`;
  }).join('');
  const reads = rec.reads.map(p => `<button class="step-item" data-file="${esc(p)}"><span class="path-line">${iconFor(p)}<span class="path">${esc(p)}</span></span><small>Read</small></button>`).join('');
  const calls = rec.calls.filter(call => !['Write', 'Edit'].includes(call.tool)).map(call => `<div class="call"><b>${esc(call.tool)}</b><code>${esc(call.detail)}</code>${call.result ? `<small>${esc(call.result)}</small>` : ''}</div>`).join('');
  const note = step === 1 && !rec.message ? 'The agent starts from the initial workspace.' : '';
  $('panel').innerHTML = `<div class="panel-body enter"><div class="panel-head">
      <div class="panel-row">
        <span class="op"><span class="kind-dot" style="background:${color}"></span>${KIND_NAME[rec.kind] || rec.kind}</span>
        <span class="nav">
          <button id="${UID}prevStep" aria-label="Previous step" ${step > 1 ? '' : 'disabled'}>‹</button>
          <span>Step ${step} of ${R.N}</span>
          <button id="${UID}nextStep" aria-label="Next step" ${step < R.N ? '' : 'disabled'}>›</button>
        </span>
      </div>
      ${momentCards(step)}
      ${rec.message || note ? `<p class="action">${esc(rec.message || note)}</p>` : ''}
    </div>
    <div class="step-list">${edits}${reads}${calls}${!edits && !reads && !calls && step === R.N ? '<div class="empty">This is the final submission. Ringed markers show the artifacts that get graded.</div>' : ''}</div></div>`;
  $('prevStep').onclick = () => selectStep(step - 1, { reveal: true });
  $('nextStep').onclick = () => selectStep(step + 1, { reveal: true });
}

function renderFilePanel(path) {
  const f = R.files.get(path), cls = f.artifact ? 'art' : 'other';
  const reads = (R.reads.get(path) || []).map(s => `<button class="step-item" data-step="${s}"><span class="path">Step ${s}</span><small>${esc(stepSummary(R.stepMap.get(s)))}</small></button>`).join('');
  $('panel').innerHTML = `<div class="panel-body enter"><div class="panel-head">
      <span class="op">Unchanged file</span>
      <div class="path-line">${iconFor(path)}<div class="path">${pathMarkup(path)}</div></div>
      <div class="tags"><span class="tag ${cls}">${f.artifact ? 'Artifact' : 'Non-artifact'}</span><span class="tag ${cls}">${f.source ? 'Source file' : 'Additional file'}</span></div>
      <p class="action">The agent ${reads ? 'read this file but did not change it' : 'did not change this file'}.</p>
    </div><div class="step-list">${reads}</div></div>`;
}

/* Run-level chrome */
function renderRunChrome() {
  $('taskTitle').textContent = D.task.title;
  const note = D.task.note ? `<span class="note">${esc(D.task.note)}:</span> ` : '';
  $('instruction').innerHTML = note + D.task.instruction.map(part => (typeof part === 'string'
    ? esc(part) : `<button data-file="${esc(part.path)}">${esc(part.path.split('/').pop())}</button>`)).join('');
  renderStats();
  const count = key => D.files.filter(f => fileKey(f) === key).length;
  const cell = (key, artifact, source) => {
    const label = `${artifact ? 'Artifact' : 'Non-artifact'} ${source ? 'source' : 'additional'} files`;
    return `<button class="cell ${artifact ? 'art' : 'other'}" id="${UID}f-${key}" data-filter="${key}" aria-pressed="true" title="Show or hide ${label.toLowerCase()}" aria-label="${label}, ${count(key)} files">${fileIcon('file', artifact, source)}${source ? 'Source' : 'Additional'} <b>${count(key)}</b></button>`;
  };
  $('filters').innerHTML = `<small>Artifact</small>${cell('art-src', true, true)}${cell('art-new', true, false)}
    <small>Non-artifact</small>${cell('other-src', false, true)}${cell('other-new', false, false)}`;
}

function renderStats() {
  const artifacts = D.files.filter(f => f.artifact).length, many = (n, one) => (n === 1 ? one : `${one}s`);
  $('stats').innerHTML = [[R.N, many(R.N, 'step')], [R.pick.count, 'critical'], [R.changes.length, many(R.changes.length, 'change')], [artifacts, many(artifacts, 'artifact')]]
    .map(([n, label]) => `<span><b>${n}</b> ${label}</span>`).join('') + `<span>${esc(D.meta)}</span>`
    + (R.focus.size && D.files.length > R.focus.size ? `<span class="folds"><b>${R.focus.size}</b> of ${D.files.length} files ${R.focusWord}
      <button data-fold="${S.fold ? 'off' : 'on'}">${S.fold ? `Expand all ${D.files.length}` : `Show only ${R.focusWord} files`}</button></span>` : '');
}

function setRun(index) {
  stop();
  S.run = index;
  S.selection = null;
  Object.keys(S.filter).forEach(k => { S.filter[k] = true; });
  loadRun(index);
  startFold(true);
  cur = null;
  rings = []; drops = [];
  root.querySelectorAll(`#${UID}runs button`).forEach((b, i) => b.setAttribute('aria-pressed', i === index));
  thumb($('runs'));
  renderRunChrome();
  $('matrix').scrollLeft = 0;
  transition(computeLayout(), 0);
  if (D.changes.length) selectChange(D.defaultChange ?? 0); else selectStep(1);
  if (opts.player) { S.head = clamp(opts.player.head, 1, R.N); updateHead(); } else introSweep();
}
function setMode(mode) {
  if (S.mode === mode) return;
  S.mode = mode;
  root.querySelectorAll(`#${UID}modes button`).forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  thumb($('modes'));
  transition(computeLayout());
}

function thumb(el) {
  const t = el.querySelector('.thumb'), on = el.querySelector('button[aria-pressed="true"]');
  if (!t || !on) return;
  t.style.width = `${on.offsetWidth}px`;
  t.style.transform = `translateX(${on.offsetLeft}px)`;
}
function segInit(el) {
  if (!el.querySelector('.thumb')) el.insertAdjacentHTML('afterbegin', '<span class="thumb" aria-hidden="true"></span>');
  thumb(el);
}

function renderChrome() {
  RUNS.forEach((run, i) => {
    const b = document.createElement('button');
    b.id = UID + `run-${i}`;
    b.textContent = run.label;
    b.setAttribute('aria-pressed', i === 0);
    b.onclick = () => setRun(i);
    $('runs').append(b);
  });
  [['critical', 'Critical steps'], ['all', 'All steps']].forEach(([mode, label]) => {
    const b = document.createElement('button');
    b.id = UID + `mode-${mode}`;
    b.dataset.mode = mode;
    b.textContent = label;
    b.setAttribute('aria-pressed', mode === S.mode);
    b.onclick = () => setMode(mode);
    $('modes').append(b);
  });
  $('pick').onchange = e => {
    const p = D.picks.find(x => x.id === e.target.value);
    setPick(p.id); opts.onPick?.(p.id);
  };
  $('pickAsk').onclick = () => opts.onAsk?.(true);
  $('pickEdit').onclick = () => opts.onAsk?.(false);
  $('found').onclick = e => {
    const step = Number(e.target.closest('[data-found]')?.dataset.found);
    if (step) { stop(); selectStep(step, { reveal: true }); opts.onStepClick?.(step); }
  };
  [[1, 'Fit'], [1.6, '1.6×'], [2.4, '2.4×']].forEach(([value, label]) => {
    const b = document.createElement('button');
    b.id = UID + `zoom-${String(value).replace('.', '-')}`;
    b.textContent = label;
    b.setAttribute('aria-pressed', value === S.zoom);
    b.onclick = () => {
      S.zoom = value;
      root.querySelectorAll(`#${UID}zoom button`).forEach(x => x.setAttribute('aria-pressed', x === b));
      thumb($('zoom'));
      transition(computeLayout());
    };
    $('zoom').append(b);
  });
  const shape = (inner, w = 18) => `<svg width="${w}" height="14" viewBox="0 0 ${w} 14" aria-hidden="true">${inner}</svg>`;
  const ink = 'var(--muted)';
  const ringBase = `<circle cx="9" cy="7" r="5.3" style="fill:var(--surface)" stroke="${ink}" stroke-width="1.8"/>`;
  const items = [
    [shape(`${ringBase}<path d="M6.3 7h5.4M9 4.3v5.4" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>`), 'Added'],
    [shape(`${ringBase}<circle cx="9" cy="7" r="2.2" fill="${ink}"/>`), 'Modified'],
    [shape(`${ringBase}<path d="M6.6 4.6l4.8 4.8M11.4 4.6l-4.8 4.8" style="stroke:var(--del)" stroke-width="1.6" stroke-linecap="round"/>`), 'Deleted'],
    [shape(`<path d="M0 3 C14 3 14 9 28 9 L28 12 C14 12 14 7 0 8 Z" fill="${ink}" opacity=".55"/>`, 28), 'Renamed'],
    [shape(`<path d="M0 6h26v3H0z" fill="${ink}" opacity=".3"/><path d="M0 7.5C8 7.5 8 4 16 4h12v8H16C8 12 8 7.5 0 7.5z" fill="${ink}" opacity=".32"/>`, 28), 'Width = file size'],
  ];
  const kinds = [['read', 'Read'], ['search', 'Search'], ['run', 'Run'], ['plan', 'Plan'], ['delegate', 'Delegate'], ['say', 'Message']];
  const fileTypes = [['file-code', 'Code'], ['file-text', 'Text'], ['file-spreadsheet', 'Table'], ['file-cog', 'Config'], ['file-check', 'Test']];
  $('key').innerHTML = `<div class="key-group"><b>Files</b><span class="filters" id="${UID}filters" role="group" aria-label="Show or hide files by type"></span></div>
    <div class="key-group"><b>Types</b>${fileTypes.map(([name, label]) => `<span class="key-item"><span class="ficon folder" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[name]}</svg></span>${label}</span>`).join('')}</div>
    <div class="key-group"><b>Changes</b>${items.map(([icon, label]) => `<span class="key-item">${icon}${label}</span>`).join('')}</div>
    <div class="key-group"><b>Steps</b>${kinds.map(([k, label]) => `<span class="key-item"><i style="background:var(--k-${k})"></i>${label}</span>`).join('')}</div>`;
  $('play').onclick = () => (opts.player ? opts.player.toggle() : (S.playing ? stop() : play()));
  if (opts.player) bindSpeed(root.querySelector('.speedctl'), opts.player);
  setPlayIcon();
  ['runs', 'modes', 'zoom'].forEach(id => segInit($(id)));
}

/* Interaction */
function activate(target, event) {
  const change = target.closest('[data-change]');
  if (change) {
    const c = R.changes[Number(change.dataset.change)];
    const y = rowCenter(c.toPath || c.path);
    if (y !== null) ring(cur.X[c.step], y, palette.focus);
    stop();
    selectChange(c.id, { reveal: true });
    opts.onStepClick?.(c.step);
    return;
  }
  const step = target.closest('[data-step]');
  if (step) { stop(); selectStep(Number(step.dataset.step), { reveal: true }); opts.onStepClick?.(Number(step.dataset.step)); return; }
  const folder = target.closest('[data-folder]');
  if (folder) {
    const path = folder.dataset.folder;
    if (S.collapsed.has(path)) S.collapsed.delete(path); else S.collapsed.add(path);
    transition(computeLayout(), 420);
    return;
  }
  const more = target.closest('[data-more]');
  if (more) {
    const path = more.dataset.more;
    if (S.more.has(path)) S.more.delete(path); else S.more.add(path);
    transition(computeLayout(), 420);
    return;
  }
  const file = target.closest('[data-file]');
  if (file) selectFile(file.dataset.file);
}
root.addEventListener('click', e => {
  const fold = e.target.closest('[data-fold]');
  if (fold) { startFold(fold.dataset.fold === 'on'); $('matrix').scrollTop = 0; renderStats(); transition(computeLayout(), 420); return; }
  const filter = e.target.closest('[data-filter]');
  if (filter) {
    const key = filter.dataset.filter;
    if (S.filter[key] && Object.values(S.filter).filter(Boolean).length === 1) return;
    S.filter[key] = !S.filter[key];
    filter.setAttribute('aria-pressed', S.filter[key]);
    const off = Object.values(S.filter).filter(v => !v).length;
    $('hiding').textContent = off ? ` · hiding ${off} ${off === 1 ? 'kind' : 'kinds'} of file` : '';
    transition(computeLayout(), 460);
    return;
  }
  if (e.target.closest(`#${UID}panel button[id], #${UID}runs, #${UID}modes, #${UID}pickBox, #${UID}zoom, #${UID}play, #${UID}track`)) return;
  activate(e.target, e);
});
root.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"]')) {
    e.preventDefault();
    activate(e.target, e);
  }
});

const track = $('track');
track.addEventListener('pointerdown', e => {
  track.setPointerCapture(e.pointerId);
  seek(e.clientX);
  const move = ev => seek(ev.clientX);
  const up = () => { track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', up); };
  track.addEventListener('pointermove', move);
  track.addEventListener('pointerup', up);
});

function setHover(row, step) {
  root.querySelectorAll('.row.hover').forEach(el => el.classList.remove('hover'));
  const hr = $('hoverRow'), hc = $('hoverCol');
  if (!hr) return;
  if (row) {
    hr.setAttribute('y', round(row.y + 2));
    hr.setAttribute('height', row.h - 4);
    hr.setAttribute('visibility', 'visible');
    treeEls.get(row.key)?.classList.add('hover');
  } else hr.setAttribute('visibility', 'hidden');
  if (step) {
    const w = clamp(cur.col * .9, 8, 46);
    hc.setAttribute('x', round(cur.X[step] - w / 2));
    hc.setAttribute('width', round(w));
    hc.setAttribute('visibility', 'visible');
  } else hc.setAttribute('visibility', 'hidden');
}
function nearestStep(x) {
  const list = cur.m > .5 ? D.steps.map(s => s.step) : R.critical.map(c => c.step);
  let best = list[0], dist = Infinity;
  for (const s of list) {
    const d = Math.abs(cur.X[s] - x);
    if (d < dist) { dist = d; best = s; }
  }
  return best;
}
$('stage').addEventListener('mousemove', e => {
  const box = $('stage').getBoundingClientRect();
  const y = e.clientY - box.top;
  setHover(cur.rows.find(r => y >= r.y && y < r.y + r.h) || null, nearestStep(e.clientX - box.left));
});
$('stage').addEventListener('mouseleave', () => setHover(null, null));
$('tree').addEventListener('mousemove', e => {
  const el = e.target.closest('[data-key]');
  setHover(el ? cur.map.get(el.dataset.key) : null, null);
});
$('tree').addEventListener('mouseleave', () => setHover(null, null));
$('matrix').addEventListener('scroll', syncBrush, { passive: true });
$('matrix').addEventListener('wheel', () => cancelAnimationFrame(scrollId), { passive: true });

let lastWidth = 0;
const resizeObs = new ResizeObserver(() => {
  if (destroyed) return;
  const w = $('matrix').clientWidth;
  if (cur && w !== lastWidth) transition(computeLayout(), 0);
  else if (cur) sizeFx();
  lastWidth = w;
});
resizeObs.observe($('matrix'));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readPalette);
new MutationObserver(readPalette).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
document.fonts?.ready.then(() => ['runs', 'modes', 'zoom', 'viewTabs'].forEach(id => $(id) && thumb($(id))));

renderChrome();
setRun(0);
lastWidth = $('matrix').clientWidth;
requestAnimationFrame(drawFx);

/* Driven by an external clock: move the playhead, firing the steps it crosses. */
function externalHead(h) {
  if (!R || destroyed) return;
  const before = Math.floor(S.head);
  S.head = clamp(h, 1, R.N);
  const after = Math.floor(S.head);
  if (after > before && after - before < 40) { for (let s = before + 1; s <= after; s++) fireStep(s, true); }
  else if (after !== before && R.byStep.has(after)) fireStep(after, true);
  updateHead();
  if (S.playing) followHead();
  else revealStep(Math.max(1, Math.round(S.head)));
}

return {
  setHead: externalHead,
  setPlaying(p) { if (destroyed) return; S.playing = p; setPlayIcon(); },
  selectStep: s => selectStep(s, { reveal: true }),
  refreshPicks(id) { if (!destroyed) setPick(id || S.pick); },
  selectChange: id => selectChange(id, { reveal: true }),
  get head() { return S.head; },
  get N() { return R.N; },
  get run() { return D; },
  relayout() { if (cur && !destroyed) transition(computeLayout(), 0); },
  destroy() { destroyed = true; S.playing = false; [playId, morphId, scrollId].forEach(id => cancelAnimationFrame(id)); resizeObs.disconnect(); root.innerHTML = ''; root.classList.remove('flow'); },
};
}
