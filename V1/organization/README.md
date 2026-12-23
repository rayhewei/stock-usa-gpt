# V1 research organization

[GitHub run history](https://github.com/rayhewei/stock-usa-gpt/actions/workflows/v1-organization.yml) · [Current report](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-organization-state/report.md) · [Forecasts](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-organization-state/slate.json) · [Failure analysis](https://github.com/rayhewei/stock-usa-gpt/blob/codex/v1-organization-state/review.json)

## Responsibilities

```mermaid
flowchart TD
  H[V1-H supervision] --> R[A to G and I research]
  P[StockTicker and StockData] --> R
  P --> M[M market conditions]
  R --> J[J adaptive voting]
  M --> J
  J --> K[K forward validation and veto]
  K --> L[L failure review]
  L --> N[N experiment selection]
  N --> J
  N --> H
  K --> S[Paper reports only]
  Q[Existing close monitor and E ensemble] --> V[Existing qualification and price checks]
  V --> Slack
```

H supervises retries, timing and priorities. The cloud workflow checks I and the combined J–N run in addition to its earlier checks. The Windows supervisor checks the local scheduled research and can repair task paths. E still requires matching A–D snapshots. F requires E. The close monitor and E keep their existing Slack rules and receipts. None of the new departments has Slack credentials or order authority.

* **J** uses distinct calls from A–D, adaptive E, F and G, and standalone I. G stays local. Only prospective calls with the same date, close, category and due date can vote. Duplicate calls collapse. Conflicting directions abstain in A and B. In C either side can hit. J requires at least two agents, discounts shared downstream evidence, and learns smoothed category, regime and ticker weights from completed calls. The reliability estimate is a ranking feature. The joint hit estimate uses prior wins for a model and category with a neutral prior. It is initially uninformative.
* **K** freezes the first eligible slate and appends outcomes at maturity. Each entry links to the previous digest. Git history preserves cloud versions. This is tamper evidence, not write-once storage. The replay check rebuilds each version-matched decision from prior settlements and its frozen votes and settings. Only K can mark J eligible for subsequent evaluation. The operational switch remains off, including after eligibility.
* **L** records the wrong direction, shortfall, reversal, overconfidence, missing prices and moves one or two sessions late. Late moves remain misses. A flag does not prove the cause. Earnings and news attribution require separate point-in-time data.
* **M** uses SPY trend, recent volatility, breadth, sector ETF rotation, volume and gap features. Trend and volatility condition the weights. Stress raises the agreement requirement. Sector rankings are diagnostic.
* **N** retains promising configurations, replaces challengers and retires weak configurations within bounded choices of support, agreement, trend, relative volume and volatility. Configuration IDs distinguish mutations. Failure counts inform which parameter to vary. H receives research priorities. A spare GPU slot is available for G or I once it has positive lift over at least ten nonoverlapping blocks and 30 selected outcomes with none missing. The slot requires free memory, temperature headroom and the shared GPU mutex. G uses seed 405. I uses a separate trial directory. Neither can change today's forecasts. New specialist ideas are recommendations only.

## Reading the evidence

The common panel contains tickers with at least one matched agent call. The benchmark takes an equal vote on each panel row, with a deterministic tie break. J may abstain. Precision, recall, false positives, Brier score and coverage refer to that panel, not all listed stocks. Per-agent comparisons are descriptive because the agents select different rows. The evaluation compares the adaptive selection policy with the full equal-vote baseline on identical dates. It cannot establish incremental performance against the existing live alert system with different coverage.

A and B require the chosen direction to exceed 11% in five or 15% in ten trading sessions respectively. C requires either side to exceed 15% in five sessions. K uses highs and lows and excludes the origin session. Missing or revised origin prices and incomplete windows block eligibility. The existing settlement helper tolerates origin close revisions up to 0.1%. No historical replay counts as prospective evidence.

For each category K requires precision strictly above 90% overall and on nonoverlapping blocks, at least 20 blocks and 50 selected outcomes, at least five dates above 90% aggregate precision in each trend regime, positive pooled lift and at least two percentage points mean lift. A mixture of four fixed bets on per-block precision differences requires an e-value of 300 for a family of three categories and five policies. This relies on nonpositive conditional mean lift under the null and timely evidence. N variants remain diagnostic. This threshold does not cover every external agent or unbounded future policy redesign. The code fingerprint separates policy versions.

## Operation

* GitHub requests runs at 04:35, 08:35, 11:35 and 12:35 UTC Tuesday through Saturday. It reads the exact monitor price cache, with a separate state branch. Local runs use shared price histories and the public agent ledgers plus local G and I. Do not pool the ledgers.
* On this PC the Windows triggers are 10:30, 14:15, 16:15, 19:10 and 20:45 Beijing time Tuesday through Saturday. The optional GPU slot is 22:15. Run install.ps1 to register the two tasks. Create PAUSE in this directory to suspend them.
* A partial preview may be revised. Freeze when all expected feeds are current, or after 11:00 UTC on the next trading day with three current sources and at least two contributing. Require 90% price coverage and finish before 09:30 New York time. Stale or mismatched calls cannot enter. A missing close cannot be backdated.
* Run node V1/organization/replay.cjs to check the local chain. Run node --test V1/organization/*.test.cjs for controls. Local reports are under work. The optional GPU job does not run when no value has been demonstrated.
* If verification fails, inspect the prior branch commit or local backup and keep the new path in paper mode. Never reset the ledger to clear an error.
