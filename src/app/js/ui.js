// ui.js — 모바일 UI 뼈대: 위 막대, 아래 탭·시트, 실험/부품 탭, 설정, 튜토리얼 안내
import { ic, devIcon } from './icons.js';
import { h, $, paramRow } from './dom.js';
import { CAT, CAT_ORDER } from './devices.js';
import { EXAMPLES, TUTORIALS, autoMount } from './examples.js';
import { Model } from './ui_model.js';
import { Board } from './ui_board.js';
import { CodePane } from './ui_code.js';
import { Measure } from './ui_measure.js';

const TABS = [['exp', '실험', 'flask'], ['model', '모델', 'cube'], ['parts', '부품', 'chip'], ['wire', '배선', 'wire'], ['code', '코드', 'code'], ['meas', '계측', 'wave']];

export class UI {
  constructor(world, gfx, app) {
    this.w = world; this.g = gfx; this.app = app;
    this.tab = 'exp'; this.state = 'half'; this.catSel = '전원'; this.partSel = null; this.placing = null; this.tut = null; this.uid = 0;
    this.panel = $('#panel'); this.sheet = $('#sheet');
    this.board = new Board(this); this.codePane = new CodePane(this); this.measure = new Measure(this); this.model = new Model(this);
    this._top(); this._tabs(); this._grab(); this._coach();
    world.on((what) => this._onWorld(what));
    addEventListener('resize', () => this.layout());
    document.addEventListener('gesturestart', (e) => e.preventDefault()); // iOS: 패널 위 두 손가락 확대로 페이지 전체가 커지는 것을 막는다
    if (window.visualViewport) { visualViewport.addEventListener('resize', () => this.layout()); visualViewport.addEventListener('scroll', () => { if (visualViewport.offsetTop > 0) scrollTo(0, 0); }); }
    this.setTab('exp'); this.layout();
    setInterval(() => this.tick(), 250);
    // 3D 화면 탭: 부착 위치 선택 / 부품 선택
    const cv = $('#view'); let dn = null;
    cv.addEventListener('pointerdown', (e) => { dn = [e.clientX, e.clientY, performance.now()]; });
    cv.addEventListener('pointerup', (e) => { if (!dn) return; const moved = Math.hypot(e.clientX - dn[0], e.clientY - dn[1]); if (moved < 8 && performance.now() - dn[2] < 500) this._tap3d(e.clientX, e.clientY); dn = null; });
  }
  // ------------------------------------------------------------ 위 막대
  _top() {
    const w = this.w;
    $('#subj-ch').innerHTML = ic('chev'); $('#play').innerHTML = ic('pause'); $('#eye').innerHTML = ic('eye'); $('#docs').innerHTML = ic('doc'); $('#gear').innerHTML = ic('gear'); $('#coach-x').innerHTML = ic('x');
    // 재생/일시정지. 넘어진 뒤 동작을 멈추고 쉬는 중이면 같은 동작을 처음부터 다시 시작한다.
    $('#play').onclick = () => { const s = this.w.subj; if (s.aborted) { s.setScenario(s.scenario.id, s.P); this.app.running = true; this._play = ''; return; } this.app.running = !this.app.running; this._play = ''; };
    const speeds = [1, 2, 0.5, 0.25];
    $('#speed').onclick = () => { const i = (speeds.indexOf(this.app.speed) + 1) % speeds.length; this.app.speed = speeds[i]; $('#speed').textContent = speeds[i] + '×'; };
    const pop = (btn, el, build) => { btn.onclick = (e) => { e.stopPropagation(); const open = !el.classList.contains('open'); document.querySelectorAll('.pop').forEach((p) => p.classList.remove('open')); if (open) { build(); const r = btn.getBoundingClientRect(); el.style.top = r.bottom + 6 + 'px'; el.style.left = Math.max(8, Math.min(r.left, innerWidth - 220)) + 'px'; el.classList.add('open'); } }; };
    addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop')) document.querySelectorAll('.pop').forEach((p) => p.classList.remove('open')); });
    pop($('#subj'), $('#subj-pop'), () => { const el = $('#subj-pop'); el.replaceChildren(...[...w.subjects.values()].map((s) => h('button', { class: s.id === w.active ? 'on' : '', role: 'menuitem', html: ic(s.id) + `<span>${s.label}</span>`, onclick: () => { el.classList.remove('open'); this.setSubject(s.id); } }))); });
    const vm = this.g.viewMode; this.showSites = false;
    pop($('#eye'), $('#eye-pop'), () => {
      const el = $('#eye-pop'), skins = [['solid', '피부'], ['clay', '마네킹'], ['xray', '투시'], ['off', '숨김']];
      const seg = h('div', { class: 'seg', style: 'margin:4px' }, skins.map(([k, l]) => h('button', { class: vm.skin === k ? 'on' : '', onclick: () => { this.g.setViewMode({ skin: k }); $('#eye').click(); $('#eye').click(); } }, l)));
      const tg = (label, icon, get, set) => h('button', { class: get() ? 'on' : '', html: ic(icon) + `<span>${label}</span>`, onclick: () => { set(!get()); $('#eye').click(); $('#eye').click(); } });
      el.replaceChildren(seg, tg('근육', 'muscle', () => vm.muscles, (v) => this.g.setViewMode({ muscles: v })), tg('뼈', 'bone', () => vm.bones, (v) => this.g.setViewMode({ bones: v })), tg('부착 위치', 'target', () => this.showSites, (v) => { this.showSites = v; this._sites(); }));
    });
    $('#gear').onclick = () => this.settings();
    this._subjBtn();
  }
  _subjBtn() { const s = this.w.subj; $('#subj-ic').innerHTML = ic(s.id); $('#subj-nm').textContent = s.label; }
  setSubject(id) { if (id === this.w.active) return; this.endPlacing(true); this.partSel = null; this.model.endPick(); this.w.setActive(id); this.model.reset(); this._subjBtn(); this.board.reset(); this.measure.reset(); this.render(); }
  _sites() {
    const all = ['muscle', 'joint', 'mount', 'sole', 'pulse', 'tissue', 'soil', 'light', 'wind', 'stem', 'link', 'strut'];
    if (this.model && this.model.pickFor) { const pf = this.model.pickFor; this.g.showSites(pf === 'at' ? ['mount'] : pf === 'attach' ? ['mount', 'muscle'] : this.model.space === 'ground' ? ['link'] : ['mount', 'muscle', 'link'], this.model.pickSel()); } // 평지에서는 링크와 조립대만, 몸에 붙일 때는 몸의 자리만 고른다
    else if (this.placing) { const d = this.w.device(this.placing), nd = this._need(); this.g.showSites(d ? CAT[d.type].mounts : all, nd && nd.dev === this.placing ? nd.mount : d && d.mount); }
    else this.g.showSites(this.showSites ? all : null);
  }

