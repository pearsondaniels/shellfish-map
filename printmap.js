/* The engraved map: a Leaflet layer that draws water, relief and shoreline in green ink with watercolor washes, from real elevation and
   bathymetry (Terrarium tiles, AWS Open Data). System: specimen-archive.
   Contours are vectors, so they stay crisp when the terrain is scaled up past its finest useful level.
   Up to zoom 10 the depth and land were drawn ahead of time (scripts/bake-map.mjs, images/map/): run it again after changing how they look.
   Closer in, or far outside Washington, they are drawn here from the elevation. */
(function () {
  'use strict';
  const INK = '#2E4A2E', PAPER = '#F5F0E6';
  const BANDS = [-91, -30, -9];   // 300, 100 and 30 ft
  const WASH = ['#9CC8CD', '#B2D5D8', '#C6E0DF', '#D9EAE5'], SHUT = '#F3D3C2';   // deepest water first; closed areas
  const HEIGHTS = [150, 450, 900, 1500, 2100];
  const T = 256, PAD = 14, SIZE = 512;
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

    /** Ink a heavier line around one area's water (its rings), or null for none. Repaints the tiles on show from what they already hold. */
    choose(rings) {
      if (rings === this._chosen) return this;
      const near = (c) => [this._chosen, rings].some((r) => r && touches(r, c.at));
      const redo = Object.values(this._tiles || {}).map((t) => t.el).filter((c) => c.paint && near(c));
      this._chosen = rings;
      redo.forEach((c) => c.paint());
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
      const live = () => grid(coords).then((v) => (c.gone ? null : turn(() => vectors(blur(blur(v, 1), 1), coords))));
      const ready = isBaked(coords) ? Promise.all([plain ? null : picture('depth', coords), picture('land', coords)]).then(pictures).catch(live) : live();
      ready
        .then((parts) => {
          if (c.gone) return;
          c.at = coords;
          c.paint = () => { compose(c, parts, coords, dpr, areas, plain); if (areas && this._chosen && touches(this._chosen, coords)) emphasize(c, parts, coords, dpr, this._chosen); };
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
  const kept = new Map();   // so going back to a tab needs no second look at the network
  function picture(kind, { z, x, y }) {
    const src = 'images/map/' + kind + '/' + z + '-' + x + '-' + y + '.webp';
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

  // For the bake script: the tiles to draw, and one tile's two pictures
  L.PrintMap.list = () => [6, 7, 8, 9, 10].flatMap((z) => { const [a, b, c, d] = range(z), out = []; for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) out.push({ z, x, y }); return out; });
  L.PrintMap.bake = async (coords) => {
    const parts = vectors(blur(blur(await grid(coords), 1), 1), coords);
    return ['depth', 'land'].map((k) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = SIZE * 2; g.scale(2, 2); parts[k](g); return c; });
  };

  /** Depth tints, and land with its relief and shoreline (clear where there is water), as two functions that paint them. */
  function vectors(v, coords) {
    const G = Math.sqrt(v.length), K = SIZE / (G - 2 * PAD), contour = d3.contours().size([G, G]).smooth(true), made = new Map();
    // Specks under 9 px are noise in the data at this scale
    const visible = (ring) => {
      if (coords.z > 11) return true;
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
      for (const [x, y] of ring) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); }
      return Math.max(b - a, d - c) * K > 9;
    };
    const shape = (t) => { if (!made.has(t)) made.set(t, contour.contour(v, t).coordinates.filter((poly) => visible(poly[0])).map((poly) => poly.filter(visible))); return made.get(t); };
    const trace = (g, polys) => {
      g.beginPath();
      for (const poly of polys) for (const ring of poly) {
        ring.forEach(([x, y], i) => { const X = (x - PAD) * K, Y = (y - PAD) * K; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
        g.closePath();
      }
    };
    return {
      depth(g) {
        g.fillStyle = WASH[0]; g.fillRect(0, 0, SIZE, SIZE);
        BANDS.forEach((t, i) => { trace(g, shape(t)); g.fillStyle = WASH[i + 1]; g.fill('evenodd'); });
      },
      // Land is bare paper with fine relief lines, inside a firm shoreline
      land(g) {
        g.lineJoin = 'round'; g.strokeStyle = INK;
        trace(g, shape(0)); g.fillStyle = PAPER; g.fill();
        g.lineWidth = 0.5; g.globalAlpha = 0.6;
        for (const t of HEIGHTS) if (t !== 150 || coords.z > 8) { trace(g, shape(t)); g.stroke(); }
        g.globalAlpha = 1;
        trace(g, shape(0)); g.lineWidth = 1.4; g.stroke();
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
  let water, line2;
  function emphasize(c, parts, coords, dpr, rings) {
    water = water || sheet(); line2 = line2 || sheet();
    for (const s of [water, line2]) { s.width = c.width; s.height = c.height; }   // this also clears them
    const w = water.getContext('2d'), l = line2.getContext('2d'), { X, Y } = onTile(coords), wide = 2.2 * dpr;
    w.scale(dpr, dpr);
    w.beginPath();
    for (const ring of rings) { ring.forEach(([lon, lat], i) => (i ? w.lineTo(X(lon), Y(lat)) : w.moveTo(X(lon), Y(lat)))); w.closePath(); }
    w.fillStyle = INK; w.fill('evenodd');
    // Take the land away as one flat picture
    const land = sheet(), g = land.getContext('2d');
    land.width = c.width; land.height = c.height; g.scale(dpr, dpr); parts.land(g);
    w.setTransform(1, 0, 0, 1, 0, 0); w.globalCompositeOperation = 'destination-out'; w.drawImage(land, 0, 0);
    for (let i = 0; i < 16; i++) l.drawImage(water, Math.cos(i * Math.PI / 8) * wide, Math.sin(i * Math.PI / 8) * wide);
    l.globalCompositeOperation = 'destination-out'; l.drawImage(water, 0, 0);
    const out = c.getContext('2d');
    out.setTransform(1, 0, 0, 1, 0, 0); out.drawImage(line2, 0, 0);
  }

  function compose(c, parts, coords, dpr, areas, plain) {
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    const clipped = (path, paint) => { g.save(); path(); g.clip('evenodd'); paint(); g.restore(); };
    g.scale(dpr, dpr);
    g.lineJoin = 'round';
    g.strokeStyle = INK;
    g.fillStyle = PAPER; g.fillRect(0, 0, SIZE, SIZE);

    // 1. Water: a flat wash, or on the maps where depth helps, a few soft tints that darken as it deepens
    const water = () => { if (plain) { g.fillStyle = WASH[2]; g.fillRect(0, 0, SIZE, SIZE); } else parts.depth(g); };

    // 2. On the crab view only open areas are blue. Closed ones are hatched, everything else is left blank.
    if (!areas) water();
    else {
      const { X, Y } = onTile(coords);
      const outline = (list) => { g.beginPath(); for (const a of list) for (const ring of a.rings) { ring.forEach(([lon, lat], i) => (i ? g.lineTo(X(lon), Y(lat)) : g.moveTo(X(lon), Y(lat)))); g.closePath(); } };
      clipped(() => outline(areas.filter((a) => !a.closed)), water);
      clipped(() => outline(areas.filter((a) => a.closed)), () => {
        g.fillStyle = SHUT; g.fillRect(0, 0, SIZE, SIZE);
        g.beginPath();
        for (let d = -SIZE; d < SIZE; d += 8) { g.moveTo(d, SIZE); g.lineTo(d + SIZE, 0); }
        g.lineWidth = 0.6; g.stroke();
      });
      // Only the straight lines drawn across water; the coast already has its own line.
      g.lineWidth = 1.5;
      g.beginPath();
      for (const a of areas) for (const ring of a.rings) for (let i = 1; i < ring.length; i++) {
        const p = ring[i - 1], q = ring[i];
        if (Math.hypot((p[0] - q[0]) * 0.67, p[1] - q[1]) < 0.018) continue;
        g.moveTo(X(p[0]), Y(p[1])); g.lineTo(X(q[0]), Y(q[1]));
      }
      g.stroke();
    }

    // 3. Land goes over it all
    parts.land(g);
  }
})();
