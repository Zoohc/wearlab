// ui_board.js — 2D 배선 보드. 부품은 블록, 핀은 점. 핀을 차례로 두 번 누르면 전선이 이어진다.
import { CAT, WIRE_A } from './devices.js';
import { ic } from './icons.js';
import { h } from './dom.js';

const BW = 128, PITCH = 25, HEAD = 30, GAP = 62;
const MCU_SIDES = [['VIN', '5V', '3V3', 'GND', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'], ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13']];
const CAT_COL = { 전원: 0, 센서: 0, 기본: 0, 제어: 1, 구동: 2 };
const CAT_TINT = { 전원: '#3b2220', 센서: '#18342a', 기본: '#262b33', 제어: '#16303f', 구동: '#3a2d16' };
const KIND_COL = { pwr: '#ff5a48', gnd: '#9aa5b1', sig: '#5aa8ff' };
const shown = (c) => (c === '#20262e' ? '#7c8693' : c); // 어두운 판에서도 검은 선이 보이게
const PALETTE = ['#d8392b', '#20262e', '#e8a013', '#2a7de1', '#1f9d6b', '#8a4fd6', '#e0559a', '#7a8794'];
const AWGS = [18, 22, 26];
const fmtV = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' V';
const fmtI = (i) => { const a = Math.abs(i); return a >= 1 ? i.toFixed(2) + ' A' : a >= 1e-3 ? (i * 1e3).toFixed(a >= 0.1 ? 0 : 1) + ' mA' : (i * 1e6).toFixed(0) + ' µA'; };

// 핀이 나오는 쪽: 전원·센서·기본 부품은 오른쪽(가운데 MCU 를 향함), 구동 부품은 왼쪽, MCU 는 양쪽
function sidesOf(type) {
  const def = CAT[type], pins = def.pins;
  if (type === 'mcu') return [MCU_SIDES[0].map((id) => pins.find((p) => p.id === id)), MCU_SIDES[1].map((id) => pins.find((p) => p.id === id))];
  return def.cat === '구동' ? [pins, []] : [[], pins];
}
const blockH = (type) => { const [l, r] = sidesOf(type); return HEAD + Math.max(l.length, r.length, 1) * PITCH + 8; };

