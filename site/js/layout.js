/* Panel boards: every section of the page is a GridStack board of panels that can be dragged by their header,
   resized from their edges, maximized, and closed. Layouts are saved per board in localStorage; closed panels are
   listed in the "Panels" menu, which can bring them back or reset the board. */
'use strict';

const PANEL_ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  tree: '<path d="M4 5h6M4 5v14M4 12h6M4 19h6"/><rect x="12" y="3" width="8" height="4" rx="1"/><rect x="12" y="10" width="8" height="4" rx="1"/><rect x="12" y="17" width="8" height="4" rx="1"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 3"/>',
  diff: '<path d="M6 3v12"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  rubric: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
  flow: '<path d="M3 6h4l3 6 3-6h8"/><path d="M3 18h4l3-6"/><path d="M13 12l3 6h5"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/>',
  scale: '<path d="M12 3v18M5 21h14M7 7h10"/><path d="M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  compare: '<rect x="3" y="4" width="8" height="16" rx="1.5"/><rect x="13" y="4" width="8" height="16" rx="1.5"/>',
  doc: '<path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
};
const iconSvg = name => `<svg viewBox="0 0 24 24">${PANEL_ICONS[name] || PANEL_ICONS.info}</svg>`;

class Board {
  /* spec: { key, panels: [{ id, title, icon, x, y, w, h, minW, minH, render(body, api) }] }
     above (optional): where a panel added after a layout was saved goes, the id of the panel below it */
  constructor(container, spec) {
    this.spec = spec;
    this.key = `arb.layout.v5.${spec.key}`;
    this.container = container;
    this.apis = new Map();
    const saved = store.get(this.key, null);
    this.hidden = new Set(saved?.hidden || spec.panels.filter(p => p.hidden).map(p => p.id));
    this.savedPos = new Map((saved?.items || []).map(i => [i.id, { ...i }]));
    // a panel newer than the saved layout goes right above the panel it names, instead of below everything
    for (const p of spec.panels) {
      const next = p.above && !this.savedPos.has(p.id) && !this.hidden.has(p.id) && this.savedPos.get(p.above);
      if (!next) continue;
      const y = next.y;
      this.savedPos.forEach(i => { if (i.y >= y) i.y += p.h; });
      this.savedPos.set(p.id, { id: p.id, x: p.x, y, w: p.w, h: p.h });
    }
    // a Restore layout button, always shown (spec.restore: false when the page puts its own beside other controls)
    this.custom = !!saved?.custom;
    container.innerHTML = '<div class="board-bar" hidden><button type="button" class="btn ghost" data-restore data-tip="Put every panel back where it started">Restore layout</button></div><div class="grid-stack"></div>';
    this.barEl = container.firstElementChild;
    this.barEl.querySelector('[data-restore]').onclick = () => this.reset();
    this.barEl.hidden = spec.restore === false;
    this.gridEl = container.lastElementChild;
    const narrow = innerWidth < 900;
    this.grid = GridStack.init({
      column: 12, cellHeight: 34, margin: 0, float: false, animate: false,
      handle: '.panel-head', draggable: { cancel: '.ptools, .ptools *, input, select, button' },
      resizable: { handles: 'e, se, s, w' }, columnOpts: { breakpoints: [{ w: 900, c: 1 }] },
      disableOneColumnMode: false,
    }, this.gridEl);
    for (const p of spec.panels) if (!this.hidden.has(p.id)) this.addPanel(p, narrow);
    this.grid.on('change', () => { this.save(); this.placeSplitters(); });
    this.grid.on('added removed', () => this.placeSplitters());
    this.grid.on('resizestop', (e, el) => { this.apis.get(el.gridstackNode?.id)?.emitResize(); this.placeSplitters(); });
    this.grid.on('dragstart resizestart', () => { this.gridEl.classList.add('moving'); this.before = this.layoutNow(); });
    this.grid.on('dragstop resizestop', () => {
      this.gridEl.classList.remove('moving');
      if (this.cancelling) { this.cancelling = false; this.applyLayout(this.before); this.before = null; return; }
      this.changed(this.before); this.before = null;
      this.placeSplitters(); this.markCustom();
    });
    this.undo = [];
    // Esc: cancel a move or resize in progress (back to where it started), else close a maximized panel.
    // Cmd/Ctrl+Z: undo the last finished move or resize.
    this.onKey = e => {
      if (!this.gridEl.isConnected) return;
      if (e.key === 'Escape') {
        if (this.splitCancel) { e.preventDefault(); this.splitCancel(); return; }
        if (this.gridEl.classList.contains('moving') && this.before) {
          e.preventDefault(); this.cancelling = true;
          document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));   // GridStack ends its drag on a document mouseup
          return;
        }
        const maxed = document.querySelector('.grid-stack-item.maxed');
        if (maxed) { e.preventDefault(); this.unmax(); }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && this.undo.length
          && !e.target.closest?.('input, textarea, select, [contenteditable="true"]')) {
        e.preventDefault(); this.undoLast();
      }
    };
    document.addEventListener('keydown', this.onKey, true);
    this.onWinResize = debounce(() => this.placeSplitters(), 80);
    window.addEventListener('resize', this.onWinResize);
    setTimeout(() => this.placeSplitters(), 50);
    ARB.board = this;
    setTimeout(() => { try { this.grid.setAnimation(true); } catch (e) { /* destroyed */ } }, 400);
  }

  addPanel(p, narrow) {
    const pos = this.savedPos.get(p.id) || p;
    const el = document.createElement('div');
    el.className = 'grid-stack-item';
    el.setAttribute('gs-id', p.id);
    el.setAttribute('gs-x', pos.x ?? 0); el.setAttribute('gs-y', pos.y ?? 0);
    el.setAttribute('gs-w', pos.w ?? 6); el.setAttribute('gs-h', pos.h ?? 8);
    el.setAttribute('gs-min-w', p.minW || 2); el.setAttribute('gs-min-h', p.minH || 3);
    el.innerHTML = `<div class="grid-stack-item-content"><section class="panel" data-panel="${esc(p.id)}">
      <header class="panel-head"><span class="pico">${iconSvg(p.icon)}</span><h3>${esc(p.title)}</h3><span class="sub"></span>
        <div class="ptools"><span class="ptools-custom" style="display:contents"></span>
          <button class="pbtn" data-act="max" data-tip="Maximize / restore"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
          <button class="pbtn" data-act="close" data-tip="Hide this panel (bring it back from the Panels menu)"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div></header>
      <div class="panel-body ${p.bodyClass || ''}"></div></section></div>`;
    this.gridEl.appendChild(el);
    this.grid.makeWidget(el);
    const body = el.querySelector('.panel-body');
    const head = el.querySelector('.panel-head');
    const listeners = [];
    const api = {
      el, body, head,
      setTitle: t => { head.querySelector('h3').textContent = t; },
      setSub: t => { head.querySelector('.sub').innerHTML = t || ''; },
      tools: html => { const c = head.querySelector('.ptools-custom'); c.innerHTML = html; return c; },
      onResize: fn => listeners.push(fn),
      emitResize: () => listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }),
      reveal: () => { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); el.querySelector('.panel').classList.remove('flash'); void el.offsetWidth; el.querySelector('.panel').classList.add('flash'); },
    };
    // on a maximized panel the cross only leaves the large view; on the board it hides the panel
    head.querySelector('[data-act="close"]').onclick = () => (el.classList.contains('maxed') ? this.toggleMax(el, api) : this.hide(p.id));
    head.querySelector('[data-act="max"]').onclick = () => this.toggleMax(el, api);
    head.addEventListener('dblclick', e => { if (!e.target.closest('.ptools')) this.toggleMax(el, api); });
    new ResizeObserver(debounce(() => api.emitResize(), 60)).observe(body);
    this.apis.set(p.id, api);
    try { p.render(body, api); } catch (e) { console.error(e); body.innerHTML = `<div class="empty-note">This panel failed to render: ${esc(e.message)}</div>`; }
    return api;
  }

  toggleMax(el, api) {
    const on = !el.classList.contains('maxed');
    document.querySelectorAll('.grid-stack-item.maxed').forEach(x => x.classList.remove('maxed'));
    document.querySelector('.backdrop')?.remove();
    if (on) {
      el.classList.add('maxed');
      const bd = h('<div class="backdrop"></div>');
      bd.onclick = () => this.toggleMax(el, api);
      document.body.appendChild(bd);
      this.toast('Maximized', null, 'Esc or click outside to restore');
    }
    setTimeout(() => api.emitResize(), 30);
  }

  unmax() {
    const el = document.querySelector('.grid-stack-item.maxed');
    const api = el && this.apis.get(el.getAttribute('gs-id'));
    if (el && api) this.toggleMax(el, api);
  }

  layoutNow() { return this.grid.save(false).map(n => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h })); }

  applyLayout(items) {
    if (!items) return;
    this.grid.batchUpdate();
    for (const it of items) { const api = this.apis.get(it.id); if (api) this.grid.update(api.el, { x: it.x, y: it.y, w: it.w, h: it.h }); }
    this.grid.batchUpdate(false);
    this.save();
    for (const api of this.apis.values()) api.emitResize();
    this.placeSplitters();
  }

  /* a finished move or resize: keep the layout from before it, and offer to undo */
  changed(before) {
    if (!before || JSON.stringify(before) === JSON.stringify(this.layoutNow())) return;
    this.undo.push(before);
    if (this.undo.length > 20) this.undo.shift();
    this.toast('Layout changed', () => this.undoLast(), `${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'}Z`);
  }

  undoLast() {
    const prev = this.undo.pop();
    if (!prev) return;
    this.applyLayout(prev);
    this.toast(this.undo.length ? 'Undone' : 'Back to the layout before your changes', this.undo.length ? () => this.undoLast() : null,
      this.undo.length ? 'undo again' : '');
  }

  /* a small note at the bottom: what changed, with an Undo button while one is possible */
  toast(text, onUndo, hint) {
    document.querySelector('.board-toast')?.remove();
    clearTimeout(this.toastTimer);
    const t = h(`<div class="board-toast" role="status"><span>${esc(text)}</span>${onUndo ? '<button type="button" class="btn ghost">Undo</button>' : ''}${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</div>`);
    if (onUndo) t.querySelector('button').onclick = () => { t.remove(); onUndo(); };
    document.body.appendChild(t);
    this.toastTimer = setTimeout(() => t.remove(), 6000);
  }

  /* Splitters: a handle on every edge two panels share. Dragging it moves that edge for both panels at once
     (one grows, the other shrinks), like the divider between two panes. Free edges keep GridStack's own resize. */
  placeSplitters() {
    this.splitters?.forEach(x => x.remove());
    this.splitters = [];
    if (this.grid.getColumn() === 1 || !this.gridEl.isConnected) return;
    const nodes = this.grid.engine.nodes.filter(n => n.el && !n.el.classList.contains('maxed'));
    const cw = this.gridEl.clientWidth / 12, ch = this.grid.getCellHeight();
    // one splitter per stretch of a shared edge: every panel ending at the edge on one side, starting on the other
    for (const dir of ['v', 'h']) {
      const pos = n => dir === 'v' ? n.x : n.y, size = n => dir === 'v' ? n.w : n.h;
      const lo = n => dir === 'v' ? n.y : n.x, len = n => dir === 'v' ? n.h : n.w;
      const edges = new Set(nodes.map(n => pos(n) + size(n)));
      for (const E of edges) {
        const before = nodes.filter(n => pos(n) + size(n) === E), after = nodes.filter(n => pos(n) === E);
        // stretches where both sides have a panel
        const segs = [];
        for (const a of before) for (const b of after) {
          const s1 = Math.max(lo(a), lo(b)), s2 = Math.min(lo(a) + len(a), lo(b) + len(b));
          if (s2 - s1 >= (dir === 'v' ? 2 : 1)) segs.push([s1, s2]);
        }
        if (!segs.length) continue;
        segs.sort((x, y) => x[0] - y[0]);
        const merged = [segs[0].slice()];
        for (const [s1, s2] of segs.slice(1)) { const m = merged[merged.length - 1]; if (s1 <= m[1]) m[1] = Math.max(m[1], s2); else merged.push([s1, s2]); }
        for (const [s1, s2] of merged) {
          // the group: panels on either side that touch this stretch, and (transitively) share their extent
          const touches = n => lo(n) < s2 && lo(n) + len(n) > s1;
          const A = before.filter(touches), B = after.filter(touches);
          const g1 = Math.min(...A.concat(B).map(lo)), g2 = Math.max(...A.concat(B).map(n => lo(n) + len(n)));
          const box = dir === 'v'
            ? { left: E * cw - 5, top: s1 * ch + 14, width: 10, height: (s2 - s1) * ch - 28 }
            : { left: s1 * cw + 14, top: E * ch - 5, width: (s2 - s1) * cw - 28, height: 10 };
          this.addSplitter(dir, A, B, box, dir === 'v' ? cw : ch, g2 - g1);
        }
      }
    }
  }

  addSplitter(dir, A, B, box, unit) {
    const el = document.createElement('div');
    el.className = `gs-split ${dir}`;
    el.dataset.tip = `Drag to resize ${A.length + B.length > 2 ? 'the panels on both sides' : 'both panels'}`;
    Object.assign(el.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    this.gridEl.appendChild(el);
    this.splitters.push(el);
    const P = dir === 'v' ? 'x' : 'y', S = dir === 'v' ? 'w' : 'h', MIN = dir === 'v' ? 'minW' : 'minH';
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      el.classList.add('on');
      this.gridEl.classList.add('moving');
      const start = dir === 'v' ? e.clientX : e.clientY, before = this.layoutNow();
      const a0 = A.map(n => ({ n, p: n[P], s: n[S] })), b0 = B.map(n => ({ n, p: n[P], s: n[S] }));
      const dMin = Math.max(...a0.map(o => (o.n[MIN] || (dir === 'v' ? 2 : 3)) - o.s));
      const dMax = Math.min(...b0.map(o => o.s - (o.n[MIN] || (dir === 'v' ? 2 : 3))));
      let last = 0;
      const move = ev => {
        const d = clamp(Math.round(((dir === 'v' ? ev.clientX : ev.clientY) - start) / unit), dMin, dMax);
        if (d === last) return;
        last = d;
        el.style[dir === 'v' ? 'left' : 'top'] = `${box[dir === 'v' ? 'left' : 'top'] + d * unit}px`;
        const shrinkB = () => b0.forEach(o => this.grid.update(o.n.el, { [P]: o.p + d, [S]: o.s - d }));
        const resizeA = () => a0.forEach(o => this.grid.update(o.n.el, { [S]: o.s + d }));
        this.grid.batchUpdate();
        if (d > 0) { shrinkB(); resizeA(); } else { resizeA(); shrinkB(); }  // shrink first, so nothing collides
        this.grid.batchUpdate(false);
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        this.splitCancel = null;
        el.classList.remove('on');
        this.gridEl.classList.remove('moving');
        if (cancelled) { this.applyLayout(before); return; }
        this.changed(before);
        this.save();
        for (const n of A.concat(B)) this.apis.get(n.id)?.emitResize();
        this.placeSplitters();
      };
      let cancelled = false;
      this.splitCancel = () => { cancelled = true; try { el.releasePointerCapture(e.pointerId); } catch (err) { /* gone */ } up(); };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }

  panel(id) { return this.apis.get(id); }

  /* Show a hidden panel (or reveal a visible one) and return its api. */
  show(id) {
    if (this.apis.has(id)) { this.apis.get(id).reveal(); return this.apis.get(id); }
    const p = this.spec.panels.find(x => x.id === id);
    if (!p) return null;
    this.hidden.delete(id);
    const api = this.addPanel(p);
    this.save();
    api.reveal();
    return api;
  }

  hide(id) {
    const api = this.apis.get(id);
    if (!api) return;
    if (api.el.classList.contains('maxed')) this.toggleMax(api.el, api);
    this.grid.removeWidget(api.el);
    this.apis.delete(id);
    this.hidden.add(id);
    this.markCustom();
  }

  /* the reader changed the layout by hand: remember it */
  markCustom() {
    this.custom = true;
    this.save();
  }

  save() {
    const items = this.grid.save(false).map(n => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }));
    store.set(this.key, { items, hidden: [...this.hidden], custom: this.custom });
  }

  reset() {
    store.del(this.key);
    ARB.rerender?.();
  }

  menu(anchor) {
    const hidden = this.spec.panels.filter(p => this.hidden.has(p.id));
    const html = `<h4>Hidden panels</h4>${hidden.length ? hidden.map(p => `<button data-act="show:${esc(p.id)}"><span class="pico" style="width:15px;height:15px">${iconSvg(p.icon)}</span>${esc(p.title)}</button>`).join('') : '<div class="empty">None. Close a panel with × to hide it.</div>'}
      <hr><h4>Layout</h4><button data-act="reset">Reset this section's layout</button>
      <div class="empty">Drag panels by their header. Drag the edge between two panels to resize both; resize a free edge or the corner for one. Double-click a header to maximize. Esc while dragging cancels; ⌘Z / Ctrl+Z undoes the last change.</div>`;
    openMenu(anchor, html, act => {
      if (act === 'reset') this.reset();
      else if (act.startsWith('show:')) { this.show(act.slice(5)); if (this.spec.reloadOnShow) ARB.rerender?.(); }
    });
  }

  destroy() {
    window.removeEventListener('resize', this.onWinResize);
    document.removeEventListener('keydown', this.onKey, true);
    document.querySelector('.board-toast')?.remove();
    try { this.grid.destroy(false); } catch (e) { /* already gone */ }
    document.querySelector('.backdrop')?.remove();
  }
}
