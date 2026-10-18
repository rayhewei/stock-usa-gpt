# Bayesian two-stage research

The Master CLI defaults to `clean_two_stage`. Every stock has its own data manifest, studies, budget ledger, finalists and eventual frozen winner. Existing Data/Features approvals, original protected OOS boundaries and the untouched reserved-development-selection gate remain mandatory. Historical research already performed does not become untouched evidence. No expensive market search is started by installing this upgrade.

## Limits and selection

| Resource, per stock | Limit |
|---|---:|
| Stage 1 candidate evaluations | 400 |
| Stage 2 candidate evaluations | 1,200 |
| Stage 1 active runtime | 120 minutes |
| Stage 2 active runtime, including discovery/refinement | 360 minutes |
| Combined active runtime | 480 minutes |
| Unattended external API calls | 0 |
| External API spend reserved | USD 0.00 |

One candidate evaluation is one Optuna objective evaluated over three development-only chronological folds. Thus 1,600 candidate evaluations can involve up to 4,800 fold backtests, plus the separately reserved final competition. Failed/interrupted attempts consume reservations. Limits are upper bounds, not promised completed work. The persistent ledger at `data/research_budgets/{symbol}/ledger.sqlite3` is shared across stages and output directories. Changing its limits requires an explicit migration; never delete it to restart a budget. Unknown interrupted runtime is charged conservatively through recovery; completed runs do not charge idle time between invocations. API costs use exact-decimal reservations, not claimed invoices. No external API execution gateway is enabled. These limits cannot account for interactive tool/provider spending outside this Python pipeline.

Research-rule classification (15%/8%/OPEN), next-session-open execution, earnings, costs, short-sale accounting and 60/40 boundary are unchanged. New dedicated two-stage ceilings coexist with the original 20-attempt legacy runner limit.

Hard gates precede finalist ranking: completed trades, positive net performance, drawdown, multiple positive folds, regime coverage, complexity and at least 5% active-signal coverage. Sparse zero-trade candidates cannot win. Valid but rejected trials supply penalized diagnostics to BO so the sampler can learn from weak results. Invalid programs/execution failures receive FAIL and retain their explanations. Eligible finalists use the existing robustness score; success counts, net returns, trade counts, drawdown, consistency, coverage, complexity, regimes and uncertainty remain separate metrics.

## Stage 1 and Stage 2

Stage 1 creates a separate persistent TPE study per established family, allocates attempts in round-robin order and preserves failed experiments. Its existing family bounds come from `config/strategy_search.yaml`.

Stage 2 uses research-prefix motifs, anomalies, transitions, regimes, sequences, symbolic features, cross-variable relationships and probabilistic patterns. Strategy hypotheses are executable declarative programs, not a list of six or fourteen permitted families. The bounded compiler supports combinations of causal expressions and explicit entry, exit, maximum holding and NEUTRAL behavior. Generated programs cannot execute Python, import libraries, change evaluation code or load external files.

Every accepted hypothesis needs an observation, falsifiable proposition and rejection condition. The compiler derives bounded thresholds/windows/holding/mode parameters, or accepts a validated explicit conditional space targeting existing scalar nodes. Conditions refer only to earlier categorical parameters. Expressions are canonicalized to deduplicate structural equivalents (including commutative ordering and reversed comparisons); alias proposals and compatible bound unions are retained. This is conservative structural equivalence, not a claim to solve arbitrary mathematical program equivalence.

Each unique structure receives its own TPE study. Model/scaler fitting remains inside each fold. Every ten trials, actual research-only diagnostics are returned to the controlled Agent. It can propose a new temporal/risk expression or reject/refine the hypothesis within the shared caps. The callback interface also accepts a separately implemented trusted research Agent; responses must still compile through the restricted program schema. At most two refinement rounds, thirty hypotheses and sixty compiled structures are allowed by the initial policy. All aliases, invalid specifications, failures and feedback remain auditable. Refinements are research experiments; no selection or OOS outcomes are supplied to them.

LLM proposals are optional by default, so autonomous local discovery does not block on a paid API. A supplied response must reference the exact catalog hash and identify its provider/model/time. Its statistics are independently measured rather than trusted. `OPTIONAL_NOT_CONNECTED` means no LLM request occurred. The default controlled Agent is a bounded local diagnostic policy, not an unrecorded LLM service.

TPE begins with ten startup trials and learns from each structure's study history. Sampler seeds are deterministic functions of the research seed, study structure and persistent trial number. Resume requires identical code, configuration, data/catalog and dependency versions. Interrupted RUNNING trials become failed records and are never rerun under their old IDs.

