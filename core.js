/* AUTOMATISCH ERZEUGT aus app/app.js – nicht von Hand ändern (node polaroid/build.js). */
'use strict';

const ANALYSIS_MAX = 1600;   // längste Kante für die Pixel-Analyse
const TRACE_TARGET = 1800;   // längste Kante des Logos beim Nachzeichnen
const AREA_FACTOR = 0.36;    // Zielfläche für den optischen Ausgleich (Anteil der verfügbaren Fläche)
const PDFJS_VER = '4.4.168';

// Feste Vorgaben der La-Pasión-Website. Einstellbar ist nur der Innenabstand.
const G = { color: '#B7AD9C', W: 352, H: 198, padding: 12, balance: 60 };
const ITEM_DEFAULTS = {
  mode: 'auto',        // auto | bg | alpha
  knockout: 'auto',    // auto | on | off   (nur bei Transparenz)
  tolerance: 6,        // % Rauschgrenze
  smooth: 0,           // px Weichzeichnen vor dem Schwellwert
  weight: 0,           // -50..50 Strichstärke
  despeckle: 20,       // Störpixel (Fläche in px bei 1600px)
  vector: 'auto',      // auto | recolor | trace  (nur SVG)
  pngSource: 'vector', // vector | pixel
  scale: 100, dx: 0, dy: 0,
};

const $ = (s, el = document) => el.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const fmt = n => { const v = Math.round(n * 100) / 100; return Object.is(v, -0) ? '0' : String(v); };


