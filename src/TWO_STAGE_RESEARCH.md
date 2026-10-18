# Two-stage research implementation

The controlling architecture is **one Master Agent → two research stages per
stock → controlled invention → fair comparison → frozen strategy → independent
OOS validation → explicitly approved monitoring**. Six roles remain logical
responsibilities under the one orchestrator.

`config/research_architecture.yaml` predeclares the incremental-value rule before
selection is opened. Stage 2 is not restricted to six or fourteen family names;
its execution remains restricted to the reviewed causal expression runtime.
Adding a genuinely new runtime primitive requires implementation and fresh tests
before research, rather than generated code changing an evaluator mid-run.

Stage 2 can win only against an actually executed Stage 1 comparator and with
strictly greater selection-period net return. If the baseline is eligible, its
complexity-penalized robustness score must also be exceeded. Individual metric
deltas remain visible. A research-rejected executable baseline can be frozen for
comparison but cannot bypass its research failures to win. If no comparator
executed, incremental value remains unestablished and Stage 2 cannot win.

Winners are selected separately per stock. Cross-stock finalist substitution is
rejected. Shared patterns are hypotheses about transferability, not evidence of
it. Selection improvement is development evidence; independent OOS results,
subsequent live-forward observations, and monitoring approval remain distinct.
No new search or validation result follows merely from adopting this architecture.

The user-supplied `config/two_stage_research.yaml` and
`agents/TWO_STAGE_AGENT_PROMPT.md` are preserved. The runner implements their
schema through `src/two_stage_data.py`; `research_rules.yaml` remains unchanged.

## Configuration compatibility

Run `.venv/Scripts/python.exe -m src.two_stage_configuration` to read and
fingerprint both files and the original rules, reject duplicate YAML keys and
contradictory split/permission settings, check the configured Python entrypoint,
and save a versioned report. No prices are opened by this audit.

The current files are a valid specification with three precedence warnings:

- Their upper trial limits exceed the original 20-trial research cap. The effective
  total remains 20: ten Stage 1 trials and ten Stage 2 trials. Per-family/program
  limits remain ceilings, not promises that all upper limits will be used.
- The companion's five-trade low-evidence threshold does not replace the original
  30-trade LOW_EVIDENCE rule. The existing five-trade development minimum also
  remains separate from statistical confidence.
- The original research-rules seed takes precedence over companion seed 42.

These precedence choices are explicit and recorded; neither file is rewritten.
Other runtime safety defaults absent from the companion are recorded in the
normalized policy: 30 minutes per stage across resumptions, 40 expression nodes,
depth eight, rolling windows at most 200 sessions, five-session discovery outcomes,
five matched observations, 5% minimum signal coverage, and a 32-tree/depth-three
probability model for invented programs. Holding candidates are the supplied
20/60/120 exchange trading sessions. These are documented engineering conventions,
not optimized exits, and require review before production monitoring approval.

## Data boundaries and existing blockers

The original first 60% development and final 40% OOS boundaries stay fixed. Within
development, the first floor(75% of development count) defines the discovery
allocation, and the remaining 25% is reserved selection. The last configured
embargo sessions of the discovery allocation are context only, not research.
For 650 original observations: development 390, research 287, embargo five,
selection 98, OOS 260. The selection start remains the 75% boundary; no split is
recomputed from already-development observations.

Research requires existing role/data/feature/backtest and clean-holdout gates,
plus a Data-role prepared `data/two_stage/{symbol}/manifest.json`. It must have:

```json
{
  "status": "PASS",
  "symbol": "AA",
  "scope": "two_stage_development",
  "clean_split_approved": true,
  "selection_clean_approved": true,
  "selection_previously_used": false,
  "earnings_point_in_time_verified": true
}
```

