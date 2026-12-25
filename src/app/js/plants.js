// plants.js — 식물 모델: 파리지옥(활동전위·포획 운동), 미모사(접힘), 토마토 모종(수분·팽압·줄기 굽힘·굴광성)
//  느린 생리 과정(회복·건조·생장)은 '생리 가속' 배율로 빨리 돌릴 수 있다. 전기·센서·코드는 항상 실제 시간으로 돈다.
import { clamp, smooth, Rng, R2D } from './bio.js';

class PlantBase {
  constructor(id, label) {
    this.id = id; this.label = label; this.kind = 'plant'; this.t = 0;
    this.sites = new Map(); this.warn = new Map(); this.P = {}; this.rng = new Rng(4242);
    this.elec = { nodes: ['stem'], links: [] }; this.stimState = new Map();
    this.env = { lamp: 0, fan: 0, pump: 0, torque: 0 }; this.ambient = 350; this.tempC = 24;
    this.scenarios = []; this.scenario = null; this.actions = [];
  }
  site(id, label, kind, pos, extra = {}) { this.sites.set(id, { id, label, kind, pos, nrm: extra.nrm || [0, 1, 0], elec: extra.elec || 'stem', side: '', ...extra }); }
  setScenario(id, params) { const sc = this.scenarios.find((s) => s.id === id) || this.scenarios[0]; this.scenario = sc; this.P = {}; for (const p of sc.params || []) this.P[p.id] = params && params[p.id] !== undefined ? params[p.id] : p.def; if (sc.init) sc.init(this); }
  setParam(id, v) { this.P[id] = v; }
  flag(key, msg, level = 1) { this.warn.set(key, { msg, level, t: this.t }); }
  siteLabel(id) { const s = this.sites.get(id); return s ? s.label : id; }
  siteWorld(id, pos, nrm) { const s = this.sites.get(id); if (!s) return false; const p = this.sitePos ? this.sitePos(s) : s.pos; pos[0] = p[0]; pos[1] = p[1]; pos[2] = p[2]; if (nrm) { nrm[0] = s.nrm[0]; nrm[1] = s.nrm[1]; nrm[2] = s.nrm[2]; } return true; }
  setMounted() {} setJointDevices() {}
  act(kind, site, val) { if (kind in this.env) this.env[kind] += val; else if (kind === 'heat') this.env.heat = (this.env.heat || 0) + val; }
  light() { return this.ambient + this.env.lampNow; }
  sense(kind, siteId, dev) {
    switch (kind) {
      case 'light': return this.light() * (1 + 0.01 * this.rng.gauss());
      case 'temp': return this.tempC + 0.05 * this.rng.gauss();
      case 'moisture': return this.moist ?? 0.5;
      case 'biopot': case 'emg': return this.biopot(siteId) + 2e-4 * this.rng.gauss();
      case 'bend': case 'angle': return this.bend ? this.bend(siteId) : 0;
      case 'angvel': return this.bendVel ? this.bendVel(siteId) : 0;
      case 'imu': { const a = this.bend ? this.bend(siteId) : 0; return { acc: [Math.sin(a), Math.cos(a), 0], gyro: [0, 0, (this.bendVel ? this.bendVel(siteId) : 0) * R2D] }; }
      case 'force': return 0; case 'ppg': return 0;
      default: return 0;
    }
  }
  biopot() { return 0; }
  // ---- 전기: 조직 저항망 + 생체 전위원
  coreNode(ck, name) { return ck.node(this.id + ':core:' + name); }
  stampElectrodes(ck, els) {
    if (!els.length) return;
    for (const L of this.elec.links) ck.R(this.coreNode(ck, L[0]), this.coreNode(ck, L[1]), L[2]);
    for (const e of els) {
      const s = this.sites.get(e.site); if (!s) continue;
      let st = this.stimState.get(e.dev.id); if (!st) { st = { iAbs: 0, i: 0, R: 5e4, core: 0, vbio: 0 }; this.stimState.set(e.dev.id, st); }
      st.R = (e.dry ? 4e5 : 6e4) * Math.sqrt(25 / Math.max(e.area, 1)); st.core = this.coreNode(ck, s.elec || 'stem'); st.vbio = this.biopot(e.site);
      ck.V(e.node, st.core, st.vbio, st.R);
    }
  }
  postElectrodes(ck, els, dt) {
    for (const e of els) {
      const st = this.stimState.get(e.dev.id); if (!st) continue;
      st.i = (ck.v(e.node) - ck.v(st.core) - st.vbio) / st.R; st.iAbs = Math.abs(st.i);
      if (this.stimulus) this.stimulus(e.site, st.i, dt);
    }
  }
  beginStep(dt) { this.env.lampNow = this.env.lamp; this.env.fanNow = this.env.fan; this.env.pumpNow = this.env.pump; this.env.torqueNow = this.env.torque; this.env.lamp = 0; this.env.fan = 0; this.env.pump = 0; this.env.torque = 0; for (const [k, v] of this.warn) if (this.t - v.t > 1.5) this.warn.delete(k); }
  metrics() { return []; }
}
/** 활동전위 파형 발생기: 빠른 상승, 느린 하강 */
class AP { constructor(amp, rise, fall) { this.amp = amp; this.rise = rise; this.fall = fall; this.t = 1e9; this.refr = 0; }
  fire() { if (this.refr > 0) return false; this.t = 0; this.refr = this.rise + this.fall * 1.5; return true; }
  step(dt) { this.t += dt; if (this.refr > 0) this.refr -= dt; }
  v(delay = 0) { const t = this.t - delay; if (t < 0) return 0; return this.amp * (1 - Math.exp(-t / this.rise)) * Math.exp(-t / this.fall) * 1.6; } }

