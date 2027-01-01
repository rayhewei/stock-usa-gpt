# V1-D research discovery · 2026-12-31

Round 56 evaluated 61 distinct rules across 3981 of 4059 symbols. 35 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-31 | 211 | 13/34 (38.2%) | 8 | 13 | 1 |
| B | 2026-12-31 | 461 | 22/145 (15.2%) | 16 | 107 | 0 |
| C | 2026-12-31 | 297 | 18/54 (33.3%) | 6 | 30 | 5 |

- A · Resolve data gaps — 1 missing windows, 0 overdue, 0 invalid entries.
- C · Resolve data gaps — 5 missing windows, 0 overdue, 0 invalid entries.
- A · Forward evidence — 6 distinct completed origin dates out of 20 for review. 211 pending.
- A · Direction errors — A bull had 1 opposite moves in 10 completed forecasts. Test market regime controls.
- A · Move size — A bull had 4 below-target losses in 10 completed forecasts. Test volatility filters.
- A · Direction errors — A bear had 5 opposite moves in 17 completed forecasts. Test market regime controls.
- A · Move size — A bear had 7 below-target losses in 17 completed forecasts. Test volatility filters.
- A · Direction errors — B bear had 2 opposite moves in 4 completed forecasts. Test market regime controls.
- A · Move size — B bear had 1 below-target losses in 4 completed forecasts. Test volatility filters.
- A · Move size — C bear had 1 below-target losses in 1 completed forecasts. Test volatility filters.
- B · Forward evidence — 6 distinct completed origin dates out of 20 for review. 461 pending.
- B · Direction errors — A bull had 9 opposite moves in 29 completed forecasts. Test market regime controls.
- B · Move size — A bull had 17 below-target losses in 29 completed forecasts. Test volatility filters.
- B · Direction errors — A bear had 7 opposite moves in 43 completed forecasts. Test market regime controls.
- B · Move size — A bear had 27 below-target losses in 43 completed forecasts. Test volatility filters.
- B · Move size — B bull had 2 below-target losses in 2 completed forecasts. Test volatility filters.
- B · Move size — B bear had 3 below-target losses in 3 completed forecasts. Test volatility filters.
- B · Move size — C bull had 24 below-target losses in 27 completed forecasts. Test volatility filters.
- B · Move size — C bear had 34 below-target losses in 41 completed forecasts. Test volatility filters.
- C · Forward evidence — 6 distinct completed origin dates out of 20 for review. 297 pending.
- C · Direction errors — A bull had 5 opposite moves in 27 completed forecasts. Test market regime controls.
- C · Move size — A bull had 11 below-target losses in 27 completed forecasts. Test volatility filters.
- C · Move size — A bear had 8 below-target losses in 8 completed forecasts. Test volatility filters.
- C · Direction errors — B bull had 1 opposite moves in 7 completed forecasts. Test market regime controls.
- C · Move size — B bull had 1 below-target losses in 7 completed forecasts. Test volatility filters.
- C · Move size — C bull had 3 below-target losses in 5 completed forecasts. Test volatility filters.
- C · Move size — C bear had 7 below-target losses in 7 completed forecasts. Test volatility filters.
- A · Universe coverage — 121 excluded symbols. Check coverage bias.
- B · Universe coverage — 75 excluded symbols. Check coverage bias.
- C · Universe coverage — 122 excluded symbols. Check coverage bias.

Seven-day review. Split research time equally across engines. Review the last seven days of due forecasts separately from open windows.

Thirty-day review. Resolve ledger gaps before comparing engines.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

### CEO Turnover Uncertainty and Extreme Stock Moves

Do unexpected CEO departures with interim replacements increase the probability of a Category C move in both rising and falling markets?

