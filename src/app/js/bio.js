// bio.js — 근골격 생체역학 공통 엔진 (사람·동물 공용)
//  · Hill형 근육 (활성화 동역학, 힘-길이, 힘-속도, 수동 탄성, 강체 건 근사 + 건 순응 계수)
//  · 근피로(3구획 모델 단순형), 대사 에너지(Umberger 2003 단순형)
//  · 신경 제어기: 계산토크 추종 + 정적 최적화(상자 제약 최소제곱, 좌표 하강)
//  · 표면 근전도(EMG) 합성, 전기자극(FES/EMS) 동원, 신체 전기 임피던스 망
import { Multibody, cholSolve } from './mb.js';
import { applyMech, mechForces } from './mech.js';

// ------------------------------------------------------------------ 난수
export class Rng {
  constructor(seed = 12345) { this.s = seed >>> 0 || 1; this.spare = null; }
  next() { let x = this.s; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; this.s = x; return x / 4294967296; }
  gauss() {
    if (this.spare !== null) { const v = this.spare; this.spare = null; return v; }
    let u, v, s;
    do { u = 2 * this.next() - 1; v = 2 * this.next() - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2 * Math.log(s) / s); this.spare = v * m; return u * m;
  }
}

// ------------------------------------------------------------- Hill 곡선
export const fl = (l) => { const x = (l - 1) / 0.45; return Math.exp(-x * x); };
export const fv = (v) => (v <= -1 ? 0 : v <= 0 ? (1 + v) / (1 - 4 * v) : 1 + 0.5 * v / (v + 0.1));
const EP = Math.exp(4) - 1;
export const fp = (l) => (l <= 1.2 ? 0 : (Math.exp(4 * (l - 1.2) / 0.5) - 1) / EP);
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth = (x) => { x = clamp(x, 0, 1); return x * x * x * (x * (6 * x - 15) + 10); };
export const D2R = Math.PI / 180, R2D = 180 / Math.PI;

const T_ACT = 0.015, T_DEACT = 0.05, VMAX = 10; // 활성화 시정수[s], 최대 단축 속도[l0/s]
const RHO_SIGMA = 1059.7 / 300000;              // 근육 질량 = 이 값 × Fmax × l0

// ---------------------------------------------------------------- 근육 집합
export class MuscleSet {
  constructor(specs, mb) {
    const n = (this.n = specs.length);
    this.specs = specs;
    this.names = specs.map((s) => s.name);
    this.index = {}; specs.forEach((s, i) => (this.index[s.name] = i));
    this.fmax = new Float64Array(n); this.l0 = new Float64Array(n); this.kappa = new Float64Array(n);
    this.ft = new Float64Array(n); this.mmass = new Float64Array(n);
    this.fatF = new Float64Array(n); this.fatR = new Float64Array(n);
    this.armStart = new Int32Array(n + 1);
    const dofs = [], c0 = [], c1 = [], c2 = [], qr = [];
    specs.forEach((s, i) => {
      this.fmax[i] = s.fmax; this.l0[i] = s.l0; this.kappa[i] = s.kappa ?? 0.7; this.ft[i] = s.ft ?? 0.5;
      this.mmass[i] = RHO_SIGMA * s.fmax * s.l0;
      this.fatF[i] = (s.fat && s.fat[0]) || 0.0095; this.fatR[i] = (s.fat && s.fat[1]) || 0.001;
      this.armStart[i] = dofs.length;
      for (const a of s.arms) { dofs.push(mb.dof(a[0])); c0.push(a[1]); c1.push(a[2] || 0); c2.push(a[3] || 0); qr.push((a[4] || 0) * D2R); }
    });
    this.armStart[n] = dofs.length;
    this.armDof = Int32Array.from(dofs); this.armC0 = Float64Array.from(c0); this.armC1 = Float64Array.from(c1); this.armC2 = Float64Array.from(c2); this.armQr = Float64Array.from(qr);
    this.armR = new Float64Array(dofs.length);
    this.eDes = new Float64Array(n); this.uVol = new Float64Array(n); this.uFes = new Float64Array(n); this.fesHold = new Float64Array(n); this.fesLevel = new Float64Array(n);
    this.act = new Float64Array(n); this.mf = new Float64Array(n);
    this.force = new Float64Array(n); this.ln = new Float64Array(n).fill(1); this.vn = new Float64Array(n);
    this.flv = new Float64Array(n).fill(1); this.fpas = new Float64Array(n);
    this.pmet = new Float64Array(n); this.pmech = new Float64Array(n);
    this.tAct = T_ACT; this.tDeact = T_DEACT; // 종·온도에 따라 바꿀 수 있다
    this.strength = 1;   // 전체 근력 배율
    this.fatigueRate = 1; // 피로 가속 배율
    this.metTotal = 0;
  }

