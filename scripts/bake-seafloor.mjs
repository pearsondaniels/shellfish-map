// Bakes one area's seafloor for seafloor.html: node scripts/bake-seafloor.mjs edmonds-everett
// Source: NOAA NCEI topobathy (public domain), 1/9 arc-second where surveyed, heights in NAVD 88 meters.
// Output: images/seafloor/<id>.png, height in feet above mean lower low water as (R * 256 + G) / 5 - 1000.
import fs from 'node:fs'; import zlib from 'node:zlib';
const AREAS = { 'edmonds-everett': { box: [-122.58, 47.78, -122.18, 48.14], width: 1536, mllw: -2.2 } };   // mllw: feet in NAVD 88, about right for Everett and Seattle
const id = process.argv[2], A = AREAS[id]; if (!A) throw new Error('area? ' + Object.keys(AREAS));
const R = 6378137, mx = (l) => l * Math.PI / 180 * R, my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360)) * R;
const [w, s, e, n] = A.box, W = A.width, H = Math.round(W * (my(n) - my(s)) / (mx(e) - mx(w)));
const url = 'https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_all/ImageServer/exportImage?' + new URLSearchParams({ bbox: [mx(w), my(s), mx(e), my(n)].join(), bboxSR: 3857, imageSR: 3857,
  size: W + ',' + H, format: 'tiff', pixelType: 'F32', interpolation: 'RSP_BilinearInterpolation', f: 'image' });
const r = await fetch(url, { signal: AbortSignal.timeout(100000) }), b = Buffer.from(await r.arrayBuffer());
if (!r.ok || b.toString('latin1', 0, 2) !== 'II') throw new Error('no tiff: ' + r.status + ' ' + b.toString('utf8', 0, 200));
const tag = {}, SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 }, at = b.readUInt32LE(4);
for (let i = 0, k = b.readUInt16LE(at); i < k; i++) {
  const p = at + 2 + i * 12, type = b.readUInt16LE(p + 2), c = b.readUInt32LE(p + 4), o = c * (SZ[type] || 1) > 4 ? b.readUInt32LE(p + 8) : p + 8;
  if (type === 3 || type === 4) tag[b.readUInt16LE(p)] = Array.from({ length: c }, (_, q) => (type === 3 ? b.readUInt16LE(o + q * 2) : b.readUInt32LE(o + q * 4)));
}
if ((tag[259] || [1])[0] !== 1) throw new Error('compressed tiff');
const f = new Float32Array(W * H), tw = (tag[322] || [W])[0], th = (tag[323] || tag[278] || [H])[0], off = tag[324] || tag[273], across = Math.ceil(W / tw);
off.forEach((o, i) => { const X = (i % across) * tw, Y = Math.floor(i / across) * th; for (let y = 0; y < th && Y + y < H; y++) for (let x = 0; x < tw && X + x < W; x++) f[(Y + y) * W + X + x] = b.readFloatLE(o + (y * tw + x) * 4); });
const raw = Buffer.alloc(H * (1 + W * 3)); let lo = 1e9, hi = -1e9, bad = 0;
for (let y = 0; y < H; y++) { const row = y * (1 + W * 3); raw[row] = 1; let pr = 0, pg = 0;
  for (let x = 0; x < W; x++) { let v = f[y * W + x]; if (!(v > -2000 && v < 5000)) { bad++; v = 0; } let ft = v / 0.3048 - A.mllw; lo = Math.min(lo, ft); hi = Math.max(hi, ft); if (ft > 12) ft = Math.min(300, Math.round(ft / 4) * 4);
    const q = Math.round((ft + 1000) * 5), g = q & 255, h = q >> 8, o = row + 1 + x * 3; raw[o] = h - pr; raw[o + 1] = g - pg; pr = h; pg = g; } }
const crcT = Array.from({ length: 256 }, (_, k) => { for (let i = 0; i < 8; i++) k = k & 1 ? 0xEDB88320 ^ (k >>> 1) : k >>> 1; return k >>> 0; });
const chunk = (t, d) => { const m = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(8 + m.length); let c = ~0; for (const v of m) c = crcT[(c ^ v) & 255] ^ (c >>> 8); o.writeUInt32BE(d.length); m.copy(o, 4); o.writeUInt32BE(~c >>> 0, 4 + m.length); return o; };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.mkdirSync('images/seafloor', { recursive: true });
fs.writeFileSync('images/seafloor/' + id + '.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log(id, W + 'x' + H, 'ft', lo.toFixed(0), hi.toFixed(0), 'bad', bad, Math.round(fs.statSync('images/seafloor/' + id + '.png').size / 1024) + ' KB', 'compression', tag[259]);
for (const [name, la, lo2] of [['mid Possession Sound', 47.97, -122.33], ['Hat Island', 48.015, -122.32], ['Edmonds pier', 47.8105, -122.39], ['off Mukilteo', 47.955, -122.31]]) {
  const x = Math.round((mx(lo2) - mx(w)) / (mx(e) - mx(w)) * (W - 1)), y = Math.round((my(n) - my(la)) / (my(n) - my(s)) * (H - 1)); console.log(name, (f[y * W + x] / 0.3048 - A.mllw).toFixed(0) + ' ft'); }
