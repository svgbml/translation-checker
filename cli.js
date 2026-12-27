#!/usr/bin/env node
'use strict';
// node cli.js <folder> [--nl]   prints the points; exit code 1 when something is surely missing or different.
const fs = require('node:fs'), path = require('node:path');
const Check = require('./check.js');
require('./text.js');
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
const args = process.argv.slice(2), root = path.resolve(args.find((a) => !a.startsWith('-')) || '.'), lang = args.includes('--nl') ? 'nl' : 'en';
const paths = [];
(function walk(dir) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.isSymbolicLink() || Check.ignored(e.name)) continue;
    const p = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory() && e.name !== '.git') walk(p); else paths.push(p);
  }
})('');
let bad = 0;
for (const { name, dir } of Check.projects(paths, path.basename(root))) {
  const files = paths.filter((p) => (!dir || p.startsWith(dir + '/')) && Check.wanted(p)).map((p) => ({ path: dir ? p.slice(dir.length + 1) : p, text: fs.readFileSync(path.join(root, p), 'utf8') }));
  const { found, stats, mode } = Check.project(files);
  if (mode === 'none') continue;
  console.log(`\n${name}: ${stats.texts} ${TEXT[lang].texts.toLowerCase()}, ${found.length ? '' : TEXT[lang].clean}`.replace(/, $/, ''));
  for (const f of found) console.log(`  ${f.sure ? '✕' : '?'} ${f.file}:${f.line}  ${fill(TEXT[lang].points[f.key], f.v)}${f.v.text ? `  “${f.v.text.slice(0, 80)}”` : ''}`);
  bad += found.filter((f) => f.sure).length;
}
process.exitCode = bad ? 1 : 0;