  /** 길이·속도·활성화·힘 갱신. tauM(자유도별 근육 토크)에 누적한다. */
  update(q, qd, dt, tauM) {
    const { n, armStart, armDof, armC0, armC1, armC2, armQr, armR } = this;
    let met = 0;
    for (let i = 0; i < n; i++) {
      let dl = 0, dv = 0;
      for (let k = armStart[i]; k < armStart[i + 1]; k++) {
        const d = armDof[k], x = q[d], xr = armQr[k];
        const r = armC0[k] + armC1[k] * x + armC2[k] * x * x;
        armR[k] = r;
        dl -= armC0[k] * (x - xr) + armC1[k] * (x * x - xr * xr) * 0.5 + armC2[k] * (x * x * x - xr * xr * xr) / 3;
        dv -= r * qd[d];
      }
      const l0 = this.l0[i], kap = this.kappa[i];
      const ln = 1 + kap * dl / l0, vn = clamp(kap * dv / (VMAX * l0), -1.5, 1.5);
      // 전기자극 유발 흥분 (펄스마다 hold 시간 동안 유지)
      let uf = 0;
      if (this.fesHold[i] > 0) { uf = this.fesLevel[i]; this.fesHold[i] -= dt; }
      this.uFes[i] = uf;
      const uv = this.uVol[i];
      const uT = 1 - (1 - uv) * (1 - uf);
      let a = this.act[i];
      const tc = uT > a ? this.tAct * (0.5 + 1.5 * a) : this.tDeact / (0.5 + 1.5 * a);
      a += (uT - a) * Math.min(1, dt / tc);
      this.act[i] = a;
      const FL = fl(ln), FV = fv(vn), FP = fp(ln);
      const fm = this.fmax[i] * this.strength;
      const cap = fm * (1 - this.mf[i]);
      const Fa = cap * a * FL * FV;
      let F = Fa + fm * (FP + 0.08 * vn);
      if (F < 0) F = 0;
      this.force[i] = F; this.ln[i] = ln; this.vn[i] = vn;
      this.flv[i] = FL * Math.max(FV, 0.08); this.fpas[i] = Math.max(0, fm * (FP + 0.08 * vn));
      for (let k = armStart[i]; k < armStart[i + 1]; k++) tauM[armDof[k]] += armR[k] * F;
      // 피로: 활성 구획 → 피로 구획, 회복
      const fesShare = uT > 1e-6 ? uf / (uv + uf + 1e-9) : 0;
      this.mf[i] = clamp(this.mf[i] + dt * this.fatigueRate * (this.fatF[i] * (1 + 2 * fesShare) * a * (1 - this.mf[i]) - this.fatR[i] * (a < 0.05 ? 4 : 1) * this.mf[i]), 0, 0.95);
      // 대사 (W)
      const A = uT > a ? uT : 0.5 * (uT + a);
      const FT = this.ft[i], hAM = 128 * FT + 25, vce = vn * VMAX;
      const gA = A >= 0.25 ? Math.pow(A, 0.6) : 1.741 * A; // 저활성 구간은 선형(과대평가 방지)
      let hSL, heat;
      const lenFac = ln > 1 ? FL : 1;
      if (vce <= 0) { hSL = Math.min(100, -20.8 * vce) * (1 - FT) - 12.75 * vce * FT; heat = hAM * gA * (0.4 + 0.6 * lenFac) + hSL * A * A * lenFac; }
      else { hSL = 83.2 * vce; heat = hAM * gA * (0.4 + 0.6 * lenFac) + hSL * A * lenFac; }
      const mm = this.mmass[i] * this.strength;
      const pm = -Fa * vce * l0; // 수축요소 기계적 일률 (단축 시 +)
      this.pmech[i] = pm;
      // 스케일 계수 S=1.0: 강체 건·묶음 근육 모델의 과대평가를 보정(1.25 m/s 보행 총 대사율이 문헌 범위에 오도록)
      const E = Math.max(1.0 * mm, heat * mm + pm);
      this.pmet[i] = E; met += E;
    }
    this.metTotal = met;
  }

  /** 근육 i 에 전기자극 펄스 하나를 가한다 (동원률 r) */
  pulse(i, r) { if (r > this.fesLevel[i] || this.fesHold[i] <= 0) this.fesLevel[i] = r; this.fesHold[i] = 0.008; }
}

// ------------------------------------------------------------- EMG 합성기
class EmgStream {
  constructor(seed) { this.rng = new Rng(seed); this.lp = 0; this.hp = 0; this.prev = 0; this.art = 0; }
  /** amp[V rms], fatigue 0..1 → 순간 전위[V] */
  sample(amp, fatigue, dt) {
    const fc = 380 - 240 * fatigue; // 피로 시 스펙트럼 저주파 이동
    const al = 1 - Math.exp(-2 * Math.PI * fc * dt);
    const x = this.rng.gauss();
    this.lp += al * (x - this.lp);
    const ah = Math.exp(-2 * Math.PI * 20 * dt);
    this.hp = ah * (this.hp + this.lp - this.prev); this.prev = this.lp;
    const norm = Math.sqrt(al / (2 - al)) * 0.92;
    return amp * this.hp / norm + 6e-6 * this.rng.gauss();
  }
}

// ---------------------------------------------------------- 근골격 피험체
export class MskSubject {
  /**
   * spec: { id, label, bodies, dofs:{name:{lo,hi,k,d,scale,label}}, muscles, sites, feet, root, elec, basePose, scenarios, mass, basal }
   */
  constructor(spec) {
    this.spec = spec; this.id = spec.id; this.label = spec.label; this.kind = 'msk';
    const mb = (this.mb = new Multibody(spec.bodies));
    this.scratch = new Multibody(spec.bodies);
    const n = mb.n;
    this.n = n; this.bi = mb.index; this.geom = spec.geom || {}; this.vis = spec.vis || null;
    this.lo = new Float64Array(n).fill(-1e9); this.hi = new Float64Array(n).fill(1e9);
    this.kPas = new Float64Array(n); this.dBio = new Float64Array(n); this.tScale = new Float64Array(n).fill(0);
    this.kLim = new Float64Array(n); this.romSlack = new Float64Array(n).fill(0.05);
    for (const [name, d] of Object.entries(spec.dofs)) {
      const i = mb.dof(name);
      this.lo[i] = d.lo * D2R; this.hi[i] = d.hi * D2R; this.romSlack[i] = (d.slack ?? 3) * D2R; this.kPas[i] = d.k || 0; this.dBio[i] = d.d || 0; this.tScale[i] = d.scale || 0; this.kLim[i] = d.klim || (d.scale ? d.scale * 0.08 : 5);
    }
    this.mus = new MuscleSet(spec.muscles, mb);
    this.sites = new Map(); for (const s of spec.sites) this.sites.set(s.id, s);
    this.basePose = new Float64Array(n);
    for (const [k, v] of Object.entries(spec.basePose || {})) this.basePose[mb.dof(k)] = v * D2R;
    // 자유도 모드: 0 지정, 1 자유+수의 추종, 2 자유+이완
    this.mode = new Uint8Array(n);
    this.tauMus = new Float64Array(n); this.tauPas = new Float64Array(n); this.tauDev = new Float64Array(n);
    this.tauDevLast = new Float64Array(n); this.tauDevEst = new Float64Array(n);
    this.tauReq = new Float64Array(n); this.tauCmd = new Float64Array(n); this.demand = new Float64Array(n);
    this.armDev = new Float64Array(n); this.dampDev = new Float64Array(n);
    this.armX = new Float64Array(n); this.mech = null; this.n0 = n; this.gDof = -1; this.massCarried = 0; // 사용자 기구(링크·이음)가 덧붙는 자유도. gDof = 평지 고정점(없으면 −1)
    this.spineN = 0; this.spineAvg = 0; this.spineJ = 0;
    this.toeF = { r: 0, l: 0 };                                      // 엄지발가락으로 누르는 힘[N] (시나리오가 정한다)
    this.qT = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    this.qTd = new Float64Array(n); this.qTdd = new Float64Array(n);
    this.qRef = new Float64Array(n);
    this.startPose = Float64Array.from(this.basePose);
    this.tSwitch = -10; this.blendT = 1.2;
    this.t = 0; this.stepCount = 0;
    this.arm0 = spec.armature ?? 1e-4;     // 수치 안정용 최소 관성
    this.kp = 260; this.kd = 30;          // 계산토크 추종 이득 (≈2.6 Hz, 임계감쇠 부근)
    this.adapt = 1.0;                      // 보조 토크에 대한 적응 정도 0..1
    this.lead = 0;                         // 활성화 지연 보상 시간[s] (0 = 끔)
    this.deadband = 0.015;                 // 수동 조직이 감당하는 작은 토크(관절 최대 토크 대비)
    this.cocontract = 0;                   // 최소 근긴장(동시수축) 바닥값
    this._res = new Float64Array(n); this._w = new Float64Array(n);
    this.rng = new Rng(777);
    this.emgStreams = new Map();
    this.stimState = new Map();
    this.grf = [];                         // [{foot, body, p:[3], f:[3]}]
    this.balanceLost = false;
    this.fall = null; this.unbalT = 0; this.unbalDir = 1; this.fallCool = 0; this.fallEnd = -100; this.fallCount = 0; this.aborted = false; // 넘어짐 상태
    this.warn = new Map();
    this.mounted = [];                     // [{site, mass}]
    this.loads = [];                       // [{body, m, p}] 시나리오 하중
    this.hr = 62; this.ppgPhase = 0; this.metW = 0; this.metAvg = 0;
    this.heatSite = new Map(); this.tempSite = new Map();
    this.vibe = new Map();
    this.P = {};
    this.scenarios = spec.scenarios; this.scenario = null;
    this.elec = spec.elec || { nodes: ['core'], links: [] };
    this.tmp = [0, 0, 0]; this.tmp2 = [0, 0, 0];
    this.mb.q.set(this.basePose);
    this.setScenario(spec.scenarios[0].id);
    this.mb.q.set(this.qT[1]); this.startPose.set(this.qT[1]); this.tSwitch = -10;
    this.mb.fk();
  }

