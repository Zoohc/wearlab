// mb.js — 축소좌표 관절체(트리) 강체 동역학.
// 모든 관절은 1자유도(회전 R 또는 직선 P)이며, 구관절은 질량 없는 중간 몸체 3개로 구성한다.
// 좌표계: +Y 위, +Z 앞(전방), +X 피험자의 왼쪽. q=0 일 때 모든 몸체 좌표계는 월드와 정렬된다.
//
// 알고리즘
//   fk()        : 순기구학 + 속도
//   rnea()      : 재귀 뉴턴-오일러 역동역학  tau = ID(q, qd, qdd, f_ext)
//   crba()      : 합성강체법으로 질량행렬 H(q)
//   dynamics()  : 하이브리드 동역학 — 자유(free) 자유도는 가속도를 풀고,
//                 지정(prescribed) 자유도는 필요한 일반화 힘을 구한다.

const X = 0, Y = 1, Z = 2;

export class Multibody {
  /**
   * @param {Array} defs 위상 순서(부모가 먼저)의 몸체 정의
   *   {name, parent(이름|null), type:'R'|'P', axis:[3], offset:[3], mass, com:[3], inertia:[Ixx,Iyy,Izz(,Ixy,Ixz,Iyz)]}
   */
  constructor(defs, gravity = 9.80665) {
    const n = (this.n = defs.length);
    this.g = gravity;
    this.names = defs.map((d) => d.name);
    this.index = {};
    defs.forEach((d, i) => (this.index[d.name] = i));
    this.parent = new Int32Array(n);
    this.jtype = new Uint8Array(n); // 0 회전, 1 직선
    this.offset = new Float64Array(3 * n);
    this.axis = new Float64Array(3 * n);
    this.mass = new Float64Array(n);
    this.com = new Float64Array(3 * n);
    this.inertia = new Float64Array(6 * n); // xx yy zz xy xz yz (몸체 좌표, COM 기준)
    this.baseMass = new Float64Array(n);
    this.baseCom = new Float64Array(3 * n);
    this.baseInertia = new Float64Array(6 * n);
    for (let i = 0; i < n; i++) {
      const d = defs[i];
      this.parent[i] = d.parent == null ? -1 : this.index[d.parent];
      if (this.parent[i] >= i) throw new Error('몸체 순서 오류: ' + d.name);
      this.jtype[i] = d.type === 'P' ? 1 : 0;
      const ax = d.axis, len = Math.hypot(ax[0], ax[1], ax[2]) || 1;
      for (let k = 0; k < 3; k++) {
        this.axis[3 * i + k] = ax[k] / len;
        this.offset[3 * i + k] = d.offset ? d.offset[k] : 0;
        this.com[3 * i + k] = d.com ? d.com[k] : 0;
      }
      this.mass[i] = d.mass || 0;
      const I = d.inertia || [0, 0, 0];
      this.inertia[6 * i] = I[0]; this.inertia[6 * i + 1] = I[1]; this.inertia[6 * i + 2] = I[2];
      if (I.length >= 6) { this.inertia[6 * i + 3] = I[3]; this.inertia[6 * i + 4] = I[4]; this.inertia[6 * i + 5] = I[5]; } // 비대각 성분(xy xz yz): 기울어진 부품용
    }
    this.baseMass.set(this.mass); this.baseCom.set(this.com); this.baseInertia.set(this.inertia);

    // 상태
    this.q = new Float64Array(n);
    this.qd = new Float64Array(n);
    this.qdd = new Float64Array(n);
    this.tau = new Float64Array(n);      // 각 자유도에 필요한(전달되는) 일반화 힘
    this.tauApp = new Float64Array(n);   // 자유 자유도에 가해지는 일반화 힘 (근육+수동+장치)
    this.presc = new Uint8Array(n).fill(1); // 1 = 운동 지정, 0 = 자유
    this.armature = new Float64Array(n); // 반사 관성(기어 모터 등) + 정칙화
    this.damping = new Float64Array(n);  // 암시적으로 처리되는 점성 감쇠
    // 기구학 버퍼 (슬롯 n = 월드)
    const m = n + 1;
    this.R = new Float64Array(9 * m);
    this.o = new Float64Array(3 * m);
    this.w = new Float64Array(3 * m);
    this.v = new Float64Array(3 * m);
    this.al = new Float64Array(3 * m);
    this.ao = new Float64Array(3 * m);
    this.R[9 * n] = this.R[9 * n + 4] = this.R[9 * n + 8] = 1;
    this.a = new Float64Array(3 * n);  // 월드 관절축
    this.pc = new Float64Array(3 * n); // 월드 COM
    this.fext = new Float64Array(3 * n);
    this.next = new Float64Array(3 * n);
    this.f = new Float64Array(3 * n);  // 관절이 전달하는 힘 (월드)
    this.nn = new Float64Array(3 * n); // 관절 원점 기준 모멘트 (월드)
    this.H = new Float64Array(n * n);
    this.mC = new Float64Array(n);
    this.cC = new Float64Array(3 * n);
    this.IC = new Float64Array(6 * n);
    this._tau0 = new Float64Array(n);
    this._qdd0 = new Float64Array(n);
    this._free = [];
    this._A = new Float64Array(n * n);
    this._b = new Float64Array(n);
    this._freeDirty = true;
  }

