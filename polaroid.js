/* LP Sofortbild – Polaroid-Variante des Logo-Editors.
 * Bildverarbeitung kommt aus core.js (erzeugt aus app/app.js), hier liegen nur Bühne, Animation und Ton.
 */
'use strict';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const D = ms => (reduceMotion ? Math.min(ms, 120) : ms);
const wait = ms => new Promise(r => setTimeout(r, ms));
const OUT = 'translateY(10px)'; // Endlage: Bild hängt knapp unter dem Schlitz

const el = {
  wrap: $('#wrap'), stage: $('#stage'), drop: $('#drop'), cam: $('#cam'), slot: $('#slot'), photo: $('#photo'),
  img: $('#photoImg'), dev: $('#dev'), cap: $('#cap'), btns: $('#btns'), pop: $('#pop'), panel: $('#panel'),
  pile: $('#pile'), file: $('#fileInput'), counter: $('#counter'), led: $('#led'), lensGlass: $('#lensGlass'), lensGlow: $('#lensGlow'),
};

const items = [];
let current = null;
let uid = 0;
let shots = 0;
const queue = [];
let shooting = false;
let stageScale = 1;

/* ================================================================ Ton (WebAudio, alles synthetisch) */
const Sound = (() => {
  let ctx = null;
  let master = null;
  const VOLUME = 0.6; // Gesamtlautstärke (−40 %)
  let on = true;
  try { on = localStorage.getItem('lp-sofortbild-ton') !== 'aus'; } catch (e) { /* ignore */ }
  // Echte Aufnahmen (Kamera_sound.js) für Auslöser und Druck, sonst synthetische Ersatztöne
  const samples = {};
  let samplesLoading = null;
  const loadSamples = () => {
    if (samplesLoading || typeof SOUND_DATA === 'undefined') return;
    samplesLoading = Promise.all(Object.entries(SOUND_DATA).map(async ([k, uri]) => {
      const bin = atob(uri.slice(uri.indexOf(',') + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      samples[k] = await ctx.decodeAudioData(bytes.buffer);
    })).catch(() => {});
  };
  const playSample = (name, t) => {
    const b = samples[name]; if (!b) return false;
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(master); s.start(t);
    return true;
  };
  const ensure = () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) { ctx = new AC(); master = ctx.createGain(); master.gain.value = VOLUME; master.connect(ctx.destination); loadSamples(); }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  };
  const noiseBuf = dur => {
    const b = ctx.createBuffer(1, Math.max(1, Math.ceil(ctx.sampleRate * dur)), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  };
  const out = () => { const g = ctx.createGain(); g.gain.value = 0.9; g.connect(master); return g; };
  function noise(t, dur, { type = 'bandpass', freq = 2000, to, q = 1, gain = 0.3, attack = 0.002 } = {}) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf(dur + 0.05);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out()); src.start(t); src.stop(t + dur + 0.05);
  }
  function tone(t, freq, dur, { type = 'sine', gain = 0.15, to, attack = 0.005 } = {}) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out()); o.start(t); o.stop(t + dur + 0.05);
  }
  const SFX = {
    drop(t) { tone(t, 540, 0.12, { to: 360, gain: 0.12 }); noise(t, 0.08, { freq: 1200, gain: 0.05 }); },
    suck(t) { noise(t, 0.55, { type: 'lowpass', freq: 300, to: 2600, gain: 0.09, attack: 0.25 }); },
    shutter(t) {
      noise(t, 0.035, { type: 'highpass', freq: 2800, gain: 0.55 });
      tone(t, 130, 0.07, { type: 'square', gain: 0.12, to: 70 });
      noise(t + 0.085, 0.05, { freq: 2300, q: 2, gain: 0.35 });
      tone(t + 0.085, 95, 0.06, { type: 'triangle', gain: 0.12 });
    },
    motor(t, dur = 1.6) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(78, t);
      o.frequency.linearRampToValueAtTime(92, t + dur * 0.5); o.frequency.linearRampToValueAtTime(80, t + dur);
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 156;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 650; f.Q.value = 3;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.06);
      g.gain.setValueAtTime(0.07, t + dur - 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const g2 = ctx.createGain(); g2.gain.value = 0.18;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 21; const lg = ctx.createGain(); lg.gain.value = 0.03;
      lfo.connect(lg).connect(g.gain);
      o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(out());
      [o, o2, lfo].forEach(x => { x.start(t); x.stop(t + dur + 0.05); });
      for (let k = t + 0.05; k < t + dur - 0.05; k += 0.13) noise(k, 0.018, { freq: 3200, q: 4, gain: 0.04 });
    },
    scribble(t, dur = 1) {
      for (let k = t; k < t + dur; k += 0.035 + Math.random() * 0.05) {
        noise(k, 0.03 + Math.random() * 0.05, { freq: 2800 + Math.random() * 2600, q: 1.5, gain: 0.025 + Math.random() * 0.05, attack: 0.01 });
      }
    },
    whoosh(t) { noise(t, 0.38, { freq: 900, to: 260, q: 0.8, gain: 0.09, attack: 0.05 }); },
    pop(t) { tone(t, 880, 0.07, { gain: 0.07, to: 660 }); },
    click(t) { noise(t, 0.02, { type: 'highpass', freq: 3500, gain: 0.25 }); tone(t, 220, 0.04, { type: 'square', gain: 0.05 }); },
    error(t) { tone(t, 220, 0.14, { type: 'square', gain: 0.06 }); tone(t + 0.16, 165, 0.22, { type: 'square', gain: 0.06 }); },
  };
  return {
    get on() { return on; },
    set(v) { on = v; try { localStorage.setItem('lp-sofortbild-ton', v ? 'an' : 'aus'); } catch (e) { /* ignore */ } },
    unlock() { if (on) ensure(); },
    play(name, arg) {
      if (!on) return;
      const c = ensure(); if (!c) return;
      const fire = () => {
        const t = c.currentTime + 0.01;
        try {
          if (name === 'shutter' && playSample('shutter', t)) return;
          if (name === 'motor' && playSample('print', t)) return;
          SFX[name](t, arg);
        } catch (e) { /* Ton ist Beiwerk */ }
      };
      if (c.state === 'running') { fire(); return; }
      // Ton noch gesperrt (z. B. Logo per Drag & Drop, bevor auf die Seite geklickt wurde):
      // Browser geben den Ton erst nach einem Klick frei. Dann nur abspielen, wenn das sofort geht, nie verspätet.
      const asked = performance.now();
      c.resume().then(() => { if (performance.now() - asked < 150) fire(); }).catch(() => {});
    },
  };
})();
// Ton früh vorbereiten; freigegeben wird er vom Browser erst bei Klick oder Taste
['pointerdown', 'keydown', 'dragenter'].forEach(ev => window.addEventListener(ev, () => Sound.unlock(), { capture: true }));

