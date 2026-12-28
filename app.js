/* Puget Sound shellfish map. Plain JS, no build step.
   One map, three views (tabs): crab areas, clam & oyster beaches, razor clam beaches.
   Each view shows only its own layer and cards. #crab, #clams, #razors pick the view. */
(function () {
  'use strict';

  const SEATTLE = [47.6062, -122.3321];
  const TZ = 'America/Los_Angeles';
  const HOME = [[47.06, -123.1], [48.16, -122.2]];   // Puget Sound, for the default view
  const SOUND = [[47.04, -123.4], [48.97, -121.68]];   // the crab map opens on all the inland water, with land beside it for the names
  // The service behind DOH's own safety map, refreshed daily. Their open-data copy (Recreational_Shellfish_Beaches) can sit
  // for weeks: in Dec 2026 it was a month old and still listed closed beaches as open. Don't go back to it.
  const BEACH_LAYER = 'https://fortress.wa.gov/doh/arcgis2/arcgis/rest/services/Biotoxin/Biotoxin_v4/MapServer/6';
  const DOH_MAP = 'https://fortress.wa.gov/doh/biotoxin/biotoxin.html';
  const CRAB_PAGE = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/crab';
  const RAZOR_PAGE = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/razor-clams';
  const TOXIN_PAGE = 'https://wdfw.wa.gov/fishing/basics/domoic-acid/levels';
  const INK = '#2E4A2E', PAPER = '#F5F0E6', GOLD = '#F2BC42', CORAL = '#E07A5A';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- dates (always Pacific) ---------- */
  function todayPacific() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function fmtYMD(ymd, withYear) {
    const [y, m, d] = ymd.split('-').map(Number);
    return MONTHS[m - 1] + ' ' + d + (withYear ? ', ' + y : '');
  }
  function fmtClock(hh, mm) {
    const h = hh % 12 || 12;
    return h + ':' + String(mm).padStart(2, '0') + (hh < 12 ? ' am' : ' pm');
  }
  function dayName(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ' ' + MONTHS[m - 1] + ' ' + d;
  }

  /* ---------- map ---------- */
  const map = L.map('map', { minZoom: 6, maxZoom: 13, maxBounds: [[44, -131], [50.5, -118]], zoomSnap: 0.25, zoomDelta: 1, scrollWheelZoom: false, zoomControl: false, maxBoundsViscosity: 0.8, zoomAnimation: true, fadeAnimation: true }).fitBounds(HOME);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  const print = new L.PrintMap();   // goes on the map once the view, and for crab its areas, are known, so it is drawn only once
  map.createPane('beaches').style.zIndex = 450;
  // Outlines and dots are drawn a little past the view, and Leaflet only redraws them when a move ends, so a long glide ran off the edge.
  // Redraw as soon as the view reaches past what is drawn.
  L.Renderer.mergeOptions({ padding: 0.4 });
  const sheets = new Set();
  map.on('layeradd', (e) => { if (e.layer instanceof L.Renderer) sheets.add(e.layer); });
  map.on('layerremove', (e) => sheets.delete(e.layer));
  map.on('move', () => {
    if (map._animatingZoom) return;
    const size = map.getSize(), center = map.getCenter(), zoom = map.getZoom();
    for (const r of sheets) {
      const off = map.project(center, r._zoom).subtract(map.project(r._center, r._zoom)), k = 0.5 / map.getZoomScale(zoom, r._zoom), reach = 0.5 + r.options.padding;
      if (Math.abs(off.x) + size.x * k <= size.x * reach && Math.abs(off.y) + size.y * k <= size.y * reach) continue;
      r._onZoomEnd();   // work out every shape's place at this zoom, then draw once
      r._update();
      r._updateTransform(center, zoom);
    }
  });
  // Trackpad and wheel zoom that follows the fingers and holds the place under the cursor. Leaflet's own gathers the scroll and jumps in steps.
  (function () {
    const box = map.getContainer(), mac = !matchMedia('(pointer: coarse)').matches;
    let target = 0, zoom = 0, at = null, spot = null, frame = 0, last = 0, idle, pinched = 0;
    const limit = (z) => Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), z));
    function begin(e) {
      const p = map.mouseEventToContainerPoint(e);
      if (!frame && !idle) {
        if (map._animatingZoom) map._onZoomTransitionEnd();   // finish a button's zoom first
        map._stop();   // not stop(), which also snaps to a quarter step partway through the gesture
        map._moveStart(true, false); target = zoom = map.getZoom(); }
      if (!at || !p.equals(at)) { at = p; spot = map.containerPointToLatLng(p); }
      clearTimeout(idle); idle = setTimeout(end, 160);
      if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
    }
    function step(now) {
      const left = target - zoom;
      zoom = Math.abs(left) < 0.002 ? target : zoom + left * (1 - Math.exp(-Math.min(34, Math.max(1, now - last)) / 45));
      last = now;
      const middle = map.unproject(map.project(spot, zoom).subtract(at.subtract(map.getSize().divideBy(2))), zoom);
      map._move(map._limitCenter(middle, zoom, map.options.maxBounds), zoom, { pinch: true, round: false });
      frame = zoom === target ? 0 : requestAnimationFrame(step);
    }
    function end() {
      if (frame) { idle = setTimeout(end, 60); return; }
      idle = 0; at = null;
      map._moveEnd(true);
    }
    box.addEventListener('wheel', (e) => {
      e.preventDefault();
      begin(e);
      const px = Math.max(-150, Math.min(150, e.deltaY * (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 300 : 1)));
      target = limit(target - px * (e.ctrlKey ? 0.02 : 0.006));   // browsers report a pinch as a wheel with Ctrl held
    }, { passive: false });
    if (mac) {   // Safari has its own pinch events
      box.addEventListener('gesturestart', (e) => { e.preventDefault(); begin(e); pinched = target; });
      box.addEventListener('gesturechange', (e) => { e.preventDefault(); begin(e); target = limit(pinched + Math.log2(e.scale) * 1.3); });
      box.addEventListener('gestureend', (e) => e.preventDefault());
    }
  })();
  // On touch screens one finger scrolls the page and two move or zoom the map. A sideways drag can only be meant for the map, so that one gets a hint.
  if (matchMedia('(pointer: coarse)').matches) {
    map.dragging.disable();
    const box = map.getContainer(), hint = document.createElement('p');
    let from = null, timer;
    hint.className = 'two-fingers'; hint.setAttribute('aria-hidden', 'true'); hint.textContent = 'Use two fingers to move the map';
    box.appendChild(hint);
    box.addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? e.touches[0] : null; if (!from) hint.classList.remove('on'); }, { passive: true });
    box.addEventListener('touchmove', (e) => {
      if (!from || e.touches.length > 1) return;
      const x = Math.abs(e.touches[0].clientX - from.clientX), y = Math.abs(e.touches[0].clientY - from.clientY);
      if (x < 30 || x < y * 1.5) return;
      hint.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => hint.classList.remove('on'), 1400);
    }, { passive: true });
  }

  // Each view owns one layer group; only the active one is on the map.
  const groups = { crab: L.layerGroup(), clams: L.layerGroup(), razors: L.layerGroup() };
  const bounds = { crab: L.latLngBounds(SOUND), clams: L.latLngBounds(HOME), razors: null };
  let view = null, crabAreas = null, area = null;

  function setView(name, opts) {
    if (!groups[name]) name = 'crab';
    const changed = name !== view;
    view = name;
    print.setAreas(name === 'crab' ? crabAreas : null, name === 'clams');
    if (name !== 'crab' || crabAreas) print.addTo(map);
    for (const [k, g] of Object.entries(groups)) {
      if (k === name) g.addTo(map); else g.remove();
    }
    document.querySelectorAll('[data-view]').forEach((el) => {
      el.hidden = !el.dataset.view.split(' ').includes(name);
    });
    document.querySelectorAll('.nav a[data-tab]').forEach((a) => {
      if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    map.closePopup(); closeCrab();
    $('field').className = 'field ' + name + (onFloor() ? ' floor' : '');   // the clam view gives the map less room, so tell it to measure again
    map.invalidateSize({ animate: false });
    if (name === 'clams' && area) { frameArea(true); pickBeach(picked); return; }
    if ((changed || (opts && opts.refit)) && bounds[name]) map.fitBounds(bounds[name], { padding: [12, 12], animate: false });
  }

  function viewFromHash() {
    const h = location.hash.slice(1);
    if (/^seafloor(\/|$)/.test(h)) return 'crab';
    if (h === 'tides') return 'clams';
    return groups[h] ? h : 'crab';
  }
  window.addEventListener('hashchange', () => {
    // Switching between the map and the seafloor leaves the map as it was: same place, same zoom, same open label
    if (view === 'crab' && viewFromHash() === 'crab' && (floor || onFloor())) {
      const was = floor;
      if (!was) mapPick = crabPick;
      $('field').classList.toggle('floor', onFloor());
      showFloor();
      if (was && !floor) {
        const last = $('flip').lastElementChild.href;
        const box = map.getContainer(), size = map.getSize();
        if (box.clientWidth !== size.x || box.clientHeight !== size.y) map.invalidateSize({ animate: false });   // the window changed size meanwhile
        pickCrab(mapPick);
        if (!mapPick) $('flip').lastElementChild.href = last;   // nothing chosen on the map: go back to the seafloor you left
      }
      return;
    }
    setView(viewFromHash(), { refit: true });
    showFloor();
    if (location.hash === '#tides') $('tides').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // The typewriter label used for every popup and for the picture: number and family, name, facts, links.
  const place = (lat, lon) => lat.toFixed(2) + 'N ' + Math.abs(lon).toFixed(2) + 'W';
  const link = (href, text) => '<a href="' + href + '" target="_blank" rel="noopener">' + esc(text) + '</a>';
  // The first fact is the status, set a little stronger; mark is the map symbol beside it, if there is one.
  function specimen(id, family, name, facts, links, mark) {
    const [status, ...rest] = facts.filter(Boolean).map(esc);
    return '<div class="sp"><p class="id"><span>' + esc(id) + '</span><span>' + esc(family) + '</span></p><p class="name">' + esc(name) + '</p><p class="status">' + (mark || '') + status + '</p><p class="st">' +
      rest.join('<br>') + '</p><p class="links">' + links.join('') + '</p></div>';
  }
  const POPUP = { minWidth: 110, maxWidth: 200 };
  // One answer in the row under the header: what it is, the answer in large type, a line or two of detail (HTML).
  const fact = (label, value, ...detail) => '<div><p class="label">' + esc(label) + '</p><p class="big">' + esc(value) + '</p>' + detail.filter(Boolean).map((d) => '<p>' + d + '</p>').join('') + '</div>';
  // The third column: pages to look at before digging. Each says what it settles.
  const RULES = 'https://wdfw.wa.gov/fishing/regulations/emergency-rules', LICENSE = 'https://wdfw.wa.gov/licenses/fishing';
  // On a phone the same list sits at the end of the page instead, so the map comes sooner.
  const checks = (name, ...items) => {
    const list = '<ul class="checks">' + items.concat([[RULES, 'Emergency rules', 'last-minute changes'], [LICENSE, 'Licenses', 'what you need to carry']])
      .map(([href, text, why]) => '<li>' + link(href, text) + ' <span>' + esc(why) + '</span></li>').join('') + '</ul>';
    $('check-' + name).innerHTML = list;
    return '<div class="before"><p class="label">Check Before You Go</p>' + list + '</div>';
  };
  // Closures under the first two answers, across both
  const alerts = (list) => { const l = list.filter(Boolean); return l.length ? '<div class="alerts">' + l.map((t) => '<p>' + t + '</p>').join('') + '</div>' : ''; };
  const pills = (names, solid) => '<span class="pills">' + names.map((n) => '<span' + (solid ? ' class="on"' : '') + '>' + esc(n) + '</span>').join('') + '</span>';
  const notice = (text) => text && '<span class="notice">' + esc(text) + '</span>';
  const listing = (names) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

  function showMap() { $('map-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  /* ---------- the seafloor: a second view of the crab map, in the same frame ---------- */
  // #seafloor/<crab area>[/<seafloor>]. The seafloor drawings don't follow the crab areas' edges, so some areas take two:
  // each is listed with the part of the area it shows. The outer coast has none.
  const PARTS = { '8-2': { 'edmonds-everett': 'Everett', skagit: 'Port Susan' }, '9': { 'edmonds-everett': 'Edmonds', 'port-townsend': 'Port Townsend' }, '10': { seattle: '' }, '11': { tacoma: '' }, '12': { 'hood-canal': '' }, '13': { 'south-sound': '' },
    '8-1': { skagit: '' }, '7': { 'san-juans': 'San Juans', bellingham: 'Bellingham' }, '6': { 'port-angeles': 'Port Angeles', 'port-townsend': 'Discovery Bay' } };
  const SEAS = Object.fromEntries(Object.entries(PARTS).map(([id, p]) => [id, Object.keys(p)]));
  const shared = (sea) => Object.values(SEAS).filter((s) => s.includes(sea)).length > 1;
  const onFloor = () => /^#seafloor(\/|$)/.test(location.hash);
  let floor = false, crabPick = null, mapPick = null, crabList = null;   // crabPick: the area last chosen on the map, in the list or on the seafloor

  function pickCrab(a) {
    crabPick = a;
    for (const tr of document.querySelectorAll('.three tbody tr')) tr.classList.toggle('on', !!a && tr.dataset.key === a.id);
    for (const b of $('crab-pick').children) b.setAttribute('aria-pressed', !!a && b.dataset.id === a.id);
    $('flip').lastElementChild.href = '#seafloor' + (a ? '/' + a.id : '');
    if (crabList) for (const x of crabList.areas) { const t = x._tag && x._tag.getElement(); if (t) t.classList.toggle('on', x === a); }
    print.choose(a ? a.rings : null);
  }

  function showFloor() {
    floor = onFloor();
    $('stage').hidden = !floor;
    $('map').inert = floor;
    $('crab-pick').hidden = !floor;
    $('flip').children[floor ? 1 : 0].setAttribute('aria-current', 'true'); $('flip').children[floor ? 0 : 1].removeAttribute('aria-current');
    $('crab-title').textContent = 'Crab Areas'; $('crab-now').hidden = true;
    if (!floor) { $('seas').replaceChildren(); Seafloor.close(); return; }
    if (!crabList) return;   // called again once the areas are known
    const [, id, asked] = location.hash.split('/'), a = crabList.areas.find((x) => x.id === id) || crabPick || crabList.areas.find((x) => x.id === '8-2'), seas = SEAS[a.id] || [], st = crabList.statuses.get(a.id);
    pickCrab(a);
    const row = $('crab-pick'), chip = row.querySelector('[aria-pressed=true]');
    if (chip) row.scrollLeft = chip.offsetLeft - row.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
    $('crab-title').textContent = a.short;
    $('crab-now').hidden = false;
    $('crab-now').textContent = st.open ? 'Open through ' + st.end.replace(/, \d{4}$/, '') + (st.window.openNorthOf || st.window.openWestOf ? ', ' + st.note[0].toLowerCase() + st.note.slice(1) : '') : st.detail && /^Closed/.test(st.detail) ? st.detail : st.label;
    const sea = seas.includes(asked) ? asked : seas[0];
    // The rest of the area is a signpost on the edge of the drawing, pointing the way the water goes on
    const rest = seas.find((x) => x !== sea);
    $('seas').innerHTML = rest ? '<a href="#seafloor/' + a.id + '/' + rest + '" title="The rest of area ' + a.id + '">' + esc(PARTS[a.id][rest]) + ' <i aria-hidden="true">→</i></a>' : '';
    if (sea) Seafloor.open(sea, shared(sea) && sea === seas[0] ? a.label : null, rest);
    else Seafloor.none('There’s no seafloor drawing of ' + a.short + '. They cover Puget Sound, the San Juans and the eastern Strait.');
  }

  /* ---------- crab ---------- */
  // Annual windows ("annual": true, MM-DD) repeat every year; from > to crosses New Year.
  function annualMatch(w, today) {
    const md = today.slice(5), y = +today.slice(0, 4);
    const inside = w.from <= w.to ? (md >= w.from && md <= w.to) : (md >= w.from || md <= w.to);
    if (inside) return { inside: true, end: (md <= w.to ? y : y + 1) + '-' + w.to };
    return { inside: false, start: (md < w.from ? y : y + 1) + '-' + w.from };
  }

  function crabStatus(area, cfg, today) {
    for (const w of area.windows) {
      if (w.annual) {
        const m = annualMatch(w, today);
        if (m.inside) return { open: true, label: 'Open', detail: 'Through ' + fmtYMD(m.end, true), end: fmtYMD(m.end, true), note: w.note || '', window: w };
      } else if (today >= w.from && today <= w.to) {
        return { open: true, label: 'Open', detail: 'Through ' + fmtYMD(w.to, true), end: fmtYMD(w.to, true), note: w.note || '', window: w };
      }
    }
    const starts = area.windows.map((w) => (w.annual ? annualMatch(w, today).start : w.from)).filter((d) => d > today).sort();
    if (!area.seasonal) {
      return { open: false, label: 'Closed', detail: starts[0] ? 'Opens ' + fmtYMD(starts[0]) : 'Check WDFW', end: '—', note: area.closedNote || '' };
    }
    const next = area.windows.filter((w) => !w.annual && w.from > today).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
    if (next) return { open: false, label: 'Closed', detail: 'Opens ' + fmtYMD(next.from), end: '—', note: next.note || '' };
    if (today >= cfg.checkWdfwFrom) return { open: false, label: 'Check WDFW', detail: 'Summer dates may be out', end: '—', note: '' };
    if (today > cfg.lastConfiguredDate) return { open: false, label: 'Closed until summer', detail: 'Dates usually set in June', end: '—', note: '' };
    return { open: false, label: 'Closed', detail: 'Closed for ' + cfg.season.toLowerCase(), end: '—', note: '' };
  }

  // Ocean areas run ~300 mi offshore: zoom to the label instead of the whole polygon.
  function focusArea(a) {
    const b = a._layer.getBounds();
    if (b.getEast() - b.getWest() > 1.5) map.setView(a.label, 9);
    else map.fitBounds(b, { padding: [20, 20] });
    openCrab(a);
  }

  const plainNote = (n) => n.replace(/^Pots; other gear open year-round$/, 'These dates are for crab pots. Other gear, like ring nets, is open all year.')
    .replace(/^Pots; other gear and Columbia River open year-round$/, 'The Columbia River is open all year too.');
  // The part of a ring where keep(point) is true, cut along a line of latitude (axis 1) or longitude (axis 0).
  function clipRing(ring, axis, at, above) {
    const inside = (p) => (above ? p[axis] >= at : p[axis] <= at), out = [];
    ring.forEach((q, i) => {
      const p = ring[(i || ring.length) - 1];
      if (inside(p) !== inside(q)) {
        const t = (at - p[axis]) / (q[axis] - p[axis]);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
      if (inside(q)) out.push(q);
    });
    if (out.length) out.push(out[0]);
    return out;
  }
  // Split an area the season only partly opens, so the closed part is hatched too.
  function printAreas(rings, st) {
    const w = st.window || {};
    const cut = w.openNorthOf ? [1, w.openNorthOf, true] : w.openWestOf ? [0, w.openWestOf, false] : null;
    if (!st.open || !cut) return [{ rings, closed: !st.open }];
    const part = (above) => rings.map((r) => clipRing(r, cut[0], cut[1], above)).filter((r) => r.length > 3);
    return [{ rings: part(cut[2]), closed: false }, { rings: part(!cut[2]), closed: true }];
  }

  // Each area's name and date sit on land beside it, with a line to its water. [lat, lon] of the near end of the name, and the side it runs to.
  // The outer coast has open sea to write on, so those names have no line.
  const BESIDE = { '8-2': [48.02, -122.18, 'right'], '9': [47.86, -122.27, 'right'], '10': [47.62, -122.25, 'right'], '11': [47.38, -122.25, 'right'], '12': [47.7, -122.99, 'left'], '13': [47.09, -122.52, 'right'],
    '8-1': [48.3, -122.34, 'right'], '7': [48.62, -122.38, 'right'], '6': [48.02, -123.2, 'bottom'], '5': [48.06, -124.15, 'bottom'], '4': [48.2, -124.5, 'bottom'], '2-2': [46.95, -123.7, 'right'], '2-1': [46.55, -123.7, 'right'] };
  const REACH = 120;   // close in, a name stays within this many pixels of its water
  let placeNames = () => {};
  Object.assign(map.createPane('leads').style, { zIndex: 655, pointerEvents: 'none' });   // over the names' soft edges, so each line reaches its box
  // Choosing an area opens its name where it stands, so the water stays in view: any note, the seafloor and a way to close it.
  let opened = null;
  function openCrab(a, at) {
    if (opened && opened !== a) { const was = opened; opened = null; was._spot = null; showName(was); }
    opened = a;
    a._spot = at && !inView(a) ? at : null;   // close in, the name's own place may be out of sight: open it where you tapped
    pickCrab(a); placeNames(); showName(a);
  }
  function closeCrab() {
    const a = opened;
    if (!a) return;
    opened = null; a._spot = null;
    if (!floor && crabPick === a) pickCrab(null);
    placeNames(); showName(a);
  }
  const inView = (a) => map.getBounds().pad(-0.04).contains(a.label);   // a name whose water is out of view would only be a scrap at the edge
  function nameHTML(a, st) {
    const note = st.open ? plainNote(st.note) : /^Closed for/.test(st.detail) ? '' : st.detail;
    return '<b>' + esc(a.id) + '</b> ' + esc(a.short) + '<i>' + (st.open ? 'to ' + st.end.replace(/, \d{4}$/, '') : /^Closed/.test(st.label) ? 'closed' : 'check WDFW') + '</i>' +
      (opened === a ? '<button type="button" class="shut-name" aria-label="Close">×</button>' + (note ? '<p>' + esc(note) + '</p>' : '') + (SEAS[a.id] ? '<a href="#seafloor/' + a.id + '">Seafloor</a>' : '') : '');
  }
  function showName(a) {
    const el = a._tag && a._tag.getElement();
    if (!el) return;
    const open = opened === a, see = open || inView(a);
    if (el.classList.contains('open') !== open) {
      el.classList.remove('open'); el.style.margin = '';
      const low = el.offsetHeight;
      el.classList.toggle('open', open);
      // A name to the left of its water only has the room between it and the frame
      el.style.maxWidth = open && a._tag.options.direction === 'left' ? Math.max(118, Math.min(190, map.latLngToContainerPoint(a._tag.getLatLng()).x - 8)) + 'px' : '';
      a._tag.setContent(nameHTML(a, crabList.statuses.get(a.id)));
      a._grow = open ? (el.offsetHeight - low) / 2 : 0;
    }
    el.style.visibility = see ? '' : 'hidden';
    for (const l of [a._lead, a._end]) if (l) { const o = see && !a._spot ? 1 : 0; if (l.options.opacity !== o) l.setStyle({ opacity: o, fillOpacity: o }); }
    if (!open) return;
    // It opens downward from the name, and stays inside the frame
    const down = a._tag.options.direction === 'bottom' ? 0 : a._grow;
    el.style.margin = down + 'px 0 0 0';
    const m = $('map').getBoundingClientRect(), t = el.getBoundingClientRect(), into = (lo, hi, a0, a1) => (hi > a1 - 8 ? a1 - 8 - hi : lo < a0 + 8 ? a0 + 8 - lo : 0);
    if (a._spot || inView(a)) el.style.margin = down + into(t.top, t.bottom, m.top, m.bottom) + 'px 0 0 ' + into(t.left, t.right, m.left, m.right) + 'px';
  }
  // Under the mouse: the name takes a pale tint and the shore firms up a little, less than when chosen
  const mouse = matchMedia('(hover: hover)');
  let hinted = null, hintWait = 0;
  function hintCrab(a) {
    if (!mouse.matches || a === hinted) return;
    hinted = a;
    for (const x of crabList ? crabList.areas : []) { const el = x._tag && x._tag.getElement(); if (el) el.classList.toggle('near', x === a); }
    clearTimeout(hintWait);
    hintWait = setTimeout(() => print.hint(hinted && hinted !== crabPick ? hinted.rings : null), 60);   // not for every area the mouse crosses
  }
  function nameAreas(areas, statuses) {
    for (const a of areas) {
      const st = statuses.get(a.id), [lat, lon, side] = BESIDE[a.id] || [...a.label, 'center'];
      a._tag = L.tooltip({ permanent: true, opacity: 1, direction: side, offset: [0, 0], className: 'tag area' + (st.open ? '' : ' shut'), interactive: true })
        .setLatLng([lat, lon]).setContent(nameHTML(a, st))
        .on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          const on = e.originalEvent.target;
          if (on.closest('a')) return;
          if (on.closest('button')) closeCrab(); else if (opened !== a) openCrab(a);
        }).on('mouseover', () => hintCrab(a)).on('mouseout', () => hintCrab(null)).addTo(groups.crab);
      if (!BESIDE[a.id]) continue;
      a._lead = L.polyline([a.label, [lat, lon]], { pane: 'leads', color: '#2E4A2E', weight: 1, interactive: false }).addTo(groups.crab);
      a._end = L.circleMarker(a.label, { pane: 'leads', radius: 2, color: '#2E4A2E', weight: 1, fillColor: '#2E4A2E', fillOpacity: 1, interactive: false }).addTo(groups.crab);
    }
    placeNames = () => {
      for (const a of areas) if (a._spot) a._tag.setLatLng(a._spot);
      else if (!BESIDE[a.id]) a._tag.setLatLng(a.label);
      else {
        const p = map.project(a.label), d = map.project(BESIDE[a.id].slice(0, 2)).subtract(p), far = Math.hypot(d.x, d.y), at = map.unproject(p.add(d.multiplyBy(Math.min(1, REACH / far))));
        a._tag.setLatLng(at); a._lead.setLatLngs([a.label, at]);
      }
    };
    placeNames();
  }
  function hideNames() { if (view === 'crab' && crabList) crabList.areas.forEach(showName); }
  map.on('zoomend', () => placeNames()).on('move zoomend moveend', hideNames).on('click', closeCrab);

  async function loadCrab() {
    const errBox = $('crab-error');
    errBox.hidden = true;
    try {
      const [cfg, geo] = await Promise.all([getJSON('data/crab-seasons.json'), getJSON('data/crab-areas.geojson')]);
      const today = todayPacific();
      const byId = new Map(cfg.areas.map((a) => [a.id, a]));
      const statuses = new Map(cfg.areas.map((a) => [a.id, crabStatus(a, cfg, today)]));
      groups.crab.clearLayers(); opened = null;
      crabAreas = []; L.PrintMap.waters = [];
      L.geoJSON(geo, {
        style: { stroke: false, fillOpacity: 0 },   // the engraved map draws the areas; this layer only takes taps
        onEachFeature: (f, lyr) => {
          const a = byId.get(f.properties.AreaName);
          if (!a) return;
          lyr.on('click', (e) => { L.DomEvent.stopPropagation(e); openCrab(a, e.latlng); });
          lyr.on('mouseover', () => hintCrab(a)).on('mouseout', () => hintCrab(null));
          a._layer = lyr;
          const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
          a.rings = polys.flat();
          a.rings.outer = polys.map((p) => p[0]); a.rings.islands = polys.flatMap((p) => p.slice(1));   // the chosen area's line skips its islands
          L.PrintMap.waters.push({ rings: a.rings });
          crabAreas.push(...printAreas(a.rings, statuses.get(a.id)));
        }
      }).addTo(groups.crab);
      if (view === 'crab') print.setAreas(crabAreas).addTo(map);
      nameAreas(cfg.areas, statuses);

      // Name and date carry each row. A note most of a region shares is said once, at the top of its rows.
      const parts = cfg.regions.map((r) => {
        const areas = cfg.areas.filter((a) => a.region === r.id);
        const noteOf = (a) => {   // the status column already says closed, so only add what it doesn't
          const st = statuses.get(a.id);
          return [st.open || /^Closed for/.test(st.detail) ? '' : (st.label === 'Closed until summer' ? st.label + '. ' : '') + st.detail, st.note].filter(Boolean).join('. ');
        };
        const notes = areas.map(noteOf);
        const shared = notes.find((n) => n && notes.filter((m) => m === n).length > areas.length / 2);
        const part = table(['Area', r.name, 'Open Until'], areas.map((a) => {
          const st = statuses.get(a.id), sub = noteOf(a) === shared ? '' : noteOf(a);
          return { open: st.open, key: a.id, cells: [a.id, { name: a.short, sub: plainNote(sub), go: () => { showMap(); if (floor) location.hash = '#seafloor/' + a.id; else if (a._layer) focusArea(a); } }, st.open ? st.end.replace(/, \d{4}$/, '') : /^Closed/.test(st.label) ? 'closed' : 'check WDFW'] };
        }));
        if (shared) part.querySelector('tbody').insertAdjacentHTML('afterbegin', '<tr class="said"><td></td><td colspan="2"><small>' + esc(plainNote(shared)) + '</small></td></tr>');
        part.className = 'three';
        return part;
      });
      ['crab-a', 'crab-b', 'crab-c'].forEach((id, i) => $(id).replaceChildren(parts[i]));
      $('crab-pick').replaceChildren(...cfg.areas.filter((a) => SEAS[a.id]).map((a) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.id = a.id; b.textContent = a.short; b.onclick = () => { location.hash = '#seafloor/' + a.id; }; return b; }));
      crabList = { areas: cfg.areas, statuses };
      pickCrab(crabPick && byId.get(crabPick.id));
      if (floor) showFloor();
      hideNames();

      const open = cfg.areas.filter((a) => statuses.get(a.id).open), shut = cfg.areas.filter((a) => !statuses.get(a.id).open);
      const ends = new Map();
      open.forEach((a) => { const e = statuses.get(a.id).end; ends.set(e, (ends.get(e) || 0) + 1); });
      const next = [...ends].sort((x, y) => Date.parse(x[0]) - Date.parse(y[0]))[0];
      const partly = open.filter((a) => { const w = statuses.get(a.id).window; return w.openNorthOf || w.openWestOf; });
      $('crab-info').innerHTML =
        fact('Open Now', open.length + ' of ' + cfg.areas.length + ' areas', shut.length && 'Closed: ' + esc(listing(shut.map((a) => a.short))) + '.') +
        (next ? fact('Next Closing', next[0].replace(/, \d{4}$/, ''), 'Last day for ' + next[1] + (next[1] > 1 ? ' areas.' : ' area.')) : '') +
        alerts(partly.map((a) => notice(a.short + ': ' + statuses.get(a.id).note[0].toLowerCase() + statuses.get(a.id).note.slice(1) + '.'))) +
        checks('crab', [CRAB_PAGE, 'Crab seasons', 'dates and gear by area'], ['guide.html#crc', 'Catch record card', 'needed for Dungeness in the Sound']);
    } catch (e) {
      print.addTo(map);   // still a map, without the areas
      showError(errBox, 'Crab areas didn\'t load (' + e.message + ').', loadCrab);
    }
  }

  /* ---------- clam & oyster beaches ---------- */
  const KEEP_UPPER = new Set(['SP', 'CP', 'DNR', 'OMH', 'WDFW', 'DFW', 'NWR', 'USFWS', 'US', 'II', 'III']);
  const SMALL = new Set(['of', 'the', 'and', 'at', 'on', 'to', 'in', 'by']);
  function titleCase(name) {
    let first = true;
    return String(name).replace(/[A-Za-z][A-Za-z']*/g, (w) => {
      const up = w.toUpperCase();
      const lo = w.toLowerCase();
      let out;
      if (KEEP_UPPER.has(up)) out = up;
      else if (!first && SMALL.has(lo)) out = lo;
      else if (/^mc./.test(lo)) out = 'Mc' + lo[2].toUpperCase() + lo.slice(3);
      else out = lo[0].toUpperCase() + lo.slice(1);
      first = false;
      return out;
    });
  }

  // Season text in the layer is HTML like "<b>Clams, Mussels & Oysters:</b>&nbsp;&nbsp;Open year-round."
  function parseSeason(html) {
    const text = String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    const i = text.indexOf(':');
    return i > 0 && i < 40 ? { what: text.slice(0, i).trim(), rule: text.slice(i + 1).trim() } : { what: '', rule: text };
  }
  const shortRule = (r) => r.replace(/^Open /, '').replace(/,? \d{4}/, '').replace(/ only\.?$/, '').replace(/\.$/, '');

  // Kinds: open | cond | season (WDFW season closed / unclassified) | tox (DOH health closure).
  // DOH marks a beach "Closed" for both reasons; DFWOpen tells them apart (1 = WDFW season open,
  // so the closure is DOH's).
  // Same rule DOH uses for its combined status: a health closure first, then WDFW's season, then the beach's own rating.
  const statusOf = (a) => (a.finalstatus === 'Closed' ? 'Closed' : a.DFWOpen === 0 ? 'WDFW Harvest Seasons Closed' : a.finalstatus);
  const RANK = { open: 1, cond: 2, season: 3, tox: 4 };
  function kindOf(a) {
    const s = String(statusOf(a) || '').trim().toLowerCase();
    if (s === 'open') return 'open';
    if (s === 'conditionally open') return 'cond';
    if (s === 'closed' && a.DFWOpen === 1) return 'tox';
    return 'season';
  }
  function statusLabel(b) {
    if (b.kind === 'open') return 'Open';
    if (b.kind === 'cond') return 'Conditionally open';
    if (b.kind === 'tox') return b.polluted ? 'Health closure: pollution' : 'Health closure';
    if (/unclassified/i.test(b.status)) return 'Unclassified (not monitored)';
    return 'Closed for the season';
  }

  // Marks are ink on paper, told apart by shape so they don't rely on color. All of them are painted on one canvas that moves as a
  // piece: hundreds of separate elements made pinching lag on phones. The sizes match .pin in specimen.css, which the legend uses.
  const dots = L.canvas({ pane: 'beaches', padding: 0.4 });
  const DOT = { open: [17, 9], cond: [17, 9], tox: [13, 7], season: [9, 4] };   // width up close, and zoomed out
  const BeachDot = L.CircleMarker.extend({
    options: { renderer: dots, radius: 14, interactive: false },
    _updatePath() {
      const g = dots._ctx;
      if (!dots._drawing || this._empty()) return;
      const { kind, on, away } = this.options, far = map.getZoom() < 10, { x, y } = this._point;
      const w = far ? 1.2 : kind === 'season' ? 1.5 : 2, R = (on && far ? 13 : DOT[kind][far ? 1 : 0]) / 2, halo = on ? 1.5 : far ? 1 : 1.5;
      const ring = (from, to, color) => { g.beginPath(); g.arc(x, y, (from + to) / 2, 0, 7); g.lineWidth = to - from; g.strokeStyle = color; g.stroke(); };   // side by side, never stacked, so faded marks stay clean
      g.save();
      g.globalAlpha = away && !on ? 0.4 : 1;
      if (on) ring(R + halo, R + (far ? 3.5 : 4), INK);
      ring(R, R + halo, PAPER); ring(R - w, R, INK);
      const half = (from, to, color) => { g.beginPath(); g.arc(x, y, R - w, from, to); g.fillStyle = color; g.fill(); }, fill = kind === 'tox' ? CORAL : kind === 'open' ? GOLD : PAPER;
      if (kind === 'cond') { half(Math.PI / 2, Math.PI * 1.5, GOLD); half(-Math.PI / 2, Math.PI / 2, PAPER); } else half(0, 7, fill);
      if (kind === 'tox' && !far) { const c = (R - w) * 0.72; g.beginPath(); g.moveTo(x - c, y - c); g.lineTo(x + c, y + c); g.moveTo(x + c, y - c); g.lineTo(x - c, y + c); g.lineWidth = 1.6; g.strokeStyle = INK; g.stroke(); }
      g.restore();
    },
    mark(on, away) {
      if (on === this.options.on && away === this.options.away) return;
      this.options.on = on; this.options.away = away;
      if (!this._map) return;
      if (on) this.bringToFront(); else this.redraw();
    }
  });
  // The canvas lets taps through, so find what is under the finger here: a beach within reach, else the area it falls in.
  function under(e) {
    let best = null, near = 1;
    for (const m of markersByKey.values()) {
      const d = map.latLngToContainerPoint(m.getLatLng()).distanceTo(e.containerPoint) / (goes(m.beach) ? 14 : 9);
      if (d < near) { near = d; best = m.beach; }
    }
    return { beach: best, area: best ? best.area : AREAS.find((a) => a.ring && within(a.ring, e.latlng.lng, e.latlng.lat)) };
  }
  map.on('click', (e) => { if (view !== 'clams') return; const { beach, area: a } = under(e); if (beach) pickBeach(beach); else if (a) pickArea(a); });
  if (matchMedia('(hover: hover)').matches) map.on('mousemove', (e) => {
    const box = map.getContainer(), at = view === 'clams' ? under(e) : {};
    box.style.cursor = at.area ? 'pointer' : '';
    box.title = at.beach ? at.beach.name + ': ' + statusLabel(at.beach).toLowerCase() : '';
  });
  const markersByKey = new Map();
  const onZoom = () => { for (const el of [map.getContainer(), $('legend')]) el.classList.toggle('far', map.getZoom() < 10); };   // the legend shows the pins as drawn
  map.on('zoomend', onZoom);
  onZoom();

  function milesFromSeattle(lat, lon) {
    const R = 3958.8, toR = Math.PI / 180;
    const dLat = (lat - SEATTLE[0]) * toR, dLon = (lon - SEATTLE[1]) * toR;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(SEATTLE[0] * toR) * Math.cos(lat * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // The layer repeats beaches (same name + coords), sometimes with different statuses: worst row wins.
  function mergeBeaches(features) {
    const byKey = new Map(), polluted = (a) => a.classification === 'Closed' && a.reasondescription !== 'Other';
    for (const f of features) {
      const a = {};
      for (const [k, v] of Object.entries(f.attributes || {})) a[k.split('.').pop()] = v;   // names arrive as GISDB.sde.vBeachStatus.beachname
      const lon = Number(a.Midx), lat = Number(a.Midy);
      if (!a.beachname || !isFinite(lat) || !isFinite(lon)) continue;
      const key = a.beachname + '|' + lat.toFixed(6) + '|' + lon.toFixed(6);
      const kind = kindOf(a);
      const species = String(a.allspeciedescriptions || '').split(',').map((s) => s.trim()).filter((s) => s && !/^(scallops?|none)$/i.test(s));
      let b = byKey.get(key);
      if (!b) {
        b = { key, raw: a.beachname, name: titleCase(a.beachname), county: a.countyname, lat, lon, kind,
          status: statusOf(a), polluted: polluted(a), species: new Set(), clam: null, oyster: null };
        byKey.set(key, b);
      } else if (RANK[kind] > RANK[b.kind]) {
        b.kind = kind; b.status = statusOf(a); b.polluted = polluted(a);
      }
      species.forEach((s) => b.species.add(s));
      // For the razor beaches: when DOH last refreshed the record, its comment, and whether any stretch exempts razor clams
      b.updated = Math.max(b.updated || 0, a.updated || 0);
      b.comment = b.comment || a.beachcomment || '';
      b.exemptsRazors = b.exemptsRazors || /excluding razor/i.test(a.allspeciedescriptions || '');
      const c = parseSeason(a.Cseason), o = parseSeason(a.Oseason);
      if (c && !b.clam) b.clam = c;
      if (o && !b.oyster) b.oyster = o;
    }
    const out = [...byKey.values()];
    for (const b of out) {
      b.species = [...b.species];
      if (b.species.some((s) => /^all species$/i.test(s))) b.species = ['All species'];
      b.miles = milesFromSeattle(b.lat, b.lon);
      // Oysters: their own season when the layer gives one, otherwise they share the clam season
      // whenever that season names oysters ("Clams, Mussels & Oysters").
      if (b.oyster) b.oysterRule = b.oyster.rule;
      else if (b.clam && /oyster/i.test(b.clam.what)) b.oysterRule = null;   // same as clams
      else b.oysterRule = undefined;                                           // not stated
    }
    return out;
  }

  function beachPopup(b) {
    const route = 'https://www.google.com/maps/dir/?api=1&destination=' + b.lat.toFixed(5) + ',' + b.lon.toFixed(5);
    const going = b.kind === 'open' || b.kind === 'cond';
    return specimen(place(b.lat, b.lon), b.county + ' Co.', b.name, [statusLabel(b), b.species.length ? 'Closed for ' + b.species.join(', ') : '',
      going && b.clam ? (b.clam.what || 'Season') + ': ' + b.clam.rule : '', going && b.oysterRule ? 'Oysters: ' + b.oysterRule : '',
      b.miles.toFixed(0) + ' mi from Seattle'], [link(route, 'Directions'), link(DOH_MAP, 'DOH map')], '<i class="pin ' + b.kind + '"></i>');
  }

  async function loadBeaches() {
    const errBox = $('beach-error');
    errBox.hidden = true;
    const params = new URLSearchParams({
      where: '1=1',
      outFields: ['beachname', 'countyname', 'finalstatus', 'allspeciedescriptions', 'classification', 'reasondescription', 'beachcomment', 'updated'].map((f) => 'GISDB.sde.vBeachStatus.' + f)
        .concat(['DFWOpen', 'Cseason', 'Oseason', 'Midx', 'Midy'].map((f) => 'GISDB.SDE.ShellfishBeaches.' + f)).join(','),
      returnGeometry: 'false',
      f: 'json'
    });
    try {
      const data = await getJSON(BEACH_LAYER + '/query?' + params.toString());
      if (data.error) throw new Error(data.error.message || 'ArcGIS error');
      if (!Array.isArray(data.features)) throw new Error('unexpected response');
      const all = mergeBeaches(data.features);
      if (!all.length) throw new Error('no beaches returned');
      const beaches = all.filter((b) => {
        const id = RAZOR_IDS[b.raw];
        if (id) { razorDoh.set(id, b); return false; }   // razor beaches live in the Razors view
        return true;
      });

      groups.clams.clearLayers();
      markersByKey.clear();
      const order = ['season', 'tox', 'cond', 'open'];   // open drawn last = on top
      beaches.slice().sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind)).forEach((b) => {
        const m = new BeachDot([b.lat, b.lon], { kind: b.kind });
        m.beach = b;
        m.addTo(groups.clams);
        markersByKey.set(b.key, m);
      });

      const open = beaches.filter((b) => b.kind === 'open' || b.kind === 'cond').sort((x, y) => x.miles - y.miles);
      await showAreas(beaches);

      const nCond = open.filter((b) => b.kind === 'cond').length;
      const updated = Math.max(...all.map((b) => b.updated));
      const on = new Date(updated).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
      const old = Date.now() - updated > 3 * 864e5;   // normally refreshed every day
      $('clam-now').innerHTML = fact('Open Now', open.length ? (open.length - nCond) + ' beaches' : 'None', old ? notice('The state’s data was last updated ' + on + ', so this may be out of date.') : 'State data from ' + on + '.');
    } catch (e) {
      showError(errBox, 'Beach status didn\'t load (' + e.message + '). Use the state safety map instead.', loadBeaches);
      $('clam-now').innerHTML = fact('Open Now', 'Not available');
    }
  }

  /* ---------- areas: the flat map chooses one, the drawing shows it close up ---------- */
  // The outlines are in data/areas.json. scripts/engrave.html cuts each drawing along the same line, so run it again after moving one.
  // tide: the NOAA station that stands for the area. tag: where the name sits on the map. far: off the edge of the usual view.
  const AREAS = [
    { id: 'vashon', tide: ['9446254', 'Burton, on Vashon', 47.4, -122.46], name: 'Vashon & Tacoma', label: 'Vashon', tag: [47.4, -122.08] },
    { id: 'central', tide: ['9447130', 'Seattle', 47.6, -122.34, 'Dyes and Sinclair inlets run a little later.'], name: 'Seattle & Kitsap', label: 'Seattle', tag: [47.66, -122.08] },
    { id: 'south-sound', tide: ['9446583', 'McMicken Island, in Case Inlet', 47.25, -122.86, 'The far ends of the inlets run later.'], name: 'South Sound', tag: [47.09, -122.93] },
    { id: 'hood-canal', tide: ['9445293', 'Pleasant Harbor', 47.67, -122.91], name: 'Hood Canal', tag: [47.7, -123.2] },
    { id: 'whidbey', tide: ['9444900', 'Port Townsend', 48.11, -122.76, 'Everett and the east side of Whidbey run later.'], name: 'Whidbey & Port Townsend', short: 'Whidbey', tag: [48.17, -122.24] },
    { id: 'san-juans', tide: ['9449880', 'Friday Harbor', 48.55, -123.01, 'Birch Bay and Bellingham can differ.'], name: 'San Juans & North', short: 'San Juans', tag: [48.86, -123.06] },
    { id: 'strait', tide: ['9444090', 'Port Angeles', 48.12, -123.44, 'Neah Bay runs earlier, Sequim later.'], name: 'Strait of Juan de Fuca', short: 'Strait', tag: [48.17, -123.2], far: true, from: 'south' },
    { id: 'coast', tide: ['9440747', 'Nahcotta, in Willapa Bay', 46.5, -124.02, 'Grays Harbor runs at a different time.'], name: 'Willapa Bay & Grays Harbor', short: 'Coast', tag: [46.66, -123.55], far: true }
  ];
  const START = 'vashon', IDLE = { weight: 1.2, opacity: 0.75, fillOpacity: 0 }, CHOSEN = { weight: 2.5, opacity: 1, fillOpacity: 0.3 };
  let scenes = {}, picked = null, moving = false;   // moving: gliding to another area
  function within(ring, x, y) {
    let on = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) on = !on;
    }
    return on;
  }
  const goes = (b) => b.kind === 'open' || b.kind === 'cond';

  async function showAreas(beaches) {
    const [drawn, rings] = await Promise.all([getJSON('data/scenes.json').catch(() => ({})), getJSON('data/areas.json')]);   // without the drawings the map and lists still work
    scenes = drawn;
    for (const a of AREAS) a.ring = rings[a.id];
    for (const a of AREAS) { a.beaches = []; if (a.frame) { a.frame.remove(); a.sign.remove(); } }
    for (const b of beaches) {
      b.area = AREAS.find((a) => within(a.ring, b.lon, b.lat)) ||   // a new beach outside every outline goes with the nearest one
        AREAS.reduce((best, a) => { const d = Math.min(...a.ring.map(([x, y]) => Math.hypot((x - b.lon) * 0.67, y - b.lat))); return !best || d < best.d ? { a, d } : best; }, null).a;
      b.area.beaches.push(b);
    }
    $('areas').replaceChildren(...AREAS.map((a) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = esc(a.short || a.name) + ' <i>' + a.beaches.filter(goes).length + '</i>';
      btn.setAttribute('aria-label', a.name + ', ' + a.beaches.filter(goes).length + ' open');
      btn.addEventListener('click', () => pickArea(a));
      a.button = btn;
      a.frame = L.polygon(a.ring.map(([x, y]) => [y, x]), Object.assign({ className: 'frame', color: INK, fillColor: GOLD, interactive: false }, IDLE)).addTo(groups.clams);
      a.sign = L.marker(a.tag, { icon: L.divIcon({ className: 'area-tag', html: '<span>' + esc(a.label || a.short || a.name) + '</span>', iconSize: [0, 0] }), keyboard: false, zIndexOffset: 5000 }).on('click', () => pickArea(a)).addTo(groups.clams);
      return btn;
    }));
    const again = picked && beaches.find((b) => b.key === picked.key);   // a refresh keeps your place
    pickArea(again ? again.area : area || AREAS.find((a) => a.id === START), again);
  }

  // The map holds still while you choose, so you keep your bearings. It only moves, slowly, when the area is out of view.
  const extent = (list) => L.latLngBounds(list.map((b) => [b.lat, b.lon]));
  function frameArea(first) {
    if (!area.beaches.length || (!first && !moving && map.getBounds().contains(area.frame.getBounds()))) return;
    const to = area.far ? area.frame.getBounds() : extent(AREAS.filter((a) => !a.far).flatMap((a) => a.beaches)), o = { padding: [12, 12] };
    if (first || matchMedia('(prefers-reduced-motion: reduce)').matches) map.fitBounds(to, { ...o, animate: false });
    else { moving = true; map.once('moveend', () => { moving = false; }); map.flyToBounds(to, { ...o, duration: 1.6, easeLinearity: 0.2 }); }
  }

  function pickArea(a, beach) {
    const first = !area;
    area = a;
    for (const x of AREAS) {
      x.button.setAttribute('aria-pressed', x === a);
      x.frame.setStyle(x === a ? CHOSEN : IDLE);
      const t = x.sign.getElement();
      if (t) t.classList.toggle('on', x === a);
    }
    a.frame.bringToFront();
    const row = $('areas');   // on a phone the areas are one swipeable line: keep the chosen one in sight
    row.scrollTo({ left: a.button.offsetLeft - row.offsetLeft - (row.clientWidth - a.button.offsetWidth) / 2, behavior: first ? 'auto' : 'smooth' });
    a.keys = new Set(a.beaches.map((x) => x.key));
    const open = a.beaches.filter(goes).sort((x, y) => x.miles - y.miles);
    $('area-name').textContent = a.name;
    drawScene(a);
    // Every beach here: open first, then conditional, health closures and the rest, nearest first in each
    const order = ['open', 'cond', 'tox', 'season'], all = a.beaches.slice().sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || x.miles - y.miles);
    const cap = Math.max(10, open.length + 5), list = table(['Beach', 'Status', 'Miles'], all.map((b) => ({
      open: goes(b), key: b.key,
      cells: [{
        name: b.name, mark: b.kind, go: () => { pickBeach(b); drawing.show(b); },
        sub: goes(b) ? [b.species.length ? 'No ' + b.species.join(', ').toLowerCase() : '', b.oysterRule ? 'Oysters ' + shortRule(b.oysterRule).toLowerCase() : ''].filter(Boolean).join('. ') : ''
      }, b.kind === 'open' ? 'open' : b.kind === 'cond' ? 'conditional' : b.kind === 'tox' ? 'health closure' : /unclassified/i.test(b.status) ? 'not monitored' : 'closed', b.miles.toFixed(0)]
    })), { num: [2], cap: all.length - cap < 4 ? all.length : cap });
    $('beach-table').replaceChildren(list);
    if (!open.length) list.insertAdjacentHTML('afterbegin', '<p class="none-open">Nothing is open to dig here right now.</p>');
    loadTides();
    if (view === 'clams') frameArea(first);
    const front = a.spots.filter((s) => goes(s.b) && !s.hidden).sort((p, q) => q.y - p.y)[0];   // start with the open beach nearest the viewer
    pickBeach(beach || (front ? front.b : open[0]) || null);
  }

  // Marks the same beach in the drawing, the list and the map, and fills in its label.
  function pickBeach(b) {
    if (b && b.area !== area) return pickArea(b.area, b);
    picked = b;
    $('beach-card').hidden = !b;
    if (b) $('beach-card').innerHTML = beachPopup(b);
    for (const s of area.spots) s.btn.setAttribute('aria-pressed', s.b === b);
    drawing.names();
    for (const tr of $('beach-table').querySelectorAll('tbody tr')) { const on = !!b && tr.dataset.key === b.key; tr.classList.toggle('on', on); if (on) tr.hidden = false; }
    for (const [key, m] of markersByKey) m.mark(!!b && key === b.key, !area.keys.has(key));
    if (b && view === 'clams' && !moving && !map.getBounds().contains([b.lat, b.lon])) map.panTo([b.lat, b.lon], { duration: 0.8 });
  }

  // A compass lying on the ground of the drawing, so it is tilted and turned the same way
  function compass(p) {
    const e = [p.perX[0] * p.width, p.perX[1] * p.height], n = [-p.perY[0] * p.width, -p.perY[1] * p.height], k = 21 / Math.max(Math.hypot(...e), Math.hypot(...n));
    const at = (north, east) => [0, 1].map((i) => ((n[i] * north + e[i] * east) * k).toFixed(1)).join(' '), line = (...q) => 'M' + q.map((v) => at(...v)).join('L');
    const ring = line(...Array.from({ length: 48 }, (_, i) => [Math.cos(i * Math.PI / 24) * 0.8, Math.sin(i * Math.PI / 24) * 0.8])) + 'Z', [x, y] = at(1.42, 0).split(' ');
    return '<path d="' + ring + '" fill="#F5F0E6" stroke="#2E4A2E"/><path d="' + line([0, 0.8], [0, 0.62]) + line([0, -0.8], [0, -0.62]) + line([-0.8, 0], [-0.62, 0]) + '" stroke="#2E4A2E" fill="none"/>' +
      '<path d="' + line([1.08, 0], [-0.5, 0.34], [-0.22, 0]) + 'Z" fill="#2E4A2E" stroke="#2E4A2E" stroke-width=".8" stroke-linejoin="round"/><path d="' + line([1.08, 0], [-0.5, -0.34], [-0.22, 0]) + 'Z" fill="#F5F0E6" stroke="#2E4A2E" stroke-width=".8" stroke-linejoin="round"/>' +
      '<text x="' + x + '" y="' + y + '" dy=".35em" text-anchor="middle">N</text>';
  }

  /* Zooming a drawing. The picture grows and the dots keep their size, so crowded ones come apart and there is room for names.
     At rest a drawing is part of the page: one finger scrolls past it, and so does scrolling down, as there is nothing to zoom out to. */
  const drawing = (function () {
    const see = $('art-view'), pts = new Map(), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    let z = 1, x = 0, y = 0, W = 0, ratio = 0.5, spots = [], gliding = 0, moved = 0, grip = null;
    const most = () => clamp(2200 / W, 3, 5);   // small screens start smaller, so they go further in
    const base = () => W * ratio, tall = (k) => Math.min(base() * k, Math.max(base(), 300));   // on a phone the window grows with the picture, up to 300 px
    function set(nz, nx, ny) {
      z = clamp(nz, 1, most()); if (z < 1.01) z = 1;
      const H = tall(z);
      x = clamp(nx, W - W * z, 0); y = clamp(ny, H - base() * z, 0);
      see.style.setProperty('--z', z); see.style.setProperty('--x', x + 'px'); see.style.setProperty('--y', y + 'px');
      see.style.height = z > 1 ? H + 'px' : '';
      see.classList.toggle('zoomed', z > 1);
      $('art-home').hidden = $('art-out').disabled = z === 1; $('art-in').disabled = z >= most() - 0.01;
      names();
    }
    const zoomAt = (k, px, py) => { const to = clamp(z * k, 1, most()), f = to / z; set(to, px - (px - x) * f, py - (py - y) * f); };
    function glide(nz, nx, ny) {
      const id = ++gliding, from = [z, x, y], t0 = performance.now(), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 450;
      nz = clamp(nz, 1, most());
      // Aim for one fixed point, so the way there is straight even as the size changes
      (function step(t) {
        if (id !== gliding) return;
        const k = clamp((t - t0) / ms, 0, 1), e = k * k * (3 - 2 * k), now = from[0] * (nz / from[0]) ** e, w = Math.abs(nz - from[0]) < 0.001 ? e : (now - from[0]) / (nz - from[0]);
        set(now, from[1] + (nx - from[1]) * w, from[2] + (ny - from[2]) * w);
        if (k < 1) requestAnimationFrame(step);
      })(t0);
    }
    const by = (k) => { const to = clamp(z * k, 1, most()), f = to / z, px = W / 2, py = tall(z) / 2; glide(to, px - (px - x) * f, tall(to) / 2 - (py - y) * f); };
    const center = (s, to) => glide(to, W / 2 - s.x * W * to, tall(clamp(to, 1, most())) / 2 - s.y * base() * to);

    // Names, once there is room: the chosen beach first, then open ones. Each keeps its side of the dot while it still fits there.
    function names() {
      const H = tall(z), at = spots.map((s) => [x + s.x * W * z, y + s.y * base() * z]), taken = [];
      const rank = (s) => (s.b === picked ? 0 : goes(s.b) ? 1 : s.hidden ? 3 : 2);
      for (const s of spots.slice().sort((a, b) => rank(a) - rank(b))) {
        const i = spots.indexOf(s), [px, py] = at[i];
        let side = '';
        if (z >= 1.5 && px > 0 && px < W && py > 0 && py < H) {
          const w = s.wide || (s.wide = s.tag.offsetWidth + 2), box = { r: [px + 11, py - 9], l: [px - 11 - w, py - 9], b: [px - w / 2, py + 10], t: [px - w / 2, py - 28] };
          side = [s.side, 'r', 'l', 'b', 't'].find((k) => {
            if (!k) return false;
            const [a, b] = box[k];
            return a > 3 && b > 3 && a + w < W - 3 && b + 18 < H - 3 && !(a + w > W - 92 && b < 72) && !(W < 600 && a < 78 && b < 48) &&   // clear of the compass, and of Reset on a phone
              
              !at.some(([u, v], j) => j !== i && u > a - 8 && u < a + w + 8 && v > b - 8 && v < b + 26) && !taken.some(([c, d, o]) => a < c + o + 4 && a + w + 4 > c && b < d + 20 && b + 20 > d);
          }) || '';
          if (side) taken.push([...box[side], w]);
        }
        if (side !== s.side) { s.side = side; s.tag.className = 'nm' + (side ? ' on ' + side : ''); }
      }
    }

    const here = (e) => { const b = see.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    see.addEventListener('pointerdown', (e) => { if (e.button) return; if (!pts.size) moved = 0; pts.set(e.pointerId, here(e)); grip = null; gliding++; });
    see.addEventListener('pointermove', (e) => {
      const was = pts.get(e.pointerId), p = here(e);
      if (!was) return;
      pts.set(e.pointerId, p);
      if (pts.size === 1) {
        if (z === 1) return;
        moved += Math.hypot(p[0] - was[0], p[1] - was[1]);
        if (moved < 5) return;
        if (!see.hasPointerCapture(e.pointerId)) see.setPointerCapture(e.pointerId);
        set(z, x + p[0] - was[0], y + p[1] - was[1]);
      } else if (pts.size === 2) {
        moved = 99;
        const [a, b] = [...pts.values()], g = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
        if (grip) { x += g.c[0] - grip.c[0]; y += g.c[1] - grip.c[1]; zoomAt(g.d / Math.max(1, grip.d), ...g.c); }
        grip = g;
      }
    });
    const lift = (e) => { pts.delete(e.pointerId); grip = null; };
    for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, lift);
    see.addEventListener('click', (e) => { if (moved >= 5) { e.preventDefault(); e.stopPropagation(); } moved = 0; }, true);   // the end of a drag is not a tap on a dot
    see.addEventListener('dragstart', (e) => e.preventDefault());
    for (const n of ['touchstart', 'touchmove']) see.addEventListener(n, (e) => { if (e.cancelable && (e.touches.length > 1 || (z > 1 && n === 'touchmove'))) e.preventDefault(); }, { passive: false });
    // Two fingers on a trackpad zoom, as on the map. Each swipe belongs to the drawing or to the page from start to finish:
    // the page's if it began elsewhere, or began downward at rest, so nobody is caught on the way to the list.
    let last = 0, mine = false;
    window.addEventListener('wheel', (e) => {
      const now = performance.now(), pinch = e.ctrlKey || e.metaKey;
      if (now - last > 180 || pinch) mine = see.contains(e.target) && (pinch || z > 1 || e.deltaY < 0);
      last = now;
    }, { passive: true, capture: true });
    see.addEventListener('wheel', (e) => {
      if (!mine) return;
      e.preventDefault(); gliding++;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      zoomAt(Math.exp(-(e.ctrlKey || e.metaKey ? clamp(dy, -30, 30) * 0.01 : clamp(dy, -120, 120) * 0.0028)), ...here(e));
    }, { passive: false });
    let grown = 1;   // Safari's trackpad pinch
    see.addEventListener('gesturestart', (e) => { e.preventDefault(); grown = 1; gliding++; });
    see.addEventListener('gesturechange', (e) => { e.preventDefault(); if (pts.size) return; zoomAt(e.scale / grown, ...here(e)); grown = e.scale; });
    see.addEventListener('focusin', (e) => {   // tabbing to a dot that is out of sight
      const s = spots.find((q) => q.btn === e.target);
      if (!s || z === 1 || !e.target.matches(':focus-visible')) return;
      const px = x + s.x * W * z, py = y + s.y * base() * z;
      if (px < 16 || py < 16 || px > W - 16 || py > tall(z) - 16) center(s, z);
    });
    $('art-in').onclick = () => by(1.6); $('art-out').onclick = () => by(1 / 1.6); $('art-home').onclick = () => glide(1, 0, 0);
    new ResizeObserver(() => { const w = see.clientWidth; if (!w || w === W) return; const f = W ? w / W : 1; W = w; set(z, x * f, y * f); }).observe(see);
    return {
      names,
      /** A drawing has gone up: its shape and its dots. fresh: a different drawing, so start from the whole of it. */
      hang(p, list, fresh) { ratio = p.height / p.width; spots = list; see.style.setProperty('--shape', p.width + '/' + p.height); W = see.clientWidth || W; if (fresh) { gliding++; set(1, 0, 0); } else set(z, x, y); },
      /** Bring a beach chosen from the list into the clear: zoom only if other dots crowd it, move only if it is out of sight. */
      show(b) {
        const s = spots.find((q) => q.b === b);
        if (!s || !W) return;
        const near = Math.min(1e9, ...spots.filter((q) => q !== s).map((q) => Math.hypot((q.x - s.x) * W, (q.y - s.y) * base()))), px = x + s.x * W * z, py = y + s.y * base() * z;
        if (near * z < 13) center(s, clamp(24 / Math.max(near, 1), Math.max(z, 1.6), most()));
        else if (px < 16 || py < 16 || px > W - 16 || py > tall(z) - 16) center(s, z);
      }
    };
  })();

  function drawScene(a) {
    const p = scenes[a.id];
    a.spots = [];
    $('pins').replaceChildren();
    $('art').hidden = !p;
    $('art-none').hidden = !!p;
    $('art-key').hidden = $('art-tools').hidden = !p;
    if (!p) return;
    $('compass').innerHTML = compass(p);
    const src = 'images/scenes/' + a.id + '.webp?v=' + p.v, old = $('art-img');   // ?v= so a phone never keeps an old drawing
    const world = 256 * 2 ** p.zoom, N = Math.sqrt(p.seen.length);
    const inBox = (lat, lon) => { const s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * world - p.x0, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world - p.y0]; };
    const onArt = (gx, gy) => [0, 1].map((i) => p.origin[i] + gx * p.perX[i] + gy * p.perY[i]);
    const fresh = old.getAttribute('src') !== src;
    if (fresh) {
      // A new picture each time, never the old one stretched to fit. Until it is ready, the area's own outline shimmers in its place.
      const img = new Image(), art = $('art');
      img.id = 'art-img'; img.width = p.width; img.height = p.height;
      img.alt = 'Drawing of ' + a.name + ' seen from the ' + (a.from || 'southeast');
      $('art-wait').style.clipPath = 'polygon(' + a.ring.map(([lon, lat]) => onArt(...inBox(lat, lon)).map((v) => (v * 100).toFixed(2) + '%').join(' ')).join(',') + ')';
      art.classList.add('waiting');
      img.src = src;
      old.replaceWith(img);
      const show = () => { if ($('art-img') === img) art.classList.remove('waiting'); };
      img.decode().then(show, show);
    }
    for (const b of a.beaches) {
      if (b.kind === 'season') continue;
      const [gx, gy] = inBox(b.lat, b.lon);
      const seen = gx < 0 || gy < 0 || gx >= p.boxW || gy >= p.boxH ? '2' : p.seen[Math.floor(gy / p.boxH * N) * N + Math.floor(gx / p.boxW * N)];
      if (seen === '2') continue;   // just outside the drawing: still in the list and on the map
      const [x, y] = onArt(gx, gy), btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'spot ' + b.kind + (seen === '0' ? ' behind' : ''); btn.title = b.name + (seen === '0' ? ' (behind the hill)' : '');
      btn.setAttribute('aria-label', b.name + ', ' + statusLabel(b).toLowerCase());
      btn.style.left = x * 100 + '%'; btn.style.top = y * 100 + '%';
      btn.addEventListener('click', () => pickBeach(b));
      const tag = document.createElement('span');
      tag.className = 'nm'; tag.textContent = b.name; tag.setAttribute('aria-hidden', 'true'); tag.style.left = btn.style.left; tag.style.top = btn.style.top;
      $('pins').append(btn, tag);
      a.spots.push({ b, btn, tag, side: '', x, y, hidden: seen === '0' });
    }
    const has = { open: 0, cond: 0, tox: 0, behind: 0 };   // only what this drawing shows
    for (const s of a.spots) { has[s.b.kind] = 1; if (s.hidden) has.behind = 1; }
    for (const el of $('art-key').children) el.hidden = !has[el.dataset.kind];
    drawing.hang(p, a.spots, fresh);
  }

  /* ---------- razor clams ---------- */
  const RAZOR_IDS = { 'LONG BEACH': 'long-beach', 'TWIN HARBORS': 'twin-harbors', 'COPALIS': 'copalis', 'MOCROCKS': 'mocrocks', 'KALALOCH': 'kalaloch' };
  const razorDoh = new Map();   // DOH layer status for the razor beaches, keyed by beach id
  const razorLines = new Map();

  function digLabel(dig) {
    const [hh, mm] = dig.low.split(':').map(Number);
    return fmtClock(hh, mm) + ' low, ' + (dig.ft < 0 ? '−' : '') + Math.abs(dig.ft).toFixed(1) + ' ft';
  }

  // today | upcoming | tentative | closed (toxins) | none
  function razorStatus(beach, cfg, today) {
    if (beach.closed) return { kind: beach.toxin ? 'closed' : 'none', label: 'Closed', sub: beach.note || '' };
    const mine = cfg.digs.filter((d) => d.beaches.includes(beach.id) && d.date >= today);
    const now = mine.find((d) => d.date === today);
    if (now && now.status === 'approved') return { kind: 'today', label: 'Dig today', sub: digLabel(now), dig: now };
    if (now) return { kind: 'tentative', label: 'Tentative', sub: 'Today, not yet approved · ' + digLabel(now), dig: now };
    const nextOk = mine.find((d) => d.status === 'approved');
    if (nextOk) return { kind: 'upcoming', label: fmtYMD(nextOk.date), sub: 'Next dig ' + dayName(nextOk.date) + ' · ' + digLabel(nextOk), dig: nextOk };
    const nextT = mine[0];
    if (nextT) return { kind: 'tentative', label: fmtYMD(nextT.date), sub: 'Tentative ' + dayName(nextT.date) + ' · needs toxin approval', dig: nextT };
    const last = cfg.digs.length ? cfg.digs[cfg.digs.length - 1].date : '';
    return { kind: 'none', label: 'No digs', sub: today > last ? 'Schedule ended. Check WDFW' : (beach.note || 'None scheduled') };
  }

  // Beaches are drawn as ruled bars: a black casing, then what sits inside it says the status.
  // The shoreline data wanders round jetties and into bays; the seaward edge is all a bar needs.
  function seaward(latlngs) {
    const west = new Map();
    for (const p of latlngs) { const k = Math.round(p[0] / 0.012); if (!west.has(k) || p[1] < west.get(k)[1]) west.set(k, p); }
    let pts = [...west.values()].sort((p, q) => p[0] - q[0]);
    for (let pass = 0; pass < 3 && pts.length > 4; pass++) {   // drop points well inland of the beach's straight run
      const n = pts.length, my = pts.reduce((a, p) => a + p[0], 0) / n, mx = pts.reduce((a, p) => a + p[1], 0) / n;
      const k = pts.reduce((a, p) => a + (p[0] - my) * (p[1] - mx), 0) / pts.reduce((a, p) => a + (p[0] - my) ** 2, 0);
      pts = pts.filter((p) => p[1] - (mx + k * (p[0] - my)) < 0.01);
    }
    return pts;
  }
  function razorBar(latlngs, kind) {
    const line = (o) => L.polyline(latlngs, Object.assign({ pane: 'beaches', smoothFactor: 4, interactive: false, lineCap: 'butt', lineJoin: 'round' }, o));
    const casing = (w, c, fill) => [line({ color: INK, weight: w }), line({ color: fill || PAPER, weight: w - 3.5 })].concat(c || []);
    const parts = {
      today: () => casing(13, line({ color: INK, weight: 3 }), GOLD),
      upcoming: () => casing(11, line({ color: INK, weight: 4, dashArray: '7 5' }), GOLD),
      tentative: () => casing(11, line({ color: INK, weight: 4, dashArray: '2 6' })),
      closed: () => casing(11, line({ color: INK, weight: 8, dashArray: '2 4' }), CORAL),
      none: () => casing(7)
    }[kind]();
    return { parts, hit: L.polyline(latlngs, { pane: 'beaches', weight: 26, opacity: 0 }) };
  }

  // WDFW announces a dig only after DOH's toxin tests on razor clams pass. DOH can still close a beach afterwards,
  // so if its record is newer than the announcement and doesn't exempt razor clams, say so.
  function razorHealth(st, doh, announced) {
    const approved = st.dig && st.dig.status === 'approved', out = [];
    if (approved) out.push('Toxin tests passed, WDFW ' + fmtYMD(announced));
    if (!doh) return out;
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(doh.updated));
    if (approved && !doh.exemptsRazors && /closed/i.test(doh.status) && day > announced) out.push('But DOH lists it closed as of ' + fmtYMD(day) + '. Check before you go');
    if (st.dig) {
      // DOH's standing advice for these beaches; only the open-data copy carries it, so it's written here (read Dec 2026)
      const most = 15, avoid = /Avoid harvesting[^.]*/i.exec(doh.comment);
      if (avoid) out.push(avoid[0]);
      out.push('DOH advises eating no more than ' + most + ' a month');
    }
    return out;
  }

  function razorPopup(b, st, announced) {
    return specimen(place(b.label[0], b.label[1]), 'Siliqua patula', b.name, [st.kind === 'upcoming' ? 'Next dig ' + dayName(st.dig.date) : st.label,
      st.kind === 'upcoming' ? digLabel(st.dig) : st.sub, ...razorHealth(st, razorDoh.get(b.id), announced)], [link(RAZOR_PAGE, 'WDFW digs'), link(DOH_MAP, 'DOH map')]);
  }

  async function loadRazors() {
    const errBox = $('razor-error');
    errBox.hidden = true;
    try {
      const [cfg, geo] = await Promise.all([getJSON('data/razor-digs.json'), getJSON('data/razor-beaches.geojson')]);
      const today = todayPacific();
      const byId = new Map(cfg.beaches.map((b) => [b.id, b]));
      const statuses = new Map(cfg.beaches.map((b) => [b.id, razorStatus(b, cfg, today)]));

      groups.razors.clearLayers();
      razorLines.clear();
      const bb = L.latLngBounds([]);
      for (const f of geo.features) {
        const b = byId.get(f.properties.id);
        if (!b) continue;
        const st = statuses.get(b.id);
        const latlngs = seaward(f.geometry.coordinates.map(([lon, lat]) => [lat, lon]));
        const bar = razorBar(latlngs, st.kind);
        bar.parts.forEach((p) => p.addTo(groups.razors));
        bar.hit.options.attribution = 'Beaches: <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
        const line = bar.hit.bindPopup(() => razorPopup(b, st, cfg.announced), POPUP).addTo(groups.razors);
        b._tag = L.tooltip({ permanent: true, opacity: 1, direction: 'right', offset: [12, 0], className: 'tag' + (st.kind === 'closed' || st.kind === 'none' ? ' shut' : ''), interactive: false })
          .setLatLng(b.label).setContent(esc(b.name)).addTo(groups.razors);
        const mark = (on) => {
          for (const tr of $('razor-table').querySelectorAll('tbody tr')) tr.classList.toggle('on', on && tr.dataset.key === b.id);
          for (const x of byId.values()) { const t = x._tag && x._tag.getElement(); if (t) t.classList.toggle('on', on && x === b); }
        };
        line.on('popupopen', () => mark(true)).on('popupclose', () => mark(false));
        razorLines.set(b.id, line);
        bb.extend(line.getBounds());
      }
      bounds.razors = bb.isValid() ? bb.pad(0.15) : null;
      if (view === 'razors' && bounds.razors) map.fitBounds(bounds.razors);

      const word = { today: 'today', upcoming: 'approved', tentative: 'tentative', closed: 'closed', none: st0 };
      function st0(st) { return st.label.toLowerCase(); }
      $('razor-table').replaceChildren(table(['Beach', 'Dig', 'Next'], cfg.beaches.map((b) => {
        const st = statuses.get(b.id), w = word[st.kind];
        return {
          open: st.kind !== 'closed' && st.kind !== 'none', key: b.id,
          cells: [{
            name: b.name,
            sub: st.dig ? digLabel(st.dig) : st.sub,
            go: () => {
              const line = razorLines.get(b.id);
              if (!line) return;
              showMap();
              map.fitBounds(line.getBounds(), { padding: [30, 30], maxZoom: 11 });
              setTimeout(() => line.openPopup(), 300);
            }
          }, typeof w === 'function' ? w(st) : w, st.dig ? dayName(st.dig.date) : '']
        };
      })));

      const names1 = (id) => (byId.get(id) || { name: id }).name;
      const names = (ids) => ids.map((id) => (byId.get(id) || { name: id }).name).join(', ');
      const ahead = cfg.digs.filter((d) => d.date >= today);
      if (ahead.length) {
        const NEXT = 4, low = (d) => fmtClock(...d.low.split(':').map(Number));
        $('razor-cal').replaceChildren(cards(ahead.slice(0, NEXT).map((d) => ({ solid: d.status === 'approved', day: d.date === today ? 'Today' : dayName(d.date), big: feet(d.ft) + ' ft', label: low(d),
          text: names(d.beaches), state: d.status }))));
        DigCalendar.draw($('razor-months'), { digs: ahead, skip: NEXT, today, clock: low,
          beaches: cfg.beaches.filter((b) => b.toxin || ahead.some((d) => d.beaches.includes(b.id)))   // a toxin closure can lift mid-season, so that beach keeps its spot
            .sort((p, q) => q.label[0] - p.label[0]),
          describe: (d) => dayName(d.date) + ': ' + names(d.beaches) + '. Low at ' + low(d) + ', ' + feet(d.ft) + ' ft. ' + (d.status === 'approved' ? 'Approved.' : 'Tentative.'),
          detail: (d) => '<p class="when"><b>' + esc(dayName(d.date)) + '</b><span>' + low(d) + ' low, ' + feet(d.ft) + ' ft</span></p><p class="where">' + pills(d.beaches.map(names1), d.status === 'approved') + '<span class="state">' + d.status + '</span></p>',
          why: (d) => (d.status === 'approved' ? 'Toxin tests passed.' : 'Toxin tests come a week or less before.') + ' ' +
            link(TOXIN_PAGE, 'Toxin levels by beach') + ' ' + link(RAZOR_PAGE, 'WDFW announcement') });
      } else {
        $('razor-cal').innerHTML = '<p>No digs listed. Check WDFW for new dates.</p>';
        $('razor-months').hidden = true;
      }
      // The schedule refreshes daily. If that has stopped, say so rather than pass old dates off as current.
      const stale = !cfg.checked || Date.parse(today) - Date.parse(cfg.checked) > 3 * 864e5;
      const coming = ahead.find((d) => d.date > today && d.status === 'approved'), maybe = ahead.find((d) => d.date > today);
      const toxin = cfg.beaches.filter((b) => statuses.get(b.id).kind === 'closed'), now = ahead.find((d) => d.date === today && d.status === 'approved') || coming || maybe, then = coming || maybe;
      const tide = (d) => fmtClock(...d.low.split(':').map(Number)) + ' low, ' + feet(d.ft) + ' ft.', where = (d, ids) => pills(ids.map(names1), d.status === 'approved');
      const open = now && now.date === today ? now.beaches.filter((id) => statuses.get(id).kind === 'today') : [];
      $('razor-info').innerHTML =
        fact('Dig Today', open.length ? 'Yes' : 'No digs', open.length && tide(now), open.length && where(now, open)) +
        (then ? fact('Next Dig' + (then.status === 'approved' ? '' : ', Tentative'), dayName(then.date), tide(then), where(then, then.beaches)) : fact('Next Dig', 'Not announced')) +
        alerts(toxin.map((b) => notice(b.name + ' closed: ' + (/domoic/i.test(b.note) ? 'high domoic acid' : 'toxins') + '.'))) +
        checks('razors', [RAZOR_PAGE, 'WDFW razor digs', 'approved days and beaches'], [DOH_MAP, 'State safety map', 'toxin closures']);
      const note = $('razor-note');
      note.textContent = (stale ? 'This schedule may be out of date. Check WDFW before you go. ' : '') + cfg.hours +
        ($('razor-months').hidden ? ' Tentative dates need toxin approval about a week ahead.' : '') + (cfg.checked ? ' Schedule checked ' + fmtYMD(cfg.checked) + '. ' : ' ');
      note.insertAdjacentHTML('beforeend', link(RAZOR_PAGE, 'See WDFW’s schedule'));
    } catch (e) {
      showError(errBox, 'Razor clam digs didn\'t load (' + e.message + ').', loadRazors);
    }
  }

  /* ---------- tides ---------- */
  // Each area has its own station, so choosing an area changes the chart, the list of lows and the row up top.
  const tideData = new Map();   // station id -> promise of its highs and lows
  let tide = null, week = 0;    // tide: what is on show; week: how many screens later
  function tidesFor(id) {
    const now = TideChart.wall(new Date()), begin = new Date(now - TideChart.DAY).toISOString().slice(0, 10), key = id + begin;   // yesterday too, so the curve starts at midnight
    if (!tideData.has(key)) {
      const url = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=shellfish_map' +
        '&station=' + id + '&begin_date=' + begin.replace(/-/g, '') + '&range=384&datum=MLLW&time_zone=lst_ldt&interval=hilo&units=english&format=json';
      const got = getJSON(url).then((data) => {
        if (data.error) throw new Error(data.error.message || 'NOAA error');
        const pts = (data.predictions || []).map((p) => ({ t: Date.parse(p.t.replace(' ', 'T') + 'Z'), v: parseFloat(p.v), low: p.type === 'L' }));
        if (!pts.length) throw new Error('no predictions returned');
        return pts;
      });
      got.catch(() => tideData.delete(key));
      tideData.set(key, got);
    }
    return tideData.get(key);
  }
  const tDay = (t) => dayName(new Date(t).toISOString().slice(0, 10)), tClock = (t) => { const d = new Date(t); return fmtClock(d.getUTCHours(), d.getUTCMinutes()); };

  function drawTides() {
    if (!tide) return;
    const w = $('tide-chart').clientWidth;
    if (!w) return;   // hidden: drawn when the section opens
    const days = w < 520 ? 3 : w < 860 ? 5 : 7, screens = Math.floor(14 / days), today = Math.floor(tide.now / TideChart.DAY) * TideChart.DAY;
    week = Math.min(week, screens - 1);
    TideChart.draw($('tide-chart'), { pts: tide.pts, from: today + week * days * TideChart.DAY, days, now: tide.now, at: tide.at, day: tDay, clock: tClock, feet,
      label: 'Tide height at ' + tide.place + ' over ' + days + ' days. The lowest tides are listed below. Arrow keys step through highs and lows.' });
    $('tide-back').disabled = !week;
    $('tide-on').disabled = week >= screens - 1;
  }
  $('tide-back').addEventListener('click', () => { week--; drawTides(); });
  $('tide-on').addEventListener('click', () => { week++; drawTides(); });
  new ResizeObserver(drawTides).observe($('tide-chart'));

  async function loadTides() {
    const errBox = $('tides-error'), a = area || AREAS.find((x) => x.id === START), [id, place, lat, lon, caveat] = a.tide;
    errBox.hidden = true;
    $('tide-where').textContent = a.name;
    try {
      const pts = await tidesFor(id);
      if (a !== (area || a)) return;   // another area was chosen meanwhile
      const now = TideChart.wall(new Date()), lows = pts.filter((p) => p.low && p.t >= now), minus = lows.filter((p) => p.v <= -0.05);
      if (!lows.length) throw new Error('no low tides returned');
      tide = { pts, now, place, at: [lat, lon] };
      week = 0;
      drawTides();
      const best = minus.length ? minus : lows.slice().sort((p, q) => p.v - q.v).slice(0, 4).sort((p, q) => p.t - q.t);
      $('tide-list').replaceChildren(table([minus.length ? 'Minus Tides' : 'Lowest Tides', 'Low At', 'Height', 'Light'], best.map((p) => ({ open: true,
        cells: [tDay(p.t), tClock(p.t), feet(p.v) + ' ft', TideChart.dark(p.t, tide.at) ? 'dark' : 'daylight'] }))));
      $('tide-note').innerHTML = 'Get there about an hour before low. Predicted by NOAA for ' + link('https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=' + id, place) + '; nearby beaches can differ.' + (caveat ? ' ' + esc(caveat) : '');
      const n = minus[0] || lows[0];
      $('clam-tide').innerHTML = fact(minus[0] ? 'Next Minus Tide' : 'Next Low Tide', tDay(n.t), tClock(n.t) + ', ' + feet(n.v) + ' ft at ' + esc(place) + '.', '<a href="#tides">Tide chart</a>');
    } catch (e) {
      if (a !== (area || a)) return;
      tide = null;
      for (const el of ['tide-chart', 'tide-list', 'tide-note']) $(el).textContent = '';
      $('clam-tide').innerHTML = fact('Next Minus Tide', 'Not available');
      showError(errBox, 'Tides didn\'t load (' + e.message + ').', loadTides);
    }
  }

  /* ---------- helpers ---------- */
  const feet = (v) => (v <= -0.05 ? '−' : '') + Math.abs(v).toFixed(1);

  // The next digs: tiles side by side, or one line each on a phone. items: [{ solid, day, big, label, text, state }]
  function cards(items) {
    const row = document.createElement('div');
    row.className = 'cards';
    row.innerHTML = items.map((c) => '<div class="card' + (c.solid ? ' solid' : '') + '"><div class="top"><span class="day">' + esc(c.day) + '</span><span class="big">' + esc(c.big) + '</span></div><div class="body"><p class="label">' +
      esc(c.label) + '<span> low tide</span></p><p class="where">' + esc(c.text) + '</p><p class="state">' + esc(c.state) + '</p></div></div>').join('');
    return row;
  }

  // rows: [{ open, cells }]. A cell is text, or { name, sub, go } for a name with a small line under it
  // that jumps to the map when go is given.
  function table(heads, rows, opt) {
    const { cap = 99, num = [], more = true } = opt || {};
    const wrap = document.createElement('div'), t = document.createElement('table');
    t.innerHTML = '<thead><tr>' + heads.map((h, i) => '<th scope="col"' + (num.includes(i) ? ' class="n"' : '') + '>' + esc(h) + '</th>').join('') + '</tr></thead>';
    const body = t.createTBody();
    rows.forEach((r, i) => {
      const tr = body.insertRow();
      if (!r.open) tr.className = 'off';
      if (r.key) tr.dataset.key = r.key;
      tr.hidden = i >= cap;
      r.cells.forEach((c, j) => {
        const td = tr.insertCell();
        if (num.includes(j)) td.className = 'n';
        if (typeof c !== 'object') { td.textContent = c; return; }
        if (c.mark) { td.className = 'marked'; const m = document.createElement('i'); m.className = 'pin ' + c.mark; td.appendChild(m); }
        const name = document.createElement(c.go ? 'button' : 'span');
        name.textContent = c.name;
        if (c.go) {   // the name is the button for keyboards and screen readers, but anywhere on the row works
          name.type = 'button'; name.className = 'go';
          tr.classList.add('pick');
          tr.addEventListener('click', (e) => { if (!e.target.closest('a') && !String(getSelection())) c.go(); });
        }
        td.appendChild(name);
        if (c.sub) { const s = document.createElement('small'); s.textContent = c.sub; td.appendChild(s); }
      });
    });
    wrap.appendChild(t);
    if (more && rows.length > cap) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'more';
      btn.textContent = 'Show all ' + rows.length;
      btn.addEventListener('click', () => { for (const tr of body.rows) tr.hidden = false; btn.remove(); });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  async function getJSON(url) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('timed out');
      throw e;
    } finally {
      clearTimeout(t);
    }
  }

  function showError(box, msg, retry) {
    box.innerHTML = '';
    box.appendChild(document.createTextNode(msg));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Retry';
    btn.addEventListener('click', retry);
    box.appendChild(btn);
    box.hidden = false;
  }

  /* ---------- start ---------- */
  setView(viewFromHash());
  showFloor();
  if (location.hash === '#tides') setTimeout(() => $('tides').scrollIntoView({ block: 'start' }), 0);

  // Re-fetch when the page comes back from the background (widget taps reopen a cached tab).
  let lastLoad = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLoad > 15 * 60 * 1000) {
      lastLoad = Date.now();
      loadBeaches(); loadTides(); loadRazors();
    }
  });

  $('clam-check').innerHTML = checks('clams', [DOH_MAP, 'State safety map', 'toxin and pollution closures'], ['https://wdfw.wa.gov/places-to-go/shellfish-beaches', 'WDFW beach seasons', 'when each beach is open'],
    ['tel:18005625632', '1-800-562-5632', 'recorded toxin closures']);
  loadCrab();
  loadBeaches();
  loadTides();
  loadRazors();

  // Once this view has settled, quietly fetch what the other tabs need, so switching is immediate
  const later = () => setTimeout(() => {
    if (navigator.connection && navigator.connection.saveData) return;
    for (const page of ['guide.html', 'data/seafloors.json']) fetch(page).catch(() => {});
    if (document.fonts) document.fonts.load('italic 1em "Courier Prime"').catch(() => {});
    for (const [name, b] of Object.entries(bounds)) {
      if (name === view || !b) continue;
      const z = Math.round(map.getBoundsZoom(b, false, L.point(24, 24)));
      print.warm(b, name === 'clams' ? z - 1 : z, name === 'clams' ? ['land'] : ['depth', 'land'], map.getSize());   // the clam map is shorter, so it sits a step further out
    }
  }, 1500);
  if (document.readyState === 'complete') later(); else addEventListener('load', later);
})();
