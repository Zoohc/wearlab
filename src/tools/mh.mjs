// mh.mjs — MakeHuman(CC0) 기본 메시·골격·가중치 읽기. 경로는 인자로 받는다.
import fs from 'node:fs';
import path from 'node:path';

export function loadObj(file) {
  const V = [], groups = new Map(); let cur = null;
  for (const ln of fs.readFileSync(file, 'utf8').split('\n')) {
    if (ln.startsWith('v ')) { const p = ln.split(/\s+/); V.push(+p[1], +p[2], +p[3]); }
    else if (ln.startsWith('g ')) { const nm = ln.slice(2).trim(); if (!groups.has(nm)) groups.set(nm, []); cur = groups.get(nm); }
    else if (ln.startsWith('f ')) { const p = ln.trim().split(/\s+/).slice(1).map((s) => parseInt(s, 10) - 1); cur.push(p); }
  }
  return { V: Float64Array.from(V), groups };
}
export function applyTarget(V, file, w) {
  if (!w) return;
  for (const ln of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!ln || ln[0] === '#') continue; const p = ln.trim().split(/\s+/); if (p.length < 4) continue;
    const i = +p[0] * 3; V[i] += w * +p[1]; V[i + 1] += w * +p[2]; V[i + 2] += w * +p[3];
  }
}
export function loadSkel(dir) {
  const sk = JSON.parse(fs.readFileSync(path.join(dir, 'default.mhskel'), 'utf8'));
  const wt = JSON.parse(fs.readFileSync(path.join(dir, 'default_weights.mhw'), 'utf8')).weights;
  return { bones: sk.bones, joints: sk.joints, weights: wt };
}
export function jointPos(V, idx) { const o = [0, 0, 0]; for (const i of idx) { o[0] += V[3 * i]; o[1] += V[3 * i + 1]; o[2] += V[3 * i + 2]; } return o.map((v) => v / idx.length); }
