/* Рельеф, следы на снегу, расстановка леса, тайловая карта снежного зерна. */
'use strict';
const Terrain = (() => {
  const EXT = 9; // половина стороны ближней детальной зоны, м
  function macro(x, z) {
    const r = Math.hypot(x, z);
    return (Noise.fbm2(x * .13 + 5, z * .13 + 9, 3) - .5) * .9 * smooth(1.5, 13, r)
      + (Noise.fbm2(x * .021 + 31, z * .021 + 7, 3) - .32) * 9 * smooth(16, 90, r)
      + Math.max(0, Noise.fbm2(x * .0045 + 3, z * .0045 + 60, 4) - .28) * 150 * smooth(90, 520, r);
  }
  // цепочка следов, ведущая к ёлке
  const prints = (() => {
    const out = [], P = [[4.6, 8.8], [3.4, 6.3], [2.5, 4.3], [1.15, 2.55]], b = t => { const u = 1 - t; return [0, 1].map(i => u * u * u * P[0][i] + 3 * u * u * t * P[1][i] + 3 * u * t * t * P[2][i] + t * t * t * P[3][i]); };
    let acc = .3, last = b(0), side = 1; const r = makeRng(5);
    for (let i = 1; i <= 600; i++) { const p = b(i / 600), d = Math.hypot(p[0] - last[0], p[1] - last[1]); acc += d; if (acc > .60 + r() * .06) { acc = 0; side = -side; const a = Math.atan2(p[1] - last[1], p[0] - last[0]); out.push([p[0] - Math.sin(a) * .115 * side, p[1] + Math.cos(a) * .115 * side, a + side * .13 + (r() - .5) * .16, .085 + r() * .035]); } last = p; }
    return out;
  })();
  function build(crownR) {
    const N = 1152, h = new Float32Array(N * N), cav = new Float32Array(N * N).fill(1), px = 2 * EXT / N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + .5) * px - EXT, z = (j + .5) * px - EXT, r = Math.hypot(x, z);
      let y = macro(x, z) + (Noise.fbm2(x * .75 + 3, z * .75, 3) - .5) * .14 * smooth(.3, 2.5, r) + (Noise.n2(x * 4.1, z * 4.1) - .5) * .020;
      y += .13 * smooth(crownR * 1.5, crownR * .95, r) * smooth(.15, crownR * .9, r) - .07 * smooth(crownR * .8, 0, r); // вал под кроной и приствольная воронка
      // комья, упавшие с веток
      const c = Noise.n2(x * 9 + 50, z * 9 + 20); y += Math.max(0, c - .72) * .07 * smooth(crownR * 1.9, crownR * .8, r) * smooth(.2, .8, r);
      h[i + N * j] = y;
    }
    for (const [cx, cz, a, dep] of prints) {
      const ca = Math.cos(a), sa = Math.sin(a), R = Math.ceil(.42 / px), ci = Math.round((cx + EXT) / px), cj = Math.round((cz + EXT) / px);
      for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
        if (i < 0 || j < 0 || i >= N || j >= N) continue; const x = (i + .5) * px - EXT - cx, z = (j + .5) * px - EXT - cz, u = x * ca + z * sa, v = -x * sa + z * ca;
        const w = .056 + .012 * smooth(-.02, .1, u) - .010 * Math.exp(-Math.pow((u + .03) / .04, 2)), d = Math.hypot(Math.max(0, Math.abs(u) - .10) / 1, v) - w + (Noise.n2(x * 30 + cx * 9, z * 30) - .5) * .016;
        const pit = smooth(.016, -.022, d), rim = Math.exp(-Math.pow((d - .035) / .024, 2));
        h[i + N * j] += -dep * pit + .016 * rim * (.6 + .8 * Noise.n2(x * 40, z * 40 + cz)); cav[i + N * j] = Math.min(cav[i + N * j], 1 - .55 * pit);
      }
    }
    const tex = new Float32Array(N * N * 4);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const g = (a, b) => h[clamp(a, 0, N - 1) + N * clamp(b, 0, N - 1)], q = i + N * j, dx = (g(i + 1, j) - g(i - 1, j)) / (2 * px), dz = (g(i, j + 1) - g(i, j - 1)) / (2 * px), l = Math.hypot(dx, 1, dz);
      tex[q * 4] = h[q]; tex[q * 4 + 1] = -dx / l; tex[q * 4 + 2] = -dz / l; tex[q * 4 + 3] = cav[q];
    }
    const near = (x, z) => { const u = clamp((x + EXT) / px - .5, 0, N - 1.01), v = clamp((z + EXT) / px - .5, 0, N - 1.01), i = u | 0, j = v | 0, a = u - i, b = v - j, q = i + N * j; return lerp(lerp(h[q], h[q + 1], a), lerp(h[q + N], h[q + N + 1], a), b); };
    const height = (x, z) => { const e = Math.max(Math.abs(x), Math.abs(z)), k = smooth(EXT * .98, EXT * .84, e); return k <= 0 ? macro(x, z) : k >= 1 ? near(x, z) : lerp(macro(x, z), near(x, z), k); };
    // полярная сетка: густо у ёлки, редко у горизонта
    const S = 512, rs = [0.02]; while (rs[rs.length - 1] < 900) { const r = rs[rs.length - 1]; rs.push(r + Math.max(.03, r * .0125)); }
    const v = new Float32Array(rs.length * S * 6), ix = new Uint32Array((rs.length - 1) * S * 6); let q = 0, w = 0;
    rs.forEach((r, i) => { for (let s = 0; s < S; s++) { const a = s / S * 2 * Math.PI, x = Math.cos(a) * r, z = Math.sin(a) * r, y = height(x, z), e = Math.max(.02, r * .01), dx = (height(x + e, z) - height(x - e, z)) / (2 * e), dz = (height(x, z + e) - height(x, z - e)) / (2 * e), l = Math.hypot(dx, 1, dz); v.set([x, y, z, -dx / l, 1 / l, -dz / l], q); q += 6;
      if (i) { const t = (s + 1) % S, A = (i - 1) * S, B = i * S; ix.set([A + s, A + t, B + s, A + t, B + t, B + s], w); w += 6; } } });
    return { tex, N, height, v, ix };
  }
  function forest(height, variants) {
    const r = makeRng(99), list = [];
    const add = (rad, a, h) => { const x = Math.sin(a) * rad, z = Math.cos(a) * rad; list.push([x, height(x, z), z, h, (r() * variants) | 0, r(), r() < .5 ? 0 : 1, r()]); };
    const far = (x, z, gap) => { for (const t of list) if (Math.abs(t[0] - x) < gap && Math.abs(t[2] - z) < gap) return false; return true; };
    const edgeAt = a => 19 + 13 * Noise.n2(Math.sin(a) * 2.2 + 9, Math.cos(a) * 2.2 + 4) + 7 * Noise.n2(Math.sin(a) * 7 + 9, Math.cos(a) * 7 + 4);
    let tries = 0;
    while (list.length < 4300 && tries++ < 60000) {
      const u = r(), rad = 17 + 430 * Math.pow(u, 1.75), a = r() * 6.28319, x = Math.sin(a) * rad, z = Math.cos(a) * rad, edge = edgeAt(a);
      if (rad < edge) continue; if (rad > edge + 6 && Noise.fbm2(x * .018 + 7, z * .018, 2) < .34) continue;
      if (rad < 90 && !far(x, z, 1.5 + rad * .012)) continue;
      add(rad, a, lerp(4.5, 13.5, Math.pow(r(), .75)) * (rad < edge + 5 ? .72 : 1));
    }
    // подрост: молодые ёлочки на опушке
    for (let i = 0; i < 900; i++) { const a = r() * 6.28319, e = edgeAt(a), rad = e + lerp(-3.5, 26, r() * r()), x = Math.sin(a) * rad, z = Math.cos(a) * rad; if (rad < 15.5 || Noise.n2(x * .22 + 3, z * .22) < .52 || !far(x, z, 1.1)) continue; add(rad, a, lerp(.8, 3.4, r() * r())); }
    const o = new Float32Array(list.length * 8); list.forEach((t, i) => o.set(t, i * 8)); return o;
  }
  /* сухая трава, торчащая из-под снега: изогнутые ленты [позиция, нормаль] */
  function grass(height) {
    const r = makeRng(41), v = [], ix = [], R = (a, b) => a + (b - a) * r();
    for (let t = 0, n = 0; t < 4000 && n < 130; t++) {
      const x = R(-15, 15), z = R(-15, 15), d = Math.hypot(x, z); if (d < 2.7 || d > 15 || Noise.n2(x * .45 + 20, z * .45 + 3) < .60 || prints.some(p => Math.hypot(p[0] - x, p[1] - z) < .35)) continue; n++;
      const y = height(x, z), blades = 5 + r() * 13 | 0, H = R(.10, .34);
      for (let b = 0; b < blades; b++) {
        const a = R(0, 6.283), lean = R(.12, .75), h = H * R(.5, 1.15), px = x + R(-.05, .05), pz = z + R(-.05, .05), w = R(.0009, .0019), sx = -Math.sin(a), sz = Math.cos(a), kink = r() < .3 ? R(.5, .85) : 9, s0 = v.length / 6;
        let X = px, Y = y - .03, Z = pz, an = lean * .3; const N = 6;
        for (let i = 0; i <= N; i++) { const k = i / N, ww = w * (1 - k * .8); for (const g of [-1, 1]) v.push(X + sx * ww * g, Y, Z + sz * ww * g, Math.cos(a) * .6, .5, Math.sin(a) * .6); if (i) { const q = s0 + i * 2; ix.push(q - 2, q - 1, q, q - 1, q + 1, q); } an += lean * .28 + (k > kink ? .9 : 0); X += Math.cos(a) * Math.sin(an) * h / N; Z += Math.sin(a) * Math.sin(an) * h / N; Y += Math.cos(an) * h / N; }
        if (r() < .35) { const s1 = v.length / 6; for (const [q, g] of [[-1, 0], [0, 1], [1, 0], [0, -1]]) v.push(X + sx * g * .0035, Y + q * .016, Z + sz * g * .0035, Math.cos(a) * .6, .5, Math.sin(a) * .6); ix.push(s1, s1 + 1, s1 + 2, s1, s1 + 2, s1 + 3); } // колосок
      }
    }
    return { v: new Float32Array(v), ix: new Uint32Array(ix) };
  }
  /* RG — нормаль, B — высота, A — белый шум; тайлится */
  function detail() {
    const N = 512, h = new Float32Array(N * N), o = new Uint8Array(N * N * 4), r = makeRng(11);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0, a = .5, f = 8, t = 0; for (let k = 0; k < 6; k++) { s += a * Noise.n2(i / N * f + k * 0, j / N * f, f); t += a; a *= .56; f *= 2; if (f > 256) break; } h[i + N * j] = s / t; }
    const g = (i, j) => h[(i & N - 1) + N * (j & N - 1)];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (i + N * j) * 4, dx = (g(i - 1, j) - g(i + 1, j)) * 4.5, dz = (g(i, j - 1) - g(i, j + 1)) * 4.5, l = Math.hypot(dx, dz, 1); o[q] = (dx / l * .5 + .5) * 255; o[q + 1] = (dz / l * .5 + .5) * 255; o[q + 2] = h[i + N * j] * 255; o[q + 3] = r() * 255; }
    return { N, data: o };
  }
  return { EXT, build, forest, grass, detail };
})();
