/* Puget Sound shellfish map. Plain JS, no build step.
   One map, three views (tabs): crab areas, clam & oyster beaches, razor clam beaches.
   Each view shows only its own layer and cards. #crab, #clams, #razors pick the view. */
(function () {
  'use strict';

  const SEATTLE = [47.6062, -122.3321];
  const TZ = 'America/Los_Angeles';
  const HOME = [[47.03, -123.16], [48.24, -122.14]];   // Puget Sound, for the default view
  const BEACH_LAYER = 'https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Recreational_Shellfish_Beaches/FeatureServer/0';
  const DOH_MAP = 'https://fortress.wa.gov/doh/biotoxin/biotoxin.html';
  const CRAB_PAGE = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/crab';
  const RAZOR_PAGE = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/razor-clams';
  const COLORS = { crab: '#F28A3C', clam: '#4FD1B8', closed: '#8592A3', tox: '#E5484D', navy: '#0E2238' };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dark = window.matchMedia('(prefers-color-scheme: dark)');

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
    return h + ':' + String(mm).padStart(2, '0') + (hh < 12 ? ' AM' : ' PM');
  }
  function dayName(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ' ' + MONTHS[m - 1] + ' ' + d;
  }

  /* ---------- map ---------- */
  const map = L.map('map', { zoomControl: true, attributionControl: true }).fitBounds(HOME);
  // OSM standard tiles (CARTO's free basemaps now require an API key). Dark mode darkens them with a CSS filter.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  map.createPane('beaches').style.zIndex = 450;

  // Each view owns one layer group; only the active one is on the map.
  const groups = { crab: L.layerGroup(), clams: L.layerGroup(), razors: L.layerGroup() };
  const bounds = { crab: L.latLngBounds(HOME), clams: L.latLngBounds(HOME), razors: null };
  let view = null;

  function setView(name, opts) {
    if (!groups[name]) name = 'crab';
    const changed = name !== view;
    view = name;
    for (const [k, g] of Object.entries(groups)) {
      if (k === name) g.addTo(map); else g.remove();
    }
    document.querySelectorAll('[data-view]').forEach((el) => {
      el.hidden = !el.dataset.view.split(' ').includes(name);
    });
    document.querySelectorAll('.tabs a[data-tab]').forEach((a) => {
      if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if ((changed || (opts && opts.refit)) && bounds[name]) map.fitBounds(bounds[name], { padding: [12, 12] });
  }

  function viewFromHash() {
    const h = location.hash.slice(1);
    if (h === 'tides') return 'clams';
    return groups[h] ? h : 'crab';
  }
  window.addEventListener('hashchange', () => {
    setView(viewFromHash(), { refit: true });
    if (location.hash === '#tides') $('tides').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function showMap() { $('map-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  /* ---------- crab ---------- */
  let crabLayer = null;

  // One rule everywhere: filled orange = open, dashed outline with no fill = closed.
  // Boundary lines contrast with the fill so neighbouring areas stay distinct.
  function areaStyle(st) {
    const edge = dark.matches ? 'rgba(255,255,255,0.9)' : 'rgba(14,34,56,0.8)';
    return st && st.open
      ? { color: edge, weight: 1.6, opacity: 1, fillColor: COLORS.crab, fillOpacity: 0.45, dashArray: null, _open: true }
      : { color: edge, weight: 1.4, opacity: 0.75, fillColor: COLORS.navy, fillOpacity: 0.03, dashArray: '5 4', _open: false };
  }
  const onScheme = () => {
    if (crabLayer) crabLayer.eachLayer((l) => l.setStyle(areaStyle({ open: l.options._open })));
  };
  if (dark.addEventListener) dark.addEventListener('change', onScheme); else dark.addListener(onScheme);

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
        if (m.inside) return { open: true, label: 'Open', detail: 'Through ' + fmtYMD(m.end, true), end: fmtYMD(m.end, true), note: w.note || '' };
      } else if (today >= w.from && today <= w.to) {
        return { open: true, label: 'Open', detail: 'Through ' + fmtYMD(w.to, true), end: fmtYMD(w.to, true), note: w.note || '' };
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
    a._layer.openPopup(L.latLng(a.label));
  }

  function crabPopup(a, title, st) {
    return '<div class="pt">' + esc(a.id) + ' · ' + esc(a.short) + '</div>' +
      '<div class="pm">' + esc(title) + '</div>' +
      '<div class="ps" style="color:' + (st.open ? '#d9732a' : 'inherit') + '">' + esc(st.label) +
      (st.open ? ' through ' + esc(st.end) : '') + '</div>' +
      (st.note || (!st.open && st.detail) ? '<div>' + esc(st.note || st.detail) + '</div>' : '') +
      '<div class="pl"><a href="' + CRAB_PAGE + '" target="_blank" rel="noopener">WDFW crab rules</a></div>';
  }

  async function loadCrab() {
    const errBox = $('crab-error');
    errBox.hidden = true;
    try {
      const [cfg, geo] = await Promise.all([getJSON('data/crab-seasons.json'), getJSON('data/crab-areas.geojson')]);
      const today = todayPacific();
      const byId = new Map(cfg.areas.map((a) => [a.id, a]));
      const statuses = new Map(cfg.areas.map((a) => [a.id, crabStatus(a, cfg, today)]));
      $('crab-sub').textContent = [...statuses.values()].filter((s) => s.open).length + ' of ' + cfg.areas.length + ' areas open';

      groups.crab.clearLayers();
      crabLayer = L.geoJSON(geo, {
        style: (f) => areaStyle(statuses.get(f.properties.AreaName)),
        onEachFeature: (f, lyr) => {
          const a = byId.get(f.properties.AreaName);
          if (!a) return;
          lyr.bindPopup(() => crabPopup(a, f.properties.AreaTitle, statuses.get(a.id)));
          a._layer = lyr;
        }
      }).addTo(groups.crab);
      for (const a of cfg.areas) {
        const st = statuses.get(a.id);
        L.tooltip({ permanent: true, direction: 'center', className: 'area-label' + (st.open ? ' open' : ''), interactive: false })
          .setLatLng(a.label).setContent(esc(a.id + ' ' + a.short)).addTo(groups.crab);
      }

      const list = $('crab-list');
      list.innerHTML = '';
      for (const r of (cfg.regions && cfg.regions.length ? cfg.regions : [{ name: '' }])) {
        const areas = cfg.areas.filter((a) => a.region === r.id);
        if (!areas.length) continue;
        // Home region stays open; the others fold into one line each to keep the page short.
        let parent = list;
        if (r.name && r.home) {
          const h = document.createElement('h3');
          h.textContent = r.name;
          list.appendChild(h);
        } else if (r.name) {
          const det = document.createElement('details');
          det.className = 'region';
          det.innerHTML = '<summary><span>' + esc(r.name) + '</span><span class="small muted">' +
            areas.filter((a) => statuses.get(a.id).open).length + ' of ' + areas.length + ' open</span></summary>';
          list.appendChild(det);
          parent = det;
        }
        const ul = document.createElement('ul');
        ul.className = 'rows';
        for (const a of areas) {
          const st = statuses.get(a.id);
          const li = document.createElement('li');
          const sub = st.open ? st.note : [st.detail, st.note].filter(Boolean).join(' · ');
          li.innerHTML = '<div class="row"><span class="main"><b>' + esc(a.id) + ' · ' + esc(a.short) + '</b>' +
            (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
            '<span class="side"><span class="' + (st.open ? 'st-open' : 'st-closed') + '">' + esc(st.label) + '</span>' +
            (st.open ? '<small>to ' + esc(st.end.replace(/, \d{4}$/, '')) + '</small>' : '') + '</span></div>';
          li.addEventListener('click', () => {
            if (!a._layer) return;
            showMap();
            focusArea(a);
          });
          ul.appendChild(li);
        }
        parent.appendChild(ul);
      }
    } catch (e) {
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
  const RANK = { open: 1, cond: 2, season: 3, tox: 4 };
  function kindOf(a) {
    const s = String(a.DOHDFWStatus || '').trim().toLowerCase();
    if (s === 'open') return 'open';
    if (s === 'conditionally open') return 'cond';
    if (s === 'closed' && a.DFWOpen === 1) return 'tox';
    return 'season';
  }
  function statusLabel(b) {
    if (b.kind === 'open') return 'Open';
    if (b.kind === 'cond') return 'Conditionally open';
    if (b.kind === 'tox') return /pollution/i.test(b.popupStatus) ? 'Health closure: pollution' : 'Health closure';
    if (/unclassified/i.test(b.status)) return 'Unclassified (not monitored)';
    return 'Closed for the season';
  }

  function markerStyle(kind) {
    const far = map.getZoom() < 10;   // zoomed out: keep closed dots small so open ones stand out
    switch (kind) {
      case 'open': return { radius: 7, color: COLORS.navy, weight: 1.5, fillColor: COLORS.clam, fillOpacity: 1, opacity: 1 };
      case 'cond': return { radius: 6, color: COLORS.clam, weight: 2, fillColor: COLORS.clam, fillOpacity: 0.3, opacity: 0.9 };
      case 'tox': return { radius: far ? 3 : 4.5, color: COLORS.navy, weight: 1, fillColor: COLORS.tox, fillOpacity: 0.85, opacity: 0.6 };
      default: return { radius: far ? 2.5 : 4, color: COLORS.navy, weight: 1, fillColor: COLORS.closed, fillOpacity: 0.7, opacity: 0.5 };
    }
  }
  let beachLayer = null;
  const markersByKey = new Map();
  map.on('zoomend', () => { if (beachLayer) beachLayer.eachLayer((m) => m.setStyle(markerStyle(m.options._kind))); });

  function milesFromSeattle(lat, lon) {
    const R = 3958.8, toR = Math.PI / 180;
    const dLat = (lat - SEATTLE[0]) * toR, dLon = (lon - SEATTLE[1]) * toR;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(SEATTLE[0] * toR) * Math.cos(lat * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // The layer repeats beaches (same name + coords), sometimes with different statuses: worst row wins.
  function mergeBeaches(features) {
    const byKey = new Map();
    for (const f of features) {
      const a = f.attributes || {};
      const lon = Number(a.Midx), lat = Number(a.Midy);
      if (!a.BEACHNAME || !isFinite(lat) || !isFinite(lon)) continue;
      const key = a.BEACHNAME + '|' + lat.toFixed(6) + '|' + lon.toFixed(6);
      const kind = kindOf(a);
      const species = String(a.PopupClosedFor || '').split(',').map((s) => s.trim()).filter((s) => s && !/^scallops?$/i.test(s));
      let b = byKey.get(key);
      if (!b) {
        b = { key, raw: a.BEACHNAME, name: titleCase(a.BEACHNAME), county: a.COUNTYNAME, lat, lon, kind,
          status: a.DOHDFWStatus, popupStatus: a.PopupStatus || '', species: new Set(), clam: null, oyster: null };
        byKey.set(key, b);
      } else if (RANK[kind] > RANK[b.kind]) {
        b.kind = kind; b.status = a.DOHDFWStatus; b.popupStatus = a.PopupStatus || '';
      }
      species.forEach((s) => b.species.add(s));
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
    const color = { open: '#13977f', cond: '#13977f', season: 'inherit', tox: '#d6363c' }[b.kind];
    const apple = 'https://maps.apple.com/?ll=' + b.lat.toFixed(5) + ',' + b.lon.toFixed(5) + '&q=' + encodeURIComponent(b.name);
    const clamLine = b.clam ? '<div>' + esc(b.clam.what || 'Season') + ': ' + esc(b.clam.rule) + '</div>' : '';
    const oysterLine = b.oysterRule ? '<div>Oysters: ' + esc(b.oysterRule) + '</div>' : '';
    return '<div class="pt">' + esc(b.name) + '</div>' +
      '<div class="pm">' + esc(b.county) + ' County · ' + b.miles.toFixed(0) + ' mi from Seattle</div>' +
      '<div class="ps" style="color:' + color + '">' + esc(statusLabel(b)) + '</div>' +
      (b.species.length ? '<div>Closed for ' + esc(b.species.join(', ').toLowerCase()) + '</div>' : '') +
      (b.kind === 'open' || b.kind === 'cond' ? clamLine + oysterLine : '') +
      '<div class="pl"><a href="' + apple + '" target="_blank" rel="noopener">Directions</a>' +
      '<a href="' + DOH_MAP + '" target="_blank" rel="noopener">DOH map</a></div>';
  }

  async function loadBeaches() {
    const errBox = $('beach-error');
    errBox.hidden = true;
    $('beach-updated').textContent = '';
    const params = new URLSearchParams({
      where: '1=1',
      outFields: 'BEACHNAME,COUNTYNAME,DOHDFWStatus,DFWOpen,PopupStatus,PopupClosedFor,Cseason,Oseason,Midx,Midy',
      returnGeometry: 'false',
      f: 'json'
    });
    const meta = getJSON(BEACH_LAYER + '?f=json').catch(() => null);
    try {
      const data = await getJSON(BEACH_LAYER + '/query?' + params.toString());
      if (data.error) throw new Error(data.error.message || 'ArcGIS error');
      if (!Array.isArray(data.features)) throw new Error('unexpected response');
      const fetched = new Date();
      const beaches = mergeBeaches(data.features).filter((b) => {
        const id = RAZOR_IDS[b.raw];
        if (id) { razorDoh.set(id, b); return false; }   // razor beaches live in the Razors view
        return true;
      });

      groups.clams.clearLayers();
      markersByKey.clear();
      beachLayer = L.layerGroup().addTo(groups.clams);
      const order = ['season', 'tox', 'cond', 'open'];   // open drawn last = on top
      beaches.slice().sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind)).forEach((b) => {
        const m = L.circleMarker([b.lat, b.lon], Object.assign({ pane: 'beaches', _kind: b.kind }, markerStyle(b.kind)))
          .bindPopup(() => beachPopup(b));
        m.addTo(beachLayer);
        markersByKey.set(b.key, m);
      });

      const open = beaches.filter((b) => b.kind === 'open' || b.kind === 'cond').sort((x, y) => x.miles - y.miles);
      renderBeachList(open);

      const nCond = open.filter((b) => b.kind === 'cond').length;
      const when = fetched.toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: '2-digit' });
      let line = open.length - nCond + ' open' + (nCond ? ', ' + nCond + ' conditional' : '') + ' · updated ' + when;
      const m = await meta;
      const edited = m && m.editingInfo && (m.editingInfo.dataLastEditDate || m.editingInfo.lastEditDate);
      if (edited) line += ' · source last changed ' + new Date(edited).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
      $('beach-updated').textContent = line;
    } catch (e) {
      showError(errBox, 'Beach status didn\'t load (' + e.message + '). Use the DOH map below.', loadBeaches);
    }
  }

  function renderBeachList(open) {
    const list = $('beach-list');
    list.innerHTML = '';
    if (!open.length) {
      list.innerHTML = '<li class="small muted">No open beaches right now.</li>';
      return;
    }
    const CAP = 12;
    open.forEach((b, i) => {
      const li = document.createElement('li');
      if (i >= CAP) li.hidden = true;
      const sub = [
        b.county,
        b.kind === 'cond' ? 'conditionally open' : '',
        b.species.length ? 'no ' + b.species.join(', ').toLowerCase() : '',
        b.oysterRule ? 'oysters ' + shortRule(b.oysterRule).toLowerCase() : ''
      ].filter(Boolean).join(' · ');
      li.innerHTML = '<div class="row"><i class="key ' + (b.kind === 'open' ? 'k-open' : 'k-cond') + '"></i>' +
        '<span class="main"><b>' + esc(b.name) + '</b><small>' + esc(sub) + '</small></span>' +
        '<span class="side">' + b.miles.toFixed(0) + ' mi</span></div>';
      li.addEventListener('click', () => {
        showMap();
        map.setView([b.lat, b.lon], 13);
        const mk = markersByKey.get(b.key);
        if (mk) setTimeout(() => mk.openPopup(), 300);
      });
      list.appendChild(li);
    });
    if (open.length > CAP) {
      const li = document.createElement('li');
      li.innerHTML = '<button type="button" class="more">Show all ' + open.length + '</button>';
      li.querySelector('button').addEventListener('click', () => {
        list.querySelectorAll('li[hidden]').forEach((x) => { x.hidden = false; });
        li.remove();
      });
      list.appendChild(li);
    }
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

  function razorStyle(kind) {
    const c = COLORS.clam;
    switch (kind) {
      case 'today': return { color: c, weight: 7, opacity: 1, dashArray: null, lineCap: 'round' };
      case 'upcoming': return { color: c, weight: 6, opacity: 0.95, dashArray: '2 9', lineCap: 'round' };
      case 'tentative': return { color: c, weight: 5, opacity: 0.5, dashArray: '2 9', lineCap: 'round' };
      case 'closed': return { color: COLORS.tox, weight: 5, opacity: 0.8, dashArray: null, lineCap: 'round' };
      default: return { color: COLORS.closed, weight: 5, opacity: 0.8, dashArray: null, lineCap: 'round' };
    }
  }

  function razorPopup(b, st) {
    const doh = razorDoh.get(b.id);
    const color = { today: '#13977f', upcoming: '#13977f', tentative: 'inherit', closed: '#d6363c', none: 'inherit' }[st.kind];
    const sp = doh && doh.species.length ? doh.species.join(', ').toLowerCase() : '';
    return '<div class="pt">' + esc(b.name) + '</div>' +
      '<div class="pm">Razor clam beach</div>' +
      '<div class="ps" style="color:' + color + '">' + esc(st.kind === 'upcoming' ? 'Next dig ' + dayName(st.dig.date) : st.label) + '</div>' +
      (st.sub ? '<div>' + esc(st.kind === 'upcoming' ? digLabel(st.dig) : st.sub) + '</div>' : '') +
      (doh ? '<div class="pm" style="margin-top:6px">DOH map: ' + esc(String(doh.status || '').toLowerCase()) + (sp ? ' for ' + esc(sp) : '') + '</div>' : '') +
      '<div class="pl"><a href="' + RAZOR_PAGE + '" target="_blank" rel="noopener">WDFW digs</a>' +
      '<a href="' + DOH_MAP + '" target="_blank" rel="noopener">DOH map</a></div>';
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
        const latlngs = f.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
        // Dark casing under the coloured line so it reads over both basemaps.
        L.polyline(latlngs, { pane: 'beaches', color: COLORS.navy, weight: razorStyle(st.kind).weight + 3, opacity: 0.55, lineCap: 'round', interactive: false }).addTo(groups.razors);
        const line = L.polyline(latlngs, Object.assign({ pane: 'beaches' }, razorStyle(st.kind))).bindPopup(() => razorPopup(b, st)).addTo(groups.razors);
        L.tooltip({ permanent: true, direction: 'right', offset: [12, 0], className: 'area-label razor' + (st.kind === 'today' ? ' open' : ''), interactive: false })
          .setLatLng(b.label).setContent(esc(b.name)).addTo(groups.razors);
        razorLines.set(b.id, line);
        bb.extend(line.getBounds());
      }
      bounds.razors = bb.isValid() ? bb.pad(0.15) : null;
      if (view === 'razors' && bounds.razors) map.fitBounds(bounds.razors);

      const nToday = [...statuses.values()].filter((s) => s.kind === 'today').length;
      $('razor-sub').textContent = nToday ? nToday + ' digging today' : 'Coast';

      const list = $('razor-list');
      list.innerHTML = '';
      for (const b of cfg.beaches) {
        const st = statuses.get(b.id);
        const li = document.createElement('li');
        const cls = st.kind === 'today' ? 'st-clam' : st.kind === 'closed' ? 'st-tox' : 'st-closed';
        const key = { today: 'k-razor', upcoming: 'k-razor-next', tentative: 'k-razor-next', closed: 'k-razor-tox' }[st.kind] || 'k-razor-off';
        li.innerHTML = '<div class="row"><i class="key ' + key + '"></i>' +
          '<span class="main"><b>' + esc(b.name) + '</b><small>' + esc(st.sub) + '</small></span>' +
          '<span class="side"><span class="' + cls + '">' + esc(st.label) + '</span></span></div>';
        li.addEventListener('click', () => {
          const line = razorLines.get(b.id);
          if (!line) return;
          showMap();
          map.fitBounds(line.getBounds(), { padding: [30, 30], maxZoom: 11 });
          setTimeout(() => line.openPopup(), 300);
        });
        list.appendChild(li);
      }

      // Calendar: next few digs; tentative ones muted.
      const upcoming = cfg.digs.filter((d) => d.date >= today).slice(0, 8);
      const names = (ids) => ids.map((id) => (byId.get(id) || { name: id }).name).join(', ');
      $('razor-cal').innerHTML = upcoming.length
        ? upcoming.map((d) => '<li class="dig' + (d.status === 'tentative' ? ' tent' : '') + '"><span class="when"><b>' + esc(dayName(d.date)) + '</b>' +
            esc(digLabel(d)) + '</span><span class="where">' + esc(names(d.beaches)) + (d.status === 'tentative' ? '<small>tentative</small>' : '') + '</span></li>').join('')
        : '<li class="small muted">No digs listed. Check WDFW for new dates.</li>';
      // The schedule refreshes daily. If that has stopped, say so rather than pass old dates off as current.
      const stale = !cfg.checked || Date.parse(today) - Date.parse(cfg.checked) > 3 * 864e5;
      const note = $('razor-note');
      note.textContent = (stale ? 'This schedule may be out of date. Check WDFW before you go. ' : '') + cfg.hours +
        ' Schedule from WDFW, ' + fmtYMD(cfg.announced) + (cfg.checked ? ', last checked ' + fmtYMD(cfg.checked) : '') +
        '. Tentative dates need toxin approval about a week ahead. ';
      const link = document.createElement('a');
      link.href = RAZOR_PAGE; link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'See WDFW’s schedule';
      note.append(link);
    } catch (e) {
      showError(errBox, 'Razor clam digs didn\'t load (' + e.message + ').', loadRazors);
    }
  }

  /* ---------- tides ---------- */
  async function loadTides() {
    const errBox = $('tides-error');
    errBox.hidden = true;
    const strip = $('tide-strip');
    try {
      const begin = todayPacific().replace(/-/g, '');
      const url = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=shellfish_map' +
        '&station=9447130&begin_date=' + begin + '&range=336&datum=MLLW&time_zone=lst_ldt&interval=hilo&units=english&format=json';
      const data = await getJSON(url);
      if (data.error) throw new Error(data.error.message || 'NOAA error');
      const lows = (data.predictions || []).filter((p) => p.type === 'L');
      if (!lows.length) throw new Error('no predictions returned');
      strip.innerHTML = '';
      let lastDay = '';
      for (const p of lows) {
        const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(p.t);
        if (!m) continue;
        const y = +m[1], mo = +m[2], d = +m[3], hh = +m[4], mm = +m[5];
        const dow = DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
        const v = parseFloat(p.v);
        const dayKey = mo + '/' + d;
        const newDay = dayKey !== lastDay;
        lastDay = dayKey;
        const div = document.createElement('div');
        div.className = 'tide' + (v < 0 ? ' minus' : '') + (newDay ? ' day' : '');
        div.innerHTML = '<div class="d">' + (newDay ? '<b>' + dow + '</b>' + dayKey : '<b>&nbsp;</b>&nbsp;') + '</div>' +
          '<div class="t">' + fmtClock(hh, mm) + '</div>' +
          '<div class="h">' + (v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '</div>';
        div.title = (v < 0 ? 'Minus tide: ' : 'Low tide: ') + v.toFixed(2) + ' ft MLLW';
        strip.appendChild(div);
      }
    } catch (e) {
      strip.innerHTML = '';
      showError(errBox, 'Tides didn\'t load (' + e.message + ').', loadTides);
    }
  }

  /* ---------- helpers ---------- */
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
  if (location.hash === '#tides') setTimeout(() => $('tides').scrollIntoView({ block: 'start' }), 0);

  // Re-fetch when the page comes back from the background (widget taps reopen a cached tab).
  let lastLoad = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLoad > 15 * 60 * 1000) {
      lastLoad = Date.now();
      loadBeaches(); loadTides(); loadRazors();
    }
  });

  loadCrab();
  loadBeaches();
  loadTides();
  loadRazors();
})();
