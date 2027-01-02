/* The kind of tool call a step made, for "What the steps did, by tool" on the Analysis tab (js/steptypes.js with this
   scheme): execute, read, write, search, web, subagent, plan, wait, other, or a message with no tool call. Also the
   exact tools a step called, for the squares' tooltips. */
'use strict';

const ToolKinds = (() => {
  const GROUPS = [
    ['run', 'Execute', 'commands, scripts, builds'],
    ['read', 'Read', 'open files, print them'],
    ['write', 'Write', 'create or edit files'],
    ['search', 'Search', 'list files, grep, glob'],
    ['web', 'Web', 'fetch, search the web'],
    ['delegate', 'Subagent', 'launch or check on a subagent'],
    ['plan', 'Plan', 'to-do lists, plans'],
    ['wait', 'Wait', 'sleep, wait for a process'],
    ['other', 'Other', 'any other tool'],
  ];
  const SUBAGENT = /^(Task|Agent|spawn_agent|spawn_subagent|subagent_spawn|invoke_subagent|define_subagent)$/;

  /* the kind of action of one call, from its tool and, for a shell call, the command's first word */
  function kindOf(c) {
    const t = c.tool || '';
    if (c.writes?.length || /^(Write|Edit|MultiEdit|NotebookEdit|apply_patch|create_file|str_replace_based_edit_tool)$/.test(t)) return 'write';
    if (/^(TodoWrite|update_plan|manage_task|write_todos|work_list|todo_write)$/.test(t)) return 'plan';
    if (SUBAGENT.test(t) || /^(subagent_\w+|send_input|close_agent|wait_agent)$/.test(t)) return 'delegate';
    if (/^(WebFetch|WebSearch|web|web_search|web_fetch|fetch)$/i.test(t)) return 'web';
    if (/^(Read|read_file|view_file|NotebookRead|read_skill|Skill)$/.test(t)) return 'read';
    if (/^(Grep|Glob|LS|list_dir|grep_search|find_by_name|codebase_search)$/.test(t)) return 'search';
    if (t === 'wait') return 'wait';
    const cmd = (c.inner?.length ? c.inner.map(x => x.command || '').join(' ; ') : c.command || '').trim()
      .replace(/^((cd\s+\S+|pwd|source\s+\S+)\s*(&&|;)\s*)+/, '');
    if (!cmd) return c.inner?.length ? 'run' : 'other';
    const first = cmd.split(/\s+/)[0].split('/').pop();
    if (first === 'sleep' || /^(ps|pgrep)$/.test(first)) return 'wait';
    if (/^(cat|head|tail|sed|nl|less|more|wc|stat|file|xxd|od|jq)$/.test(first) && !/>|-i\b/.test(cmd)) return 'read';
    if (/^(grep|rg|find|ls|tree|fd|which|locate|du)$/.test(first)) return 'search';
    return 'run';
  }

  /* the same kinds for whole steps, for the step squares: a step that wrote a file is a
     write; otherwise the kind most of its calls had (the first on a tie); a step with no tool call is a message */
  const STEP_KINDS = GROUPS.map(([id, label, note]) => ({ id: id === 'delegate' ? 'delegate' : id, label, note, tip: `${label}: ${note}.` }))
    .concat([{ id: 'say', label: 'Message', note: 'text only, no tool call', tip: 'A message or a thought, with no tool call.' }]);
  function stepKinds(steps) {
    return steps.map(s => {
      if (!s.calls.length) return { type: 'say', by: 'rule' };
      const ks = s.calls.map(kindOf);
      if (ks.includes('write')) return { type: 'write', by: 'rule' };
      const n = new Map(); ks.forEach(k => n.set(k, (n.get(k) || 0) + 1));
      return { type: ks.reduce((best, k) => (n.get(k) > n.get(best) ? k : best), ks[0]), by: 'rule' };
    });
  }

  /* the exact tools a step called, in order, with a count when one repeats: "Bash: python3", "Read ×2, Grep", "exec (exec_command)" */
  function toolsOf(step) {
    const names = step.calls.map(c => {
      const inner = [...new Set((c.inner || []).map(x => x.tool).filter(Boolean))];
      if (inner.length) return `${c.tool} (${inner.join(', ')})`;
      // a shell call: the program it ran, after any cd / pwd / source prefix ("bash: python3", "Bash: ls")
      const cmd = String(c.command || '').trim().replace(/^((cd\s+\S+|pwd|source\s+\S+|export\s+\S+)\s*(&&|;|\n)\s*)+/, '');
      const prog = cmd.split(/\s+/)[0]?.split('/').pop();
      return prog ? `${c.tool}: ${prog}` : c.tool || '?';
    });
    const n = new Map(); names.forEach(x => n.set(x, (n.get(x) || 0) + 1));
    return [...n.entries()].map(([x, k]) => (k > 1 ? `${x} ×${k}` : x)).join(', ');
  }

  return { kindOf, STEP_KINDS, stepKinds, toolsOf };
})();
