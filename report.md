# V1-D research discovery · 2026-12-16

Round 1 evaluated 33 distinct rules across 544 of 562 symbols. 18 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-16 | 16 | pending | 0 | 0 | 0 |
| B | 2026-12-16 | 12 | pending | 0 | 0 | 0 |
| C | 2026-12-16 | 7 | pending | 0 | 0 | 0 |

- A · Forward evidence — 0 distinct completed origin dates out of 20 for review. 16 pending.
- B · Forward evidence — 0 distinct completed origin dates out of 20 for review. 12 pending.
- C · Forward evidence — 0 distinct completed origin dates out of 20 for review. 7 pending.
- A · Universe coverage — 14 excluded symbols. Check coverage bias.
- B · Universe coverage — 14 excluded symbols. Check coverage bias.
- C · Universe coverage — 14 excluded symbols. Check coverage bias.
- C · Signal coverage — A bull has no recorded forecasts.
- C · Signal coverage — A bear has no recorded forecasts.
- C · Signal coverage — B bear has no recorded forecasts.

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

## Exploratory rankings

| Horizon | Rule | Development | Validation | 2026 to Dec 16 |
|---|---|---|---|---|
| A | bear relVol>=1.5 ret120<=-30 | 915/3139 (29.1%) | 1258/4341 (29.0%) | 334/1169 (28.6%) |
| A | bull residual5<=-8 ret5<=-4 | 2681/11623 (23.1%) | 3411/12811 (26.6%) | 1012/4182 (24.2%) |
| A | bull qqq20>=-5 ret20<=-15 | 1816/8496 (21.4%) | 2447/9941 (24.6%) | 836/3631 (23.0%) |
| B | bear relVol>=1.5 ret120<=-30 | 665/2464 (27.0%) | 1003/3399 (29.5%) | 256/916 (27.9%) |
| B | bull residual5<=-8 ret5<=-4 | 2274/9489 (24.0%) | 2865/10352 (27.7%) | 797/3230 (24.7%) |
| B | bull qqq20>=-5 ret20<=-15 | 1294/5575 (23.2%) | 1714/6545 (26.2%) | 571/2306 (24.8%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
