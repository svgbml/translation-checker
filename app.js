'use strict';
// The screen: opens a folder, runs check.js per project and shows the points.
const CATS = ['missing', 'diff', 'unused', 'lang'], FIRST = 12;
let source = null; // { name, example, list() } where list() gives [{ path, text() }] and can be read again
let results = null, chosen = null, only = null, message = null, busy = false; // only: one category, or null for all
let full = new Set(); // categories shown in full

const point = (f) => TEXT[lang].points[f.key].replace(/\{(\w+)\}/g, (_, k) => f.v[k]);

function render() {
  $('start').hidden = !!results;
  $('work').hidden = !results;
  $('clear').disabled = !results;
  $('again').hidden = !source?.again;
  $('again').disabled = $('files').disabled = $('example').disabled = busy;
  $('status').textContent = message ? t(message[0], { ...message[1], name: message[1]?.name ?? t('exampleName') }) : '';
  $('specimen').replaceChildren(columns(), ...Specimen.map(spread));
  if (!results) return;
  const own = results.filter((r) => r.mode !== 'none'), none = results.filter((r) => r.mode === 'none');
  const n = own.reduce((sum, r) => sum + r.found.length, 0), m = own.filter((r) => r.found.length).length;
  $('verdict').textContent = n === 0 ? t('verdictOk') : n === 1 ? t('verdict1') : t(m === 1 ? 'verdictOne' : 'verdict', { n: num(n), m });
  $('save').disabled = !n;
  $('projects').replaceChildren(...own.map((r) => {
    const b = el('button', { type: 'button', onclick: () => { chosen = r; only = null; full = new Set(); render(); $('project').scrollIntoView({ block: 'nearest' }); } },
      el('span', {}, r.name), el('span', { className: r.found.some((f) => f.sure) ? 'warn' : 'dim' }, num(r.found.length)));
    if (r === chosen) b.setAttribute('aria-current', 'true');
    return el('li', {}, b);
  }));
  $('none').hidden = !none.length;
  $('none').textContent = t('noTexts', { list: none.map((r) => r.name).join(', ') });
  $('project').hidden = !chosen;
  if (!chosen) return;
  const has = CATS.filter((c) => chosen.found.some((f) => f.cat === c));
  $('name').textContent = chosen.name;
  $('count').textContent = t('count', { n: num(chosen.stats.texts), m: num(chosen.found.length) });
  $('cats').replaceChildren(...(has.length > 1 ? [null, ...has] : []).map((c) => el('button', { type: 'button', ariaPressed: String(only === c), onclick: () => { only = c; render(); } },
    c ? `${t(c)} ${num(chosen.found.filter((f) => f.cat === c).length)}` : t('every'))));
  $('groups').replaceChildren(...(has.length ? has.filter((c) => !only || c === only).map(group) : [el('p', {}, t('clean'))]));
}
function group(cat) {
  const list = chosen.found.filter((f) => f.cat === cat);
  const shown = full.has(cat) ? list : list.slice(0, FIRST);
  const box = el('section', {}, el('h3', {}, t(cat)), el('p', { className: 'dim' }, t(cat + 'Text')), columns(), el('ol', {}, ...shown.map(item)));
  if (shown.length < list.length) box.append(el('button', { type: 'button', onclick: () => { full.add(cat); render(); } }, t('all', { n: num(list.length) })));
  return box;
}
function item(f) {
  const say = el('p', { className: 'say' }, el('b', {}, point(f)));
  if (!f.sure) say.append(' ', el('em', {}, t('check')));
  const li = el('li', { className: f.sure ? 'sure' : '' }, el('div', { className: 'about' }, say, el('code', {}, `${f.file}:${f.line}`)));
  if (f.pair) li.append(spread(f.pair));
  return li;
}
// The two languages next to each other, with an open place where a text is missing.
const columns = () => el('div', { className: 'spread names', ariaHidden: 'true' }, el('span', {}, t('dutch')), el('span', {}, t('english')));
function spread(pair) {
  return el('div', { className: 'spread' }, ...pair.map((s, i) => {
    if (s === null) return el('p', { className: 'gap' }, t('gap'));
    const short = s.length > 260 ? s.slice(0, 260) + '…' : s;
    return el('p', { lang: i ? 'en' : 'nl', ariaLabel: `${t(i ? 'english' : 'dutch')}: ${short}` }, ...short.split(/(\{[^{}]*\})/).map((x, k) => (k % 2 ? el('mark', {}, x) : x)));
  }));
}

