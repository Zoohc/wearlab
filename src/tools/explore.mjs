import { loadObj, applyTarget, loadSkel, jointPos } from './mh.mjs';
const SRC = process.argv[2], T = SRC + '/mh/makehuman/data/targets/macrodetails/';
const { V, groups } = loadObj(SRC + '/base.obj');
for (const [g, f] of groups) { if (g.startsWith('joint-')) continue; let lo = 1e9, hi = -1; for (const q of f) for (const i of q) { lo = Math.min(lo, i); hi = Math.max(hi, i); } console.log(g, f.length, lo, hi); }
applyTarget(V, T + 'universal-male-young-averagemuscle-averageweight.target', 1);
for (const r of ['caucasian', 'asian', 'african']) applyTarget(V, T + r + '-male-young.target', 1 / 3);
const body = groups.get('body'); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
for (const q of body) for (const i of q) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], V[3 * i + k]); hi[k] = Math.max(hi[k], V[3 * i + k]); }
console.log('bbox', lo.map((v) => v.toFixed(3)), hi.map((v) => v.toFixed(3)));
const sk = loadSkel(SRC);
const show = ['root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01', 'neck01', 'neck02', 'neck03', 'head', 'clavicle.L', 'shoulder01.L', 'upperarm01.L', 'upperarm02.L', 'lowerarm01.L', 'lowerarm02.L', 'wrist.L', 'finger3-1.L', 'pelvis.L', 'upperleg01.L', 'upperleg02.L', 'lowerleg01.L', 'lowerleg02.L', 'foot.L', 'toe1-1.L', 'upperarm01.R', 'upperleg01.R'];
for (const b of show) { const B = sk.bones[b]; if (!B) { console.log(b, 'missing'); continue; } const h = jointPos(V, sk.joints[B.head]), t = jointPos(V, sk.joints[B.tail]); console.log(b.padEnd(14), 'parent', String(B.parent).padEnd(13), 'head', h.map((v) => v.toFixed(3)).join(' '), ' tail', t.map((v) => v.toFixed(3)).join(' ')); }
