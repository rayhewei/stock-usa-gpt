"""Version identifiers shared by research and independent validation."""
import hashlib
from importlib.metadata import version
import platform
from pathlib import Path


def environment_versions():
    root = Path(__file__).resolve().parents[1]
    return dict(python=platform.python_version(),packages={name:version(name) for name in
        ('numpy','pandas','scipy','scikit-learn','optuna','exchange-calendars','PyYAML','joblib')},
        requirements_sha256=hashlib.sha256((root/'requirements.txt').read_bytes()).hexdigest())