  dof(name) {
    const i = this.index[name];
    if (i === undefined) throw new Error('자유도 없음: ' + name);
    return i;
  }

  setFree(i, free) {
    const v = free ? 0 : 1;
    if (this.presc[i] !== v) { this.presc[i] = v; this._freeDirty = true; }
  }

  /** 부착 질량(장치·하중)을 반영해 몸체 질량 특성을 다시 계산한다. att: [{m, p:[3] 몸체좌표, I?:스칼라 등방 관성}] */
  setAttached(i, att) {
    let m = this.baseMass[i];
    let cx = this.baseCom[3 * i] * m, cy = this.baseCom[3 * i + 1] * m, cz = this.baseCom[3 * i + 2] * m;
    for (const a of att) { m += a.m; cx += a.p[0] * a.m; cy += a.p[1] * a.m; cz += a.p[2] * a.m; }
    if (m <= 0) { this.mass[i] = 0; return; }
    cx /= m; cy /= m; cz /= m;
    const I = this.inertia, b = this.baseInertia, k = 6 * i;
    for (let j = 0; j < 6; j++) I[k + j] = b[k + j];
    const addPoint = (pm, px, py, pz, iso) => {
      const dx = px - cx, dy = py - cy, dz = pz - cz;
      I[k] += pm * (dy * dy + dz * dz) + iso; I[k + 1] += pm * (dx * dx + dz * dz) + iso; I[k + 2] += pm * (dx * dx + dy * dy) + iso;
      I[k + 3] -= pm * dx * dy; I[k + 4] -= pm * dx * dz; I[k + 5] -= pm * dy * dz;
    };
    addPoint(this.baseMass[i], this.baseCom[3 * i], this.baseCom[3 * i + 1], this.baseCom[3 * i + 2], 0);
    for (const a of att) addPoint(a.m, a.p[0], a.p[1], a.p[2], a.I || 0);
    this.mass[i] = m; this.com[3 * i] = cx; this.com[3 * i + 1] = cy; this.com[3 * i + 2] = cz;
  }

