// circuit.js — 절점 해석(nodal analysis) 회로 해석기
//  · 모든 전원은 직렬 저항을 가진 테브난 등가 → 노턴 등가로 변환해 순수 절점 행렬(대칭 양의 정부호)을 만든다.
//  · 행렬이 지난 스텝과 같으면 숄레스키 분해를 재사용하고 우변만 다시 푼다.
//  · PWM/자극 펄스처럼 1 ms 스텝보다 빠른 파형은 평균값으로 풀고, 파형 정보(메타데이터)를 따로 전달한다.
const GMIN = 1e-9;

export class Circuit {
  constructor() {
    this.map = new Map(); this.names = [];
    this.n = 0; this.cap = 0;
    this.G = null; this.L = null; this.Gprev = null; this.I = null; this.x = null; this.ext = null;
    this.parent = null; this.sig = new Map();
    this.factorizations = 0; this.valid = false;
    this.wires = [];
  }
  /** 토폴로지가 바뀔 때 호출 */
  reset() { this.map.clear(); this.names.length = 0; this.n = 0; this.valid = false; this.wires = []; }
  node(name) {
    let i = this.map.get(name);
    if (i === undefined) { i = this.n++; this.map.set(name, i); this.names.push(name); this._grow(); }
    return i;
  }
  _grow() {
    if (this.n <= this.cap) return;
    const c = Math.max(32, this.cap * 2);
    this.G = new Float64Array(c * c); this.L = new Float64Array(c * c); this.Gprev = new Float64Array(c * c);
    this.I = new Float64Array(c); this.x = new Float64Array(c); this.ext = new Float64Array(c); this.parent = new Int32Array(c);
    this.comp = new Int32Array(c); this.srcMark = new Uint8Array(c); this.compSrc = new Uint8Array(c);
    this.cap = c; this.valid = false;
  }
  /** 전선 목록 [{a, b, r}] 로 네트(동전위 묶음)를 만든다 */
  setWires(wires) {
    this.wires = wires;
    for (let i = 0; i < this.n; i++) this.parent[i] = i;
    for (const w of wires) { const a = this.find(w.a), b = this.find(w.b); if (a !== b) this.parent[a] = b; }
  }
  find(i) { const p = this.parent; while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; }
  sameNet(a, b) { return a >= 0 && b >= 0 && this.find(a) === this.find(b); }

  begin() {
    const n = this.n, c = this.cap, G = this.G;
    for (let i = 0; i < n; i++) { const r = i * c; for (let j = 0; j < n; j++) G[r + j] = 0; G[r + i] = GMIN; this.I[i] = 0; this.ext[i] = 0; this.srcMark[i] = 0; }
    this.sig.clear();
    for (const w of this.wires) this._g(w.a, w.b, 1 / w.r);
  }
  _g(a, b, g) {
    const c = this.cap, G = this.G;
    if (a >= 0) G[a * c + a] += g;
    if (b >= 0) G[b * c + b] += g;
    if (a >= 0 && b >= 0) { G[a * c + b] -= g; G[b * c + a] -= g; }
  }
  /** 저항 */
  R(a, b, ohm) { const g = 1 / Math.max(ohm, 1e-4); this._g(a, b, g); if (a >= 0) this.ext[a] += g; if (b >= 0) this.ext[b] += g; }
  /** 테브난 전원: (a − b) = volts, 직렬 저항 rs */
  V(a, b, volts, rs) {
    const g = 1 / Math.max(rs, 1e-4); this._g(a, b, g);
    if (a >= 0) { this.I[a] += volts * g; this.ext[a] += g; this.srcMark[a] = 1; }
    if (b >= 0) { this.I[b] -= volts * g; this.ext[b] += g; this.srcMark[b] = 1; }
  }
  /** 전류원: a 에서 나와 b 로 들어가는 전류(소자 내부로는 a→b) */
  Isrc(a, b, amps) { if (a >= 0) this.I[a] -= amps; if (b >= 0) this.I[b] += amps; }
  setSignal(node, meta) { if (node >= 0) this.sig.set(this.find(node), meta); }
  signalAt(node) { return node >= 0 ? this.sig.get(this.find(node)) || null : null; }
  /** 이 노드의 네트가 어떤 구동원에도 연결되지 않았는가(부유 입력) */
  floating(node, own = 0) {
    const r = this.find(node); let g = -own;
    for (let i = 0; i < this.n; i++) if (this.find(i) === r) g += this.ext[i];
    return g < 2e-7;
  }
  solve() {
    const n = this.n, c = this.cap, G = this.G, P = this.Gprev, L = this.L;
    if (n === 0) return;
    let same = this.valid;
    if (same) { outer: for (let i = 0; i < n; i++) { const r = i * c; for (let j = 0; j <= i; j++) if (G[r + j] !== P[r + j]) { same = false; break outer; } } }
    if (!same) {
      for (let i = 0; i < n; i++) { const r = i * c; for (let j = 0; j <= i; j++) { P[r + j] = G[r + j]; L[r + j] = G[r + j]; } }
      for (let j = 0; j < n; j++) {
        let d = L[j * c + j];
        for (let k = 0; k < j; k++) d -= L[j * c + k] * L[j * c + k];
        if (d < 1e-18) d = 1e-18;
        d = Math.sqrt(d); L[j * c + j] = d;
        for (let i = j + 1; i < n; i++) { let s = L[i * c + j]; const ri = i * c, rj = j * c; for (let k = 0; k < j; k++) s -= L[ri + k] * L[rj + k]; L[ri + j] = s / d; }
      }
      this.valid = true; this.factorizations++;
      // 도통 성분(저항·전원·전선으로 이어진 노드 묶음)을 새로 구한다
      const p = this.comp; for (let i = 0; i < n; i++) p[i] = i;
      for (let i = 1; i < n; i++) { const r = i * c; for (let j = 0; j < i; j++) if (G[r + j] !== 0) { const a = this._fc(i), b = this._fc(j); if (a !== b) p[a] = b; } }
    }
    for (let i = 0; i < n; i++) this.compSrc[i] = 0;
    for (let i = 0; i < n; i++) if (this.srcMark[i]) this.compSrc[this._fc(i)] = 1;
    const x = this.x, b = this.I;
    for (let i = 0; i < n; i++) { let s = b[i]; const r = i * c; for (let k = 0; k < i; k++) s -= L[r + k] * x[k]; x[i] = s / L[r + i]; }
    for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) s -= L[k * c + i] * x[k]; x[i] = s / L[i * c + i]; }
  }
  _fc(i) { const p = this.comp; while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; }
  /**
   * 두 노드 사이에 전원을 낀 도통 경로가 있는가(마지막 해석 기준).
   * 부하가 전류를 뽑아도 되는지 판단할 때 쓴다: 접지선이 빠진 채로 전류원을 넣으면 떠 있는 노드 전압이 발산하기 때문이다.
   */
  linked(a, b) { if (a < 0 || b < 0 || a >= this.n || b >= this.n) return false; const r = this._fc(a); return r === this._fc(b) && this.compSrc[r] === 1; }
  v(node) { return node >= 0 ? this.x[node] : 0; }
  vd(a, b) { return this.v(a) - this.v(b); }
}
