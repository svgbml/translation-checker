# Vertaalcontrole

Zoekt in de code van je projecten naar Nederlandse en Engelse teksten die ontbreken, van elkaar afwijken of nergens worden gebruikt. Je kunt één project openen, of de map waar al je projecten in staan.

*English: finds Dutch and English texts that are missing, do not match or are not used, across all projects in a folder. Use the English button at the top right.*

<!-- screenshots:start -->
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png"><img src="docs/screenshots/overview.png" alt="Het voorbeeld in Vertaalcontrole: Nederlandse en Engelse teksten naast elkaar" width="1200"></picture>
<!-- screenshots:end -->

## Gebruiken

1. Download `Translation-Checker.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser.
3. Klik op *Open een map* of sleep een map in het venster.

Installeren is niet nodig. Op het startscherm staat een verzonnen voorbeeld. In Chrome en Edge leest *Opnieuw controleren* dezelfde map nog een keer, handig nadat je iets hebt verbeterd.

## Wat het vindt

| Groep | Voorbeelden |
| --- | --- |
| Ontbreekt | geen Engelse tekst, een lege tekst, een naam die de code gebruikt maar die niet bestaat |
| Wijkt af | `{day}` in de ene taal en `{date}` in de andere, een lijst met minder regels, een naam die er twee keer staat |
| Ongebruikt | een tekst waar de code nergens naar verwijst |
| Verkeerde taal | een Engelse tekst die Nederlands lijkt, of Nederlandse tekst los in de code |

Het herkent drie manieren om teksten te bewaren:

- een lijst met `nl` en `en` naast elkaar, zoals `const TEXT = { nl: {…}, en: {…} }`
- twee bestanden, zoals `nl.json` en `en.json`
- een Engels woordenboek met de Nederlandse zin als sleutel, zoals `{ "Kies een bestand": "Choose a file" }`

## Internet en updates

Je code blijft op je eigen computer en wordt alleen gelezen, niet uitgevoerd of veranderd. Zodra je een map opent, blokkeert de browser elke verbinding. Het programma kijkt hoogstens één keer per dag bij GitHub of er een nieuwe versie is; uitzetten kan bij *Uitleg*. Met *Bijwerken* vervangt het zichzelf in Chrome en Edge. In andere browsers download je zo het nieuwe bestand.

## Waar je op moet letten

- Bij *Nakijken* is het programma niet zeker. Zoek de naam op in de code voordat je een tekst weghaalt.
- Een tekst telt als gebruikt zodra zijn naam ergens in de code staat, ook als dat om iets anders gaat. Geen punten is dus geen garantie.
- Of een vertaling klopt, beoordeelt het niet.
- Het leest JavaScript, TypeScript, Vue, HTML en JSON. Kotlin, Java en Python niet.
- `node_modules`, `dist`, `build`, tests en samengevoegde bestanden worden overgeslagen.
- Bestaande controles zoals [i18n-unused](https://www.npmjs.com/package/i18n-unused) en [i18n-check](https://github.com/lingualdev/i18n-check) werken met losse vertaalbestanden in één project. Voor projecten die daarmee werken, kunnen die ook in GitHub Actions draaien.

## Voor ontwikkelaars

Het programma is in JavaScript geschreven, omdat het zonder installatie moet openen en vooral JavaScript leest. Er zijn geen dependencies. `check.js` bevat de controle, `app.js` de interface, `style.css` het uiterlijk, `text.js` de teksten en `example.js` het verzonnen voorbeeld. De bestanden die met `kit` beginnen zijn in elke tool uit [tool-starter](https://github.com/svgbml/tool-starter) hetzelfde.

```
node cli.js ..    # dezelfde controle in de terminal, voor alle projecten in een map
node --test       # tests
node build.js     # maakt dist/Translation-Checker.html
node look.js      # opent het programma in een browser en maakt schermafbeeldingen (heeft Playwright nodig)
```

`cli.js` stopt met code 1 als er zekere punten zijn. Met `--nl` zijn de meldingen in het Nederlands.

Nieuwe versie uitbrengen: verhoog `version` in `tool.js` en start bij *Actions* de workflow *Release*. Die maakt de release en zet het programma op de branch `program`, waar de updater kijkt. De updater werkt alleen als de repository openbaar is.
