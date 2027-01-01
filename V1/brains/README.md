# V1 research sessions

V1-A through V1-R use 18 separate GPT-6.3 sessions through the local Codex CLI. Each role has its own mandate, testable questions, saved inputs, decisions and inbox. They share a base model. Learning occurs through updated evidence and research notes. No model weights are trained by this service. Existing forecasting jobs, V1-H architecture reviews and the GitHub live monitor continue separately.

## Organization

- **V1-P, data quality** reconstructs the close from StockData and compares the exact price panel and source hashes to the frozen ledger. [Quality report](work/quality.json) lists excluded histories, conflicting prices, duplicates, disagreements and review steps. Unmatched sources remain unexplained. A rounding match alone cannot clear a quote. Verified local caches stay under `work/quality`.
- **V1-Q, research strategy** prioritizes a category for the following close. A deterministic allocator uses earlier experiments, availability and coverage to distribute 16 paper tests plus two diagnostics. It assigns a distinct category and experiment pair to each researcher. Formula slots go to R and two rotating designers from B, D and N. One outbound question goes to each role in a complete planned round. [Assignments](work/strategy.json) distinguish issued assignments from the next plan. The first 15 decisions on December 22 predate the allocator.
- **V1-R, scientific critique** reads already recorded A–O proposals, flags identical selections and weak tests, and submits a competing explanation and formula. [Critic report](work/critique.json) lists the available proposals. A repeat of an earlier selection can still occur under a different rule. A small or overlapping sample requires independent validation.
- **V1-H, supervision** checks 18 roles, assigns operational incidents, monitors actual GPU progress and sets separate budgets for device contention and application failures. Outstanding incidents feed into the next available role sessions.
- **V1-K, independent evaluation** replays J without each individual vote on the original dates. [Contribution report](work/contribution.json) separates flips, additions, removals, settled hits and misses. It also measures unique and overlapping calls per paper role. Removing a vote holds downstream votes fixed. These comparisons are descriptive and do not establish causality. P and Q have operational diagnostics only.
- **V1-O, research memory** keeps [searchable outcomes and handoffs](work/knowledge.html). An answer or deferral must refer to a specific question and come from its owner on a later close. Deferrals remain open. Unanswered questions past the next close escalate to H, or O for questions owned by H. Up to eight pending items are assigned to a role per round, with unanswered items first. A general lesson cannot close a question.

## What happens each market day

1. Check the latest US market close, independently replay the V1-K ledger and require a frozen local V1-O report with the same date and policy. The runner never invents a past forecast. A result arriving at or after the next regular market open cannot be issued.
2. Prepare each role's aggregate diagnostics and possible filter sizes. Include up to five of its previous decisions and earlier questions. Each role issues at most once per close. A–O work independently, then P–R run. Only Q and R have review access to already recorded A–O proposals for the same date. Neither can alter them.
3. Ask the model for a hypothesis, one test, an observation, a rejection criterion, a lesson and a question for another role. The CLI runs in ephemeral read-only mode with web search and subagents disabled. It uses the signed-in Codex account. Prompts contain summary statistics and research notes. Do not enter secrets in research notes.
4. Validate the response against the role's allowed fields and assignment. A formula is a postfix expression using at most 17 allowed tokens and at least two distinct normalized inputs. A pure interpreter accepts only known scalar math operations on a frozen row. Missing inputs abstain. No generated program or arbitrary function is executed. Additional comparisons in prose are ideas for future work.
5. Save a hash-linked record per role. Independently reconstruct its source, information timing, memory, experiment, selections and scores. Only verified research posts enter the local V1-O board. The research service has no path for publishing a trade or Slack alert.
6. Revisit outcomes from the V1-K ledger after the full horizon. Include recent matured results even when the experiment has left the five-decision memory. B and D do not receive direct forward score tables. H, K, L, N, O, Q and R can review cross-role results. Each role sees duplicate selections from the preceding round.

## Reading the results

Open [the local report](work/report.html) for selections, notes, questions and outstanding results. [The full report](work/report.json) includes per-role history. [The scorecard](work/scores.json) separates exact rules, source policies, symbols and directions. The original inputs, role decisions and individual paper selections are under `work/rounds/<US close>/<role>/`. Derived notebooks are under `work/memory/`. Keep the work directory private.

A and B measure strict directional underlying price touches over 11% in five trading sessions and 15% in ten respectively. X measures a touch over 15% on either side in five sessions. The baseline uses J's direction when present and equal voting otherwise. Direction 1 means bullish, -1 bearish and 2 either. These tests do not estimate option returns, fills or implied volatility.

A rule can filter consensus, family diversity, disagreement, trend, volatility, relative volume, market stress or previously measured calibration. Coverage and processing latency are diagnostics only. The full reference panel includes selected observations. Excluded precision describes those outside the selection. Pending and missing observations are separate from settled results. Empty denominators have null precision. The same rule and ticker on one date count once even when multiple agents choose them. Different filters can still select overlapping samples. Descriptive precision above 90% does not qualify a method or ticker for live alerts. Existing independent sample, regime, price and promotion checks remain in force.

## Local operation

Windows Task Scheduler runs `StockUsaGPT-V1H-Brains` at 17:10, 19:20 and 21:00 Beijing time Tuesday through Saturday, while the user is signed in. The first eligible run creates one research round. Later checks skip completed roles. V1-H monitors completion and can request recovery. Codex usage depends on the account's remaining allowance. This uses up to three sessions concurrently and at most two attempts per role and close. Quota, authentication and model configuration errors stop new work for the round. A transient failure must wait at least ten minutes before a later retry. No local LLM credentials or calls are required on GitHub Actions.

From the project root, use PowerShell with the existing Node and Codex runtimes.

```powershell
# Repeatable checks without invoking a model
node --test V1/brains/*.test.cjs
node V1/brains/audit.cjs
node V1/brains/report.cjs
node V1/brains/knowledge.cjs pending
# Refresh P's missing inputs from the existing research feeds
node V1/brains/prepare.cjs
# Resume unissued research inside the issuance window
& ./V1/brains/run.ps1
# Check registration
Get-ScheduledTaskInfo -TaskName StockUsaGPT-V1H-Brains
```

Creating `V1/brains/PAUSE` stops new requests and issuance. Existing in-flight calls can finish. Rename the file to resume. The board pause file is also honored. Re-register the task with `V1/brains/install.ps1` only when the scheduler configuration changes. The schedule uses local wall time and assumes the Windows China Standard Time zone.
