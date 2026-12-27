import datetime as dt
import json
import unittest

from update_digs import FILE, Unsure, check, parse, write

OK = 'The following digs (noon to midnight only) will proceed as scheduled:'
TODAY = dt.date(2026, 12, 27)


def page(lines, intro=OK, head='WDFW approves digs', date='Dec. 16, 2026'):
    return (f'<main><h2>{head}</h2><p><strong>{date}</strong></p><p>{intro}</p><ul>'
            + ''.join(f'<li>{l}</li>' for l in lines) + '</ul></main>')


OLD = {'announced': '2026-12-16', 'digs': [{'date': '2026-12-28'}], 'beaches': [
    {'id': 'long-beach', 'name': 'Long Beach', 'closed': True}, {'id': 'copalis', 'name': 'Copalis'}]}


class Parsing(unittest.TestCase):
    def test_reads_digs_and_infers_year(self):
        _, digs, _ = parse(page(['Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Twin Harbors, Mocrocks (holiday)', 'April 5, Monday, 12:10 a.m.; 0.0 feet; Copalis and Long Beach']))
        self.assertEqual(digs[0], {'date': '2026-12-28', 'low': '17:02', 'ft': -1.3, 'beaches': ['twin-harbors', 'mocrocks'], 'status': 'approved'})
        self.assertEqual((digs[1]['date'], digs[1]['low'], digs[1]['beaches']), ('2027-04-05', '00:10', ['copalis', 'long-beach']))

    def test_tentative(self):
        self.assertEqual(parse(page(['Dec. 28, Monday, 12:02 p.m.; 0.1 feet; Copalis'], 'Below are additional tentative dates:'))[1][0]['status'], 'tentative')

    def test_stops_when_unsure(self):
        good = 'Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis'
        for name, args in {
            'wrong weekday': ([good.replace('Monday', 'Tuesday')],), 'unknown beach': ([good.replace('Copalis', 'Ocean City')],),
            'new format': (['Dec. 28 at Copalis'],), 'postponed list': ([good], 'These digs are postponed:'),
            'unclear list': ([good], 'More dates:'), 'no date': ([good], OK, 'x', 'soon'),
        }.items():
            with self.subTest(name), self.assertRaises(Unsure):
                parse(page(*args))
        with self.assertRaises(Unsure):
            parse('<html>blocked</html>')


class Checking(unittest.TestCase):
    def run_check(self, *a, **k):
        announced, digs, heads = parse(page(*a, **k))
        check(OLD, announced, digs, heads, TODAY)

    def test_normal(self):
        self.run_check(['Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis'])

    def test_stops(self):
        good = 'Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis'
        for name, a, k in [
            ('closed beach reopened', [good.replace('Copalis', 'Long Beach')], {}), ('digs vanished', [], {}),
            ('duplicate', [good, good], {}), ('older notice', [good], {'date': 'Dec. 1, 2026'}),
            ('headline closes beach', [good], {'head': 'Copalis digs postponed'}),
        ]:
            with self.subTest(name), self.assertRaises(Unsure):
                self.run_check(a, **k)

    def test_write_keeps_hand_edited_parts(self):
        raw = FILE.read_text()
        announced, digs, _ = parse(page(['Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis']))
        new = json.loads(write(raw, announced, digs, TODAY))
        self.assertEqual(new['beaches'], json.loads(raw)['beaches'])
        self.assertEqual((new['checked'], len(new['digs'])), ('2026-12-27', 1))


if __name__ == '__main__':
    unittest.main()