/* ================================================================ Bühne einpassen */
function fit() {
  const narrow = innerWidth < 860;
  document.body.classList.toggle('narrow', narrow);
  const st = el.stage;
  st.style.transform = 'translateX(-50%)';
  const w = st.offsetWidth, h = st.offsetHeight;
  const byW = (innerWidth - 32) / w;
  const byH = narrow ? 1 : Math.max(0.62, (innerHeight - 40) / h);
  stageScale = Math.min(1, byW, byH);
  st.style.transform = `translateX(-50%) scale(${stageScale})`;
  el.wrap.style.height = Math.ceil(h * stageScale + 40) + 'px';
}
addEventListener('resize', () => { fit(); layoutPile(); });

/* ================================================================ Verarbeitung */
function analyzeItem(item, level = 2) {
  if (level >= 2 || !item.A) {
    item.vmode = vectorMode(item);
    if (item.vmode === 'recolor' && item.svg.noInk) throw new Error('Keine farbigen Flächen im SVG. Unter „Verfeinern“ die Methode „Nachzeichnen“ wählen.');
    item.A = item.vmode === 'recolor' ? analyzeMono(item.svgMono) : analyzeRaster(item.source, item.s, item.cs ||= {});
  }
  if (item.vmode !== 'recolor') { if (level >= 1 || !item.T) item.T = traceInk(item.A, item.s); }
  else item.T = null;
  item.ready = true;
}
function makeUrl(item) {
  if (item.url?.startsWith('blob:')) URL.revokeObjectURL(item.url);
  if (item.vmode !== 'recolor' && item.s.pngSource === 'pixel') item.url = pixelCanvas(item, 2).toDataURL('image/png');
  else item.url = URL.createObjectURL(new Blob([buildSvg(item)], { type: 'image/svg+xml' }));
  return item.url;
}
function setName(item, name) {
  item.displayName = name;
  item.base = slug(name);
}

