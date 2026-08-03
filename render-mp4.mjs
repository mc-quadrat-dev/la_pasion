/* =============================================================================
 * render-mp4.mjs – rendert die Pattern-Animation bildgenau zu MP4.
 * -----------------------------------------------------------------------------
 * Nutzt das installierte Google Chrome (puppeteer-core) + ffmpeg-static.
 * Lädt preview.html im Render-Modus (#render=desktop / #render=mobile),
 * ruft pro Frame window.__seek(t) auf und schießt einen Screenshot; die Frames
 * werden anschließend zu H.264/yuv420p (QuickTime-/Web-kompatibel) enkodiert.
 *
 * Aufruf:
 *   node render-mp4.mjs                     → alles (Desktop + Mobil MP4 + Pattern-GIF)
 *   node render-mp4.mjs desktop mobile      → nur die MP4s
 *   node render-mp4.mjs gif                 → nur das Pattern-GIF (ohne Text, dunkler BG)
 * ========================================================================== */
import http from 'node:http';
import { readFileSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import puppeteer from 'puppeteer-core';
import ffmpegPath from 'ffmpeg-static';

const __dir = dirname(fileURLToPath(import.meta.url));

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// kind: 'mp4' (Karte inkl. Text) | 'gif' (nur Pattern, dunkler BG)
const TARGETS = {
  desktop: { kind: 'mp4', mode: 'desktop', w: 1280, h: 832,  fps: 30, out: 'pattern-desktop.mp4' },
  mobile:  { kind: 'mp4', mode: 'mobile',  w: 720,  h: 1136, fps: 30, out: 'pattern-mobile.mp4' },
  // gif = schmale, vertikal kachelbare Reihe (genau EINE Kachel hoch; Höhe wird
  // nach dem Laden dynamisch aus der Kachelhöhe ermittelt)
  gif:     { kind: 'gif', mode: 'strip',   w: 1000, h: 260,  fps: 12, out: 'pattern-row.gif' }
};

// --- winziger statischer Server (damit externe <script src> laden) ---------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css' };
function startServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    if (p === '/') p = '/preview.html';
    const file = join(__dir, p);
    if (!existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function run(args) {
  return new Promise((resolve, reject) => {
    const ff = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'inherit'] });
    ff.on('error', reject);
    ff.on('close', (code) => code === 0 ? resolve() : reject(new Error('ffmpeg exit ' + code)));
  });
}

function encodeMp4(framesDir, outFile, fps) {
  return run([
    '-y', '-framerate', String(fps), '-i', join(framesDir, 'f_%04d.png'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow',
    '-movflags', '+faststart', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    join(__dir, outFile)
  ]);
}

// GIF in zwei Durchgängen (palettegen → paletteuse) für saubere Farben, Endlos-Loop
async function encodeGif(framesDir, outFile, fps) {
  const palette = join(framesDir, 'palette.png');
  await run(['-y', '-framerate', String(fps), '-i', join(framesDir, 'f_%04d.png'),
    '-vf', 'palettegen=stats_mode=full', palette]);
  await run(['-y', '-framerate', String(fps), '-i', join(framesDir, 'f_%04d.png'),
    '-i', palette, '-lavfi', 'paletteuse=dither=bayer:bayer_scale=3', '-loop', '0',
    join(__dir, outFile)]);
}

async function renderTarget(browser, baseUrl, name) {
  const t = TARGETS[name];
  console.log(`\n▶ ${name}  (${t.w}×${t.h}, ${t.kind})`);
  const page = await browser.newPage();
  await page.setViewport({ width: t.w, height: t.h, deviceScaleFactor: 1 });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  await page.goto(`${baseUrl}/preview.html#render=${t.mode}`, { waitUntil: 'load' });

  await page.waitForFunction(
    'window.patternWaves && window.patternWaves[0] && window.patternWaves[0].els.length > 0',
    { timeout: 10000 }
  );

  // strip: Höhe = genau eine Kachel → Viewport exakt darauf setzen (nahtlos kachelbar)
  if (t.mode === 'strip') {
    const sh = await page.evaluate('Math.round(parseFloat(window.patternWaves[0].svg.style.height))');
    await page.setViewport({ width: t.w, height: sh, deviceScaleFactor: 1 });
    await new Promise((r) => setTimeout(r, 300));
  }

  // Loop-Dauer aus der Config → genau EIN Loop = nahtlose Schleife
  const loop = await page.evaluate('window.patternWaves[0].config.loopDuration');
  const frames = Math.round(t.fps * loop);
  console.log(`  Loop ${loop}s → ${frames} Frames @ ${t.fps}fps`);

  const framesDir = join(__dir, `.frames_${name}`);
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });

  for (let i = 0; i < frames; i++) {
    await page.evaluate((tt) => window.__seek(tt), i / t.fps);
    const buf = await page.screenshot({ type: 'png' });
    writeFileSync(join(framesDir, `f_${String(i).padStart(4, '0')}.png`), buf);
    if (i % 30 === 0) process.stdout.write(`  …${i}/${frames}\r`);
  }
  process.stdout.write(`  …${frames}/${frames}\n`);
  await page.close();

  console.log('  encodiere → ' + t.out);
  if (t.kind === 'gif') await encodeGif(framesDir, t.out, t.fps);
  else await encodeMp4(framesDir, t.out, t.fps);
  rmSync(framesDir, { recursive: true, force: true });
  console.log('  ✓ ' + t.out);
}

async function main() {
  const which = process.argv.slice(2).filter((a) => TARGETS[a]);
  const targets = which.length ? which : Object.keys(TARGETS);

  if (!existsSync(CHROME)) { console.error('Chrome nicht gefunden: ' + CHROME); process.exit(1); }

  const server = await startServer();
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--force-color-profile=srgb', '--hide-scrollbars']
  });

  try {
    for (const name of targets) await renderTarget(browser, baseUrl, name);
  } finally {
    await browser.close();
    server.close();
  }
  console.log('\nFertig.');
}

main().catch((e) => { console.error(e); process.exit(1); });
