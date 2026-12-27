// node --test    (only invented data)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
for (const f of ['kit-text', 'kit', 'example', 'text']) require(`./${f}.js`);
const Check = require('./check.js');
const read = (f) => fs.readFileSync(`${__dirname}/${f}`, 'utf8');

// ---------- this tool ----------

const run = (files) => Check.project(Object.entries(files).map(([path, text]) => ({ path, text })));
const keys = (files) => run(files).found.map((f) => `${f.key}:${f.v.k ?? f.v.text}`);
const list = (nl, en, app = '') => ({ 'text.js': `const TEXT = { nl: { ${nl} }, en: { ${en} } };`, 'app.js': app });

test('the example shows every kind of point it promises, on the right line', () => {
  const files = Object.entries(Example).map(([path, text]) => ({ path, text }));
  assert.deepEqual(Check.projects(files.map((f) => f.path), 'x').map((p) => p.name), ['plantenlogboek', 'weerstation']);
  const part = (dir) => run(Object.fromEntries(files.filter((f) => f.path.startsWith(dir)).map((f) => [f.path.slice(dir.length), f.text])));
  assert.deepEqual(part('plantenlogboek/').found.map((f) => [f.key, f.v.k ?? f.v.text, f.file, f.line]), [
    ['noKey', 'export', 'index.html', 3], ['noEn', 'empty', 'text.js', 8], ['holes', 'water', 'text.js', 6], ['length', 'tips', 'text.js', 9],
    ['unused', 'old', 'text.js', 7], ['fixed', 'Opslaan is niet gelukt', 'app.js', 6], ['enDutch', 'add', 'text.js', 13]]);
  assert.deepEqual(part('weerstation/').found, []);
});

test('missing, empty, double and different texts', () => {
  assert.deepEqual(keys(list("a: 'een', b: 'twee'", "a: 'one', c: 'three'", 'T.a; T.b; T.c')), ['noEn:b', 'noNl:c']);
  assert.deepEqual(keys(list("a: 'een', x: { y: 'ja', z: 'nee' }", "a: '', x: { y: 'yes' }", 'T.a; T.x')), ['emptyEn:a', 'noEn:x.z']);
  assert.deepEqual(keys(list("a: 'een', a: 'twee'", "a: 'two'", 'T.a')), ['twice:a']);
  assert.deepEqual(keys(list("a: (n) => `${n} keer`, b: 'x', c: '{n} stuks'", "a: (n, m) => `${n} times`, b: () => 'x', c: '{m} items'", 'T.a; T.b; T.c')), ['params:a', 'kind:b', 'holes:c']);
  assert.deepEqual(keys(list("...base, a: 'een'", "a: 'one', b: 'two'", 'T.a; T.b')), []); // the spread may hold b
  assert.deepEqual(run(list("s: { Run: 'Lopen', Ride: 'Fietsen' }", "s: { Run: 'Run' }", 'const f = (x) => t.s[x] || x;')).found.map((f) => [f.key, f.sure]), [['noEnBack', false]]);
});

test('unused texts: names, prefixes, page attributes and tests', () => {
  const app = "t('a'); t('p' + n); t(`q${n}Hint`); t['r' + n]; const { d } = t;";
  assert.deepEqual(keys({ ...list("a: '1', p1: '1', q2Hint: '1', r3: '1', d: '1', e: '1', f: '1', g: '1'", "a: '1', p1: '1', q2Hint: '1', r3: '1', d: '1', e: '1', f: '1', g: '1'", app),
    'index.html': '<p data-t="e"></p>', 'test.js': "t('f')" }), ['unused:f', 'unused:g']);
  assert.deepEqual(keys(list("a: 'een'", "a: 'one'", '// t.a and /* t.a */')), ['unused:a']); // a comment is not use
});

test('two files, with dotted names and Vue pages', () => {
  const files = { 'src/nl.json': '{"menu":{"open":"Open","old":"Oud","k1":"Een"}}', 'src/en.json': '{"menu":{"open":"Open","old":"Old","k1":"One"}}',
    'src/App.vue': '<script setup>const n = 1</script>\n<template><p :title="$t(\'menu.open\')">{{ $t(`menu.k${n}`) }}</p>\n<b>{{ $t(\'menu.gone\') }}</b></template>' };
  assert.deepEqual(run(files).found.map((f) => [f.key, f.v.k, f.file, f.line]), [['noKey', 'menu.gone', 'src/App.vue', 3], ['unused', 'menu.old', 'src/nl.json', 1]]);
});