Additional required metadata: original total count, development start/end,
research end, selection start, original locked OOS start, exact `partition_plan`,
and `engine_sha256` for backtest/earnings/performance source. `artifacts.research`
and `artifacts.selection` map bars/features/earnings to relative `path` and
`sha256`. Files must live strictly under `data/two_stage/{symbol}/{partition}`.
Selection also contains `context_features` covering prior research and embargo
sessions. All timestamps/indices/adjustment and PIT-earnings checks still apply.

This upgrade does not declare old data clean or manufacture approval manifests.
Previously researched development rows cannot become a fresh selection holdout.
AA's existing failed data and legacy-contamination gates still block execution;
AAL's previously explored full development period also needs a separate clean
reservation review before two-stage use.

## Stage 1

Benchmark the six supplied existing families with chronological research-only
walk-forward folds. Optuna SQLite studies retain COMPLETE, PRUNED and FAIL trials,
parameters and reasons; interrupted RUNNING trials are failed, not re-executed
under the same ID. Source/data/configuration contracts prevent incompatible
resumption. Per-stage elapsed trial time is deducted on resumption. Workers have
hard timeouts. Family coverage and all rejected configurations remain visible.

Each actual trial saves fold models, signals, complete ledgers/equity, costs,
regime metrics, unsuccessful completed trades (PARTIAL/FAILURE), and performance.
OPEN is accounted for separately. Calibrated models receive post-signal Brier,
log-loss and calibration-error diagnostics on matured evaluation labels; those
labels never enter live signals or refitting. Existing hard gates precede scoring.

## Stage 2

Catalog generation sees only the first research fold's initial training prefix,
not all research validation rows, selection or OOS. Methods include:

1. Exact z-normalized matrix-profile self-join motifs with trivial-match exclusion.
2. Return-shock anomalies.
3. Causal trailing-mean change points.
4. Unsupervised KMeans regime prototypes.
5. Temporal sign-sequence mining.
6. Symbolic arithmetic/normalization feature invention.
7. Cross-variable correlations and lagged market relationships.
8. Fold-local probability predictions, with inner chronological training for
   catalog measurement and fresh fitting in each research fold.
9. Actual LLM proposal handoff.
10. Constrained grammar synthesis combining invented conditions and risk filters.

Each measurable observation records frequency, subsequent next-open-to-forward-
close return distribution, market-regime/volatility-matched control distribution,
actual event/control dates and outcomes, falsifiable hypothesis and rejection
criteria. Unknown outcome tails are excluded. Controls overlapping pattern label
windows are excluded. Exploratory Welch tests and Benjamini-Hochberg q-values are
recorded with dependence caveats: overlapping returns and multiple attempts are
not independent evidence or causal proof. Insufficient controls are reported, not
replaced by invented controls. All proposed/rejected patterns are preserved.

Hypothesis, compiled-program, refinement and outer trial budgets all apply.
Refinements use only the predeclared holding candidates, never retrospective
profit-maximizing exits. Unselected hypotheses get explicit budget/evidence
dispositions. There is no fixed family-name restriction on invented programs.

## LLM handoff

No external model credentials or provider connection are fabricated. Without an
actual response, the run saves `stage2_pattern_catalog.json` and stops with
WAITING_FOR_LLM_PROPOSALS. The orchestrating LLM can inspect this research-only
catalog and create a local response. Required JSON keys are `catalog_sha256`
(exact catalog request hash), `provider`, `model`, UTC `created_at`, and `proposals`.
Each proposal has `observation`, `hypothesis`, `falsifier` and a bounded `program`.
Preserve the actual response file and supply it using `--llm-response` on resume.
Statistics are recomputed by Python, never accepted from LLM prose. Provenance
fields identify the submitted response; they do not independently authenticate
the claimed model/provider. Tests explicitly mark simulated responses synthetic.

## Generated strategy compiler

