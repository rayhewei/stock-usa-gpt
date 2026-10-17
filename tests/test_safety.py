import json
import tempfile
import unittest
from pathlib import Path
from research.engine import validate_rows, write_new, metrics
from research.validation import compare


class SafetyTests(unittest.TestCase):
    def test_empty_data_rejected(self):
        with self.assertRaises(ValueError): validate_rows([])

    def test_duplicate_dates_rejected_before_prices(self):
        with self.assertRaises(ValueError):
            validate_rows([{'date':'2024-01-02'},{'date':'2024-01-02'}])

    def test_artifacts_cannot_be_overwritten(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)/'trial.json'
            write_new(path,{'status':'failed'})
            with self.assertRaises(FileExistsError): write_new(path,{'status':'passed'})
            self.assertEqual(json.loads(path.read_text())['status'],'failed')

    def test_validator_rejects_mismatch_and_nonfinite(self):
        # Numerical assertion inputs only; these are not market observations.
        for a,b in [([0.0],[]),([float('nan')],[0.0]),([0.0],[0.01])]:
            with self.assertRaises(ValueError): compare(a,b)

    def test_empty_metrics_rejected(self):
        with self.assertRaises(ValueError): metrics([])

    def test_only_aa_enabled(self):
        cfg = json.loads(Path('config.json').read_text())
        self.assertEqual(cfg['active_symbol'],'AA')
        self.assertLess(cfg['validation_start'],cfg['oos_start'])


if __name__ == '__main__': unittest.main()
