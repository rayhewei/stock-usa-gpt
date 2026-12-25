# V1-D research discovery · 2026-12-24

Round 30 evaluated 53 distinct rules across 4574 of 4666 symbols. 53 paper forecasts for this close. 0 forward qualifications.

## Existing engines

| Engine | As of | Pending | Completed hits | Opposite moves | Below target | Missing |
|---|---|---|---|---|---|---|
| A | 2026-12-24 | 64 | 0/6 (0.0%) | 4 | 2 | 0 |
| B | 2026-12-24 | 244 | 0/14 (0.0%) | 3 | 11 | 0 |
| C | 2026-12-24 | 187 | 2/3 (66.7%) | 0 | 1 | 0 |

- A · Forward evidence — 2 distinct completed origin dates out of 20 for review. 64 pending.
- A · Direction errors — A bear had 4 opposite moves in 6 completed forecasts. Test market regime controls.
- A · Move size — A bear had 2 below-target losses in 6 completed forecasts. Test volatility filters.
- B · Forward evidence — 2 distinct completed origin dates out of 20 for review. 244 pending.
- B · Direction errors — A bull had 1 opposite moves in 2 completed forecasts. Test market regime controls.
- B · Move size — A bull had 1 below-target losses in 2 completed forecasts. Test volatility filters.
- B · Direction errors — A bear had 2 opposite moves in 7 completed forecasts. Test market regime controls.
- B · Move size — A bear had 5 below-target losses in 7 completed forecasts. Test volatility filters.
- B · Move size — C bear had 5 below-target losses in 5 completed forecasts. Test volatility filters.
- C · Forward evidence — 1 distinct completed origin dates out of 20 for review. 187 pending.
- C · Move size — A bear had 1 below-target losses in 1 completed forecasts. Test volatility filters.
- A · Universe coverage — 140 excluded symbols. Check coverage bias.
- A · Signal coverage — C bull has no recorded forecasts.
- B · Universe coverage — 61 excluded symbols. Check coverage bias.
- C · Universe coverage — 136 excluded symbols. Check coverage bias.

Seven-day review. Assign 40% of research time to C for its fewest completed origin dates in 30 days. Allocate 30% to each other engine.

Thirty-day review. Continue collection. At least one engine has fewer than 20 completed origin dates in the last 30 days.

## Proposed domains

Sources are research leads. External datasets are not ingested. Proxy results use only existing market prices and volumes. The 2022–25 comparison matches non-signalling peers by date and volatility bin with at least five peers. It cannot establish causality.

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
| A | bull rank20>=0.9 ret60<=-25 vol20>=5 | 368/809 (45.5%) | 729/1820 (40.1%) | 335/882 (38.0%) |
| A | bull rank20>=0.75 ret60<=-25 vol20>=5 | 678/1572 (43.1%) | 1017/2650 (38.4%) | 503/1279 (39.3%) |
| A | bull rank20>=0.9 ret60<=-10 vol20>=5 | 570/1425 (40.0%) | 1333/3525 (37.8%) | 528/1437 (36.7%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=5 | 295/614 (48.0%) | 601/1330 (45.2%) | 256/603 (42.5%) |
| B | bull rank20>=0.75 ret60<=-25 vol20>=5 | 514/1124 (45.7%) | 806/1903 (42.4%) | 347/851 (40.8%) |
| B | bull rank20>=0.9 ret60<=-25 vol20>=4 | 336/750 (44.8%) | 760/1820 (41.8%) | 315/755 (41.7%) |
| C | bear rank20>=0.9 ret60<=-25 vol20>=5 | 391/809 (48.3%) | 886/1820 (48.7%) | 541/882 (61.3%) |
| C | bull rank20>=0.9 ret60<=-25 vol20>=5 | 391/809 (48.3%) | 886/1820 (48.7%) | 541/882 (61.3%) |
| C | bull rank20>=0.25 ret60<=-25 vol20>=5 | 1911/4143 (46.1%) | 1854/4262 (43.5%) | 1087/1998 (54.4%) |

Historical screens are selection-biased. Only prospective observations count toward qualification. Paper research only.

[Study plans](ideas.json) · [Review](review.json) · [Tests](tests.json) · [Forward ledger](state.json)