  // ---------------------------------------------------------------- 순기구학
  fk() {
    const { n, parent, jtype, offset, axis, q, qd, R, o, w, v, a, pc, com } = this;
    for (let i = 0; i < n; i++) {
      const p = parent[i] < 0 ? n : parent[i];
      const i3 = 3 * i, i9 = 9 * i, p3 = 3 * p, p9 = 9 * p;
      const ux = axis[i3], uy = axis[i3 + 1], uz = axis[i3 + 2];
      const r0 = R[p9], r1 = R[p9 + 1], r2 = R[p9 + 2], r3 = R[p9 + 3], r4 = R[p9 + 4], r5 = R[p9 + 5], r6 = R[p9 + 6], r7 = R[p9 + 7], r8 = R[p9 + 8];
      // 월드 축
      const ax = r0 * ux + r1 * uy + r2 * uz, ay = r3 * ux + r4 * uy + r5 * uz, az = r6 * ux + r7 * uy + r8 * uz;
      a[i3] = ax; a[i3 + 1] = ay; a[i3 + 2] = az;
      let lx = offset[i3], ly = offset[i3 + 1], lz = offset[i3 + 2];
      const wpx = w[p3], wpy = w[p3 + 1], wpz = w[p3 + 2];
      if (jtype[i] === 1) {
        lx += ux * q[i]; ly += uy * q[i]; lz += uz * q[i];
        for (let k = 0; k < 9; k++) R[i9 + k] = R[p9 + k];
        w[i3] = wpx; w[i3 + 1] = wpy; w[i3 + 2] = wpz;
      } else {
        const c = Math.cos(q[i]), s = Math.sin(q[i]), t = 1 - c;
        const m0 = c + t * ux * ux, m1 = t * ux * uy - s * uz, m2 = t * ux * uz + s * uy;
        const m3 = t * ux * uy + s * uz, m4 = c + t * uy * uy, m5 = t * uy * uz - s * ux;
        const m6 = t * ux * uz - s * uy, m7 = t * uy * uz + s * ux, m8 = c + t * uz * uz;
        R[i9] = r0 * m0 + r1 * m3 + r2 * m6; R[i9 + 1] = r0 * m1 + r1 * m4 + r2 * m7; R[i9 + 2] = r0 * m2 + r1 * m5 + r2 * m8;
        R[i9 + 3] = r3 * m0 + r4 * m3 + r5 * m6; R[i9 + 4] = r3 * m1 + r4 * m4 + r5 * m7; R[i9 + 5] = r3 * m2 + r4 * m5 + r5 * m8;
        R[i9 + 6] = r6 * m0 + r7 * m3 + r8 * m6; R[i9 + 7] = r6 * m1 + r7 * m4 + r8 * m7; R[i9 + 8] = r6 * m2 + r7 * m5 + r8 * m8;
        w[i3] = wpx + ax * qd[i]; w[i3 + 1] = wpy + ay * qd[i]; w[i3 + 2] = wpz + az * qd[i];
      }
      const rx = r0 * lx + r1 * ly + r2 * lz, ry = r3 * lx + r4 * ly + r5 * lz, rz = r6 * lx + r7 * ly + r8 * lz;
      o[i3] = o[p3] + rx; o[i3 + 1] = o[p3 + 1] + ry; o[i3 + 2] = o[p3 + 2] + rz;
      v[i3] = v[p3] + wpy * rz - wpz * ry; v[i3 + 1] = v[p3 + 1] + wpz * rx - wpx * rz; v[i3 + 2] = v[p3 + 2] + wpx * ry - wpy * rx;
      if (jtype[i] === 1) { v[i3] += ax * qd[i]; v[i3 + 1] += ay * qd[i]; v[i3 + 2] += az * qd[i]; }
      const cx = com[i3], cy = com[i3 + 1], cz = com[i3 + 2];
      pc[i3] = o[i3] + R[i9] * cx + R[i9 + 1] * cy + R[i9 + 2] * cz;
      pc[i3 + 1] = o[i3 + 1] + R[i9 + 3] * cx + R[i9 + 4] * cy + R[i9 + 5] * cz;
      pc[i3 + 2] = o[i3 + 2] + R[i9 + 6] * cx + R[i9 + 7] * cy + R[i9 + 8] * cz;
    }
  }

