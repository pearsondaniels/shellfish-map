// Draws images/map/{depth,land}/z-x-y.webp, the map's tiles up to zoom 10, with printmap.js itself.
// Needs puppeteer-core and Chrome (see engrave.mjs): node scripts/bake-map.mjs http://localhost:8000
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const site = process.argv[2] || 'http://localhost:8000', chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
for (const k of ['depth', 'land']) fs.mkdirSync('images/map/' + k, { recursive: true });
const open = async () => { const p = await browser.newPage(); await p.goto(site + '/guide.html'); for (const url of ['https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js', site + '/vendor/d3-contour.min.js', site + '/printmap.js']) await p.addScriptTag({ url }); return p; };
const pages = await Promise.all([open(), open(), open(), open()]), todo = await pages[0].evaluate(() => L.PrintMap.list()), size = { depth: 0, land: 0 };
console.log(todo.length, 'tiles');
await Promise.all(pages.map(async (page) => {
  for (let t; (t = todo.pop());) {
    const out = await page.evaluate(async (t) => (await L.PrintMap.bake(t)).map((c, i) => c.toDataURL('image/webp', i ? 0.8 : 1)), t);   // 1 is lossless: best for flat tints
    ['depth', 'land'].forEach((k, i) => { const b = Buffer.from(out[i].split(',')[1], 'base64'); size[k] += b.length; fs.writeFileSync('images/map/' + k + '/' + t.z + '-' + t.x + '-' + t.y + '.webp', b); });
  }
}));
console.log('KB', Math.round(size.depth / 1024), Math.round(size.land / 1024));
await browser.close();
