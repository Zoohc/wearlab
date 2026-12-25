// build.mjs — 앱을 하나의 스크립트로 묶어 dist/ 에 정적 사이트를 만든다.  node build.mjs [--dev]
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const root = path.dirname(new URL(import.meta.url).pathname), src = path.join(root, 'app'), out = path.join(root, 'dist'), dev = process.argv.includes('--dev');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'assets'), { recursive: true });
// 원본 내용으로 버전 꼬리표를 만든다(새 배포가 바로 반영되고, 보관된 옛 파일과 섞이지 않게)
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])).sort();
const hsh = crypto.createHash('sha1'); for (const f of walk(src)) { hsh.update(f.slice(src.length)); hsh.update(fs.readFileSync(f)); }
const ver = hsh.digest('hex').slice(0, 10);
await build({ entryPoints: [path.join(src, 'js/main.js')], bundle: true, format: 'esm', minify: !dev, sourcemap: dev ? 'inline' : false, target: ['es2020', 'safari15'], outfile: path.join(out, 'app.js'), legalComments: 'none', logLevel: 'warning', define: { __WL_VER__: JSON.stringify(ver) } });
const copy = (a, b = a) => fs.copyFileSync(path.join(src, a), path.join(out, b));
copy('css/app.css', 'app.css');
for (const f of fs.readdirSync(path.join(src, 'assets'))) copy('assets/' + f);
for (const f of ['guide.html', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png']) if (fs.existsSync(path.join(src, f))) copy(f);
const files = ['app.js', 'app.css', ...fs.readdirSync(path.join(out, 'assets')).map((f) => 'assets/' + f)];
let html = fs.readFileSync(path.join(src, 'index.html'), 'utf8').replace('css/app.css', 'app.css?v=' + ver).replace('js/main.js', 'app.js?v=' + ver);
fs.writeFileSync(path.join(out, 'index.html'), html);
if (fs.existsSync(path.join(src, 'sw.js'))) fs.writeFileSync(path.join(out, 'sw.js'), fs.readFileSync(path.join(src, 'sw.js'), 'utf8').replaceAll('__VER__', ver));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
const size = (f) => (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + ' KB';
console.log('built', ver, files.map((f) => f + ' ' + size(f)).join(', '));