/* ---------------------------------------------------------------- helpers */
function slug(name) {
  return name.replace(/[äÄ]/g, 'ae').replace(/[öÖ]/g, 'oe').replace(/[üÜ]/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'logo';
}
// Namensvorschlag aus dem Dateinamen: Endung, "logo", Datums- und Nummernreste entfernen
function nameFromFile(fn) {
  const words = fn.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ').split(/\s+/)
    .filter(w => w && !/^logo(s|tipo)?$/i.test(w) && !/^\d+$/.test(w) && !/^(rgb|cmyk|final|web|druck|print|positiv|negativ|farbig|color|colour|neu|new|v\d+)$/i.test(w));
  const n = words.join(' ').trim();
  return n || fn.replace(/\.[^.]+$/, '');
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
// Im claude.ai-Artifact laufen Downloads über die "downloads"-Capability, lokal über einen normalen Link.
const inArtifact = !!(window.claude && typeof window.claude.use === 'function');
const downloadsApi = inArtifact ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function download(blob, name) {
  if (inArtifact) {
    const dl = await downloadsApi;
    if (!dl) { toast('Download ist in dieser Ansicht nicht verfügbar. Seite bitte direkt im Browser öffnen.'); return; }
    try { await dl.save({ filename: name, data: blob }); toast(`${name} gespeichert`); }
    catch (e) {
      if (e && e.code === 'declined') return;
      if (e && e.code === 'rate_limited') toast('Bitte kurz warten und erneut versuchen.');
      else toast('Download nicht möglich' + (e && e.message ? `: ${e.message}` : '.'));
    }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function loadImage(url) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild konnte nicht geladen werden')); i.src = url; });
}


/* ---------- Namenserkennung: im claude.ai-Artifact liest Claude den Namen aus dem Logo */
const sampleApi = inArtifact ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
let nameDetectOff = !inArtifact;
let nameQueue = Promise.resolve();
const NAME_PROMPT = 'Das Bild zeigt ein Firmen- oder Markenlogo. Welcher Marken- bzw. Firmenname steht darin? '
  + 'Gib nur den Namen zurück, ohne Slogan, Claim, Ortszusatz in Kleinschrift oder Wörter wie "Logo". '
  + 'Schreibe ihn in normaler Groß-/Kleinschreibung (z. B. "Hermès" statt "HERMÈS"), echte Abkürzungen bleiben groß. '
  + 'Ist kein Name lesbar, gib null zurück. Antworte nur mit JSON, z. B. {"name": "Foods and Wines from Spain"}.';

async function logoSnapshot(item) {
  // Ausschnitt des Originals (auf Weiß), damit Claude den Namen gut lesen kann
  const src = item.source || item.svgMono, b = item.A.bbox;
  const m = Math.round(Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.06);
  const x0 = Math.max(0, b.x0 - m), y0 = Math.max(0, b.y0 - m);
  const w = Math.min(src.width, b.x1 + m + 1) - x0, h = Math.min(src.height, b.y1 + m + 1) - y0;
  const sc = Math.min(1, 1000 / Math.max(w, h));
  const c = makeCanvas(Math.max(1, Math.round(w * sc)), Math.max(1, Math.round(h * sc)));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, x0, y0, w, h, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/png'));
}

async function loadSource(item) {
  const f = item.file;
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  if (ext === 'eps') throw new Error('EPS wird nicht unterstützt – bitte als PDF, SVG oder PNG exportieren.');
  if (f.type === 'image/svg+xml' || ext === 'svg') {
    item.kind = 'svg';
    await loadSvg(item, await f.text());
    item.thumbUrl = URL.createObjectURL(new Blob([item.svg.text], { type: 'image/svg+xml' }));
  } else if (f.type === 'application/pdf' || ext === 'pdf' || ext === 'ai') {
    item.kind = 'pdf';
    item.source = await renderPdf(f);
    item.thumbUrl = item.source.toDataURL('image/png');
  } else {
    item.kind = 'raster';
    let bmp;
    try { bmp = await createImageBitmap(f); }
    catch (e) {
      const url = URL.createObjectURL(f);
      try { bmp = await loadImage(url); } catch (e2) { throw new Error('Dateiformat wird nicht unterstützt.'); }
    }
    const w = bmp.width, h = bmp.height;
    const sc = Math.min(1, ANALYSIS_MAX / Math.max(w, h));
    const c = makeCanvas(Math.max(1, Math.round(w * sc)), Math.max(1, Math.round(h * sc)));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    item.source = c;
    item.srcInfo = `${ext.toUpperCase() || 'Bild'} · ${w}×${h} px`;
    item.thumbUrl = URL.createObjectURL(f);
  }
}

/* ---------- PDF / AI via pdf.js (wird nur bei Bedarf geladen) */
let pdfjsPromise = null;
function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const base = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VER}/build/`;
      const pdfjs = await import(base + 'pdf.min.mjs');
      try {
        const src = await (await fetch(base + 'pdf.worker.min.mjs')).text();
        pdfjs.GlobalWorkerOptions.workerPort = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), { type: 'module' });
      } catch (e) {
        pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
      }
      return pdfjs;
    })();
    pdfjsPromise.catch(() => { pdfjsPromise = null; });
  }
  return pdfjsPromise;
}
async function renderPdf(file) {
  let pdfjs;
  try { pdfjs = await loadPdfJs(); }
  catch (e) { throw new Error('PDF-Unterstützung braucht eine Internetverbindung (pdf.js).'); }
  let pdf;
  try { pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise; }
  catch (e) { throw new Error('Datei ließ sich nicht als PDF öffnen (AI-Dateien müssen PDF-kompatibel gespeichert sein).'); }
  const page = await pdf.getPage(1);
  const v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: ANALYSIS_MAX / Math.max(v1.width, v1.height) });
  const c = makeCanvas(Math.round(vp.width), Math.round(vp.height));
  await page.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: vp, background: 'rgba(0,0,0,0)' }).promise;
  return c;
}

/* ---------- SVG: Original-Vektoren analysieren und umfärbbar machen */
const SKIP_TAGS = new Set(['defs', 'mask', 'clippath', 'pattern', 'filter', 'lineargradient', 'radialgradient', 'metadata', 'title', 'desc', 'style', 'script', 'font', 'font-face']);
const SHAPE_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textpath', 'use']);

function parseColor(str) {
  if (!str || str === 'none' || str === 'transparent') return null;
  const m = str.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
  if (p.length >= 4 && p[3] === 0) return null;
  return p.slice(0, 3);
}
const isWhite = rgb => rgb && Math.min(rgb[0], rgb[1], rgb[2]) >= 235;

async function loadSvg(item, text) {
  text = text.replace(/!important/g, '');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('SVG-Datei ist fehlerhaft.');
  root.querySelectorAll('script, foreignObject').forEach(n => n.remove());

  const host = $('#svg-host');
  const el = document.importNode(root, true);
  host.appendChild(el);
  try {
    // viewBox bestimmen
    let vb = null;
    const vbAttr = el.getAttribute('viewBox');
    if (vbAttr) {
      const p = vbAttr.split(/[\s,]+/).map(parseFloat);
      if (p.length === 4 && p[2] > 0 && p[3] > 0) vb = { x: p[0], y: p[1], w: p[2], h: p[3] };
    }
    if (!vb) {
      const w = parseFloat(el.getAttribute('width')), h = parseFloat(el.getAttribute('height'));
      const unitless = a => /^[\d.]+(px)?$/.test((el.getAttribute(a) || '').trim());
      if (w > 0 && h > 0 && unitless('width') && unitless('height')) vb = { x: 0, y: 0, w, h };
      else {
        const bb = el.getBBox();
        const m = Math.max(bb.width, bb.height) * 0.03;
        vb = { x: bb.x - m, y: bb.y - m, w: bb.width + 2 * m, h: bb.height + 2 * m };
      }
    }
    el.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    el.setAttribute('width', 1000); el.setAttribute('height', 1000 * vb.h / vb.w);

    let hasImage = false, hasText = false, knockCount = 0, inkCount = 0, firstShape = true, bgRemoved = false;
    const walk = node => {
      for (const ch of node.children) {
        const tag = ch.tagName.toLowerCase();
        if (SKIP_TAGS.has(tag)) continue;
        if (tag === 'image') { hasImage = true; continue; }
        if (tag === 'text') hasText = true;
        if (SHAPE_TAGS.has(tag)) {
          const cs = getComputedStyle(ch);
          const role = p => {
            const v = cs.getPropertyValue(p);
            if (!v || v === 'none') return 'none';
            if (v.startsWith('url(')) return gradientRole(el, v);
            const rgb = parseColor(v);
            if (!rgb) return 'none';
            return isWhite(rgb) ? 'knock' : 'ink';
          };
          let fr = role('fill'), sr = role('stroke');
          // vollflächiger Hintergrund als erstes Element → entfernen
          if (firstShape && (fr !== 'none') && ['rect', 'path', 'polygon'].includes(tag)) {
            try {
              const bb = ch.getBBox();
              const noTransform = !ch.closest('[transform]');
              if (noTransform && bb.width * bb.height >= 0.95 * vb.w * vb.h) { fr = 'none'; sr = 'none'; bgRemoved = true; }
            } catch (e) { /* ignore */ }
          }
          if (fr !== 'none' || sr !== 'none') firstShape = false;
          const tok = r => r === 'ink' ? 'LPINK' : r === 'knock' ? 'LPKNOCK' : 'none';
          if (fr === 'ink' || sr === 'ink') inkCount++;
          if (fr === 'knock' || sr === 'knock') knockCount++;
          const st = (ch.getAttribute('style') || '').trim();
          ch.setAttribute('style', (st && !st.endsWith(';') ? st + ';' : st) + `fill:${tok(fr)};stroke:${tok(sr)}`);
        }
        walk(ch);
      }
    };
    walk(el);
    const ser = new XMLSerializer();
    const inner = [...el.childNodes].map(n => ser.serializeToString(n)).join('');
    item.svg = { text, vb, inner, hasImage, hasText, knock: knockCount > 0, bgRemoved, noInk: inkCount === 0 };
    item.srcInfo = `SVG · ${fmt(vb.w)}×${fmt(vb.h)}`;

    // Analyse-Raster: Tinte schwarz, Aussparungen weiß
    const sc = ANALYSIS_MAX / Math.max(vb.w, vb.h);
    const cw = Math.max(1, Math.round(vb.w * sc)), ch = Math.max(1, Math.round(vb.h * sc));
    const mono = svgWrap(vb, cw, ch, inner.replaceAll('LPINK', '#000').replaceAll('LPKNOCK', '#fff'));
    item.svgMono = await rasterizeSvg(mono, cw, ch);
    item.svgScale = sc;
    // Original in Farbe (für den Modus "Nachzeichnen")
    item.svgOrigWrap = { vb, cw, ch };
  } finally {
    el.remove();
  }
  // Original-Raster (Farbe) aus dem unveränderten Text
  const od = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  od.querySelectorAll('script, foreignObject').forEach(n => n.remove());
  const { vb, cw, ch } = item.svgOrigWrap;
  od.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  od.setAttribute('width', cw); od.setAttribute('height', ch);
  od.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  item.source = await rasterizeSvg(new XMLSerializer().serializeToString(od), cw, ch);
}

function gradientRole(svgEl, val) {
  const id = (val.match(/url\(["']?#([^"')]+)/) || [])[1];
  const g = id && svgEl.querySelector(`[id="${CSS.escape(id)}"]`);
  if (!g) return 'ink';
  const stops = g.querySelectorAll('stop');
  if (!stops.length) return 'ink';
  for (const s of stops) if (!isWhite(parseColor(getComputedStyle(s).stopColor))) return 'ink';
  return 'knock';
}

function svgWrap(vb, w, h, inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}">${inner}</svg>`;
}
async function rasterizeSvg(str, w, h) {
  const url = URL.createObjectURL(new Blob([str], { type: 'image/svg+xml' }));
  try {
    const img = await loadImage(url);
    const c = makeCanvas(w, h);
    c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, w, h);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/* ---------------------------------------------------------------- analysis */
function vectorMode(item) {
  if (item.kind !== 'svg') return 'trace';
  if (item.s.vector === 'recolor') return 'recolor';
  if (item.s.vector === 'trace') return 'trace';
  return (item.svg.hasImage || item.svg.hasText || item.svg.noInk) ? 'trace' : 'recolor';
}

function maxFilter(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      let m = 0; const a = Math.max(0, x - r), b = Math.min(w - 1, x + r);
      for (let k = a; k <= b; k++) { const v = src[o + k]; if (v > m) m = v; }
      tmp[o + x] = m;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let m = 0; const a = Math.max(0, y - r), b = Math.min(h - 1, y + r);
      for (let k = a; k <= b; k++) { const v = tmp[k * w + x]; if (v > m) m = v; }
      out[y * w + x] = m;
    }
  }
  return out;
}

