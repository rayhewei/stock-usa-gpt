# V1-D research discovery · 2026-12-17

Round 4 evaluated 41 distinct rules across 544 of 562 symbols. 16 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-17 | 28 | pending | 0 | 0 | 0 |
| B | 2026-12-17 | 46 | pending | 0 | 0 | 0 |
| C | 2026-12-17 | 13 | pending | 0 | 0 | 0 |

- A · Forward evidence — 0 distinct completed origin dates out of 20 for review. 28 pending.
- B · Forward evidence — 0 distinct completed origin dates out of 20 for review. 46 pending.
- C · Forward evidence — 0 distinct completed origin dates out of 20 for review. 13 pending.
- A · Universe coverage — 54 excluded symbols. Check coverage bias.
- A · Signal coverage — C bull has no recorded forecasts.
- A · Signal coverage — C bear has no recorded forecasts.
- B · Universe coverage — 14 excluded symbols. Check coverage bias.
- C · Universe coverage — 54 excluded symbols. Check coverage bias.
- C · Signal coverage — B bear has no recorded forecasts.
- C · Signal coverage — C bull has no recorded forecasts.
- C · Signal coverage — C bear has no recorded forecasts.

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
| A | bear beta60>=1.5 breadth<=0.25 vol20>=5 | 759/1802 (42.1%) | 1682/4773 (35.2%) | 362/955 (37.9%) |
| A | bull qqq20<=-5 vol20>=4 | 1637/4210 (38.9%) | 2027/5828 (34.8%) | 427/1186 (36.0%) |
| A | bear beta60>=1.5 breadth>=0.25 vol20>=5 | 1487/4443 (33.5%) | 3437/10031 (34.3%) | 1267/3083 (41.1%) |
| B | bull residual5<=-8 ret5>=4 | 72/123 (58.5%) | 87/210 (41.4%) | 35/81 (43.2%) |
| B | bull rank20>=0.9 ret60>=10 vol20>=4 | 915/2529 (36.2%) | 1109/2993 (37.1%) | 266/732 (36.3%) |
| B | bear beta60>=1.5 breadth<=0.25 vol20>=5 | 530/1392 (38.1%) | 1201/3366 (35.7%) | 216/637 (33.9%) |
| C | bear beta60>=1.5 breadth<=0.25 vol20>=5 | 921/1802 (51.1%) | 2281/4773 (47.8%) | 464/955 (48.6%) |
| C | bull residual5<=-8 ret5>=4 | 69/131 (52.7%) | 107/217 (49.3%) | 45/89 (50.6%) |
| C | bear beta60>=1.5 breadth>=0.25 vol20>=5 | 1961/4443 (44.1%) | 4505/10031 (44.9%) | 1488/3083 (48.3%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
