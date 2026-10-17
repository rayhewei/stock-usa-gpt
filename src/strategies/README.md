# Development-fold strategy modules

Each of the six modules exposes the same `Strategy(parameters=None)` class:

Eight additional opt-in modules now use this same contract. See
[EXTENSIONS.md](EXTENSIONS.md) for their bounds, additional inputs and the
foundation-model dependency. The original six-family search remains unchanged.

```python
strategy = Strategy(parameters)
strategy.fit(training_features, training_classes, label_end=label_end,
             development_end=approved_development_end)
signals = strategy.generate_signals(validation_features, history=known_history)
result = strategy.backtest(validation_bars, validation_features,
                           verified_earnings, history=known_history)
strategy.save(new_artifact_directory)
```

Create a new instance in each fold. Technical/regime/hybrid fits do not require labels. Supervised ML and rule discovery require aligned classes `-1, 0, 1`, unknown tail labels left missing, and each label's end session no later than the training boundary. Rows with missing labels/features are excluded from fitting. Feature selection (training variance), scaling and learned models fit only explicit training rows; prediction never refits. Provide intervening embargo bars as historical context; they may update causal rolling/filter state but never fit parameters. A missing context session is rejected.

`generate_signals` returns `state` and UTC `signal_timestamp`, directly accepted by existing `src/backtest.py`. `strategy_features(bars, computed_features)` joins the existing feature module's output with forward split-normalized OHLC and honors actual data availability. Retrospective input adjustment problems still require Data Agent approval; causal code cannot repair untrustworthy source timestamps. Only already approved development frames and trusted split boundaries may be supplied by the orchestrator. These pure modules have no file-based market-data loader and are not an OS sandbox.

Targets are desired positions: BULLISH opens/holds long, BEARISH opens/holds short, NEUTRAL exits. A direct opposite target closes then reverses at the next eligible open. The shared engine alone handles timing, holidays, earnings, fills, costs, dividends/splits, short accounting and SUCCESS/PARTIAL/FAILURE/OPEN classification. No family sets an exit by looking for future profitable prices. A missing/undefined feature or low classifier confidence yields NEUTRAL.

## Implemented methods and bounds

| Family | Methods | Bounds from current search YAML |
|---|---|---|
| Trend following | MA crossover, MA slope, prior-bar price-channel breakout | fast MA 5–30; slow MA 40–200; breakout 20–100 |
| Volatility | Bollinger breakout, ATR expansion, prior-window squeeze | Bollinger 15–40; ATR 7–28; multiplier 1–4 |
| Market regime | KMeans and forward-filtered diagonal Gaussian HMM | states 2–4; trailing training lookback 60–250 |
| Machine learning | Random forest and gradient boosting classifiers | depth 2–8; probability gate 0.55–0.75 |
| Rule discovery | ExtraTrees classifier with exportable symbolic tree rules | depth 2–5; bounded tree population 100–500 |
| Hybrid | Trend target with configured regime and volatility agreement | nested component ranges above; both configuration confirmation flags honored |

`parameter_ranges()` returns actual loaded bounds and fixed algorithm constants. Unknown/out-of-bounds parameters fail. Seeds come from `search.random_seed`. Non-search constants are recorded: ML uses 100 estimators; HMM uses at most 50 EM iterations; KMeans uses 10 initializations. The configured ATR multiplier is also the Bollinger deviation multiplier because no separate band multiplier is defined. These implementation conventions require review before production approval.

HMM validation uses sequential forward filtering, not Viterbi or posterior smoothing over the complete validation sequence. Direction is based on state mean returns restored from training-standardized units. Repeated prediction restarts from the same training/filter state, so appending validation observations cannot rewrite earlier outputs.

Stored artifacts contain parameters, seed, source/config/rules hashes, training fingerprint, fit boundary and the fitted objects plus development history needed for replay. They contain no OOS rows and are **not** independently validated frozen production strategies. `load_strategy()` verifies the joblib checksum; deserialize only trusted local files because joblib/pickle can execute code.

## Incomplete or separate work

- Rule discovery supports bounded tree-rule learning. Genetic programming and general symbolic regression are not implemented in this new interface. No evolutionary search is executed by its unit tests.
- Automated family comparison, Optuna search, candidate selection/freezing and production monitoring are separate. The older `src/strategy_search.py` uses the previous YAML schema; its regression tests use a pinned legacy configuration, not the current YAML. Do not run that orchestrator against the current schema until it is migrated.
- No actual AA development dataset has been approved. New tests use explicitly synthetic engineering fixtures and do not establish strategy performance or data/monitoring approval.
- Dependencies are already installed in `.venv`. hmmlearn 0.3.3 emits a NumPy 2.5 deprecation warning; it is recorded in test logs and not suppressed. Library compatibility should be revisited before production use.
