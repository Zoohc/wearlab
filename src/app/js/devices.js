// devices.js — 부품 라이브러리. 각 부품은 핀, 조절값(params), 회로 스탬프(stamp), 해석 후 갱신(post)을 가진다.
//  stamp(d, ck, env): 지난 스텝의 내부 상태로 전도·전원을 회로 행렬에 넣는다.
//  post(d, ck, env) : 풀린 전압으로 전류·열·출력을 갱신하고, 몸(피험체)과 힘·신호를 주고받는다.
//  check(d, ck)     : 다이오드처럼 상태가 바뀌어 다시 풀어야 하면 true.
import { clamp, smooth, R2D } from './bio.js';

export const CAT = {};
const def = (type, o) => (CAT[type] = Object.assign({ type, params: [], mounts: ['bench'], mass: () => 0.01 }, o));
const q = (r) => Math.exp(Math.round(Math.log(Math.max(r, 1e-3)) * 50) / 50); // 저항값 2% 양자화(재분해 억제)
const lag = (cur, tgt, k) => cur + (tgt - cur) * k;
const P = (id, label, kind = 'sig') => ({ id, label: label || id, kind });
const BODY = ['muscle', 'mount', 'pulse', 'joint', 'sole'];
const ANY = ['bench', 'mount', 'link'];
export const WIRE_R = { 18: 0.021, 22: 0.053, 26: 0.134 }; // Ω/m
export const WIRE_A = { 18: 16, 22: 7, 26: 2.2 };          // 허용 전류 A

/** 디지털/PWM 입력 해석 → 0..1 듀티. 공통 접지가 없으면 신호가 전달되지 않는다. */
function duty(ck, node, gnd, vth = 1.5) {
  const s = ck.signalAt(node);
  if (s && (s.kind === 'pwm' || s.kind === 'tone') && ck.sameNet(s.gnd, gnd)) return s.duty * (s.vhi > vth ? 1 : 0);
  return ck.vd(node, gnd) > vth ? 1 : 0;
}
/** 공급 전압 이상 판정. 한두 스텝짜리 수치 튐에 반응하지 않도록 3 ms 넘게 이어질 때만 손상으로 본다. */
function supplyFault(d, v, lo, hi, drawing = false) {
  if (d.fault) return; const s = d.s;
  s.revN = v < lo && !drawing ? (s.revN || 0) + 1 : 0; s.ovrN = v > hi ? (s.ovrN || 0) + 1 : 0;
  if (s.revN >= 3) d.fault = '역전압으로 손상';
  else if (s.ovrN >= 3) d.fault = `과전압(${v.toFixed(1)} V)으로 손상`;
}
/**
 * 전원에서 전류를 뽑는 부품 공통 처리(post 에서 호출). 전원 핀 사이 실제 전압을 돌려준다.
 * 큰 부하 전류는 전류원으로 넣는데(행렬이 안 바뀌어 빠르다), 이상적인 전류원은 전원이 약하면 전압을 끝없이 끌어내린다.
 * 그래서 부품마다 작은 대기 전류용 저항(블리드)을 늘 달아 두고, 그 저항이 걸린 상태에서 잰 전압이 vmin 이상일 때만 전류원을 켠다(s.vok).
 *  · 접지선이 빠졌거나 신호선으로만 이어진 약한 전원에서는 저항만으로도 전압이 주저앉아 전류원이 켜지지 않는다.
 *  · 켠 뒤에 전압이 무너지면(전원이 부하를 못 버팀) 40 ms 차단했다가 다시 시도한다(저전압 차단, UVLO).
 */
function supplyIn(d, ck, vp, vn, vmin) {
  const s = d.s; s.live = ck.linked(vp, vn); const v = s.live ? ck.vd(vp, vn) : 0;
  if (s.hold > 0) s.hold--; else if (s.drew && v < vmin) s.hold = 40;
  s.vok = v >= vmin;
  return v;
}
const canDraw = (s) => s.live && s.vok && !(s.hold > 0);
/**
 * 방금 푼 회로에서, 이 부품이 넣은 전류원 때문에 제 전원 핀 전압이 뒤집혔는가(check 에서 호출).
 * 전원이 그 전류를 댈 수 없다는 뜻이다(접지선이 막 빠졌거나, 떠 있는 레귤레이터에 매달린 부하 등). 실제 부품은 전원을 음전압까지 끌어내릴 수 없으므로
 * 전류원을 거두고 같은 스텝에서 다시 푼다. 이렇게 하지 않으면 한두 스텝 동안 수백~수천 V 짜리 가짜 전압이 다른 부품에 보인다.
 */
function collapsed(d, ck, vp, vn) { const s = d.s; if (s.drew && ck.vd(vp, vn) < 0) { s.hold = 40; return true; } return false; }