  // ------------------------------------------------------------ 탭·시트
  _tabs() {
    const nav = $('#tabs');
    nav.replaceChildren(...TABS.map(([id, label, icon]) => h('button', { class: 'tabbtn', id: 'tab-' + id, 'aria-label': label, html: ic(icon) + `<span>${label}</span><i class="dot"></i>`, onclick: () => { if (this.tab === id && this.state !== 'peek') this.setState('peek'); else { this.setTab(id); if (this.state === 'peek') this.setState('half'); } } })));
  }
  setTab(id) {
    if (this.tab === 'wire' && id !== 'wire') this.board.close();
    this.tab = id; for (const [t] of TABS) $('#tab-' + t).classList.toggle('on', t === id);
    if (id !== 'parts') this.endPlacing(true);
    if (id !== 'model') this.model.endPick(); this.g.mech.setSel(id === 'model' ? this.model.sel : null); this.model._plate();
    this.render();
  }
  setState(s) { this.state = s; this.layout(); }
  layout() {
    const H = innerHeight, land = matchMedia('(orientation:landscape) and (max-height:540px)').matches;
    const tabH = $('#tabs').offsetHeight, top = $('#top').getBoundingClientRect().bottom;
    // 화면 키보드가 올라오면(보이는 높이가 줄면) 패널을 키보드 바로 위에 꽉 채운다
    const vv = window.visualViewport, kb = vv ? Math.max(0, H - vv.height - vv.offsetTop) : 0, typing = kb > 120 && !land;
    const px = typing ? Math.max(180, vv.height - top - 8) : this.state === 'peek' ? 26 : this.state === 'full' ? Math.max(200, H - tabH - top - 10) : Math.round(H * 0.4);
    this.sheetPx = px; this.sheet.style.height = px + 'px'; this.sheet.style.bottom = typing ? kb + 'px' : '';
    this.g.resize(innerWidth, innerHeight);
    // 3D 화면에서 패널이 가리는 영역을 알려 피험체가 보이는 부분 가운데에 오게 한다 (전체 화면 시트일 때는 절반 높이 기준 유지)
    const vis = this.state === 'full' || typing ? Math.round(H * 0.4) : px;
    const c = $('#coach'), coachH = this.tut && !land ? c.offsetHeight + 12 : 0;      // 튜토리얼 안내 말풍선이 가리는 만큼도 뺀다
    if (land) this.g.setInset(0, this.sheet.offsetWidth, top); else this.g.setInset(vis + tabH + coachH, 0, top);
    c.style.bottom = (land ? 10 : px + tabH + 8) + 'px'; c.style.visibility = typing || (this.state === 'full' && !land) ? 'hidden' : '';
    if (this.tab === 'wire') this.board.resize(); if (this.tab === 'meas') this.measure.resize(); if (this.tab === 'code') this.codePane.resize();
  }
  _grab() {
    const g = $('#grab'); let y0 = 0, h0 = 0, act = false;
    g.addEventListener('pointerdown', (e) => { act = true; y0 = e.clientY; h0 = this.sheet.offsetHeight; g.setPointerCapture(e.pointerId); this.sheet.classList.add('drag'); });
    g.addEventListener('pointermove', (e) => { if (!act) return; const nh = Math.max(26, Math.min(innerHeight * 0.9, h0 + (y0 - e.clientY))); this.sheet.style.height = nh + 'px'; });
    const end = (e) => { if (!act) return; act = false; this.sheet.classList.remove('drag'); const nh = this.sheet.offsetHeight, H = innerHeight; const moved = Math.abs(e.clientY - y0);
      if (moved < 5) this.setState(this.state === 'half' ? 'full' : this.state === 'full' ? 'peek' : 'half');
      else this.setState(nh < H * 0.22 ? 'peek' : nh < H * 0.62 ? 'half' : 'full'); };
    g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  }
  render() {
    const p = this.panel; p.className = ''; p.scrollTop = 0;
    if (this.tab === 'exp') p.replaceChildren(...this._exp());
    else if (this.tab === 'parts') p.replaceChildren(...this._parts());
    else if (this.tab === 'model') p.replaceChildren(...this.model.view());
    else if (this.tab === 'wire') { p.className = 'fill'; p.replaceChildren(...this.board.view()); this.board.open(); }
    else if (this.tab === 'code') { p.className = 'fill'; p.replaceChildren(...this.codePane.view()); this.codePane.resize(); }
    else if (this.tab === 'meas') { p.replaceChildren(...this.measure.view()); this.measure.resize(); }
    this._coachUpdate();
  }
  _onWorld(what) {
    if (what === 'subject') return;
    if (what === 'build') { if (this.tab === 'parts') this.render(); this.board.dirty = true; this.measure.dirty = true; this.app.changed(); }
    if (what === 'param' || what === 'code') this.app.changed();
    if (what === 'mech') { this.board.dirty = true; this.measure.dirty = true; if (this.tab === 'parts') this.render(); }
    if (what === 'fault') { if (this.tab === 'parts') this.render(); }
    if (what === 'baseline' && this.tab === 'meas') this.measure.refresh();
  }

