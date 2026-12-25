// ui_code.js — 코드 편집기, 업로드, 시리얼 모니터·플로터
import { ic } from './icons.js';
import { h } from './dom.js';
import { CODE, SNIPPETS } from './examples.js';

const KEYS = ['{', '}', '(', ')', ';', '=', '"', ',', '<', '>', '+', '-', '*', '/', '!', '&', '|', '[', ']', '#', '.', '_', '%'];
const PLOT_COL = ['#35c8ff', '#ff5a48', '#3ddc97', '#ffb547'];

export class CodePane {
  constructor(ui) {
    this.ui = ui; this.w = ui.w; this.mode = 'text'; this.msg = null; this.lastLen = -1;
    this.ta = h('textarea', { id: 'code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', wrap: 'off', 'aria-label': '펌웨어 코드' });
    this.ta.addEventListener('input', () => { this.w.build.code = this.ta.value; this.ui.app.changed(); this._msg(null); });
    this.ta.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); this.insert('  '); } });
    this.ta.addEventListener('focus', () => { this.keys.style.display = 'flex'; if (this.ui.state !== 'full') this.ui.setState('full'); });
    this.ta.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== this.ta) this.keys.style.display = 'none'; }, 150); });
    this.keys = h('div', { class: 'scroll', style: 'display:none;flex:none;gap:5px', 'aria-label': '기호 입력' }, KEYS.map((k) => h('button', { class: 'chip num', style: 'height:34px;min-width:36px;padding:0 9px;justify-content:center', onpointerdown: (e) => { e.preventDefault(); this.insert(k); } }, k)));
    this.serial = h('div', { id: 'serial', role: 'log', 'aria-label': '시리얼 모니터' });
    this.plot = h('canvas', { class: 'fit', style: 'height:92px;flex:none', 'aria-label': '시리얼 플로터' });
    this.msgEl = h('div', { class: 'msg', 'aria-live': 'polite' });
    this.sync();
  }
  insert(s) { const t = this.ta, a = t.selectionStart, b = t.selectionEnd; t.setRangeText(s, a, b, 'end'); t.dispatchEvent(new Event('input')); }
  sync() { this.ta.value = this.w.build.code || ''; this.lastLen = -1; this._msg(null); }
  resize() { if (this.mode === 'plot') { const c = this.plot, dpr = Math.min(devicePixelRatio || 1, 3); if (c.clientWidth) { c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr); } this.lastLen = -1; } }
  _msg(m) { this.msg = m; const e = this.msgEl; e.className = 'msg' + (m ? (m.ok ? ' ok' : ' err') : ''); e.innerHTML = m ? ic(m.ok ? 'check' : 'x') + `<span>${m.text}</span>` : ''; }
  upload() {
    const w = this.w, src = this.ta.value;
    if (!w.mcu) { this._msg({ ok: false, text: 'MCU 보드 없음' }); const b = this.addBtn; if (b) b.classList.add('pulse'); return; }
    const r = w.upload(src);
    if (r.ok) this._msg({ ok: true, text: `업로드 완료 · ${r.size} 워드` });
    else { this._msg({ ok: false, text: (r.line ? r.line + '행: ' : '') + r.error }); if (r.line) this._selectLine(r.line); }
    this.lastLen = -1;
  }
  _selectLine(n) { const t = this.ta, lines = t.value.split('\n'); let a = 0; for (let i = 0; i < n - 1 && i < lines.length; i++) a += lines[i].length + 1; const b = a + (lines[n - 1] || '').length; t.setSelectionRange(a, b); const lh = parseFloat(getComputedStyle(t).lineHeight) || 19; t.scrollTop = Math.max(0, (n - 3) * lh); }
  view() {
    const w = this.w, mcu = w.mcu;
    this.addBtn = !mcu ? h('button', { class: 'chip', html: ic('mcu') + ic('plus'), 'aria-label': 'MCU 보드 추가', onclick: () => { w.addDevice('mcu'); this.ui.board.reset(); this.ui.render(); } }) : null;
    const snip = h('select', { 'aria-label': '예제 코드', style: 'width:118px', onchange: (e) => { const k = e.target.value; if (k && CODE[k]) { this.ta.value = CODE[k]; w.build.code = CODE[k]; this.ui.app.changed(); this._msg(null); } e.target.selectedIndex = 0; } }, h('option', { value: '' }, '예제 코드'), SNIPPETS.map(([k, l]) => h('option', { value: k }, l)));
    // 튜토리얼 코드 단계: 필요한 예제를 한 번에 넣는 버튼
    const tst = this.ui.tut && this.ui.tut.def.steps[this.ui.tut.step], want = tst && tst.snippet && !(tst.mark || /analogWrite/).test(this.ta.value) ? tst.snippet : null;
    const fill = want ? h('button', { class: 'chip', id: 'btn-snip', html: ic('code') + `<span>${(SNIPPETS.find((x) => x[0] === want) || [0, '예제'])[1]}</span>`, onclick: () => { this.ta.value = CODE[want]; w.build.code = CODE[want]; this.ui.app.changed(); this._msg(null); this.ui.render(); } }) : null;
    const top = h('div', { class: 'row' },
      h('button', { class: 'btn', id: 'btn-upload', html: ic('upload') + '<span>업로드</span>', onclick: () => this.upload() }), this.addBtn, fill || snip, h('span', { class: 'grow' }),
      h('div', { class: 'seg' }, [['text', 'list', '시리얼 모니터'], ['plot', 'wave', '시리얼 플로터']].map(([m, icn, label]) => h('button', { class: this.mode === m ? 'on' : '', 'aria-label': label, html: ic(icn), onclick: () => { this.mode = m; this.ui.render(); } }))));
    const send = h('input', { class: 'inp grow', 'aria-label': '시리얼로 보낼 글자', placeholder: '>', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', style: '-webkit-user-select:text;user-select:text;font-family:var(--f-mono)', onkeydown: (e) => { if (e.key === 'Enter') { w.serialSend(e.target.value); e.target.value = ''; } } });
    const out = this.mode === 'plot' ? this.plot : this.serial;
    this.lastLen = -1;
    return [top, this.msgEl, this.ta, this.keys, h('div', { class: 'row', style: 'flex:none' }, send, h('span', { class: 'kv', id: 'mcu-kv' }), h('button', { class: 'ib', 'aria-label': '시리얼 지우기', html: ic('trash'), onclick: () => { const m = w.mcu; if (m) m.s.serial = ''; this.lastLen = -1; } })), out];
  }
  tick() {
    const m = this.w.mcu, kv = document.getElementById('mcu-kv');
    if (kv) kv.innerHTML = m ? `<span><b>${m.fault ? '손상' : !m.s.running ? '꺼짐' : m.s.err ? '오류' : m.s.vm ? Math.round(m.s.hz) + ' Hz' : '코드 없음'}</b></span>` : '';
    if (m && m.s.err && (!this.msg || this.msg.ok)) this._msg({ ok: false, text: `${m.s.err.line}행: ${m.s.err.message}` });
    const s = m ? m.s.serial : ''; if (s.length === this.lastLen && !this.w.serialDirty) return; this.lastLen = s.length; this.w.serialDirty = false;
    if (this.mode === 'text') { const el = this.serial, stick = el.scrollTop + el.clientHeight >= el.scrollHeight - 30; el.textContent = s.slice(-3000); if (stick) el.scrollTop = el.scrollHeight; }
    else this._plot(s);
  }
  _plot(s) {
    const c = this.plot, ctx = c.getContext('2d'), W = c.width, H = c.height; if (!W) { this.resize(); return; }
    const dpr = W / Math.max(1, c.clientWidth); ctx.clearRect(0, 0, W, H);
    const lines = s.split('\n').slice(-161, -1), rows = lines.map((l) => l.split(/[,\s\t]+/).map(Number).filter((v) => Number.isFinite(v))).filter((r) => r.length);
    if (!rows.length) return; const nS = Math.min(4, Math.max(...rows.map((r) => r.length)));
    let lo = Infinity, hi = -Infinity; for (const r of rows) for (let k = 0; k < nS; k++) if (r[k] !== undefined) { lo = Math.min(lo, r[k]); hi = Math.max(hi, r[k]); }
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; } const pad = 14 * dpr, X = (i) => pad * 2.6 + (W - pad * 3.2) * i / Math.max(1, rows.length - 1), Y = (v) => H - pad - (H - 2 * pad) * (v - lo) / (hi - lo);
    ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(pad * 2.6, pad); ctx.lineTo(pad * 2.6, H - pad); ctx.lineTo(W - pad * 0.6, H - pad); ctx.stroke();
    ctx.fillStyle = '#9aa5b1'; ctx.font = `${10 * dpr}px "IBM Plex Mono", monospace`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(fmt(hi), pad * 2.4, pad); ctx.fillText(fmt(lo), pad * 2.4, H - pad);
    for (let k = 0; k < nS; k++) { ctx.beginPath(); let st = false; rows.forEach((r, i) => { if (r[k] === undefined) return; if (!st) { ctx.moveTo(X(i), Y(r[k])); st = true; } else ctx.lineTo(X(i), Y(r[k])); }); ctx.strokeStyle = PLOT_COL[k]; ctx.lineWidth = 1.6 * dpr; ctx.stroke(); }
  }
}
const fmt = (v) => (Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