Optional GP applies only to explicitly justified unconditional continuous spaces with at most five dimensions. A hypothesis may request `optimizer: gp` and `optimizer_justification`; its `parameter_space` must contain only validated floats. Optuna's GP backend needs optional PyTorch, which is not installed by this upgrade. Unsupported GP proposals are rejected with a dependency or space explanation; no silent optimizer substitution occurs. Stage 1 always starts with TPE.

Justified multi-objective TPE can optimize net return, drawdown, fold instability and complexity separately. Set `multi_objective: true` and supply `multi_objective_justification`. It saves the eligible Pareto front; the predeclared robustness score chooses among that front before the untouched final competition. A one-trade 100% SUCCESS rate is never the sole optimization reward.

## Commands and artifacts

Use the project virtual environment:

```powershell
.venv\Scripts\python.exe scripts/run_research_tests.py
.venv\Scripts\python.exe -m src.two_stage_pipeline --symbol AA --test-report reports/advanced_research_tests/<run>/test_report.json
# Restore the same run directory and its SQLite files when resuming:
.venv\Scripts\python.exe -m src.two_stage_pipeline --symbol AA --test-report reports/advanced_research_tests/<run>/test_report.json --output reports/two_stage/AA/<run> --resume
```

AA-first engineering acceptance and every stock's independent data gates remain enforced. The old historical path is explicitly selectable with `--mode historical_development`; it is not a substitute for an untouched two-stage partition.

Each stage saves `study.sqlite3`, `contract.json`, `strategy_registry.json`, `all_trials.json`, a flattened `leaderboard.csv`, `regime_report.json`, `hypothesis_dispositions.json`, `resource_report.json` and `stage_summary.json`. Each trial saves its executable specification, parameter space, diagnostics/failure and actual fold signals, trades, equity, model and walk-forward audit. Stage 2 also saves numbered Agent feedback/responses and, when enabled, `pareto_front.json`. The common pipeline saves the pattern catalog, hypothesis history, frozen finalists, comparison report and frozen winner or rejection reason. Trial IDs are reservations, so missing artifacts after a hard crash are reported as interrupted work, not completed backtests.

In GitHub Actions, restore both the entire run directory and the separate private stock budget ledger before resumption; use one stock/job at a time and upload artifacts with `if: always()`. Missing private data must remain a gate failure. The existing CI workflows run synthetic engineering tests; they do not run paid APIs, large searches or monitoring. Do not publish licensed data, model artifacts or provider credentials in source commits.

## Independent prospective evaluation

Only after the reserved competition selects an unchanged frozen winner:

```powershell
.venv\Scripts\python.exe -m src.prospective_validation --folder data/prospective_evaluation/AA/<cohort> --register-winner reports/two_stage/AA/<run>/winner.json --first-session YYYY-MM-DD
```

Registration must occur after freezing and before that session opens. The Data role then collects genuine new daily bars and preserves source responses. Its PASS manifest has scope `new_prospective_evaluation`, `point_in_time_approved: true`, hashed `bars`, `features`, `earnings` and `context_features` artifacts, and exactly one `capture_receipts` entry per evaluation session. A receipt includes `session`, `observed_at`, `provider: yahoo_chart`, a confined raw response `path`, and `sha256`. It must be captured after the session close and before the following trading-session open. The validator reconciles raw provider OHLCV against the evaluation bars; retrospectively fetched snapshots cannot satisfy this temporal contract. Future providers need explicit adapters.

For prospective evaluation, `bars.available_at` must be at or after the actual capture time, and `features.signal_timestamp_utc` must be later than that availability. A signal cannot be backdated to the market close or to an assumed vendor delay when its capture arrived later. The historical close-plus-one-hour research assumption is insufficient for this prospective receipt check unless the real capture arrived by that declared time.

```powershell
.venv\Scripts\python.exe -m src.prospective_validation --folder data/prospective_evaluation/AA/<cohort> --output reports/prospective_validation/AA/<run>
```

The independent process consumes a single-use receipt before reading evaluation data, checks source/environment/model hashes, forbids fitting, verifies signal prefix invariance and independently reconciles trade accounting. Completed SUCCESS trades must equal all completed trades, with at least one completed trade, for the historical filter; OPEN and LOW_EVIDENCE remain separate. Failure is preserved and cannot lead to retuning against that cohort. New Bayesian winners are explicitly rejected by the historical OOS evaluator. No command automatically approves monitoring, sends Slack messages or places brokerage orders.

The shared filesystem and logical roles are procedural controls, not an OS security boundary. Immutable independent storage and trusted capture timestamps remain operational requirements for production evidence.