  // ------------------------------------------------------------ 실험 탭
  _exp() {
    const w = this.w, s = w.subj, out = [];
    out.push(h('div', { class: 'scroll', role: 'tablist', 'aria-label': '시나리오' }, s.scenarios.map((sc) => h('button', { class: 'sc' + (sc === s.scenario ? ' on' : ''), 'data-sc': sc.id, html: ic(sc.icon || 'stand') + `<span>${sc.label}</span>`, onclick: () => { const st = this.tut && this.tut.def.steps[this.tut.step]; s.setScenario(sc.id, st && st.sc && st.sc[0] === sc.id ? st.sc[1] : undefined); w.base = null; w.avg = null; this.app.changed(); this.render(); } }))));
    const ps = (s.scenario.params || []);
    if (ps.length) out.push(h('div', { class: 'card' }, ps.map((p) => paramRow({ ...p, uid: 'sc-' + p.id }, () => s.P[p.id], (v) => { s.setParam(p.id, v); if (w.base || w.avg) { w.avg = null; w.clearBaseline(); } this.app.changed(); }))));
    if (s.actions && s.actions.length) out.push(h('div', { class: 'row wrap' }, s.actions.map((a) => h('button', { class: 'btn ghost', html: ic(a.icon) + `<span>${a.label}</span>`, onclick: () => s.doAction(a.id) }))));
    const ex = EXAMPLES.filter((e) => e.subject === s.id);
    out.push(h('div', { class: 'scroll', style: 'align-items:stretch' },
      TUTORIALS.filter((t) => t.subject === s.id).map((t, i) => h('button', { class: 'sc ex', id: i ? null : 'btn-tut', 'data-tut': t.id, style: 'background:var(--accent);color:var(--on-accent)', html: ic('cap') + `<span>${t.label}</span>`, onclick: () => this.startTutorial(t.id) })),
      ex.map((e) => h('button', { class: 'sc ex', 'data-ex': e.id, html: ic(e.icon) + `<span>${e.label}</span>`, onclick: () => this.loadExample(e.id) }))));
    if (s.mus && !s.spec.isPrep) out.push(h('div', { class: 'card' },
      paramRow({ uid: 'str', label: '근력', unit: '%', min: 40, max: 160, step: 5 }, () => Math.round(s.mus.strength * 100), (v) => { s.mus.strength = v / 100; }),
      paramRow({ uid: 'fat', label: '피로 속도', unit: '배', min: 0, max: 20, step: 1 }, () => s.mus.fatigueRate, (v) => { s.mus.fatigueRate = v; if (!v) s.mus.mf.fill(0); })));
    out.push(h('div', { class: 'row wrap' }, h('button', { class: 'btn ghost', html: ic('trash') + '<span>빌드 비우기</span>', onclick: () => { w.loadBuild(w.active, { scenario: s.scenario.id, P: s.P, devices: [], wires: [] }, false); this.board.reset(); this.codePane.sync(); this.model.reset(); this.render(); } })));
    return out;
  }
  loadExample(id) { const e = EXAMPLES.find((x) => x.id === id); if (!e) return; this.setSubject(e.subject); this.w.loadBuild(e.subject, JSON.parse(JSON.stringify(e.build))); this.model.reset(); this.board.reset(); this.codePane.sync(); this.measure.reset(); this.render(); this.app.changed(); }