  // ------------------------------------------------------------ 시나리오
  setScenario(id, params) {
    const sc = this.scenarios.find((s) => s.id === id) || this.scenarios[0];
    this.scenario = sc;
    this.P = {};
    for (const p of sc.params || []) this.P[p.id] = params && params[p.id] !== undefined ? params[p.id] : p.def;
    this.aborted = false; this.fallCount = 0;
    if (this.fall) return;               // 넘어져 있으면 일어난 뒤에 새 동작을 시작한다
    this._applyScenario();
  }
  setParam(id, v) { this.P[id] = v; this.aborted = false; this.fallCount = 0; if (!this.fall) this._applyScenario(true); }
  _applyScenario(soft) {
    const mb = this.mb, sc = this.scenario;
    this.startPose.set(mb.q); this.tSwitch = this.t; this.blendT = soft ? 0.6 : 1.2;
    this.mode.fill(0); this.loads.length = 0; this.grfMode = 'none'; this.voluntary = true;
    this.toeF.r = this.toeF.l = 0;
    sc.init(this);
    for (let i = this.n0; i < this.n; i++) this.mode[i] = i === this.gDof ? 0 : 2; // 기구의 이음은 언제나 자유(힘에 따라 움직인다). 평지 고정점만 0 에 묶어 둔다
    for (let i = 0; i < this.n; i++) { mb.setFree(i, this.mode[i] !== 0); if (this.mode[i] === 0) mb.qd[i] = 0; }
    this._refreshMass();
    this._evalTargets();
  }
  free(names, mode = 1) { for (const nm of names) this.mode[this.mb.dof(nm)] = mode; }
  addLoad(bodyName, m, p, I = 0) { if (m > 0) this.loads.push({ body: this.mb.dof(bodyName), m, p, I }); }

  _refreshMass() {
    const mb = this.mb, per = new Map();
    const push = (b, a) => { if (!per.has(b)) per.set(b, []); per.get(b).push(a); };
    for (const L of this.loads) push(L.body, { m: L.m, p: L.p, I: L.I || 0 });
    for (const M of this.mounted) { const s = this.sites.get(M.site); if (s && s.body != null) push(s.body, { m: M.mass, p: s.pos }); }
    if (this.mech) for (const f of this.mech.fixed) push(f.body, { m: f.m, p: f.p, I: f.I });   // 고정 링크는 붙은 몸체의 질량이 된다
    for (let i = 0; i < mb.n; i++) mb.setAttached(i, per.get(i) || []);
    for (let i = 0; i < mb.n; i++) this.scratch.setAttached(i, per.get(i) || []);
    // 몸이 실제로 지고 있는 질량: 평지(조립대)에 세워 둔 기구와 거기 단 부품은 뺀다
    let m = 0; for (let i = 0; i < mb.n; i++) { let r = i; while (mb.parent[r] >= 0) r = mb.parent[r]; if (r !== this.gDof) m += mb.mass[i]; } this.massCarried = m;
  }
  /** 몸에 부착된 장치 질량 목록을 갱신한다. list: [{site, mass}] */
  setMounted(list) { this.mounted = list; this._refreshMass(); }
  /** 사용자 기구(링크·이음·요소·물체)를 적용한다. 다물체가 다시 만들어진다. */
  setMech(def) { return applyMech(this, def); }
  /** 관절 장치의 반사 관성/점성 마찰 등록. list: [{site, inertia, damp}] */
  setJointDevices(list) {
    this.armDev.fill(0); this.dampDev.fill(0);
    for (const d of list) { const s = this.sites.get(d.site); if (!s || !s.dofs) continue; for (const j of s.dofs) { this.armDev[j.i] += j.g * j.g * (d.inertia || 0); this.dampDev[j.i] += j.g * j.g * (d.damp || 0); } }
  }

  _evalTarget(t, out) {
    if (this.fall) { this._fallTarget(t, out); if (this.gDof >= 0) out[this.gDof] = 0; return; }
    if (this.aborted) { out.set(this.basePose); } else this.scenario.target(this, t, out);
    const s = smooth((t - this.tSwitch) / this.blendT);
    if (s < 1) { const sp = this.startPose; for (let i = 0; i < this.n; i++) out[i] = sp[i] + (out[i] - sp[i]) * s; }
    if (this.gDof >= 0) out[this.gDof] = 0;
  }
  _evalTargets() {
    const h = 0.002, t = this.t, [a, b, c] = this.qT;
    this._evalTarget(t - h, a); this._evalTarget(t, b); this._evalTarget(t + h, c);
    for (let i = 0; i < this.n; i++) { this.qTd[i] = (c[i] - a[i]) / (2 * h); this.qTdd[i] = (c[i] - 2 * b[i] + a[i]) / (h * h); }
  }