/* ---------- Name aus dem Logo lesen (nur im claude.ai-Artifact) */
let detectOff = nameDetectOff;
let detectQueue = Promise.resolve();
function detectName(item) {
  if (detectOff) return Promise.resolve(null);
  const p = detectQueue.then(async () => {
    try {
      const sample = await sampleApi;
      const lim = sample ? await sample.limits().catch(() => null) : null;
      if (!sample || !lim?.images) { detectOff = true; return null; }
      const res = await sample.json(NAME_PROMPT, { images: await logoSnapshot(item), modelTier: 'quick' });
      const n = res && typeof res.name === 'string' ? res.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
      return n || null;
    } catch (e) {
      if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'images_unavailable'].includes(e?.code)) detectOff = true;
      return null;
    }
  });
  detectQueue = p.catch(() => null);
  return p;
}

/* ================================================================ Ablauf: ablegen → einziehen → auslösen → auswerfen → entwickeln → beschriften */
function enqueue(files) {
  const list = [...files].filter(f => f && f.size > 0);
  if (!list.length) return;
  queue.push(...list);
  if (!shooting) pump();
}
async function pump() {
  shooting = true;
  while (queue.length) {
    try { await shoot(queue.shift()); } catch (e) { console.error(e); }
  }
  shooting = false;
}

async function shoot(file) {
  const item = { id: ++uid, file, name: file.name, s: { ...ITEM_DEFAULTS }, nameEdited: false };
  setName(item, nameFromFile(file.name));
  setLed('busy');
  const proc = (async () => {
    await loadSource(item);
    if (item.kind === 'svg') { item.svgCs = svgColorState(item); svgColorRoles(item); await prepareSvgMono(item); }
    await nextFrame(); analyzeItem(item);
  })();
  proc.catch(() => {});

  closeRefine(); closePop();
  el.btns.classList.remove('show');
  const leaving = current ? toPile(current) : null;
  current = null;

  await pullIn(file);
  if (leaving) await leaving;

  // Auslöser: in der Aufnahme folgt das Klacken ca. 0,28 s nach dem Druck auf den Knopf
  const shutterStart = performance.now();
  Sound.play('shutter');
  await wait(D(280));
  flashLens(); shake();
  shots++; el.counter.textContent = String(shots).padStart(2, '0');

  try { await proc; await wait(Math.max(0, D(420) - (performance.now() - shutterStart))); }
  catch (e) {
    setLed('error'); Sound.play('error'); shake(true);
    toast(e.message || 'Diese Datei ließ sich nicht verarbeiten.');
    setTimeout(() => setLed('idle'), 1800);
    return;
  }
  items.push(item);
  makeUrl(item);
  const named = detectName(item);
  current = item;
  await eject(item);
  setLed('idle');

  await wait(D(900)); // erst entwickeln lassen, dann beschriften
  const found = await Promise.race([named, wait(D(1700)).then(() => undefined)]);
  if (found && !item.nameEdited) setName(item, found);
  await writeCaption(item);
  showButtons();
  if (found === undefined) {
    named.then(n => {
      if (!n || item.nameEdited || n === item.displayName) return;
      setName(item, n);
      if (current === item && !editing) writeCaption(item); else updateMini(item);
    });
  }
}

