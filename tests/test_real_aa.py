"""Regression checks use actual pre-OOS AA observations, never invented prices."""
import json
import unittest
from pathlib import Path
from research.engine import backtest, features, validate_rows
from research.validation import compare, recompute
from research.__main__ import parse_yahoo


class RealAATests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = json.loads(Path('tests/fixtures/aa_development.json').read_text())['rows']
        cls.prices = [r['adjusted_close'] for r in cls.rows]

    def test_source_rows_valid_and_pre_oos(self):
        validate_rows(self.rows)
        self.assertTrue(all(r['date'] < '2025-01-01' for r in self.rows))

    def test_all_candidates_reconcile(self):
        for window in (20,50,100,200):
            for cost in (0,10,50):
                compare(backtest(self.prices,window,cost),recompute(self.prices,window,cost))

    def test_future_truncation_cannot_change_past(self):
        for window in (20,50,100,200):
            full = backtest(self.prices,window,10)
            compare(full[:209],backtest(self.prices[:210],window,10))

    def test_execution_delay_and_costs(self):
        p = self.prices
        s = features(p,20)
        gross,net = backtest(p,20,0),backtest(p,20,10)
        for i in range(1,len(p)):
            held = s[i-2] if i >= 2 else 0
            self.assertAlmostEqual(gross[i-1],held*(p[i]/p[i-1]-1))
            self.assertLessEqual(net[i-1],gross[i-1])

    def test_yahoo_wrong_instrument_rejected(self):
        with self.assertRaises(ValueError):
            parse_yahoo(json.dumps({'chart':{'result':[{'meta':{'symbol':'OTHER','currency':'USD'}}]}}).encode(),'AA')
