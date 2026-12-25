// ui_measure.js — 계측: 생체 지표(기준선 비교), 오실로스코프, 기록
import { ic } from './icons.js';
import { h } from './dom.js';
import { CAT } from './devices.js';
import { R2D } from './bio.js';

const COL = ['#35c8ff', '#ff5a48', '#3ddc97', '#ffb547'];
const NUM = /^(-?\d+(?:\.\d+)?)\s*(.*)$/;
const sig = (v) => { const a = Math.abs(v); return a >= 1000 ? v.toFixed(0) : a >= 100 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3); };

export class Measure {
  constructor(ui) {
    this.ui = ui; this.w = ui.w; this.mode = 'bio'; this.chans = []; this.win = 4; this.order = null; this.orderN = 0; this.dirty = true; this.frameN = 0;
    this.cv = h('canvas', { class: 'fit', style: 'height:190px', 'aria-label': '오실로스코프' });
  }
  reset() { for (const c of this.chans) this.w.removeChannel(c.ch); this.chans = []; this.order = null; this.dirty = true; this.autoDone = false; }
  refresh() { if (this.ui.tab === 'meas') this.ui.render(); }
  resize() { const c = this.cv, dpr = Math.min(devicePixelRatio || 1, 3); if (c.clientWidth) { c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr); } }

  // ------------------------------------------------------------ 채널 원천
  sources() {
    const w = this.w, s = w.subj, out = [];
    const sens = [];
    if (s.kind === 'msk') { sens.push({ label: '대사율', unit: 'W', fn: () => s.metW }, { label: '심박', unit: 'bpm', fn: () => s.hr }); if (s.grf) sens.push({ label: '수직 지면반력', unit: 'N', fn: () => { let f = 0; for (const g of s.grf) f += g.f[1]; return f; } }); }
    else { for (const st of s.sites.values()) if (st.kind === 'tissue') sens.push({ label: st.label + ' 전위', unit: 'mV', fn: () => s.sense('biopot', st.id) * 1000 }); sens.push({ label: '토양 수분', unit: '%', fn: () => (s.moist ?? 0) * 100 }); if (s.bend) sens.push({ label: '줄기·잎자루 각도', unit: '°', fn: () => s.bend() * R2D }); }
    out.push({ group: s.label, items: sens });
    if (s.kind === 'msk') {
      out.push({ group: '관절 각도', items: [...s.sites.values()].filter((x) => x.kind === 'joint').map((x) => ({ label: x.label, unit: '°', fn: () => s.sense('angle', x.id) * R2D })) });
      out.push({ group: '근육 활성도', items: s.mus.specs.map((m, i) => ({ label: m.label, unit: '%', fn: () => s.mus.act[i] * 100 })) });
    }
    if (s.mech && !s.mech.empty) { // 사용자 기구: 이음 각도, 닿는 힘, 요소가 받는 힘, 물체 높이
      const c = () => w.subj.mech, it = [];
      for (const l of s.mech.links) { const nm = l.src.name || l.id; if (l.dof >= 0) it.push({ label: nm + (l.src.joint === 'slide' ? ' 위치' : ' 각도'), unit: l.src.joint === 'slide' ? 'mm' : '°', fn: () => { const k = c() && c().linkById.get(l.id); return k && k.dof >= 0 ? w.subj.mb.q[k.dof] * (l.src.joint === 'slide' ? 1000 : R2D) : 0; } }); it.push({ label: nm + ' 닿는 힘', unit: 'N', fn: () => { const k = c() && c().linkById.get(l.id); return k ? k.fnAvg : 0; } }); }
      for (const e of s.mech.elems) { const nm = e.src.name || e.id; it.push({ label: nm + ' 힘', unit: 'N', fn: () => { const k = c() && c().elemById.get(e.id); return k ? -k.T : 0; } }, { label: nm + ' 길이', unit: 'mm', fn: () => { const k = c() && c().elemById.get(e.id); return k ? k.L * 1000 : 0; } }); }
      for (const o of s.mech.objs) it.push({ label: (o.src.name || o.id) + ' 높이', unit: 'cm', fn: () => { const k = c() && c().objs.find((x) => x.id === o.id); return k ? k.p[1] * 100 : 0; } });
      out.push({ group: '기구', items: it });
    }
    if (s.spec && s.spec.spine) out[0].items.push({ label: '허리 압박력', unit: 'N', fn: () => w.subj.spineAvg || 0 });
    for (const d of w.build.devices) {
      const def = CAT[d.type], items = def.pins.map((p) => ({ label: `${d.id}.${p.id}`, unit: 'V', fn: () => w.pinVolt(d.id + '.' + p.id), dev: d.id }));
      if (def.read) { const env = { subj: s }; let rd = []; try { rd = def.read(d, env); } catch (_) { rd = []; }
        rd.forEach(([k, v], idx) => { const m = NUM.exec(v); if (!m) return; let n = 0, last = 0; items.push({ label: `${d.id} ${k}`, unit: m[2], dev: d.id, fn: () => { if ((n++ & 3) === 0) { const dd = w.device(d.id); if (dd) { const r = def.read(dd, { subj: w.subj })[idx]; const mm = r && NUM.exec(r[1]); last = mm ? +mm[1] : 0; } } return last; } }); }); }
      out.push({ group: `${d.id} ${def.label}`, items });
    }
    const wi = w.build.wires.map((wr) => ({ label: `${wr.a} → ${wr.b}`, unit: 'A', fn: () => w.wireCurrent(wr) })); if (wi.length) out.push({ group: '전선 전류', items: wi });
    return out;
  }
  add(src) { if (this.chans.length >= 4 || this.chans.some((c) => c.label === src.label)) return; const ch = this.w.addChannel(src.label, src.fn, src.unit); this.chans.push({ label: src.label, unit: src.unit, ch, dev: src.dev }); }
  remove(c) { this.w.removeChannel(c.ch); this.chans = this.chans.filter((x) => x !== c); }
  _defaults() {
    const w = this.w, srcs = this.sources(), find = (label) => { for (const g of srcs) for (const it of g.items) if (it.label === label) return it; return null; };
    const want = [];
    const sen = w.build.devices.find((d) => CAT[d.type].cat === '센서'); if (sen) { const pins = CAT[sen.type].pins.map((p) => p.id), pin = ['ENV', 'OUT', 'SIG', 'AOUT', 'B'].find((p) => pins.includes(p)); if (pin) want.push(`${sen.id}.${pin}`); }
    const mot = w.build.devices.find((d) => d.type === 'motor' || d.type === 'servo'); if (mot) want.push(`${mot.id} ${mot.type === 'motor' ? '출력 토크' : '토크'}`);
    const ems = w.build.devices.find((d) => d.type === 'ems'); if (ems) want.push(`${ems.id} 펄스 전류`);
    const mcu = w.mcu; if (mcu && want.length < 2) { const used = (pin) => w.build.wires.some((x) => x.a === `${mcu.id}.${pin}` || x.b === `${mcu.id}.${pin}`); const pin = ['D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2'].find(used); if (pin) want.push(`${mcu.id}.${pin}`); }
    if (!want.length) { const g0 = srcs[0]; if (g0 && g0.items[0]) want.push(g0.items[0].label); }
    for (const l of want) { const it = find(l); if (it) this.add(it); }
  }
  // ------------------------------------------------------------ 화면 구성
  view() {
    const w = this.w, s = w.subj, out = [];
    // 빌드가 바뀌어 사라진 부품의 채널 정리
    for (const c of [...this.chans]) if (c.dev && !w.device(c.dev)) this.remove(c);
    out.push(h('div', { class: 'row' }, h('div', { class: 'seg' }, [['bio', 'heart', '생체'], ['scope', 'wave', '파형'], ['log', 'list', '기록']].map(([m, icn, l]) => h('button', { class: this.mode === m ? 'on' : '', id: 'meas-' + m, html: ic(icn) + `<span>${l}</span>`, onclick: () => { this.mode = m; this.ui.render(); } }))), h('span', { class: 'grow' }),
      this.mode === 'scope' ? h('div', { class: 'seg' }, [1, 4, 8].map((t) => h('button', { class: this.win === t ? 'on' : '', onclick: () => { this.win = t; this.ui.render(); } }, t + ' s'))) : null));
    if (this.mode === 'bio') {
      out.push(h('div', { class: 'tiles', id: 'tiles' }));
      if (s.kind === 'msk') {
        out.push(h('div', { class: 'row' }, h('button', { class: 'btn', id: 'btn-base', html: ic('flag') + '<span>기준선 저장</span>', onclick: () => { w.saveBaseline(); } }),
          w.base ? h('button', { class: 'btn ghost', html: ic('x') + '<span>기준선 지우기</span>', onclick: () => w.clearBaseline() }) : null, h('span', { class: 'grow' }), h('span', { class: 'kv', id: 'avg-kv' })));
        out.push(h('div', { class: 'bars', id: 'bio-list' }));
      }
      this.order = null; this.dirty = true;
    } else if (this.mode === 'scope') {
      if (!this.chans.length && !this.autoDone) { this.autoDone = true; this._defaults(); }
      const srcs = this.sources();
      const sel = h('select', { 'aria-label': '채널 추가', style: 'width:132px', disabled: this.chans.length >= 4, onchange: (e) => { const [gi, ii] = e.target.value.split(':').map(Number); const it = srcs[gi] && srcs[gi].items[ii]; if (it) { this.add(it); this.ui.render(); } } },
        h('option', { value: '' }, '＋ 채널'), srcs.map((g, gi) => h('optgroup', { label: g.group }, g.items.map((it, ii) => h('option', { value: gi + ':' + ii }, it.label)))));
      out.push(h('div', { class: 'row wrap' }, sel, this.chans.map((c, i) => h('button', { class: 'chip', 'aria-label': c.label + ' 채널 빼기', style: `border-color:${COL[i]}`, onclick: () => { this.remove(c); this.ui.render(); } }, h('i', { style: `width:9px;height:9px;border-radius:50%;background:${COL[i]}` }), h('span', {}, c.label), h('span', { html: ic('x'), style: 'display:flex;opacity:.5' }))),
        h('span', { class: 'grow' }), h('button', { class: 'ib', 'aria-label': 'CSV 내보내기', html: ic(this.ui.app.downloads ? 'download' : 'copy'), onclick: (e) => this.exportCsv(e.currentTarget) })));
      out.push(this.cv);
    } else {
      const warn = [...s.warn.values()].filter((x) => x.level > 0);
      out.push(h('div', {}, warn.map((x) => h('div', { class: 'logl' }, h('span', { class: 't', style: `color:${x.level > 1 ? 'var(--crit)' : 'var(--warn)'}` }, '지금'), h('span', {}, x.msg))),
        [...w.logs].reverse().map((l) => h('div', { class: 'logl' }, h('span', { class: 't' }, l.t.toFixed(1) + ' s'), h('span', {}, l.msg))),
        !warn.length && !w.logs.length ? h('div', { class: 'logl' }, h('span', { class: 't' }, '—'), h('span', {}, '기록 없음')) : null));
    }
    return out;
  }
  // ------------------------------------------------------------ 4 Hz 갱신
  tick() {
    if (this.mode === 'log') { if (this.w.logs.length !== this.logN) { this.logN = this.w.logs.length; this.ui.render(); } return; }
    if (this.mode !== 'bio') return;
    const w = this.w, s = w.subj, tiles = document.getElementById('tiles'); if (!tiles) return;
    const T = [];
    if (s.kind === 'msk') {
      const a = w.avg, b = w.base, mass = s.spec.mass || 1;
      const met = a ? a.met : s.metW; let d = ''; if (a && b && a.valid) { const r = (a.met - b.met) / Math.max(b.met, 1e-6) * 100; d = `<div class="d dl ${r < -0.5 ? 'dn' : r > 0.5 ? 'up' : ''}" style="text-align:left">${r > 0 ? '+' : ''}${r.toFixed(1)} %</div>`; }
      T.push(['대사율', met.toFixed(0), 'W · ' + (met / mass).toFixed(1) + ' W/kg', d], ['심박', s.hr.toFixed(0), 'bpm', '']);
      let f = 0; for (const g of s.grf || []) f += g.f[1]; if (s.grf && s.grf.length) T.push(['지면반력', f.toFixed(0), 'N', '']);
      let tq = 0; for (let i = 0; i < s.tauDev.length; i++) tq = Math.max(tq, Math.abs(s.tauDevLast ? s.tauDevLast[i] : s.tauDev[i])); T.push(['보조 토크', tq.toFixed(1), 'N·m', '']);
      if (s.spec.spine) { const sp = a ? a.spine : s.spineAvg; let ds = ''; if (a && b && a.valid && b.spine) { const r = (a.spine - b.spine) / Math.max(b.spine, 1e-6) * 100; ds = `<div class="d dl ${r < -0.5 ? 'dn' : r > 0.5 ? 'up' : ''}" style="text-align:left">${r > 0 ? '+' : ''}${r.toFixed(1)} %</div>`; } T.push(['허리 압박력', sp.toFixed(0), 'N', ds]); }
      const mc = s.mech;
      if (mc && !mc.empty) {
        for (const o of mc.objs) { const fr = o.src.at === 'ground' || o.src.at === 'none', hgt = o.p[1] - (o.fy || 0) - o.bound; T.push([o.src.name || '물체', !o.live ? '대기' : o.held ? (fr ? '들림' : '쥠') : hgt < 0.03 ? (o.src.at === 'ground' ? '평지' : '바닥') : (fr ? '공중' : '놓침'), fr ? `높이 ${Math.max(0, Math.round(hgt * 1000))} mm` : `버팀 ${o.carried} · 떨어뜨림 ${o.drops}`, `<div class="d dl ${o.carried && !o.drops ? 'dn' : o.drops ? 'up' : ''}" style="text-align:left">${(o.m * 1000).toFixed(0)} g</div>`]); }
        const st = mc.elems.filter((e) => e.kind !== 'cable'); if (st.length) { let f = 0; for (const e of st) f += -e.Tavg; T.push(['지지대 미는 힘', f.toFixed(0), 'N · ' + st.length + '개', '']); }
      }
    } else for (const [k, v] of s.metrics()) T.push([k, v, '', '']);
    let pw = 0, any = false; for (const d of w.build.devices) if (d.type === 'battery' || d.type === 'supply') { pw += d.s.v * d.s.i; any = true; } if (any) T.push(['전원 소비', Math.abs(pw) >= 100 ? pw.toFixed(0) : pw.toFixed(1), 'W', '']);
    tiles.innerHTML = T.map(([k, v, u, d]) => `<div class="tile"><div class="u">${k}</div><div class="v"${v.length > 6 ? ' style="font-size:15px"' : ''}>${v}</div><div class="u">${u}</div>${d}</div>`).join('');
    if (s.kind !== 'msk') return;
    const a = w.avg, b = w.base, kv = document.getElementById('avg-kv'), btn = document.getElementById('btn-base');
    if (btn) btn.disabled = !(a && a.valid), btn.style.opacity = a && a.valid ? '' : '.5';
    if (kv) kv.innerHTML = a ? (a.valid ? `<span>평균 <b>${(a.win * w.dt * 16).toFixed(1)} s</b></span>` : `<span>측정 중 <b>${Math.round(a.cnt / a.win * 100)} %</b></span>`) : '';
    const list = document.getElementById('bio-list'); if (!list) return;
    const mus = s.mus, act = a ? a.act : mus.act;
    if (!this.order || (this.orderN++ & 7) === 0 || this.dirty) { // 2초마다 순서 갱신
      const idx = [...act.keys()].sort((x, y) => Math.max(act[y], b ? b.act[y] : 0) - Math.max(act[x], b ? b.act[x] : 0)).slice(0, 9);
      const key = idx.join(','); if (key !== this.orderKey || this.dirty) { this.orderKey = key; this.order = idx; this.dirty = false;
        list.innerHTML = idx.map((i) => `<div class="barrow" data-m="${i}"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${mus.specs[i].label}</span><div class="tr"><i class="fl"></i><i class="fe"></i><i class="bs" style="display:none"></i></div><span class="num" style="text-align:right;font-size:11.5px"></span><span class="dl"></span></div>`).join(''); }
    }
    for (const row of list.children) {
      const i = +row.dataset.m, v = act[i], tr = row.children[1];
      tr.children[0].style.width = Math.min(100, v * 100) + '%'; tr.children[1].style.width = Math.min(100, mus.uFes[i] * 100) + '%';
      row.children[2].textContent = (v * 100).toFixed(1) + ' %';
      if (b) { tr.children[2].style.display = ''; tr.children[2].style.left = Math.min(99, b.act[i] * 100) + '%'; const base = b.act[i]; const r = base > 0.005 ? (v - base) / base * 100 : 0; const dl = row.children[3]; dl.textContent = base > 0.005 ? (r > 0 ? '+' : '') + r.toFixed(0) + ' %' : ''; dl.className = 'dl ' + (r < -1 ? 'dn' : r > 1 ? 'up' : ''); }
      else { tr.children[2].style.display = 'none'; row.children[3].textContent = ''; }
    }
  }
  // ------------------------------------------------------------ 오실로스코프
  frame() {
    if (this.mode !== 'scope' || (this.frameN++ & 1)) return;
    const c = this.cv, ctx = c.getContext('2d'); if (!c.clientWidth) return; if (!c.width || Math.abs(c.width / c.clientWidth - Math.min(devicePixelRatio || 1, 3)) > 0.05 || c.height < 10) this.resize();
    const W = c.width, H = c.height, dpr = W / c.clientWidth, w = this.w, n = this.chans.length, ring = w.ring, N = Math.min(ring - 1, Math.round(this.win * 1000));
    ctx.clearRect(0, 0, W, H); const L = 6 * dpr, R = W - 6 * dpr, cols = Math.max(2, Math.round((R - L) / dpr));
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = dpr; ctx.beginPath(); for (let k = 0; k <= this.win; k += this.win > 4 ? 2 : this.win > 1 ? 1 : 0.25) { const x = R - (R - L) * k / this.win; ctx.moveTo(x, 0); ctx.lineTo(x, H); } ctx.stroke();
    if (!n) { ctx.fillStyle = '#8f9aa6'; ctx.font = `${12 * dpr}px "IBM Plex Sans KR", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('＋ 채널', W / 2, H / 2); return; }
    const lane = H / n, end = w.ri;
    this.chans.forEach((ch, ci) => {
      const buf = ch.ch.buf, y0 = ci * lane, pad = 15 * dpr; let lo = Infinity, hi = -Infinity;
      const mins = (this._mn && this._mn.length === cols ? this._mn : (this._mn = new Float32Array(cols))), maxs = (this._mx && this._mx.length === cols ? this._mx : (this._mx = new Float32Array(cols)));
      for (let x = 0; x < cols; x++) { const a = Math.floor(x * N / cols), b = Math.max(a + 1, Math.floor((x + 1) * N / cols)); let mn = Infinity, mx = -Infinity; for (let k = a; k < b; k++) { const v = buf[(end - N + k + ring * 2) % ring]; if (v < mn) mn = v; if (v > mx) mx = v; } mins[x] = mn; maxs[x] = mx; if (mn < lo) lo = mn; if (mx > hi) hi = mx; }
      if (!(hi - lo > 1e-6)) { const m = Math.max(Math.abs(hi) * 0.1, 0.05); hi += m; lo -= m; }
      const Y = (v) => y0 + lane - pad * 0.5 - (lane - pad * 1.5) * (v - lo) / (hi - lo);
      if (ci) { ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(W, y0); ctx.stroke(); }
      if (lo < 0 && hi > 0) { ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.setLineDash([3 * dpr, 4 * dpr]); ctx.beginPath(); ctx.moveTo(L, Y(0)); ctx.lineTo(R, Y(0)); ctx.stroke(); ctx.setLineDash([]); }
      ctx.strokeStyle = COL[ci]; ctx.lineWidth = 1.5 * dpr; ctx.lineJoin = 'round'; ctx.beginPath();
      for (let x = 0; x < cols; x++) { const px = L + (R - L) * x / (cols - 1); if (x === 0) ctx.moveTo(px, Y(mins[x])); else ctx.lineTo(px, Y(mins[x])); if (maxs[x] !== mins[x]) ctx.lineTo(px, Y(maxs[x])); }
      ctx.stroke();
      const last = buf[(end - 1 + ring) % ring];
      ctx.font = `${10 * dpr}px "IBM Plex Mono", monospace`; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillStyle = '#8f9aa6'; ctx.fillText(sig(hi), L, y0 + 3 * dpr); ctx.textBaseline = 'bottom'; ctx.fillText(sig(lo), L, y0 + lane - 2 * dpr);
      ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillStyle = COL[ci]; ctx.font = `500 ${11 * dpr}px "IBM Plex Mono", monospace`; ctx.fillText(`${ch.label}  ${sig(last)} ${ch.unit}`, R, y0 + 3 * dpr);
    });
  }
  exportCsv(btn) {
    const w = this.w, ring = w.ring, N = Math.min(ring - 1, this.win * 1000), end = w.ri, rows = ['t_s,' + this.chans.map((c) => `${c.label} [${c.unit}]`).join(',')];
    for (let k = 0; k < N; k += 5) rows.push(((k - N) / 1000).toFixed(3) + ',' + this.chans.map((c) => +c.ch.buf[(end - N + k + ring * 2) % ring].toPrecision(5)).join(','));
    const text = rows.join('\n'), done = () => { btn.innerHTML = ic('check'); setTimeout(() => { btn.innerHTML = ic(this.ui.app.downloads ? 'download' : 'copy'); }, 1200); };
    if (this.ui.app.downloads) this.ui.app.downloads.save({ filename: 'wearlab-scope.csv', data: text }).then(done).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(text).then(done).catch(() => {});
  }
}