test('an English dictionary with Dutch sentences as names', () => {
  const files = { 'i18n/en.json': '{"Kies een bestand":"Choose a file","Voor {#} mL":"For 5 mL","Niet meer nodig":"No longer needed","Voor {*}":"For {*}","Plant water":"Water plant"}',
    'app.js': "t('Kies een bestand'); t('Voor 5 mL'); t('Voor ' + x); t('Opslaan'); t('mL'); t('Plant ' + x);" };
  assert.deepEqual(keys(files), ['noDict:Opslaan', 'holesDict:Voor {#} mL', 'unusedDict:Niet meer nodig']);
  const page = { 'a.js': "const EN = { 'Mijn planten': 'My plants' }; const EN_RE = [[/^Vraag \\d+$/, 'Question']];", 'index.html': '<h1>Mijn planten</h1><h2>Vraag 3</h2><h2>Instellingen</h2>' };
  assert.deepEqual(keys(page), ['noDict:Instellingen']);
});

test('reading code: patterns, templates, comments and half-finished code', () => {
  const v = (s) => Check.lex(s).map((t) => t.v ?? t.parts.join('|'));
  assert.deepEqual(v("a = b / c; d = /[/'\"]/g.test(x) // 'no'"), ['a', '=', 'b', '/', 'c', ';', 'd', '=', "[/'\"]", '.', 'test', '(', 'x', ')']);
  assert.deepEqual(v('`a${ {b:`c`}.b }d`'), ['a|d']);
  assert.deepEqual(v("'it\\'s \\u00e9'"), ["it's é"]);
  for (const s of ['{ nl: {', "const TEXT = { nl: { a: 'x' }, en:", '`${', "'", '/*', '}}}', '<p title="']) run({ 'a.js': s, 'b.html': `<script>${s}</script>`, 'c.vue': s, 'nl.json': s, 'en.json': s });
});

test('projects: one folder, a folder of projects, and folders to skip', () => {
  const names = (paths) => Check.projects(paths, 'top').map((p) => p.dir);
  assert.deepEqual(names(['index.html', 'src/a.js']), ['']);
  assert.deepEqual(names(['one/README.md', 'group/two/package.json', 'loose.txt']), ['one', 'group/two']);
  assert.deepEqual(names(['README.md', 'one/.git', 'two/.git', 'three/index.html']), ['one', 'two', 'three']);
  assert.deepEqual(names(['a.js']), ['']);
  assert.ok(Check.ignored('node_modules') && Check.ignored('.github') && !Check.ignored('.git') && !Check.ignored('src'));
});

test('the program itself has no points', () => {
  const files = fs.readdirSync(__dirname).filter((f) => Check.wanted(f) && f !== 'example.js').map((f) => ({ path: f, text: read(f) }));
  const { found, stats } = Check.project(files);
  assert.ok(stats.texts > 80);
  assert.deepEqual(found.map((f) => `${f.key} ${f.v.k ?? f.v.text} ${f.file}:${f.line}`), []);
});

// ---------- the same in every tool: keep these ----------

test('tables: separators, quotes and numbers', () => {
  assert.deepEqual(Kit.parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
  assert.deepEqual(Kit.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(['12,4', '1.234,5', '1,234.5', '1.234.567', '-0.5', '1e-3', 'A1', '', '1,2,3'].map(Kit.number), [12.4, 1234.5, 1234.5, 1234567, -0.5, 0.001, null, null, null]);
  assert.equal(Kit.toCsv([['a;b', 1.5, '=1+1', '-3', null]], 'nl'), `\uFEFF"a;b";1,5;'=1+1;-3;\r\n`);
  assert.ok(Kit.isNewer('1.10.0', '1.9.3') && !Kit.isNewer('1.0.0', '1.0.0') && !Kit.isNewer('0.9.9', '1.0.0'));
});

test('Dutch and English have the same texts, and every text that is used exists', () => {
  const gaps = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const T of [TEXT, KIT_TEXT]) {
    assert.deepEqual(Object.keys(T.nl).sort(), Object.keys(T.en).sort());
    for (const k of Object.keys(T.nl)) {
      assert.deepEqual(gaps(T.nl[k]), gaps(T.en[k]), k);
      assert.equal(Array.isArray(T.nl[k]) && T.nl[k].length, Array.isArray(T.en[k]) && T.en[k].length, k);
    }
  }
  const source = read('index.html') + read('app.js') + read('kit.js');
  for (const [, k] of source.matchAll(/(?:data-t="|\bt\(')(\w+)["']/g)) if (!k.endsWith('_')) assert.ok(k in TEXT.nl || k in KIT_TEXT.nl, k);
});

test('every element that the code asks for is on the page', () => {
  const html = read('index.html');
  for (const [, id] of (read('app.js') + read('kit.js')).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('the build is one file that loads nothing from elsewhere', () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const html = read(`dist/${TOOL.file}`);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)|@import/);
});
