// world.js — 시뮬레이션 총괄: 피험체 + 부품 + 전선 + 회로 + 가상 MCU 를 1 ms 스텝으로 함께 돌린다.
import { Circuit } from './circuit.js';
import { CAT, WIRE_R, WIRE_A } from './devices.js';
import { compile, VM, CompileError } from './vm.js';
import { clamp, R2D } from './bio.js';
import { emptyMech } from './mech.js';

export const DEFAULT_CODE = `// 13번 핀 LED 깜빡이기
void setup() {
  pinMode(13, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
`;

// ------------------------------------------------------------------ MCU 보드
const PINS = []; for (let i = 2; i <= 13; i++) PINS.push(['D' + i, i]); for (let i = 0; i <= 5; i++) PINS.push(['A' + i, 14 + i]);
const PWMPIN = new Set([3, 5, 6, 9, 10, 11]);
const pk = (label, kind = 'sig') => ({ id: label, label, kind });
CAT.mcu = {
  type: 'mcu', label: '마이크로컨트롤러 보드', cat: '제어', prefix: 'MCU', mounts: ['bench', 'mount'], mass: () => 0.025,
  pins: [pk('VIN', 'pwr'), pk('5V', 'pwr'), pk('3V3', 'pwr'), pk('GND', 'gnd'), ...PINS.map(([n]) => pk(n))],
  params: [{ id: 'usb', label: 'USB 전원', toggle: true, def: 0 }],
  init(d) {
    d.s = { mode: new Uint8Array(20), lvl: new Uint8Array(20), pwm: new Float64Array(20).fill(-1), kind: new Array(20).fill(null), us: new Float64Array(20), freq: new Float64Array(20), vin: new Float64Array(20),
      dead: new Uint8Array(20), over: new Float64Array(20), cHi: new Uint8Array(20), cLo: new Uint8Array(20), vinLive: false, iinS: 0, vinV: 0, v5: 0, i5: 0, running: false, bootT: 0, resets: 0, vm: null, err: null,
      serial: '', serialIn: [], hz: 0, lastLoops: 0, lastHzT: 0, rnd: 12345, heat: 25 };
  },
  stamp(d, ck) {
    if (d.fault) return;
    const s = d.s, g = d.n.GND, v5 = d.n['5V'];
    if (d.p.usb) ck.V(v5, g, 5.0, 0.25);
    const reg = s.vinV > 6.2; s.regOn = reg;
    if (reg) ck.V(v5, g, 5.0, 0.4);
    ck.R(d.n.VIN, g, 5000); // 보드 대기 전류. 이 저항이 걸린 채로 전압이 버텨야 레귤레이터 부하(전류원)를 건다
    s.iinS = s.vinLive && s.vinOk && !(s.holdV > 0) && reg ? s.i5 + 0.004 : 0;
    if (s.iinS > 0) ck.Isrc(d.n.VIN, g, s.iinS);
    ck.R(v5, g, 250);
    if (s.v5 > 3.6) ck.V(d.n['3V3'], g, 3.3, 1.0);
    for (const [name, k] of PINS) {
      const nk = d.n[name];
      if (s.dead[k]) continue;
      if (s.mode[k] === 1) {
        const kind = s.kind[k];
        const level = kind === 'servo' ? s.us[k] * 50e-6 : s.pwm[k] >= 0 ? s.pwm[k] : s.lvl[k];
        ck.V(nk, g, level * s.v5, 25);
        if (kind === 'servo') ck.setSignal(nk, { kind: 'servo', us: s.us[k], freq: 50, gnd: g, vhi: s.v5 });
        else if (s.pwm[k] >= 0) ck.setSignal(nk, { kind: kind || 'pwm', duty: s.pwm[k], freq: s.freq[k] || 490, gnd: g, vhi: s.v5 });
      } else if (s.mode[k] === 2) ck.V(nk, g, s.v5, 30000);
      if (s.cHi[k]) ck.V(nk, v5, 0.6, 20);
      if (s.cLo[k]) ck.V(g, nk, 0.6, 20);
    }
  },
  // 보드 레귤레이터 부하(전류원)가 VIN 을 음전압까지 끌어내렸다면 전원이 그 전류를 댈 수 없는 것 → 거두고 다시 푼다
  check(d, ck) { const s = d.s; if (s.iinS > 0 && ck.vd(d.n.VIN, d.n.GND) < 0) { s.holdV = 40; return true; } return false; },
  post(d, ck, env) {
    const s = d.s, g = d.n.GND;
    s.vinLive = ck.linked(d.n.VIN, g); // 전원까지 도통 경로가 있을 때만 VIN 에서 전류를 뽑는다
    const vin = s.vinLive ? ck.vd(d.n.VIN, g) : 0, v5 = ck.vd(d.n['5V'], g);
    if (s.holdV > 0) s.holdV--; else if (s.iinS > 0 && vin < 5) s.holdV = 40; // 전원이 부하를 못 버티면 잠시 차단
    s.vinOk = vin >= 5;
    const stamped5 = s.v5; // 이번 스텝 스탬프에 쓰인 레일 전압
    s.vinV = vin < 0 || s.holdV > 0 ? 0 : s.vinV + (vin - s.vinV) * 0.5; s.v5 += (v5 - s.v5) * 0.5;
    if (!d.fault) { // 3 ms 넘게 이어질 때만 손상
      s.revN = (vin < -0.5 && !(s.iinS > 0)) || v5 < -0.5 ? (s.revN || 0) + 1 : 0; s.ovrN = vin > 20 || v5 > 5.8 ? (s.ovrN || 0) + 1 : 0;
      if (s.revN >= 3) d.fault = '역전압으로 손상';
      else if (s.ovrN >= 3) d.fault = vin > 20 ? `VIN 과전압(${vin.toFixed(1)} V)으로 손상` : `5V 핀 과전압(${v5.toFixed(1)} V)으로 손상`;
    }
    s.i5 += ((s.regOn ? Math.max(0, (5.0 - v5) / 0.4) : 0) - s.i5) * 0.5;
    s.heat += ((s.vinV > 6.2 ? (s.vinV - 5) * s.i5 : 0) - (s.heat - 25) / 50) / 4 * env.dt;
    d.note = s.heat > 110 ? '보드 레귤레이터 과열: VIN 전압을 낮추거나 부하를 줄이세요' : s.err ? '실행 오류: ' + s.err.message : !s.running && (s.vinV > 1 || s.v5 > 1) ? '전원 전압 부족' : '';
    const run = !d.fault && s.v5 > 3.0;
    if (run && !s.running) { s.bootT = env.t; if (s.vm) { s.vm.reset(); s.err = null; } resetPins(s); }
    if (!run && s.running) { s.resets++; resetPins(s); env.world.log(`${d.id}: 전원 전압이 떨어져 리셋됨(브라운아웃)`); }
    s.running = run;
    for (const [name, k] of PINS) {
      const nk = d.n[name], v = ck.vd(nk, g); s.vin[k] = v;
      if (s.dead[k]) continue;
      if (s.mode[k] === 1) {
        const level = s.kind[k] === 'servo' ? s.us[k] * 50e-6 : s.pwm[k] >= 0 ? s.pwm[k] : s.lvl[k];
        const i = (level * stamped5 - v) / 25;
        if (Math.abs(i) > 0.045) { s.over[k] += env.dt; if (s.over[k] > 0.1) { s.dead[k] = 1; env.world.log(`${d.id}: ${name} 핀이 과전류(${(Math.abs(i) * 1000).toFixed(0)} mA)로 손상됨`); } } else s.over[k] = 0;
      }
      // 보호 다이오드: 구동되는 선이 레일 밖 전압을 밀어 넣을 때만 도통(떠 있는 핀은 해당 없음)
      if (!s.cHi[k] && v > v5 + 0.62 && v5 > 1 && !ck.floating(nk)) s.cHi[k] = 1;
      else if (s.cHi[k]) { const i = (v - v5 - 0.6) / 20; if (i < 0) s.cHi[k] = 0; else if (i > 0.02) { s.dead[k] = 1; s.cHi[k] = 0; env.world.log(`${d.id}: ${name} 핀에 과전압이 들어와 손상됨`); } }
      if (!s.cLo[k] && v < -0.62 && !ck.floating(nk)) s.cLo[k] = 1;
      else if (s.cLo[k]) { const i = (-v - 0.6) / 20; if (i < 0) s.cLo[k] = 0; else if (i > 0.02) { s.dead[k] = 1; s.cLo[k] = 0; env.world.log(`${d.id}: ${name} 핀에 음전압이 들어와 손상됨`); } }
    }
    if (env.t - s.lastHzT >= 0.5 && s.vm) { s.hz = (s.vm.loops - s.lastLoops) / (env.t - s.lastHzT); s.lastLoops = s.vm.loops; s.lastHzT = env.t; }
  },
  read: (d) => [['5V 레일', d.s.v5.toFixed(2) + ' V'], ['상태', d.fault ? '손상' : d.s.running ? (d.s.vm ? (d.s.err ? '오류' : '실행 중') : '코드 없음') : '꺼짐'], ['루프', d.s.hz ? d.s.hz.toFixed(0) + ' Hz' : '—']],
};
function resetPins(s) { s.mode.fill(0); s.lvl.fill(0); s.pwm.fill(-1); s.kind.fill(null); }

