import unittest
from unittest.mock import patch

import numpy as np
import trees


class TreeAgents(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(770)
        self.x = rng.normal(size=(300, 6)).astype(np.float32)
        self.y = (self.x[:, :5] > 0).astype(np.float32)
        self.query = rng.normal(size=(43, 6)).astype(np.float32)

    def test_independent_heads_and_chunk_invariance(self):
        # Query data can never change the fitted trees or earlier decisions.
        expected = trees.fit_predict(self.x, self.y, self.query)
        self.assertEqual(set(expected), {"S1-xgb", "S1-lgbm", "S2-cat", "S2-forest"})
        with patch.object(trees, "CHUNK", 9):
            extended = np.vstack((self.query, self.query * 100))
            actual = trees.fit_predict(self.x, self.y, extended)
        for name, prediction in expected.items():
            with self.subTest(name=name):
                self.assertEqual(prediction.shape, (43, 5))
                self.assertEqual(prediction.dtype, np.float32)
                np.testing.assert_array_equal(actual[name][:43], prediction)
                self.assertTrue(((prediction >= 0) & (prediction <= 1)).all())
                for col in range(5):
                    pos = self.query[:, col] > 0
                    self.assertGreater(prediction[pos, col].mean(),
                                       prediction[~pos, col].mean() + .25)

    def test_one_variable_head(self):
        self.y[:, :2] = 1
        self.y[:, 2:4] = 0
        for p in trees.fit_predict(self.x, self.y, self.query).values():
            np.testing.assert_array_equal(p[:, :2], 1)
            np.testing.assert_array_equal(p[:, 2:4], 0)
            self.assertGreater(np.ptp(p[:, 4]), .3)

    def test_no_split_and_empty_query(self):
        data = np.zeros_like(self.x)
        for p in trees.fit_predict(data, self.y, self.query).values():
            np.testing.assert_allclose(p[0], self.y.mean(0))
            np.testing.assert_array_equal(p[0], p[-1])
        for p in trees.fit_predict(self.x[:1], self.y[:1], self.query).values():
            np.testing.assert_array_equal(p[0], self.y[0])
        for p in trees.fit_predict(self.x, self.y, self.query[:0]).values():
            self.assertEqual(p.shape, (0, 5))

    def test_reject_invalid_evidence(self):
        for x, y, q in [(self.x[:0], self.y[:0], self.query),
                        (self.x, self.y[:, :4], self.query),
                        (self.x, self.y * .5, self.query),
                        (self.x, self.y, self.query[:, :3]),
                        (self.x, self.y, self.query * np.nan)]:
            with self.assertRaises(ValueError):
                trees.fit_predict(x, y, q)


if __name__ == "__main__":
    unittest.main()
