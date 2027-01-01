import io
import unittest
from contextlib import redirect_stdout
from progress import observe


class ProgressTest(unittest.TestCase):
    def test_observer_only_counts_successful_checks(self):
        def guard(idle=False):
            if idle:
                raise SystemExit("GPU busy or hot, retry later.")
            return 42

        observed = observe(guard)
        with redirect_stdout(io.StringIO()) as output:
            self.assertEqual(observed(), 42)
            with self.assertRaisesRegex(SystemExit, "GPU busy or hot"):
                observed(idle=True)
            self.assertEqual(observed(False), 42)
        self.assertEqual([line.split("GPU check ")[1] for line in output.getvalue().splitlines()], ["1", "2"])


if __name__ == "__main__":
    unittest.main()
