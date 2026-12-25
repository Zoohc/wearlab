// ui_model.js — 모델링 탭: 링크·이음·스프링·케이블·지지대·시험 물체를 만들어 몸에 붙인다. 고치는 즉시 물리에 반영된다.
import { ic } from './icons.js';
import { h, paramRow } from './dom.js';
import { MATS, SHAPES, JOINTS, ELEMS, OBJS, DIRS, GROUND, groundOf, nextId, shapeProps } from './mech.js';
import { MECHS } from './examples.js';
import { R2D } from './bio.js';

const MM = 1000, LINK_IC = { fixed: 'cube', hinge: 'hinge', slide: 'slide' }, SHAPE_IC = { bar: 'cube', rod: 'rod', ball: 'ball' }, OBJ_IC = { ball: 'ball', cyl: 'cyl', box: 'box' };
const DIMS = { bar: [['폭', 4, 200], ['길이', 5, 400], ['두께', 2, 60]], rod: [['지름', 3, 60], ['길이', 10, 600]], ball: [['지름', 5, 120]] };
const ODIMS = { ball: [['지름', 20, 160]], cyl: [['지름', 20, 120], ['길이', 20, 250]], box: [['가로', 20, 160], ['세로', 20, 160], ['높이', 20, 160]] };
const DEF_DIMS = { bar: [0.018, 0.06, 0.012], rod: [0.01, 0.12], ball: [0.02] }, DEF_ODIMS = { ball: [0.064], cyl: [0.05, 0.11], box: [0.05, 0.05, 0.05] };
const seg = (opts, cur, set, attr = {}) => h('div', { class: 'seg wrapseg', ...attr }, opts.map(([k, l, icn]) => h('button', { class: k === cur ? 'on' : '', 'data-k': k, 'aria-label': l, html: (icn ? ic(icn) : '') + `<span>${l}</span>`, onclick: () => set(k) })));

