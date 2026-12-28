/* The seafloor, drawn as a specimen block: pen contours whose weight follows the light, watercolor depth steps, and the
   depths worth a crab pot picked out in gold. Turn, zoom and point at it for a depth. WebGL 2, no library. */
(function () {
  'use strict';
  const got = {}, json = (u) => got[u] || (got[u] = fetch(u).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).catch((e) => { delete got[u]; throw e; }));
  const narrow = matchMedia('(max-width: 620px)');   // on a phone the card sits under the drawing
  const seat = () => { const s = document.getElementById('spot'); if (narrow.matches) document.getElementById('under-sea').prepend(s); else document.getElementById('stage').append(s); };
  narrow.addEventListener('change', seat); seat();
  // The help closes with a click anywhere else, or Escape
  const help = document.getElementById('help');
  document.addEventListener('pointerdown', (e) => { if (!help.contains(e.target)) help.open = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && help.open) { help.open = false; help.firstElementChild.focus(); } });
  let now = null, turn = 0;   // the seafloor on show, and which request is the latest

  const $id = (x) => document.getElementById(x), stage = $id('stage'), BLANK = $id('sea').cloneNode();
  const shine = (on) => stage.classList.toggle('waiting', on);   // the shimmer while the first seafloor loads
  const say = (text) => { const w = $id('sea-wait'); w.hidden = !text; if (text) w.textContent = text; };

  // The closures switch, which holds from one seafloor to the next: off lifts the hatching, to look for good ground ahead of a season
  let closures = true;
  $id('shut').onclick = () => { closures = !closures; tell(); if (now) now.unveil(); };
  function tell() { $id('shut').setAttribute('aria-checked', closures); $id('shut').title = closures ? 'Hide closures' : 'Show closures'; $id('shut-key').classList.toggle('faint', !closures); }

  // The whole region, coarse, to set dimmed around the seafloor on show (scripts/bake-around.mjs). Heights in feet, row 0 north.
  const AROUND = [-124.3, 46.9, -121.9, 49.1];
  let region;
  const around = () => region || (region = (async () => {
    const im = new Image(); im.src = 'images/seafloor/around.webp'; await im.decode();
    const w = im.naturalWidth, h = im.naturalHeight, g = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, w, h).data;
    return { w, h, H: Float32Array.from({ length: w * h }, (_, i) => (d[i * 4] * 256 + d[i * 4 + 1]) * 2 - 1500) };
  })().catch((e) => { region = null; throw e; }));

  // Shows one seafloor in the frame: the first with a shimmer, later ones by flying there over the region between.
  // near: a place to lean toward, for a seafloor that two crab areas share. rest: the seafloor with the other part of the area,
  // which the signpost in #seas leads to.
  async function open(id, near, rest) {
    if (now && now.id === id) {
      if (stage.classList.contains('flying')) { turn++; tidy(now.canvas); stage.classList.remove('flying'); }   // changed your mind on the way
      now.toward(rest); now.look(near); return;
    }
    const mine = ++turn, was = now && now.ready() ? now : null, canvas = BLANK.cloneNode();   // a new canvas each time, so nothing of the last one lingers
    if (!was) close();
    tidy(was && was.canvas);
    if (was) { canvas.style.opacity = 0; was.canvas.id = 'sea-was'; was.canvas.after(canvas); } else stage.prepend(canvas);
    stage.classList.toggle('flying', !!was);
    say(was ? '' : 'Drawing the seafloor…');
    $id('spot').innerHTML = ''; help.open = false;
    for (const el of document.querySelectorAll('#over .sign')) el.remove();
    $id('pot').setAttribute('hidden', ''); $id('depth').hidden = true;
    try {
      const list = await json('data/seafloors.json');
      if (mine === turn) await start(id, list[id], canvas, near, () => mine === turn, list, rest, was && was.fly(id, near));
      if (mine !== turn) { const gl = canvas.getContext('webgl2'), x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return; }
      if (!was) return;
      canvas.style.opacity = ''; stage.classList.remove('flying');   // the full drawing fades in over the coarse one, from the same viewpoint
      setTimeout(() => { was.end(); was.canvas.remove(); }, 400);
    } catch (e) { if (mine === turn) { close(); say('The seafloor didn’t load (' + e.message + ').'); } }
  }
  const tidy = (keep) => { for (const c of stage.querySelectorAll('canvas')) if (c !== keep) c.remove(); };
  function close() { shine(false); stage.classList.remove('flying'); if (now) now.end(); now = null; }
  // Nothing to draw: say so in the frame
  function none(text) { turn++; close(); say(text); }

  const LOOSE = /mud|sand|clay|silt|shells|ooze/, HARD = /rock|boulder|stone|coral|cobble|lava/;
  // How soft a charted sample is, 0 to 1: Dungeness bury themselves in sand and mud
  const soft = (kind) => { const first = kind.split(', ')[0]; return HARD.test(first) ? 0 : LOOSE.test(first) ? (HARD.test(kind) ? 0.6 : 1) : 0.4; };

  async function start(ID, AREA, canvas, near, current, list, rest, landed) {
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
  const spanAt = (turn, tilt, aspect) => { const a = turn * rad, t = tilt * rad, w = Math.abs(Math.cos(a)) + aspect * Math.abs(Math.sin(a)), h = (Math.abs(Math.sin(a)) + aspect * Math.abs(Math.cos(a))) * Math.sin(t); return Math.max(w * (TALLER ? 1.1 : 1.14) / (canvas.clientWidth / canvas.clientHeight), h * 1.24); };
  // Lay the long side of the block along the long side of the screen
  const homeOf = (aspect) => Object.assign(TALLER === aspect > 1 ? { turn: TALLER ? 14 : -20, tilt: TALLER ? 56 : 48 } : { turn: 62, tilt: TALLER ? 56 : 46 }, { zoom: 1, x: 0.5, y: aspect * 0.5 });
  const lean = (home, [x, y], aspect) => Object.assign({}, home, { x: (x + 0.5) / 2, y: (y + aspect / 2) / 2, zoom: 1.5 });
  const HOME = homeOf(aspect), view = Object.assign({}, HOME);
  const span = () => spanAt(HOME.turn, HOME.tilt, aspect);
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
  // Until the drawing is ready, a floor of tiles in the same perspective shimmers across the whole frame, every other one in turn;
  // the four where the drawing will be are stronger
  camera();
  if (!landed) {
    const floor = document.createDocumentFragment(), tw = 0.5, th = aspect / 2;
    for (let j = -5; j < 7; j++) for (let i = -6; i < 8; i++) {
      const pts = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([x, y]) => [x * tw, y * th]);
      const at = pts.map(([x, y]) => project([x, y, 0])), xs = at.map((p) => p[0]), ys = at.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
      if (at.some((p) => p[2] < 0.05) || x1 < 0 || y1 < 0 || x0 > W || y0 > Ht) continue;   // behind the camera, or out of the frame
      const el = document.createElement('i');
      el.className = i >= 0 && i < 2 && j >= 0 && j < 2 ? 'own' : '';
      el.style.cssText = 'left:' + x0 + 'px;top:' + y0 + 'px;width:' + (x1 - x0) + 'px;height:' + (y1 - y0) + 'px;clip-path:polygon(' + at.map((p) => (p[0] - x0).toFixed(1) + 'px ' + (p[1] - y0).toFixed(1) + 'px').join(',') + ');animation-delay:' + (-((i + j) & 1) * 0.8 - (i - j + 12) * 0.05).toFixed(2) + 's';
      floor.append(el);
    }
    $('sea-shine').replaceChildren(floor);
  }
  shine(!landed);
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
  in vec3 p; in float side; uniform mat4 m; uniform vec3 place; out vec2 g; out float s; out float z;
  void main(){ g=p.xy; s=side; z=p.z; gl_Position=m*vec4(p.xy*place.x+place.yz,p.z,1.); }`;
  const FS = `#version 300 es
  precision highp float; in vec2 g; in float s; in float z; out vec4 o;
  uniform sampler2D hs, zones, good; uniform vec2 size, band; uniform float aspect, base, zoom, dpr, relief, wide, fly, here, closed; uniform vec4 boxA, boxB;
  const vec3 INK=vec3(.18,.29,.18), CREAM=vec3(.961,.941,.902), GOLD=vec3(.949,.737,.259), CORAL=vec3(.878,.478,.353);
  float at(vec2 u){ return texture(hs,u).r; }
  float soft(vec2 u){ vec2 t=.75/size; return .25*(at(u+vec2(t.x,t.y))+at(u+vec2(-t.x,t.y))+at(u+vec2(t.x,-t.y))+at(u-t)); }
  float line(float d,float every,float w){ float f=d/every, a=fwidth(f); float k=abs(fract(f-.5)-.5)/max(a,1e-5); return (1.-smoothstep(w-.5,w+.5,k))*(1.-smoothstep(.16,.34,a)); }
  float edge(float v,float w){ return 1.-smoothstep(w-.5,w+.5,abs(v)/max(fwidth(v),1e-5)); }
  bool within(vec4 b){ return all(greaterThan(g,b.xy))&&all(lessThan(g,b.zw)); }
  // Away from the seafloor on show the drawing goes pale, and further off it fades into the paper. In flight that moves from box A to box B.
  vec3 dim(vec3 c){
    float lit=wide>.5?0.:1.-fly; if(within(boxB)) lit=wide>.5?fly:1.;
    vec4 r=mix(boxA,boxB,fly); vec2 q=max(max(r.xy-g,g-r.zw),0.);
    return mix(c,CREAM,(1.-lit*here)*mix(1.,.62+.38*smoothstep(.03,.75,length(q)/(r.z-r.x)),here));
  }
  void main(){
    if(wide>.5&&within(boxA)) discard;
    vec2 u=vec2(g.x,1.-g.y/aspect);
    if(s>.5){ float k=clamp((z-base)/(0.-base),0.,1.); o=vec4(mix(CREAM,vec3(.80,.80,.70),pow(k,1.3)*.8),1.); o.rgb=dim(o.rgb); return; }
    vec2 t=1.6/size; float h=soft(u), d=-h;
    vec2 n=vec2(at(u-vec2(t.x,0))-at(u+vec2(t.x,0)), at(u+vec2(0,t.y))-at(u-vec2(0,t.y)));   // feet across about 3 cells
    float lit=dot(normalize(vec3(n*.045*relief,1.)),normalize(vec3(-.55,.6,.72)));   // 1 facing the light, low when turned away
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
      vec4 zn=texture(zones,u); zn.r*=closed;                                      // r: closed, g: boundary, b: crabbing water
      float gd=smoothstep(.46,.54,texture(good,u).r)*in_*zn.b*(1.-zn.r);   // good ground is full gold, the rest of the pot depths only a tint
      c=mix(c,GOLD,in_*.24*zn.b); c=mix(c,GOLD,gd*.72);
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
    vec2 q=min(g,vec2(1.,aspect)-g); c=mix(c,INK,(1.-wide)*(1.-fly)*(1.-smoothstep(.6*dpr,.6*dpr+1.,min(q.x/fwidth(g.x),q.y/fwidth(g.y)))));
    o=vec4(dim(c),1.);
  }`;
  let prog, U = {}, count, dirty = false, band = [20, 80];
  let block, wide = null, shown = 0, veil = closures ? 1 : 0, fly = 0, boxB = [0, 0, 1, 1];   // wide: the region around; shown: how far it has faded in; fly: how far on the way to boxB
  function mesh(v, ix) {
    const a = gl.createVertexArray(); gl.bindVertexArray(a);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(ix), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, 'p'), s = gl.getAttribLocation(prog, 'side');
    gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(s); gl.vertexAttribPointer(s, 1, gl.FLOAT, false, 16, 12);
    return a;
  }
  const tex = (unit, set) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); set(); for (const [k, q] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, q); };
  const heights = (unit, d, w, h) => tex(unit, () => {   // half floats can't make their own mipmaps everywhere, so average them here
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (let l = 0; ; l++) {
      gl.texImage2D(gl.TEXTURE_2D, l, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, d);
      if (w === 1 && h === 1) break;
      const W2 = Math.max(1, w >> 1), H2 = Math.max(1, h >> 1), o = new Float32Array(W2 * H2);
      for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const a = Math.min(h - 1, y * 2) * w, b = Math.min(h - 1, y * 2 + 1) * w, i = Math.min(w - 1, x * 2), j = Math.min(w - 1, x * 2 + 1); o[y * W2 + x] = (d[a + i] + d[a + j] + d[b + i] + d[b + j]) / 4; }
      d = o; w = W2; h = H2;
    }
  });
  /** Another box of the region in this block's ground units: west, south, east, north. */
  const boxOf = ([w, s, e, n]) => [...ground(s, w), ...ground(n, e)];
  function surround(r) {
    const [x0, y0, x1] = boxOf(AROUND), size = x1 - x0, tallness = r.h / r.w, step = innerWidth < 700 ? 5 : 3, nx = Math.floor((r.w - 1) / step), ny = Math.floor((r.h - 1) / step), v = new Float32Array((nx + 1) * (ny + 1) * 4), ix = new Uint32Array(nx * ny * 6);
    for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { v[k++] = (i * step + 0.5) / r.w; v[k++] = (1 - (j * step + 0.5) / r.h) * tallness; v[k++] = rise(r.H[j * step * r.w + i * step]); v[k++] = 0; }
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; for (const q of [a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1]) ix[k++] = q; }
    const into = (b) => [(b[0] - x0) / size, (b[1] - y0) / size, (b[2] - x0) / size, (b[3] - y0) / size];
    wide = { mesh: mesh(v, ix), count: ix.length, place: [size, x0, y0], into, w: r.w, h: r.h, aspect: tallness };
    heights(3, r.H, r.w, r.h);
    tex(4, () => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); });
  }
  function build() {
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    for (const n of ['m', 'hs', 'zones', 'size', 'band', 'aspect', 'base', 'zoom', 'dpr', 'good', 'place', 'relief', 'wide', 'fly', 'here', 'closed', 'boxA', 'boxB']) U[n] = gl.getUniformLocation(prog, n);
    const nx = innerWidth < 700 ? 300 : 560, ny = Math.round(nx * aspect), v = [], ix = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = i / nx, y = j / ny * aspect; v.push(x, y, rise(height(x, y)), 0); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; ix.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1); }
    const wall = (k, f) => { for (let i = 0; i <= k; i++) { const [x, y] = f(i / k), a = v.length / 4; v.push(x, y, rise(height(x, y)), 1, x, y, BASE, 1); if (i < k) ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
    wall(nx, (t) => [t, 0]); wall(nx, (t) => [t, aspect]); wall(ny, (t) => [0, t * aspect]); wall(ny, (t) => [1, t * aspect]);
    block = mesh(v, ix); count = ix.length;
    heights(0, H, GW, GH);
    tex(1, () => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, zones); gl.generateMipmap(gl.TEXTURE_2D); });
    tex(2, () => { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, QW, QH, 0, gl.RED, gl.UNSIGNED_BYTE, Uint8Array.from(Q, (v) => v * 255)); gl.generateMipmap(gl.TEXTURE_2D); });
    gl.enable(gl.DEPTH_TEST); gl.uniform1i(U.good, 2); gl.uniform1f(U.base, BASE);
  }
  /* ---------- good ground ---------- */
  // Likely ground for a pot, apart from its depth: a gentle bottom, charted as sand or mud, near an eelgrass bed or a drop-off.
  // A guide from what crabbers and the state say Dungeness like. It is not made from catches.
  const QW = 512, QH = Math.round(512 * aspect), cellM = metres / QW;
  const far = ([x, y], [a, b]) => Math.hypot(x - a, y - b) * metres;
  let Q, EEL, EDGE, beds = [], stations = [];
  const slopeAt = (x, y) => { const e = 25 / metres; return Math.atan(Math.hypot(height(x + e, y) - height(x - e, y), height(x, y + e) - height(x, y - e)) * FT / 50) / rad; };
  const bedAt = (p) => { let best = null, d = 900; for (const b of beds) { const m = far(p, b.at); if (m < d) { d = m; best = b; } } return best && { kind: best.kind, soft: best.soft, m: d }; };
  /** Metres from every cell to the nearest marked one. */
  function reach(mask) {
    const d = Float32Array.from(mask, (v) => (v ? 0 : 1e6)), step = (i, j, c) => { if (d[j] + c < d[i]) d[i] = d[j] + c; };
    for (let y = 1; y < QH - 1; y++) for (let x = 1; x < QW - 1; x++) { const i = y * QW + x; step(i, i - 1, 1); step(i, i - QW, 1); step(i, i - QW - 1, 1.414); step(i, i - QW + 1, 1.414); }
    for (let y = QH - 2; y > 0; y--) for (let x = QW - 2; x > 0; x--) { const i = y * QW + x; step(i, i + 1, 1); step(i, i + QW, 1); step(i, i + QW + 1, 1.414); step(i, i + QW - 1, 1.414); }
    return d.map((v) => v * cellM);
  }
  const ramp = (v, a, b) => Math.max(0, Math.min(1, (v - a) / (b - a)));
  function weigh(more) {
    beds = more.bed.map(([lon, lat, kind]) => ({ at: ground(lat, lon), kind, soft: soft(kind) }));
    stations = more.now.map(([id, name, lon, lat]) => ({ id, name, at: ground(lat, lon) }));
    const g = Object.assign(document.createElement('canvas'), { width: QW, height: QH }).getContext('2d', { willReadFrequently: true });
    g.beginPath();
    for (const r of more.eel) { for (let i = 0; i < r.length; i += 2) { const [x, y] = ground(r[i + 1], r[i]); g[i ? 'lineTo' : 'moveTo'](x * QW, (1 - y / aspect) * QH); } g.closePath(); }
    g.fill(); g.lineWidth = 1; g.stroke();
    const px = g.getImageData(0, 0, QW, QH).data, at = (i) => [(i % QW + 0.5) / QW, (1 - (Math.floor(i / QW) + 0.5) / QH) * aspect];
    const steep = new Float32Array(QW * QH), deep = new Float32Array(QW * QH);
    for (let i = 0; i < steep.length; i++) { const [x, y] = at(i); deep[i] = -height(x, y); if (deep[i] > 0 && deep[i] < 320) steep[i] = slopeAt(x, y); }
    EEL = reach(steep.map((_, i) => (px[i * 4 + 3] > 90 ? 1 : 0)));
    EDGE = reach(steep.map((v, i) => (v > 9 && deep[i] > 15 ? 1 : 0)));
    // Each cell takes its bottom from the nearest charted sample, looked up in coarse blocks so it stays quick
    const N = 4, bw = Math.ceil(QW / N), block = new Float32Array(bw * Math.ceil(QH / N)).fill(-1);
    Q = new Float32Array(QW * QH);
    for (let i = 0; i < Q.length; i++) {
      if (!(deep[i] > 0 && deep[i] < 320)) continue;
      const gentle = 1 - ramp(steep[i], 3.5, 8), near = Math.max(1 - ramp(EEL[i], 350, 700), 1 - ramp(EDGE[i], 150, 350));
      if (gentle * near < 0.3) continue;
      const k = Math.floor(Math.floor(i / QW) / N) * bw + Math.floor((i % QW) / N);
      if (block[k] < 0) { const b = bedAt(at(i)); block[k] = b ? b.soft : 0; }
      Q[i] = gentle * near * block[k];
    }
  }
  const cellAt = ([x, y]) => clamp(Math.floor((1 - y / aspect) * QH), 0, QH - 1) * QW + clamp(Math.floor(x * QW), 0, QW - 1);
  /** What makes a spot good or not, in words. It is only good where the shading is and every reason holds. */
  function judge(p) {
    const i = cellAt(p), s = slopeAt(...p), b = bedAt(p);
    const about = (m) => { const f = m / FT; return f < 950 ? Math.max(50, Math.round(f / 50) * 50) + ' ft' : (f / 5280).toFixed(1) + ' mi'; };
    const says = [
      s < 5.75 ? [true, 'Gentle bottom'] : [false, s < 9 ? 'Sloping bottom' : 'Steep, a pot may tumble'],
      b ? [b.soft >= 0.5, b.kind[0].toUpperCase() + b.kind.slice(1) + ', charted ' + about(b.m) + ' away'] : [false, 'No bottom sample nearby'],
      EEL[i] < 60 ? [true, 'Mapped eelgrass here: set just outside it'] : EEL[i] < 525 ? [true, 'Eelgrass ' + about(EEL[i]) + ' away'] : EDGE[i] < 250 ? [true, 'Drop-off ' + about(EDGE[i]) + ' away'] : [false, 'No eelgrass or drop-off mapped nearby']
    ];
    return { good: Q[i] >= 0.5 && says.every((x) => x[0]), says };
  }
  let slackFor = 0;
  async function slack(p) {
    const mine = ++slackFor, s = stations.map((x) => ({ id: x.id, m: far(p, x.at) })).sort((a, b) => a.m - b.m)[0];
    if (!s || s.m > 8000) return;
    const day = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }).replace(/-/g, '');
    try {
      const r = await json('https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=' + s.id + '&product=currents_predictions&begin_date=' + day(0) + '&end_date=' + day(1) + '&interval=MAX_SLACK&units=english&time_zone=lst_ldt&format=json');
      const clock = new Date().toLocaleString('sv-SE', { timeZone: 'America/Los_Angeles' }).slice(0, 16), next = r.current_predictions.cp.find((c) => c.Type === 'slack' && c.Time > clock), el = $('slack');
      if (mine !== slackFor || !next || !el) return;
      const [hh, mm] = next.Time.slice(11).split(':').map(Number);
      el.textContent = 'Next slack ' + (hh % 12 || 12) + ':' + String(mm).padStart(2, '0') + (hh < 12 ? ' am' : ' pm') + (next.Time.slice(0, 10) === clock.slice(0, 10) ? '' : ' tomorrow') + ', ' + (s.m / 1609).toFixed(1) + ' mi from here.';
    } catch (e) { /* the card is fine without it */ }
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
    if (!canvas.isConnected || !canvas.clientWidth || over) return;   // put away while a frame was pending
    camera();
    const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(W * dpr), h = Math.round(Ht * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0.961, 0.941, 0.902, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(U.m, false, mvp); gl.uniform2f(U.band, band[0], band[1]); gl.uniform1f(U.zoom, view.zoom); gl.uniform1f(U.dpr, dpr);
    const own = [0, 0, 1, aspect], paint = (a, n, hs, zn, w, h, asp, place, A, B, isWide) => {
      gl.bindVertexArray(a); gl.uniform1i(U.hs, hs); gl.uniform1i(U.zones, zn); gl.uniform2f(U.size, w, h); gl.uniform1f(U.aspect, asp); gl.uniform3f(U.place, ...place);
      gl.uniform4f(U.boxA, ...A); gl.uniform4f(U.boxB, ...B); gl.uniform1f(U.wide, isWide); gl.uniform1f(U.relief, isWide ? w / (place[0] * GW) : 1);
      gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, 0);
    };
    gl.uniform1f(U.fly, fly); gl.uniform1f(U.closed, veil); gl.uniform1f(U.here, 1);
    paint(block, count, 0, 1, GW, GH, aspect, [1, 0, 0], own, boxB, 0);
    if (wide && shown > 0) { gl.uniform1f(U.here, shown); paint(wide.mesh, wide.count, 3, 4, wide.w, wide.h, wide.aspect, wide.place, wide.into(own), wide.into(boxB), 1); }
    $('north').style.transform = 'rotate(' + view.turn + 'deg)';
    if (leaving) return;
    const taken = [...signpost(), ...controls];   // a name that would land on the signpost, the pot or a name already placed waits until you zoom in
    if (pot) { const low = rise(height(...pot)), a = project([...pot, low]), b = project([...pot, Math.max(0, low)]); taken.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 10, 30, Math.abs(a[1] - b[1]) / 2 + 44]); }
    for (const s of signs) {
      if (view.zoom < s.from) { s.el.hidden = true; continue; }
      put(s.el, s.at);
      if (s.el.hidden) continue;
      const [x, y] = project([s.at[0], s.at[1], rise(height(...s.at))]), w = s.half || (s.half = s.el.firstChild.offsetWidth / 2 + 3);
      if (s.tier && (x < w + 4 || x > W - w - 4 || y < 13 || y > Ht - 13)) { s.el.hidden = true; continue; }   // no half names at the edge
      if (taken.some((t) => Math.abs(t[0] - x) < t[2] + w + (s.tier ? 22 : 0) && Math.abs(t[1] - y) < (t[3] || 19) + (s.tier ? 16 : 0))) s.el.hidden = true; else taken.push([x, y, w]);
    }
    if (pot) buoy();
  }
  // The signpost stands where this block ends, on the side of the rest of the area, and never leaves the frame
  function signpost() {
    const el = $('seas').firstElementChild, box = rest && list[rest] && list[rest].box;
    if (!el || !box) return [];
    const mid = ground((box[1] + box[3]) / 2, (box[0] + box[2]) / 2), c = [0.5, aspect / 2], d = [mid[0] - c[0], mid[1] - c[1]], k = 0.5 / Math.max(Math.abs(d[0]), Math.abs(d[1]) / aspect);
    const a = project([...c, 0]), b = project([c[0] + d[0] * k, c[1] + d[1] * k, 0]), w = el.offsetWidth / 2, h = el.offsetHeight / 2;
    const x = clamp(b[0], w + 12, W - w - 12), y = clamp(b[1], x > W - w - 84 ? 160 : x < w + 170 ? 62 + h : h + 12, Ht - h - (x > W - w - 62 ? 60 : 14));
    el.style.transform = 'translate(' + (x - w).toFixed(1) + 'px,' + (y - h).toFixed(1) + 'px)';
    el.lastElementChild.style.transform = 'rotate(' + Math.atan2(b[1] - a[1], b[0] - a[0]).toFixed(2) + 'rad)';
    return [[x, y, w + 3, h + 11]];
  }
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list) => { const h = []; for (const q of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
    return half(p).concat(half(p.reverse()));
  }
  // The marked spot: a red and white crab pot buoy floating upright, and a clear column from it down to the exact place on the seafloor.
  // Built from real circles in the scene, so it tilts with the view; always the same size on screen.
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
  // Where the buttons are, as [x, y, half width, half height plus half a name], so no name hides under one
  let controls = [];
  const findControls = () => { const o = canvas.getBoundingClientRect(); controls = [...document.querySelectorAll('#flip, .tools button, #help summary, #shut, #spot:not(:empty)')].map((e) => e.getBoundingClientRect()).filter((b) => b.width).map((b) => [b.left - o.left + b.width / 2, b.top - o.top + b.height / 2, b.width / 2 + 3, b.height / 2 + 11]); };
  const sign = (name, lat, lon, tier) => {
    const el = document.createElement('div'), at = ground(lat, lon); el.className = tier ? 'sign small' : 'sign';
    el.append(Object.assign(document.createElement('span'), { textContent: name })); el.hidden = true; $('over').append(el);
    return { el, at, tier, from: [0, 1.35, 2, 3][tier] };   // from: how far in you must be to see it
  };
  const signs = PLACES.map(([name, lat, lon]) => sign(name, lat, lon, 0));
  // Official names (data/names) that come up as you zoom in, in order of importance; only those by the water
  function moreSigns(list) {
    const deg = (E0 - W0) * 82000;   // the block's width in yards, near enough
    for (const [name, lat, lon, tier] of list) {
      const [x, y] = ground(lat, lon), by = (yards) => { for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6, X = x + Math.cos(a) * yards / deg, Y = y + Math.sin(a) * yards / deg; if (X > 0 && X < 1 && Y > 0 && Y < aspect && height(X, Y) < -3) return true; } return false; };
      if (x > 0.01 && x < 0.99 && y > 0.01 && y < aspect - 0.01 && (height(x, y) < -3 || by(250) || by(600) || by(1100))) signs.push(sign(name, lat, lon, tier));
    }
  }

  /* ---------- reading depths ---------- */
  let pot = null;
  const shutAt = ([x, y]) => zones.getContext('2d').getImageData(Math.min(1023, Math.floor(x * 1024)), Math.min(zones.height - 1, Math.floor((1 - y / aspect) * zones.height)), 1, 1).data[0] > 128;
  const words = (h) => (h > 0 ? (h > 13 ? 'Land' : 'Beach, bare at low tide') : Math.round(-h) + ' ft deep');
  function read(px, py, keep) {
    const p = pick(px, py), tip = $('depth');
    if (!p) { tip.hidden = true; return; }
    const h = height(...p);
    if (!keep) { tip.hidden = false; tip.textContent = words(h); tip.style.left = Math.min(W - tip.offsetWidth - 6, px + 14) + 'px'; tip.style.top = Math.max(6, py - 34) + 'px'; return; }
    pot = p; $('pot').removeAttribute('hidden');
    card(); findControls(); ask();
  }
  function card() {
    const p = pot, h = height(...p);
    const [lat, lon] = latlon(...p), wet = h <= 0, fits = wet && -h >= band[0] && -h <= band[1], shut = wet && shutAt(p), what = fits && judge(p), high = AREA.high - h;
    $('spot').innerHTML = '<div class="sp"><p class="id"><span>' + lat.toFixed(4) + 'N ' + Math.abs(lon).toFixed(4) + 'W</span></p><p class="name">' + words(h) + '</p><p class="status">' +
      (!wet ? '' : shut && closures ? 'Closed to crabbing' : (!fits ? 'Outside your pot depths' : what.good ? '<i class="pin open"></i>Good ground' : 'In your pot depths') + (shut ? ', closed now' : '')) + '</p>' +
      (fits && !(shut && closures) ? '<ul class="why">' + what.says.map(([ok, t]) => '<li class="' + (ok ? 'yes' : 'no') + '">' + t + '</li>').join('') + '</ul>' : '') +
      (wet ? '<p class="st">' + Math.round(high) + ' ft at high tide' + (fits && !(shut && closures) ? '. Use at least ' + Math.ceil(high * 4 / 15) * 5 + ' ft of line' : '') + '.</p>' : '') + (fits && !shut ? '<p class="st" id="slack"></p>' : '') + '</div>';
    if (fits && !shut) slack(p); else slackFor++;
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
  const look = (at) => { const back = fly, t0 = performance.now(); leaving = false; glide(at ? lean(HOME, ground(...at), aspect) : HOME); if (back) (function un(t) { fly = back * Math.max(0, 1 - (t - t0) / 500); ask(); if (fly) requestAnimationFrame(un); })(t0); };
  // Off to another seafloor: the camera goes to where that one's own drawing will open, seen in this block's units, so one can take over from the other
  let leaving = false, over = false;
  function flight(id, near) {
    const box = list[id].box, b = boxOf(box), size = b[2] - b[0], asp = (b[3] - b[1]) / size, home = homeOf(asp);
    const inB = ([x, y]) => [(x - b[0]) / size, (y - b[1]) / size], v = near ? lean(home, inB(ground(...near)), asp) : home;
    const to = { turn: v.turn, tilt: v.tilt, x: b[0] + v.x * size, y: b[1] + v.y * size, zoom: span() / (spanAt(home.turn, home.tilt, asp) * size) * v.zoom };
    const from = Object.assign({}, view), t0 = performance.now(), go = ++gliding, trip = Math.hypot(to.x - from.x, to.y - from.y), rise2 = Math.min(0.5, trip * 0.16);
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(2200, 1100 + trip * 250);
    from.turn = ((from.turn - to.turn + 540) % 360 + 360) % 360 - 180 + to.turn;
    leaving = true; boxB = b;
    return new Promise((done) => (function step(t) {
      if (go !== gliding || over) return done();
      const k = clamp((t - t0) / ms, 0, 1), s = k * k * k * (k * (k * 6 - 15) + 10);
      for (const n of ['turn', 'tilt', 'x', 'y']) view[n] = from[n] + (to[n] - from[n]) * s;
      view.zoom = Math.exp(Math.log(from.zoom) + Math.log(to.zoom / from.zoom) * s) * (1 - rise2 * Math.sin(Math.PI * s));   // a longer trip climbs higher
      fly = s; ask();
      if (k < 1) requestAnimationFrame(step); else requestAnimationFrame(() => done());
    })(t0));
  }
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
  const [, geo, cfg, more, names] = await Promise.all([image.decode(), json('data/crab-areas.geojson'), json('data/crab-seasons.json'), json('data/ground/' + ID + '.json').catch(() => ({ bed: [], eel: [], now: [] })), json('data/names/' + ID + '.json').catch(() => [])]);
  await landed;   // the heavy work waits until the camera has arrived
  const region = landed && await around().catch(() => null);
  if (!current()) return;
  GW = image.naturalWidth; GH = image.naturalHeight; H = new Float32Array(GW * GH);
  const c = document.createElement('canvas'); c.width = GW; c.height = GH;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0);
  const d = g.getImageData(0, 0, GW, GH).data;
  for (let i = 0; i < H.length; i++) H[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 5 + (AREA.zero || -1000);
  BASE = rise(H.reduce((a, b) => Math.min(a, b)) - 90);
  drawZones(geo, cfg); weigh(more); moreSigns(names); build();
  if (region) { surround(region); shown = 1; }
  const watch = new ResizeObserver(() => { findControls(); ask(); }); findControls();
  // Is any of this water closed? Without that there's nothing to switch
  const px = zones.getContext('2d').getImageData(0, 0, zones.width, zones.height).data;
  let any = false;
  for (let y = 4; y < zones.height && !any; y += 8) for (let x = 4; x < 1024; x += 8) if (px[(y * 1024 + x) * 4] > 128 && height((x + 0.5) / 1024, (1 - (y + 0.5) / zones.height) * aspect) < 0) { any = true; break; }
  $('shut').hidden = !any; tell();
  function unveil() {
    const from = veil, to = closures ? 1 : 0, t0 = performance.now();
    (function step(t) { const k = clamp((t - t0) / 250, 0, 1); veil = from + (to - from) * k; ask(); if (k < 1 && !over) requestAnimationFrame(step); })(t0);
    if (pot) card();
  }
  now = { id: ID, unveil, toward(x) { rest = x; ask(); }, Q: () => Q, QW, QH, aspect, shutAt, look, view, pick, height, latlon, project, end() { over = true; gliding++; watch.disconnect(); const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }, canvas, floor: (x, y) => latlon(...floorAt(x, y)), fly: flight, ready: () => !!wide && !over };
  if (near) Object.assign(view, lean(HOME, ground(...near), aspect));
  draw();
  $('sea-wait').hidden = true; shine(false);
  // The first seafloor shows at once, and its surroundings fade in when they come
  if (!region) around().then((r) => { if (over) return; surround(r); const t0 = performance.now(); (function up(t) { shown = clamp((t - t0) / 500, 0, 1); ask(); if (shown < 1 && !over) requestAnimationFrame(up); })(t0); }).catch(() => {});
  watch.observe(canvas);
  }
  window.Seafloor = { open, close() { turn++; close(); }, none, get now() { return now; } };
})();
