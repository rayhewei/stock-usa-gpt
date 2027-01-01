import json
import unittest

import numpy as np
from local_models import adapt, local


class TickerTests(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(342)
        self.x = self.rng.normal(0, .03, (650, 16))
        self.x[:, 3:5] = np.abs(self.x[:, 3:5])
        self.y = (self.x[:, :5] > np.median(self.x[:, :5], axis=0)).astype('f4')

    def test_s3_direction_learning_is_isolated_by_ticker(self):
        q = np.zeros((2, 16))
        q[:, 0] = [-.1, .1]
        probabilities = local(self.x, self.y, q)['S3-local']
        self.assertLess(probabilities[0, 0], .2)
        self.assertGreater(probabilities[1, 0], .8)
        opposite = local(self.x, 1 - self.y, q)['S3-local']
        self.assertLess(opposite[1, 0], .2)
        np.testing.assert_array_equal(probabilities, local(self.x, self.y, q)['S3-local'])

    def test_s5_volatility_and_anomaly_states(self):
        self.x[:, 3:5] = .02
        self.x[-50:, 0] = .4
        self.y[:] = 0
        self.y[-50:, 0] = 1
        query = np.repeat(self.x[0:1], 2, axis=0)
        query[:, 0] = [0, .4]
        p = local(self.x, self.y, query)['S5-regime']
        self.assertGreater(p[1, 0], p[0, 0] + .25)
        self.x[:, 3] = np.linspace(.01, .1, len(self.x))
        self.y[:, 0] = self.x[:, 3] > .07
        query[:, 0] = -.01
        query[:, 3] = [.01, .1]
        p = local(self.x, self.y, query)['S5-regime']
        self.assertGreater(p[1, 0], p[0, 0] + .5)

    def test_s6_per_head_validation_loss_selects_different_models(self):
        left = self.y[:210] * .8 + .1
        left[:, 1] = 1 - left[:, 1]
        models = {'left': left, 'right': 1 - left}
        prediction, diag = adapt(models, self.y[:200], [])
        self.assertEqual(diag['choices'][:2], ['left', 'right'])
        self.assertGreater(min(diag['weight']), .5)
        np.testing.assert_allclose(prediction['S6-auto'][200:], .8 * self.y[200:210] + .1, atol=1e-7)
        json.dumps(diag, allow_nan=False)

    def test_s7_calibrates_and_s8_refits_against_signed_residuals(self):
        y = np.zeros((200, 5))
        y[:30] = 1
        models = {'uniform': np.full((202, 5), .7)}
        p, _ = adapt(models, y, [])
        calibrated = p['S7-calibrated'][-1, 0]
        self.assertLess(calibrated, .3)
        self.assertLess(p['S8-retrained'][-1, 0], calibrated)
        self.assertEqual(p['S8-retrained'][-1, 3], p['S8-retrained'][-1, 4])

    def test_feedback_never_rewrites_history_or_sibling_heads(self):
        models = {'a': self.rng.random((130, 5)), 'b': self.rng.random((130, 5))}
        plain, _ = adapt(models, self.y[:60], [])
        prob = float(plain['S8-retrained'][-1, 2])
        for hit in [False, True]:
            revised, info = adapt(models, self.y[:60], [dict(head=2, prob=prob, hit=hit)])
            self.assertEqual(info['feedbackN'], [0, 0, 1, 0, 0])
            self.assertEqual(info['feedbackMisses'][2], int(not hit))
            for name in plain:
                delta = revised[name] - plain[name]
                self.assertEqual(np.count_nonzero(delta), int(name == 'S8-retrained'))
            self.assertEqual(revised['S8-retrained'][-1, 2] > prob, hit)

    def test_appending_future_features_or_predictions_cannot_affect_earlier_rows(self):
        short = local(self.x[:400], self.y[:400], self.x[400:600])
        long = local(self.x[:400], self.y[:400], self.x[400:])
        for name, value in short.items():
            np.testing.assert_allclose(value, long[name][:200], atol=1e-7, rtol=0)
        validation = self.y[400:500]
        s, d = adapt(short, validation, [])
        l, e = adapt(long, validation, [])
        self.assertEqual(d, e)
        for name, value in s.items():
            np.testing.assert_allclose(value, l[name][:200], atol=1e-7, rtol=0)

    def test_sparse_and_constant_samples_are_bounded(self):
        for n in (0, 1, 20):
            for label in (0, 1):
                raw = local(np.ones((n, 16)), np.full((n, 5), label), self.x[:21])
                extra, info = adapt(raw, np.full((n, 5), label), [])
                for p in [*raw.values(), *extra.values()]:
                    self.assertEqual(p.shape, (21, 5))
                    self.assertTrue(np.all((p >= 0) & (p <= 1)))
                self.assertEqual(info['validationN'], n)
                if n == 0:
                    self.assertEqual(info['choices'], ['mean'] * 5)
                    for p in raw.values():
                        self.assertFalse(p.any())

    def test_invalid_samples_do_not_silently_train(self):
        with self.assertRaises(ValueError):
            local(self.x, self.y[:-1], self.x[:5])
        with self.assertRaises(ValueError):
            local(self.x, self.y, np.full((3, 16), np.nan))
        with self.assertRaises(ValueError):
            adapt({'bad': np.full((3, 5), 1.01)}, [], [])
        for row in [dict(head=5, prob=.2, hit=True), dict(head=1, prob=.2, hit=None)]:
            with self.assertRaises(ValueError):
                adapt({'good': self.y[:3]}, [], [row])


if __name__ == '__main__':
    unittest.main()
