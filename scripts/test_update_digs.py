import datetime as dt
import json
import unittest

from update_digs import FILE, Unsure, beach_news, check, parse, write

OK = 'The following digs (noon to midnight only) will proceed as scheduled:'
TODAY = dt.date(2026, 12, 27)


def page(lines, intro=OK, head='WDFW approves digs', date='Dec. 16, 2026', say=''):
    return (f'<main><h2>{head}</h2><p><strong>{date}</strong></p><p>{intro}</p><ul>'
            + ''.join(f'<li>{l}</li>' for l in lines) + f'</ul><p>{say}</p></main>')


OLD = {'announced': '2026-12-16', 'digs': [{'date': '2026-12-28'}], 'beaches': [
    {'id': 'long-beach', 'name': 'Long Beach', 'closed': True}, {'id': 'copalis', 'name': 'Copalis'}]}


class Parsing(unittest.TestCase):
    def test_reads_digs_and_infers_year(self):
        _, digs, _ = parse(page(['Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Twin Harbors, Mocrocks (holiday)', 'April 5, Monday, 12:10 a.m.; 0.0 feet; Copalis and Long Beach']))
        self.assertEqual(digs[0], {'date': '2026-12-28', 'low': '17:02', 'ft': -1.3, 'beaches': ['twin-harbors', 'mocrocks'], 'status': 'approved'})
        self.assertEqual((digs[1]['date'], digs[1]['low'], digs[1]['beaches']), ('2027-04-05', '00:10', ['copalis', 'long-beach']))

    def test_tentative(self):
        self.assertEqual(parse(page(['Dec. 28, Monday, 12:02 p.m.; 0.1 feet; Copalis'], 'Below are additional tentative dates:'))[1][0]['status'], 'tentative')

    def test_date_in_time_tag(self):
        tag = '<div class="views-field views-field-field-date-published"><strong class="field-content"><time datetime="%sT12:00:00Z">Dec 29, 2026</time></strong></div>'
        plain = page(['Jan. 5, Tuesday, 5:10 p.m.; 0.0 feet; Twin Harbors'], date='')
        announced, digs, _ = parse(plain.replace('<main>', '<main>' + tag % '2026-12-29'))
        self.assertEqual((announced, digs[0]['date']), (dt.date(2026, 12, 29), '2027-01-05'))
        for name, extra in {'two dates': tag % '2026-12-29' + tag % '2026-12-16', 'impossible date': tag % '2026-13-29',
                            'some other time tag': '<p><time datetime="2026-12-29T12:00:00Z">Dec 29, 2026 update</time></p>'}.items():
            with self.subTest(name), self.assertRaises(Unsure):
                parse(plain.replace('<main>', '<main>' + extra))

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
        announced, digs, said = parse(page(*a, **k))
        check(OLD, announced, digs, TODAY)
        return {b['id']: b for b in beach_news(OLD, digs, said, TODAY)}

    def test_normal(self):
        self.run_check(['Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis'])

    def test_stops(self):
        good = 'Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis'
        for name, a, k in [
            ('digs at a beach the text closes', [good], {'say': 'Copalis is closed until further notice.'}), ('digs vanished', [], {}),
            ('duplicate', [good, good], {}), ('older notice', [good], {'date': 'Dec. 1, 2026'}),
            ('headline closes beach', [good], {'head': 'Copalis digs postponed'}),
        ]:
            with self.subTest(name), self.assertRaises(Unsure):
                self.run_check(a, **k)

    def test_beaches(self):
        good = 'Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis'
        got = self.run_check([good], say='Digging at Long Beach is closed until further notice after tests for domoic acid.')
        self.assertEqual((got['long-beach']['closed'], got['long-beach']['toxin']), (True, True))
        self.assertNotIn('closed', got['copalis'])
        # digs listed again: opens by itself
        self.assertNotIn('closed', self.run_check([good.replace('Copalis', 'Long Beach')])['long-beach'])
        # no digs and no word: stays closed
        self.assertTrue(self.run_check([good])['long-beach']['closed'])
        # a mixed sentence and "not open for every date" don't close a beach
        self.assertNotIn('closed', self.run_check([good], say='Digs at Copalis only, as Long Beach is closed. Copalis is not open for every digging date.')['copalis'])
        # newly closed, for stock
        got = self.run_check([good.replace('Copalis', 'Long Beach')], say='Copalis won’t be open due to depressed populations.')
        self.assertEqual(got['copalis']['note'], 'Not open: depressed clam population')
        self.assertNotIn('toxin', got['copalis'])

    def test_write(self):
        raw = FILE.read_text()
        old = json.loads(raw)
        announced, digs, _ = parse(page(['Dec. 28, Monday, 5:02 p.m.; -1.3 feet; Copalis']))
        new = json.loads(write(raw, announced, digs, old['beaches'], TODAY))
        self.assertEqual(new['beaches'], old['beaches'])
        self.assertEqual((new['checked'], len(new['digs'])), ('2026-12-27', 1))


if __name__ == '__main__':
    unittest.main()
