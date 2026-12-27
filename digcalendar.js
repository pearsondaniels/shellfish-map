/* Razor clam digs by month. Each dig day carries one lettered square per beach, north to south as on the map.
   WDFW approves whole days, so approval colors the day and the squares say where.
   New and full moons are marked because the lowest tides, and so the digs, gather round them. */
window.DigCalendar = (function () {
  'use strict';
  const DAY = 864e5, el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const iso = (y, m, d) => y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');

  // New and full moons between two dates, as Pacific days (Meeus' main terms: right to within a few minutes).
  function moons(from, to) {
    const out = new Map(), R = Math.PI / 180, start = Date.parse(from), end = Date.parse(to) + 2 * DAY;
    for (let k = Math.floor((start / DAY - 10962.6) / 29.530588861 * 2) / 2 - 1; ; k += 0.5) {
      const full = k % 1 !== 0, M = (2.5534 + 29.1053567 * k) * R, N = (201.5643 + 385.81693528 * k) * R, F = (160.7108 + 390.67050284 * k) * R;
      const jd = 2451550.09766 + 29.530588861 * k + (full ? -0.40614 : -0.4072) * Math.sin(N) + 0.1727 * Math.sin(M) + 0.0161 * Math.sin(2 * N) + 0.0104 * Math.sin(2 * F);
      const t = (jd - 2440587.5) * DAY;
      if (t > end) return out;
      out.set(new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }), full ? 'full' : 'new');
    }
  }

  // Every beach keeps its own spot in every day, so a beach can be followed down the month.
  const letters = (beaches, on) => { const b = el('span', 'letters'); for (const x of beaches) b.append(el('i', on.includes(x.id) ? 'on' : x.closed ? 'shut' : '', x.name[0])); return b; };

  // o: { digs (today on), beaches (north to south), today, skip: digs already shown above, describe(dig): for screen readers, detail(dig) and why(dig): HTML, clock(dig) }
  function draw(box, o) {
    const months = [...new Set(o.digs.slice(o.skip).map((d) => d.date.slice(0, 7)))];
    box.hidden = !months.length;
    if (!months.length) return;
    const byDate = new Map(o.digs.map((d) => [d.date, d])), moon = moons(months[0] + '-01', months[months.length - 1] + '-28');
    const says = el('div', 'says'), line = el('div', 'line'), why = el('p', 'why'), grid = el('div', 'months');
    says.append(line, why);
    line.setAttribute('aria-live', 'polite');
    // A click keeps a day; hovering only previews one, so the links stay reachable without losing the day you chose.
    let kept = null, keptDig = null;
    let shown = null;
    const show = (d) => { if (d === shown) return; shown = d; line.innerHTML = o.detail(d); why.innerHTML = o.why(d); };
    const keep = (btn, d) => { if (kept) kept.setAttribute('aria-pressed', 'false'); kept = btn; keptDig = d; btn.setAttribute('aria-pressed', 'true'); show(d); };
    grid.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && keptDig) show(keptDig); });
    for (const ym of months) {
      const [y, m] = [+ym.slice(0, 4), +ym.slice(5) - 1], month = el('div', 'month'), days = el('div', 'days');
      month.append(el('h3', '', new Date(Date.UTC(y, m, 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' })), days);
      for (const w of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) days.append(el('span', 'wd', w));
      for (let d = 1, n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); d <= n; d++) {
        const date = iso(y, m, d), dig = byDate.get(date), cell = el(dig ? 'button' : 'span', 'd' + (dig ? ' dig ' + dig.status : '') + (date < o.today ? ' past' : '') + (date === o.today ? ' today' : ''));
        if (d === 1) cell.style.gridColumnStart = new Date(Date.UTC(y, m, 1)).getUTCDay() + 1;
        const head = el('span', 'num', d), phase = moon.get(date);
        if (phase) { const i = el('i', 'moon ' + phase); i.title = phase === 'full' ? 'Full moon' : 'New moon'; head.append(i); }
        cell.append(head);
        if (dig) {
          cell.type = 'button';
          cell.setAttribute('aria-pressed', 'false');
          cell.setAttribute('aria-label', o.describe(dig));
          const [hour, half] = o.clock(dig).split(' '), at = el('span', 'at', hour);
          at.append(el('span', 'half', half));
          cell.append(at, letters(o.beaches, dig.beaches));
          cell.addEventListener('click', () => keep(cell, dig));
          // iPhones drop the click when the page changes during a tap, so take the finger lifting too (a scroll cancels it instead)
          cell.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') keep(cell, dig); });
          cell.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(dig); });
          if (dig === o.digs[o.skip]) keep(cell, dig);
        }
        days.append(cell);
      }
      grid.append(month);
    }
    const key = el('div', 'legend'), item = (mark, text) => { const s = el('span'); s.append(mark, text); key.append(s); };
    const one = (cls, text) => { const b = el('span', 'letters'); b.append(el('i', cls, text)); return b; };
    for (const b of o.beaches) item(one(b.closed ? 'shut' : 'on', b.name[0]), b.name + (b.closed ? ', closed' : ''));
    item(el('i', 'day approved'), 'approved day'); item(el('i', 'day tentative'), 'tentative day');
    item(el('i', 'moon new'), 'new moon'); item(el('i', 'moon full'), 'full moon');
    box.replaceChildren(says, grid, key);
  }
  return { draw, moons };
})();