// =============================================================== 전원
const OCV = [[0, 3.0], [0.05, 3.45], [0.1, 3.6], [0.2, 3.7], [0.5, 3.82], [0.8, 4.0], [0.9, 4.08], [1, 4.2]];
const ocvCell = (s) => { let k = 0; while (k < OCV.length - 2 && OCV[k + 1][0] <= s) k++; const a = OCV[k], b = OCV[k + 1]; return a[1] + (b[1] - a[1]) * clamp((s - a[0]) / (b[0] - a[0]), 0, 1); };
const BATK = {
  lipo: (p) => ({ ocv: (s) => p.cells * ocvCell(s), R: p.cells * (0.006 + 0.012 * 2200 / p.mah), Ah: p.mah / 1000, imax: 25 * p.mah / 1000, pcm: true, mass: 0.022 * p.cells * p.mah / 1000 + 0.01 }),
  aa4: () => ({ ocv: (s) => 4 * (1.0 + 0.6 * s), R: 0.6, Ah: 2.5, imax: 3, pcm: false, mass: 0.1 }),
  nine: () => ({ ocv: (s) => 6 + 3.6 * s, R: 1.7, Ah: 0.5, imax: 1, pcm: false, mass: 0.046 }),
  bank: () => ({ ocv: () => 5.1, R: 0.08, Ah: 5, imax: 2.4, pcm: true, mass: 0.12 }),
};
const bat = (d) => BATK[d.p.kind](d.p);
def('battery', {
  label: '배터리', cat: '전원', prefix: 'BAT', mounts: ANY, pins: [P('+', '+', 'pwr'), P('-', '−', 'gnd')],
  params: [{ id: 'kind', label: '종류', opts: [['lipo', '리튬폴리머'], ['aa4', 'AA 4개'], ['nine', '9V 건전지'], ['bank', 'USB 보조배터리']], def: 'lipo' },
    { id: 'cells', label: '직렬 셀', opts: [[1, '1S 3.7V'], [2, '2S 7.4V'], [3, '3S 11.1V'], [4, '4S 14.8V'], [6, '6S 22.2V']], def: 3, when: (p) => p.kind === 'lipo' },
    { id: 'mah', label: '용량', unit: 'mAh', min: 300, max: 8000, step: 100, def: 2200, when: (p) => p.kind === 'lipo' }],
  mass: (p) => BATK[p.kind](p).mass,
  init(d) { d.s = { soc: 1, temp: 25, i: 0, v: 0, trip: 0, over: 0 }; },
  stamp(d, ck) { const b = bat(d); if (d.s.trip || d.fault) return; ck.V(d.n['+'], d.n['-'], b.ocv(d.s.soc), b.R); },
  post(d, ck, env) {
    const b = bat(d), s = d.s; s.v = ck.vd(d.n['+'], d.n['-']);
    if (s.trip || d.fault) { s.i = 0; if (s.trip === 1 && s.soc > 0.01) { s.over -= env.dt; if (s.over < -1.5) { s.trip = 0; s.over = 0; } } return; }
    s.i = (b.ocv(s.soc) - s.v) / b.R;
    s.soc = clamp(s.soc - s.i * env.dt / (3600 * b.Ah), 0, 1);
    s.temp += (s.i * s.i * b.R - (s.temp - 25) * 0.25) / 60 * env.dt;
    if (Math.abs(s.i) > b.imax) { s.over += env.dt; if (b.pcm && s.over > 0.02) { s.trip = 1; s.over = 0; d.note = '보호회로 차단: 과전류(단락?)'; } else if (!b.pcm && s.over > 2) d.fault = '과전류로 과열·누액'; } else if (s.over > 0) s.over = Math.max(0, s.over - env.dt);
    if (s.soc <= 0) { s.trip = 2; d.note = '방전됨'; }
    if (s.temp > 70) d.note = `배터리 과열 ${s.temp.toFixed(0)}°C`;
  },
  read: (d) => [['전압', d.s.v.toFixed(2) + ' V'], ['전류', (d.s.i * 1000).toFixed(0) + ' mA'], ['잔량', (d.s.soc * 100).toFixed(1) + ' %']],
});
def('supply', {
  label: '벤치 전원공급기', cat: '전원', prefix: 'PSU', mounts: ['bench'], pins: [P('+', '+', 'pwr'), P('-', '−', 'gnd')],
  params: [{ id: 'volt', label: '전압', unit: 'V', min: 0, max: 30, step: 0.1, def: 5 }, { id: 'ilim', label: '전류 제한', unit: 'A', min: 0.01, max: 10, step: 0.01, def: 1 }],
  init(d) { d.s = { ve: d.p.volt, i: 0, v: 0, cc: false }; },
  stamp(d, ck) { ck.V(d.n['+'], d.n['-'], d.s.ve, 0.02); },
  post(d, ck) {
    const s = d.s; s.v = ck.vd(d.n['+'], d.n['-']); s.i = (s.ve - s.v) / 0.02;
    if (Math.abs(s.i) > d.p.ilim) { s.ve = Math.max(0, s.ve * (0.7 + 0.3 * d.p.ilim / Math.abs(s.i))); s.cc = true; } else { s.ve = Math.min(d.p.volt, s.ve + (d.p.volt - s.ve) * 0.05 + 0.002); s.cc = s.ve < d.p.volt - 0.05; }
  },
  read: (d) => [['출력', d.s.v.toFixed(2) + ' V'], ['전류', (d.s.i * 1000).toFixed(0) + ' mA'], ['모드', d.s.cc ? '정전류(CC)' : '정전압(CV)']],
});
def('reg', {
  label: '전압 레귤레이터', cat: '전원', prefix: 'REG', mounts: ANY, pins: [P('IN', 'IN', 'pwr'), P('GND', 'GND', 'gnd'), P('OUT', 'OUT', 'pwr')],
  params: [{ id: 'vout', label: '출력', opts: [[3.3, '3.3 V'], [5, '5 V'], [6, '6 V'], [9, '9 V'], [12, '12 V']], def: 5 }, { id: 'kind', label: '방식', opts: [['buck', '벅(스위칭)'], ['ldo', 'LDO(선형)']], def: 'buck' }, { id: 'imax', label: '최대 전류', unit: 'A', min: 0.1, max: 10, step: 0.1, def: 3 }],
  init(d) { d.s = { vin: 0, iin: 0, io: 0, fold: 1, vo: 0, temp: 25 }; },
  stamp(d, ck) {
    const s = d.s, drop = d.p.kind === 'buck' ? 0.6 : 1.1;
    s.vo = d.fault ? 0 : s.vin >= d.p.vout + drop ? d.p.vout : Math.max(0, s.vin - drop);
    if (s.vo > 0.2) ck.V(d.n.OUT, d.n.GND, s.vo * s.fold, 0.05);
    ck.R(d.n.IN, d.n.GND, 4000); // 대기 전류
    s.drew = false; if (canDraw(s) && s.iin > 1e-5) { ck.Isrc(d.n.IN, d.n.GND, s.iin); s.drew = true; }
  },
  check: (d, ck) => collapsed(d, ck, d.n.IN, d.n.GND),
  post(d, ck, env) {
    const s = d.s, vraw = supplyIn(d, ck, d.n.IN, d.n.GND, 1.5); s.vin = vraw < 0 || s.hold > 0 ? 0 : lag(s.vin, vraw, 0.5); supplyFault(d, vraw, -0.5, 42, s.drew);
    s.io = s.vo > 0.2 ? (s.vo * s.fold - ck.vd(d.n.OUT, d.n.GND)) / 0.05 : 0;
    const tgt = d.p.kind === 'buck' ? Math.max(0, s.io) * s.vo * s.fold / (0.9 * Math.max(s.vin, 1)) : Math.max(0, s.io);
    s.iin = s.vin > 1 && s.live ? lag(s.iin, tgt, 0.3) : 0;
    if (s.io > d.p.imax) s.fold = Math.max(0.05, s.fold * d.p.imax / s.io); else s.fold = Math.min(1, s.fold * 1.05);
    const loss = d.p.kind === 'ldo' ? Math.max(0, s.vin - s.vo) * Math.max(0, s.io) : 0.1 * s.vo * Math.max(0, s.io);
    s.temp += (loss - (s.temp - 25) / 40) / 3 * env.dt; d.note = s.temp > 110 ? `레귤레이터 과열 ${s.temp.toFixed(0)}°C` : s.fold < 0.9 ? '전류 제한 동작' : '';
    if (s.temp > 150) d.fault = '과열로 손상';
  },
  read: (d) => [['입력', d.s.vin.toFixed(2) + ' V'], ['출력', (d.s.vo * d.s.fold).toFixed(2) + ' V'], ['부하', (d.s.io * 1000).toFixed(0) + ' mA']],
});
def('switch', {
  label: '스위치', cat: '기본', prefix: 'SW', mounts: ANY, pins: [P('A'), P('B')], params: [{ id: 'on', label: '켜짐', toggle: true, def: 0 }],
  init(d) { d.s = {}; }, stamp(d, ck) { if (d.p.on) ck.R(d.n.A, d.n.B, 0.01); }, post() {},
});

