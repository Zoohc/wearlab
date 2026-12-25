// main.js — 시작점: 월드·그래픽·UI 를 만들고 1 ms 물리 스텝을 화면 프레임에 맞춰 돌린다.
import { World } from './world.js';
import { buildHuman } from './human.js';
import { buildDog, buildFrog } from './animals.js';
import { buildFlytrap, buildMimosa, buildTomato } from './plants.js';
import { Gfx } from './gfx.js';
import { UI } from './ui.js';

const KEY = 'wearlab.v2';
const boot = document.getElementById('boot'), bootMsg = document.getElementById('boot-msg');
const fail = (msg) => { boot.classList.add('err'); bootMsg.textContent = msg; };

function start() {
  const world = new World();
  for (const b of [buildHuman, buildDog, buildFrog, buildFlytrap, buildMimosa, buildTomato]) world.addSubject(b());
  world.running = true; world.speed = 1;

  // 저장된 상태 복원: 브라우저 저장소 → 첫 실행 기본값
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { saved = null; }
  if (saved && saved.build) { try { world.load(saved.build); } catch (e) { console.warn('저장된 빌드를 읽지 못함', e); } }
  else world.subjects.get('human').setScenario('curl', { load: 6, tempo: 3 });

  const canvas = document.getElementById('view');
  let gfx;
  try { gfx = new Gfx(canvas, world); } catch (e) { console.error(e); return fail('이 브라우저에서 3D(WebGL)를 시작하지 못했습니다.'); }
  const pref = (saved && saved.ui) || {};
  if (pref.auto === false) { gfx.auto = false; gfx.setTier(pref.tier ?? gfx.tier); }
  if (pref.view) gfx.setViewMode(pref.view);
  const cap0 = pref.cap30 ?? !!(gfx.net && gfx.net.save); // 데이터 절약 모드면 절전(30 fps)으로 시작

  let saveT = 0;
  const snapshot = () => ({ build: world.serialize(), ui: { auto: gfx.auto, tier: gfx.tier, view: gfx.viewMode, cap30: app.cap30, tab: ui ? ui.tab : 'exp' } });
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(snapshot())); } catch (_) { /* 저장소를 못 쓰는 환경: 그냥 넘어간다 */ } };
  const app = {
    get running() { return world.running; }, set running(v) { world.running = v; },
    get speed() { return world.speed; }, set speed(v) { world.speed = v; },
    rtf: 1, cap30: cap0,
    // 파일 저장: 브라우저 내려받기(아이폰에서는 공유 시트로 열린다)
    downloads: { save({ filename, data }) { return new Promise((res) => { const url = URL.createObjectURL(new Blob([data], { type: /\.json$/.test(filename) ? 'application/json' : 'text/csv' })), a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => { URL.revokeObjectURL(url); res(); }, 400); }); } },
    changed() { clearTimeout(saveT); saveT = setTimeout(save, 700); },
    resetAll() {
      for (const [id, s] of world.subjects) world.loadBuild(id, { scenario: s.scenarios[0].id, devices: [], wires: [] }, false);
      world.setActive('human'); world.subjects.get('human').setScenario('curl', { load: 6, tempo: 3 });
      try { localStorage.removeItem(KEY); } catch (_) { /* 없음 */ }
      ui.stopTutorial(); ui._subjBtn(); ui.board.reset(); ui.codePane.sync(); ui.measure.reset(); ui.model.reset(); document.getElementById('modal').classList.remove('open'); ui.setTab('exp');
    },
  };
  let ui = null;
  ui = new UI(world, gfx, app);
  ui.model.reset();   // 저장된 기구가 평지(조립대)에만 있으면 모델 탭도 평지에서 시작한다
  if (pref.tab && pref.tab !== 'exp') ui.setTab(pref.tab);
  ui.board.reset();
  addEventListener('pagehide', save); document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  // ---- 주 루프: 화면 한 프레임마다 지난 시간만큼 1 ms 스텝을 돌린다. 예산을 넘기면 남은 스텝을 버려 화면이 멈추지 않게 한다.
  let last = performance.now(), acc = 0, done = 0, want = 0, first = true;
  let skip = false;
  const frame = (t) => {
    if (app.cap30 && (skip = !skip)) return; // 절전: 화면은 한 프레임 걸러 그리고, 물리는 지난 시간만큼 그대로 돌린다
    const dt = Math.min(100, Math.max(0, t - last)); last = t;
    if (world.running) {
      acc += dt * world.speed; want += dt * world.speed;
      const t0 = performance.now(), budget = Math.max(6, Math.min(dt, 34) * 0.6); let n = 0;
      while (acc >= 1) { world.step(); acc -= 1; n++; if ((n & 3) === 0 && performance.now() - t0 > budget) break; }
      if (acc > 1) acc = 0;
      done += n; if (want > 600) { app.rtf = done / want; done = 0; want = 0; }
    } else app.rtf = 1;
    gfx.frame(dt || 16); ui.frame();
    if (first) { first = false; boot.style.opacity = '0'; boot.style.pointerEvents = 'none'; setTimeout(() => boot.remove(), 450); }
  };
  window.__wl = { world, gfx, ui, app, sim(n) { for (let i = 0; i < n; i++) world.step(); }, render() { gfx.frame(16); ui.frame(); ui.tick(); } };
  const paused = location.search.includes('paused');
  const loop = (t) => { try { frame(t); } catch (e) { console.error(e); world.running = false; fail('실행 중 오류: ' + (e && e.message ? e.message : e)); document.body.append(boot); boot.style.opacity = '1'; return; } requestAnimationFrame(loop); };
  // 사람 메시를 받은 뒤 첫 장면을 그린다(최대 6초 기다리고, 못 받으면 대체 형상으로 시작)
  Promise.race([gfx.ready, new Promise((r) => setTimeout(r, 6000))]).then(() => { window.__wl.ready = true; if (paused) frame(performance.now()); else requestAnimationFrame(loop); });
}

// 시작 화면이 먼저 그려지도록 두 프레임 뒤에 무거운 초기화를 시작한다
let begun = false;
const go = () => { if (begun) return; begun = true; try { start(); } catch (e) { console.error(e); fail('시작하지 못했습니다: ' + (e && e.message ? e.message : e)); } };
requestAnimationFrame(() => requestAnimationFrame(go));
setTimeout(go, 400); // 화면이 가려져 프레임이 돌지 않는 경우에도 시작은 한다
if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
