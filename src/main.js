/* Камера, режимы, интерфейс, цикл. */
'use strict';
(async () => {
  const $ = q => document.querySelector(q), canvas = $('#view'), q = new URLSearchParams(location.search);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ambient — средняя яркость неба в единицах сцены; солнце/луна — прямая облучённость
  const SKIES = {
    dusk: { elev: -5.4, az: 128, ambient: .0065, lim: 12, ms: [.0014, .0150, .0450], cloud: .9, mie: .8, sun: [0, 0, 0], soft: .02, stars: .16, moon: 0, exposure: 2.9, fog: [.0062, .012, .12], haze: .012, lamps: 1 },
    night: { elev: 12.5, az: 93, ambient: .008, lim: 5, ms: [.0004, .0014, .0040], cloud: .5, mie: .7, sun: [.075, .102, .150], soft: .010, stars: 1.3, moon: .8, exposure: 3.7, fog: [.0048, .012, .4], haze: .011, lamps: .55 },
    dawn: { elev: 7.5, az: 58, ambient: .125, lim: 6, ms: [.006, .018, .045], cloud: .8, mie: 1.2, sun: [3.3, 1.78, .78], soft: .012, stars: 0, moon: 0, exposure: 1.75, fog: [.0052, .014, .35], haze: .008, lamps: .9, disk: 1 },
  };
  const GARLANDS = {
    warm: { c: [[1, .54, .205], [1, .50, .175], [1, .58, .24], [1, .52, .19]], glass: [[1, .9, .7], [1, .9, .7], [1, .9, .7], [1, .9, .7]] },
    color: { c: [[1.25, .055, .03], [1.05, .50, .07], [.05, .85, .16], [.10, .26, 1.65]], glass: [[1, .05, .03], [1, .6, .1], [.05, .8, .2], [.1, .3, 1]] },
    ice: { c: [[.62, .82, 1.15], [.72, .86, 1.05], [.55, .78, 1.2], [.80, .88, 1.0]], glass: [[.8, .9, 1], [.8, .9, 1], [.8, .9, 1], [.8, .9, 1]] },
    off: { c: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], glass: [[.9, .85, .7], [.9, .85, .7], [.9, .85, .7], [.9, .85, .7]] },
  };
  const LAMP = .0105; // сила света одной лампочки

  const st = { sky: SKIES[q.get('sky')] ? q.get('sky') : 'dusk', gar: GARLANDS[q.get('lights')] ? q.get('lights') : 'warm', snow: q.get('snow') !== '0', fade: 0, fadeTo: 1, photo: null, scale: 1, needles: .8, taps: 48 };
  const cam = { az: -1.9, pol: .06, dist: 10.6, at: [0, 1.98, 0], tAz: -1.9, tPol: .06, tDist: 10.6, tAt: [0, 1.98, 0] };
  const HOME = [0, 1.98, 0];

  const bar = $('#bar'), label = $('#label');
  let E;
  try {
    E = await createEngine(canvas, async (t, s) => { bar.style.transform = `scaleX(${t})`; label.textContent = s; await new Promise(r => setTimeout(r, 0)); });
  } catch (e) { console.error(e); label.textContent = 'Не удалось запустить сцену'; $('#why').textContent = e.message.split('\n')[0]; $('#track').hidden = true; return; }

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); st.hold = true; document.body.className = ''; label.textContent = 'Видеодрайвер прервал сцену'; $('#why').textContent = 'Обновите страницу, чтобы запустить её снова.'; $('#track').hidden = true; });
  let dpr = 1;
  const resize = () => { if (st.photo) stopPhoto(); dpr = Math.min(devicePixelRatio || 1, 1.5) * st.scale; const w = Math.max(2, Math.round(innerWidth * dpr)) & ~1, h = Math.max(2, Math.round(innerHeight * dpr)) & ~1; canvas.width = w; canvas.height = h; E.resize(w, h); };
  addEventListener('resize', resize);

  /* --- гирлянда --- */
  let cur = GARLANDS[st.gar].c.map(c => c.slice()), half = 0; const colors = new Float32Array(12), glass = new Float32Array(12);
  function lampColors(t, dt) {
    const G = GARLANDS[st.gar], k = 1 - Math.exp(-dt * 2.2), P = LAMP * SKIES[st.sky].lamps;
    for (let g = 0; g < 4; g++) { const tw = calm ? 1 : .86 + .14 * Math.sin(t * .55 + g * 1.57) + (st.gar === 'color' ? .12 * Math.sin(t * .8 + g * 2.1) : 0);
      for (let c = 0; c < 3; c++) { cur[g][c] += (G.c[g][c] - cur[g][c]) * k; colors[g * 3 + c] = cur[g][c] * tw * P; glass[g * 3 + c] = G.glass[g][c]; } }
  }

  /* --- смена времени суток через затемнение --- */
  let pending = null;
  E.setSky(SKIES[st.sky]);
  function setSky(n) { if (n === st.sky && !pending) return; stopPhoto(); pending = n; st.fadeTo = 0; mark('sky', n); }

  /* --- управление камерой --- */
  let last = performance.now(), idleAt = -1e9, moved = 0; const ptr = new Map(); let pinch = 0;
  const touch = () => { idleAt = performance.now(); if (st.photo) stopPhoto(); };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; touch(); canvas.classList.add('grab'); });
  canvas.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; ptr.set(e.pointerId, [e.clientX, e.clientY]); touch();
    if (ptr.size === 1) { const k = Math.min(1, cam.dist / 6) * .8 + .2; cam.tAz -= dx * .0042 * k; cam.tPol = clamp(cam.tPol + dy * .0032 * k, -.35, 1.1); }
    else if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; }
  });
  const up = e => { ptr.delete(e.pointerId); pinch = 0; if (!ptr.size) canvas.classList.remove('grab'); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  const FOV = () => (innerWidth < innerHeight ? 40 : 30) * Math.PI / 180;
  function zoom(k, x, y) {
    const d0 = cam.tDist, d1 = clamp(d0 * k, 1.1, 13); cam.tDist = d1; const s = 1 - d1 / d0;
    if (s > 0) { const t = Math.tan(FOV() / 2) * d0, nx = (x / innerWidth * 2 - 1) * t * innerWidth / innerHeight, ny = (1 - y / innerHeight * 2) * t, c = Math.cos(cam.tAz), n = Math.sin(cam.tAz);
      cam.tAt = [clamp(cam.tAt[0] + c * nx * s, -1, 1), clamp(cam.tAt[1] + ny * s, .35, 4.5), clamp(cam.tAt[2] - n * nx * s, -1, 1)]; }
    else { const b = smooth(3, 9, d1); cam.tAt = cam.tAt.map((v, i) => lerp(v, HOME[i], Math.min(1, -s * 2 + b * .3))); }
  }
  canvas.addEventListener('wheel', e => { e.preventDefault(); touch(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0016), e.clientX, e.clientY); }, { passive: false });
  canvas.addEventListener('dblclick', () => { touch(); Object.assign(cam, { tAz: Math.round((cam.tAz + 1.9) / 6.28319) * 6.28319 - 1.9, tPol: .06, tDist: fit(), tAt: HOME.slice() }); });
  const fit = () => innerWidth < innerHeight ? clamp(1.9 / (Math.tan(FOV() / 2) * innerWidth / innerHeight), 10.6, 13) : 10.6;
  cam.tDist = fit(); cam.dist = calm ? cam.tDist : cam.tDist * 1.22;

  function camera(t, dt) {
    const now = performance.now(), idle = smooth(9000, 16000, now - idleAt); if (!calm && !st.photo && !st.hold) cam.tAz += Math.cos(t * .07) * .010 * idle * dt * 1.6;
    const k = 1 - Math.exp(-dt * (now - idleAt < 4000 ? 9 : 1.6)); moved = 0;
    for (const n of ['Az', 'Pol', 'Dist']) { const c = n.toLowerCase(), d = cam['t' + n] - cam[c]; cam[c] += d * k; moved += Math.abs(d * k); }
    for (let i = 0; i < 3; i++) { const d = cam.tAt[i] - cam.at[i]; cam.at[i] += d * k; moved += Math.abs(d * k); }
    const cp = Math.cos(cam.pol), eye = [cam.at[0] + Math.sin(cam.az) * cp * cam.dist, cam.at[1] + Math.sin(cam.pol) * cam.dist - .55 * smooth(3, 9, cam.dist), cam.at[2] + Math.cos(cam.az) * cp * cam.dist];
    eye[1] = Math.max(eye[1], E.height(eye[0], eye[2]) + .32);
    const D = V.len(V.sub(eye, cam.at)), hr = Math.hypot(cam.at[0], cam.at[2]), focus = Math.max(.6, D - Math.max(0, 1.25 * (1 - cam.at[1] / 4.3) + .05 - hr) * .85);
    return { eye, at: cam.at, fov: FOV(), focus, aperture: lerp(.030, .017, smooth(3, 8, D)) };
  }

  /* --- фоторежим: 256 проходов с физической линзой --- */
  const SHOTS = 256;
  function stopPhoto() { if (!st.photo) return; st.photo = null; E.reset(); document.body.classList.remove('photo', 'done'); }
  function startPhoto() { st.photo = { i: 0 }; E.reset(); document.body.classList.add('photo'); document.body.classList.remove('done'); }
  function save() { canvas.toBlob(b => { const url = URL.createObjectURL(b); if (self !== top) { $('#print img').src = url; $('#print').showModal(); return; } const a = document.createElement('a'); a.href = url; a.download = 'elka.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3); }, 'image/png'); }

  /* --- интерфейс --- */
  const mark = (g, v) => document.querySelectorAll(`[data-${g}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[g] === v));
  document.querySelectorAll('[data-sky]').forEach(b => b.onclick = () => setSky(b.dataset.sky));
  document.querySelectorAll('[data-gar]').forEach(b => b.onclick = () => { stopPhoto(); st.gar = b.dataset.gar; mark('gar', st.gar); });
  $('#snow').onclick = e => { stopPhoto(); st.snow = !st.snow; e.currentTarget.setAttribute('aria-pressed', st.snow); };
  $('#photo').onclick = () => startPhoto(); $('#cancel').onclick = () => stopPhoto(); $('#save').onclick = () => { st.wantSave = true; };
  addEventListener('keydown', e => { if (e.key === 'Escape') stopPhoto(); if (e.code === 'KeyH') document.body.classList.toggle('bare'); });
  let hideT; const wake = () => { document.body.classList.remove('idle'); clearTimeout(hideT); hideT = setTimeout(() => { if (!document.querySelector('#ui :focus-visible')) document.body.classList.add('idle'); }, 6000); };
  ['pointermove', 'pointerdown', 'keydown', 'focusin'].forEach(n => addEventListener(n, wake)); wake();
  mark('sky', st.sky); mark('gar', st.gar); $('#snow').setAttribute('aria-pressed', st.snow);

  /* --- цикл и подстройка качества --- */
  resize(); let time = 0, slow = 0, ema = 16, frames = 0; const fixed = q.has('q');
  if (fixed) st.needles = +q.get('q') || 1;
  function draw(now) {
    const raw = now - last; last = now; const dt = Math.min(.05, raw / 1000); if (!st.photo) time += dt; frames++;
    if (pending && st.fade < .01) { st.sky = pending; pending = null; E.setSky(SKIES[st.sky]); E.reset(); st.fadeTo = 1; half = 2; }
    st.fade = clamp(st.fade + Math.sign(st.fadeTo - st.fade) * dt * 1.7, 0, 1);
    if (!st.photo) lampColors(time, dt);
    const c = st.photo && st.photo.cam ? st.photo.cam : camera(time, dt); let photo = null;
    if (st.photo) { st.photo.cam = c; photo = st.photo; }
    const D = E.dims[2], full = frames < 4 || half > 0 || (photo && photo.i === 0); if (half > 0) half--;
    const relight = full ? [0, D] : photo ? null : frames & 1 ? [0, D >> 1] : [D >> 1, D];
    if (!photo || photo.i < SHOTS) {
      E.render({ cam: c, time, colors, glass, relight, needles: photo ? 1 : st.needles, taps: st.taps, flakes: st.snow ? (calm ? 700 : 5200) : 0, still: moved < 2e-5, fade: smooth(0, 1, st.fade), photo });
      if (photo) { photo.i++; $('#count').textContent = Math.round(photo.i / SHOTS * 100) + ' %'; if (photo.i === SHOTS) document.body.classList.add('done'); }
    }
    if (st.wantSave) { st.wantSave = false; if (photo && photo.i >= SHOTS) { photo.i = SHOTS - 1; E.render({ cam: c, time, colors, glass, relight: null, needles: 1, taps: 1, flakes: st.snow ? 5200 : 0, still: true, fade: 1, photo }); photo.i = SHOTS; } save(); }
    if (frames === 3) document.body.classList.add('ready');
    // если кадры не успевают — уменьшаем хвою, затем разрешение
    if (!fixed && !photo && document.visibilityState === 'visible' && raw < 400 && frames > 40) { ema += (raw - ema) * .05; if (ema > 24) { if (++slow > 45) { slow = 0; ema = 16; if (st.needles > .4) st.needles -= .2; else if (st.scale > .55) { st.scale -= .15; resize(); } else st.taps = 16; } } else slow = 0; }
  }
  const loop = n => { if (!st.hold) draw(n); requestAnimationFrame(loop); };
  window.elka = { st, cam, E, draw, stats: E.stats, ema: () => ema, startPhoto, setSky, SHOTS };
  requestAnimationFrame(loop);
})();
