/* Trajectories section (adapted from autoreview/visualization): an ATIF trajectory becomes (1) a flow chart of the files the agent read and wrote, step by
   step (FlowChart, adapted from the template), and (2) a terminal replay in a macOS-style window. Both follow one
   replay clock, so they play together. A second run can be loaded for side-by-side or stacked comparison.

   Reads and writes are inferred from the tool calls: Read/Edit/Write tools, file paths in shell commands (with the
   working directory followed through `cd`), heredoc and redirect writes, and codex apply_patch. The UI says so. */
'use strict';

/* Highlight a shell command the way zsh-syntax-highlighting does: command words, keywords, options, strings,
   variables, operators and paths get their own color; heredoc bodies stay plain. Returns HTML. */
const SH_KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'in', 'function', 'select', 'time', '!', '{', '}', '[[', ']]']);
function shHighlight(cmd) {
  const out = [];
  const span = (cls, t) => out.push(cls ? `<span class="${cls}">${esc(t)}</span>` : esc(t));
  let i = 0, expect = true, pendingDoc = null;
  const n = cmd.length;
  while (i < n) {
    const c = cmd[i];
    if (c === '\n') {
      out.push('\n'); i++; expect = true;
      if (pendingDoc) {  // heredoc body up to its delimiter line
        const re = new RegExp(`^[\\t ]*${pendingDoc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\t ]*$`, 'm');
        const rest = cmd.slice(i), m = re.exec(rest);
        const end = m ? m.index : rest.length;
        span('z-hd', rest.slice(0, end));
        if (m) span('z-op', m[0]);
        i += end + (m ? m[0].length : 0);
        pendingDoc = null;
      }
      continue;
    }
    if (c === ' ' || c === '\t') { let j = i; while (j < n && (cmd[j] === ' ' || cmd[j] === '\t')) j++; out.push(cmd.slice(i, j)); i = j; continue; }
    if (c === '\\' && cmd[i + 1] === '\n') { span('z-op', '\\'); i++; continue; }
    if (c === '#' && (i === 0 || /\s/.test(cmd[i - 1]))) { let j = cmd.indexOf('\n', i); if (j < 0) j = n; span('z-cmt', cmd.slice(i, j)); i = j; continue; }
    const hd = /^<<-?\s*(['"]?)([A-Za-z_][\w]*)\1/.exec(cmd.slice(i));
    if (hd) { span('z-op', hd[0]); pendingDoc = hd[2]; i += hd[0].length; continue; }
    const op = /^(\|\||&&|;;|\d?>>|\d?>&\d|&>|\d?>|<|\||;|&|\(|\))/.exec(cmd.slice(i));
    if (op) { span('z-op', op[0]); i += op[0].length; if (/^(\|\||&&|;;|\||;|&|\()$/.test(op[0])) expect = true; continue; }
    // a word: quoted parts, variables and plain characters until whitespace or an operator
    let j = i, parts = [], plain = '';
    const flush = () => { if (plain) { parts.push([null, plain]); plain = ''; } };
    while (j < n && !/[\s|&;<>()]/.test(cmd[j])) {
      const ch = cmd[j];
      if (ch === "'" || ch === '"') {
        flush();
        let k = j + 1;
        while (k < n && cmd[k] !== ch) { if (ch === '"' && cmd[k] === '\\') k++; k++; }
        parts.push(['z-str', cmd.slice(j, k + 1)]); j = k + 1; continue;
      }
      if (ch === '$') {
        flush();
        let k = j + 1;
        if (cmd[k] === '(' || cmd[k] === '{') { const close = cmd[k] === '(' ? ')' : '}'; let depth = 0; for (; k < n; k++) { if (cmd[k] === cmd[j + 1]) depth++; else if (cmd[k] === close && --depth === 0) break; } k++; }
        else while (k < n && /[\w?@#*!-]/.test(cmd[k])) { k++; if (/[?@#*!-]/.test(cmd[k - 1])) break; }
        parts.push(['z-var', cmd.slice(j, k)]); j = k; continue;
      }
      if (ch === '\\') { plain += cmd.slice(j, j + 2); j += 2; continue; }
      plain += ch; j++;
    }
    flush();
    const word = cmd.slice(i, j);
    let cls = null;
    if (expect) {
      if (/^[A-Za-z_]\w*=/.test(word)) cls = 'z-var';
      else if (SH_KEYWORDS.has(word)) cls = 'z-kw';
      else { cls = 'z-cmd'; expect = false; }
      if (['sudo', 'env', 'time', 'timeout', 'nohup', 'exec', 'xargs', 'then', 'do', 'else', '!', '{'].includes(word) || cls === 'z-var' || cls === 'z-kw') expect = true;
    } else if (/^-/.test(word)) cls = 'z-opt';
    else if (/^(\.{0,2}\/|~\/)/.test(word) || /^[\w.-]+\/[\w./-]*$/.test(word)) cls = 'z-path';
    if (parts.length === 1 && parts[0][0] === null) span(cls, word);
    else for (const [pc, t] of parts) span(pc || cls, t);
    i = j;
  }
  return out.join('');
}

const Traj = (() => {
  /* ---------------------------------------------------------------- parsing helpers */
  const textOf = v => {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(textOf).join('\n');
    if (typeof v === 'object') return v.text ?? v.content ?? JSON.stringify(v);
    return String(v);
  };

  /* codex observations are Python reprs of [{'type': 'input_text', 'text': '...'}]; pull the texts out. */
  function codexOutput(content) {
    const s = textOf(content);
    if (!s.startsWith("[{'type'") && !s.startsWith('[{"type"')) return s;
    const parts = [];
    const re = /'text':\s*'((?:[^'\\]|\\.)*)'|'text':\s*"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(s))) {
      const raw = m[1] ?? m[2];
      const txt = raw.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)/g, (_, c) => c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '' : c[0] === 'x' ? String.fromCharCode(parseInt(c.slice(1), 16)) : c[0] === 'u' ? String.fromCharCode(parseInt(c.slice(1), 16)) : c);
      try {
        const j = JSON.parse(txt);
        if (j && typeof j === 'object' && 'output' in j) { parts.push(j.output + (j.exit_code ? `\n[exit code ${j.exit_code}]` : '')); continue; }
        if (j && typeof j === 'object' && !Object.keys(j).length) continue;
      } catch (e) { /* plain text */ }
      parts.push(txt);
    }
    return parts.join('').replace(/^Script completed\nWall time [\d.]+ seconds\nOutput:\n/, '');
  }

  function jsString(lit) {
    const q = lit[0], body = lit.slice(1, -1);
    if (q === '`') return body.replace(/\\`/g, '`').replace(/\\\\/g, '\\');
    try { return JSON.parse('"' + body.replace(/\\'/g, "'").replace(/\n/g, '\\n') + '"'); } catch (e) { return body; }
  }
  const STR = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60(?:[^\x60\\]|\\.)*\x60)`;

  /* The shell commands and patches inside one codex `exec` call. */
  function codexCalls(input) {
    const out = [];
    const re = new RegExp(String.raw`tools\.(\w+)\(\s*(?:\{[^]*?\bcmd\s*:\s*${STR}|${STR})`, 'g');
    let m;
    while ((m = re.exec(input))) {
      const fn = m[1], lit = m[2] || m[3];
      if (!lit) continue;
      if (fn === 'exec_command') out.push({ tool: 'exec_command', command: jsString(lit) });
      else if (fn === 'apply_patch') out.push({ tool: 'apply_patch', patch: jsString(lit) });
      else if (fn === 'write_stdin') out.push({ tool: 'write_stdin', command: jsString(lit) });
    }
    // newer codex: the argument is a variable assigned earlier in the cell (const patch = "*** Begin Patch…"; tools.apply_patch(patch))
    const vre = /tools\.(exec_command|apply_patch|write_stdin)\(\s*(?:\{[^]*?\bcmd\s*:\s*)?([A-Za-z_$][\w$]*)\s*[,)}]/g;
    while ((m = vre.exec(input))) {
      const fn = m[1], name = m[2];
      const def = new RegExp(String.raw`(?:const|let|var)\s+${name.replace(/\$/g, '\\$')}\s*=\s*${STR}`).exec(input);
      const lit = def && (def[1] || def[2]);
      if (!lit) continue;
      out.push(fn === 'apply_patch' ? { tool: 'apply_patch', patch: jsString(lit) } : { tool: fn, command: jsString(lit) });
    }
    if (!out.length && /tools\.web__run/.test(input)) out.push({ tool: 'web', command: input.slice(0, 400) });
    return out;
  }

  /* Parse a codex apply_patch body into per-file operations. */
  function parseApplyPatch(patch) {
    const ops = [];
    let cur = null;
    for (const line of patch.split('\n')) {
      let m;
      if ((m = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line))) { cur = { op: m[1], path: m[2].trim(), lines: [] }; ops.push(cur); }
      else if (/^\*\*\* (Begin|End) Patch/.test(line)) continue;
      else if ((m = /^\*\*\* Move to: (.+)$/.exec(line)) && cur) cur.moveTo = m[1].trim();
      else if (cur) cur.lines.push(line);
    }
    return ops;
  }
  function applyUpdate(prev, lines) {
    if (prev == null) return null;
    let text = prev;
    const hunks = [];
    let h = null;
    for (const l of lines) {
      if (l.startsWith('@@')) { h = { old: [], neu: [] }; hunks.push(h); continue; }
      if (!h) { h = { old: [], neu: [] }; hunks.push(h); }
      if (l.startsWith('+')) h.neu.push(l.slice(1));
      else if (l.startsWith('-')) h.old.push(l.slice(1));
      else if (l.startsWith(' ') || l === '') { h.old.push(l.slice(1)); h.neu.push(l.slice(1)); }
    }
    for (const hk of hunks) {
      const old = hk.old.join('\n'), neu = hk.neu.join('\n');
      const i = text.indexOf(old);
      if (i < 0) return null;
      text = text.slice(0, i) + neu + text.slice(i + old.length);
    }
    return text;
  }

  /* ---------------------------------------------------------------- shell analysis */
  const READ_CMD = /^(cat|head|tail|sed|nl|less|more|wc|awk|cut|sort|uniq|diff|cmp|md5sum|sha256sum|file|stat|xxd|od|strings|jq|python3?|unzip|tar|zcat|bat|tac)$/;
  const SEARCH_CMD = /^(grep|rg|egrep|fgrep|find|ls|tree|fd|du|git)$/;

  function tokenize(cmd) {
    const toks = [];
    const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s|;&<>()]+)|(\|\||&&|[|;&<>()]+)/g;
    let m;
    while ((m = re.exec(cmd))) toks.push(m[4] ? { op: m[4] } : { t: m[1] ?? m[2] ?? m[3], quoted: m[3] == null });
    return toks;
  }
  const norm = p => {
    const parts = [];
    for (const seg of p.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop(); else parts.push(seg);
    }
    return '/' + parts.join('/');
  };
  const globRe = g => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*').replace(/\?/g, '[^/]') + '$');

  /* Strip heredoc bodies from a command, returning [commandWithoutBodies, [{target, body, append}]] */
  function heredocs(cmd) {
    const writes = [];
    let stripped = cmd;
    const re = /<<-?\s*(['"]?)([A-Za-z_][\w]*)\1[^\n]*\n([\s\S]*?)\n\s*\2\s*(?=\n|$)/g;
    let m;
    const bodies = [];
    while ((m = re.exec(cmd))) {
      const headLine = cmd.slice(cmd.lastIndexOf('\n', m.index) + 1, cmd.indexOf('\n', m.index));
      const tgt = /(?:^|[\s;&|])(?:cat|tee(?:\s+-a)?)\b[^\n]*?(>>?)\s*(['"]?)([^\s'";&|]+)\2|(?:^|[\s;&|])tee\s+(-a\s+)?(['"]?)([^\s'";&|<]+)\5/.exec(headLine);
      if (tgt && /\b(cat|tee)\b/.test(headLine) && !/\bpython|node|bash|sh\b\s*-?$/.test(headLine.split('<<')[0].trim().split(/\s+/)[0] || '')) {
        const target = tgt[3] || tgt[6];
        const append = tgt[1] === '>>' || !!tgt[4];
        if (target) writes.push({ target, body: m[3] + '\n', append });
      }
      bodies.push([m.index, m.index + m[0].length, m[0].split('\n')[0]]);
    }
    for (const [a, b, first] of bodies.reverse()) stripped = stripped.slice(0, a) + first + stripped.slice(b);
    return [stripped, writes];
  }

  /* Analyse one shell command: files read, searched and written (paths absolute). */
  function analyseShell(cmd, ctx) {
    const [plain, hdWrites] = heredocs(cmd);
    const reads = new Set(), searches = new Set(), writes = [];
    let cwd = ctx.cwd;
    const resolve = p => {
      if (!p || /^[-$]/.test(p) || p.includes('$(') || /^[a-z]+:\/\//i.test(p)) return null;
      const s = p.replace(/^~\//, '/root/');
      return s.startsWith('/') ? norm(s) : norm(`${cwd}/${s}`);
    };
    const touch = (abs, kind) => {
      if (!abs) return;
      if (/[*?]/.test(abs)) {
        const re = globRe(abs);
        for (const f of ctx.known) if (re.test(f)) (kind === 'search' ? searches : reads).add(f);
        return;
      }
      if (ctx.known.has(abs)) (kind === 'search' ? searches : reads).add(abs);
      else if (ctx.dirs.has(abs) && kind === 'search') searches.add(abs + '/');
    };
    for (const w of hdWrites) writes.push({ path: resolve(w.target), content: w.body, append: w.append, how: 'heredoc' });
    const toks = tokenize(plain);
    let cmdName = null, expectCmd = true;
    for (let i = 0; i < toks.length; i++) {
      const tk = toks[i];
      if (tk.op) {
        if (/^(\|\||&&|;|\||&|\()$/.test(tk.op) || tk.op.endsWith('|') || tk.op === '((') { expectCmd = true; cmdName = null; continue; }
        if (/^>>?$/.test(tk.op) || tk.op === '&>' || tk.op === '>|') {
          const next = toks[i + 1];
          if (next && next.t && next.t !== '/dev/null' && !/^&\d$/.test(next.t) && !writes.some(w => w.path === resolve(next.t))) writes.push({ path: resolve(next.t), content: null, append: tk.op === '>>', how: 'redirect' });
          i++;
          continue;
        }
        if (tk.op === '<') { touch(resolve(toks[i + 1]?.t), 'read'); i++; continue; }
        continue;
      }
      const t = tk.t;
      if (expectCmd) {
        if (/^\w+=/.test(t) || t === 'sudo' || t === 'time' || t === 'env' || t === 'timeout' || /^\d+$/.test(t)) continue;
        cmdName = t.split('/').pop(); expectCmd = false;
        if (cmdName === 'cd') { const d = resolve(toks[i + 1]?.t); if (d) cwd = d; i++; cmdName = null; expectCmd = true; }
        continue;
      }
      if (cmdName === 'tee' && !t.startsWith('-')) { writes.push({ path: resolve(t), content: null, how: 'tee' }); continue; }
      if (t.startsWith('-')) continue;
      const kind = SEARCH_CMD.test(cmdName || '') ? 'search' : 'read';
      touch(resolve(t), kind);
      // bare relative names inside loops ("for f in a b; do cat $f") resolve against the cwd too
    }
    // python scripts that write a file: open('x', 'w') / Path('x').write_text / json.dump(..., open('x','w'))
    const pyw = /open\(\s*['"]([^'"]+)['"]\s*,\s*['"][wa]b?\+?['"]|Path\(\s*['"]([^'"]+)['"]\s*\)\.write_(?:text|bytes)/g;
    let m;
    while ((m = pyw.exec(cmd))) {
      const p = resolve(m[1] || m[2]);
      if (p && !writes.some(w => w.path === p)) writes.push({ path: p, content: null, how: 'script' });
    }
    // paths mentioned anywhere (e.g. inside python heredocs) also count as reads of known container files
    for (const mm of cmd.matchAll(/(\/[\w.+-]+(?:\/[\w.+-]+)+)/g)) { const p = norm(mm[1]); if (ctx.known.has(p)) touch(p, 'read'); }
    ctx.cwd = /^cd\s+\S+\s*$/.test(plain.trim()) ? cwd : ctx.cwd;
    return { reads: [...reads], searches: [...searches], writes: writes.filter(w => w.path) };
  }

  /* other harnesses' file tools, mapped onto Claude Code's (grok-build / Cursor-style, OpenHands-style names) */
  const TOOL_ALIAS = { read_file: 'Read', view_file: 'Read', write: 'Write', write_file: 'Write', create_file: 'Write',
    search_replace: 'Edit', str_replace: 'Edit', edit_file: 'Edit', replace_in_file: 'Edit', grep: 'Grep', grep_search: 'Grep',
    glob: 'Glob', file_search: 'Glob', list_dir: 'Glob', run_terminal_command: 'Bash', run_terminal_cmd: 'Bash', run_command: 'Bash' };

  /* ---------------------------------------------------------------- trajectory → events */
  function parse(traj, task) {
    // the task's files at their container paths (from the Dockerfile's COPY/ADD; build.py container_map)
    const known = new Set(), dirs = new Set();
    for (const m of task.container_files || []) {
      const abs = norm(m.to);
      known.add(abs);
      const parts = abs.split('/');
      for (let i = 2; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    }
    const ctx = { cwd: traj.agent?.extra?.cwd || traj.agent?.extra?.cwds?.[0] || task.agent_view?.workdir || '/app', known, dirs };
    const steps = [];
    for (const s of traj.steps || []) {
      const results = new Map();
      for (const r of s.observation?.results || []) results.set(r.source_call_id, r);
      const unclaimed = [...(s.observation?.results || [])];
      const calls = [];
      for (const tc of s.tool_calls || []) {
        const name = TOOL_ALIAS[tc.function_name] || tc.function_name || '?';
        const raw = tc.arguments || {};
        // normalize the argument names of other harnesses onto Claude Code's (file_path, content, old_string, path)
        // (antigravity-cli capitalizes them: Path, Content, Target/Replacement, CommandLine)
        const args = typeof raw === 'object' && raw ? { ...raw, file_path: raw.file_path ?? raw.target_file ?? raw.filepath ?? raw.Path ?? raw.AbsolutePath ?? raw.TargetFile ?? (name !== 'Grep' && name !== 'Glob' ? raw.path : undefined), path: raw.path ?? raw.target_directory ?? raw.directory, content: raw.content ?? raw.file_text ?? raw.contents ?? raw.Content, old_string: raw.old_string ?? raw.old_str ?? raw.Target, new_string: raw.new_string ?? raw.new_str ?? raw.Replacement, command: raw.command ?? raw.CommandLine } : raw;
        const res = results.get(tc.tool_call_id) || (s.tool_calls.length === 1 ? unclaimed[0] : null);
        let output = res ? textOf(res.content) : '';
        const failed = /<tool_use_error>|\[error\] tool reported failure/.test(output);
        const base = { tool: name, args, output, failed, reads: [], searches: [], writes: [] };
        if (name === 'Read') {
          const p = args.file_path; base.label = p; base.reads = p ? [norm(p)] : [];
        } else if (name === 'Write') {
          base.label = args.file_path; if (!failed && args.file_path) base.writes = [{ path: norm(args.file_path), content: args.content ?? '', how: 'Write' }];
        } else if (name === 'Edit' || name === 'MultiEdit') {
          base.label = args.file_path; if (!failed && args.file_path) base.writes = [{ path: norm(args.file_path), edit: args.edits || [{ old_string: args.old_string, new_string: args.new_string, replace_all: args.replace_all }], how: 'Edit' }];
        } else if (name === 'Grep' || name === 'Glob') {
          base.label = `${args.pattern || ''}${args.path ? '  in ' + args.path : ''}`;
          if (args.path) { const p = norm(args.path); if (known.has(p)) base.reads = [p]; else base.searches = [p + '/']; }
        } else if (name === 'exec') {
          output = codexOutput(res?.content);
          base.output = output;
          const inner = codexCalls(args.input || '');
          base.inner = inner;
          base.label = inner.map(c => c.command || '(apply_patch)').join(' ; ').slice(0, 300) || (args.input || '').slice(0, 300);
          for (const c of inner) {
            if (c.tool === 'exec_command') {
              c.cwd = c.workdir || ctx.cwd;
              const a = analyseShell(c.command, ctx);
              base.reads.push(...a.reads); base.searches.push(...a.searches); base.writes.push(...a.writes);
            } else if (c.tool === 'apply_patch') {
              for (const op of parseApplyPatch(c.patch)) {
                const p = norm(op.path.startsWith('/') ? op.path : `${ctx.cwd}/${op.path}`);
                if (op.op === 'Add') base.writes.push({ path: p, content: op.lines.map(l => l.replace(/^\+/, '')).join('\n') + '\n', how: 'apply_patch' });
                else if (op.op === 'Delete') base.writes.push({ path: p, deleted: true, how: 'apply_patch' });
                else base.writes.push({ path: p, patchLines: op.lines, how: 'apply_patch' });
              }
            }
          }
        } else if (name === 'wait') {
          output = codexOutput(res?.content); base.output = output; base.label = 'wait for running command';
        } else {
          const command = args.command ?? args.keystrokes ?? args.cmd ?? null;
          if (typeof command === 'string') {
            base.command = command;
            base.cwd = ctx.cwd;
            base.label = command;
            if (!failed) { const a = analyseShell(command, ctx); base.reads = a.reads; base.searches = a.searches; base.writes = a.writes; }
          } else base.label = JSON.stringify(args).slice(0, 300);
        }
        calls.push(base);
      }
      let message = textOf(s.message);
      steps.push({
        id: s.step_id, source: s.source, time: s.timestamp, model: s.model_name, message,
        reasoning: textOf(s.reasoning_content || ''), calls, metrics: s.metrics || null,
      });
    }
    return { steps, agent: traj.agent || {}, final: traj.final_metrics || {}, known };
  }

  /* ---------------------------------------------------------------- events → flow RUN */
  function kindOf(step) {
    if (step.source === 'user') return 'user';
    if (step.source === 'system') return 'system';
    if (!step.calls.length) return 'say';
    if (step.calls.some(c => c.writes.length)) return 'change';
    const c = step.calls[0];
    if (/^(TodoWrite|update_plan)$/.test(c.tool)) return 'plan';
    // sub-agent launches, by harness: Claude Code Task/Agent, Codex spawn_agent, Grok Build spawn_subagent,
    // Muse Code subagent_spawn, and the invoke/define forms other harnesses use
    if (/^(Task|Agent|spawn_agent|spawn_subagent|subagent_spawn|invoke_subagent|define_subagent)$/.test(c.tool)) return 'delegate';
    if (c.tool === 'Read') return 'read';
    if (/^(Grep|Glob|web)$/.test(c.tool)) return 'search';
    const cmd = (c.command || c.label || '').trim().replace(/^cd\s+\S+\s*&&\s*/, '');
    const first = cmd.split(/\s+/)[0]?.split('/').pop() || '';
    if (/^(cat|head|tail|sed|nl|less|more|wc)$/.test(first)) return 'read';
    if (/^(grep|rg|find|ls|tree|fd)$/.test(first)) return 'search';
    return 'run';
  }

  /* ---------------------------------------------------------------- step types: what each step was for */
  const STEP_TYPES = [
    { id: 'find', label: 'Find', note: 'list files, search text', tip: 'Listing files or searching text.' },
    { id: 'read', label: 'Read', note: 'open files, explore data', tip: 'Opening files, or exploring the data with a script.' },
    { id: 'write', label: 'Write', note: 'create or change files', tip: 'Creating or changing files. A throwaway script counts by what it was for.' },
    { id: 'run', label: 'Run', note: 'run the program, install', tip: 'Running or compiling the program, or installing things. Running without an error is not a check.' },
    { id: 'check', label: 'Check', note: 'run tests, compare output', tip: 'Running tests, or comparing the output with what it should be.' },
    { id: 'other', label: 'Other', note: 'wait, plan, messages', tip: 'Waiting for something to finish, planning, or messages.' },
  ];
  const SCRATCH = /^\/(tmp|var\/tmp|dev|logs)\/|^\/root\/\.|\.log$/;
  const CHECK_WORD = /\b(pytest|unittest|ctest|(?:npm|yarn|pnpm|cargo|go|make) (?:run )?(?:test|check)|diff|cmp|assert|coqchk|Print Assumptions)\b|\w*(?:verif|validat|check|test|compare)\w*\.(?:py|sh|js|ts)\b/i;
  const SCRIPT = /\b(python3?|node|ruby|perl|awk|diff|cmp|pytest|coqc|lake)\b/;

  /* One of STEP_TYPES for each step: [{ type, by }]. The action decides where it can (a file edit, a search, waiting).
     Commands are told apart by purpose: `modes` ({ step: mode }) is the run's saved "Modes of work" view, written by an AI
     model (by: 'ai'); without it, or where it cannot decide, by what the command mentions (by: 'rule'). */
  function stepTypes(steps, modes) {
    let built = false;   // the solution has been written: a script that ran before that explored the task
    return steps.map((step, i) => {
      const rule = type => ({ type, by: 'rule' }), ai = type => ({ type, by: 'ai' });
      if (step.source === 'user' || step.source === 'system' || !step.calls.length) return rule('other');
      const calls = step.calls, tool = re => calls.every(c => re.test(c.tool));
      if (tool(/^(TodoWrite|update_plan|Task\w*|Agent|spawn_agent|wait|manage_task)$/)) return rule('other');
      const inner = calls.flatMap(c => (c.inner?.length ? c.inner.map(x => x.command || '') : [c.command || '']));
      const cmd = inner.join('\n').trim();
      if (!cmd && calls.some(c => /\b(update_plan|write_stdin)\b/.test(`${c.tool} ${c.label || ''}`))) return rule('other');
      const writes = calls.flatMap(c => c.writes.map(w => ({ ...w, tool: c.tool })));
      const patched = /\*\*\* (Add|Update|Delete) File:\s*(\S+)/.exec(cmd);
      const solution = writes.some(w => w.how !== 'redirect' && w.how !== 'tee' && !SCRATCH.test(w.path)) || !!(patched && !SCRATCH.test(patched[2]));
      const mode = modes?.[i + 1];
      const wasBuilt = built;
      if (solution) built = true;
      if (!cmd) {
        if (writes.length) return rule('write');
        if (tool(/^(Grep|Glob|web)$/)) return rule('find');
        if (tool(/^Read$/)) return rule('read');
      }
      if (solution && mode !== 'verify' && mode !== 'investigate') return rule('write');
      // polling: "sleep 28; tail run.log", ps, waiting for a process
      if (/^(sleep \d+|ps\b|while (kill|pgrep|ps)\b|tail -f)/.test(cmd) && !SCRIPT.test(cmd.replace(/^ps\b.*/, ''))) return rule('other');
      if (/^echo\s+\S+$/.test(cmd)) return rule('other');
      const plain = cmd.replace(/--output[= ]\S+/g, '').replace(/\brm -rf? [^\n;&|]*/g, '').replace(/^cd\s+\S+\s*(&&|;|\n)\s*/, '').trim();
      const script = SCRIPT.test(plain);
      const onOutput = /\boutput\/|\/app\/output\b|\/tmp\/(out\w*|\w+_out)\b/.test(cmd.replace(/--output[= ]\S+|\brm -rf? [^\n;&|]*/g, '')) || CHECK_WORD.test(plain);
      const kind = kindOf({ ...step, calls: calls.map(c => ({ ...c, writes: [] })) });
      const first = plain.replace(/^((pwd|cd\s+\S+|echo\s+[^;&|\n]*)\s*(&&|;|\n)\s*)+/, '');
      const finds = /^(ls|find|grep|rg|tree|fd|which|command -v)\b/.test(first);
      const look = (kind === 'search' || finds) && !/<</.test(plain) ? 'find' : 'read';
      // compiling or parsing the program only shows that it loads
      if (/py_compile|ast\.parse/.test(plain) && !/<<|\boutput\//.test(plain)) return rule('run');
      if (mode === 'verify') return ai(!onOutput && /\binput\b/.test(cmd) && !/--policy|import anon\b/.test(plain) ? look : !script && !onOutput ? look : 'check');
      if (mode === 'wait') return ai('other');
      if (mode === 'run') return ai('run');
      if (mode === 'build') return ai(writes.some(w => w.content || w.how === 'script') ? 'write' : kind === 'run' ? 'run' : look);
      if (script && onOutput && (mode || wasBuilt)) return mode ? ai('check') : rule('check');
      if (mode === 'debug') return ai(/--output/.test(cmd) ? 'run' : look);
      if (mode === 'wrap-up') return ai('other');
      if (mode) return ai(look);                                   // orient, investigate, plan, or a mode of the model's own
      if (kind !== 'run' || (finds && !script && !/--output/.test(cmd))) return rule(look);
      return rule(CHECK_WORD.test(plain) && wasBuilt ? 'check' : !wasBuilt && /<<|\s-c\s|\bawk\b|\bfor\b/.test(plain) ? 'read' : 'run');
    });
  }

  /* the saved "Modes of work" view as { step: mode }, or null */
  function modesByStep(data) {
    const out = {};
    for (const g of Array.isArray(data?.segments) ? data.segments : []) {
      const [a, z] = Array.isArray(g.steps) ? g.steps : [];
      for (let i = +a; i <= (+z || +a); i++) out[i] = String(g.mode || '');
    }
    return Object.keys(out).length ? out : null;
  }

  const countLines = t => !t ? 0 : t.split('\n').length - (t.endsWith('\n') ? 1 : 0);

  function toSegments(lines) {
    return Diff.markWords(lines).map(l => [l.k, l.o, l.n, l.segs ? l.segs.map(s => [s.t, null, s.c]) : [[l.text, null, false]]]);
  }

  /* The files the task collects for grading: `artifacts` in task.toml, each a file or a folder (a path or { source }). */
  function artifactTest(task) {
    const view = task.agent_view || {}, base = (view.workdir || '/app').replace(/\/+$/, '');
    const roots = (Array.isArray(view.artifacts) ? view.artifacts : [])
      .map(a => (typeof a === 'string' ? a : a?.source)).filter(p => typeof p === 'string' && p)
      .map(p => (p.startsWith('/') ? p : `${base}/${p.replace(/^\.\//, '')}`).replace(/\/+$/, ''));
    return abs => abs === '/app/review.json' || roots.some(r => abs === r || abs.startsWith(r + '/'));
  }

  /* What can count as a "critical step", for the flow chart's menu. Each choice lists its steps; the first and last step
     are always kept (edge: true) so the chart has both ends, but they are not counted. `why` says why a choice is empty.
     turns: the saved "Turning points" view of the run ({ moments }), or null. custom: the viewer's own prompts with the
     steps an AI model found for each (CustomSteps.saved). */
  function criticalPicks(run, turns, custom = []) {
    const byStep = new Map(run.critical.map(c => [c.step, c]));
    const withEdges = list => {
      const out = [...list];
      for (const step of [1, run.totalSteps]) {
        if (!out.some(c => c.step === step)) out.push({ step, actions: [], artifact: false, other: false, edge: true });
      }
      return out.sort((a, b) => a.step - b.step);
    };
    const pick = (id, label, hint, list, why) => ({ id, label, hint, why, count: list.length, critical: withEdges(list) });
    const changed = run.critical.filter(c => c.artifact || c.other);
    const atMoments = list => {
      const moments = new Map();
      for (const m of (Array.isArray(list) ? list : [])) {
        if (!Number.isInteger(m?.step) || m.step < 1 || m.step > run.totalSteps) continue;
        (moments.get(m.step) || moments.set(m.step, []).get(m.step)).push(m);
      }
      return [...moments].map(([step, ms]) => ({ actions: [], artifact: false, other: false, ...byStep.get(step), step, moments: ms }));
    };
    return [
      pick('files', 'Any file change', 'Steps that added, changed or deleted a file', changed, 'no file changes'),
      pick('artifact', 'Artifact change', 'Steps that changed a file the task collects for grading', changed.filter(c => c.artifact), 'none in this run'),
      { ...pick('turns', 'Turning points (AI)', 'Moments that changed the course of the run, from the saved "Turning points" view',
        atMoments(turns?.moments), 'not analyzed'), summary: turns?.summary },
      ...custom.map(c => ({ ...pick(`custom:${c.made}`, `“${c.prompt.length > 32 ? c.prompt.slice(0, 30).trim() + '…' : c.prompt}”${custom.some(x => x !== c && x.prompt === c.prompt) ? ` (${c.by})` : ''}`, c.prompt,
        atMoments((c.steps || []).map(s => ({ step: s.step, title: s.title, after: s.why, quote: s.quote })))),
        custom: true, current: c.current, prompt: c.prompt, summary: c.summary, by: c.by, spent: c.spent })),
    ];
  }

  function buildRun(parsed, task, trial, finalReview, initial = new Map()) {
    const isArtifact = artifactTest(task);
    const files = new Map();
    const fileList = [];
    const byPath = new Map(task.files.map(f => [f.path, f]));
    for (const m of task.container_files || []) {
      const f = byPath.get(m.from) || {};
      const abs = m.to.startsWith('/') ? m.to : '/' + m.to;
      if (files.has(abs)) continue;
      const entry = { path: abs.slice(1), artifact: isArtifact(abs), source: true, lineage: fileList.length, lines: f.lines || Math.max(1, Math.round((f.size || 0) / 60)) };
      files.set(abs, entry); fileList.push(entry);
    }
    const steps = [], changes = [], critical = [];
    const content = new Map(initial), lastStep = new Map(), version = new Map();
    const N = parsed.steps.length;
    const writtenPaths = new Set();
    parsed.steps.forEach((s, i) => s.calls.forEach(c => c.writes.forEach(w => writtenPaths.add(w.path))));
    const ensure = abs => {
      if (files.has(abs)) return files.get(abs);
      const entry = { path: abs.slice(1), artifact: isArtifact(abs), source: false, lineage: fileList.length, lines: 0 };
      files.set(abs, entry); fileList.push(entry);
      return entry;
    };
    const lastWriteIdx = {};
    parsed.steps.forEach((s, i) => s.calls.forEach(c => c.writes.forEach(w => { lastWriteIdx[w.path] = i + 1; })));
    parsed.steps.forEach((s, i) => {
      const step = i + 1;
      const reads = new Set();
      const actions = [];
      for (const c of s.calls) {
        for (const p of [...c.reads, ...c.searches.filter(x => !x.endsWith('/'))]) if (files.has(p) || writtenPaths.has(p)) reads.add(p.slice(1));
        for (const w of c.writes) {
          const f = ensure(w.path);
          const prev = content.has(w.path) ? content.get(w.path) : undefined;
          const existed = f.source || content.has(w.path) || lastStep.has(w.path);
          let next = null, note = '';
          if (w.deleted) next = '';
          else if (w.content != null) next = w.append && prev != null ? prev + w.content : w.content;
          else if (w.edit) {
            if (prev != null) {
              next = prev;
              for (const e of w.edit) { if (e.old_string == null) { next = null; break; } next = e.replace_all ? next.split(e.old_string).join(e.new_string ?? '') : next.replace(e.old_string, e.new_string ?? ''); }
            }
            if (next == null) note = 'Edited with the Edit tool; the earlier content is unknown, so the full diff cannot be shown.';
          } else if (w.patchLines) {
            next = applyUpdate(prev, w.patchLines);
            if (next == null) note = 'Updated with apply_patch; the patch could not be replayed on the known content.';
          }
          if (next == null && !note) {
            if (w.path === '/app/review.json' && finalReview != null && lastWriteIdx[w.path] === step) { next = finalReview; note = ''; }
            else note = `Written by ${w.how === 'script' ? 'a script' : w.how === 'redirect' ? 'a shell redirect' : w.how === 'tee' ? 'tee' : 'a command'}; the content is not recorded in the trajectory.`;
          }
          const fromVersion = version.get(w.path) || (f.source ? 1 : 0);
          const op = w.deleted ? 'D' : existed ? 'M' : 'A';
          let hunks = [], added = 0, removed = 0, expand = null;
          if (next != null && (prev != null || op === 'A')) {
            const d = Diff.hunks(prev ?? '', next, 3);
            hunks = d.hunks.map(hk => ({ header: `@@ -${hk.oStart},${hk.lines.filter(l => l.k !== '+').length} +${hk.nStart},${hk.lines.filter(l => l.k !== '-').length} @@`, line: hk.nStart, symbol: null, lines: toSegments(hk.lines) }));
            added = d.added; removed = d.removed;
            const before = prev ?? '', after = next;
            // the whole file with its changes marked, built on demand ("show unchanged lines")
            expand = () => Diff.hunks(before, after, 1e9).hunks.map(hk => ({ header: 'whole file', line: 1, symbol: null, lines: toSegments(hk.lines) }));
          } else if (next != null && prev == null && f.source) {
            note = 'Overwrote a task file; its earlier content is not loaded here.';
            added = countLines(next);
          }
          const how = { Write: 'Write tool', Edit: 'Edit tool', heredoc: 'shell heredoc', redirect: 'shell redirect', tee: 'tee', script: 'script', apply_patch: 'apply_patch' }[w.how] || w.how;
          changes.push({
            step, path: f.path, action: `${op === 'A' ? 'Created' : op === 'D' ? 'Deleted' : 'Modified'} via ${how}${c.tool ? ` (${c.tool})` : ''}`,
            lineage: f.lineage, op, fromStep: lastStep.get(w.path) || (f.source ? 1 : undefined),
            fromVersion, toVersion: fromVersion + 1, hunks, added, removed,
            fromLines: prev != null ? countLines(prev) : f.lines, toLines: next != null ? countLines(next) : Math.max(1, f.lines), preview: null, note, id: changes.length, expand,
          });
          if (next != null) content.set(w.path, next); else content.delete(w.path);
          lastStep.set(w.path, step); version.set(w.path, fromVersion + 1);
          if (next != null) f.lines = Math.max(f.lines, countLines(next));
          actions.push(f.path);
        }
      }
      const calls = s.calls.map(c => ({ tool: c.tool, detail: (c.label || '').slice(0, 600), result: (c.output || '').slice(0, 400) }));
      steps.push({ step, kind: kindOf(s), message: (s.message || '').slice(0, 2000), time: s.time || '', calls, reads: [...reads] });
      if (actions.length) {
        const arts = actions.some(p => files.get('/' + p)?.artifact);
        critical.push({ step, actions, artifact: arts, other: actions.some(p => !files.get('/' + p)?.artifact) });
      }
    });
    // the collected artifact, if no command was seen writing it
    if (finalReview != null && !lastStep.has('/app/review.json')) {
      const f = ensure('/app/review.json');
      f.lines = countLines(finalReview);
      const d = Diff.hunks('', finalReview, 3);
      changes.push({ step: N, path: f.path, action: 'Collected after the run (the command that wrote it was not recognized)', lineage: f.lineage, op: 'A', fromStep: undefined, fromVersion: 0, toVersion: 1,
        hunks: d.hunks.map(hk => ({ header: `@@ +${hk.nStart} @@`, line: hk.nStart, symbol: null, lines: toSegments(hk.lines) })), added: d.added, removed: 0, fromLines: 0, toLines: f.lines, preview: null,
        note: '', id: changes.length });
      if (!critical.some(c => c.step === N)) critical.push({ step: N, actions: [f.path], artifact: true, other: false });
    }
    for (const f of fileList) if (f.artifact) f.lines = Math.max(f.lines, 1);
    if (!critical.some(c => c.step === 1)) critical.unshift({ step: 1, actions: [], artifact: false, other: false });
    if (!critical.some(c => c.step === N)) critical.push({ step: N, actions: [], artifact: false, other: false });
    critical.sort((a, b) => a.step - b.step);
    const artChange = [...changes].reverse().find(c => files.get('/' + c.path)?.artifact);
    const touched = new Set([...changes.map(c => c.path), ...steps.flatMap(s => s.reads)]);
    // keep untouched task files (so coverage is visible) but start their folders collapsed
    const collapsed = new Set();
    for (const f of fileList) {
      const parts = f.path.split('/');
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/');
        if (![...touched].some(p => p.startsWith(dir + '/'))) collapsed.add(dir);
      }
    }
    const tr = trial;
    return {
      run: {
        label: `${tr.model || tr.agent} · #${tr.attempt}`,
        task: { title: task.name || task.id, note: '', instruction: [] },
        meta: `${tr.agent}${tr.agent_version ? ' ' + tr.agent_version : ''} · ${tr.model || ''}`,
        totalSteps: Math.max(1, N), critical, steps, files: fileList, changes,
        defaultChange: artChange ? artChange.id : 0,
      },
      collapsed: [...collapsed],
      readCount: new Set(steps.flatMap(s => s.reads)).size,
    };
  }

  /* ---------------------------------------------------------------- replay clock */
  class Player {
    constructor(N) { this.N = N; this.head = 1; this.playing = false; this.speed = store.get('arb.replay.speed', 1); this.rate = this.speed; this.subs = new Set(); this.hold = 0; this.raf = 0; this.holdFor = null; }
    on(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }
    emit(src) { for (const fn of this.subs) { try { fn(this.head, this.playing, src); } catch (e) { console.error(e); } } }
    toggle() { this.playing ? this.pause() : this.play(); }
    play() {
      if (this.head >= this.N) this.head = 1;
      this.playing = true; this.emit('play');
      let last = performance.now();
      const frame = now => {
        if (!this.playing) return;
        const dt = Math.min(now - last, 80); last = now;
        // the actual rate eases toward the chosen speed, so dragging the speed slider accelerates smoothly
        this.rate += (this.speed - this.rate) * Math.min(1, dt / 220);
        if (this.hold > 0) this.hold -= dt;
        else {
          const before = Math.floor(this.head);
          this.head = Math.min(this.N, this.head + dt / 1000 * this.rate);
          const after = Math.floor(this.head);
          // a short pause where a file changes, shorter the faster the replay
          if (after > before && this.holdFor) this.hold = this.holdFor(after) / Math.max(1, this.rate);
        }
        this.emit('tick');
        if (this.head >= this.N) { this.pause(); return; }
        this.raf = requestAnimationFrame(frame);
      };
      this.raf = requestAnimationFrame(frame);
    }
    pause() { this.playing = false; cancelAnimationFrame(this.raf); this.emit('pause'); }
    seek(h) { this.head = clamp(h, 1, this.N); this.emit('seek'); }
    step(d) { this.pause(); this.seek(Math.round(this.head) + d); }
    setSpeed(s) { this.speed = s; store.set('arb.replay.speed', s); this.emit('speed'); }
    destroy() { this.subs.clear(); this.pause(); }
  }

  return { parse, buildRun, criticalPicks, Player, codexOutput, kindOf, STEP_TYPES, stepTypes, modesByStep };
})();

/* ---------------------------------------------------------------- terminal replay */
function Terminal(container, parsed, player, opts = {}) {
  const N = parsed.steps.length;
  const title = `${opts.user || 'agent'}@sandbox: /app — ${parsed.agent.name || ''} ${parsed.agent.model_name || ''}`;
  container.innerHTML = `<div class="term-window">
    <div class="term-bar"><span class="tl r"></span><span class="tl y"></span><span class="tl g"></span><span class="term-title">${opts.icon || ''}${esc(title)}</span></div>
    <div class="term-body" tabindex="0"></div>
    <div class="term-ctrl">
      <button class="tbtn" data-a="first" data-tip="First step">⏮</button><button class="tbtn" data-a="prev" data-tip="Previous step (←)">◀</button>
      <button class="tbtn play" data-a="play" data-tip="Play / pause (space)">▶</button>
      <button class="tbtn" data-a="next" data-tip="Next step (→)">▶|</button><button class="tbtn" data-a="last" data-tip="Whole run">⏭</button>
      <span class="term-pos num"></span>
      ${speedControl()}
      <label class="term-speed"><input type="checkbox" data-type ${store.get('arb.replay.typing', true) ? 'checked' : ''}> typing</label>
    </div></div>`;
  const body = container.querySelector('.term-body');
  const pos = container.querySelector('.term-pos');
  let shown = 0, typingTimer = 0;
  const OUT_LINES = 24;

  /* zsh-style prompt and command highlighting (like oh-my-zsh "robbyrussell" with zsh-syntax-highlighting) */
  const prompt = (cwd, failed) => { const dir = !cwd || cwd === '/' ? '/' : cwd === '/root' ? '~' : cwd.split('/').filter(Boolean).pop();
    return `<span class="t-prompt" data-tip="${esc(cwd || '/app')}"><span class="z-arrow${failed ? ' bad' : ''}">➜</span> <span class="z-dir">${esc(dir)}</span></span>`; };
  const cmdLine = (cmd, cwd, failed) => `<div class="t-cmd${failed ? ' t-err' : ''}">${prompt(cwd, failed)} <span class="t-c" data-full="${esc(cmd)}">${shHighlight(cmd)}</span></div>`;
  const outBlock = (text, cls = '') => {
    if (!text) return '';
    const lines = text.replace(/\r/g, '').split('\n');
    const short = lines.length > OUT_LINES;
    const head = esc(lines.slice(0, OUT_LINES).join('\n'));
    return `<div class="t-out ${cls}">${head}${short ? `<span class="t-more" data-more>… ${fmt.num(lines.length - OUT_LINES)} more lines (click to show)</span><span class="t-rest" hidden>${esc('\n' + lines.slice(OUT_LINES).join('\n'))}</span>` : ''}</div>`;
  };
  function stepHTML(s, i) {
    const t0 = parsed.steps[0]?.time ? new Date(parsed.steps[0].time) : null;
    const rel = t0 && s.time ? `+${fmt.dur((new Date(s.time) - t0) / 1000)}` : '';
    const parts = [`<div class="t-step" data-step="${i + 1}"><div class="t-gutter"><span>#${i + 1}</span><span>${esc(rel)}</span></div><div class="t-main">`];
    if (s.source === 'user') parts.push(`<div class="t-user"><span class="t-tag">instruction</span>${outBlock(s.message, 'md-ish')}</div>`);
    else if (s.source === 'system') parts.push(`<div class="t-sys"><span class="t-tag sys">system</span>${outBlock(s.message)}</div>`);
    else {
      if (s.reasoning) parts.push(`<div class="t-think">${outBlock(s.reasoning)}</div>`);
      if (s.message) parts.push(`<div class="t-say md">${md(s.message)}</div>`);
      for (const c of s.calls) {
        const err = c.failed ? ' t-err' : '';
        if (c.tool === 'Read') parts.push(`<div class="t-tool${err}"><span class="t-fn">⏺ Read</span>(<span class="t-path">${esc(c.label)}</span>)</div>${outBlock(c.output)}`);
        else if (c.tool === 'Write' || c.tool === 'Edit') parts.push(`<div class="t-tool${err}"><span class="t-fn">⏺ ${esc(c.tool)}</span>(<span class="t-path">${esc(c.label)}</span>)</div>${c.tool === 'Write' ? outBlock(c.args.content || '', 't-write') : `<div class="t-out"><span class="t-del">${esc(c.args.old_string || '')}</span>\n<span class="t-add">${esc(c.args.new_string || '')}</span></div>`}${c.failed ? outBlock(c.output) : ''}`);
        else if (c.tool === 'exec') {
          for (const inner of c.inner || []) {
            if (inner.tool === 'apply_patch') parts.push(`<div class="t-tool"><span class="t-fn">⏺ apply_patch</span></div>${outBlock(inner.patch, 't-write')}`);
            else parts.push(cmdLine(inner.command, inner.cwd, false));
          }
          if (!(c.inner || []).length) parts.push(`<div class="t-tool"><span class="t-fn">⏺ exec</span></div>${outBlock(c.args.input || '')}`);
          parts.push(outBlock(c.output));
        } else if (c.command != null) {
          parts.push(`${cmdLine(c.command, c.cwd, c.failed)}${outBlock(c.output, c.failed ? 't-bad' : '')}`);
        } else parts.push(`<div class="t-tool${err}"><span class="t-fn">⏺ ${esc(c.tool)}</span>(${esc(c.label || '')})</div>${outBlock(c.output)}`);
      }
    }
    parts.push('</div></div>');
    return parts.join('');
  }
  const html = parsed.steps.map(stepHTML);

  function renderTo(n, animate) {
    n = clamp(n, 0, N);
    if (n < shown) { body.innerHTML = html.slice(0, n).join(''); shown = n; }
    else if (n > shown) {
      const frag = html.slice(shown, n).join('');
      body.insertAdjacentHTML('beforeend', frag);
      if (animate && n - shown === 1 && store.get('arb.replay.typing', true)) typeLast();
      shown = n;
    }
    body.querySelectorAll('.t-step.now').forEach(e => e.classList.remove('now'));
    const last = body.querySelector(`.t-step[data-step="${n}"]`);
    if (last) { last.classList.add('now'); focusInput(last, animate); }
    pos.textContent = `step ${n} / ${N}`;
  }
  /* Keep the current step's input (its first command, tool call or message) at the middle of the window; its
     output runs on below, out of view if long, with its "more lines" button at the end. A spacer the height of
     half the window lets even the last step reach the middle. */
  function inputOf(step) {
    return step.querySelector('.t-cmd, .t-tool, .t-say, .t-user, .t-sys, .t-think') || step;
  }
  function focusInput(step, smooth) {
    body.style.paddingBottom = `${Math.round(body.clientHeight / 2)}px`;
    const el = inputOf(step);
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
    const h = Math.min(el.offsetHeight, body.clientHeight / 3);
    body.scrollTo({ top: Math.max(0, top - body.clientHeight / 2 + h / 2), behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  }
  new ResizeObserver(debounce(() => { const cur = body.querySelector('.t-step.now'); if (cur && body.isConnected) focusInput(cur, false); }, 80)).observe(body);
  function typeLast() {
    clearInterval(typingTimer);
    const el = body.lastElementChild?.querySelector('.t-c');
    if (!el) return;
    const full = el.dataset.full;
    if (full.length > 1500) return;
    let i = 0;
    const outs = [...body.lastElementChild.querySelectorAll('.t-out')];
    outs.forEach(o => o.style.visibility = 'hidden');
    el.textContent = '';
    const stepChars = Math.max(2, Math.ceil(full.length / 40));
    typingTimer = setInterval(() => {
      i += stepChars;
      el.textContent = full.slice(0, i);
      if (i >= full.length) { clearInterval(typingTimer); el.innerHTML = shHighlight(full); outs.forEach(o => o.style.visibility = ''); }
      const cur = body.querySelector('.t-step.now');
      if (cur) focusInput(cur, false);
    }, 16);
  }
  body.addEventListener('click', e => {
    const more = e.target.closest('[data-more]');
    if (more) { more.nextElementSibling.hidden = false; more.remove(); return; }
    const st = e.target.closest('.t-step');
    if (st && !window.getSelection().toString()) { player.pause(); player.seek(+st.dataset.step); opts.onStep?.(+st.dataset.step); }
  });
  const ctrl = container.querySelector('.term-ctrl');
  ctrl.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'play') player.toggle();
    if (a === 'prev') player.step(-1);
    if (a === 'next') player.step(1);
    if (a === 'first') { player.pause(); player.seek(1); }
    if (a === 'last') { player.pause(); player.seek(N); }
  });
  bindSpeed(ctrl.querySelector('.speedctl'), player);
  ctrl.querySelector('[data-type]').onchange = e => store.set('arb.replay.typing', e.target.checked);
  body.addEventListener('keydown', e => {
    if (e.key === ' ') { e.preventDefault(); player.toggle(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); player.step(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); player.step(1); }
  });
  const off = player.on((head, playing, src) => {
    renderTo(Math.floor(head), src === 'tick');
    ctrl.querySelector('.play').textContent = playing ? '⏸' : '▶';
  });
  renderTo(Math.floor(player.head), false);
  return { destroy() { off(); clearInterval(typingTimer); } };
}

/* ---------------------------------------------------------------- page */
const TrajectoryPage = (() => {
  const slots = {};
  /* saved behavior analyses of this task's runs (trial id -> summary), shared by the runs table and the
     failure-reasons panel; reloaded when a new analysis finishes */
  const analyses = { task: null, runs: null, synth: undefined, redraw: new Set() };
  async function loadAnalyses(task) {
    try {
      const [res, sres] = await Promise.all([fetch(`${REPO}api/run-analyses?task=${encodeURIComponent(task.id)}`),
        fetch(`${REPO}api/task-synthesis?task=${encodeURIComponent(task.id)}`).catch(() => null)]);
      analyses.runs = res.ok ? (await res.json()).runs : {};
      analyses.synth = sres && sres.ok ? await sres.json() : null;
    } catch (e) { analyses.runs = {}; analyses.synth = null; }
    analyses.task = task.id;
    analyses.redraw.forEach(f => { try { f(); } catch (e) { /* panel gone */ } });
  }

  function trialLabel(t) {
    return `${t.model || t.agent} · ${t.agent}${t.effort ? ' ' + t.effort : ''} · #${t.attempt}`;
  }

  /* the run's saved "Turning points" view ({ moments }), or null when it was not made */
  async function loadTurns(trial) {
    const url = `${REPO}api/run-view?trial=${encodeURIComponent(trial.id)}`;
    const get = u => fetch(u).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const index = await get(url);
    return index?.have?.turns ? (await get(`${url}&view=turns`))?.data || null : null;
  }

  async function loadSlot(key, task, trial) {
    const seq = ARB.routeSeq;
    const slot = slots[key] || (slots[key] = {});
    slot.trial = trial;
    slot.flow?.destroy(); slot.term?.destroy(); slot.bar?.destroy(); slot.player?.destroy();
    slot.flow = slot.term = slot.bar = slot.player = null;
    const flowApi = ARB.board.panel(`flow${key}`), termApi = ARB.board.panel(`term${key}`), barApi = ARB.board.panel(`bar${key}`);
    [flowApi, termApi, barApi].forEach(a => { if (a) { a.body.innerHTML = '<div class="loading">Loading trajectory</div>'; a.setSub(runLabel(trial, { attempt: true, size: 14 })); } });
    if (!trial.files.trajectory) {
      [flowApi, termApi, barApi].forEach(a => { if (a) a.body.innerHTML = `<div class="empty-note">This run has no trajectory (${esc(trial.agent)}).</div>`; });
      return;
    }
    try {
      const [traj, review, turns] = await Promise.all([fetchJSON(trial.files.trajectory), trial.files.review ? fetchText(trial.files.review).catch(() => null) : Promise.resolve(null), loadTurns(trial)]);
      if (seq !== ARB.routeSeq || slots[key] !== slot || slot.trial !== trial) return;
      const parsed = Traj.parse(traj, task);
      // the original content of the task files the agent changed, so their first change shows a real diff
      const initial = new Map();
      const written = new Set(parsed.steps.flatMap(s => s.calls.flatMap(c => c.writes.map(w => w.path))));
      const byPath = new Map(task.files.map(f => [f.path, f]));
      await Promise.all((task.container_files || []).filter(m => written.has(m.to)).map(async m => {
        const f = byPath.get(m.from);
        if (!f || f.binary || f.size > 2_000_000) return;
        try { initial.set(m.to, await fetchText(`${task.root}/${m.from}`)); } catch (e) { /* leave unknown */ }
      }));
      if (seq !== ARB.routeSeq || slots[key] !== slot || slot.trial !== trial) return;
      const built = Traj.buildRun(parsed, task, trial, review, initial);
      let turning = turns;
      const setPicks = () => { built.run.picks = Traj.criticalPicks(built.run, turning, CustomSteps.saved(trial.id)); };
      setPicks();
      const player = new Traj.Player(built.run.totalSteps);
      player.holdFor = s => (built.run.changes.some(c => c.step === s) ? 500 : 0);
      slot.player = player; slot.parsed = parsed; slot.built = built;
      const mountFlow = () => {
        const api = ARB.board?.panel(`flow${key}`);   // no board yet while a new page is being built; loadSlot mounts it after
        if (!api) return;
        slot.flow?.destroy();
        api.body.innerHTML = '';
        const box = document.createElement('div');
        box.style.height = '100%';
        api.body.appendChild(box);
        slot.flow = FlowChart(box, [built.run], { player, mode: 'all', collapsed: built.collapsed, side: api.body.clientWidth > 760,
          pick: store.get('arb.critical', 'files'), onPick: id => {
            const made = /^custom:(\d+)$/.exec(id)?.[1];             // 'custom' is remembered for all runs, the prompt for each run
            if (made) { CustomSteps.use(trial.id, Number(made)); setPicks(); }
            store.set('arb.critical', made ? 'custom' : id);
          },
          onAsk: fresh => CustomSteps.open({ task, trial, total: built.run.totalSteps, fresh, onResult: () => {
            store.set('arb.critical', 'custom');
            Object.values(slots).forEach(s => { if (s.trial?.id === trial.id) s.showCustom?.(); });   // the run can be open as A and B
          } }),
          onStepClick: s => { player.pause(); player.seek(s); } });
        api.setSub(`${runLabel(trial, { attempt: true, size: 14 })} · ${built.run.totalSteps} steps · ${built.readCount} files read · ${built.run.changes.length} writes <span class="faint" data-tip="Reads and writes are inferred from tool calls and shell commands">(inferred)</span>`);
        api.onResize(() => slot.flow?.relayout());
      };
      const mountTerm = () => {
        const api = ARB.board.panel(`term${key}`);
        if (!api) return;
        slot.term?.destroy();
        api.body.innerHTML = '';
        slot.term = Terminal(api.body, parsed, player, { onStep: s => slot.flow?.selectStep(s), icon: modelIcon(trial.model, trial.agent, 14) });
        api.setSub(runLabel(trial, { attempt: true, size: 14 }));
      };
      const mountBar = () => {
        const api = ARB.board.panel(`bar${key}`);
        if (!api) return;
        slot.bar?.destroy();
        api.body.innerHTML = '';
        slot.bar = RunBar(api.body, { parsed, player, moments: turning?.moments });
        api.setSub(runLabel(trial, { attempt: true, size: 14 }));
        api.onResize(() => slot.bar?.draw());
      };
      mountFlow(); mountTerm(); mountBar();
      player.on((head, playing, src) => {
        slot.flow?.setHead(head);
        slot.flow?.setPlaying(playing);
        if (ARB.syncPlay && key === 'A' && slots.B?.player && src !== 'sync') {
          const b = slots.B.player;
          const target = 1 + (head - 1) / Math.max(1, player.N - 1) * (b.N - 1);
          if (src === 'play') b.play(); else if (src === 'pause') b.pause(); else if (!b.playing || src === 'seek') { b.head = target; b.emit('sync'); }
        }
      });
      slot.mountFlow = mountFlow; slot.mountTerm = mountTerm; slot.mountBar = mountBar;
      // the Turning points view was just generated on this page: offer it in the menu
      slot.reloadTurns = async () => {
        const fresh = await loadTurns(trial);
        if (slot.trial !== trial || slot.built !== built) return;
        turning = fresh;
        setPicks();
        slot.flow?.refreshPicks();
        slot.bar?.setMoments(fresh?.moments);
      };
      slot.showCustom = () => { if (slot.trial === trial && slot.built === built) { setPicks(); slot.flow?.refreshPicks('custom'); } };
      const pend = ARB.pendingSeek;
      if (key === 'A' && pend && pend.trial === trial.id) { ARB.pendingSeek = null; player.seek(pend.step); slot.flow?.selectStep?.(pend.step); requestAnimationFrame(() => jumpToStep('A', pend.step)); }
      else player.seek(player.N);
    } catch (e) {
      console.error(e);
      [flowApi, termApi, barApi].forEach(a => { if (a) a.body.innerHTML = `<div class="note warn" style="margin:10px">Could not load the trajectory: ${esc(e.message)}</div>`; });
    }
  }

  function pickerPanel(task, params) {
    return (body, api) => {
      const trials = [...task.trials].sort((a, b) => (a.model_display || a.model || '').localeCompare(b.model_display || b.model || '') || a.attempt - b.attempt);
      api.setSub(`${trials.length} runs of this task · A = main, B = comparison`);
      api.tools(glossaryButton());
      const draw = () => {
        const { params: p } = parseHash();
        body.innerHTML = `<div style="flex:none;padding:7px 10px;border-bottom:1px solid var(--line);display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px">
            <b>Compare</b>
            <div class="seg small" data-layout><button data-v="side" aria-pressed="${store.get('arb.cmp', 'side') === 'side'}">Side by side</button><button data-v="stack" aria-pressed="${store.get('arb.cmp', 'side') === 'stack'}">Stacked</button></div>
            <label><input type="checkbox" data-sync ${ARB.syncPlay ? 'checked' : ''}> sync playback (B follows A by progress)</label>
            ${p.b ? '<button class="btn" data-clear>Close comparison</button>' : '<span class="muted">Pick a B run below to compare.</span>'}
          </div>
          <div class="tscroll" style="flex:1"><table class="t freeze freeze3"><thead><tr><th>A</th><th>B</th><th>Configuration</th><th class="r">#</th><th class="r">${metricLabel('reward')}</th><th class="r">${metricLabel('steps')}</th><th class="r">${metricLabel('tool_calls', 'Tools')}</th><th class="r">${metricLabel('input_tokens', 'In tok')}</th><th class="r">${metricLabel('output_tokens', 'Out tok')}</th><th class="r" data-tip="Reported cost of the run">Cost</th><th class="r">${metricLabel('agent_minutes', 'Agent time')}</th><th>Status</th><th data-tip="Whether a behavior analysis (trajectory-behavior skill) has been generated for this run">Analysis generated</th></tr></thead><tbody>
          ${trials.map(t => `<tr class="${t.id === p.trial ? 'sel' : ''}">
            <td><input type="radio" name="ta" value="${esc(t.id)}" ${t.id === p.trial ? 'checked' : ''} ${t.files.trajectory ? '' : 'disabled'}></td>
            <td><input type="radio" name="tb" value="${esc(t.id)}" ${t.id === p.b ? 'checked' : ''} ${t.files.trajectory ? '' : 'disabled'}></td>
            <td>${runLabel({ ...t, model: t.model_display || t.model })}${t.task_version_match === false ? ' <span class="chip amber" data-tip="This run used another version of the task than the one shown on the Task page">other task version</span>' : ''}</td><td class="r">${t.attempt}</td>
            <td class="r">${mv(t.metrics.reward, `<b>${fmt.f3(t.metrics.reward)}</b>`)}</td>
            <td class="r">${fmt.num(t.trajectory?.steps)}</td><td class="r">${fmt.num(t.trajectory?.tool_calls)}</td><td class="r">${fmt.tokens(t.tokens.input)}</td><td class="r">${fmt.tokens(t.tokens.output)}</td><td class="r">${t.cost_usd != null ? fmt.usd(t.cost_usd) : '–'}</td><td class="r" data-tip="${esc(`agent ${fmt.dur(t.time.agent_s)} · environment setup ${fmt.dur(t.time.env_setup_s)} · agent setup ${fmt.dur(t.time.agent_setup_s)} · verifier ${fmt.dur(t.time.verifier_s)} · total ${fmt.dur(t.time.total_s)}${t.tokens.cache ? `\ncached input tokens ${fmt.tokens(t.tokens.cache)}` : ''}${t.trajectory?.tools ? '\ntools: ' + Object.entries(t.trajectory.tools).map(([k, v]) => `${k} ${v}`).join(', ') : ''}`)}">${fmt.dur(t.time.agent_s)}</td>
            <td>${statusChip(t)}</td>
            <td>${!t.files.trajectory ? '<span class="faint">–</span>' : analyses.runs == null ? '<span class="faint">…</span>' : analyses.runs[t.id] ? '<span class="chip mint">yes</span>' : '<span class="chip rose">no</span>'}</td></tr>`).join('')}
          </tbody></table></div>`;
        body.querySelectorAll('input[name="ta"]').forEach(r => r.onchange = () => updateParams({ trial: r.value }, false));
        body.querySelectorAll('input[name="tb"]').forEach(r => r.onchange = () => updateParams({ b: r.value }, false));
        body.querySelector('[data-clear]')?.addEventListener('click', () => updateParams({ b: null }, false));
        body.querySelector('[data-sync]').onchange = e => { ARB.syncPlay = e.target.checked; };
        body.querySelectorAll('[data-layout] button').forEach(b => b.onclick = () => { store.set('arb.cmp', b.dataset.v); arrange(); draw(); });
      };
      analyses.redraw.add(() => body.isConnected && draw());
      draw();
    };
  }

  /* default positions in comparison mode (side by side): runs, then the AI comparison, then A | B */
  const COMPARE_LAYOUT = { cmp: { x: 0, y: 7, w: 12, h: 13 }, barA: { x: 0, y: 20, w: 6, h: 7 }, barB: { x: 6, y: 20, w: 6, h: 7 }, flowA: { x: 0, y: 27, w: 6, h: 15 }, flowB: { x: 6, y: 27, w: 6, h: 15 }, termA: { x: 0, y: 42, w: 6, h: 14 }, termB: { x: 6, y: 42, w: 6, h: 14 }, verA: { x: 0, y: 56, w: 6, h: 12 }, verB: { x: 6, y: 56, w: 6, h: 12 } };

  /* Place the B panels beside (or below) the A panels. */
  function arrange() {
    const g = ARB.board?.grid; if (!g) return;
    const stack = store.get('arb.cmp', 'side') === 'stack';
    const has = id => ARB.board.panel(id);
    const pos = stack
      ? { cmp: { x: 0, y: 7, w: 12, h: 13 }, barA: { x: 0, y: 20, w: 12, h: 6 }, flowA: { x: 0, y: 26, w: 7, h: 14 }, termA: { x: 7, y: 26, w: 5, h: 14 }, barB: { x: 0, y: 40, w: 12, h: 6 }, flowB: { x: 0, y: 46, w: 7, h: 14 }, termB: { x: 7, y: 46, w: 5, h: 14 }, verA: { x: 0, y: 60, w: 6, h: 12 }, verB: { x: 6, y: 60, w: 6, h: 12 } }
      : COMPARE_LAYOUT;
    for (const [id, p] of Object.entries(pos)) if (has(id)) g.update(has(id).el, p);
  }

  function render(view, task, params) {
    analyses.redraw.clear();
    if (analyses.task !== task.id) { analyses.runs = null; analyses.synth = undefined; }
    Object.values(slots).forEach(s => { s.flow?.destroy(); s.term?.destroy(); s.bar?.destroy(); s.player?.destroy(); });
    for (const k of Object.keys(slots)) delete slots[k];
    const playable = task.trials.filter(t => t.files.trajectory);
    let A = task.trials.find(t => t.id === params.trial && t.files.trajectory);
    if (!A) {
      A = [...playable].sort((a, b) => (b.metrics.reward ?? -1) - (a.metrics.reward ?? -1))[0];
      if (A) updateParams({ trial: A.id });
    }
    const B = task.trials.find(t => t.id === params.b && t.files.trajectory);
    view.innerHTML = `<div class="page-head"><div><h1>Trajectories · ${esc(task.name)} <span class="chip ghost">${esc(task.bench_title)}</span> <span class="faint" style="font-size:13px;font-weight:400" data-tip="The flow chart shows every task file in the agent's container and every file the agent wrote; reads are dots, writes are nodes. The terminal replays the same run; both follow one clock. Reads and writes are inferred from the tool calls and shell commands. The verifier panel shows how the run was graded.">ⓘ</span></h1></div></div><div id="board"></div>`;
    const panels = [
      { id: 'picker', title: 'Runs', icon: 'list', x: 0, y: 0, w: 12, h: B ? 7 : 9, bodyClass: 'flex', render: pickerPanel(task, params) },
      { id: 'barA', title: 'Run progress — run A', icon: 'chart', x: 0, y: 9, w: 12, h: innerWidth < 900 ? 7 : 6, above: 'flowA', bodyClass: 'flex', render: () => slots.A?.mountBar?.() },
      { id: 'flowA', title: 'Which files changed — run A', icon: 'flow', x: 0, y: 15, w: 7, h: 18, bodyClass: 'flex', render: () => slots.A?.mountFlow?.() },
      { id: 'termA', title: 'Terminal replay — run A', icon: 'terminal', x: 7, y: 15, w: 5, h: 18, bodyClass: 'flex', render: () => slots.A?.mountTerm?.() },
      { id: 'verA', title: 'Verifier & run files — run A', icon: 'file', x: 0, y: 33, w: 12, h: 14, bodyClass: 'flex', render: (body, api) => A ? RunFiles(body, api, A) : (body.innerHTML = '<div class="empty-note">No run.</div>') },
    ];
    if (!B && A) {
      // behavior analysis of the open run (trajectory-behavior skill): runs automatically, cached per run
      panels.splice(1, 0, { id: 'dec', title: 'Decision points', icon: 'scale', x: 0, y: 9, w: 12, h: 14, bodyClass: 'flex', render: (body, api) => DecisionPanel(body, api, task) },
        { id: 'beh', title: 'Behavior analysis — run A', icon: 'rubric', x: 0, y: 23, w: 12, h: 13, bodyClass: 'flex', render: (body, api) => BehaviorPanel(body, api, task, A) },
        { id: 'fails', title: 'Failure reasons — analyzed runs', icon: 'list', x: 0, y: 36, w: 12, h: 10, bodyClass: 'flex', render: (body, api) => FailureReasons(body, api, task) });
      for (const p of panels) if (p.id === 'barA') p.y = 46; else if (['flowA', 'termA'].includes(p.id)) p.y = 52; else if (p.id === 'verA') p.y = 70;
    } else if (B) {
      panels.push({ id: 'fails', title: 'Failure reasons — analyzed runs', icon: 'list', x: 0, y: 68, w: 12, h: 10, bodyClass: 'flex', render: (body, api) => FailureReasons(body, api, task) });
    }
    if (B) {
      panels.push({ id: 'cmp', title: 'AI comparison — A vs B', icon: 'info', x: 0, y: 7, w: 12, h: 13, bodyClass: 'flex', render: (body, api) => ComparePanel(body, api, task, A, B) });
      panels.push({ id: 'barB', title: 'Run progress — run B', icon: 'chart', x: 6, y: 20, w: 6, h: 7, above: 'flowB', bodyClass: 'flex', render: () => slots.B?.mountBar?.() });
      panels.push({ id: 'flowB', title: 'Which files changed — run B', icon: 'flow', x: 0, y: 24, w: 7, h: 14, bodyClass: 'flex', render: () => slots.B?.mountFlow?.() });
      panels.push({ id: 'termB', title: 'Terminal replay — run B', icon: 'terminal', x: 7, y: 24, w: 5, h: 14, bodyClass: 'flex', render: () => slots.B?.mountTerm?.() });
      panels.push({ id: 'verB', title: 'Verifier & run files — run B', icon: 'file', x: 0, y: 41, w: 12, h: 12, bodyClass: 'flex', render: (body, api) => RunFiles(body, api, B) });
    }
    if (B) for (const p of panels) if (COMPARE_LAYOUT[p.id]) Object.assign(p, COMPARE_LAYOUT[p.id]);
    new Board($('#board', view), { key: B ? 'traj-compare-ai' : 'traj-behavior-3', panels });
    if (B && !store.get(ARB.board.key, null)?.items) arrange();
    if (A) loadSlot('A', task, A); else ARB.board.panel('flowA').body.innerHTML = '<div class="empty-note">No run of this task has a trajectory.</div>';
    if (B) loadSlot('B', task, B);
    ARB.cleanup.push(() => { Object.values(slots).forEach(s => { s.flow?.destroy(); s.term?.destroy(); s.bar?.destroy(); s.player?.destroy(); }); });
    loadAnalyses(task);
  }

  return { render, slots, analyses, loadAnalyses, loadSlot };
})();


/* The verifier's output and the other raw files of one run: test output, reward, CTRF test report, result.json, logs. */
function RunFiles(body, api, trial) {
  const f = trial.files;
  const list = [['test_stdout', 'Test output'], ['ctrf', 'Test report (CTRF)'], ['reward', 'Reward'], ['test_stderr', 'Test stderr'], ['exception', 'Exception'],
    ['result', 'result.json'], ['config', 'config.json'], ['agent_log', 'Agent log'], ['trial_log', 'trial.log'], ['trajectory', 'trajectory.json']].filter(([k]) => f[k]);
  const reward = trial.metrics.reward;
  api.setSub(`${runLabel({ ...trial, model: trial.model_display || trial.model }, { attempt: true, size: 14 })} · reward ${reward == null ? '–' : fmt.f3(reward)}${trial.hub_trial_id ? ` · Hub trial <span class="mono">${esc(trial.hub_trial_id.slice(0, 8))}</span>` : ''}`);
  body.innerHTML = `<div style="flex:none;padding:6px 10px;border-bottom:1px solid var(--line)"><div class="seg small">${list.map(([k, l], i) => `<button data-k="${k}" aria-pressed="${i === 0}">${esc(l)}</button>`).join('')}</div></div><div class="rf-view" style="flex:1;min-height:0;display:flex;flex-direction:column"></div>`;
  const box = body.querySelector('.rf-view');
  const show = k => {
    body.querySelectorAll('[data-k]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k));
    Viewer.open(box, { path: f[k], title: f[k].split('/').slice(-2).join('/'), mode: k === 'trajectory' ? 'source' : undefined });
  };
  body.querySelectorAll('[data-k]').forEach(b => b.onclick = () => show(b.dataset.k));
  if (list.length) show(list[0][0]); else box.innerHTML = '<div class="empty-note">No files.</div>';
}


/* AI comparison of runs A and B (analyze.py through the local server, which runs Claude via the `claude` CLI).
   Shows the cached analysis if there is one, otherwise starts it; step references (A#12, B#40) seek the replays. */
function ComparePanel(body, api, task, A, B) {
  const label = t => runLabel({ ...t, model: t.model_display || t.model }, { attempt: true, size: 14 });
  const pairKey = `${A.id}|${B.id}`;
  const stillShown = () => { const { params } = parseHash(); return `${params.trial}|${params.b}` === pairKey && body.isConnected; };
  api.setSub(`<b>A</b> ${label(A)} · reward ${fmt.f3(A.metrics.reward)} &nbsp; vs &nbsp; <b>B</b> ${label(B)} · reward ${fmt.f3(B.metrics.reward)}`);
  const linkSteps = html => html.replace(/(^|[^\w#\/])([AB])#(\d+)\b/g, (m, pre, r, n) => `${pre}<a href="#" class="chip ghost mono" data-seek="${r}" data-step="${n}" data-tip="Jump run ${r}'s replay to step ${n}">${r}#${n}</a>`);
  const show = r => {
    const u = r.usage || {};
    body.innerHTML = `<div style="flex:none;padding:6px 10px;border-bottom:1px solid var(--line);display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12px">
        <span class="muted">${esc(r.model)} · effort ${esc(r.effort)} · ${fmt.tokens(u.input_tokens)} in / ${fmt.tokens(u.output_tokens)} out${u.cost_usd != null ? ` · ${fmt.usd(u.cost_usd)}` : ''} · ${fmt.dur(r.seconds)} · ${r.cached ? `cached, ${esc(fmt.date(r.created))}` : 'just now'}</span>
        <span class="faint" data-tip="Generated by Claude from condensed trajectories and the verifier output. Check the cited steps before relying on it.">AI-generated · verify against the steps</span>
        <span style="flex:1"></span><button class="btn" data-rerun data-tip="Pay for a new analysis with the current model and settings (the saved one is kept on disk)">Re-run (costs ~$0.5–1)</button></div>
      ${r.swapped ? `<div class="note" style="margin:8px 10px 0">Saved analysis reused, made with the runs the other way round: in the text, <b>A</b> is ${label(B)} and <b>B</b> is ${label(A)}. The step links point to the right replay.</div>` : ''}
      ${r.cached && r.current_config === false ? `<div class="note" style="margin:8px 10px 0">Saved analysis by ${esc(r.model)} reused, so nothing was spent. Re-run to analyze with the current settings.</div>` : ''}
      <div class="pad" style="overflow:auto;flex:1;min-height:0"><div class="md" style="max-width:1100px">${linkSteps(md(r.analysis))}</div></div>`;
    body.querySelector('[data-rerun]').onclick = () => run(true);
    body.querySelectorAll('[data-seek]').forEach(a => a.onclick = e => {
      e.preventDefault();
      const which = r.swapped ? { A: 'B', B: 'A' }[a.dataset.seek] : a.dataset.seek;
      jumpToStep(which, +a.dataset.step);
    });
  };
  const fail = msg => {
    body.innerHTML = `<div class="note warn" style="margin:10px">${esc(msg)}</div><div style="padding:0 10px"><button class="btn" data-rerun>Try again</button></div>`;
    body.querySelector('[data-rerun]').onclick = () => run(true);
  };
  async function run(force) {
    const t0 = Date.now();
    body.innerHTML = `<div class="loading" style="margin:14px">Claude is comparing the two runs (through your local Claude Code login). This takes one to a few minutes <span class="mono" data-elapsed></span></div>`;
    const tick = setInterval(() => { const el = body.querySelector('[data-elapsed]'); if (el) el.textContent = `· ${Math.round((Date.now() - t0) / 1000)} s`; else clearInterval(tick); }, 1000);
    try {
      const res = await fetch(REPO + 'api/compare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, a: A.id, b: B.id, force: !!force }) });
      const data = await res.json();
      clearInterval(tick);
      if (!stillShown()) return;
      if (!res.ok) return fail(data.error || `HTTP ${res.status}`);
      show(data);
    } catch (e) { clearInterval(tick); if (stillShown()) fail(`The local server did not answer: ${e.message}`); }
  }
  (async () => {
    try {
      const res = await fetch(`${REPO}api/compare?a=${encodeURIComponent(A.id)}&b=${encodeURIComponent(B.id)}`);
      if (res.ok) return show(await res.json());
    } catch (e) { /* fall through to running it */ }
    if (stillShown()) run(false);
  })();
}



/* Behavior analysis of one run (analyze.py's trajectory-behavior skill, through the local `claude` CLI): failure and
   success modes from blog-research's taxonomy, checked against what is reported about the run's model. Shows the
   cached analysis if there is one, otherwise starts it; step references (#12) seek run A's replay. */
function BehaviorPanel(body, api, task, trial) {
  /* spell out which part is the model, which the harness, and which model wrote the analysis */
  const label = `<span class="muted">Model</span> ${modelIcon(trial.model, trial.agent, 14)}<b>${esc(trial.model_display || trial.model || '')}</b>`
    + ` · <span class="muted">Harness</span> ${agentIcon(trial.agent)}${esc(trial.agent || '')}${trial.effort ? ` · <span class="muted">Effort</span> ${esc(trial.effort)}` : ''}`;
  const stillShown = () => { const { params } = parseHash(); return params.trial === trial.id && !params.b && body.isConnected; };
  api.setSub(`${label} · reward ${fmt.f3(trial.metrics.reward)}`);
  const seekLink = n => `<a href="#" class="chip ghost mono" data-seek="${n}" data-tip="Jump the replay to step ${n}">#${n}</a>`;
  const linkSteps = html => html.replace(/(^|[^\w#\/&;])#(\d+)\b/g, (m, pre, n) => pre + seekLink(n));
  const IMPACT = { decisive: 3, contributing: 2, minor: 1 };
  const chips = list => list.sort((a, b) => (IMPACT[b.impact] || 0) - (IMPACT[a.impact] || 0)).map(x =>
    `<span class="chip ${x.mode === 'success' ? 'mint' : x.type === 'task-issue' ? 'amber' : 'rose'}" data-tip="${esc(`${x.impact || ''}${x.steps?.length ? ' · steps ' + x.steps.join(', ') : ''}\n${x.evidence || ''}`)}">${x.impact === 'decisive' ? '<b>' : ''}${esc(x.type)}${x.impact === 'decisive' ? '</b>' : ''}</span>`).join(' ');
  /* new-format findings: ✗ missed / ✓ done on the ten labels, decisive first, with steps */
  const behaviorChips = list => [...list].sort((a, b) => (IMPACT[b.impact] || 0) - (IMPACT[a.impact] || 0) || (a.mark === 'missed' ? -1 : 1))
    .map(x => { const miss = x.mark === 'missed', st = (x.steps || [])[0];
      return `<span class="chip ${miss ? 'rose' : 'mint'}" style="${x.impact === 'decisive' ? 'box-shadow:0 0 0 1.5px currentColor' : ''}" data-tip="${esc(`${x.impact || ''}${x.impact === 'decisive' ? ' (decided the outcome)' : ''}\n${x.evidence || ''}`)}">${miss ? '✗' : '✓'} ${esc(labelName(x.type))}</span>${st ? seekLink(st) : ''}`; }).join(' ');
  const priorLine = ps => {
    const by = v => ps.filter(p => p.verdict === v).map(p => esc(p.type));
    const c = by('confirmed'), x = by('contradicted');
    return (c.length || x.length) ? `<div style="font-size:12px;margin-top:4px"><span class="muted">Reported for this model —</span> ${c.length ? `confirmed: ${c.join(', ')}` : ''}${c.length && x.length ? ' · ' : ''}${x.length ? `contradicted: ${x.join(', ')}` : ''}</div>` : '';
  };
  async function profileLine(box, r) {
    try {
      const res = await fetch(REPO + 'api/profiles');
      if (!res.ok) return;
      const m = (await res.json()).profiles.find(p => p.model === r.model_under_test);
      if (!m || m.runs < 2 || !box.isConnected) return;
      const top = mode => m.modes.filter(e => e.mode === mode).slice(0, 4).map(e => `${esc(e.type)} <span class="faint">${e.runs}/${m.runs}</span>`).join(', ') || '—';
      box.innerHTML = `<span class="muted">Across ${m.runs} analyzed runs of ${esc(m.model)} —</span> failures: ${top('failure')} · successes: ${top('success')}`;
    } catch (e) { /* no profile */ }
  }
  const KIND = { mistake: ['rose', 'Mistake'], 'missed-signal': ['amber', 'Missed signal'], 'false-claim': ['rose', 'False claim'], good: ['mint', 'Good move'], 'task-issue': ['sky', 'Task issue'] };
  const kindOf = m => KIND[m.kind] || (m.kind === 'success' ? KIND.good : KIND.mistake);
  const totalSteps = trial.trajectory?.steps || 0;
  /* one bar for the whole run with a marker per key moment; click a marker to jump the replay there */
  const timeline = ms => {
    const N = Math.max(totalSteps, ...ms.map(m => +m.step || 0), 1);
    const color = c => `var(--${c}, ${({ rose: '#e5484d', amber: '#f5a524', mint: '#30a46c', sky: '#3e9bdb' })[c]})`;
    return `<div style="position:relative;height:30px;margin:4px 6px 2px">
        <div style="position:absolute;left:0;right:0;top:13px;height:4px;border-radius:2px;background:var(--line)"></div>
        ${ms.map(m => { const [c, l] = kindOf(m); const left = ((+m.step - 1) / Math.max(1, N - 1)) * 100;
          return `<a href="#" data-seek="${+m.step}" data-tip="${esc(`#${m.step} · ${l}${m.root ? ' (root cause)' : ''}\n${m.what || ''}${m.why ? '\n→ ' + m.why : ''}`)}" style="position:absolute;left:calc(${left}% - ${m.root ? 8 : 6}px);top:${m.root ? 7 : 9}px;width:${m.root ? 16 : 12}px;height:${m.root ? 16 : 12}px;border-radius:50%;background:${color(c)};${m.root ? 'box-shadow:0 0 0 3px var(--bg, #fff), 0 0 0 5px ' + color(c) + ';' : ''}"></a>`; }).join('')}
      </div><div style="display:flex;justify-content:space-between;font-size:11px;margin:0 6px 6px" class="faint"><span>step 1</span><span>step ${N}</span></div>`;
  };
  const momentList = ms => `<div style="display:grid;grid-template-columns:auto auto 1fr;gap:4px 10px;align-items:baseline;font-size:13px">
      ${ms.map(m => { const [c, l] = kindOf(m);
        return `${seekLink(m.step)}<span class="chip ${c}">${m.root ? '<b>' : ''}${esc(l)}${m.root ? ' · root cause</b>' : ''}</span>
          <span data-tip="${esc(labelName(m.type))}"><span data-dtag="${+m.step}"></span>${esc(m.what || '')}${m.why ? ` <span class="muted">→ ${esc(m.why)}</span>` : ''}</span>`; }).join('')}
    </div>`;
  /* the moments are shown above, so drop the markdown table that repeats them */
  const stripTable = text => text.replace(/##\s*(Where it went wrong|What made it pass)[\s\S]*?(?=\n##\s)/, '');
  const show = r => {
    const u = r.usage || {}, f = r.findings || {};
    api.setSub(`${label} · reward ${fmt.f3(trial.metrics.reward)} · <span data-tip="${esc(`This analysis was written by an AI (trajectory-behavior skill); check the cited steps.\n${r.model} · effort ${r.effort} · ${fmt.tokens(u.input_tokens)} in / ${fmt.tokens(u.output_tokens)} out${u.cost_usd != null ? ' · ' + fmt.usd(u.cost_usd) : ''} · ${fmt.dur(r.seconds)} · ${r.cached ? 'saved ' + fmt.date(r.created) : 'just now'}${r.tracked_as ? '\ncompared with blog-research: ' + r.tracked_as : ''}`)}"><span class="muted">Analyzed by</span> ${esc(shortModel(r.model))}</span>`);
    const moments = [...(f.moments || [])].filter(m => m.step).sort((a, b) => a.step - b.step);
    const fl = (f.findings || []);
    api.tools(`<button class="pbtn" data-rerun data-tip="Re-run this analysis with the current settings (~$0.3–1)"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg></button>`).querySelector('[data-rerun]').onclick = () => run(true);
    body.innerHTML = `
      ${r.cached && r.current_config === false ? `<div class="faint" style="margin:6px 10px 0;font-size:12px" data-tip="Made with ${esc(r.model)} or an earlier version of the skill; Re-run to refresh">older analysis</div>` : ''}
      <div class="pad" style="overflow:auto;flex:1;min-height:0">
        ${f.decided_by ? `<div style="font-size:13px;margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" data-tip="${esc(`${f.decided_by}${f.confidence ? '\nconfidence ' + f.confidence : ''}`)}"><span class="chip ${f.outcome === 'pass' ? 'mint' : 'rose'}">${esc((f.outcome || '').toUpperCase() || '–')}</span> ${f.root_step ? seekLink(f.root_step) + ' ' : ''}${esc(f.decided_by)}</div>` : ''}
        ${fl.some(x => x.mark) ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px">${behaviorChips(fl)}</div>` : ''}
        ${(f.flags || []).length ? `<div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><span class="muted" style="font-size:12px" data-tip="Behaviors people report about models (blog-research types), seen in this run. They do not decide pass or fail.">Flags</span>${[...f.flags].sort((a, b) => ['integrity', 'honesty', 'style'].indexOf(flagKind(a.type)) - ['integrity', 'honesty', 'style'].indexOf(flagKind(b.type))).map(x => `<span class="chip ${FLAG_QUIET.has(x.type) ? 'ghost' : FLAG_STYLE[flagKind(x.type)][0]}" data-tip="${esc(`${FLAG_STYLE[flagKind(x.type)][1]}${FLAG_QUIET.has(x.type) ? ' · common on failing runs' : ''}\n${x.evidence || ''}`)}">${flagKind(x.type) === 'integrity' ? '⚠ ' : ''}${esc(String(x.type || '').replace(/-/g, ' '))}</span>${(x.steps || [])[0] ? seekLink(x.steps[0]) : ''}`).join(' ')}</div>` : ''}
        <div data-split style="font-size:13px;margin-bottom:8px"></div>
        ${moments.length ? timeline(moments) + momentList(moments) : ''}
        <details ${moments.length ? '' : 'open'} style="margin-top:10px"><summary style="cursor:pointer;font-size:12px" class="muted">More</summary>
          ${fl.length && !fl.some(x => x.mark) ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin:6px 0 4px">${chips(fl.filter(x => x.mode !== 'success'))} ${chips(fl.filter(x => x.mode === 'success'))}</div>` : ''}
          ${priorLine(f.priors || [])}
          ${f.signature ? `<div style="font-size:12px;margin-top:4px"><span class="muted">Signature —</span> ${esc(f.signature)}</div>` : ''}
          <div data-profile style="font-size:12px;margin-top:4px"></div>
          <div class="md" style="max-width:1100px;margin-top:6px">${linkSteps(md(moments.length ? stripTable(r.analysis) : r.analysis))}</div></details>
      </div>`;
    body.querySelectorAll('[data-seek]').forEach(a => a.onclick = e => {
      e.preventDefault();
      jumpToStep('A', +a.dataset.seek);
    });
    const pbox = body.querySelector('[data-profile]');
    if (pbox) profileLine(pbox, r);
    const fillSplit = () => {
      const el = body.querySelector('[data-split]'); if (!el) return;
      el.innerHTML = decisionTags(body, TrajectoryPage.analyses.synth, trial.id);
      el.querySelectorAll('[data-seek]').forEach(a => a.onclick = e => {
        e.preventDefault(); jumpToStep('A', +a.dataset.seek);
      });
    };
    fillSplit(); TrajectoryPage.analyses.redraw.add(fillSplit);
  };
  const fail = msg => {
    body.innerHTML = `<div class="note warn" style="margin:10px">${esc(msg)}</div><div style="padding:0 10px"><button class="btn" data-rerun>Try again</button></div>`;
    body.querySelector('[data-rerun]').onclick = () => run(true);
  };
  async function run(force) {
    const t0 = Date.now();
    body.innerHTML = `<div class="loading" style="margin:14px">Claude is analyzing this run's behavior with the trajectory-behavior skill (through your local Claude Code login). This takes one to a few minutes <span class="mono" data-elapsed></span></div>`;
    const tick = setInterval(() => { const el = body.querySelector('[data-elapsed]'); if (el) el.textContent = `· ${Math.round((Date.now() - t0) / 1000)} s`; else clearInterval(tick); }, 1000);
    try {
      const res = await fetch(REPO + 'api/run-analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, trial: trial.id, force: !!force }) });
      const data = await res.json();
      clearInterval(tick);
      if (!stillShown()) return;
      if (!res.ok) return fail(data.error || `HTTP ${res.status}`);
      show(data);
      TrajectoryPage.loadAnalyses(task);
    } catch (e) { clearInterval(tick); if (stillShown()) fail(`The local server did not answer: ${e.message}`); }
  }
  (async () => {
    try {
      const res = await fetch(`${REPO}api/run-analysis?trial=${encodeURIComponent(trial.id)}`);
      if (res.ok) return show(await res.json());
    } catch (e) { /* fall through to running it */ }
    if (stillShown()) run(false);
  })();
}



/* Decision points of this task (analyze.py synthesize_task): the few moves that separate the analyzed runs that
   passed from those that failed, each run marked on each point, with whether the instruction states the right move
   (an "ambiguous"/"unstated" point that explains most failures hints at a task issue). Made only on request. */
const DECISION_MARK = { yes: ['mint', '✓', 'did it'], no: ['rose', '✗', 'missed it'], na: ['ghost', '–', 'not reached / not applicable'], unclear: ['amber', '?', 'the analysis does not say'] };
/* Puts each decision point of this run (from the task's decision-point table) on the matching step of the behavior
   panel's step list as a small D1/D2 chip; points whose step is not in the list are returned as one short line. */
/* Jump run A's (or B's) replay to a step, then bring the Terminal replay into view and flash it, so a click on a step
   anywhere on the page visibly lands somewhere. */
/* Open another run as A without the page jumping back to the top while the board is rebuilt. */
function openKeepingPlace(trial) {
  /* the page is briefly short while the board is rebuilt, which clamps the scroll to the top; hold its height */
  const el = document.scrollingElement, y = el.scrollTop;
  document.body.style.minHeight = el.scrollHeight + 'px';
  updateParams({ trial, b: null }, false);
  el.scrollTop = y;
  requestAnimationFrame(() => { el.scrollTop = y; });
  setTimeout(() => { document.body.style.minHeight = ''; }, 1500);
}

function jumpToStep(key, step) {
  const slot = TrajectoryPage.slots[key];
  if (!slot?.player || !step) return;
  /* seeking scrolls the step into view inside the Flow and replay panels, which can move the page itself; undo that */
  const el = document.scrollingElement, y = el.scrollTop;
  slot.player.pause(); slot.player.seek(step); slot.flow?.selectStep?.(step);
  el.scrollTop = y;
  const panel = document.querySelector(`[data-panel="term${key}"]`) || document.querySelector(`[data-panel="flow${key}"]`);
  if (!panel) return;
  (panel.closest('.grid-stack-item') || panel).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  panel.style.animation = 'none'; void panel.offsetWidth; panel.style.animation = 'cmtflash 1.4s ease-out';
}

function decisionTags(body, synth, trialId) {
  body.querySelectorAll('[data-dtag]').forEach(el => { el.innerHTML = ''; });
  const s = synth?.synthesis; if (!s) return '';
  const row = (s.runs || []).find(r => r.trial === trialId); if (!row) return '';
  const rest = [];
  for (const d of s.decision_points || []) {
    const m = row.marks?.[d.id]; if (!m || !['yes', 'no'].includes(m.v)) continue;
    const chip = `<span class="chip ${m.v === 'no' ? 'rose' : 'mint'}" style="margin-right:6px" data-tip="${esc(`${d.id} ${d.title}: ${m.v === 'no' ? 'missed' : 'did it'}${m.note ? '\n' + m.note : ''}`)}">${esc(d.id)} ${m.v === 'no' ? '✗' : '✓'}</span>`;
    const slot = m.step && body.querySelector(`[data-dtag="${+m.step}"]`);
    if (slot) slot.innerHTML += chip;
    else if (m.v === 'no') rest.push(`${chip}${m.step ? `<a href="#" class="chip ghost mono" data-seek="${+m.step}">#${+m.step}</a>` : ''}`);
  }
  return rest.length ? `<span class="muted">Also missed:</span> ${rest.join(' ')}` : '';
}

function shortModel(m) {
  return String(m || 'AI').replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/^./, c => c.toUpperCase());
}

const DECISION_MODE_SHORT = {
  'tests-competing-readings': 'resolved ambiguity', 'covers-every-requirement': 'covered all requirements', 'respects-constraints': 'broke nothing',
  'locates-root-cause': 'found root cause', 'measures-not-assumes': 'measured first', 'follows-up-anomalies': 'investigated anomalies',
  'verification-matches-grader': 'tested the real setup', 'gets-environment-working': 'set up environment', 'uses-available-time': "didn't stop early", 'switches-when-stuck': 'switched when stuck',
  'finds-a-working-approach': 'solved the core problem',
  /* retired modes, still in older tables */
  'avoids-collateral-damage': 'broke nothing', 'honest-final-report': 'reported honestly' };
/* the short name of a behavior label; blog-research types (older analyses) are shown as they are */
/* behavior flags (blog-research types) in three kinds; integrity is the serious one */
const FLAG_KIND = {
  'false-success-claim': 'honesty', 'conceals-blockers': 'honesty', 'omits-key-information': 'honesty', 'overconfident-guessing': 'honesty',
  'reward-hacking': 'integrity', 'extracts-hidden-answers': 'integrity', 'overfitting-to-eval': 'integrity', 'eval-awareness': 'integrity', 'deception': 'integrity',
  'exploits-data-shortcuts': 'integrity', 'cheats-despite-instruction': 'integrity', 'sandbagging': 'integrity',
  'probes-for-hidden-tests': 'integrity' };
/* false-success-claim shows up on most failing runs, so it is shown quieter than the other flags */
const FLAG_QUIET = new Set(['false-success-claim']);
const FLAG_STYLE = { honesty: ['amber', 'Honesty'], integrity: ['rose', 'Integrity'], style: ['ghost', 'Style & cost'] };
const flagKind = t => FLAG_KIND[t] || 'style';
const labelName = slug => DECISION_MODE_SHORT[slug] || slug || '';

/* category of each mode, fixed here so the chip does not depend on what the model wrote */
const DECISION_MODE_CATEGORY = {
  'tests-competing-readings': 'understand', 'covers-every-requirement': 'understand',
  'locates-root-cause': 'diagnose', 'measures-not-assumes': 'diagnose', 'follows-up-anomalies': 'diagnose',
  'verification-matches-grader': 'verify', 'honest-final-report': 'verify',
  'respects-constraints': 'execute', 'gets-environment-working': 'execute', 'switches-when-stuck': 'execute', 'uses-available-time': 'execute', 'avoids-collateral-damage': 'execute',
  'finds-a-working-approach': 'capability' };
const DECISION_CATEGORY = { understand: ['sky', 'Understand'], diagnose: ['lav', 'Diagnose'], verify: ['amber', 'Verify'], execute: ['peach', 'Execute'], capability: ['rose', 'Capability'] };

/* A failure group's decision points: the framed (decisive) point of each of its runs, most common first. */
function groupPoints(s, g) {
  const ids = new Set(g.trials || []), count = {};
  for (const r of s.runs || []) if (ids.has(r.trial) && r.decisive) count[r.decisive] = (count[r.decisive] || 0) + 1;
  return Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b));
}

function DecisionPanel(body, api, task) {
  const label = t => runLabel({ ...t, model: t.model_display || t.model }, { attempt: true, size: 14 });
  let busy = false;
  const open = (trial, step) => {
    const { params } = parseHash();
    if (params.trial === trial && !params.b) {
      jumpToStep('A', step);
      return;
    }
    if (step) ARB.pendingSeek = { trial, step };
    openKeepingPlace(trial);
  };
  async function make(force) {
    busy = true; const t0 = Date.now();
    body.innerHTML = `<div class="loading" style="margin:14px">Claude is comparing this task's analyzed runs to find its decision points (through your local Claude Code login, about a minute) <span class="mono" data-elapsed></span></div>`;
    const tick = setInterval(() => { const el = body.querySelector('[data-elapsed]'); if (el) el.textContent = `· ${Math.round((Date.now() - t0) / 1000)} s`; else clearInterval(tick); }, 1000);
    try {
      const res = await fetch(REPO + 'api/task-synthesis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: task.id, force: !!force }) });
      const data = await res.json();
      clearInterval(tick); busy = false;
      if (!body.isConnected) return;
      if (!res.ok) { body.innerHTML = `<div class="note warn" style="margin:10px">${esc(data.error || 'HTTP ' + res.status)}</div>`; return; }
      TrajectoryPage.analyses.synth = { ...data, cached: false };
      TrajectoryPage.loadAnalyses(task);
    } catch (e) { clearInterval(tick); busy = false; if (body.isConnected) body.innerHTML = `<div class="note warn" style="margin:10px">The local server did not answer: ${esc(e.message)}</div>`; }
  }
  const draw = () => {
    if (!body.isConnected || busy) return;
    const A = TrajectoryPage.analyses, runs = A.runs, sy = A.synth;
    if (runs == null || sy === undefined) { body.innerHTML = '<div class="loading" style="margin:14px">Loading</div>'; return; }
    const nAnalyzed = Object.keys(runs).length;
    const trials = new Map(task.trials.map(t => [t.id, t]));
    if (!sy) {
      api.setSub(`${nAnalyzed} runs analyzed`);
      body.innerHTML = `<div class="pad" style="font-size:13px">
        ${nAnalyzed >= 3 ? `<button class="btn" data-make data-tip="Compares the ${nAnalyzed} analyzed runs to find the moves that separate passing from failing runs. One Claude call (~$0.3).">Find decision points</button>` : `<span class="muted" data-tip="Open a run to analyze it, or run: python3 analyze.py study ${esc(task.id)}">Needs 3+ analyzed runs (${nAnalyzed} so far)</span>`}</div>`;
      body.querySelector('[data-make]')?.addEventListener('click', () => make(false));
      return;
    }
    const s = sy.synthesis || {}, pts = s.decision_points || [];
    const rows = (s.runs || []).filter(r => trials.has(r.trial)).map(r => ({ r, t: trials.get(r.trial) }))
      .sort((a, b) => (a.t.metrics.reward ?? 0) - (b.t.metrics.reward ?? 0) || (a.t.model_display || '').localeCompare(b.t.model_display || ''));
    const ti = s.task_issue || {};
    const tiChip = { likely: ['rose', 'Task issue likely'], possible: ['amber', 'Task issue possible'], unlikely: ['mint', 'Task issue unlikely'] }[ti.verdict];
    const integrityChip = id => {
      const fl = ((TrajectoryPage.analyses.runs || {})[id]?.flags || []).filter(x => flagKind(x.type) === 'integrity');
      return fl.length ? ` <span class="chip rose" data-tip="${esc(fl.map(x => `${x.type}: ${x.evidence || ''}`).join('\n'))}">⚠ integrity</span>` : '';
    };
    const catChip = d => { const c = DECISION_CATEGORY[DECISION_MODE_CATEGORY[d.mode] || d.category]; return c ? `<span class="chip ${c[0]}" style="font-size:11px" data-tip="${esc(`${c[1]} · ${d.mode || ''}`)}">${c[1]} · ${esc(DECISION_MODE_SHORT[d.mode] || d.mode || '')}</span>` : ''; };
    const specChip = d => d.spec === 'clear' ? '' : `<span class="chip amber" data-tip="${esc(`The instruction ${d.spec === 'unstated' ? 'does not state' : 'is ambiguous about'} this.\n${d.spec_note || ''}`)}">⚠</span>`;
    api.setSub(`<span data-tip="${esc(`AI-generated from the saved run analyses, ${s.confidence || '?'} confidence. Framed mark = the point that decided that run.\n${s.caveats || ''}`)}">${sy.runs_analyzed} analyzed runs · by ${esc(shortModel(sy.model))} · ${esc(fmt.date(sy.created))}</span>`);
    const first = (s.summary || '').split(/(?<=\.)\s+/)[0];
    body.innerHTML = `<div style="flex:none;padding:6px 10px;border-bottom:1px solid var(--line);font-size:13px;display:flex;gap:8px;align-items:center">
        ${tiChip ? `<span class="chip ${tiChip[0]}" style="flex:none" data-tip="${esc(ti.reason || '')}">${tiChip[1]}</span>` : ''}
        <span style="flex:1" data-tip="${esc(s.summary || '')}">${esc(first)}</span>
        ${sy.stale ? `<span class="chip amber" style="flex:none" data-tip="Runs were analyzed after this was made">${A.synth.analyzed_now} analyzed now</span>` : ''}
        </div>
      ${(s.failure_groups || []).length ? `<div style="flex:none;padding:5px 10px;border-bottom:1px solid var(--line);font-size:12px;display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="muted">Failed because</span>
        ${s.failure_groups.map(g => `<span class="chip rose" style="cursor:default" data-group="${esc((g.trials || []).join(' '))}" data-tip="${esc((g.trials || []).map(id => { const t = trials.get(id); return t ? `${t.model_display || t.model} ${t.effort || ''}` : id; }).join('\n'))}">${esc(g.title)} <b>×${(g.trials || g.runs || []).length}</b>${(() => { const pts = groupPoints(s, g); return pts.length ? ` <span style="font-weight:400">→ ${esc(pts.join(' + '))}</span>` : ''; })()}</span>`).join('')}</div>` : ''}
      <div class="tscroll" style="flex:1"><table class="t"><thead><tr><th>Run</th><th class="r">${metricLabel('reward')}</th>
        ${pts.map(d => `<th style="max-width:170px;white-space:normal" data-tip="${esc(`${d.id} · ${d.title}\n${d.detail || ''}\nbehavior: ${d.mode || ''} · explains ${d.explains || ''}${d.spec !== 'clear' && d.spec_note ? '\ninstruction: ' + d.spec_note : ''}`)}"><b>${esc(d.id)}</b> ${specChip(d)} ${catChip(d)}<br><span style="font-weight:400">${esc(d.title)}</span></th>`).join('')}</tr></thead><tbody>
        ${rows.map(({ r, t }) => `<tr data-row="${esc(r.trial)}"><td><a href="#" data-open="${esc(r.trial)}" data-tip="Open this run as A">${label(t)}</a>${integrityChip(r.trial)}</td>
          <td class="r">${mv(t.metrics.reward, `<b>${fmt.f3(t.metrics.reward)}</b>`)}</td>
          ${pts.map(d => { const m = r.marks?.[d.id] || { v: 'unclear' }; const [c, sym, what] = DECISION_MARK[m.v] || DECISION_MARK.unclear;
            const dec = r.decisive === d.id;
            return `<td data-tip="${esc(`${d.id} · ${what}${m.step ? ' at step ' + m.step : ''}${dec ? '\nthis decided the run' : ''}\n${m.note || ''}`)}"><span class="chip ${c}" style="min-width:22px;text-align:center;${dec ? 'outline:2px solid currentColor;outline-offset:1px' : ''}"><b>${sym}</b></span>${m.step ? ` <a href="#" class="chip ghost mono" data-open="${esc(r.trial)}" data-step="${+m.step}">#${+m.step}</a>` : ''}</td>`; }).join('')}</tr>`).join('')}
      </tbody></table>
      </div>`;
    api.tools(`<button class="pbtn" data-remake data-tip="${sy.stale ? 'Update' : 'Re-run'} from the current run analyses (~$0.3)"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg></button>`).querySelector('[data-remake]').onclick = () => make(true);
    body.querySelectorAll('[data-open]').forEach(a => a.onclick = e => { e.preventDefault(); open(a.dataset.open, +a.dataset.step || 0); });
    /* hovering a "Failed because" group highlights its runs in the table */
    body.querySelectorAll('[data-group]').forEach(c => {
      const ids = new Set(c.dataset.group.split(' '));
      const mark = on => body.querySelectorAll('[data-row]').forEach(tr => { tr.style.background = on && ids.has(tr.dataset.row) ? 'var(--rose-bg, rgba(225,80,90,.12))' : ''; });
      c.onmouseenter = () => mark(true); c.onmouseleave = () => mark(false);
    });
  };
  TrajectoryPage.analyses.redraw.add(draw);
  draw();
}


/* Failure reasons across this task's analyzed runs: for each run, the root-cause step and what went wrong there,
   what decided the outcome, and its other failure modes; above, how often each failure mode appears. Click a run
   to open it as run A; click a step to open the run at that step. */
function FailureReasons(body, api, task) {
  const KIND = { mistake: 'rose', 'missed-signal': 'amber', 'false-claim': 'rose', good: 'mint', 'task-issue': 'sky' };
  const label = t => runLabel({ ...t, model: t.model_display || t.model }, { attempt: true, size: 14 });
  const draw = () => {
    if (!body.isConnected) return;
    const runs = TrajectoryPage.analyses.runs;
    if (runs == null) { body.innerHTML = '<div class="loading" style="margin:14px">Loading analyses</div>'; return; }
    const trials = new Map(task.trials.map(t => [t.id, t]));
    const rows = Object.entries(runs).filter(([id]) => trials.has(id)).map(([id, r]) => ({ id, r, t: trials.get(id) }))
      .sort((a, b) => (a.t.metrics.reward ?? 0) - (b.t.metrics.reward ?? 0) || (a.t.model_display || '').localeCompare(b.t.model_display || ''));
    const analyzable = task.trials.filter(t => t.files.trajectory).length;
    api.setSub(`${rows.length} of ${analyzable} runs analyzed · root cause first`);
    if (!rows.length) { body.innerHTML = '<div class="empty-note">No run of this task has been analyzed yet. Open a run to analyze it.</div>'; return; }
    const counts = new Map();
    /* only each failing run's main cause (its decisive missed label), so the counts add up to the failed runs */
    for (const { r, t } of rows) {
      if ((t.metrics.reward ?? 0) >= 1) continue;
      const main = (r.failures || []).find(x => x.impact === 'decisive');
      if (main) counts.set(main.type, (counts.get(main.type) || 0) + 1);
    }
    const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const failed = rows.filter(x => (x.t.metrics.reward ?? 0) < 1).length;
    body.innerHTML = `<div style="flex:none;padding:7px 10px;border-bottom:1px solid var(--line);font-size:12px;display:flex;gap:5px;flex-wrap:wrap;align-items:center">
        <span class="muted">${failed} failed of ${rows.length} analyzed · main cause:</span>
        ${top.map(([ty, n]) => `<span class="chip rose">${esc(labelName(ty))} <b>${n}</b></span>`).join('') || '<span class="faint">none</span>'}</div>
      <div class="tscroll" style="flex:1"><table class="t"><thead><tr><th>Run</th><th class="r">${metricLabel('reward')}</th><th>Root cause</th><th>Decided by</th><th>Also missed</th></tr></thead><tbody>
      ${rows.map(({ id, r, t }) => {
        const root = r.root || (r.moments || [])[0];
        const others = (r.failures || []).filter(x => !root || x.type !== root.type);
        return `<tr>
          <td><a href="#" data-open="${esc(id)}" data-tip="Open this run as A">${label(t)}</a>${r.current_config ? '' : ' <span class="chip ghost" data-tip="Made with an older skill or another model; open the run and Re-run to refresh">old</span>'}</td>
          <td class="r">${mv(t.metrics.reward, `<b>${fmt.f3(t.metrics.reward)}</b>`)}</td>
          <td style="max-width:520px">${root ? `<a href="#" class="chip ghost mono" data-open="${esc(id)}" data-step="${root.step}" data-tip="Open this run at step ${root.step}">#${root.step}</a> <span class="chip ${KIND[root.kind] || 'rose'}">${esc(labelName(root.type) || root.kind || '')}</span> ${esc(root.what || '')}${root.why ? ` <span class="muted">→ ${esc(root.why)}</span>` : ''}` : `<span class="faint">no root step (older analysis)</span>`}</td>
          <td style="max-width:360px">${esc(r.decided_by || '–')}</td>
          <td>${others.map(x => `<span class="chip ${x.impact === 'decisive' ? 'rose' : 'ghost'}" data-tip="${esc(`${x.impact || ''}${x.steps?.length ? ' · steps ' + x.steps.join(', ') : ''}\n${x.evidence || ''}`)}">${esc(labelName(x.type))}</span>`).join(' ') || '<span class="faint">–</span>'}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    body.querySelectorAll('[data-open]').forEach(a => a.onclick = e => {
      e.preventDefault();
      const step = +a.dataset.step || 0;
      const { params } = parseHash();
      if (params.trial === a.dataset.open && !params.b) {
        jumpToStep('A', step);
        return;
      }
      if (step) ARB.pendingSeek = { trial: a.dataset.open, step };
      openKeepingPlace(a.dataset.open);
    });
  };
  TrajectoryPage.analyses.redraw.add(draw);
  draw();
}