  // ------------------------------------------------------------- 한 스텝
  step(dt) {
    const mb = this.mb, n = this.n, { q, qd, qdd } = mb, mode = this.mode;
    this._dt = dt; if (this.fall && this.t - this.fall.t0 >= this.fall.T) this._endFall();
    this._evalTargets();
    const qT = this.qT[1];
    for (let i = 0; i < n; i++) if (mode[i] === 0) { q[i] = qT[i]; qd[i] = this.qTd[i]; qdd[i] = this.qTdd[i]; }
    mb.fk();
    // 근육
    this.tauMus.fill(0);
    this.mus.update(q, qd, dt, this.tauMus);
    // 수동 관절 토크 (탄성 + 가동범위 한계)
    for (let i = 0; i < n; i++) {
      let tp = -this.kPas[i] * (q[i] - this.basePose[i]);
      const over = q[i] - this.hi[i], under = this.lo[i] - q[i];
      if (over > 0) tp -= this.kLim[i] * (Math.exp(Math.min(over, 0.5) / 0.07) - 1);
      if (under > 0) tp += this.kLim[i] * (Math.exp(Math.min(under, 0.5) / 0.07) - 1);
      this.tauPas[i] = tp;
    }
    // 장치 토크 추정치(고유감각) 갱신
    const ae = 1 - Math.exp(-dt / 0.12);
    for (let i = 0; i < n; i++) this.tauDevEst[i] += ae * (this.tauDev[i] - this.tauDevEst[i]);
    if (this.stepCount % 5 === 0) this._control(dt * 5);
    for (let i = 0; i < n; i++) {
      mb.tauApp[i] = this.tauMus[i] + this.tauPas[i] + this.tauDev[i];
      mb.damping[i] = this.dBio[i] + this.dampDev[i];
      mb.armature[i] = (i < this.n0 ? this.arm0 : this.armX[i]) + this.armDev[i];
    }
    if (this.scenario.forces && !this.fall && !this.aborted) this.scenario.forces(this, this.t);
    if (this.mech) mechForces(this, dt);
    mb.dynamics(dt);
    this.tauReq.set(mb.tau);
    const sp = this.spec.spine;
    if (sp) { // 허리(요추) 압박력: 관절이 받치는 축 방향 힘 + 관절을 가로지르는 몸통 근육의 힘
      const j3 = 3 * sp.joint, k = 9 * sp.body, R = mb.R; let c = mb.f[j3] * R[k + 1] + mb.f[j3 + 1] * R[k + 4] + mb.f[j3 + 2] * R[k + 7];
      this.spineJ = c;                                  // 근육을 뺀 받침힘(상체 무게 + 짐 − 장치가 덜어 준 힘)
      for (const m of sp.muscles) c += this.mus.force[m];
      this.spineN = c; this.spineAvg += (c - this.spineAvg) * (1 - Math.exp(-dt / 0.08));
    }
    this._ground();
    this._physio(dt);
    this.tauDevLast.set(this.tauDev); this.tauDev.fill(0);
    this.t += dt; this.stepCount++;
  }

  // ------------------------------------------------ 지면 반력 (정적 지지 / 보행)
  _ground() {
    this.grf.length = 0; this.balanceLost = false;
    const mb = this.mb, sp = this.spec;
    if (this.grfMode === 'stance' && sp.feet && sp.root) {
      const r0 = sp.root.rotBody, o = mb.o;
      const Fx = mb.f[0], Fy = mb.f[1], Fz = mb.f[2];
      const Mx = mb.nn[3 * r0], Mz = mb.nn[3 * r0 + 2];
      if (Fy > 1) {
        const ox = o[3 * r0], oy = o[3 * r0 + 1], oz = o[3 * r0 + 2];
        const ry = -oy;
        let pz = oz + (ry * Fz - Mx) / Fy, px = ox + (Mz + ry * Fx) / Fy;
        // 발 그룹(앞/뒤) 지렛대 분배
        const feet = sp.feet.map((f) => { const c = mb.toWorld(f.body, f.center, [0, 0, 0]); return { f, c, heel: mb.toWorld(f.body, f.heel, [0, 0, 0]), toe: mb.toWorld(f.body, f.toe, [0, 0, 0]) }; });
        let zmin = 1e9, zmax = -1e9; for (const k of feet) { zmin = Math.min(zmin, k.c[2]); zmax = Math.max(zmax, k.c[2]); }
        const split = zmax - zmin > 0.15, zmid = 0.5 * (zmin + zmax);
        const groups = split ? [feet.filter((k) => k.c[2] < zmid), feet.filter((k) => k.c[2] >= zmid)] : [feet];
        let wFront = 1;
        if (split) { const zb = avg(groups[0], 2), zf = avg(groups[1], 2); wFront = clamp((pz - zb) / (zf - zb), 0, 1); if (pz < zb - 0.05 || pz > zf + 0.05) { this.balanceLost = true; this.unbalDir = pz > zf ? 1 : -1; } }
        groups.forEach((g, gi) => {
          const wg = split ? (gi === 1 ? wFront : 1 - wFront) : 1;
          let xmin = 1e9, xmax = -1e9; for (const k of g) { xmin = Math.min(xmin, k.c[0]); xmax = Math.max(xmax, k.c[0]); }
          for (const k of g) {
            let w = g.length === 1 ? 1 : clamp(1 - Math.abs(px - k.c[0]) / Math.max(1e-6, xmax - xmin), 0, 1);
            const share = wg * w;
            let cz = k.c[2];
            if (!split) { const zh = Math.min(k.heel[2], k.toe[2]), zt = Math.max(k.heel[2], k.toe[2]); if (pz < zh - 0.01 || pz > zt + 0.01) { this.balanceLost = true; this.unbalDir = pz > zt ? 1 : -1; } cz = clamp(pz, zh, zt); }
            const p = [k.c[0], 0, cz], f = [Fx * share, Fy * share, Fz * share];
            mb.addJtF(k.f.body, p[0], p[1], p[2], f[0], f[1], f[2], this.tauReq, -1);
            this.grf.push({ foot: k.f.name, body: k.f.body, p, f, heel: k.heel, toe: k.toe });
          }
        });
      }
    } else if (this.grfMode === 'gait' && this.scenario.grf) {
      const list = this.scenario.grf(this, this.t);
      for (const g of list) { mb.addJtF(g.body, g.p[0], g.p[1], g.p[2], g.f[0], g.f[1], g.f[2], this.tauReq, -1); this.grf.push(g); }
    }
    // 지지면 밖으로 나간 상태가 이어지면 버티지 못하고 넘어진다
    const dt = this._dt || 0.001;
    if (this.balanceLost && !this.fall) this.unbalT += dt; else this.unbalT = Math.max(0, this.unbalT - 2 * dt);
    if (this.unbalT > 0.28 && this.spec.fall && !this.fall && this.t > this.fallCool) this.startFall(this.unbalDir);
  }

