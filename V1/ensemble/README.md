# V1-E ensemble research

[Actions](https://github.com/rayhewei/stock-usa-gpt/actions/workflows/v1-ensemble.yml) · [Current report](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-ensemble-state/report.md) · [Forward results](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-ensemble-state/forward.csv)

## Daily operation

GitHub runs at 09:20 Shanghai time Tuesday–Saturday with a second check at 13:20. It reads four research branches and the shared StockData cache. All four snapshots must match the latest US close. A missing branch, stale close, missing SPY, less than 90% price coverage, or late calculation after the next open blocks new issuance. A rerun preserves the first forecast set. If Category C was pending, the job can append C once before the next open when all four current ledgers mark C as issued. The second check can retry unsent alerts. No upstream strategy, schedule or alert is replaced.

The job rebuilds eligible cohort signals before per-rule sampling. It is an independent reconstruction from the same data schema, not an exact copy of each engine's paper picks. Vendor revisions and differing snapshots can change signals. It excludes unadmitted, archived or failed B algorithms. It does not assume rejected experiments are live votes. B programs execute in the original WebAssembly sandbox on a separate read-only job. GitHub archives results in public branch codex/v1-ensemble-state. Only the final notification step receives Slack credentials.

## How to read the outputs

* matrix.csv lists every eligible symbol and category. Engine columns A/B/C/D use 1 bullish, -1 bearish, 0 abstain, 2 internal disagreement and NA unavailable. Each engine gets one vote. The category column denotes the five- or ten-session horizon. dependentC identifies C votes based solely on A/B confirmations. These are suppressed for prospective scoring. An adaptive paper forecast can have dissenting votes. Zero in an ensemble column can also mean a prior overlapping forecast is still open.
* signals.json.gz contains individual eligible rules and their current votes, including abstentions. summary.json contains input fingerprints, excluded symbols and alerts passing the evidence gates before quote verification.
* replay.csv contains every nonempty subset of A/B/C/D, split by category and direction. Each named group means unanimity among those members regardless of other engines. Historical replay uses unsuppressed raw votes from today's eligible cohorts and is subject to selection and survivorship bias. Development covers 2015–21, validation 2022–25 and retrospective replay January 2026 through December 16. Windows never straddle periods. Replay is never used to qualify or train the live ensemble.
* forward.csv compares 15 unanimous subsets, majority votes, weighted votes, logistic stacking and the adaptive selector across the market. These pooled results are for research. A method can qualify on an individual ticker even when the pooled results are poor, incomplete or retired. ledger.json.gz stores separate ticker records, unresolved forecasts, pooled results and up to 366 days of training history.
* learning.json shows the market-wide model comparison. issued.json records each ticker’s actual weights, selected voting method and paper forecasts. Live weighting, logistic stacking and model selection learn from settled outcomes for that ticker and category alone. A new symbol starts with neutral weights. Results use Bayesian smoothing, recent performance with a 45-day half-life and the SPY trend over 20 sessions. Repeated agreement reduces duplicate weight. Training uses labels only after settlement. Both price barriers can be hit. See failures.json for recent errors.

## Qualification and notifications

Category A requires a high more than 11% above or low more than 11% below the signal close within the next five trading sessions. Category B uses 15% within ten. A and B score the predicted side. Category C scores a high strictly above 115% or a low strictly below 85% of the close within five sessions. The direction remains a hint for grouping and reporting. C uses the first of V1-B’s two outputs per bar. The ledger waits for the full window, blocks overlap per method, symbol and category, and suspends qualification for missing outcomes or a revised reference close differing by more than 0.1%. Missing sessions do not move deadlines.

Apply the [ticker policy](../ticker-policy.txt) separately to every method, ticker, category and direction. A single engine, an engine combination or a trained selector can qualify independently when it issues a forecast. Only the participating engines must provide the inputs for that method. Additional qualifying methods are optional. Report each method's own hits and completed dates. Count a ticker once per category.

For Slack delivery the supervisor checks the triggering method's frozen decision and ticker record. It must exceed 90% on at least 20 distinct completed forecast dates and exceed 90% on at least five dates in each SPY regime, with no missing outcomes. A previously qualified record retires at 90% or below. The verified close must exceed $9. Category C direction shares come from the triggering method. The other methods' performance and market-wide results cannot veto an eligible signal. Earlier forecasts stay frozen. The system never places trades.

## Local checks

Use Node 24, curl and tar. From the project root run node V1/ai-research/compiler.cjs and node --test V1/ensemble/*.test.cjs. After refreshing the four local state files and price history, run node --max-old-space-size=5400 V1/ensemble/run.cjs. Local snapshots and ledger are separate from GitHub. Local evaluation does not send notifications.
