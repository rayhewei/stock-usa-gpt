# StockGPT-Trend-Research

## Current research-to-monitoring path

The Master CLI now defaults to **Bayesian two-stage research**: up to 400
established-family TPE trials and 1,200 invented-strategy trials per stock.
Invented executable structures have bounded conditional spaces, deduplication,
diagnostic feedback and controlled refinement. Runtime caps are 120/360 minutes
for the stages and 480 minutes per stock. Unattended API calls and spending default
to zero. Winners require preregistered new prospective captures for independent
evaluation; no automatic monitoring or trades. See `src/BAYESIAN_RESEARCH.md`.

AA research now uses the **five calendar years ending at the configured as-of
date**, through the latest completed session, rather than waiting for an all-new
future cohort. `config/historical_research.yaml` defines this reproducible window.
Only its first chronological 60% is loaded by the Strategy role. Previously used
development observations may be researched again; exposed selection/OOS periods
remain ineligible for independent qualification and monitoring.

After the Data/Feature package and the full test suite pass:

```powershell
.venv/Scripts/python.exe -m src.historical_research --symbol AA --test-report <test_report.json>
```

Explicit `--mode historical_development` retains the original bounded historical
development route. The default `--mode clean_two_stage` requires the separate
approved research/selection partition. The future collection proposal is optional for
obtaining new independent evidence; it is not a prerequisite for historical
development research.

The two-stage research engine, independent validation and frozen-strategy
promotion interfaces are implemented. No strategy is currently approved for
monitoring. Previously examined AA history cannot become a new untouched
selection/OOS holdout. The new prospective cohort proposal and collector are in
`config/prospective_collection.yaml`; operational commands, remaining data/Slack
connections and activation gates are documented in `src/MONITORING.md`.

Daily monitoring defaults to dry-run and loads only explicitly approved frozen
artifacts. GitHub collection/monitoring schedules remain disabled until their
repository variables are explicitly enabled. ChatGPT conversation D0C2MK8BDNW
remains the requested Slack destination; an unattended relay and receipt
write-back are not yet configured. Do not substitute another Slack app.

Run the complete local engineering suite with
`.venv/Scripts/python.exe scripts/run_research_tests.py`. Portable GitHub CI
excludes three `local_data` tests requiring ignored private provider snapshots;
passing that subset alone never authorizes research. Historical notes below
describe earlier implementations and their unresolved gates.

Local research implementation for AA, with AAL, AAOI, AAP and AAPL gated off.
No brokerage integration or trade execution exists.

## Status

Latest AA Data Agent audit: see `data_quality_AA.md`. Reproduce acquisition and checks with `.venv\Scripts\python.exe tools\data_quality_aa.py`. It creates new raw/processed snapshot directories, records per-field provenance, checks XNYS sessions and action-adjustment consistency, downloads issuer earnings feeds and records actual test results. FAIL is intentional when point-in-time evidence is incomplete; it does not authorize discovery. `--render-existing reports/data_agent/<audit-id>/data_quality_AA.json` rebuilds the review from saved evidence without downloading or touching OOS performance. Test runs and report revisions preserve their earlier artifacts.

Configuration review supersedes the legacy research protocol described below. `MASTER_AGENT.md` and the six files in `roles/` are mapped to explicit inputs, outputs, tool allowlists and completion gates in `config/roles.yaml`. Configuration approval is **pending**, all research gates remain unpassed, and monitoring is disabled. The legacy `develop()` and `evaluate()` entrypoints now reject execution before reading market data unless governance prerequisites pass. These controls are logical guards, not an OS sandbox or a complete role execution framework.

Run the configuration audit locally without acquiring data, discovering strategies or evaluating OOS:

```powershell
& .\.venv\Scripts\python.exe tools\audit_configuration.py
```

Each execution writes a new timestamped directory under `reports/configuration/` containing the role configuration report, contradiction register, role-to-tool permission matrix, Mermaid handoff diagram, missing connections, test plan, environment inventory, test logs and JUnit results. Passing these tests does not certify the data/backtest pipeline. The legacy split used approximately 82% of available observations for development, conflicting with the new 60/40 requirement. Its frozen candidate and logs are preserved as nonqualifying legacy evidence; previously developed rows must never be relabeled untouched OOS. No new discovery may begin before explicit user configuration approval and passing data, features and backtest-engine gates.

### Legacy research status (not approved under the new role protocol)

Phase 1 repair added `src/data_agent.py`, a Parquet backend, proposed `research_rules.yaml`, earnings/benchmark source contracts and `config/oos_migration.yaml`. The Data Agent downloads and checks AA, SPY and XLB, saves raw responses and versioned Parquet, and preserves previous quality reports. Run with `.venv\Scripts\python.exe -m src.data_agent`. Full Data Agent approval remains FAIL until earnings point-in-time coverage, independent adjustment verification, configuration approval and the clean-holdout protocol are resolved. Existing artifacts are never sufficient evidence to set those gates to PASS.

