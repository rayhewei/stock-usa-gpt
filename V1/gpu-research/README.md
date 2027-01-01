# V1-G local GPU research

V1-G uses this PC's CUDA GPU. The GitHub monitor and V1-A through V1-F operate independently. This experiment never places orders, sends Slack messages or uploads local data. It reads StockTicker.txt and the shared StockData CSVs. If local V1-E results do not match the current close, it reads issued.json from the public V1-E results branch. Only records with the identical symbol, close, date and category can vote.

## Routine operation

The Windows task StockUsaGPT-V1G-GPU runs Tuesday through Saturday at 14:45, 17:45 and 20:45 local China time. It runs in the logged-in user's session on AC power. After the first accepted snapshot, further runs skip that close. If all attempts are missed there is no retrospective insertion. The price monitor normally refreshes StockData at 06:30. This job checks for at least 90% coverage with 129 or more observations and requires fresh QQQ and IWM.

Create an empty PAUSE file here to suspend the next run or stop at a guard check. Remove it to resume. To disable the task, run Disable-ScheduledTask -TaskName StockUsaGPT-V1G-GPU. Use Enable-ScheduledTask with the same name to restart the schedule.

The GPU guard samples nvidia-smi at startup and during work. It exits at 82 C, below 700 MiB free, or at 35% or higher sampled GPU utilization following an idle interval. It is a periodic check. Training checkpoints are written every 100 updates. The next attempt resumes only if the model source and data fingerprint match. A changed close starts a new experiment. The PyTorch tensor allocator limit is 66% of GPU memory. Driver and system overhead are additional.

The scheduled runners use progress.py to log successful guard checks during training and inference. It preserves the source fingerprints used by train.py and experiment.py. A busy device or thermal guard writes a deferral to the corresponding log. V1-H can reschedule a deferred job at most twice per US close and seed after delays of 15 and 30 minutes. It observes the shared vision lock through task status and leaves the final lock check to the runner. The normal trial schedule advances to the next seed on time. A delayed trial cannot open a forecast after the market cutoff.

## Design

Each sequence contains 128 consecutive sessions ending at the signal close. A same-date attention layer weights QQQ and IWM features with a query from the target ticker. Missing peer history has zero weight. The base model uses four causal blocks with eight heads and width 128. The compact challenger uses three blocks with four heads and width 96. The experiment tests this fixed pair. It does not generate arbitrary architectures.

Each model receives 400 next-return token updates followed by 1,000 supervised updates using FP16 mixed precision and batches of 64. Training uses windows whose ten-session outcome matured through 2024. Category temperatures and the initial winner use 2025 Brier scores. The 2026 replay uses only fully observed ten-session windows across all categories. The comparison applies saved V1-F weights to the same test windows when available. Different training inputs and the current ticker list can affect the comparison. It is retrospective.

A and B use independent upper/lower probabilities, so both may occur. X uses mutually exclusive bullish first, bearish first, both on the same day and neither. Its move score equals one minus neither. The higher first-crossing probability sets the hint. These are model estimates. The paper threshold is 40%. The ledger excludes overlapping entries within a strategy, symbol and category.

V1-G compares both architectures, adaptive selection, E alone and agreement between E and adaptive G. E+G requires the same direction hint, including for X. E remains unchanged. After both models have at least 20 settled origin dates without missing outcomes, adaptive selection uses smoothed forward hit rates and excludes retired candidates. The shared forward ledger requires over 90% observed hits on at least 20 settled dates without missing outcomes for research qualification. No automatic promotion to live alerts occurs.

## Files and checks

- work/report.md lists replay scores and forward counts.
- work/predictions.csv contains all selected model estimates before overlap checks. Dated CSVs preserve accepted closes.
- work/state.json holds the paper ledger. work/input.json records coverage and exclusions.
- work/forecast.json contains both experiments. work/base.pt and work/compact.pt contain resumable model and optimizer states.
- gpu.log records scheduled runs.

For setup from this folder, use 64-bit Python 3.12 to create .venv, then install NumPy 2.3.5 and PyTorch 2.7.1+cu118 from the official PyTorch CUDA 11.8 wheel index. The existing V1 Node scripts require Node 24. In PowerShell use the following commands.

```powershell
node --test publish.test.cjs
.\.venv\Scripts\python.exe test_gpu.py
node prepare.cjs
.\.venv\Scripts\python.exe train.py --smoke
.\run.ps1
.\schedule.ps1
```

The scheduler is local. An awake PC with fresh shared data and a working driver is required. No forecasts are issued after the next session opens.


## Scheduled experiments

Run schedule-trials.ps1 once to register the local experiment task. It starts Tuesday through Saturday at 15:30, 18:30 and 21:00 local time with seeds 102, 203 and 304 respectively. Each slot compares control, large, long, tcn and patch on the same windows. Slots share the regular GPU lock and PAUSE file. Busy or hot hardware triggers up to two rechecks after 90 seconds each. Existing checkpoints resume only for matching code, data and seed.

