# V1-D research discovery · 2026-12-22

Round 20 evaluated 50 distinct rules across 544 of 562 symbols. 30 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-21 | 49 | pending | 0 | 0 | 0 |
| B | 2026-12-21 | 143 | pending | 0 | 0 | 0 |
| C | 2026-12-22 | 85 | pending | 0 | 0 | 0 |

- A · Refresh stale ledger — Latest snapshot dated 2026-12-21
- B · Refresh stale ledger — Latest snapshot dated 2026-12-21
- A · Forward evidence — 0 distinct completed origin dates out of 20 for review. 49 pending.
- B · Forward evidence — 0 distinct completed origin dates out of 20 for review. 143 pending.
- C · Forward evidence — 0 distinct completed origin dates out of 20 for review. 85 pending.
- A · Universe coverage — 16 excluded symbols. Check coverage bias.
- A · Signal coverage — C bull has no recorded forecasts.
- B · Universe coverage — 16 excluded symbols. Check coverage bias.
- C · Universe coverage — 34 excluded symbols. Check coverage bias.

Seven-day review. Split research time equally across engines. Review the last seven days of due forecasts separately from open windows.

Thirty-day review. Resolve ledger gaps before comparing engines.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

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
| A | bull rank20<=0.75 ret60<=-25 vol20>=5 | 1537/3473 (44.3%) | 1794/4453 (40.3%) | 499/1245 (40.1%) |
| A | bull rank20<=0.25 ret60<=-25 vol20>=5 | 1059/2485 (42.6%) | 1448/3589 (40.3%) | 444/1059 (41.9%) |
| A | bull rank20<=0.9 ret60<=-25 vol20>=5 | 1635/3681 (44.4%) | 1881/4699 (40.0%) | 509/1294 (39.3%) |
| B | bull rank20<=0.1 ret60<=-25 vol20>=5 | 513/1160 (44.2%) | 745/1699 (43.8%) | 218/485 (44.9%) |
| B | bull rank20<=0.25 ret60<=-25 vol20>=5 | 697/1505 (46.3%) | 945/2179 (43.4%) | 268/603 (44.4%) |
| B | bull rank20<=0.75 ret60<=-25 vol20>=5 | 952/2041 (46.6%) | 1119/2642 (42.4%) | 306/694 (44.1%) |
| C | bear beta60>=2 breadth<=0.25 vol20>=5 | 558/1054 (52.9%) | 1785/3484 (51.2%) | 461/957 (48.2%) |
| C | bull rank20>=0.9 ret60>=25 vol20>=5 | 1200/2373 (50.6%) | 1543/3006 (51.3%) | 355/714 (49.7%) |
| C | bull rank20>=0.1 ret60>=25 vol20>=5 | 1617/3338 (48.4%) | 2077/4205 (49.4%) | 560/1146 (48.9%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