// =============================================================== 기본 소자
def('res', {
  label: '저항', cat: '기본', prefix: 'R', pins: [P('A'), P('B')], params: [{ id: 'ohm', label: '저항값', unit: 'Ω', log: true, min: 1, max: 1e7, def: 10000 }],
  init(d) { d.s = { p: 0, i: 0 }; }, stamp(d, ck) { if (!d.fault) ck.R(d.n.A, d.n.B, d.p.ohm); },
  post(d, ck) { const v = ck.vd(d.n.A, d.n.B); d.s.i = v / d.p.ohm; d.s.p = lag(d.s.p, v * d.s.i, 0.01); d.note = d.s.p > 0.5 ? `정격 초과 ${d.s.p.toFixed(1)} W` : ''; if (d.s.p > 2) d.fault = '과열로 소손'; },
  read: (d) => [['전류', (d.s.i * 1000).toFixed(2) + ' mA'], ['소비', (d.s.p * 1000).toFixed(0) + ' mW']],
});
def('cap', {
  label: '커패시터', cat: '기본', prefix: 'C', pins: [P('A', '+'), P('B', '−')], params: [{ id: 'uf', label: '용량', unit: 'µF', log: true, min: 0.01, max: 10000, def: 100 }],
  init(d) { d.s = { v: 0 }; }, stamp(d, ck, env) { ck.V(d.n.A, d.n.B, d.s.v, env.dt / (d.p.uf * 1e-6)); },
  post(d, ck) { d.s.v = ck.vd(d.n.A, d.n.B); }, read: (d) => [['전압', d.s.v.toFixed(2) + ' V']],
});
const pwl = (vf, ron) => ({
  stamp(d, ck) { if (d.s.on && !d.fault) ck.V(d.n.A, d.n.K, vf(d), ron); },
  check(d, ck) { const v = ck.vd(d.n.A, d.n.K); if (d.fault) return false; if (!d.s.on && v > vf(d) + 0.01) { d.s.on = true; return true; } if (d.s.on && v < vf(d) - 1e-6) { d.s.on = false; return true; } return false; },
});
def('diode', {
  label: '다이오드', cat: '기본', prefix: 'D', pins: [P('A', 'A(+)'), P('K', 'K(−)')], ...pwl(() => 0.65, 0.05),
  init(d) { d.s = { on: false, i: 0 }; }, post(d, ck) { d.s.i = d.s.on ? (ck.vd(d.n.A, d.n.K) - 0.65) / 0.05 : 0; if (d.s.i > 6) d.fault = '과전류로 소손'; },
});
const LEDVF = { red: 1.9, green: 2.1, yellow: 2.0, blue: 3.0, white: 3.0 };
def('led', {
  label: 'LED', cat: '기본', prefix: 'LED', mounts: ANY, pins: [P('A', 'A(+)'), P('K', 'K(−)')], ...pwl((d) => LEDVF[d.p.color], 8),
  params: [{ id: 'color', label: '색', opts: [['red', '빨강'], ['green', '초록'], ['yellow', '노랑'], ['blue', '파랑'], ['white', '흰색']], def: 'red' }],
  init(d) { d.s = { on: false, i: 0, lum: 0, hot: 0 }; },
  post(d, ck, env) { const s = d.s; s.i = s.on ? Math.max(0, (ck.vd(d.n.A, d.n.K) - LEDVF[d.p.color]) / 8) : 0; s.lum = clamp(s.i / 0.02, 0, 1.5); if (s.i > 0.06) { s.hot += env.dt; if (s.hot > 0.08) d.fault = '과전류로 소손(직렬 저항 필요)'; } else s.hot = 0; },
  read: (d) => [['전류', (d.s.i * 1000).toFixed(1) + ' mA']],
});
def('pot', {
  label: '가변저항', cat: '기본', prefix: 'VR', pins: [P('A'), P('W', 'W(와이퍼)'), P('B')],
  params: [{ id: 'kohm', label: '전체 저항', unit: 'kΩ', min: 1, max: 100, step: 1, def: 10 }, { id: 'pos', label: '손잡이', unit: '%', min: 0, max: 100, step: 1, def: 50 }],
  init(d) { d.s = {}; }, stamp(d, ck) { const R = d.p.kohm * 1000, x = d.p.pos / 100; ck.R(d.n.A, d.n.W, R * x + 1); ck.R(d.n.W, d.n.B, R * (1 - x) + 1); }, post() {},
});
def('nmos', {
  label: 'N-MOSFET', cat: '기본', prefix: 'Q', mounts: ANY, pins: [P('G', 'G'), P('D', 'D'), P('S', 'S')],
  init(d) { d.s = { duty: 0, bd: false, i: 0 }; },
  stamp(d, ck) {
    if (d.fault) return;
    const s = d.s; ck.R(d.n.G, d.n.S, 1e6);
    s.dS = s.duty; if (s.duty > 0.004) ck.R(d.n.D, d.n.S, q(0.03 / s.duty));
    if (s.bd) ck.V(d.n.S, d.n.D, 0.7, 0.03);
    if (s.sig) ck.setSignal(d.n.D, s.sig);
  },
  check(d, ck) { const v = ck.vd(d.n.S, d.n.D), s = d.s; if (!s.bd && v > 0.72) { s.bd = true; return true; } if (s.bd && v < 0.7 - 1e-6) { s.bd = false; return true; } return false; },
  post(d, ck) {
    const s = d.s, sig = ck.signalAt(d.n.G), vgs = ck.vd(d.n.G, d.n.S);
    if (sig && sig.kind === 'pwm' && ck.sameNet(sig.gnd, d.n.S)) { s.duty = Math.round(sig.duty * 64) / 64 * (sig.vhi > 2.5 ? 1 : sig.vhi > 2 ? 0.3 : 0); s.sig = s.duty > 0 && s.duty < 1 ? { kind: 'pwm', duty: s.duty, freq: sig.freq, gnd: d.n.S, vhi: 99 } : null; }
    else { s.duty = Math.round(smooth((vgs - 1.8) / 1.4) * 32) / 32; s.sig = null; }
    const iNow = s.dS > 0.004 ? ck.vd(d.n.D, d.n.S) / q(0.03 / s.dS) : 0;
    s.i = iNow; if (Math.abs(vgs) > 22 && !ck.floating(d.n.G, 1e-6)) d.fault = '게이트 과전압으로 손상'; if (Math.abs(s.i) > 45) d.fault = '과전류로 소손';
  },
  read: (d) => [['도통', (d.s.duty * 100).toFixed(0) + ' %'], ['전류', d.s.i.toFixed(2) + ' A']],
});
def('buzzer', {
  label: '부저', cat: '기본', prefix: 'BZ', mounts: ANY, pins: [P('+', '+', 'pwr'), P('-', '−', 'gnd')],
  init(d) { d.s = { on: 0, freq: 2300 }; }, stamp(d, ck) { ck.R(d.n['+'], d.n['-'], 160); },
  post(d, ck) { const v = ck.vd(d.n['+'], d.n['-']), sg = ck.signalAt(d.n['+']); d.s.on = v > 1.2 ? clamp(v / 5, 0, 1) : 0; d.s.freq = sg && sg.kind === 'tone' ? sg.freq : 2300; },
});
def('vibe', {
  label: '진동 모터', cat: '구동', prefix: 'VB', mounts: ['mount', 'muscle', 'bench'], pins: [P('+', '+', 'pwr'), P('-', '−', 'gnd')], mass: () => 0.002,
  init(d) { d.s = { lvl: 0 }; }, stamp(d, ck) { ck.R(d.n['+'], d.n['-'], 37); },
  post(d, ck, env) { d.s.lvl = clamp(Math.abs(ck.vd(d.n['+'], d.n['-'])) / 3, 0, 1.3); if (d.mount !== 'bench') env.subj.act('vibe', d.mount, d.s.lvl); },
  read: (d) => [['세기', (d.s.lvl * 100).toFixed(0) + ' %']],
});

