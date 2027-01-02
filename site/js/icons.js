/* File-type icons: a page outline with a small colored badge naming the type (VS Code-like file icon colors). */
'use strict';

const FILE_TYPES = [
  [/(^|\/)Dockerfile[^/]*$|\.dockerfile$/i, 'DKR', '#2496ED'],
  [/(^|\/)(docker-compose|compose)\.ya?ml$/i, 'DKR', '#2496ED'],
  [/(^|\/)(test_[^/]*|[^/]*_test\.[^/]*|[^/]*\.(test|spec)\.[^/]*)$/, 'TEST', '#4DB89F'],
  [/\.py$/i, 'PY', '#3572A5'],
  [/\.(sh|bash|zsh)$/i, 'SH', '#4E9A06'],
  [/\.(js|mjs|cjs)$/i, 'JS', '#D4B300'],
  [/\.(jsx|tsx)$/i, 'JSX', '#3AA8C9'],
  [/\.ts$/i, 'TS', '#3178C6'],
  [/\.(json|jsonl)$/i, '{ }', '#C9A227'],
  [/\.toml$/i, 'TOML', '#9C4221'],
  [/\.(ya?ml)$/i, 'YML', '#CB171E'],
  [/\.(ini|cfg|conf|env)$/i, 'CFG', '#6D8086'],
  [/\.(md|markdown)$/i, 'MD', '#519ABA'],
  [/\.(txt|log|rst)$/i, 'TXT', '#8A94A6'],
  [/\.(csv|tsv)$/i, 'CSV', '#1F9D55'],
  [/\.(xlsx|xlsm|xls)$/i, 'XLS', '#1D6F42'],
  [/\.(docx|doc)$/i, 'DOC', '#2B579A'],
  [/\.(pptx|ppt)$/i, 'PPT', '#C43E1C'],
  [/\.pdf$/i, 'PDF', '#D93025'],
  [/\.(png|jpe?g|gif|webp|bmp|ico)$/i, 'IMG', '#A074C4'],
  [/\.svg$/i, 'SVG', '#E8A33D'],
  [/\.(html?|xml)$/i, 'HTML', '#E44D26'],
  [/\.css$/i, 'CSS', '#563D7C'],
  [/\.sql$/i, 'SQL', '#E38C00'],
  [/\.(zip|tgz|gz|tar|whl|7z|bz2|xz)$/i, 'ZIP', '#8B7355'],
  [/\.(go)$/i, 'GO', '#00ADD8'],
  [/\.(rs)$/i, 'RS', '#DEA584'],
  [/\.(c|h|cpp|cc|hpp)$/i, 'C', '#555FA8'],
  [/\.(ipynb)$/i, 'NB', '#F37626'],
  [/\.(eml)$/i, 'EML', '#8E83DC'],
  [/\.(lock)$/i, 'LOCK', '#8A94A6'],
  [/\.(sha256|md5)$/i, 'SUM', '#8A94A6'],
  [/\.(fcstd|step|stp|stl|obj|usd|usda|usdz|glb)$/i, '3D', '#7A6FD0'],
  [/(^|\/)(Makefile|LICENSE|README)$/i, 'TXT', '#8A94A6'],
];

function fileType(path) {
  for (const [re, label, color] of FILE_TYPES) if (re.test(path)) return { label, color };
  return { label: '', color: '#9AA4B5' };
}

function fileIcon(path, extra = '') {
  const { label, color } = fileType(path);
  const w = label.length >= 4 ? 15 : label.length === 3 ? 13 : 11;
  const badge = label
    ? `<rect x="${17 - w}" y="13.2" width="${w + 3.5}" height="8" rx="2" fill="${color}"/><text x="${17 - w + (w + 3.5) / 2}" y="18.9" text-anchor="middle" font-family="var(--sans)" font-size="${label.length >= 4 ? 5.2 : 5.8}" font-weight="800" fill="#fff" letter-spacing="-.1">${label}</text>`
    : `<path d="M8 11.5h7M8 15h7M8 18.5h4" stroke="${color}" stroke-width="1.5" stroke-linecap="round"/>`;
  return `<span class="ficon ${extra}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5.5 2.5h8.2l5 5v13.2a.8.8 0 0 1-.8.8H5.5a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .8-.8z" fill="var(--surface)" stroke="${color}" stroke-opacity=".75" stroke-width="1.4" stroke-linejoin="round"/><path d="M13.5 2.7v4.4a.6.6 0 0 0 .6.6h4.4" fill="none" stroke="${color}" stroke-opacity=".75" stroke-width="1.4" stroke-linejoin="round"/>${badge}</svg></span>`;
}

