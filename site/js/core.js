/* Shared utilities: DOM helpers, data loading, formatting, Markdown and code highlighting, routing, tooltips. */
'use strict';

const ARB = window.ARB = { cache: new Map(), state: {} };
const REPO = '../';               // the site lives at site/, served from the traj-visualizer folder

/* Read-only copy (export_static.py, served without build.py): answer /api/ GETs from the exported JSON files under
   api/ and refuse POSTs, so the page works on any static host; analyses are run locally. */
const STATIC = !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) || new URLSearchParams(location.search).has('static');
if (STATIC) {
  const realFetch = window.fetch.bind(window);
  const answer = (status, body) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  window.fetch = (url, opt) => {
    const m = String(url).match(/api\/([a-z-]+)(?:\?(.*))?$/);
    if (!m) return realFetch(url, opt);
    if (opt && (opt.method || 'GET').toUpperCase() !== 'GET')
      return answer(403, { error: 'This is a read-only copy. Analyses are run locally (analyze.py) and published from there.' });
    const q = new URLSearchParams(m[2] || ''), base = REPO + 'api/';
    const file = { 'run-analyses': () => `run-analyses/${q.get('task')}.json`, 'task-synthesis': () => `task-synthesis/${q.get('task')}.json`,
      'run-analysis': () => `run-analysis/${(q.get('trial') || '').replace(/\//g, '__')}.json`,
      'run-view': () => `run-view/${(q.get('trial') || '').replace(/\//g, '__')}${q.get('view') ? '__' + q.get('view') : ''}.json`, profiles: () => 'profiles.json', patterns: () => 'patterns.json', comments: () => 'comments.json' }[m[1]];
    return file ? realFetch(base + file().split('/').map(encodeURIComponent).join('/')) : answer(404, { error: 'not in the read-only copy' });
  };
}

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const debounce = (fn, ms = 120) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };

/* ---------------------------------------------------------------- data */
async function fetchText(path) {
  const key = 'T:' + path;
  if (ARB.cache.has(key)) return ARB.cache.get(key);
  const p = fetch(REPO + path.split('/').map(encodeURIComponent).join('/')).then(r => {
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}: ${path}`);
    return r.text();
  });
  ARB.cache.set(key, p);
  p.catch(() => ARB.cache.delete(key));
  return p;
}
async function fetchJSON(path) {
  const key = 'J:' + path;
  if (ARB.cache.has(key)) return ARB.cache.get(key);
  const p = fetchText(path).then(t => JSON.parse(t));
  ARB.cache.set(key, p);
  p.catch(() => ARB.cache.delete(key));
  return p;
}
const rawURL = path => REPO + path.split('/').map(encodeURIComponent).join('/');
const dataPath = p => `site/data/${p}`;
const loadCatalog = () => fetchJSON(dataPath('catalog.json'));
const loadTask = id => fetchJSON(dataPath(`tasks/${id}.json`));
const loadOffice = id => fetchJSON(dataPath(`office/${id}.json`));

/* ---------------------------------------------------------------- formatting */
const fmt = {
  num(v, d = 0) { return v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }); },
  f3(v) { return v == null ? '–' : Number(v).toFixed(3); },
  pct(v) { return v == null ? '–' : `${Math.round(v * 100)}%`; },
  bytes(n) {
    if (n == null) return '–';
    if (n < 1024) return `${n} B`;
    const u = ['KB', 'MB', 'GB']; let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${u[i]}`;
  },
  tokens(n) { if (n == null) return '–'; if (n < 1000) return String(n); if (n < 1e6) return `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)}k`; return `${(n / 1e6).toFixed(2)}M`; },
  dur(s) {
    if (s == null) return '–';
    if (s < 60) return `${Math.round(s)}s`;
    const m = Math.floor(s / 60), r = Math.round(s % 60);
    if (m < 60) return `${m}m ${String(r).padStart(2, '0')}s`;
    return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
  },
  date(iso) { if (!iso) return '–'; const d = new Date(iso); return d.toLocaleDateString('en-CA') + ' ' + d.toTimeString().slice(0, 5); },
  day(iso) { return iso ? new Date(iso).toLocaleDateString('en-CA') : '–'; },
  usd(v) { return v == null ? '–' : `$${v < 1 ? v.toFixed(3) : v.toFixed(2)}`; },
  short(sha, n = 7) { return sha ? String(sha).replace(/^sha256:/, '').slice(0, n) : ''; },
  plural(n, w, p) { return `${fmt.num(n)} ${n === 1 ? w : (p || w + 's')}`; },
};

