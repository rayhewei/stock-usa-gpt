# Persistent development search

`src/strategy_search.py` uses the current six `src/strategies/` classes and the
unchanged backtesting engine. Importing this module does not run research.
The legacy runner is retained in `strategy_search_legacy.py` solely for its pinned
historical regression tests; the CLI uses the new runner.

AA defaults to the five-year historical development route. Use
`python -m src.historical_research --symbol AA --test-report <fresh full-suite
report>`, or `scripts/run_strategy_search.py --symbol AA --test-report <report>`.
The approved package is isolated under data/historical_development/AA. Its exact
first-60% dates, source/engine hashes and Data/Features approvals are verified.
Reuse of old development data is permitted for development research, with no
claim that exposed selection/OOS periods are clean. This permission cannot
authorize independent validation or monitoring. The clean-development manifest
route described below remains separately available with --dataset-scope
clean_development and its original approval prerequisites.

Run tests first with the project's virtual environment:

```powershell
.venv\Scripts\python.exe -m pytest -q
.venv\Scripts\python.exe scripts/run_strategy_search.py --check-config
```

After configuration, clean development split, data, feature and backtest gates
are approved, execution is:

```powershell
.venv\Scripts\python.exe scripts/run_strategy_search.py --symbol AA --development-manifest data/development/AA/manifest.json --output reports/strategy_search/AA_persistent
```

The manifest must be PASS/development_only, contain exact current engine source
hash approval, clean-split and point-in-time earnings approval, development_end,
locked_oos_start, and bars/features/earnings artifact paths and hashes. All paths
must be confined to data/development/AA. The files must be isolated development
artifacts, not full datasets; this runner never reads or splits full/OOS data.
Feature frames use the price context and timestamps required by the family API.
Approval assertions are logical controls, not an OS-level isolation sandbox.
The approved manifest must additionally contain `total_session_count`, obtained
by the Data Agent from the original chronological dataset. The runner verifies
that the isolated file has exactly floor(total_session_count multiplied by the
development_fraction in research_rules.yaml) rows and ends on development_end.
This is metadata verification and does not read locked OOS sessions or prices.
Missing provenance blocks execution; the engine never guesses a total row count.

## Assumptions and scoring

Each expanding fold trains on preceding development observations, leaves the
research-rule embargo as unfitted historical context, then validates the next
chronological block. The first half of development initializes training; the
remaining half is split into configured validation folds. Learned selectors,
scalers and models are fitted afresh in every fold. Training-only five-session
forward direction labels have unknown tails purged. Label sign classification
does not replace the engine's 15%/8% trade classification. Models use the search
seed plus fold number. No open trade counts as completed.
Each validation fold starts flat with the research-rule initial capital. A final
position remains OPEN and is marked at the fold's final close by the existing
engine; it is not carried across folds. Fold net returns include that mark while
directional success and mean directional returns use completed trades only.

Hard requirements are checked BEFORE a score is computed. Current development
defaults require at least five completed validation trades, positive mean net
return, two active folds, two positive-return folds, drawdown no larger than 25%,
complexity no larger than 10,000, at least two represented market regimes, at
least one completed trade per represented regime, and 67% regime coverage.
Unknown entry regimes reject the candidate. These editable defaults live in
`selection` in strategy_search.yaml and are not calibrated statistical guarantees.
Even passing candidates below the research-rule evidence threshold retain
LOW_EVIDENCE. Invalid metrics fail; valid but insufficient candidates are pruned.
Neither a high SUCCESS rate nor high profits override a failed requirement.

Survivor score = mean net portfolio return + .25 * completed SUCCESS rate + .25
* mean completed directional return - maximum absolute fold drawdown - standard
deviation of fold net returns + .10 * min(1, completed trades / (2 * minimum trades))
- .01 * log(1 + complexity) + .10 * market regime coverage. Complexity penalty
remains conditional on configuration. Each weight is configurable, validated,
and frozen in the resume contract. Each contribution is saved separately.
Costs already reduce net portfolio return and are also reported separately.
Complexity uses fitted tree node counts or serialized rule length plus learned
feature count; these are explicit cross-family proxies, not statistical bounds.
The label horizon remains a fixed versioned engine constant in the contract.

