/* =============================================================================
 * PatternWave – animiertes SVG-Hintergrund-Pattern ("Sound of Conil")
 * -----------------------------------------------------------------------------
 * Framework-unabhängig, keine Abhängigkeiten. Bindet ein einzelnes Kachel-SVG
 * (das Basis-Tile) in einen Container ein, wiederholt es vertikal und animiert
 * jedes Polygon einzeln als sanfte "Welle".
 *
 * Bewegungsidee:
 *   - Einblenden als Welle von LINKS nach RECHTS   (Startverzögerung ∝ x)
 *   - kurzes Verharren (alle Elemente sichtbar = wie das Stand-Bild)
 *   - Ausblenden als Welle von RECHTS nach LINKS   (Startverzögerung ∝ 1−x)
 *   - kurze Pause, dann von vorn (nahtloser Loop)
 *
 * Alle sichtbaren Eigenschaften hängen an EINEM CONFIG-Objekt (siehe DEFAULTS).
 * Die Werte lassen sich zur Laufzeit ändern (instance.setConfig({...})).
 *
 * Deterministisch: renderAt(t) berechnet den Frame allein aus der Zeit t
 * (keine Zufallszahlen pro Frame) → identisch bei jedem Aufruf, ideal fürs
 * bildgenaue MP4-Rendering.
 * ========================================================================== */