  // ------------------------------------------------ 넘어짐 → 누움 → 다시 일어서기
  /** dir: +1 앞으로, -1 뒤로. 키프레임 자세를 시간에 따라 잇고, 몸이 바닥을 뚫지 않게 골반 위치를 매 순간 푼다. */
  startFall(dir = 1) {
    const F = this.spec.fall, seq = dir >= 0 ? F.fwd : F.back; if (!seq || this.fall) return false;
    const mb = this.mb, n = this.n, bi = this.bi, D = Math.PI / 180;
    const poses = [Float64Array.from(mb.q)], ts = [0], eff = [0.25], anc = [null];
    for (const k of seq.keys) {
      const q = Float64Array.from(poses[poses.length - 1]);
      if (k.q === 'base') q.set(this.basePose);
      else for (const [nm, v] of Object.entries(k.q || {})) { if (bi[nm] !== undefined) q[bi[nm]] = v * D; else for (const sd of F.sides || ['r_', 'l_']) if (bi[sd + nm] !== undefined) q[bi[sd + nm]] = v * D; }
      poses.push(q); ts.push(ts[ts.length - 1] + k.dt); eff.push(k.e ?? eff[eff.length - 1]); anc.push(k.anchor || anc[anc.length - 1] || seq.anchor);
    }
    const K = poses.length, m = new Float64Array(K * n);   // 단조 3차 보간의 기울기
    for (let i = 0; i < n; i++) for (let k = 0; k < K; k++) {
      const d0 = k > 0 ? (poses[k][i] - poses[k - 1][i]) / (ts[k] - ts[k - 1]) : 0, d1 = k < K - 1 ? (poses[k + 1][i] - poses[k][i]) / (ts[k + 1] - ts[k]) : 0;
      m[k * n + i] = k === 0 || k === K - 1 || d0 * d1 <= 0 ? 0 : 2 * d0 * d1 / (d0 + d1);
    }
    const A = (name) => { const a = F.anchors[name]; return { b: bi[a[0]], p: a[1] }; };
    const f = (this.fall = { dir, t0: this.t, T: ts[K - 1], ts, poses, m, eff, K, down: ts[seq.down ?? 1], rise: ts[seq.rise ?? K - 2], segs: [], start: [mb.q[bi.root_tx], mb.q[bi.root_ty], mb.q[bi.root_tz]] });
    // 고정점(발끝·엉덩이 등)의 바닥 위 위치를 구간 순서대로 정한다. 구간이 바뀌어도 몸이 튀지 않게 직전 자세에서 이어 받는다.
    mb.fk(); const w = [0, 0, 0], tmp = new Float64Array(n);
    for (let k = 1; k < K; k++) {
      const a = A(anc[k]);
      if (k === 1) mb.toWorld(a.b, a.p, w);
      else { this._fallPose(ts[k - 1], tmp, k - 2); const sc = this.scratch; sc.q.set(tmp); sc.fk(); sc.toWorld(a.b, a.p, w); }
      f.segs.push({ a, ax: w[0], az: w[2] });
    }
    this.mode.fill(0); for (let i = this.n0; i < n; i++) this.mode[i] = i === this.gDof ? 0 : 2; for (let i = 0; i < n; i++) mb.setFree(i, this.mode[i] !== 0);
    this.grfMode = 'none'; this.voluntary = false; this.unbalT = 0; this.grf.length = 0;
    return true;
  }
  /** 넘어짐 시작 후 tau 초의 자세. seg 를 주면 그 구간의 고정점을 쓴다(준비 계산용). */
  _fallPose(tau, out, seg = -1) {
    const f = this.fall, n = this.n, ts = f.ts, bi = this.bi; let k = 0;
    tau = clamp(tau, 0, f.T); while (k < f.K - 2 && tau > ts[k + 1]) k++;
    const h = ts[k + 1] - ts[k], u = (tau - ts[k]) / h, u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2, p0 = f.poses[k], p1 = f.poses[k + 1], m = f.m;
    for (let i = 0; i < n; i++) out[i] = h00 * p0[i] + h10 * h * m[k * n + i] + h01 * p1[i] + h11 * h * m[(k + 1) * n + i];
    // 바닥 풀이: 접지점 가운데 가장 낮은 곳이 바닥에 닿도록 높이를, 고정점이 제자리에 있도록 수평 위치를 정한다
    const sc = this.scratch, S = f.segs[seg >= 0 ? seg : k], pts = this.spec.fall.points, ys = this._ys || (this._ys = new Float64Array(pts.length));
    sc.q.set(out); sc.q[bi.root_tx] = 0; sc.q[bi.root_ty] = 0; sc.q[bi.root_tz] = 0; sc.fk();
    const R = sc.R, o = sc.o; let lo = 1e9;
    for (let c = 0; c < pts.length; c++) { const p = pts[c], j = 9 * p[0], y = o[3 * p[0] + 1] + R[j + 3] * p[1] + R[j + 4] * p[2] + R[j + 5] * p[3]; ys[c] = y; if (y < lo) lo = y; }
    let sum = 0; for (let c = 0; c < pts.length; c++) sum += Math.exp(-(ys[c] - lo) / 0.006);
    const a = S.a, j = 9 * a.b, ax = o[3 * a.b] + R[j] * a.p[0] + R[j + 1] * a.p[1] + R[j + 2] * a.p[2], az = o[3 * a.b + 2] + R[j + 6] * a.p[0] + R[j + 7] * a.p[1] + R[j + 8] * a.p[2];
    let tx = S.ax - ax, ty = -(lo - 0.006 * Math.log(sum)) + 0.004, tz = S.az - az;
    const b = smooth(tau / 0.18); if (b < 1) { tx = f.start[0] + (tx - f.start[0]) * b; ty = f.start[1] + (ty - f.start[1]) * b; tz = f.start[2] + (tz - f.start[2]) * b; }
    out[bi.root_tx] = tx; out[bi.root_ty] = ty; out[bi.root_tz] = tz;
  }
  _fallTarget(t, out) { this._fallPose(t - this.fall.t0, out); }
  _endFall() {
    const again = this.t - this.fallEnd < 9; this.fallCount = again ? this.fallCount + 1 : 1;
    this.fall = null; this.fallEnd = this.t; this.fallCool = this.t + 1.5;
    if (this.fallCount >= 2 && !this.scenario.repeatFall) this.aborted = true;     // 금방 또 넘어졌으면 동작을 멈추고 서서 쉰다(조건을 바꾸면 다시 시작)
    this._applyScenario();
  }
  /** 넘어짐 단계: '' | 'fall'(넘어지는 중) | 'down'(누움) | 'rise'(일어나는 중) */
  get fallPhase() { const f = this.fall; if (!f) return ''; const tau = this.t - f.t0; return tau < f.down ? 'fall' : tau < f.rise ? 'down' : 'rise'; }

