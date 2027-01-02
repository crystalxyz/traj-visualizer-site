/* Line diff (Myers), hunks with context, word-level marks, and diff rendering. */
'use strict';

const Diff = (() => {
  /* Myers O(ND) diff on arrays of strings. Returns ops: ['=', i, j] | ['-', i] | ['+', j]. */
  function myers(a, b, maxD = 6000) {
    const n = a.length, m = b.length, max = n + m;
    const off = max + 1, v = new Int32Array(2 * max + 3), trace = [];
    v[off + 1] = 0;
    let found = false;
    for (let d = 0; d <= Math.min(max, maxD); d++) {
      trace.push(v.slice());
      for (let k = -d; k <= d; k += 2) {
        let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && a[x] === b[y]) { x++; y++; }
        v[off + k] = x;
        if (x >= n && y >= m) { found = true; break; }
      }
      if (found) break;
    }
    if (!found) return null;
    const ops = [];
    let x = n, y = m;
    for (let d = trace.length - 1; d >= 0; d--) {
      const vv = trace[d], k = x - y;
      const prevK = (k === -d || (k !== d && vv[off + k - 1] < vv[off + k + 1])) ? k + 1 : k - 1;
      const px = vv[off + prevK], py = px - prevK;
      while (x > px && y > py) { ops.push(['=', x - 1, y - 1]); x--; y--; }
      if (d > 0) { if (x === px) ops.push(['+', y - 1]); else ops.push(['-', x - 1]); }
      x = px; y = py;
    }
    return ops.reverse();
  }

  function diffLines(a, b) {
    // trim common prefix / suffix first: cheap and keeps Myers small
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let e = 0;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    const am = a.slice(s, a.length - e), bm = b.slice(s, b.length - e);
    let mid = am.length * bm.length > 4e8 ? null : myers(am, bm);
    if (!mid) { mid = am.map((_, i) => ['-', i]).concat(bm.map((_, j) => ['+', j])); }
    const ops = [];
    for (let i = 0; i < s; i++) ops.push(['=', i, i]);
    for (const op of mid) {
      if (op[0] === '=') ops.push(['=', op[1] + s, op[2] + s]);
      else if (op[0] === '-') ops.push(['-', op[1] + s]);
      else ops.push(['+', op[1] + s]);
    }
    for (let i = 0; i < e; i++) ops.push(['=', a.length - e + i, b.length - e + i]);
    return ops;
  }

  const splitLines = t => (t == null ? [] : (t.endsWith('\n') ? t.slice(0, -1) : t).split('\n'));

  /* Group ops into hunks with `ctx` lines of context. Line numbers are 1-based. */
  function hunks(aText, bText, ctx = 3) {
    const a = splitLines(aText), b = splitLines(bText);
    const ops = diffLines(a, b);
    const rows = ops.map(op => op[0] === '=' ? { k: ' ', o: op[1] + 1, n: op[2] + 1, text: a[op[1]] }
      : op[0] === '-' ? { k: '-', o: op[1] + 1, n: null, text: a[op[1]] } : { k: '+', o: null, n: op[1] + 1, text: b[op[1]] });
    const out = [];
    let i = 0;
    while (i < rows.length) {
      if (rows[i].k === ' ') { i++; continue; }
      let start = Math.max(0, i - ctx), end = i;
      while (end < rows.length) {
        if (rows[end].k !== ' ') { end++; continue; }
        let j = end;
        while (j < rows.length && rows[j].k === ' ') j++;
        if (j < rows.length && j - end <= ctx * 2) { end = j; continue; }
        end = Math.min(rows.length, end + ctx);
        break;
      }
      const lines = rows.slice(start, end);
      const first = lines.find(l => l.o) || {}, firstN = lines.find(l => l.n) || {};
      out.push({ oStart: first.o || 0, nStart: firstN.n || 0, lines, added: lines.filter(l => l.k === '+').length, removed: lines.filter(l => l.k === '-').length });
      i = end;
    }
    return { hunks: out, added: rows.filter(r => r.k === '+').length, removed: rows.filter(r => r.k === '-').length, aLines: a.length, bLines: b.length };
  }

  /* Word-level marks between a removed and an added line. */
  function words(a, b) {
    const ta = a.match(/\w+|\s+|[^\w\s]/g) || [], tb = b.match(/\w+|\s+|[^\w\s]/g) || [];
    if (ta.length * tb.length > 250000) return [[{ t: a, c: true }], [{ t: b, c: true }]];
    const ops = myers(ta, tb, 800);
    if (!ops) return [[{ t: a, c: true }], [{ t: b, c: true }]];
    const A = [], B = [];
    for (const op of ops) {
      if (op[0] === '=') { A.push({ t: ta[op[1]], c: false }); B.push({ t: tb[op[2]], c: false }); }
      else if (op[0] === '-') A.push({ t: ta[op[1]], c: true });
      else B.push({ t: tb[op[1]], c: true });
    }
    const merge = segs => segs.reduce((acc, s) => { const last = acc[acc.length - 1]; if (last && last.c === s.c) last.t += s.t; else acc.push({ ...s }); return acc; }, []);
    return [merge(A), merge(B)];
  }

  /* Pair consecutive -/+ runs inside a hunk so changed words can be marked. */
  function markWords(lines) {
    const out = lines.map(l => ({ ...l, segs: null }));
    for (let i = 0; i < out.length;) {
      if (out[i].k !== '-') { i++; continue; }
      let j = i; while (j < out.length && out[j].k === '-') j++;
      let k = j; while (k < out.length && out[k].k === '+') k++;
      const dels = out.slice(i, j), adds = out.slice(j, k);
      for (let p = 0; p < Math.min(dels.length, adds.length); p++) {
        if (dels[p].text.length + adds[p].text.length < 4000) {
          const [x, y] = words(dels[p].text, adds[p].text);
          const changedShare = x.filter(s => s.c).reduce((n, s) => n + s.t.length, 0) / Math.max(1, dels[p].text.length);
          if (changedShare < .7) { dels[p].segs = x; adds[p].segs = y; }
        }
      }
      i = k;
    }
    return out;
  }

  const segHTML = (l) => l.segs ? l.segs.map(s => s.c ? `<mark>${esc(s.t)}</mark>` : esc(s.t)).join('') : esc(l.text);

  /* ------------------------------------------------ unchanged lines between hunks
     A diff rendered with opts.source (an async function returning the new file's text, or null) gets a bar before,
     between and after its hunks: "⋯ N unchanged lines". Clicking it shows those lines; "whole file" shows them all. */
  const SOURCES = new Map();
  let nextSource = 0;
  function span(hk) {
    const oCount = hk.lines.filter(l => l.k !== '+').length, nCount = hk.lines.filter(l => l.k !== '-').length;
    return { oStart: hk.oStart, nStart: hk.nStart, oEnd: hk.oStart + oCount, nEnd: hk.nStart + nCount };
  }
  function gapHTML(n1, n2, delta, where) {
    const count = n2 == null ? null : n2 - n1 + 1;
    if (count != null && count <= 0) return '';
    return `<div class="dgap" data-n1="${n1}" data-n2="${n2 ?? ''}" data-delta="${delta}"><span>⋯ ${count == null ? 'the rest of the file' : `${fmt.num(count)} unchanged line${count === 1 ? '' : 's'}`} ${where}</span><button data-gap="one">Show</button><button data-gap="all">Whole file</button></div>`;
  }
  function withGaps(hs, parts, opts) {
    if (!opts.source || !hs.length) return parts.join('');
    const id = ++nextSource;
    SOURCES.set(id, { load: opts.source, text: null });
    const out = [];
    let prev = null;
    hs.forEach((hk, i) => {
      const sp = span(hk);
      if (sp.nStart > 0) out.push(gapHTML(prev ? prev.nEnd : 1, sp.nStart - 1, sp.oStart - sp.nStart, prev ? 'between changes' : 'above'));
      out.push(parts[i]);
      prev = sp;
    });
    const total = opts.total ?? null;
    if (prev && prev.nStart > 0) out.push(gapHTML(prev.nEnd, total, prev.oEnd - prev.nEnd, 'below'));
    return `<div class="dx" data-dx="${id}" data-layout="${opts.layout || 'unified'}">${out.join('')}</div>`;
  }
  const ctxRow = (o, n, text, layout, side) => layout === 'split'
    ? `<div class="dl ctx" data-o="${o}" data-n="${n}"><span class="n">${side === 'a' ? o : n}</span><span class="s"></span><span class="t">${esc(text) || ' '}</span></div>`
    : `<div class="dl ctx" data-o="${o}" data-n="${n}"><span class="n">${o}</span><span class="n">${n}</span><span class="s"></span><span class="t">${esc(text) || ' '}</span></div>`;
  async function openGap(gap, all) {
    const dx = gap.closest('.dx');
    const src = SOURCES.get(+dx.dataset.dx);
    if (!src) return;
    gap.classList.add('busy');
    try {
      if (src.text == null) src.text = await src.load();
    } catch (e) { src.text = null; }
    gap.classList.remove('busy');
    if (src.text == null) { gap.querySelector('span').textContent = 'The file could not be loaded (offline, or no longer on GitHub).'; gap.querySelectorAll('button').forEach(b => b.remove()); return; }
    const lines = splitLines(src.text);
    const layout = dx.dataset.layout;
    const gaps = all ? [...dx.querySelectorAll('.dgap')] : [gap];
    for (const g of gaps) {
      const n1 = +g.dataset.n1, n2 = g.dataset.n2 === '' ? lines.length : +g.dataset.n2, delta = +g.dataset.delta;
      const rows = [];
      for (let n = n1; n <= Math.min(n2, lines.length); n++) rows.push([n + delta, n, lines[n - 1]]);
      g.outerHTML = !rows.length ? '' : layout === 'split'
        ? `<div class="split dctx"><div>${rows.map(([o, n, t]) => ctxRow(o, n, t, 'split', 'a')).join('')}</div><div>${rows.map(([o, n, t]) => ctxRow(o, n, t, 'split', 'b')).join('')}</div></div>`
        : `<div class="dctx">${rows.map(([o, n, t]) => ctxRow(o, n, t, 'unified')).join('')}</div>`;
    }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('.dgap');
    if (!b || !b.closest('.dx')) return;
    e.stopPropagation();
    openGap(b, e.target.closest('[data-gap="all"]') != null);
  });
  /* the text of a file at a commit, straight from GitHub (raw.githubusercontent.com allows browser requests) */
  const rawGitHub = (repo, sha, path) => async () => {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.text();
  };

  /* Unified rendering of hunks. opts: { tag: {label, color}, source, total, layout } */
  function renderUnified(hs, opts = {}) {
    return withGaps(hs, renderUnifiedParts(hs, opts), { ...opts, layout: 'unified' });
  }
  function renderUnifiedParts(hs, opts) {
    return hs.map((hk, hi) => {
      const lines = markWords(hk.lines);
      const tag = opts.tag ? `<span class="vtag" style="--vc:${opts.tag.color}">${esc(opts.tag.label)}</span>` : '';
      return `<div class="hunk" data-hunk="${hi}"><div class="hunk-head">${tag}<span>@@ −${hk.oStart},${hk.lines.filter(l => l.k !== '+').length} +${hk.nStart},${hk.lines.filter(l => l.k !== '-').length} @@</span>
        <span style="margin-left:auto"><span style="color:var(--add)">+${hk.added}</span> <span style="color:var(--del)">−${hk.removed}</span></span></div>${lines.map(l => {
        const cls = l.k === '+' ? 'add' : l.k === '-' ? 'del' : 'ctx';
        return `<div class="dl ${cls}" data-o="${l.o ?? ''}" data-n="${l.n ?? ''}"><span class="n">${l.o ?? ''}</span><span class="n">${l.n ?? ''}</span><span class="s">${l.k.trim()}</span><span class="t">${segHTML(l) || ' '}</span></div>`;
      }).join('')}</div>`;
    });
  }

  /* Side-by-side rendering. */
  function renderSplit(hs, opts = {}) {
    return withGaps(hs, renderSplitParts(hs, opts), { ...opts, layout: 'split' });
  }
  function renderSplitParts(hs, opts) {
    return hs.map((hk, hi) => {
      const lines = markWords(hk.lines);
      const left = [], right = [];
      for (let i = 0; i < lines.length;) {
        const l = lines[i];
        if (l.k === ' ') { left.push(l); right.push(l); i++; continue; }
        let j = i; while (j < lines.length && lines[j].k === '-') j++;
        let k = j; while (k < lines.length && lines[k].k === '+') k++;
        const dels = lines.slice(i, j), adds = lines.slice(j, k);
        for (let p = 0; p < Math.max(dels.length, adds.length); p++) { left.push(dels[p] || null); right.push(adds[p] || null); }
        i = k;
      }
      const col = (arr, side) => arr.map(l => {
        if (!l) return '<div class="dl blank"><span class="n"></span><span class="s"></span><span class="t"> </span></div>';
        const cls = l.k === '+' ? 'add' : l.k === '-' ? 'del' : 'ctx';
        const no = side === 'a' ? l.o : l.n;
        return `<div class="dl ${cls}" data-o="${l.o ?? ''}" data-n="${l.n ?? ''}"><span class="n">${no ?? ''}</span><span class="s">${l.k.trim()}</span><span class="t">${segHTML(l) || ' '}</span></div>`;
      }).join('');
      const tag = opts.tag ? `<span class="vtag" style="--vc:${opts.tag.color}">${esc(opts.tag.label)}</span>` : '';
      return `<div class="hunk" data-hunk="${hi}"><div class="hunk-head">${tag}<span>@@ −${hk.oStart} +${hk.nStart} @@</span><span style="margin-left:auto"><span style="color:var(--add)">+${hk.added}</span> <span style="color:var(--del)">−${hk.removed}</span></span></div>
        <div class="split"><div>${col(left, 'a')}</div><div>${col(right, 'b')}</div></div></div>`;
    });
  }

  /* Parse a unified patch body (lines after the file header) into hunks. */
  function parsePatch(patch) {
    const out = [];
    let cur = null, o = 0, n = 0;
    for (const line of (patch || '').split('\n')) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
      if (m) { o = +m[1]; n = +m[2]; cur = { oStart: o, nStart: n, header: m[3].trim(), lines: [], added: 0, removed: 0 }; out.push(cur); continue; }
      if (!cur) continue;
      if (line.startsWith('+')) { cur.lines.push({ k: '+', o: null, n: n++, text: line.slice(1) }); cur.added++; }
      else if (line.startsWith('-')) { cur.lines.push({ k: '-', o: o++, n: null, text: line.slice(1) }); cur.removed++; }
      else if (line.startsWith('\\')) continue;
      else cur.lines.push({ k: ' ', o: o++, n: n++, text: line.slice(1) });
    }
    return out;
  }

  return { diffLines, hunks, words, markWords, renderUnified, renderSplit, parsePatch, splitLines, rawGitHub };
})();
