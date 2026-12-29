# V1-D research discovery · 2026-12-28

Round 47 evaluated 57 distinct rules across 4560 of 4662 symbols. 57 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-28 | 136 | 1/7 (14.3%) | 4 | 2 | 0 |
| B | 2026-12-28 | 343 | 5/26 (19.2%) | 5 | 16 | 0 |
| C | 2026-12-28 | 223 | 5/11 (45.5%) | 0 | 6 | 0 |

- A · Forward evidence — 3 distinct completed origin dates out of 20 for review. 136 pending.
- A · Direction errors — A bear had 4 opposite moves in 7 completed forecasts. Test market regime controls.
- A · Move size — A bear had 2 below-target losses in 7 completed forecasts. Test volatility filters.
- B · Forward evidence — 3 distinct completed origin dates out of 20 for review. 343 pending.
- B · Direction errors — A bull had 3 opposite moves in 4 completed forecasts. Test market regime controls.
- B · Move size — A bull had 1 below-target losses in 4 completed forecasts. Test volatility filters.
- B · Direction errors — A bear had 2 opposite moves in 11 completed forecasts. Test market regime controls.
- B · Move size — A bear had 6 below-target losses in 11 completed forecasts. Test volatility filters.
- B · Move size — C bull had 1 below-target losses in 2 completed forecasts. Test volatility filters.
- B · Move size — C bear had 8 below-target losses in 9 completed forecasts. Test volatility filters.
- C · Forward evidence — 2 distinct completed origin dates out of 20 for review. 223 pending.
- C · Move size — A bull had 2 below-target losses in 6 completed forecasts. Test volatility filters.
- C · Move size — A bear had 3 below-target losses in 3 completed forecasts. Test volatility filters.
- C · Move size — C bear had 1 below-target losses in 1 completed forecasts. Test volatility filters.
- A · Universe coverage — 136 excluded symbols. Check coverage bias.
- B · Universe coverage — 73 excluded symbols. Check coverage bias.
- C · Universe coverage — 138 excluded symbols. Check coverage bias.

Seven-day review. Assign 40% of research time to C for its fewest completed origin dates in 30 days. Allocate 30% to each other engine.

Thirty-day review. Continue collection. At least one engine has fewer than 20 completed origin dates in the last 30 days.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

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

### Patent Grant Surprises and Extreme Stock Moves

Do unusually large weekly patent grant counts relative to an issuer's historical baseline predict extreme five-session stock moves across rising and falling markets?

[Paper](https://www.nber.org/papers/w17769) · [Dataset](https://catalog.data.gov/dataset/patent-grant-bibliographic-text-1976-present) · Pending data review

Proxy tested · bull beta60>=0.8 relVol>=1.5 residual5>=2 vol20>=3

- A · 1517/4851 (31.3%) · 5.53 percentage points versus peers
- B · 1307/4125 (31.7%) · 3.62 percentage points versus peers
- C · 1673/4851 (34.5%) · 7.46 percentage points versus peers

## Exploratory rankings

Category C scores a move strictly above 15% in either direction from the signal close within the next five trading sessions. Direction is a hint only.

| Category | Rule | Development | Validation | 2026 to Dec 16 |
|---|---|---|---|---|
| A | bull rank20>=0.9 ret60<=-25 vol20>=5 | 367/808 (45.4%) | 726/1812 (40.1%) | 332/865 (38.4%) |
| A | bull rank20>=0.75 ret60<=-25 vol20>=5 | 679/1574 (43.1%) | 1012/2633 (38.4%) | 500/1254 (39.9%) |
| A | bull rank20>=0.9 ret60<=-10 vol20>=5 | 569/1424 (40.0%) | 1334/3517 (37.9%) | 526/1417 (37.1%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=5 | 295/613 (48.1%) | 600/1324 (45.3%) | 255/591 (43.1%) |
| B | bull rank20>=0.75 ret60<=-25 vol20>=5 | 514/1124 (45.7%) | 800/1888 (42.4%) | 347/832 (41.7%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=4 | 336/749 (44.9%) | 759/1811 (41.9%) | 314/743 (42.3%) |
| C | bear rank20>=0.9 ret60<=-25 vol20>=5 | 391/808 (48.4%) | 878/1812 (48.5%) | 534/865 (61.7%) |
| C | bull rank20>=0.9 ret60<=-25 vol20>=5 | 391/808 (48.4%) | 878/1812 (48.5%) | 534/865 (61.7%) |
| C | bear rank20>=0.25 ret60<=-25 vol20>=5 | 1910/4134 (46.2%) | 1838/4240 (43.3%) | 1072/1956 (54.8%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
