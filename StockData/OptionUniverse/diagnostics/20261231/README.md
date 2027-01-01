# December 31, 2026 exception audit

The [initial sample](start.json) was captured on January 1 at 06:20 UTC. It included all 86 optionable symbols without a usable December 31 daily bar and the 23 passing symbols with outdated, missing or error coverage metadata. Rows in this sample are fixed for reproduction. Price files and coverage reports outside this diagnostic directory are read only.

Run `node StockData/OptionUniverse/diagnostics/20261231/audit.cjs --offline` from the project root. It rebuilds the [comparison table](exceptions.csv) and candidate files from cached responses. The local price and coverage columns reflect the state at replay. Omitting the flag retries absent or stale feeds. Each response in `raw/` includes its exact request URL and retrieval time.

| Initial exception | Confirmed pass | Below price or volume cutoff |
|---|---:|---:|
| Missing daily bar | 13 | 73 |
| Current bar, coverage exception | 23 | 0 |

The 13 missing screen passes were ADSE, ET, FRMM, HAFN, HQ, HSLV, IRE, SES, SHAZ, SUNB, TEVA, USDE and VCX. Of the other 73, 68 closed at or below $3. The other five (CCEC, FLD, HULL, SOGP and VXZ) traded at most 100,000 shares. HULL and VXZ have rounded Stock Analysis daily ranges, with both sources independently showing fewer than 1,000 shares.

## Interpretation

* Nasdaq is the primary OHLCV source. Stock Analysis verifies the latest close, price range and pass/fail side of both strict thresholds. Provider volume counts can differ. `nearVolume` additionally checks the full bar and agreement within 0.1% or five shares. A difference does not alter the reported counts when the two providers agree on which side of both cutoffs the observation falls.
* For ET, the Nasdaq history endpoint returned no symbol data. The existing project's `verified-history.cjs` reconciled Stock Analysis with Sina over 1,255 sessions. Its comparison fields use the secondary data in place of missing Nasdaq prices.
* Files in `eligible/` contain contiguous, valid session histories ending on December 31. Each Nasdaq suffix starts just after the last invalid bar or gap. Some earlier prices exist only in the original cache. Check chronology, splits and overlaps before merging. ADSE supplies four verified sessions after the existing December 24 bar. TEVA supplies 77 recent bars. SMDS has fewer than the 61 sessions required by the scanner. AUGO has one historical range difference on September 26, 2025.
* `checked` counts overlapping sessions. `ohlcDifferences` counts those whose close differs by more than 0.1% or another price by more than the larger of two cents and 0.1%. `disagreements` includes volume differences, and `recentIssues` also includes unavailable comparisons in 2026. The 13 missing eligible symbols had zero price disagreements on overlapping candidate rows.

No signal, forecast, qualification or alert is issued by this diagnostic.

## Reproduce the dated exports

Run `node StockData/OptionUniverse/diagnostics/20261231/exports.cjs` from the project root. It uses the frozen scanner inputs in `export-inputs`, the dated option directory and the Nasdaq US listing snapshot. The initial capture used the completed December 31 scanner with 4,035 price and volume passes before any short-history exclusions.

* `V1/eligible-2026-12-31.csv` holds 4,035 passes. Of these, 4,017 were scanned and 18 did not have the 61 sessions the scanner requires.
* `V1/screen-2026-12-31.csv` covers all 5,930 retained names. The 73 independently checked failures have a dedicated price source. The price-first breakdown excludes 599 at or below $3 and 1,274 with a higher price but volume at or below 100,000 shares. Another 22 had no confirmed current option listing. Their price and volume fields are blank.

The ETF flag follows the Nasdaq directory. An eligible row has passed the stock-level listing, price and volume checks only. It does not indicate historical prediction accuracy or alert eligibility.
