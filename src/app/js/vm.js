// vm.js — 아두이노 C++ 서브셋 컴파일러 + 바이트코드 가상 머신
//  eval/new Function 을 쓰지 않는다(콘텐츠 보안 정책과 무관하게 동작). delay() 로 멈췄다 이어가는 실행,
//  명령어당 실행 시간 회계(분석 가능한 루프 주기), 정수 나눗셈·형 변환 등 C 의미를 따른다.
//  지원: 전역/지역 변수, 1·2차원 배열, 함수(재귀), if/else, for, while, do-while, switch, break/continue/return,
//        모든 C 연산자, 형 변환, #define(값 치환), Serial, Servo, MPU6050.  미지원: 포인터, struct/class 정의, 인터럽트.

export class CompileError extends Error { constructor(msg, line) { super(msg); this.line = line; } }
export class RuntimeError extends Error { constructor(msg, line) { super(msg); this.line = line; } }

// ---------------------------------------------------------------- 어휘 분석
const PUNCT = ['>>=', '<<=', '++', '--', '->', '&&', '||', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', '::',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '~', '&', '|', '^', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}'];
function lex(src) {
  src = src.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/\r/g, '');
  const toks = [], macros = new Map();
  let i = 0, line = 1; const n = src.length;
  const err = (m) => { throw new CompileError(m, line); };
  const push = (t, v) => { if (t === 'id' && macros.has(v)) { for (const m of macros.get(v)) toks.push({ t: m.t, v: m.v, line }); } else toks.push({ t, v, line }); };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; } i += 2; continue; }
    if (c === '#') {
      let j = i; while (j < n && src[j] !== '\n') j++;
      const text = src.slice(i, j).trim(); i = j;
      const m = /^#\s*define\s+([A-Za-z_]\w*)(\(?)\s*(.*)$/.exec(text);
      if (m) { if (m[2] === '(') err('함수형 매크로(#define F(x))는 지원하지 않습니다. 함수로 바꿔 주세요.'); const sub = lex(m[3].replace(/\/\/.*$/, '')); macros.set(m[1], sub.toks); }
      continue; // #include 등은 무시
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i, isF = false, v;
      if (c === '0' && /[xX]/.test(src[i + 1] || '')) { j = i + 2; while (/[0-9a-fA-F]/.test(src[j] || '')) j++; v = parseInt(src.slice(i + 2, j), 16); }
      else if (c === '0' && /[bB]/.test(src[i + 1] || '')) { j = i + 2; while (/[01]/.test(src[j] || '')) j++; v = parseInt(src.slice(i + 2, j), 2); }
      else {
        while (/[0-9]/.test(src[j] || '')) j++;
        if (src[j] === '.') { isF = true; j++; while (/[0-9]/.test(src[j] || '')) j++; }
        if (/[eE]/.test(src[j] || '') && /[-+0-9]/.test(src[j + 1] || '')) { isF = true; j += 2; while (/[0-9]/.test(src[j] || '')) j++; }
        v = parseFloat(src.slice(i, j));
      }
      while (/[fFuUlL]/.test(src[j] || '')) { if (/[fF]/.test(src[j])) isF = true; j++; }
      toks.push({ t: 'num', v, f: isF, line }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (/\w/.test(src[j] || '')) j++; push('id', src.slice(i, j)); i = j; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') { const e = src[j + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === '0' ? '\0' : e; j += 2; }
        else { if (src[j] === '\n') err('문자열이 닫히지 않았습니다'); s += src[j++]; }
      }
      if (j >= n) err('문자열이 닫히지 않았습니다');
      if (c === '"') toks.push({ t: 'str', v: s, line }); else toks.push({ t: 'num', v: s.charCodeAt(0) || 0, f: false, line });
      i = j + 1; continue;
    }
    let hit = null;
    for (const p of PUNCT) if (src.startsWith(p, i)) { hit = p; break; }
    if (!hit) err(`알 수 없는 문자 '${c}'`);
    toks.push({ t: 'p', v: hit, line }); i += hit.length;
  }
  return { toks, macros };
}

// ---------------------------------------------------------------- 명령어
export const OP = {};
['CONST', 'LOADG', 'STOREG', 'LOADL', 'STOREL', 'ALOAD', 'ASTORE', 'AINC', 'POP', 'DUP', 'DUP2', 'ADD', 'SUB', 'MUL', 'DIV', 'IDIV', 'MOD', 'NEG', 'NOT', 'BNOT',
  'BAND', 'BOR', 'BXOR', 'SHL', 'SHR', 'LT', 'LE', 'GT', 'GE', 'EQ', 'NE', 'JMP', 'JZ', 'JNZ', 'CALL', 'RET', 'CALLB', 'CALLM', 'CONV', 'NEWARR', 'NEWARRI', 'NEWOBJ', 'ALEN', 'JZK', 'JNZK'].forEach((k, i) => (OP[k] = i));
const CONVK = { int: 1, uint: 2, u8: 3, i8: 4, u16: 5, i16: 6, float: 7, bool: 8, str: 9 };
const SIZE = { int: 4, uint: 4, u8: 1, i8: 1, u16: 2, i16: 2, float: 4, bool: 1 };
const TYPEWORDS = new Set(['void', 'int', 'long', 'short', 'char', 'byte', 'bool', 'boolean', 'float', 'double', 'unsigned', 'signed', 'uint8_t', 'int8_t', 'uint16_t', 'int16_t', 'uint32_t', 'int32_t', 'size_t', 'word', 'String', 'const', 'static', 'volatile', 'auto']);
const CLASSES = new Set(['Servo', 'MPU6050']);
const CONSTS = { HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, LED_BUILTIN: 13, A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19, SDA: 18, SCL: 19, PI: Math.PI, TWO_PI: 2 * Math.PI, HALF_PI: Math.PI / 2, DEG_TO_RAD: Math.PI / 180, RAD_TO_DEG: 180 / Math.PI, true: 1, false: 0, NULL: 0, DEC: 10, HEX: 16, BIN: 2 };
const isInt = (t) => t !== 'float' && t !== 'str' && t !== 'obj' && t !== 'void';