function boxBlur(src, w, h, r) {
  if (r <= 0) return src;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const pass = (from, to, len, count, stride, step) => {
    for (let i = 0; i < count; i++) {
      const base = i * stride;
      let acc = 0, n = 0;
      for (let k = 0; k <= Math.min(r, len - 1); k++) { acc += from[base + k * step]; n++; }
      for (let j = 0; j < len; j++) {
        to[base + j * step] = acc / n;
        const add = j + r + 1, rem = j - r;
        if (add < len) { acc += from[base + add * step]; n++; }
        if (rem >= 0) { acc -= from[base + rem * step]; n--; }
      }
    }
  };
  pass(src, tmp, w, h, w, 1);
  pass(tmp, out, h, w, 1, w);
  return out;
}

function analyzeRaster(canvas, s) {
  const w = canvas.width, h = canvas.height, N = w * h;
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;

  // Rand untersuchen: Transparenz oder Hintergrundfarbe?
  let trans = 0, nb = 0; const R = [], Gc = [], B = [];
  const step = Math.max(1, Math.floor((2 * (w + h)) / 4000));
  const sample = (x, y) => {
    const i = (y * w + x) * 4; nb++;
    if (d[i + 3] < 128) trans++; else { R.push(d[i]); Gc.push(d[i + 1]); B.push(d[i + 2]); }
  };
  for (let x = 0; x < w; x += step) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y += step) { sample(0, y); sample(w - 1, y); }
  const median = a => { if (!a.length) return 255; a.sort((p, q) => p - q); return a[a.length >> 1]; };

  let mode = s.mode;
  if (mode === 'auto') mode = trans / nb > 0.5 ? 'alpha' : 'bg';

  let bg = [255, 255, 255], knock = false;
  if (mode === 'bg') bg = [median(R), median(Gc), median(B)];
  else {
    if (s.knockout === 'on') knock = true;
    else if (s.knockout === 'auto') {
      let op = 0, wh = 0;
      for (let i = 0; i < N * 4; i += 16) { if (d[i + 3] > 200) { op++; if (Math.min(d[i], d[i + 1], d[i + 2]) >= 235) wh++; } }
      const f = op ? wh / op : 0;
      knock = f > 0.01 && f < 0.5;
    }
  }

  const floor = s.tolerance / 100;
  const c = new Float32Array(N);
  const useDist = mode === 'bg' || knock;
  for (let p = 0, i = 0; p < N; p++, i += 4) {
    const a = d[i + 3] / 255;
    if (useDist) {
      const r = d[i] * a + bg[0] * (1 - a), g = d[i + 1] * a + bg[1] * (1 - a), b = d[i + 2] * a + bg[2] * (1 - a);
      c[p] = Math.max(Math.abs(r - bg[0]), Math.abs(g - bg[1]), Math.abs(b - bg[2])) / 255;
    } else c[p] = a;
  }

  let ink = new Float32Array(N);
  if (useDist) {
    // lokale Kontrast-Normalisierung: Kanten relativ zur Farbe der Logofläche nebenan
    const r = Math.max(2, Math.round(Math.max(w, h) / 500));
    const nmax = maxFilter(c, w, h, r);
    for (let p = 0; p < N; p++) ink[p] = clamp((c[p] - floor) / Math.max(nmax[p] - floor, 0.15), 0, 1);
  } else {
    for (let p = 0; p < N; p++) ink[p] = clamp((c[p] - floor) / (1 - floor), 0, 1);
  }
  ink = boxBlur(boxBlur(ink, w, h, Math.round(s.smooth)), w, h, Math.round(s.smooth));

  // Störpixel entfernen (kleine Inseln)
  const minArea = s.despeckle * (N / (ANALYSIS_MAX * ANALYSIS_MAX));
  const lab = new Int32Array(N);
  const stack = new Int32Array(N);
  let removed = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let p = 0; p < N; p++) {
    if (ink[p] < 0.5 || lab[p]) continue;
    let sp = 0, n = 0; stack[sp++] = p; lab[p] = 1;
    const comp = [];
    while (sp) {
      const q = stack[--sp]; comp.push(q); n++;
      const qx = q % w, qy = (q - qx) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = qy + dy; if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = qx + dx; if (nx < 0 || nx >= w) continue;
          const nq = ny * w + nx;
          if (!lab[nq] && ink[nq] >= 0.5) { lab[nq] = 1; stack[sp++] = nq; }
        }
      }
    }
    if (n < minArea) {
      removed++;
      for (const q of comp) {
        const qx = q % w, qy = (q - qx) / w;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = qx + dx, ny = qy + dy;
          if (nx >= 0 && nx < w && ny >= 0 && ny < h) ink[ny * w + nx] = 0;
        }
      }
    } else {
      for (const q of comp) {
        const qx = q % w, qy = (q - qx) / w;
        if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
      }
    }
  }
  if (x1 < 0) throw new Error('Kein Logo erkannt – Toleranz senken oder Freistell-Modus wechseln.');
  return { w, h, ink, bbox: { x0, y0, x1, y1 }, mode, bg, knock, removed };
}

