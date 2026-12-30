# V1-F generative pretraining

V1-F runs after V1-E, at 02:15 and 06:15 UTC Tuesday through Saturday. The second run retries a missed close. The first accepted forecast for each session is frozen before the next market open. Results live on [codex/v1-f-state](https://github.com/rayhewei/stock-usa-gpt/tree/codex/v1-f-state). V1-F has no Slack credentials or authority to change live signals.

## Local run

Use the shared StockData files, Node 24, Python 3.12 and NumPy 2.3.5. Run from the repository root. To include the ensemble comparison, put the matching V1-E summary.json and issued.json into V1/pretrain/work before running run.cjs.

```
python V1/pretrain/test_model.py
node --test V1/pretrain/run.test.cjs V1/lab/forward.test.cjs
node V1/pretrain/prepare.cjs
python V1/pretrain/model.py
node V1/pretrain/run.cjs
```

## Evaluation

A single attention head reads 16 sessions of normalized OHLCV features. The last position attends to the available history. Next-return pretraining predicts seven price-change bins. Supervised training updates the entire network. A second model skips pretraining with the same initialization and supervised batches. Both use only examples with ten-session outcomes complete by December 2024. The 2025 validation set selects temperatures and initial category champions. Data from 2026 is reserved for retrospective scoring. Both models are rebuilt deterministically on each new close. Later forward results change selection, never the historical test weights.

A and B predict separate upper and lower crossings at 11% in five sessions and 15% in ten. Both can occur. X predicts mutually exclusive first crossings beyond 15% in five sessions, including a same-day tie and neither. The score is the higher directional probability for A/B and one minus neither for X. An X direction hint never changes the outcome. Model percentages are estimates. Temperature selection does not guarantee calibration.

Brier scores use all fully observed ten-session examples, averaging the two directional errors for A/B and using the binary move error for X. The constant benchmark uses training frequencies. Replay uses the same conservative maturity cutoff for all categories. Each model screens at 40% and skips overlapping windows per ticker and category. The threshold defines a paper experiment. Different models can issue different numbers of forecasts. Current universe selection, revised history, correlated tickers and model selection limit interpretation.

The forward ledger separately tracks each model, adaptive selection, matching V1-E forecasts, and agreement between the adaptive models. E+F requires the same date, ticker, close, category and direction hint. V1-E retains its original voting and delivery logic. After both candidates have 20 settled origin dates with no missing outcomes, selection uses smoothed forward precision and excludes retired models. The shared lab ledger requires more than 90% on at least 20 settled dates with no missing outcomes for research qualification. No automatic live promotion occurs. Predictions.csv contains model screens before the non-overlap filter. State.json records actual paper entries.