// Vorschau des Originals schwebt über der Ablage und wird ins Objektiv gezogen
async function pullIn(file) {
  const card = document.createElement('div');
  card.className = 'fly thumb';
  const isImg = /^image\//.test(file.type) || /\.(svg|png|jpe?g|webp|gif|bmp)$/i.test(file.name);
  let url = null;
  if (isImg) { url = URL.createObjectURL(file); const i = new Image(); i.src = url; i.alt = ''; card.appendChild(i); try { await i.decode(); } catch (e) { /* ignore */ } }
  else { const d = document.createElement('div'); d.className = 'doc'; d.textContent = (file.name.split('.').pop() || 'PDF').toUpperCase(); card.appendChild(d); }
  document.body.appendChild(card);
  const dr = el.drop.getBoundingClientRect();
  const cw = card.offsetWidth, ch = card.offsetHeight;
  const sx = dr.left + dr.width / 2 - cw / 2, sy = dr.top + dr.height / 2 - ch / 2;
  const s0 = Math.min(1, stageScale * 1.05);
  card.style.transform = `translate(${sx}px, ${sy}px) scale(${s0})`;
  Sound.play('drop');
  await card.animate([
    { transform: `translate(${sx}px, ${sy - 14}px) scale(${s0 * 0.7}) rotate(-4deg)`, opacity: 0 },
    { transform: `translate(${sx}px, ${sy}px) scale(${s0}) rotate(1.5deg)`, opacity: 1 },
  ], { duration: D(320), easing: 'cubic-bezier(.3,.7,.2,1.2)', fill: 'forwards' }).finished;
  await wait(D(380));
  const lr = el.lensGlass.getBoundingClientRect();
  const tx = lr.left + lr.width / 2 - cw / 2, ty = lr.top + lr.height / 2 - ch / 2;
  Sound.play('suck');
  await card.animate([
    { transform: `translate(${sx}px, ${sy}px) scale(${s0}) rotate(1.5deg)`, opacity: 1 },
    { transform: `translate(${sx}px, ${sy + 6}px) scale(${s0 * 1.04}) rotate(-1deg)`, opacity: 1, offset: 0.18 },
    { transform: `translate(${tx}px, ${ty}px) scale(.05) rotate(0deg)`, opacity: 0.3 },
  ], { duration: D(640), easing: 'cubic-bezier(.55,0,.85,.35)', fill: 'forwards' }).finished;
  card.remove();
  if (url) URL.revokeObjectURL(url);
}

function flashLens() {
  el.lensGlow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }], { duration: D(420), easing: 'ease-out' });
}
function shake(no = false) {
  if (reduceMotion) return;
  const k = no
    ? [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }]
    : [{ transform: 'translate(0,0)' }, { transform: 'translate(0,2px) rotate(-.4deg)' }, { transform: 'translate(0,-1px) rotate(.3deg)' }, { transform: 'translate(0,0)' }];
  el.cam.animate(k, { duration: no ? 420 : 260, easing: 'ease-out' });
}
function setLed(state) {
  el.cam.classList.toggle('busy', state === 'busy');
  el.led.setAttribute('fill', state === 'busy' ? '#D6B37A' : state === 'error' ? '#C2553F' : '#C9BFAE');
}

