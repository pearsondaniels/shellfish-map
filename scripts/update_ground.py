"""Writes data/ground/<seafloor>.json: what the "good ground" shading and the spot card know beyond depth.
  bed  chart bottom samples, [lon, lat, "sand, shells"]        NOAA electronic charts (ENC Direct)
  eel  mapped eelgrass beds, rings of [lon, lat, lon, lat, …]  Washington DNR Puget Sound Seagrass Monitoring. Surveyed sites only,
                                                               so no bed here doesn't mean no eelgrass.
  now  current prediction stations, [id, name, lon, lat]       NOAA CO-OPS
Rarely changes. Run by hand: python3 scripts/update_ground.py"""
import json, os, urllib.parse, urllib.request
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
ENC = 'https://encdirect.noaa.gov/arcgis/rest/services/encdirect/'
DNR = 'https://gis.dnr.wa.gov/site3/rest/services/Aquatics/Puget_Sound_Seagrass_Monitoring/MapServer/6'
CURRENTS = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=currentpredictions&units=english'
BOX = '-123.9,47.0,-122.1,49.05'

def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)

def every(layer, **more):
    found = []
    while True:
        q = dict(where='1=1', geometry=BOX, geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326, spatialRel='esriSpatialRelIntersects',
                 outFields='*', f='geojson', resultOffset=len(found), resultRecordCount=1000, geometryPrecision=5, **more)
        page = get(layer + '/query?' + urllib.parse.urlencode(q))
        if 'features' not in page:
            raise SystemExit('No features from ' + layer + ': ' + str(page)[:200])
        found += page['features']
        if len(page['features']) < 200:
            return found

def main():
    beds, seen = [], set()
    for layer in (ENC + 'enc_harbour/MapServer/71', ENC + 'enc_coastal/MapServer/56'):
        for f in every(layer):
            kind, (lon, lat) = f['properties'].get('NATSUR'), f['geometry']['coordinates'][:2]
            key = (round(lon, 4), round(lat, 4))
            if kind and key not in seen:
                seen.add(key)
                beds.append([round(lon, 4), round(lat, 4), kind.replace(',', ', ')])
    rings = []
    for f in every(DNR, maxAllowableOffset=0.0002):
        g = f['geometry'] or {'type': '', 'coordinates': []}
        for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
            rings.append([round(v, 4) for p in poly[0] for v in p[:2]])
    stations = {}
    for s in get(CURRENTS)['stations']:
        if s.get('type') in ('H', 'S'):   # the rest are only "weak and variable"
            stations.setdefault(s['id'], [s['id'], s['name'], round(s['lng'], 4), round(s['lat'], 4)])
    if len(beds) < 3000 or len(rings) < 400 or len(stations) < 100:
        raise SystemExit('Too little came back: %d samples, %d beds, %d stations' % (len(beds), len(rings), len(stations)))
    with open(os.path.join(ROOT, 'seafloors.json')) as fh:
        seas = json.load(fh)
    for name, sea in seas.items():
        w, s, e, n = sea['box']
        near = lambda lon, lat, m=0.01: w - m < lon < e + m and s - m < lat < n + m
        out = {'bed': [b for b in beds if near(b[0], b[1])],
               'eel': [r for r in rings if any(near(r[i], r[i + 1]) for i in range(0, len(r), 2))],
               'now': [v for v in stations.values() if near(v[2], v[3], 0.05)]}
        path = os.path.join(ROOT, 'ground', name + '.json')
        with open(path, 'w') as fh:
            json.dump(out, fh, separators=(',', ':'))
        print(name, len(out['bed']), 'samples', len(out['eel']), 'beds', len(out['now']), 'stations', os.path.getsize(path) // 1024, 'KB')

main()