  // ---------------------------------------------------------- 역동역학 (RNEA)
  /** fk() 이후 호출. qdd 를 주면 각 자유도에 필요한 일반화 힘을 out 에 쓴다. 외력 fext/next 를 포함한다. */
  rnea(qdd, out) {
    const { n, parent, jtype, q, qd, R, o, w, al, ao, a, pc, mass, inertia, fext, next, f, nn } = this;
    const n3 = 3 * n;
    al[n3] = al[n3 + 1] = al[n3 + 2] = 0;
    ao[n3] = 0; ao[n3 + 1] = this.g; ao[n3 + 2] = 0; // 중력을 기저 가속도로 넣는다
    for (let i = 0; i < n; i++) {
      const p = parent[i] < 0 ? n : parent[i];
      const i3 = 3 * i, i9 = 9 * i, p3 = 3 * p;
      const ax = a[i3], ay = a[i3 + 1], az = a[i3 + 2];
      const wpx = w[p3], wpy = w[p3 + 1], wpz = w[p3 + 2];
      const apx = al[p3], apy = al[p3 + 1], apz = al[p3 + 2];
      const rx = o[i3] - o[p3], ry = o[i3 + 1] - o[p3 + 1], rz = o[i3 + 2] - o[p3 + 2];
      // wp × r
      const cx = wpy * rz - wpz * ry, cy = wpz * rx - wpx * rz, cz = wpx * ry - wpy * rx;
      let aox = ao[p3] + apy * rz - apz * ry + wpy * cz - wpz * cy;
      let aoy = ao[p3 + 1] + apz * rx - apx * rz + wpz * cx - wpx * cz;
      let aoz = ao[p3 + 2] + apx * ry - apy * rx + wpx * cy - wpy * cx;
      let alx = apx, aly = apy, alz = apz;
      if (jtype[i] === 1) {
        const d = qdd[i], s = 2 * qd[i];
        aox += ax * d + s * (wpy * az - wpz * ay);
        aoy += ay * d + s * (wpz * ax - wpx * az);
        aoz += az * d + s * (wpx * ay - wpy * ax);
      } else {
        const d = qdd[i], s = qd[i];
        alx += ax * d + s * (wpy * az - wpz * ay);
        aly += ay * d + s * (wpz * ax - wpx * az);
        alz += az * d + s * (wpx * ay - wpy * ax);
      }
      al[i3] = alx; al[i3 + 1] = aly; al[i3 + 2] = alz;
      ao[i3] = aox; ao[i3 + 1] = aoy; ao[i3 + 2] = aoz;
      const m = mass[i];
      const wx = w[i3], wy = w[i3 + 1], wz = w[i3 + 2];
      const gx = pc[i3] - o[i3], gy = pc[i3 + 1] - o[i3 + 1], gz = pc[i3 + 2] - o[i3 + 2];
      // COM 가속도
      const tx = wy * gz - wz * gy, ty = wz * gx - wx * gz, tz = wx * gy - wy * gx;
      const acx = aox + aly * gz - alz * gy + wy * tz - wz * ty;
      const acy = aoy + alz * gx - alx * gz + wz * tx - wx * tz;
      const acz = aoz + alx * gy - aly * gx + wx * ty - wy * tx;
      const Fx = m * acx - fext[i3], Fy = m * acy - fext[i3 + 1], Fz = m * acz - fext[i3 + 2];
      // N = Iw*al + w × (Iw*w) - next
      let Nx = -next[i3], Ny = -next[i3 + 1], Nz = -next[i3 + 2];
      if (m > 0) {
        const k = 6 * i;
        const Ixx = inertia[k], Iyy = inertia[k + 1], Izz = inertia[k + 2], Ixy = inertia[k + 3], Ixz = inertia[k + 4], Iyz = inertia[k + 5];
        const r0 = R[i9], r1 = R[i9 + 1], r2 = R[i9 + 2], r3 = R[i9 + 3], r4 = R[i9 + 4], r5 = R[i9 + 5], r6 = R[i9 + 6], r7 = R[i9 + 7], r8 = R[i9 + 8];
        // 몸체 좌표로
        const alb0 = r0 * alx + r3 * aly + r6 * alz, alb1 = r1 * alx + r4 * aly + r7 * alz, alb2 = r2 * alx + r5 * aly + r8 * alz;
        const wb0 = r0 * wx + r3 * wy + r6 * wz, wb1 = r1 * wx + r4 * wy + r7 * wz, wb2 = r2 * wx + r5 * wy + r8 * wz;
        const Ia0 = Ixx * alb0 + Ixy * alb1 + Ixz * alb2, Ia1 = Ixy * alb0 + Iyy * alb1 + Iyz * alb2, Ia2 = Ixz * alb0 + Iyz * alb1 + Izz * alb2;
        const Iw0 = Ixx * wb0 + Ixy * wb1 + Ixz * wb2, Iw1 = Ixy * wb0 + Iyy * wb1 + Iyz * wb2, Iw2 = Ixz * wb0 + Iyz * wb1 + Izz * wb2;
        const nb0 = Ia0 + wb1 * Iw2 - wb2 * Iw1, nb1 = Ia1 + wb2 * Iw0 - wb0 * Iw2, nb2 = Ia2 + wb0 * Iw1 - wb1 * Iw0;
        Nx += r0 * nb0 + r1 * nb1 + r2 * nb2; Ny += r3 * nb0 + r4 * nb1 + r5 * nb2; Nz += r6 * nb0 + r7 * nb1 + r8 * nb2;
      }
      f[i3] = Fx; f[i3 + 1] = Fy; f[i3 + 2] = Fz;
      nn[i3] = Nx + gy * Fz - gz * Fy; nn[i3 + 1] = Ny + gz * Fx - gx * Fz; nn[i3 + 2] = Nz + gx * Fy - gy * Fx;
    }
    for (let i = n - 1; i >= 0; i--) {
      const i3 = 3 * i, p = parent[i];
      const fx = f[i3], fy = f[i3 + 1], fz = f[i3 + 2];
      out[i] = jtype[i] === 1 ? a[i3] * fx + a[i3 + 1] * fy + a[i3 + 2] * fz : a[i3] * nn[i3] + a[i3 + 1] * nn[i3 + 1] + a[i3 + 2] * nn[i3 + 2];
      if (p >= 0) {
        const p3 = 3 * p;
        const rx = o[i3] - o[p3], ry = o[i3 + 1] - o[p3 + 1], rz = o[i3 + 2] - o[p3 + 2];
        f[p3] += fx; f[p3 + 1] += fy; f[p3 + 2] += fz;
        nn[p3] += nn[i3] + ry * fz - rz * fy; nn[p3 + 1] += nn[i3 + 1] + rz * fx - rx * fz; nn[p3 + 2] += nn[i3 + 2] + rx * fy - ry * fx;
      }
    }
  }