// =============================================================== 센서
const powered = (d, ck, vp, vn, lo, hi, kill, drawing = false) => { const v = ck.vd(d.n[vp], d.n[vn]); d.s.vs = v < 0 ? 0 : lag(d.s.vs || 0, v, 0.5); supplyFault(d, v, -0.4, kill, drawing); return !d.fault && d.s.vs >= lo && d.s.vs <= hi + 5; };
def('emg', {
  label: '근전도(EMG) 센서', cat: '센서', prefix: 'EMG', mounts: ['muscle', 'bench'], mass: () => 0.008,
  pins: [P('+', '+', 'pwr'), P('-', '−', 'gnd'), P('ENV', 'ENV'), P('RAW', 'RAW')],
  params: [{ id: 'gain', label: '이득', unit: '×1000', min: 0.5, max: 10, step: 0.1, def: 3 }],
  init(d) { d.s = { vs: 0, env: 0, raw: 0, e: 0, on: false }; },
  stamp(d, ck) { ck.R(d.n['+'], d.n['-'], 550); if (d.s.on) { ck.V(d.n.ENV, d.n['-'], d.s.env, 100); ck.V(d.n.RAW, d.n['-'], d.s.raw, 100); } },
  post(d, ck, env) {
    const s = d.s; s.on = powered(d, ck, '+', '-', 2.9, 5.5, 6.5);
    const x = d.mount === 'bench' ? 4e-6 * (Math.random() - 0.5) : env.subj.sense('emg', d.mount, d);
    s.e += (Math.abs(x) * d.p.gain * 1000 - s.e) * (1 - Math.exp(-env.dt / 0.06));
    s.env = clamp(s.e, 0, Math.max(0, s.vs - 0.1)); s.raw = clamp(s.vs / 2 + x * 200 * d.p.gain / 3, 0, s.vs);
  },
  read: (d) => [['ENV', d.s.env.toFixed(2) + ' V'], ['전원', d.s.vs.toFixed(2) + ' V']],
});
def('electrode', {
  label: '전극 패드', cat: '센서', prefix: 'EL', mounts: ['muscle', 'mount', 'pulse', 'tissue'], mass: () => 0.003, pins: [P('E', '스냅')],
  params: [{ id: 'area', label: '크기', opts: [[4, '2×2 cm'], [9, '3×3 cm'], [25, '5×5 cm'], [50, '5×10 cm']], def: 25 }, { id: 'dry', label: '건식(젤 없음)', toggle: true, def: 0 }],
  init(d) { d.s = {}; }, stamp() {}, post() {},
  read: (d, env) => { const st = env.subj.stimState && env.subj.stimState.get(d.id); return st ? [['전류', (st.iAbs * 1000).toFixed(2) + ' mA'], ['접촉저항', (st.R / 1000).toFixed(1) + ' kΩ']] : []; },
});
def('bioamp', {
  label: '생체신호 증폭기', cat: '센서', prefix: 'AMP', mounts: ANY, mass: () => 0.006,
  pins: [P('V+', 'V+', 'pwr'), P('GND', 'GND', 'gnd'), P('IN+', 'IN+'), P('IN-', 'IN−'), P('REF', 'REF'), P('OUT', 'OUT')],
  params: [{ id: 'gain', label: '이득', unit: '배', log: true, min: 10, max: 10000, def: 1000 }, { id: 'hp', label: '고역통과', unit: 'Hz', min: 0, max: 30, step: 0.5, def: 10 }, { id: 'lp', label: '저역통과', unit: 'Hz', min: 5, max: 500, step: 5, def: 400 }],
  init(d) { d.s = { vs: 0, out: 0, hp: 0, prev: 0, lp: 0, on: false, ph: 0 }; },
  stamp(d, ck) { ck.R(d.n['V+'], d.n.GND, 1000); if (d.s.on) { ck.V(d.n.REF, d.n.GND, d.s.vs / 2, 1e4); ck.V(d.n.OUT, d.n.GND, d.s.out, 50); } },
  post(d, ck, env) {
    const s = d.s; s.on = powered(d, ck, 'V+', 'GND', 2.7, 5.5, 7);
    let x = ck.vd(d.n['IN+'], d.n['IN-']);
    // 기준 전극이 몸에 없거나 입력이 떠 있으면 60 Hz 상용 전원 잡음이 그대로 들어온다
    s.ph += 2 * Math.PI * 60 * env.dt;
    const noRef = !env.netHas(d.n.REF, 'electrode'), open = ck.floating(d.n['IN+']) || ck.floating(d.n['IN-']);
    if (open) x = 0.02 * Math.sin(s.ph) + 0.004 * (Math.random() - 0.5); else if (noRef) x += 0.004 * Math.sin(s.ph);
    let y = x;
    if (d.p.hp > 0) { const a = Math.exp(-2 * Math.PI * d.p.hp * env.dt); s.hp = a * (s.hp + x - s.prev); y = s.hp; } s.prev = x;
    s.lp += (y - s.lp) * (1 - Math.exp(-2 * Math.PI * d.p.lp * env.dt));
    s.out = clamp(s.vs / 2 + d.p.gain * s.lp, 0.05, Math.max(0.05, s.vs - 0.05));
  },
  read: (d) => [['OUT', d.s.out.toFixed(2) + ' V']],
});
def('imu', {
  label: 'IMU(가속도·자이로)', cat: '센서', prefix: 'IMU', mounts: ['mount', 'muscle', 'joint', 'link', 'bench', 'tissue'], mass: () => 0.004,
  pins: [P('VCC', 'VCC', 'pwr'), P('GND', 'GND', 'gnd'), P('SDA', 'SDA'), P('SCL', 'SCL')],
  params: [{ id: 'addr', label: 'I2C 주소', opts: [[0x68, '0x68'], [0x69, '0x69']], def: 0x68 }],
  init(d) { const r = () => Math.random() - 0.5; d.s = { vs: 0, on: false, acc: [0, 1, 0], gyro: [0, 0, 0], ba: [r() * 0.03, r() * 0.03, r() * 0.03], bg: [r() * 2, r() * 2, r() * 2] }; },
  stamp(d, ck) { ck.R(d.n.VCC, d.n.GND, 1300); if (d.s.on) { ck.R(d.n.SDA, d.n.VCC, 4700); ck.R(d.n.SCL, d.n.VCC, 4700); } },
  post(d, ck, env) {
    const s = d.s; s.on = powered(d, ck, 'VCC', 'GND', 2.3, 5.5, 6.5);
    const m = d.mount !== 'bench' ? env.subj.sense('imu', d.mount, d) : null;
    for (let k = 0; k < 3; k++) { s.acc[k] = (m && m.acc ? m.acc[k] : k === 1 ? 1 : 0) + s.ba[k] + 0.004 * (Math.random() - 0.5) * 2; s.gyro[k] = (m && m.gyro ? m.gyro[k] : 0) + s.bg[k] + 0.08 * (Math.random() - 0.5) * 2; }
  },
  read: (d) => [['가속도', d.s.acc.map((v) => v.toFixed(2)).join(' ') + ' g'], ['자이로', d.s.gyro.map((v) => v.toFixed(0)).join(' ') + ' °/s']],
});
def('angle', {
  label: '관절 각도 센서', cat: '센서', prefix: 'ANG', mounts: ['joint'], mass: () => 0.012, pins: [P('VCC', 'VCC', 'pwr'), P('GND', 'GND', 'gnd'), P('OUT', 'OUT')],
  init(d) { d.s = { vs: 0, on: false, deg: 0 }; },
  stamp(d, ck) { ck.R(d.n.VCC, d.n.GND, 5000); if (d.s.on) ck.V(d.n.OUT, d.n.GND, d.s.vs * clamp((d.s.deg + 30) / 180, 0, 1), 200); },
  post(d, ck, env) { d.s.on = powered(d, ck, 'VCC', 'GND', 2.5, 5.5, 7); d.s.deg = env.subj.sense('angle', d.mount) * R2D + 0.3 * (Math.random() - 0.5); },
  read: (d) => [['각도', d.s.deg.toFixed(1) + ' °']],
});
def('flex', {
  label: '휨 센서', cat: '센서', prefix: 'FLX', mounts: ['joint', 'stem'], mass: () => 0.002, pins: [P('A'), P('B')],
  init(d) { d.s = { r: 25000 }; }, stamp(d, ck) { ck.R(d.n.A, d.n.B, d.s.r); },
  post(d, ck, env) { d.s.r = q(25000 + 75000 * clamp(Math.abs(env.subj.sense('bend', d.mount)) * R2D / 110, 0, 1.2)); },
  read: (d) => [['저항', (d.s.r / 1000).toFixed(1) + ' kΩ']],
});
def('fsr', {
  label: '압력 센서(FSR)', cat: '센서', prefix: 'FSR', mounts: ['sole', 'link', 'strut', 'bench'], mass: () => 0.001, pins: [P('A'), P('B')],
  params: [{ id: 'force', label: '누르는 힘(작업대)', unit: 'N', min: 0, max: 100, step: 1, def: 0, when: (p, d) => d.mount === 'bench' }],
  init(d) { d.s = { r: 5e6, f: 0 }; }, stamp(d, ck) { ck.R(d.n.A, d.n.B, d.s.r); },
  post(d, ck, env) { const F = d.mount === 'bench' ? d.p.force : env.subj.sense('force', d.mount); d.s.f = F; d.s.r = F < 0.05 ? 5e6 : q(clamp(1e4 / Math.sqrt(F), 200, 5e6)); },
  read: (d) => [['힘', d.s.f.toFixed(1) + ' N'], ['저항', d.s.r > 1e6 ? '∞' : (d.s.r / 1000).toFixed(2) + ' kΩ']],
});
def('loadcell', {
  label: '로드셀(증폭기 내장)', cat: '센서', prefix: 'LC', mounts: ['strut', 'link', 'sole', 'bench'], mass: () => 0.018, pins: [P('VCC', 'VCC', 'pwr'), P('GND', 'GND', 'gnd'), P('OUT', 'OUT')],
  params: [{ id: 'range', label: '정격', opts: [[50, '±50 N'], [200, '±200 N'], [500, '±500 N'], [2000, '±2000 N']], def: 200 }, { id: 'force', label: '누르는 힘(작업대)', unit: 'N', min: -200, max: 200, step: 5, def: 0, when: (p, d) => d.mount === 'bench' }],
  init(d) { d.s = { vs: 0, on: false, f: 0, off: (Math.random() - 0.5) * 0.004 }; },
  stamp(d, ck) { ck.R(d.n.VCC, d.n.GND, 2500); if (d.s.on) ck.V(d.n.OUT, d.n.GND, d.s.vs * clamp(0.5 + d.s.off + d.s.f / (2 * d.p.range), 0.02, 0.98), 150); },
  post(d, ck, env) {
    const s = d.s; s.on = powered(d, ck, 'VCC', 'GND', 2.7, 5.5, 7);
    // 지지대에 달면 축 방향 힘(누르는 쪽이 +), 그 밖에는 닿는 힘
    const st = d.mount !== 'bench' && env.subj.sites && env.subj.sites.get(d.mount);
    const F = d.mount === 'bench' ? d.p.force : st && st.elem ? -env.subj.sense('tension', d.mount) : env.subj.sense('force', d.mount);
    s.f += (F - s.f) * 0.35 + d.p.range * 0.0006 * (Math.random() - 0.5);
    d.note = Math.abs(s.f) > d.p.range * 1.5 ? '정격의 150%를 넘는 과부하' : '';
  },
  read: (d) => [['힘', d.s.f.toFixed(1) + ' N']],
});
def('temp', {
  label: '온도 센서', cat: '센서', prefix: 'TMP', mounts: ['mount', 'muscle', 'bench', 'tissue', 'soil'], mass: () => 0.001, pins: [P('VCC', 'VCC', 'pwr'), P('GND', 'GND', 'gnd'), P('OUT', 'OUT')],
  init(d) { d.s = { vs: 0, on: false, T: 24 }; },
  stamp(d, ck) { ck.R(d.n.VCC, d.n.GND, 1e5); if (d.s.on) ck.V(d.n.OUT, d.n.GND, 0.5 + 0.01 * d.s.T, 100); },
  post(d, ck, env) { d.s.on = powered(d, ck, 'VCC', 'GND', 2.7, 5.5, 7); d.s.T = d.mount === 'bench' ? 24 : env.subj.sense('temp', d.mount); },
  read: (d) => [['온도', d.s.T.toFixed(1) + ' °C']],
});
def('ppg', {
  label: '맥박(PPG) 센서', cat: '센서', prefix: 'PPG', mounts: ['pulse'], mass: () => 0.003, pins: [P('VCC', 'VCC', 'pwr'), P('GND', 'GND', 'gnd'), P('SIG', 'SIG')],
  init(d) { d.s = { vs: 0, on: false, v: 0 }; },
  stamp(d, ck) { ck.R(d.n.VCC, d.n.GND, 1200); if (d.s.on) ck.V(d.n.SIG, d.n.GND, d.s.v, 200); },
  post(d, ck, env) { d.s.on = powered(d, ck, 'VCC', 'GND', 3, 5.5, 7); d.s.v = clamp(d.s.vs * (0.5 + 0.2 * env.subj.sense('ppg', d.mount)), 0, d.s.vs); },
});
def('soil', {
  label: '토양 수분 센서', cat: '센서', prefix: 'SOIL', mounts: ['soil'], pins: [P('VCC', 'VCC', 'pwr'), P('GND', 'GND', 'gnd'), P('AOUT', 'AOUT')],
  init(d) { d.s = { vs: 0, on: false, m: 0.5 }; },
  stamp(d, ck) { ck.R(d.n.VCC, d.n.GND, 1000); if (d.s.on) ck.V(d.n.AOUT, d.n.GND, d.s.vs * (0.85 - 0.55 * d.s.m), 500); },
  post(d, ck, env) { d.s.on = powered(d, ck, 'VCC', 'GND', 3, 5.5, 7); d.s.m = env.subj.sense('moisture', d.mount); },
  read: (d) => [['수분', (d.s.m * 100).toFixed(0) + ' %']],
});
def('ldr', {
  label: '조도 센서(CdS)', cat: '센서', prefix: 'LDR', mounts: ['light', 'bench'], pins: [P('A'), P('B')],
  init(d) { d.s = { r: 1e5, lux: 100 }; }, stamp(d, ck) { ck.R(d.n.A, d.n.B, d.s.r); },
  post(d, ck, env) { d.s.lux = d.mount === 'bench' ? 300 : env.subj.sense('light', d.mount); d.s.r = q(clamp(5e5 / Math.pow(Math.max(d.s.lux, 0.5), 0.7), 300, 2e6)); },
  read: (d) => [['조도', d.s.lux.toFixed(0) + ' lx']],
});