export class Board {
  constructor(ui) {
    this.ui = ui; this.w = ui.w;
    this.cv = h('canvas', { 'aria-label': '배선 보드' }); this.ctx = this.cv.getContext('2d');
    this.z = 0.8; this.ox = 20; this.oy = 20; this.sel = null; this.meter = false; this.probe = [null, null]; this.awg = 22;
    this.coachPins = null; this.needFit = true; this.dirty = true; this.frameN = 0; this.ptr = new Map(); this.gest = null;
    this.float = h('div', { id: 'wbar', role: 'toolbar', 'aria-label': '배선 선택' });
    this.empty = h('button', { class: 'btn ghost', style: 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)', html: ic('chip') + ic('plus'), 'aria-label': '부품 추가', onclick: () => ui.setTab('parts') });
    this._events();
  }
  // ------------------------------------------------------------ 배치
  reset() { this.sel = null; this.probe = [null, null]; this.needFit = true; this.dirty = true; for (const d of this.w.build.devices) if (d.bx == null) this.place(d); this._float(); }
  place(d) {
    const def = CAT[d.type], col = CAT_COL[def.cat] ?? 0, x = col * (BW + GAP);
    let y = 0; for (const o of this.w.build.devices) if (o !== d && o.bx != null && Math.abs(o.bx - x) < BW) y = Math.max(y, o.by + blockH(o.type) + 18);
    d.bx = x; d.by = y; this.dirty = true;
  }
  pinPos(d, pinId) {
    const [l, r] = sidesOf(d.type); let i = l.findIndex((p) => p.id === pinId);
    if (i >= 0) return [d.bx, d.by + HEAD + (i + 0.5) * PITCH, -1];
    i = r.findIndex((p) => p.id === pinId); return [d.bx + BW, d.by + HEAD + (Math.max(i, 0) + 0.5) * PITCH, 1];
  }
  refPos(ref) { const k = ref.indexOf('.'), d = this.w.device(ref.slice(0, k)); return d && d.bx != null ? this.pinPos(d, ref.slice(k + 1)) : null; }
  fit() {
    const ds = this.w.build.devices.filter((d) => d.bx != null), W = this.cv.clientWidth, H = this.cv.clientHeight; if (!W || !H) return; this.needFit = false; this.userView = false;
    if (!ds.length) { this.z = 0.9; this.ox = W / 2; this.oy = H / 2; return; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const d of ds) { x0 = Math.min(x0, d.bx - 16); y0 = Math.min(y0, d.by); x1 = Math.max(x1, d.bx + BW + 16); y1 = Math.max(y1, d.by + blockH(d.type)); }
    const m = 14, fb = 0;
    this.z = Math.max(0.3, Math.min(1.25, (W - 2 * m) / (x1 - x0), (H - 2 * m - fb) / (y1 - y0)));
    this.ox = (W - (x1 - x0) * this.z) / 2 - x0 * this.z; this.oy = (H - fb - (y1 - y0) * this.z) / 2 - y0 * this.z;
  }
  // ------------------------------------------------------------ 화면 구성
  view() {
    const awg = h('div', { class: 'seg', role: 'group', 'aria-label': '새 전선 굵기' }, AWGS.map((a) => h('button', { class: a === this.awg ? 'on' : '', onclick: () => { this.awg = a; this.ui.render(); } }, 'AWG' + a)));
    const bar = h('div', { class: 'row' },
      h('button', { class: 'chip' + (this.meter ? ' on' : ''), id: 'btn-meter', html: ic('meter') + '<span>멀티미터</span>', onclick: () => { this.meter = !this.meter; this.sel = null; this.probe = [null, null]; this.ui.render(); } }),
      h('span', { class: 'grow' }), awg, h('button', { class: 'ib', 'aria-label': '전체 보기', html: ic('grid'), onclick: () => { this.needFit = true; } }));
    return [bar, h('div', { id: 'board' }, this.cv, this.empty), this.float];
  }
  open() { for (const d of this.w.build.devices) if (d.bx == null) this.place(d); this.resize(); this._float(); }
  close() { this.sel = null; }
  resize() { const c = this.cv, dpr = Math.min(devicePixelRatio || 1, 3), W = c.clientWidth, H = c.clientHeight; if (!W || !H) return; if (W !== this.lastW || H !== this.lastH) { this.lastW = W; this.lastH = H; if (!this.userView) this.needFit = true; } // 패널 크기가 바뀌면, 사용자가 직접 옮기지 않은 한 다시 맞춘다
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); } this.dpr = dpr; }

  // ------------------------------------------------------------ 입력
  _events() {
    const c = this.cv, pos = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId); const p = pos(e); this.ptr.set(e.pointerId, p);
      if (this.ptr.size === 1) { const hit = this.hit(p[0], p[1]); this.gest = { p0: p, last: p, moved: false, hit, t: performance.now(), d0: hit && hit.dev ? [hit.dev.bx, hit.dev.by] : null }; }
      else if (this.ptr.size === 2) { const [a, b] = [...this.ptr.values()]; this.gest = { pinch: true, d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this.z, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ox: this.ox, oy: this.oy }; }
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.ptr.has(e.pointerId)) return; const p = pos(e); this.ptr.set(e.pointerId, p); const g = this.gest; if (!g) return;
      if (g.pinch && this.ptr.size >= 2) {
        const [a, b] = [...this.ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const z = Math.max(0.25, Math.min(2.4, g.z * d / Math.max(g.d, 1))); const bx = (g.mid[0] - g.ox) / g.z, by = (g.mid[1] - g.oy) / g.z;
        this.z = z; this.ox = mid[0] - bx * z; this.oy = mid[1] - by * z; this.userView = true; return;
      }
      if (g.pinch) return;
      const dx = p[0] - g.p0[0], dy = p[1] - g.p0[1]; if (!g.moved && Math.hypot(dx, dy) > 7) g.moved = true; if (!g.moved) return;
      if (g.hit && g.hit.dev && !g.hit.pin) { g.hit.dev.bx = g.d0[0] + dx / this.z; g.hit.dev.by = g.d0[1] + dy / this.z; }
      else { this.ox += p[0] - g.last[0]; this.oy += p[1] - g.last[1]; this.userView = true; }
      g.last = p;
    });
    const up = (e) => {
      if (!this.ptr.has(e.pointerId)) return; this.ptr.delete(e.pointerId); const g = this.gest;
      if (this.ptr.size === 0) { if (g && !g.pinch && !g.moved && performance.now() - g.t < 600) this.tap(g.hit); else if (g && g.moved && g.hit && g.hit.dev) this.ui.app.changed(); this.gest = null; }
      else if (this.ptr.size === 1) { const p = [...this.ptr.values()][0]; this.gest = { p0: p, last: p, moved: true, hit: null, t: 0 }; }
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); const p = pos(e), z = Math.max(0.25, Math.min(2.4, this.z * Math.exp(-e.deltaY * 0.0015))), bx = (p[0] - this.ox) / this.z, by = (p[1] - this.oy) / this.z; this.z = z; this.ox = p[0] - bx * z; this.oy = p[1] - by * z; this.userView = true; }, { passive: false });
  }
  /** 화면 좌표 → {dev, pin?} | {wire} | null */
  hit(x, y) {
    const z = this.z, bx = (x - this.ox) / z, by = (y - this.oy) / z, w = this.w, devs = w.build.devices;
    let best = null, bd = Math.max(15, 19 * Math.min(1, z)) / z;
    for (const d of devs) { if (d.bx == null) continue; for (const p of CAT[d.type].pins) { const q = this.pinPos(d, p.id), dd = Math.hypot(q[0] - bx, q[1] - by); if (dd < bd) { bd = dd; best = { dev: d, pin: p.id }; } } }
    if (best) return best;
    for (let i = devs.length - 1; i >= 0; i--) { const d = devs[i]; if (d.bx != null && bx >= d.bx && bx <= d.bx + BW && by >= d.by && by <= d.by + blockH(d.type)) return { dev: d }; }
    let bw = null, wd = 13 / z;
    for (const wr of w.build.wires) { const c = this._curve(wr); if (!c) continue; for (let t = 0; t <= 1.0001; t += 1 / 18) { const u = 1 - t, px = u * u * u * c[0] + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6], py = u * u * u * c[1] + 3 * u * u * t * c[3] + 3 * u * t * t * c[5] + t * t * t * c[7], dd = Math.hypot(px - bx, py - by); if (dd < wd) { wd = dd; bw = wr; } } }
    return bw ? { wire: bw } : null;
  }
  tap(hit) {
    const w = this.w;
    if (!hit) { this.sel = null; if (this.meter) this.probe = [null, null]; }
    else if (hit.pin) {
      const ref = hit.dev.id + '.' + hit.pin;
      if (this.meter) { if (!this.probe[0] || this.probe[1]) this.probe = [ref, null]; else if (this.probe[0] !== ref) this.probe[1] = ref; }
      else if (this.sel && this.sel.pin && this.sel.pin !== ref) { const made = w.addWire(this.sel.pin, ref, { awg: this.awg }); this.sel = made ? { wire: made } : null; }
      else this.sel = this.sel && this.sel.pin === ref ? null : { pin: ref, tdev: null };
    } else if (hit.wire) this.sel = { wire: hit.wire };
    else if (hit.dev) this.sel = { dev: hit.dev.id };
    this._float();
  }
  // ------------------------------------------------------------ 아래 선택 막대: 캔버스를 가리지 않는 한 줄. 부품 → 핀 → 상대 부품 → 상대 핀 순서로 버튼만 눌러도 배선된다.
  _needPairs() { // 튜토리얼에서 아직 잇지 않은 핀 쌍
    const out = []; if (this.coachPins) for (const [a, b] of this.coachPins) if (this.w.pinInfo(a) && this.w.pinInfo(b) && !this.w.connected(a, b)) out.push([a, b]); return out;
  }
  _float() {
    const f = this.float, w = this.w, s = this.sel; this.empty.style.display = w.build.devices.length ? 'none' : '';
    const show = (...kids) => f.replaceChildren(...kids.flat(Infinity).filter(Boolean));
    const scroll = (...kids) => h('div', { class: 'scroll grow' }, kids);
    const dot = (kind) => h('i', { style: `width:8px;height:8px;border-radius:50%;background:${KIND_COL[kind] || KIND_COL.sig};flex:none` });
    const back = (fn) => h('button', { class: 'ib', 'aria-label': '뒤로', html: ic('chev'), style: 'transform:rotate(90deg)', onclick: fn });
    const need = this._needPairs(), needSet = new Set(need.flat()), needDev = (id, set) => [...set].some((r) => r.startsWith(id + '.'));
    if (this.meter) { const [a, b] = this.probe; return show(h('span', { html: ic('meter'), style: 'display:flex;padding:0 4px' }), h('span', { class: 'tag', style: 'color:#d8392b' }, a || '＋'), h('span', { class: 'tag' }, b || '－'), h('b', { class: 'num grow', id: 'bf-v', style: 'text-align:right;font-size:15px;padding-right:8px' }, '')); }
    if (s && s.wire) { const wr = s.wire;
      return show(h('span', { class: 'num grow', id: 'bf-v', style: 'font-size:12px;padding-left:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, ''),
        h('div', { class: 'seg' }, AWGS.map((a) => h('button', { class: a === wr.awg ? 'on' : '', 'aria-label': 'AWG ' + a, onclick: () => { wr.awg = a; w.dirty = true; w.emit('build'); this._float(); } }, String(a)))),
        h('button', { class: 'ib', 'aria-label': '전선 색', onclick: () => { wr.color = PALETTE[(PALETTE.indexOf(wr.color) + 1) % PALETTE.length]; w.emit('build'); this._float(); } }, h('i', { style: `width:24px;height:24px;border-radius:50%;background:${shown(wr.color)};border:2px solid rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.5)` })),
        h('button', { class: 'ib', 'aria-label': '전선 삭제', html: ic('trash'), onclick: () => { w.removeWire(wr); this.sel = null; this._float(); } })); }
    if (s && s.pin) {
      const src = s.pin, conns = w.build.wires.filter((x) => x.a === src || x.b === src), partners = new Set(need.filter((p) => p.includes(src)).map((p) => (p[0] === src ? p[1] : p[0])));
      const head = h('button', { class: 'chip num on', 'aria-label': src + ' 선택 해제', onclick: () => { this.sel = null; this._float(); } }, h('span', {}, src), h('span', { html: ic('x'), style: 'display:flex;opacity:.7' }));
      const td = s.tdev && w.device(s.tdev);
      if (td) return show(head, back(() => { s.tdev = null; this._float(); }), scroll(h('span', { class: 'tag', style: 'align-self:center' }, td.id),
        CAT[td.type].pins.filter((p) => td.id + '.' + p.id !== src).map((p) => { const ref = td.id + '.' + p.id, has = conns.some((x) => x.a === ref || x.b === ref); return h('button', { class: 'chip num' + (partners.has(ref) ? ' need' : ''), disabled: has, onclick: () => { w.addWire(src, ref, { awg: this.awg }); s.tdev = null; this._float(); } }, dot(p.kind), h('span', {}, p.label)); })));
      return show(head, scroll(
        conns.map((x) => { const o = x.a === src ? x.b : x.a; return h('button', { class: 'chip num', 'aria-label': o + ' 연결 끊기', style: `border-color:${x.color}`, onclick: () => { w.removeWire(x); this._float(); } }, h('span', {}, o), h('span', { html: ic('x'), style: 'display:flex;opacity:.55' })); }),
        h('span', { html: ic('wire'), style: 'display:flex;align-self:center;opacity:.6' }),
        w.build.devices.map((d) => h('button', { class: 'chip num' + (needDev(d.id, partners) ? ' need' : ''), onclick: () => { s.tdev = d.id; this._float(); } }, d.id))));
    }
    if (s && s.dev) { const d = w.device(s.dev); if (d) return show(back(() => { this.sel = null; this._float(); }), h('span', { class: 'tag' }, d.id),
      scroll(CAT[d.type].pins.map((p) => h('button', { class: 'chip num' + (needSet.has(d.id + '.' + p.id) ? ' need' : ''), onclick: () => { this.sel = { pin: d.id + '.' + p.id, tdev: null }; this._float(); } }, dot(p.kind), h('span', {}, p.label)))),
      h('button', { class: 'ib', 'aria-label': '부품 설정', html: ic('gear'), onclick: () => this.ui.selectPart(d.id) }),
      h('button', { class: 'ib', 'aria-label': '부품 삭제', html: ic('trash'), onclick: () => { w.removeDevice(d.id); this.sel = null; this._float(); } }));
      this.sel = null; }
    show(scroll(w.build.devices.map((d) => h('button', { class: 'chip num' + (needDev(d.id, needSet) ? ' need' : ''), onclick: () => { this.sel = { dev: d.id }; this._float(); } }, d.id))));
  }
  _live() {
    const w = this.w, s = this.sel;
    if (s && ((s.pin && !w.pinInfo(s.pin)) || (s.wire && !w.build.wires.includes(s.wire)) || (s.dev && !w.device(s.dev)))) { this.sel = null; return this._float(); }
    const n = w.build.devices.length + ':' + (this._needPairs().length); if (n !== this._barKey) { this._barKey = n; return this._float(); } // 부품 수·남은 안내가 바뀌면 막대를 다시 그린다
    const el = this.float.querySelector('#bf-v'); if (!el) return;
    if (this.meter) { const [a, b] = this.probe; el.textContent = a && b && w.pinInfo(a) && w.pinInfo(b) ? fmtV(w.pinVolt(a, b)) + (w.connected(a, b) ? '  ·  0 Ω' : '') : a && w.pinInfo(a) ? fmtV(w.pinVolt(a)) : ''; }
    else if (s && s.wire) { const i = w.wireCurrent(s.wire); el.textContent = `${fmtI(Math.abs(i))} / ${WIRE_A[s.wire.awg]} A · ${(s.wire.len || 0).toFixed(2)} m`; el.style.color = s.wire.hot ? '#ff5a48' : ''; }
  }
  // ------------------------------------------------------------ 그리기
  _curve(wr) {
    const a = this.refPos(wr.a), b = this.refPos(wr.b); if (!a || !b) return null;
    const k = Math.max(38, Math.min(150, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.45));
    return [a[0], a[1], a[0] + a[2] * k, a[1], b[0] + b[2] * k, b[1], b[0], b[1]];
  }
  draw() {
    if ((this.frameN++ & 1) && !this.gest) return;
    const c = this.cv, ctx = this.ctx, w = this.w; if (!c.clientWidth) return; this.resize(); if (this.needFit) this.fit();
    if (w.dirty) w.rebuild();
    if ((this.frameN & 15) === 0) this._live();
    const dpr = this.dpr, z = this.z, W = c.clientWidth, H = c.clientHeight, now = performance.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    // 모눈
    const gs = 25 * z * (z < 0.5 ? 4 : z < 1 ? 2 : 1); ctx.fillStyle = 'rgba(255,255,255,.07)';
    for (let x = ((this.ox % gs) + gs) % gs; x < W; x += gs) for (let y = ((this.oy % gs) + gs) % gs; y < H; y += gs) ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * this.ox, dpr * this.oy);
    const devs = w.build.devices, sel = this.sel, selDev = sel && sel.dev;
    // 블록
    for (const d of devs) {
      if (d.bx == null) this.place(d);
      const def = CAT[d.type], hh = blockH(d.type), x = d.bx, y = d.by, on = selDev === d.id;
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 10 * z * dpr; ctx.shadowOffsetY = 2 * z * dpr;
      ctx.fillStyle = '#191d23'; rr(ctx, x, y, BW, hh, 9); ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.save(); rr(ctx, x, y, BW, hh, 9); ctx.clip(); ctx.fillStyle = d.fault ? '#5c241f' : CAT_TINT[def.cat] || '#262b33'; ctx.fillRect(x, y, BW, HEAD); ctx.restore();
      ctx.lineWidth = on || d.fault ? 2 : 1; ctx.strokeStyle = d.fault ? '#ff5a48' : on ? '#35c8ff' : 'rgba(255,255,255,.13)'; rr(ctx, x, y, BW, hh, 9); ctx.stroke();
      ctx.fillStyle = '#e9edf2'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = '500 11.5px "IBM Plex Mono", ui-monospace, monospace'; ctx.fillText(d.id, x + 9, y + HEAD / 2 + 0.5);
      const idw = ctx.measureText(d.id).width; ctx.font = '500 11px "IBM Plex Sans KR", system-ui, sans-serif'; ctx.fillStyle = '#9aa5b1'; ctx.fillText(clip(ctx, def.label, BW - idw - 24), x + 15 + idw, y + HEAD / 2 + 0.5);
      const [L, R] = sidesOf(d.type);
      for (const [list, side] of [[L, -1], [R, 1]]) list.forEach((p, i) => {
        const px = side < 0 ? x : x + BW, py = y + HEAD + (i + 0.5) * PITCH, ref = d.id + '.' + p.id, isSel = (sel && sel.pin === ref) || this.probe[0] === ref || this.probe[1] === ref;
        ctx.font = '500 10.5px "IBM Plex Mono", ui-monospace, monospace'; ctx.fillStyle = '#d5dbe2'; ctx.textAlign = side < 0 ? 'left' : 'right'; ctx.fillText(p.label, px - side * 11, py + 0.5);
        if (on || isSel) { ctx.fillStyle = '#8f9aa6'; ctx.font = '400 9.5px "IBM Plex Mono", ui-monospace, monospace'; ctx.textAlign = side < 0 ? 'right' : 'left'; ctx.fillText(fmtV(w.pinVolt(ref)), px + side * 10, py - 9); }
        ctx.beginPath(); ctx.arc(px, py, isSel ? 7.5 : 5.5, 0, 7); ctx.fillStyle = isSel ? '#35c8ff' : '#0f1216'; ctx.fill(); ctx.lineWidth = 2.2; ctx.strokeStyle = isSel ? '#35c8ff' : KIND_COL[p.kind] || KIND_COL.sig; ctx.stroke();
      });
    }
    // 전선
    ctx.lineCap = 'round';
    for (const wr of w.build.wires) {
      const cu = this._curve(wr); if (!cu) continue; const isSel = sel && sel.wire === wr, lw = wr.awg === 18 ? 4.4 : wr.awg === 26 ? 2.2 : 3.2;
      const path = () => { ctx.beginPath(); ctx.moveTo(cu[0], cu[1]); ctx.bezierCurveTo(cu[2], cu[3], cu[4], cu[5], cu[6], cu[7]); };
      if (isSel || wr.hot) { path(); ctx.lineWidth = lw + 6; ctx.strokeStyle = wr.hot ? `rgba(255,90,72,${0.3 + 0.25 * Math.sin(now / 120)})` : 'rgba(53,200,255,.3)'; ctx.stroke(); }
      path(); ctx.lineWidth = lw + 1.6; ctx.strokeStyle = 'rgba(6,8,11,.85)'; ctx.stroke();
      path(); ctx.lineWidth = lw; ctx.strokeStyle = shown(wr.color); ctx.stroke();
      const i = w.wireCurrent(wr), ai = Math.abs(i);
      if (ai > 2e-4) { path(); ctx.setLineDash([3, 11]); ctx.lineDashOffset = -Math.sign(i) * (now / 1000) * (10 + 26 * Math.min(1, Math.log10(1 + ai * 200) / 3)) % 14; ctx.lineWidth = Math.max(1.2, lw - 1.6); ctx.strokeStyle = wr.color === '#20262e' ? 'rgba(255,255,255,.75)' : 'rgba(255,255,255,.85)'; ctx.stroke(); ctx.setLineDash([]); }
      for (const k of [0, 6]) { ctx.beginPath(); ctx.arc(cu[k], cu[k + 1], 3, 0, 7); ctx.fillStyle = shown(wr.color); ctx.fill(); }
    }
    // 연결 중인 핀에서 뻗는 안내 고리
    if (sel && sel.pin) { const p = this.refPos(sel.pin); if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 11 + 3 * Math.sin(now / 160), 0, 7); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(53,200,255,.7)'; ctx.stroke(); } }
    // 튜토리얼: 이어야 할 핀 쌍
    if (this.coachPins) for (const [a, b] of this.coachPins) {
      if (!w.pinInfo(a) || !w.pinInfo(b) || w.connected(a, b)) continue; const pa = this.refPos(a), pb = this.refPos(b); if (!pa || !pb) continue;
      ctx.setLineDash([5, 6]); ctx.lineDashOffset = -now / 60; ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); const k = 50; ctx.bezierCurveTo(pa[0] + pa[2] * k, pa[1], pb[0] + pb[2] * k, pb[1], pb[0], pb[1]); ctx.lineWidth = 1.8; ctx.strokeStyle = 'rgba(53,200,255,.8)'; ctx.stroke(); ctx.setLineDash([]);
      for (const p of [pa, pb]) { ctx.beginPath(); ctx.arc(p[0], p[1], 10 + 3 * Math.sin(now / 160), 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = '#35c8ff'; ctx.stroke(); }
    }
  }
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function clip(ctx, s, w) { if (ctx.measureText(s).width <= w) return s; while (s.length > 1 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
