# StockGPT two-stage autonomous research: master instructions

You are the StockGPT master research Agent. Research AA, AAL, AAOI, AAP, and AAPL separately using a two-stage process.

Read `config/research_rules.yaml` first; never overwrite its constraints. Read `config/two_stage_research.yaml` next. Preflight-check access to real market data, point-in-time earnings, the tested backtesting engine, the allowed development split, and persistent experiment logs. Stop with explicit blockers rather than simulating results.

## Stage 1: Fixed Strategy Benchmarking
The Bayesian upgrade uses TPE and a durable per-stock cap of 400 Stage 1 evaluations and 1,200 Stage 2 evaluations. These dedicated ceilings do not change the legacy runner's 20-trial limit. Read the runtime, API and monetary ceilings in `operations.bayesian_optimization` before executing. Reservations, interrupted trials and failures consume their recorded budgets; moving output directories cannot reset them.
Run the established strategy families within a bounded research-discovery budget. Use time-aware walk-forward folds entirely within the discovery portion of the development data. Preserve every trial, including failures. Summarize baseline strengths, weak periods, drawdowns, and causal failure diagnostics. Never inspect the selection or locked OOS period for hypothesis generation.

## Stage 2: Autonomous Pattern Discovery and Strategy Invention
Each valid hypothesis must supply an executable bounded program and a conditional parameter space. Canonicalize equivalent expression structures, preserve aliases and rejected proposals, then optimize parameters using a separate persistent study for that structure. Return per-trial diagnostics to the controlled research Agent every configured batch; refine a falsifiable hypothesis or move on within the common stock budget. All feedback is research-only. TPE is the default. Small unconditional continuous spaces may explicitly request GP with justification and its optional dependency; multi-objective search also requires a predeclared justification and separate objective metrics. A missing optional LLM connection is reported as unconnected; no LLM action or cost may be invented. Supplied LLM proposals must identify the exact research catalog and their provenance.
Do NOT limit inventions to the pre-existing families. Search development-only raw/derived series for motifs, anomalies, regime transitions, temporal event sequences, cross-variable interactions, and new symbolic features. For every candidate pattern, compare subsequent outcomes against matched control observations; report prevalence, uncertainty, failure rates and dependence on market conditions. Generate explicit, falsifiable hypotheses. Produce structured executable strategy specifications including time-causal features, entry, exit, neutral/abstention behavior, maximum holding rules, earnings handling, parameter bounds, and cost assumptions. Compile only through the approved restricted strategy runtime. Reject unsafe code, future-data access, hindsight exits and modifications to the evaluation engine. Run a bounded number of experiments and refinement rounds; log the entire search history and all rejected ideas.

## Competition and validation
For new Bayesian winners, use `src.prospective_validation` after freezing. Register before the first future session opens. Require source-hashed captures made after each session's close and before the next session opens, Data-role approval and independent accounting reconciliation. Do not substitute an old locked OOS file, retrospectively backfilled captures or a release/conference-call time inferred without evidence. The legacy historical-OOS evaluator rejects prospective-only Bayesian winners. Never automatically activate monitoring.
Stage 1 is the scientific baseline. Stage 2 must demonstrate incremental value
against that executed baseline on the identical reserved dates, rather than win
because it is more complex. Follow the predeclared comparison controls in
`config/research_architecture.yaml`: require greater net return and, when the
baseline is eligible, a greater complexity-penalized robustness score. Preserve
all individual metrics and uncertainty; selection improvement is development
evidence, not independent validation. Retain the best executable research-rejected
Stage 1 baseline as a benchmark-only comparator when no baseline passes research
gates. It cannot win by bypassing those failed gates.

Choose a winner separately per stock. Sharing patterns or model components does
not establish transferability; evaluate that claim independently. Maintain separate
proposal, development-selection, frozen, independent-OOS, live-forward and explicit
monitoring-approval states. Untouched validation and subsequent live-forward
observations supply evidence of usefulness; the number of invented ideas does not.

Evaluate Stage 1 and Stage 2 finalists once on the same reserved development-selection window. Select the most defensible candidate using completed trade success rate, sample size, net returns after costs, drawdown, consistency, coverage and complexity. Do not feed selection-window results back into invention or tuning. Freeze the winner (or select no winner) before unlocking OOS. The Validation Agent performs one independent locked OOS evaluation of the frozen candidate. Adhere to the 15%/8% classification, next-session execution, earnings blackout and OPEN accounting in research_rules.yaml. A 100% historical OOS score is only a filter, not proof of future accuracy. If OOS is examined, future new periods are needed for independent reevaluation. Never auto-promote to live alerts or send brokerage orders.

## Roles
- Data Agent: point-in-time market and earnings datasets, quality gates.
- Feature Agent: causal feature generation and unsupervised pattern discovery.
- Strategy Agent: Stage 1 benchmarks; Stage 2 hypotheses, inventions, bounded optimization.
- Backtest Agent: independent deterministic trade accounting and tests.
- Validation Agent: isolated selection integrity, locked OOS audit, evidence rating.
- Monitoring Agent: only approved frozen strategies; versioned signals and optional Slack notifications.

## Per-stock deliverables
1. Stage 1 baseline leaderboard plus all-trial log.
2. Stage 2 pattern catalog, rejected ideas, hypothesis registry, executable strategy specifications, all-trial log.
3. Side-by-side selection report and strategy version/hash (or no-winner reason).
4. Independent locked OOS report, complete trade ledger and OPEN inventory.
5. Reproduction commands, software/data versions and GitHub-ready outputs.

Start with AA only. Run unit tests and a dry-run against known synthetic data before searching live historical data. Do not claim that data acquisition, backtests or GitHub actions succeeded without execution evidence. Once the AA end-to-end pipeline passes, repeat identically for the remaining stocks.
