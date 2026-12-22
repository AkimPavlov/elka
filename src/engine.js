/* Движок: сборка сцены, запекание света, тени, кадр, постобработка. */
'use strict';
async function createEngine(canvas, progress, lite) {
  const G = createGL(canvas), { gl } = G, S = GLSL;
  const P = {}, prog = (n, v, f) => P[n] = G.program(n, v, f);
  prog('needle', S.needleVS, S.needleFS(0)); prog('needleZ', S.needlePlainVS, S.depthFS); prog('needleP', S.needleVS, S.depthFS); prog('needleG', S.needlePlainVS, S.needleGFS);
  prog('snow', S.meshVS, S.snowFS(0)); prog('meshZ', S.meshVS, S.depthFS); prog('instZ', S.instVS, S.depthFS); prog('snowG', S.meshVS, S.snowGFS); prog('woodG', S.meshVS, S.woodGFS);
  prog('ground', S.groundVS, S.groundFS(0)); prog('wood', S.meshVS, S.woodFS); prog('bulb', S.bulbVS, S.bulbFS); prog('star', S.starVS, S.starFS); prog('ball', S.instVS, S.ballFS(0));
  prog('forest', S.forestVS, S.forestFS); prog('fshadow', S.fshadowVS, S.fshadowFS); prog('atmo', S.fsVS, S.atmoFS); prog('sky', S.fsVS, S.skyFS);
  prog('bake', S.fsVS, S.bakeFS); prog('bounce', S.fsVS, S.bounceFS); prog('vis', S.fsVS, S.visFS); prog('combine', S.fsVS, S.combineFS); prog('gbake', S.fsVS, S.gbakeFS); prog('gvis', S.fsVS, S.gvisFS);
  prog('flake', S.flakeVS, S.flakeFS); prog('air', S.fsVS, S.airFS); prog('taa', S.fsVS, S.taaFS); prog('acc', S.fsVS, S.accFS); prog('seed', S.fsVS, S.seedFS); prog('dof', S.fsVS, S.dofFS); prog('dof2', S.fsVS, S.dof2FS); prog('down', S.fsVS, S.downFS); prog('up', S.fsVS, S.upFS); prog('final', S.fsVS, S.finalFS);
  // трассирующие варианты компилируются в фоне, пока видна обычная картинка
  const RT = ['needleRT', 'snowRT', 'groundRT', 'ballRT'];
  prog('needleRT', S.needleVS, S.needleFS(1)); prog('snowRT', S.meshVS, S.snowFS(1)); prog('groundRT', S.groundVS, S.groundFS(1)); prog('ballRT', S.instVS, S.ballFS(1));
  gl.enable(gl.CULL_FACE); gl.disable(gl.CULL_FACE);
  const tick = () => new Promise(r => setTimeout(r, 0));

  /* ---------- Геометрия ---------- */
  await progress(.04, 'Выращиваю ель');
  let tree = Tree.grow({ H: 4.3, R: 1.62, seed: 7, shape: 1.0, wild: 1.25 });
  Tree.settle(tree, .44);
  const deco = Tree.decorate(tree, 3), nL = deco.lights.length;
  const starPos = [tree.trunk(tree.H)[0], tree.H + .10, tree.trunk(tree.H)[2]];
  const land = Terrain.build(tree.R);
  await progress(.12, 'Насыпаю снег');
  const dim = lite ? [96, 112, 96] : [128, 150, 128], vsize = [4.8, 4.8 * dim[1] / dim[0], 4.8], vmin = [-2.4, -.35, -2.4], cell = lite ? [.013, .010] : [.0105, .008];
  let dens = Tree.densityGrid(tree, dim, vmin, vsize, land.height);
  let snow = Tree.snowMesh(tree, ...cell, .030, [...deco.balls.map(b => [...b.p, b.r * 1.22]), ...deco.lights.map(l => [...l.p, .026])], dens.snow(cell[0] * cell[0] * cell[1]));
  await progress(.2, 'Строю воксели');
  const densTex = G.tex3D(...dim, 'rg8', dens.finish()); dens = null;
  const NG = [24, 28, 24], ng = Tree.lightGrid(deco.lights, NG, vmin, vsize), ngTex = G.tex2D(ng.W, ng.H, 'rgba16f', { data: ng.data, linear: false });

  const NEEDLES = 110, protoM = Tree.twigProto(NEEDLES, false, 21), protoT = Tree.twigProto(NEEDLES, true, 22);
  const twigMeshes = t => [[protoM, false], [protoT, true]].map(([p, tip]) => { const inst = Tree.twigInstances(t, tip); const m = G.mesh([{ data: p.v, layout: [[0, 3], [1, 3], [2, 3]] }, { data: inst, layout: [[3, 4], [4, 4], [5, 4]], inst: true }], p.ix); m.n = inst.length / 12; return m; });
  const mTwigs = twigMeshes(tree);
  const simple = (v, ix) => G.mesh([{ data: v, layout: [[0, 3], [1, 3]] }], ix);
  const mSnow = simple(snow.verts, snow.index);
  const tb = Tree.tubeMesh(tree.tubes), mWood = simple(tb.v, tb.ix), wr = Tree.tubeMesh(deco.wire), mWire = simple(wr.v, wr.ix), mGround = simple(land.v, land.ix);
  const gr = Terrain.grass(land.height), mGrass = simple(gr.v, gr.ix), statTwigs = tree.tw.length, statSnow = snow.index.length / 3; land.v = land.ix = null;

  tree = snow = null; // геометрия уже на видеокарте

  // тела вращения: профиль [радиус, y]
  const lathe = (prof, seg) => { const v = [], ix = []; prof.forEach(([r, y], i) => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; for (let s = 0; s <= seg; s++) { const t = s / seg * 2 * Math.PI, c = Math.cos(t), n = Math.sin(t); v.push(r * c, y, r * n, dy / l * c, -dr / l, dy / l * n); if (i && s < seg) { const q = i * (seg + 1) + s, w = q - seg - 1; ix.push(w, q, w + 1, w + 1, q, q + 1); } } }); return [new Float32Array(v), new Uint32Array(ix)]; };
  const ballProf = []; for (let i = 0; i <= 40; i++) { const a = -Math.PI / 2 + i / 40 * Math.PI; ballProf.push([Math.cos(a), Math.sin(a) * .995]); }
  const [bv, bi] = lathe(ballProf, 56), [cv, ci] = lathe([[.24, 1.001], [.25, 1.02], [.25, 1.14], [.21, 1.18], [.05, 1.19], [.05, 1.27], [.012, 1.3], [.012, 1.75]], 18);
  const bvAll = new Float32Array(bv.length + cv.length); bvAll.set(bv); bvAll.set(cv, bv.length); const biAll = new Uint32Array(bi.length + ci.length); biAll.set(bi); ci.forEach((k, i) => biAll[bi.length + i] = k + bv.length / 6);
  const ballInst = new Float32Array(deco.balls.flatMap((b, i) => [...b.p, b.r, b.mat, b.seed, 0, i]));
  const mBalls = G.mesh([{ data: bvAll, layout: [[0, 3], [1, 3]] }, { data: ballInst, layout: [[3, 4], [4, 4]], inst: true }], biAll);
  const BULB_R = .0085, bulbProf = [[.62, -1.9], [.66, -.8], [.72, -.78]]; for (let i = 0; i <= 12; i++) { const a = -.75 + i / 12 * (Math.PI / 2 + .75); bulbProf.push([Math.cos(a), Math.sin(a) * 1.35]); }
  const [lv, li] = lathe(bulbProf, 14), rb = makeRng(4);
  const mBulbs = G.mesh([{ data: lv, layout: [[0, 3], [1, 3]] }, { data: new Float32Array(deco.lights.flatMap(l => [...l.p, BULB_R, ...l.d, l.g + rb() * .98])), layout: [[3, 4], [4, 4]], inst: true }], li);
  // гранёная звезда
  const sv = []; { const O = .175, I = .072, Z = .075, pt = k => { const a = Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? I : O; return [Math.cos(a) * r, Math.sin(a) * r, 0]; };
    for (const z of [Z, -Z]) for (let k = 0; k < 10; k++) { const a = [0, 0, z], b = pt(k), c = pt(k + 1); let n = V.norm(V.cross(V.sub(b, a), V.sub(c, a))); if (n[2] * z < 0) n = V.mul(n, -1); sv.push(...a, ...n, O * .5, ...b, ...n, 0, ...c, ...n, 0); } }
  const mStar = G.mesh([{ data: new Float32Array(sv), layout: [[0, 3], [1, 3], [2, 1]] }], null, sv.length / 7);

  /* ---------- Текстуры данных ---------- */
  const STAR_I = 9, L = new Float32Array((nL + 1) * 2 * 4);
  deco.lights.forEach((l, i) => { L.set([...l.p, l.g], i * 4); L.set([1, 0, 0, 0], (nL + 1 + i) * 4); }); L.set([starPos[0], starPos[1], starPos[2], 0], nL * 4); L.set([STAR_I, 0, 0, 0], (nL + 1 + nL) * 4);
  const lightTex = G.tex2D(nL + 1, 2, 'rgba32f', { data: L, linear: false });
  const NB = 28, nb = new Float32Array(NB * deco.balls.length * 4).fill(-1);
  deco.balls.forEach((b, j) => deco.lights.map((l, i) => [V.len(V.sub(l.p, b.p)), i]).sort((a, c) => a[0] - c[0]).slice(0, NB).forEach(([, i], k) => nb[(j * NB + k) * 4] = i));
  const nearTex = G.tex2D(NB, deco.balls.length, 'rgba32f', { data: nb, linear: false });
  const det = Terrain.detail(), detailTex = G.tex2D(det.N, det.N, 'rgba8', { data: det.data, mips: true, repeat: true, aniso: true });
  const ghTex = G.tex2D(land.N, land.N, 'rgba16f', { data: land.tex, mips: true, aniso: true });

  /* ---------- Лес: рендер деревьев в атлас импосторов ---------- */
  const VIEWS = 3, VAR = 4, CW = lite ? 384 : 640, CH = CW * 2, HW = 1.62, TH = 4.3;
  const at0 = G.tex2D(CW * VIEWS, CH * VAR, 'rgba8', { mips: true, aniso: true }), at1 = G.tex2D(CW * VIEWS, CH * VAR, 'rgba8', { mips: true, aniso: true });
  { const ms = G.msaa(CW, CH, ['rgba8', 'rgba8'], 4), dst = [G.fbo([at0]), G.fbo([at1])], tmp = [0, 1].map(() => { const t = G.tex2D(CW, CH, 'rgba8'); return Object.assign(G.fbo([t]), { tex: t }); });
    const cfg = [{ R: 1.18, seed: 31, pitch0: -.42, gap: .056, whorl: .235, fill: .9, shape: .98, wild: 2.0, lift: 2.4 }, { R: 1.42, seed: 57, pitch0: -.30, gap: .060, whorl: .25, fill: .8, shape: 1.05, wild: 2.3, lift: 2 },
      { R: .92, seed: 83, pitch0: -.55, gap: .053, whorl: .22, fill: 1, shape: .88, wild: 1.8, lift: 2.8 }, { R: 1.25, seed: 119, pitch0: -.36, gap: .062, whorl: .27, fill: .6, shape: 1.15, wild: 2.8, lift: 2.2 }], amt = [.50, .42, .56, .34];
    for (let k = 0; k < VAR; k++) {
      await progress(.26 + k * .07, 'Сажаю лес вдали');
      const t = Tree.grow({ H: TH, y0: .12, ...cfg[k] }); Tree.settle(t, amt[k]); const sn = Tree.snowMesh(t, .019, .014, .040), tm = twigMeshes(t), sm = simple(sn.verts, sn.index), w = Tree.tubeMesh(t.tubes), wm = simple(w.v, w.ix);
      for (let v = 0; v < VIEWS; v++) {
        const a = v / VIEWS * 2 * Math.PI, dir = [Math.sin(a), 0, Math.cos(a)], view = M4.look(V.mul(dir, 5), [0, 0, 0]), vp = M4.mul(M4.ortho(-HW, HW, -.12, TH + .13, 1, 9), view);
        // нормали нужны в системе импостора — поворачиваем мир, а не камеру
        ms.bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
        const u = { uVP: vp, uEye: dir, uEyeDir: [...dir, 1], uWidth: .0016, uCrown: [TH, cfg[k].R], uYaw: a };
        P.needleG.use(u); tm.forEach(m => m.draw(m.n)); P.snowG.use(u); sm.draw(); P.woodG.use(u); wm.draw(); gl.disable(gl.DEPTH_TEST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f);
        for (let c = 0; c < 2; c++) { gl.readBuffer(gl.COLOR_ATTACHMENT0 + c); // сначала resolve MSAA, потом копия в ячейку атласа
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, tmp[c].f); gl.blitFramebuffer(0, 0, CW, CH, 0, 0, CW, CH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, tmp[c].f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst[c].f); gl.blitFramebuffer(0, 0, CW, CH, v * CW, k * CH, (v + 1) * CW, (k + 1) * CH, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f); }
      }
      await G.wait(); [...tm, sm, wm].forEach(m => m.free());
    }
    at0.mip(); at1.mip(); ms.free(); dst.forEach(d => d.free()); tmp.forEach(f => { f.free(); gl.deleteTexture(f.tex.t); }); }
  const fi = Terrain.forest(land.height, VAR), mForest = G.mesh([{ data: new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]), layout: [[0, 2]] }, { data: fi, layout: [[3, 4], [4, 4]], inst: true }], null, 6); mForest.n = fi.length / 8;

  /* ---------- Запекание света ---------- */
  const LD = [96, 112, 96]; // свет меняется плавнее, чем плотность: ему хватает крупной сетки, это втрое меньше памяти
  const vol4 = () => [0, 1, 2, 3].map(() => G.tex3D(...LD, 'rgba16f'));
  const V0 = vol4(), V1 = vol4(), visTex = G.tex3D(...LD, 'rgba16f'), volA = G.tex3D(...LD, 'rgba16f'), volB = G.tex3D(...LD, 'rgba16f');
  const bk = { uDens: densTex, uLights: lightTex, uVolMin: vmin, uVolSize: vsize, uDim: LD, uN: nL + 1 };
  async function layers(name, targets, u, from, to, label) {
    P[name].use(u); let z = 0, step = 1;
    while (z < LD[2]) { const t = performance.now(), e = Math.min(LD[2], z + step); P[name].use(u);
      for (; z < e; z++) { const f = G.fbo(targets, null, z); f.bind(); P[name].set({ uZ: z }); G.tri(); f.free(); }
      await G.wait(); const dt = performance.now() - t; step = clamp(Math.round(step * clamp(28 / dt, .5, 2)), 1, 16); await progress(lerp(from, to, z / LD[2]), label); }
  }
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); const t0 = performance.now();
  await layers('bake', V0, bk, .55, .72, 'Трассирую свет гирлянды');
  const bakeMs = performance.now() - t0;
  await layers('bounce', V1, { ...bk, uG0: V0[0], uG1: V0[1], uG2: V0[2], uG3: V0[3] }, .72, .82, 'Считаю отражённый свет');
  await layers('vis', [visTex], bk, .82, .9, 'Считаю видимость неба');
  V0.forEach(t => gl.deleteTexture(t.t));
  const GL = 640, glTex = G.tex2D(GL, GL, 'rgba16f'), gvTex = G.tex2D(GL / 2, GL / 2, 'rgba16f');
  for (const [n, t, r] of [['gbake', glTex, 20], ['gvis', gvTex, 6]]) { const f = G.fbo([t]); gl.enable(gl.SCISSOR_TEST); for (let i = 0; i < r; i++) { f.bind(); P[n].use({ ...bk, uGH: ghTex, uGExt: Terrain.EXT }); gl.scissor(0, Math.floor(t.h * i / r), t.w, Math.ceil(t.h / r) + 1); G.tri(); await G.wait(); } gl.disable(gl.SCISSOR_TEST); f.free(); await progress(n === 'gbake' ? .95 : .97, 'Освещаю снег'); }
  const combF = Array.from({ length: LD[2] }, (_, z) => G.fbo([volA, volB], null, z));
  function combine(col, from = 0, to = LD[2]) { P.combine.use({ uG0: V1[0], uG1: V1[1], uG2: V1[2], uG3: V1[3], uGCol: col }); for (let z = from; z < to; z++) { combF[z].bind(); P.combine.set({ uLayer: z }); G.tri(); } }

  /* ---------- Панорама для трассировщика и тени леса ---------- */
  const PF = 384, panoTex = G.tex2D(PF * 4, PF, 'rgba16f'), panoF = G.fbo([panoTex], G.tex2D(PF * 4, PF, 'depth')), fsTex = G.tex2D(lite ? 1024 : 2048, lite ? 1024 : 2048, 'rgba8', { mips: true, aniso: true }), fsF = G.fbo([fsTex]);
  const forestU = { uAt: [VIEWS, VAR, HW, TH], uA0: at0, uA1: at1 };
  function forestShadow(dir, on) {
    fsF.bind(); gl.disable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    P.fshadow.use({ ...forestU, uL: dir, uAO: 1 }); mForest.draw(mForest.n); if (on) { P.fshadow.set({ uAO: 0 }); mForest.draw(mForest.n); }
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND); fsTex.mip();
  }
  function panorama(colors) {
    const eye = [0, 1.7, 0]; panoF.bind(); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, VP = M4.mul(M4.persp(Math.PI / 2, 1, 1, FAR), M4.look(eye, [Math.sin(a), 1.7, Math.cos(a)])), U = common(VP, eye, colors, 0); gl.viewport(i * PF, 0, PF, PF);
      P.ground.use(U); mGround.draw(); P.forest.use({ ...U, ...forestU }); mForest.draw(mForest.n); gl.depthMask(false); P.sky.use({ ...U, uStars: 0, uMoon: 0, uSunDisk: [0, 0, 0], uPix: .003 }); G.tri(); gl.depthMask(true); }
    gl.disable(gl.DEPTH_TEST);
  }

  /* ---------- Небо и солнце ---------- */
  const skyTex = G.tex2D(1024, 512, 'rgba16f', { mips: true, repeatS: true }), skyF = G.fbo([skyTex]), shTex = G.tex2D(96, 48, 'rgba32f', { linear: false }), shF = G.fbo([shTex]);
  const SM = lite ? 2048 : 4096, shadowTex = G.tex2D(SM, SM, 'depth', { linear: false }), shadowF = G.fbo([], shadowTex);
  const env = { sh: new Float32Array(27), sunDir: [0, 1, 0], sunCol: [0, 0, 0], shadowM: new Float32Array(16), shadowP: [0, 0, 0, 0], sky: null };
  function skyDirJS(u, v) { const s = v * 2 - 1, e = Math.sign(s) * s * s * Math.PI / 2, a = (u - .5) * 2 * Math.PI; return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)]; }
  function setSky(p) {
    env.sky = p; const el = p.elev * Math.PI / 180, az = p.az * Math.PI / 180, dir = [Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)]; env.sunDir = dir;
    gl.disable(gl.DEPTH_TEST); shF.bind(); P.atmo.use({ uL: dir, uK: 1e3, uCloud: p.cloud, uMie: p.mie, uLim: 1e9, uMS: [0, 0, 0] }); G.tri();
    const W = 96, H = 48, px = new Float32Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, px);
    // нормировка яркости + SH-проекция; нижняя полусфера — снег, отражающий небо и солнце
    let E = [0, 0, 0]; const cells = [];
    for (let j = H / 2; j < H; j++) for (let i = 0; i < W; i++) { const d = skyDirJS((i + .5) / W, (j + .5) / H), s0 = (j / H * 2 - 1), s1 = ((j + 1) / H * 2 - 1), dw = (Math.sin(s1 * s1 * Math.PI / 2) - Math.sin(s0 * s0 * Math.PI / 2)) * 2 * Math.PI / W, q = (i + W * j) * 4, c = [px[q], px[q + 1], px[q + 2]]; cells.push([d, dw, c]); for (let k = 0; k < 3; k++) E[k] += c[k] * d[1] * dw; }
    const lum = (E[0] * .2126 + E[1] * .7152 + E[2] * .0722) / Math.PI, K = p.ambient / lum; E = [0, 0, 0]; for (const c of cells) { const l = (c[2][0] * .2126 + c[2][1] * .7152 + c[2][2] * .0722) * K, k = 1 / (1 + l / (p.lim * p.ambient)); for (let m = 0; m < 3; m++) { c[2][m] = c[2][m] * k + p.ms[m] / K; E[m] += c[2][m] * K * c[0][1] * c[1]; } }
    env.sunCol = p.sun.map(c => c); const g = [0, 1, 2].map(k => .82 / Math.PI * (E[k] + p.sun[k] * Math.max(dir[1], 0) * .8));
    const sh = Array.from({ length: 9 }, () => [0, 0, 0]), poly = d => [1, d[1], d[2], d[0], d[0] * d[1], d[1] * d[2], 3 * d[2] * d[2] - 1, d[0] * d[2], d[0] * d[0] - d[1] * d[1]];
    for (const [d, dw, c] of cells) { const a = poly(d), b = poly([d[0], -d[1], d[2]]); for (let m = 0; m < 9; m++) for (let k = 0; k < 3; k++) sh[m][k] += (a[m] * c[k] * K + b[m] * g[k]) * dw; }
    const KK = [.282095, .488603, .488603, .488603, 1.092548, 1.092548, .315392, 1.092548, .546274], A = [Math.PI, 2.0944, 2.0944, 2.0944, .7854, .7854, .7854, .7854, .7854];
    sh.forEach((c, m) => c.forEach((x, k) => env.sh[m * 3 + k] = x * KK[m] * KK[m] * A[m]));
    skyF.bind(); P.atmo.use({ uL: dir, uK: 1e3 * K, uCloud: p.cloud, uMie: p.mie, uLim: p.lim * p.ambient, uMS: p.ms }); G.tri(); skyTex.mip();
    renderShadow(dir, p); forestShadow(dir, p.sun[0] > 0); env.pano = false;
  }
  function renderShadow(dir, p) {
    const on = p.sun[0] > 0, c = [0, 2.2, 0], z = dir, x = V.norm(V.cross([0, 1, 0], z)), y = V.cross(z, x), R = 2.75;
    const view = M4.basis(x, y, z, V.mad(c, z, 8)), vp = M4.mul(M4.ortho(-R, R, -R, R, 1, 41), view); env.shadowM = vp;
    env.shadowP = [p.soft * 40 / (2 * R), .006, 1 / SM, on ? 1 : 0]; if (!on) return;
    shadowF.bind(); gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
    P.needleZ.use({ uVP: vp, uEye: dir, uEyeDir: [...dir, 1], uWidth: .0011 }); mTwigs.forEach(m => m.draw(m.n));
    P.meshZ.use({ uVP: vp }); mSnow.draw(); mWood.draw(); P.instZ.use({ uVP: vp }); mBalls.draw(deco.balls.length);
  }

  /* ---------- Буферы кадра ---------- */
  let R = null; const maxS = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] || 4;
  function resize(w, h) {
    if (R && R.w === w && R.h === h) return; if (R) R.all.forEach(o => o.free());
    const all = [], T = (w, h, f, o) => { const t = G.tex2D(w, h, f, o); all.push(t); return t; }, F = (c, d) => { const f = G.fbo(c, d); all.push(f); return f; };
    const ms = G.msaa(w, h, ['rgba16f'], Math.min(lite ? 2 : 4, maxS)); all.push(ms);
    const H = () => T(w, h, 'rgba16f'), color = H(), depth = T(w, h, 'depth'), air = T(w >> 1, h >> 1, 'rgba16f'), hist = [H(), H()], post = H(), post2 = T(w, h, 'r11'), acc = [H(), H()], glow = [0, 1].map(() => T(w >> 1, h >> 1, 'rgba16f'));
    const bl = []; let bw = w >> 1, bh = h >> 1; for (let i = 0; i < 7 && bh > 6; i++) { const d = T(bw, bh, 'rgba16f'), u = T(bw, bh, 'rgba16f'); bl.push({ d, u, fd: F([d]), fu: F([u]) }); bw >>= 1; bh >>= 1; }
    R = { w, h, all, ms, color, depth, air, res: F([color], depth), airF: F([air]), hist, histF: hist.map(t => F([t])), post, postF: F([post]), post2, post2F: F([post2]), acc, accF: acc.map(t => F([t])), glow, glowF: glow.map(t => F([t])), bl, cur: 0, fresh: true };
  }
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const NEAR = .12, FAR = 1400; let frame = 0, prevVP = null;
  function common(VP, eye, colors, time) {
    return { uVP: VP, uIVP: M4.inv(VP), uCam: eye, uFrame: frame, uTime: time, uSunDir: env.sunDir, uSunCol: env.sunCol, uSH: env.sh, uSky: skyTex, uShadow: shadowTex, uShadowM: env.shadowM, uShadowP: env.shadowP,
      uVolA: volA, uVolB: volB, uVis: visTex, uDens: densTex, uVolMin: vmin, uVolSize: vsize, uLights: lightTex, uGCol: colors, uFog: env.sky.fog, uDetail: detailTex, uGH: ghTex, uGL: glTex, uGV: gvTex, uGExt: Terrain.EXT, uFS: fsTex,
      uPano: panoTex, uNG: ngTex, uNGd: NG, uNL: nL + 1 };
  }

  /* Геометрия в HDR-буфер. rt — трассирующие материалы с предварительным проходом глубины */
  function scene(U, s, rt, eye, pix) {
    const p = env.sky, { w, h } = R; U.uSample = s.sample || 0;
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); R.ms.bind(); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    const nd = clamp(s.needles, .15, 1), cnt = 6 * (1 + Math.round(NEEDLES * nd)), NU = { ...U, uEye: eye, uEyeDir: [0, 0, 0, 0], uWidth: .00072 / Math.pow(nd, .8) };
    if (rt) { gl.colorMask(false, false, false, false); P.needleP.use(NU); mTwigs.forEach(m => m.draw(m.n, cnt)); gl.colorMask(true, true, true, true); }
    gl.enable(gl.CULL_FACE); (rt ? P.snowRT : P.snow).use(U); mSnow.draw(); gl.disable(gl.CULL_FACE);
    P.wood.use({ ...U, uMat: 0 }); mWood.draw(); P.wood.set({ uMat: 1 }); mWire.draw(); P.wood.set({ uMat: 2 }); mGrass.draw();
    (rt ? P.ballRT : P.ball).use({ ...U, uNear: nearTex }); mBalls.draw(deco.balls.length);
    P.bulb.use({ ...U, uRad: BULB_R, uGlass: s.glass }); mBulbs.draw(nL);
    const c = s.colors, sI = (c[0] * .2126 + c[1] * .7152 + c[2] * .0722) * STAR_I; P.star.use({ ...U, uXf: [...starPos, 1], uRot: [Math.cos(-1.78), Math.sin(-1.78)], uStar: sI * 11 }); mStar.draw();
    (rt ? P.needleRT : P.needle).use(NU); mTwigs.forEach(m => m.draw(m.n, cnt));
    (rt ? P.groundRT : P.ground).use(U); mGround.draw();
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); P.forest.use({ ...U, ...forestU }); mForest.draw(mForest.n); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.depthMask(false); P.sky.use({ ...U, uStars: p.stars, uMoonDir: env.sunDir, uMoon: p.moon, uSunDisk: p.disk ? env.sunDir : [0, 0, 0], uPix: pix }); G.tri(); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, R.ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, R.res.f); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    R.airF.bind(); P.air.use({ ...U, uDepth: R.depth, uHaze: p.haze }); G.tri();
  }
  function bloom(src, out) {
    let a = src; R.bl.forEach((b, i) => { b.fd.bind(); P.down.use({ uSrc: a, uTx: [1 / a.w, 1 / a.h], uFirst: i ? 0 : 1 }); G.tri(); a = b.d; });
    for (let i = R.bl.length - 2; i >= 0; i--) { const lo = i === R.bl.length - 2 ? R.bl[i + 1].d : R.bl[i + 1].u; (i || !out ? R.bl[i].fu : out).bind(); P.up.use({ uSrc: lo, uBase: R.bl[i].d, uTx: [1 / lo.w, 1 / lo.h], uMix: .92 }); G.tri(); }
  }

  /* Живой кадр: пока камера движется или меняется свет */
  function live(s) {
    frame++; const { w, h } = R, cam = s.cam, n = frame % 16 + 1, jx = (halton(n, 2) - .5) * 2 / w, jy = (halton(n, 3) - .5) * 2 / h, view = M4.look(cam.eye, cam.at), asp = w / h;
    const VP = M4.mul(M4.persp(cam.fov, asp, NEAR, FAR, jx, jy), view), VP0 = M4.mul(M4.persp(cam.fov, asp, NEAR, FAR), view);
    if (s.relight) combine(s.colors, ...s.relight);
    const U = common(VP, cam.eye, s.colors, s.time); scene(U, s, false, cam.eye, 2 * Math.tan(cam.fov / 2) / h);
    const src = R.cur, dst = R.cur ^= 1; R.histF[dst].bind();
    P.taa.use({ uCur: R.color, uHist: R.hist[src], uDepth: R.depth, uAir: R.air, uIVP: U.uIVP, uPVP: prevVP || VP0, uBlend: R.fresh ? 1 : .085, uGamma: s.still ? 2.2 : 1.15, uRes: [w, h] }); G.tri(); R.fresh = false; prevVP = VP0;
    R.postF.bind(); P.dof.use({ uSrc: R.hist[dst], uDepth: R.depth, uRes: [w, h], uNF: [NEAR, FAR], uFocus: cam.focus, uApt: cam.aperture, uTaps: s.taps }); G.tri();
    R.post2F.bind(); P.dof2.use({ uSrc: R.post }); G.tri(); bloom(R.post2);
  }

  /* Один проход накопления: k — фаза мерцания (0/1), i — номер прохода в ней */
  function accumulate(s, k, i) {
    frame++; const { w, h } = R, cam = s.cam, asp = w / h, n = i * 2 + k + 1;
    if (i === 0) { R.accF[k].bind(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    if (s.relight) combine(s.colors); if (!env.pano) { panorama(s.colors); env.pano = true; }
    const jx = (halton(n, 2) - .5) * 1.8 / w, jy = (halton(n, 3) - .5) * 1.8 / h, f = V.norm(V.sub(cam.at, cam.eye)), rt = V.norm(V.cross(f, [0, 1, 0])), up = V.cross(rt, f);
    // тонкая линза: случайная точка апертуры, общий план фокуса
    const t = Math.tan(cam.fov / 2) * cam.focus, r = Math.sqrt(halton(n, 5)) * cam.aperture * 2 * Math.tan(cam.fov / 2), a = halton(n, 7) * 6.28319, dx = Math.cos(a) * r, dy = Math.sin(a) * r, eye = V.mad(V.mad(cam.eye, rt, dx), up, dy);
    const proj = M4.persp(cam.fov, asp, NEAR, FAR, jx, jy); proj[8] -= dx / (t * asp); proj[9] -= dy / t;
    const VP = M4.mul(proj, M4.basis(rt, up, V.mul(f, -1), eye)); s.sample = n;
    scene(common(VP, eye, s.colors, s.time), s, !s.plain, eye, 2 * Math.tan(cam.fov / 2) / h);
    R.accF[k].bind(); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); P.acc.use({ uCur: R.color, uAir: R.air, uDepth: R.depth, uNF: [NEAR, FAR], uSample: n, uLens: [cam.aperture * h, 1 / cam.focus, 1.5 / Math.sqrt(s.total)] }); G.tri(); gl.disable(gl.BLEND);
  }
  const glow = k => bloom(R.acc[k], R.glowF[k]);
  /* при возобновлении движения история сглаживания стартует с накопленного кадра — без вспышки шума */
  function resume(cam, mix) { R.histF[R.cur].bind(); P.seed.use({ uA: R.acc[0], uB: R.acc[1], uS: mix }); G.tri(); R.fresh = false; prevVP = M4.mul(M4.persp(cam.fov, R.w / R.h, NEAR, FAR), M4.look(cam.eye, cam.at)); }

  /* Вывод: почти бесплатный. В покое рисуются только он и снежинки */
  function present(s) {
    const { w, h } = R, p = env.sky, cam = s.cam, exp = p.exposure; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST);
    P.final.use({ uSrc: R.post2, uBloom: R.bl[0].u, uA: R.acc[0], uB: R.acc[1], uBA: R.glow[0], uBB: R.glow[1], uAcc: s.acc, uS: s.mix, uExp: exp, uBloomK: .020, uFrame: s.photo ? 0 : frame + (s.time * 30 | 0), uGrain: s.photo ? .006 : .011, uFade: s.fade, uRes: [w, h] }); G.tri();
    if (!s.flakes) return; const view = M4.look(cam.eye, cam.at), VP = M4.mul(M4.persp(cam.fov, w / h, NEAR, FAR), view);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); P.flake.use({ ...common(VP, cam.eye, s.colors, s.time), uView: view, uPx: h / 2 / Math.tan(cam.fov / 2), uFocus: cam.focus, uApt: cam.aperture, uRes: [w, h], uDepth: R.depth, uNF: [NEAR, FAR], uExp: exp * s.fade });
    gl.bindVertexArray(G.emptyVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, s.flakes); gl.disable(gl.BLEND);
  }
  await progress(1, 'Зажигаю огни'); await tick();
  return { live, accumulate, glow, resume, present, resize, setSky, reset() { if (R) R.fresh = true; }, dims: LD, get bakeMs() { return bakeMs; }, get tracerReady() { return RT.every(n => P[n].ready); },
    stats: { twigs: statTwigs, needles: statTwigs * NEEDLES, lights: nL, balls: deco.balls.length, snowTris: statSnow, forest: mForest.n }, height: land.height, G };
}
