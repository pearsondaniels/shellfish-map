/* For bake-map.mjs only: one coastline for the whole map, better than the terrain tiles give.
   Where a NOAA seafloor is baked, its survey says what is land; elsewhere the terrain does. Lakes, rivers and diked fields count as land:
   inside Washington, water only counts if it is in a crab area or close to one.
   Values run from -1 (water) to 1 (land), with the shore at 0, on a grid of zoom 11 pixels. */
window.Coast = (async () => {
  const Z = 11, BOX = [-125.2, 45.9, -121.6, 49.2], full = 256 * 2 ** Z;
  const px = (l) => (l + 180) / 360 * full, py = (l) => { const s = Math.sin(l * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * full; };
  const lonAt = (x) => x / full * 360 - 180, my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)), latAt = (y) => (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * y / full))) - Math.PI / 2) * 180 / Math.PI;
  const x0 = Math.floor(px(BOX[0])), y0 = Math.floor(py(BOX[3])), W = Math.ceil(px(BOX[2])) - x0, H = Math.ceil(py(BOX[1])) - y0, F = new Int8Array(W * H).fill(127), clamp = (v) => Math.max(-127, Math.min(127, Math.round(v * 127)));
  const load = (src) => new Promise((ok, bad) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => bad(new Error(src)); i.src = src; });
  const read = (im) => { const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }).getContext('2d', { willReadFrequently: true }); c.drawImage(im, 0, 0); return c.getImageData(0, 0, im.width, im.height).data; };

  // 1. The terrain, two pixels to each of its zoom 10 samples
  const jobs = [];
  for (let tx = Math.floor(x0 / 512); tx <= (x0 + W) / 512; tx++) for (let ty = Math.floor(y0 / 512); ty <= (y0 + H) / 512; ty++)
    jobs.push(load('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/' + tx + '/' + ty + '.png').then((im) => {
      const d = read(im), at = (i, j) => { const k = (Math.max(0, Math.min(255, j)) * 256 + Math.max(0, Math.min(255, i))) * 4; return d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768; };
      for (let y = 0; y < 512; y++) { const Y = ty * 512 + y - y0; if (Y < 0 || Y >= H) continue;
        for (let x = 0; x < 512; x++) { const X = tx * 512 + x - x0; if (X < 0 || X >= W) continue;
          const u = (x - .5) / 2, v = (y - .5) / 2, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
          F[Y * W + X] = clamp(((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b - .8) / 3); } }
    }));
  await Promise.all(jobs);

  // 2. NOAA's survey, averaged over each pixel
  const seas = await fetch('/data/seafloors.json').then((r) => r.json());
  for (const [id, a] of Object.entries(seas)) {
    const im = await load('/images/seafloor/' + id + '.png'), d = read(im), [w, s, e, n] = a.box, c0 = im.width / (px(e) - px(w)), zero = a.zero || -1000;
    const X0 = Math.ceil(px(w)), X1 = Math.floor(px(e)) - 1, Y0 = Math.ceil(py(n)), Y1 = Math.floor(py(s)) - 1, r0 = im.height / (py(s) - py(n));
    for (let Y = Y0; Y <= Y1; Y++) for (let X = X0; X <= X1; X++) {
      let sum = 0, k = 0;
      for (let j = Math.floor((Y - py(n)) * r0); j < (Y + 1 - py(n)) * r0 && j < im.height; j++) for (let i = Math.floor((X - px(w)) * c0); i < (X + 1 - px(w)) * c0 && i < im.width; i++) { const q = (j * im.width + i) * 4; sum += Math.max(-9, Math.min(9, (d[q] * 256 + d[q + 1]) / 5 + zero - 6)); k++; }
      const i = (Y - y0) * W + X - x0; if (k && i >= 0 && i < F.length) F[i] = clamp(sum / k / 8);
    }
  }

  // 3. Keep only salt water
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d', { willReadFrequently: true }), geo = await fetch('/data/crab-areas.geojson').then((r) => r.json());
  g.beginPath();
  for (const f of geo.features) for (const ring of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat()) { ring.forEach(([lon, lat], i) => g[i ? 'lineTo' : 'moveTo'](px(lon) - x0, py(lat) - y0)); g.closePath(); }
  g.fill('evenodd'); g.lineWidth = 22; g.lineJoin = 'round'; g.stroke();   // about half a kilometre past the state's coarse outline
  for (let Y = 0; Y < H; Y += 512) { const h = Math.min(512, H - Y), d = g.getImageData(0, Y, W, h).data;
    for (let y = 0; y < h; y++) { const lat = latAt(Y + y + y0 + .5); if (lat < 46.9 || lat > 48.97) continue;
      for (let x = 0; x < W; x++) { const i = (Y + y) * W + x; if (F[i] >= 0) continue; const lon = lonAt(x + x0 + .5); if ((lat < 48.1 ? lon > -123.25 : lon > -122.8) && !d[(y * W + x) * 4 + 3]) F[i] = 127; } } }
  c.width = 0;
  // River mouths that only read as scribbles at this scale: the Snohomish delta, the Duwamish, the Puyallup
  for (const [w, s, e, n] of [[-122.196, 47.94, -122.1, 48.06], [-122.36, 47.5, -122.3, 47.583], [-122.43, 47.22, -122.36, 47.262]])
    for (let Y = Math.floor(py(n) - y0); Y < py(s) - y0; Y++) for (let X = Math.floor(px(w) - x0); X < px(e) - x0; X++) F[Y * W + X] = 127;
  // Enclosed water elsewhere (lakes on the coast and the Olympics): anything not joined to the sea or a crab area
  const seen = new Uint8Array(W * H), stack = [Math.floor(py(47.5) - y0) * W + 3, Math.floor(py(48.3) - y0) * W + Math.floor(px(-123.4) - x0), Math.floor(py(47.6) - y0) * W + Math.floor(px(-122.42) - x0), Math.floor(py(47.2) - y0) * W + Math.floor(px(-122.75) - x0), Math.floor(py(48.9) - y0) * W + Math.floor(px(-123.1) - x0)];
  for (const s of stack) seen[s] = 1;
  while (stack.length) { const i = stack.pop(), x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && !seen[j] && F[j] < 26) { seen[j] = 1; stack.push(j); } }
  for (let i = 0; i < F.length; i++) if (F[i] < 0 && !seen[i]) F[i] = 127;

  /** The coast under one map tile, wide pixels across: a (wide / k + 2 pad) square, k map pixels to a sample. NaN beyond the grid. */
  const under = (t, k, pad, wide = 512) => {
    const n = wide / k, G = n + 2 * pad, out = new Float32Array(G * G), m = 2 ** (Z - t.z) * k, at = (X, Y) => (X < 0 || Y < 0 || X >= W || Y >= H ? NaN : F[Y * W + X] / 127);
    for (let r = 0; r < G; r++) for (let q = 0; q < G; q++) {
      const X = (t.x * 512 / k + q - pad) * m - x0, Y = (t.y * 512 / k + r - pad) * m - y0;
      if (m >= 1) { let s = 0; for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) s += at(X + i, Y + j); out[r * G + q] = s / m / m; }
    }
    return out;
  };
  /** -1 (water) to 1 (land) at one place. */
  const at = (lon, lat) => { const X = Math.floor(px(lon)) - x0, Y = Math.floor(py(lat)) - y0; return X < 0 || Y < 0 || X >= W || Y >= H ? 1 : F[Y * W + X] / 127; };
  return { under, at, box: BOX };
})();