// 내장 함수: [반환형, 실행 시간(µs)]
const BUILTIN = {
  pinMode: ['void', 6], digitalWrite: ['void', 5], digitalRead: ['int', 5], analogRead: ['int', 112], analogWrite: ['void', 8], analogReference: ['void', 1],
  delay: ['void', 0], delayMicroseconds: ['void', 0], millis: ['uint', 2], micros: ['uint', 2],
  map: ['int', 6], constrain: ['arg', 2], min: ['arg', 1], max: ['arg', 1], abs: ['arg', 1], sq: ['arg', 1], sqrt: ['float', 30], pow: ['float', 60], sin: ['float', 60], cos: ['float', 60], tan: ['float', 70],
  atan: ['float', 70], atan2: ['float', 90], asin: ['float', 80], acos: ['float', 80], exp: ['float', 60], log: ['float', 60], log10: ['float', 60], floor: ['float', 5], ceil: ['float', 5], round: ['int', 5], fabs: ['float', 1], fmod: ['float', 20],
  random: ['int', 40], randomSeed: ['void', 2], tone: ['void', 10], noTone: ['void', 5], isnan: ['bool', 2], bitRead: ['int', 2], lowByte: ['int', 1], highByte: ['int', 1],
};
const BNAMES = Object.keys(BUILTIN);