function makeHost(d, world) {
  const s = d.s, ck = world.ck;
  const ok = (p) => p >= 2 && p <= 19 && !s.dead[p];
  const an = (p) => (p >= 0 && p <= 5 ? p + 14 : p);
  const node = (p) => d.n[p >= 14 ? 'A' + (p - 14) : 'D' + p];
  const rnd = () => { s.rnd = (Math.imul(s.rnd, 1103515245) + 12345) & 0x7fffffff; return s.rnd / 0x7fffffff; };
  return {
    pinMode(p, m) { if (!ok(p)) return; s.mode[p] = m; s.pwm[p] = -1; s.kind[p] = null; },
    digitalWrite(p, v) { if (!ok(p)) return; if (s.mode[p] === 1) { s.lvl[p] = v; s.pwm[p] = -1; s.kind[p] = null; } else s.mode[p] = v ? 2 : 0; },
    digitalRead(p) { if (!ok(p)) return 0; if (s.mode[p] === 0 && ck.floating(node(p))) return rnd() > 0.5 ? 1 : 0; return s.vin[p] > 0.6 * s.v5 ? 1 : s.vin[p] < 0.3 * s.v5 ? 0 : s.lvl[p]; },
    analogRead(p) {
      p = an(p); if (p < 14 || p > 19 || s.dead[p]) return 0;
      if (s.mode[p] === 0 && ck.floating(node(p))) return Math.floor(300 + 400 * rnd()); // 부유 입력: 잡음
      return clamp(Math.round(1023 * s.vin[p] / Math.max(s.v5, 0.1) + (rnd() - 0.5) * 1.6), 0, 1023);
    },
    analogWrite(p, v) {
      if (!ok(p)) return; s.mode[p] = 1;
      if (PWMPIN.has(p)) { s.pwm[p] = clamp(v, 0, 255) / 255; s.kind[p] = 'pwm'; s.freq[p] = p === 5 || p === 6 ? 980 : 490; }
      else { s.lvl[p] = v >= 128 ? 1 : 0; s.pwm[p] = -1; s.kind[p] = null; }
    },
    tone(p, f) { if (!ok(p)) return; s.mode[p] = 1; if (f > 0) { s.pwm[p] = 0.5; s.kind[p] = 'tone'; s.freq[p] = f; } else { s.pwm[p] = -1; s.kind[p] = null; s.lvl[p] = 0; } },
    serialOut(str) { s.serial += str; if (s.serial.length > 12000) s.serial = s.serial.slice(-8000); world.serialDirty = true; },
    serialAvailable: () => s.serialIn.length,
    serialRead: () => (s.serialIn.length ? s.serialIn.shift() : -1),
    serialParse(isF) { let str = ''; while (s.serialIn.length && !/[-0-9.]/.test(String.fromCharCode(s.serialIn[0]))) s.serialIn.shift(); while (s.serialIn.length && /[-0-9.]/.test(String.fromCharCode(s.serialIn[0]))) str += String.fromCharCode(s.serialIn.shift()); const v = parseFloat(str); return Number.isNaN(v) ? 0 : isF ? v : Math.trunc(v); },
    newObject(cls, args, vm) {
      if (cls === 'Servo') {
        const o = { cls, pin: -1, us: 1472, call(m, a) {
          switch (m) {
            case 'attach': o.pin = a[0] | 0; if (ok(o.pin)) { s.mode[o.pin] = 1; s.kind[o.pin] = 'servo'; s.us[o.pin] = o.us; } return 1;
            case 'write': o.us = a[0] < 200 ? 544 + clamp(a[0], 0, 180) / 180 * 1856 : a[0]; if (ok(o.pin) && s.kind[o.pin] === 'servo') s.us[o.pin] = o.us; return 0;
            case 'writeMicroseconds': o.us = a[0]; if (ok(o.pin) && s.kind[o.pin] === 'servo') s.us[o.pin] = o.us; return 0;
            case 'read': return Math.round((o.us - 544) / 1856 * 180);
            case 'attached': return o.pin >= 0 ? 1 : 0;
            case 'detach': if (ok(o.pin)) s.kind[o.pin] = null; o.pin = -1; return 0;
          }
        } };
        return o;
      }
      if (cls === 'MPU6050') {
        const o = { cls, addr: 0x68, acc: [0, 0, 0], gyro: [0, 0, 0], ang: [0, 0, 0], off: [0, 0, 0], last: -1, dev: null, call(m, a) {
          switch (m) {
            case 'setAddress': o.addr = a[0] | 0; return 0;
            case 'begin': o.dev = world.i2c(d, o.addr); vm.t += 2000; return o.dev ? 0 : 1;
            case 'calcOffsets': case 'calcGyroOffsets': o.dev = world.i2c(d, o.addr); if (o.dev) o.off = o.dev.s.gyro.slice(); vm.t += 500000; return 0;
            case 'update': {
              vm.t += 500; o.dev = world.i2c(d, o.addr); if (!o.dev) return 0;
              const dv = o.dev.s, dt = o.last < 0 ? 0 : (vm.t - o.last) * 1e-6; o.last = vm.t;
              for (let k = 0; k < 3; k++) { o.acc[k] = dv.acc[k]; o.gyro[k] = dv.gyro[k] - o.off[k]; }
              const ax = Math.atan2(-o.acc[2], o.acc[1]) * R2D, az = Math.atan2(o.acc[0], o.acc[1]) * R2D;
              o.ang[0] = 0.98 * (o.ang[0] + o.gyro[0] * dt) + 0.02 * ax; o.ang[2] = 0.98 * (o.ang[2] + o.gyro[2] * dt) + 0.02 * az; o.ang[1] += o.gyro[1] * dt;
              return 0;
            }
            case 'getAccX': return o.acc[0]; case 'getAccY': return o.acc[1]; case 'getAccZ': return o.acc[2];
            case 'getGyroX': return o.gyro[0]; case 'getGyroY': return o.gyro[1]; case 'getGyroZ': return o.gyro[2];
            case 'getAngleX': return o.ang[0]; case 'getAngleY': return o.ang[1]; case 'getAngleZ': return o.ang[2];
            case 'getTemp': return 30;
          }
        } };
        if (args.length > 1) o.addr = args[1] | 0;
        return o;
      }
      return { cls, call() {} };
    },
  };
}