export class Model {
  constructor(ui) { this.ui = ui; this.w = ui.w; this.sel = null; this.pickFor = null; this.space = 'body'; } // space: 새 부품을 만드는 곳 — 'body' 몸 위, 'ground' 평지(조립대)
  get mech() { return this.w.mech; }
  reset() { this.sel = null; this.pickFor = null; this._looked = false; this.space = this.hasGround() && !this.mech.links.some((l) => l.parent.startsWith('body:') && l.parent !== GROUND) ? 'ground' : 'body'; this.ui.g.mech.setSel(null); this._plate(); }
  // ------------------------------------------------------------ 평지(조립대)에서 만들기
  /** 링크가 속한 덩어리의 뿌리 링크(몸이나 평지에 직접 붙은 것) */
  rootOf(L) { const m = this.mech; let x = L, n = 0; while (x && x.parent.startsWith('link:') && n++ < 80) x = m.links.find((l) => l.id === x.parent.slice(5)); return x || null; }
  isGround(L) { const r = this.rootOf(L); return !!r && r.parent === GROUND; }
  /** 평지에 세워 둔 것이 있는가 */
  hasGround() { const m = this.mech; return m.links.some((l) => l.parent === GROUND) || m.elems.some((e) => (e.a && e.a.ref === GROUND) || (e.b && e.b.ref === GROUND)); }
  /** 조립대를 보일지, 눌러 고를 수 있는지를 3D 쪽에 알린다 */
  _plate() { const mv = this.ui.g.mech; mv.plateOn = this.ui.tab === 'model' && this.space === 'ground' && !!this.w.subj.setMech; mv.platePick = this.ui.tab === 'model' && this.space === 'ground' && !!this.pickFor && this.pickFor !== 'attach' && this.pickFor !== 'at'; }
  setSpace(sp) { if (sp === this.space) return; this.space = sp; this.endPick(); this.sel = null; this.ui.g.mech.setSel(null); this._plate(); this.ui.render(); this._looked = true; if (!this.look() && sp === 'body') this.ui.g.focus(this.w.active, false); }
  /** 평지에 세운 것을 통째로 몸의 한 자리로 옮긴다. 판 위의 배치를 그대로 옮긴다: 판 가운데 → 그 자리, 판의 위쪽 → 피부 바깥, 판의 앞쪽 → 분절의 길이 방향 */
  attachTo(siteId) {
    const m = this.mech, ref = 'body:' + siteId; let n = 0;
    for (const l of m.links) if (l.parent === GROUND) { l.parent = ref; delete l.home; n++; }
    for (const e of m.elems) for (const k of ['a', 'b']) if (e[k] && e[k].ref === GROUND) { e[k] = { ...e[k], ref }; n++; }
    return n;
  }
  /** 몸에 붙인 한 덩어리(뿌리 링크와 거기 딸린 링크·요소)를 평지로 내려 고친다. 붙어 있던 자리는 기억해 두었다가 다시 붙일 때 먼저 권한다 */
  toGround(L) {
    const m = this.mech, root = this.rootOf(L); if (!root || root.parent === GROUND || !root.parent.startsWith('body:')) return;
    const ids = new Set(m.links.filter((l) => this.rootOf(l) === root).map((l) => l.id)), inSet = (a) => !!(a && a.ref && a.ref.startsWith('link:') && ids.has(a.ref.slice(5)));
    root.home = root.parent; root.parent = GROUND;
    for (const e of m.elems) if (inSet(e.a) || inSet(e.b)) for (const k of ['a', 'b']) if (e[k] && e[k].ref.startsWith('body:')) e[k] = { ...e[k], ref: GROUND };
    this.space = 'ground'; this.endPick(); this.apply(true); this._looked = true; this.look();
  }
  /** 몸에 붙이기: 몸의 자리 표식을 띄우고 하나를 누르게 한다 */
  startAttach() { if (!this.hasGround()) return; this.pickFor = 'attach'; this._plate(); this.ui._sites(); if (this.ui.state === 'full') this.ui.setState('half'); this.ui.render(); const g = this.ui.g, home = this.pickSel(); g.focus(this.w.active, false); if (home) setTimeout(() => { if (this.pickFor === 'attach') g.reveal(home); }, 950); }
  item(sel = this.sel) { if (!sel) return null; const m = this.mech, list = sel.kind === 'link' ? m.links : sel.kind === 'elem' ? m.elems : m.objects; return list.find((x) => x.id === sel.id) || null; }
  /** 정의를 고친 뒤 부른다: 물리에 적용하고 저장한다 */
  apply(redraw) { this.w.setMech(); this.ui.app.changed(); this.ui.g.mech.setSel(this.sel); if (redraw) this.ui.render(); }
  /** 기구가 잘 보이게 다가간다(처음 만들었을 때, 견본을 넣었을 때, 항목을 골랐을 때) */
  look() { const g = this.ui.g; g.mech.sync(this.w.subj); return g.focusMech(false, this.space === 'ground' ? 'ground' : this.hasGround() ? 'body' : undefined); }
  /** 고른 항목이 평지(조립대)에 있는가 */
  onPlate(sel) { const it = this.item(sel); if (!it) return false; if (sel.kind === 'link') return this.isGround(it); if (sel.kind === 'obj') return it.at === 'ground'; const g = (a) => !!a && (a.ref === GROUND || (a.ref.startsWith('link:') && this.isGround(this.mech.links.find((l) => l.id === a.ref.slice(5)) || { parent: '' }))); return g(it.a) && g(it.b); }
  select(sel) {
    this.sel = sel; this.endPick(); this.ui.g.mech.setSel(sel);
    const sp = this.onPlate(sel) ? 'ground' : 'body', moved = sp !== this.space; this.space = sp;   // 고른 것이 있는 곳(몸 / 평지)으로 작업 공간도 따라간다
    if (this.ui.tab !== 'model') this.ui.setTab('model'); else this.ui.render(); if (this.ui.state === 'peek') this.ui.setState('half'); if (!this._looked || moved) { this._looked = true; this.look(); }
  }
  // ------------------------------------------------------------ 붙일 자리 고르기(3D 에서 표식을 누른다)
  refs() { // 고를 수 있는 자리: 몸의 부착 부위 + 이미 있는 링크
    const s = this.w.subj, out = [[GROUND, '평지']];
    for (const st of (s.sites0 || s.sites).values()) if (st.body != null && (st.kind === 'mount' || st.kind === 'muscle')) out.push(['body:' + st.id, st.label]);
    for (const l of this.mech.links) out.push(['link:' + l.id, l.name || l.id]);
    return out;
  }
  startPick(what) { this.pickFor = what; this._plate(); this.ui._sites(); if (this.ui.state === 'full') this.ui.setState('half'); this.ui.render(); }
  endPick() { if (!this.pickFor) return; this.pickFor = null; this._plate(); this.ui._sites(); }
  /** 3D 에서 부위 표식을 눌렀다 */
  picked(siteId) {
    const p = this.pickFor; if (!p) return; const st = this.w.subj.sites.get(siteId); if (!st) return;
    if (p === 'attach') { if (st.mech || st.body == null) return; this.attachTo(siteId); this.space = 'body'; this.sel = null; this.endPick(); this.apply(true); this._looked = true; this.look(); return; }
    this.pickedRef(st.mech && st.link ? 'link:' + st.link : 'body:' + siteId, siteId);
  }
  /** 붙일 곳이 정해졌다: ref = 'body:<부위>' | 'link:<링크>' | 평지 */
  pickedRef(ref, siteId) {
    const p = this.pickFor, it = this.item(); if (!p || !it) return; if (this.sel.kind === 'link' && ref === 'link:' + it.id) return;
    if (p === 'parent') { it.parent = ref; delete it.pos; delete it.dir; delete it.home; } else if (p === 'a' || p === 'b') { it[p] = { ref }; delete it.L0; } else if (p === 'at') { if (!siteId) return; it.at = siteId; }
    this.endPick(); this.apply(true); this.look(); // 붙인 자리로 다가가 방금 만든 것을 보여 준다
  }
  pickSel() { const p = this.pickFor; if (p === 'attach') { const r = this.mech.links.find((l) => l.parent === GROUND && l.home); return r ? r.home.slice(5) : null; } // 다시 붙일 때는 붙어 있던 자리를 먼저 권한다
    const it = this.item(); if (!p || !it) return null; const ref = p === 'parent' ? it.parent : p === 'at' ? 'body:' + it.at : it[p] && it[p].ref; if (!ref || ref === GROUND) return null; return ref.startsWith('link:') ? 'K:' + ref.slice(5) : ref.slice(5); }
  // ------------------------------------------------------------ 추가·삭제
  addLink(shape, hinge) {
    const m = this.mech, cur = this.sel && this.sel.kind === 'link' ? this.item() : null, s = this.w.subj, first = [...(s.sites0 || s.sites).values()].find((x) => x.kind === 'mount' && x.side !== 'l');
    const id = nextId(m, 'L');
    if (this.space === 'ground') { // 평지: 첫 링크는 조립대 가운데에 세우고, 그다음부터는 마지막에 만든 링크의 끝에 잇는다. 자리를 따로 고를 필요가 없다
      const prev = [...m.links].reverse().find((l) => this.isGround(l));
      m.links.push({ id, name: '링크 ' + id.slice(1), parent: prev ? 'link:' + prev.id : GROUND, joint: hinge ? 'hinge' : 'fixed', axis: 'x', shape, dims: DEF_DIMS[shape].slice(), mat: 'pla', lim: [-90, 90], q0: 0 });
      this.sel = { kind: 'link', id }; this.apply(true); this._looked = true; this.look(); return;
    }
    const L = { id, name: '링크 ' + id.slice(1), parent: cur ? 'link:' + cur.id : 'body:' + (first ? first.id : [...s.sites.keys()][0]), joint: cur || hinge ? 'hinge' : 'fixed', axis: 'x', shape, dims: DEF_DIMS[shape].slice(), mat: 'pla', lim: [-90, 90], q0: 0 };
    m.links.push(L); this.sel = { kind: 'link', id }; this.apply(false); if (!cur) this.startPick('parent'); else this.ui.render();
  }
  addElem(kind) {
    const m = this.mech, id = nextId(m, 'E'), gnd = this.space === 'ground', ls = gnd ? m.links.filter((l) => this.isGround(l)) : m.links, n = ls.length, s = this.w.subj, sites = [...(s.sites0 || s.sites).values()].filter((x) => x.kind === 'mount');
    // 평지에서는 조립대의 한 점과 마지막 링크(또는 마지막 두 링크) 사이에 건다
    const a = n >= 2 ? { ref: 'link:' + ls[n - 2].id } : gnd ? { ref: GROUND, pos: [0.06, 0, 0] } : { ref: 'body:' + (sites[0] ? sites[0].id : '') }, b = n >= 1 ? { ref: 'link:' + ls[n - 1].id } : gnd ? { ref: GROUND, pos: [0.06, 0, 0.1] } : { ref: 'body:' + (sites[1] ? sites[1].id : '') };
    m.elems.push({ id, name: ELEMS[kind] + ' ' + id.slice(1), kind, a, b, k: kind === 'strut' ? 3000 : kind === 'cable' ? 20000 : 300, c: kind === 'strut' ? 30 : kind === 'cable' ? 40 : 2, pre: 0 });
    this.sel = { kind: 'elem', id }; this.apply(true);
  }
  addObj(shape) {
    const m = this.mech; if (m.objects.length >= 3) return; const id = nextId(m, 'O');
    m.objects.push({ id, name: OBJS[shape], shape, dims: DEF_ODIMS[shape].slice(), mass: shape === 'ball' ? 0.06 : 0.12, at: this.space === 'ground' ? 'ground' : this.w.subj.sites.has('R_palm') ? 'R_palm' : 'none', mu: 0.8 });
    this.sel = { kind: 'obj', id }; this.apply(true);
  }
  addPreset(key) { // 견본을 지금 기구에 더한다(같은 이름이 있으면 그대로 둔다)
    const p = JSON.parse(JSON.stringify(MECHS[key].mech)), m = this.mech;
    if (this.space === 'ground') { // 평지에 세워 놓는다: 몸에 붙던 뿌리는 조립대로(원래 자리는 기억), 시험 물체도 조립대 위로
      for (const l of p.links) if (l.parent.startsWith('body:')) { l.home = l.parent; l.parent = GROUND; }
      for (const e of p.elems) for (const k of ['a', 'b']) if (e[k].ref.startsWith('body:')) e[k].ref = GROUND;
      for (const o of p.objects) o.at = 'ground';
    }
    for (const k of ['links', 'elems', 'objects']) for (const it of p[k]) if (![...m.links, ...m.elems, ...m.objects].some((x) => x.id === it.id)) m[k].push(it);
    this.sel = null; this.apply(true); this._looked = true; this.look();
  }
  remove() {
    const s = this.sel, m = this.mech; if (!s) return;
    if (s.kind === 'link') { // 딸린 링크와 이 링크에 걸린 요소도 함께 지운다
      const gone = new Set([s.id]); let ch = true; while (ch) { ch = false; for (const l of m.links) if (!gone.has(l.id) && l.parent.startsWith('link:') && gone.has(l.parent.slice(5))) { gone.add(l.id); ch = true; } }
      m.links = m.links.filter((l) => !gone.has(l.id)); m.elems = m.elems.filter((e) => ![e.a.ref, e.b.ref].some((r) => r.startsWith('link:') && gone.has(r.slice(5))));
    } else if (s.kind === 'elem') m.elems = m.elems.filter((e) => e.id !== s.id); else m.objects = m.objects.filter((o) => o.id !== s.id);
    this.sel = null; this.apply(true);
  }
  // ------------------------------------------------------------ 화면
  view() {
    const m = this.mech, out = [], s = this.w.subj; if (this.sel && !this.item()) this.sel = null; this._plate();
    const chip = (kind, it, icon) => h('button', { class: 'chip' + (this.sel && this.sel.kind === kind && this.sel.id === it.id ? ' on' : ''), 'data-mi': kind + ':' + it.id, html: ic(icon) + `<span>${it.name || it.id}</span>`, onclick: () => this.select({ kind, id: it.id }) });
    if (!s.setMech) { const box = h('div', { style: 'opacity:.3;pointer-events:none', 'aria-disabled': 'true' }, ...this._catalog(s)); return [box]; } // 뼈대가 없는 피험체(식물)에는 기구를 달 수 없다
    out.push(h('div', { class: 'scroll', id: 'model-strip' },
      h('button', { class: 'chip' + (this.sel ? '' : ' on'), id: 'btn-madd', html: ic('plus') + '<span>추가</span>', onclick: () => { this.sel = null; this.endPick(); this.ui.g.mech.setSel(null); this.ui.render(); } }),
      m.links.map((l) => chip('link', l, LINK_IC[l.joint || 'fixed'])), m.elems.map((e) => chip('elem', e, e.kind || 'spring')), m.objects.map((o) => chip('obj', o, OBJ_IC[o.shape] || 'ball'))));
    const it = this.item();
    if (!it) { out.push(...this._catalog(s)); return out; }
    out.push(this.sel.kind === 'link' ? this._link(it) : this.sel.kind === 'elem' ? this._elem(it) : this._obj(it));
    return out;
  }
  _catalog(s) {
    const out = [], cat = (icon, label, fn, attr = {}) => h('button', { class: 'cat', ...attr, html: ic(icon) + `<span>${label}</span>`, onclick: fn });
    // 만드는 곳: 몸 위에 바로, 또는 평지(조립대)에서 다 만든 뒤 몸에 붙이기
    const gnd = this.space === 'ground', has = this.hasGround();
    out.push(h('div', { class: 'row', id: 'space-row' }, seg([['body', '몸', 'human'], ['ground', '평지', 'plane']], this.space, (k) => this.setSpace(k), { id: 'seg-space' }), h('span', { class: 'grow' }),
      has ? h('button', { class: 'btn' + (this.pickFor === 'attach' ? ' on' : ''), id: 'btn-attach', 'aria-label': '몸에 붙이기', html: ic('attach') + '<span>몸에 붙이기</span>', onclick: () => (this.pickFor === 'attach' ? (this.endPick(), this.ui.render()) : this.startAttach()) }) : null));
    const pre = Object.entries(MECHS).filter(([, v]) => v.subject === s.id && (!gnd || v.flat));
    if (pre.length) out.push(h('div', { class: 'cat-grid', id: 'preset-grid' }, pre.map(([k, v]) => cat(v.icon, v.label, () => this.addPreset(k), { 'data-preset': k, style: 'grid-column:span 2;aspect-ratio:auto;height:58px;flex-direction:row;gap:9px;font-size:12.5px;background:var(--accent);color:var(--on-accent)' }))));
    out.push(h('div', { class: 'cat-grid', id: 'model-grid' },
      Object.entries(SHAPES).map(([k, l]) => cat(SHAPE_IC[k], l, () => this.addLink(k), { 'data-add': 'link:' + k })), cat('hinge', '이음 달린 링크', () => this.addLink('bar', true), { 'data-add': 'hinge' }),
      Object.entries(ELEMS).map(([k, l]) => cat(k, l, () => this.addElem(k), { 'data-add': 'elem:' + k })), h('span', {}),
      Object.entries(OBJS).map(([k, l]) => cat(OBJ_IC[k], l, () => this.addObj(k), { 'data-add': 'obj:' + k }))));
    const c = s.mech;
    out.push(h('div', { class: 'row wrap' }, h('span', { class: 'kv', id: 'mech-kv' }), h('span', { class: 'grow' }),
      this.mech.links.length + this.mech.elems.length + this.mech.objects.length ? h('button', { class: 'btn ghost', id: 'btn-mclear', html: ic('trash') + '<span>기구 비우기</span>', onclick: () => { const mm = this.mech; mm.links = []; mm.elems = []; mm.objects = []; this.sel = null; this.apply(true); } }) : null));
    void c; return out;
  }
  _head(it, icon, extra) {
    return h('div', { class: 'row' }, h('span', { html: ic(icon), style: 'display:flex' }), h('span', { class: 'tag' }, it.id), h('input', { class: 'grow nm', 'aria-label': '이름', value: it.name || '', maxlength: 14, onchange: (e) => { it.name = e.target.value.trim() || it.id; this.apply(true); } }), extra || null,
      h('button', { class: 'ib', 'aria-label': '삭제', html: ic('trash'), onclick: () => this.remove() }));
  }
  _refRow(label, cur, set, key, extra) {
    const opts = this.refs(), on = this.pickFor === key;
    return h('div', { class: 'row' }, h('span', { style: 'width:44px;font-size:12.5px;flex:none' }, label), h('select', { class: 'grow', 'aria-label': label, style: 'min-width:0', onchange: (e) => set(opts[e.target.selectedIndex][0]) }, opts.map((o) => h('option', { selected: o[0] === cur }, o[1]))),
      h('button', { class: 'chip' + (on ? ' on' : ''), 'data-pick': key, 'aria-label': '화면에서 고르기', html: ic('target'), onclick: () => (on ? (this.endPick(), this.ui.render()) : this.startPick(key)) }), extra || null);
  }
  /** 자리를 따로 정하지 않았을 때의 기본 위치: 링크에 붙이면 그 링크의 끝 */
  _tip(ref) { if (!ref || !ref.startsWith('link:')) return [0, 0, 0]; const P = this.mech.links.find((l) => l.id === ref.slice(5)); return [0, P ? shapeProps(P).len : 0, 0]; }
  _sl(uid, label, unit, min, max, step, get, set, log) { return paramRow({ uid: 'm-' + uid, label, unit, min, max, step, log }, get, (v) => { set(v); this.apply(false); }); }
  _xyz(uid, labels, arr, def, unit, min, max, step, k = 1) { return labels.map((lb, i) => this._sl(uid + i, lb, unit, Array.isArray(min) ? min[i] : min, Array.isArray(max) ? max[i] : max, step, () => Math.round(((arr() || def)[i] || 0) * k * 100) / 100, (v) => { const a = (arr() || def).slice(); a[i] = v / k; arr(a); })); }
  _link(L) {
    const jt = L.joint || 'fixed', shape = L.shape || 'bar', isL = L.parent.startsWith('link:'), sp = shapeProps(L), slide = jt === 'slide', u = slide ? MM : 1;
    const lim = L.lim || (slide ? [0, 0.05] : [-90, 90]), defPos = this._tip(L.parent);
    return h('div', { class: 'card', 'data-link': L.id },
      this._head(L, LINK_IC[jt], h('span', { class: 'kv' }, h('b', {}, (sp.m * 1000).toFixed(sp.m < 0.1 ? 1 : 0) + ' g'))),
      this._refRow('붙임', L.parent, (r) => { if (r === 'link:' + L.id) return; L.parent = r; delete L.pos; delete L.dir; delete L.home; this.apply(true); }, 'parent',
        L.parent === GROUND ? h('button', { class: 'chip' + (this.pickFor === 'attach' ? ' on' : ''), 'data-attach': L.id, 'aria-label': '몸에 붙이기', html: ic('attach'), onclick: () => (this.pickFor === 'attach' ? (this.endPick(), this.ui.render()) : this.startAttach()) })
          : !isL ? h('button', { class: 'chip', 'data-toground': L.id, 'aria-label': '평지로 내리기', html: ic('toground'), onclick: () => this.toGround(L) }) : null),
      h('div', { class: 'row wrap' }, seg(Object.entries(JOINTS).map(([k, l]) => [k, l, LINK_IC[k]]), jt, (k) => { L.joint = k; if (k === 'slide') { L.lim = [0, 0.05]; L.q0 = 0; } else { L.lim = [-90, 90]; L.q0 = 0; } this.apply(true); }, { id: 'seg-joint' }),
        jt === 'hinge' ? seg([['x', '가로축'], ['z', '세로축']], L.axis || 'x', (k) => { L.axis = k; this.apply(true); }) : null),
      h('div', { class: 'kv', 'data-mread': L.id }),
      seg(Object.entries(DIRS).map(([k, l]) => [k, l]), L.dir || (isL ? '+y' : '+z'), (k) => { L.dir = k; this.apply(true); }, { id: 'seg-dir' }),
      jt !== 'fixed' ? [this._sl('lo', '범위 최소', slide ? 'mm' : '°', slide ? -200 : -180, slide ? 200 : 180, slide ? 1 : 5, () => Math.round(lim[0] * u), (v) => { L.lim = [Math.min(v / u, (L.lim || lim)[1]), (L.lim || lim)[1]]; }),
        this._sl('hi', '범위 최대', slide ? 'mm' : '°', slide ? -200 : -180, slide ? 200 : 180, slide ? 1 : 5, () => Math.round(lim[1] * u), (v) => { L.lim = [(L.lim || lim)[0], Math.max(v / u, (L.lim || lim)[0])]; }),
        this._sl('k', '스프링', slide ? 'N/m' : 'N·m/rad', 0, slide ? 5000 : 5, slide ? 50 : 0.05, () => L.k || 0, (v) => { L.k = v; }),
        this._sl('d', '감쇠', '', 0, slide ? 60 : 0.2, slide ? 1 : 0.002, () => L.d ?? (slide ? 4 : 0.002), (v) => { L.d = v; })] : null,
      h('div', { class: 'row wrap' }, seg(Object.entries(SHAPES).map(([k, l]) => [k, l, SHAPE_IC[k]]), shape, (k) => { L.shape = k; L.dims = DEF_DIMS[k].slice(); this.apply(true); }, { id: 'seg-shape' }),
        h('select', { 'aria-label': '재질', style: 'width:118px', onchange: (e) => { L.mat = Object.keys(MATS)[e.target.selectedIndex]; this.apply(true); } }, Object.entries(MATS).map(([k, v]) => h('option', { selected: k === (L.mat || 'pla') }, v.label)))),
      DIMS[shape].map(([lb, mn, mx], i) => this._sl('dim' + i, lb, 'mm', mn, mx, 1, () => Math.round((L.dims[i] ?? DEF_DIMS[shape][i]) * MM), (v) => { L.dims[i] = v / MM; })),
      this._xyz('pos', ['옆', '길이 방향', '바깥'], (a) => (a ? (L.pos = a) : L.pos), defPos, 'mm', [-150, -150, -60], [150, 300, 200], 1, MM),
      this._xyz('rot', ['기울임 X', '돌림', '기울임 Z'], (a) => (a ? (L.rot = a) : L.rot), [0, 0, 0], '°', -180, 180, 5));
  }
  _elem(E) {
    const kind = E.kind || 'spring', end = (key, label) => [this._refRow(label, E[key].ref, (r) => { E[key] = { ref: r }; delete E.L0; this.apply(true); }, key),
      this._xyz(key + 'p', ['옆', '길이 방향', '바깥'], (a) => (a ? ((E[key].pos = a), delete E.L0) : E[key].pos), this._tip(E[key].ref), 'mm', [-150, -150, -60], [150, 300, 200], 1, MM)];
    return h('div', { class: 'card', 'data-elem': E.id },
      this._head(E, kind),
      seg(Object.entries(ELEMS).map(([k, l]) => [k, l, k]), kind, (k) => { E.kind = k; this.apply(true); }, { id: 'seg-ekind' }),
      h('div', { class: 'kv', 'data-mread': E.id }),
      end('a', '끝 A'), end('b', '끝 B'),
      this._sl('ek', '강성', 'N/m', 50, 60000, 1, () => E.k ?? 300, (v) => { E.k = v; }, true),
      this._sl('ec', '감쇠', 'N·s/m', 0, 300, 1, () => E.c ?? 2, (v) => { E.c = v; }),
      kind !== 'cable' ? this._sl('ep', '미는 힘', 'N', 0, 400, 1, () => E.pre || 0, (v) => { E.pre = v; }) : null);
  }
  _obj(O) {
    const shape = O.shape || 'ball', s = this.w.subj, hands = [['R_palm', '오른손'], ['L_palm', '왼손']].filter(([k]) => s.sites.has(k));
    return h('div', { class: 'card', 'data-obj': O.id },
      this._head(O, OBJ_IC[shape], h('button', { class: 'ib', id: 'btn-replace', 'aria-label': '다시 올려놓기', html: ic('reset'), onclick: () => { const c = s.mech, o = c && c.objs.find((x) => x.id === O.id); if (o) { o.live = false; o.drops = 0; o.carried = 0; o.down = 0; } } })),
      h('div', { class: 'row wrap' }, seg(Object.entries(OBJS).map(([k, l]) => [k, l, OBJ_IC[k]]), shape, (k) => { O.shape = k; O.dims = DEF_ODIMS[k].slice(); this.apply(true); }, { id: 'seg-oshape' }),
        seg([...hands, ['none', '바닥'], ['ground', '평지']], O.at || (hands.length ? 'R_palm' : 'none'), (k) => { O.at = k; delete O.off; this.apply(true); }, { id: 'seg-oat' })),
      h('div', { class: 'kv', 'data-mread': O.id }),
      ODIMS[shape].map(([lb, mn, mx], i) => this._sl('od' + i, lb, 'mm', mn, mx, 1, () => Math.round((O.dims[i] ?? DEF_ODIMS[shape][i]) * MM), (v) => { O.dims[i] = v / MM; })),
      this._sl('om', '무게', 'g', 20, 3000, 1, () => Math.round((O.mass ?? 0.06) * 1000), (v) => { O.mass = v / 1000; }, true),
      this._sl('omu', '마찰', '', 0.05, 1.5, 0.05, () => O.mu ?? 0.8, (v) => { O.mu = v; }),
      O.at === 'ground' ? this._xyz('ooff', ['옆', '길이 방향'], (a) => (a ? (O.off = a) : O.off), [0, 0.1, 0], 'mm', -Math.round(groundOf(s).half * 900), Math.round(groundOf(s).half * 900), 5, MM) : null);
  }
  // ------------------------------------------------------------ 4 Hz 읽기 갱신
  tick() {
    const c = this.w.subj.mech, kv = document.getElementById('mech-kv');
    if (kv) kv.innerHTML = c && !c.empty ? `<span>기구 질량 <b>${(c.mass * 1000).toFixed(0)} g</b></span><span>자유도 <b>${c.links.filter((l) => l.dof >= 0).length}</b></span>` + (c.errs.length ? `<span style="color:var(--crit)">붙일 곳 없음 <b>${c.errs.join(' ')}</b></span>` : '') : '';
    const s = this.sel, el = s && document.querySelector(`[data-mread="${s.id}"]`); if (!el || !c) return;
    const subj = this.w.subj; let t = '';
    if (s.kind === 'link') { const l = c.linkById.get(s.id); if (l) { if (l.dof >= 0) { const sl = l.src.joint === 'slide', q = subj.mb.q[l.dof]; t += `<span>${sl ? '위치' : '각도'} <b>${sl ? (q * MM).toFixed(1) + ' mm' : (q * R2D).toFixed(1) + ' °'}</b></span>`; } t += `<span>닿는 힘 <b>${l.fnAvg.toFixed(1)} N</b></span>`; } else t = '<span style="color:var(--crit)">붙일 곳 없음</span>'; }
    else if (s.kind === 'elem') { const e = c.elemById.get(s.id); if (e) t = `<span>길이 <b>${(e.L * MM).toFixed(1)} mm</b></span><span>${e.Tavg >= 0 ? '당기는 힘' : '미는 힘'} <b>${Math.abs(e.Tavg).toFixed(1)} N</b></span>`; else t = '<span style="color:var(--crit)">붙일 곳 없음</span>'; }
    else { const o = c.objs.find((x) => x.id === s.id); if (o) t = `<span>${!o.live ? '손바닥이 위를 볼 때 놓임' : o.held ? (o.src.at === 'ground' || o.src.at === 'none' ? '들림' : '손에 있음') : o.p[1] - (o.fy || 0) < o.bound + 0.03 ? (o.src.at === 'ground' ? '평지' : '바닥') : '떨어지는 중'}</span>` + (o.src.at === 'ground' || o.src.at === 'none' ? `<span>높이 <b>${Math.max(0, Math.round((o.p[1] - (o.fy || 0) - o.bound) * MM))} mm</b></span>` : `<span>떨어뜨림 <b>${o.drops}</b></span><span>뒤집어 버팀 <b>${o.carried}</b></span>`) + `<span>닿는 힘 <b>${o.fn.toFixed(1)} N</b></span>`; }
    el.innerHTML = t;
  }
}
