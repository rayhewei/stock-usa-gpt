# Stock-specific continuation

The user authorized development research for AA, AAL, AAOI, AAP and AAPL after AA's first historical run. Configuration scope allows a stock to reach its existing data gate; it does not grant dataset approval, independent validation or monitoring permission.

The five-year historical policy still exposes only its first 60% to Strategy. A prior development manifest's protected OOS boundary cannot be moved into the new development window. AAL therefore retains its original January 2017–November 10, 2022 development data and November 11, 2022 OOS boundary, as explicitly selected by the user. Revalidated packages preserve their predecessor and source hashes.

AAP uses the same price, features, earnings, cost, accounting and classification engine. Its original Business Wire notices explicitly distinguish the results release from the following day's conference call. Premarket and after-close notices remain intervals, accepted only when every instant in the interval produces identical trading-session restrictions. The original May 29, 2024 first-quarter results wire now displays a later correction. The original SEC item 2.02 filing and its timestamp bound the first public release before market open; no exact missing wire timestamp is invented. Its SEC facts were extracted using the web tool, with the failed direct HTTP request preserved. This source assumption requires review before production use.

AAOI date-normalized syndication timestamps and Apple conference-call schedules do not, by themselves, establish complete historical point-in-time earnings release coverage. Strict failures must remain visible and must not be replaced by current earnings calendars. A failed stock does not authorize reading its OOS data or generating provisional strategy success claims.

Run the complete auditable test suite before searching:

```powershell
.venv\Scripts\python.exe scripts/run_research_tests.py
.venv\Scripts\python.exe -m src.two_stage_pipeline --symbol AAP --test-report reports/advanced_research_tests/<run>/test_report.json
```

For AAL, use `scripts/run_strategy_search.py --symbol AAL --dataset-scope clean_development --development-manifest data/development/AAL/manifest.json --output <new-study-directory>` after verifying the fresh full-suite receipt. Keep each symbol's study directory and all failures; restore that directory to resume rather than starting new trials under the same study identity. The existing global research limit is 20 attempts per stock, across six families, with three folds and model seed 42. Every reported success rate refers to completed development-validation trades and the unchanged 15% directional threshold. No OOS evaluation or promotion is automatic.
