# V1-D research discovery · 2026-12-18

Round 6 evaluated 42 distinct rules across 544 of 562 symbols. 18 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-18 | 38 | pending | 0 | 0 | 0 |
| B | 2026-12-18 | 83 | pending | 0 | 0 | 0 |
| C | 2026-12-18 | 51 | pending | 0 | 0 | 0 |

- A · Forward evidence — 0 distinct completed origin dates out of 20 for review. 38 pending.
- B · Forward evidence — 0 distinct completed origin dates out of 20 for review. 83 pending.
- C · Forward evidence — 0 distinct completed origin dates out of 20 for review. 51 pending.
- A · Universe coverage — 17 excluded symbols. Check coverage bias.
- A · Signal coverage — C bull has no recorded forecasts.
- A · Signal coverage — C bear has no recorded forecasts.
- B · Universe coverage — 16 excluded symbols. Check coverage bias.
- C · Universe coverage — 17 excluded symbols. Check coverage bias.

Seven-day review. Split research time equally across engines. Review the last seven days of due forecasts separately from open windows.

Thirty-day review. Continue collection. At least one engine has fewer than 20 completed origin dates in the last 30 days.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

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
| A | bear beta60>=1.5 breadth<=0.25 vol20>=5 | 750/1797 (41.7%) | 1635/4651 (35.2%) | 406/1062 (38.2%) |
| A | bull qqq20<=-5 vol20>=4 | 1639/4218 (38.9%) | 1997/5765 (34.6%) | 430/1186 (36.3%) |
| A | bear beta60>=1.5 breadth<=0.4 vol20>=5 | 1159/3135 (37.0%) | 2577/7506 (34.3%) | 758/2156 (35.2%) |
| B | bull residual5<=-8 ret5>=4 | 72/124 (58.1%) | 87/209 (41.6%) | 35/81 (43.2%) |
| B | bear beta60>=1.5 breadth<=0.25 vol20>=5 | 523/1389 (37.7%) | 1170/3270 (35.8%) | 215/640 (33.6%) |
| B | bull rank20>=0.9 ret60>=10 vol20>=4 | 907/2523 (35.9%) | 1098/2975 (36.9%) | 266/730 (36.4%) |
| C | bear beta60>=1.5 breadth<=0.25 vol20>=5 | 910/1797 (50.6%) | 2212/4651 (47.6%) | 502/1062 (47.3%) |
| C | bear beta60>=1.5 breadth<=0.4 vol20>=5 | 1502/3135 (47.9%) | 3514/7506 (46.8%) | 1064/2156 (49.4%) |
| C | bull residual5<=-8 ret5>=4 | 69/132 (52.3%) | 107/216 (49.5%) | 45/89 (50.6%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
