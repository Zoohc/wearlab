// 배선을 한 가닥씩, 임의 순서로 이어 가는 동안(시뮬레이션은 계속 도는 중) 어떤 중간 상태에서도
// 멀쩡한 회로의 부품이 거짓으로 손상되지 않는지 확인한다.
import { World } from '../app/js/world.js';
import { buildHuman } from '../app/js/human.js';
import { buildDog, buildFrog } from '../app/js/animals.js';
import { buildFlytrap, buildMimosa, buildTomato } from '../app/js/plants.js';
import { EXAMPLES } from '../app/js/examples.js';
let seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let fails = 0;
for (const ex of EXAMPLES) {
  let bad = null, maxV = 0;
  for (let trial = 0; trial < 6 && !bad; trial++) {
    const w = new World(); for (const b of [buildHuman, buildDog, buildFrog, buildFlytrap, buildMimosa, buildTomato]) w.addSubject(b());
    w.setActive(ex.subject);
    w.loadBuild(ex.subject, { ...ex.build, wires: [] }, true);
    const order = shuffle(ex.build.wires);
    const check = (label) => {
      for (const d of w.build.devices) { if (d.fault) return `${label}: ${d.id} ${d.fault}`; if (d.type === 'mcu' && [...d.s.dead].some(Boolean)) return `${label}: ${d.id} 핀 손상`; }
      for (let i = 0; i < w.ck.n; i++) { const v = Math.abs(w.ck.x[i]); if (!(v < 1e4)) return `${label}: 노드 ${w.ck.names[i]} 전압 ${w.ck.x[i]}`; if (v > maxV) maxV = v; }
      return null;
    };
    for (let i = 0; i < 150 && !bad; i++) { w.step(); bad = check('배선 전'); }
    for (let k = 0; k < order.length && !bad; k++) {
      w.addWire(order[k].a, order[k].b);
      for (let i = 0; i < 150 && !bad; i++) { w.step(); bad = check(`시도 ${trial}, ${k + 1}번째 선 ${order[k].a}↔${order[k].b} (앞선 순서: ${order.slice(0, k).map((x) => x.a + '↔' + x.b).join(', ')})`); }
    }
    // 다 이은 뒤 한동안 더 돌려도 멀쩡해야 하고, 한 가닥씩 다시 떼어도 멀쩡해야 한다
    for (let i = 0; i < 1500 && !bad; i++) { w.step(); bad = check('완성 후'); }
    for (const wr of shuffle(w.build.wires.slice())) { if (bad) break; w.removeWire(wr); for (let i = 0; i < 120 && !bad; i++) { w.step(); bad = check(`선 제거 ${wr.a}↔${wr.b}`); } }
  }
  console.log((bad ? 'FAIL ' : 'PASS ') + ex.id + ' 임의 순서 배선·해체 6회' + (bad ? '  ' + bad : `  (최대 노드 전압 ${maxV.toFixed(1)} V)`)); if (bad) fails++;
}
process.exit(fails ? 1 : 0);
