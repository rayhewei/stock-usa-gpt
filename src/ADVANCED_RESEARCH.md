# P0 Strategy Agent upgrade

P0 means the first three requested priorities plus the infrastructure necessary
to compare them without cross-stock temporal leakage. This phase does not run
Optuna optimization, locked OOS evaluation or live monitoring.

The six original families and the eight previously added extension modules are
preserved. P0 implementations have explicit variant lookup:

```python
from src.strategies import p0_strategy_class
strategy = p0_strategy_class('event_meta_labeling')(parameters)
strategy.fit(training_features, development_end=approved_development_end)
signals = strategy.generate_signals(validation_features, history=train_and_gap)
```

`change_point` reuses the existing causal two-sided CUSUM implementation.
`selective_prediction` selects the new calibrated variant; supply aligned
training directional classes and purged `label_end` timestamps to its `fit`.
`event_meta_labeling` selects the new event variant, which generates its own
training-only labels and rejects supplied external targets. Previously fitted
legacy strategy classes and artifacts are not changed to these variants.

| P0 component | Implemented behavior |
|---|---|
| Event prediction | Causal ATR-threshold log-return CUSUM creates primary directional price events. Next-session-open hypothetical outcomes use fixed profit/adverse barriers and a fixed maximum horizon, entirely inside training. Unknown tail labels remain missing. |
| Meta-labeling | A calibrated binary random forest predicts whether the primary event reaches its training profit barrier before its adverse barrier. Reject low-confidence events. These are not probabilities of completed backtest SUCCESS. |
| Change points | Two-sided causal CUSUM, training-only location/scale, bounded drift/threshold and fixed holding period. No retrospective smoothing or exit selection. |
| Calibrated abstention | Chronological estimator/calibration split inside every outer training fold; purged overlapping labels; Platt one-vs-rest maps normalized to sum to one; confidence and probability-margin gates. |
| Architecture comparison | Universal pooled model; independent stock models; pooled model with per-stock training normalization and calibration adapters. Identical outer validation dates, earnings and execution rules. |
| Selection | Existing hard gates before the existing robustness score, plus minimum signal coverage. All component metrics and rejection reasons are recorded. |

## Preserved rules and explicit assumptions

`config/research_rules.yaml` is read, fingerprinted and never modified. Its
classification, next-session execution, corporate actions, fees, slippage, short
accounting, earnings and OOS qualification remain the existing engine's rules.
No strategy sends orders or messages. No code reads an OOS dataset or report.

`config/model_sharing.yaml` retains the supplied architecture and feature policy.
`config/advanced_research.yaml` declares the P0 phase, three fixed candidate
defaults, calibration fraction (last 25% of outer training), minimum calibration
rows, event definition and a 5% minimum non-NEUTRAL signal coverage. It does not
change `research_rules.yaml` or enable the existing Optuna search loop. Defaults
are bounded by `config/strategy_extensions.yaml`. Seed comes from the existing
strategy-search configuration. P0 is a fixed smoke comparison, not an exhaustive
search for optimal model families or parameters.

Event labels use the existing 15% success threshold as profit barrier and the
existing 8% partial threshold as the magnitude of an adverse barrier. The latter
is an explicitly declared label convention, not an engine stop-loss. Bearish
barriers use `entry/exit - 1`, not the long return formula. Labels enter at the
following open and last up to ten sessions. When both barriers are touched in
one daily bar, conservatively label failure; an opening gap has known precedence
over the intraday extremes. Censor the whole unknown label tail rather than
shorten its horizon. Training labels do not themselves apply earnings/cost
accounting and are not claims of executable profits. Every evaluated strategy
still uses the approved engine for those rules.

Event strategy exits are predeclared: a rejected event exits, an accepted opposite
event reverses, and otherwise the position expires after the fixed horizon
(including the accepted signal session). There is no exit at a future profitable
barrier touch. Missing prediction features emit NEUTRAL. Change-point holding
rules remain those in `strategies/EXTENSIONS.md`. Review these conventions before
any production approval. No monitoring artifact is modified.

Shared features are dimensionless: trailing stock return divided by daily return
standard deviation times square root of lookback; stock minus compounded SPY
return; ATR/price (`atr_percent` is a fraction, not multiplied by 100); daily
realized volatility; and sign of already-computed causal SPY 20-session momentum.
SPY is the initial cross-asset context. These are fixed causal definitions, not
feature selection using validation labels. Advanced cross-asset feature searches
remain later work.

