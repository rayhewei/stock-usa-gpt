import unittest

import numpy as np
import torch

from temporal import CausalCNN, fit_predict


class TemporalTests(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(52)
        self.x = rng.normal(0, 0.2, (192, 16, 8)).astype(np.float32)
        self.y = rng.integers(0, 2, (192, 5)).astype(np.float32)
        # A strong synthetic sequence signal independent of the other targets.
        self.x[:, :, 0] += self.y[:, :1] * 4 - 2
        self.y[:, 4] = 0

    def test_learns_and_replays_once(self):
        batches = (v for v in [self.x[:41], self.x[41:]])
        before = self.x.copy()
        guards = []
        threads = torch.get_num_threads()
        result = fit_predict(self.x, self.y, batches, guard=lambda: guards.append(1))
        self.assertTrue(guards)
        self.assertEqual(torch.get_num_threads(), threads)
        self.assertTrue(np.array_equal(before, self.x))
        self.assertEqual(set(result), {'S4-lstm', 'S4-gru', 'S4-tcn'})
        # A different last query cannot alter the predictions for earlier rows.
        again = fit_predict(self.x, self.y, [self.x[:100], self.x[:1] * 50])
        for key, p in result.items():
            self.assertEqual(p.shape, self.y.shape)
            self.assertTrue(np.all((p >= 0) & (p <= 1)))
            self.assertGreater(((p[:, 0] > .5) == self.y[:, 0]).mean(), .95)
            self.assertLess(p[:, 4].mean(), .1)
            np.testing.assert_allclose(p[:100], again[key][:100], atol=2e-6)

    def test_causal_prefix(self):
        net = CausalCNN()
        x = torch.from_numpy(self.x[:2]).clone()
        before = net.encode(x)
        x[:, 9:] += 100
        torch.testing.assert_close(before[:, :, :9], net.encode(x)[:, :, :9])

    def test_fails_closed(self):
        with self.assertRaises(ValueError):
            fit_predict(self.x[:, :10], self.y, [])
        with self.assertRaises(ValueError):
            fit_predict(self.x, self.y + 2, [])
        with self.assertRaisesRegex(RuntimeError, 'busy'):
            fit_predict(self.x, self.y, [], guard=lambda: self.fail_guard())
        self.x[0, 0, 0] = np.nan
        with self.assertRaises(ValueError):
            fit_predict(self.x, self.y, [])

    def fail_guard(self):
        raise RuntimeError('busy')


if __name__ == '__main__':
    unittest.main()
