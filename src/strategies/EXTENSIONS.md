# Strategy Agent extensions

The existing six families remain intact. Eight additional modules expose the
same `Strategy.fit(...)`, `generate_signals(...)`, `backtest(...)`, `save(...)`
contract from `common.FoldStrategy`. `strategy_class(name)` in this package is
an explicit allowlist for all fourteen families. Importing a module starts no
training, search, data download, notification or OOS evaluation.

`config/strategy_extensions.yaml` defines the new bounded parameter ranges.
All eight are disabled for search. They are available for explicit fold-local
use; the existing six-family Optuna orchestrator is unchanged and does not
automatically search these extensions. Registering new search objectives,
sampling policies and eligibility gates is a separate task.

| Module | Implementation | Additional inputs |
|---|---|---|
| `event_meta_labeling` | Trailing-momentum price event plus random-forest prediction of whether its direction matches a supplied matured training label | Training classes and label-end sessions |
| `change_point` | Two-sided online CUSUM on returns normalized using frozen training moments; fixed-duration target after a detected change | None |
| `adaptive_ensemble` | Three causal momentum/MA experts, with training-derived softmax weights for two volatility regimes | None |
| `relative_strength` | Stock trailing return must agree in direction and exceed both SPY and XLB trailing returns | Approved `spy_return_1` and `xlb_return_1` |
| `volatility_normalized` | Trailing log-return sum divided by realized volatility times square root of lookback | None |
| `event_aware` | Momentum target gated by the existing point-in-time earnings filter for the next session | Verified historical earnings calendar, including known-at timestamps |
| `time_series_foundation` | Adapter for an operator-approved local pretrained forecasting artifact | Actual model artifact and provenance; no model is bundled |
| `selective_prediction` | Fold-local random forest with confidence and top-two probability-margin abstention | Training classes and label-end sessions |

All outputs are after-close desired positions: BULLISH holds/enters long,
BEARISH holds/enters short, NEUTRAL exits. Opposite states request a reversal.
All fills, earnings exits, costs, short-sale accounting, corporate actions and
trade classification remain the responsibility of the existing backtest engine.
Volatility normalization changes the signal score, not the engine's position
allocation. Meta labels describe directional correctness, not net profitability
or achievement of the 15% SUCCESS threshold. Classifier probabilities are not
claimed to be calibrated probabilities of trading success.

Use a new instance per development fold. Supervised families have
`requires_targets = True`. They require aligned `-1/0/1` targets and `label_end`
timestamps; labels whose end exceeds training are rejected. Selection/scaling
and model fitting use only training rows. Ensemble weights are fixed after
training: validation-time adaptation only selects an existing regime's weights.
The training objective for those weights scores lagged directional forecasts
against subsequent observed close returns, not executable strategy profits.
Every candidate must still be assessed using the shared backtest engine.

CUSUM restarts its accumulators at the training boundary and replays all
subsequent context, including embargo rows, on each call. A detected direction
persists for `holding_sessions` including the detection session, unless a new
change reverses/resets it. Missing/undefined rolling features yield NEUTRAL.
All these conventions require review before production approval.

For an earnings-aware strategy:

```python
from src.strategies import strategy_class

strategy = strategy_class('event_aware')(
    {'lookback': 20, 'minimum_momentum': 0.01}, events=verified_earnings)
strategy.fit(training_features, development_end=development_end)
result = strategy.backtest(validation_bars, validation_features,
                           verified_earnings, history=training_and_gap_features)
```

The calendar must have the same coverage and versioning guarantees required by
`EarningsFilter`. Its `known_at` gates each historical decision. It does not
substitute today's earnings calendar for missing historical announcements.
The shared engine reapplies mandatory restrictions even for event-aware signals.

## Foundation-model requirements and limitation

No pretrained weights or foundation-model SDK have been supplied or downloaded.
The adapter raises an explicit error without both `model_path` and
`provenance_path`. It does not substitute another strategy. The artifact is a
**trusted local joblib object**, with this interface:

```python
def predict_returns(self, context, *, horizon, random_seed):
    # Return one finite scalar fractional price return over horizon sessions.
    ...
```

The implementation must be deterministic for this seed. It receives only a
trailing price prefix ending at the decision timestamp, never later rows. Each
decision uses an independent deep copy of the pretrained object to avoid
validation-time mutation. Inference must not download data or load additional
prices. The model provider must supply price normalization and return conversion
inside that interface. Horizon specifies the forecast target, not a forced exit.

Provenance JSON must contain `approved: true`, a nonempty `source`, the exact
artifact `model_sha256`, and a timezone-aware `pretrained_through` strictly before
the research training history starts. This operator attestation cannot prove the
contents of a third-party pretraining corpus; independent source review remains
necessary. Deserialize only trusted approved artifacts. Synthetic forecasters
in tests test this adapter contract and are not foundation models.

Stored strategy artifacts include parameters, seed, training/configuration/source
hashes, learned objects, and development-only history. Extension helper source
and family settings are fingerprinted. Earnings-aware artifacts also fingerprint
their calendar. None are independently validated or approved for monitoring.

## Engineering validation

Run with the project virtual environment:

```powershell
.\.venv\Scripts\python.exe -m pytest tests/test_strategy_extensions.py tests/test_strategy_modules.py -q --junitxml=reports/strategy_extensions/tests.xml
```

Tests use explicitly synthetic inputs and cover all eight module interfaces,
prefix invariance and future-row perturbations, after-close timestamps, shared
execution engine, parameter boundaries, development guards, separate fold fits,
deterministic replay, serialization, training-only preprocessing, exact formulas,
point-in-time calendar gates and missing-model/provenance failures. These tests
do not establish economic usefulness or authorize monitoring.
