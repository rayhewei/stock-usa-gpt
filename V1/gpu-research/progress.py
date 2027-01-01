"""Log real guard completions without changing checkpointed model sources."""
from datetime import datetime
import sys


def observe(guard):
    checks = 0

    def measured(*args, **kwargs):
        nonlocal checks
        result = guard(*args, **kwargs)
        checks += 1
        print(datetime.now().isoformat(timespec="seconds"), "GPU check", checks, flush=True)
        return result

    return measured


if __name__ == "__main__":
    # Each runner looks up guard in its own module during training and inference.
    if sys.argv[1:] == ["gpu"]:
        import train

        train.guard = observe(train.guard)
        train.run()
    elif sys.argv[1:] == ["trials"]:
        import experiment

        experiment.guard = observe(experiment.guard)
        experiment.main()
    else:
        raise SystemExit("Expected gpu or trials")
