# V1-I vision specialists

The 18 primary roles keep their existing responsibilities. V1-I manages six additional local Codex sessions. Each has its own questions, research history, configuration choice and prospective scorecard. The sessions use the same GPT-6.3 model. Each specialist trains or fits a separate chart predictor. Only those chart predictors are fitted locally.

## Roles

| Specialist | Research choices |
|---|---|
| V1-I-1 | Body, wick and volume geometry from 10, 20, 40 or 60 raster candles |
| V1-I-2 | CNN over 10 or 20 sessions, 20 sessions with a moving average and dilation, or 40 sessions with a wider kernel |
| V1-I-3 | Transformer over 10 or 20 sessions, 20 sessions with a moving average and extra attention layer, or 40 sessions with wider patches |
| V1-I-4 | Visual similarity over 20 sessions with 32, 64, 128 or 256 historical neighbors |
| V1-I-5 | Shared encoder with paired windows of 5 and 20, 5 and 60, 10 and 40, or 20 and 60 sessions |
| V1-I-6 | Visual change and directional edge maps over 10, 20, 40 or 60 sessions |

## Daily research

1. Wait for a frozen local vision report with matching ledger and scores. Replay its decisions against the same close and archive the parent scores. The V1-I manager distributes suggested A, B and X priorities and rotates peer questions. A previous V1-I research note is available to the specialists. The parent research role receives earlier specialist lessons and validation results. Neither can read the other side's current ideas before issuing a decision.
2. Give each specialist the parent validation diagnostics, up to six previous personal decisions, its forward scorecard, and up to three earlier peer questions. The agent chooses one allowed configuration, a hypothesis, a rejection test, a lesson and a next idea. The manager saves its plan before training. An original idea outside the menu remains a research suggestion. The runner never executes model-written scripts.
3. Use the existing V1-G Python environment with GPU access disabled for this process and a two-thread CPU budget. Each predictor uses the first 4,096 of the parent’s 24,576 training draws from 2015–2023. The 4,096 validation draws from 2024–2025 and 4,096 diagnostic 2026 replay draws match the parent samples. These samples are drawn with replacement. Each window stays within one ticker and time split. The current universe can introduce survivorship bias.
4. Compare each model with the parent on exactly the same current tickers and closing prices. The parent already selected winners using validation. Historical Brier losses therefore describe this particular comparison and do not prove a prospective advantage. The replay results are excluded from model prompts.
5. Require a complete A+, A−, B+, B−, X score vector. Choose up to 20 ranked paper forecasts per category and the same number of parent controls. Reduce both counts when a cutoff would split tied scores. A and B use a direction. X accepts a move on either side. Preserve the selections before the next regular US open. Every specialist has a separate hash-linked history. Replays verify the saved scores and reproduce the selections without retraining.
6. V1-K evaluates the complete five- or ten-session window with the original strict thresholds. Missing windows remain separate. Paired lift averages the precision difference on complete, nonoverlapping dates. It is descriptive. V1-O stores findings and peer questions in its local board. Specialist selections never issue orders, alter the main contest or send live alerts.

## Operation

The local task StockUsaGPT-V1I-Specialists runs at 18:10, 19:55 and 21:15 Beijing time Tuesday through Saturday, when signed in. It shares the primary research session lock and runs up to three model sessions concurrently. One plan per role per close is enough. Later checks reuse completed work. There are at most two model attempts per specialist per close, with at least ten minutes between them, and at most two training attempts. Quota, authentication and configuration failures stop new model calls for that round. V1-H supervises completion and bounded retries. Parent cloud runs remain separate.

Create a PAUSE file here to stop new specialist work. The runner also honors pause files in the vision, brains and board folders. Running calls or a training batch may finish. The runner checks again before recording results. Keep work private and retain it for reproducibility.

Open [the dashboard](work/report.html) for the scorecards, hypotheses, memories and original selections. From the project root, use the commands below for local checks.

```powershell
node V1/vision/specialists/ledger.cjs
node --test V1/vision/specialists/*.test.cjs
Get-ScheduledTaskInfo -TaskName StockUsaGPT-V1I-Specialists
# Resume outstanding work within the forecast window
& ./V1/vision/specialists/run.ps1
```