// ---------------------------------------------------------------- 컴파일러
export function compile(src) {
  const { toks } = lex(src);
  let p = 0;
  const code = [], lines = [], consts = [], cmap = new Map();
  const globals = new Map(); let nGlobals = 0;
  const fns = new Map(), fnList = [];
  const init = []; // 전역 초기화 코드(나중에 본문 앞에 붙인다)
  let out = code, outLines = lines;
  let fn = null, scopes = [], loops = [];
  const cur = () => toks[p] || { t: 'eof', v: '', line: toks.length ? toks[toks.length - 1].line : 1 };
  const err = (m, tk) => { throw new CompileError(m, (tk || cur()).line); };
  const is = (v) => cur().t === 'p' && cur().v === v;
  const isId = (v) => cur().t === 'id' && cur().v === v;
  const eat = (v) => { if (is(v)) { p++; return true; } return false; };
  const need = (v) => { if (!eat(v)) err(`'${v}' 가 필요한데 '${cur().v}' 가 나왔습니다`); };
  const emit = (op, a = 0, b = 0) => { out.push(op, a, b); outLines.push(cur().line); return out.length - 3; };
  const K = (v) => { const key = typeof v + ':' + v; let i = cmap.get(key); if (i === undefined) { i = consts.length; consts.push(v); cmap.set(key, i); } return i; };
  const here = () => out.length;
  const patch = (at, target) => { out[at + 1] = target; };

  // ---- 형
  function isTypeStart() { const c = cur(); return c.t === 'id' && (TYPEWORDS.has(c.v) || CLASSES.has(c.v)); }
  function parseType() {
    let base = null, uns = false, isStatic = false, isConst = false, longs = 0, cls = null, any = false;
    for (;;) {
      const c = cur(); if (c.t !== 'id') break;
      const w = c.v;
      if (CLASSES.has(w)) { cls = w; base = 'obj'; p++; any = true; break; }
      if (!TYPEWORDS.has(w)) break;
      p++; any = true;
      if (w === 'const') isConst = true; else if (w === 'static') isStatic = true; else if (w === 'volatile' || w === 'signed' || w === 'auto') { /* 무시 */ }
      else if (w === 'unsigned') uns = true; else if (w === 'long') longs++;
      else base = { void: 'void', int: 'int', short: 'i16', char: 'i8', byte: 'u8', bool: 'bool', boolean: 'bool', float: 'float', double: 'float', uint8_t: 'u8', int8_t: 'i8', uint16_t: 'u16', int16_t: 'i16', uint32_t: 'uint', int32_t: 'int', size_t: 'uint', word: 'u16', String: 'str' }[w];
    }
    if (!any) err('형 이름이 필요합니다');
    if (!base) base = 'int';
    if (uns) base = base === 'int' ? 'uint' : base === 'i16' ? 'u16' : base === 'i8' ? 'u8' : base;
    if (is('*')) err('포인터는 지원하지 않습니다. 배열이나 전역 변수를 쓰세요.');
    eat('&');
    return { type: base, cls, isStatic, isConst };
  }
  const conv = (t) => { if (CONVK[t] && t !== 'float') emit(OP.CONV, CONVK[t]); else if (t === 'float') { /* 숫자는 이미 실수 */ } };
  const promote = (a, b) => (a === 'str' || b === 'str' ? 'str' : a === 'float' || b === 'float' ? 'float' : a === 'uint' || b === 'uint' ? 'uint' : 'int');

  // ---- 기호
  function lookup(name) {
    for (let i = scopes.length - 1; i >= 0; i--) { const s = scopes[i].get(name); if (s) return s; }
    return globals.get(name) || null;
  }
  function declare(name, info, tk) {
    if (fn && !info.forceGlobal) {
      const sc = scopes[scopes.length - 1]; if (sc.has(name)) err(`'${name}' 이(가) 이미 선언되어 있습니다`, tk);
      const s = { kind: 'l', idx: fn.nlocals++, ...info }; sc.set(name, s); return s;
    }
    if (globals.has(name) && !info.forceGlobal) err(`'${name}' 이(가) 이미 선언되어 있습니다`, tk);
    const s = { kind: 'g', idx: nGlobals++, ...info }; globals.set(info.alias || name, s); return s;
  }
  const load = (s) => emit(s.kind === 'g' ? OP.LOADG : OP.LOADL, s.idx);
  const store = (s) => emit(s.kind === 'g' ? OP.STOREG : OP.STOREL, s.idx);

  // ---- 식
  /** 좌변값이면 스택에 값을 올린다 */
  function rv(d) {
    if (d.lv === 'var') load(d.sym); else if (d.lv === 'elem') emit(OP.ALOAD);
    return { type: d.type, sym: d.lv ? undefined : d.sym, arr: d.arr, elem: d.elem, cls: d.cls };
  }
  function parseExpr() { let d = parseAssign(); while (is(',')) { rv(d); emit(OP.POP); p++; d = parseAssign(); } return d; }
  const ASSIGN = { '=': null, '+=': 'ADD', '-=': 'SUB', '*=': 'MUL', '/=': 'DIV', '%=': 'MOD', '&=': 'BAND', '|=': 'BOR', '^=': 'BXOR', '<<=': 'SHL', '>>=': 'SHR' };
  function parseAssign() {
    const d = parseUnary();
    const c = cur();
    if (c.t === 'p' && c.v in ASSIGN) {
      if (!d.lv) err('대입의 왼쪽은 변수나 배열 원소여야 합니다');
      if (d.sym && d.sym.isConst && d.lv === 'var') err('const 변수에는 대입할 수 없습니다');
      p++;
      const op = ASSIGN[c.v];
      if (op) { if (d.lv === 'elem') { emit(OP.DUP2); emit(OP.ALOAD); } else load(d.sym); }
      const r = rv(parseAssign());
      if (op) emitBin(op, d.type, r.type);
      conv(d.type);
      if (d.lv === 'elem') emit(OP.ASTORE); else store(d.sym);
      return { type: d.type };
    }
    let l = parseBinary(d, 0);
    if (is('?')) {
      rv(l); p++;
      const jz = emit(OP.JZ, 0);
      const a = rv(parseAssign()); const jmp = emit(OP.JMP, 0);
      need(':'); patch(jz, here());
      const b = rv(parseAssign()); patch(jmp, here());
      return { type: promote(a.type, b.type) };
    }
    return l;
  }
  const BIN = { '||': [1, 'OR'], '&&': [2, 'AND'], '|': [3, 'BOR'], '^': [4, 'BXOR'], '&': [5, 'BAND'], '==': [6, 'EQ'], '!=': [6, 'NE'], '<': [7, 'LT'], '<=': [7, 'LE'], '>': [7, 'GT'], '>=': [7, 'GE'],
    '<<': [8, 'SHL'], '>>': [8, 'SHR'], '+': [9, 'ADD'], '-': [9, 'SUB'], '*': [10, 'MUL'], '/': [10, 'DIV'], '%': [10, 'MOD'] };
  function emitBin(op, lt, rt) {
    if (op === 'DIV') { if (isInt(lt) && isInt(rt)) { emit(OP.IDIV); return 'int'; } emit(OP.DIV); return 'float'; }
    emit(OP[op]);
    if (['LT', 'LE', 'GT', 'GE', 'EQ', 'NE'].includes(op)) return 'int';
    if (['BAND', 'BOR', 'BXOR', 'SHL', 'SHR', 'MOD'].includes(op)) return op === 'MOD' && (lt === 'float' || rt === 'float') ? 'float' : 'int';
    return promote(lt, rt);
  }
  function parseBinary(first, minPrec) {
    let l = first;
    for (;;) {
      const c = cur(); const b = c.t === 'p' ? BIN[c.v] : null;
      if (!b || b[0] < minPrec) return l;
      l = rv(l); p++;
      if (b[1] === 'OR' || b[1] === 'AND') {
        const j = emit(b[1] === 'OR' ? OP.JNZK : OP.JZK, 0); // 단락 평가: 결과를 남기고 점프
        emit(OP.POP);
        const r = rv(parseBinary(parseUnary(), b[0] + 1)); void r;
        emit(OP.CONV, CONVK.bool); patch(j, here());
        l = { type: 'int' };
      } else {
        const r = rv(parseBinary(parseUnary(), b[0] + 1));
        l = { type: emitBin(b[1], l.type, r.type) };
      }
    }
  }
  function parseUnary() {
    const c = cur();
    if (c.t === 'p') {
      if (c.v === '!') { p++; rv(parseUnary()); emit(OP.NOT); return { type: 'int' }; }
      if (c.v === '~') { p++; rv(parseUnary()); emit(OP.BNOT); return { type: 'int' }; }
      if (c.v === '-') { p++; const d = rv(parseUnary()); emit(OP.NEG); return { type: d.type }; }
      if (c.v === '+') { p++; return rv(parseUnary()); }
      if (c.v === '++' || c.v === '--') { p++; const d = parseUnary(); return incdec(d, c.v === '++' ? 1 : -1, false); }
      if (c.v === '&' || c.v === '*') err('포인터/주소 연산은 지원하지 않습니다');
      if (c.v === '(' && toks[p + 1] && toks[p + 1].t === 'id' && TYPEWORDS.has(toks[p + 1].v)) {
        p++; const ty = parseType(); need(')'); const d = rv(parseUnary()); void d;
        if (ty.type === 'float') return { type: 'float' };
        conv(ty.type); return { type: ty.type };
      }
    }
    if (isId('sizeof')) {
      p++; need('(');
      if (isTypeStart()) { const ty = parseType(); emit(OP.CONST, K(SIZE[ty.type] || 4)); }
      else {
        const tk = cur(); if (tk.t !== 'id') err('sizeof 대상이 잘못되었습니다'); p++;
        const s = lookup(tk.v); if (!s) err(`'${tk.v}' 을(를) 찾을 수 없습니다`, tk);
        if (eat('[')) { let depth = 1; while (depth && p < toks.length) { if (is('[')) depth++; if (is(']')) depth--; p++; } emit(OP.CONST, K(SIZE[s.elem || s.type] || 4)); }
        else if (s.arr) { load(s); emit(OP.ALEN); emit(OP.CONST, K(SIZE[s.elem] || 4)); emit(OP.MUL); }
        else emit(OP.CONST, K(SIZE[s.type] || 4));
      }
      need(')'); return { type: 'int' };
    }
    return parsePostfix(parsePrimary());
  }
  function incdec(d, delta, post) {
    if (!d.lv) err('++/-- 는 변수에만 쓸 수 있습니다');
    if (d.lv === 'elem') { emit(OP.AINC, delta, (post ? 1 : 0) | ((CONVK[d.type] || 0) << 1)); return { type: d.type }; }
    load(d.sym); if (post) emit(OP.DUP);
    emit(OP.CONST, K(delta)); emit(OP.ADD); conv(d.type); store(d.sym); if (post) emit(OP.POP);
    return { type: d.type };
  }
  function args() { let n = 0; const types = []; if (!is(')')) { do { types.push(rv(parseAssign()).type); n++; } while (eat(',')); } need(')'); return { n, types }; }
  function parsePrimary() {
    const c = cur();
    if (c.t === 'num') { p++; emit(OP.CONST, K(c.v)); return { type: c.f ? 'float' : 'int' }; }
    if (c.t === 'str') { p++; let s = c.v; while (cur().t === 'str') { s += cur().v; p++; } emit(OP.CONST, K(s)); return { type: 'str' }; }
    if (eat('(')) { const d = rv(parseExpr()); need(')'); return d; }
    if (c.t !== 'id') err(`식이 필요한데 '${c.v}' 가 나왔습니다`);
    p++;
    const name = c.v;
    if (name === 'F' && is('(')) { p++; const d = rv(parseAssign()); need(')'); return d; }
    if ((TYPEWORDS.has(name) || name === 'String') && is('(')) { // 함수형 변환 int(x), float(x), String(x)
      p--; const ty = parseType(); need('('); const a = args();
      if (ty.type === 'str') { emit(OP.CALLB, BNAMES.length + (a.types[0] === 'float' && a.n === 1 ? 1 : 0), a.n); return { type: 'str' }; }
      if (ty.type !== 'float') conv(ty.type); return { type: ty.type };
    }
    if (is('(')) {
      p++;
      const f = fns.get(name);
      if (f) { const a = args(); if (a.n !== f.nparams) err(`함수 ${name}() 는 인자 ${f.nparams}개가 필요합니다`, c); emit(OP.CALL, f.idx, a.n); return { type: f.ret === 'void' ? 'int' : f.ret }; }
      const bi = BUILTIN[name];
      if (bi) {
        const a = args(); emit(OP.CALLB, BNAMES.indexOf(name), a.n);
        let rt = bi[0]; if (rt === 'arg') rt = a.types.reduce((x, y) => promote(x, y), 'int'); if (rt === 'void' || rt === 'bool') rt = 'int';
        return { type: rt };
      }
      if (name === 'attachInterrupt' || name === 'pulseIn') err(`${name}() 는 지원하지 않습니다`, c);
      err(`함수 '${name}' 을(를) 찾을 수 없습니다`, c);
    }
    const s = lookup(name);
    if (s) {
      if (s.arr || s.type === 'obj') { load(s); return { type: s.type, arr: s.arr, elem: s.elem, cls: s.cls, sym: s }; }
      return { type: s.type, lv: 'var', sym: s };
    }
    if (name in CONSTS) { emit(OP.CONST, K(CONSTS[name])); return { type: Number.isInteger(CONSTS[name]) ? 'int' : 'float' }; }
    if (name === 'Serial' || name === 'Wire') { emit(OP.CONST, K('@' + name)); return { type: 'obj', cls: name }; }
    err(`'${name}' 이(가) 선언되지 않았습니다`, c);
  }
  function parsePostfix(d) {
    for (;;) {
      if (is('[')) {
        if (!d.arr) err('배열이 아닌 것에 [ ] 를 썼습니다');
        p++; rv(parseExpr()); need(']');
        if (d.arr > 1) { emit(OP.ALOAD); d = { type: d.elem, arr: d.arr - 1, elem: d.elem }; }
        else d = { type: d.elem, lv: 'elem' };
      } else if (is('.')) {
        p++; const m = cur(); if (m.t !== 'id') err('멤버 이름이 필요합니다'); p++;
        if (d.type !== 'obj') err(`'.${m.v}' 를 쓸 수 없는 값입니다`, m);
        if (d.type === 'str') err('String 메서드는 지원하지 않습니다', m);
        need('('); const a = args();
        const isPrint = d.cls === 'Serial' && (m.v === 'print' || m.v === 'println');
        if (isPrint && a.n === 1 && a.types[0] === 'float') { emit(OP.CONST, K(2)); a.n = 2; }
        emit(OP.CALLM, K(m.v), a.n);
        const mt = METHOD_RET[m.v]; d = { type: mt || 'int' };
      } else if (is('++') || is('--')) { const delta = is('++') ? 1 : -1; p++; d = incdec(d, delta, true); }
      else return d;
    }
  }

  // ---- 선언
  function declarators(ty, tk0) {
    do {
      const tk = cur(); if (tk.t !== 'id') err('변수 이름이 필요합니다'); p++;
      const dims = [];
      while (eat('[')) { if (is(']')) dims.push(-1); else { const c = cur(); if (c.t !== 'num') err('배열 크기는 숫자 상수여야 합니다'); dims.push(c.v | 0); p++; } need(']'); }
      const toInit = fn && ty.isStatic; // 함수 안 static → 전역으로 올린다
      const savedOut = out, savedLines = outLines;
      const info = { type: ty.type, cls: ty.cls, isConst: ty.isConst, arr: dims.length || 0, elem: dims.length ? ty.type : undefined };
      if (dims.length) info.type = 'arr';
      let s;
      if (toInit) { s = declare(tk.v, { ...info, forceGlobal: true, alias: `${fn.name}::${tk.v}::${nGlobals}` }, tk); scopes[scopes.length - 1].set(tk.v, s); out = init; outLines = initLines; }
      else { s = declare(tk.v, info, tk); if (!fn) { out = init; outLines = initLines; } }
      if (ty.type === 'obj' && !dims.length) {
        let n = 0; if (eat('(')) n = args().n;
        emit(OP.NEWOBJ, K(ty.cls), n); store(s); emit(OP.POP);
      } else if (dims.length) {
        if (eat('=')) {
          if (cur().t === 'str' && dims.length === 1) { const str = cur().v; p++; for (const ch of str) emit(OP.CONST, K(ch.charCodeAt(0))); emit(OP.CONST, K(0)); emit(OP.NEWARRI, str.length + 1, dims[0] > 0 ? dims[0] : 0); }
          else if (dims.length === 1) { need('{'); let n = 0; if (!is('}')) { do { if (is('}')) break; rv(parseAssign()); conv(ty.type); n++; } while (eat(',')); } need('}'); emit(OP.NEWARRI, n, dims[0] > 0 ? dims[0] : 0); }
          else { need('{'); let rows = 0; do { if (is('}')) break; need('{'); let n = 0; if (!is('}')) { do { if (is('}')) break; rv(parseAssign()); conv(ty.type); n++; } while (eat(',')); } need('}'); emit(OP.NEWARRI, n, dims[1] > 0 ? dims[1] : 0); rows++; } while (eat(',')); need('}'); emit(OP.NEWARRI, rows, dims[0] > 0 ? dims[0] : 0); }
        } else {
          if (dims.some((d) => d <= 0)) err('배열 크기를 지정해야 합니다', tk);
          emit(OP.NEWARR, dims[0], dims.length > 1 ? dims[1] : 0);
        }
        store(s); emit(OP.POP);
      } else {
        if (eat('=')) { rv(parseAssign()); conv(ty.type); }
        else emit(OP.CONST, K(ty.type === 'str' ? '' : 0));
        store(s); emit(OP.POP);
      }
      out = savedOut; outLines = savedLines;
    } while (eat(','));
    need(';');
  }
  const initLines = [];

  // ---- 문
  function block() { need('{'); scopes.push(new Map()); while (!is('}')) { if (cur().t === 'eof') err("'}' 가 빠졌습니다"); statement(); } p++; scopes.pop(); }
  function statement() {
    const c = cur();
    if (is('{')) return block();
    if (eat(';')) return;
    if (c.t === 'id') {
      switch (c.v) {
        case 'if': {
          p++; need('('); rv(parseExpr()); need(')');
          const jz = emit(OP.JZ, 0); statement();
          if (isId('else')) { p++; const j = emit(OP.JMP, 0); patch(jz, here()); statement(); patch(j, here()); } else patch(jz, here());
          return;
        }
        case 'while': {
          p++; const top = here(); need('('); rv(parseExpr()); need(')');
          const jz = emit(OP.JZ, 0); loops.push({ brk: [], cont: [] }); statement();
          const L = loops.pop(); for (const k of L.cont) patch(k, top); emit(OP.JMP, top); patch(jz, here()); for (const k of L.brk) patch(k, here());
          return;
        }
        case 'do': {
          p++; const top = here(); loops.push({ brk: [], cont: [] }); statement();
          if (!isId('while')) err("do 뒤에 while 이 필요합니다"); p++;
          const L = loops.pop(); const condAt = here(); for (const k of L.cont) patch(k, condAt);
          need('('); rv(parseExpr()); need(')'); need(';'); emit(OP.JNZ, top); for (const k of L.brk) patch(k, here());
          return;
        }
        case 'for': {
          p++; need('('); scopes.push(new Map());
          if (!eat(';')) { if (isTypeStart()) { const ty = parseType(); declarators(ty); } else { rv(parseExpr()); emit(OP.POP); need(';'); } }
          const top = here(); let jz = -1;
          if (!is(';')) { rv(parseExpr()); jz = emit(OP.JZ, 0); } need(';');
          // 증감식은 본문 뒤에 실행되어야 하므로 잠시 다른 버퍼에 컴파일해 둔다
          const savedOut = out, savedLines = outLines, inc = [], incL = [];
          out = inc; outLines = incL;
          if (!is(')')) { rv(parseExpr()); emit(OP.POP); }
          out = savedOut; outLines = savedLines; need(')');
          loops.push({ brk: [], cont: [] }); statement(); const L = loops.pop();
          const incAt = here(); for (const k of L.cont) patch(k, incAt);
          for (let i = 0; i < inc.length; i += 3) { let a = inc[i + 1]; const op = inc[i]; if (op === OP.JMP || op === OP.JZ || op === OP.JNZ || op === OP.JZK || op === OP.JNZK) a += incAt; out.push(op, a, inc[i + 2]); outLines.push(incL[i / 3]); }
          emit(OP.JMP, top); if (jz >= 0) patch(jz, here()); for (const k of L.brk) patch(k, here());
          scopes.pop(); return;
        }
        case 'switch': {
          p++; need('('); rv(parseExpr()); need(')'); need('{');
          const tmp = fn.nlocals++; emit(OP.STOREL, tmp); emit(OP.POP);
          loops.push({ brk: [], cont: null, sw: true }); scopes.push(new Map());
          let pending = emit(OP.JMP, 0), defAt = -1; // pending: 다음 비교 위치로 가야 하는 점프
          while (!is('}')) {
            if (cur().t === 'eof') err("switch 의 '}' 가 빠졌습니다");
            if (isId('case') || isId('default')) {
              const j = emit(OP.JMP, 0); // 앞 case 본문에서 흘러내려온 실행은 비교를 건너뛴다
              patch(pending, here());
              if (isId('case')) { p++; emit(OP.LOADL, tmp); rv(parseBinary(parseUnary(), 0)); need(':'); emit(OP.EQ); pending = emit(OP.JZ, 0); }
              else { p++; need(':'); pending = emit(OP.JMP, 0); defAt = here(); }
              patch(j, here());
            } else statement();
          }
          p++;
          const end = emit(OP.JMP, 0);
          patch(pending, here()); if (defAt >= 0) emit(OP.JMP, defAt);
          patch(end, here());
          const L = loops.pop(); scopes.pop(); for (const k of L.brk) patch(k, here());
          return;
        }
        case 'break': { p++; need(';'); if (!loops.length) err('break 를 쓸 수 없는 위치입니다', c); loops[loops.length - 1].brk.push(emit(OP.JMP, 0)); return; }
        case 'continue': { p++; need(';'); let i = loops.length - 1; while (i >= 0 && loops[i].sw) i--; if (i < 0) err('continue 를 쓸 수 없는 위치입니다', c); loops[i].cont.push(emit(OP.JMP, 0)); return; }
        case 'return': { p++; if (is(';')) emit(OP.CONST, K(0)); else { rv(parseExpr()); if (fn.ret !== 'void') conv(fn.ret); } need(';'); emit(OP.RET); return; }
        case 'struct': case 'class': case 'typedef': case 'enum': case 'goto': err(`'${c.v}' 는 지원하지 않습니다`);
      }
      if (isTypeStart()) { const ty = parseType(); declarators(ty); return; }
    }
    rv(parseExpr()); emit(OP.POP); need(';');
  }

  // ---- 1차 훑기: 함수 서명 수집(선언 순서와 무관하게 호출 가능)
  {
    let depth = 0;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.t === 'p' && t.v === '{') depth++; else if (t.t === 'p' && t.v === '}') depth--;
      else if (depth === 0 && t.t === 'id' && toks[i + 1] && toks[i + 1].t === 'p' && toks[i + 1].v === '(' && i > 0 && toks[i - 1].t === 'id' && (TYPEWORDS.has(toks[i - 1].v) || CLASSES.has(toks[i - 1].v))) {
        let j = i + 2, d = 1, np = 0, any = false;
        while (j < toks.length && d > 0) { const x = toks[j]; if (x.t === 'p' && x.v === '(') d++; else if (x.t === 'p' && x.v === ')') d--; else if (d === 1 && x.t === 'p' && x.v === ',') np++; else if (!(x.t === 'id' && x.v === 'void')) any = true; j++; }
        if (toks[j] && toks[j].t === 'p' && toks[j].v === '{' && !fns.has(t.v)) {
          const map = { void: 'void', float: 'float', double: 'float', String: 'str', bool: 'bool', boolean: 'bool' };
          const f = { name: t.v, idx: fnList.length, nparams: any ? np + 1 : 0, addr: -1, nlocals: 0, ret: map[toks[i - 1].v] || 'int' };
          fns.set(t.v, f); fnList.push(f);
        }
      }
    }
  }
  // ---- 본 컴파일
  while (cur().t !== 'eof') {
    if (eat(';')) continue;
    if (!isTypeStart()) err(`선언이 필요한데 '${cur().v}' 가 나왔습니다`);
    const ty = parseType();
    const nameTk = cur();
    if (nameTk.t === 'id' && toks[p + 1] && toks[p + 1].t === 'p' && toks[p + 1].v === '(' && fns.has(nameTk.v) && ty.type !== 'obj') {
      p += 2; fn = fns.get(nameTk.v); fn.addr = here(); fn.nlocals = 0; fn.ret = ty.type; scopes = [new Map()];
      if (!is(')')) {
        do {
          if (isId('void') && toks[p + 1].v === ')') { p++; break; }
          const pt = parseType(); const pn = cur(); if (pn.t !== 'id') err('매개변수 이름이 필요합니다'); p++;
          let arr = 0; while (eat('[')) { if (cur().t === 'num') p++; need(']'); arr++; }
          declare(pn.v, { type: arr ? 'arr' : pt.type, cls: pt.cls, arr, elem: arr ? pt.type : undefined }, pn);
        } while (eat(','));
      }
      need(')'); fn.nparams = fn.nlocals;
      block(); emit(OP.CONST, K(0)); emit(OP.RET);
      fn = null; scopes = [];
    } else declarators(ty);
  }
  const setup = fns.get('setup'), loop = fns.get('loop');
  if (!setup) throw new CompileError('void setup() 함수가 없습니다', 1);
  if (!loop) throw new CompileError('void loop() 함수가 없습니다', 1);
  // 시작 코드: 전역 초기화 → setup() → loop() 무한 반복
  const startAt = code.length;
  for (let i = 0; i < init.length; i += 3) { code.push(init[i], init[i + 1], init[i + 2]); lines.push(initLines[i / 3]); }
  code.push(OP.CALL, setup.idx, 0); lines.push(0); code.push(OP.POP, 0, 0); lines.push(0);
  const lp = code.length;
  code.push(OP.CALL, loop.idx, 0); lines.push(0); code.push(OP.POP, 0, 0); lines.push(0); code.push(OP.JMP, lp, 0); lines.push(0);
  return { code: Int32Array.from(code), lines, consts, fns: fnList, nGlobals, start: startAt, size: code.length / 3 };
}
const METHOD_RET = { getAccX: 'float', getAccY: 'float', getAccZ: 'float', getGyroX: 'float', getGyroY: 'float', getGyroZ: 'float', getAngleX: 'float', getAngleY: 'float', getAngleZ: 'float', getTemp: 'float', read: 'int', available: 'int', begin: 'int', attached: 'int', parseInt: 'int', parseFloat: 'float' };

