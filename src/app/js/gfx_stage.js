// gfx_stage.js — 무대 연출: 배경 라이트 바, 빛기둥(안개 속 조명 느낌), 떠다니는 먼지. 모두 가벼운 가산 합성이라 휴대폰에서도 부담이 작다.
import * as THREE from 'three';

const ACC = new THREE.Color(0x35c8ff);

export class Stage {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group); this.t = 0; this.k = 0;
    // 1) 배경 라이트 바: 무대를 둥글게 둘러싼 세로 조명. 바닥 반사와 블룸·심도 흐림을 받아 깊이를 만든다.
    const N = 30, geo = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true, toneMapped: false });
    const bars = (this.bars = new THREE.InstancedMesh(geo, mat, N)), M = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), c = new THREE.Color();
    let rnd = 7; const R = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
    this.barCol = [];
    for (let i = 0; i < N; i++) {
      const a = (i + 0.5) / N * Math.PI * 2 + (R() - 0.5) * 0.08, rad = 9.5 + R() * 2.2, h = 2.4 + R() * 3.2, wd = 0.05 + R() * 0.05, skip = R() < 0.22;
      P.set(Math.sin(a) * rad, h / 2 + 0.25 + R() * 0.8, Math.cos(a) * rad); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a); S.set(skip ? 0 : wd, h, 0.02); M.compose(P, q, S); bars.setMatrixAt(i, M);
      const warm = R() < 0.14, k = 0.9 + R() * 1.1; c.copy(warm ? new THREE.Color(0xffa060) : R() < 0.62 ? ACC : new THREE.Color(0xa9d4ff)).multiplyScalar(k); this.barCol.push(c.clone()); bars.setColorAt(i, c);
    }
    bars.frustumCulled = false; this.group.add(bars);
    // 2) 빛기둥: 속이 빈 원뿔 껍질을 가산 합성. 면이 시선과 나란해지는 가장자리에서 옅어져 부피가 있는 빛처럼 보인다.
    const coneMat = (col, k) => new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(col) }, uK: { value: k }, uT: { value: 0 }, uOn: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vH; varying vec3 vP; void main(){ vH = uv.y; vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform vec3 uCol; uniform float uK; uniform float uT; uniform float uOn; varying vec3 vN; varying vec3 vV; varying float vH; varying vec3 vP;
void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float edge = pow(max(f, 0.0), 2.4);
  float a = atan(vP.z, vP.x); float streak = 0.72 + 0.28 * sin(a * 9.0 + uT * 0.21) * sin(a * 23.0 - uT * 0.13);
  float hh = clamp(vH, 0.0, 1.0); float fall = pow(hh, 1.6) * (0.35 + 0.65 * hh);                 // 위(광원 쪽)가 밝고 바닥으로 갈수록 옅다
  gl_FragColor = vec4(uCol * edge * fall * streak * uK * uOn, 1.0); }`,
    });
    this.cones = [];
    const cone = (from, to, radius, col, k) => { // from 에서 to 로 퍼지는 빛
      const A = new THREE.Vector3(...from), B = new THREE.Vector3(...to), h = A.distanceTo(B), g = new THREE.ConeGeometry(radius, h, 40, 1, true); g.translate(0, -h / 2, 0); // 꼭짓점이 원점, −y 로 벌어진다
      const m = new THREE.Mesh(g, coneMat(col, k)); m.position.copy(A); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), B.clone().sub(A).normalize()); m.renderOrder = 8; m.frustumCulled = false; this.group.add(m); this.cones.push(m);
    };
    cone([2.6, 6.4, 3.4], [0.1, 0, 0.1], 1.9, 0xfff0dc, 0.075);
    cone([-3.4, 6.0, -2.6], [-0.1, 0, -0.1], 1.7, 0x8fd0ff, 0.06);
    // 3) 먼지: 빛 속에서 천천히 떠도는 작은 점
    const ND = 260, pos = new Float32Array(ND * 3), ph = new Float32Array(ND);
    for (let i = 0; i < ND; i++) { const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 2.6; pos[3 * i] = Math.cos(a) * r; pos[3 * i + 1] = 0.15 + R() * 2.7; pos[3 * i + 2] = Math.sin(a) * r; ph[i] = R() * 6.283; }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); dg.setAttribute('ph', new THREE.BufferAttribute(ph, 1));
    this.dust = new THREE.Points(dg, new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uPx: { value: 1 }, uOn: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float ph; uniform float uT; uniform float uPx; varying float vA;
void main(){ vec3 p = position; p.x += 0.12 * sin(uT * 0.07 + ph * 3.0); p.y += 0.1 * sin(uT * 0.05 + ph) + 0.03 * sin(uT * 0.31 + ph * 5.0); p.z += 0.12 * cos(uT * 0.06 + ph * 2.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; float d = max(0.3, -mv.z);
  gl_PointSize = clamp(uPx * 5.5 / d, 1.0, 9.0); vA = (0.35 + 0.65 * (0.5 + 0.5 * sin(uT * 0.9 + ph * 7.0))) * smoothstep(0.25, 0.9, d) * (1.0 - smoothstep(6.0, 11.0, d)); }`,
      fragmentShader: 'uniform float uOn; varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(q)); gl_FragColor = vec4(vec3(1.0, 0.96, 0.9) * a * a * vA * 0.5 * uOn, 1.0); }' }));
    this.dust.frustumCulled = false; this.dust.renderOrder = 9; this.group.add(this.dust);
  }
  /** 화질 단계에 맞춰 켜고 끈다: 0 = 바만, 1 = 바 + 빛기둥, 2 이상 = 먼지까지 */
  setTier(tier) { for (const c of this.cones) c.visible = tier >= 1; this.dust.visible = tier >= 2; }
  /** on: 0..1 무대 조명이 켜진 정도(처음 들어올 때 서서히 밝아진다). px: 화면 세로 화소 수 */
  update(dt, on, px) {
    this.t += dt; const t = this.t;
    for (const c of this.cones) { c.material.uniforms.uT.value = t; c.material.uniforms.uOn.value = on; }
    const u = this.dust.material.uniforms; u.uT.value = t; u.uPx.value = px / 900; u.uOn.value = on;
    if (Math.abs(on - this.k) > 0.004) { this.k = on; const c = new THREE.Color(); this.barCol.forEach((b, i) => { const lag = Math.min(1, Math.max(0, on * 1.6 - (i % 7) * 0.09)); this.bars.setColorAt(i, c.copy(b).multiplyScalar(lag * lag)); }); this.bars.instanceColor.needsUpdate = true; }
  }
}
