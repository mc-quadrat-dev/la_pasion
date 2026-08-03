/* preview-app.js – Steuer-Panel + Karten-Mounting für preview.html
 * (nur für die Vorschau; das Übergabe-Snippet ist pattern-embed.html) */
(function () {
  'use strict';

  // ---- Master-Zustand: startet bei den Engine-Defaults --------------------
  var state = Object.assign({}, PatternWave.DEFAULTS);

  // ---- Steuer-Schema (bewusst schlank; jeder Regler mit Info-Tooltip) ------
  // Der Loop bleibt IMMER perfekt – die Engine passt bei Bedarf automatisch an.
  var SCHEMA = [
    { group: 'Bewegung', items: [
      { key: 'loopDuration', label: 'Tempo (Loop-Dauer, s)', min: 4, max: 20, step: 0.5,
        info: 'Dauer eines kompletten Durchlaufs: Einblenden → Halten → Ausblenden → wieder von vorn. Größer = langsamer und ruhiger.' },
      { key: 'waveSpread', label: 'Wellen-Breite', min: 0.05, max: 0.6, step: 0.01,
        info: 'Wie stark die Elemente zeitlich gestaffelt erscheinen. Klein = fast gleichzeitig, groß = deutliche Welle, die über die Fläche läuft.' },
      { key: 'holdFraction', label: 'Halte-Dauer', min: 0, max: 0.5, step: 0.01,
        info: 'Anteil des Loops, in dem das komplette Pattern voll sichtbar stehen bleibt, bevor es wieder ausblendet.' },
      { key: 'fadeSoftness', label: 'Übergangs-Weichheit', min: 0.03, max: 0.3, step: 0.01,
        info: 'Wie weich ein einzelnes Element ein- und ausblendet. Klein = zügiges Auftauchen, groß = sanftes, langsames Überblenden.' },
      { key: 'direction', label: 'Richtung', type: 'select', options: ['ltr', 'rtl', 'ttb', 'btt', 'diag', 'diag-rev'],
        info: 'Laufrichtung der Welle. ltr = links→rechts, rtl = rechts→links, ttb = oben→unten, btt = unten→oben, diag = diagonal.' }
    ]},
    { group: 'Aussehen', items: [
      { key: 'scaleMin', label: 'Skalierung', min: 0.6, max: 1, step: 0.01,
        info: 'Startgröße beim Einblenden. 1 = kein Zoom; kleinere Werte lassen die Elemente beim Erscheinen sanft hineinwachsen.' },
      { key: 'rotateDeg', label: 'Rotation', min: 0, max: 20, step: 1,
        info: 'Wie stark sich ein Teil der Elemente beim Ein-/Ausblenden dreht (in Grad). 0 = keine Drehung. Beim vollen Sichtbarsein stehen alle wieder gerade.' },
      { key: 'coverWidthFactor', label: 'Pattern-Größe', min: 0.3, max: 1.2, step: 0.01, rebuild: true,
        info: 'Größe/Dichte des Patterns relativ zur Breite. Größer = größere Kacheln, Pattern reicht weiter nach rechts. (Mobil wird automatisch +30% skaliert.)' },
      { key: 'fadeStart', label: 'Rechts-Fade', min: 0.2, max: 1, step: 0.02, rebuild: true,
        info: 'Ab wo (von links) das Pattern nach rechts ausblendet. Kleiner = früher ausgeblendet → mehr ruhige Fläche für Text.' }
    ]}
  ];

  // ---- Presets (kompakt) ---------------------------------------------------
  var PRESETS = {
    'Ruhig': { loopDuration: 14, waveSpread: 0.28, fadeSoftness: 0.12, holdFraction: 0.18,
      direction: 'ltr', scaleMin: 0.94, rotateDeg: 3, coverWidthFactor: 0.62, fadeStart: 0.5 },
    'Deutliche Welle': { loopDuration: 10, waveSpread: 0.45, fadeSoftness: 0.08, holdFraction: 0.1,
      direction: 'ltr', scaleMin: 0.85, rotateDeg: 8, coverWidthFactor: 0.62, fadeStart: 0.5 },
    'Diagonal': { loopDuration: 11, waveSpread: 0.4, fadeSoftness: 0.1, holdFraction: 0.12,
      direction: 'diag', scaleMin: 0.88, rotateDeg: 6, coverWidthFactor: 0.62, fadeStart: 0.55 }
  };

  // ---- Karten mounten -----------------------------------------------------
  // Pattern bekommt eine eigene Ebene, damit das Text-Overlay erhalten bleibt.
  // Mobil-Karte: Pattern 30% größer (MOBILE_SCALE).
  var MOBILE_SCALE = 1.3;
  function mountCard(card, extraCfg) {
    var scale = card.classList.contains('mobile') ? MOBILE_SCALE : 1;
    var layer = document.createElement('div');
    layer.className = 'pattern-layer';
    layer.style.cssText = 'position:absolute;inset:0;z-index:1;';
    card.insertBefore(layer, card.firstChild);
    var cfg = Object.assign({}, state, { coverWidthFactor: state.coverWidthFactor * scale }, extraCfg || {});
    var w = PatternWave.fromPoints(layer, window.PW_TILE_POINTS, cfg);
    w.__scale = scale;
    w.__variant = card.classList.contains('mobile') ? 'mobile' : 'desktop';
    return w;
  }

  var waves = [];
  // render=pattern → Desktop ohne Text; render=strip → EINE kachelbare Reihe (GIF)
  var renderMode = /render=(desktop|mobile|pattern|strip)/.exec(location.hash || '');

  if (renderMode) {
    document.body.classList.add('render');
    var mode = renderMode[1];
    var keep = (mode === 'pattern' || mode === 'strip') ? 'desktop' : mode;
    var extra = mode === 'strip' ? { singleTile: true, jitter: 0 } : null;
    // nur die gewünschte Karte behalten
    document.querySelectorAll('.card-wrap').forEach(function (w) {
      var c = w.querySelector('.card');
      if (c && c.classList.contains(keep)) {
        if (mode === 'pattern' || mode === 'strip') { var ov = c.querySelector('.overlay'); if (ov) ov.remove(); }
        waves.push(mountCard(c, extra));
      } else { w.parentNode.removeChild(w); }
    });
  } else {
    ['cardDesktop', 'cardMobile'].forEach(function (id) {
      var c = document.getElementById(id);
      if (c) waves.push(mountCard(c));
    });
  }

  function applyAll(partial) {
    Object.assign(state, partial);
    waves.forEach(function (w) {
      var p = partial;
      // coverWidthFactor pro Karte mit ihrem Skalierungsfaktor multiplizieren
      if ('coverWidthFactor' in partial) {
        p = Object.assign({}, partial, { coverWidthFactor: partial.coverWidthFactor * (w.__scale || 1) });
      }
      w.setConfig(p);
    });
  }

  // ---- Panel bauen --------------------------------------------------------
  var inputs = {}; // key -> element

  function fmt(v) { return (typeof v === 'number') ? (Math.round(v * 100) / 100) : v; }

  function buildControls() {
    var root = document.getElementById('controls');
    if (!root) return;
    SCHEMA.forEach(function (g) {
      var gEl = document.createElement('div');
      gEl.className = 'group';
      gEl.innerHTML = '<h2>' + g.group + '</h2>';
      g.items.forEach(function (it) {
        var c = document.createElement('div');
        if (it.info) c.title = it.info; // Info bei längerem Hover (nativer Tooltip)
        var cur = state[it.key];
        if (it.type === 'check') {
          c.className = 'ctrl check';
          var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!cur;
          var lb = document.createElement('label'); lb.textContent = it.label;
          cb.addEventListener('change', function () { var o = {}; o[it.key] = cb.checked; applyAll(o); });
          c.appendChild(cb); c.appendChild(lb);
          inputs[it.key] = cb;
        } else if (it.type === 'select') {
          c.className = 'ctrl';
          c.innerHTML = '<div class="row"><label>' + it.label + '</label></div>';
          var sel = document.createElement('select');
          it.options.forEach(function (o) {
            var op = document.createElement('option'); op.value = o; op.textContent = o; sel.appendChild(op);
          });
          sel.value = cur;
          sel.addEventListener('change', function () { var o = {}; o[it.key] = sel.value; applyAll(o); });
          c.appendChild(sel);
          inputs[it.key] = sel;
        } else {
          c.className = 'ctrl';
          c.innerHTML = '<div class="row"><label>' + it.label + '</label><span class="val">' + fmt(cur) + '</span></div>';
          var rg = document.createElement('input');
          rg.type = 'range'; rg.min = it.min; rg.max = it.max; rg.step = it.step; rg.value = cur;
          var valEl = c.querySelector('.val');
          var evt = it.rebuild ? 'change' : 'input';
          rg.addEventListener('input', function () { valEl.textContent = fmt(parseFloat(rg.value)); });
          rg.addEventListener(evt, function () { var o = {}; o[it.key] = parseFloat(rg.value); applyAll(o); });
          c.appendChild(rg);
          inputs[it.key] = rg;
        }
        gEl.appendChild(c);
      });
      root.appendChild(gEl);
    });
  }

  function syncInputs() {
    Object.keys(inputs).forEach(function (k) {
      var el = inputs[k];
      if (el.type === 'checkbox') el.checked = !!state[k];
      else el.value = state[k];
      var val = el.parentNode && el.parentNode.querySelector ? el.parentNode.querySelector('.val') : null;
      if (val && el.type === 'range') val.textContent = fmt(parseFloat(el.value));
    });
  }

  function buildPresets() {
    var root = document.getElementById('presets');
    if (!root) return;
    Object.keys(PRESETS).forEach(function (name) {
      var b = document.createElement('button');
      b.textContent = name;
      b.addEventListener('click', function () { applyAll(PRESETS[name]); syncInputs(); });
      root.appendChild(b);
    });
  }

  // ---- "Werte kopieren" ---------------------------------------------------
  var CONFIG_KEYS = [
    'loopDuration','waveSpread','fadeSoftness','holdFraction','jitter','easing','direction',
    'opacityMin','opacityMax','scaleShare','scaleMin','rotateShare','rotateDeg','rotateDir',
    'shimmerEnabled','shimmerAmount','shimmerSpeed','driftEnabled','driftAmount',
    'coverWidthFactor','fadeStart','fadeEnd'
  ];
  function configSnippet() {
    var lines = CONFIG_KEYS.map(function (k) {
      var v = state[k];
      if (typeof v === 'string') v = "'" + v + "'";
      return '  ' + k + ': ' + v;
    });
    return 'var CONFIG = {\n' + lines.join(',\n') + '\n};';
  }
  function initCopy() {
    var btn = document.getElementById('copyBtn');
    var out = document.getElementById('codeout');
    var hint = document.getElementById('copyHint');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var code = configSnippet();
      out.style.display = 'block';
      out.value = code;
      out.select();
      var done = function () { hint.textContent = '✓ Kopiert – in pattern-embed.html einsetzen.'; };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done, function () { document.execCommand('copy'); done(); });
      } else { try { document.execCommand('copy'); } catch (e) {} done(); }
    });
  }

  // ---- Export (MP4 mit Text · GIF nur Pattern) ----------------------------
  var EXPORT = { mp4Fps: 30, gifWidth: 1000, gifFps: 12 };

  function waveByVariant(v) {
    for (var i = 0; i < waves.length; i++) if (waves[i].__variant === v) return waves[i];
    return waves[0];
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function setStatus(t) { var s = document.getElementById('exportStatus'); if (s) s.textContent = t; }
  function downloadBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // aktuellen SVG-Zustand einer Karte als Bild (data-URI) rastern
  function svgFrameImage(wave) {
    var svg = wave.svg;
    var coverW = parseFloat(svg.style.width);
    var totalH = parseFloat(svg.style.height);
    var clone = svg.cloneNode(true);
    clone.setAttribute('width', coverW);
    clone.setAttribute('height', totalH);
    var str = new XMLSerializer().serializeToString(clone);
    var uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str);
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = function () { rej(new Error('SVG-Rasterung fehlgeschlagen')); };
      img.src = uri;
    });
  }
  // Pattern (mit BG + Rechts-Fade, links angedockt) auf den Canvas zeichnen
  function drawPatternFrame(ctx, wave, W, H) {
    ctx.fillStyle = wave.config.bg || '#26213f';
    ctx.fillRect(0, 0, W, H);
    return svgFrameImage(wave).then(function (img) {
      var cardW = wave.container.clientWidth;
      var coverW = parseFloat(wave.svg.style.width);
      var totalH = parseFloat(wave.svg.style.height);
      var scale = W / cardW;
      ctx.drawImage(img, 0, 0, coverW * scale, totalH * scale);
    });
  }

  // Text-Overlay wie in der Karte (Näherung der CSS-Positionen; cqw ≙ 1% Breite)
  function roundRect(ctx, x, y, w, h, r) {
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); return; }
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function drawPlay(ctx, rightX, bottomY, Fp, padX, padY, gold) {
    ctx.font = '500 ' + Fp + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    var iconW = Fp * 1.05, gap = Fp * 0.5;
    var textW = ctx.measureText('Play').width;
    var bw = padX * 2 + iconW + gap + textW;
    var bh = Fp + padY * 2;
    var bx = rightX - bw, by = bottomY - bh;
    ctx.fillStyle = gold;
    roundRect(ctx, bx, by, bw, bh, Fp * 0.5); ctx.fill();
    // Waveform (5 Balken) analog zum SVG-Icon
    var bars = [0.38, 0.72, 1.0, 0.62, 0.38];
    var barW = iconW / 9, cx = bx + padX + iconW / 2, cy = by + bh / 2;
    ctx.fillStyle = '#ffffff';
    for (var i = 0; i < 5; i++) {
      var hh = bars[i] * Fp * 0.92, xx = cx + (i - 2) * (barW * 2);
      roundRect(ctx, xx - barW / 2, cy - hh / 2, barW, hh, barW / 2); ctx.fill();
    }
    // "Play"
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Play', bx + padX + iconW + gap, cy + Fp * 0.02);
    ctx.textBaseline = 'alphabetic';
  }
  function drawOverlay(ctx, variant, W, H) {
    var gold = '#b3873f';
    ctx.fillStyle = '#ffffff';
    if (variant === 'mobile') {
      var tx = 0.09 * W, tSize = 0.11 * W, pSize = 0.064 * W;
      var baseTop = H * (1 - 0.26); // ov-text bottom:26%
      var lh = pSize * 1.35;
      // Textblock von unten aufbauen: Titel oben, 2 Untertitel-Zeilen darunter
      var titleY = baseTop - lh * 2 - pSize * 0.4;
      ctx.font = '400 ' + tSize + 'px Georgia, "Times New Roman", serif';
      ctx.fillText('Sound of Conil', tx, titleY);
      ctx.font = '400 ' + pSize + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      var py = titleY + tSize * 0.55 + lh;
      ['Listen to the sounds that', 'make Conil unspoken.'].forEach(function (line, i) {
        ctx.fillText(line, tx, py + i * lh);
      });
      drawPlay(ctx, W - 0.08 * W, H - 0.065 * H, 0.06 * W, 0.06 * W * 1.0, 0.06 * W * 0.5, gold);
    } else {
      var tx2 = 0.14 * W, tSize2 = 0.085 * W, pSize2 = 0.044 * W;
      var titleY2 = 0.40 * H;
      ctx.font = '400 ' + tSize2 + 'px Georgia, "Times New Roman", serif';
      ctx.fillText('Sound of Conil', tx2, titleY2);
      ctx.font = '400 ' + pSize2 + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      var lh2 = pSize2 * 1.35, py2 = titleY2 + tSize2 * 0.5 + lh2;
      ['Listen to the sounds', 'that make Conil', 'unspoken.'].forEach(function (line, i) {
        ctx.fillText(line, tx2, py2 + i * lh2);
      });
      drawPlay(ctx, W - 0.06 * W, H - 0.09 * H, 0.04 * W, 0.04 * W * 1.1, 0.04 * W * 0.55, gold);
    }
  }

  function evenUp(n) { n = Math.round(n); return n % 2 ? n + 1 : n; }

  async function exportVideo(variant) {
    if (!window.MediaRecorder) { setStatus('MediaRecorder wird von diesem Browser nicht unterstützt.'); return; }
    var wave = waveByVariant(variant);
    var cardW = wave.container.clientWidth, cardH = wave.container.clientHeight;
    var W = evenUp(variant === 'mobile' ? 720 : 1280);
    var H = evenUp(W * cardH / cardW);
    var canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    var fps = EXPORT.mp4Fps, loop = wave.config.loopDuration, N = Math.round(fps * loop);
    var mimes = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    var mime = mimes.filter(function (m) { return MediaRecorder.isTypeSupported(m); })[0] || '';
    var stream = canvas.captureStream(0);
    var track = stream.getVideoTracks()[0];
    var rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 12000000 } : { videoBitsPerSecond: 12000000 });
    var chunks = []; rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    var stopped = new Promise(function (res) { rec.onstop = res; });

    var saved = wave.config.respectReducedMotion; wave.config.respectReducedMotion = false;
    waves.forEach(function (w) { w.pause(); });
    rec.start();
    for (var i = 0; i < N; i++) {
      wave.renderAt(i / fps);
      await drawPatternFrame(ctx, wave, W, H);
      drawOverlay(ctx, variant, W, H);
      if (track.requestFrame) track.requestFrame(); else if (stream.requestFrame) stream.requestFrame();
      setStatus('Video ' + variant + ': Frame ' + (i + 1) + '/' + N + ' …');
      await sleep(1000 / fps);
    }
    rec.stop(); await stopped;
    wave.config.respectReducedMotion = saved;
    waves.forEach(function (w) { w.play(); });

    var ext = mime.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
    var blob = new Blob(chunks, { type: mime || 'video/webm' });
    downloadBlob(blob, 'pattern-' + variant + '.' + ext);
    setStatus('✓ pattern-' + variant + '.' + ext + ' (' + (blob.size / 1e6).toFixed(1) + ' MB)' +
      (ext === 'webm' ? ' · dein Browser kann kein MP4 → WebM (mit dem Node-Script gibt es echtes MP4).' : ''));
  }

  // Offscreen-„Strip": genau EINE Kachel (singleTile) ohne Jitter → nahtlos
  // vertikal kachelbar. Klein → kleine GIF-Datei.
  function makeStripWave(W) {
    var host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-99999px;top:0;width:' + W + 'px;height:400px;';
    document.body.appendChild(host);
    var cfg = Object.assign({}, state, { singleTile: true, jitter: 0 });
    var wave = PatternWave.fromPoints(host, window.PW_TILE_POINTS, cfg);
    return { wave: wave, host: host };
  }

  async function exportGIF() {
    if (!window.gifenc) { setStatus('GIF-Encoder nicht geladen.'); return; }
    var W = evenUp(EXPORT.gifWidth);
    var strip = makeStripWave(W);
    var wave = strip.wave;
    var stripH = Math.round(parseFloat(wave.svg.style.height)); // genau EINE Kachel hoch
    var H = evenUp(stripH);
    var canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    var fps = EXPORT.gifFps, loop = wave.config.loopDuration, N = Math.round(fps * loop);
    var GIFEncoder = window.gifenc.GIFEncoder, quantize = window.gifenc.quantize, applyPalette = window.gifenc.applyPalette;

    wave.config.respectReducedMotion = false;
    wave.pause();

    // Palette aus einem vollen Frame (Loop-Mitte)
    wave.renderAt(loop * 0.5);
    await drawStripFrame(ctx, wave, W, H);
    var palette = quantize(ctx.getImageData(0, 0, W, H).data, 256);

    var enc = GIFEncoder();
    var delay = Math.round(1000 / fps);
    for (var i = 0; i < N; i++) {
      wave.renderAt(i / fps);
      await drawStripFrame(ctx, wave, W, H);
      var idx = applyPalette(ctx.getImageData(0, 0, W, H).data, palette);
      enc.writeFrame(idx, W, H, i === 0 ? { palette: palette, delay: delay, repeat: 0 } : { palette: palette, delay: delay });
      setStatus('GIF-Reihe: Frame ' + (i + 1) + '/' + N + ' …');
      await sleep(0);
    }
    enc.finish();
    wave.destroy(); strip.host.remove();

    var blob = new Blob([enc.bytes()], { type: 'image/gif' });
    downloadBlob(blob, 'pattern-row.gif');
    setStatus('✓ pattern-row.gif (' + (blob.size / 1e6).toFixed(1) + ' MB · ' + W + '×' + H +
      ' · eine Kachel-Reihe, vertikal wiederholbar)');
  }
  // Strip zeichnen: exakt eine Kachelhöhe, links angedockt + Rechts-Fade, dunkler BG
  function drawStripFrame(ctx, wave, W, H) {
    ctx.fillStyle = wave.config.bg || '#26213f';
    ctx.fillRect(0, 0, W, H);
    return svgFrameImage(wave).then(function (img) {
      var coverW = parseFloat(wave.svg.style.width);
      ctx.drawImage(img, 0, 0, coverW, H); // Host-Breite == W → Maßstab 1:1
    });
  }

  function runExport(fn) {
    var btns = document.querySelectorAll('.exp-btn');
    btns.forEach(function (b) { b.disabled = true; });
    Promise.resolve().then(fn).catch(function (e) { setStatus('Fehler: ' + e.message); console.error(e); })
      .then(function () { btns.forEach(function (b) { b.disabled = false; }); });
  }

  function buildExports() {
    var root = document.getElementById('exports');
    if (!root) return;
    var g = document.createElement('div');

    var row = document.createElement('div'); row.className = 'exp-row';
    [['MP4 Desktop', function () { return exportVideo('desktop'); }, 'Nimmt die Desktop-Karte inkl. Text als MP4 auf (aktuelle Einstellungen, ein Loop). In aktuellem Chrome echtes MP4, sonst WebM.'],
     ['MP4 Mobil', function () { return exportVideo('mobile'); }, 'Nimmt die mobile Karte (Hochformat, Pattern +30%) inkl. Text als MP4 auf.'],
     ['GIF – Pattern-Reihe', exportGIF, 'GIF nur vom Pattern (ohne Text), als schmale Reihe von genau einer Kachelhöhe – nahtlos vertikal wiederholbar, dunkler Hintergrund. Klein & als Endlos-Loop.']].forEach(function (def) {
      var b = document.createElement('button'); b.className = 'exp-btn'; b.textContent = def[0];
      if (def[2]) b.title = def[2];
      b.addEventListener('click', function () { runExport(def[1]); });
      row.appendChild(b);
    });
    g.appendChild(row);

    // kleine GIF-Regler
    var mkSel = function (label, opts, val, on) {
      var c = document.createElement('div'); c.className = 'ctrl';
      c.innerHTML = '<div class="row"><label>' + label + '</label></div>';
      var s = document.createElement('select');
      opts.forEach(function (o) { var op = document.createElement('option'); op.value = o; op.textContent = o; s.appendChild(op); });
      s.value = val; s.addEventListener('change', function () { on(parseFloat(s.value)); });
      c.appendChild(s); return c;
    };
    g.appendChild(mkSel('GIF-Breite (px)', [600, 800, 1000, 1200], EXPORT.gifWidth, function (v) { EXPORT.gifWidth = v; }));
    g.appendChild(mkSel('GIF-FPS', [8, 10, 12, 15], EXPORT.gifFps, function (v) { EXPORT.gifFps = v; }));

    var st = document.createElement('p'); st.className = 'hint'; st.id = 'exportStatus';
    st.textContent = 'MP4 = Karte inkl. Text (aktuelle Einstellungen/Loop). GIF = nur Pattern, dunkler Hintergrund. GIFs werden groß → moderate Breite/FPS wählen.';
    g.appendChild(st);
    root.appendChild(g);
  }

  // ---- Start --------------------------------------------------------------
  if (!renderMode) { buildPresets(); buildControls(); buildExports(); initCopy(); }

  var rt;
  window.addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () { waves.forEach(function (w) { w.rebuild(); }); }, 160);
  });

  waves.forEach(function (w) { w.play(); });
  window.patternWaves = waves;
})();
