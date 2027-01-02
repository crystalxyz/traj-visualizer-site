/* File viewer: highlighted source with line numbers, folding of long files, highlighted line ranges, word wrap, and
   previews (Markdown, JSON, CSV, spreadsheets, Word, PowerPoint, PDF, images, HTML). */
'use strict';

const Viewer = (() => {
  const FOLD_AT = 400, HEAD_LINES = 220, AROUND = 14;
  const PREVIEW = { md: 'markdown', markdown: 'markdown', json: 'json', jsonl: 'jsonl', csv: 'csv', tsv: 'csv', xlsx: 'office', xlsm: 'office', docx: 'office', pptx: 'office',
    pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', html: 'html', htm: 'html', ipynb: 'json' };
  const prefs = store.get('arb.viewer', { wrap: true });

  function previewKind(path) { return PREVIEW[extOf(path)] || null; }

  /* Render code lines with folding. ranges: [[a,b]...] 1-based lines to highlight; focus: first line to scroll to. */
  function codeHTML(text, lang, ranges = [], opts = {}) {
    const lines = highlightLines(text, lang);
    if (lines.length && lines[lines.length - 1] === '' && text.endsWith('\n')) lines.pop();
    const n = lines.length;
    const hl = new Set();
    for (const [a, b] of ranges) for (let i = Math.max(1, a); i <= Math.min(n, b); i++) hl.add(i);
    const show = new Uint8Array(n + 2);
    if (n <= FOLD_AT || opts.expandAll) show.fill(1);
    else {
      for (let i = 1; i <= Math.min(n, HEAD_LINES); i++) show[i] = 1;
      for (const [a, b] of ranges) for (let i = Math.max(1, a - AROUND); i <= Math.min(n, b + AROUND); i++) show[i] = 1;
    }
    const out = [];
    let i = 1;
    while (i <= n) {
      if (show[i]) {
        out.push(`<div class="ln-row${hl.has(i) ? ' hl' : ''}" data-line="${i}"><span class="ln">${i}</span><span class="lc">${lines[i - 1] || ' '}</span></div>`);
        i++;
      } else {
        let j = i; while (j <= n && !show[j]) j++;
        out.push(`<div class="fold" data-from="${i}" data-to="${j - 1}"><span>${fmt.num(j - i)} lines hidden (${i}–${j - 1})</span><button class="btn" data-unfold>Show these lines</button><button class="btn" data-unfold-all>Show the whole file</button></div>`);
        i = j;
      }
    }
    return { html: out.join(''), n, folded: out.some(x => x.startsWith('<div class="fold"')) };
  }

  function bindFolds(box, text, lang, ranges) {
    box.addEventListener('click', e => {
      const fold = e.target.closest('.fold');
      if (!fold) return;
      if (e.target.closest('[data-unfold-all]')) {
        const { html } = codeHTML(text, lang, ranges, { expandAll: true });
        box.innerHTML = html;
        return;
      }
      if (e.target.closest('[data-unfold]')) {
        const from = +fold.dataset.from, to = +fold.dataset.to;
        const all = highlightLines(text, lang);
        const hl = new Set(); for (const [a, b] of ranges) for (let i = a; i <= b; i++) hl.add(i);
        const rows = [];
        for (let i = from; i <= to; i++) rows.push(`<div class="ln-row${hl.has(i) ? ' hl' : ''}" data-line="${i}"><span class="ln">${i}</span><span class="lc">${all[i - 1] || ' '}</span></div>`);
        fold.outerHTML = rows.join('');
      }
    });
  }

  /* ---------------------------------------------------------------- JSON tree */
  function jsonHTML(value, depth = 0, key = null, big = false) {
    const k = key == null ? '' : `<span class="jkey">${esc(JSON.stringify(key))}</span>: `;
    if (value === null) return `<div class="jrow">${k}<span class="jnull">null</span></div>`;
    if (typeof value === 'boolean') return `<div class="jrow">${k}<span class="jbool">${value}</span></div>`;
    if (typeof value === 'number') return `<div class="jrow">${k}<span class="jnum">${value}</span></div>`;
    if (typeof value === 'string') {
      if (value.length > 140 || value.includes('\n')) {
        const body = looksMarkdown(value) ? `<div class="md">${md(value)}</div>` : `<span style="white-space:pre-wrap">${esc(value)}</span>`;
        return `<div class="jrow">${k}<span class="jmeta">string · ${fmt.num(value.length)} chars${looksMarkdown(value) ? ' · rendered as Markdown' : ''}</span><span class="jlong">${body}</span></div>`;
      }
      return `<div class="jrow">${k}<span class="jstr">${esc(JSON.stringify(value))}</span></div>`;
    }
    const isArr = Array.isArray(value);
    const entries = isArr ? value.map((v, i) => [i, v]) : Object.entries(value);
    const open = isArr ? '[' : '{', close = isArr ? ']' : '}';
    if (!entries.length) return `<div class="jrow">${k}<span class="jmeta">${open}${close}</span></div>`;
    const collapsed = depth >= (big ? 2 : 4) && entries.length > 0;
    const kids = entries.map(([kk, v]) => jsonHTML(v, depth + 1, isArr ? null : kk, big)).join('');
    const label = isArr ? `${entries.length} items` : `${entries.length} keys`;
    return `<div class="jrow ${collapsed ? 'collapsed' : ''}"><span class="jtoggle">${collapsed ? '▸' : '▾'}</span>${k}<span class="jmeta">${open} ${label}</span><div class="jchildren">${kids}</div><span class="jmeta">${close}</span></div>`;
  }
  function bindJson(box) {
    box.addEventListener('click', e => {
      const t = e.target.closest('.jtoggle');
      if (!t) return;
      const row = t.parentElement;
      row.classList.toggle('collapsed');
      t.textContent = row.classList.contains('collapsed') ? '▸' : '▾';
    });
  }
  function jsonView(text, path) {
    try {
      if (extOf(path) === 'jsonl') {
        const rows = text.split('\n').filter(Boolean).map(l => JSON.parse(l));
        return `<div class="json">${jsonHTML(rows, 0, null, text.length > 200000)}</div>`;
      }
      return `<div class="json">${jsonHTML(JSON.parse(text), 0, null, text.length > 200000)}</div>`;
    } catch (e) {
      return `<div class="note warn" style="margin:10px">Not valid JSON (${esc(e.message)}). Showing the source instead.</div>`;
    }
  }

  /* ---------------------------------------------------------------- CSV and office */
  function parseCSV(text, sep) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const colName = i => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
  function tableHTML(rows, width, opts = {}) {
    const limit = opts.limit || 2000;
    const shown = rows.slice(0, limit);
    const head = `<thead><tr><th></th>${Array.from({ length: width }, (_, i) => `<th>${colName(i)}</th>`).join('')}</tr></thead>`;
    const body = shown.map((r, idx) => `<tr><td class="rn">${r.r ?? idx + 1}</td>${Array.from({ length: width }, (_, i) => {
      const cell = r.c ? r.c[i] : { v: r[i] };
      if (!cell) return '<td></td>';
      const v = cell.v ?? '';
      const isNum = v !== '' && !Number.isNaN(Number(v));
      return `<td class="${cell.f ? 'f' : ''} ${isNum ? 'n' : ''}" ${cell.f ? `data-tip="=${esc(cell.f)}"` : `data-tip="${esc(String(v).slice(0, 400))}"`}>${esc(v)}</td>`;
    }).join('')}</tr>`).join('');
    const more = rows.length > limit ? `<div class="fold" style="font-family:var(--sans)"><span>${fmt.num(rows.length - limit)} more rows</span><button class="btn" data-more-rows>Show all rows</button></div>` : '';
    return `<div class="sheet-wrap"><table class="sheet">${head}<tbody>${body}</tbody></table>${more}</div>`;
  }
  function officeHTML(doc) {
    if (!doc) return '<div class="empty-note">No extracted content for this file.</div>';
    if (doc.type === 'error') return `<div class="note warn" style="margin:10px">The document could not be read: ${esc(doc.error)}</div>`;
    if (doc.type === 'sheet') {
      return `<div class="sheets">${doc.sheets.map((s, i) => `<details ${i === 0 ? 'open' : ''} style="border-bottom:1px solid var(--line)"><summary style="padding:6px 10px;cursor:pointer;font-weight:600">${esc(s.name)} <span class="muted" style="font-weight:400">· ${fmt.num(s.rows.length)} rows · ${s.width} columns${s.formulas ? ` · ${fmt.num(s.formulas)} formulas (shaded; hover a cell for its formula)` : ''}</span></summary>${s.rows.length ? tableHTML(s.rows, s.width) : '<div class="empty-note">Empty sheet</div>'}</details>`).join('')}</div>`;
    }
    if (doc.type === 'doc') {
      return `<div class="doc-prev">${doc.blocks.map(b => b.t === 'table'
        ? `<table>${b.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`
        : `<div class="${/heading|title/i.test(b.style) ? 'h' : ''}">${esc(b.text)}</div>`).join('') || '<div class="empty-note">No text</div>'}</div>`;
    }
    if (doc.type === 'slides') {
      return `<div class="slides">${doc.slides.map((s, i) => `<div class="slide"><span class="no">${i + 1}</span>${s.length ? `<b>${esc(s[0])}</b>${s.slice(1).map(p => `<div>${esc(p)}</div>`).join('')}` : '<span class="muted">(no text)</span>'}</div>`).join('')}</div>`;
    }
    return '';
  }

  /* ---------------------------------------------------------------- archives (via the local server) */
  const ARCHIVE = /\.(zip|whl|jar|tar|tgz|tar\.gz|gz)$/i;
  const archiveURL = (repoPath, member) => `/api/archive?file=${encodeURIComponent(repoPath)}${member != null ? '&member=' + encodeURIComponent(member) : ''}`;
  async function archiveJSON(repoPath, member) {
    const r = await fetch(archiveURL(repoPath, member));
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw new Error(data?.error || (r.status === 404 ? 'archives need the explorer server' : `HTTP ${r.status}`));
    return data;
  }
  /* Open one member of an archive (repoPath :: member) at the given lines. */
  async function openMember(container, repoPath, member, opts = {}) {
    container.innerHTML = '<div class="loading">Extracting</div>';
    try {
      const m = await archiveJSON(repoPath, member);
      const archive = repoPath.split('/').pop();
      if (m.binary) { container.innerHTML = `<div class="binary-note"><div>${esc(member)} inside ${esc(archive)} is binary · ${fmt.bytes(m.size)}.</div></div>`; return; }
      await open(container, { ...opts, text: m.text, title: `${archive} :: ${member}`, mode: opts.mode || 'source',
        label: `${opts.label || ''}<button class="btn" data-back-archive data-tip="All files in ${esc(archive)}">↩ ${esc(archive)}</button>` });
      container.querySelector('[data-back-archive]')?.addEventListener('click', () => open(container, { ...opts, path: repoPath, title: opts.archiveTitle || repoPath, ranges: null, text: null }));
    } catch (e) { container.innerHTML = `<div class="note warn" style="margin:10px">Could not open ${esc(member)}: ${esc(e.message)}</div>`; }
  }
  /* Open a resolved rubric reference ("environment/task/x" or "environment/task/a.whl :: pkg/m.py") of a task. */
  function openRef(container, task, resolved, ranges, extra = {}) {
    const label = ranges && ranges.length ? `<span class="chip amber">lines ${esc(ranges.map(r => r[0] === r[1] ? r[0] : r.join('–')).join(', '))}</span>` : '';
    const [file, member] = resolved.split(' :: ');
    if (member) return openMember(container, `${task.root}/${file}`, member, { task, ranges, label, archiveTitle: file, ...extra });
    return open(container, { task, path: `${task.root}/${file}`, file: task.files.find(f => f.path === file), title: file, ranges, mode: 'source', label, ...extra });
  }

  /* ---------------------------------------------------------------- the viewer */
  /* opts: { task, path (repo-relative), text (if already known), title, ranges, focus, label, mode } */
  async function open(container, opts) {
    const path = opts.path;
    const file = opts.file || (opts.task && opts.task.files.find(f => `${opts.task.root}/${f.path}` === path || f.path === path)) || null;
    const repoPath = opts.repoPath || (opts.task && file ? `${opts.task.root}/${file.path}` : path);
    const display = opts.title || path;
    const kind = previewKind(display);
    const isText = opts.text != null || (file ? !file.binary : true);
    let mode = opts.mode || (kind && kind !== 'json' && kind !== 'jsonl' && !(opts.ranges && opts.ranges.length) ? 'preview' : (kind === 'json' && !(opts.ranges && opts.ranges.length) ? 'preview' : 'source'));
    if (file && file.size > 3_000_000 && (kind === 'json' || kind === 'jsonl') && !opts.mode) mode = 'source';  // a tree of a huge JSON would freeze the page
    if (!isText && kind !== 'office' && kind !== 'pdf' && kind !== 'image') mode = 'binary';
    if (!isText && (kind === 'office' || kind === 'pdf' || kind === 'image')) mode = 'preview';
    const dir = display.includes('/') ? display.slice(0, display.lastIndexOf('/') + 1) : '';
    const base = display.slice(dir.length);
    const sizeTxt = file ? fmt.bytes(file.size) : (opts.text != null ? fmt.bytes(new Blob([opts.text]).size) : '');
    container.innerHTML = `<div class="viewer">
      <div class="viewer-head">
        <span class="vpath">${fileIcon(display)}<span><span class="dir">${esc(dir)}</span><b>${esc(base)}</b></span>${opts.label ? ` ${opts.label}` : ''}</span>
        <span class="vmeta">${sizeTxt ? `<span>${sizeTxt}</span>` : ''}<span class="loc"></span></span>
        <span class="vtools">
          ${kind && isText ? `<div class="seg small" data-modes><button data-mode="preview" aria-pressed="${mode === 'preview'}">Preview</button><button data-mode="source" aria-pressed="${mode === 'source'}">Source</button></div>` : ''}
          <button class="btn ${prefs.wrap ? 'on' : ''}" data-wrap data-tip="Wrap long lines">Wrap</button>
          ${repoPath && !opts.text ? `<a class="btn" href="${rawURL(repoPath)}" target="_blank" rel="noopener" data-tip="Open the raw file">Raw</a>` : ''}
          <button class="btn" data-copy data-tip="Copy the path">Copy path</button>
        </span>
      </div>
      <div class="viewer-body"><div class="loading">Loading</div></div></div>`;
    const body = container.querySelector('.viewer-body');
    const head = container.querySelector('.viewer-head');
    head.querySelector('[data-copy]').onclick = () => navigator.clipboard?.writeText(display);
    head.querySelector('[data-wrap]').onclick = e => {
      prefs.wrap = !prefs.wrap; store.set('arb.viewer', prefs);
      e.currentTarget.classList.toggle('on', prefs.wrap);
      body.querySelector('.code')?.classList.toggle('wrap', prefs.wrap);
    };
    let text = opts.text;
    const render = async () => {
      try {
        if (mode === 'binary' && repoPath && ARCHIVE.test(display)) {
          // an archive: list its files; click one to read it
          const { members } = await archiveJSON(repoPath);
          head.querySelector('.loc').textContent = `${fmt.num(members.length)} files inside`;
          body.innerHTML = `<div class="archive-list">${members.map(m => `<button class="archive-row" data-member="${esc(m.name)}">${fileIcon(m.name)}<span class="mono">${esc(m.name)}</span><span class="muted">${fmt.bytes(m.size)}</span></button>`).join('')}</div>`;
          body.querySelectorAll('[data-member]').forEach(b => b.onclick = () => openMember(container, repoPath, b.dataset.member, { task: opts.task, archiveTitle: display }));
          return;
        }
        if (mode === 'binary') {
          body.innerHTML = `<div class="binary-note"><div>Binary file${file ? ` · ${fmt.bytes(file.size)}` : ''}. It cannot be shown as text.</div>${repoPath ? `<a class="btn" href="${rawURL(repoPath)}" download>Download</a>` : ''}</div>`;
          return;
        }
        if (mode === 'preview' && kind === 'pdf') { body.innerHTML = `<iframe src="${rawURL(repoPath)}" title="${esc(base)}"></iframe>`; return; }
        if (mode === 'preview' && kind === 'image') { body.innerHTML = `<div class="img-prev"><img src="${rawURL(repoPath)}" alt="${esc(base)}"></div>`; return; }
        if (mode === 'preview' && kind === 'office') {
          const office = await loadOffice(opts.task.id);
          const key = file.path;
          body.innerHTML = officeHTML(office[key]);
          return;
        }
        if (text == null) text = await fetchText(repoPath);
        const lineCount = text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0;
        head.querySelector('.loc').textContent = `${fmt.num(lineCount)} lines`;
        if (mode === 'preview' && kind === 'markdown') { body.innerHTML = `<div class="md" style="padding:14px 18px;max-width:900px">${md(text)}</div>`; return; }
        if (mode === 'preview' && (kind === 'json' || kind === 'jsonl')) { body.innerHTML = jsonView(text, display); bindJson(body); return; }
        if (mode === 'preview' && kind === 'csv') {
          const rows = parseCSV(text, extOf(display) === 'tsv' ? '\t' : ',');
          const width = Math.max(0, ...rows.map(r => r.length));
          body.innerHTML = tableHTML(rows, width, { limit: 3000 });
          body.querySelector('[data-more-rows]')?.addEventListener('click', () => { body.innerHTML = tableHTML(rows, width, { limit: Infinity }); });
          return;
        }
        if (mode === 'preview' && kind === 'html') { body.innerHTML = '<iframe sandbox="" title="HTML preview (scripts disabled)"></iframe>'; body.querySelector('iframe').srcdoc = text; return; }
        const { html } = codeHTML(text, langOf(display), opts.ranges || []);
        body.innerHTML = `<div class="code ${prefs.wrap ? 'wrap' : ''}">${html}</div>`;
        bindFolds(body.querySelector('.code'), text, langOf(display), opts.ranges || []);
        const focus = opts.focus || (opts.ranges && opts.ranges[0] && opts.ranges[0][0]);
        if (focus) requestAnimationFrame(() => {
          const row = body.querySelector(`.ln-row[data-line="${focus}"]`);
          if (row) body.scrollTop = row.offsetTop - body.clientHeight / 3;
        });
      } catch (e) {
        body.innerHTML = `<div class="note warn" style="margin:10px">Could not load ${esc(display)}: ${esc(e.message)}</div>`;
      }
    };
    head.querySelectorAll('[data-modes] button').forEach(b => {
      b.onclick = () => {
        mode = b.dataset.mode;
        head.querySelectorAll('[data-modes] button').forEach(x => x.setAttribute('aria-pressed', x === b));
        render();
      };
    });
    await render();
  }

  return { open, openMember, openRef, codeHTML, bindFolds, jsonHTML, bindJson, previewKind, officeHTML };
})();