  // ------------------------------------------------------ 신경 제어 (200 Hz)
  _control(dtc) {
    const mb = this.mb, n = this.n, mode = this.mode, mus = this.mus;
    const { q, qd } = mb, qT = this.qT[1];
    let anyFree = false;
    for (let i = 0; i < n; i++) {
      if (mode[i] === 1) { this.qRef[i] = this.qTdd[i]; anyFree = true; }
      else if (mode[i] === 2) this.qRef[i] = 0;
      else this.qRef[i] = mb.qdd[i];
    }
    if (anyFree) {
      // 앞먹임: 목표 가속도의 역동역학(관절 간 결합 포함). 되먹임: 관절별 PD, 이득은 그 관절의 유효 관성에 비례
      mb.rnea(this.qRef, this.tauCmd);
      const H = mb.H;
      for (let i = 0; i < n; i++) if (mode[i] === 1) this.tauCmd[i] += (H[i * n + i] + this.armDev[i]) * (this.kp * (qT[i] - q[i]) + this.kd * (this.qTd[i] - qd[i]));
    }
    const w = this._w, res = this._res;
    for (let i = 0; i < n; i++) {
      w[i] = 0; this.demand[i] = 0;
      if (this.tScale[i] <= 0 || !this.voluntary) continue;
      const dmp = (this.dBio[i] + this.dampDev[i]) * qd[i];
      if (mode[i] === 1) this.demand[i] = this.tauCmd[i] - this.tauPas[i] - this.adapt * this.tauDevEst[i] + dmp + this.armDev[i] * this.qRef[i];
      else if (mode[i] === 0) this.demand[i] = this.tauReq[i] - this.tauPas[i] - this.tauDevLast[i] + dmp + this.armDev[i] * mb.qdd[i];
      else continue;
      // 작은 토크는 인대·관절낭 등 수동 조직이 받는다고 보고 근육 요구에서 뺀다
      if (mode[i] === 0) { const db = this.deadband * this.tScale[i], dm = this.demand[i]; this.demand[i] = dm > db ? dm - db : dm < -db ? dm + db : 0; }
      w[i] = 1 / (this.tScale[i] * this.tScale[i]);
    }
    // 정적 최적화(근육 하중 분담): min ½‖A e − b‖² + (ε/2)‖e‖²,  0 ≤ e ≤ 1
    // 토크는 관절 최대 토크로 정규화. 좌표 하강(가우스-자이델)은 매 반복 목적함수가 줄어 포화 상황에서도 안정적이다.
    const { armStart, armDof, armR } = mus, u = mus.eDes, m = mus.n, uPrev = this._uPrev || (this._uPrev = new Float64Array(mus.n));
    uPrev.set(u);
    const cap = this._cap || (this._cap = new Float64Array(m)), ts = this.tScale;
    for (let i = 0; i < n; i++) res[i] = w[i] > 0 ? -this.demand[i] / ts[i] : 0;
    for (let k = 0; k < m; k++) {
      cap[k] = mus.fmax[k] * mus.strength * (1 - mus.mf[k]) * mus.flv[k];
      for (let j = armStart[k]; j < armStart[k + 1]; j++) { const d = armDof[j]; if (w[d] > 0) res[d] += armR[j] * (cap[k] * u[k] + mus.fpas[k]) / ts[d]; }
    }
    const eps = 0.012, emin = this.cocontract;
    for (let sweep = 0; sweep < 6; sweep++) {
      for (let k = 0; k < m; k++) {
        let g = eps * u[k], hh = eps;
        for (let j = armStart[k]; j < armStart[k + 1]; j++) { const d = armDof[j]; if (w[d] > 0) { const A = armR[j] * cap[k] / ts[d]; g += A * res[d]; hh += A * A; } }
        const un = clamp(u[k] - g / hh, emin, 1), du = un - u[k];
        if (du !== 0) { u[k] = un; for (let j = armStart[k]; j < armStart[k + 1]; j++) { const d = armDof[j]; if (w[d] > 0) res[d] += armR[j] * cap[k] / ts[d] * du; } }
      }
    }
    // 활성화 지연을 미리 보상하는 위상 앞섬(예측 제어)
    const lead = this.lead / dtc, uv = mus.uVol;
    for (let k = 0; k < m; k++) uv[k] = this.voluntary ? clamp(u[k] + lead * (u[k] - uPrev[k]), 0, 1) : (u[k] = 0);
    if (this.fall) { // 넘어지는 동안: 키프레임에 적힌 전신 긴장도를 따른다
      const f = this.fall, tau = this.t - f.t0; let k = 0; while (k < f.K - 2 && tau > f.ts[k + 1]) k++;
      const e = f.eff[k] + (f.eff[k + 1] - f.eff[k]) * clamp((tau - f.ts[k]) / (f.ts[k + 1] - f.ts[k]), 0, 1);
      for (let c = 0; c < m; c++) uv[c] = e;
    }
  }

  // ------------------------------------------------------ 생리 지표
  _physio(dt) {
    const mass = this.spec.mass;
    this.metW = (this.spec.basal ?? 1.2) * mass + this.mus.metTotal;
    this.metAvg += (this.metW - this.metAvg) * (1 - Math.exp(-dt / 2));
    const hrT = clamp((this.spec.hrRest ?? 62) + ((this.metW / mass) - 1.6) * 8.5, 40, 200);
    this.hr += (hrT - this.hr) * (1 - Math.exp(-dt / 25));
    this.ppgPhase += 2 * Math.PI * this.hr / 60 * dt;
    // 피부 온도: 부착 장치 열에 의한 1차 지연
    for (const [site, wv] of this.heatSite) {
      const T = this.tempSite.get(site) ?? 33;
      const Tt = 33 + wv * 9; // 대략 9 K/W (국소 피부, 통풍 없는 접촉면)
      const Tn = T + (Tt - T) * (1 - Math.exp(-dt / 40));
      this.tempSite.set(site, Tn);
      if (Tn > 43) this.flag('heat:' + site, `${this.siteLabel(site)} 피부 ${Tn.toFixed(1)}°C — 저온 화상 위험(43°C 초과)`, 2);
    }
    this.heatSite.clear();
    for (let i = 0; i < this.n; i++) {
      if (this.tScale[i] > 0 && !this.spec.isPrep && !this.fall && (this.mb.q[i] > this.hi[i] + this.romSlack[i] || this.mb.q[i] < this.lo[i] - this.romSlack[i])) this.flag('rom:' + i, `${this.dofLabel(i)} 가동범위 초과 — 인대 손상 위험`, 2);
    }
    for (const [k, v] of this.warn) if (this.t - v.t > 1.5) this.warn.delete(k);
  }
  flag(key, msg, level = 1) { this.warn.set(key, { msg, level, t: this.t }); }
  /** 현재 시나리오의 운동 주기[s] (주기 운동이 아니면 0) */
  cycleTime() { const sc = this.scenario; return sc.period ? sc.period(this) : sc.cyc ? this.P.tempo * sc.cyc : 0; }
  siteLabel(id) { const s = this.sites.get(id); return s ? s.label : id; }
  /** 자유도 번호 → 사람이 읽는 관절 이름(그 자유도를 재는 관절 부위의 이름) */
  dofLabel(i) {
    if (!this._dofLabels) { this._dofLabels = new Map(); for (const s of this.sites.values()) if (s.kind === 'joint') for (const j of s.dofs || []) if (!this._dofLabels.has(j.i)) this._dofLabels.set(j.i, s.label); }
    return this._dofLabels.get(i) || this.mb.names[i];
  }