[Paper](https://www.newyorkfed.org/research/staff_reports/sr166.html) · [Dataset](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) · Pending data review

Proxy tested · bear beta60>=0.8 relVol>=1.5 residual5<=-3 vol20>=3

- A · 3470/16188 (21.4%) · 3.06 percentage points versus peers
- B · 2822/14228 (19.8%) · 1.77 percentage points versus peers
- X · 4192/16188 (25.9%) · 4.83 percentage points versus peers

### Cybersecurity Incident Disclosures and Extreme Stock Moves

Do newly disclosed cybersecurity incidents involving confidential data increase the probability of Category C extreme moves in both rising and falling markets?

[Paper](https://journals.sagepub.com/doi/abs/10.3233/JCS-2003-11308) · [Dataset](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) · Pending data review

Proxy tested · bear relVol>=1.5 residual5<=-5 vol20>=3

- A · 3693/17153 (21.5%) · 2.97 percentage points versus peers
- B · 3033/15224 (19.9%) · 1.55 percentage points versus peers
- X · 4493/17153 (26.2%) · 4.59 percentage points versus peers

### Trading Halts and Post-Resumption Extreme Moves

Does a volatility pause followed by resumed trading increase the probability of a Category C move within five sessions, across both rising and falling markets?

[Paper](https://onlinelibrary.wiley.com/doi/pdf/10.1111/j.1540-6261.1994.tb04425.x) · [Dataset](https://www.nyse.com/trade/trading-halts) · Pending data review

Proxy tested · bear relVol>=1.8 residual5<=-5 vol20>=3.5

- A · 2348/9334 (25.2%) · 4.25 percentage points versus peers
- B · 1991/8599 (23.2%) · 2.36 percentage points versus peers
- X · 2916/9334 (31.2%) · 6.02 percentage points versus peers

### Nonroutine Insider Purchases and Extreme Stock Rebounds

Can newly disclosed nonroutine insider purchases predict gains exceeding 15% within ten trading sessions for individual tickers in both rising and falling markets?

[Paper](https://www.nber.org/papers/w16454) · [Dataset](https://www.sec.gov/data-research/sec-markets-data/insider-transactions-data-sets) · Pending data review

Proxy tested · bull relative20<=-4 relVol>=1.25 residual5<=-5 vol20>=3

- A · 4436/17258 (25.7%) · 4.17 percentage points versus peers
- B · 3787/14701 (25.8%) · 2.67 percentage points versus peers
- X · 4474/17258 (25.9%) · 4.55 percentage points versus peers

### Earnings Disclosure Volume and Delayed Stock Repricing

Can unusually high trading volume following public earnings disclosures predict a gain exceeding 15% within ten trading sessions for individual tickers in both rising and falling markets?

[Paper](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1475-679X.2006.00193.x) · [Dataset](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) · Pending data review

Proxy tested · bull relVol>=1.5 residual5>=3 ret60>=-15 vol20>=2.5

- A · 4964/25182 (19.7%) · 3.49 percentage points versus peers
- B · 4267/21889 (19.5%) · 1.90 percentage points versus peers
- X · 4766/25182 (18.9%) · 3.85 percentage points versus peers

### Settlement Fail Surprises and Extreme Stock Moves

Do unusually large newly disclosed settlement fail balances predict absolute stock moves strictly above 15% within five trading sessions, across both rising and falling markets?

[Paper](https://doi.org/10.1016/j.jfineco.2014.07.012) · [Dataset](https://www.sec.gov/data-research/sec-markets-data/fails-deliver-data) · Pending data review

Proxy tested · bull relVol>=1.4 residual5<=-4 vol20>=3

- A · 12700/42684 (29.8%) · 4.90 percentage points versus peers
- B · 10879/36265 (30.0%) · 3.34 percentage points versus peers
- X · 13958/42684 (32.7%) · 6.19 percentage points versus peers

## Exploratory rankings

Category X scores a move strictly above 15% in either direction from the signal close within the next five trading sessions. Direction is a hint only.

| Category | Rule | Development | Validation | 2026 to Dec 16 |
|---|---|---|---|---|
| A | bull rank20>=0.9 ret60<=-25 vol20>=5 | 417/912 (45.7%) | 1027/2483 (41.4%) | 372/937 (39.7%) |
| A | bull rank20>=0.9 ret60<=-10 vol20>=5 | 656/1618 (40.5%) | 1908/4872 (39.2%) | 581/1574 (36.9%) |
| A | bull rank20>=0.1 ret60<=-25 vol20>=5 | 2728/5732 (47.6%) | 3587/9320 (38.5%) | 1392/3671 (37.9%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=5 | 338/687 (49.2%) | 807/1808 (44.6%) | 286/649 (44.1%) |
| B | bull rank20>=0.75 ret60<=-25 vol20>=5 | 612/1274 (48.0%) | 1184/2773 (42.7%) | 412/986 (41.8%) |
| B | bull rank20>=0.1 ret60<=-25 vol20>=5 | 1718/3471 (49.5%) | 2547/6109 (41.7%) | 961/2291 (41.9%) |
| X | bear rank20>=0.9 ret60<=-25 vol20>=5 | 463/912 (50.8%) | 1258/2483 (50.7%) | 546/937 (58.3%) |
| X | bull rank20>=0.9 ret60<=-25 vol20>=5 | 463/912 (50.8%) | 1258/2483 (50.7%) | 546/937 (58.3%) |
| X | bull rank20>=0.75 ret60<=-25 vol20>=5 | 831/1776 (46.8%) | 1858/3888 (47.8%) | 807/1483 (54.4%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