/* ---------------------------------------------------------------- languages, markdown, highlighting */
const LANG_BY_EXT = {
  py: 'python', sh: 'bash', bash: 'bash', zsh: 'bash', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', json: 'json', jsonl: 'json', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', yaml: 'yaml', yml: 'yaml',
  md: 'markdown', markdown: 'markdown', html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', css: 'css', sql: 'sql', go: 'go', rs: 'rust',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', java: 'java', rb: 'ruby', r: 'r', R: 'r', jl: 'julia', lua: 'lua', php: 'php', tex: 'latex',
  csv: 'plaintext', tsv: 'plaintext', txt: 'plaintext', log: 'plaintext', diff: 'diff', patch: 'diff', lock: 'plaintext', eml: 'plaintext',
};
function langOf(path) {
  const base = path.split('/').pop();
  if (/^Dockerfile/i.test(base) || /\.dockerfile$/i.test(base)) return 'dockerfile';
  if (/^Makefile$/i.test(base)) return 'makefile';
  const m = /\.([^.]+)$/.exec(base);
  return m ? (LANG_BY_EXT[m[1]] || LANG_BY_EXT[m[1].toLowerCase()] || 'plaintext') : 'plaintext';
}
function extOf(path) { const m = /\.([^./]+)$/.exec(path); return m ? m[1].toLowerCase() : ''; }

/* Highlight a whole text, then split into lines keeping open spans balanced across line breaks. */
function highlightLines(text, lang) {
  let html;
  try {
    if (!window.hljs || lang === 'plaintext' || text.length > 1_500_000) html = esc(text);
    else if (hljs.getLanguage(lang)) html = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
    else html = esc(text);
  } catch (e) { html = esc(text); }
  const out = [], open = [];
  let line = '';
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+|<)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) { open.push(m[1]); line += m[1]; }
    else if (m[2]) { open.pop(); line += m[2]; }
    else if (m[3]) { line += '</span>'.repeat(open.length); out.push(line); line = open.join(''); }
    else line += m[4];
  }
  out.push(line + '</span>'.repeat(open.length));
  return out;
}

