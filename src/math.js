/* Векторы, матрицы, ГПСЧ и шум. Матрицы — column-major, как в GLSL. */
'use strict';
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

const M4 = {
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  /* jx, jy — субпиксельный сдвиг в NDC для сглаживания */
  persp(fovy, asp, n, f, jx = 0, jy = 0) {
    const t = 1 / Math.tan(fovy / 2);
    return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, -jx, -jy, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
  },
  ortho(l, r, b, t, n, f) {
    return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0,
      -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
  },
  basis(x, y, z, e) {
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]);
  },
  look(e, c, up = [0, 1, 0]) {
    const z = V.norm(V.sub(e, c)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return M4.basis(x, y, z, e);
  },
  inv(m) {
    const a = Array.from(m), o = new Float32Array(16), n = 4;
    const w = [];
    for (let r = 0; r < n; r++) { w.push([a[r], a[4 + r], a[8 + r], a[12 + r], +(r === 0), +(r === 1), +(r === 2), +(r === 3)]); }
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(w[r][i]) > Math.abs(w[p][i])) p = r;
      [w[i], w[p]] = [w[p], w[i]];
      const d = w[i][i]; for (let c = 0; c < 8; c++) w[i][c] /= d;
      for (let r = 0; r < n; r++) if (r !== i) { const k = w[r][i]; if (k) for (let c = 0; c < 8; c++) w[r][c] -= k * w[i][c]; }
    }
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = w[r][4 + c];
    return o;
  },
};

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const Noise = (() => {
  const P = new Uint8Array(512), r = makeRng(1337), G = new Float32Array(256);
  const base = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [base[i], base[j]] = [base[j], base[i]]; }
  for (let i = 0; i < 512; i++) P[i] = base[i & 255];
  for (let i = 0; i < 256; i++) G[i] = r();
  const f = t => t * t * t * (t * (t * 6 - 15) + 10);
  /* value noise 0..1 */
  function n2(x, y, per = 256) {
    const xi = Math.floor(x), yi = Math.floor(y), u = f(x - xi), v = f(y - yi);
    const m = k => ((k % per) + per) % per & 255;
    const x0 = m(xi), x1 = m(xi + 1), y0 = m(yi), y1 = m(yi + 1);
    const a = G[P[P[x0] + y0]], b = G[P[P[x1] + y0]], c = G[P[P[x0] + y1]], d = G[P[P[x1] + y1]];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function n3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = f(x - xi), v = f(y - yi), w = f(z - zi);
    const X = xi & 255, Y = yi & 255, Z = zi & 255, X1 = (X + 1) & 255, Y1 = (Y + 1) & 255, Z1 = (Z + 1) & 255;
    const h = (i, j, k) => G[P[P[P[i] + j] + k]];
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(h(X, Y, Z), h(X1, Y, Z), u), l(h(X, Y1, Z), h(X1, Y1, Z), u), v),
      l(l(h(X, Y, Z1), h(X1, Y, Z1), u), l(h(X, Y1, Z1), h(X1, Y1, Z1), u), v), w);
  }
  function fbm2(x, y, oct) { let s = 0, a = .5, t = 0; for (let i = 0; i < oct; i++) { s += a * n2(x, y); t += a; a *= .5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; } return s / t; }
  return { n2, n3, fbm2 };
})();

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
