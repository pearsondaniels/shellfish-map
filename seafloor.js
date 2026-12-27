/* The seafloor, drawn as a specimen block: pen contours whose weight follows the light, watercolor depth steps, and the
   depths worth a crab pot picked out in gold. Turn, zoom and point at it for a depth. WebGL 2, no library. */
(function () {
  'use strict';
  const got = {}, json = (u) => got[u] || (got[u] = fetch(u).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch((e) => { delete got[u]; throw e; }));
  const narrow = matchMedia('(max-width: 620px)');   // on a phone the card sits under the drawing
  const seat = () => { const s = document.getElementById('spot'); if (narrow.matches) document.getElementById('under-sea').prepend(s); else document.getElementById('stage').append(s); };
  narrow.addEventListener('change', seat); seat();
  const HINT = document.getElementById('spot').innerHTML;
  let now = null, turn = 0;   // the seafloor on show, and which request is the latest

  // Shows one seafloor in the frame. near: a place to lean toward, for a seafloor that two crab areas share.
  async function open(id, near) {
    if (now && now.id === id) { now.look(near); return; }
    const mine = ++turn;
    close();
    const old = document.getElementById('sea'), canvas = old.cloneNode();   // a new canvas each time, so nothing of the last one lingers
    old.replaceWith(canvas);
    document.getElementById('sea-wait').hidden = false; document.getElementById('sea-wait').textContent = 'Drawing the seafloor…';
    document.getElementById('spot').innerHTML = HINT;
    for (const el of document.querySelectorAll('#over .sign')) el.remove();
    document.getElementById('pot').setAttribute('hidden', ''); document.getElementById('depth').hidden = true;
    try {
      const list = await json('data/seafloors.json');
      if (mine === turn) await start(id, list[id], canvas, near, () => mine === turn);
    } catch (e) { if (mine === turn) document.getElementById('sea-wait').textContent = 'The seafloor didn’t load (' + e.message + ').'; }
  }
  function close() { if (now) now.end(); now = null; }
  // Nothing to draw: say so in the frame
  function none(text) { turn++; close(); const w = document.getElementById('sea-wait'); w.hidden = false; w.textContent = text; }

  async function start(ID, AREA, canvas, near, current) {
  const PLACES = AREA.places;
  const TALL = 9, FT = 0.3048, $ = (id) => document.getElementById(id), rad = Math.PI / 180;
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) { $('sea-wait').textContent = 'This drawing needs WebGL 2, which this browser doesn’t offer.'; return; }
  const mx = (l) => l * rad, my = (l) => Math.log(Math.tan(Math.PI / 4 + l * rad / 2));
  const [W0, S0, E0, N0] = AREA.box, aspect = (my(N0) - my(S0)) / (mx(E0) - mx(W0));   // ground: x 0..1 east, y 0..aspect north
  const metres = (E0 - W0) * 111320 * Math.cos((N0 + S0) / 2 * rad), rise = (ft) => (ft > 0 ? Math.min(ft, 300) * 0.35 : ft) * FT / metres * TALL;   // land is kept low so it hides less
  const ground = (lat, lon) => [(mx(lon) - mx(W0)) / (mx(E0) - mx(W0)), (my(lat) - my(S0)) / (mx(E0) - mx(W0))];
  const latlon = (x, y) => [(Math.atan(Math.exp(my(S0) + y * (mx(E0) - mx(W0)))) * 2 - Math.PI / 2) / rad, W0 + x * (E0 - W0)];
  let BASE;   // the bottom of the block, a little under the deepest water

  let H, GW, GH;   // heights in feet above low water, row 0 north
  function height(x, y) {
    const c = Math.max(0, Math.min(GW - 1.001, x * (GW - 1))), r = Math.max(0, Math.min(GH - 1.001, (1 - y / aspect) * (GH - 1))), i = c | 0, j = r | 0, u = c - i, v = r - j, k = j * GW + i;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + GW] * (1 - u) + H[k + GW + 1] * u) * v;
  }

  /* ---------- camera ---------- */
  const TALLER = canvas.clientWidth < canvas.clientHeight;   // phones see the block end-on, so it fills the frame
  // Ground shown top to bottom, so the whole block fits at a given turn and tilt
  const spanAt = (turn, tilt) => { const a = turn * rad, t = tilt * rad, w = Math.abs(Math.cos(a)) + aspect * Math.abs(Math.sin(a)), h = (Math.abs(Math.sin(a)) + aspect * Math.abs(Math.cos(a))) * Math.sin(t); return Math.max(w * (TALLER ? 1.1 : 1.14) / (canvas.clientWidth / canvas.clientHeight), h * 1.24); };
  // Lay the long side of the block along the long side of the screen
  const HOME = Object.assign(TALLER === aspect > 1 ? { turn: TALLER ? 14 : -20, tilt: TALLER ? 56 : 48 } : { turn: 62, tilt: TALLER ? 56 : 46 }, { zoom: 1, x: 0.5, y: aspect * 0.5 }), view = Object.assign({}, HOME);
  const span = () => spanAt(HOME.turn, HOME.tilt);
  let mvp, eye, basis, W, Ht;
  const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const LENS = Math.tan(13 * rad);   // a long lens: nearly parallel, like the island drawings
  function camera() {
    W = canvas.clientWidth; Ht = canvas.clientHeight;
    const far = span() / 2 / LENS / view.zoom, t = view.tilt * rad, a = view.turn * rad;
    const at = [view.x, view.y, rise(-60)], back = [Math.sin(a) * Math.cos(t), -Math.cos(a) * Math.cos(t), Math.sin(t)];
    eye = at.map((v, i) => v + back[i] * far);
    const f = back.map((v) => -v), r = [Math.cos(a), Math.sin(a), 0], u = cross(r, f), n = far * 0.05, z = far * 4 + 4, sy = 1 / LENS, sx = sy * Ht / W, A = -(z + n) / (z - n), B = -2 * z * n / (z - n);
    basis = { f, r, u, far };
    mvp = new Float32Array([sx * r[0], sy * u[0], -A * f[0], f[0], sx * r[1], sy * u[1], -A * f[1], f[1], sx * r[2], sy * u[2], -A * f[2], f[2], -sx * dot(r, eye), -sy * dot(u, eye), A * dot(f, eye) + B, -dot(f, eye)]);
  }
  const project = (p) => { const m = mvp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w + 1) / 2 * W, (1 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w) / 2 * Ht, w]; };
  const ray = (px, py) => { const sx = (px / W * 2 - 1) * LENS * W / Ht, sy = (1 - py / Ht * 2) * LENS; return unit(basis.f.map((v, i) => v + basis.r[i] * sx + basis.u[i] * sy)); };
  function pick(px, py) {   // walk the ray down to the drawn surface
    const d = ray(px, py), top = rise(300);
    let s = (top - eye[2]) / d[2], step = (BASE - top) / d[2] / 500, was = s;
    for (let i = 0; i <= 500; i++, s += step) {
      const x = eye[0] + d[0] * s, y = eye[1] + d[1] * s;
      if (x < 0 || x > 1 || y < 0 || y > aspect) { was = s; continue; }
      if (eye[2] + d[2] * s <= rise(height(x, y))) {
        let a = was, b = s;
        for (let k = 0; k < 14; k++) { const m = (a + b) / 2, X = eye[0] + d[0] * m, Y = eye[1] + d[1] * m; if (X >= 0 && X <= 1 && Y >= 0 && Y <= aspect && eye[2] + d[2] * m <= rise(height(X, Y))) b = m; else a = m; }
        const X = eye[0] + d[0] * b, Y = eye[1] + d[1] * b;
        return X < 0 || X > 1 || Y < 0 || Y > aspect ? null : [X, Y];
      }
      was = s;
    }
    return null;
  }

  /* ---------- drawing ---------- */
  const VS = `#version 300 es
  in vec3 p; in float side; uniform mat4 m; out vec2 g; out float s; out float z;
  void main(){ g=p.xy; s=side; z=p.z; gl_Position=m*vec4(p,1.); }`;
  const FS = `#version 300 es
  precision highp float; in vec2 g; in float s; in float z; out vec4 o;
  uniform sampler2D hs, zones; uniform vec2 size, band; uniform float aspect, base, zoom, dpr, thick;
  const vec3 INK=vec3(.18,.29,.18), CREAM=vec3(.961,.941,.902), GOLD=vec3(.949,.737,.259), CORAL=vec3(.878,.478,.353);
  float at(vec2 u){ return texture(hs,u).r; }
  float soft(vec2 u){ vec2 t=.75/size; return .25*(at(u+vec2(t.x,t.y))+at(u+vec2(-t.x,t.y))+at(u+vec2(t.x,-t.y))+at(u-t)); }
  float line(float d,float every,float w){ float f=d/every, a=fwidth(f); float k=abs(fract(f-.5)-.5)/max(a,1e-5); return (1.-smoothstep(w-.5,w+.5,k))*(1.-smoothstep(.16,.34,a)); }
  float edge(float v,float w){ return 1.-smoothstep(w-.5,w+.5,abs(v)/max(fwidth(v),1e-5)); }
  void main(){
    vec2 u=vec2(g.x,1.-g.y/aspect);
    if(s>.5){ float k=clamp((z-base)/(0.-base),0.,1.); o=vec4(mix(CREAM,vec3(.80,.80,.70),pow(k,1.3)*.8),1.); return; }
    vec2 t=1.6/size; float h=soft(u), d=-h;
    vec2 n=vec2(at(u-vec2(t.x,0))-at(u+vec2(t.x,0)), at(u+vec2(0,t.y))-at(u-vec2(0,t.y)));   // feet across about 3 cells
    float lit=dot(normalize(vec3(n*.045,1.)),normalize(vec3(-.55,.6,.72)));   // 1 facing the light, low when turned away
    float dark=clamp((.72-lit)*1.7,0.,1.), bright=clamp((lit-.72)*2.2,0.,1.);
    vec3 c;
    if(h>0.){
      c=mix(CREAM,vec3(.88,.87,.78),dark*.7);
      c=mix(c,INK,(h>12.&&h<285.?line(h,50.,.3*dpr)*.28:0.));
    } else {
      vec3 w0=vec3(.875,.925,.895), w1=vec3(.776,.878,.875), w2=vec3(.698,.835,.847), w3=vec3(.612,.784,.804), w4=vec3(.545,.733,.761), w5=vec3(.482,.678,.718);
      c=d<30.?w0:d<100.?w1:d<200.?w2:d<350.?w3:d<500.?w4:w5;
      float a=fwidth(d);
      float in_=smoothstep(band.x-a,band.x+a,d)*(1.-smoothstep(band.y-a,band.y+a,d));
      vec4 zn=texture(zones,u);                                      // r: closed, g: boundary, b: crabbing water
      c=mix(c,GOLD,in_*.62*zn.b);
      c=mix(c,INK,dark*.17); c=mix(c,CREAM,bright*.42);
      float w=(.22+.55*dark)*dpr;                                  // the pen presses harder in shadow
      float fine=smoothstep(2.2,4.5,zoom), mid=smoothstep(1.1,2.2,zoom);
      float L=max(line(d,100.,w+.18*dpr)*.8, line(d,50.,w)*.5);
      L=max(L,max(line(d,10.,w*.8)*mid*.5, line(d,5.,w*.6)*fine*.38));
      c=mix(c,INK,L);
      c=mix(c,INK,max(edge(d-band.x,.35*dpr),edge(d-band.y,.35*dpr))*.45*zn.b);
      float hat=1.-smoothstep(.5*dpr,.5*dpr+1.,abs(mod(gl_FragCoord.x+gl_FragCoord.y,13.*dpr)-6.5*dpr));
      c=mix(c,vec3(.953,.827,.761),zn.r*.26);                          // a light blush and thin lines: the floor still reads
      c=mix(c,CORAL*.72,hat*zn.r*.62);
      c=mix(c,INK,smoothstep(.35,.7,zn.g)*.8);
    }
    c=mix(c,INK,edge(h,.6*dpr)*.9);
    vec2 q=min(g,vec2(1.,aspect)-g); c=mix(c,INK,1.-smoothstep(.6*dpr,.6*dpr+1.,min(q.x/fwidth(g.x),q.y/fwidth(g.y))));
    o=vec4(c,1.);
  }`;
  let prog, U = {}, count, dirty = false, band = [20, 80];
  function build() {
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    for (const n of ['m', 'hs', 'zones', 'size', 'band', 'aspect', 'base', 'zoom', 'dpr']) U[n] = gl.getUniformLocation(prog, n);
    const nx = innerWidth < 700 ? 300 : 560, ny = Math.round(nx * aspect), v = [], ix = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = i / nx, y = j / ny * aspect; v.push(x, y, rise(height(x, y)), 0); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; ix.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1); }
    const wall = (k, f) => { for (let i = 0; i <= k; i++) { const [x, y] = f(i / k), a = v.length / 4; v.push(x, y, rise(height(x, y)), 1, x, y, BASE, 1); if (i < k) ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
    wall(nx, (t) => [t, 0]); wall(nx, (t) => [t, aspect]); wall(ny, (t) => [0, t * aspect]); wall(ny, (t) => [1, t * aspect]);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), gl.STATIC_DRAW); count = ix.length;
    const p = gl.getAttribLocation(prog, 'p'), s = gl.getAttribLocation(prog, 'side');
    gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(s); gl.vertexAttribPointer(s, 1, gl.FLOAT, false, 16, 12);
    const tex = (unit, set) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); set(); for (const [k, q] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, q); };
    tex(0, () => {   // half floats can't make their own mipmaps everywhere, so average them here
      let d = H, w = GW, h = GH;
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      for (let l = 0; ; l++) {
        gl.texImage2D(gl.TEXTURE_2D, l, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, d);
        if (w === 1 && h === 1) break;
        const W2 = Math.max(1, w >> 1), H2 = Math.max(1, h >> 1), o = new Float32Array(W2 * H2);
        for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const a = Math.min(h - 1, y * 2) * w, b = Math.min(h - 1, y * 2 + 1) * w, i = Math.min(w - 1, x * 2), j = Math.min(w - 1, x * 2 + 1); o[y * W2 + x] = (d[a + i] + d[a + j] + d[b + i] + d[b + j]) / 4; }
        d = o; w = W2; h = H2;
      }
    });
    tex(1, () => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, zones); gl.generateMipmap(gl.TEXTURE_2D); });
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1i(U.hs, 0); gl.uniform1i(U.zones, 1); gl.uniform2f(U.size, GW, GH); gl.uniform1f(U.aspect, aspect); gl.uniform1f(U.base, BASE);
  }
  const zones = document.createElement('canvas');
  function drawZones(geo, cfg) {
    zones.width = 1024; zones.height = Math.round(1024 * aspect);
    const g = zones.getContext('2d'), today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    g.fillStyle = '#000'; g.fillRect(0, 0, zones.width, zones.height); g.globalCompositeOperation = 'lighter';
    for (const f of geo.features) {
      const a = cfg.areas.find((x) => x.id === f.properties.AreaName);
      if (!a) continue;
      const w = a.windows.find((w) => !w.annual && today >= w.from && today <= w.to);   // no area drawn here has yearly dates
      const path = new Path2D(), polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const ring of polys.flat()) { ring.forEach(([lon, lat], i) => { const [x, y] = ground(lat, lon); path[i ? 'lineTo' : 'moveTo'](x * 1024, (1 - y / aspect) * zones.height); }); path.closePath(); }
      const cut = w && w.openNorthOf ? (1 - ground(w.openNorthOf, W0)[1] / aspect) * zones.height : 0;   // open only north of a line
      if (!w || cut) { g.save(); g.beginPath(); g.rect(0, cut, 1024, 1e5); g.clip(); g.fillStyle = '#f00'; g.fill(path, 'evenodd'); g.restore(); }
      g.fillStyle = g.strokeStyle = '#00f'; g.lineWidth = 16; g.fill(path, 'evenodd'); g.stroke(path);   // a little past the coarse outline, to the real shore
      g.strokeStyle = '#0f0'; g.lineWidth = 1.6; g.stroke(path);
    }
  }

  function draw() {
    dirty = false;
    if (!canvas.isConnected || !canvas.clientWidth || (now && now.over)) return;   // put away while a frame was pending
    camera();
    const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(W * dpr), h = Math.round(Ht * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0.961, 0.941, 0.902, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(U.m, false, mvp); gl.uniform2f(U.band, band[0], band[1]); gl.uniform1f(U.zoom, view.zoom); gl.uniform1f(U.dpr, dpr);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    const taken = [];   // a name that would land on one already placed waits until you zoom in
    for (const s of signs) {
      put(s.el, s.at);
      if (s.el.hidden) continue;
      const [x, y] = project([s.at[0], s.at[1], rise(height(...s.at))]), w = s.half || (s.half = s.el.firstChild.offsetWidth / 2 + 3);
      if (taken.some((t) => Math.abs(t[0] - x) < t[2] + w && Math.abs(t[1] - y) < 19)) s.el.hidden = true; else taken.push([x, y, w]);
    }
    if (pot) buoy();
    $('north').style.transform = 'rotate(' + view.turn + 'deg)';
  }
  // The marked spot: a red and white crab pot buoy floating upright, and a clear column from it down to the exact place on the seafloor.
  // Built from real circles in the scene, so it tilts with the view; always the same size on screen.
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
    return half(p).concat(half(p.reverse()));
  }
  function buoy() {
    const [x, y] = pot, low = rise(height(x, y)), top = Math.max(0, low), px = span() / view.zoom / Ht;
    const ring = (z, r) => Array.from({ length: 48 }, (_, i) => project([x + Math.cos(i * Math.PI / 24) * r * px, y + Math.sin(i * Math.PI / 24) * r * px, z]));
    const path = (pts) => 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');
    const part = (id, d) => $(id).setAttribute('d', d), foot = ring(low, 4.4), under = ring(top, 4.4);
    // The float: rings from the waterline up, widest at the middle, rounded over at the top. Its outline is the hull of what they cover.
    const TALL_PX = 19, wide = (t) => 6.6 * (t < 0.5 ? 0.78 + 0.22 * Math.sin(t * Math.PI) : Math.sqrt(Math.max(0, 1 - ((t - 0.5) / 0.5) ** 2.6)));
    const rings = (a, b) => Array.from({ length: 9 }, (_, i) => a + (b - a) * i / 8).flatMap((t) => ring(top + t * TALL_PX * px, wide(t)));
    const tip = project([x, y, top + TALL_PX * px]), stick = project([x, y, top + (TALL_PX + 6) * px]);
    part('pot-ripple', path(ring(top, 11)) + 'Z'); part('pot-white', path(hull(rings(0, 0.68))) + 'Z'); part('pot-red', path(hull(rings(0.64, 1))) + 'Z'); part('pot-body', path(hull(rings(0, 1))) + 'Z');
    part('pot-stick', path([tip, stick]));
    const wet = low < 0;
    part('pot-foot', wet ? path(foot) + 'Z' : '');
    // The column's outline: down one side, round the near half of the foot, and up the other
    const l = foot.reduce((a, p, i) => (p[0] < foot[a][0] ? i : a), 0), r = foot.reduce((a, p, i) => (p[0] > foot[a][0] ? i : a), 0);
    const walk = (dir) => { const o = []; for (let i = l; ; i = (i + dir + 48) % 48) { o.push(foot[i]); if (i === r) return o; } }, low1 = walk(1), low2 = walk(-1), sum = (o) => o.reduce((a, p) => a + p[1], 0) / o.length;
    part('pot-column', wet ? path([under[l], ...(sum(low1) > sum(low2) ? low1 : low2), under[r]]) + 'Z' : '');
    const shade = $('pot-shade'); shade.setAttribute('x1', foot[l][0]); shade.setAttribute('x2', foot[r][0]);
  }
  const ask = () => { if (!dirty) { dirty = true; requestAnimationFrame(draw); } };
  const put = (el, [x, y]) => { const [px, py] = project([x, y, rise(height(x, y))]); el.style.transform = 'translate(' + px.toFixed(1) + 'px,' + py.toFixed(1) + 'px)'; el.hidden = px < 0 || py < 0 || px > W || py > Ht; };
  const signs = PLACES.map(([name, lat, lon]) => { const el = document.createElement('div'); el.className = 'sign'; el.innerHTML = '<span></span>'; el.firstChild.textContent = name; el.hidden = true; $('over').append(el); return { el, at: ground(lat, lon) }; });

  /* ---------- reading depths ---------- */
  let pot = null;
  const words = (h) => (h > 0 ? (h > 13 ? 'Land' : 'Beach, bare at low tide') : Math.round(-h) + ' ft deep');
  function read(px, py, keep) {
    const p = pick(px, py), tip = $('depth');
    if (!p) { tip.hidden = true; return; }
    const h = height(...p);
    if (!keep) { tip.hidden = false; tip.textContent = words(h); tip.style.left = Math.min(W - tip.offsetWidth - 6, px + 14) + 'px'; tip.style.top = Math.max(6, py - 34) + 'px'; return; }
    pot = p; $('pot').removeAttribute('hidden');
    const [lat, lon] = latlon(...p), good = -h >= band[0] && -h <= band[1];
    $('spot').innerHTML = '<div class="sp"><p class="id"><span>' + lat.toFixed(4) + 'N ' + Math.abs(lon).toFixed(4) + 'W</span></p><p class="name">' + words(h) + '</p><p class="status">' +
      (h > 0 ? '' : good ? '<i class="pin open"></i>In your pot depths' : 'Outside your pot depths') + '</p><p class="st">' + (h > 0 ? '' : 'At low water. About ' + Math.round(AREA.high - h) + ' ft at high tide.') + '</p></div>';
    ask();
  }

  /* ---------- hands ---------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), pts = new Map();
  let moved = 0, pinch = null;
  const floorAt = (px, py) => { const d = ray(px, py), s = (rise(-60) - eye[2]) / d[2]; return [eye[0] + d[0] * s, eye[1] + d[1] * s]; };
  const settle = () => { view.tilt = clamp(view.tilt, 22, 89); view.zoom = clamp(view.zoom, 0.6, 16); view.x = clamp(view.x, 0, 1); view.y = clamp(view.y, 0, aspect); ask(); };
  const spin = (dx, dy) => { view.turn -= dx * 0.35; view.tilt += dy * 0.3; };
  function slide(ax, ay, bx, by) { const a = floorAt(ax, ay), b = floorAt(bx, by); view.x += a[0] - b[0]; view.y += a[1] - b[1]; }
  function zoomAt(k, px, py) { const a = floorAt(px, py); view.zoom = clamp(view.zoom * k, 0.6, 16); camera(); const b = floorAt(px, py); view.x += a[0] - b[0]; view.y += a[1] - b[1]; settle(); }
  const here = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, here(e)); if (pts.size === 1) moved = 0; pinch = null; $('depth').hidden = true; });
  canvas.addEventListener('pointermove', (e) => {
    const p = here(e), was = pts.get(e.pointerId);
    if (!was) { if (e.pointerType === 'mouse') read(...p); return; }
    pts.set(e.pointerId, p);
    if (pts.size === 1) {
      moved += Math.hypot(p[0] - was[0], p[1] - was[1]);
      if (moved < 4) return;
// (on a touch screen, one finger moves)
      else if (!(e.shiftKey || e.buttons === 2)) slide(...was, ...p); else spin(p[0] - was[0], p[1] - was[1]);
      settle();
    } else if (pts.size === 2) {
      moved = 99;
      const [a, b] = [...pts.values()], grip = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
      if (pinch) { spin(0, grip.c[1] - pinch.c[1]); let t = grip.a - pinch.a; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; view.turn += t / rad; zoomAt(grip.d / pinch.d, ...grip.c); }
      pinch = grip;
    }
  });
  const lift = (e) => { if (pts.size === 1 && moved < 4 && e.type === 'pointerup') read(...here(e), true); pts.delete(e.pointerId); pinch = null; };
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointerleave', () => { $('depth').hidden = true; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // On a touch screen one finger moves; two fingers twist to turn, slide up or down to tilt, and pinch to zoom, all at once.
  // The browser must keep out of it entirely, or it takes the touch over partway through.
  for (const n of ['touchstart', 'touchmove']) canvas.addEventListener(n, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  // With a trackpad:
  // drag moves; two fingers up or down, or a pinch, zooms; Shift turns. Browsers report a pinch as a wheel with Ctrl held; Safari has its own gesture events.
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); gliding++; $('depth').hidden = true; camera();
    const k = e.deltaMode === 1 ? 16 : 1, dx = e.deltaX * k, dy = e.deltaY * k, [x, y] = here(e);
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-clamp(dy, -30, 30) * 0.01), x, y);
    else if (e.shiftKey) { spin(-dx * 0.7, -dy * 0.7); settle(); }
    else if (dy) zoomAt(Math.exp(-clamp(dy, -120, 120) * 0.0028), x, y);
  }, { passive: false });
  let grown = 1;
  canvas.addEventListener('gesturestart', (e) => { e.preventDefault(); grown = 1; gliding++; $('depth').hidden = true; });
  canvas.addEventListener('gesturechange', (e) => { e.preventDefault(); if (pts.size) return; camera(); zoomAt(e.scale / grown, ...here(e)); grown = e.scale; });
  canvas.addEventListener('gestureend', (e) => e.preventDefault());
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    gliding++;
    if (k) { camera(); if (e.shiftKey) spin(k[0] * -17, k[1] * 17); else slide(W / 2, Ht / 2, W / 2 + k[0] * 60, Ht / 2 + k[1] * 60); } else if (e.key === '+' || e.key === '=') view.zoom *= 1.3; else if (e.key === '-') view.zoom /= 1.3; else return;
    e.preventDefault(); settle();
  });
  let gliding = 0;
  function glide(to) {
    const from = Object.assign({}, view), t0 = performance.now(), id = ++gliding, ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 700;
    from.turn = ((from.turn - to.turn + 540) % 360 + 360) % 360 - 180 + to.turn;
    (function step(t) { if (id !== gliding) return; const k = clamp((t - t0) / ms, 0, 1), s = k * k * (3 - 2 * k); for (const n in to) view[n] = from[n] + (to[n] - from[n]) * s; ask(); if (k < 1) requestAnimationFrame(step); })(t0);
  }
  canvas.addEventListener('pointerdown', () => gliding++);
  // Lean toward one crab area's part of the block, or show it all
  const look = (at) => glide(at ? (([x, y]) => Object.assign({}, HOME, { x: (x + 0.5) / 2, y: (y + aspect / 2) / 2, zoom: 1.5 }))(ground(...at)) : HOME);
  $('z-in').onclick = () => glide(Object.assign({}, view, { zoom: clamp(view.zoom * 1.6, 0.6, 16) }));
  $('z-out').onclick = () => glide(Object.assign({}, view, { zoom: clamp(view.zoom / 1.6, 0.6, 16) }));
  $('home').onclick = () => glide(HOME);
  const lo = $('lo'), hi = $('hi');
  function slideBand(e) {
    let a = +lo.value, b = +hi.value;
    if (b - a < 10) { if (e && e.target === lo) a = lo.value = b - 10; else b = hi.value = a + 10; }
    band = [+a, +b]; $('band').textContent = a + ' to ' + b + ' ft';
    lo.parentNode.style.setProperty('--a', a / lo.max * 100 + '%'); lo.parentNode.style.setProperty('--b', b / hi.max * 100 + '%');
    if (H) ask();
  }
  lo.oninput = hi.oninput = slideBand; slideBand();

  /* ---------- start ---------- */
  const image = new Image();
  image.src = 'images/seafloor/' + ID + '.png';
  const [, geo, cfg] = await Promise.all([image.decode(), json('data/crab-areas.geojson'), json('data/crab-seasons.json')]);
  if (!current()) return;
  GW = image.naturalWidth; GH = image.naturalHeight; H = new Float32Array(GW * GH);
  const c = document.createElement('canvas'); c.width = GW; c.height = GH;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0);
  const d = g.getImageData(0, 0, GW, GH).data;
  for (let i = 0; i < H.length; i++) H[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 5 + (AREA.zero || -1000);
  BASE = rise(H.reduce((a, b) => Math.min(a, b)) - 90);
  drawZones(geo, cfg); build();
  const watch = new ResizeObserver(ask);
  let over = false;
  now = { id: ID, look, view, pick, height, latlon, project, end() { over = true; gliding++; watch.disconnect(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }, get over() { return over; } };
  if (near) Object.assign(view, (([x, y]) => ({ x: (x + 0.5) / 2, y: (y + aspect / 2) / 2, zoom: 1.5 }))(ground(...near)));
  draw();
  $('sea-wait').hidden = true;
  watch.observe(canvas);
  }
  window.Seafloor = { open, close, none, get now() { return now; } };
})();