  // ------------------------------------------------------ 감지 (센서용)
  sense(kind, siteId, dev) {
    const s = this.sites.get(siteId), mb = this.mb;
    if (!s) return 0;
    switch (kind) {
      case 'angle': { let a = 0; for (const j of s.dofs || []) a += j.g * mb.q[j.i]; return a; }
      case 'angvel': { let a = 0; for (const j of s.dofs || []) a += j.g * mb.qd[j.i]; return a; }
      case 'emg': return this._emg(s, dev ? dev.id : siteId);
      case 'biopot': return (s.muscles ? this._emg(s, dev ? dev.id : siteId) * 0.7071 : 0);
      case 'force': return this._siteForce(s);
      case 'temp': return this.tempSite.get(siteId) ?? 33;
      case 'ppg': { const ph = this.ppgPhase; return 0.6 * Math.sin(ph) + 0.25 * Math.sin(2 * ph + 0.9) + 0.08 * Math.sin(3 * ph + 1.7) + 0.02 * this.rng.gauss(); }
      case 'imu': return this._imu(s);
      case 'bend': { let a = 0; for (const j of s.dofs || []) a += j.g * mb.q[j.i]; return a; }
      case 'tension': { const e = this._elem(s); return e ? e.T : 0; }          // 요소가 당기는 힘(+), 미는 힘(−)
      case 'len': { const e = this._elem(s); return e ? e.L : 0; }
      case 'lenvel': { const e = this._elem(s); return e ? e.Ld : 0; }
      default: return 0;
    }
  }
  _emg(s, key) {
    let st = this.emgStreams.get(key);
    if (!st) { st = new EmgStream(1000 + this.emgStreams.size * 7919); this.emgStreams.set(key, st); }
    let amp = 0, fat = 0, wsum = 0, stimArt = 0;
    const mus = this.mus;
    for (const m of s.muscles || []) {
      const uT = 1 - (1 - mus.uVol[m.i]) * (1 - mus.uFes[m.i]);
      amp += m.w * (uT + 0.6 * mus.uFes[m.i]) * (1 + 0.6 * mus.mf[m.i]); fat += m.w * mus.mf[m.i]; wsum += m.w;
      if (mus.fesHold[m.i] > 0.006) stimArt = Math.max(stimArt, m.w * mus.fesLevel[m.i]);
    }
    const v = st.sample((s.emgMax ?? 1.4e-3) * Math.min(amp, 1.6), wsum ? fat / wsum : 0, 0.001);
    // 자극 아티팩트: 펄스 직후 큰 스파이크
    return v + stimArt * 8e-3 * (this.rng.next() > 0.5 ? 1 : -1);
  }
  _elem(s) { return s && s.elem && this.mech ? this.mech.elemById.get(s.elem) : null; }
  _siteForce(s) {
    if (s.mech) { // 기구: 지지대는 누르는(압축) 힘, 링크는 물체와 닿는 힘
      const c = this.mech; if (!c) return 0;
      if (s.elem) { const e = c.elemById.get(s.elem); return e ? Math.max(0, -e.T) : 0; }
      const l = c.linkById.get(s.link || s.jlink); return l ? l.fnAvg : 0;
    }
    if (s.sole) {
      for (const g of this.grf) if (g.body === s.body) {
        const span = g.toe[2] - g.heel[2] || 1;
        // 발 길이 방향 COP 위치(0=뒤꿈치, 1=발끝)로 뒤꿈치/앞발 하중을 나눈다
        const u = clamp(((g.p[2] - g.heel[2]) * (g.toe[2] - g.heel[2]) + (g.p[0] - g.heel[0]) * (g.toe[0] - g.heel[0])) / (span * span + (g.toe[0] - g.heel[0]) ** 2), 0, 1);
        const wt = clamp(1 - Math.abs(u - s.sole) / 0.45, 0, 1);
        return Math.max(0, g.f[1]) * wt * 0.045 + (s.sole > 0.9 ? this.toeF[s.side] || 0 : 0); // 센서 유효 면적 비율 + 발가락으로 일부러 누르는 힘
      }
      return s.sole > 0.9 ? this.toeF[s.side] || 0 : 0;
    }
    return 0;
  }
  _imu(s) {
    const mb = this.mb, b = s.body, p = mb.toWorld(b, s.pos, this.tmp);
    const a = mb.pointSpecificForce(b, p, this.tmp2);
    const al = mb.toLocalDir(b, a, [0, 0, 0]);
    const wl = mb.toLocalDir(b, [mb.w[3 * b], mb.w[3 * b + 1], mb.w[3 * b + 2]], [0, 0, 0]);
    return { acc: [al[0] / 9.80665, al[1] / 9.80665, al[2] / 9.80665], gyro: [wl[0] * R2D, wl[1] * R2D, wl[2] * R2D] };
  }

  // ------------------------------------------------------ 작용 (구동기용)
  act(kind, siteId, val, extra) {
    const s = this.sites.get(siteId);
    if (!s) return;
    if (kind === 'torque') { for (const j of s.dofs || []) this.tauDev[j.i] += j.g * val; }
    else if (kind === 'heat') this.heatSite.set(siteId, (this.heatSite.get(siteId) || 0) + val);
    else if (kind === 'vibe') this.vibe.set(siteId, val);
    else if (kind === 'ext') { const e = this._elem(s); if (e) e.ext = val; }     // 구동 지지대의 늘어난 길이[m]
  }

