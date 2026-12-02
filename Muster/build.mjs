/* =============================================================================
 * build.mjs – erzeugt aus Pattern_Test.svg + pattern-engine.js:
 *   1) pattern-tile.js     (window.PW_TILE_POINTS = [...])  – von preview.html genutzt
 *   2) pattern-embed.html  (self-contained Übergabe-Snippet)
 *
 * Aufruf:  node build.mjs
 * ========================================================================== */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dir = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(__dir, f), 'utf8');
const write = (f, s) => { writeFileSync(join(__dir, f), s); console.log('  ✓', f); };

// --- 1) Punkte aus dem Quell-SVG extrahieren -------------------------------
const svg = read('Pattern_Test.svg');
const points = [...svg.matchAll(/<polygon[^>]*\bpoints="([^"]+)"/g)].map((m) => m[1].trim());
console.log(`Pattern: ${points.length} Polygone extrahiert.`);

const pointsJs = JSON.stringify(points, null, 0);

// --- pattern-tile.js -------------------------------------------------------
write('pattern-tile.js',
`/* Auto-generiert aus Pattern_Test.svg von build.mjs – nicht manuell editieren. */
window.PW_TILE_POINTS = ${pointsJs};
`);

// --- 2) pattern-embed.html (self-contained) --------------------------------
const engine = read('pattern-engine.js');

const embed = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sound of Conil – animiertes Pattern (Embed)</title>
<!--
  ============================================================================
  ÜBERGABE-SNIPPET · animiertes SVG-Hintergrund-Pattern
  ----------------------------------------------------------------------------
  Alles ist self-contained (keine externen Dateien, keine Abhängigkeiten).
  Einbau:
    1. Den Inhalt von <style id="pw-style"> in euer CSS übernehmen (optional).
    2. Das <div id="pattern-bg"> als Hintergrund-Layer platzieren
       (position:absolute/fixed, hinter dem Text-Content).
    3. Den <script>-Block übernehmen. Das CONFIG-Objekt ganz unten steuert
       das komplette Aussehen/Verhalten – die vom Design abgestimmten Werte
       hier eintragen (per "Werte kopieren" aus preview.html).
  Hinweis: prefers-reduced-motion wird respektiert; offscreen wird pausiert.
  ============================================================================
-->
<style id="pw-style">
  html, body { margin: 0; height: 100%; }
  /* Der Hintergrund-Layer. In der Website hinter den Content legen. */
  #pattern-bg {
    position: absolute; inset: 0;
    background: #26213f;
    z-index: 0;
  }
  /* Beispiel-Content-Layer (in eurer Seite euer echter Inhalt) */
  .content { position: relative; z-index: 1; }
</style>
</head>
<body>

<!-- Hintergrund-Layer (Pattern wird hier hineingerendert) -->
<div id="pattern-bg"></div>

<script>
${engine}
</script>

<script>
/* Pattern-Daten (Basis-Tile, aus Pattern_Test.svg) */
window.PW_TILE_POINTS = ${pointsJs};
</script>

<script>
/* ============================================================================
 * KONFIGURATION – hier die finalen, im Design abgestimmten Werte eintragen.
 * (Kommentare zu jedem Wert siehe pattern-engine.js → DEFAULTS.)
 * ========================================================================== */
var CONFIG = {
  loopDuration: 12,
  waveSpread: 0.32,
  fadeSoftness: 0.10,
  holdFraction: 0.14,
  jitter: 0.03,
  easing: 'smooth',
  direction: 'ltr',

  opacityMin: 0,
  opacityMax: 1,
  scaleShare: 0.6,
  scaleMin: 0.9,
  rotateShare: 0.3,
  rotateDeg: 5,
  rotateDir: 'random',

  shimmerEnabled: false,
  shimmerAmount: 0.1,
  shimmerSpeed: 1,
  driftEnabled: false,
  driftAmount: 4,

  // coverWidthFactor = Breite des Patterns relativ zur Container-Breite.
  // Für schmale/mobile Viewports empfiehlt sich ein größerer Wert (ca. +30% → ~0.81),
  // z. B. per matchMedia setzen. Siehe optionaler Block unter dem Init.
  coverWidthFactor: 0.62,
  fadeStart: 0.5,
  fadeEnd: 1,
  bg: '#26213f',
  fill: '#3e3763',
  fps: 30,
  respectReducedMotion: true
};

// Pattern auf mobilen (schmalen) Viewports 30% größer skalieren.
var MOBILE_MAX = 768;     // Breakpoint in px, ab dem als "mobil" gilt
var MOBILE_SCALE = 1.3;   // Skalierungsfaktor des Patterns auf Mobil
function coverFactor() {
  var mobile = window.matchMedia('(max-width: ' + MOBILE_MAX + 'px)').matches;
  return CONFIG.coverWidthFactor * (mobile ? MOBILE_SCALE : 1);
}

(function () {
  var el = document.getElementById('pattern-bg');
  var wave = PatternWave.fromPoints(
    el, window.PW_TILE_POINTS,
    Object.assign({}, CONFIG, { coverWidthFactor: coverFactor() })
  );

  // Bei Größenänderung neu aufbauen (Kachelzahl/Skalierung + Mobil-Faktor hängen an der Größe)
  var rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () { wave.setConfig({ coverWidthFactor: coverFactor() }); }, 150);
  });

  // Performance: nur animieren, wenn sichtbar
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { e.isIntersecting ? wave.play() : wave.pause(); });
    }, { threshold: 0 }).observe(el);
  }
  wave.play();

  // Für Debug/Export global verfügbar:
  window.patternWave = wave;
})();
</script>
</body>
</html>
`;
write('pattern-embed.html', embed);

// --- 3) preview.html (self-contained) aus preview.src.html -----------------
// Die drei externen <script src=…>-Tags durch Inline-Blöcke ersetzen, damit die
// Vorschau eine einzige eigenständige Datei ist (läuft per file://-Doppelklick).
const appJs = read('preview-app.js');
const gifencJs = read('gifenc.min.js');
let preview = read('preview.src.html');
const inline = {
  'pattern-engine.js': engine,
  'pattern-tile.js': `window.PW_TILE_POINTS = ${pointsJs};`,
  'gifenc.min.js': gifencJs,
  'preview-app.js': appJs
};
for (const [file, code] of Object.entries(inline)) {
  const tag = `<script src="${file}"></script>`;
  if (!preview.includes(tag)) throw new Error(`Tag nicht gefunden in preview.src.html: ${tag}`);
  preview = preview.replace(tag, `<script>\n${code}\n</script>`);
}
write('preview.html', preview);

console.log('Fertig.');
