// WebGL 2 runtime for a built SAQL scene. Based on SAQL's viewer.js (MIT, github.com/Pythonation/saql-3d-stores).
// Same mesh, same baked light and the same shading formula as engine/light.hpp: change both together.
// The page owns layout, text, controls and gestures. This file only draws, picks and projects.
//
//   const view = saql(canvas);
//   view.draw({ yaw, pitch, distance, lens, target, shift, parts, gain, dim, pulses, packets });
window.saql = function (canvas, scene = window.SAQL_SCENE, { samples = 4 } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl || !scene?.parts?.length) throw Error('SAQL needs WebGL 2 and a built scene');

  const compile = (vertex, fragment, names) => {
    const program = gl.createProgram();
    for (const [type, body] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + body);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    const u = {};
    for (const k of names.split(' ')) u[k] = gl.getUniformLocation(program, k);
    return { program, u };
  };

  const solid = compile(`
    layout(location=0) in vec3 position; layout(location=1) in vec3 normal; layout(location=2) in vec4 extra;
    uniform mat3 orbit; uniform vec3 target, pivot, travel, axis, offset; uniform vec2 shift;
    uniform float unit, angle, t, distanceZ, lens, aspect;
    out vec3 P; out vec3 N; out vec4 X;
    vec3 rot(vec3 v, vec3 a, float r) { return v*cos(r) + cross(a,v)*sin(r) + a*dot(a,v)*(1.-cos(r)); }
    void main() {
      P = rot(position*unit - pivot, axis, angle*t) + pivot + travel*t + offset;
      N = rot(normal, axis, angle*t);
      X = extra;
      vec3 q = orbit*(P - target); float w = distanceZ - q.z;
      gl_Position = vec4(lens*q.x/aspect + shift.x*w, lens*q.y + shift.y*w, 1.0168*w - 1.0084, w);
    }`, `
    in vec3 P; in vec3 N; in vec4 X;
    layout(location=0) out vec4 color; layout(location=1) out vec4 glow;
    uniform vec3 base, eye, rim, kick, pulses[8]; uniform vec4 hot;
    uniform float rough, metal, emit, open, run, dim, power, exposure, lift; uniform int kind, beats;
    const vec3 KEY = vec3(-.5817, .7870, .2053);
    float line(float q, float pitch, float w, float soft) { return 1. - smoothstep(w, w+soft, abs(q/pitch - floor(q/pitch+.5))*pitch); }
    vec3 studio(vec3 a, vec3 n, vec3 v, float ao, float sun) {
      float nv = clamp(dot(n,v),0.,1.), key = clamp((dot(n,KEY)+.1)/1.1,0.,1.)*sun;
      vec3 ambient = mix(vec3(.060,.055,.058), vec3(.25,.285,.345), n.y*.5+.5)*(ao*ao*.35 + ao*.65);
      vec3 diffuse = a*(ambient + vec3(.98,.95,.90)*key)*(1.-metal);
      vec3 r = reflect(-v,n);
      float box = pow(clamp(dot(r,KEY),0.,1.), 70.-62.*rough)*sun, strip = pow(clamp(dot(r,rim),0.,1.), 38.-32.*rough);
      float ceiling = smoothstep(-.15,1.,r.y);
      vec3 env = vec3(.05,.055,.065) + vec3(.26,.30,.36)*ceiling*ceiling + vec3(1.,.97,.92)*box*(3.4-2.6*rough) + vec3(.75,.86,1.)*strip*1.1;
      vec3 f0 = mix(vec3(.04), a, metal), f = f0 + (1.-f0)*pow(1.-nv,5.)*(1.-.6*rough);
      vec3 c = diffuse + f*env*(.3+.7*ao);
      c += vec3(.42,.50,.62)*pow(1.-nv,3.)*clamp(dot(n,rim)+.15,0.,1.)*ao*.55;
      c += vec3(1.,.16,.03)*pow(1.-nv,2.4)*clamp(dot(n,kick)+.1,0.,1.)*ao*.22;
      return c;
    }
    vec3 tone(vec3 c) { float m = max(max(c.x,c.y),max(c.z,1e-6)); return c*(m<.55 ? 1. : (.55+.45*(1.-exp(-(m-.55)/.45)))/m); }
    void main() {
      vec3 v = normalize(eye - P), n = normalize(N); if (dot(n,v) < 0.) n = -n;
      vec3 a = pow(base, vec3(2.2)), light = vec3(0.);
      float ao = mix(X.x,1.,.7*open), sun = mix(X.y,1.,.6*open);
      if (kind == 2) {
        float soft = 1.6*length(fwidth(P.xz));
        a *= 1. + 1.5*max(max(line(P.x,.2,.0022,soft),line(P.z,.2,.0022,soft))*.42*smoothstep(.09,.02,soft), max(line(P.x,1.,.004,soft),line(P.z,1.,.004,soft)));
      }
      vec3 c = studio(a, n, v, ao, sun)*exposure*power*dim*(1.+lift);
      if (kind == 1) {
        float core = smoothstep(.4,.78,1.-abs(X.z*2.-1.)), s = emit*power*dim;
        for (int i = 0; i < beats; i++) { float d = (pulses[i].x-X.w)*pulses[i].y*run; s += pulses[i].z*(d >= 0. ? exp(-d*2.6) : exp(d*26.)); }
        light = vec3(1.,.10115,.0104)*core*s;
      } else if (emit > 0.) { light = a*emit*power*mix(dim,1.,.25)*(.82+.18*dot(n,v)); c *= .12; }
      float top = max(light.x,max(light.y,light.z));
      light = mix(light, vec3(top), .5*smoothstep(.9,2.2,top));
      color = vec4(pow(tone(c+light), vec3(1./2.2)), 1.);
      glow = vec4(min(light,1.), 1.);
    }`, 'orbit target pivot travel axis offset shift unit angle t distanceZ lens aspect base eye rim kick pulses rough metal emit open run dim power exposure lift kind beats');

  const screen = 'out vec2 q; void main() { q = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(q*2.-1.,0.,1.); }';
  // Bloom buffers hold sqrt(x/4) in 8 bits, so no float render target is required.
  const down = compile(screen, `
    in vec2 q; out vec4 o; uniform sampler2D a; uniform vec2 texel; uniform float first;
    vec3 s(vec2 p) { vec3 c = texture(a,p).rgb; return mix(c*c*4., c, first); }
    void main() { o = vec4(sqrt((s(q)*4. + s(q+texel) + s(q-texel) + s(q+vec2(texel.x,-texel.y)) + s(q+vec2(-texel.x,texel.y)))/32.),1.); }`, 'a texel first');
  const up = compile(screen, `
    in vec2 q; out vec4 o; uniform sampler2D a, b; uniform vec2 texel;
    vec3 s(vec2 p) { vec3 c = texture(a,p).rgb; return c*c; }
    void main() {
      vec2 x = vec2(texel.x,0.), y = vec2(0.,texel.y); vec3 own = texture(b,q).rgb;
      vec3 c = s(q)*4. + (s(q+x)+s(q-x)+s(q+y)+s(q-y))*2. + s(q+x+y)+s(q+x-y)+s(q-x+y)+s(q-x-y);
      o = vec4(sqrt(own*own + c/16.*.92),1.);
    }`, 'a b texel');
  const finish = compile(screen, `
    in vec2 q; out vec4 o; uniform sampler2D a, b; uniform float gain;
    void main() {
      vec4 c = texture(a,q); vec3 g = texture(b,q).rgb; g *= g*4.*.2*gain;
      vec3 s = pow(pow(c.rgb,vec3(2.2))+g, vec3(1./2.2));
      s += (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.*step(.004,max(s.r,c.a));
      o = vec4(s, max(c.a, max(s.r,max(s.g,s.b))));
    }`, 'a b gain');

  // ---- Geometry: integers from scene.js, indices rebuilt from the patch grids ----
  const group = id => id.split('_')[0], boxes = {}, parts = {};
  const meshes = scene.parts.map(p => {
    const n = p.p.length / 3, raw = new ArrayBuffer(n * 16), i16 = new Int16Array(raw), i8 = new Int8Array(raw), u8 = new Uint8Array(raw);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const v = p.p[i * 3 + k];
        i16[i * 8 + k] = v; i8[i * 16 + 8 + k] = p.n[i * 3 + k];
        lo[k] = Math.min(lo[k], v * scene.unit); hi[k] = Math.max(hi[k], v * scene.unit);
      }
      u8[i * 16 + 12] = p.l[i * 2]; u8[i * 16 + 13] = p.l[i * 2 + 1];
      if (p.uv) { u8[i * 16 + 14] = p.uv[i * 2]; u8[i * 16 + 15] = p.uv[i * 2 + 1]; }
    }
    const index = [];
    for (let g = 0, base = 0; g < p.grids.length; g += 2) {
      const [nu, nv] = [p.grids[g], p.grids[g + 1]];
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + nu + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
      base += (nu + 1) * (nv + 1);
    }
    const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, raw, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, n < 65536 ? new Uint16Array(index) : new Uint32Array(index), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, 16, 0);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, 16, 8);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 16, 12);
    for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
    const name = group(p.id);
    if (!['plate', 'trace', 'packet'].includes(name)) {
      const b = boxes[name] ??= { lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] };
      for (let k = 0; k < 3; k++) { b.lo[k] = Math.min(b.lo[k], lo[k]); b.hi[k] = Math.max(b.hi[k], hi[k]); }
    }
    const { p: _p, n: _n, l: _l, uv: _uv, grids: _g, ...look } = p;
    const m = { ...look, name, vao, vb, ib, count: index.length, type: n < 65536 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
      kind: p.uv ? 1 : p.id === 'plate_top' ? 2 : 0, run: 1,
      loops: /_(lane|rotor|ring)\d$/.test(p.id),    // these cycle, so their baked light must not follow t
      rgb: [16, 8, 0].map(s => ((p.color >> s) & 255) / 255) };
    if (p.uv) m.run = scene.paths[p.id.slice(6)].reduce((s, q, i, all) => i ? s + Math.hypot(...q.map((x, k) => x - all[i - 1][k])) : 0, 0);
    return parts[p.id] = m;
  });
  gl.bindVertexArray(null);
  const blank = gl.createVertexArray();
  const { packet } = parts, bodies = meshes.filter(m => m !== packet);

  // ---- Targets ----
  let W = 0, H = 0, targets = null;
  const texture = (w, h) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const framebuffer = (...textures) => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    return f;
  };
  function release() {
    if (!targets) return;
    targets.buffers.forEach(b => gl.deleteRenderbuffer(b));
    [targets.color, targets.glow, ...targets.chain.map(c => c.t), ...targets.chain.map(c => c.s)].forEach(t => t && gl.deleteTexture(t));
    [targets.msaa, targets.flatColor, targets.flatGlow, ...targets.chain.map(c => c.f), ...targets.chain.map(c => c.g)].forEach(f => f && gl.deleteFramebuffer(f));
    targets = null;
  }
  function allocate(w, h) {
    release();
    W = canvas.width = w; H = canvas.height = h;
    const n = Math.min(samples, gl.getParameter(gl.MAX_SAMPLES)), msaa = gl.createFramebuffer(), buffers = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, msaa);
    for (const [format, point] of [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.RGBA8, gl.COLOR_ATTACHMENT1], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      const b = gl.createRenderbuffer(); buffers.push(b);
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, b);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('SAQL render target unavailable');
    const color = texture(w, h), glow = texture(w, h), chain = [];
    for (let l = 1, levels = Math.max(3, Math.round(Math.log2(h / 14))), x = w, y = h; l <= levels; l++) {
      x = Math.max(1, x >> 1); y = Math.max(1, y >> 1);
      const t = texture(x, y), s = l < levels ? texture(x, y) : null;
      chain.push({ w: x, h: y, t, s, f: framebuffer(t), g: s && framebuffer(s) });
    }
    targets = { msaa, buffers, color, glow, flatColor: framebuffer(color), flatGlow: framebuffer(glow), chain };
  }

  // ---- Camera ----
  let cam = null;
  function aim({ yaw = 0, pitch = 0, distance = 21, lens = 4.2, target = [0, 0, 0], shift = [0, 0] }) {
    const a = Math.cos(yaw), b = Math.sin(yaw), c = Math.cos(pitch), d = Math.sin(pitch);
    const m = [[a, 0, b], [b * d, c, -a * d], [-b * c, d, a * c]];               // rows of rotX(pitch) * rotY(yaw)
    const back = v => [0, 1, 2].map(k => m[0][k] * v[0] + m[1][k] * v[1] + m[2][k] * v[2]);
    const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
    return cam = { m, back, distance, lens, target, shift, aspect: W / H, eye: back([0, 0, distance]).map((x, k) => x + target[k]),
      rim: back(unit([.72, .42, -.62])), kick: back(unit([-.86, .12, -.5])) };
  }

  let draws = 0;
  const beat = new Float32Array(24);
  function draw(view = {}) {
    const ratio = view.ratio ?? Math.min(1.75, window.devicePixelRatio || 1);
    const w = Math.max(16, Math.round(canvas.clientWidth * ratio)), h = Math.max(16, Math.round(canvas.clientHeight * ratio));
    if (!targets || W !== w || H !== h) allocate(w, h);
    const c = aim(view), { parts: moves = {}, gain = {}, dim = {}, lift = {}, pulses = {}, packets = [], power = 1, exposure = 1, glow = 1 } = view;
    const { program, u } = solid;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.msaa);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, w, h); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniformMatrix3fv(u.orbit, false, [0, 1, 2].flatMap(k => c.m.map(r => r[k])));
    gl.uniform3fv(u.target, c.target); gl.uniform3fv(u.eye, c.eye); gl.uniform3fv(u.rim, c.rim); gl.uniform3fv(u.kick, c.kick);
    gl.uniform2fv(u.shift, c.shift); gl.uniform1f(u.distanceZ, c.distance); gl.uniform1f(u.lens, c.lens); gl.uniform1f(u.aspect, c.aspect);
    gl.uniform1f(u.unit, scene.unit); gl.uniform1f(u.power, power); gl.uniform1f(u.exposure, exposure); gl.uniform3f(u.offset, 0, 0, 0);
    const bind = m => {
      gl.bindVertexArray(m.vao);
      for (const k of ['axis', 'pivot', 'travel']) gl.uniform3fv(u[k], m[k]);
      for (const k of ['angle', 'rough', 'metal', 'run']) gl.uniform1f(u[k], m[k]);
      gl.uniform3fv(u.base, m.rgb); gl.uniform1i(u.kind, m.kind);
    };
    for (const m of bodies) {
      bind(m);
      const t = moves[m.id] ?? moves[m.name] ?? 0;
      gl.uniform1f(u.t, t); gl.uniform1f(u.open, m.loops ? 0 : Math.min(1, Math.max(0, t)));
      gl.uniform1f(u.emit, m.emit * (gain[m.id] ?? gain[m.name] ?? 1));
      gl.uniform1f(u.dim, dim[m.id] ?? dim[m.name] ?? 1);
      gl.uniform1f(u.lift, lift[m.name] ?? 0);
      const run = pulses[m.id], n = run ? Math.min(8, run.length) : 0;
      if (n) { for (let i = 0; i < n; i++) beat.set(run[i], i * 3); gl.uniform3fv(u.pulses, beat); }
      gl.uniform1i(u.beats, n);
      gl.drawElements(gl.TRIANGLES, m.count, m.type, 0);
    }
    if (packets.length && packet) {
      bind(packet);
      gl.uniform1f(u.t, 1); gl.uniform1f(u.open, 1); gl.uniform1f(u.dim, 1); gl.uniform1f(u.lift, 0); gl.uniform1i(u.beats, 0);
      for (const { at, dir = [1, 0, 0], size = 1, light = 1 } of packets) {
        gl.uniform3fv(u.offset, at);
        gl.uniform1f(u.angle, Math.atan2(-dir[2], dir[0]));
        gl.uniform1f(u.unit, scene.unit * size); gl.uniform1f(u.emit, packet.emit * light);
        gl.drawElements(gl.TRIANGLES, packet.count, packet.type, 0);
      }
    }

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.msaa);
    for (const [i, f] of [[0, targets.flatColor], [1, targets.flatGlow]]) {
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(blank);
    const pass = (target, w, h, a, b) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a);
      if (b) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b); }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const { chain } = targets, last = chain.length - 1;
    gl.useProgram(down.program); gl.uniform1i(down.u.a, 0);
    chain.forEach((l, i) => {
      const from = i ? chain[i - 1] : { t: targets.glow, w, h };
      gl.uniform2f(down.u.texel, 1 / from.w, 1 / from.h); gl.uniform1f(down.u.first, i ? 0 : 1);
      pass(l.f, l.w, l.h, from.t);
    });
    gl.useProgram(up.program); gl.uniform1i(up.u.a, 0); gl.uniform1i(up.u.b, 1);
    for (let i = last - 1; i >= 0; i--) {
      const l = chain[i], from = chain[i + 1];
      gl.uniform2f(up.u.texel, 1 / from.w, 1 / from.h);
      pass(l.g, l.w, l.h, i + 1 === last ? from.t : from.s, l.t);
    }
    gl.useProgram(finish.program); gl.uniform1i(finish.u.a, 0); gl.uniform1i(finish.u.b, 1); gl.uniform1f(finish.u.gain, glow);
    pass(null, w, h, targets.color, chain[0].s);
    gl.bindVertexArray(null);

    if (!draws && gl.getError() !== gl.NO_ERROR) throw Error('SAQL draw failed');
    canvas.dataset.saqlBuild = scene.build; canvas.dataset.saqlFrames = String(++draws);
  }

  // Scene point to canvas CSS pixels, using the camera of the last frame.
  function project(p) {
    const d = p.map((x, k) => x - cam.target[k]), q = cam.m.map(r => r[0] * d[0] + r[1] * d[1] + r[2] * d[2]), w = cam.distance - q[2];
    return { x: (cam.lens * q[0] / cam.aspect / w + cam.shift[0] + 1) / 2 * canvas.clientWidth, y: (1 - cam.lens * q[1] / w - cam.shift[1]) / 2 * canvas.clientHeight, depth: w };
  }
  // Canvas CSS pixels to the nearest component name, or null.
  function pick(x, y, slack = .05) {
    if (!cam) return null;
    const nx = x / canvas.clientWidth * 2 - 1 - cam.shift[0], ny = 1 - y / canvas.clientHeight * 2 - cam.shift[1];
    const d = cam.back([nx * cam.aspect / cam.lens, ny / cam.lens, -1]);
    let best = null, near = 1e9;
    for (const [name, b] of Object.entries(boxes)) {
      let t0 = 0, t1 = 1e9;
      for (let k = 0; k < 3; k++) {
        const a = (b.lo[k] - slack - cam.eye[k]) / d[k], z = (b.hi[k] + slack - cam.eye[k]) / d[k];
        t0 = Math.max(t0, Math.min(a, z)); t1 = Math.min(t1, Math.max(a, z));
      }
      if (t0 <= t1 && t0 < near) { near = t0; best = name; }
    }
    return best;
  }
  function dispose() {
    release();
    for (const m of meshes) { gl.deleteBuffer(m.vb); gl.deleteBuffer(m.ib); gl.deleteVertexArray(m.vao); }
    gl.deleteVertexArray(blank);
    for (const p of [solid, down, up, finish]) gl.deleteProgram(p.program);
  }
  return { draw, project, pick, dispose, paths: scene.paths, components: Object.keys(boxes), build: scene.build };
};
