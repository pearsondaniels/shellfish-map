/* Tide chart: water under a curve, gold where it drops below zero and the low beach is bare.
   Times are Pacific wall-clock read as if UTC, so the arithmetic never meets a time zone. */
window.TideChart = (function () {
  'use strict';
  const DAY = 864e5, NS = 'http://www.w3.org/2000/svg';
  const wall = (date) => Date.parse(date.toLocaleString('sv-SE', { timeZone: 'America/Los_Angeles' }).replace(' ', 'T') + 'Z');

  // Sunrise and sunset for one wall-clock day (standard sunrise equation, good to a couple of minutes).
  function sun(day, lat, lon) {
    const R = Math.PI / 180, n = Math.round(day / DAY - 10957), J = n - lon / 360 + 0.0008;   // days since 2000-01-01
    const M = (357.5291 + 0.98560028 * J) % 360, C = 1.9148 * Math.sin(M * R) + 0.02 * Math.sin(2 * M * R) + 0.0003 * Math.sin(3 * M * R);
    const L = (M + C + 180 + 102.9372) % 360, noon = J + 0.0053 * Math.sin(M * R) - 0.0069 * Math.sin(2 * L * R);
    const dec = Math.asin(Math.sin(L * R) * Math.sin(23.44 * R));
    const w = Math.acos((Math.sin(-0.833 * R) - Math.sin(lat * R) * Math.sin(dec)) / (Math.cos(lat * R) * Math.cos(dec))) / R / 360;
    const at = (d) => wall(new Date((d + 10957.5) * DAY));
    return [at(noon - w), at(noon + w)];
  }
  const dark = (t, at) => { const [up, down] = sun(Math.floor(t / DAY) * DAY, at[0], at[1]); return t < up || t > down; };

  // Between a high and the next low the tide follows half a cosine closely enough to plan by.
  function height(pts, t) {
    let i = pts.findIndex((p) => p.t > t);
    if (i < 1) return null;
    const a = pts[i - 1], b = pts[i];
    return (a.v + b.v) / 2 + (a.v - b.v) / 2 * Math.cos(Math.PI * (t - a.t) / (b.t - a.t));
  }

  // o: { pts, from, days, now, at: [lat, lon], day(t), clock(t), feet(v), label }
  function draw(box, o) {
    const W = box.clientWidth, H = 236, top = 40, foot = 48, to = o.from + o.days * DAY;
    if (!W) return;
    const lo = Math.min(-1, ...o.pts.map((p) => p.v)), hi = Math.max(...o.pts.map((p) => p.v)) + 0.6;
    const x = (t) => (t - o.from) / (to - o.from) * W, y = (v) => top + (hi - v) / (hi - lo) * (H - top - foot);
    const svg = document.createElementNS(NS, 'svg');
    const add = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; svg.append(e); return e; };
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('height', H); svg.setAttribute('tabindex', '0');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', o.label);

    // Dark hours, sunset to the next sunrise: a faint shade with soft edges for dusk and dawn. The water is
    // translucent, so the shade shows through it and a low in the dark reads as one.
    const fade = add('linearGradient', { id: 'dusk' });
    for (const [at, op] of [[0, 0], [0.07, 1], [0.93, 1], [1, 0]]) { const s = document.createElementNS(NS, 'stop'); s.setAttribute('offset', at); s.setAttribute('stop-opacity', op); s.setAttribute('class', 'dusk'); fade.append(s); }
    for (let d = o.from - DAY; d < to; d += DAY) {
      const a = sun(d, o.at[0], o.at[1])[1] - 18e5, b = sun(d + DAY, o.at[0], o.at[1])[0] + 18e5;
      add('rect', { class: 'dark', fill: 'url(#dusk)', x: x(a), y: 26, width: x(b) - x(a), height: H - 26 });
    }
    const line = [];
    for (let px = 0; px <= W; px += 2) { const v = height(o.pts, o.from + px / W * (to - o.from)); if (v != null) line.push([px, y(v), v]); }
    const path = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
    // Water is a wash that fades with depth, in the same steps as the water round the area drawings.
    [[0, 6], [6, 15], [15, 27], [27, 42]].forEach(([from, to], i) => add('path', { class: 'wash w' + i,
      d: path(line.map((p) => [p[0], p[1] + from])) + path(line.slice().reverse().map((p) => [p[0], p[1] + to])).replace('M', 'L') + 'Z' }));
    for (let i = 0; i < line.length; i++) {
      if (line[i][2] >= 0) continue;
      let j = i; while (j + 1 < line.length && line[j + 1][2] < 0) j++;
      add('path', { class: 'bare', d: path([[line[i][0], y(0)], ...line.slice(i, j + 1), [line[j][0], y(0)]]) + 'Z' });
      i = j;
    }
    add('line', { class: 'zero', x1: 0, x2: W, y1: y(0), y2: y(0) });
    add('path', { class: 'curve', d: path(line) });
    for (let i = 0; i < o.days; i++) {
      const t = o.from + i * DAY;
      if (i) add('line', { class: 'day', x1: x(t), x2: x(t), y1: 3, y2: 18 });
      add('text', { class: 'date', x: x(t) + (i ? 8 : 0), y: 16 }, o.day(t));
    }
    const zero = add('text', { class: 'tick', x: W, y: y(0) + 14, 'text-anchor': 'end' }, '0 ft');

    const shown = o.pts.filter((p) => p.t >= o.from && p.t < to), lows = shown.filter((p) => p.low);
    const minus = lows.filter((p) => p.v <= -0.05), name = minus.length ? minus : lows.slice().sort((a, b) => a.v - b.v).slice(0, 1);
    for (const p of name) {
      const px = x(p.t), end = px < 34 ? 'start' : px > W - 34 ? 'end' : 'middle', tx = end === 'start' ? 2 : end === 'end' ? W - 2 : px;
      add('circle', { class: 'low', cx: px, cy: y(p.v), r: 2.75 });
      add('text', { class: 'ft', x: tx, y: y(p.v) + 19, 'text-anchor': end }, o.feet(p.v) + ' ft');
      add('text', { class: 'at', x: tx, y: y(p.v) + 33, 'text-anchor': end }, o.clock(p.t));
      if (px > W - 90) zero.remove();
    }
    if (o.now >= o.from && o.now < to) {
      const px = x(o.now), left = px > W - 50;
      add('line', { class: 'now', x1: px, x2: px, y1: top, y2: H });
      add('text', { class: 'tick', x: px + (left ? -5 : 5), y: top + 12, 'text-anchor': left ? 'end' : 'start' }, 'now');
    }

    const hair = add('line', { class: 'hair', y1: top, y2: H, visibility: 'hidden' }), dot = add('circle', { class: 'dot', r: 3.5, visibility: 'hidden' });
    const tip = document.createElement('div');
    tip.className = 'tip'; tip.hidden = true; tip.setAttribute('role', 'status');
    let held = null;
    const point = (t) => {
      const v = height(o.pts, t);
      if (v == null) return;
      held = t;
      const px = x(t);
      hair.setAttribute('x1', px); hair.setAttribute('x2', px); dot.setAttribute('cx', px); dot.setAttribute('cy', y(v));
      hair.setAttribute('visibility', 'visible'); dot.setAttribute('visibility', 'visible');
      tip.textContent = o.feet(v) + ' ft, ' + o.day(t) + ' ' + o.clock(t);
      tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, px - tip.offsetWidth / 2)) + 'px';
      tip.style.top = Math.max(top - 8, y(v) - 56) + 'px';
    };
    const clear = () => { held = null; tip.hidden = true; hair.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
    const follow = (e) => { const r = svg.getBoundingClientRect(); point(o.from + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (to - o.from - 1)); };
    svg.addEventListener('pointermove', follow); svg.addEventListener('pointerdown', follow);
    svg.addEventListener('pointerleave', clear); svg.addEventListener('blur', clear);
    svg.addEventListener('keydown', (e) => {   // arrows step from high to low to high
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const on = e.key === 'ArrowRight', from = held == null ? (on ? -Infinity : Infinity) : held;
      const next = on ? shown.find((p) => p.t > from) : shown.slice().reverse().find((p) => p.t < from);
      if (next) point(next.t);
      e.preventDefault();
    });
    box.replaceChildren(svg, tip);
  }
  return { draw, dark, wall, DAY };
})();