  // ------------------------------------------------------ 전기 (전극·신체 임피던스)
  coreNode(ck, name) { return ck.node(this.id + ':core:' + name); }
  /** 전극 접촉 저항 [Ω] — 전류가 커지면 피부 임피던스가 낮아진다 */
  electrodeR(area, iAbs, dry) {
    const k = 25 / Math.max(area, 0.5);
    const r = k * (350 + (dry ? 220000 : 32000) / (1 + Math.pow(iAbs / 1e-3, 1.5)));
    return Math.exp(Math.round(Math.log(r) * 40) / 40); // 2.5% 단위로 양자화(행렬 재분해 억제)
  }
  /** electrodes: [{dev, site, node, area, dry}] */
  stampElectrodes(ck, electrodes) {
    if (!electrodes.length) return;
    for (const L of this.elec.links) ck.R(this.coreNode(ck, L[0]), this.coreNode(ck, L[1]), L[2]);
    for (const e of electrodes) {
      const s = this.sites.get(e.site); if (!s) continue;
      const st = this._stim(e.dev.id);
      const R = this.electrodeR(e.area, st.iAbs, e.dry) * (s.zk ?? 1) + 120;
      st.R = R; st.core = this.coreNode(ck, s.elec || this.elec.nodes[0]);
      st.vbio = this.sense('biopot', e.site, e.dev);
      ck.V(e.node, st.core, st.vbio, R);
    }
  }
  _stim(key) { let st = this.stimState.get(key); if (!st) { st = { iAbs: 0, phase: 0, prevI: 0, dcT: 0, R: 1000, core: 0, vbio: 0, i: 0, sens: 0 }; this.stimState.set(key, st); } return st; }
  /** 회로 해석 뒤 호출: 전극 전류로 근육 동원·감각·안전을 계산한다 */
  postElectrodes(ck, electrodes, dt) {
    for (const e of electrodes) {
      const s = this.sites.get(e.site); if (!s) continue;
      const st = this._stim(e.dev.id);
      const iAvg = (ck.v(e.node) - ck.v(st.core) - st.vbio) / st.R;
      const sig = ck.signalAt(e.node);
      let I = Math.abs(iAvg), pw = 0.02, freq = 0, pulsed = false;
      if (sig && sig.kind === 'stim') { pw = sig.pw; freq = sig.freq; pulsed = true; }
      else if (sig && sig.kind === 'pwm' && sig.duty > 0.001 && sig.duty < 0.999) { I = I / sig.duty; pw = sig.duty / sig.freq; freq = sig.freq; pulsed = true; }
      st.i = iAvg; st.iAbs = I; st.pw = pw; st.freq = freq;
      let fire = false;
      if (pulsed && I > 1e-5) { st.phase += freq * dt; if (st.phase >= 1) { st.phase -= Math.floor(st.phase); fire = true; } }
      else if (I - st.prevI > Math.max(2e-4, 0.25 * st.prevI) || (st.prevI - I > Math.max(2e-4, 0.4 * I) && st.prevI > 1e-3)) fire = true; // 직류 개폐 순간 흥분
      const Ieff = pulsed || fire ? Math.max(I, st.prevI) : 0;
      st.prevI = I;
      this._excite(s, e, Ieff, pw, fire, pulsed, freq, dt, st);
    }
  }
  /** 전류 진폭 I[A], 펄스폭 pw[s] → 운동점 근육 동원. 강도-시간 곡선(가로축 chronaxie) 사용 */
  _excite(s, e, I, pw, fire, pulsed, freq, dt, st) {
    const areaK = Math.sqrt(clamp(e.area, 1, 100) / 25);
    const rheo = (s.rheo ?? 0.008) * areaK, chron = s.chron ?? 3e-4;
    const Ith = rheo * (1 + chron / Math.max(pw, 2e-5));
    if (fire) {
      for (const m of s.muscles || []) {
        const r = smooth((I * m.w - Ith) / (2.5 * Ith));
        if (r > 0.002) this.mus.pulse(m.i, r);
      }
    }
    // 감각·안전 (전류 밀도 mA/cm²)
    const J = I * 1000 / Math.max(e.area, 0.5);
    const ratio = I / Ith;
    if ((pulsed || fire) && !this.spec.isPrep) {
      if (ratio > 3.2 || J > 4) this.flag('pain:' + e.site, `${s.label}: 자극이 통증 한계를 넘음 (${(I * 1000).toFixed(0)} mA, ${J.toFixed(1)} mA/cm²)`, 2);
      else if (ratio > 0.45) this.flag('tingle:' + e.site, `${s.label}: 자극 감각 (${(I * 1000).toFixed(1)} mA)`, 0);
    }
    const idc = Math.abs(st.i) * (pulsed ? 0 : 1) * 1000 / Math.max(e.area, 0.5);
    if (idc > 0.2) { st.dcT += dt; if (st.dcT > 3) this.flag('dc:' + e.site, `${s.label}: 직류 ${idc.toFixed(2)} mA/cm² 지속 — 전기화학적 피부 화상 위험`, 2); } else st.dcT = Math.max(0, st.dcT - dt);
    if (s.chest && I > 0.01) this.flag('chest', '흉부 전극에 큰 전류 — 심장 경유 위험. 흉부 횡단 배치는 금지입니다', 2);
  }

  // ------------------------------------------------------ 지표
  metrics() {
    const mus = this.mus, out = [];
    for (let i = 0; i < mus.n; i++) out.push({ name: mus.names[i], label: mus.specs[i].label, act: mus.act[i], exc: mus.uVol[i], fes: mus.uFes[i], force: mus.force[i], fatigue: mus.mf[i], pmet: mus.pmet[i] });
    return out;
  }
  /** 월드에서의 부위 위치/법선 (렌더·전선용). fk 이후. */
  siteWorld(siteId, pos, nrm) {
    const s = this.sites.get(siteId); if (!s || s.body == null) return false;
    if (s.elem && this.mech) { const e = this.mech.elemById.get(s.elem); if (e && e.L > 0) { for (let k = 0; k < 3; k++) pos[k] = 0.5 * (e.pa[k] + e.pb[k]); if (nrm) { const b = this.mb.dirWorld(s.body, s.nrm, [0, 0, 0]); nrm[0] = b[0]; nrm[1] = b[1]; nrm[2] = b[2]; } return true; } }
    this.mb.toWorld(s.body, s.pos, pos); if (nrm) this.mb.dirWorld(s.body, s.nrm || [0, 0, 1], nrm); return true;
  }
}
const avg = (g, k) => { let s = 0; for (const x of g) s += x.c[k]; return s / g.length; };