Estimator rows must precede calibration and have label-end dates strictly before
calibration starts. Calibration rows and their label ends must stay inside outer
training. Scalers fit only estimator rows. Universal calibration pools the same
training calibration dates across stocks. Shared adapters normalize each stock
on its own estimator rows and calibrate it on its own later training rows. A
single-class calibration sample uses an explicitly flagged Laplace-smoothed
constant map instead of pretending a fitted sigmoid exists. Such diagnostics and
the trade evidence flag must be reviewed; calibration fit is not independent
proof of calibration quality.

Universal CUSUM shares pooled training mean/scale and one parameter set. Shared
CUSUM first normalizes by stock, then uses pooled normalized training moments.
It can be algebraically equivalent to independent CUSUM: the report does not
assume an adapter advantage. For forests, the shared architecture uses one pooled
forest for each predeclared candidate; adapters may choose different members of
that common candidate bank per stock using development metrics only. Universal
selection requires one candidate that passes gates on every stock.

## Synchronization and data gates

The loader accepts only hashed artifacts below `data/development/{symbol}` with
PASS, clean-split, historical point-in-time earnings and exact-engine approvals.
Each stock's original chronological 60% boundary is verified before joining
dates. The intersection is never split again. Consequently the earliest stock's
locked start also caps shared learning; later development observations from
other stocks are discarded. Each expanding fold shares exact training,
embargo and validation sessions across stocks. Every stock's training information
availability must precede the earliest validation decision in any stock.
Missing sessions, invalid prices, unverifiable earnings or unapproved development
inputs fail before candidate evaluation.

Metadata preflight inspects all five manifests before any market rows are loaded.
If one stock is missing, the comparison stops and saves per-stock gate failures,
an unevaluated comparison, an empty walk-forward report and per-stock candidate
status files. It does not populate missing prices, earnings, metrics or candidates.
The in-memory comparison API is for already approved development dictionaries;
explicitly marked synthetic fixtures are allowed only as engineering evidence.

## Run locally

```powershell
# Metadata only; exit 2 means essential input gates are blocked.
.\.venv\Scripts\python.exe scripts/run_advanced_research.py

# All automated tests, with immutable logs, JUnit and source/configuration hashes.
.\.venv\Scripts\python.exe scripts/run_research_tests.py

# Only after all five stocks' data gates pass. Supply the fresh PASS report path.
.\.venv\Scripts\python.exe scripts/run_advanced_research.py --evaluate --test-report reports/advanced_research_tests/<run>/test_report.json
```

The test runner uses the current virtualenv interpreter, never global package
installation. Evaluation verifies the full-suite PASS, JUnit checksum and exact
current hashes of Python and configuration files. A changed source/configuration
requires rerunning tests. No expensive search option is provided by this runner.

## Artifacts and interpretation

Each run creates a new directory; existing runs cannot be overwritten. A completed
comparison saves synchronized indices and timestamps, complete candidate/failed
attempt records, parameters, configuration snapshots, source and dependency
versions, training data fingerprints, calibration audits, fitted fold objects,
event-label ledgers, calibrated validation probabilities, signals, complete trade
ledgers, equity, engine metadata and per-stock/per-fold performance.

`comparison.csv` reports every completed evaluation. `experiment.json` retains
all failed evaluations with errors and tracebacks and reports pooled counts plus
equal-weight stock mean fold returns. Each fold starts in cash, with OPEN positions
marked separately at its end; returns are not a continuous deployment portfolio.
`max_drawdown` is the worst individual fold drawdown, and pooled
`max_stock_fold_drawdown` is the worst stock/fold, not a fictitious pooled portfolio
drawdown. Stock evidence is correlated: summed trade counts do not establish
independent statistical evidence. No winner is inferred from a configured preference.

`candidates/{architecture}_{symbol}.json` records either DEVELOPMENT_SELECTED or
NO_VALID_CANDIDATE. These are selection specifications with fold-artifact paths,
not frozen deployment models. P0 deliberately leaves them `frozen: false`. A
later approved stage must refit on development only, freeze exact artifacts, then
hand them to the independent Validation Agent. That agent alone evaluates locked
OOS. Historical qualification remains at least one completed trade and 100% of
completed trades SUCCESS; LOW_EVIDENCE remains a separate flag. Failed OOS periods
cannot be used for retuning. No OOS result or historical qualification is produced
by this phase.

## Later work

Adaptive mixtures, broader volatility-normalized and cross-asset research remain
outside P0; their previous experimental modules remain available but are not
evaluated here. Event-aware/news models and foundation models remain optional
later experiments. Independent multi-stock validation, production freezing and
monitoring approval are separate gates. Real five-stock conclusions require all
five approved development datasets, which this implementation does not fabricate.
