# V1-E ensemble research

[Actions](https://github.com/rayhewei/stock-usa-gpt/actions/workflows/v1-ensemble.yml) · [Current report](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-ensemble-state/report.md) · [Forward results](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-ensemble-state/forward.csv)

## Daily operation

GitHub runs at 09:20 Shanghai time Tuesday–Saturday with a second check at 13:20. It reads four research branches and the shared StockData cache. All four snapshots must match the latest US close. A missing branch, stale close, missing SPY, less than 90% price coverage, or late calculation after the next open blocks new issuance. A rerun reuses the first forecast set. The second check can retry unsent alerts. No upstream strategy, schedule or alert is replaced.

The job rebuilds eligible cohort signals before per-rule sampling. It is an independent reconstruction from the same data schema, not an exact copy of each engine's paper picks. Vendor revisions and differing snapshots can change signals. It excludes unadmitted, archived or failed B algorithms. It does not assume rejected experiments are live votes. B programs execute in the original WebAssembly sandbox on a separate read-only job. GitHub archives results in public branch codex/v1-ensemble-state. Only the final notification step receives Slack credentials.

## How to read the outputs

* matrix.csv lists every eligible symbol and horizon. Engine columns A/B/C/D use 1 bullish, -1 bearish, 0 abstain, 2 internal disagreement and NA unavailable. Each engine gets one vote. The category column denotes the five- or ten-session horizon. dependentC identifies C votes based solely on A/B confirmations. These are suppressed for prospective scoring. An adaptive paper forecast can have dissenting votes. Zero in an ensemble column can also mean a prior overlapping forecast is still open.
* signals.json.gz contains individual eligible rules and their current votes, including abstentions. summary.json contains input fingerprints, excluded symbols and alerts passing the evidence gates before quote verification.
* replay.csv contains every nonempty subset of A/B/C/D, split by horizon and direction. Each named group means unanimity among those members regardless of other engines. Historical replay uses unsuppressed raw votes from today's eligible cohorts and is subject to selection and survivorship bias. Development covers 2015–21, validation 2022–25 and retrospective replay January 2026 through December 16. Windows never straddle periods. Replay is never used to qualify or train the live ensemble.
* forward.csv separately scores the 15 unanimity subsets, majority among each three- and four-member set, weighted voting, logistic stacking and the adaptive selector. A missing, conflicted or abstaining member blocks the subset. The gate scores pooled predictions across tickers for a given method, direction and horizon. These are not per-stock probabilities. ledger.json.gz includes ticker-specific win counts, unresolved forecasts, pooled scores and up to 366 days of training history.
* learning.json and issued.json record the model comparison and actual paper forecasts. Scores use Bayesian smoothing of global, recent (45-day half-life), ticker and regime hit rates. Repeated directional agreement reduces duplicate weight. The regime is rising or falling based on SPY's trailing 20 sessions. The logistic stack learns separately by side and horizon. Method selection uses a chronological simulation with labels delayed until settlement. Both price barriers may be hit. Recent errors and the engines that would have succeeded are in failures.json. Independent settlement counts do not imply statistical independence.

## Qualification and notifications

Category A requires a high more than 11% above or low more than 11% below the signal close within the next five trading sessions. Category B uses 15% within ten. The ledger waits for the full window, blocks overlap per method, symbol and horizon, and suspends qualification for missing outcomes or a revised reference close differing by more than 0.1%. Missing sessions do not move deadlines.

Only an adaptive signal with at least two supporting engine votes and no unavailable engine can trigger a V1-E DM. Both the adaptive method and its supporting unanimous subset must independently exceed 90% on at least 20 completed trials over 20 different origin dates. I.e., the subset score includes historical occasions with additional supporters too. Require five or more completed observations and greater than 90% precision in each SPY regime. Previously qualified methods falling to 90% or below are retired. High requires at least 30 trials and 95%. Exceptional requires 50 and 100%. These are operational labels, not guarantees. Groups can have common evidence. No automatic trades.

The shared verification and Slack scripts check both Nasdaq and Stock Analysis, require a match within 0.1%, and send a consolidated V1-E DM with ticker, side, window, underlying price threshold, subset hit rate and count, supporting engines and adaptive record. Delivery uses a separate per-close cache receipt. Cache eviction can permit duplicate delivery. Legacy V1 research alerts remain separate.

## Local checks

Use Node 24, curl and tar. From the project root run node V1/ai-research/compiler.cjs and node --test V1/ensemble/*.test.cjs. After refreshing the four local state files and price history, run node --max-old-space-size=5400 V1/ensemble/run.cjs. Local snapshots and ledger are separate from GitHub. Local evaluation does not send notifications.