(function (global) {
  'use strict';

  var VBW = 964.1;      // viewBox-Breite des Basis-Tiles
  var TILE_H = 342.11;  // vertikale Kachel-Periode (nahtlose Wiederholung)

  // ---- Standard-Konfiguration --------------------------------------------
  // Diese Werte sind die "Single Source of Truth". Das Vorschau-Panel schreibt
  // live in eine Kopie hiervon; der "Werte kopieren"-Button gibt genau dieses
  // Objekt als Code aus.
  var DEFAULTS = {
    // — Tempo / Welle —  (Werte sind loop-sicher: die Engine erzwingt immer einen
    //   sauberen, leeren Gap → perfekter, nahtloser Loop, egal was eingestellt wird)
    loopDuration: 18,     // Sekunden pro kompletter Ein-/Ausblend-Zyklus
    waveSpread: 0.38,     // Wie breit die Welle über die Fläche gestaffelt ist (0..1 des Zyklus)
    fadeSoftness: 0.06,   // Ein-/Ausblend-Dauer eines einzelnen Elements (0..1 des Zyklus)
    holdFraction: 0.3,    // Anteil des Zyklus, in dem alles voll sichtbar bleibt
    jitter: 0.03,         // Zufalls-Streuung der Startzeiten (nur vorwärts, 0 = mechanisch)
    easing: 'smooth',     // 'linear' | 'sine' | 'smooth' | 'back'
    direction: 'ltr',     // 'ltr' | 'rtl' | 'ttb' | 'btt' | 'diag' | 'diag-rev'

    // — Charakter pro Element —
    opacityMin: 0,        // Deckkraft im "verschwunden"-Zustand (0 = Loop startet/endet leer)
    opacityMax: 1.0,      // Deckkraft im "voll sichtbar"-Zustand
    scaleShare: 0.6,      // Anteil Elemente, die skalieren (0..1)
    scaleMin: 0.9,        // Startgröße beim Einblenden (1 = kein Skalieren)
    rotateShare: 0.3,     // Anteil Elemente, die rotieren (0..1)
    rotateDeg: 5,         // maximaler Drehwinkel (Grad), wird zum Peak hin auf 0 abgebaut
    rotateDir: 'random',  // 'cw' | 'ccw' | 'random'

    // — Zusatz-Bewegungen —
    shimmerEnabled: false,
    shimmerAmount: 0.1,   // Amplitude des Dauer-Pulsierens (Deckkraft)
    shimmerSpeed: 1,      // Pulse pro Loop (wird auf ganze Zahl gerundet → loop-periodisch)
    driftEnabled: false,
    driftAmount: 4,       // max. Positions-Versatz beim Ein-/Ausblenden (SVG-Einheiten)

    // — Layout / Darstellung —
    coverWidthFactor: 0.62, // Basis-Tile-Breite relativ zur Container-Breite
    singleTile: false,    // true = genau EINE Kachel (für kachelbare Strip-/GIF-Exporte)
    fadeStart: 0.5,       // horizontaler Rechts-Fade: ab hier (0..1 der Tile-Breite) beginnt das Ausblenden
    fadeEnd: 1,           // ... hier ist es komplett ausgeblendet
    bg: '#26213f',        // Hintergrundfarbe der Fläche
    fill: '#3e3763',      // Farbe der Pattern-Elemente

    // — Verhalten —
    fps: 30,              // Bildrate-Drosselung im Echtzeit-Betrieb
    respectReducedMotion: true // bei prefers-reduced-motion: statisch, voll sichtbar
  };

  // ---- kleine Helfer ------------------------------------------------------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  // deterministischer PRNG (mulberry32), damit jitter/rotation/shimmer pro
  // Element fix sind (reproduzierbar über alle Seeks hinweg)
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Punkt-String → Zahlen-Array; Geometrie ohne DOM-Messung
  function parsePoints(str) {
    return (str || '').trim().split(/[\s,]+/).map(Number).filter(function (n) { return !isNaN(n); });
  }
  function bboxOf(nums) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (var i = 0; i + 1 < nums.length; i += 2) {
      var x = nums[i], y = nums[i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }
  function offsetPointsStr(nums, dy) {
    var out = [];
    for (var i = 0; i + 1 < nums.length; i += 2) { out.push(nums[i], nums[i + 1] + dy); }
    return out.join(' ');
  }

  function easeFn(name) {
    switch (name) {
      case 'linear': return function (x) { return x; };
      case 'smooth': return function (x) { return x * x * (3 - 2 * x); };
      case 'back':   return function (x) { var c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
      case 'sine':
      default:       return function (x) { return 0.5 - 0.5 * Math.cos(Math.PI * x); };
    }
  }

  // ---- Instanz ------------------------------------------------------------
  function PatternWave(container, tileSource, userConfig) {
    this.container = container;
    this.tileSource = tileSource; // <svg> oder <g> mit den Basis-<polygon>en
    this.config = Object.assign({}, DEFAULTS, userConfig || {});
    this.els = [];       // { node, xn, yn, u, rot, rotSign, scales, jit, shPhase, driftAng }
    this.contentMaxX = VBW;
    this._raf = null;
    this._lastFrame = -1;
    this._t0 = null;
    this._paused = false;
    this._ease = easeFn(this.config.easing);
    this._build();
    this._recomputeWave();
    PatternWave._instances.push(this);
  }

  PatternWave._instances = [];

  PatternWave.prototype._basePolys = function () {
    // Polygone aus der Quelle einsammeln (nur die Pattern-Elemente, nicht den
    // Hintergrund-<rect>).
    var src = this.tileSource;
    var polys = src.querySelectorAll('polygon, path');
    return Array.prototype.slice.call(polys);
  };

  PatternWave.prototype._build = function () {
    var cfg = this.config;
    var c = this.container;
    c.innerHTML = '';
    c.style.position = c.style.position || 'relative';
    c.style.overflow = 'hidden';
    c.style.background = cfg.bg;

    var rect = c.getBoundingClientRect();
    var cw = rect.width || c.clientWidth || 800;
    var ch = rect.height || c.clientHeight || 600;

    var coverW = cw * cfg.coverWidthFactor;
    var unitPx = coverW / VBW;
    var tilePx = TILE_H * unitPx;
    // singleTile: genau eine Kachel (nahtlos vertikal kachelbar → schmaler GIF-Strip)
    var nTiles = cfg.singleTile ? 1 : Math.max(1, Math.ceil(ch / tilePx) + 1);
    var vbH = nTiles * TILE_H;

    var svgns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + VBW + ' ' + vbH);
    svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
    svg.style.position = 'absolute';
    svg.style.left = '0';
    svg.style.top = '0';
    svg.style.width = coverW + 'px';
    svg.style.height = (nTiles * tilePx) + 'px';
    svg.style.pointerEvents = 'none';
    this.svg = svg;
    // früh einhängen, damit getBBox() unten zuverlässig misst
    c.appendChild(svg);

    // Rechts-Fade als Maske (horizontaler Verlauf über die Tile-Breite)
    var uid = 'pwmask_' + (PatternWave._instances.length) + '_' + Math.floor(vbH);
    var defs = document.createElementNS(svgns, 'defs');
    var grad = document.createElementNS(svgns, 'linearGradient');
    grad.setAttribute('id', uid + '_g');
    grad.setAttribute('x1', '0'); grad.setAttribute('y1', '0');
    grad.setAttribute('x2', '1'); grad.setAttribute('y2', '0');
    var stops = [
      [0, 1], [cfg.fadeStart, 1], [cfg.fadeEnd, 0], [1, 0]
    ];
    stops.forEach(function (s) {
      var st = document.createElementNS(svgns, 'stop');
      st.setAttribute('offset', (s[0] * 100) + '%');
      st.setAttribute('stop-color', '#fff');
      st.setAttribute('stop-opacity', String(s[1]));
      grad.appendChild(st);
    });
    var mask = document.createElementNS(svgns, 'mask');
    mask.setAttribute('id', uid);
    mask.setAttribute('maskUnits', 'objectBoundingBox');
    mask.setAttribute('maskContentUnits', 'objectBoundingBox');
    var mrect = document.createElementNS(svgns, 'rect');
    mrect.setAttribute('x', '0'); mrect.setAttribute('y', '0');
    mrect.setAttribute('width', '1'); mrect.setAttribute('height', '1');
    mrect.setAttribute('fill', 'url(#' + uid + '_g)');
    mask.appendChild(mrect);
    defs.appendChild(grad);
    defs.appendChild(mask);
    svg.appendChild(defs);

    var group = document.createElementNS(svgns, 'g');
    group.setAttribute('mask', 'url(#' + uid + ')');
    svg.appendChild(group);

    // Basis-Polygone als Punkt-Arrays + Geometrie (kein DOM-getBBox nötig)
    var baseNodes = this._basePolys();
    var base = baseNodes.map(function (n) {
      var nums = parsePoints(n.getAttribute('points') || '');
      return { nums: nums, bb: bboxOf(nums) };
    });
    var maxX = 0;
    base.forEach(function (b) { if (b.bb.x1 > maxX) maxX = b.bb.x1; });
    this.contentMaxX = maxX || VBW;
    this.els = [];

    // Kanten-Polygone klassifizieren + Naht-Paare (untere↔obere Hälfte) bestimmen.
    // So laufen über die Kachel-Naht laufende Formen später als EINE Einheit.
    var EPS = 0.6, BOT = TILE_H + 0.18; // Unterkante ≈ 342.29
    var isTop = {}, isBot = {}, topIdx = [], botIdx = [];
    base.forEach(function (b, j) {
      if (b.bb.y0 <= 0.18 + EPS) { isTop[j] = true; topIdx.push(j); }
      if (b.bb.y1 >= BOT - EPS)  { isBot[j] = true; botIdx.push(j); }
    });
    var pairOf = {}; // bottomIndex -> topIndex (bester x-Überlapp)
    botIdx.forEach(function (bj) {
      var bb = base[bj].bb, best = -1, bestO = 0;
      topIdx.forEach(function (tj) {
        var o = Math.min(bb.x1, base[tj].bb.x1) - Math.max(bb.x0, base[tj].bb.x0);
        if (o > bestO) { bestO = o; best = tj; }
      });
      if (best >= 0 && bestO > 1) pairOf[bj] = best;
    });

    var self = this, rng = mulberry32(1337);
    function cx(b) { return (b.bb.x0 + b.bb.x1) / 2; }
    function cy(b) { return (b.bb.y0 + b.bb.y1) / 2; }
    function makePoly(nums, dy, fadeOnly) {
      var p = document.createElementNS(svgns, 'polygon');
      p.setAttribute('points', offsetPointsStr(nums, dy));
      p.setAttribute('fill', cfg.fill);
      if (!fadeOnly) { p.style.transformBox = 'fill-box'; p.style.transformOrigin = 'center'; }
      p.style.willChange = fadeOnly ? 'opacity' : 'transform, opacity';
      return p;
    }
    function pushUnit(node, cxAbs, cyAbs, fadeOnly) {
      var r0 = rng(), r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng();
      self.els.push({
        node: node,
        cx: cxAbs, cy: cyAbs,
        xn: clamp01(cxAbs / self.contentMaxX),
        yn: clamp01((((cyAbs % TILE_H) + TILE_H) % TILE_H) / TILE_H),
        u: 0,
        fadeOnly: !!fadeOnly,
        doRot: !fadeOnly && (r0 < cfg.rotateShare),
        doScale: !fadeOnly && (r1 < cfg.scaleShare),
        rotSign: r2 < 0.5 ? -1 : 1,
        jit: r3,               // 0..1 (nur Vorwärts-Versatz → Loop bleibt sauber)
        shPhase: r4,           // 0..1
        driftAng: r5 * Math.PI * 2
      });
    }

    // 1) Innen-Polygone: pro Kachel einzeln (Offset in die Punkte eingebacken)
    for (var i = 0; i < nTiles; i++) {
      var dy = i * TILE_H;
      for (var j = 0; j < base.length; j++) {
        if (isTop[j] || isBot[j]) continue;
        var b = base[j];
        var node = makePoly(b.nums, dy, false);
        group.appendChild(node);
        pushUnit(node, cx(b), cy(b) + dy, false);
      }
    }

    // 2) Naht-Einheiten: untere Hälfte (Kachel i) + obere Hälfte (Kachel i+1)
    //    in EINER animierten <g> → gemeinsame Zeit + gemeinsamer Mittelpunkt auf der Naht.
    for (var s = 0; s < nTiles - 1; s++) {
      var sy = s * TILE_H;
      Object.keys(pairOf).forEach(function (bjStr) {
        var bj = +bjStr, tj = pairOf[bj];
        var g = document.createElementNS(svgns, 'g');
        g.style.transformBox = 'fill-box';
        g.style.transformOrigin = 'center';
        g.style.willChange = 'transform, opacity';
        g.appendChild(makePoly(base[bj].nums, sy, false));            // untere Hälfte
        g.appendChild(makePoly(base[tj].nums, sy + TILE_H, false));   // obere Hälfte (nächste Kachel)
        group.appendChild(g);
        pushUnit(g, cx(base[bj]), sy + TILE_H, false);                // Wave-Pos = x der Form, y = Naht
      });
    }

    // 3) Karten-Randhälften ohne Partner (oberste/unterste Kante): nur Opacity → kein Aufreißen
    topIdx.forEach(function (tj) {
      var b = base[tj], node = makePoly(b.nums, 0, true);
      group.appendChild(node);
      pushUnit(node, cx(b), cy(b), true);
    });
    var lastDy = (nTiles - 1) * TILE_H;
    botIdx.forEach(function (bj) {
      var b = base[bj], node = makePoly(b.nums, lastDy, true);
      group.appendChild(node);
      pushUnit(node, cx(b), cy(b) + lastDy, true);
    });
  };

  // Wellen-Position u pro Element aus der Richtung ableiten (0 = zuerst dran)
  PatternWave.prototype._recomputeWave = function () {
    var dir = this.config.direction;
    for (var i = 0; i < this.els.length; i++) {
      var e = this.els[i], u;
      switch (dir) {
        case 'rtl':      u = 1 - e.xn; break;
        case 'ttb':      u = e.yn; break;
        case 'btt':      u = 1 - e.yn; break;
        case 'diag':     u = (e.xn + e.yn) / 2; break;
        case 'diag-rev': u = ((1 - e.xn) + e.yn) / 2; break;
        case 'ltr':
        default:         u = e.xn; break;
      }
      e.u = clamp01(u);
    }
  };

  // Deckkraft/Transform für Zeit t (Sekunden) berechnen und anwenden.
  PatternWave.prototype.renderAt = function (t) {
    var cfg = this.config;

    if (cfg.respectReducedMotion && PatternWave._reducedMotion) {
      return this._renderStatic();
    }

    var loop = Math.max(0.1, cfg.loopDuration);
    var c = ((t % loop) + loop) % loop / loop; // 0..1

    // ----- Loop-Garantie -----------------------------------------------------
    // Budget aus Einblend-Spanne (spread+ramp+jitter), Halte-Phase und einem
    // ERZWUNGENEN leeren Gap. Passt das nicht in einen Zyklus, wird alles
    // proportional herunterskaliert. So ist der Loop IMMER perfekt & nahtlos:
    // bei c=0 und im Gap ist jedes Element env=0 (leer), egal welche Regler.
    var GAP_MIN = 0.05;
    var spread = Math.max(0, cfg.waveSpread);
    var ramp = Math.max(0.001, cfg.fadeSoftness);
    var hold = Math.max(0, cfg.holdFraction);
    var jit = Math.max(0, cfg.jitter);
    var span = spread + ramp + jit;          // Ein- bzw. Ausblend-Spanne inkl. max. Jitter
    var total = 2 * span + hold;
    var maxTotal = 1 - GAP_MIN;
    if (total > maxTotal) { var k = maxTotal / total; spread *= k; ramp *= k; hold *= k; jit *= k; span = spread + ramp + jit; }
    var disStart = span + hold;              // Beginn der Ausblend-Phase
    var ease = this._ease;
    var shCyc = Math.max(1, Math.round(cfg.shimmerSpeed || 1)); // ganze Zyklen → periodisch

    for (var i = 0; i < this.els.length; i++) {
      var e = this.els[i];
      var jd = e.jit * jit;                  // 0..jit (nur vorwärts)
      var appearAt = e.u * spread + jd;
      var disappearAt = disStart + (1 - e.u) * spread + jd;

      var envIn = clamp01((c - appearAt) / ramp);
      var envOut = clamp01((c - disappearAt) / ramp);
      var env = clamp01(envIn - envOut);      // 0..1 roh
      var e2 = ease(env);                     // geglättet

      // Deckkraft
      var op = cfg.opacityMin + (cfg.opacityMax - cfg.opacityMin) * e2;
      if (cfg.shimmerEnabled && cfg.shimmerAmount > 0) {
        var ph = 2 * Math.PI * (shCyc * (t / loop) + e.shPhase);
        op += cfg.shimmerAmount * Math.sin(ph) * e2; // *e2 → im leeren Gap bleibt es leer
      }
      op = clamp01(op);

      // Transform (scale + rotate um den eigenen Mittelpunkt, optional drift).
      // fadeOnly-Einheiten (Karten-Randhälften) bekommen KEIN Transform → kein Aufreißen.
      var tf = '';
      if (!e.fadeOnly && cfg.driftEnabled && cfg.driftAmount > 0) {
        var d = cfg.driftAmount * (1 - e2);
        tf += 'translate(' + (Math.cos(e.driftAng) * d).toFixed(2) + 'px,' +
              (Math.sin(e.driftAng) * d).toFixed(2) + 'px) ';
      }
      if (!e.fadeOnly && e.doScale && cfg.scaleMin < 1) {
        var s = cfg.scaleMin + (1 - cfg.scaleMin) * e2;
        tf += 'scale(' + s.toFixed(4) + ') ';
      }
      if (!e.fadeOnly && e.doRot && cfg.rotateDeg > 0) {
        var sign = cfg.rotateDir === 'cw' ? 1 : (cfg.rotateDir === 'ccw' ? -1 : e.rotSign);
        var ang = cfg.rotateDeg * (1 - e2) * sign;   // beim Peak (e2=1) exakt 0° → ruhig/lesbar
        tf += 'rotate(' + ang.toFixed(2) + 'deg)';
      }

      var node = e.node;
      node.style.opacity = op.toFixed(3);
      node.style.transform = tf;
    }
  };

  PatternWave.prototype._renderStatic = function () {
    for (var i = 0; i < this.els.length; i++) {
      var n = this.els[i].node;
      n.style.opacity = String(this.config.opacityMax);
      n.style.transform = '';
    }
  };

  // ---- Steuerung ----------------------------------------------------------
  PatternWave.prototype.play = function () {
    if (!this._paused && this._raf) return;
    this._paused = false;
    var self = this;
    var frameMs = 1000 / Math.max(1, this.config.fps);
    function tick(now) {
      if (self._paused) { self._raf = null; return; }
      if (self._t0 == null) self._t0 = now;
      if (now - self._lastFrame >= frameMs || self._lastFrame < 0) {
        self._lastFrame = now;
        self.renderAt((now - self._t0) / 1000);
      }
      self._raf = global.requestAnimationFrame(tick);
    }
    this._raf = global.requestAnimationFrame(tick);
  };

  PatternWave.prototype.pause = function () {
    this._paused = true;
    if (this._raf) { global.cancelAnimationFrame(this._raf); this._raf = null; }
  };

  PatternWave.prototype.setConfig = function (partial) {
    var needWave = partial && ('direction' in partial);
    var needRebuild = partial && (
      'coverWidthFactor' in partial || 'fadeStart' in partial ||
      'fadeEnd' in partial || 'bg' in partial || 'fill' in partial ||
      'scaleShare' in partial || 'rotateShare' in partial
    );
    Object.assign(this.config, partial || {});
    this._ease = easeFn(this.config.easing);
    if (needRebuild) { this._build(); this._recomputeWave(); }
    else if (needWave) { this._recomputeWave(); }
  };

  PatternWave.prototype.rebuild = function () {
    var wasPaused = this._paused;
    this._build();
    this._recomputeWave();
    if (!wasPaused) { this._lastFrame = -1; }
  };

  PatternWave.prototype.destroy = function () {
    this.pause();
    if (this.container) this.container.innerHTML = '';
    var idx = PatternWave._instances.indexOf(this);
    if (idx >= 0) PatternWave._instances.splice(idx, 1);
  };

  // ---- globale Helfer -----------------------------------------------------
  // reduced-motion beobachten
  PatternWave._reducedMotion = false;
  try {
    var mq = global.matchMedia('(prefers-reduced-motion: reduce)');
    PatternWave._reducedMotion = mq.matches;
    mq.addEventListener('change', function (ev) { PatternWave._reducedMotion = ev.matches; });
  } catch (e) {}

  // bildgenaues Seeken ALLER Instanzen auf Zeit t (für MP4-Export)
  global.__seek = function (t) {
    PatternWave._instances.forEach(function (inst) {
      inst.pause();
      var saved = inst.config.respectReducedMotion;
      inst.config.respectReducedMotion = false;
      inst.renderAt(t);
      inst.config.respectReducedMotion = saved;
    });
  };

  // Bequemer Konstruktor: baut die Quelle aus einer reinen Punkte-Liste
  // (["x y x y ...", ...]) statt aus einem vorhandenen DOM-SVG.
  PatternWave.fromPoints = function (container, pointsArray, userConfig) {
    var svgns = 'http://www.w3.org/2000/svg';
    var src = document.createElementNS(svgns, 'svg');
    src.setAttribute('width', '0');
    src.setAttribute('height', '0');
    src.style.position = 'absolute';
    src.style.width = '0';
    src.style.height = '0';
    src.style.overflow = 'hidden';
    src.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < pointsArray.length; i++) {
      var p = document.createElementNS(svgns, 'polygon');
      p.setAttribute('points', pointsArray[i]);
      src.appendChild(p);
    }
    // muss im DOM hängen, damit getBBox() funktioniert
    document.body.appendChild(src);
    var inst = new PatternWave(container, src, userConfig);
    if (src.parentNode) src.parentNode.removeChild(src);
    return inst;
  };

  global.PatternWave = PatternWave;
  global.PatternWave.DEFAULTS = DEFAULTS;
})(window);
