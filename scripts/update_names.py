"""Writes data/names/<seafloor>.json: the place names that appear as you zoom in on a seafloor.
Official names from the USGS Geographic Names Information System, which is in the public domain. Run by hand; names rarely change.
Each is [name, lat, lon, tier]: 1 towns, islands and bays, 2 points, channels and beaches, 3 rocks, bars, flats and small settlements.
seafloor.js leaves out those that aren't by the water."""
import json, os, re, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = 'https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/%d/query?'
TIER = {'Populated Place': 3, 'Island': 1, 'Bay': 1, 'Cape': 2, 'Channel': 2, 'Beach': 2, 'Gut': 2, 'Isthmus': 2, 'Pillar': 3, 'Bar': 3, 'Flat': 3}
# Gedney Island is the official name of Hat Island, which seafloors.json already has
SKIP = re.compile(r'^gedney island$|\(historical\)|mobile|trailer|\bpark$|estates?$|subdivision|addition|division|condo|apartments', re.I)

def fetch(layer, box):
    q = dict(where='1=1', geometry=','.join(map(str, box)), geometryType='esriGeometryEnvelope', inSR=4326, outSR=4326,
             spatialRel='esriSpatialRelIntersects', outFields='gaz_name,gaz_featureclass', returnGeometry='true', f='json')
    with urllib.request.urlopen(URL % layer + urllib.parse.urlencode(q), timeout=60) as r:
        d = json.load(r)
    if 'error' in d or d.get('exceededTransferLimit'):
        raise SystemExit('USGS names: %s' % (d.get('error') or 'more names than one answer holds'))
    return d['features']

def main():
    floors = json.load(open(os.path.join(ROOT, 'data/seafloors.json')))
    boxes = [f['box'] for f in floors.values()]
    whole = [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]
    # Cities and census places are the real towns; the rest of the populated places are old crossroads and tracts
    towns = {re.sub(r' (city|town|CDP)$', '', f['attributes']['gaz_name']).replace('City of ', '').replace('Town of ', '').replace(' Census Designated Place', '') for layer in (1, 2) for f in fetch(layer, whole)}
    names = []
    for layer in (3, 5, 7):
        for f in fetch(layer, whole):
            a, g = f['attributes'], f['geometry']
            x, y = g['points'][0] if 'points' in g else (g['x'], g['y'])
            if a['gaz_featureclass'] in TIER and not SKIP.search(a['gaz_name']):
                names.append([a['gaz_name'], round(y, 4), round(x, 4), 1 if layer == 3 and a['gaz_name'] in towns else TIER[a['gaz_featureclass']]])
    print(len(towns), 'towns, such as', sorted(towns)[:6])
    if len(names) < 500:
        raise SystemExit('Only %d names came back; nothing written' % len(names))
    names.sort(key=lambda n: (n[3], n[0]))
    os.makedirs(os.path.join(ROOT, 'data/names'), exist_ok=True)
    for k, f in floors.items():
        w, s, e, n = f['box']
        seen, out = {p[0].lower() for p in f['places']}, []
        for p in names:
            if w < p[2] < e and s < p[1] < n and p[0].lower() not in seen:
                seen.add(p[0].lower()); out.append(p)
        with open(os.path.join(ROOT, 'data/names', k + '.json'), 'w') as fh:
            json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
        print(k, len(out))

main()