  // ------------------------------------------------------- 질량행렬 (CRBA)
  crba() {
    const { n, parent, jtype, R, o, a, pc, mass, inertia, mC, cC, IC, H } = this;
    for (let i = 0; i < n; i++) {
      const i3 = 3 * i, i9 = 9 * i, k = 6 * i;
      mC[i] = mass[i]; cC[i3] = pc[i3]; cC[i3 + 1] = pc[i3 + 1]; cC[i3 + 2] = pc[i3 + 2];
      if (mass[i] > 0) {
        const Ixx = inertia[k], Iyy = inertia[k + 1], Izz = inertia[k + 2], Ixy = inertia[k + 3], Ixz = inertia[k + 4], Iyz = inertia[k + 5];
        const r0 = R[i9], r1 = R[i9 + 1], r2 = R[i9 + 2], r3 = R[i9 + 3], r4 = R[i9 + 4], r5 = R[i9 + 5], r6 = R[i9 + 6], r7 = R[i9 + 7], r8 = R[i9 + 8];
        // M = R * I
        const a0 = r0 * Ixx + r1 * Ixy + r2 * Ixz, a1 = r0 * Ixy + r1 * Iyy + r2 * Iyz, a2 = r0 * Ixz + r1 * Iyz + r2 * Izz;
        const b0 = r3 * Ixx + r4 * Ixy + r5 * Ixz, b1 = r3 * Ixy + r4 * Iyy + r5 * Iyz, b2 = r3 * Ixz + r4 * Iyz + r5 * Izz;
        const c0 = r6 * Ixx + r7 * Ixy + r8 * Ixz, c1 = r6 * Ixy + r7 * Iyy + r8 * Iyz, c2 = r6 * Ixz + r7 * Iyz + r8 * Izz;
        IC[k] = a0 * r0 + a1 * r1 + a2 * r2; IC[k + 1] = b0 * r3 + b1 * r4 + b2 * r5; IC[k + 2] = c0 * r6 + c1 * r7 + c2 * r8;
        IC[k + 3] = a0 * r3 + a1 * r4 + a2 * r5; IC[k + 4] = a0 * r6 + a1 * r7 + a2 * r8; IC[k + 5] = b0 * r6 + b1 * r7 + b2 * r8;
      } else { IC[k] = IC[k + 1] = IC[k + 2] = IC[k + 3] = IC[k + 4] = IC[k + 5] = 0; }
    }
    for (let i = n - 1; i >= 0; i--) {
      const p = parent[i];
      if (p < 0 || mC[i] === 0) continue;
      const i3 = 3 * i, p3 = 3 * p, ki = 6 * i, kp = 6 * p;
      const mA = mC[p], mB = mC[i], m = mA + mB;
      const cx = (mA * cC[p3] + mB * cC[i3]) / m, cy = (mA * cC[p3 + 1] + mB * cC[i3 + 1]) / m, cz = (mA * cC[p3 + 2] + mB * cC[i3 + 2]) / m;
      let dx = cC[p3] - cx, dy = cC[p3 + 1] - cy, dz = cC[p3 + 2] - cz;
      IC[kp] += mA * (dy * dy + dz * dz); IC[kp + 1] += mA * (dx * dx + dz * dz); IC[kp + 2] += mA * (dx * dx + dy * dy);
      IC[kp + 3] -= mA * dx * dy; IC[kp + 4] -= mA * dx * dz; IC[kp + 5] -= mA * dy * dz;
      dx = cC[i3] - cx; dy = cC[i3 + 1] - cy; dz = cC[i3 + 2] - cz;
      IC[kp] += IC[ki] + mB * (dy * dy + dz * dz); IC[kp + 1] += IC[ki + 1] + mB * (dx * dx + dz * dz); IC[kp + 2] += IC[ki + 2] + mB * (dx * dx + dy * dy);
      IC[kp + 3] += IC[ki + 3] - mB * dx * dy; IC[kp + 4] += IC[ki + 4] - mB * dx * dz; IC[kp + 5] += IC[ki + 5] - mB * dy * dz;
      mC[p] = m; cC[p3] = cx; cC[p3 + 1] = cy; cC[p3 + 2] = cz;
    }
    H.fill(0);
    for (let i = 0; i < n; i++) {
      const i3 = 3 * i, k = 6 * i, m = mC[i];
      const ax = a[i3], ay = a[i3 + 1], az = a[i3 + 2];
      let Fx, Fy, Fz, Nx = 0, Ny = 0, Nz = 0;
      if (jtype[i] === 1) { Fx = m * ax; Fy = m * ay; Fz = m * az; }
      else {
        const dx = cC[i3] - o[i3], dy = cC[i3 + 1] - o[i3 + 1], dz = cC[i3 + 2] - o[i3 + 2];
        Fx = m * (ay * dz - az * dy); Fy = m * (az * dx - ax * dz); Fz = m * (ax * dy - ay * dx);
        Nx = IC[k] * ax + IC[k + 3] * ay + IC[k + 4] * az; Ny = IC[k + 3] * ax + IC[k + 1] * ay + IC[k + 5] * az; Nz = IC[k + 4] * ax + IC[k + 5] * ay + IC[k + 2] * az;
      }
      let j = i;
      while (j >= 0) {
        const j3 = 3 * j;
        let h;
        if (jtype[j] === 1) h = a[j3] * Fx + a[j3 + 1] * Fy + a[j3 + 2] * Fz;
        else {
          const dx = cC[i3] - o[j3], dy = cC[i3 + 1] - o[j3 + 1], dz = cC[i3 + 2] - o[j3 + 2];
          h = a[j3] * (Nx + dy * Fz - dz * Fy) + a[j3 + 1] * (Ny + dz * Fx - dx * Fz) + a[j3 + 2] * (Nz + dx * Fy - dy * Fx);
        }
        H[i * n + j] = h; H[j * n + i] = h;
        j = parent[j];
      }
    }
  }