  // ------------------------------------------------------------ 부품 탭
  // 맨 위 줄: [＋ 추가] 와 달린 부품 칩. 칩을 고르면 그 부품의 설정 카드, [＋] 를 고르면 카탈로그가 나온다.
  _parts() {
    const w = this.w, out = [], devs = w.build.devices;
    if (this.partSel && !w.device(this.partSel)) this.partSel = null;
    out.push(h('div', { class: 'scroll', id: 'part-strip' },
      h('button', { class: 'chip' + (this.partSel ? '' : ' on'), id: 'btn-add', html: ic('plus') + '<span>추가</span>', onclick: () => { this.partSel = null; this.endPlacing(true); this.render(); } }),
      devs.map((d) => h('button', { class: 'chip num' + (this.partSel === d.id ? ' on' : '') + (d.fault ? ' bad' : ''), 'data-chip': d.id, html: ic(devIcon(d.type)) + `<span>${d.id}</span>`, onclick: () => { if (this.placing && this.placing !== d.id) this.endPlacing(true); this.partSel = d.id; this.render(); } }))));
    const d = this.partSel && w.device(this.partSel);
    if (!d) {
      const cats = CAT_ORDER.filter((c) => Object.values(CAT).some((x) => x.cat === c));
      out.push(h('div', { class: 'seg', style: 'align-self:flex-start' }, cats.map((c) => h('button', { class: c === this.catSel ? 'on' : '', 'data-cat': c, onclick: () => { this.catSel = c; this.render(); } }, c))));
      const kinds = new Set([...w.subj.sites.values()].map((x) => x.kind)); kinds.add('bench');
      const list = Object.values(CAT).filter((x) => x.cat === this.catSel && x.mounts.some((m) => kinds.has(m)));
      out.push(h('div', { class: 'cat-grid', id: 'cat-grid' }, list.map((x) => h('button', { class: 'cat', 'data-type': x.type, html: ic(devIcon(x.type)) + `<span>${x.label}</span>`, onclick: () => this.addPart(x.type) }))));
      return out;
    }
    const def = CAT[d.type], opts = w.mountOptions(d.type), body = opts.some((o) => o.id !== 'bench');
    out.push(h('div', { class: 'card' + (d.fault ? ' fault' : ''), 'data-dev': d.id },
      h('div', { class: 'row' }, h('span', { html: ic(devIcon(d.type)), style: 'display:flex' }), h('span', { class: 'tag' }, d.id), h('span', { class: 'grow', style: 'font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, def.label),
        h('button', { class: 'ib', 'aria-label': '배선 보드에서 보기', html: ic('wire'), onclick: () => { this.setTab('wire'); this.board.sel = { dev: d.id }; this.board._float(); } }),
        h('button', { class: 'ib', 'aria-label': '삭제', html: ic('trash'), onclick: () => { if (this.placing === d.id) this.endPlacing(true); this.partSel = null; w.removeDevice(d.id); } })),
      opts.length > 1 ? h('div', { class: 'row' },
        h('select', { class: 'grow', 'aria-label': '부착 위치', id: 'mount-' + d.id, onchange: (e) => { w.setMount(d.id, opts[e.target.selectedIndex].id); this._sites(); } }, opts.map((o) => h('option', { selected: o.id === d.mount }, o.label))),
        body ? h('button', { class: 'chip' + (this.placing === d.id ? ' on' : ''), 'data-place': d.id, 'aria-label': '몸에서 위치 고르기', html: ic('target') + '<span>몸에서 고르기</span>', onclick: () => (this.placing === d.id ? this.endPlacing() : this.startPlacing(d.id)) }) : null) : null,
      h('div', { class: 'kv', 'data-read': d.id }),
      d.fault ? h('div', { class: 'row' }, h('span', { class: 'note grow' }, d.fault), h('button', { class: 'chip', html: ic('wrench') + '<span>교체</span>', onclick: () => w.repair(d.id) })) : h('div', { class: 'note', 'data-note': d.id }),
      def.params.filter((p) => !p.when || p.when(d.p, d)).map((p) => paramRow({ ...p, uid: d.id + '-' + p.id }, () => d.p[p.id], (v) => { w.setParam(d.id, p.id, v); if (p.opts) this.render(); }))));
    return out;
  }
  addPart(type) {
    const d = this.w.addDevice(type); this.board.place(d); this.partSel = d.id;
    // 튜토리얼 중이면 그 단계의 설계값(모델·정격)을 그대로 넣고, 전원·보드류는 설계된 자리에 바로 단다. 센서·구동기는 달 자리를 직접 누른다.
    const sp = this._spec(d); let put = false;
    if (sp) { for (const k in sp.p || {}) this.w.setParam(d.id, k, sp.p[k]); CAT[d.type].init(d); this.w.dirty = true; if (autoMount(d.type) && sp.mount !== 'bench' && this.w.subj.sites.has(sp.mount)) { this.w.setMount(d.id, sp.mount); put = true; } }
    if (d.mount !== 'bench' && !put) this.startPlacing(d.id); else { if (put) this.g.reveal(sp.mount); this.render(); }
  }
  /** 튜토리얼 부품 단계의 설계표에서 이 부품에 해당하는 줄(같은 종류 가운데 몇 번째인지로 짝짓는다) */
  _spec(d) { const t = this.tut, st = t && t.def.steps[t.step]; if (!st || !st.spec) return null; const k = this.w.build.devices.filter((x) => x.type === d.type).indexOf(d); return st.spec.filter((n) => n.type === d.type)[k] || null; }
  selectPart(id) { if (this.tab !== 'parts') this.setTab('parts'); if (this.state === 'peek') this.setState('half'); this.partSel = id; this.render(); }
  startPlacing(id) { this.placing = id; this.partSel = id; this._sites(); { const d = this.w.device(id); if (d && d.mount !== 'bench') this.g.reveal(d.mount); } if (this.state === 'full') this.setState('half'); if (this.tab !== 'parts') this.setTab('parts'); else this.render(); }
  endPlacing(silent) { if (!this.placing) return; this.placing = null; this._sites(); if (!silent && this.tab === 'parts') this.render(); }
  _tap3d(x, y) {
    const hit = this.g.pick(x, y); if (!hit) return;
    if (hit.site && this.model.pickFor) this.model.picked(hit.site);
    else if (hit.plate && this.model.pickFor) this.model.pickedRef('body:ground');
    else if (hit.site && this.placing) { this.w.setMount(this.placing, hit.site); this._sites(); }
    else if (hit.dev) this.selectPart(hit.dev);
    else if (hit.mech) this.model.select(hit.mech);
  }

  // ------------------------------------------------------------ 주기 갱신(4 Hz)
  tick() {
    const w = this.w, s = w.subj, pills = [];
    pills.push(`<span class="pill num">${w.t.toFixed(1)} s</span>`, `<span class="pill num">${Math.round(this.g.fps)} fps · ${['저', '중', '고', '최고'][this.g.tier]}${this.g.auto ? ' 자동' : ''}</span>`);
    if (this.app.rtf < 0.9 && this.app.running) pills.push(`<span class="pill w1">실시간의 ${(this.app.rtf * 100).toFixed(0)} %</span>`);
    const faults = w.build.devices.filter((d) => d.fault);
    if (faults.length) pills.push(`<span class="pill w2">${ic('wrench')}<b>부품 손상 ${faults.length}</b></span>`);
    const ws = [...s.warn.values()].sort((a, b) => b.level - a.level).slice(0, 3);
    for (const x of ws) if (x.level > 0) pills.push(`<span class="pill w${x.level}">${x.msg}</span>`);
    $('#pills').innerHTML = pills.join('');
    const pk = s.aborted ? 'reset' : this.app.running ? 'pause' : 'play'; if (pk !== this._play) { this._play = pk; $('#play').innerHTML = ic(pk); $('#play').classList.toggle('need', pk === 'reset'); }
    $('#tab-parts').classList.toggle('alert', faults.length > 0);
    if (this.tab === 'parts') {
      for (const ch of this.panel.querySelectorAll('[data-chip]')) { const d = w.device(ch.dataset.chip); ch.classList.toggle('bad', !!(d && d.fault)); }
      const d = this.partSel && w.device(this.partSel), el = d && this.panel.querySelector(`[data-read="${d.id}"]`);
      if (el) { const rd = CAT[d.type].read; el.innerHTML = rd ? rd(d, { subj: s }).map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('') : ''; const n = this.panel.querySelector(`[data-note="${d.id}"]`); if (n) n.textContent = d.note || ''; if (d.fault && !el.closest('.fault')) this.render(); }
    }
    if (this.tab === 'meas') this.measure.tick(); if (this.tab === 'code') this.codePane.tick(); if (this.tab === 'model') this.model.tick();
    this._coachCheck();
  }
  frame() { if (this.tab === 'wire' && this.state !== 'peek') this.board.draw(); if (this.tab === 'meas' && this.state !== 'peek') this.measure.frame(); }

  // ------------------------------------------------------------ 설정
  settings() {
    const g = this.g, app = this.app, box = $('#modal-box'), m = $('#modal'), names = ['저', '중', '고', '최고'];
    const ta = h('textarea', { id: 'io-json', 'aria-label': '빌드 JSON', spellcheck: 'false', placeholder: '빌드 JSON' });
    let armed = false;
    const draw = () => {
      const net = g.net || {}, conn = net.save ? '데이터 절약' : net.type ? net.type.toUpperCase() + (net.mbps ? ` · ${net.mbps} Mbps` : '') : net.mbps ? `약 ${net.mbps} Mbps` : '—';
      box.replaceChildren(
        h('div', { class: 'row' }, h('b', { class: 'grow', style: 'font-family:var(--f-disp);font-size:18px;color:var(--accent)' }, 'WearLab'), h('button', { class: 'ib', 'aria-label': '공유', html: ic('share'), onclick: (e) => { const url = location.href.split('?')[0].split('#')[0], btn = e.currentTarget, ok = () => { btn.innerHTML = ic('check'); setTimeout(() => { btn.innerHTML = ic('share'); }, 1200); }; if (navigator.share) navigator.share({ title: 'WearLab', url }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok).catch(() => {}); } }), h('button', { class: 'ib', 'aria-label': '닫기', html: ic('x'), onclick: () => m.classList.remove('open') })),
        h('div', { class: 'card' }, paramRow({ uid: 'q-auto', label: '화질 자동', toggle: true }, () => (g.auto ? 1 : 0), (v) => { g.auto = !!v; app.changed(); draw(); }),
          h('div', { class: 'row' }, h('span', { style: 'width:84px;font-size:12.5px' }, '화질'), h('div', { class: 'seg' }, names.map((n, i) => h('button', { class: g.tier === i ? 'on' : '', onclick: () => { g.auto = false; g.setTier(i); app.changed(); draw(); } }, n)))),
          paramRow({ uid: 'q-cap', label: '절전 30 fps', toggle: true }, () => (app.cap30 ? 1 : 0), (v) => { app.cap30 = !!v; app.changed(); }),
          h('div', { class: 'kv' }, h('span', {}, '화면 ', h('b', {}, `${Math.round(g.fps)} fps`)), h('span', {}, '해상도 배율 ', h('b', {}, g.renderer.getPixelRatio().toFixed(2))), h('span', {}, '물리 ', h('b', {}, '1000 Hz')), h('span', {}, '연결 ', h('b', {}, conn)), h('span', {}, '모델 자료 ', h('b', {}, `${((g.assetBytes || 0) / 1e6).toFixed(1)} MB`)))),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn ghost', html: ic('copy') + '<span>빌드 복사</span>', onclick: (e) => { const t = JSON.stringify(this.w.serialize()), lab = e.currentTarget.lastChild; ta.value = t; const okFn = () => { lab.textContent = '복사됨'; }; if (navigator.clipboard) navigator.clipboard.writeText(t).then(okFn).catch(() => { ta.select(); }); else ta.select(); } }),
          h('button', { class: 'btn ghost', html: ic('upload') + '<span>붙여넣은 빌드 열기</span>', onclick: () => { try { const d = JSON.parse(ta.value); if (!d || !d.subjects) throw 0; this.endPlacing(true); this.partSel = null; this.w.load(d); this.model.reset(); this.board.reset(); this.codePane.sync(); this.measure.reset(); this._subjBtn(); this.render(); m.classList.remove('open'); } catch (_) { ta.value = ''; ta.focus(); } } }),
          app.downloads ? h('button', { class: 'btn ghost', html: ic('download') + '<span>파일로 저장</span>', onclick: () => app.downloads.save({ filename: 'wearlab-build.json', data: JSON.stringify(this.w.serialize(), null, 1) }).catch(() => {}) }) : null),
        ta,
        h('div', { class: 'row wrap' }, h('a', { class: 'btn ghost', href: $('#docs').href, target: '_blank', rel: 'noopener', html: ic('doc') + '<span>설명서</span>' }), h('span', { class: 'grow' }),
          h('button', { class: 'btn ' + (armed ? 'crit' : 'ghost'), html: ic('reset') + `<span>${armed ? '한 번 더 누르면 초기화' : '모두 초기화'}</span>`, onclick: () => { if (!armed) { armed = true; draw(); } else app.resetAll(); } })));
    };
    draw(); m.classList.add('open'); m.onclick = (e) => { if (e.target === m) m.classList.remove('open'); };
  }

  // ------------------------------------------------------------ 튜토리얼 안내
  _coach() {
    $('#coach-x').onclick = () => this.stopTutorial();
    $('#coach-auto').onclick = () => { const t = this.tut; if (!t) return; const st = t.def.steps[t.step]; if (st && st.auto && (!st.ready || st.ready(this.w))) { st.auto(this.w); this._subjBtn(); this.board.reset(); this.codePane.sync(); this.model.reset(); this.render(); } };
  }
  startTutorial(id) {
    const w = this.w, def = TUTORIALS.find((t) => t.id === id) || TUTORIALS[0]; this.setSubject(def.subject);
    w.loadBuild(def.subject, { scenario: 'stand', devices: [], wires: [] }, false); this.board.reset(); this.codePane.sync(); this.model.reset();
    this.tut = { def, step: 0, doneAt: 0 }; this.setTab('exp'); if (this.state === 'peek') this.setState('half'); $('#coach').classList.add('open'); this.layout(); this._coachUpdate();
  }
  stopTutorial() { this.tut = null; $('#coach').classList.remove('open'); $('#ring').style.display = 'none'; this.board.coachPins = null; for (const [t] of TABS) $('#tab-' + t).firstElementChild.classList.remove('pulse'); }
  _coachCheck() {
    const t = this.tut; if (!t) return; const steps = t.def.steps;
    if (t.step >= steps.length) { if (performance.now() - t.doneAt > 4000) this.stopTutorial(); return; }
    if (steps[t.step].done(this.w)) { t.step++; if (t.step >= steps.length) t.doneAt = performance.now(); else if (steps[t.step].snippet && this.tab === 'code') this.render(); }
    this._coachUpdate();
  }
  /** 튜토리얼 부품 단계에서 아직 채워지지 않은 첫 요구 사항 → {type, mount?, dev?} | null. 같은 종류가 여러 개 필요하면 개수까지 맞춘다. */
  _need() {
    const t = this.tut, st = t && t.def.steps[t.step]; if (!st || !st.need) return null;
    const pool = this.w.build.devices.slice(), open = [];
    for (const n of st.need) { const i = pool.findIndex((d) => d.type === n.type && (!n.mount || d.mount === n.mount)); if (i >= 0) pool.splice(i, 1); else open.push(n); } // 이미 제자리에 있는 것부터 짝짓는다
    for (const n of open) { const i = pool.findIndex((d) => d.type === n.type); if (i < 0) return { type: n.type }; return { type: n.type, mount: n.mount, dev: pool[i].id }; }
    return null;
  }
  _coachUpdate() {
    const t = this.tut; if (!t) return; const steps = t.def.steps, st = steps[t.step];
    $('#coach-dots').innerHTML = steps.map((_, i) => `<i class="${i < t.step ? 'done' : i === t.step ? 'cur' : ''}"></i>`).join('');
    const ring = $('#ring'), auto = $('#coach-auto');
    for (const [id] of TABS) $('#tab-' + id).firstElementChild.classList.toggle('pulse', !!st && st.tab === id && this.tab !== id);
    if (!st) { $('#coach-hint').textContent = '완성'; auto.style.display = 'none'; ring.style.display = 'none'; this.board.coachPins = null; return; }
    $('#coach-hint').textContent = `${t.step + 1}. ${st.hint}`;
    const ready = !st.ready || st.ready(this.w);
    auto.style.display = st.auto ? '' : 'none'; auto.disabled = !ready; auto.innerHTML = ic(ready ? 'play' : 'reset') + `<span>${ready ? '자동' : '측정 중'}</span>`;
    const cp = st.pins && this.tab === 'wire' ? st.pins : null; if (cp !== this.board.coachPins) { this.board.coachPins = cp; this.board._float(); }
    let el = null; const q = (sel) => document.querySelector(sel);
    if (this.tab !== st.tab) el = $('#tab-' + st.tab);
    else if (this.state === 'peek') el = $('#grab');
    else if (st.need) { // 다음에 달 부품, 또는 옮겨야 할 부착 위치로 차례차례 이끈다
      const n = this._need();
      if (n && !n.dev) el = q(`.cat[data-type="${n.type}"]`) || q(`[data-cat="${CAT[n.type].cat}"]`) || q('#btn-add');
      else if (n) { el = this.placing === n.dev ? null : q(`[data-place="${n.dev}"]`) || q(`[data-chip="${n.dev}"]`); if (this.placing === n.dev && this.g.siteSel !== n.mount) this._sites(); }
      if (n && n.mount && this.placing === n.dev) this.g.reveal(n.mount); // 달 자리가 화면 밖이면 보이게 시점을 옮긴다(기구에 달 차례면 기구로 다가간다)
    } else if (st.target) el = (st.snippet && q('#btn-snip')) || q(st.target) || (st.tab === 'model' ? q('#btn-madd') : null);
    ring.classList.toggle('look', !!st.look);
    if (el) {
      let r = el.getBoundingClientRect(); const inPanel = this.panel.contains(el), pr = inPanel ? this.panel.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      if (inPanel && r.width && (r.left < 4 || r.right > innerWidth - 4)) { el.scrollIntoView({ block: 'nearest', inline: 'center' }); r = el.getBoundingClientRect(); } // 가로로 밀려 안 보이는 단추는 끌어온다
      const top = Math.max(r.top, pr.top), bot = Math.min(r.bottom, pr.bottom); // 패널 밖으로 넘친 부분은 잘라 낸다
      if (r.width && bot - top > 12) { Object.assign(ring.style, { display: 'block', left: r.left - 4 + 'px', top: top - 4 + 'px', width: r.width + 8 + 'px', height: bot - top + 8 + 'px' }); return; }
      if (inPanel && r.width) el.scrollIntoView({ block: 'nearest' });
    }
    ring.style.display = 'none';
  }
}
