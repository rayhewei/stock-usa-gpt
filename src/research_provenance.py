"""Version identifiers shared by research and independent validation."""
import hashlib
from importlib.metadata import version,PackageNotFoundError
import platform
from pathlib import Path


def environment_versions():
    root = Path(__file__).resolve().parents[1]
    try:torch_version=version('torch')
    except PackageNotFoundError:torch_version=None
    return dict(python=platform.python_version(),packages={name:version(name) for name in
        ('numpy','pandas','scipy','scikit-learn','optuna','exchange-calendars','PyYAML','joblib','hmmlearn')},
        optional_packages=dict(torch=torch_version),
        requirements_sha256=hashlib.sha256((root/'requirements.txt').read_bytes()).hexdigest())