// ------------------------------------------------------------------ 월드
export class World {
  constructor() {
    this.subjects = new Map(); this.builds = new Map(); this.active = null;
    this.ck = new Circuit(); this.t = 0; this.dt = 0.001; this.steps = 0;
    this.logs = []; this.serialDirty = false; this.dirty = true;
    this.chan = []; this.ring = 8192; this.ri = 0;
    this.avg = null; this.base = null; this.avgTau = 4;
    this.onChange = null; this.listeners = new Set();
  }
  addSubject(s) { this.subjects.set(s.id, s); this.builds.set(s.id, { devices: [], wires: [], code: DEFAULT_CODE, count: {}, mech: emptyMech() }); if (!this.active) this.setActive(s.id); }
  setActive(id) { if (!this.subjects.has(id)) return; this.active = id; this.dirty = true; this.avg = null; this.base = null; this.emit('subject'); }
  get subj() { return this.subjects.get(this.active); }
  get build() { return this.builds.get(this.active); }
  log(msg) { this.logs.push({ t: this.t, msg }); if (this.logs.length > 60) this.logs.shift(); this.emit('log'); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const f of this.listeners) f(what); }

  // ---------------------------------------------------------- 빌드 편집
  device(id) { return this.build.devices.find((d) => d.id === id); }
  defaultMount(type) {
    const def = CAT[type], sites = [...this.subj.sites.values()];
    if (def.mounts[0] === 'bench') return 'bench'; // 전원·보드·수동소자는 일단 작업대에 놓고, 몸에 달지는 사용자가 정한다
    for (const k of def.mounts) { if (k === 'bench') continue; const s = sites.find((x) => x.kind === k && (x.side === 'r' || !x.side)) || sites.find((x) => x.kind === k); if (s) return s.id; }
    return 'bench';
  }
  mountOptions(type) {
    const def = CAT[type], out = [];
    for (const s of this.subj.sites.values()) if (def.mounts.includes(s.kind)) out.push({ id: s.id, label: s.label, kind: s.kind });
    if (def.mounts.includes('bench')) out.push({ id: 'bench', label: '작업대', kind: 'bench' });
    return out;
  }
  addDevice(type, mount, params, id) {
    const def = CAT[type]; if (!def) throw new Error('없는 부품: ' + type);
    const b = this.build; b.count[def.prefix] = (b.count[def.prefix] || 0) + 1;
    const d = { id: id || def.prefix + b.count[def.prefix], type, p: {}, mount: mount || this.defaultMount(type), fault: null, note: '', n: {} };
    while (b.devices.some((x) => x.id === d.id)) { b.count[def.prefix]++; d.id = def.prefix + b.count[def.prefix]; }
    for (const pr of def.params) d.p[pr.id] = params && params[pr.id] !== undefined ? params[pr.id] : pr.def;
    def.init(d);
    b.devices.push(d); this.dirty = true; this.emit('build'); return d;
  }
  removeDevice(id) { const b = this.build; b.devices = b.devices.filter((d) => d.id !== id); b.wires = b.wires.filter((w) => !w.a.startsWith(id + '.') && !w.b.startsWith(id + '.')); this.dirty = true; this.emit('build'); }
  setMount(id, mount) { const d = this.device(id); if (d) { d.mount = mount; this.dirty = true; this.emit('build'); } }
  setParam(id, key, val) { const d = this.device(id); if (!d) return; d.p[key] = val; if (key === 'model' || key === 'ratio' || key === 'kind' || key === 'cells' || key === 'mah') this.dirty = true; this.emit('param'); }
  repair(id) { const d = this.device(id); if (!d) return; const keep = d.type === 'mcu' ? { vm: d.s.vm, code: d.s.code } : null; d.fault = null; d.note = ''; CAT[d.type].init(d); if (keep && keep.vm) { d.s.vm = keep.vm; d.s.code = keep.code; keep.vm.host = makeHost(d, this); keep.vm.reset(); } this.dirty = true; this.emit('build'); }
  addWire(a, b, opt = {}) {
    if (a === b) return null; const bd = this.build;
    if (bd.wires.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return null;
    const w = { a, b, color: opt.color || this.autoColor(a, b), awg: opt.awg || 22 };
    bd.wires.push(w); this.dirty = true; this.emit('build'); return w;
  }
  removeWire(w) { const bd = this.build; bd.wires = bd.wires.filter((x) => x !== w); this.dirty = true; this.emit('build'); }
  pinInfo(ref) { const i = ref.indexOf('.'), d = this.device(ref.slice(0, i)); if (!d) return null; const pin = CAT[d.type].pins.find((p) => p.id === ref.slice(i + 1)); return pin ? { d, pin } : null; }
  autoColor(a, b) {
    const ka = this.pinInfo(a), kb = this.pinInfo(b); const kinds = [ka && ka.pin.kind, kb && kb.pin.kind];
    if (kinds.includes('gnd') && !kinds.includes('pwr')) return '#20262e';
    if (kinds.includes('pwr') && !kinds.includes('gnd')) return '#d8392b';
    const pal = ['#e8a013', '#2a7de1', '#1f9d6b', '#8a4fd6', '#e0559a', '#7a8794']; return pal[this.build.wires.length % pal.length];
  }

  // ---------------------------------------------------------- 기구(링크·이음·요소·물체)
  get mech() { return this.build.mech || (this.build.mech = emptyMech()); }
  /** 기구 정의를 바꾸고 물리에 다시 적용한다. 정의를 직접 고친 뒤 인자 없이 불러도 된다. */
  setMech(def) {
    const b = this.build, s = this.subj; if (def) b.mech = def; if (!b.mech) b.mech = emptyMech();
    if (!s.setMech) return null;
    const c = s.setMech(b.mech); this.dirty = true; this.avg = null; this.emit('mech'); return c;
  }
  /** 기구 상태(물체를 쥐고 있는지, 요소가 받는 힘 등) */
  get mechState() { return this.subj.mech || null; }

  // ---------------------------------------------------------- 토폴로지 재구성
  rebuild() {
    const ck = this.ck, b = this.build, subj = this.subj;
    ck.reset();
    if (subj.sites) for (const d of b.devices) if (d.mount !== 'bench' && !subj.sites.has(d.mount)) { d.mount = 'bench'; this.log(`${d.id}: 붙어 있던 자리가 없어져 작업대로 옮김`); }
    for (const d of b.devices) { d.n = {}; for (const p of CAT[d.type].pins) d.n[p.id] = ck.node(d.id + '.' + p.id); }
    const pos = new Map(), tmp = [0, 0, 0];
    const where = (d) => { if (pos.has(d.id)) return pos.get(d.id); let p = null; if (d.mount !== 'bench' && subj.siteWorld && subj.siteWorld(d.mount, tmp)) p = tmp.slice(); pos.set(d.id, p); return p; };
    const wires = [];
    for (const w of b.wires) {
      const A = this.pinInfo(w.a), B = this.pinInfo(w.b); if (!A || !B) continue;
      const pa = where(A.d), pb = where(B.d);
      const len = pa && pb ? Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) * 1.25 + 0.08 : pa || pb ? 1.2 : 0.15;
      w.len = len; w.r = WIRE_R[w.awg] * len + 0.004; w.na = A.d.n[A.pin.id]; w.nb = B.d.n[B.pin.id];
      wires.push({ a: w.na, b: w.nb, r: w.r });
    }
    // 전극이 쓰는 신체 내부 노드를 먼저 만든다
    this.electrodes = b.devices.filter((d) => d.type === 'electrode' && d.mount !== 'bench').map((d) => ({ dev: d, site: d.mount, node: d.n.E, area: d.p.area, dry: !!d.p.dry }));
    if (this.electrodes.length && subj.elec) for (const L of subj.elec.links) { subj.coreNode(ck, L[0]); subj.coreNode(ck, L[1]); }
    for (const e of this.electrodes) { const s = subj.sites.get(e.site); if (s) subj.coreNode(ck, s.elec || subj.elec.nodes[0]); }
    ck.setWires(wires);
    if (subj.setMounted) subj.setMounted(b.devices.filter((d) => d.mount !== 'bench').map((d) => ({ site: d.mount, mass: CAT[d.type].mass(d.p) })));
    if (subj.setJointDevices) subj.setJointDevices(b.devices.filter((d) => d.mount !== 'bench' && CAT[d.type].joint).map((d) => ({ site: d.mount, ...CAT[d.type].joint(d) })));
    for (const d of b.devices) if (d.type === 'mcu' && d.s.vm) d.s.vm.host = makeHost(d, this);
    // 배선이 바뀐 직후 한 스텝은 어떤 부품도 전류원을 넣지 않는다: 도통 경로 판정(linked)은 새 회로를 한 번 푼 뒤에야 알 수 있다
    for (const d of b.devices) if (d.s) { d.s.live = false; d.s.vinLive = false; }
    this.typeNets = new Map();
    this.dirty = false;
  }
  /** 노드가 속한 네트에 해당 종류 부품의 핀이 있는가 */
  netHas(node, type) {
    const key = type + ':' + this.ck.find(node);
    if (this.typeNets.has(key)) return this.typeNets.get(key);
    let hit = false;
    for (const d of this.build.devices) if (d.type === type) for (const k in d.n) if (this.ck.sameNet(d.n[k], node)) hit = true;
    this.typeNets.set(key, hit); return hit;
  }
  connected(a, b) { const A = this.pinInfo(a), B = this.pinInfo(b); if (!A || !B) return false; if (this.dirty) this.rebuild(); return this.ck.sameNet(A.d.n[A.pin.id], B.d.n[B.pin.id]); }
  i2c(mcu, addr) {
    let found = null, n = 0;
    for (const d of this.build.devices) if (d.type === 'imu' && d.p.addr === addr && d.s.on && this.ck.sameNet(d.n.SDA, mcu.n.A4) && this.ck.sameNet(d.n.SCL, mcu.n.A5) && this.ck.sameNet(d.n.GND, mcu.n.GND)) { found = d; n++; }
    return n === 1 ? found : null; // 같은 주소가 둘이면 버스 충돌
  }

  // ---------------------------------------------------------- 코드
  /** MCU 에 스케치를 올린다. 성공 {ok:true, size}, 실패 {ok:false, error, line} */
  upload(src, mcuId) {
    const b = this.build; b.code = src;
    const d = mcuId ? this.device(mcuId) : b.devices.find((x) => x.type === 'mcu');
    if (!d) return { ok: false, error: 'MCU 보드가 없습니다', line: 0 };
    try {
      const prog = compile(src);
      d.s.vm = new VM(prog, makeHost(d, this)); d.s.code = src; d.s.err = null; d.s.serial = ''; d.s.bootT = this.t; resetPins(d.s);
      this.serialDirty = true; this.emit('code');
      return { ok: true, size: prog.size };
    } catch (e) {
      if (e instanceof CompileError) return { ok: false, error: e.message, line: e.line };
      return { ok: false, error: String(e.message || e), line: 0 };
    }
  }
  get mcu() { return this.build.devices.find((x) => x.type === 'mcu') || null; }
  serialSend(text) { const m = this.mcu; if (m) for (const ch of text + '\n') m.s.serialIn.push(ch.charCodeAt(0)); }

  // ---------------------------------------------------------- 한 스텝
  step() {
    if (this.dirty) this.rebuild();
    const ck = this.ck, b = this.build, subj = this.subj, dt = this.dt;
    const env = this._env || (this._env = { dt, t: 0, subj, world: this, netHas: (n, ty) => this.netHas(n, ty) });
    env.t = this.t; env.subj = subj; env.dt = dt;
    const devs = b.devices;
    // 1) 펌웨어 실행
    for (const d of devs) if (d.type === 'mcu' && d.s.running && d.s.vm && !d.s.vm.error) { d.s.vm.run((this.t + dt - d.s.bootT) * 1e6); if (d.s.vm.error && !d.s.err) { d.s.err = d.s.vm.error; this.log(`${d.id}: 실행 오류 (${d.s.err.line}행) ${d.s.err.message}`); this.emit('code'); } }
    // 2) 회로 해석 (다이오드류 상태가 바뀌면 다시)
    if (ck.n > 0) {
      for (let it = 0; it < 6; it++) {
        ck.begin();
        if (this.electrodes.length) subj.stampElectrodes(ck, this.electrodes);
        for (const d of devs) CAT[d.type].stamp(d, ck, env);
        ck.solve();
        let ch = false;
        for (const d of devs) { const c = CAT[d.type].check; if (c && c(d, ck)) ch = true; }
        if (!ch) break;
      }
      // 3) 부품 갱신, 몸과의 상호작용
      for (const d of devs) { const was = d.fault; CAT[d.type].post(d, ck, env); if (d.fault && !was) { this.log(`${d.id} ${CAT[d.type].label}: ${d.fault}`); this.emit('fault'); } }
      if (this.electrodes.length) subj.postElectrodes(ck, this.electrodes, dt);
      if ((this.steps & 63) === 0) this._wireCheck();
    }
    // 4) 피험체
    subj.step(dt);
    this.t += dt; this.steps++;
    // 5) 기록
    if (this.chan.length) { const i = this.ri; for (const c of this.chan) c.buf[i] = c.fn(); this.ri = (i + 1) % this.ring; }
    if ((this.steps & 15) === 0) this._averages(dt * 16);
  }
  _wireCheck() {
    for (const w of this.build.wires) {
      if (w.na === undefined) continue;
      const i = Math.abs(this.ck.vd(w.na, w.nb) / w.r); w.hot = i > WIRE_A[w.awg] * 1.3;
      if (w.hot && !w.warned) { w.warned = true; this.log(`전선 ${w.a} ↔ ${w.b}: ${i.toFixed(1)} A — AWG${w.awg} 허용 전류 초과`); }
    }
  }
  wireCurrent(w) { return w.na === undefined || this.dirty ? 0 : this.ck.vd(w.na, w.nb) / w.r; }
  pinVolt(ref, refGnd) { const A = this.pinInfo(ref); if (!A || this.dirty) return 0; const g = refGnd ? this.pinInfo(refGnd) : null; return this.ck.vd(A.d.n[A.pin.id], g ? g.d.n[g.pin.id] : this.gndNode()); }
  gndNode() { const m = this.mcu; if (m) return m.n.GND; const bt = this.build.devices.find((d) => d.type === 'battery' || d.type === 'supply'); return bt ? bt.n['-'] : -1; }

  // ---------------------------------------------------------- 지표 평균/기준선
  _averages(dt) {
    const s = this.subj; if (!s.mus) return;
    const m = s.mus, n = m.n, cyc = s.cycleTime ? s.cycleTime() : 0;
    // 주기 운동이면 주기의 정수배(4초 이상) 구간 평균 → 위상에 따른 흔들림이 없다
    const win = Math.max(8, Math.round((cyc > 0.2 ? cyc * Math.ceil(4 / cyc) : 4) / dt));
    let a = this.avg;
    if (!a || a.n !== n || a.win !== win) a = this.avg = { n, win, buf: new Float32Array((n + 2) * win), sum: new Float64Array(n + 2), act: new Float64Array(n), met: s.metW, spine: s.spineN || 0, i: 0, cnt: 0, t: 0, valid: false };
    const o = a.i * (n + 2), buf = a.buf, sum = a.sum, sp = s.spineN || 0;
    for (let k = 0; k < n; k++) { sum[k] += m.act[k] - buf[o + k]; buf[o + k] = m.act[k]; }
    sum[n] += s.metW - buf[o + n]; buf[o + n] = s.metW;
    sum[n + 1] += sp - buf[o + n + 1]; buf[o + n + 1] = sp;                    // 허리 압박력
    a.i = (a.i + 1) % win; if (a.cnt < win) a.cnt++; a.t += dt; a.valid = a.cnt >= win;
    for (let k = 0; k < n; k++) a.act[k] = sum[k] / a.cnt; a.met = sum[n] / a.cnt; a.spine = sum[n + 1] / a.cnt;
  }
  saveBaseline() { if (this.avg) { this.base = { act: Float64Array.from(this.avg.act), met: this.avg.met, spine: this.avg.spine, scenario: this.subj.scenario.id, valid: this.avg.valid }; this.emit('baseline'); } }
  clearBaseline() { this.base = null; this.emit('baseline'); }

  // ---------------------------------------------------------- 스코프 채널
  addChannel(label, fn, unit = '') { const c = { label, fn, unit, buf: new Float32Array(this.ring) }; this.chan.push(c); return c; }
  removeChannel(c) { this.chan = this.chan.filter((x) => x !== c); }

  // ---------------------------------------------------------- 저장/불러오기
  serialize() {
    const out = { v: 1, active: this.active, subjects: {} };
    for (const [id, b] of this.builds) {
      const s = this.subjects.get(id);
      out.subjects[id] = { scenario: s.scenario ? s.scenario.id : null, P: s.P, code: b.code, count: b.count, mech: b.mech && (b.mech.links.length || b.mech.elems.length || b.mech.objects.length) ? b.mech : undefined,
        devices: b.devices.map((d) => ({ id: d.id, type: d.type, p: d.p, mount: d.mount, bx: d.bx, by: d.by })), wires: b.wires.map((w) => ({ a: w.a, b: w.b, color: w.color, awg: w.awg })) };
    }
    return out;
  }
  /** 한 피험체의 빌드를 통째로 교체 */
  loadBuild(id, data, upload = true) {
    const s = this.subjects.get(id); if (!s) return;
    const prev = this.active; this.active = id;
    const b = { devices: [], wires: [], code: data.code || DEFAULT_CODE, count: {}, mech: data.mech ? JSON.parse(JSON.stringify(data.mech)) : emptyMech() };
    for (const k of ['links', 'elems', 'objects']) if (!Array.isArray(b.mech[k])) b.mech[k] = [];
    this.builds.set(id, b);
    if (data.scenario && s.setScenario) s.setScenario(data.scenario, data.P);
    if (s.setMech && (s.mech || b.mech.links.length || b.mech.elems.length || b.mech.objects.length)) s.setMech(b.mech);
    for (const dd of data.devices || []) { if (!CAT[dd.type]) continue; const d = this.addDevice(dd.type, dd.mount, dd.p, dd.id); d.bx = dd.bx; d.by = dd.by; }
    for (const w of data.wires || []) this.addWire(w.a, w.b, w);
    Object.assign(b.count, data.count || {});
    this.dirty = true; this.rebuild();
    if (upload && this.mcu) this.upload(b.code);
    this.active = prev; this.dirty = true; this.avg = null; this.base = null; this.emit('build');
  }
  load(data) { if (!data || !data.subjects) return; for (const [id, sd] of Object.entries(data.subjects)) this.loadBuild(id, sd); if (data.active) this.setActive(data.active); }
}
