// dom.js — 작은 DOM 도우미
export const h = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
export const $ = (s) => document.querySelector(s);
const fmtNum = (v, p) => { if (p.log) return v >= 1e6 ? (v / 1e6).toPrecision(3) + 'M' : v >= 1000 ? (v / 1000).toPrecision(3) + 'k' : String(+v.toPrecision(3)); const d = p.step && p.step < 1 ? (String(p.step).split('.')[1] || '').length : 0; return Number(v).toFixed(d); };

/** 조절값 한 줄(슬라이더/스위치/선택). get/set 으로 값에 접근 */
export function paramRow(p, get, set) {
  if (p.opts) return h('label', { class: 'sl' }, h('span', {}, p.label), h('select', { id: 'p-' + p.uid, onchange: (e) => { const o = p.opts[e.target.selectedIndex]; set(o[0]); } }, p.opts.map((o) => h('option', { selected: o[0] === get() }, o[1]))), h('span', {}));
  if (p.toggle) { const b = h('button', { class: 'tog' + (get() ? ' on' : ''), role: 'switch', 'aria-checked': get() ? 'true' : 'false', 'aria-label': p.label, onclick: () => { const v = get() ? 0 : 1; set(v); b.classList.toggle('on', !!v); b.setAttribute('aria-checked', v ? 'true' : 'false'); } }); return h('div', { class: 'sl' }, h('span', {}, p.label), h('span', {}), h('span', { style: 'justify-self:end' }, b)); }
  const toS = (v) => (p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) * 1000 : v), fromS = (s) => (p.log ? +(p.min * Math.pow(p.max / p.min, s / 1000)).toPrecision(3) : +s);
  const out = h('output', {}, fmtNum(get(), p) + (p.unit ? ' ' + p.unit : ''));
  const inp = h('input', { type: 'range', id: 'p-' + p.uid, min: p.log ? 0 : p.min, max: p.log ? 1000 : p.max, step: p.log ? 1 : p.step || 1, value: toS(get()), 'aria-label': p.label, oninput: (e) => { const v = fromS(e.target.value); set(v); out.textContent = fmtNum(v, p) + (p.unit ? ' ' + p.unit : ''); } });
  return h('label', { class: 'sl' }, h('span', {}, p.label), inp, out);
}