function folderIcon(open, tone = '#E2B54E') {
  const body = open
    ? `<path d="M2.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.6l2 2H19a1.5 1.5 0 0 1 1.5 1.5V10H6.2a1.5 1.5 0 0 0-1.4 1l-2.3 7z" fill="${tone}" fill-opacity=".35" stroke="${tone}" stroke-width="1.3" stroke-linejoin="round"/><path d="M4.8 11a1.5 1.5 0 0 1 1.4-1h15.1a.9.9 0 0 1 .9 1.2l-2.2 7.6a1.5 1.5 0 0 1-1.4 1.2H3.4a.9.9 0 0 1-.9-1.2z" fill="${tone}" fill-opacity=".55" stroke="${tone}" stroke-width="1.3" stroke-linejoin="round"/>`
    : `<path d="M2.5 6.5A1.5 1.5 0 0 1 4 5h4.6l2 2H20a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5z" fill="${tone}" fill-opacity=".45" stroke="${tone}" stroke-width="1.3" stroke-linejoin="round"/>`;
  return `<span class="ficon" aria-hidden="true"><svg viewBox="0 0 24 24">${body}</svg></span>`;
}

const CARET = '<svg class="caret" viewBox="0 0 12 12" width="12" height="12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/* Model and agent logos (vendor/model-icons.js). Unknown names get a neutral glyph rather than a guessed logo. */
const MODEL_FAMILIES = [
  [/^claude/i, 'claude-color', 'Anthropic Claude'], [/^gpt|^o\d/i, 'openai', 'OpenAI'], [/^glm/i, 'zhipu-color', 'Zhipu GLM'],
  [/^minimax/i, 'minimax-color', 'MiniMax'], [/^qwen/i, 'qwen-color', 'Qwen'], [/^grok/i, 'grok', 'xAI Grok'],
  [/^hy\d|^hunyuan/i, 'hunyuan-color', 'Tencent Hunyuan'], [/^step/i, 'stepfun-color', 'StepFun'], [/^deepseek/i, 'deepseek-color', 'DeepSeek'],
  [/^doubao/i, 'doubao-color', 'ByteDance Doubao'], [/^kimi/i, 'kimi-color', 'Moonshot Kimi'], [/^muse/i, 'muse-color', 'Muse'],
];
const AGENT_ICONS = { 'claude-code': ['claudecode-color', 'Claude Code'], codex: ['codex-color', 'Codex CLI'] };
const GLYPH = {
  oracle: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="var(--mint-soft)" stroke="var(--mint)" stroke-width="1.6"/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="var(--mint-ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  nop: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="var(--faint)" stroke-width="1.6" stroke-dasharray="3 3"/></svg>',
  terminal: '<svg viewBox="0 0 24 24"><rect x="2.5" y="4" width="19" height="16" rx="3.5" fill="var(--tint)" stroke="var(--muted)" stroke-width="1.5"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15h4.5" fill="none" stroke="var(--ink-2)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  unknown: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="var(--tint)" stroke="var(--line-2)" stroke-width="1.4"/><circle cx="12" cy="12" r="3" fill="var(--muted)"/></svg>',
};
function modelIcon(model, agent, size = 16) {
  const svgs = window.MODEL_ICON_SVG || {};
  let svg = GLYPH.unknown, title = model || agent || '';
  if (agent === 'oracle') { svg = GLYPH.oracle; title = 'Oracle: the reference review'; }
  else if (agent === 'nop') { svg = GLYPH.nop; title = 'No-op: no review'; }
  else {
    const fam = MODEL_FAMILIES.find(([re]) => re.test(model || ''));
    if (fam && svgs[fam[1]]) { svg = svgs[fam[1]]; title = `${fam[2]} · ${model}`; }
  }
  return `<span class="mlogo" style="width:${size}px;height:${size}px" data-tip="${esc(title)}">${svg}</span>`;
}
function agentIcon(agent, size = 14) {
  const svgs = window.MODEL_ICON_SVG || {};
  const a = AGENT_ICONS[agent];
  const svg = a && svgs[a[0]] ? svgs[a[0]] : agent === 'oracle' || agent === 'nop' ? '' : GLYPH.terminal;
  if (!svg) return '';
  return `<span class="mlogo agent" style="width:${size}px;height:${size}px" data-tip="${esc(a ? a[1] : agent)}">${svg}</span>`;
}
/* "logo model · agent-logo agent effort" for tables and pickers */
function runLabel(t, opts = {}) {
  return `<span class="runlabel">${modelIcon(t.model, t.agent, opts.size || 16)}<b>${esc(t.agent === 'oracle' ? 'oracle' : t.agent === 'nop' ? 'nop' : (t.model || t.agent))}</b>${t.agent !== 'oracle' && t.agent !== 'nop' ? `<span class="muted">${agentIcon(t.agent)}${esc(t.agent)}${t.effort ? ' · ' + esc(t.effort) : ''}</span>` : `<span class="muted">${t.agent === 'oracle' ? 'reference review' : 'no review'}</span>`}${opts.attempt && t.attempt ? `<span class="muted">#${t.attempt}</span>` : ''}</span>`;
}