  /** 월드 점 p 에 작용하는 힘 f 를 몸체 i 에 가한다 (fk 이후). */
  addForce(i, px, py, pz, fx, fy, fz) {
    const i3 = 3 * i, { fext, next, pc } = this;
    fext[i3] += fx; fext[i3 + 1] += fy; fext[i3 + 2] += fz;
    const rx = px - pc[i3], ry = py - pc[i3 + 1], rz = pz - pc[i3 + 2];
    next[i3] += ry * fz - rz * fy; next[i3 + 1] += rz * fx - rx * fz; next[i3 + 2] += rx * fy - ry * fx;
  }
  addTorque(i, tx, ty, tz) { const i3 = 3 * i; this.next[i3] += tx; this.next[i3 + 1] += ty; this.next[i3 + 2] += tz; }

  /** 몸체 i 의 월드 점 p 에 작용하는 힘 f 가 각 자유도에 만드는 일반화 힘(J^T f)을 out 에 scale 배로 더한다. */
  addJtF(i, px, py, pz, fx, fy, fz, out, scale = 1) {
    const { parent, jtype, a, o } = this;
    for (let j = i; j >= 0; j = parent[j]) {
      const j3 = 3 * j;
      if (jtype[j] === 1) out[j] += scale * (a[j3] * fx + a[j3 + 1] * fy + a[j3 + 2] * fz);
      else {
        const rx = px - o[j3], ry = py - o[j3 + 1], rz = pz - o[j3 + 2];
        out[j] += scale * (a[j3] * (ry * fz - rz * fy) + a[j3 + 1] * (rz * fx - rx * fz) + a[j3 + 2] * (rx * fy - ry * fx));
      }
    }
  }

