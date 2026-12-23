# V1-D research discovery · 2026-12-22

Round 22 evaluated 50 distinct rules across 4533 of 4630 symbols. 12 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-22 | 31 | pending | 0 | 0 | 0 |
| B | 2026-12-22 | 105 | pending | 0 | 0 | 0 |
| C | 2026-12-22 | 40 | pending | 0 | 0 | 0 |

- A · Forward evidence — 0 distinct completed origin dates out of 20 for review. 31 pending.
- B · Forward evidence — 0 distinct completed origin dates out of 20 for review. 105 pending.
- C · Forward evidence — 0 distinct completed origin dates out of 20 for review. 40 pending.
- A · Universe coverage — 104 excluded symbols. Check coverage bias.
- A · Signal coverage — C bull has no recorded forecasts.
- B · Universe coverage — 79 excluded symbols. Check coverage bias.
- C · Universe coverage — 128 excluded symbols. Check coverage bias.

Seven-day review. Split research time equally across engines. Review the last seven days of due forecasts separately from open windows.

Thirty-day review. Continue collection. At least one engine has fewer than 20 completed origin dates in the last 30 days.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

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
| A | bull rank20>=0.9 ret60<=-25 vol20>=5 | 362/805 (45.0%) | 719/1789 (40.2%) | 323/831 (38.9%) |
| A | bull rank20>=0.75 ret60<=-25 vol20>=5 | 680/1573 (43.2%) | 1002/2614 (38.3%) | 475/1205 (39.4%) |
| A | bull rank20>=0.9 ret60<=-10 vol20>=5 | 566/1420 (39.9%) | 1321/3475 (38.0%) | 511/1369 (37.3%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=5 | 293/609 (48.1%) | 590/1305 (45.2%) | 250/573 (43.6%) |
| B | bull rank20>=0.75 ret60<=-25 vol20>=5 | 514/1122 (45.8%) | 791/1876 (42.2%) | 330/803 (41.1%) |
| B | bull rank20<=0.1 ret60<=-25 vol20>=5 | 912/1911 (47.7%) | 2159/5351 (40.3%) | 1185/2447 (48.4%) |
| C | bull rank20>=0.9 ret60<=-25 vol20>=5 | 387/805 (48.1%) | 866/1789 (48.4%) | 513/831 (61.7%) |
| C | bear beta60>=2 breadth<=0.25 vol20>=5 | 663/1496 (44.3%) | 3204/7593 (42.2%) | 2002/3801 (52.7%) |
| C | bull rank20>=0.75 ret60<=-25 vol20>=5 | 683/1573 (43.4%) | 1216/2614 (46.5%) | 711/1205 (59.0%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
