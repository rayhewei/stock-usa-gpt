# V1-H supervisor

[Cloud health](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-h-state/report.md) · [Decision history](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-h-state/state.json) · [Monitor audit](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-h-monitor/audit.json)

GitHub requests a check every 15 minutes. Actions can delay scheduled jobs. V1-H reads A–F output dates and recent workflow status. It detects failures, stale inputs, long-running jobs, missing outcomes and price exceptions. Recovery uses only existing main-branch workflows, with a 30-minute cooldown and two dispatches per engine per US close. E and F wait for upstream snapshots. Monitor failures during delivery require review. The sender retries one explicit Slack rate limit within two minutes. It never blindly retries uncertain delivery.

Every four hours the supervisor prioritizes categories with missed targets and missing data. Ties rotate. B and D consume different priorities on the next local design cycle. A and C normally generate 96 rules and 48 sequences. After 20 aggregate settled examples below or equal to 90%, the search expands by 25%. Missing outcomes or a stalled process reduce the budget by 25%. These counts are workload heuristics, never qualification evidence. Rolling 7-day and 30-day reviews flag recurring problems for structural review. No automatic rewriting of code, creation of new agents or change to qualification criteria occurs.

## Delivery policy

The standard monitor checks the ticker, method, direction and category together. It requires at least ten historical validation windows with a hit. V1-E checks the frozen agreement and the adaptive vote separately for that ticker, direction and category. Neither delivery path uses market-wide performance or pooled historical replay for approval. Both require over 90% on at least 20 distinct settled dates, no missing outcomes and over 90% on at least five dates in each market regime. SPY’s 20-session price change defines the regime. The standard monitor can use QQQ as a fallback. Previously qualified ticker records retire at 90% or below. Only verified closes above $9 qualify. A recheck preserves issued forecasts and prior delivery receipts.

## Local operation

Windows task StockUsaGPT-V1H-Supervisor runs every 15 minutes while logged in. See private/local.json and monthly JSONL logs on the PC. Local health includes V1-G, with GPU utilization, heat and AC controls delegated to its runner. The local supervisor repairs known executable paths, checks task completion and output dates, and permits one recovery launch per task per local day. A design attempt marker prevents duplicate submissions. Failed reviews require inspection. A local scan uses a separate prospective ledger, so coverage and local alerts can differ from GitHub. Private logs and machine settings remain on this PC.
