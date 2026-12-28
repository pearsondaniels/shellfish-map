// Draws images/seafloor/around.webp: the whole region's seafloor, coarse, which seafloor.js sets dimmed around the one on show.
// NOAA's survey where we have it, the terrain tiles elsewhere, on the coast from scripts/coast.js.
// Each pixel is feet above low water, as (feet + 1500) / 2 in red (high byte) and green. The box must match AROUND in seafloor.js.
// Needs puppeteer-core and Chrome (see engrave.mjs): node scripts/bake-around.mjs http://localhost:8000
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const site = process.argv[2] || 'http://localhost:8000', chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({ executablePath: chrome, headless: true }), page = await browser.newPage();
page.on('pageerror', (e) => console.log(e.message));
await page.goto(site + '/guide.html');
await page.addScriptTag({ url: site + '/scripts/coast.js' });
const out = await page.evaluate(async () => {
  const [w, s, e, n] = [-124.3, 46.9, -121.9, 49.1], W = 1100, my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)), H = Math.round(W * (my(n) - my(s)) / ((e - w) * Math.PI / 180));
  const lonAt = (x) => w + (x + .5) / W * (e - w), latAt = (y) => (2 * Math.atan(Math.exp(my(n) - (y + .5) / H * (my(n) - my(s)))) - Math.PI / 2) * 180 / Math.PI;
  const load = (src) => new Promise((ok, bad) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => bad(new Error(src)); i.src = src; });
  const read = (im) => { const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }).getContext('2d', { willReadFrequently: true }); c.drawImage(im, 0, 0); return c.getImageData(0, 0, im.width, im.height).data; };
  const coast = await window.Coast, sum = new Float32Array(W * H), count = new Uint16Array(W * H), Z = 9, full = 256 * 2 ** Z, tiles = new Map();
  const X = (l) => (l + 180) / 360 * full, Y = (l) => { const q = Math.sin(l * Math.PI / 180); return (.5 - Math.log((1 + q) / (1 - q)) / (4 * Math.PI)) * full; };
  await Promise.all([...Array(Math.floor(X(e) / 256) - Math.floor(X(w) / 256) + 1).keys()].flatMap((i) => [...Array(Math.floor(Y(s) / 256) - Math.floor(Y(n) / 256) + 1).keys()].map(async (j) => {
    const tx = Math.floor(X(w) / 256) + i, ty = Math.floor(Y(n) / 256) + j; tiles.set(tx + '/' + ty, read(await load('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + Z + '/' + tx + '/' + ty + '.png'))); })));
  const terrain = (lon, lat) => { const x = Math.floor(X(lon)), y = Math.floor(Y(lat)), d = tiles.get((x >> 8) + '/' + (y >> 8)); if (!d) return 0; const k = ((y & 255) * 256 + (x & 255)) * 4; return (d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768) / .3048; };
  // Average the survey into each pixel
  for (const [id, a] of Object.entries(await fetch('/data/seafloors.json').then((r) => r.json()))) {
    const im = await load('/images/seafloor/' + id + '.png'), d = read(im), [w0, s0, e0, n0] = a.box;
    for (let y = 0; y < im.height; y++) { const v = my(n0) - (y + .5) / im.height * (my(n0) - my(s0)), q = Math.floor((my(n) - v) / (my(n) - my(s)) * H);
      for (let x = 0; x < im.width; x++) { const p = Math.floor((w0 + (x + .5) / im.width * (e0 - w0) - w) / (e - w) * W), k = (y * im.width + x) * 4, i = q * W + p; sum[i] += Math.min(320, (d[k] * 256 + d[k + 1]) / 5 + (a.zero || -1000)); count[i]++; } }
  }
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d'), im = g.createImageData(W, H);
  const F = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, lon = lonAt(x), lat = latAt(y);
    F[i] = count[i] > 2 ? sum[i] / count[i] : coast.at(lon, lat) > 0 ? Math.max(8, terrain(lon, lat)) : Math.min(-4, terrain(lon, lat));
  }
  // Flats that hover around low water would speckle at this size: let each pixel go with most of its neighbours, then keep it clear of zero
  let wet = Uint8Array.from(F, (h) => h < 0);
  for (let k = 0; k < 3; k++) wet = wet.map((v, i) => { const x = i % W, y = (i - x) / W; if (x < 2 || y < 2 || x > W - 3 || y > H - 3) return v; let n = 0; for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) n += wet[i + q * W + p]; return n > 14 ? 1 : n < 9 ? 0 : v; });
  for (let i = 0; i < F.length; i++) {
    const h = wet[i] ? Math.min(-4, F[i]) : Math.max(6, F[i]), v = Math.round((Math.max(-1490, Math.min(320, h)) + 1500) / 2); im.data.set([v >> 8, v & 255, 0, 255], i * 4);
  }
  g.putImageData(im, 0, 0);
  return { url: c.toDataURL('image/webp', 1), W, H };   // 1 is lossless
});
const b = Buffer.from(out.url.split(',')[1], 'base64');
fs.writeFileSync('images/seafloor/around.webp', b);
console.log(out.W + ' x ' + out.H, Math.round(b.length / 1024) + ' KB');
await browser.close();