The 2026-10-16 repair acquisition produced 2,460 complete bars per symbol. The issuer feed yielded 36 earnings-publication records; extracted raw timestamps retain their source precision and are not converted to invented UTC/known-at values. The first earnings Parquet precision mismatch was preserved as a failed artifact and fixed with explicit timestamp dtypes. `reports/phase1_repair_tests_final.xml` records 28 passing tests. Source choices and numerical policy defaults are proposals awaiting review, not a frozen strategy specification.

On 2026-10-16, Yahoo Finance acquisition produced 2,459 complete AA daily bars, including 2,012 development observations. Its incomplete 2026-10-15 terminal bar was quarantined with an explicit quality record; no price was filled or invented. Snapshot: `runs/20261016T003855279745Z`. All eleven tests pass, including independent numerical reconciliation on actual pre-OOS AA data and prefix invariance. Development run `runs/20261016T003933494706Z` retained all four candidates and froze the 100-day SMA candidate. Independent source/calendar review and final OOS evaluation are **not complete**. No OOS performance claim is made; expansion remains blocked.

Earlier Stooq acquisition failed with HTTP 404, and Alpha Vantage returned a premium-endpoint entitlement notice instead of prices. Yahoo's first acquisition was rejected for its incomplete terminal bar. All failures are retained under `runs/`. The Alpha Vantage credential was supplied through a temporary process environment and was not saved in project files.

GitHub destination: https://github.com/rayhewei/stock-signal-gpt . Slack workspace: https://aiforce-group.slack.com ; DM recipient `U057TNKNXPW` (rayhewei), verified through the connected Slack profile. A current AA status DM was delivered on 2026-10-16: https://aiforce-group.slack.com/archives/D057R48QUQK/p1792111215289369 . Destinations and delivery receipt are recorded separately in `integrations.json` so they do not alter the frozen strategy configuration. No external repository modifications have been made.

## Run

### Backtesting engine v1

The independent engine is `src/backtest.py`, earnings calendar logic is `src/earnings_filter.py`, performance/classification is `src/performance.py`, and the fixed baseline is `src/strategies/baseline_ma.py`. The engine reads **`config/research_rules.yaml`**, not the retained legacy root proposal. See `config/backtest_assumptions.md` for assumptions requiring approval before production monitoring.

Run locally from the repository root, entirely within `.venv`:

```powershell
& .\.venv\Scripts\python.exe -m pytest -q --junitxml=reports/local_backtest_tests.xml
& .\.venv\Scripts\python.exe scripts\run_baseline.py --synthetic
```

The explicitly synthetic engineering run writes a complete trade ledger, daily equity, signal history, performance JSON, configuration, execution log and input/source/configuration hashes in a new `reports/backtest/<run-id>/` directory. It tests the fixed MA5/MA20 baseline on the first 60% only; the final 40% is not evaluated. These results are **not actual AA performance** and never authorize monitoring or optimization. No parameters are searched.

Actual-data command, only after Data Agent approval, verified earnings coverage and clean split approval:

```powershell
& .\.venv\Scripts\python.exe scripts\run_baseline.py --data-report reports\AA_data_quality.json --earnings data\processed\AA_earnings.parquet
```

Actual input contracts: bars have a unique ordered timezone-naive exchange-session DatetimeIndex and `open, high, low, close, volume, split_ratio, dividend, open_timestamp, close_timestamp, available_at`. All three timestamps must be timezone-aware; open/close must match the exchange calendar. Parquet attributes must document `adjustment.mode` (`raw_with_actions` or `total_return_adjusted`) and `adjustment.source`. Earnings require `event_id, announcement_timestamp, known_at, source` and a verified-coverage attribute. The existing unapproved Data Agent files do not yet meet this contract; their date-only/index and unverified earnings data must not be silently converted into approved inputs. Supplied signals require an exactly aligned index, `state` and a timezone-aware `signal_timestamp`. Direct API usage: `run_backtest(data, signals, earnings, load_rules())`; explicit `provisional=True` labels missing/late PIT evidence and is not production permission.

GitHub Actions workflow `.github/workflows/backtest-v1.yml` creates a virtual environment, installs pinned requirements, runs the full suite, executes the synthetic baseline and uploads test/baseline evidence. Once these local changes are published through an approved repository workflow, it runs on pushes and pull requests; it can also be started from **Actions → Backtest engine v1 → Run workflow**. No API keys are needed for synthetic CI. The workflow has not been run on GitHub in this session; no external repository modification or publishing has occurred.

Feature implementation: `src/features.py` contains 39 deterministic trend, momentum, volatility, volume, candlestick, benchmark-context and rule-based regime features. Formulas, warmups and lookbacks are in `config/feature_definitions.json`. Run `.venv\Scripts\python.exe tools\test_features_aa.py` to save automated test evidence and a clearly labeled pre-OOS fixture demonstration. Production `.venv\Scripts\python.exe -m src.features` verifies Data Agent PASS and dataset hashes before reading Parquet, and is currently blocked. No fitted transformations or OOS labels are used. Back-adjusted price snapshots still require point-in-time data approval; mathematical prefix invariance cannot prove historical source availability.

