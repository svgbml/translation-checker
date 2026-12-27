'use strict';
// Finds missing, unused, different and untranslated Dutch and English texts in the source of a project.
// Reads the code as text and never runs it. Works in the browser and in Node, without dependencies.
const Check = (() => {
  // ---------- reading JavaScript ----------
  const isId = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_' || c === '$' || c > '\x7f';
  const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'await', 'yield']);
  const ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' };

  // Tokens: id, num, str, tpl (parts + subs), re, p (one character of punctuation, or =>). i and e are offsets.
  function lex(src, from = 0, inTemplate = false) {
    const out = [];
    let i = from, depth = 0;
    const escape = () => { // src[i] is the backslash
      const c = src[i + 1];
      let m = null;
      if (c === 'x') m = /^[0-9a-f]{2}/i.exec(src.slice(i + 2, i + 4));
      if (c === 'u') m = /^(?:[0-9a-f]{4}|\{[0-9a-f]+\})/i.exec(src.slice(i + 2, i + 12));
      if (m) { i += 2 + m[0].length; const n = parseInt(m[0].replace(/[{}]/g, ''), 16); return n <= 0x10ffff ? String.fromCodePoint(n) : ''; }
      i += 2;
      return ESC[c] ?? c ?? '';
    };
    while (i < src.length) {
      const c = src[i], s = i;
      if (c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\ufeff' || c === '\u00a0') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
      if (c === '"' || c === "'") {
        let v = ''; i++;
        while (i < src.length && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') v += escape(); else v += src[i++]; }
        if (src[i] === c) i++;
        out.push({ t: 'str', v, i: s, e: i });
        continue;
      }
      if (c === '`') {
        const parts = [], subs = [];
        let v = ''; i++;
        while (i < src.length && src[i] !== '`') {
          if (src[i] === '\\') v += escape();
          else if (src[i] === '$' && src[i + 1] === '{') { parts.push(v); v = ''; const r = lex(src, i + 2, true); subs.push(r.out); i = r.end + 1; }
          else v += src[i++];
        }
        i++; parts.push(v);
        out.push(subs.length ? { t: 'tpl', parts, subs, i: s, e: i } : { t: 'str', v, i: s, e: i });
        continue;
      }
      if (isId(c)) { while (i < src.length && isId(src[i])) i++; const v = src.slice(s, i); out.push({ t: c >= '0' && c <= '9' ? 'num' : 'id', v, i: s, e: i }); continue; }
      if (c === '/') {
        const p = out[out.length - 1];
        const regex = !p || (p.t === 'p' ? !')]}'.includes(p.v) : p.t === 'id' && BEFORE_REGEX.has(p.v));
        const m = regex && /^\/((?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+)\/([a-z]*)/.exec(src.slice(i, i + 3000));
        if (m) { i += m[0].length; out.push({ t: 're', v: m[1], flags: m[2], i: s, e: i }); continue; }
      }
      if (inTemplate) { if (c === '{') depth++; if (c === '}' && depth-- === 0) return { out, end: i }; }
      if (c === '=' && src[i + 1] === '>') { i += 2; out.push({ t: 'p', v: '=>', i: s, e: i }); continue; }
      i++;
      out.push({ t: 'p', v: c, i: s, e: i });
    }
    return inTemplate ? { out, end: i } : out;
  }

  const is = (t, v) => t !== undefined && t.t === 'p' && t.v === v;
  // For every token: the index of its closing bracket (openers only) and of the bracket it sits in.
  function brackets(toks) {
    const close = new Map(), parent = new Int32Array(toks.length), stack = [];
    toks.forEach((t, k) => {
      if (t.t === 'p' && ')]}'.includes(t.v) && stack.length) close.set(stack.pop(), k);
      parent[k] = stack.length ? stack[stack.length - 1] : -1;
      if (t.t === 'p' && '([{'.includes(t.v)) stack.push(k);
    });
    return { close, parent };
  }

  // ---------- reading objects with texts ----------
  // Nodes: str {v}, tpl {parts}, arr {items}, obj {props, spread, twice}, fn {params, texts}, other.
  function value(toks, close, a, b) { // tokens a up to b, without b
    const f = toks[a], at = { i: f ? f.i : 0, e: b > a ? toks[b - 1].e : 0 };
    if (!f) return { kind: 'other', ...at };
    let end = b;
    for (let k = a; k < b; k++) if (toks[k].t === 'id' && (toks[k].v === 'as' || toks[k].v === 'satisfies') && k > a) { end = k; break; } else if (close.has(k)) k = close.get(k);
    if (end - a === 1 && f.t === 'str') return { kind: 'str', v: f.v, ...at };
    if (end - a === 1 && f.t === 'tpl') return { kind: 'tpl', parts: f.parts, ...at };
    if (is(f, '{') && close.get(a) === end - 1) return object(toks, close, a) || { kind: 'other', ...at };
    if (is(f, '[') && close.get(a) === end - 1) return { kind: 'arr', items: split(toks, close, a + 1, end - 1).map(([x, y]) => value(toks, close, x, y)), ...at };
    if (toks.slice(a, end).every((t, k) => (k % 2 ? is(t, '+') : t.t === 'str'))) return { kind: 'str', v: toks.slice(a, end).filter((t) => t.t === 'str').map((t) => t.v).join(''), ...at };
    for (let k = a; k < end; k++) {
      if (is(toks[k], '=>')) {
        const one = toks[k - 1].t === 'id';
        const open = one ? -1 : [...Array(k - a).keys()].map((x) => x + a).find((x) => close.get(x) === k - 1);
        return { kind: 'fn', params: one ? 1 : split(toks, close, open + 1, k - 1).length, texts: strings(toks.slice(k, end)), ...at };
      }
      if (close.has(k)) k = close.get(k);
    }
    return { kind: 'other', ...at };
  }
  function split(toks, close, a, b) {
    const out = [];
    let s = a;
    for (let k = a; k < b; k++) { if (is(toks[k], ',')) { out.push([s, k]); s = k + 1; } else if (close.has(k)) k = close.get(k); }
    if (s < b) out.push([s, b]);
    return out;
  }
  const strings = (toks) => toks.flatMap((t) => (t.t === 'str' ? [t.v] : t.t === 'tpl' ? [t.parts.join(' … '), ...t.subs.flatMap(strings)] : []));
  function object(toks, close, open) {
    const end = close.get(open);
    if (end === undefined) return null;
    const props = new Map(), twice = [];
    let spread = false;
    for (const [a, b] of split(toks, close, open + 1, end)) {
      const k = toks[a];
      if (is(k, '.') || is(k, '[')) { spread = true; continue; }
      if (k.t !== 'id' && k.t !== 'str' && k.t !== 'num') return null;
      let node;
      if (b - a === 1) node = { kind: 'other', i: k.i, e: k.e };
      else if (is(toks[a + 1], ':')) node = value(toks, close, a + 2, b);
      else if (is(toks[a + 1], '(') || k.v === 'async' || k.v === 'get') node = { kind: 'fn', params: is(toks[a + 1], '(') ? split(toks, close, a + 2, close.get(a + 1)).length : null, texts: strings(toks.slice(a + 1, b)), i: k.i, e: toks[b - 1].e };
      else return null;
      node.at = k.i;
      if (props.has(k.v)) twice.push([k.v, k.i]);
      props.set(k.v, node);
    }
    return { kind: 'obj', props, spread, twice, i: toks[open].i, e: toks[end].e };
  }
  const leaves = (n, path = []) => (n.kind === 'obj' ? [...n.props].flatMap(([k, v]) => leaves(v, [...path, k])) : [{ path, node: n }]);
  const functionsIn = (n) => (n.kind === 'fn' || n.kind === 'other' ? [[n.i, n.e]] : n.kind === 'obj' ? [...n.props.values()].flatMap(functionsIn) : n.kind === 'arr' ? n.items.flatMap(functionsIn) : []);

  // ---------- reading HTML and Vue ----------
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, h, n) => { const c = d ? +d : h ? parseInt(h, 16) : 0; return c && c <= 0x10ffff ? String.fromCodePoint(c) : ENT[n] ?? m; });
  const squeeze = (s) => s.replace(/\s+/g, ' ').trim();
  const TAG = /<(\/?)([a-z][\w-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*\/?>/gi;
  const ATTR = /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const TEXT_ATTR = new Set(['title', 'placeholder', 'aria-label', 'alt']);
  // Returns the attributes and the plain texts between tags; a text knows the tag it follows.
  function markup(src, base = 0) {
    const attrs = [], texts = [];
    let last = 0, tag = null;
    const text = (to) => { const raw = src.slice(last, to), v = squeeze(decode(raw)); if (v) texts.push({ v, i: base + last + raw.search(/\S/), tag, closed: src.startsWith('</', to) }); };
    for (const m of src.matchAll(TAG)) {
      if (m.index < last) continue;
      text(m.index);
      tag = m[1] ? null : { name: m[2].toLowerCase(), attrs: m[3] };
      const start = m.index + m[1].length + m[2].length + 1;
      for (const a of m[3].matchAll(ATTR)) attrs.push({ name: a[1], v: a[2] ?? a[3], i: base + start + a.index + a[0].indexOf(a[2] ?? a[3], a[1].length), tag });
      last = m.index + m[0].length;
    }
    if (tag || last) text(src.length);
    return { attrs, texts };
  }
  const blank = (s) => s.replace(/[^\n]/g, ' ');

  // ---------- words ----------
  const DUTCH = new Set('aan al alle als bij bijvoorbeeld dat deze dit een eerst eigen elke en er geen gebruik gebruikt geeft hebben heeft het hier hoe ik je jouw kan kies klik kunnen maar meer met moet naar niet nog nu om ook of onder ongeldig ontbreekt onbekend onbekende op opslaan openen over per sluiten staat te tot tussen uit van vanaf verwijderen voor vul waar waarde wat wel weer welke wordt worden zelf zijn zonder zoeken'.split(' '));
  const ENGLISH = new Set('about and any are because been but by can cannot choose could delete does every file files for from has have how if into is it its least missing must no not nothing of only or other should than that the their them then there these they this those to unknown when where which while will with without you your'.split(' '));
  const BOTH = new Set('al en of over is die had last per in water we nu op om er te met'.split(' ')); // also a word, name or unit in the other language
  const words = (s) => s.replace(/<[^>]*>|\{[^}]*\}|https?:\S+/g, ' ').toLowerCase().match(/[a-zà-ÿ]{2,}/g) || [];
  const score = (s, set) => words(s).filter((w) => set.has(w) && !BOTH.has(w)).length;
  const dutch = (s) => words(s).length > 1 && score(s, DUTCH) > 0 && score(s, DUTCH) > score(s, ENGLISH);
  const english = (s) => score(s, ENGLISH) > 1 && score(s, ENGLISH) > score(s, DUTCH);
  const holes = (s) => [...new Set(s.match(/\{[\w#*]*\}|%[sd]\b/g) || [])].sort().join(' ');

  // ---------- one project ----------
  const TEST = /(^|\/)(tests?|__tests__|e2e|fixtures)\/|(^|\/)test[\w-]*\.\w+$|[._-](test|spec)\.\w+$/i;
  const SKIP = /\.(min|bundle)\.js$|\.d\.ts$|(^|\/)(package(-lock)?|tsconfig[\w.]*)\.json$/i;
  const CODE = /\.(js|mjs|cjs|jsx|ts|tsx|mts|vue|html?|svelte)$/i;
  const LANG = /(^|[/._-])(nl|en)(?:[-_][a-z]{2})?(?=[/.])/i;
  const CALLS = new Set(['t', '$t', 'tc', '$tc', 'tm', '$tm', 'te', 'tr', 'trPlain', 'tHtml', 'translate']);
  const DATA = /^data-(ta?|t-[\w-]+|i18n[\w-]*)$/;
  const OWN = /\sdata-(t|i18n)/;
  const EXAMPLE = /(^|\/)(examples?|demo|voorbeeld)[^/]*(\/|\.\w+$)/i;
  const wanted = (path) => !SKIP.test(path) && (CODE.test(path) || (/\.json$/i.test(path) && LANG.test(path)));

  function project(files) {
    const found = [], read = files.filter((f) => wanted(f.path) && (/\.json$/i.test(f.path) || !/[^\n]{10000}/.test(f.text))).sort((a, b) => (a.path < b.path ? -1 : 1)).map(open);
    // pair: the Dutch and the English text, null where there is none
    const add = (cat, key, v, file, i, sure = true, pair = null) => found.push({ cat, key, v, pair, file: file.path, line: file.src.slice(0, i).split('\n').length, sure });

    // 1. where the texts are
    const tables = [], sentences = [], patterns = [];
    const paired = new Map();
    for (const f of read) {
      const m = LANG.exec(f.path);
      if (m) { const k = f.path.slice(0, m.index) + '*' + f.path.slice(m.index + m[0].length); if (!paired.has(k)) paired.set(k, {}); paired.get(k)[m[2].toLowerCase()] ??= f; }
    }
    const root = (f) => {
      const at = f.json ? 0 : f.toks.findIndex((t, k) => is(t, '{') && ((f.toks[k - 1]?.v === 'default') || (is(f.toks[k - 1], '=') && f.toks[k - 2]?.v === 'exports')));
      return at >= 0 && is(f.toks[at], '{') ? object(f.toks, f.close, at) : null;
    };
    for (const p of paired.values()) {
      if (!p.nl || !p.en) continue;
      const nl = root(p.nl), en = root(p.en);
      if (nl && en) tables.push({ name: null, nl, en, nlFile: p.nl, enFile: p.en });
    }
    const inTable = (f, i) => tables.some((x) => (x.nlFile === f && i >= x.nl.i && i < x.nl.e) || (x.enFile === f && i >= x.en.i && i < x.en.e));
    for (const f of read) {
      const named = new Map(), done = new Set();
      f.toks.forEach((t, k) => {
        if ((t.t === 'id' || t.t === 'str') && t.v === 'nl' && is(f.toks[k + 1], ':')) {
          const open = f.parent[k];
          if (open < 0 || !is(f.toks[open], '{') || done.has(open)) return;
          done.add(open);
          const o = object(f.toks, f.close, open), nl = o?.props.get('nl'), en = o?.props.get('en');
          if (!nl || !en || inTable(f, nl.i)) return;
          let n = open - 1;
          while (n > 0 && !is(f.toks[n], '=') && !is(f.toks[n], ':') && !is(f.toks[n], ';')) n--;
          tables.push({ name: is(f.toks[n], '=') ? nameBefore(f.toks, n) : null, nl, en, nlFile: f, enFile: f });
          return;
        }
        // const EN = {…}, Object.assign(EN, {…}), window.X_EN = {…}
        if (t.t !== 'id' || !is(f.toks[k + 2], '{') || !(is(f.toks[k + 1], '=') || (is(f.toks[k + 1], ',') && f.toks[k - 2]?.v === 'assign'))) return;
        const m = /^(|.*_)(nl|en)$/i.exec(t.v);
        if (!m || inTable(f, t.i)) return;
        const o = object(f.toks, f.close, k + 2);
        if (!o || !o.props.size) return;
        const lang = m[2].toLowerCase(), other = named.get(m[1] + (lang === 'nl' ? 'en' : 'nl'));
        if (lang === 'en' && looksDutchKeyed(o)) sentences.push({ file: f, node: o });
        else if (other) tables.push({ name: null, [lang]: o, [lang === 'nl' ? 'en' : 'nl']: other, nlFile: f, enFile: f });
        else named.set(m[1] + lang, o);
      });
      // [/^Vraag (\d+)$/, 'Question $1'] in a list called EN_RE
      f.toks.forEach((t, k) => {
        if (t.t !== 'id' || !/^(.*_)?EN_RE$/.test(t.v)) return;
        const open = [k + 2, k + 3].find((x) => is(f.toks[x], '[') || is(f.toks[x], '('));
        if (open === undefined || !f.close.has(open)) return;
        for (let x = open; x < f.close.get(open); x++) if (f.toks[x].t === 're' && is(f.toks[x - 1], '[')) try { patterns.push(new RegExp(f.toks[x].v, f.toks[x].flags)); } catch { /* not a valid pattern */ }
      });
      if (f.json && !tables.some((x) => x.nlFile === f || x.enFile === f) && /en/i.test(LANG.exec(f.path)[2])) { const o = root(f); if (o && looksDutchKeyed(o)) sentences.push({ file: f, node: o }); }
    }
    if (!tables.length && !sentences.length) return { found, stats: { texts: 0, files: read.length }, mode: 'none' };

    // 2. both languages next to each other
    for (const x of tables) compare(x.nl, x.en, [], x);
    function compare(nl, en, path, x) {
      const name = path.join('.') || x.name || 'nl/en';
      const say = (cat, key, v, node = nl, file = x.nlFile, sure) => add(cat, key, { k: name, ...v }, file, node.at ?? node.i, sure, [show(nl), show(en)]);
      if (nl.kind === 'obj' && en.kind === 'obj') {
        for (const [node, file] of [[nl, x.nlFile], [en, x.enFile]]) for (const [k, i] of node.twice) add('diff', 'twice', { k: [...path, k].join('.') }, file, i);
        for (const [k, v] of nl.props) if (en.props.has(k)) compare(v, en.props.get(k), [...path, k], x); else if (!en.spread) add('missing', 'noEn', { k: [...path, k].join('.'), text: show(v) }, x.nlFile, v.at, true, [show(v), null]);
        if (!nl.spread) for (const [k, v] of en.props) if (!nl.props.has(k)) add('missing', 'noNl', { k: [...path, k].join('.'), text: show(v) }, x.enFile, v.at, true, [null, show(v)]);
        return;
      }
      if (nl.kind === 'other' || en.kind === 'other') return;
      if (nl.kind === 'arr' && en.kind === 'arr') {
        if (nl.items.length !== en.items.length) say('diff', 'length', { nl: nl.items.length, en: en.items.length });
        else nl.items.forEach((v, i) => compare(v, en.items[i], [...path, i + 1], x));
        return;
      }
      const text = { str: 1, tpl: 1 };
      if (nl.kind !== en.kind && !(text[nl.kind] && text[en.kind])) return say('diff', 'kind', {});
      if (nl.kind === 'fn') { if (nl.params !== en.params) say('diff', 'params', { nl: nl.params, en: en.params }); }
      const a = plain(nl), b = plain(en);
      if (!a.trim() !== !b.trim()) return add('missing', a.trim() ? 'emptyEn' : 'emptyNl', { k: name, text: a.trim() ? a : b }, a.trim() ? x.enFile : x.nlFile, (a.trim() ? en.at ?? en.i : nl.at ?? nl.i), true, [a.trim() ? a : null, b.trim() ? b : null]);
      if (nl.kind === 'str' && en.kind === 'str' && holes(a) !== holes(b)) say('diff', 'holes', { nl: holes(a) || '–', en: holes(b) || '–' });
      language(a, b, name, x.nlFile, nl.at ?? nl.i, x.enFile, en.at ?? en.i);
    }
    function language(a, b, name, nlFile, nlAt, enFile, enAt) {
      if (dutch(b)) add('lang', 'enDutch', { k: name, text: b }, enFile, enAt, false, [a, b]);
      else if (english(a)) add('lang', 'nlEnglish', { k: name, text: a }, nlFile, nlAt, false, [a, b]);
    }

    // 3. everything the code says outside those tables
    const skip = new Map();
    for (const [f, n] of [...tables.flatMap((x) => [[x.nlFile, x.nl], [x.enFile, x.en]]), ...sentences.map((s) => [s.file, s.node])]) {
      if (!skip.has(f)) skip.set(f, []);
      skip.get(f).push([n.i, n.e, functionsIn(n)]);
    }
    const hidden = (f, i) => (skip.get(f) || []).some(([a, b, open]) => i >= a && i < b && !open.some(([c, d]) => i >= c && i < d));
    const within = (f, i) => (skip.get(f) || []).some(([a, b]) => i >= a && i < b);
    const names = new Set(tables.map((x) => x.name).filter(Boolean));
    const literal = new Set(), member = new Set(), heads = [], uses = [], loose = [], shown = [], chains = new Set(), fallback = new Set();
    for (const f of read) {
      if (f.json || TEST.test(f.path)) continue;
      const direct = tables.some((x) => x.nlFile !== f && f.src.includes(x.nlFile.path.split('/').pop().replace(/\.\w+$/, '')));
      const see = (toks) => {
        const br = brackets(toks);
        toks.forEach((t, k) => {
          if (t.t === 'tpl') t.subs.forEach(see);
          if (hidden(f, t.i)) return;
          const p = toks[k - 1], n = toks[k + 1], call = is(p, '(') && toks[k - 2]?.t === 'id' ? toks[k - 2].v : null;
          if (t.t === 'str') {
            literal.add(t.v);
            if (is(n, '+') && t.v) heads.push([t.v, '', CALLS.has(call) || lookup(toks, k)]);
            else if (is(p, '+') && t.v) heads.push(['', t.v, false]);
            const inCall = call || (is(p, '?') || is(p, ':') ? enclosingCall(toks, br, k) : null);
            if (inCall && CALLS.has(inCall) && (is(n, ')') || is(n, ',') || is(n, ':'))) uses.push({ v: t.v, how: inCall, f, i: t.i });
            else if (!within(f, t.i) && !(is(n, '.') && toks[k + 2]?.v === 'split')) loose.push({ v: t.v, f, i: t.i, log: call && /^(log|warn|error|info|Error)$/.test(call) });
            if (t.v.includes('<')) html(markup(t.v), f, t.i);
          }
          if (t.t === 'tpl') {
            heads.push([t.parts[0], t.parts[t.parts.length - 1], CALLS.has(call) || lookup(toks, k)]);
            const text = t.parts.join('{*}');
            if (text.includes('<')) html(markup(text), f, t.i); else if (!within(f, t.i)) loose.push({ v: text, f, i: t.i });
          }
          if (t.t === 'id' && is(p, '.')) {
            member.add(t.v);
            // t.sports[x] || x: a missing text has something to fall back on
            const past = is(n, '[') ? br.close.get(k + 1) + 1 : -1;
            if (past > 0 && (is(toks[past], '|') || (is(toks[past], '?') && is(toks[past + 1], '?')))) fallback.add(t.v);
            if (direct) { let c = t.v; for (let q = k + 1; is(toks[q], '.') || is(toks[q], '!') || is(toks[q], '?'); q++) if (toks[q + 1]?.t === 'id') { c += '.' + toks[q + 1].v; q++; } chains.add(c); }
          }
          // TEXT[lang].key and TEXT.nl.key
          if (t.t === 'id' && names.has(t.v)) {
            const after = is(n, '[') ? br.close.get(k + 1) + 1 : is(n, '.') && /^(nl|en)$/.test(toks[k + 2]?.v) ? k + 3 : 0;
            if (after && is(toks[after], '.') && toks[after + 1]?.t === 'id') uses.push({ v: toks[after + 1].v, how: t.v, f, i: toks[after + 1].i });
          }
          // const { a, b } = …
          if (t.t === 'id' && br.parent[k] >= 0 && is(toks[br.parent[k]], '{') && is(toks[br.close.get(br.parent[k]) + 1], '=')) member.add(t.v);
        });
      };
      const html = (m, file, fixed) => {
        for (const a of m.attrs) {
          const i = fixed ?? a.i;
          literal.add(a.v);
          if (DATA.test(a.name)) uses.push({ v: a.v, how: a.name, f: file, i });
          else if (TEXT_ATTR.has(a.name)) shown.push({ v: squeeze(decode(a.v)), f: file, i, tag: a.name, own: !a.tag || OWN.test(a.tag.attrs) });
        }
        for (const x of m.texts) if (!x.v.includes('{{')) shown.push({ v: x.v, f: file, i: fixed ?? x.i, tag: x.tag?.name || '', own: !!x.tag && OWN.test(x.tag.attrs), closed: x.closed && !!x.tag });
      };
      see(f.toks);
      if (f.page) {
        const m = markup(f.page);
        html(m, f);
        if (f.vue) {
          for (const a of m.attrs) if (/^[:@#]|^v-/.test(a.name)) see(shift(lex(decode(a.v)), a.i));
          for (const x of f.page.matchAll(/\{\{([\s\S]*?)\}\}/g)) see(shift(lex(x[1]), x.index + 2));
        }
      }
    }

    const cut = (s) => s.replace(/\d+(?:[.,]\d+)*/g, '{#}');
    const dict = new Map();
    for (const s of sentences) for (const [k, node] of s.node.props) if (!dict.has(k)) dict.set(k, { node, file: s.file });
    const escaped = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const translated = (v) => patterns.some((r) => r.test(v)) || [v, decode(v), escaped(v)].map(squeeze).some((x) => dict.has(x) || dict.has(cut(x))) || dict.has(v);
    const all = tables.map((x) => { const nl = leaves(x.nl), en = leaves(x.en), seen = new Set(nl.map((l) => l.path.join('.'))); return { x, list: [...nl.map((l) => ({ ...l, file: x.nlFile })), ...en.filter((l) => !seen.has(l.path.join('.'))).map((l) => ({ ...l, file: x.enFile }))] }; });
    const known = new Set(all.flatMap((a) => a.list.flatMap((l) => l.path.map((_, i) => l.path.slice(0, i + 1).join('.')))));

    // 4. used in the code, but not in the table
    const by = new Map();
    for (const u of uses) { if (!by.has(u.how)) by.set(u.how, []); by.get(u.how).push(u); }
    const accessors = new Set();
    for (const [how, list] of by) {
      const good = list.filter((u) => known.has(u.v) || translated(u.v)).length;
      if (!good || good < list.length / 2) continue; // this function or attribute is something else here
      accessors.add(how);
      const said = new Set();
      for (const u of list) {
        if (known.has(u.v) || translated(u.v) || said.has(u.v) || (dict.size && !/[a-zà-ÿ]{3}/i.test(decode(u.v).replace(/<[^>]*>/g, ' ')))) continue; // a formula or symbol needs no translation
        said.add(u.v);
        if (dict.size && !tables.length) add('missing', 'noDict', { text: squeeze(u.v) }, u.f, u.i, true, [u.v, null]); else add('missing', 'noKey', { k: u.v, how }, u.f, u.i);
      }
    }

    // 5. in the table, but not used in the code
    const hit = (k) => heads.some(([a, b, sure]) => (a.length > (sure ? 0 : 2) || (!a && b.length > 2)) && k.length >= a.length + b.length && k.startsWith(a) && k.endsWith(b));
    const composed = (k) => heads.some(([a]) => a.trim().length > 3 && k.startsWith(cut(a))); // 'Elements on ' + page
    for (const { x, list } of all) {
      const deep = list.filter((l) => l.path.length > 1);
      const byPath = deep.length > 0 && deep.filter((l) => literal.has(l.path.join('.'))).length > deep.length * 0.2;
      for (const l of list) {
        if (!l.path.length) continue;
        const full = l.path.join('.'), above = l.path.map((_, i) => l.path.slice(0, i + 1).join('.'));
        const used = byPath
          ? above.some((p) => literal.has(p) || chains.has(p)) || hit(full)
          : literal.has(l.path[0]) || member.has(l.path[0]) || literal.has(full) || hit(l.path[0]) || hit(full);
        if (!used) add('unused', 'unused', { k: full, text: show(l.node) }, l.file, l.node.at ?? x.nl.i, false, ['nl', 'en'].map((g) => { const n = l.path.reduce((o, k) => o?.props?.get(k), x[g]); return n ? show(n) : null; }));
      }
    }

    if (dict.size) {
      const corpus = squeeze(decode(read.filter((f) => !TEST.test(f.path)).map((f) => {
        let s = f.src;
        for (const [a, b] of skip.get(f) || []) s = s.slice(0, a) + s.slice(a, b).replace(/[^\n]/g, ' ') + s.slice(b);
        return s;
      }).join('\n').replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(['"`])/g, '$1')));
      const seen = new Set(sentences.flatMap((s) => s.node.twice.map(([k, i]) => { add('diff', 'twiceDict', { text: k }, s.file, i, true, [k, show(s.node.props.get(k))]); return k; })));
      for (const [k, { node, file }] of dict) {
        const v = node.kind === 'str' ? node.v : null;
        if (k !== k.trim()) add('diff', 'edge', { text: k }, file, node.at, false, [k, show(node)]);
        if (v !== null) {
          if (!v.trim() && k.trim()) add('missing', 'noDict', { text: k }, file, node.at, true, [k, null]);
          else if (holes(k.replace(/\{\d+\}/g, '')) !== holes(v.replace(/\{\d+\}/g, '')) && !/\{\d+\}/.test(v)) add('diff', 'holesDict', { text: k, nl: holes(k) || '–', en: holes(v) || '–' }, file, node.at, true, [k, v]);
          if (dutch(v)) add('lang', 'enDutchDict', { text: v }, file, node.at, false, [k, v]);
        }
        const parts = decode(k).split(/\{[#*\d]+\}|<[^>]*>/).map((s) => squeeze(s).replace(/^[^\wÀ-ÿ]+|[^\wÀ-ÿ]+$/g, '')).filter((s) => words(s).length);
        const there = (s, whole) => { for (let i = corpus.indexOf(s); i >= 0; i = corpus.indexOf(s, i + 1)) if (!whole || (!/[\wà-ÿ]/i.test(corpus[i - 1] || ' ') && !/[\wà-ÿ]/i.test(corpus[i + s.length] || ' '))) return true; return false; };
        if (!seen.has(k) && parts.length && !composed(k) && !parts.every((s) => there(s, parts.length === 1 && s === k))) add('unused', 'unusedDict', { text: k }, file, node.at, false, [k, show(node)]);
      }
      // Without a function such as t(), headings and buttons are the texts that surely reach the page.
      if (!accessors.size) {
        const said = new Set();
        for (const s of shown) {
          if (!s.closed || !/^(h[1-6]|button|label|legend|summary|th)$/.test(s.tag) || s.v.includes('{*}') || /^([A-Z]{2,3}|Nederlands|English|Deutsch|Français)$/.test(s.v) || !words(s.v).length || said.has(s.v) || translated(s.v)) continue;
          said.add(s.v);
          add('missing', 'noDict', { text: s.v }, s.f, s.i, false, [s.v, null]);
        }
      }
    } else {
      // 6. Dutch or English text in the code itself
      const said = new Set();
      for (const s of [...shown.filter((x) => !x.own), ...loose.filter((x) => !x.log)]) {
        if (EXAMPLE.test(s.f.path)) continue; // an example report is Dutch on purpose
        const v = squeeze(s.v);
        if (said.has(v) || words(v).length < 2 || /[;=]|\w\(|[.#]\w+ *\{|\w\|\w/.test(v) || !dutch(v)) continue;
        said.add(v);
        { const text = v.replaceAll('{*}', '…'); add('lang', 'fixed', { text }, s.f, s.i, false, [text, null]); }
      }
    }
    for (const f of found) if (f.key === 'noEn' || f.key === 'noNl') { const p = f.v.k.split('.'); if (p.length > 1 && fallback.has(p[p.length - 2])) { f.key += 'Back'; f.sure = false; } }
    const order = ['missing', 'diff', 'unused', 'lang'];
    found.sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat) || b.sure - a.sure || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
    return { found, mode: dict.size ? 'sentences' : 'keys', stats: { texts: dict.size + all.reduce((n, a) => n + a.list.length, 0), files: read.length } };
  }

  const nameBefore = (toks, n) => { // the name in: const TEXT: Record<…> = {
    let k = n - 1;
    while (k > 0 && !/^(const|let|var)$/.test(toks[k].v) && !is(toks[k], ';') && n - k < 40) k--;
    return /^(const|let|var)$/.test(toks[k]?.v) ? toks[k + 1].v : toks[n - 1]?.t === 'id' ? toks[n - 1].v : null;
  };
  const looksDutchKeyed = (o) => { const k = [...o.props.keys()]; return k.filter((x) => /[^\w.$-]/.test(x) || /^[A-ZÀ-Þ][a-zà-ÿ]/.test(x)).length > k.length / 2; };
  const lookup = (toks, k) => is(toks[k - 1], '[') && k > 1 && (toks[k - 2].t === 'id' || is(toks[k - 2], ']')); // t['p' + n]
  const enclosingCall = (toks, br, k) => { const p = br.parent[k]; return p > 0 && is(toks[p], '(') && toks[p - 1].t === 'id' ? toks[p - 1].v : null; };
  const shift = (toks, by) => { for (const t of toks) { t.i += by; t.e += by; if (t.subs) t.subs.forEach((s) => shift(s, by)); } return toks; };
  const plain = (n) => (n.kind === 'str' ? n.v : n.kind === 'tpl' ? n.parts.join(' … ') : n.kind === 'fn' ? n.texts.join(' ') : '');
  const show = (n) => (n.kind === 'arr' ? n.items.map(show).join(' / ') : n.kind === 'obj' ? [...n.props.keys()].join(', ') : plain(n));

  function open(f) {
    const src = f.text, json = /\.json$/i.test(f.path), vue = /\.(vue|svelte)$/i.test(f.path);
    let code = src, page = '';
    if (vue || /\.html?$/i.test(f.path)) { // keep every offset the same: blank out what is not code, or not page
      let last = 0; code = '';
      for (const m of src.matchAll(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
        const start = m[1] ? m.index + m[0].indexOf('>') + 1 : 0, body = m[2] || '';
        code += blank(src.slice(last, m.index)) + (m[1] && /script/i.test(m[1]) ? blank(src.slice(m.index, start)) + body + blank(src.slice(start + body.length, m.index + m[0].length)) : blank(m[0]));
        page += src.slice(last, m.index) + blank(m[0]);
        last = m.index + m[0].length;
      }
      code += blank(src.slice(last)); page += src.slice(last);
    }
    const toks = lex(code);
    return { path: f.path, src, toks, page, vue, json, ...brackets(toks) };
  }

  // ---------- a folder with projects ----------
  const IGNORE = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'coverage', 'bin', 'obj', '__pycache__', 'venv']);
  const ignored = (name) => name !== '.git' && (name.startsWith('.') || IGNORE.has(name));
  const MARK = /^(\.git|package\.json|readme\.md|index\.html|build\.gradle(\.kts)?|pom\.xml|pyproject\.toml)$/i;
  // paths: every path in the folder, with '/' and without the folder itself. Returns [{ name, dir }].
  function projects(paths, rootName) {
    const kids = new Map([['', new Set()]]);
    for (const p of paths) { let dir = ''; for (const part of p.split('/')) { if (!kids.has(dir)) kids.set(dir, new Set()); kids.get(dir).add(part); dir = dir ? `${dir}/${part}` : part; } }
    const under = (dir, k) => (dir ? `${dir}/${k}` : k), has = (dir, re) => [...(kids.get(dir) || [])].some((k) => re.test(k));
    const out = [];
    const walk = (dir, depth) => {
      const subs = [...(kids.get(dir) || [])].filter((k) => kids.has(under(dir, k)) && !ignored(k) && k !== '.git');
      const own = has(dir, MARK), holds = subs.filter((k) => has(under(dir, k), /^\.git$/)).length > 1;
      if (own && !holds) { out.push({ name: dir ? dir.split('/').pop() : rootName, dir }); return; }
      if (depth < 4) for (const k of subs) walk(under(dir, k), depth + 1);
    };
    walk('', 0);
    return out.length ? out : [{ name: rootName, dir: '' }];
  }

  return { project, projects, wanted, ignored, lex };
})();
if (typeof module !== 'undefined') module.exports = Check;
