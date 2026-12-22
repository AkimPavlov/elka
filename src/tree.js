/* Процедурная ель: рост ветвей, хвоя, снежные шапки (surface nets), гирлянда, шары. */
'use strict';
const Tree = (() => {

  /* ---------- Рост ---------- */
  function grow(o) {
    const rnd = makeRng(o.seed), R = (a, b) => a + (b - a) * rnd();
    const H = o.H, tw = [], tubes = [], ends = [];
    const twig = (p, d, len, tip, lvl) => tw.push({ p, d, len, tip, lvl, r: rnd(), snow: 0, expo: 1, light: -1 });

    // ствол с лёгким изгибом
    const wob = [R(0, 6), R(0, 6)], tr = y => [Math.sin(y * 1.1 + wob[0]) * .018 * y / H * 4 * .5, y, Math.cos(y * .9 + wob[1]) * .018 * y / H * 4 * .5];
    const c0 = tr(0), trunk = y => { const q = tr(y); return [q[0] - c0[0] * (1 - y / H), y, q[2] - c0[2] * (1 - y / H)]; };
    const tpts = []; for (let i = 0; i <= 40; i++) { const y = -.25 + (H + .25) * i / 40, t = clamp(y / H, 0, 1); tpts.push([...trunk(y), lerp(H * .019, .0018, Math.pow(t, .85)) + .03 * Math.exp(-Math.max(0, y) * 7)]); }
    tubes.push({ pts: tpts, sides: 14, k: 0 });
    for (let y = H * .93; y < H; y += .055) twig(trunk(y), V.norm([R(-.05, .05), 1, R(-.05, .05)]), .065, y + .055 >= H, 0);

    for (let y = H * .925; y < H * .985; y += H * .012) { const n = 4, a0 = R(0, 6), l = lerp(.13, .045, (y / H - .925) / .06); for (let i = 0; i < n; i++) { const a = a0 + i * 1.571 + R(-.3, .3), e = R(.55, .95); twig(trunk(y), [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], l * R(.8, 1.15), true, 3); } }

    const crown = t => Math.pow(1 - t, o.shape || .82) * o.R * (1 - .22 * Math.exp(-t * 14)) + .035;

    function sprout(p, d, len, lvl, sideHint) {
      // побег второго/третьего порядка: цепочка веточек с хвоей
      const step = .07, n = Math.max(1, Math.round(len / step)), sl = len / n;
      let dir = d; const side = V.norm(V.cross(d, [0, 1, 0]));
      for (let i = 0; i < n; i++) {
        const s = i * sl;
        twig(p, dir, sl * 1.04, i === n - 1, lvl);
        if (lvl < 3 && len > .11 && s > .01) {
          for (const sg of [-1, 1]) {
            const rem = len - s, l3 = Math.min(.17, rem * R(.5, .75));
            if (l3 > .035) {
              const a = R(.75, 1.0), q = V.norm(V.add(V.add(V.mul(dir, Math.cos(a)), V.mul(side, sg * Math.sin(a))), [0, R(-.16, .1), 0]));
              sprout(V.mad(p, dir, sl * R(.05, .8)), q, l3, 3);
            }
          }
        }
        p = V.mad(p, dir, sl);
        dir = V.norm([dir[0] + R(-.05, .05), dir[1] + R(-.05, .03) + (i / n > .5 ? .05 : -.02), dir[2] + R(-.05, .05)]);
      }
    }

    function primary(y, az, L, t, weak) {
      const pitch0 = lerp(o.pitch0 ?? -.10, .72, Math.pow(t, o.lift || 1.5)) + R(-.09, .09) * (o.wild || 1), sag = lerp(.42, .05, t) * R(.7, 1.25), up = lerp(.55, .2, t);
      const n = Math.max(3, Math.ceil(L / .05)), ds = L / n; let p = trunk(y), a = az; const bend = R(-.16, .16) / n;
      const pts = []; let alt = rnd() < .5 ? 1 : -1, acc = 0;
      const r0 = (weak ? .006 : .0085) * Math.sqrt(L / 1.0) + .0035;
      for (let i = 0; i <= n; i++) {
        const s = i / n; pts.push([...p, lerp(r0, .0022, s)]);
        const pt = pitch0 - sag * Math.sin(Math.PI * Math.min(s * 1.15, 1)) + up * s * s * s; a += bend + R(-.02, .02);
        const d = [Math.cos(a) * Math.cos(pt), Math.sin(pt), Math.sin(a) * Math.cos(pt)];
        if (i === n) { ends.push({ p, d, L, y, t }); break; }
        if (s > .10 || L < .3) twig(p, d, ds * 1.05, i === n - 1, 1);
        acc += ds;
        const gap = o.gap || .044;
        while (acc > gap && s > .07) {
          acc -= gap; alt = -alt;
          const rem = L * (1 - s), l2 = Math.min(.5, (.06 + rem * .52) * R(.72, 1.1)) * (.35 + .65 * smooth(0, .4, s));
          if (l2 < .04) continue;
          const side = V.norm(V.cross(d, [0, 1, 0])), an = R(.78, 1.08);
          const q = V.norm(V.add(V.add(V.mul(d, Math.cos(an)), V.mul(side, alt * Math.sin(an))), [0, R(-.24, .16), 0]));
          sprout(V.mad(p, d, R(0, ds)), q, l2, 2);
        }
        p = V.mad(p, d, ds);
      }
      if (pts.length > 2) tubes.push({ pts, sides: weak ? 5 : 7, k: 1 });
    }

    let y = o.y0 ?? .2, ph = R(0, 6);
    while (y < H * .975) {
      const t = y / H, gap = lerp(o.whorl || .165, .085, t), n = Math.round(lerp(7, 4.6, t) + R(-.5, .5)); ph += 2.4 + R(-.3, .3);
      for (let i = 0; i < n; i++) primary(y + R(-.03, .03), ph + i * 2 * Math.PI / n + R(-.22, .22), crown(t) * (rnd() < .16 ? R(1.08, 1.24) : R(1 - .2 * (o.wild || 1), 1.08)), t, false);
      const m = Math.round(lerp(5, 2, t) * (o.fill ?? 1));
      for (let i = 0; i < m; i++) { const yy = y + gap * R(.25, .8); if (yy < H * .95) primary(yy, R(0, 6.283), crown(yy / H) * R(.42, .8), yy / H, true); }
      y += gap;
    }
    return { tw, tubes, ends, H, R: o.R, crown, trunk };
  }

  /* ---------- Снегопад: где на ветвях лежит снег ---------- */
  function settle(tree, amount) {
    const C = .045, W = Math.ceil((tree.R + .3) * 2 / C), cov = new Float32Array(W * W), off = W * C / 2;
    const order = tree.tw.slice().sort((a, b) => b.p[1] - a.p[1]);
    for (const w of order) {
      const m = V.mad(w.p, w.d, w.len * .5), i = clamp((m[0] + off) / C | 0, 0, W - 1), j = clamp((m[2] + off) / C | 0, 0, W - 1), k = i + j * W;
      w.expo = Math.exp(-.2 * cov[k]);
      cov[k] += w.len / .07;
      const patch = Noise.n3(m[0] * 2.6 + 40, m[1] * 2.6 + 40, m[2] * 2.6 + 40) * .7 + Noise.n3(m[0] * 8 + 9, m[1] * 8 + 9, m[2] * 8 + 9) * .3;
      const flat = 1 - Math.pow(Math.abs(w.d[1]), 1.6);
      w.snow = clamp(w.expo * flat * smooth(.62 - amount * .5, .95 - amount * .5, patch + w.expo * .12), 0, 1);
    }
  }

  /* Растущий типизированный массив: без миллионов чисел в куче JS */
  class Grow {
    constructor(T, n) { this.a = new T(n); this.n = 0; }
    room(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(this.a.length * 2); b.set(this.a); this.a = b; } }
    done() { return this.a.slice(0, this.n); }
  }

  /* ---------- Снежная мантия: сумма ядер -> изоповерхность ----------
     Поле считается слоями по D срезов, поэтому мелкая сетка не требует сотен мегабайт. */
  function snowMesh(tree, cxz, cy, thick, holes = [], vox = null) {
    const r = tree.R * 1.12 + .2, nx = Math.ceil(2 * r / cxz), nz = nx, ny = Math.ceil((tree.H + .3) / cy), D = 24, iso = .3;
    const F = new Float32Array(nx * ny * (D + 4)), rows = new Uint8Array(ny * (D + 4)), sy = nx, sz = nx * ny, ox = -r, oy = -.02, oz = -r;
    const sp = [];
    for (const w of tree.tw) {
      if (w.snow < .1) continue;
      const th = thick * w.snow * (w.tip ? .75 : 1);
      for (const s of [.25, .75]) {
        const p = V.mad(w.p, w.d, w.len * s), j = Noise.n3(p[0] * 31, p[1] * 31, p[2] * 31);
        sp.push([p[0], p[1] + .005 + th * .35, p[2], .015 + th * .62 + j * .012, .012 + th * (1.1 + j * .7), .010 + th * .35]);
      }
    }
    const pos = new Grow(Float32Array, 1 << 20), idx = new Grow(Uint32Array, 1 << 20);
    let A = new Int32Array(sz).fill(-1), B = new Int32Array(sz).fill(-1);
    for (let k0 = 1; k0 < nz - 2; k0 += D) { // срезы k0-1 … k0+D+2 лежат в слое 0 … D+3
      F.fill(0); rows.fill(0); const zb = k0 - 1, zN = Math.min(D + 4, nz - zb);
      for (const [x, y, z, rh, ru, rd] of sp) {
        const z0 = Math.max(0, Math.ceil((z - rh - oz) / cxz) - zb), z1 = Math.min(zN - 1, Math.floor((z + rh - oz) / cxz) - zb); if (z1 < z0) continue;
        const x0 = Math.max(1, Math.ceil((x - rh - ox) / cxz)), x1 = Math.min(nx - 2, Math.floor((x + rh - ox) / cxz)), y0 = Math.max(1, Math.ceil((y - rd - oy) / cy)), y1 = Math.min(ny - 2, Math.floor((y + ru - oy) / cy));
        for (let k = z0; k <= z1; k++) { const dz = (oz + (k + zb) * cxz - z) / rh, dz2 = dz * dz; if (dz2 >= 1) continue;
          for (let j = y0; j <= y1; j++) { const dy = oy + j * cy - y, e = dy / (dy > 0 ? ru : rd), s = dz2 + e * e; if (s >= 1) continue;
            const row = nx * (j + ny * k); rows[j + ny * k] = 1;
            for (let i = x0; i <= x1; i++) { const dx = (ox + i * cxz - x) / rh, d = s + dx * dx; if (d < 1) { const q = 1 - d; F[row + i] += .62 * q * q; } } } }
      }
      // рыхлость: крупные комья и мелкая крошка
      for (let k = 0; k < zN; k++) for (let j = 1; j < ny - 1; j++) if (rows[j + ny * k]) { const b = nx * (j + ny * k), y = oy + j * cy, z = oz + (k + zb) * cxz;
        for (let i = 1; i < nx - 1; i++) { const f = F[b + i]; if (f > .12 && f < 1.4) { const x = ox + i * cxz; F[b + i] = f * (.42 + .84 * Noise.n3(x * 36 + 80, y * 36, z * 36 + 80) + .34 * Noise.n3(x * 88 + 9, y * 88 + 40, z * 88)); } } }
      for (const h of holes) { // шарам и гирлянде нужно место
        const k0h = Math.max(0, Math.floor((h[2] - h[3] - oz) / cxz) - zb), k1h = Math.min(zN - 1, Math.ceil((h[2] + h[3] - oz) / cxz) - zb); if (k1h < k0h) continue;
        const x0 = Math.floor((h[0] - h[3] - ox) / cxz), x1 = Math.ceil((h[0] + h[3] - ox) / cxz), y0 = Math.floor((h[1] - h[3] - oy) / cy), y1 = Math.ceil((h[1] + h[3] - oy) / cy);
        for (let k = k0h; k <= k1h; k++) for (let j = Math.max(0, y0); j <= Math.min(ny - 1, y1); j++) for (let i = Math.max(0, x0); i <= Math.min(nx - 1, x1); i++) {
          const d = Math.hypot(ox + i * cxz - h[0], oy + j * cy - h[1], oz + (k + zb) * cxz - h[2]) / h[3]; if (d < 1) F[i + nx * (j + ny * k)] *= smooth(.75, 1, d); }
      }
      // surface nets
      const kEnd = Math.min(k0 + D, nz - 2);
      for (let kg = k0; kg < kEnd; kg++) {
        const k = kg - zb; B.fill(-1);
        for (let j = 1; j < ny - 2; j++) {
          const r0 = j + ny * k; if (!(rows[r0] | rows[r0 + 1] | rows[r0 + ny] | rows[r0 + ny + 1])) continue;
          for (let i = 1; i < nx - 2; i++) {
            const q = i + sy * j + sz * k; let mask = 0;
            if (vox && F[q] > iso) vox(ox + i * cxz, oy + j * cy, oz + kg * cxz);
            for (let c = 0; c < 8; c++) if (F[q + (c & 1) + (c >> 1 & 1) * sy + (c >> 2) * sz] > iso) mask |= 1 << c;
            if (mask === 0 || mask === 255) continue;
            let x = 0, y = 0, z = 0, n = 0;
            for (let c = 0; c < 8; c++) for (let ax = 0; ax < 3; ax++) {
              if (c >> ax & 1) continue; const c2 = c | 1 << ax; if ((mask >> c & 1) === (mask >> c2 & 1)) continue;
              const f0 = F[q + (c & 1) + (c >> 1 & 1) * sy + (c >> 2) * sz], f1 = F[q + (c2 & 1) + (c2 >> 1 & 1) * sy + (c2 >> 2) * sz], t = (iso - f0) / (f1 - f0);
              x += (c & 1) + (ax === 0 ? t : 0); y += (c >> 1 & 1) + (ax === 1 ? t : 0); z += (c >> 2) + (ax === 2 ? t : 0); n++;
            }
            x /= n; y /= n; z /= n; let gx = 0, gy = 0, gz = 0;
            for (let c = 0; c < 8; c++) { const p = q + (c & 1) + (c >> 1 & 1) * sy + (c >> 2) * sz, w = (c & 1 ? x : 1 - x) * (c >> 1 & 1 ? y : 1 - y) * (c >> 2 ? z : 1 - z); gx += w * (F[p - 1] - F[p + 1]) / cxz; gy += w * (F[p - sy] - F[p + sy]) / cy; gz += w * (F[p - sz] - F[p + sz]) / cxz; }
            const gl = Math.hypot(gx, gy, gz) || 1, v = i + nx * j; B[v] = pos.n / 6; pos.room(6); const P = pos.a; let o = pos.n; P[o++] = ox + (i + x) * cxz; P[o++] = oy + (j + y) * cy; P[o++] = oz + (kg + z) * cxz; P[o++] = gx / gl; P[o++] = gy / gl; P[o++] = gz / gl; pos.n = o;
            const s0 = mask & 1, quad = (a, b, c, d) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; idx.room(6); const I = idx.a, m = idx.n; I[m] = a; I[m + 3] = a; if (s0) { I[m + 1] = b; I[m + 2] = c; I[m + 4] = c; I[m + 5] = d; } else { I[m + 1] = c; I[m + 2] = b; I[m + 4] = d; I[m + 5] = c; } idx.n = m + 6; };
            if (s0 !== (mask >> 1 & 1)) quad(A[v - nx], A[v], B[v], B[v - nx]);
            if (s0 !== (mask >> 2 & 1)) quad(A[v], A[v - 1], B[v - 1], B[v]);
            if (s0 !== (mask >> 4 & 1)) quad(B[v - 1 - nx], B[v - nx], B[v], B[v - 1]);
          }
        }
        [A, B] = [B, A];
      }
    }
    return { verts: pos.done(), index: idx.done() };
  }

  /* ---------- Прототип веточки: ~N иголок-лент ---------- */
  function twigProto(N, tip, seed) {
    const r = makeRng(seed), v = [], ix = []; let n = 0;
    const ribbon = (root, off, id) => { for (let t = 0; t < 2; t++) for (let s = -1; s < 2; s += 2) v.push(...root, ...off, s, t, id); ix.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); n += 4; };
    ribbon([0, 0, 0], [0, 0, 1], -1);
    for (let i = 0; i < N; i++) {
      let phi = r() * 6.283; if (Math.sin(phi) < -.35 && r() < .55) phi = r() * Math.PI; // снизу хвоя реже
      const up = Math.sin(phi) * .5 + .5, z = r();
      let el = lerp(1.08, .72, up) + (r() - .5) * .34, len = lerp(.0215, .0165, up) * (.8 + .4 * r());
      if (tip && z > .7) { el *= lerp(1, .25, (z - .7) / .3 * r()); }
      const rad = .0013, c = Math.cos(phi), s = Math.sin(phi);
      ribbon([c * rad, s * rad, z], [c * Math.sin(el) * len, s * Math.sin(el) * len, Math.cos(el) * len], r());
    }
    return { v: new Float32Array(v), ix: new Uint32Array(ix) };
  }

  function twigInstances(tree, tip) {
    const l = tree.tw.filter(w => !!w.tip === tip), a = new Float32Array(l.length * 12);
    l.forEach((w, i) => a.set([...w.p, w.len, ...w.d, (w.r - .5) * 1.2, w.snow, w.r, w.light, w.expo], i * 12));
    return a;
  }

  /* ---------- Трубки ---------- */
  function tubeMesh(list) {
    const v = [], ix = [];
    for (const { pts, sides } of list) {
      const b = v.length / 6; let u = [1, 0, 0];
      pts.forEach((p, i) => {
        const q = pts[Math.max(0, i - 1)], w = pts[Math.min(pts.length - 1, i + 1)], d = V.norm([w[0] - q[0], w[1] - q[1], w[2] - q[2]]);
        u = V.sub(u, V.mul(d, V.dot(u, d))); if (V.len(u) < 1e-3) u = V.cross(d, [0, 0, 1]); u = V.norm(u); const s = V.cross(d, u);
        for (let k = 0; k < sides; k++) { const a = k / sides * 6.28319, n = V.add(V.mul(u, Math.cos(a)), V.mul(s, Math.sin(a))); v.push(p[0] + n[0] * p[3], p[1] + n[1] * p[3], p[2] + n[2] * p[3], ...n); }
        if (i) for (let k = 0; k < sides; k++) { const k2 = (k + 1) % sides, a = b + (i - 1) * sides, c = b + i * sides; ix.push(a + k, a + k2, c + k, a + k2, c + k2, c + k); }
      });
    }
    return { v: new Float32Array(v), ix: new Uint32Array(ix) };
  }

  /* ---------- Украшения ---------- */
  function decorate(tree, seed) {
    const rnd = makeRng(seed), R = (a, b) => a + (b - a) * rnd();
    // шары: под концами крупных ветвей
    const balls = [], cand = [];
    for (const e of tree.ends) if (e.L > .28 && e.t < .93) cand.push({ p: V.mad(e.p, e.d, -R(.03, .12)), t: e.t });
    for (const w of tree.tw) if (w.tip && w.lvl === 2 && Math.hypot(w.p[0], w.p[2]) > tree.crown(w.p[1] / tree.H) * .74 && rnd() < .3) cand.push({ p: V.mad(w.p, w.d, w.len * .6), t: w.p[1] / tree.H });
    for (let i = cand.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [cand[i], cand[j]] = [cand[j], cand[i]]; }
    for (const c of cand) {
      if (balls.length >= 86) break;
      const r = lerp(.056, .034, c.t) * R(.82, 1.18), gap = lerp(.36, .2, c.t), q = [c.p[0], c.p[1] - r - .03, c.p[2]];
      if (q[1] < .25 || balls.some(b => V.len(V.sub(b.p, q)) < gap)) continue;
      const k = rnd(); balls.push({ p: q, r, hook: c.p, mat: k < .36 ? 0 : k < .62 ? 1 : k < .78 ? 2 : k < .92 ? 3 : 4, seed: rnd() });
    }
    tree.tw = tree.tw.filter(w => { const m = V.mad(w.p, w.d, w.len * .6); return !balls.some(b => Math.abs(m[1] - b.p[1]) < .1 && V.len(V.sub(m, b.p)) < b.r + .012); });

    // гирлянда: спираль, притянутая к веткам
    const cell = .2, grid = new Map(), key = (a, b, c) => (a + 60) * 40000 + (b + 60) * 200 + c + 60;
    for (const w of tree.tw) { const m = V.mad(w.p, w.d, w.len * .5), k = key(Math.floor(m[0] / cell), Math.floor(m[1] / cell), Math.floor(m[2] / cell)); (grid.get(k) || grid.set(k, []).get(k)).push(m); }
    const lights = []; let ang = 0, y = tree.H * .965;
    while (y > .38 && lights.length < 520) {
      const t = y / tree.H, rad = tree.crown(t) * R(.74, .97), step = .118;
      ang += step / Math.max(rad, .09); y -= step * lerp(.043, .15, t * t);
      const tr = tree.trunk(y), q = [tr[0] + Math.cos(ang) * rad, y - .10 * rad + Math.sin(ang * 5.3) * .035, tr[2] + Math.sin(ang) * rad]; let best = null, bd = .32;
      const ci = q.map(v => Math.floor(v / cell));
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const m of grid.get(key(ci[0] + a, ci[1] + b, ci[2] + c)) || []) { const d = V.len(V.sub(m, q)); if (d < bd) { bd = d; best = m; } }
      if (!best) continue;
      const p = V.add(best, [Math.cos(ang) * .014, .017, Math.sin(ang) * .014]);
      if (balls.some(b => V.len(V.sub(b.p, p)) < b.r + .02)) continue;
      lights.push({ p, g: lights.length % 4, d: V.norm([Math.cos(ang) * .8 + R(-.4, .4), R(-.2, 1), Math.sin(ang) * .8 + R(-.4, .4)]) });
    }
    // провод с провисом
    const wire = [];
    for (let i = 0; i + 1 < lights.length; i++) {
      const a = lights[i].p, b = lights[i + 1].p, L = V.len(V.sub(a, b)); if (L > .32 || balls.some(q => V.len(V.sub(V.mul(V.add(a, b), .5), q.p)) < q.r + .06)) continue;
      for (let s = 0; s < 5; s++) { const t = s / 5; wire.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t) - Math.sin(Math.PI * t) * .02 - .008, lerp(a[2], b[2], t), i]); }
    }
    for (const w of tree.tw) { const m = V.mad(w.p, w.d, w.len * .5); let bd = .3; for (let i = 0; i < lights.length; i++) { const p = lights[i].p, dy = p[1] - m[1]; if (dy > bd || dy < -bd) continue; const d = Math.hypot(p[0] - m[0], dy, p[2] - m[2]); if (d < bd) { bd = d; w.light = i; } } }
    return { balls, lights, wire: wire.reduce((o, p) => { const l = o[o.length - 1]; const q = [p[0], p[1], p[2], .0012]; l && (l.i === p[3] || l.i === p[3] - 1) ? (l.pts.push(q), l.i = p[3]) : o.push({ i: p[3], sides: 4, pts: [q] }); return o; }, []).filter(w => w.pts.length > 1) };
  }

  /* ---------- Воксели плотности для трассировки света ---------- */
  function densityGrid(tree, dim, vmin, vsize, groundY) {
    const [nx, ny, nz] = dim, sig = new Float32Array(nx * ny * nz), alb = new Float32Array(nx * ny * nz), c = vsize[0] / nx, vol = c * c * c;
    const put = (p, s, a) => { // трилинейная раскладка
      const f0 = (p[0] - vmin[0]) / c - .5, f1 = (p[1] - vmin[1]) / c - .5, f2 = (p[2] - vmin[2]) / c - .5, b0 = Math.floor(f0), b1 = Math.floor(f1), b2 = Math.floor(f2);
      for (let k = 0; k < 8; k++) { const i = b0 + (k & 1), j = b1 + (k >> 1 & 1), l = b2 + (k >> 2); if (i < 0 || j < 0 || l < 0 || i >= nx || j >= ny || l >= nz) continue;
        const w = (1 - Math.abs(f0 - i)) * (1 - Math.abs(f1 - j)) * (1 - Math.abs(f2 - l)) * s, q = i + nx * (j + ny * l); sig[q] += w; alb[q] += w * a; }
    };
    for (const w of tree.tw) for (const s of [.25, .75]) put(V.mad(w.p, w.d, w.len * s), w.len * .008 / vol, w.snow * .45);
    return {
      snow: cell => (x, y, z) => { const a = Math.floor((x - vmin[0]) / c), b = Math.floor((y - vmin[1]) / c), d = Math.floor((z - vmin[2]) / c); if (a < 0 || b < 0 || d < 0 || a >= nx || b >= ny || d >= nz) return; const q = a + nx * (b + ny * d), s = cell / vol * 70; sig[q] += s; alb[q] += s * .92; },
      finish() {
        const out = new Uint8Array(nx * ny * nz * 2);
        for (let l = 0; l < nz; l++) for (let i = 0; i < nx; i++) {
          const x = vmin[0] + (i + .5) * c, z = vmin[2] + (l + .5) * c, gy = groundY(x, z), rr = Math.hypot(x, z);
          for (let j = 0; j < ny; j++) { const q = i + nx * (j + ny * l), y = vmin[1] + (j + .5) * c; let s = sig[q], a = s > 0 ? alb[q] / s : 0;
            if (rr < tree.H * .019 * (1 - y / tree.H)) s += 30;
            const gr = clamp((gy - y) / c + .5, 0, 1); if (gr > 0) { a = lerp(a, .9, gr); s += gr * 60; }
            out[q * 2] = clamp(s / 64 * 255, 0, 255); out[q * 2 + 1] = clamp(a * 255, 0, 255); }
        }
        return out;
      },
    };
  }

  /* Для каждой ячейки пространства — 16 ближайших ламп: трассировщик выбирает среди них */
  function lightGrid(lights, dim, vmin, vsize) {
    const [nx, ny, nz] = dim, W = 256, H = Math.ceil(nx * ny * nz * 4 / W), o = new Float32Array(W * H * 4).fill(-1), n = lights.length, K = 16, bi = new Int32Array(K), bd = new Float64Array(K);
    for (let l = 0; l < nz; l++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = vmin[0] + (i + .5) / nx * vsize[0], y = vmin[1] + (j + .5) / ny * vsize[1], z = vmin[2] + (l + .5) / nz * vsize[2]; bd.fill(1e9);
      for (let q = 0; q < n; q++) { const p = lights[q].p, d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2; if (d >= bd[K - 1]) continue; let k = K - 1; while (k > 0 && bd[k - 1] > d) { bd[k] = bd[k - 1]; bi[k] = bi[k - 1]; k--; } bd[k] = d; bi[k] = q; }
      o.set(bi, (i + nx * (j + ny * l)) * K);
    }
    return { W, H, data: o };
  }

  return { grow, settle, snowMesh, twigProto, twigInstances, tubeMesh, decorate, densityGrid, lightGrid };
})();
