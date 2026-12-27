import datetime as dt
import json
import unittest

from check_crab import DATA, SEEN, problems

SEASONS = json.loads((DATA / 'crab-seasons.json').read_text())
# Fixed rows, so accepting a new table later doesn't change these tests
SEASONS['areas'] = [
    {'id': '9', 'windows': [{'from': '2026-10-01', 'to': '2026-12-31'}]},
    {'id': '12', 'windows': [{'from': '2026-10-01', 'to': '2026-12-31', 'openNorthOf': 47.5}]},
    {'id': '4', 'windows': [{'from': '2026-10-01', 'to': '2026-12-31'}, {'annual': True, 'from': '12-01', 'to': '09-15', 'openWestOf': -124.7}]},
    {'id': '2-1', 'windows': [{'annual': True, 'from': '11-15', 'to': '09-15'}]}]
FALL, POTS = 'Open daily from October 1 through December 31.', 'Crab pots: Open Dec. 1 through Sept. 15 Crab gear other than pots: Open year-round'
N, S, E, W = ('12', 'Hood Canal - North of Ayock Point'), ('12', 'Hood Canal - South of Ayock Point'), ('4', 'Neah Bay - East of Tatoosh-Bonilla line'), ('4', 'Neah Bay - West of Tatoosh-Bonilla line')
A, B = ('9', 'Admiralty Inlet'), ('2', 'Willapa Bay - Area 2-1')
BASE = {A: ['OPEN', 'Everyday', FALL], N: ['OPEN', 'Everyday', FALL], S: ['CLOSED', 'None', 'Closed until further notice.'],
        E: ['OPEN', 'Everyday', FALL], W: ['OPEN', 'Everyday', POTS], B: ['OPEN', 'Everyday', POTS]}
DEC, JAN = dt.date(2026, 12, 27), dt.date(2027, 1, 2)


class Crab(unittest.TestCase):
    def found(self, day, **changes):
        return problems({**BASE, **{globals()[k]: v for k, v in changes.items()}}, BASE, SEASONS, day)

    def test_quiet(self):
        self.assertEqual(self.found(DEC), [])
        shut = ['CLOSED', 'None', 'Closed until summer 2027.']
        self.assertEqual(self.found(JAN, A=shut, N=shut, E=shut), [])              # the season ends as planned
        self.assertEqual(problems({B: BASE[B]}, {B: BASE[B]}, SEASONS, dt.date(2026, 10, 1)), [])   # pots shut, other gear open

    def test_speaks_up(self):
        for name, day, change in [
            ('closed early', DEC, {'A': ['CLOSED', 'None', 'Closed.']}), ('part opens', DEC, {'S': ['OPEN', 'Everyday', FALL]}),
            ('extended', JAN, {'A': ['OPEN', 'Everyday', 'Open through January 31.'], 'N': ['CLOSED', 'None', 'x'], 'E': ['CLOSED', 'None', 'x']}),
            ('fewer days', DEC, {'A': ['OPEN', 'Thursday-Monday', FALL]}),
            ('summer dates posted', DEC, {'S': ['CLOSED', 'None', 'Open July 1 through Sept. 1.']}),
        ]:
            with self.subTest(name):
                self.assertEqual(len(self.found(day, **change)), 1)
        self.assertEqual(len(problems({}, {A: BASE[A]}, SEASONS, DEC)), 1)

    def test_saved_table_is_readable(self):
        self.assertTrue(all(len(r) == 5 for r in json.loads(SEEN.read_text())))


if __name__ == '__main__':
    unittest.main()
