import fs from 'node:fs';
import { buildHuman } from '../app/js/human.js';
const buf = fs.readFileSync('app/assets/human.bin'), ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), dv = new DataView(ab);
const jl = dv.getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, jl)).trim()); let o = 8 + jl; const nv = head.nv;
const pos = new Float32Array(ab, o, nv * 3); o += nv * 12; const SI = new Uint8Array(ab, o, nv * 4); o += nv * 4; const SW = new Uint8Array(ab, o, nv * 4);
const h = buildHuman(), mb = h.mb; const sc = h.scratch; sc.q.set(head.qBind); sc.fk(); const Rb = Float64Array.from(sc.R), ob = Float64Array.from(sc.o);
mb.fk(); const R = mb.R, O = mb.o; let bad = 0, maxd = 0; const hist = {};
for (let j = 0; j < nv; j++) {
  const p = [pos[3 * j], pos[3 * j + 1], pos[3 * j + 2]], out = [0, 0, 0]; let ws = 0;
  for (let c = 0; c < 4; c++) { const w = SW[4 * j + c] / 255, b = SI[4 * j + c]; if (!w) continue; ws += w;
    const d = [p[0] - ob[3 * b], p[1] - ob[3 * b + 1], p[2] - ob[3 * b + 2]], k = 9 * b, l = [Rb[k] * d[0] + Rb[k + 3] * d[1] + Rb[k + 6] * d[2], Rb[k + 1] * d[0] + Rb[k + 4] * d[1] + Rb[k + 7] * d[2], Rb[k + 2] * d[0] + Rb[k + 5] * d[1] + Rb[k + 8] * d[2]];
    for (let a = 0; a < 3; a++) out[a] += w * (O[3 * b + a] + R[k + 3 * a] * l[0] + R[k + 3 * a + 1] * l[1] + R[k + 3 * a + 2] * l[2]); }
  if (Math.abs(ws - 1) > 0.01 || out[1] > 2.0 || out[1] < -0.05 || Math.abs(out[0]) > 0.6) { bad++; if (bad < 8) console.log('bad', j, 'ws', ws.toFixed(3), 'bind', p.map((v) => v.toFixed(3)), 'out', out.map((v) => v.toFixed(3)), [...SI.subarray(4 * j, 4 * j + 4)], [...SW.subarray(4 * j, 4 * j + 4)]); }
  for (let c = 0; c < 4; c++) if (SW[4 * j + c]) hist[SI[4 * j + c]] = (hist[SI[4 * j + c]] || 0) + 1;
}
console.log('bad', bad, 'of', nv, 'bodies used', JSON.stringify(hist));
