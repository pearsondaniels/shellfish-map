/* The engraved map: a Leaflet layer that draws water, relief and shoreline in green ink with watercolor washes, from real elevation and
   bathymetry (Terrarium tiles, AWS Open Data). System: specimen-archive.
   Contours are vectors, so they stay crisp when the terrain is scaled up past its finest useful level.
   Up to zoom 10 the depth and land were drawn ahead of time (scripts/bake-map.mjs, images/map/): run it again after changing how they look.
   Closer in, or far outside Washington, they are drawn here from the elevation, with the shoreline from images/map/coast (scripts/coast.js). */
(function () {
  'use strict';
  const INK = '#2E4A2E', PAPER = '#F5F0E6';
  const BANDS = [-91, -30, -9];   // 300, 100 and 30 ft
  const WASH = ['#9CC8CD', '#B2D5D8', '#C6E0DF', '#D9EAE5'], SHUT = '#F3D3C2', FADE = 0.6;   // deepest water first; closed areas
  const LAND = [242, 235, 214], SHADE = [176, 184, 134], PEAK = [250, 247, 236];
  const T = 256, PAD = 30, SIZE = 512;
  const FINEST = 10;   // beyond this the source has no real Puget Sound depths, only blocky artifacts, so scale up instead
  const SRC = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';

  /* ---------- terrain ---------- */
  const cache = new Map();
  function terrain(z, x, y) {
    const n = 2 ** z;
    if (y < 0 || y >= n) return Promise.resolve(null);
    x = ((x % n) + n) % n;
    const key = z + '/' + x + '/' + y;
    if (cache.has(key)) return cache.get(key);
    const load = (attempt) => new Promise((ok, bad) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = T;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, T, T).data, out = new Float32Array(T * T);
        for (let i = 0; i < T * T; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        ok(out);
      };
      im.onerror = () => (attempt < 3 ? setTimeout(() => load(attempt + 1).then(ok, bad), 400 * attempt) : bad(new Error('terrain ' + key)));
      im.src = SRC + key + '.png' + (attempt > 1 ? '?r=' + attempt : '');
    });
    const p = load(1).then((d) => patch(d, z, x, y));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 160) cache.delete(cache.keys().next().value);
    return p;
  }

  // Closer than zoom 8 the source has holes in the Strait, filled with exact zeros: borrow those cells from zoom 8.
  async function patch(d, z, x, y) {
    if (z <= 8) return d;
    let holes = 0;
    for (let i = 0; i < d.length; i++) if (d[i] === 0) holes++;
    if (holes < 400) return d;
    const k = 2 ** (z - 8), px = Math.floor(x / k), py = Math.floor(y / k), wide = await terrain(8, px, py), at = (v) => Math.min(T - 1.001, Math.max(0, v));
    for (let r = 0; r < T; r++) for (let c = 0; c < T; c++) {
      if (d[r * T + c] !== 0) continue;
      const X = at(((x - px * k) * T + c + 0.5) / k - 0.5), Y = at(((y - py * k) * T + r + 0.5) / k - 0.5), i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j, q = j * T + i;
      d[r * T + c] = (wide[q] * (1 - u) + wide[q + 1] * u) * (1 - v) + (wide[q + T] * (1 - u) + wide[q + T + 1] * u) * v;
    }
    return d;
  }

  // The samples under one 512 px map tile, plus a margin so blurring and lines meet across tile edges.
  async function grid(coords) {
    const z = Math.min(coords.z, FINEST), n = SIZE >> (coords.z - z), G = n + 2 * PAD;
    const x0 = coords.x * n - PAD, y0 = coords.y * n - PAD, tiles = new Map(), jobs = [];
    for (let y = Math.floor(y0 / T); y <= Math.floor((y0 + G - 1) / T); y++)
      for (let x = Math.floor(x0 / T); x <= Math.floor((x0 + G - 1) / T); x++) jobs.push(terrain(z, x, y).then((d) => tiles.set(x + '/' + y, d)));
    await Promise.all(jobs);
    const out = new Float32Array(G * G);
    for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) {
      const X = x0 + c, Y = y0 + r, tx = Math.floor(X / T), ty = Math.floor(Y / T), d = tiles.get(tx + '/' + ty);
      out[r * G + c] = d ? d[(Y - ty * T) * T + X - tx * T] : 0;
    }
    return out;
  }

  function blur(src, r) {
    const G = Math.sqrt(src.length), tmp = new Float32Array(G * G), out = new Float32Array(G * G), at = (v) => Math.min(G - 1, Math.max(0, v)), w = 2 * r + 1;
    for (let y = 0; y < G; y++) {
      let s = 0;
      for (let x = -r; x <= r; x++) s += src[y * G + at(x)];
      for (let x = 0; x < G; x++) { tmp[y * G + x] = s / w; s += src[y * G + at(x + r + 1)] - src[y * G + at(x - r)]; }
    }
    for (let x = 0; x < G; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[at(y) * G + x];
      for (let y = 0; y < G; y++) { out[y * G + x] = s / w; s += tmp[at(y + r + 1) * G + x] - tmp[at(y - r) * G + x]; }
    }
    return out;
  }

  /* ---------- layer ---------- */
  L.PrintMap = L.GridLayer.extend({
    options: { tileSize: SIZE, minZoom: 6, maxZoom: 15, keepBuffer: 1, updateWhenZooming: true, attribution: 'Depth and terrain: <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>' },

    /** areas: [{ rings: [[[lon, lat], …], …], closed: bool }], or null. plain: one flat blue instead of depth tints. */
    setAreas(areas, plain) {
      if (areas === this._areas && !!plain === !!this._plain) return this;
      this._areas = areas; this._plain = !!plain;
      // Not redraw(): in Leaflet 1.9 that uses the unrounded zoom, which has no tiles at in-between zooms.
      if (this._map) { this._removeAllTiles(); this._update(); }
      return this;
    },

    /** Ink a heavier line around one area's water (its rings) and fade the other areas, or null for none. Repaints the tiles on show from what they already hold. */
    choose(rings) {
      if (rings === this._chosen) return this;
      const redo = Object.values(this._tiles || {}).map((t) => t.el).filter((c) => c.paint);
      this._chosen = rings;
      redo.forEach((c) => c.paint());
      return this;
    },

    /** The same, fainter, for the area under the mouse. */
    hint(rings) {
      if (rings === (this._hint || null)) return this;
      const was = this._hint, all = Object.values(this._tiles || {}).map((t) => t.el).filter((c) => c.paint);
      this._hint = rings;
      all.filter((c) => [was, rings].some((r) => r && touches(r, c.at))).forEach((c) => c.paint());
      return this;
    },

    onAdd(map) {
      this.on('tileunload', (e) => { e.tile.gone = true; });   // don't spend time on a tile that already left
      return L.GridLayer.prototype.onAdd.call(this, map);
    },

    /** Fetch the pictures a view will need before it is opened: a screen of size (pixels) around the middle of bounds. */
    warm(bounds, z, kinds, size) {
      const n = SIZE, mid = L.CRS.EPSG3857.latLngToPoint(bounds.getCenter(), z), half = size.multiplyBy(0.71), a = mid.subtract(half), b = mid.add(half);   // zoomed half a step out, a screen covers 1.41 of itself
      for (let x = Math.floor(a.x / n); x <= Math.floor(b.x / n); x++) for (let y = Math.floor(a.y / n); y <= Math.floor(b.y / n); y++)
        if (isBaked({ z, x, y })) for (const k of kinds) picture(k, { z, x, y }).catch(() => {});
    },

    createTile(coords, done) {
      const c = document.createElement('canvas'), dpr = Math.min((window.devicePixelRatio || 1) * 1.4, 2);   // spare pixels for in-between zooms
      c.width = c.height = Math.round(SIZE * dpr);
      const areas = this._areas, plain = this._plain;
      const live = () => Promise.all([grid(coords), shoreAt(coords)]).then(([v, sea]) => (c.gone ? null : turn(() => { const parts = vectors(blur(blur(v, 1), 1), coords, sea), once = sheet(), g = once.getContext('2d'); once.width = once.height = c.width; g.scale(dpr, dpr); parts.land(g); return { depth: parts.depth, land: (to) => to.drawImage(once, 0, 0, SIZE, SIZE) }; })));
      const ready = isBaked(coords) ? Promise.all([plain ? null : picture('depth', coords), picture('land', coords)]).then(pictures).catch(live) : live();
      ready
        .then((parts) => {
          if (c.gone) return;
          c.at = coords;
          c.paint = () => { compose(c, parts, coords, dpr, areas, plain, this._chosen); if (areas && this._chosen && touches(this._chosen, coords)) emphasize(c, parts, coords, dpr, this._chosen, 2.2); if (areas && this._hint && this._hint !== this._chosen && touches(this._hint, coords)) emphasize(c, parts, coords, dpr, this._hint, 1.3); };
          c.paint();
          done(null, c);
        })
        .catch((e) => { if (!c.gone) done(e, c); });
      return c;
    }
  });

  /* ---------- drawn ahead of time ---------- */
  // West, south, east, north: all the map can show when zoomed out, then only Washington's salt water
  const boxOf = (z) => (z <= 8 ? [-131, 44, -118, 50.5] : [-125.2, 45.9, -121.6, 49.2]);
  function range(z) {
    const n = 2 ** (z - 1), [w, s, e, t] = boxOf(z), X = (l) => Math.floor(((l + 180) / 360) * n);
    const Y = (l) => { const q = Math.sin((l * Math.PI) / 180); return Math.floor((0.5 - Math.log((1 + q) / (1 - q)) / (4 * Math.PI)) * n); };
    return [X(w), Y(t), X(e), Y(s)];
  }
  function isBaked({ z, x, y }) {
    if (z < 6 || z > 10 || L.PrintMap.live) return false;
    const [a, b, c, d] = range(z);
    return x >= a && x <= c && y >= b && y <= d;
  }
  const DRAWN = '8481bd3c';   // changes with the pictures (bake-map.mjs sets it), so a browser never mixes old and new ones
  const kept = new Map();   // so going back to a tab needs no second look at the network
  function picture(kind, { z, x, y }) {
    const src = 'images/map/' + kind + '/' + z + '-' + x + '-' + y + '.webp?v=' + DRAWN;
    if (kept.has(src)) return kept.get(src);
    const im = new Image();
    im.src = src;
    const p = im.decode().then(() => im);
    p.catch(() => kept.delete(src));
    kept.set(src, p);
    if (kept.size > 48) kept.delete(kept.keys().next().value);
    return p;
  }
  const pictures = ([depth, land]) => ({ depth: (g) => g.drawImage(depth, 0, 0, SIZE, SIZE), land: (g) => g.drawImage(land, 0, 0, SIZE, SIZE) });
  // One tile's contours at a time, with a pause between, so a finger on the map is never kept waiting for a whole screen of them
  let line = Promise.resolve();
  const turn = (work) => { const p = line.then(() => new Promise((ok) => setTimeout(ok))).then(work); line = p.catch(() => {}); return p; };

  // The shoreline under one tile drawn live: part of its zoom 10 parent's picture, where 128 is the shore and lighter is land.
  // Pictures are at zoom 11 scale with a margin of EDGE all round.
  const EDGE = 32;
  async function shoreAt(coords) {
    const up = coords.z - 10, parent = { z: 10, x: coords.x >> up, y: coords.y >> up };
    if (up < 1 || !isBaked(parent)) return null;
    const im = await picture('coast', parent).catch(() => null);
    if (!im) return null;
    const n = 1024 >> up, G = n + 2 * EDGE, g = Object.assign(document.createElement('canvas'), { width: G, height: G }).getContext('2d', { willReadFrequently: true });
    g.drawImage(im, -(coords.x - (parent.x << up)) * n, -(coords.y - (parent.y << up)) * n);
    const d = g.getImageData(0, 0, G, G).data;
    return { v: Float32Array.from({ length: G * G }, (_, i) => (d[i * 4] - 128) / 127), pad: EDGE };
  }

  L.PrintMap.waters = [];   // [{ rings }] for every crab area, open or not

  // For the bake script: the tiles to draw, and one tile's two pictures
  L.PrintMap.list = () => [6, 7, 8, 9, 10].flatMap((z) => { const [a, b, c, d] = range(z), out = []; for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) out.push({ z, x, y }); return out; });
  L.PrintMap.bake = async (coords) => {
    const v = blur(blur(await grid(coords), 1), 1), shore = (await window.Coast).under(coords, 1, EDGE), G = SIZE + 2 * PAD, S = SIZE + 2 * EDGE, near = (i) => Math.max(0, Math.min(G - 1, i - EDGE + PAD));
    shore.forEach((h, i) => { if (h !== h) shore[i] = Math.max(-1, Math.min(1, v[near(Math.floor(i / S)) * G + near(i % S)] / 3)); });   // far from Washington the terrain has to do
    const parts = vectors(v, coords, { v: shore, pad: EDGE });
    return ['depth', 'land'].map((k) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = SIZE * 2; g.scale(2, 2); parts[k](g); return c; });
  };
  L.PrintMap.bakeCoast = async ({ x, y }) => {
    const v = (await window.Coast).under({ z: 11, x: x * 2, y: y * 2 }, 1, EDGE, 1024), G = 1024 + 2 * EDGE, c = Object.assign(document.createElement('canvas'), { width: G, height: G }), g = c.getContext('2d'), im = g.createImageData(G, G);
    v.forEach((h, i) => { if (h !== h) h = 1; im.data.fill(Math.round(128 + h * 127), i * 4, i * 4 + 3); im.data[i * 4 + 3] = 255; });
    g.putImageData(im, 0, 0);
    return c;
  };

  /* ---------- hills and trees, as in the clam drawings ---------- */
  const FIRS = ['#9DBB84', '#86A872', '#B3C78E'], CROWNS = ['#EBD27C', '#D5D68E', '#EBC88E'];
  const chance = (a, b, c) => { let t = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x7F4A7C15, 0xC2B2AE35) ^ Math.imul(c + 11, 0x27D4EB2F); t = Math.imul(t ^ (t >>> 15), 0x2C1B3C6D); t = Math.imul(t ^ (t >>> 12), 0x297A2D39); return ((t ^ (t >>> 15)) >>> 0) / 4294967296; };
  const patchy = (x, y, salt) => { const a = Math.floor(x), b = Math.floor(y), e = (t) => t * t * (3 - 2 * t), u = e(x - a), v = e(y - b); return (chance(a, b, salt) * (1 - u) + chance(a + 1, b, salt) * u) * (1 - v) + (chance(a, b + 1, salt) * (1 - u) + chance(a + 1, b + 1, salt) * u) * v; };
  function fir(g, x, y, h, tint) {
    const w = h * 0.3, tier = (i) => y - h + h * 0.92 * i / 3;
    const side = (s) => [1, 2, 3].flatMap((i) => [[x + s * w * i / 3, tier(i)], [x + s * w * i / 6, tier(i) - h * 0.04]]);
    const run = (pts) => { g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); };
    run([[x, y - h], ...side(-1).slice(0, 5), ...side(1).slice(0, 5).reverse()]); g.fillStyle = tint; g.fill(); g.lineWidth = 0.45; g.stroke();
    run([[x, y - h], ...side(1).slice(0, 5), [x + w * 0.15, y - h * 0.08]]); g.fillStyle = INK; g.fill();
    g.beginPath(); g.moveTo(x, y - h * 0.1); g.lineTo(x, y + 0.8); g.lineWidth = 0.6; g.stroke();
  }
  function crown(g, x, y, r, tint) {
    const cy = y - r * 0.9;
    g.beginPath(); for (let a = 0; a < 6.28; a += 0.35) g.lineTo(x + Math.cos(a) * r * (1 + 0.16 * Math.abs(Math.sin(a * 3 + x))), cy + Math.sin(a) * r * 0.85 * (1 + 0.12 * Math.abs(Math.sin(a * 3 + x))));
    g.closePath(); g.fillStyle = tint; g.fill(); g.lineWidth = 0.45; g.stroke();
    g.beginPath(); g.arc(x, cy, r, -0.2, 1.8); g.arc(x - r * 0.25, cy - r * 0.2, r * 0.85, 1.5, 0.1, true); g.closePath(); g.fillStyle = INK; g.fill();
  }

  /** Depth tints, and land with its relief and shoreline (clear where there is water), as two functions that paint them. */
  function vectors(v, coords, sea) {
    const made = new Map();
    /** A field of numbers on a square grid as shapes on the tile: field, its margin, and how to read one point. */
    const field = (f, pad, name) => {
      const G = Math.sqrt(f.length), K = SIZE / (G - 2 * pad), contour = d3.contours().size([G, G]).smooth(true);
      // Specks under 9 px (5 on the surveyed shore) are noise at this scale
      const visible = (ring) => {
        if (coords.z > 11) return true;
        let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        for (const [x, y] of ring) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); }
        return Math.max(b - a, d - c) * K > (name ? 5 : 9);
      };
      const shape = (t) => { const k = name + t; if (!made.has(k)) made.set(k, contour.contour(f, t).coordinates.filter((poly) => visible(poly[0])).map((poly) => poly.filter(visible))); return made.get(k); };
      const trace = (g, t) => {
        g.beginPath();
        for (const poly of shape(t)) for (const ring of poly) {
          ring.forEach(([x, y], i) => { const X = (x - pad) * K, Y = (y - pad) * K; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
          g.closePath();
        }
      };
      const at = (X, Y) => { const x = Math.max(0, Math.min(G - 1.01, X / K + pad - 0.5)), y = Math.max(0, Math.min(G - 1.01, Y / K + pad - 0.5)), a = Math.floor(x), b = Math.floor(y), u = x - a, w = y - b, q = b * G + a; return (f[q] * (1 - u) + f[q + 1] * u) * (1 - w) + (f[q + G] * (1 - u) + f[q + G + 1] * u) * w; };
      return { trace, at };
    };
    const ground = field(v, PAD, ''), shore = sea ? field(sea.v, sea.pad, 'shore') : ground, dry = sea ? 0.6 : 3;
    const inland = (x, y, r) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => shore.at(x + a, y + b) > dry);
    // Hills stand up from the page. Only their slopes are ruled; flat ground stays clean paper.
    const tall = 0.0145 * 1.4 ** Math.max(-2, Math.min(3, coords.z - 9)), lift = (x, y) => Math.min(28, Math.max(0, ground.at(x, y)) * tall);
    // The land's color: parchment, olive on slopes turned from the light (the northwest, as on the seafloor), pale on the high peaks.
    // Heights soften as you zoom out, so the light is raised to match.
    const tone = () => {
      const N = SIZE / 2, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), t = c.getContext('2d'), im = t.createImageData(N, N);
      const steep = 2.6 * 1.22 ** (9 - Math.min(12, coords.z)) / (156543 * 0.67 / 2 ** coords.z) / 6, mix = (a, b, k) => a + (b - a) * k, step = (v, a, b) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
      for (let j = 0, q = 0; j < N; j++) for (let i = 0; i < N; i++, q += 4) {
        const x = i * 2 + 1, y = j * 2 + 1, h = ground.at(x, y), a = (Math.max(0, ground.at(x - 3, y)) - Math.max(0, ground.at(x + 3, y))) * steep, b = (Math.max(0, ground.at(x, y + 3)) - Math.max(0, ground.at(x, y - 3))) * steep;
        const lit = (-0.55 * a + 0.6 * b + 0.72) / (Math.hypot(a, b, 1) * 1.087), dark = Math.max(0, Math.min(1, (0.64 - lit) * 1.5)), bright = Math.max(0, Math.min(1, (lit - 0.68) * 2.2)), high = step(h, 900, 1900);
        for (let k = 0; k < 3; k++) im.data[q + k] = mix(mix(mix(LAND[k], PEAK[k], high * 0.8), SHADE[k], dark * (1 - high * 0.35)), PEAK[k], bright * 0.6);
        im.data[q + 3] = 255;
      }
      t.putImageData(im, 0, 0);
      return c;
    };
    return {
      depth(g) {
        g.fillStyle = WASH[0]; g.fillRect(0, 0, SIZE, SIZE);
        BANDS.forEach((t, i) => { ground.trace(g, t); g.fillStyle = WASH[i + 1]; g.fill('evenodd'); });
      },
      // Land is a warm wash with engraved hills and trees, inside a firm shoreline
      land(g) {
        g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK;
        const wash = g.createPattern(tone(), 'no-repeat'); wash.setTransform(new DOMMatrix([2, 0, 0, 2, 0, 0]));
        shore.trace(g, 0); g.fillStyle = PAPER; g.fill(); g.fillStyle = wash; g.fill();
        g.save(); g.clip();
        const ox = coords.x * SIZE, oy = coords.y * SIZE, ROW = 7, COL = 8, small = coords.z < 8 ? 0.8 : 1, rows = new Map();
        // Every tree has its own place and the zoom it first shows at. Zooming in keeps them all and adds more between; zooming out only thins them.
        for (let l = 6; l <= coords.z; l++) {
          const s = 2 ** (coords.z - l), w = COL * s, h = ROW * s;
          for (let j = Math.floor((oy - 8) / h) - 1; j <= (oy + SIZE + 34) / h; j++) for (let i = Math.floor((ox - 12) / w) - 1; i <= (ox + SIZE + 12) / w; i++) {
            const luck = chance(i, j, l * 16);
            if (luck < 0.38) continue;
            // Groves keep most of their shape from one zoom to the next: each shares two of its three layers with the one before
            const wood = 0.4 * patchy(i / 7, j / 7, l) + 0.35 * patchy(i / 14, j / 14, l - 1) + 0.25 * patchy(i / 28, j / 28, l - 2);
            if (wood < 0.525) continue;
            const X = (i + 0.2 + 0.6 * chance(i, j, l * 16 + 1)) * w - ox, Y = (j + chance(i, j, l * 16 + 2)) * h - oy, row = Math.round((Y + oy) / ROW);
            if (X < -12 || X > SIZE + 12 || !inland(X, Y, 7)) continue;
            if (!rows.has(row)) rows.set(row, []);
            rows.get(row).push({ X, Y, luck, kind: chance(i, j, l * 16 + 5), size: chance(i, j, l * 16 + 6) });
          }
        }
        for (let j = Math.floor((oy - 4) / ROW); j <= (oy + SIZE + 28) / ROW; j++) {
          const y = j * ROW - oy, line = [];
          for (let x = -4; x <= SIZE + 4; x += 4) line.push([x, y - lift(x, y), lift(x, y)]);
          // The ground in front hides what is behind it
          g.beginPath(); g.moveTo(-4, y + 1); for (const [x, Y] of line) g.lineTo(x, Y); g.lineTo(SIZE + 4, y + 1); g.closePath(); g.fillStyle = wash; g.fill();
          g.beginPath();
          for (let i = 1; i < line.length; i++) { const p = line[i - 1], q = line[i]; if (Math.min(p[2], q[2]) > 2.4 && Math.abs(p[2] - q[2]) > 0.55 && inland(q[0], y, 3)) { g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); } }
          g.lineWidth = 0.5; g.globalAlpha = 0.5; g.stroke(); g.globalAlpha = 1;
          for (const { X, Y, luck, kind, size } of (rows.get(j) || []).sort((a, b) => a.Y - b.Y)) {
            const h = ground.at(X, Y), base = Y - lift(X, Y);
            if (h > 600) continue;   // the mountains stay bare, so their shape shows
            if (h > 120 || kind < 0.6) fir(g, X, base, (8 + 4 * size) * small, FIRS[Math.floor(luck * 97) % 3]); else crown(g, X, base, (2.5 + 1.3 * size) * small, CROWNS[Math.floor(luck * 97) % 3]);
          }
        }
        g.restore();
        // The bold shore belongs to the crab areas. Elsewhere, as in Canada, it is thin and pale.
        const seas = L.PrintMap.waters.filter((a) => touches(a.rings, coords)), all = !L.PrintMap.waters.length;
        shore.trace(g, 0); g.lineWidth = all ? 1.4 : 0.6; g.globalAlpha = all ? 1 : 0.5; g.stroke(); g.globalAlpha = 1;
        if (seas.length) {
          const s = sheet(), m = sheet(), k = g.getTransform().a, a = s.getContext('2d'), b = m.getContext('2d');
          s.width = s.height = m.width = m.height = Math.round(SIZE * k); a.scale(k, k); b.scale(k, k);
          a.strokeStyle = INK; a.lineJoin = 'round'; a.lineWidth = 1.4; shore.trace(a, 0); a.stroke();
          flood(b, seas, coords, 9);
          a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'destination-in'; a.drawImage(m, 0, 0);
          g.drawImage(s, 0, 0, SIZE, SIZE);
        }
      }
    };
  }

  // Longitude and latitude to pixels on one tile
  function onTile(coords) {
    const world = SIZE * 2 ** (coords.z - 1);
    return {
      X: (lon) => ((lon + 180) / 360) * world - coords.x * SIZE,
      Y: (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world - coords.y * SIZE; }
    };
  }
  function touches(rings, coords) {
    const { X, Y } = onTile(coords);
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const ring of rings) for (const [lon, lat] of ring) { a = Math.min(a, lon); b = Math.max(b, lon); c = Math.min(c, lat); d = Math.max(d, lat); }
    return X(b) > -4 && X(a) < SIZE + 4 && Y(c) > -4 && Y(d) < SIZE + 4;
  }

  // The chosen area: its water (the area less the drawn land), spread a little in every direction in ink, less the water itself.
  // That leaves a line just outside the drawn shore, so it follows every inlet and island.
  const sheet = () => document.createElement('canvas');
  // The state's area edges only roughly follow the shore. Reach half a kilometre past them on the coast, not where they cross open water;
  // the drawn land covers the rest.
  function flood(g, areas, coords, least = 0) {
    const { X, Y } = onTile(coords);
    g.beginPath();
    for (const a of areas) for (const ring of a.rings) { ring.forEach(([lon, lat], i) => (i ? g.lineTo(X(lon), Y(lat)) : g.moveTo(X(lon), Y(lat)))); g.closePath(); }
    g.fillStyle = g.strokeStyle = INK; g.fill('evenodd');
    g.beginPath();
    for (const a of areas) for (const ring of a.rings) for (let i = 1; i < ring.length; i++) { const p = ring[i - 1], q = ring[i]; if (crossing(p, q)) continue; g.moveTo(X(p[0]), Y(p[1])); g.lineTo(X(q[0]), Y(q[1])); }
    g.lineWidth = Math.max(least, 2 ** coords.z / 212); g.lineCap = 'butt'; g.stroke();
  }
  const crossing = (p, q) => Math.hypot((p[0] - q[0]) * 0.67, p[1] - q[1]) >= 0.018;   // a straight line drawn across water
  let water, line2;
  function emphasize(c, parts, coords, dpr, rings, px) {
    water = water || sheet(); line2 = line2 || sheet();
    for (const s of [water, line2]) { s.width = c.width; s.height = c.height; }   // this also clears them
    const w = water.getContext('2d'), l = line2.getContext('2d'), wide = px * dpr;
    w.scale(dpr, dpr);
    flood(w, [{ rings }], coords);
    // Take the land away as one flat picture
    const land = sheet(), g = land.getContext('2d');
    land.width = c.width; land.height = c.height; g.scale(dpr, dpr); parts.land(g);
    w.setTransform(1, 0, 0, 1, 0, 0); w.globalCompositeOperation = 'destination-out'; w.drawImage(land, 0, 0);
    for (let i = 0; i < 16; i++) l.drawImage(water, Math.cos(i * Math.PI / 8) * wide, Math.sin(i * Math.PI / 8) * wide);
    l.globalCompositeOperation = 'destination-out'; l.drawImage(water, 0, 0);
    if (rings.outer) {
      // Only the outer edge is heavy: take the line off the islands, and off anything well inside
      const { X, Y } = onTile(coords), reach = 2 ** coords.z / 212;
      const run = (g, list) => { g.beginPath(); for (const ring of list) { ring.forEach(([lon, lat], i) => (i ? g.lineTo(X(lon), Y(lat)) : g.moveTo(X(lon), Y(lat)))); g.closePath(); } };
      w.globalCompositeOperation = 'source-over'; w.clearRect(0, 0, c.width, c.height); w.scale(dpr, dpr); w.lineJoin = 'round';
      run(w, rings.outer); w.fill(); w.globalCompositeOperation = 'destination-out'; w.lineWidth = Math.max(18, reach * 3); w.stroke();
      l.drawImage(water, 0, 0);
      l.scale(dpr, dpr); l.lineJoin = 'round'; l.lineWidth = Math.max(9, reach); run(l, rings.islands); l.fill(); l.stroke();
    }
    const out = c.getContext('2d');
    out.setTransform(1, 0, 0, 1, 0, 0); out.drawImage(line2, 0, 0);
  }

  function compose(c, parts, coords, dpr, areas, plain, chosen) {
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.scale(dpr, dpr);
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.fillStyle = PAPER; g.fillRect(0, 0, SIZE, SIZE);

    // 1. Water: a flat wash, or on the maps where depth helps, a few soft tints that darken as it deepens
    const wet = (g) => { if (plain) { g.fillStyle = WASH[2]; g.fillRect(0, 0, SIZE, SIZE); } else parts.depth(g); };

    // 2. On the crab view only open areas are blue. Closed ones are hatched, everything else is left blank.
    if (!areas) wet(g);
    else {
      const { X, Y } = onTile(coords);
      const lay = (list, paint) => {   // paint, kept only where these areas are
        list = list.filter((a) => touches(a.rings, coords));
        if (!list.length) return;
        water = water || sheet(); line2 = line2 || sheet();
        for (const s of [water, line2]) { s.width = c.width; s.height = c.height; }
        const w = water.getContext('2d'), m = line2.getContext('2d');
        w.scale(dpr, dpr); m.scale(dpr, dpr); w.strokeStyle = INK;
        paint(w); flood(m, list, coords);
        w.setTransform(1, 0, 0, 1, 0, 0); w.globalCompositeOperation = 'destination-in'; w.drawImage(line2, 0, 0);
        g.drawImage(water, 0, 0, SIZE, SIZE);
      };
      lay(areas.filter((a) => a.closed), (g) => {
        g.fillStyle = SHUT; g.fillRect(0, 0, SIZE, SIZE);
        g.beginPath();
        for (let d = -SIZE; d < SIZE; d += 8) { g.moveTo(d, SIZE); g.lineTo(d + SIZE, 0); }
        g.lineWidth = 0.6; g.stroke();
      });
      lay(areas.filter((a) => !a.closed), wet);
      // Only the straight lines drawn across water; the coast already has its own line.
      g.lineWidth = 1.5;
      g.beginPath();
      for (const a of areas) for (const ring of a.rings) for (let i = 1; i < ring.length; i++) {
        const p = ring[i - 1], q = ring[i];
        if (!crossing(p, q)) continue;
        g.moveTo(X(p[0]), Y(p[1])); g.lineTo(X(q[0]), Y(q[1]));
      }
      g.stroke();
      // With one area chosen, the rest fade back so it keeps the only full color
      if (chosen) {
        water = water || sheet(); water.width = c.width; water.height = c.height;
        const w = water.getContext('2d');
        w.scale(dpr, dpr); w.fillStyle = PAPER; w.fillRect(0, 0, SIZE, SIZE);
        if (touches(chosen, coords)) { w.globalCompositeOperation = 'destination-out'; flood(w, [{ rings: chosen }], coords); }
        g.globalAlpha = FADE; g.drawImage(water, 0, 0, SIZE, SIZE); g.globalAlpha = 1;
      }
    }

    // 3. Land goes over it all
    parts.land(g);
  }
})();
