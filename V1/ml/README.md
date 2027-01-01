# V1-S machine learning research

[Daily report](work/report.md) · [Historical records above 90%](work/historical-methods.csv) · [All historical method results](work/history.csv) · [Frozen paper calls](work/issued.json)

V1-S runs locally. It reads the full StockTicker.txt roster and shared StockData, applies the [standing policy](../ticker-policy.txt), and writes to its private work directory and the V1-O board. V1-S never sends Slack messages, submits orders or modifies the live gate.

| Agent | What it fits | Evidence |
|---|---|---|
| S1 | XGBoost and LightGBM | Five binary targets per tree family |
| S2 | CatBoost and Random Forest | Separate scores for each family |
| S3 | Regularized ticker-specific logistic regressions | Only that ticker's training rows |
| S4 | LSTM, GRU and causal temporal CNN | Sixteen-session sequences ending at the close |
| S5 | Trend, volatility and anomaly regimes | Smoothed frequencies conditional on each ticker's history |
| S6 | Automated model selection and blend tuning | Per-ticker and per-target 2025 probability errors |
| S7 | Regularized probability calibration | Per-target slope and intercept |
| S8 | Residual regression and corrective retraining | Historical errors plus matured S8 feedback for this ticker and target |

## Evidence rules

* Use a US-listed option underlying whose latest completed session closed above $3 with more than 100,000 shares traded. Features require at least 36 consecutive sessions. Recheck eligibility, close and volume before issuance. An issued row still settles if its ticker leaves the screen. Coverage below 90% stops the new training batch.
* S1, S2 and S4 use a shared training sample capped at 20 disjoint ten-session windows per ticker, selected with seed 314. S3 and S5 fit each ticker independently on all its available training examples. A ticker without pre-2025 examples abstains from those two methods. Data before 2015 are excluded.
* Base model training labels mature by December 2024. S6–S8 use only development examples with origins and full ten-session outcomes inside 2025. This shared horizon avoids leakage into 2026. The replay from 2026 scores each category as soon as its own outcome is complete. Newer feedback enters only the current S8 score. See [per-ticker settings](work/diagnostics.jsonl).
* A needs a move strictly beyond 11% in five sessions in the forecast direction. B needs over 15% in ten. X needs over 15% in either direction in five. A and B select the higher probability and abstain on a tie. The X probability covers either barrier. This monitors underlying prices. There is no options return model.
* The 40% probability cutoff is a broad research screen. It is distinct from the strictly greater than 90% accuracy rule. One method suffices. Each record is keyed by ticker, category, direction and method. The report counts each ticker once within a category. Small samples, current roster selection, corporate actions, overlapping histories across models and repeated model searches limit what historical results can establish.
* V1-K freezes a single timely issue for each close, suppresses overlapping windows and compares all twelve models against the same frozen scanner opportunities. A model's own paper calls and its ability to filter the scanner are scored separately. Missing data and revised origin closes outside the standard tolerance receive no credit. A failed prediction retains its shortfall, level, diagnosis and suggested follow-up. V1-L imports each method and routes owner reviews through its research lead. V1-O records measurements, individual misses and the S8 handoff. A closed case stays visible.
* [Forward scores](work/stats.json.gz) record completed wins and calls by method. [Matched comparisons](work/comparisons.json.gz) include lost winners, avoided misses, coverage and precision lift. The research checkpoint is every 40 completed non-overlapping controls within each ticker, side, method, category and policy. Review requires at least 20 accepted, at least half retained, precision strictly above 90%, positive lift and no missing outcomes. The one-sided Fisher test compares kept and rejected outcomes. The 5% error budget is split across 12 methods and repeated looks within that series. It assumes exchangeability and does not correct for dependence or selection across tickers. A successful checkpoint authorizes research review only.

## Operation

The Windows task `StockUsaGPT-V1S-ML` attempts a run at 08:50, 11:50, 16:00 and 19:00 local PC time Tuesday through Saturday. A successful freeze prevents retraining for the same close. Later runs check settlements and replay the evidence. The interactive session must be logged in. V1-H checks status and can attempt two bounded retries per close. A `PAUSE` file in this directory stops new runs. A scheduled run defers new training below 1.5 GiB of available system memory. The shared V1-G mutex prevents concurrent use of the GPU by S4 and other participating agents. S4 uses the CPU if it cannot acquire the GPU safely. The CUDA guard stops work at 82 °C or below 700 MiB free.

Run `& ./V1/ml/run.ps1` from PowerShell for one cycle. Run `node V1/ml/run.cjs audit` to verify the paper ledger, latest inputs, accepted calls and comparison results. The initial setup uses Node 24 and V1-G's Python 3.12 environment with NumPy and PyTorch. Tree libraries are isolated in `vendor` and are loaded only for tree training. To install on a fresh PC, use `& ./V1/gpu-research/.venv/Scripts/python.exe -m pip install --only-binary=:all: --target V1/ml/vendor -r V1/ml/requirements.txt`, then `& ./V1/ml/install.ps1`. Preserve the work ledger when changing software or restarting the machine.