// ---------- checking ----------
const pause = () => new Promise((r) => setTimeout(r)); // lets the browser draw the progress
const say = async (...m) => { message = m; $('status').textContent = t(m[0], m[1]); await pause(); };
async function run(next) {
  if (busy) return;
  busy = true;
  const before = chosen?.name;
  render();
  try {
    const files = await next.list(), paths = files.map((f) => f.path), found = [];
    const projects = Check.projects(paths, next.name ?? t('exampleName'));
    let read = 0;
    for (const [i, p] of projects.entries()) {
      if (!next.example) await say('busy', { name: p.name, i: i + 1, n: projects.length });
      const mine = files.filter((f) => (!p.dir || f.path.startsWith(p.dir + '/')) && Check.wanted(f.path));
      const texts = [];
      for (const f of mine) texts.push({ path: p.dir ? f.path.slice(p.dir.length + 1) : f.path, text: await f.text() });
      read += mine.length;
      found.push({ name: p.name, ...Check.project(texts) });
    }
    if (read) {
      results = found.sort((a, b) => a.name.localeCompare(b.name));
      source = next;
      full = new Set(); only = null;
      chosen = results.find((r) => r.name === before && r.mode !== 'none') || results.find((r) => r.found.length) || results.find((r) => r.mode !== 'none') || null;
      message = ['done', { name: next.name, n: num(read) }];
    } else message = ['nothing', { name: next.name }];
  } catch (e) { console.warn(e); message = ['failed']; }
  busy = false;
  render();
}

// ---------- reading a folder ----------
// Big folders such as node_modules are skipped while reading. Chrome and Edge give a folder that can be read again.
const seen = async (out) => { if (out.length % 500 === 0) await say('reading', { n: num(out.length) }); };
async function fromHandle(dir, path = '', out = []) {
  for await (const h of dir.values()) {
    if (Check.ignored(h.name)) continue;
    if (h.kind === 'directory' && h.name !== '.git') await fromHandle(h, path + h.name + '/', out);
    else { out.push({ path: path + h.name, text: async () => readText(await h.getFile()) }); await seen(out); }
  }
  return out;
}
async function fromEntry(dir, path = '', out = []) {
  const reader = dir.createReader();
  for (;;) {
    const some = await new Promise((ok, no) => reader.readEntries(ok, no)); // at most 100 at a time
    if (!some.length) return out;
    for (const e of some) {
      if (Check.ignored(e.name)) continue;
      if (e.isDirectory && e.name !== '.git') await fromEntry(e, path + e.name + '/', out);
      else { out.push({ path: path + e.name, text: async () => readText(await new Promise((ok, no) => e.file(ok, no))) }); await seen(out); }
    }
  }
}
const handle = (h) => run({ name: h.name, again: true, list: () => fromHandle(h) });

$('files').onclick = async (e) => {
  if (!globalThis.showDirectoryPicker) return; // the ordinary folder window of the browser
  e.preventDefault();
  try { const h = await showDirectoryPicker({ id: 'projects' }); seal(); await handle(h); } catch (x) { if (x.name !== 'AbortError') { message = ['failed']; render(); } }
};
$('files').onchange = (e) => {
  const list = [...e.target.files].map((f) => ({ path: f.webkitRelativePath.split('/').slice(1).join('/'), f }));
  const name = e.target.files[0]?.webkitRelativePath.split('/')[0];
  e.target.value = '';
  if (!list.length) return;
  seal();
  run({ name, list: async () => list.filter((x) => !x.path.split('/').some(Check.ignored)).map((x) => ({ path: x.path.replace(/(^|\/)\.git\/.*/, '$1.git'), text: () => readText(x.f) })) });
};
let depth = 0;
const hint = (on) => { $('hint').hidden = !on; }, hasFiles = (e) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; hint(true); });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; hint(false); } });
addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); depth = 0; hint(false);
  const one = e.dataTransfer.items[0], entry = one?.webkitGetAsEntry?.(), wait = one?.getAsFileSystemHandle?.(); // both must be asked for right away
  if (!entry?.isDirectory) { message = ['folderOnly']; return render(); }
  seal();
  const h = await Promise.resolve(wait).catch(() => null);
  if (h) await handle(h); else await run({ name: entry.name, list: () => fromEntry(entry) });
});

$('again').onclick = () => run(source);
$('example').onclick = () => run({ example: true, list: async () => [...Object.entries(Example).map(([path, text]) => ({ path, text: async () => text }))] });
$('save').onclick = () => download(t('outFile'), Kit.toCsv([['project', 'kind', 'sure', 'what', 'text', 'file', 'line'].map((k) => t(k)),
  ...results.flatMap((r) => r.found.map((f) => [r.name, t(f.cat), t(f.sure ? 'yes' : 'no'), point(f), f.v.text ?? '', f.file, f.line]))], lang));
start();
