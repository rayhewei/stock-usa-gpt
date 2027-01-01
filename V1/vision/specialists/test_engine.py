import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import engine
from engine import np, torch


def synthetic(root):
    dates = np.concatenate([np.busday_offset(f"{year}-01-02", np.arange(125), roll="forward")
                            for year in (2020, 2024, 2026)])
    stamps = np.array([int(str(day).replace("-", "")) for day in dates])
    prices = []
    rng = np.random.default_rng(196)
    for base in [25, 75]:
        close = base * np.exp(rng.normal(0, .046, len(dates)))
        opened = np.r_[close[0], close[:-1]]
        prices.append(np.column_stack((stamps, opened, np.maximum(close, opened) * 1.02,
                                       np.minimum(close, opened) * .98, close, rng.integers(0, 1000, len(dates)))))
    data = np.vstack(prices).astype("<f8")
    data[[374,749], 5] = 100001
    data.tofile(root / "bars.bin")
    info = dict(day=str(dates[-1]), minimumClose=3, minimumVolume=100000,
                closes={"AAA":data[374,4],"BRK-B":data[749,4]}, volumes={"AAA":100001,"BRK-B":100001},
                included=[["AAA", len(dates)], ["BRK-B", len(dates)]])
    (root / "input.json").write_text(json.dumps(info), encoding="utf-8")
    return info, data


class TestSpecialists(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        torch.set_num_threads(2)

    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=HERE)
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.info, self.bars = synthetic(self.root)
        self.jobs = dict(day=self.info["day"], seed=1943,
                         jobs=[dict(id=k, choice=v[-1]) for k, v in engine.CHOICES.items()])

    def test_full_cpu_round(self):
        output = self.root / "out"
        engine.run(self.jobs, output, self.root)
        self.assertFalse(torch.cuda.is_initialized())
        self.assertEqual(len(list(output.iterdir())), 6)
        for job in self.jobs["jobs"]:
            result = json.loads((output / (job["id"] + ".json")).read_text())
            self.assertEqual(result["id"], job["id"])
            self.assertEqual(result["choice"], job["choice"])
            self.assertEqual(result["seed"], self.jobs["seed"])
            self.assertEqual(result["day"], self.jobs["day"])
            self.assertEqual(result["heads"], ["A+", "A-", "B+", "B-", "C"])
            self.assertEqual([result[k] for k in ("trainingN", "validationN", "replayN")], [4096] * 3)
            self.assertEqual(list(result["scores"]), ["AAA", "BRK-B"])
            for symbol, index in (("AAA", 374), ("BRK-B", 749)):
                self.assertEqual(result["scores"][symbol][0], self.bars[index, 4])
            for series in [result["validation"], result["replay"],
                           *[v[1:] for v in result["scores"].values()]]:
                self.assertEqual(len(series), 5)
                self.assertTrue(all(0 <= v <= 1 for v in series))

    def test_windows_match_reference_and_do_not_cross_dates_or_symbols(self):
        data, ends, names = engine.inputs(self.root, self.info["day"])
        expected = engine.sample(data, ends, 24576, 381)
        for split, indices in enumerate(engine.splits(data, ends)):
            np.testing.assert_array_equal(indices, expected[split][:4096])
            self.assertTrue(np.all(indices % 125 >= 59))
            self.assertTrue(np.all(indices % 125 < 115))
            self.assertTrue(np.all((indices % 375) // 125 == split))
        self.assertEqual(names, ["AAA", "BRK-B"])

    def test_choices_and_cpu_shapes(self):
        for role, options in engine.CHOICES.items():
            for choice in options:
                job = dict(id=role, choice=choice)
                engine.validate({**self.jobs, "jobs": [job]})
                views = list(engine.views(self.bars, np.array([65, 100, 215]), job))
                if role == "I4":
                    self.assertEqual(views[0].shape, (3, 240))
                    continue
                model = engine.Specialist(job)
                pred = model(*views)
                self.assertEqual(pred.device.type, "cpu")
                self.assertEqual(pred.shape, (3, 5))
                if choice == "cnn20ma":
                    self.assertEqual(model.encoder.body[2].dilation, (2, 2))
                if choice == "vit20ma":
                    self.assertEqual(len(model.encoder.body), 2)

    def test_reproducible_training_and_no_future_inputs(self):
        indices = np.arange(59, 115)
        target = torch.from_numpy(engine.labels(self.bars, indices))
        job = dict(id="I1", choice="geom20")
        later = self.bars.copy()
        later[215:, 1:] = 999
        query = np.array([205, 214])
        results = []
        for data in [self.bars, later]:
            model = engine.train_predictor(data, indices, target, job, 123)
            results.append(engine.predict(data, query, job, model))
        np.testing.assert_array_equal(*results)

    def test_reject_bad_jobs(self):
        job = self.jobs["jobs"][0]
        cases = [{"jobs": []}, {"jobs": [job, job]}, {"jobs": [{"id": "../I1", "choice": "geom20"}]},
                 {"jobs": [{"id": "I1", "choice": "cnn10"}]}, {"seed": -1}, {"seed": True},
                 {"day": "2026-02-30"}, {"command": "ignored"}]
        for bad in cases:
            with self.assertRaises(ValueError):
                engine.validate({**self.jobs, **bad})

    def test_reject_bad_data(self):
        day = self.info["day"]
        bad = self.bars.copy()
        bad[-1, 4] = 3
        bad.tofile(self.root / "bars.bin")
        with self.assertRaisesRegex(ValueError, "ineligible"):
            engine.inputs(self.root, day)
        bad = self.bars.copy()
        bad[-1, 5] = 100000
        bad.tofile(self.root / "bars.bin")
        with self.assertRaisesRegex(ValueError, "ineligible"):
            engine.inputs(self.root, day)
        with self.assertRaisesRegex(ValueError, "day mismatch"):
            engine.inputs(self.root, "2026-01-02")
        for col, value in ((0, self.bars[0, 0]), (3, -1), (4, np.nan), (5, -1)):
            bad = self.bars.copy()
            bad[1, col] = value
            bad.tofile(self.root / "bars.bin")
            with self.assertRaisesRegex(ValueError, "unordered"):
                engine.inputs(self.root, day)
        self.bars[:-1].tofile(self.root / "bars.bin")
        with self.assertRaisesRegex(ValueError, "bar count"):
            engine.inputs(self.root, day)
        self.info["included"][1][0] = "AAA"
        (self.root / "input.json").write_text(json.dumps(self.info))
        with self.assertRaisesRegex(ValueError, "symbol"):
            engine.inputs(self.root, day)


if __name__ == "__main__":
    unittest.main()