  // ------------------------------------------------------- 하이브리드 동역학
  /**
   * fk() 와 외력/tauApp 설정 이후 호출.
   * 지정 자유도: q, qd, qdd 는 호출자가 이미 써 두었다. 자유 자유도: qdd 를 풀어 적분한다.
   * 끝나면 this.tau 에 모든 자유도의 필요 일반화 힘(외력 포함)이 들어 있다.
   */
  dynamics(dt) {
    const { n, presc, q, qd, qdd, tau, tauApp, H, armature, damping } = this;
    if (this._freeDirty) {
      this._free.length = 0;
      for (let i = 0; i < n; i++) if (!presc[i]) this._free.push(i);
      this._freeDirty = false;
    }
    const fr = this._free, nf = fr.length;
    if (nf > 0) {
      const q0 = this._qdd0, t0 = this._tau0, A = this._A, b = this._b;
      for (let i = 0; i < n; i++) q0[i] = presc[i] ? qdd[i] : 0;
      this.rnea(q0, t0);
      this.crba();
      for (let r = 0; r < nf; r++) {
        const i = fr[r];
        for (let c = 0; c < nf; c++) A[r * nf + c] = H[i * n + fr[c]];
        A[r * nf + r] += armature[i] + dt * damping[i];
        b[r] = tauApp[i] - t0[i] - damping[i] * qd[i];
      }
      cholSolve(A, b, nf);
      for (let r = 0; r < nf; r++) qdd[fr[r]] = b[r];
    }
    this.rnea(qdd, tau);
    for (let r = 0; r < nf; r++) { const i = fr[r]; qd[i] += qdd[i] * dt; q[i] += qd[i] * dt; }
    this.fext.fill(0); this.next.fill(0);
  }

