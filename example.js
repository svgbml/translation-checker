'use strict';
// Two invented projects for the example button. Every kind of point occurs at least once.
globalThis.Example = {
  'plantenlogboek/index.html': `<h1 data-t="title"></h1>
<button data-t="add"></button>
<button data-t="export"></button>
<p id="count"></p>
`,
  'plantenlogboek/text.js': `const TEXT = {
  nl: {
    title: 'Plantenlogboek',
    add: 'Plant toevoegen',
    count: '{n} planten',
    water: 'Water geven op {day}',
    old: 'Oude versie van het logboek',
    empty: 'Nog geen planten',
    tips: ['Geef niet te veel water', 'Zet de plant in het licht'],
  },
  en: {
    title: 'Plant log',
    add: 'Plant toevoegen aan het logboek',
    count: '{n} plants',
    water: 'Water on {date}',
    old: 'Old version of the log',
    tips: ['Do not water too much'],
  },
};
`,
  'plantenlogboek/app.js': `const t = (key, vars = {}) => TEXT[lang][key].replace(/\\{(\\w+)\\}/g, (_, k) => vars[k]);
document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
$('count').textContent = plants.length ? t('count', { n: plants.length }) : t('empty');
$('next').textContent = t('water', { day: 'maandag' });
$('tips').append(...TEXT[lang].tips);
$('error').textContent = 'Opslaan is niet gelukt';
`,
  'weerstation/index.html': '<h1 data-i18n="title"></h1>\n',
  'weerstation/nl.json': '{\n  "title": "Weerstation"\n}\n',
  'weerstation/en.json': '{\n  "title": "Weather station"\n}\n',
};
// Shown on the start page: the same text in Dutch and in English; null is a text that is missing.
globalThis.Specimen = [['Plant toevoegen', 'Add plant'], ['Nog geen planten', null], ['Water geven op {day}', 'Water on {date}']];
