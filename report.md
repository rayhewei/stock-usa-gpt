# V1-D research discovery · 2026-12-29

Round 49 evaluated 59 distinct rules across 4558 of 4660 symbols. 72 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-29 | 199 | 2/11 (18.2%) | 4 | 5 | 0 |
| B | 2026-12-29 | 437 | 7/50 (14.0%) | 8 | 35 | 0 |
| C | 2026-12-29 | 274 | 6/15 (40.0%) | 0 | 9 | 0 |

- A · Forward evidence — 4 distinct completed origin dates out of 20 for review. 199 pending.
- A · Direction errors — A bear had 4 opposite moves in 10 completed forecasts. Test market regime controls.
- A · Move size — A bear had 4 below-target losses in 10 completed forecasts. Test volatility filters.
- A · Move size — C bear had 1 below-target losses in 1 completed forecasts. Test volatility filters.
- B · Forward evidence — 4 distinct completed origin dates out of 20 for review. 437 pending.
- B · Direction errors — A bull had 6 opposite moves in 9 completed forecasts. Test market regime controls.
- B · Move size — A bull had 3 below-target losses in 9 completed forecasts. Test volatility filters.
- B · Direction errors — A bear had 2 opposite moves in 18 completed forecasts. Test market regime controls.
- B · Move size — A bear had 12 below-target losses in 18 completed forecasts. Test volatility filters.
- B · Move size — C bull had 5 below-target losses in 7 completed forecasts. Test volatility filters.
- B · Move size — C bear had 15 below-target losses in 16 completed forecasts. Test volatility filters.
- C · Forward evidence — 3 distinct completed origin dates out of 20 for review. 274 pending.
- C · Move size — A bull had 2 below-target losses in 7 completed forecasts. Test volatility filters.
- C · Move size — A bear had 4 below-target losses in 4 completed forecasts. Test volatility filters.
- C · Move size — C bear had 3 below-target losses in 3 completed forecasts. Test volatility filters.
- A · Universe coverage — 127 excluded symbols. Check coverage bias.
- B · Universe coverage — 74 excluded symbols. Check coverage bias.
- C · Universe coverage — 129 excluded symbols. Check coverage bias.

Seven-day review. Assign 40% of research time to C for its fewest completed origin dates in 30 days. Allocate 30% to each other engine.

Thirty-day review. Continue collection. At least one engine has fewer than 20 completed origin dates in the last 30 days.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

### CEO Turnover Uncertainty and Extreme Stock Moves

Do unexpected CEO departures with interim replacements increase the probability of a Category C move in both rising and falling markets?

[Paper](https://www.newyorkfed.org/research/staff_reports/sr166.html) · [Dataset](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) · Pending data review

Proxy tested · bear beta60>=0.8 relVol>=1.5 residual5<=-3 vol20>=3

- A · 3470/16188 (21.4%) · 3.06 percentage points versus peers
- B · 2822/14228 (19.8%) · 1.77 percentage points versus peers
- C · 4192/16188 (25.9%) · 4.83 percentage points versus peers

### Cybersecurity Incident Disclosures and Extreme Stock Moves

Do newly disclosed cybersecurity incidents involving confidential data increase the probability of Category C extreme moves in both rising and falling markets?

[Paper](https://journals.sagepub.com/doi/abs/10.3233/JCS-2003-11308) · [Dataset](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) · Pending data review

Proxy tested · bear relVol>=1.5 residual5<=-5 vol20>=3

- A · 3693/17153 (21.5%) · 2.97 percentage points versus peers
- B · 3033/15224 (19.9%) · 1.55 percentage points versus peers
- C · 4493/17153 (26.2%) · 4.59 percentage points versus peers

### Trading Halts and Post-Resumption Extreme Moves

Does a volatility pause followed by resumed trading increase the probability of a Category C move within five sessions, across both rising and falling markets?

[Paper](https://onlinelibrary.wiley.com/doi/pdf/10.1111/j.1540-6261.1994.tb04425.x) · [Dataset](https://www.nyse.com/trade/trading-halts) · Pending data review

Proxy tested · bear relVol>=1.8 residual5<=-5 vol20>=3.5

- A · 2348/9334 (25.2%) · 4.25 percentage points versus peers
- B · 1991/8599 (23.2%) · 2.36 percentage points versus peers
- C · 2916/9334 (31.2%) · 6.02 percentage points versus peers

### Nonroutine Insider Purchases and Extreme Stock Rebounds

Can newly disclosed nonroutine insider purchases predict gains exceeding 15% within ten trading sessions for individual tickers in both rising and falling markets?

[Paper](https://www.nber.org/papers/w16454) · [Dataset](https://www.sec.gov/data-research/sec-markets-data/insider-transactions-data-sets) · Pending data review

Proxy tested · bull relative20<=-4 relVol>=1.25 residual5<=-5 vol20>=3

- A · 4436/17258 (25.7%) · 4.17 percentage points versus peers
- B · 3787/14701 (25.8%) · 2.67 percentage points versus peers
- C · 4474/17258 (25.9%) · 4.55 percentage points versus peers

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

## Exploratory rankings

Category C scores a move strictly above 15% in either direction from the signal close within the next five trading sessions. Direction is a hint only.

| Category | Rule | Development | Validation | 2026 to Dec 16 |
|---|---|---|---|---|
| A | bull rank20>=0.9 ret60<=-25 vol20>=5 | 366/807 (45.4%) | 723/1805 (40.1%) | 328/852 (38.5%) |
| A | bull rank20>=0.75 ret60<=-25 vol20>=5 | 677/1572 (43.1%) | 1008/2618 (38.5%) | 490/1238 (39.6%) |
| A | bull rank20>=0.9 ret60<=-10 vol20>=5 | 567/1419 (40.0%) | 1324/3491 (37.9%) | 523/1410 (37.1%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=5 | 293/612 (47.9%) | 593/1316 (45.1%) | 249/581 (42.9%) |
| B | bull rank20>=0.75 ret60<=-25 vol20>=5 | 511/1121 (45.6%) | 796/1878 (42.4%) | 339/824 (41.1%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=4 | 333/747 (44.6%) | 752/1802 (41.7%) | 307/730 (42.1%) |
| C | bear rank20>=0.9 ret60<=-25 vol20>=5 | 391/807 (48.5%) | 874/1805 (48.4%) | 528/852 (62.0%) |
| C | bull rank20>=0.9 ret60<=-25 vol20>=5 | 391/807 (48.5%) | 874/1805 (48.4%) | 528/852 (62.0%) |
| C | bear rank20>=0.25 ret60<=-25 vol20>=5 | 1909/4130 (46.2%) | 1830/4213 (43.4%) | 1062/1933 (54.9%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
