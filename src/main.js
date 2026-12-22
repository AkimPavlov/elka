/* Камера, режимы, интерфейс, цикл. */
'use strict';
(async () => {
  const $ = q => document.querySelector(q), canvas = $('#view'), q = new URLSearchParams(location.search);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ambient — средняя яркость неба в единицах сцены; солнце/луна — прямая облучённость
  const SKIES = {
    dusk: { elev: -5.4, az: 128, ambient: .0065, lim: 12, ms: [.0006, .0185, .0430], cloud: .9, mie: .8, sun: [0, 0, 0], soft: .02, stars: .16, moon: 0, exposure: 2.9, fog: [.0062, .012, .12], haze: .012, lamps: 1 },
    night: { elev: 12.5, az: 93, ambient: .008, lim: 5, ms: [.0004, .0014, .0040], cloud: .5, mie: .7, sun: [.075, .102, .150], soft: .010, stars: 1.3, moon: .8, exposure: 3.7, fog: [.0048, .012, .4], haze: .011, lamps: .55 },
    dawn: { elev: 7.5, az: 58, ambient: .125, lim: 6, ms: [.006, .018, .045], cloud: .8, mie: 1.2, sun: [3.3, 1.78, .78], soft: .012, stars: 0, moon: 0, exposure: 1.95, fog: [.0044, .014, .55], haze: .0042, lamps: .9, disk: 1 },
  };
  const GARLANDS = {
    warm: { c: [[1, .54, .205], [1, .50, .175], [1, .58, .24], [1, .52, .19]], glass: [[1, .9, .7], [1, .9, .7], [1, .9, .7], [1, .9, .7]] },
    color: { c: [[1.25, .055, .03], [1.05, .50, .07], [.05, .85, .16], [.10, .26, 1.65]], glass: [[1, .05, .03], [1, .6, .1], [.05, .8, .2], [.1, .3, 1]] },
    ice: { c: [[.62, .82, 1.15], [.72, .86, 1.05], [.55, .78, 1.2], [.80, .88, 1.0]], glass: [[.8, .9, 1], [.8, .9, 1], [.8, .9, 1], [.8, .9, 1]] },
    off: { c: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], glass: [[.9, .85, .7], [.9, .85, .7], [.9, .85, .7], [.9, .85, .7]] },
  };
  const lite = q.has('lite') || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900);
  const LAMP = .0086; // сила света одной лампочки

  const st = { sky: SKIES[q.get('sky')] ? q.get('sky') : 'dusk', gar: GARLANDS[q.get('lights')] ? q.get('lights') : 'warm', snow: q.get('snow') !== '0', fade: 0, fadeTo: 1, photo: false, needles: lite ? .3 : .5, taps: lite ? 14 : 28 };
  const cam = { az: -1.9, pol: .06, dist: 10.6, at: [0, 1.98, 0], tAz: -1.9, tPol: .06, tDist: 10.6, tAt: [0, 1.98, 0] };
  const HOME = [0, 1.98, 0];

  const bar = $('#bar'), label = $('#label');
  let E;
  try {
    E = await createEngine(canvas, async (t, s) => { bar.style.transform = `scaleX(${t})`; label.textContent = s; await new Promise(r => setTimeout(r, 0)); }, lite);
  } catch (e) { console.error(e); label.textContent = 'Не удалось запустить сцену'; $('#why').textContent = e.message.split('\n')[0]; $('#track').hidden = true; return; }

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); st.hold = true; document.body.className = ''; label.textContent = 'Видеодрайвер прервал сцену'; $('#why').textContent = 'Обновите страницу, чтобы запустить её снова.'; $('#track').hidden = true; });
  // предел пикселей: снимок в покое сглажен десятками проходов, больше не нужно
  let cap = lite ? .9e6 : E.bakeMs < 2500 ? 3.7e6 : E.bakeMs < 7000 ? 2.1e6 : 1.1e6;
  const resize = () => { const d = Math.min(devicePixelRatio || 1, 2), k = d * Math.min(1, Math.sqrt(cap / (innerWidth * innerHeight * d * d))), w = Math.max(2, Math.round(innerWidth * k)) & ~1, h = Math.max(2, Math.round(innerHeight * k)) & ~1; canvas.width = w; canvas.height = h; E.resize(w, h); restart(); };
  addEventListener('resize', resize);

  /* --- гирлянда --- */
  /* Мерцание — переход между двумя рисунками яркости групп ламп. Свет линеен, поэтому
     достаточно накопить два кадра и смешивать их: пересчитывать сцену не нужно. */
  const PHASE = [[1.16, .74, 1.10, .78], [.74, 1.16, .78, 1.10]];
  let cur = GARLANDS[st.gar].c.map(c => c.slice()), lampsMoving = 0; const colors = new Float32Array(12), glass = new Float32Array(12);
  const pulse = t => calm ? .5 : .5 + .5 * Math.sin(t * .85) * (.8 + .2 * Math.sin(t * .23));
  function fade(dt) { const G = GARLANDS[st.gar], k = 1 - Math.exp(-dt * 3.2); lampsMoving = 0; for (let g = 0; g < 4; g++) for (let c = 0; c < 3; c++) { let d = G.c[g][c] - cur[g][c]; if (Math.abs(d) < .004) cur[g][c] = G.c[g][c]; else { cur[g][c] += d * k; lampsMoving = 1; } } }
  function lamps(m) { const P = LAMP * SKIES[st.sky].lamps, G = GARLANDS[st.gar]; for (let g = 0; g < 4; g++) for (let c = 0; c < 3; c++) { colors[g * 3 + c] = cur[g][c] * P * lerp(PHASE[0][g], PHASE[1][g], m); glass[g * 3 + c] = G.glass[g][c]; } }

  /* --- смена времени суток через затемнение --- */
  let pending = null;
  E.setSky(SKIES[st.sky]);
  function setSky(n) { if (n === st.sky && !pending) return; stopPhoto(); restart(); pending = n; st.fadeTo = 0; mark('sky', n); }

  /* --- управление камерой --- */
  let idleAt = -1e9, moved = 0; const ptr = new Map(); let pinch = 0;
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

  function camera(dt) {
    const k = 1 - Math.exp(-dt * (performance.now() - idleAt < 4000 ? 9 : 2)); moved = 0;
    const go = (d, eps) => { if (Math.abs(d) < eps) return d; moved = 1; return d * k; };
    for (const n of ['Az', 'Pol', 'Dist']) { const c = n.toLowerCase(); cam[c] += go(cam['t' + n] - cam[c], n === 'Dist' ? .003 : .0003); }
    for (let i = 0; i < 3; i++) cam.at[i] += go(cam.tAt[i] - cam.at[i], .0006);
    const cp = Math.cos(cam.pol), eye = [cam.at[0] + Math.sin(cam.az) * cp * cam.dist, cam.at[1] + Math.sin(cam.pol) * cam.dist - .55 * smooth(3, 9, cam.dist), cam.at[2] + Math.cos(cam.az) * cp * cam.dist];
    eye[1] = Math.max(eye[1], E.height(eye[0], eye[2]) + .32);
    const D = V.len(V.sub(eye, cam.at)), hr = Math.hypot(cam.at[0], cam.at[2]), focus = Math.max(.6, D - Math.max(0, 1.25 * (1 - cam.at[1] / 4.3) + .05 - hr) * .85);
    return { eye, at: cam.at, fov: FOV(), focus, aperture: lerp(.030, .017, smooth(3, 8, D)) };
  }

  /* --- накопление неподвижного кадра --- */
  const acc = { i: [0, 0], blend: 0, on: false, cam: null }, BLOCK = 8, PHOTO = 160; let N = lite ? 24 : E.bakeMs < 1200 ? 72 : 48;
  function restart() { if (acc.on && acc.blend > .5 && acc.cam) E.resume(acc.cam, pulse(time)); acc.i = [0, 0]; acc.blend = 0; acc.on = false; }
  function stopPhoto() { if (!st.photo) return; st.photo = false; document.body.classList.remove('photo', 'done'); }
  function startPhoto() { st.photo = true; document.body.classList.add('photo'); document.body.classList.remove('done'); }
  function save() { canvas.toBlob(b => { const url = URL.createObjectURL(b); if (self !== top) { $('#print img').src = url; $('#print').showModal(); return; } const a = document.createElement('a'); a.href = url; a.download = 'elka.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3); }, 'image/png'); }

  /* --- интерфейс --- */
  const mark = (g, v) => document.querySelectorAll(`[data-${g}]`).forEach(b => b.setAttribute('aria-pressed', b.dataset[g] === v));
  document.querySelectorAll('[data-sky]').forEach(b => b.onclick = () => setSky(b.dataset.sky));
  document.querySelectorAll('[data-gar]').forEach(b => b.onclick = () => { stopPhoto(); restart(); st.gar = b.dataset.gar; mark('gar', st.gar); });
  $('#snow').onclick = e => { stopPhoto(); st.snow = !st.snow; e.currentTarget.setAttribute('aria-pressed', st.snow); };
  $('#photo').onclick = () => startPhoto(); $('#cancel').onclick = () => stopPhoto(); $('#save').onclick = () => { st.wantSave = true; };
  addEventListener('keydown', e => { if (e.key === 'Escape') stopPhoto(); if (e.code === 'KeyH') document.body.classList.toggle('bare'); });
  let hideT; const wake = () => { document.body.classList.remove('idle'); clearTimeout(hideT); hideT = setTimeout(() => { if (!document.querySelector('#ui :focus-visible')) document.body.classList.add('idle'); }, 6000); };
  ['pointermove', 'pointerdown', 'keydown', 'focusin'].forEach(n => addEventListener(n, wake)); wake();
  mark('sky', st.sky); mark('gar', st.gar); $('#snow').setAttribute('aria-pressed', st.snow);

  /* --- цикл: движение -> накопление -> покой --- */
  let plain = false, time = 0, lastDraw = 0, lastRaf = performance.now(), slow = 0, ema = 16, accMs = 8, frames = 0, mode = 'live'; const fixed = q.has('q'), RATE = { live: 60, acc: 40, rest: 30, photo: 60 };
  if (fixed) st.needles = +q.get('q') || 1;
  resize();
  function draw(now) {
    const raw = now - lastDraw; lastDraw = now; const dt = Math.min(.06, raw / 1000); frames++;
    const target = st.photo ? PHOTO : N, full = acc.i[1] >= target;
    if (!(st.photo && full)) time += st.photo ? 0 : dt;
    if (pending && st.fade < .01) { st.sky = pending; pending = null; E.setSky(SKIES[st.sky]); E.reset(); st.fadeTo = 1; }
    st.fade = clamp(st.fade + Math.sign(st.fadeTo - st.fade) * dt * 1.8, 0, 1);
    fade(dt); const c = camera(dt), m = pulse(time), still = !moved && !lampsMoving && !pending && st.fade === 1 && frames > 20 && !ptr.size;
    const s = { cam: c, time, colors, glass, needles: st.needles, taps: st.taps, still: !moved, fade: smooth(0, 1, st.fade), mix: m, photo: st.photo, flakes: st.snow ? (calm ? 700 : lite ? 2200 : 4200) : 0 };
    if (!still && acc.on) restart();
    if (still && E.tracerReady) {
      acc.on = true; acc.cam = c;
      if (!full) { // блоками, чтобы реже пересобирать световой объём
        const k = acc.i[0] <= acc.i[1] ? 0 : acc.i[1] < acc.i[0] && acc.i[0] % BLOCK === 0 ? 1 : 0, i = acc.i[k], t0 = performance.now(); lamps(k);
        try { E.accumulate({ ...s, needles: 1, total: target, plain, relight: i % BLOCK === 0 }, k, i); }
        catch (e) { if (plain) throw e; console.warn('Трассировка недоступна, кадр накапливается с запечённым светом:', e.message); plain = true; acc.i = [0, 0]; acc.blend = 0; return; }
        acc.i[k]++;
        if (acc.i[k] === BLOCK || acc.i[k] === target || acc.i[k] % (BLOCK * 3) === 0) E.glow(k);
        if (raw < 1000) accMs += (raw - accMs) * .1; mode = st.photo ? 'photo' : 'acc';
        if (!st.photo && accMs > 70 && N > 24) N = 24; // слабая видеокарта: меньше проходов
      } else mode = 'rest';
      if (acc.i[1] >= BLOCK) acc.blend = Math.min(1, acc.blend + dt * 2.2);
      if (st.photo) { const n = acc.i[0] + acc.i[1]; $('#count').textContent = Math.min(100, Math.round(n / PHOTO * 50)) + ' %'; document.body.classList.toggle('done', full); }
    } else {
      mode = 'live'; lamps(m); const D = E.dims[2]; E.live({ ...s, relight: frames < 4 || lampsMoving || pending ? [0, D] : frames & 1 ? [0, D >> 1] : [D >> 1, D] });
      // не успеваем — сначала реже хвоя, затем меньше пикселей
      if (!fixed && raw < 400 && frames > 40) { ema += (raw - ema) * .06; if (ema > 27) { if (++slow > 30) { slow = 0; ema = 16; if (st.needles > .3) st.needles -= .1; else if (cap > .7e6) { cap *= .72; resize(); } else st.taps = 12; } } else slow = 0; }
    }
    lamps(m); E.present({ ...s, acc: smooth(0, 1, acc.blend) });
    if (st.wantSave) { st.wantSave = false; save(); }
    if (frames === 3) document.body.classList.add('ready');
  }
  const loop = n => { requestAnimationFrame(loop); if (st.hold) return; const gap = n - lastRaf; lastRaf = n; if (n - lastDraw >= 1000 / RATE[mode] - Math.min(gap, 17) * .5) try { draw(n); } catch (e) { fail(e); } };
  function fail(e) { console.error(e); st.hold = true; document.body.className = ''; label.textContent = 'Не удалось показать сцену'; $('#why').textContent = e.message.split('\n')[0]; $('#track').hidden = true; }
  // реакция на ввод без ожидания медленного такта
  addEventListener('pointerdown', () => { mode = 'live'; }); canvas.addEventListener('wheel', () => { mode = 'live'; }, { passive: true });
  window.elka = { st, cam, E, draw, acc, stats: E.stats, ema: () => ema, mode: () => mode, startPhoto, setSky, info: () => ({ N, cap, accMs: +accMs.toFixed(1), bake: Math.round(E.bakeMs), mode, i: acc.i.slice(), needles: st.needles }) };
  requestAnimationFrame(loop);
})();