// ===================================================================== 파리지옥
export function buildFlytrap() {
  const p = new PlantBase('flytrap', '파리지옥');
  Object.assign(p, { open: 1, mem: 0, q: 0, ap: new AP(0.12, 0.15, 0.9), closedT: 0, moist: 0.6, lastI: 0, count: 0 });
  p.elec = { nodes: ['stem'], links: [['lobe', 'midrib', 4e5], ['midrib', 'stem', 6e5], ['stem', 'soil', 3e5]] };
  p.site('lobe', '포획엽(잎 조각)', 'tissue', [0.03, 0.16, 0.02], { elec: 'lobe' }); p.site('midrib', '중륵(가운데 잎맥)', 'tissue', [0, 0.14, 0.02], { elec: 'midrib' });
  p.site('petiole', '잎자루', 'tissue', [0, 0.08, 0.01], { elec: 'stem' }); p.site('soil', '화분 흙', 'soil', [0.05, 0.03, 0.03], { elec: 'soil' }); p.site('light', '식물 위', 'light', [0, 0.38, 0]);
  p.scenarios = [{ id: 'grow', label: '화분', icon: 'plant', params: [{ id: 'speed', label: '생리 가속', unit: '배', log: true, min: 1, max: 5000, def: 1800 }] }];
  p.actions = [{ id: 'touch', label: '감각모 건드리기', icon: 'touch' }, { id: 'feed', label: '먹이 넣기', icon: 'bug' }];
  p.doAction = (id) => { if (id === 'touch' || id === 'feed') { if (p.ap.fire()) { p.mem += 1; p.count++; } if (id === 'feed') p.prey = true; } };
  p.biopot = (site) => (site === 'lobe' ? p.ap.v(0) : site === 'midrib' ? 0.6 * p.ap.v(0.06) : site === 'petiole' ? 0.15 * p.ap.v(0.25) : 0);
  // 전기 자극: 중륵–포획엽 사이로 흐른 전하가 약 14 µC 를 넘으면 닫힌다 (Volkov 등, 2007)
  p.stimulus = (site, i, dt) => { if (site === 'lobe' || site === 'midrib') p.qIn = Math.max(p.qIn || 0, Math.abs(i)); };
  p.step = (dt) => {
    p.beginStep(dt); const sp = p.P.speed || 1;
    p.q += (p.qIn || 0) * dt * 1e6; p.q -= p.q * dt / 40; p.qIn = 0;
    if (p.q > 14 && p.open > 0.5) { p.ap.fire(); p.mem = 2; p.q = 0; p.count++; }
    p.ap.step(dt); p.mem -= p.mem * dt / 25;
    if (p.mem >= 1.75 && p.open > 0.5) { p.closing = true; p.mem = 0; }
    if (p.closing) { p.open -= dt / 0.3 * 0.92; if (p.open <= 0.08) { p.open = 0.08; p.closing = false; p.closedT = 0; } }
    else if (p.open < 0.99) { p.closedT += dt * sp; const hold = p.prey ? 7 * 86400 : 86400; if (p.closedT > hold) { p.open = Math.min(1, p.open + dt * sp / 20000); if (p.open >= 0.99) p.prey = false; } }
    p.moist = clamp(p.moist - dt * sp * 2e-7 + p.env.pumpNow * dt / 250, 0, 1);
    p.t += dt;
  };
  p.metrics = () => [['포획엽', p.closing ? '닫히는 중' : p.open > 0.9 ? '열림' : p.open < 0.15 ? '닫힘' : '다시 여는 중'], ['자극 기억', p.mem.toFixed(2) + ' / 2'], ['누적 전하', p.q.toFixed(1) + ' µC'], ['활동전위', (p.ap.v() * 1000).toFixed(0) + ' mV'], ['발화 횟수', String(p.count)]];
  p.setScenario('grow'); return p;
}