  // ------------------------------------------------------------- 조회 도우미
  /** 몸체 좌표 점 → 월드 */
  toWorld(i, l, out) {
    const i9 = 9 * i, i3 = 3 * i, R = this.R, o = this.o;
    const x = l[0], y = l[1], z = l[2];
    out[0] = o[i3] + R[i9] * x + R[i9 + 1] * y + R[i9 + 2] * z;
    out[1] = o[i3 + 1] + R[i9 + 3] * x + R[i9 + 4] * y + R[i9 + 5] * z;
    out[2] = o[i3 + 2] + R[i9 + 6] * x + R[i9 + 7] * y + R[i9 + 8] * z;
    return out;
  }
  /** 몸체 좌표 벡터 → 월드 (회전만) */
  dirWorld(i, l, out) {
    const i9 = 9 * i, R = this.R, x = l[0], y = l[1], z = l[2];
    out[0] = R[i9] * x + R[i9 + 1] * y + R[i9 + 2] * z; out[1] = R[i9 + 3] * x + R[i9 + 4] * y + R[i9 + 5] * z; out[2] = R[i9 + 6] * x + R[i9 + 7] * y + R[i9 + 8] * z;
    return out;
  }
  /** 월드 벡터 → 몸체 좌표 */
  toLocalDir(i, wv, out) {
    const i9 = 9 * i, R = this.R, x = wv[0], y = wv[1], z = wv[2];
    out[0] = R[i9] * x + R[i9 + 3] * y + R[i9 + 6] * z; out[1] = R[i9 + 1] * x + R[i9 + 4] * y + R[i9 + 7] * z; out[2] = R[i9 + 2] * x + R[i9 + 5] * y + R[i9 + 8] * z;
    return out;
  }
  /** 몸체 i 에 고정된 월드 점 p 의 속도 */
  pointVel(i, p, out) {
    const i3 = 3 * i, { v, w, o } = this;
    const rx = p[0] - o[i3], ry = p[1] - o[i3 + 1], rz = p[2] - o[i3 + 2];
    out[0] = v[i3] + w[i3 + 1] * rz - w[i3 + 2] * ry; out[1] = v[i3 + 1] + w[i3 + 2] * rx - w[i3] * rz; out[2] = v[i3 + 2] + w[i3] * ry - w[i3 + 1] * rx;
    return out;
  }
  /** 몸체 i 에 고정된 월드 점 p 의 비력(가속도 - 중력) — 가속도계가 재는 값. 마지막 rnea 기준. */
  pointSpecificForce(i, p, out) {
    const i3 = 3 * i, { ao, al, w, o } = this;
    const rx = p[0] - o[i3], ry = p[1] - o[i3 + 1], rz = p[2] - o[i3 + 2];
    const wx = w[i3], wy = w[i3 + 1], wz = w[i3 + 2];
    const tx = wy * rz - wz * ry, ty = wz * rx - wx * rz, tz = wx * ry - wy * rx;
    out[0] = ao[i3] + al[i3 + 1] * rz - al[i3 + 2] * ry + wy * tz - wz * ty;
    out[1] = ao[i3 + 1] + al[i3 + 2] * rx - al[i3] * rz + wz * tx - wx * tz;
    out[2] = ao[i3 + 2] + al[i3] * ry - al[i3 + 1] * rx + wx * ty - wy * tx;
    return out;
  }
  totalMass() { let m = 0; for (let i = 0; i < this.n; i++) m += this.mass[i]; return m; }
  /** 전체 질량중심 (fk 이후) */
  /** 질량중심. skipRoot: 이 뿌리 몸체에 딸린 가지는 뺀다(몸과 따로 서 있는 조립대 위의 기구) */
  centerOfMass(out, skipRoot = -1) {
    let m = 0, x = 0, y = 0, z = 0;
    for (let i = 0; i < this.n; i++) { if (skipRoot >= 0) { let r = i; while (this.parent[r] >= 0) r = this.parent[r]; if (r === skipRoot) continue; } const mi = this.mass[i]; m += mi; x += mi * this.pc[3 * i]; y += mi * this.pc[3 * i + 1]; z += mi * this.pc[3 * i + 2]; }
    out[0] = x / m; out[1] = y / m; out[2] = z / m; return out;
  }
  /** 운동에너지 + 위치에너지 (검증용, fk 이후) */
  energy() {
    const { n, mass, inertia, R, w, v, o, pc } = this;
    let T = 0, V = 0;
    for (let i = 0; i < n; i++) {
      const m = mass[i]; if (m <= 0) continue;
      const i3 = 3 * i, i9 = 9 * i, k = 6 * i;
      const rx = pc[i3] - o[i3], ry = pc[i3 + 1] - o[i3 + 1], rz = pc[i3 + 2] - o[i3 + 2];
      const wx = w[i3], wy = w[i3 + 1], wz = w[i3 + 2];
      const vx = v[i3] + wy * rz - wz * ry, vy = v[i3 + 1] + wz * rx - wx * rz, vz = v[i3 + 2] + wx * ry - wy * rx;
      const b0 = R[i9] * wx + R[i9 + 3] * wy + R[i9 + 6] * wz, b1 = R[i9 + 1] * wx + R[i9 + 4] * wy + R[i9 + 7] * wz, b2 = R[i9 + 2] * wx + R[i9 + 5] * wy + R[i9 + 8] * wz;
      T += 0.5 * m * (vx * vx + vy * vy + vz * vz) + 0.5 * (inertia[k] * b0 * b0 + inertia[k + 1] * b1 * b1 + inertia[k + 2] * b2 * b2) + inertia[k + 3] * b0 * b1 + inertia[k + 4] * b0 * b2 + inertia[k + 5] * b1 * b2;
      V += m * this.g * pc[i3 + 1];
    }
    return T + V;
  }
}

/** 대칭 양의 정부호 A(n×n, 행우선) x = b 를 제자리 숄레스키로 푼다. 해는 b 에 덮어쓴다. */
export function cholSolve(A, b, n) {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] * A[j * n + k];
    if (d < 1e-12) d = 1e-12;
    d = Math.sqrt(d); A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = s / d;
    }
  }
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= A[i * n + k] * b[k]; b[i] = s / A[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]; b[i] = s / A[i * n + i]; }
  return b;
}