// =============================================================== 구동기
export const MOTORS = {
  gm12: { label: '12V 소형 기어모터 150:1', R: 2.4, kt: 0.018, N: 150, eff: 0.7, J: 4e-7, tc: 0.25, bv: 0.15, C: 20, Rth: 8, mass: 0.22, vmax: 14 },
  gm24: { label: '24V 고토크 관절모터 80:1', R: 0.6, kt: 0.045, N: 80, eff: 0.8, J: 2e-5, tc: 0.8, bv: 0.4, C: 120, Rth: 3, mass: 0.75, vmax: 30 },
  qdd: { label: '준직결(QDD) 모터 9:1', R: 0.25, kt: 0.09, N: 9, eff: 0.92, J: 1.2e-4, tc: 0.12, bv: 0.02, C: 200, Rth: 2, mass: 0.6, vmax: 48 },
};
export const motorOf = (d) => { const m = MOTORS[d.p.model]; return d.p.ratio > 0 ? { ...m, N: d.p.ratio } : m; };
def('motor', {
  label: '기어 모터', cat: '구동', prefix: 'M', mounts: ['joint', 'bench'], pins: [P('M+', 'M+', 'pwr'), P('M-', 'M−', 'gnd')],
  params: [{ id: 'model', label: '모델', opts: Object.entries(MOTORS).map(([k, v]) => [k, v.label]), def: 'gm12' }, { id: 'ratio', label: '감속비 바꾸기(0=기본)', unit: ':1', min: 0, max: 400, step: 1, def: 0 },
    { id: 'mode', label: '전달 방식', opts: [['rigid', '링크(양방향)'], ['cable', '케이블(당기기만)']], def: 'rigid' }],
  mass: (p) => MOTORS[p.model].mass,
  joint: (d) => { const m = motorOf(d); return { inertia: m.J * m.N * m.N, damp: m.bv }; },
  init(d) { d.s = { i: 0, w: 0, tau: 0, temp: 25, e: 0, ang: 0 }; },
  stamp(d, ck) { const m = motorOf(d); if (!d.fault) ck.V(d.n['M+'], d.n['M-'], d.s.e, m.R); },
  post(d, ck, env) {
    const m = motorOf(d), s = d.s, on = d.mount !== 'bench';
    if (on) s.w = env.subj.sense('angvel', d.mount);
    s.i = d.fault ? 0 : (ck.vd(d.n['M+'], d.n['M-']) - s.e) / m.R;
    const drive = m.N * m.kt * s.i * m.eff, fr = m.tc * Math.tanh(s.w / 0.05);
    if (on) { let t = drive - fr; if (d.p.mode === 'cable') t = Math.max(0, drive); s.tau = t; env.subj.act('torque', d.mount, t); env.subj.act('heat', d.mount, 0.1 * s.i * s.i * m.R); }
    else { const J = m.J * m.N * m.N + 2e-4; s.w += (drive - fr - m.bv * s.w) / J * env.dt; s.tau = drive; s.ang += s.w * env.dt; }
    s.e = m.kt * m.N * s.w;
    s.temp += (s.i * s.i * m.R - (s.temp - 25) / m.Rth) / m.C * env.dt;
    d.note = s.temp > 100 ? `권선 과열 ${s.temp.toFixed(0)}°C` : ''; if (s.temp > 150) d.fault = '권선 과열로 소손';
  },
  read: (d) => [['전류', d.s.i.toFixed(2) + ' A'], ['출력 토크', d.s.tau.toFixed(2) + ' N·m'], ['속도', (d.s.w * R2D).toFixed(0) + ' °/s'], ['권선', d.s.temp.toFixed(0) + ' °C']],
});
def('driver', {
  label: '모터 드라이버(H브리지)', cat: '구동', prefix: 'DRV', mounts: ANY, mass: () => 0.012,
  pins: [P('VM', 'VM', 'pwr'), P('GND', 'GND', 'gnd'), P('IN1', 'IN1'), P('IN2', 'IN2'), P('OUT1', 'OUT1', 'pwr'), P('OUT2', 'OUT2', 'gnd')],
  params: [{ id: 'ilim', label: '전류 제한', unit: 'A', min: 0.5, max: 30, step: 0.5, def: 10 }],
  init(d) { d.s = { vm: 0, d1: 0, d2: 0, f: 1, ivm: 0, i: 0 }; },
  stamp(d, ck) {
    const s = d.s; ck.R(d.n.IN1, d.n.GND, 1e5); ck.R(d.n.IN2, d.n.GND, 1e5); ck.R(d.n.VM, d.n.GND, 4000); // 입력 풀다운, 대기 전류
    s.on = false; s.drew = false; if (d.fault || s.vm < 4 || !canDraw(s)) return;
    if (s.d1 > 0 || s.d2 > 0) { s.on = true; s.v1 = s.d1 * s.vm * s.f; s.v2 = s.d2 * s.vm * s.f; ck.V(d.n.OUT1, d.n.GND, s.v1, 0.15); ck.V(d.n.OUT2, d.n.GND, s.v2, 0.15); }
    if (Math.abs(s.ivm) > 1e-5) { ck.Isrc(d.n.VM, d.n.GND, s.ivm); s.drew = true; }
  },
  check: (d, ck) => d.s.ivm > 0 && collapsed(d, ck, d.n.VM, d.n.GND),
  post(d, ck) {
    const s = d.s, vraw = supplyIn(d, ck, d.n.VM, d.n.GND, 3.5); s.vm = vraw < 0 || s.hold > 0 ? 0 : lag(s.vm, vraw, 0.5); supplyFault(d, vraw, -0.5, 40, s.drew);
    const act = s.on; // 이번 스텝에 실제로 출력단이 켜져 있었는가
    const i1 = act ? (s.v1 - ck.vd(d.n.OUT1, d.n.GND)) / 0.15 : 0, i2 = act ? (s.v2 - ck.vd(d.n.OUT2, d.n.GND)) / 0.15 : 0;
    s.i = i1;
    const im = Math.max(Math.abs(i1), Math.abs(i2));
    if (im > d.p.ilim) s.f = Math.max(0.02, s.f * (0.6 + 0.4 * d.p.ilim / im)); else s.f = Math.min(1, s.f * 1.02 + 0.002);
    s.ivm = lag(s.ivm, act ? clamp(s.d1 * s.f * i1 + s.d2 * s.f * i2, -60, 60) + 0.002 : 0, 0.5);
    s.d1 = duty(ck, d.n.IN1, d.n.GND); s.d2 = duty(ck, d.n.IN2, d.n.GND);
    d.note = s.hold > 0 ? '전원이 부하를 못 버팀: 전원선·접지선을 확인하세요' : s.f < 0.95 ? '전류 제한 동작' : '';
  },
  read: (d) => [['VM', d.s.vm.toFixed(2) + ' V'], ['IN1/IN2', (d.s.d1 * 100).toFixed(0) + '% / ' + (d.s.d2 * 100).toFixed(0) + '%'], ['출력 전류', d.s.i.toFixed(2) + ' A']],
});
const EMS_VC = 90, EMS_RS = 10; // 전기자극기 순응 전압[V], 전압 한계 상태의 출력 저항[Ω]
export const SERVOS = {
  micro: { label: '마이크로 서보 2.2 kg·cm', tau: 0.216, w: 13, vn: 6, is: 0.75, mass: 0.0134, J: 2.2e-4, bv: 0.004 },
  mg996: { label: '표준 서보 11 kg·cm', tau: 1.1, w: 6.2, vn: 6, is: 2.5, mass: 0.055, J: 2e-3, bv: 0.03 },
  ds35: { label: '고토크 서보 35 kg·cm', tau: 3.4, w: 8, vn: 7.4, is: 4.5, mass: 0.08, J: 4e-3, bv: 0.05 },
  big: { label: '대형 서보 150 kg·cm', tau: 14.7, w: 5.2, vn: 12, is: 9, mass: 0.5, J: 0.03, bv: 0.2 },
};
def('servo', {
  label: '서보 모터', cat: '구동', prefix: 'SV', mounts: ['joint', 'bench', 'stem'], pins: [P('V+', 'V+', 'pwr'), P('GND', 'GND', 'gnd'), P('SIG', 'SIG')],
  params: [{ id: 'model', label: '모델', opts: Object.entries(SERVOS).map(([k, v]) => [k, v.label]), def: 'ds35' }, { id: 'center', label: '서보 90°일 때 관절각', unit: '°', min: -60, max: 150, step: 5, def: 60 }, { id: 'dir', label: '방향 반전', toggle: true, def: 0 }],
  mass: (p) => SERVOS[p.model].mass,
  joint: (d) => { const m = SERVOS[d.p.model]; return { inertia: m.J, damp: m.bv }; },
  init(d) { d.s = { vs: 0, i: 0.01, ang: 90, cmd: null, tau: 0, valid: false }; },
  stamp(d, ck) { const s = d.s; ck.R(d.n.SIG, d.n.GND, 1e5); ck.R(d.n['V+'], d.n.GND, 500); s.drew = false; if (!d.fault && canDraw(s) && s.vs > 2 && s.i > 1e-4) { ck.Isrc(d.n['V+'], d.n.GND, s.i); s.drew = true; } },
  check: (d, ck) => collapsed(d, ck, d.n['V+'], d.n.GND),
  post(d, ck, env) {
    const m = SERVOS[d.p.model], s = d.s, dir = d.p.dir ? -1 : 1;
    const vraw = supplyIn(d, ck, d.n['V+'], d.n.GND, 2.5); s.vs = vraw < 0 || s.hold > 0 ? 0 : lag(s.vs, vraw, 0.5); supplyFault(d, vraw, -0.5, m.vn * 1.6, s.drew);
    const sg = ck.signalAt(d.n.SIG);
    s.valid = !d.fault && s.vs > 0.55 * m.vn && !!sg && sg.kind === 'servo' && ck.sameNet(sg.gnd, d.n.GND) && sg.us >= 400 && sg.us <= 2600;
    if (s.valid) s.cmd = clamp((sg.us - 544) / 1856 * 180, 0, 180);
    const on = d.mount !== 'bench';
    let w = 0;
    if (on) { s.ang = dir * (env.subj.sense('angle', d.mount) * R2D - d.p.center) + 90; w = dir * env.subj.sense('angvel', d.mount); }
    let tau = 0;
    if (s.valid && s.cmd !== null) {
      const e = (s.cmd - s.ang) / R2D, stall = m.tau * s.vs / m.vn;
      const want = clamp(stall / 0.06 * e - stall / 3 * w, -stall, stall);
      const head = clamp(1 - Math.sign(want) * w / m.w, 0, 1.3); // 속도가 오르면 낼 수 있는 토크가 준다
      tau = want * Math.min(1, head);
      if (!on) s.ang += clamp(e * 25, -m.w, m.w) * R2D * env.dt;
    }
    s.tau = tau; if (on) env.subj.act('torque', d.mount, dir * tau);
    s.i = lag(s.i, m.is * Math.abs(tau) / m.tau, 0.3); // 대기 전류는 스탬프의 500 Ω 이 맡는다
    d.note = !s.valid && s.vs > 1 ? (sg && sg.kind === 'servo' ? '전원 전압 부족' : '유효한 서보 신호 없음') : '';
  },
  read: (d) => [['명령', d.s.cmd === null ? '—' : d.s.cmd.toFixed(0) + ' °'], ['현재', d.s.ang.toFixed(0) + ' °'], ['토크', d.s.tau.toFixed(2) + ' N·m'], ['전류', d.s.i.toFixed(2) + ' A']],
});
// 리니어 액추에이터(나사 구동, 스스로 잠김). 기구의 '지지대' 요소에 달아 길이를 바꾼다.
export const LINACTS = {
  fast: { label: '소형 150 N · 50 mm/s', F: 150, v: 0.05, R: 6, vn: 12, i0: 0.12, mass: 0.085, stroke: 0.05 },
  mid: { label: '표준 300 N · 25 mm/s', F: 300, v: 0.025, R: 6, vn: 12, i0: 0.12, mass: 0.11, stroke: 0.05 },
  strong: { label: '강력 900 N · 9 mm/s', F: 900, v: 0.009, R: 5, vn: 12, i0: 0.15, mass: 0.16, stroke: 0.05 },
};
def('linact', {
  label: '리니어 액추에이터', cat: '구동', prefix: 'LA', mounts: ['strut', 'bench'],
  pins: [P('M+', 'M+', 'pwr'), P('M-', 'M−', 'gnd'), P('FB+', 'FB+', 'pwr'), P('FB', 'FB'), P('FB-', 'FB−', 'gnd')],
  params: [{ id: 'model', label: '모델', opts: Object.entries(LINACTS).map(([k, v]) => [k, v.label]), def: 'mid' }, { id: 'home', label: '처음 위치', unit: '%', min: 0, max: 100, step: 5, def: 50 },
    { id: 'load', label: '미는 하중(작업대)', unit: 'N', min: 0, max: 900, step: 10, def: 0, when: (p, d) => d.mount === 'bench' }],
  mass: (p) => LINACTS[p.model].mass,
  init(d) { const m = LINACTS[d.p.model]; d.s = { x: m.stroke * d.p.home / 100, v: 0, i: 0, e: 0, f: 0, lim: 0, vfb: 0, temp: 25 }; },
  stamp(d, ck) {
    const m = LINACTS[d.p.model], s = d.s;
    if (!d.fault) ck.V(d.n['M+'], d.n['M-'], s.e, s.lim ? 2e5 : m.R);          // 끝단 스위치가 열리면 전류가 끊긴다
    ck.R(d.n['FB+'], d.n['FB-'], 10000); ck.V(d.n.FB, d.n['FB-'], s.vfb * clamp(s.x / m.stroke, 0, 1), 2500); // 위치 되먹임(가변저항)
  },
  post(d, ck, env) {
    const m = LINACTS[d.p.model], s = d.s, on = d.mount !== 'bench', Ke = m.vn / m.v, Kf = m.F * m.R / m.vn;
    const V = d.fault ? 0 : ck.vd(d.n['M+'], d.n['M-']);
    const C = on ? -env.subj.sense('tension', d.mount) : d.p.load;                // 액추에이터를 누르는 힘(+)
    s.f = C;
    // 나사 구동: 전압 방향으로만 움직이고, 거스르는 하중만큼 느려진다. 전원이 없으면 그 자리에 잠긴다.
    const sg = V > 0.3 ? 1 : V < -0.3 ? -1 : 0, opp = Math.max(0, C * sg);
    let v = sg === 0 ? 0 : sg * Math.max(0, Math.abs(V) - m.R * opp / Kf) / Ke;
    s.lim = 0;
    if (s.x <= 0 && v < 0) { v = 0; s.lim = -1; s.x = 0; } else if (s.x >= m.stroke && v > 0) { v = 0; s.lim = 1; s.x = m.stroke; }
    s.v += (v - s.v) * 0.25; s.x = clamp(s.x + s.v * env.dt, 0, m.stroke);
    s.e = s.lim ? V : Ke * s.v;                                                  // 역기전력
    s.i = s.lim ? 0 : (V - s.e) / m.R + sg * m.i0;
    s.vfb = ck.vd(d.n['FB+'], d.n['FB-']);
    if (on) { env.subj.act('ext', d.mount, s.x - m.stroke * d.p.home / 100); env.subj.act('heat', d.mount, 0.05 * s.i * s.i * m.R); }
    s.temp += (s.i * s.i * m.R - (s.temp - 25) / 9) / 60 * env.dt;
    d.note = Math.abs(C) > 2.2 * m.F ? '정지 하중 한계를 넘음: 나사·너트 손상 위험' : s.temp > 90 ? `모터 과열 ${s.temp.toFixed(0)}°C` : sg !== 0 && Math.abs(s.v) < 1e-5 && !s.lim ? '하중이 커서 움직이지 못함(구속)' : '';
    if (s.temp > 140) d.fault = '모터 과열로 소손';
  },
  read: (d) => [['위치', (d.s.x * 1000).toFixed(1) + ' mm'], ['받는 힘', d.s.f.toFixed(0) + ' N'], ['전류', d.s.i.toFixed(2) + ' A'], ['속도', (d.s.v * 1000).toFixed(1) + ' mm/s']],
});
def('ems', {
  label: '전기자극기(EMS/FES)', cat: '구동', prefix: 'EMS', mounts: ANY, mass: () => 0.06,
  pins: [P('VCC', 'VCC', 'pwr'), P('GND', 'GND', 'gnd'), P('CTRL', 'CTRL'), P('OUT+', 'OUT+', 'pwr'), P('OUT-', 'OUT−', 'gnd')],
  params: [{ id: 'imax', label: '최대 전류', unit: 'mA', min: 1, max: 100, step: 1, def: 40 }, { id: 'pw', label: '펄스 폭', unit: 'µs', min: 50, max: 500, step: 10, def: 300 }, { id: 'freq', label: '주파수', unit: 'Hz', min: 1, max: 120, step: 1, def: 40 }],
  init(d) { d.s = { vs: 0, on: false, ctrl: 0, i: 0, iset: 0, cv: false, rl: 1000, vout: 0, isup: 0.015 }; },
  stamp(d, ck) {
    const s = d.s; ck.R(d.n.VCC, d.n.GND, 2e4); ck.R(d.n.CTRL, d.n.GND, 1e5); ck.R(d.n['OUT+'], d.n['OUT-'], 2e6);
    s.drew = false; if (!s.on) return;
    if (canDraw(s)) { ck.Isrc(d.n.VCC, d.n.GND, s.isup); s.drew = true; }
    if (s.iset > 1e-6) {
      // 정전류 출력단. 부하 저항이 커서 순응 전압(EMS_VC)에 닿으면 정전압원처럼 동작한다(s.cv). 어느 쪽인지는 풀어 본 뒤 check 에서 정한다.
      if (s.cv) ck.V(d.n['OUT+'], d.n['OUT-'], EMS_VC, EMS_RS); else ck.Isrc(d.n['OUT-'], d.n['OUT+'], s.iset);
      const meta = { kind: 'stim', pw: d.p.pw * 1e-6, freq: d.p.freq }; ck.setSignal(d.n['OUT+'], meta); ck.setSignal(d.n['OUT-'], meta);
    }
  },
  check(d, ck) {
    const s = d.s; if (collapsed(d, ck, d.n.VCC, d.n.GND)) return true;
    if (!s.on || !(s.iset > 1e-6)) return false;
    const v = ck.vd(d.n['OUT+'], d.n['OUT-']);
    if (!s.cv && v > EMS_VC * 1.02) { s.cv = true; return true; }                  // 전극이 떨어졌거나 접촉 저항이 너무 큼 → 전압 한계
    if (s.cv && (EMS_VC - v) / EMS_RS > s.iset) { s.cv = false; return true; }   // 부하가 다시 작아짐 → 정전류로 복귀
    return false;
  },
  post(d, ck) {
    const s = d.s; supplyIn(d, ck, d.n.VCC, d.n.GND, 3.5); s.on = powered(d, ck, 'VCC', 'GND', 4.5, 12, 16, s.drew) && !(s.hold > 0);
    s.ctrl = lag(s.ctrl, clamp(ck.vd(d.n.CTRL, d.n.GND) / 5, 0, 1), 0.2);
    s.vout = ck.vd(d.n['OUT+'], d.n['OUT-']);
    const driving = s.iset > 1e-6 && ck.signalAt(d.n['OUT+']) !== null;
    // 실제로 부하에 흐른 펄스 전류(출력단 블리드 저항 몫은 뺀다)
    s.i = driving ? Math.max(0, (s.cv ? (EMS_VC - s.vout) / EMS_RS : s.iset) - Math.abs(s.vout) / 2e6) : 0;
    if (driving) s.rl = s.i > 1e-7 ? clamp(Math.abs(s.vout) / s.i, 10, 2e6) : 2e6;
    s.isup = 0.015 + Math.abs(s.vout) * s.i * d.p.pw * 1e-6 * d.p.freq * 2 / (0.7 * Math.max(s.vs, 1));
    const set = s.on ? d.p.imax * 1e-3 * s.ctrl : 0;
    d.note = s.on && set > 1e-4 && driving && s.rl > 5e5 ? '출력 개방: 전극이 몸에 닿지 않음' : s.on && driving && s.cv ? '출력 전압 한계: 접촉 저항이 커서 설정 전류를 못 냄' : '';
    s.iset = set;
  },
  read: (d) => [['세기', (d.s.ctrl * 100).toFixed(0) + ' %'], ['펄스 전류', (d.s.i * 1000).toFixed(1) + ' mA'], ['부하', d.s.rl > 1e5 ? '개방' : (d.s.rl / 1000).toFixed(2) + ' kΩ']],
});
def('pam', {
  label: '공압 인공근육', cat: '구동', prefix: 'PAM', mounts: ['joint'], mass: () => 0.25,
  pins: [P('P+', '펌프+', 'pwr'), P('P-', '펌프−', 'gnd'), P('V+', '밸브+', 'pwr'), P('V-', '밸브−', 'gnd')],
  params: [{ id: 'dia', label: '지름', opts: [[10, '10 mm'], [20, '20 mm'], [30, '30 mm']], def: 20 }, { id: 'arm', label: '모멘트암', unit: 'cm', min: 1, max: 8, step: 0.5, def: 3 }, { id: 'dir', label: '폄 쪽 보조', toggle: true, def: 0 }],
  init(d) { d.s = { p: 0, f: 0, q0: null, tau: 0 }; },
  stamp(d, ck) { ck.R(d.n['P+'], d.n['P-'], 6); ck.R(d.n['V+'], d.n['V-'], 25); },
  post(d, ck, env) {
    const s = d.s, vp = Math.max(0, ck.vd(d.n['P+'], d.n['P-'])), vv = ck.vd(d.n['V+'], d.n['V-']), dir = d.p.dir ? -1 : 1;
    const tgt = 400e3 * clamp(vp / 12, 0, 1);
    if (vp > 2 && tgt > s.p) s.p += (tgt - s.p) * env.dt / 0.6;      // 펌프 가압
    if (vv < 2.5) s.p -= s.p * env.dt / 0.15; else s.p -= s.p * env.dt / 60; // 밸브 비통전 = 배기
    const ang = env.subj.sense('angle', d.mount) * dir; if (s.q0 === null) s.q0 = ang;
    const r = d.p.arm / 100, eps = clamp(r * (ang - s.q0) / 0.25, -0.05, 0.4), D = d.p.dia / 1000;
    s.f = Math.max(0, Math.PI * D * D / 4 * s.p * (13.8 * (1 - eps) * (1 - eps) - 5.6)); // Chou–Hannaford
    s.tau = r * s.f; env.subj.act('torque', d.mount, dir * s.tau);
  },
  read: (d) => [['압력', (d.s.p / 1000).toFixed(0) + ' kPa'], ['장력', d.s.f.toFixed(0) + ' N'], ['토크', d.s.tau.toFixed(1) + ' N·m']],
});
def('sma', {
  label: '형상기억합금 구동기', cat: '구동', prefix: 'SMA', mounts: ['joint', 'stem'], mass: () => 0.01, pins: [P('A'), P('B')],
  params: [{ id: 'fmax', label: '최대 장력', unit: 'N', min: 5, max: 80, step: 5, def: 30 }, { id: 'arm', label: '모멘트암', unit: 'cm', min: 0.5, max: 5, step: 0.5, def: 2.5 }, { id: 'dir', label: '폄 쪽', toggle: true, def: 0 }],
  init(d) { d.s = { T: 25, xi: 0, i: 0, tau: 0 }; },
  stamp(d, ck) { if (!d.fault) ck.R(d.n.A, d.n.B, 4); },
  post(d, ck, env) {
    const s = d.s; s.i = ck.vd(d.n.A, d.n.B) / 4;
    s.T += (s.i * s.i * 4 - 0.02 * (s.T - 25)) / 0.4 * env.dt;
    const up = smooth((s.T - 55) / 20), dn = smooth((s.T - 45) / 20); // 가열/냉각 이력
    s.xi = s.xi < up ? up : s.xi > dn ? dn : s.xi;
    s.tau = d.p.arm / 100 * d.p.fmax * s.xi; env.subj.act('torque', d.mount, (d.p.dir ? -1 : 1) * s.tau);
    env.subj.act('heat', d.mount, Math.max(0, (s.T - 33) * 0.004));
    d.note = s.T > 60 ? `선 온도 ${s.T.toFixed(0)}°C — 단열 필요` : ''; if (s.T > 250) d.fault = '과열로 형상기억 상실';
  },
  read: (d) => [['온도', d.s.T.toFixed(0) + ' °C'], ['변태율', (d.s.xi * 100).toFixed(0) + ' %'], ['토크', d.s.tau.toFixed(2) + ' N·m']],
});
// 식물용
const load2 = (label, prefix, R, mounts, kind, gain, unit, extra = {}) => def(kind, {
  label, cat: '구동', prefix, mounts, pins: [P('+', '+', 'pwr'), P('-', '−', 'gnd')], ...extra,
  init(d) { d.s = { v: 0, out: 0 }; }, stamp(d, ck) { ck.R(d.n['+'], d.n['-'], R); },
  post(d, ck, env) { d.s.v = ck.vd(d.n['+'], d.n['-']); d.s.out = gain(Math.max(0, d.s.v)); if (d.mount !== 'bench') env.subj.act(kind, d.mount, d.s.out); },
  read: (d) => [['전압', d.s.v.toFixed(2) + ' V'], ['출력', d.s.out.toFixed(1) + ' ' + unit]],
});
load2('물 펌프', 'PMP', 12, ['soil', 'bench'], 'pump', (v) => (v > 2.5 ? 2 * v / 5 : 0), 'mL/s');
load2('식물 생장등', 'LMP', 14, ['light', 'bench'], 'lamp', (v) => 6000 * clamp(v / 12, 0, 1.2), 'lx');
load2('송풍 팬', 'FAN', 40, ['wind', 'bench'], 'fan', (v) => (v > 3 ? 4 * v / 12 : 0), 'm/s');

export const CAT_ORDER = ['전원', '기본', '센서', '구동', '제어'];
