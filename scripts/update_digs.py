#!/usr/bin/env python3
"""Refresh data/razor-digs.json from WDFW's razor clam page.

A wrong dig date could get someone fined or sick, so anything unexpected stops the update: the old file stays
as it was, and the failed GitHub Actions run sends an email. Which beaches are closed, and why, is read from the page's sentences.

  python3 scripts/update_digs.py              fetch and update
  python3 scripts/update_digs.py page.html    read a saved page instead
"""
import datetime as dt
import html
import json
import pathlib
import re
import sys
import urllib.request
from zoneinfo import ZoneInfo

URL = 'https://wdfw.wa.gov/fishing/shellfishing-regulations/razor-clams'
FILE = pathlib.Path(__file__).resolve().parent.parent / 'data/razor-digs.json'
BEACHES = {'long beach': 'long-beach', 'twin harbors': 'twin-harbors', 'copalis': 'copalis', 'mocrocks': 'mocrocks', 'kalaloch': 'kalaloch'}
MONTHS = {m: i + 1 for i, m in enumerate('jan feb mar apr may jun jul aug sep oct nov dec'.split())}
DAYS = 'monday tuesday wednesday thursday friday saturday sunday'.split()
MONTH = r'(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?'
STOPPED = re.compile(r'postpone|cancel|closed|closure|delay|suspend|on hold', re.I)


SHUT = re.compile(STOPPED.pattern + r"|(?:won.t|will not) be open|not open(?! (?:for |on )?every)", re.I)
TOXIN = re.compile(r'domoic|toxin', re.I)


class Unsure(Exception):
    """The page doesn't read the way we expect."""


def blocks(page):
    """The main content as (tag, text) for each heading, paragraph and list item."""
    start, end = page.find('<main'), page.find('</main>')
    if start < 0 or end < 0:
        raise Unsure('no <main> section')
    body = re.sub(r'(?s)<(script|style)\b.*?</\1>', '', page[start:end])
    out = []
    for tag, inner in re.findall(r'(?s)<(h[1-6]|p|li)\b[^>]*>(.*?)</\1>', body):
        text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', inner))).strip()
        if text:
            out.append((tag, text.replace('\u2212', '-').replace('\u2013', '-')))
    return out


def announced_on(page, items):
    """The news release's date: a <time> tag beside the headline, or (before Dec. 29, 2026) a paragraph of its own."""
    tags = set(re.findall(r'field-date-published\b[^>]*>\s*(?:<(?!time\b)[^>]*>\s*)*<time\b[^>]*\bdatetime="(\d{4}-\d\d-\d\d)', page))
    if len(tags) > 1:
        raise Unsure(f'more than one announcement date: {sorted(tags)}')
    if tags:
        try:
            return dt.date.fromisoformat(tags.pop())
        except ValueError as e:
            raise Unsure(f'impossible announcement date: {e}')
    for _, text in items:
        m = re.fullmatch(MONTH + r' (\d{1,2}), (20\d\d)', text)
        if m:
            return dt.date(int(m[3]), MONTHS[m[1].lower()], int(m[2]))
    raise Unsure('no announcement date')


def section_status(text):
    if STOPPED.search(text):
        raise Unsure(f'a dig list is introduced by: {text!r}')
    if re.search(r'tentative|proposed|planned', text, re.I):
        return 'tentative'
    if re.search(r'proceed as scheduled|approved|confirmed', text, re.I):
        return 'approved'
    raise Unsure(f"can't tell whether these digs are approved: {text!r}")


def parse_dig(text, announced):
    m = re.fullmatch(MONTH + r' (\d{1,2}),? ([A-Z][a-z]+day)[,;] (\d{1,2}):(\d\d) ([ap])\.?m\.?[;,] ([+-]? ?\d+(?:\.\d+)?) (?:feet|foot|ft\.?)[;,] (.+)', text)
    if not m:
        raise Unsure(f"can't read dig: {text!r}")
    month, day, hour, minute = MONTHS[m[1].lower()], int(m[2]), int(m[4]), int(m[5])
    # The page leaves out the year. Digs run up to a season ahead of the announcement.
    year = announced.year + (month < announced.month - 2)
    try:
        date = dt.date(year, month, day)
    except ValueError:
        raise Unsure(f'impossible date: {text!r}')
    if DAYS[date.weekday()] != m[3].lower():
        raise Unsure(f'{date} is not a {m[3]}: {text!r}')
    ft = float(m[7].replace(' ', ''))
    if not 1 <= hour <= 12 or minute > 59 or not -5 <= ft <= 5:
        raise Unsure(f'odd tide: {text!r}')
    names = re.split(r', and |, | and ', re.sub(r'\s*\([^)]*\)', '', m[8]).strip(' .'))
    try:
        ids = [BEACHES[n.strip().lower()] for n in names]
    except KeyError as e:
        raise Unsure(f'unknown beach {e} in {text!r}')
    return {'date': date.isoformat(), 'low': f'{hour % 12 + 12 * (m[6] == "p"):02d}:{minute:02d}', 'ft': ft, 'beaches': ids}


