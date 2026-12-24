# V1-D research discovery · 2026-12-23

Round 25 evaluated 51 distinct rules across 4559 of 4642 symbols. 45 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-23 | 46 | 0/3 (0.0%) | 3 | 0 | 0 |
| B | 2026-12-23 | 176 | 0/5 (0.0%) | 3 | 2 | 0 |
| C | 2026-12-23 | 87 | pending | 0 | 0 | 0 |

- A · Forward evidence — 1 distinct completed origin dates out of 20 for review. 46 pending.
- A · Direction errors — A bear had 3 opposite moves in 3 completed forecasts. Test market regime controls.
- B · Forward evidence — 1 distinct completed origin dates out of 20 for review. 176 pending.
- B · Direction errors — A bull had 1 opposite moves in 2 completed forecasts. Test market regime controls.
- B · Move size — A bull had 1 below-target losses in 2 completed forecasts. Test volatility filters.
- B · Direction errors — A bear had 2 opposite moves in 3 completed forecasts. Test market regime controls.
- B · Move size — A bear had 1 below-target losses in 3 completed forecasts. Test volatility filters.
- C · Forward evidence — 0 distinct completed origin dates out of 20 for review. 87 pending.
- A · Universe coverage — 120 excluded symbols. Check coverage bias.
- A · Signal coverage — C bull has no recorded forecasts.
- B · Universe coverage — 81 excluded symbols. Check coverage bias.
- C · Universe coverage — 127 excluded symbols. Check coverage bias.

Seven-day review. Assign 40% of research time to C for its fewest completed origin dates in 30 days. Allocate 30% to each other engine.

Thirty-day review. Continue collection. At least one engine has fewer than 20 completed origin dates in the last 30 days.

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
| A | bull rank20>=0.9 ret60<=-25 vol20>=5 | 366/807 (45.4%) | 723/1802 (40.1%) | 338/872 (38.8%) |
| A | bull rank20>=0.75 ret60<=-25 vol20>=5 | 682/1579 (43.2%) | 1013/2625 (38.6%) | 503/1260 (39.9%) |
| A | bull rank20>=0.9 ret60<=-10 vol20>=5 | 567/1422 (39.9%) | 1332/3494 (38.1%) | 532/1422 (37.4%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=5 | 293/611 (48.0%) | 595/1316 (45.2%) | 258/598 (43.1%) |
| B | bull rank20>=0.75 ret60<=-25 vol20>=5 | 513/1125 (45.6%) | 798/1886 (42.3%) | 348/838 (41.5%) |
| B | bull rank20<=0.1 ret60<=-25 vol20>=5 | 907/1909 (47.5%) | 2174/5389 (40.3%) | 1229/2536 (48.5%) |
| C | bull rank20>=0.9 ret60<=-25 vol20>=5 | 391/807 (48.5%) | 879/1802 (48.8%) | 543/872 (62.3%) |
| C | bull rank20>=0.25 ret60<=-25 vol20>=5 | 1915/4136 (46.3%) | 1841/4228 (43.5%) | 1083/1965 (55.1%) |
| C | bear beta60>=2 breadth<=0.25 vol20>=5 | 658/1492 (44.1%) | 3215/7594 (42.3%) | 2096/3942 (53.2%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