function analyzeMono(canvas) {
  // SVG-Umfärbung: Tinte = Deckkraft × Dunkelheit
  const w = canvas.width, h = canvas.height, N = w * h;
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const ink = new Float32Array(N);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let p = 0, i = 0; p < N; p++, i += 4) {
    const v = (d[i + 3] / 255) * (1 - (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255);
    ink[p] = v;
    if (v > 0.03) { const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new Error('Das SVG scheint leer zu sein.');
  return { w, h, ink, bbox: { x0, y0, x1, y1 }, mode: 'svg' };
}

/* ---------------------------------------------------------------- tracing */
function traceInk(A, s) {
  const { w, h, ink, bbox } = A;
  const m = 3;
  const x0 = Math.max(0, bbox.x0 - m), y0 = Math.max(0, bbox.y0 - m);
  const x1 = Math.min(w - 1, bbox.x1 + m), y1 = Math.min(h - 1, bbox.y1 + m);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const up = clamp(TRACE_TARGET / Math.max(cw, ch), 1, 6);
  const tw = Math.round(cw * up), th = Math.round(ch * up);
  const thr = clamp(0.5 - (s.weight / 50) * 0.38, 0.06, 0.94);
  const bin = new Uint8Array(tw * th);
  for (let ty = 0; ty < th; ty++) {
    const sy = (ty + 0.5) / up - 0.5 + y0;
    const yi = Math.floor(sy), fy = sy - yi;
    const ya = clamp(yi, 0, h - 1) * w, yb = clamp(yi + 1, 0, h - 1) * w;
    for (let tx = 0; tx < tw; tx++) {
      const sx = (tx + 0.5) / up - 0.5 + x0;
      const xi = Math.floor(sx), fx = sx - xi;
      const xa = clamp(xi, 0, w - 1), xb = clamp(xi + 1, 0, w - 1);
      const v = (ink[ya + xa] * (1 - fx) + ink[ya + xb] * fx) * (1 - fy) + (ink[yb + xa] * (1 - fx) + ink[yb + xb] * fx) * fy;
      bin[ty * tw + tx] = v >= thr ? 1 : 0;
    }
  }
  const curves = Potrace.traceMask(bin, tw, th, { turdsize: Math.max(2, Math.round(s.despeckle * 0.25 * up * up)), alphamax: 1, opttolerance: 0.2, optcurve: true, turnpolicy: 'minority' });
  // Koordinaten zurück in Analyse-Pixel
  const map = p => (p ? { x: p.x / up + x0, y: p.y / up + y0 } : null);
  const out = curves.map(c => ({ n: c.n, tag: c.tag.slice(), c: c.c.map(map) }));
  // exakte Bounding-Box aus den Kurven
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  const addP = (x, y) => { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; };
  for (const c of out) {
    let prev = c.c[(c.n - 1) * 3 + 2];
    for (let i = 0; i < c.n; i++) {
      const p1 = c.c[i * 3], p2 = c.c[i * 3 + 1], p3 = c.c[i * 3 + 2];
      if (c.tag[i] === 'CURVE') {
        for (let t = 0; t <= 1; t += 0.125) {
          const u = 1 - t;
          addP(u * u * u * prev.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
               u * u * u * prev.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y);
        }
      } else { addP(p2.x, p2.y); addP(p3.x, p3.y); }
      prev = p3;
    }
  }
  if (!out.length) throw new Error('Nachzeichnen ergab keine Form – Strichstärke erhöhen.');
  return { curves: out, bb: { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 } };
}

function curvesToD(curves, f) {
  let d = '';
  for (const c of curves) {
    const n = c.n, P = c.c;
    const s = f(P[(n - 1) * 3 + 2]);
    d += `M${fmt(s[0])} ${fmt(s[1])}`;
    for (let i = 0; i < n; i++) {
      if (c.tag[i] === 'CURVE') {
        const a = f(P[i * 3]), b = f(P[i * 3 + 1]), e = f(P[i * 3 + 2]);
        d += `C${fmt(a[0])} ${fmt(a[1])} ${fmt(b[0])} ${fmt(b[1])} ${fmt(e[0])} ${fmt(e[1])}`;
      } else {
        const b = f(P[i * 3 + 1]), e = f(P[i * 3 + 2]);
        d += `L${fmt(b[0])} ${fmt(b[1])}L${fmt(e[0])} ${fmt(e[1])}`;
      }
    }
    d += 'Z';
  }
  return d;
}

/* ---------------------------------------------------------------- layout & output */
function layout(bw, bh, s) {
  const W = G.W, H = G.H, p = G.padding / 100;
  const aw = W * (1 - 2 * p), ah = H * (1 - 2 * p);
  const sFit = Math.min(aw / bw, ah / bh);
  const sOpt = Math.sqrt((AREA_FACTOR * aw * ah) / (bw * bh));
  const b = G.balance / 100;
  let k = sFit * (1 - b) + Math.min(sFit, sOpt) * b;
  k *= s.scale / 100;
  k = Math.min(k, W / bw, H / bh);
  return { k, tx: (W - bw * k) / 2 + s.dx, ty: (H - bh * k) / 2 + s.dy };
}

function itemBBox(item) {
  // Bounding-Box in "Einheiten" der Quelle (Analyse-Pixel bzw. SVG-viewBox)
  if (item.vmode === 'recolor') {
    const { bbox } = item.A, sc = item.svgScale, vb = item.svg.vb;
    return { x: vb.x + bbox.x0 / sc, y: vb.y + bbox.y0 / sc, w: (bbox.x1 - bbox.x0 + 1) / sc, h: (bbox.y1 - bbox.y0 + 1) / sc };
  }
  return item.T.bb;
}

function buildSvg(item, scale = 1) {
  const W = G.W, H = G.H, color = G.color.toUpperCase();
  const bb = itemBBox(item);
  const L = layout(bb.w, bb.h, item.s);
  const size = `width="${fmt(W * scale)}" height="${fmt(H * scale)}" viewBox="0 0 ${W} ${H}"`;
  if (item.vmode === 'recolor') {
    const tr = `matrix(${fmt4(L.k)} 0 0 ${fmt4(L.k)} ${fmt4(L.tx - bb.x * L.k)} ${fmt4(L.ty - bb.y * L.k)})`;
    const ns = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
    if (!item.svg.knock) {
      const inner = item.svg.inner.replaceAll('LPINK', color).replaceAll('LPKNOCK', 'none');
      return `<svg ${ns} ${size}><g transform="${tr}">${inner}</g></svg>`;
    }
    const inner = item.svg.inner.replaceAll('LPINK', '#FFFFFF').replaceAll('LPKNOCK', '#000000');
    return `<svg ${ns} ${size}><defs><mask id="lp-knockout" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><g transform="${tr}">${inner}</g></mask></defs><rect width="${W}" height="${H}" fill="${color}" mask="url(#lp-knockout)"/></svg>`;
  }
  const d = curvesToD(item.T.curves, p => [L.tx + (p.x - bb.x) * L.k, L.ty + (p.y - bb.y) * L.k]);
  return `<svg xmlns="http://www.w3.org/2000/svg" ${size}><path fill="${color}" fill-rule="evenodd" d="${d}"/></svg>`;
}
const fmt4 = n => String(Math.round(n * 10000) / 10000);

function pixelCanvas(item, scale) {
  // PNG direkt aus der Pixel-Maske (ohne Vektorisierung)
  const { w, h, ink, bbox } = item.A;
  const x0 = Math.max(0, bbox.x0 - 2), y0 = Math.max(0, bbox.y0 - 2), x1 = Math.min(w - 1, bbox.x1 + 2), y1 = Math.min(h - 1, bbox.y1 + 2);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const src = makeCanvas(cw, ch); const sctx = src.getContext('2d');
  const id = sctx.createImageData(cw, ch);
  const col = hexToRgb(G.color);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const o = (y * cw + x) * 4; id.data[o] = col[0]; id.data[o + 1] = col[1]; id.data[o + 2] = col[2];
    id.data[o + 3] = Math.round(ink[(y + y0) * w + x + x0] * 255);
  }
  sctx.putImageData(id, 0, 0);
  const bb = itemBBox(item);
  const L = layout(bb.w, bb.h, item.s);
  const out = makeCanvas(Math.round(G.W * scale), Math.round(G.H * scale));
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);
  ctx.drawImage(src, L.tx + (x0 - bb.x) * L.k, L.ty + (y0 - bb.y) * L.k, cw * L.k, ch * L.k);
  return out;
}
function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

async function pngBlob(item, scale) {
  let c;
  if (item.vmode !== 'recolor' && item.s.pngSource === 'pixel') c = pixelCanvas(item, scale);
  else c = await rasterizeSvg(buildSvg(item, scale), Math.round(G.W * scale), Math.round(G.H * scale));
  return new Promise(r => c.toBlob(r, 'image/png'));
}

function fileBase(item) { return `${item.base}_${G.W}x${G.H}`; }
function pngName(item, scale) { return fileBase(item) + (scale > 1 ? `@${scale}x` : '') + '.png'; }