if (window.marked) {
  marked.setOptions({ gfm: true, breaks: false });
}
/* Markdown to sanitized HTML: raw HTML in the source is escaped, links open in a new tab. */
function md(text, opts = {}) {
  if (text == null || text === '') return '';
  const src = String(text);
  if (!window.marked) return `<p>${esc(src)}</p>`;
  const renderer = new marked.Renderer();
  renderer.html = token => esc(typeof token === 'string' ? token : token.text || token.raw || '');
  renderer.link = function (href, title, txt) {
    if (typeof href === 'object' && href) { title = href.title; txt = this.parser ? this.parser.parseInline(href.tokens) : href.text; href = href.href; }
    const safe = /^(https?:|mailto:|#)/i.test(href || '') ? href : null;
    return safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener">${txt}</a>` : txt;
  };
  renderer.code = function (code, lang) {
    if (typeof code === 'object' && code) { lang = code.lang; code = code.text; }
    const language = (lang || '').split(/\s/)[0];
    let inner = esc(code);
    try { if (window.hljs && language && hljs.getLanguage(language)) inner = hljs.highlight(code, { language, ignoreIllegals: true }).value; } catch (e) { /* plain */ }
    return `<pre><code class="hljs">${inner}</code></pre>`;
  };
  try {
    return opts.inline ? marked.parseInline(src, { renderer }) : marked.parse(src, { renderer });
  } catch (e) {
    return `<p>${esc(src)}</p>`;
  }
}
/* Strings that look like Markdown (headings, lists, code fences, emphasis) get rendered; others stay plain. */
const looksMarkdown = s => typeof s === 'string' && (/(^|\n)\s*(#{1,6}\s|[-*+]\s|\d+\.\s|```|>\s)/.test(s) || /\*\*[^*]+\*\*|`[^`]+`/.test(s));

/* ---------------------------------------------------------------- severity / label helpers */
const SEV_ORDER = { critical: 0, major: 1, minor: 2 };
const sevChip = s => s ? `<span class="chip sev-${esc(s)}">${esc(s)}</span>` : '';
const labelChip = (l, trap) => {
  if (!l) return '<span class="chip lbl-miss">not labeled</span>';
  if (trap) return l === 'hit' || l === 'partial' ? '<span class="chip lbl-trap">trap hit</span>' : '<span class="chip lbl-miss">avoided</span>';
  return `<span class="chip lbl-${esc(l)}">${esc(l)}</span>`;
};
const dimChip = d => d ? `<span class="chip ghost">${esc(String(d).replace('_', '-'))}</span>` : '';
const VERSION_COLORS = ['#5B9BD5', '#4DB89F', '#EE9B6A', '#8E83DC', '#E07583', '#E2A93F', '#3FA7B8', '#B07CC6', '#7FA650', '#D38A5A'];
const versionColor = v => VERSION_COLORS[(Number(v) - 1 + VERSION_COLORS.length * 10) % VERSION_COLORS.length];

/* Metrics with a better direction get a soft wash from red (worse) through amber to green (better). Only the hue
   moves; lightness and opacity stay fixed, so even 0.0 and 1.0 stay light. dir = 1: higher is better, -1: lower. */
function toneT(v, lo = 0, hi = 1, dir = 1) {
  if (v == null || Number.isNaN(+v)) return null;
  const t = hi > lo ? clamp((v - lo) / (hi - lo), 0, 1) : 1;
  return dir < 0 ? 1 - t : t;
}
/* hue bands: below 0.4 red, 0.4-0.7 orange to yellow, above 0.7 yellow-green to green */
const toneHue = t => Math.round(t < .4 ? 2 + t / .4 * 14 : t < .7 ? 26 + (t - .4) / .3 * 22 : 78 + (t - .7) / .3 * 62);
const toneStyle = (v, lo, hi, dir) => { const t = toneT(v, lo, hi, dir); return t == null ? '' : `--h:${toneHue(t)}`; };
/* The reference runs: the oracle should score perfectly and the no-op worst. A value off that mark gets a
   dotted box (refOff returns the expected value, or null when the value is as expected or not checked). */
const REF_EXPECT = { oracle: { reward: 1, recall: 1, precision: 1, trap_hits: 0, verdict_ok: 1, failures: 0 }, nop: { reward: 0, recall: 0, precision: 0, verdict_ok: 0 } };
const refOff = (agent, key, v) => { const e = REF_EXPECT[agent]?.[key]; return e != null && v != null && !Number.isNaN(+v) && Math.abs(v - e) > 5e-4 ? e : null; };
const refRow = agent => agent === 'oracle' ? 'ref-oracle' : agent === 'nop' ? 'ref-nop' : '';
const refTip = (agent, key, e) => `The ${agent === 'oracle' ? 'oracle (the reference review) should score' : 'no-op (no review) should score'} ${key === 'trap_hits' || key === 'failures' ? e : fmt.f3(e)} here.`;
function mv(v, text, opts = {}) {
  const t = toneT(v, opts.lo ?? 0, opts.hi ?? 1, opts.dir ?? 1);
  if (t == null) return '<span class="faint">–</span>';
  const off = opts.ref ? refOff(opts.ref, opts.key, v) : null;
  const tip = [off != null ? refTip(opts.ref, opts.key, off) : '', opts.tip || ''].filter(Boolean).join('\n');
  return `<span class="mv${off != null ? ' off' : ''}" style="--h:${toneHue(t)}"${tip ? ` data-tip="${esc(tip)}"` : ''}>${text ?? fmt.f3(v)}</span>`;
}
/* What each metric means and which way is better. Shown as header and tile tooltips, an arrow after the
   label, and the floating "Metrics" glossary. Definitions follow template/tests/judge.py. */
const METRIC_INFO = {
  reward: ['Reward', 'up', 'The verifier\'s score for the run (verifier/reward.txt or result.json). Terminal-Bench tasks are pass/fail: 1 when every test passes, 0 otherwise.', 'tests/test.sh passes all 12 checks: reward 1.'],
  passed: ['Pass rate', 'up', 'Share of runs with reward > 0.', '3 of 4 runs pass: 0.75.'],
  agent_minutes: ['Agent time', 'cost', 'Wall-clock time the agent ran.', '12.5 means twelve and a half minutes.'],
  output_tokens: ['Output tokens', 'cost', 'Tokens the model wrote, reasoning included.', '45k ≈ 45,000 tokens.'],
  input_tokens: ['Input tokens', 'cost', 'Tokens the model read, repeated (cached) context included.', '1.06M ≈ 1,060,000 tokens.'],
  steps: ['Steps', 'none', 'Steps in the ATIF trajectory (user, agent and system turns).', '23 steps: 23 rounds of thinking and acting.'],
  tool_calls: ['Tool calls', 'none', 'Commands and file reads/writes the agent made.', '31 calls: e.g. 20 shell commands and 11 file reads.'],
  failures: ['Refusals / timeouts / errors', 'down', 'Runs that ended with an exception, each counted once: the model refused, the agent ran out of time, or something else failed.', '60 runs with 3 refusals, 1 timeout and 2 errors show 3 / 1 / 2.'],
};
const TERMS = [
  ['Benchmark', 'A Harbor Hub leaderboard: Terminal-Bench-Science 0.1 (tbsci) or Terminal-Bench 4.0 (tb4). Data comes from the public Hub via fetch_hub.py.'],
  ['Task', 'One Hub task package: task.toml, instruction.md, environment/ (the container build context), tests/ (the verifier, hidden from the agent) and solution/ (the oracle).'],
  ['Task version', 'Each trial records the content hash of the task it ran; the page shows the version most downloaded trials ran and marks trials that ran another one.'],
  ['Configuration', 'One leaderboard row: an agent harness (Claude Code, Codex, terminus-2, …) with a model and reasoning effort.'],
  ['Trial / run', 'One attempt of a configuration on a task: trajectory (ATIF), verifier output and result.json.'],
  ['Hub accuracy', 'The leaderboard\'s own number for the configuration over all its trials; the other numbers here cover only the downloaded trials.'],
];
const DIR_TEXT = { up: 'higher is better', down: 'lower is better', cost: 'lower is cheaper; a cost, not part of the score', none: 'no better direction' };
const metricTip = key => { const m = METRIC_INFO[key]; return m ? `${m[0]} — ${DIR_TEXT[m[1]]}.\n${m[2]}\nExample: ${m[3]}` : ''; };
const dirMark = key => { const d = METRIC_INFO[key]?.[1]; return d === 'up' ? '<span class="dir up">↑</span>' : d === 'down' || d === 'cost' ? `<span class="dir ${d}">↓</span>` : ''; };
/* a metric label: text, direction arrow, and the explanation on hover */
const metricLabel = (key, label) => `<span class="mlabel" data-tip="${esc(metricTip(key))}">${esc(label ?? METRIC_INFO[key]?.[0] ?? key)}${dirMark(key)}</span>`;
function metricGlossary(keys = Object.keys(METRIC_INFO)) {
  return `<div class="gloss"><h4>Metrics</h4>${keys.map(k => { const [name, dir, text, ex] = METRIC_INFO[k]; return `<div class="gloss-item"><div><b>${esc(name)}</b>${dirMark(k)} <span class="muted">${esc(DIR_TEXT[dir])}</span></div><div class="gloss-text">${esc(text)}</div><div class="gloss-ex"><span>e.g.</span> ${esc(ex)}</div></div>`; }).join('')}
    <div class="gloss-foot muted">Colors: below 0.4 red, 0.4–0.7 orange to yellow, above 0.7 green. Costs and counts are not colored.</div>
    <h4 style="margin-top:10px">Terms</h4>${TERMS.map(([t, d]) => `<div class="gloss-item"><div><b>${esc(t)}</b></div><div class="gloss-text">${esc(d)}</div></div>`).join('')}</div>`;
}
/* an "ⓘ Metrics" button for a panel's toolbar */
const glossaryButton = keys => `<button class="btn gloss-btn" data-gloss="${esc((keys || []).join(','))}" data-tip="What each metric and term means, with examples"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>Metrics & terms</button>`;
document.addEventListener('click', e => {
  const b = e.target.closest('[data-gloss]');
  if (!b) return;
  e.stopPropagation();
  openMenu(b, metricGlossary(b.dataset.gloss ? b.dataset.gloss.split(',') : undefined), () => {});
});
const extent = vals => { const v = vals.filter(x => x != null && !Number.isNaN(+x)); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 1]; };

/* ---------------------------------------------------------------- tooltips & menus */
(function tooltips() {
  const tip = () => $('#tip');
  document.addEventListener('mousemove', e => {
    const src = e.target.closest?.('[data-tip]');
    const t = tip();
    if (!src || !src.dataset.tip) { t.hidden = true; return; }
    if (t.textContent !== src.dataset.tip) t.textContent = src.dataset.tip;
    t.hidden = false;
    t.style.left = `${Math.min(e.clientX + 12, innerWidth - t.offsetWidth - 8)}px`;
    t.style.top = `${Math.min(e.clientY + 14, innerHeight - t.offsetHeight - 8)}px`;
  });
  document.addEventListener('scroll', () => { tip().hidden = true; }, true);
})();

function openMenu(anchor, html, onClick) {
  const m = $('#menu');
  m.innerHTML = html;
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  m.style.top = `${r.bottom + 6}px`;
  m.style.left = `${Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8))}px`;
  const close = ev => {
    if (ev && m.contains(ev.target)) {
      const b = ev.target.closest('button[data-act]');
      if (b) { onClick(b.dataset.act, b); m.hidden = true; document.removeEventListener('mousedown', close, true); }
      return;
    }
    m.hidden = true;
    document.removeEventListener('mousedown', close, true);
  };
  setTimeout(() => document.addEventListener('mousedown', close, true));
  m.onclick = ev => close(ev);
}

/* onClose runs once, however the dialog closes; returns a function that closes it */
function openModal(html, onClose) {
  const m = $('#modal');
  m.innerHTML = `<div class="modal-card"><button class="btn modal-close" data-close>Close</button>${html}</div>`;
  m.hidden = false;
  let open = true;
  const close = () => { if (!open) return; open = false; m.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', key); onClose?.(); };
  const key = e => { if (e.key === 'Escape') close(); };
  let pressed = null;                        // a text selection that ends outside the card must not close it
  m.onmousedown = e => { pressed = e.target; };
  m.onclick = e => { if ((e.target === m && pressed === m) || e.target.closest('[data-close]')) close(); };
  document.addEventListener('keydown', key);
  return close;
}

/* ---------------------------------------------------------------- theme */
function applyTheme(t) {
  // switch without transitions, so nothing is left half-way between the two palettes
  const html = document.documentElement;
  html.classList.add('theme-switching');
  void html.offsetWidth;
  setTimeout(() => html.classList.remove('theme-switching'), 50);
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  try { t ? localStorage.setItem('arb.theme', t) : localStorage.removeItem('arb.theme'); } catch (e) { /* storage blocked */ }
  window.dispatchEvent(new Event('themechange'));
}
function currentTheme() {
  return document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}
try { const saved = localStorage.getItem('arb.theme'); if (saved) document.documentElement.dataset.theme = saved; } catch (e) { /* storage blocked */ }

/* ---------------------------------------------------------------- routing: #/task/<id>/<tab>?trial=...&b=... */
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query] = raw.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  return { parts, params };
}
function setHash(parts, params = {}, replace = false) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString();
  const hash = '#/' + parts.map(encodeURIComponent).join('/') + (q ? `?${q}` : '');
  if (replace) history.replaceState(null, '', hash); else location.hash = hash;
}
function updateParams(patch, replace = true) {
  const { parts, params } = parseHash();
  const next = { ...params, ...patch };
  Object.keys(next).forEach(k => { if (next[k] == null || next[k] === '') delete next[k]; });
  setHash(parts, next, replace);
}

