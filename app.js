/* Puget Sound shellfish map. Plain JS, no build step. */
(function () {
  'use strict';

  const SEATTLE = [47.6062, -122.3321];
  const TZ = 'America/Los_Angeles';
  const BEACH_LAYER = 'https://services8.arcgis.com/rGGrs6HCnw87OFOT/ArcGIS/rest/services/Recreational_Shellfish_Beaches/FeatureServer/0';
  const DOH_MAP = 'https://fortress.wa.gov/doh/biotoxin/biotoxin.html';
  const CRAB_PAGE = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/crab';
  const COLORS = { crab: '#F28A3C', clam: '#4FD1B8', closed: '#8592A3', tox: '#E5484D', navy: '#0E2238' };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dark = window.matchMedia('(prefers-color-scheme: dark)');

  /* ---------- dates (always Pacific) ---------- */
  function todayPacific() {
    // en-CA formats as YYYY-MM-DD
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

  /* ---------- map ---------- */
  const map = L.map('map', { zoomControl: true, attributionControl: true, tap: true }).setView([47.6, -122.55], 9);
  // OSM standard tiles (CARTO's free basemaps now require an API key). Dark mode darkens them with a CSS filter.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  const onScheme = () => {
    if (crabLayer) crabLayer.eachLayer((l) => l.setStyle(areaStyle({ open: l.options._open }, l.options._coast)));
  };
  if (dark.addEventListener) dark.addEventListener('change', onScheme); else dark.addListener(onScheme);
  map.createPane('beaches').style.zIndex = 450;
  map.on('zoomend', () => { if (beachLayer) beachLayer.eachLayer((m) => m.setStyle(markerStyle(m.options._kind))); });

  let crabBounds = null;
  let crabLayer = null;

  // Boundary lines contrast with the fill so neighbouring areas stay distinct:
  // white over the dark basemap, navy over the light one.
  function areaStyle(st, coast) {
    const edge = dark.matches ? 'rgba(255,255,255,0.9)' : 'rgba(14,34,56,0.8)';
    // Ocean areas are huge; a lighter fill keeps the coast (and razor beaches) readable.
    return st && st.open
      ? { color: edge, weight: 1.6, fillColor: COLORS.crab, fillOpacity: coast ? 0.22 : 0.55, _open: true, _coast: !!coast }
      : { color: edge, weight: 1.2, opacity: 0.55, fillColor: '#788AA0', fillOpacity: 0.22, dashArray: '5 4', _open: false };
  }
  let openBounds = null;
  let razorBounds = null;
  const razorDoh = new Map();   // DOH layer status for the razor beaches, keyed by beach id
  let beachLayer = null;
  const markersByKey = new Map();

  /* ---------- crab ---------- */
  // Annual windows ("annual": true, MM-DD) repeat every year; from > to crosses New Year.
  function annualMatch(w, today) {
    const md = today.slice(5), y = +today.slice(0, 4);
    const inside = w.from <= w.to ? (md >= w.from && md <= w.to) : (md >= w.from || md <= w.to);
    if (inside) {
      const endYear = md <= w.to ? y : y + 1;
      return { inside: true, end: endYear + '-' + w.to };
    }
    const startYear = md < w.from ? y : y + 1;
    return { inside: false, start: startYear + '-' + w.from };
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
    const closedNote = area.closedNote || '';
    if (!area.seasonal) {
      return { open: false, label: 'Closed', detail: starts[0] ? 'Opens ' + fmtYMD(starts[0]) : 'Check WDFW', end: '—', note: closedNote };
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

  async function loadCrab() {
    const errBox = $('crab-error');
    errBox.hidden = true;
    try {
      const [cfg, geo] = await Promise.all([getJSON('data/crab-seasons.json'), getJSON('data/crab-areas.geojson')]);
      const today = todayPacific();
      const byId = new Map(cfg.areas.map((a) => [a.id, a]));
      const statuses = new Map(cfg.areas.map((a) => [a.id, crabStatus(a, cfg, today)]));
      const openCount = [...statuses.values()].filter((s) => s.open).length;
      $('crab-sub').textContent = openCount + ' of ' + cfg.areas.length + ' areas open';
      const home = (cfg.regions || []).find((r) => r.home);

      const layer = L.geoJSON(geo, {
        style: (f) => areaStyle(statuses.get(f.properties.AreaName), (byId.get(f.properties.AreaName) || {}).region === 'coast'),
        onEachFeature: (f, lyr) => {
          const a = byId.get(f.properties.AreaName);
          if (!a) return;
          lyr.bindPopup(() => crabPopup(a, f.properties.AreaTitle, statuses.get(a.id)));
          a._layer = lyr;
        }
      }).addTo(map);
      crabLayer = layer;
      crabBounds = L.latLngBounds([]);
      for (const a of cfg.areas) if (a._layer && (!home || a.region === home.id)) crabBounds.extend(a._layer.getBounds());
      if (!crabBounds.isValid()) crabBounds = layer.getBounds();

      for (const a of cfg.areas) {
        const st = statuses.get(a.id);
        L.tooltip({ permanent: true, direction: 'center', className: 'area-label' + (st.open ? ' open' : ''), interactive: false })
          .setLatLng(a.label).setContent(esc(a.id + ' ' + a.short)).addTo(map);
      }

      const list = $('crab-list');
      list.innerHTML = '';
      const regions = cfg.regions && cfg.regions.length ? cfg.regions : [{ id: undefined, name: '' }];
      for (const r of regions) {
        const areas = cfg.areas.filter((a) => a.region === r.id);
        if (!areas.length) continue;
        // Home region stays open; the others fold into one line each to keep the page short.
        let parent = list;
        const nOpen = areas.filter((a) => statuses.get(a.id).open).length;
        if (r.name && r.home) {
          const h = document.createElement('h3');
          h.textContent = r.name;
          list.appendChild(h);
        } else if (r.name) {
          const det = document.createElement('details');
          det.className = 'region';
          det.innerHTML = '<summary><span>' + esc(r.name) + '</span><span class="small muted">' + nOpen + ' of ' + areas.length + ' open</span></summary>';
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
      if (location.hash === '#crab') map.fitBounds(crabBounds, { padding: [10, 10] });
      else if (!openBounds) map.fitBounds(crabBounds, { padding: [10, 10] });
    } catch (e) {
      showError(errBox, 'Crab areas didn\'t load (' + e.message + ').', loadCrab);
    }
  }

  function crabPopup(a, title, st) {
    return '<div class="pt">' + esc(a.id) + ' · ' + esc(a.short) + '</div>' +
      '<div class="pm">' + esc(title) + '</div>' +
      '<div class="ps" style="color:' + (st.open ? '#d9732a' : 'inherit') + '">' + esc(st.label) +
      (st.open ? ' through ' + esc(st.end) : '') + '</div>' +
      (st.note || (!st.open && st.detail) ? '<div>' + esc(st.note || st.detail) + '</div>' : '') +
      '<div class="pl"><a href="' + CRAB_PAGE + '" target="_blank" rel="noopener">WDFW crab rules</a></div>';
  }

  /* ---------- beaches ---------- */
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

  // Worst row wins when the layer repeats a beach with different statuses.
  const RANK = { open: 1, cond: 2, closed: 3, tox: 4 };
  function kindOf(status) {
    const s = String(status || '').trim().toLowerCase();
    if (s === 'open') return 'open';
    if (s === 'conditionally open') return 'cond';
    if (s === 'closed') return 'tox';      // DOH closure (biotoxin / pollution)
    return 'closed';                       // seasonal closed, unclassified, etc.
  }
  const KIND_LABEL = { open: 'Open', cond: 'Conditionally open', closed: 'Closed', tox: 'Closed' };

  function markerStyle(kind) {
    const edge = COLORS.navy;
    const far = map.getZoom() < 10;   // statewide view: keep closed dots small so open ones stand out
    switch (kind) {
      case 'open': return { radius: 7, color: edge, weight: 1.5, fillColor: COLORS.clam, fillOpacity: 1, opacity: 1 };
      case 'cond': return { radius: 6, color: COLORS.clam, weight: 2, fillColor: COLORS.clam, fillOpacity: 0.3, opacity: 0.9 };
      case 'tox': return { radius: far ? 3 : 4.5, color: edge, weight: 1, fillColor: COLORS.tox, fillOpacity: 0.85, opacity: 0.6 };
      default: return { radius: far ? 2.5 : 4, color: edge, weight: 1, fillColor: COLORS.closed, fillOpacity: 0.7, opacity: 0.5 };
    }
  }

  function milesFromSeattle(lat, lon) {
    const R = 3958.8, toR = Math.PI / 180;
    const dLat = (lat - SEATTLE[0]) * toR, dLon = (lon - SEATTLE[1]) * toR;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(SEATTLE[0] * toR) * Math.cos(lat * toR) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function mergeBeaches(features) {
    const byKey = new Map();
    for (const f of features) {
      const a = f.attributes || {};
      const lon = Number(a.Midx), lat = Number(a.Midy);
      if (!a.BEACHNAME || !isFinite(lat) || !isFinite(lon)) continue;
      const key = a.BEACHNAME + '|' + lat.toFixed(6) + '|' + lon.toFixed(6);
      const kind = kindOf(a.DOHDFWStatus);
      const species = String(a.PopupClosedFor || '').split(',').map((s) => s.trim()).filter((s) => s && !/^scallops?$/i.test(s));
      let b = byKey.get(key);
      if (!b) {
        b = { key, raw: a.BEACHNAME, name: titleCase(a.BEACHNAME), county: a.COUNTYNAME, lat, lon, kind, status: a.DOHDFWStatus, species: new Set() };
        byKey.set(key, b);
      } else if (RANK[kind] > RANK[b.kind]) {
        b.kind = kind; b.status = a.DOHDFWStatus;
      }
      species.forEach((s) => b.species.add(s));
    }
    const out = [...byKey.values()];
    for (const b of out) {
      b.species = [...b.species];
      if (b.species.some((s) => /^all species$/i.test(s))) b.species = ['All species'];
      b.miles = milesFromSeattle(b.lat, b.lon);
    }
    return out;
  }

  function beachPopup(b) {
    const color = { open: '#13977f', cond: '#13977f', closed: 'inherit', tox: '#d6363c' }[b.kind];
    const apple = 'https://maps.apple.com/?ll=' + b.lat.toFixed(5) + ',' + b.lon.toFixed(5) + '&q=' + encodeURIComponent(b.name);
    return '<div class="pt">' + esc(b.name) + '</div>' +
      '<div class="pm">' + esc(b.county) + ' County · ' + b.miles.toFixed(0) + ' mi from Seattle</div>' +
      '<div class="ps" style="color:' + color + '">' + esc(b.status || KIND_LABEL[b.kind]) + '</div>' +
      (b.species.length ? '<div>Closed for ' + esc(b.species.join(', ').toLowerCase()) + '</div>' : '') +
      '<div class="pl"><a href="' + apple + '" target="_blank" rel="noopener">Directions</a>' +
      '<a href="' + DOH_MAP + '" target="_blank" rel="noopener">DOH map</a></div>';
  }

  async function loadBeaches() {
    const errBox = $('beach-error');
    errBox.hidden = true;
    $('beach-updated').textContent = '';
    const params = new URLSearchParams({
      where: '1=1',   // every county in the layer: Puget Sound, Strait, San Juans, coast
      outFields: 'BEACHNAME,COUNTYNAME,DOHDFWStatus,PopupClosedFor,Midx,Midy',
      returnGeometry: 'false',
      f: 'json'
    });
    const meta = getJSON(BEACH_LAYER + '?f=json').catch(() => null);
    try {
      const data = await getJSON(BEACH_LAYER + '/query?' + params.toString());
      if (data.error) throw new Error(data.error.message || 'ArcGIS error');
      if (!Array.isArray(data.features)) throw new Error('unexpected response');
      const fetched = new Date();
      const all = mergeBeaches(data.features);
      const beaches = all.filter((b) => {
        const id = RAZOR_IDS[b.raw];
        if (id) { razorDoh.set(id, b); return false; }   // drawn as razor shorelines instead
        return true;
      });

      if (beachLayer) beachLayer.remove();
      markersByKey.clear();
      beachLayer = L.layerGroup().addTo(map);
      const order = ['closed', 'tox', 'cond', 'open'];   // open drawn last = on top
      beaches.slice().sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind)).forEach((b) => {
        const m = L.circleMarker([b.lat, b.lon], Object.assign({ pane: 'beaches', _kind: b.kind }, markerStyle(b.kind)))
          .bindPopup(() => beachPopup(b));
        m.addTo(beachLayer);
        markersByKey.set(b.key, m);
      });

      const open = beaches.filter((b) => b.kind === 'open' || b.kind === 'cond').sort((x, y) => x.miles - y.miles);
      renderBeachList(open);
      if (open.length) openBounds = L.latLngBounds(open.map((b) => [b.lat, b.lon]));

      const when = fetched.toLocaleString('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: '2-digit' });
      const nCond = open.filter((b) => b.kind === 'cond').length;
      let line = open.length - nCond + ' open' + (nCond ? ', ' + nCond + ' conditional' : '') + ' · updated ' + when;
      const m = await meta;
      const edited = m && m.editingInfo && (m.editingInfo.dataLastEditDate || m.editingInfo.lastEditDate);
      if (edited) line += ' · source last changed ' + new Date(edited).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
      $('beach-updated').textContent = line;
      if (location.hash === '#clams' && openBounds) map.fitBounds(openBounds, { padding: [20, 20] });
    } catch (e) {
      $('beach-updated').textContent = '';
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
      const sub = [b.county, b.kind === 'cond' ? 'conditionally open' : '', b.species.length ? 'no ' + b.species.join(', ').toLowerCase() : '']
        .filter(Boolean).join(' · ');
      li.innerHTML = '<div class="row"><i class="key ' + (b.kind === 'open' ? 'k-open' : 'k-cond') + '"></i>' +
        '<span class="main"><b>' + esc(b.name) + '</b><small>' + esc(sub) + '</small></span>' +
        '<span class="side">' + b.miles.toFixed(0) + ' mi</span></div>';
      li.addEventListener('click', () => {
        showMap();
        map.setView([b.lat, b.lon], 13);
        const m = markersByKey.get(b.key);
        if (m) setTimeout(() => m.openPopup(), 300);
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

  function showMap() { $('map-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); }

  /* ---------- razor clams ---------- */
  const RAZOR_IDS = { 'LONG BEACH': 'long-beach', 'TWIN HARBORS': 'twin-harbors', 'COPALIS': 'copalis', 'MOCROCKS': 'mocrocks', 'KALALOCH': 'kalaloch' };
  const RAZOR_PAGE = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/razor-clams';
  let razorCfg = null;
  const razorLines = new Map();

  function digLabel(dig) {
    const [hh, mm] = dig.low.split(':').map(Number);
    const ft = (dig.ft < 0 ? '−' : '') + Math.abs(dig.ft).toFixed(1);
    return fmtClock(hh, mm) + ' low, ' + ft + ' ft';
  }
  function dayName(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ' ' + MONTHS[m - 1] + ' ' + d;
  }

  // today | upcoming | tentative | closed | none
  function razorStatus(beach, cfg, today) {
    if (beach.closed) return { kind: beach.toxin ? 'closed' : 'none', label: 'Closed', sub: beach.note || '' };
    const mine = cfg.digs.filter((d) => d.beaches.includes(beach.id) && d.date >= today);
    const now = mine.find((d) => d.date === today);
    if (now && now.status === 'approved') return { kind: 'today', label: 'Dig today', sub: digLabel(now), dig: now };
    if (now) return { kind: 'tentative', label: 'Tentative', sub: 'Today, not yet approved · ' + digLabel(now), dig: now };
    const nextOk = mine.find((d) => d.status === 'approved');
    if (nextOk) return { kind: 'upcoming', label: dayName(nextOk.date).replace(/^\w+ /, ''), sub: 'Next dig ' + dayName(nextOk.date) + ' · ' + digLabel(nextOk), dig: nextOk };
    const nextT = mine[0];
    if (nextT) return { kind: 'tentative', label: dayName(nextT.date).replace(/^\w+ /, ''), sub: 'Tentative ' + dayName(nextT.date) + ' · needs toxin approval', dig: nextT };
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
      '<div class="pm">Razor clam beach · ' + (st.dig ? esc(dayName(st.dig.date)) : 'coast') + '</div>' +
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
      razorCfg = cfg;
      const today = todayPacific();
      const byId = new Map(cfg.beaches.map((b) => [b.id, b]));
      const statuses = new Map(cfg.beaches.map((b) => [b.id, razorStatus(b, cfg, today)]));

      razorLines.forEach((l) => l.remove());
      razorLines.clear();
      const bounds = L.latLngBounds([]);
      for (const f of geo.features) {
        const b = byId.get(f.properties.id);
        if (!b) continue;
        const st = statuses.get(b.id);
        const latlngs = f.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
        // Dark casing under the coloured line so it reads over both basemaps.
        const casing = L.polyline(latlngs, { pane: 'beaches', color: COLORS.navy, weight: razorStyle(st.kind).weight + 3, opacity: 0.55, lineCap: 'round', interactive: false });
        const line = L.polyline(latlngs, Object.assign({ pane: 'beaches' }, razorStyle(st.kind))).bindPopup(() => razorPopup(b, st));
        const grp = L.layerGroup([casing, line]).addTo(map);
        L.tooltip({ permanent: true, direction: 'right', offset: [12, 0], className: 'area-label razor' + (st.kind === 'today' ? ' open' : ''), interactive: false })
          .setLatLng(b.label).setContent(esc(b.name)).addTo(grp);
        grp._line = line;
        razorLines.set(b.id, grp);
        bounds.extend(line.getBounds());
      }
      razorBounds = bounds.isValid() ? bounds.pad(0.15) : null;

      const nToday = [...statuses.values()].filter((s) => s.kind === 'today').length;
      $('razor-sub').textContent = nToday ? nToday + ' digging today' : 'Coast';

      const list = $('razor-list');
      list.innerHTML = '';
      for (const b of cfg.beaches) {
        const st = statuses.get(b.id);
        const li = document.createElement('li');
        const cls = st.kind === 'today' ? 'st-clam' : st.kind === 'closed' ? 'st-tox' : 'st-closed';  // toxin red, other closures gray
        li.innerHTML = '<div class="row"><i class="key ' + ({ today: 'k-razor', upcoming: 'k-razor-next', tentative: 'k-razor-next', closed: 'k-razor-tox' }[st.kind] || 'k-razor-off') + '"></i>' +
          '<span class="main"><b>' + esc(b.name) + '</b><small>' + esc(st.sub) + '</small></span>' +
          '<span class="side"><span class="' + cls + '">' + esc(st.label) + '</span></span></div>';
        li.addEventListener('click', () => {
          const g = razorLines.get(b.id);
          if (!g) return;
          showMap();
          map.fitBounds(g._line.getBounds(), { padding: [30, 30], maxZoom: 11 });
          setTimeout(() => g._line.openPopup(), 300);
        });
        list.appendChild(li);
      }

      // Calendar: next few digs, approved first-class, tentative muted.
      const upcoming = cfg.digs.filter((d) => d.date >= today).slice(0, 8);
      const names = (ids) => ids.map((id) => (byId.get(id) || { name: id }).name).join(', ');
      const cal = $('razor-cal');
      cal.innerHTML = upcoming.length
        ? upcoming.map((d) => '<li class="dig' + (d.status === 'tentative' ? ' tent' : '') + '"><span class="when"><b>' + esc(dayName(d.date)) + '</b>' +
            esc(digLabel(d)) + '</span><span class="where">' + esc(names(d.beaches)) + (d.status === 'tentative' ? '<small>tentative</small>' : '') + '</span></li>').join('')
        : '<li class="small muted">No digs listed. Check WDFW for new dates.</li>';
      $('razor-note').textContent = cfg.hours + ' Schedule from WDFW, ' + fmtYMD(cfg.announced) + '. Tentative dates need toxin approval about a week ahead.';
      if (location.hash === '#razors' && razorBounds) map.fitBounds(razorBounds);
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
        const div = document.createElement('div');
        const dayKey = mo + '/' + d;
        const newDay = dayKey !== lastDay;
        lastDay = dayKey;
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

  /* ---------- deep links: #crab, #clams ---------- */
  function applyHash() {
    const id = location.hash.slice(1);
    if (!id) return;
    const sec = document.getElementById(id);
    if (!sec || sec.tagName !== 'SECTION') return;
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    sec.focus({ preventScroll: true });
    if (id === 'crab' && crabBounds) map.fitBounds(crabBounds, { padding: [10, 10] });
    if (id === 'clams' && openBounds) map.fitBounds(openBounds, { padding: [20, 20] });
    if (id === 'razors' && razorBounds) map.fitBounds(razorBounds);
  }
  window.addEventListener('hashchange', applyHash);
  // Re-fetch when the page comes back from the background (widget taps reopen a cached tab).
  let lastLoad = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLoad > 15 * 60 * 1000) {
      lastLoad = Date.now();
      loadBeaches(); loadTides(); loadRazors();
    }
  });

  applyHash();
  Promise.allSettled([loadCrab(), loadBeaches(), loadTides(), loadRazors()]).then(() => {
    // Layout shifts as lists fill in; settle the deep-link scroll once everything is drawn.
    if (location.hash) applyHash();
  });
})();
