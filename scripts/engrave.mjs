// Redraws images/scenes/*.webp and data/scenes.json from scripts/engrave.html.
// Needs puppeteer-core and Chrome (not kept in this repo): npm i --no-save puppeteer-core, then
//   python3 -m http.server 8000 &   node scripts/engrave.mjs http://localhost:8000
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import puppeteer from 'puppeteer-core';
const site = process.argv[2] || 'http://localhost:8000', chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({ executablePath: chrome, headless: true }), scenes = JSON.parse(fs.readFileSync('data/scenes.json'));
fs.mkdirSync('images/scenes', { recursive: true });
const all = Object.keys(JSON.parse(fs.readFileSync('data/areas.json'))), only = process.argv.slice(3);   // name some to redraw only those
await Promise.all((only.length ? only : all).map(async (id) => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(id, e.message));
  await page.goto(site + '/scripts/engrave.html?scene=' + id);
  await page.waitForFunction('window.OUT', { timeout: 90000, polling: 300 });
  const out = await page.evaluate(() => window.OUT);
  fs.writeFileSync('images/scenes/' + id + '.webp', Buffer.from(out.image.split(',')[1], 'base64'));
  scenes[id] = { ...out.place, v: createHash('md5').update(out.image).digest('hex').slice(0, 8) };
  console.log(id, out.place.width + 'x' + out.place.height, fs.statSync('images/scenes/' + id + '.webp').size);
  await page.close();
}));
fs.writeFileSync('data/scenes.json', JSON.stringify(scenes));
await browser.close();
