/* Тонкая обёртка над WebGL2: программы с авто-рефлексией uniform'ов, текстуры, цели рендера, сетки. */
'use strict';
function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('В этом браузере нет WebGL2.');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Видеокарта не поддерживает HDR-буферы (EXT_color_buffer_float).');
  gl.getExtension('OES_texture_float_linear');
  const T = gl, par = gl.getExtension('KHR_parallel_shader_compile');
  const FMT = {
    rgba16f: [T.RGBA16F, T.RGBA, T.HALF_FLOAT], rgba32f: [T.RGBA32F, T.RGBA, T.FLOAT], rgba8: [T.RGBA8, T.RGBA, T.UNSIGNED_BYTE],
    rg8: [T.RG8, T.RG, T.UNSIGNED_BYTE], r11: [T.R11F_G11F_B10F, T.RGB, T.HALF_FLOAT], depth: [T.DEPTH_COMPONENT24, T.DEPTH_COMPONENT, T.UNSIGNED_INT],
    depth32: [T.DEPTH_COMPONENT32F, T.DEPTH_COMPONENT, T.FLOAT],
  };

  function program(name, vs, fs) {
    const p = gl.createProgram(), sh = [];
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); sh.push([s, src]);
    }
    gl.linkProgram(p);
    let ready = null;
    const finish = () => {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        for (const [s, src] of sh) if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          const log = gl.getShaderInfoLog(s) || ''; const m = /ERROR: \d+:(\d+)/.exec(log); const n = m ? +m[1] : 1;
          throw new Error(`Шейдер ${name}: ${log}\n` + src.split('\n').slice(Math.max(0, n - 3), n + 2).join('\n'));
        }
        throw new Error(`Линковка ${name}: ${gl.getProgramInfoLog(p)}`);
      }
      gl.useProgram(p);
      const u = {}; let unit = 0;
      const cnt = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < cnt; i++) {
        const a = gl.getActiveUniform(p, i), l = gl.getUniformLocation(p, a.name), nm = a.name.replace('[0]', '');
        const smp = a.type === gl.SAMPLER_2D || a.type === gl.SAMPLER_3D;
        u[nm] = { l, type: a.type, unit: smp ? unit : -1 };
        if (smp) gl.uniform1i(l, unit++);
      }
      return u;
    };
    return {
      name,
      get ready() { return !!ready || !par || gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR); },
      use(vals) {
        if (!ready) ready = finish();
        gl.useProgram(p); return vals ? this.set(vals) : this;
      },
      set(vals) {
        for (const k in vals) {
          const u = ready[k]; if (!u) continue; const v = vals[k];
          switch (u.type) {
            case gl.FLOAT: v.length ? gl.uniform1fv(u.l, v) : gl.uniform1f(u.l, v); break;
            case gl.FLOAT_VEC2: gl.uniform2fv(u.l, v); break;
            case gl.FLOAT_VEC3: gl.uniform3fv(u.l, v); break;
            case gl.FLOAT_VEC4: gl.uniform4fv(u.l, v); break;
            case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.l, false, v); break;
            case gl.INT: gl.uniform1i(u.l, v); break;
            case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(gl.TEXTURE_2D, v.t); break;
            case gl.SAMPLER_3D: gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(gl.TEXTURE_3D, v.t); break;
            default: throw new Error('uniform ' + k);
          }
        }
        return this;
      },
    };
  }

  function tex2D(w, h, fmt, o = {}) {
    const t = gl.createTexture(), [i, f, ty] = FMT[fmt];
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    const type = o.data instanceof Float32Array ? gl.FLOAT : ty;
    if (o.data) gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, type, o.data);
    else gl.texStorage2D(gl.TEXTURE_2D, o.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, i, w, h);
    const lin = o.linear !== false && !fmt.startsWith('depth');
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.mips ? gl.LINEAR_MIPMAP_LINEAR : lin ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, lin ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.repeatS || o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    if (o.aniso) { const e = gl.getExtension('EXT_texture_filter_anisotropic'); if (e) gl.texParameteri(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
    if (o.mips && o.data) gl.generateMipmap(gl.TEXTURE_2D);
    return { t, w, h, mip() { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }, free() { gl.deleteTexture(t); } };
  }
  function tex3D(w, h, d, fmt, data) {
    const t = gl.createTexture(), [i, f, ty] = FMT[fmt];
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texStorage3D(gl.TEXTURE_3D, 1, i, w, h, d);
    if (data) { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, w, h, d, f, ty, data); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
    return { t, w, h, d };
  }
  /* colors: массив текстур (для 3D — с номером слоя) */
  function fbo(colors, depth, layer) {
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    colors.forEach((c, i) => {
      if (c.d) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, c.t, 0, layer);
      else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, c.t, 0);
    });
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth.t, 0);
    gl.drawBuffers(colors.length ? colors.map((_, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]);
    const r = colors[0] || depth;
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO 0x' + st.toString(16));
    return { f, w: r.w, h: r.h, bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, r.w, r.h); }, free() { gl.deleteFramebuffer(f); } };
  }
  function msaa(w, h, fmts, samples) {
    const f = gl.createFramebuffer(), rb = []; gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    [...fmts, 'depth'].forEach((k, i) => {
      const r = gl.createRenderbuffer(); rb.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, FMT[k][0], w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, k === 'depth' ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0 + i, gl.RENDERBUFFER, r);
    });
    gl.drawBuffers(fmts.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('MSAA FBO');
    return { f, w, h, bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); }, free() { gl.deleteFramebuffer(f); rb.forEach(r => gl.deleteRenderbuffer(r)); } };
  }
  function buffer(data, target = gl.ARRAY_BUFFER) { const b = gl.createBuffer(); gl.bindVertexArray(null); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; }
  /* streams: [{data:Float32Array|buf, layout:[[loc,size],...], inst:bool}] */
  function mesh(streams, index, count) {
    const bufs = streams.map(s => s.data instanceof Float32Array ? buffer(s.data) : s.data), ib = index ? (index.length !== undefined ? buffer(index, gl.ELEMENT_ARRAY_BUFFER) : index) : null;
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    streams.forEach((s, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[i]);
      const stride = s.layout.reduce((a, l) => a + l[1], 0) * 4; let off = 0;
      for (const [loc, size] of s.layout) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off); if (s.inst) gl.vertexAttribDivisor(loc, 1); off += size * 4; }
    });
    if (ib) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bindVertexArray(null);
    return {
      vao, bufs, ib, count: count || (index && index.length) || 0,
      draw(inst, n) {
        gl.bindVertexArray(vao); const c = n || this.count;
        if (ib) inst === undefined ? gl.drawElements(gl.TRIANGLES, c, gl.UNSIGNED_INT, 0) : gl.drawElementsInstanced(gl.TRIANGLES, c, gl.UNSIGNED_INT, 0, inst);
        else inst === undefined ? gl.drawArrays(gl.TRIANGLES, 0, c) : gl.drawArraysInstanced(gl.TRIANGLES, 0, c, inst);
      },
      free() { gl.deleteVertexArray(vao); bufs.forEach(b => gl.deleteBuffer(b)); if (ib) gl.deleteBuffer(ib); },
    };
  }
  const emptyVao = gl.createVertexArray();
  const tri = () => { gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const wait = () => new Promise((res, rej) => {
    const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    const ch = () => {
      const r = gl.clientWaitSync(s, 0, 0);
      if (gl.isContextLost()) return rej(new Error('Видеодрайвер сбросил контекст WebGL.'));
      if (r === gl.TIMEOUT_EXPIRED) setTimeout(ch, 1); else { gl.deleteSync(s); res(); }
    }; setTimeout(ch, 0);
  });
  return { gl, program, tex2D, tex3D, fbo, msaa, mesh, buffer, tri, wait, emptyVao };
}
