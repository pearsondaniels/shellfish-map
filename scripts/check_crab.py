#!/usr/bin/env python3
"""Compare WDFW's crab table with what the site says today, and fail (GitHub then emails) if someone needs to look.

It never edits the crab dates: a misread could show a closed area as open. It stays quiet when an area closes on
the day the site already closes it. After updating data/crab-seasons.json, accept the page as it now reads:

  python3 scripts/check_crab.py            check
  python3 scripts/check_crab.py --accept   save today's table as the one we have dealt with
  python3 scripts/check_crab.py page.html  check a saved page
"""
import datetime as dt
import html
import json
import pathlib
import re
import sys
import urllib.request
from zoneinfo import ZoneInfo

URL = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/crab'
DATA = pathlib.Path(__file__).resolve().parent.parent / 'data'
SEEN = pathlib.Path(__file__).resolve().parent / 'crab-table.json'
HEAD = ['Marine Area', 'Crab area', 'Status', 'Days open', 'Season dates']
MONTH = re.compile(r'\b(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.? \d', re.I)


def read_table(page):
    """{(marine area, name): [status, days, dates]}"""
    clean = lambda c: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', c))).strip()
    for table in re.findall(r'(?s)<table.*?</table>', page):
        rows = [[clean(c) for c in re.findall(r'(?s)<t[dh]\b[^>]*>(.*?)</t[dh]>', r)] for r in re.findall(r'(?s)<tr.*?</tr>', table)]
        if rows and rows[0] == HEAD:
            if any(len(r) != 5 or r[2].upper() not in ('OPEN', 'CLOSED') for r in rows[1:]):
                break
            return {(r[0], r[1]): [r[2].upper(), r[3], r[4]] for r in rows[1:]}
    raise SystemExit(f"::error::Can't read WDFW's crab table any more. Look at {URL}")


def site_open(area, name, seasons, today):
    """Is this row open today on our site? None if the site has no such area."""
    m = re.search(r'Area (\d+-\d)', name)
    a = next((x for x in seasons['areas'] if x['id'] == (m[1] if m else area)), None)
    if not a:
        return None
    day, md, west = today.isoformat(), today.strftime('%m-%d'), 'West of' in name
    for w in a['windows']:
        if w.get('annual'):
            inside = w['from'] <= md <= w['to'] if w['from'] <= w['to'] else md >= w['from'] or md <= w['to']
        else:
            inside = w['from'] <= day <= w['to']
        if inside and not ('South of Ayock' in name and w.get('openNorthOf')) and not (area == '4' and west != bool(w.get('openWestOf'))):
            return True
    return False


def problems(now, seen, seasons, today):
    out = []
    for key in seen.keys() - now.keys():
        out.append(f'Area {key[0]}, {key[1]}: no longer in the table')
    for key, (status, days, dates) in now.items():
        label = f'Area {key[0]}, {key[1]}'
        ours, before = site_open(*key, seasons, today), seen.get(key)
        if before is None or ours is None:
            out.append(f'{label}: new in the table ({status}, {days}, {dates})')
        elif status == 'CLOSED' and ours:
            out.append(f'{label}: WDFW says CLOSED, the site says open. {dates}')
        elif status == 'OPEN' and not ours and 'year-round' not in dates.lower():
            out.append(f'{label}: WDFW says open, the site says closed. {days}, {dates}')
        elif [days, dates] != before[1:] and (status == 'OPEN' or MONTH.search(dates)):
            out.append(f'{label}: was "{before[1]}, {before[2]}", now "{days}, {dates}"')
    return out


def main():
    args = sys.argv[1:]
    files = [a for a in args if not a.startswith('--')]
    if files:
        page = pathlib.Path(files[0]).read_text()
    else:
        req = urllib.request.Request(URL, headers={'User-Agent': 'shellfish-map-crab-check/1.0 (once a day)'})
        with urllib.request.urlopen(req, timeout=30) as r:
            page = r.read().decode('utf-8')
    now = read_table(page)
    if '--accept' in args:
        SEEN.write_text('[\n' + ',\n'.join('  ' + json.dumps([*k, *v], ensure_ascii=False) for k, v in now.items()) + '\n]\n')
    seen = {(r[0], r[1]): r[2:] for r in json.loads(SEEN.read_text())}
    today = dt.datetime.now(ZoneInfo('America/Los_Angeles')).date()
    found = problems(now, seen, json.loads((DATA / 'crab-seasons.json').read_text()), today)
    for p in found:
        print('::error::' + p)
    if found:
        sys.exit(f'Compare {URL} with data/crab-seasons.json, then run scripts/check_crab.py --accept and push.')
    print(f'{len(now)} crab rows match the site, {today}')


if __name__ == '__main__':
    main()
