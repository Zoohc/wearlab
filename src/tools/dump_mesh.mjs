import fs from 'node:fs';
import { loadObj, applyTarget, loadSkel, jointPos } from './mh.mjs';
const SRC = process.argv[2], OUT = process.argv[3], T = SRC + '/mh/makehuman/data/targets/macrodetails/';
const { V, groups } = loadObj(SRC + '/base.obj');
applyTarget(V, T + 'universal-male-young-averagemuscle-averageweight.target', 1);
for (const r of ['caucasian', 'asian', 'african']) applyTarget(V, T + r + '-male-young.target', 1 / 3);
const sk = loadSkel(SRC); const J = {};
for (const [b, B] of Object.entries(sk.bones)) J[b] = { h: jointPos(V, sk.joints[B.head]), t: jointPos(V, sk.joints[B.tail]), p: B.parent };
fs.writeFileSync(OUT, JSON.stringify({ V: Array.from(V.subarray(0, 13380 * 3)).map((v) => +v.toFixed(4)), J }));
