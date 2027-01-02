/* Collaborative comments, stored by the local server in visualization/comments.json (GET/POST /api/comments).

   - Sign in: type a display name; it stays in this browser (localStorage). There is no password: the name only
     labels your comments.
   - A thread holds the text, its author and time, open/resolved state, replies, and an anchor: the page route
     and the element (or text) it is about. Everyone using the same server sees the same threads (the page polls);
     committing comments.json shares them with collaborators through the repository.
   - Comment mode (button or "C"): hover to see what a click would select, click any element, or select text;
     then write. Pins mark commented elements; the drawer lists the threads, with replies and resolve. */
'use strict';

const Comments = (() => {
  const ENDPOINT = '/api/comments';
  const ANCHOR_ATTRS = ['data-panel', 'data-item', 'data-f', 'data-path', 'data-file', 'data-dir', 'data-line', 'data-sha', 'data-commit',
    'data-step', 'data-rev', 'data-job', 'data-task', 'data-key', 'data-change', 'data-prfile', 'data-hunk', 'data-loc', 'data-rloc'];
  const ROUTE_PARAMS = ['trial', 'b', 'file', 'from', 'to'];
  const C = { cfg: null, user: store.get('arb.user', null), issues: [], version: -1,
    mode: false, open: false, scope: 'page', showClosed: false, error: null, pollId: 0, loaded: false };

  /* ---------------------------------------------------------------- server */
  async function api(body) {
    const r = await fetch(ENDPOINT, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw new Error(data?.error || (r.status === 404 || r.status === 501 ? 'comments need the explorer server (open.command or build.py serve)' : `server ${r.status}`));
    return data;
  }
  function apply(data) {
    C.error = null;
    C.loaded = true;
    if (data.version === C.version) return;
    C.version = data.version;
    C.issues = (data.threads || []).filter(t => t.anchor).map(t => ({ ...t, replies: t.replies || [] }));
    render();
  }
  async function loadIssues() {
    try { apply(await api()); }
    catch (e) { C.error = e.message; C.loaded = true; render(); }
  }
  async function change(body) { apply(await api({ ...body, user: C.user.name })); }

  /* ---------------------------------------------------------------- sign-in (a display name, nothing more) */
  function setUser(name) {
    C.user = { name };
    store.set('arb.user', C.user);
    render();
  }
  function signOut() {
    C.user = null;
    store.del('arb.user');
    setMode(false);
    render();
  }
  function loginDialog(then) {
    openModal(`<h2>Sign in to comment</h2>
      <p class="muted" style="margin-top:0">Enter the name to show on your comments. No account or password: the name stays in this browser and only labels what you write.</p>
      <div class="login-box"><label class="muted" for="cmtName">Your name</label>
        <div style="display:flex;gap:8px;margin-top:4px"><input id="cmtName" maxlength="60" placeholder="e.g. Alex" value="${esc(C.user?.name || '')}" style="flex:1" autocomplete="nickname"><button class="btn primary" id="cmtNameGo">Continue</button></div>
        <div id="cmtNameOut" class="muted" style="margin-top:6px"></div></div>`);
    const input = $('#cmtName');
    input.focus();
    $('#cmtNameGo').onclick = () => {
      const name = input.value.replace(/\s+/g, ' ').trim();
      if (!name) { $('#cmtNameOut').textContent = 'Please enter a name.'; return; }
      setUser(name);
      $('#modal').click();
      if (then) then();
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') $('#cmtNameGo').click(); });
  }

/* ---------------------------------------------------------------- anchors */
  function currentRoute() {
    const { parts, params } = parseHash();
    const p = {};
    for (const k of ROUTE_PARAMS) if (params[k]) p[k] = params[k];
    return { parts, params: p };
  }
  const routeKey = r => r.parts.join('/') + '?' + ROUTE_PARAMS.map(k => r.params?.[k] || '').join('|');
  const sameRoute = (a, b) => a.parts.join('/') === b.parts.join('/') && ['trial', 'b'].every(k => (a.params?.[k] || '') === (b.params?.[k] || ''));
  const sameTask = (a, b) => a.parts[0] === b.parts[0] && a.parts[1] === b.parts[1];

  function anchorTarget(el) {
    // the closest element with an identity; fall back to the hovered element inside a panel
    for (let x = el; x && x !== document.body; x = x.parentElement) {
      if (ANCHOR_ATTRS.some(a => x.hasAttribute?.(a))) return x;
    }
    return el.closest?.('.panel') || el;
  }
  function anchorFor(el, quote) {
    const chain = [];
    for (let x = el; x && x !== document.body; x = x.parentElement) {
      const a = ANCHOR_ATTRS.find(k => x.hasAttribute?.(k));
      if (a) chain.unshift([a, x.getAttribute(a)]);
    }
    const panel = el.closest('.panel');
    const title = panel?.querySelector('.panel-head h3')?.textContent || '';
    const text = (quote || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    return { v: 1, route: currentRoute(), chain, quote: text.slice(0, 160), panel: title, section: parseHash().parts[2] || 'overview',
      label: `${title || 'page'}${text ? ' · “' + text.slice(0, 70) + (text.length > 70 ? '…' : '') + '”' : ''}` };
  }
  function resolve(anchor) {
    let node = document, found = null, depth = 0;
    for (const [a, v] of anchor.chain || []) {
      const hit = node.querySelector(`[${a}="${CSS.escape(v)}"]`);
      if (!hit) break;
      found = hit; node = hit; depth++;
    }
    const exact = depth === (anchor.chain || []).length && depth > 0;
    if (found && anchor.quote && !exact) {
      // look for the quoted text inside what we found
      const want = anchor.quote.slice(0, 60);
      const cand = [...found.querySelectorAll('*')].reverse().find(x => x.children.length < 4 && (x.textContent || '').replace(/\s+/g, ' ').includes(want));
      if (cand) found = cand;
    }
    return found && found.getClientRects().length ? { el: found, exact } : null;
  }

  /* ---------------------------------------------------------------- comment mode */
  let hoverEl = null;
  function setMode(on) {
    if (on && !C.user) { loginDialog(() => setMode(true)); return; }
    C.mode = on;
    document.body.classList.toggle('commenting', on);
    $('#commentBtn')?.classList.toggle('on', on);
    if (!on) { hoverEl?.classList.remove('cmt-hover'); hoverEl = null; }
    toast(on ? 'Comment mode: click any element, or select text, to comment on it. Esc to leave.' : '');
  }
  function onOver(e) {
    if (!C.mode || e.target.closest('.cmt-ui, .topbar, #modal, #menu')) return;
    const t = anchorTarget(e.target);
    if (t === hoverEl) return;
    hoverEl?.classList.remove('cmt-hover');
    hoverEl = t; t.classList.add('cmt-hover');
  }
  function onClick(e) {
    if (!C.mode || e.target.closest('.cmt-ui, .topbar, #modal, #menu')) return;
    const sel = window.getSelection();
    const quote = sel && !sel.isCollapsed ? sel.toString() : '';
    e.preventDefault(); e.stopPropagation();
    const t = quote ? anchorTarget(sel.getRangeAt(0).commonAncestorContainer.parentElement || e.target) : anchorTarget(e.target);
    compose(t, anchorFor(t, quote));
  }
  function onMouseUp(e) {
    if (!C.mode || e.target.closest('.cmt-ui, .topbar, #modal')) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 2) {
      const t = anchorTarget(sel.getRangeAt(0).commonAncestorContainer.parentElement || e.target);
      compose(t, anchorFor(t, sel.toString()));
    }
  }

  function compose(el, anchor) {
    closeComposer();
    const r = el.getBoundingClientRect();
    const box = h(`<div class="cmt-ui cmt-composer"><div class="cmt-anchor">${esc(anchor.label)}</div>
      <textarea placeholder="Write a comment (Markdown). ⌘/Ctrl+Enter to post." rows="4"></textarea>
      <div class="cmt-row"><span class="muted">as ${avatarHTML(C.user?.name)} <b>${esc(C.user?.name || '')}</b></span>
      <span style="margin-left:auto;display:flex;gap:6px"><button class="btn" data-cancel>Cancel</button><button class="btn primary" data-post>Comment</button></span></div>
      <div class="cmt-err muted"></div></div>`);
    document.body.appendChild(box);
    const top = clamp(r.bottom + 8, 60, innerHeight - box.offsetHeight - 12), left = clamp(r.left, 12, innerWidth - box.offsetWidth - 12);
    box.style.top = `${top}px`; box.style.left = `${left}px`;
    el.classList.add('cmt-target');
    box._target = el;
    const ta = box.querySelector('textarea');
    ta.focus();
    const post = async () => {
      const text = ta.value.trim();
      if (!text) return;
      box.querySelector('[data-post]').disabled = true;
      try {
        await createComment(anchor, text);
        closeComposer();
        setMode(false);
        openDrawer(true);
      } catch (e) { box.querySelector('.cmt-err').textContent = `Could not post: ${e.message}`; box.querySelector('[data-post]').disabled = false; }
    };
    box.querySelector('[data-post]').onclick = post;
    box.querySelector('[data-cancel]').onclick = closeComposer;
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) post(); if (e.key === 'Escape') closeComposer(); });
  }
  function closeComposer() {
    const box = $('.cmt-composer');
    box?._target?.classList.remove('cmt-target');
    box?.remove();
  }

  const createComment = (anchor, text) => change({ action: 'create', anchor, text });
  const reply = (n, text) => change({ action: 'reply', number: n, text });
  const setState = (n, state) => change({ action: 'state', number: n, state });

  /* ---------------------------------------------------------------- drawer & pins */
  const AV_TONES = ['mint', 'lav', 'sky', 'peach', 'rose', 'amber'];
  const avatarHTML = name => { let hsh = 0; for (const ch of name || '?') hsh = (hsh * 31 + ch.codePointAt(0)) >>> 0;
    return `<span class="cmt-av ${AV_TONES[hsh % AV_TONES.length]}" title="${esc(name || '')}">${esc([...(name || '?').trim()][0]?.toUpperCase() || '?')}</span>`; };
  const ago = iso => { const s = (Date.now() - new Date(iso)) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : fmt.day(iso); };

  function scoped() {
    const here = currentRoute();
    return C.issues.filter(i => (C.showClosed || i.state === 'open') && (C.scope === 'all' || (C.scope === 'task' ? sameTask(i.anchor.route, here) : sameRoute(i.anchor.route, here))));
  }

  function drawerHTML() {
    const list = scoped();
    const counts = { page: 0, task: 0, all: 0 };
    const here = currentRoute();
    for (const i of C.issues) if (C.showClosed || i.state === 'open') { counts.all++; if (sameTask(i.anchor.route, here)) counts.task++; if (sameRoute(i.anchor.route, here)) counts.page++; }
    return `<div class="cmt-tools"><div class="seg small">${[['page', 'This page'], ['task', 'This task'], ['all', 'All']].map(([k, l]) => `<button data-scope="${k}" aria-pressed="${C.scope === k}">${l} <span class="count">${counts[k]}</span></button>`).join('')}</div>
        <label class="muted"><input type="checkbox" data-closed ${C.showClosed ? 'checked' : ''}> resolved</label></div>
      ${C.error ? `<div class="note warn" style="margin:8px">${esc(C.error)}</div>` : ''}
      ${!C.loaded && !C.error ? '<div class="loading">Loading comments</div>' : ''}
      <div class="cmt-list">${list.map(i => `<div class="cmt-thread ${i.state}" data-n="${i.number}">
        <div class="cmt-head">${avatarHTML(i.user)}<b>${esc(i.user || '')}</b><span class="muted">${esc(ago(i.created))}</span>${i.state === 'closed' ? `<span class="chip sm mint"${i.resolved_by ? ` data-tip="resolved by ${esc(i.resolved_by)}"` : ''}>resolved</span>` : ''}
          <span class="muted" style="margin-left:auto">#${i.number}</span></div>
        <button class="cmt-anchor linkish" data-goto="${i.number}" data-tip="Go to what this comment is about">${esc(i.anchor.label || 'page')}${C.scope !== 'page' ? ` <span class="muted">· ${esc(i.anchor.route.parts.join(' / ') || 'overview')}</span>` : ''}</button>
        <div class="md cmt-body">${md(i.text)}</div>
        <div class="cmt-replies">${i.replies.map(c => `<div class="cmt-reply-item"><div class="cmt-head">${avatarHTML(c.user)}<b>${esc(c.user || '')}</b><span class="muted">${esc(ago(c.created))}</span></div><div class="md cmt-body">${md(c.body)}</div></div>`).join('')}</div>
        ${C.user ? `<div class="cmt-reply"><textarea rows="1" placeholder="Reply…"></textarea><button class="btn" data-reply="${i.number}">Reply</button>
          <button class="btn" data-state="${i.number}" data-to="${i.state === 'open' ? 'closed' : 'open'}">${i.state === 'open' ? 'Resolve' : 'Reopen'}</button></div>` : ''}
      </div>`).join('') || `<div class="empty-note">${C.loaded ? `No ${C.showClosed ? '' : 'open '}comments ${C.scope === 'page' ? 'on this page' : C.scope === 'task' ? 'on this task' : 'yet'}. Press <b>Comment</b> (or C), then click anything.` : ''}</div>`}</div>
      ${C.user ? '' : '<div class="cmt-empty"><button class="btn primary" data-login>Sign in to add comments</button></div>'}`;
  }

  function openDrawer(on = !C.open) {
    C.open = on;
    render();
  }

  function render() {
    // top-bar button
    const btn = $('#threadsBtn');
    if (btn) {
      const n = C.issues.filter(i => i.state === 'open' && sameRoute(i.anchor.route, currentRoute())).length;
      btn.querySelector('.cmt-count').textContent = n ? String(n) : '';
      btn.querySelector('.cmt-count').hidden = !n;
    }
    let drawer = $('#cmtDrawer');
    if (!C.open) { drawer?.remove(); placePins(); return; }
    if (!drawer) {
      drawer = h(`<aside id="cmtDrawer" class="cmt-ui cmt-drawer"><header><b>Comments</b><span class="muted cmt-who"></span>
        <button class="pbtn" data-close data-tip="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header><div class="cmt-body-wrap"></div></aside>`);
      document.body.appendChild(drawer);
      drawer.addEventListener('click', onDrawerClick);
    }
    drawer.querySelector('.cmt-who').innerHTML = C.user ? `${avatarHTML(C.user.name)} ${esc(C.user.name)} · <button class="linkish" data-signout>sign out</button>` : '';
    const wrap = drawer.querySelector('.cmt-body-wrap');
    const scroll = wrap.scrollTop;
    const drafts = new Map([...wrap.querySelectorAll('.cmt-thread')].map(t => [t.dataset.n, t.querySelector('textarea')?.value]));
    wrap.innerHTML = drawerHTML();
    wrap.querySelectorAll('.cmt-thread').forEach(t => { const d = drafts.get(t.dataset.n); if (d) t.querySelector('textarea').value = d; });
    wrap.scrollTop = scroll;
    placePins();
  }

  async function onDrawerClick(e) {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.matches('[data-close]')) openDrawer(false);
    else if (t.matches('[data-login]')) loginDialog();
    else if (t.matches('[data-signout]')) signOut();
    else if (t.matches('[data-scope]')) { C.scope = t.dataset.scope; render(); }
    else if (t.matches('[data-goto]')) goTo(C.issues.find(i => i.number === +t.dataset.goto));
    else if (t.matches('[data-reply]')) {
      const ta = t.parentElement.querySelector('textarea');
      if (!ta.value.trim()) return;
      t.disabled = true;
      try { const text = ta.value.trim(); ta.value = ''; await reply(+t.dataset.reply, text); }
      catch (err) { toast(`Could not reply: ${err.message}`); }
      t.disabled = false;
    } else if (t.matches('[data-state]')) {
      try { await setState(+t.dataset.state, t.dataset.to); } catch (err) { toast(`Could not update: ${err.message}`); }
    }
  }
  document.addEventListener('change', e => { if (e.target.matches('#cmtDrawer [data-closed]')) { C.showClosed = e.target.checked; render(); } });

  function goTo(issue) {
    if (!issue) return;
    const a = issue.anchor;
    const go = () => {
      const panel = a.chain?.find(([k]) => k === 'data-panel');
      if (panel && ARB.board && !ARB.board.panel(panel[1])) ARB.board.show(panel[1]);
      setTimeout(() => {
        const hit = resolve(a);
        if (!hit) { toast('The commented element is not visible right now (it may be folded or filtered).'); return; }
        hit.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        hit.el.classList.remove('cmt-flash'); void hit.el.offsetWidth; hit.el.classList.add('cmt-flash');
      }, 250);
    };
    if (!sameRoute(a.route, currentRoute()) || (a.route.params.file && a.route.params.file !== parseHash().params.file)) {
      setHash(a.route.parts, a.route.params);
      waitForView(go);
    } else go();
  }
  function waitForView(fn) {
    let tries = 0;
    const tick = () => { if ($('#view .panel') || tries++ > 40) setTimeout(fn, 600); else setTimeout(tick, 150); };
    tick();
  }

  /* pins: a fixed layer of markers over commented elements on this page */
  let pinLayer = null;
  function placePins() {
    if (!pinLayer) { pinLayer = h('<div class="cmt-ui cmt-pins"></div>'); document.body.appendChild(pinLayer); }
    const here = currentRoute();
    const groups = new Map();
    for (const i of C.issues) {
      if (i.state !== 'open' || !sameRoute(i.anchor.route, here)) continue;
      const hit = resolve(i.anchor);
      if (!hit) continue;
      if (!groups.has(hit.el)) groups.set(hit.el, []);
      groups.get(hit.el).push(i);
    }
    const html = [];
    const vb = $('#view').getBoundingClientRect();
    for (const [el, list] of groups) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 50 || r.top > innerHeight || r.width === 0) continue;
      // keep pins inside the element's visible panel
      const pb = el.closest('.panel-body')?.getBoundingClientRect();
      if (pb && (r.top > pb.bottom || r.bottom < pb.top)) continue;
      const top = Math.max(r.top, pb ? pb.top : 0) - 8, left = Math.min(r.right, vb.right) - 14;
      html.push(`<button class="cmt-pin" style="top:${top}px;left:${left}px" data-pin="${list.map(i => i.number).join(',')}" data-tip="${esc(list.map(i => `${i.user}: ${i.text.slice(0, 80)}`).join('\n'))}">${avatarHTML(list[0].user)}${list.length > 1 ? `<span>${list.length}</span>` : ''}</button>`);
    }
    pinLayer.innerHTML = html.join('');
  }
  document.addEventListener('click', e => {
    const p = e.target.closest('.cmt-pin');
    if (!p) return;
    C.scope = 'page'; openDrawer(true);
    const n = p.dataset.pin.split(',')[0];
    setTimeout(() => { const t = $(`#cmtDrawer .cmt-thread[data-n="${n}"]`); t?.scrollIntoView({ block: 'center', behavior: 'smooth' }); t?.classList.add('flash'); }, 80);
  });

  let toastTimer = 0;
  function toast(msg) {
    let t = $('#cmtToast');
    if (!msg) { t?.remove(); return; }
    if (!t) { t = h('<div id="cmtToast" class="cmt-ui cmt-toast"></div>'); document.body.appendChild(t); }
    t.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 5000);
  }

  function startPolling() {
    clearInterval(C.pollId);
    C.pollId = setInterval(() => { if (!document.hidden) loadIssues(); }, Math.max(2, C.cfg?.poll_seconds || 5) * 1000);
  }

  /* ---------------------------------------------------------------- boot */
  function init(cfg) {
    if (C.cfg) return;
    C.cfg = cfg || {};
    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('mouseup', onMouseUp, true);
    document.addEventListener('keydown', e => {
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey) setMode(!C.mode);
      if (e.key === 'Escape' && C.mode) setMode(false);
    });
    const reposition = debounce(placePins, 60);
    document.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    new MutationObserver(debounce(placePins, 250)).observe($('#view'), { childList: true, subtree: true });
    window.addEventListener('hashchange', () => setTimeout(render, 400));
    loadIssues();
    startPolling();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadIssues(); });
    render();
  }

  return { init, setMode, openDrawer, loginDialog, get state() { return C; }, _resolve: resolve, _anchorFor: anchorFor };
})();