// ===================================================================== 미모사
export function buildMimosa() {
  const p = new PlantBase('mimosa', '미모사');
  Object.assign(p, { fold: 0, droop: 0, ap: new AP(0.07, 0.3, 2.2), moist: 0.55, q: 0, folded: false, sinceT: 0, count: 0 });
  p.elec = { nodes: ['stem'], links: [['pinna', 'pulvinus', 8e5], ['pulvinus', 'stem', 5e5], ['stem', 'soil', 3e5]] };
  p.site('pinna', '작은잎(우편)', 'tissue', [0.1, 0.3, 0], { elec: 'pinna' }); p.site('pulvinus', '엽침(잎자루 관절)', 'tissue', [0.02, 0.24, 0], { elec: 'pulvinus' });
  p.site('stem', '줄기', 'tissue', [0, 0.14, 0], { elec: 'stem' }); p.site('j_pulvinus', '엽침 굽힘', 'stem', [0.03, 0.24, 0]); p.site('soil', '화분 흙', 'soil', [0.05, 0.03, 0.03], { elec: 'soil' }); p.site('light', '식물 위', 'light', [0, 0.5, 0]);
  p.scenarios = [{ id: 'grow', label: '화분', icon: 'plant', params: [{ id: 'speed', label: '생리 가속', unit: '배', log: true, min: 1, max: 600, def: 60 }] }];
  p.actions = [{ id: 'touch', label: '잎 건드리기', icon: 'touch' }];
  p.trigger = () => { if (p.ap.fire()) { p.folded = true; p.sinceT = 0; p.count++; } };
  p.doAction = () => p.trigger();
  p.biopot = (site) => (site === 'pinna' ? p.ap.v(0) : site === 'pulvinus' ? 0.8 * p.ap.v(1.2) : site === 'stem' ? 0.3 * p.ap.v(3) : 0);
  p.stimulus = (site, i) => { if (site === 'pinna' || site === 'pulvinus') p.qIn = Math.max(p.qIn || 0, Math.abs(i)); };
  p.bend = () => p.droop; p.bendVel = () => p.droopV || 0;
  p.step = (dt) => {
    p.beginStep(dt); const sp = p.P.speed || 1;
    p.q += (p.qIn || 0) * dt * 1e6; p.q -= p.q * dt / 30; p.qIn = 0;
    if (p.q > 4 && !p.folded) { p.trigger(); p.q = 0; }   // 약 4 µC (근사)
    p.ap.step(dt);
    const d0 = p.droop;
    if (p.folded) { p.sinceT += dt; p.fold += (1 - p.fold) * dt / 0.5; if (p.sinceT > 1.2) p.droop += (0.75 - p.droop) * dt / 0.8; if (p.sinceT * sp > 720) p.folded = false; }
    else { p.fold -= p.fold * dt * sp / 300; p.droop -= p.droop * dt * sp / 420; }
    p.droop = clamp(p.droop + p.env.torqueNow * dt * 4, -0.3, 1.2); p.droopV = (p.droop - d0) / dt;
    p.moist = clamp(p.moist - dt * sp * 4e-7 + p.env.pumpNow * dt / 250, 0, 1);
    p.t += dt;
  };
  p.metrics = () => [['잎', p.fold > 0.85 ? '접힘' : p.fold < 0.1 ? '펼침' : p.folded ? '접히는 중' : '회복 중'], ['잎자루 처짐', (p.droop * R2D).toFixed(0) + ' °'], ['누적 전하', p.q.toFixed(1) + ' µC'], ['활동전위', (p.ap.v() * 1000).toFixed(0) + ' mV'], ['반응 횟수', String(p.count)]];
  p.setScenario('grow'); return p;
}

