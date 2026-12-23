# V1-I chart challenger

One tournament per eligible US close. Windows uses the V1-G Python environment and GPU lock with independent storage. Run install.ps1 once. The five scheduled starts between 07:45 and 20:00 local time provide retries. PAUSE stops local training. GitHub runs its own CPU tournament after the main close workflow and keeps a separate record on codex/v1-vision-state. Never pool the two records.

## Image experiments

prepare.cjs uses the shared bar reader and calendar. Require 90% universe coverage and 60 consecutive sessions. The networks see rasterized price candles, with optional volume and five-session moving average. Each close trains an incumbent and one mutated input setting per architecture. The search spans CNN and small patch Transformer models and 5, 10, 20 and 60 sessions. Each competes with a 64-nearest-neighbor classifier on learned chart embeddings and their equal blend.

Each round samples 24,576 training windows from 2015–2023, 4,096 validation windows from 2024–2025, and 4,096 diagnostic replay windows from 2026. Sampling is with replacement. Each window and its outcome lie entirely inside one split. Minimum validation Brier loss chooses one of twelve variants per target. The best input settings per architecture seed tomorrow's mutations. Today's universe creates survivorship bias. Repeated selection can overfit validation. Only forward results count for promotion.

## Competition and safeguards

The first timely daily slate is frozen. A and B require the specified direction. C counts either barrier. Scores are ranking inputs, not calibrated probabilities. The standalone model ranks all eligible tickers, matching the number of distinct monitor candidates in each category or taking five when the monitor has none. The fusion arm ranks the monitor's active candidates at matching closes, keeping the upper half and dropping boundary ties. The monitor is the combined reference, not a separate contest against every agent.

For each category compare fusion precision with all matched monitor candidates on identical dates. Use nonoverlapping blocks, equally weight the dates, and retain a separate pooled precision check. A mixture of four fixed bets on per-block precision differences tracks evidence against nonpositive conditional mean gain. Its interpretation relies on the conditional null and timely records. No independence assumption across tickers on the same day. Require e-value at least 60, at least 20 blocks and 50 selected outcomes, no missing outcomes, precision strictly above 90%, positive pooled gain, and mean gain at least two percentage points. Recheck every close. Only this adaptive policy can earn confirmation rights. Individual models and the standalone arm cannot authorize alerts.

Windows also compares the locked vision ranking against V1-A through V1-F public paper ledgers and the local adaptive V1-G ledger. Each scheduled start retries late peers until the next open. A peer gets a separate matched-count contest per category, using distinct calls with an identical origin close and an equal number of top vision calls. Category C ignores the side. See work/peers.json for matched counts and outcomes. Missing peers and differing closes are excluded. These diagnostic comparisons cannot grant promotion.

The monitor checks the prior cloud report. Once any category passes, it runs the tournament before Slack and recomputes eligibility. Only already approved, quote-verified, same-close matching alerts can receive a V1-I confirmation. Failure leaves existing alerts alone. The independent follow-up job skips an already frozen slate. No order execution.

work/report.json contains current picks and paired measurements. work/ledger.json.gz contains the forward record. work/scores.json contains the current tournament, in A up, A down, B up, B down, C either order after close. work/experiment.json stores next-round input settings. Keep the ledger across upgrades and use a separate contest for policy changes.
