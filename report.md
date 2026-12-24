# V1-D research discovery · 2026-12-24

Round 28 evaluated 52 distinct rules across 4458 of 4672 symbols. 53 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-23 | 46 | 0/3 (0.0%) | 3 | 0 | 0 |
| B | 2026-12-23 | 176 | 0/5 (0.0%) | 3 | 2 | 0 |
| C | 2026-12-23 | 79 | pending | 0 | 0 | 0 |

- A · Refresh stale ledger — Latest snapshot dated 2026-12-23
- A · Resolve data gaps — 0 missing windows, 3 overdue, 0 invalid entries.
- B · Refresh stale ledger — Latest snapshot dated 2026-12-23
- B · Resolve data gaps — 0 missing windows, 9 overdue, 0 invalid entries.
- C · Refresh stale ledger — Latest snapshot dated 2026-12-23
- C · Resolve data gaps — 0 missing windows, 3 overdue, 0 invalid entries.
- A · Forward evidence — 1 distinct completed origin dates out of 20 for review. 46 pending.
- A · Direction errors — A bear had 3 opposite moves in 3 completed forecasts. Test market regime controls.
- B · Forward evidence — 1 distinct completed origin dates out of 20 for review. 176 pending.
- B · Direction errors — A bull had 1 opposite moves in 2 completed forecasts. Test market regime controls.
- B · Move size — A bull had 1 below-target losses in 2 completed forecasts. Test volatility filters.
- B · Direction errors — A bear had 2 opposite moves in 3 completed forecasts. Test market regime controls.
- B · Move size — A bear had 1 below-target losses in 3 completed forecasts. Test volatility filters.
- C · Forward evidence — 0 distinct completed origin dates out of 20 for review. 79 pending.
- A · Universe coverage — 120 excluded symbols. Check coverage bias.
- A · Signal coverage — C bull has no recorded forecasts.
- B · Universe coverage — 52 excluded symbols. Check coverage bias.
- C · Universe coverage — 121 excluded symbols. Check coverage bias.

Seven-day review. Split research time equally across engines. Review the last seven days of due forecasts separately from open windows.

Thirty-day review. Resolve ledger gaps before comparing engines.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

### Earnings Disclosure Volume and Delayed Stock Repricing

Can unusually high trading volume following public earnings disclosures predict a gain exceeding 15% within ten trading sessions for individual tickers in both rising and falling markets?

[Paper](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1475-679X.2006.00193.x) · [Dataset](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) · Pending data review

Proxy tested · bull relVol>=1.5 residual5>=3 ret60>=-15 vol20>=2.5

- A · 4964/25182 (19.7%) · 3.49 percentage points versus peers
- B · 4267/21889 (19.5%) · 1.90 percentage points versus peers
- C · 4766/25182 (18.9%) · 3.85 percentage points versus peers

### Settlement Fail Surprises and Extreme Stock Moves

Do unusually large newly disclosed settlement fail balances predict absolute stock moves strictly above 15% within five trading sessions, across both rising and falling markets?

[Paper](https://doi.org/10.1016/j.jfineco.2014.07.012) · [Dataset](https://www.sec.gov/data-research/sec-markets-data/fails-deliver-data) · Pending data review

Proxy tested · bull relVol>=1.4 residual5<=-4 vol20>=3

- A · 12700/42684 (29.8%) · 4.90 percentage points versus peers
- B · 10879/36265 (30.0%) · 3.34 percentage points versus peers
- C · 13958/42684 (32.7%) · 6.19 percentage points versus peers

### Patent Grant Surprises and Extreme Stock Moves

Do unusually large weekly patent grant counts relative to an issuer's historical baseline predict extreme five-session stock moves across rising and falling markets?

[Paper](https://www.nber.org/papers/w17769) · [Dataset](https://catalog.data.gov/dataset/patent-grant-bibliographic-text-1976-present) · Pending data review

Proxy tested · bull beta60>=0.8 relVol>=1.5 residual5>=2 vol20>=3

- A · 1517/4851 (31.3%) · 5.53 percentage points versus peers
- B · 1307/4125 (31.7%) · 3.62 percentage points versus peers
- C · 1673/4851 (34.5%) · 7.46 percentage points versus peers

### Federal Contract Awards and Delayed Stock Repricing

Can a prospective engine linking newly published federal contract awards to listed companies detect unusually large subsequent stock moves across rising and falling markets?

[Paper](https://www.sciencedirect.com/science/article/pii/S0165176525001727) · [Dataset](https://www.usaspending.gov/download_center/award_data_archive) · Pending data review

Proxy tested · bull beta60>=0.8 relVol>=1.4 residual5>=3 vol20>=2.5

- A · 1721/6360 (27.1%) · 4.84 percentage points versus peers
- B · 1488/5400 (27.6%) · 3.40 percentage points versus peers
- C · 1934/6360 (30.4%) · 7.58 percentage points versus peers

### FDA Drug Recall Severity and Delayed Market Reactions

Does the first public disclosure of a Class I drug recall increase the probability of a subsequent 11% five-day stock decline compared with less severe recalls?

[Paper](https://www.sciencedirect.com/science/article/pii/S0148619516301254) · [Dataset](https://open.fda.gov/apis/drug/enforcement/) · Pending data review

Proxy tested · bear relVol>=1.5 residual5<=-4 spy20>=-2 vol20>=2

- A · 950/5011 (19.0%) · 2.62 percentage points versus peers
- B · 825/4511 (18.3%) · 1.44 percentage points versus peers
- C · 1141/5012 (22.8%) · 3.80 percentage points versus peers

## Exploratory rankings

Category C scores a move strictly above 15% in either direction from the signal close within the next five trading sessions. Direction is a hint only.

| Category | Rule | Development | Validation | 2026 to Dec 16 |
|---|---|---|---|---|
| A | bull rank20>=0.9 ret60<=-25 vol20>=5 | 361/803 (45.0%) | 727/1808 (40.2%) | 331/865 (38.3%) |
| A | bull rank20>=0.75 ret60<=-25 vol20>=5 | 676/1563 (43.3%) | 1016/2636 (38.5%) | 493/1256 (39.3%) |
| A | bull rank20>=0.9 ret60<=-10 vol20>=5 | 562/1415 (39.7%) | 1329/3491 (38.1%) | 519/1403 (37.0%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=5 | 291/608 (47.9%) | 601/1321 (45.5%) | 252/590 (42.7%) |
| B | bull rank20>=0.75 ret60<=-25 vol20>=5 | 511/1117 (45.7%) | 800/1891 (42.3%) | 342/837 (40.9%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=4 | 328/734 (44.7%) | 761/1806 (42.1%) | 310/741 (41.8%) |
| C | bear rank20>=0.9 ret60<=-25 vol20>=5 | 386/803 (48.1%) | 879/1808 (48.6%) | 530/865 (61.3%) |
| C | bull rank20>=0.9 ret60<=-25 vol20>=5 | 386/803 (48.1%) | 879/1808 (48.6%) | 530/865 (61.3%) |
| C | bull rank20>=0.25 ret60<=-25 vol20>=5 | 1916/4117 (46.5%) | 1854/4254 (43.6%) | 1073/1967 (54.6%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