See work/experiments/<run>/comparison.md for replay results. Each run requires the current regular GPU ledger. Before the next opening bell, trials.cjs freezes model probabilities, 40% screen picks and three-per-day rankings under work/prospective/<seed>. Each screen excludes overlapping windows independently. A and B score the selected direction. X measures a strict 15% breach either way. The Brier score uses both directional probabilities for A and B and the probability of either move for X. A missing or revised input can hold the entire matched group for review. Each seed's summary.json compares only completed groups. Repeated seeds for a date share market outcomes and do not increase the number of independent dates. No experiment sends alerts or promotes a model.

category_c.py reconstructs the December 17, 18 and 21 V1-F comparison using local archived artifacts and work/category-c-20261221/fixed.npz. The snapshot must be preserved for reproducibility.


## Five-model pooling experiment

Each scheduled trial also writes blend.md from the same stored test windows. Mean averages all five models. Agreement ranks A and B by the smallest probability assigned by any model to the mean model's preferred direction. For X it uses the lowest probability of either move. The 40% threshold applies to this ranking, while probability errors for both rules use the mean probabilities. No parameters are fitted to replay outcomes.

For each rule a control selects exactly as many tickers each day by descending control score, excluding overlapping picks separately for each series. The replay resamples paired dates in ten-date blocks. These exploratory intervals do not establish prospective performance.

The separate work/prospective/blend-v1-<seed> directory contains forecasts derived from the original frozen probabilities before the next open. In each row, the fourth field contains agreement ranking scores in A, B, X order. The stored models array identifies the other forecasts. The matched section of summary.json compares screen wins with the corresponding control for each category. A null change indicates no settled picks. Do not pool seeds as independent dates. Neither these files nor their paired rankings change the live monitor.


## Per-ticker prospective evidence

The local V1-H task runs ticker.cjs every 15 minutes. It records each available pair of frozen raw and pooled forecasts before the next open, with the contemporaneous SPY 20-session regime or QQQ fallback. If a pair is absent until the open, that date is skipped for this ledger. Raw control appears once. Paired volume controls stay in the separate comparison files.

See work/prospective/ticker-evidence.md for per-series results and tickers.json for frozen probabilities, source digests, regimes and outcomes. No evidence is pooled across seeds, screens, models, tickers or direction hints. The per-ticker ledger can settle a complete ticker even when another ticker is missing, while paired all-market comparisons require complete matched groups. Category X records a win for either breach and tracks the first direction separately. The paper evidence gate uses the local research minimums and retirement rules. It never sends alerts, verifies prices for trading or changes live eligibility.


## Historical ticker replay and calendar control

ticker_replay.py runs after the matched comparison for each seed. It validates the run signature before preserving ticker order and market regimes. ticker-replay.csv contains every historical series. ticker-replay.md summarizes sample counts, the two-regime gate, retirement, repeated date sets and a hindsight upper bound on nonoverlapping hits. These are historical diagnostics only. verify_replay.cjs can compare Category X dates with saved Nasdaq and Stock Analysis responses.

V1-H also freezes a separate control in work/prospective/calendar-control.json starting with the December 21, 2026 close. The first available paired run on a scheduled date supplies the universe once for all seeds. Every five sessions the control records A in both directions and C either way. Every ten sessions it records B in both directions. Missing issue dates are skipped. calendar-comparison.json shows shared dates and descriptive rate differences by series. Dates and sample sizes can differ. These differences do not establish model skill. This control never qualifies for alerts.


## Range model and timing sensitivity

The first run of range_model.py fitted empirical target probabilities to 2015–2024 history using the same 512-session minimum and ten-session maturity cutoff as the GPU replay. It selected one of two bucket tables for each category by 2025 Brier score. The tables and choices are locked in work/range-v1.npz. Preserve this file. range.cjs checks its probability table signature before recording a forecast. The level model uses average true range as a fraction of the previous close. The conditional model adds five-session momentum and the ratio between short and long average ranges. Training uses smoothing to reduce the impact of thin buckets. Ties in range rankings are broken alphabetically.

The experiment folder contains range.md and calendar-offsets.csv. Calendar schedules starting zero through four sessions after the first eligible date test sensitivity to timing. The offsets share market outcomes and cannot be counted as independent samples. This diagnostic never selects a live schedule.

The prospective/range-v1-<seed> folder inside work pairs the deterministic range model with the corresponding GPU control on identical tickers and dates. Range probabilities repeat across seeds for the same inputs. Keep results separate and never pool their counts. V1-H includes only the added method in per-ticker monitoring. No live promotion or notification is performed.


## Forecast origin checks

The GPU tasks compare sub-dollar origins with Nasdaq and Stock Analysis and save the two quotes in work/origin-YYYY-MM-DD.json. The research ledger tracks mismatches separately while pending. At maturity, a conflicting origin is missing evidence, never a win or loss. Existing strict paired comparisons wait for every row. Per-ticker evaluations can still settle unaffected symbols. A feed outage is recorded separately and does not confirm a price. Neither this audit nor a later repair changes the frozen forecast or its deadline.