// ---------------------------------------------------------------- 가상 머신
const fmt = (v, d) => (typeof v === 'string' ? v : d === undefined ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(2))) : d === 16 ? (v >>> 0).toString(16).toUpperCase() : Number(v).toFixed(Math.min(Math.max(d | 0, 0), 8)));

export class VM {
  /** host: MCU 어댑터 (pinMode, digitalWrite, digitalRead, analogRead, analogWrite, tone, serialOut, serialIn, servo, imu) */
  constructor(prog, host) {
    this.prog = prog; this.host = host; this.code = prog.code; this.consts = prog.consts;
    this.loopIdx = prog.fns.findIndex((f) => f.name === 'loop');
    this.reset();
  }
  reset() {
    this.G = new Array(this.prog.nGlobals).fill(0);
    this.st = []; this.L = []; this.frames = []; this.fp = 0;
    this.pc = this.prog.start; this.t = 0; this.error = null; this.ops = 0;
    this.seed = 1234567; this.txPending = 0; this.txT = 0; this.baud = 9600; this.loops = 0;
  }
  rnd() { this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7fffffff; return this.seed / 0x7fffffff; }
  fail(msg) { const e = new RuntimeError(msg, this.prog.lines[(this.pc - 3) / 3] || 0); this.error = e; throw e; }
  /** 시뮬레이션 시각 until[µs] 까지 실행 */
  run(until) {
    if (this.error) return;
    const code = this.code, K = this.consts, st = this.st, G = this.G, O = OP;
    let pc = this.pc, t = this.t, L = this.L, fp = this.fp, guard = 0;
    try {
      while (t < until) {
        const op = code[pc], a = code[pc + 1], b = code[pc + 2]; pc += 3; t += 0.3;
        if (++guard > 200000) break;
        switch (op) {
          case O.CONST: st.push(K[a]); break;
          case O.LOADG: st.push(G[a]); break;
          case O.STOREG: G[a] = st[st.length - 1]; break;
          case O.LOADL: st.push(L[fp + a]); break;
          case O.STOREL: L[fp + a] = st[st.length - 1]; break;
          case O.ALOAD: { const i = st.pop(), ar = st.pop(); if (!Array.isArray(ar)) { this.pc = pc; this.fail('배열이 아닙니다'); } if (!(i >= 0 && i < ar.length)) { this.pc = pc; this.fail(`배열 범위를 벗어났습니다 (색인 ${i}, 크기 ${ar.length})`); } st.push(ar[i | 0]); break; }
          case O.ASTORE: { const v = st.pop(), i = st.pop(), ar = st.pop(); if (!(i >= 0 && i < ar.length)) { this.pc = pc; this.fail(`배열 범위를 벗어났습니다 (색인 ${i}, 크기 ${ar.length})`); } ar[i | 0] = v; st.push(v); break; }
          case O.AINC: { const i = st.pop(), ar = st.pop(); if (!(i >= 0 && i < ar.length)) { this.pc = pc; this.fail(`배열 범위를 벗어났습니다 (색인 ${i})`); } const old = ar[i | 0]; const nv = cv(old + a, b >> 1); ar[i | 0] = nv; st.push(b & 1 ? old : nv); break; }
          case O.POP: st.pop(); break;
          case O.DUP: st.push(st[st.length - 1]); break;
          case O.DUP2: st.push(st[st.length - 2], st[st.length - 1]); break;
          case O.ADD: { const y = st.pop(); st[st.length - 1] = st[st.length - 1] + y; break; }
          case O.SUB: { const y = st.pop(); st[st.length - 1] -= y; break; }
          case O.MUL: { const y = st.pop(); st[st.length - 1] *= y; break; }
          case O.DIV: { const y = st.pop(); st[st.length - 1] /= y; break; }
          case O.IDIV: { const y = st.pop(); if (y === 0) { this.pc = pc; this.fail('0으로 나눴습니다'); } st[st.length - 1] = Math.trunc(st[st.length - 1] / y); break; }
          case O.MOD: { const y = st.pop(); if (y === 0) { this.pc = pc; this.fail('0으로 나눈 나머지'); } st[st.length - 1] %= y; break; }
          case O.NEG: st[st.length - 1] = -st[st.length - 1]; break;
          case O.NOT: st[st.length - 1] = st[st.length - 1] ? 0 : 1; break;
          case O.BNOT: st[st.length - 1] = ~st[st.length - 1]; break;
          case O.BAND: { const y = st.pop(); st[st.length - 1] &= y; break; }
          case O.BOR: { const y = st.pop(); st[st.length - 1] |= y; break; }
          case O.BXOR: { const y = st.pop(); st[st.length - 1] ^= y; break; }
          case O.SHL: { const y = st.pop(); st[st.length - 1] <<= y; break; }
          case O.SHR: { const y = st.pop(); st[st.length - 1] >>= y; break; }
          case O.LT: { const y = st.pop(); st[st.length - 1] = st[st.length - 1] < y ? 1 : 0; break; }
          case O.LE: { const y = st.pop(); st[st.length - 1] = st[st.length - 1] <= y ? 1 : 0; break; }
          case O.GT: { const y = st.pop(); st[st.length - 1] = st[st.length - 1] > y ? 1 : 0; break; }
          case O.GE: { const y = st.pop(); st[st.length - 1] = st[st.length - 1] >= y ? 1 : 0; break; }
          case O.EQ: { const y = st.pop(); st[st.length - 1] = st[st.length - 1] === y ? 1 : 0; break; }
          case O.NE: { const y = st.pop(); st[st.length - 1] = st[st.length - 1] !== y ? 1 : 0; break; }
          case O.JMP: pc = a; break;
          case O.JZ: if (!st.pop()) pc = a; break;
          case O.JNZ: if (st.pop()) pc = a; break;
          case O.JZK: if (!st[st.length - 1]) { st[st.length - 1] = 0; pc = a; } break;
          case O.JNZK: if (st[st.length - 1]) { st[st.length - 1] = 1; pc = a; } break;
          case O.CALL: {
            const f = this.prog.fns[a];
            if (f.addr < 0) { this.pc = pc; this.fail(`함수 ${f.name} 의 본문이 없습니다`); }
            if (this.frames.length > 400) { this.pc = pc; this.fail('호출이 너무 깊습니다(무한 재귀?)'); }
            this.frames.push(pc, fp);
            fp = L.length;
            const base = st.length - b;
            for (let i = 0; i < b; i++) L.push(st[base + i]);
            st.length = base;
            for (let i = b; i < f.nlocals; i++) L.push(0);
            pc = f.addr; t += 1.5;
            if (a === this.loopIdx) this.loops++;
            break;
          }
          case O.RET: { L.length = fp; fp = this.frames.pop(); pc = this.frames.pop(); t += 1; break; }
          case O.CONV: st[st.length - 1] = cv(st[st.length - 1], a); break;
          case O.NEWARR: { if (b) { const rows = []; for (let i = 0; i < a; i++) rows.push(new Array(b).fill(0)); st.push(rows); } else st.push(new Array(a).fill(0)); break; }
          case O.NEWARRI: { const ar = st.splice(st.length - a, a); while (ar.length < b) ar.push(Array.isArray(ar[0]) ? new Array(ar[0].length).fill(0) : 0); st.push(ar); break; }
          case O.ALEN: st[st.length - 1] = st[st.length - 1].length; break;
          case O.NEWOBJ: { const args = st.splice(st.length - b, b); this.t = t; st.push(this.host.newObject(K[a], args, this)); break; }
          case O.CALLB: {
            const args = b ? st.splice(st.length - b, b) : [];
            this.t = t; this.pc = pc;
            st.push(this.builtin(a, args));
            t = this.t; break;
          }
          case O.CALLM: {
            const args = b ? st.splice(st.length - b, b) : [];
            const obj = st.pop(); this.t = t; this.pc = pc;
            st.push(this.method(obj, K[a], args));
            t = this.t; break;
          }
          default: this.pc = pc; this.fail('잘못된 명령');
        }
      }
    } catch (e) {
      if (!(e instanceof RuntimeError)) { this.error = new RuntimeError(String(e && e.message || e), this.prog.lines[(pc - 3) / 3] || 0); }
      this.pc = pc; this.t = t; this.L = L; this.fp = fp; return;
    }
    this.pc = pc; this.t = t; this.fp = fp; this.ops += guard;
  }
  builtin(i, a) {
    const h = this.host;
    if (i >= BNAMES.length) return a.length === 0 ? '' : fmt(a[0], a.length > 1 ? a[1] : i > BNAMES.length ? 2 : undefined); // String()
    const name = BNAMES[i]; this.t += BUILTIN[name][1];
    switch (name) {
      case 'pinMode': h.pinMode(a[0] | 0, a[1] | 0); return 0;
      case 'digitalWrite': h.digitalWrite(a[0] | 0, a[1] ? 1 : 0); return 0;
      case 'digitalRead': return h.digitalRead(a[0] | 0);
      case 'analogRead': return h.analogRead(a[0] | 0);
      case 'analogWrite': h.analogWrite(a[0] | 0, a[1]); return 0;
      case 'analogReference': return 0;
      case 'delay': this.t += Math.max(0, a[0]) * 1000; return 0;
      case 'delayMicroseconds': this.t += Math.max(0, a[0]); return 0;
      case 'millis': return Math.floor(this.t / 1000);
      case 'micros': return Math.floor(this.t);
      case 'map': { const d = a[2] - a[1]; if (d === 0) return a[3] | 0; return Math.trunc((a[0] - a[1]) * (a[4] - a[3]) / d + a[3]); }
      case 'constrain': return a[0] < a[1] ? a[1] : a[0] > a[2] ? a[2] : a[0];
      case 'min': return Math.min(a[0], a[1]);
      case 'max': return Math.max(a[0], a[1]);
      case 'abs': case 'fabs': return Math.abs(a[0]);
      case 'sq': return a[0] * a[0];
      case 'sqrt': return Math.sqrt(a[0]);
      case 'pow': return Math.pow(a[0], a[1]);
      case 'sin': return Math.sin(a[0]); case 'cos': return Math.cos(a[0]); case 'tan': return Math.tan(a[0]);
      case 'atan': return Math.atan(a[0]); case 'atan2': return Math.atan2(a[0], a[1]); case 'asin': return Math.asin(a[0]); case 'acos': return Math.acos(a[0]);
      case 'exp': return Math.exp(a[0]); case 'log': return Math.log(a[0]); case 'log10': return Math.log10(a[0]);
      case 'floor': return Math.floor(a[0]); case 'ceil': return Math.ceil(a[0]); case 'round': return Math.round(a[0]); case 'fmod': return a[0] % a[1];
      case 'random': return a.length > 1 ? Math.floor(a[0] + this.rnd() * (a[1] - a[0])) : Math.floor(this.rnd() * a[0]);
      case 'randomSeed': this.seed = (a[0] | 0) || 1; return 0;
      case 'tone': h.tone(a[0] | 0, a[1]); return 0;
      case 'noTone': h.tone(a[0] | 0, 0); return 0;
      case 'isnan': return Number.isNaN(a[0]) ? 1 : 0;
      case 'bitRead': return (a[0] >> a[1]) & 1;
      case 'lowByte': return a[0] & 255; case 'highByte': return (a[0] >> 8) & 255;
    }
    return 0;
  }
  method(obj, m, a) {
    const h = this.host;
    if (obj === '@Serial') {
      switch (m) {
        case 'begin': this.baud = a[0] || 9600; this.t += 20; return 0;
        case 'print': case 'println': case 'write': {
          const s = (a.length ? (m === 'write' && typeof a[0] === 'number' ? String.fromCharCode(a[0]) : fmt(a[0], a[1])) : '') + (m === 'println' ? '\n' : '');
          // 송신 버퍼(64바이트)가 차면 baud 속도만큼 기다린다 — 실제 보드에서 루프가 느려지는 원인
          const ct = 1e7 / this.baud; // 글자당 µs
          this.txPending = Math.max(0, this.txPending - (this.t - this.txT) / ct) + s.length; this.txT = this.t;
          this.t += 12 * s.length;
          if (this.txPending > 64) { const wait = (this.txPending - 64) * ct; this.t += wait; }
          h.serialOut(s); return s.length;
        }
        case 'available': return h.serialAvailable();
        case 'read': return h.serialRead();
        case 'parseInt': return h.serialParse(false);
        case 'parseFloat': return h.serialParse(true);
        case 'flush': return 0;
      }
      this.fail(`Serial.${m}() 는 지원하지 않습니다`);
    }
    if (obj === '@Wire') { this.t += 10; return 0; }
    if (obj && typeof obj === 'object' && obj.call) { const r = obj.call(m, a, this); if (r === undefined) this.fail(`${obj.cls}.${m}() 는 지원하지 않습니다`); return r; }
    this.fail(`'.${m}()' 를 호출할 수 없는 값입니다`);
  }
}
function cv(v, k) {
  switch (k) {
    case 1: return v | 0;
    case 2: return v >>> 0;
    case 3: return v & 255;
    case 4: return (v << 24) >> 24;
    case 5: return v & 65535;
    case 6: return (v << 16) >> 16;
    case 8: return v ? 1 : 0;
    case 9: return typeof v === 'string' ? v : fmt(v);
    default: return v;
  }
}