`src/strategy_program.py` implements the approved `FoldStrategy` interface. It
accepts JSON expressions, not Python. Operators are approved feature/constant,
bounded positive lag, rolling mean/std/correlation, arithmetic, comparisons,
boolean combinations, motif/prototype distance and fold-local probability.
Unknown fields, future features, negative lags, code/imports, rule overrides,
nonfinite constants and excessive depth/complexity are rejected.

Each program explicitly specifies bullish, bearish, exit, target/event mode and
maximum holding sessions. Event mode holds between entries until the fixed
limit, an explicit exit or reversal. Target mode becomes NEUTRAL when no entry
condition holds. Conflicts and undefined inputs become NEUTRAL. All execution,
earnings, costs, short accounting, actions and 15%/8% classification stay in the
existing approved engine. No compiler rule can change those settings.

## Frozen competition and independent OOS

Both stages must finish and the actual LLM handoff must complete. At most one
eligible finalist per stage is fitted on research only and frozen, with exact
model/source/configuration/data/environment identifiers. A durable per-symbol
selection receipt is claimed before any selection bytes are opened. The loader
requires that receipt to match the finalist registry. Changing output folders
does not reset it; crashes consume selection too, pending independent review.

Evaluate finalists on identical reserved dates without refitting. Research-fold
consistency and actual selection-period success/count/net/cost/drawdown/coverage/
complexity/regime/uncertainty metrics remain separately identified. Existing hard
requirements precede ranking. Freeze the unchanged winning finalist, or report
NO_QUALIFIED_CANDIDATE. Selection results are not returned to generators; future
research against a consumed reservation is refused.

`src.two_stage_validate` is a separate Validation process. It checks exact frozen
source, model and environment identifiers, accepts only an approved
`data/locked_oos/{symbol}/manifest.json` with status PASS, scope locked_oos,
clean_oos_approved true and original OOS counts/dates, and consumes its own global
receipt before data access. Its bars/features/earnings/context artifacts must be
hashed and confined to that locked folder. It extends only the in-memory allowed
evaluation date boundary, not learned parameters, original files or exit rules.
It checks prefix invariance and independently recomputes execution timing,
split/dividend accounting, slippage/fees, short borrow accrual, net P&L, terminal
equity and drawdown. Earnings rules remain enforced by the approved engine and
its existing automated boundary tests. No optimization is imported or invoked.

Validation reports engineering PASS separately from HISTORICAL_QUALIFIED versus
NOT_QUALIFIED. Qualification requires at least one completed trade and every
completed trade SUCCESS; LOW_EVIDENCE remains separate. OOS evaluation is single-
use, with no retuning or replacement. No-candidate or blocked runs leave OOS
unopened. No workflow activates monitoring, sends Slack messages or places orders.

## Commands

```powershell
.\.venv\Scripts\python.exe -m src.two_stage_configuration
.\.venv\Scripts\python.exe scripts/run_research_tests.py
.\.venv\Scripts\python.exe -m src.two_stage_pipeline --symbol AA --test-report reports/advanced_research_tests/<run>/test_report.json --validate
# Resume only before selection consumption, with unchanged sources/configuration:
.\.venv\Scripts\python.exe -m src.two_stage_pipeline --symbol AA --output reports/two_stage/AA/<run> --resume --llm-response reports/<actual-response>.json --test-report reports/advanced_research_tests/<run>/test_report.json --validate
```

Use the existing project virtual environment. CI can create its own venv, install
the pinned requirements, run the same full-suite test command and upload the
versioned reports. Real research additionally requires explicitly provisioned
approved data and persistent study/holdout receipts; a fresh CI checkout cannot
reset consumed holdouts or simulate provider access. No GitHub job is claimed to
have run by creating these files.

Start AA only. A source-matched AA engineering-acceptance receipt is emitted only
after a complete actual-data research pipeline, including independent engineering
validation for any selected winner, or a valid no-candidate rejection path.
Blocked/pending runs cannot authorize expansion. Remaining symbols use the same
CLI after that gate and their own Data/Feature/split approvals.