Python 3.12. The core research pipeline uses the standard library; the research environment also includes pandas, numpy, scipy, scikit-learn, yfinance, optuna, pytest, PyYAML, matplotlib, requests and exchange-calendars. Packages are installed exclusively into the project `.venv`. Requested packages are listed in `requirements.in`; `requirements.txt` records exact installed versions, including transitive dependencies, for this Windows/Python 3.12 environment.

Create or restore the environment with uv (no activation or global package installation required):

```powershell
& C:\Users\rayhe\.local\bin\uv.exe venv --python C:\Users\rayhe\.local\bin\python3.12.exe .venv
& C:\Users\rayhe\.local\bin\uv.exe pip sync --python .venv\Scripts\python.exe requirements.txt
& .\.venv\Scripts\Activate.ps1
```

Without activation, use `.venv\Scripts\python.exe` for every Python command below. Installing research libraries does not change frozen strategy code or authorize OOS evaluation.

```powershell
python -m unittest discover -s tests -v
# Set ALPHAVANTAGE_API_KEY locally, never in tracked files or chat.
python -m research acquire --provider alpha
# Alternative without an API key:
python -m research acquire --provider yahoo
python -m research develop --snapshot runs/<acquisition-run>
python -m research evaluate
```

Alpha Vantage Daily Adjusted documentation: https://www.alphavantage.co/documentation/#dailyadj . Full history access may require a paid entitlement; provider errors are retained, never replaced with synthetic data. Stooq is an optional exploratory source whose adjustment provenance blocks final evaluation.

Yahoo adapter: `https://query1.finance.yahoo.com/v8/finance/chart/AA`, daily quote and adjusted-close arrays plus corporate-action events preserved in the raw response. This is an unofficial endpoint with no assumed availability guarantee. Missing interior observations fail acquisition; an incomplete terminal bar is explicitly recorded and excluded. Independent adjustment verification remains false for every provider until reviewed. The checked-in regression fixture contains 220 actual development-only observations and its source hash; it contains no OOS prices.

## Logical roles in one orchestrator

* Data: preserve raw responses, retrieval times, parameters and SHA256; validate OHLCV; separate development and OOS files.
* Features: trailing moving averages using historical closes only.
* Strategy: compare four fixed SMA windows, long/cash; choose on development validation Sharpe. All experiments persist, including failures. Validation selection is optimistic and must not be reported as OOS evidence.
* Backtest: adjusted close total-return proxy, fractional notional exposure, cash return zero; previous-close target executes at next close and earns the subsequent close return. Charge 10 bps per unit turnover. Terminal positions are marked to market without forced liquidation. This is a simplified execution model.
* Validation: independently implement scalar return calculation; reconcile every bar; test prefix invariance. Freeze configuration, code and dataset hashes before a single final evaluation. Compare buy-and-hold on the same OOS dates.
* Monitoring: immutable run results/failures and local notification outbox. The active notification destination is the user-provided **ChatGPT app DM conversation** `D0C2MK8BDNW`. A test was successfully delivered through the Slack connector: https://aiforce-group.slack.com/archives/D0C2MK8BDNW/p1792112284720179 . This confirms posting to that conversation, not selection of ChatGPT as the sender. The previous user-DM destination is inactive for future notifications. Automatic outbox delivery is not implemented; future sends require a connected-tool call and applicable approval.

## OOS protocol and remaining gates

Predeclared train 2017–2021, validation 2022–2024, locked OOS 2025-01-01 through 2026-10-15. These dates were selected before obtaining data. The development command never opens OOS prices. A final evaluation consumes a one-time marker before opening OOS. Never delete a lock or consumed marker to retune/retry; a failed final run requires documented review. Do not use final outcomes for strategy discovery.

This is a procedural lock on a shared filesystem, not an access-control boundary. Raw provider responses include OOS, so the Strategy role must never inspect them. For stronger isolation, move raw/OOS files into a separate validation account and run development on an allowlisted copy.

Before clearing AA, independently verify trading-session completeness, listing/corporate-action continuity (including AA's historical company changes), adjusted returns against a second licensed source, cost sensitivity, benchmark execution comparability and statistical uncertainty across all attempted strategies. Add calendar-aware and real-data regression tests; safety tests alone do not certify backtest correctness. Earnings are not used; no dates are inferred. Only after these checks and one frozen OOS evaluation can a reviewed change enable the next stock. No automatic gate bypass is provided.

## Reproducibility and operations

`runs/`, `locks/` and `data/` are untracked to avoid exposing licensed data; retain and back them up separately, including every failed run. Source artifacts use exclusive creation but are not tamper-proof storage. Code uses local Git; external publication requires reviewing repository contents and merging without overwriting existing work. No unattended schedule is installed yet. GitHub Actions runs safety checks when published; a market-data schedule must be configured only after AA is cleared and secrets/delivery are approved.