// ===================================================================== 토마토 모종
export function buildTomato() {
  const p = new PlantBase('tomato', '토마토 모종');
  Object.assign(p, { moist: 0.55, turgor: 1, phi: 0, phiV: 0, lean: 0, h: 0.32, vp: 0, vpT: 1e9, lightPrev: 350, lightTr: 0, waterTr: 0, gust: 0 });
  p.elec = { nodes: ['stem'], links: [['leaf', 'stem', 6e5], ['stem', 'soil', 2e5]] };
  p.site('leaf', '잎', 'tissue', [0.08, 0.26, 0.02], { elec: 'leaf' }); p.site('stem_e', '줄기 표면', 'tissue', [0.008, 0.12, 0], { elec: 'stem' });
  p.site('stem', '줄기 지지대', 'stem', [0.012, 0.16, 0], { nrm: [1, 0, 0] }); p.site('soil', '화분 흙', 'soil', [0.05, 0.03, 0.04], { elec: 'soil' });
  p.site('light', '식물 위', 'light', [0.12, 0.55, 0]); p.site('wind', '옆(바람)', 'wind', [-0.3, 0.2, 0], { nrm: [1, 0, 0] });
  p.scenarios = [{ id: 'grow', label: '화분', icon: 'plant', params: [{ id: 'speed', label: '생리 가속', unit: '배', log: true, min: 1, max: 3600, def: 600 }, { id: 'wind', label: '바깥 바람', unit: 'm/s', min: 0, max: 8, step: 0.5, def: 0 }, { id: 'room', label: '실내 조도', unit: 'lx', min: 0, max: 2000, step: 50, def: 350 }] }];
  p.actions = [{ id: 'water', label: '물 50 mL', icon: 'water' }, { id: 'burn', label: '잎 끝 열 자극', icon: 'flame' }];
  p.doAction = (id) => { if (id === 'water') { p.moist = clamp(p.moist + 50 / 300, 0, 1); p.waterTr = 0.04; } else if (id === 'burn') p.vpT = 0; };
  // 전위: 팽압 저하에 따른 느린 이동 + 빛/급수 과도 + 상처 유발 변이전위
  const vpWave = (delay) => { const t = p.vpT - delay; return t < 0 ? 0 : -0.05 * (1 - Math.exp(-t / 2)) * Math.exp(-t / 45); };
  p.biopot = (site) => (site === 'leaf' ? vpWave(0) + p.lightTr + 0.5 * p.waterTr - 0.03 * (1 - p.turgor) : site === 'stem_e' ? vpWave(8) * 0.7 + 0.4 * p.lightTr + p.waterTr - 0.015 * (1 - p.turgor) : 0);
  p.bend = () => p.phi + p.lean; p.bendVel = () => p.phiV;
  p.step = (dt) => {
    p.beginStep(dt); const sp = p.P.speed || 1; p.ambient = p.P.room ?? 350;
    const lux = p.light();
    // 수분: 증발산(빛·팽압 의존) ↔ 급수
    const et = (0.6 + 2.6 * clamp(lux / 6000, 0, 1.5)) * (0.3 + 0.7 * p.turgor) / 3600; // mL/s
    p.moist = clamp(p.moist + (p.env.pumpNow - et * sp) * dt / 300, 0, 1);
    if (p.env.pumpNow > 0.1) p.waterTr += (0.04 - p.waterTr) * dt / 2;
    p.waterTr -= p.waterTr * dt / 60;
    const tT = smooth((p.moist - 0.1) / 0.22); p.turgor += (tT - p.turgor) * dt * Math.min(1, sp / 300 + 0.002);
    if (p.moist > 0.96) p.flag('wet', '과습: 뿌리에 산소가 부족해집니다', 1); if (p.turgor < 0.35) p.flag('dry', '시듦: 물이 부족합니다', 2);
    // 빛 변화 과도 전위
    if (Math.abs(lux - p.lightPrev) > 150) { p.lightTr += (lux > p.lightPrev ? 0.02 : -0.015); p.lightPrev = lux; } p.lightTr -= p.lightTr * dt / 30; p.vpT += dt;
    // 줄기 굽힘: 외팔보 1차 모드. 굽힘 강성은 팽압에 비례
    const v = (p.P.wind || 0) + p.env.fanNow; p.gust += (p.rng.gauss() - p.gust) * dt / 0.4;
    const Fw = 0.5 * 1.2 * 1.1 * 0.02 * v * v * (1 + 0.35 * p.gust), k = 0.25 * (0.25 + 0.75 * p.turgor), I = 0.004 * p.h * p.h * 3, c = 2 * 0.12 * Math.sqrt(k * I);
    const Mg = 0.03 * 9.81 * 0.6 * p.h * Math.sin(p.phi + p.lean);
    p.phiV += (Fw * 0.6 * p.h + Mg + p.env.torqueNow - k * p.phi - c * p.phiV) / I * dt; p.phi = clamp(p.phi + p.phiV * dt, -1.3, 1.3);
    if (Math.abs(p.phi) > 0.9) p.flag('snap', '줄기가 꺾일 위험', 2);
    // 굴광성(생장등 쪽으로 서서히) + 생장
    const lamp = p.env.lampNow; p.lean += ((lamp > 500 ? 0.18 : 0) - p.lean) * dt * sp / 40000;
    p.h = Math.min(0.6, p.h + dt * sp * 2e-9 * clamp(lux / 3000, 0, 1.5) * p.turgor);
    p.t += dt;
  };
  p.metrics = () => [['토양 수분', (p.moist * 100).toFixed(0) + ' %'], ['팽압', (p.turgor * 100).toFixed(0) + ' %'], ['조도', p.light().toFixed(0) + ' lx'], ['줄기 기울기', ((p.phi + p.lean) * R2D).toFixed(1) + ' °'], ['키', (p.h * 100).toFixed(1) + ' cm']];
  p.setScenario('grow'); return p;
}