// Bild fährt ruckelnd aus dem Schlitz und entwickelt sich
async function eject(item) {
  el.slot.classList.remove('open');
  el.img.src = item.url;
  el.cap.textContent = '';
  el.cap.style.fontSize = '';
  el.dev.style.opacity = '1';
  el.img.style.filter = 'sepia(.9) brightness(.45) contrast(.7) blur(1.5px)';
  el.photo.getAnimations().forEach(a => a.cancel());
  el.photo.style.transform = 'translateY(-100%)';
  el.photo.style.visibility = 'visible';
  const dur = D(2000); // passend zur Druck-Aufnahme (2,5 s inkl. Ausblenden)
  Sound.play('motor', dur / 1000);
  await el.photo.animate([
    { transform: 'translateY(-100%)' },
    { transform: 'translateY(-80%)', offset: 0.18 }, { transform: 'translateY(-78%)', offset: 0.27 },
    { transform: 'translateY(-50%)', offset: 0.47 }, { transform: 'translateY(-48%)', offset: 0.56 },
    { transform: 'translateY(-17%)', offset: 0.8 }, { transform: 'translateY(-15%)', offset: 0.87 },
    { transform: OUT },
  ], { duration: dur, easing: 'ease-in-out', fill: 'forwards' }).finished;
  el.photo.style.transform = OUT;
  el.photo.getAnimations().forEach(a => a.cancel());
  el.slot.classList.add('open');
  if (!reduceMotion) el.photo.animate([{ transform: OUT }, { transform: 'translateY(14px)' }, { transform: OUT }], { duration: 300, easing: 'ease-out' });
  // Entwickeln
  el.dev.animate([{ opacity: 1 }, { opacity: 0.85, offset: 0.25 }, { opacity: 0 }], { duration: D(2800), easing: 'ease-in', fill: 'forwards' })
    .finished.then(() => { el.dev.getAnimations().forEach(a => a.cancel()); el.dev.style.opacity = '0'; });
  el.img.animate([{ filter: 'sepia(.9) brightness(.45) contrast(.7) blur(1.5px)' }, { filter: 'sepia(0) brightness(1) contrast(1) blur(0)' }], { duration: D(2800), easing: 'ease-in', fill: 'forwards' })
    .finished.then(() => { el.img.getAnimations().forEach(a => a.cancel()); el.img.style.filter = 'none'; });
}

/* ---------- Beschriftung in Handschrift */
let editing = false;
function fitCaption(capEl) {
  capEl.style.fontSize = '';
  let size = 31;
  while (capEl.scrollWidth > capEl.clientWidth && size > 18) { size -= 1; capEl.style.fontSize = size + 'px'; }
}
async function writeCaption(item) {
  const c = el.cap;
  c.textContent = item.displayName;
  fitCaption(c);
  updateMini(item);
  const dur = D(clamp(item.displayName.length * 75, 450, 1700));
  Sound.play('scribble', dur / 1000);
  await c.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: dur, easing: 'cubic-bezier(.4,.1,.6,1)' }).finished;
}
function startEdit() {
  if (!current || editing) return;
  editing = true;
  const c = el.cap;
  c.contentEditable = 'true';
  c.style.fontSize = '';
  c.focus();
  const r = document.createRange(); r.selectNodeContents(c);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
}
function endEdit(commit) {
  if (!editing) return;
  editing = false;
  const c = el.cap;
  c.contentEditable = 'false';
  const item = current;
  if (!item) return;
  const v = c.textContent.replace(/\s+/g, ' ').trim();
  if (commit && v) { item.nameEdited = true; setName(item, v); Sound.play('pop'); }
  c.textContent = item.displayName;
  fitCaption(c);
  updateMini(item);
}
el.cap.addEventListener('dblclick', startEdit);
el.cap.addEventListener('keydown', e => {
  if (!editing && e.key === 'Enter') { e.preventDefault(); startEdit(); return; }
  if (editing && e.key === 'Enter') { e.preventDefault(); endEdit(true); el.cap.blur(); }
  if (editing && e.key === 'Escape') { e.preventDefault(); endEdit(false); el.cap.blur(); }
});
el.cap.addEventListener('blur', () => endEdit(true));
el.cap.addEventListener('paste', e => {
  if (!editing) return;
  e.preventDefault();
  document.execCommand('insertText', false, (e.clipboardData?.getData('text/plain') || '').replace(/\s+/g, ' '));
});