def parse(page):
    items = blocks(page)
    announced = announced_on(page, items)
    digs, intro = [], ''
    for tag, text in items:
        if tag != 'li':
            intro = text
        elif re.match(MONTH + r' \d', text):
            digs.append({**parse_dig(text, announced), 'status': section_status(intro)})
    said = [s for tag, t in items if tag != 'li' for s in re.split(r'(?<=[.!?]) +', t)]
    return announced, digs, said


def beach_news(old, digs, said, today):
    """Each beach with its closure and note as the page tells it. A beach is only ever opened by having digs listed."""
    listed = {b for d in digs if d['date'] >= today.isoformat() for b in d['beaches']}
    names = {b['id']: re.compile(r'\b' + re.escape(b['name']), re.I) for b in old['beaches']}
    named = lambda s: {i for i, r in names.items() if r.search(s)}
    out = []
    for b in old['beaches']:
        mine = [s for s in said if b['id'] in named(s)]
        # "Copalis and Mocrocks only; Long Beach is closed" says nothing certain about Copalis, so skip sentences that mix
        shut = [s for s in mine if SHUT.search(s) and (named(s) == {b['id']} or not named(s) & listed)]
        new = {k: b[k] for k in ('id', 'name', 'label') if k in b}
        if b['id'] in listed:
            if shut:
                raise Unsure(f"{b['name']} has digs listed, but the page also says: {shut[0]!r}")
        elif shut:
            new['closed'] = True
            if any(TOXIN.search(s) for s in shut):
                new.update(toxin=True, note='Postponed: domoic acid above DOH guidelines')
            elif any(re.search(r'depress|population|abundance', s, re.I) for s in shut):
                new['note'] = 'Not open: depressed clam population'
            else:
                new['note'] = 'Closed: see WDFW for why'
        elif b.get('closed'):
            new = dict(b)   # no digs and no word: stay closed
        if not new.get('closed') and any(re.search(r'fewer dig', s, re.I) for s in mine):
            new['note'] = 'Fewer dig days this season (low stock)'
        out.append(new)
    return out


def check(old, announced, digs, today):
    if announced > today or announced.isoformat() < old['announced']:
        raise Unsure(f'announcement date {announced} is in the future or older than ours')
    if len({d['date'] for d in digs}) != len(digs):
        raise Unsure('the same date is listed twice')
    if not digs and any(d['date'] >= today.isoformat() for d in old['digs']):
        raise Unsure('the page lists no digs, but ours are not over yet')


def write(raw, announced, digs, beaches, today):
    """Edit only the parts we own, so the layout survives."""
    line = lambda d: ('    { "date": "%s", "low": "%s", "ft": %.1f, "status": "%s", "beaches": %s }'
                      % (d['date'], d['low'], d['ft'] + 0.0, d['status'], json.dumps(d['beaches'])))
    spot = lambda b: '    { ' + ', '.join(f'{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}' for k, v in b.items()) + ' }'
    raw, m = re.subn(r'(?s)"beaches": \[\n.*?\n  \],', lambda _: '"beaches": [\n' + ',\n'.join(map(spot, beaches)) + '\n  ],', raw)
    raw, n = re.subn(r'"announced": "[^"]*"', f'"announced": "{announced}"', raw)
    raw, k = re.subn(r'"checked": "[^"]*"', f'"checked": "{today}"', raw)
    raw, j = re.subn(r'(?s)"digs": \[.*\]\n\}', lambda _: '"digs": [\n' + ',\n'.join(map(line, digs)) + '\n  ]\n}', raw)
    if (m, n, k, j) != (1, 1, 1, 1):
        raise Unsure('razor-digs.json has an unexpected layout')
    json.loads(raw)
    return raw


def main():
    if len(sys.argv) > 1:
        page = pathlib.Path(sys.argv[1]).read_text()
    else:
        req = urllib.request.Request(URL, headers={'User-Agent': 'shellfish-map-dig-updater/1.0 (once a day)'})
        with urllib.request.urlopen(req, timeout=30) as r:
            page = r.read().decode('utf-8')
    today = dt.datetime.now(ZoneInfo('America/Los_Angeles')).date()
    raw = FILE.read_text()
    old = json.loads(raw)
    announced, digs, said = parse(page)
    check(old, announced, digs, today)
    beaches = beach_news(old, digs, said, today)
    for a, b in zip(old['beaches'], beaches):
        if a != b: print(f"{b['name']}: {a.get('note') or 'no note'} -> {'closed, ' if b.get('closed') else 'not closed, '}{b.get('note') or 'no note'}")
    key = lambda d: (d['date'], d['low'], d['ft'], d['status'], tuple(d['beaches']))
    before, after = {key(d) for d in old['digs']}, {key(d) for d in digs}
    for d in sorted(before - after): print('removed', *d)
    for d in sorted(after - before): print('added  ', *d)
    FILE.write_text(write(raw, announced, digs or old['digs'], beaches, today))
    print(f'{len(digs)} digs, announced {announced}, checked {today}')


if __name__ == '__main__':
    try:
        main()
    except Unsure as e:
        sys.exit(f'::error::Razor digs not updated: {e}. Compare {URL} with data/razor-digs.json.')