Market regimes use the sign of the existing causal SPY 20-session momentum
feature: MARKET_UP, MARKET_DOWN, MARKET_FLAT (exactly zero), or UNKNOWN during
unavailable history. No scaler or regime thresholds are fitted to validation or
OOS. Each completed trade is assigned the regime at its ENTRY SIGNAL timestamp,
never its exit or the next opening timestamp. Coverage is the fraction of regimes
observed during validation with the configured minimum completed trade count.
Both the number available and number covered are reported; a single-regime
sample cannot pass merely by reporting 100% coverage of one observed regime.
Per-regime counts, SUCCESS rate, directional returns, net P&L and available
sessions are preserved, including losing and uncovered regimes. This coarse
momentum proxy does not measure every possible market condition.

Zero completed trades or invalid candidates fail. Other nonqualifying candidates
are PRUNED with metrics and rejection reasons retained and NULL scores. The
coordinator recomputes eligibility instead of trusting an evaluator's assertion.
`AA_development_metrics.csv` exposes individual metrics, contributions and rejection
reasons as columns. No composite reward is calculated for a rejected candidate.
The summary's separate locked_oos_qualification section remains NOT_EVALUATED.
The unchanged locked-OOS rule still requires every completed trade to be SUCCESS
and at least one completed trade, with LOW_EVIDENCE reported independently.

Every evaluated candidate also saves `walk_forward_report.json`, including failed
and rejected candidates. It records the verified split, exact zero-based half-open
position bounds, every training/gap/validation session and its exchange open,
close, data-availability and signal timestamps, purged forward-label positions,
actual learned-fit sessions and seeds, execution/earnings rule fingerprints,
engine metadata, all completed trades and OPEN positions, and fold/aggregate
performance. The initial search evidence flag is INSUFFICIENT_EVIDENCE below
the configured five completed validation trades; it is separate from the larger
research-rule statistical evidence threshold. At 390 isolated development rows,
the fold positions are training [0,190), validation [195,260); training [0,255),
validation [260,325); and training [0,320), validation [325,390), with five gap
sessions each. Gaps remain historical indicator context but never training rows.
Forward labels are formed separately in each training slice; the last five
unknown label rows are excluded from learned preprocessing and supervised fits.
The research-rule fold count is authoritative and conflicting search config fails.
The stricter research_rules.development.maximum_trials (currently 20) limits
TOTAL attempts, including failures and interrupted trials, even though the search
configuration allows 30 per family. Families receive attempts in round-robin
order. This interpretation avoids silently overriding the research cap.

## Resume and audit

Every enabled family has a named persistent Optuna study in studies.sqlite3.
Each trial saves its parameters, seeds, metrics, failure traceback, plus each
fold's model, parameters, signal history, ledger, equity and summary. Failed
folds retain any artifacts already written. Trial CSV/JSON exports can be
regenerated from the database on resume, even after interruption between tell
and export. The execution log records terminal/interrupt states.

An OS lock allows only one runner per output directory. Once the prior process
exits, stale RUNNING trials are marked FAIL with an interruption reason and keep
their trial IDs. Completed trials are never rerun. Resuming never increases the
configured attempt budget. TPE is reconstructed per trial using a seed derived
from the base seed, family and persistent trial number; identical history yields
identical next parameters. Production evaluations run in a spawned process and
are terminated if the family's remaining cumulative runtime expires. Interrupted
duration includes time until recovery, a conservative budget choice.

Resumption requires identical configuration, research rules, data manifest and
source hashes and installed dependency versions. Changed inputs require a new output directory. Selection summaries
identify eligible development candidates; this engine does not automatically
approve, freeze, evaluate OOS or activate monitoring.

For GitHub Actions, restore the ENTIRE output directory (including SQLite,
contract and trial artifacts) from the prior run before invocation and upload it
with `if: always()` afterward. Use a concurrency group for the AA study and exact
locked dependencies. GitHub-hosted runners do not preserve local disks between
jobs: without restoring this directory a run cannot resume. No workflow is
published or GitHub writes performed by this implementation.