/* Storage that never throws (private windows, blocked storage). */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
};

/* Parse a review/rubric location like "/app/task/tests/test.sh:4,18-29" or "tests/x.whl :: pkg/mod.py:10-20". */
function parseLocation(loc) {
  const s = String(loc).trim();
  let archive = null, rest = s;
  const arch = s.split(/\s+::\s+/);
  if (arch.length === 2) { archive = arch[0]; rest = arch[1]; }
  const m = /^(.*?)(?::((?:\d+(?:\s*-\s*\d+)?)(?:\s*,\s*\d+(?:\s*-\s*\d+)?)*))?\s*(?:\(.*\))?$/.exec(rest);
  let path = (m ? m[1] : rest).trim();
  const ranges = [];
  if (m && m[2]) {
    for (const part of m[2].split(',')) {
      const [a, b] = part.split('-').map(x => parseInt(x, 10));
      if (!Number.isNaN(a)) ranges.push([a, b == null || Number.isNaN(b) ? a : b]);
    }
  }
  return { raw: s, archive, path, ranges };
}
/* Map an agent-side path (/app/task/...) or a task-relative one (tests/...) to a repository path. */
function resolveTaskPath(task, p) {
  // Same rules as TaskFiles.resolve in build.py: only files of the reviewed task (environment/task/...) qualify.
  if (!p) return null;
  const pre = 'environment/task/';
  const rels = task.files.filter(f => f.path.startsWith(pre)).map(f => f.path.slice(pre.length));
  let rel = p;
  if (rel.startsWith('/app/task/') || rel === '/app/task') rel = rel.slice('/app/task/'.length);
  else if (/^\/(tests|solution)\//.test(rel)) rel = rel.slice(1);
  else if (rel.startsWith('/app/')) { const hits = rels.filter(r => r.startsWith('environment/') && r.endsWith('/' + rel.slice(5))); return hits.length === 1 ? pre + hits[0] : null; }
  else if (rel.startsWith('/')) return null;
  rel = rel.replace(/^\.\//, '');
  if (!rel) return null;
  if (rels.includes(rel)) return pre + rel;
  if (rel === 'Dockerfile') return rels.includes('environment/Dockerfile') ? pre + 'environment/Dockerfile' : null;
  const hits = rels.filter(r => r.endsWith('/' + rel));
  return hits.length === 1 ? pre + hits[0] : null;
}
/* A run's status: refused, a real failure, graded afterwards (its exception is from the original run), or ok. */
function statusChip(t) {
  if (t.refused) return `<span class="chip rose" data-tip="${esc(t.exception?.message || 'The model refused')}">refused</span>`;
  if (t.exception && t.regraded) return `<span class="chip sky" data-tip="${esc(`${t.regraded}\nOriginal exception: ${t.exception.type}\n${t.exception.message.slice(0, 600)}`)}">graded later</span>`;
  if (t.exception) return `<span class="chip amber" data-tip="${esc(t.exception.message.slice(0, 1500))}">${esc(t.exception.type)}</span>`;
  return '<span class="chip mint">ok</span>';
}
/* Replay speed: a smooth slider on a log scale from 0.25 to 16 steps per second, shared by every view of a player. */
const SPEED_MIN = .25, SPEED_MAX = 16;
const speedOf = v => SPEED_MIN * Math.pow(SPEED_MAX / SPEED_MIN, v);
const sliderOf = s => Math.log(clamp(s, SPEED_MIN, SPEED_MAX) / SPEED_MIN) / Math.log(SPEED_MAX / SPEED_MIN);
const speedText = s => `${s < 1 ? s.toFixed(2) : s < 10 ? s.toFixed(1) : Math.round(s)} steps/s`;
const speedControl = () => `<label class="speedctl" data-tip="Replay speed: drag (0.25 to 16 steps per second)"><svg viewBox="0 0 24 24"><path d="M4 18l6-6-6-6M13 18l6-6-6-6"/></svg><input type="range" min="0" max="1" step="0.001"><output></output></label>`;
function bindSpeed(el, player) {
  if (!el) return;
  const input = el.querySelector('input'), out = el.querySelector('output');
  const show = () => { input.value = sliderOf(player.speed); out.textContent = speedText(player.speed); input.style.setProperty('--p', `${input.value * 100}%`); };
  input.addEventListener('input', () => { player.setSpeed(speedOf(+input.value)); });
  const off = player.on((h, p, src) => { if (src === 'speed') { if (!el.isConnected) { off?.(); return; } show(); } });
  show();
}
const linesToRanges = s => String(s || '').split(',').filter(Boolean).map(p => { const [a, c] = p.split('-').map(Number); return [a, c || a]; });
/* A rubric file reference as a chip: resolved ones open the file (or archive member) at the cited lines;
   the others stay visible, greyed, with the reason on hover. */
function refChip(f, attr) {
  const label = `${esc(f.path)}${f.lines ? ':' + esc(f.lines) : ''}`;
  if (!f.resolved) return `<span class="chip ghost mono refchip-off" data-tip="${esc(`Not linked: ${f.why || 'not a file of the reviewed task'}`)}">${label}</span>`;
  const shown = f.resolved.replace(/^environment\/task\//, '');
  return `<button class="chip sky mono" ${attr}="${esc(f.resolved)}" data-lines="${esc(f.lines || '')}" data-tip="${esc(`Open ${shown}${f.lines ? ', lines ' + f.lines : ''}${f.why ? '\n(' + f.why + ')' : ''}`)}">${label}</button>`;
}
