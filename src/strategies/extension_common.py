"""Opt-in experimental families; reuse the existing fold and execution contracts."""
from copy import deepcopy
import hashlib
from pathlib import Path
import numpy as np
import yaml
from .common import FoldStrategy, ROOT, search_settings, fingerprint


class ExtensionStrategy(FoldStrategy):
    requires_targets = False

    def __init__(self, parameters=None, *, config=None, rules=None):
        config = deepcopy(search_settings() if config is None else config)
        defaults = yaml.safe_load((ROOT/'config/strategy_extensions.yaml').read_text())
        config['families'].setdefault(self.family, defaults['families'][self.family])
        super().__init__(parameters, config=config, rules=rules)

    def metadata(self):
        result = super().metadata()
        result['source_sha256'] = {name.replace('\\', '/'): value
                                   for name, value in result['source_sha256'].items()}
        helper = Path(__file__)
        result['source_sha256'][helper.relative_to(ROOT).as_posix()] = hashlib.sha256(helper.read_bytes()).hexdigest()
        result['experimental'] = True
        result['production_approved'] = False
        result['family_configuration_sha256'] = fingerprint(self.config['families'][self.family])
        return result


def momentum(frame, window):
    return frame.price_close.pct_change(window, fill_method=None)


def experts(frame, window):
    """Three causal directional forecasts, not simulated trade returns."""
    close = frame.price_close
    return np.column_stack([
        np.sign(momentum(frame, window).fillna(0)),
        np.sign((close/close.rolling(window).mean()-1).fillna(0)),
        np.sign(close.pct_change(max(2, window//2), fill_method=None).fillna(0))])