/* ================================================================ Stapel bisheriger Bilder */
function miniFor(item) {
  if (item.mini) return item.mini;
  const m = document.createElement('button');
  m.type = 'button'; m.className = 'mini';
  m.innerHTML = '<div class="inner"><div class="photo"><div class="pic"><img alt=""></div><div class="cap"></div></div></div>';
  m.dataset.rot = String((Math.random() * 14 - 7).toFixed(1));
  m.addEventListener('click', () => bringBack(item));
  item.mini = m;
  updateMini(item);
  return m;
}
function updateMini(item) {
  if (!item.mini) return;
  $('img', item.mini).src = item.url;
  const c = $('.cap', item.mini);
  c.textContent = item.displayName;
  item.mini.setAttribute('aria-label', `${item.displayName} wieder nach vorn holen`);
  if (item.mini.isConnected) fitCaption(c);
}
function layoutPile() {
  const minis = [...el.pile.children];
  const narrow = document.body.classList.contains('narrow');
  minis.forEach((m, i) => {
    const rot = +m.dataset.rot;
    m.style.zIndex = String(i + 1);
    if (narrow) { m.style.transform = `rotate(${rot * 0.5}deg)`; return; }
    const k = minis.length - 1 - i; // neuestes oben
    m.style.left = `${24 + (k % 2 ? 26 : 0) + (i % 3) * 4}px`;
    m.style.top = `${10 + (k % 6) * 74}px`;
    m.style.transform = `rotate(${rot}deg)`;
  });
}
function rectCenter(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

// Aktuelles Bild fliegt auf den Stapel
async function toPile(item) {
  closeRefine(); closePop();
  const from = el.photo.getBoundingClientRect();
  const clone = el.photo.cloneNode(true);
  clone.removeAttribute('id'); clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  clone.className = 'photo fly'; clone.style.cssText = 'visibility:visible;left:0;top:0;';
  document.body.appendChild(clone);
  el.photo.style.visibility = 'hidden';
  el.photo.style.transform = 'translateY(-100%)';
  el.slot.classList.remove('open');

  const m = miniFor(item);
  m.style.visibility = 'hidden';
  el.pile.appendChild(m);
  layoutPile();
  const to = m.getBoundingClientRect();
  const a = rectCenter(from), b = rectCenter(to);
  const s0 = from.width / 380, s1 = (190 * stageScale) / 380;
  const rot = document.body.classList.contains('narrow') ? +m.dataset.rot * 0.5 : +m.dataset.rot;
  item.lastRot = rot;
  Sound.play('whoosh');
  await clone.animate([
    { transform: `translate(${a.x - 190}px, ${a.y - 139}px) scale(${s0})` },
    { transform: `translate(${b.x - 190}px, ${b.y - 139}px) scale(${s1}) rotate(${rot}deg)` },
  ], { duration: D(560), easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' }).finished;
  clone.remove();
  m.style.visibility = '';
}

// Bild vom Stapel wieder nach vorn holen
async function bringBack(item) {
  if (shooting || item === current) return;
  shooting = true;
  try {
    const m = item.mini;
    const from = m.getBoundingClientRect();
    const leaving = current ? toPile(current) : null;
    current = null;
    el.btns.classList.remove('show');
    const clone = document.createElement('div');
    clone.className = 'photo fly';
    clone.innerHTML = m.querySelector('.photo').innerHTML;
    clone.style.cssText = 'left:0;top:0;';
    document.body.appendChild(clone);
    m.remove(); item.mini = null;
    layoutPile();
    // Ziel: Bild ganz ausgefahren
    el.photo.style.transform = OUT;
    const to = el.photo.getBoundingClientRect();
    el.photo.style.transform = 'translateY(-100%)';
    const a = rectCenter(from), b = rectCenter(to);
    const s0 = (190 * stageScale) / 380, s1 = to.width / 380;
    Sound.play('whoosh');
    await clone.animate([
      { transform: `translate(${a.x - 190}px, ${a.y - 139}px) scale(${s0}) rotate(${item.lastRot || 0}deg)` },
      { transform: `translate(${b.x - 190}px, ${b.y - 139}px) scale(${s1})` },
    ], { duration: D(520), easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'forwards' }).finished;
    if (leaving) await leaving;
    current = item;
    el.img.src = item.url;
    el.dev.style.opacity = '0'; el.img.style.filter = 'none';
    el.cap.textContent = item.displayName; fitCaption(el.cap);
    el.photo.getAnimations().forEach(x => x.cancel());
    el.photo.style.transform = OUT;
    el.photo.style.visibility = 'visible';
    el.slot.classList.add('open');
    clone.remove();
    showButtons();
  } finally { shooting = false; if (queue.length) pump(); }
}

/* ================================================================ Knöpfe, PNG-Größe, Regler */
function showButtons() { el.btns.classList.add('show'); }
function closePop() { el.pop.classList.remove('show'); }
$('#bSvg').addEventListener('click', () => {
  if (!current) return;
  Sound.play('click');
  download(new Blob([buildSvg(current)], { type: 'image/svg+xml' }), fileBase(current) + '.svg');
});
$('#bPng').addEventListener('click', e => {
  e.stopPropagation();
  Sound.play('click');
  el.pop.classList.toggle('show');
});
el.pop.addEventListener('click', async e => {
  const b = e.target.closest('[data-scale]'); if (!b || !current) return;
  closePop();
  const scale = +b.dataset.scale;
  download(await pngBlob(current, scale), pngName(current, scale));
});
document.addEventListener('click', e => { if (!e.target.closest('#pop, #bPng')) closePop(); });

const refineBtn = $('#bRefine');
function openRefine() { if (!current) return; bindPanel(current); el.panel.classList.add('show'); refineBtn.classList.add('on'); refineBtn.setAttribute('aria-expanded', 'true'); fit(); }
function closeRefine() { el.panel.classList.remove('show'); refineBtn.classList.remove('on'); refineBtn.setAttribute('aria-expanded', 'false'); }
refineBtn.addEventListener('click', () => { Sound.play('click'); el.panel.classList.contains('show') ? closeRefine() : openRefine(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !editing) { closePop(); closeRefine(); } });

function bindPanel(item) {
  el.panel.querySelectorAll('[data-k]').forEach(inp => {
    const k = inp.dataset.k;
    inp.value = k === 'padding' ? G.padding : item.s[k];
    const out = inp.parentElement.querySelector('output');
    if (out) out.textContent = inp.value + (inp.dataset.unit || '');
  });
  const vm = item.vmode || vectorMode(item);
  $('#rowVector').hidden = item.kind !== 'svg';
  el.panel.querySelectorAll('[data-raster]').forEach(r => { r.hidden = vm === 'recolor'; });
  renderChips(item);
}

/* ---------- Farben: je Hauptfarbe einfärben oder frei lassen */
function colorChips(item) {
  if ((item.vmode || vectorMode(item)) === 'recolor') {
    const cs = item.svgCs; if (!cs) return [];
    const used = new Set(item.svg.cols.filter(c => !c.bg).map(c => c.cluster));
    const chips = cs.palette.map((c, i) => (used.has(i) ? { key: i, rgb: c.rgb, ink: cs.override[i] ?? c.auto } : null)).filter(Boolean);
    const bg = item.svg.cols.find(c => c.bg);
    if (bg) chips.push({ key: 'bg', rgb: bg.rgb, ink: cs.override.bg ?? bg.auto, bg: true });
    return chips;
  }
  const cs = item.cs; if (!cs?.palette) return [];
  return cs.palette.map((c, i) => ({ key: i, rgb: c.rgb, ink: cs.override[i] ?? c.auto }));
}
function renderChips(item) {
  const chips = colorChips(item), box = $('#chips');
  $('#rowColors').hidden = $('#colorsHint').hidden = chips.length < 2;
  box.replaceChildren(...chips.map(c => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = c.bg ? 'chip bg' : 'chip'; b.dataset.key = c.key;
    b.style.setProperty('--c', `rgb(${c.rgb.join(',')})`);
    b.setAttribute('aria-pressed', String(c.ink));
    const what = c.bg ? 'Hintergrundfläche' : 'Farbe';
    b.title = `${what}: ${c.ink ? 'wird eingefärbt' : 'bleibt frei'}`;
    b.setAttribute('aria-label', b.title);
    return b;
  }));
}
$('#chips').addEventListener('click', async e => {
  const b = e.target.closest('.chip'); if (!b || !current) return;
  const item = current, key = b.dataset.key === 'bg' ? 'bg' : +b.dataset.key;
  const ink = b.getAttribute('aria-pressed') !== 'true';
  const others = colorChips(item).filter(c => String(c.key) !== b.dataset.key && c.ink).length;
  if (!ink && !others) { toast('Mindestens eine Farbe muss eingefärbt bleiben.'); return; }
  Sound.play('click');
  try {
    if ((item.vmode || vectorMode(item)) === 'recolor') {
      item.svgCs.override[key] = ink; svgColorRoles(item); await prepareSvgMono(item);
    } else item.cs.override[key] = ink;
    refresh(item, 2);
  } catch (err) { toast(err.message || String(err)); }
});
let refineTimer = null;
el.panel.addEventListener('input', e => {
  const inp = e.target.closest('[data-k]'); if (!inp || !current) return;
  const k = inp.dataset.k, item = current;
  const v = inp.type === 'range' ? +inp.value : inp.value;
  const out = inp.parentElement.querySelector('output');
  if (out) out.textContent = v + (inp.dataset.unit || '');
  if (k === 'padding') {
    G.padding = v;
    clearTimeout(refineTimer);
    refineTimer = setTimeout(() => { items.forEach(it => { makeUrl(it); updateMini(it); }); if (current) el.img.src = current.url; }, 60);
    return;
  }
  item.s[k] = v;
  const level = k === 'pngSource' ? 0 : k === 'weight' ? 1 : 2;
  if (k === 'vector') { item.A = null; item.T = null; }
  clearTimeout(refineTimer);
  refineTimer = setTimeout(() => refresh(item, level), 140);
});
function refresh(item, level) {
  try {
    if (level > 0 || !item.A) analyzeItem(item, level);
    makeUrl(item);
    if (current === item) { el.img.src = item.url; bindPanel(item); }
    updateMini(item);
  } catch (e) { toast(e.message || String(e)); }
}
$('#pReset').addEventListener('click', async () => {
  if (!current) return;
  const item = current;
  item.s = { ...ITEM_DEFAULTS }; item.A = null; item.T = null; item.cs = null;
  if (item.svgCs) { item.svgCs.override = {}; svgColorRoles(item); await prepareSvgMono(item); }
  refresh(item, 2);
});

/* ================================================================ Ablegen, Auswählen, Einfügen, Kamera-Knöpfe */
el.drop.addEventListener('click', () => el.file.click());
$('#shutter').addEventListener('click', () => { Sound.play('click'); el.file.click(); });
$('#soundSw').addEventListener('click', () => {
  Sound.set(!Sound.on);
  el.cam.classList.toggle('mute', !Sound.on);
  Sound.play('click');
});
el.cam.classList.toggle('mute', !Sound.on);
el.file.addEventListener('change', e => { enqueue(e.target.files); e.target.value = ''; });
let dragDepth = 0;
addEventListener('dragenter', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { dragDepth++; document.body.classList.add('dragging'); e.preventDefault(); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging'); });
addEventListener('drop', e => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
  if (e.dataTransfer?.files?.length) enqueue(e.dataTransfer.files);
});
addEventListener('paste', e => {
  if (editing || e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
  const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file').map(i => i.getAsFile()).filter(Boolean)
    .map((f, i) => new File([f], f.name && f.name !== 'image.png' ? f.name : `eingefuegt-${Date.now()}-${i}.${(f.type.split('/')[1] || 'png').replace('svg+xml', 'svg')}`, { type: f.type }));
  if (files.length) enqueue(files);
});

fit();
if (document.fonts?.ready) document.fonts.ready.then(fit);
