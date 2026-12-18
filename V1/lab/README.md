# Autonomous V1 research

[Daily job](https://github.com/rayhewei/stock-usa-gpt/actions/workflows/v1-research.yml) · [Latest research](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-research-state/report.md)

The research job runs every four hours at 03:05, 07:05, 11:05, 15:05, 19:05 and 23:05 Shanghai time, including weekends. It also starts on changes to this folder or workflow and supports manual runs. The existing close monitor, Windows schedule and Slack routing operate independently. Research does not use model API credentials, send messages, or place trades.

## Daily cycle

1. Restore the monitor's StockData cache into a separate GitHub runner. Refresh using V1 data tools and validate current histories. Stop if coverage drops below 90%. The local runner reads shared StockData without writing prices.
2. Generate 96 candidates using seeded variation, crossover, confirmation, momentum and reversal rules. Each evaluates all three categories. Include up to four historically strong parents per category plus the best active forward performer per category after ten distinct completed origin dates. Exclude retired parents.
3. Test 2015–21 development and 2022–25 validation separately. Require 100 and 50 trials respectively. Rank by the smaller Wilson lower score in those windows. This is a ranking heuristic because observations are correlated. Windows cannot cross period boundaries. Freeze Jan 1–Dec 16 2026 as a descriptive replay. It has already been examined and is excluded from ranking. Repeated search can overfit both historical periods.
4. Start three rules per category. Add up to one new rule per category each trading session and rotate unqualified cohorts after eight weeks. Keep qualified rules on the paper shortlist. Choose at most three symbols per rule and category per day by deterministic hash. Persist picks before the next session opens. Keep the first paper slate frozen on repeated closes, vary the search seed every four hours and block overlapping predictions in the same rule, ticker and category.
5. Evaluate only after all five or ten sessions have elapsed. A requires a move beyond 11% in five sessions and B beyond 15% in ten, both in the predicted direction. C requires an intraday move strictly beyond 15% from the signal close in either direction within five sessions. Its direction is a hint. An older same-close ledger can add C once before the next open. Missing observations or a material origin price revision suspend scoring. Separate opposite moves from misses below the target. Record first hit, excursions and shortfall.
6. Qualification requires more than 90% hits across at least 20 completed predictions on 20 distinct origin dates with no overdue missing windows. Retire a previously qualified rule at or below 90%. This is an experimental research ranking. No live alert rules are overwritten. A hit does not measure option profitability.

## Operation and recovery

The branch codex/v1-research-state stores the ledger in state.json, full candidate definitions and trial counts in candidates.json, failures.json and report.md. Each successful generation creates a new commit and a 30-day Actions artifact. The ledger is independent of the price cache. The job uses repository contents write permission to append research commits without force pushes. Only main runs research. A failed state push leaves the previous generation in place. Inspect the workflow log and rerun before the next session opens. Do not delete the state branch unless intentionally restarting the experiment.

Local simulation from the project root uses Node 24. Run node --test V1/lab/*.test.cjs then node V1/lab/run.cjs after prices have been refreshed. Local output stays under V1/lab/output and does not control GitHub. The two ledgers may diverge with data revisions. GitHub is authoritative for the scheduled experiment.
