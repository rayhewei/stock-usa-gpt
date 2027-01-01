# V1 US stock and ETF close monitor

[Daily signal dashboard](dashboard/index.html) · [Dashboard guide](dashboard/README.md)

[V1-T research director](director/README.md) · [Research scorecard](director/work/report.md) · [Additional historical candidates](director/work/additional.csv)

[V1-S machine learning research](ml/README.md) compares 12 models across eight agents. [Current V1-S results](ml/work/report.md) separate ticker-level historical screens from completed forward evidence.

[Failure investigations and competing research methods](learning/README.md) run under the local V1-H supervisor. [Current review](learning/work/report.md) tracks owner responses, missed winners and frozen forward comparisons separately from Slack.

The [persistent ticker policy](ticker-policy.txt) applies to all V1 agents. One method strictly above 90% qualifies a ticker in the evidence set being reported. Other qualifying methods are optional. Review [historical records by ticker and category](qualified-tickers.csv) separately from prospective performance and live alerts.

The monitor and research agents retain [StockTicker.txt](../StockTicker.txt) as the full roster. From the December 31, 2026 refresh, each US-listed stock or ETF needs listed options, a closing price strictly above $3 and more than 100,000 shares traded in the latest completed US session. Both observations must come from the same daily bar. Missing or stale bars for listed underlyings remain in the coverage denominator. The price updater keeps the entire roster current so symbols can reenter automatically.

Eligible tickers retain their full training histories. Previously issued forecasts still settle even if a ticker leaves the screen. Historical performance depends on today's roster selection. See [the latest report](report.md), [option directory](../StockData/OptionUniverse/README.md) and [per-ticker price and volume checks](screen.csv). The GitHub monitor uses the versioned V1/optionable.csv directory outside its price cache. Refresh this copy with the roster when publishing a new option directory.

* A missing, stale or incomplete history is reported individually. Coverage begins at the first available session since 2015. A later start can reflect listing date or vendor coverage. No missing days are invented.
* A benchmark abstention means the preselected method did not signal in its chosen direction. A blank benchmark method indicates insufficient validation trials. Other methods may still issue exploratory alerts. Price targets are for the instrument as listed, including inverse and leveraged funds.
* Watch and alert files use observed precision strictly above 90%, including one-hit samples. Ranking after searching many combinations overstates likely performance. Check the historical trial counts and validation results. No guarantee of future performance is implied.
* Use node V1/audit.cjs to recheck the current scan and node V1/verify.cjs to compare active closes to Nasdaq and Stock Analysis within 0.1%. The latter is a cross-check of the latest close only.

## Test design

* The reference price is the signal close. A requires a subsequent high strictly above 111% or low strictly below 89% within five trading days. B uses 115% and 85% within ten. A and B require the predicted side. X counts either a high strictly above 115% or a low strictly below 85% within the next five sessions. Its direction is an unscored hint. If both sides cross, the predicted side still counts. A hit does not predict the exact extreme or crossing date.
* C and D use the 15 trading sessions immediately following the signal close. For C, a bullish prediction needs a high at or above 150% of that close. A bearish prediction needs a low at or below 50%. D counts either target. Exactly 50% qualifies in both categories. For a $20 close the targets are $30 and $10.
* D reports how often the upper target came first, the lower target came first, both were reached on the same first day, or neither was reached. Each frequency uses every completed historical window of the same ticker, method and hint. Daily bars cannot establish which target came first on a tie. These descriptive frequencies can be based on very small samples.
* See [data provenance](DATA.md). Use of today's ticker list is retrospective. Corporate actions and vendor revisions can affect replays.
* Seven price and volume rules and one logistic model run separately per ticker and horizon. Features use information through the close. Logistic updates use only completed windows through 2025. For each ticker and category the fixed benchmark selects a method and direction with at least ten 2022–25 predictions, maximizing (wins + 1) / (trials + 4). Selection uses no 2026 outcomes.
* Precision is hits divided by issued predictions with complete windows. Abstentions earn no credit. Each ticker, method, direction and horizon skips overlapping prediction windows independently. The 2026 score requires both origin and window end in 2026. The ongoing monitor includes completed windows originating from 2026 onward. Monitoring all methods above 90% is exploratory. The reported percentage is historical, not a probability.
* No option chains, premium performance, liquidity, fills, spreads, volatility changes or exact expiration dates were tested. A signal computed after the close may be impossible to enter at that price. Daily highs and lows do not establish executable option exits.

The five-session two-sided category is displayed as **X**. Existing data files, signed receipts and internal ledgers retain its key `C` and `category-c.csv`. The new 15-session categories use `C15` (`category-c15.csv`) and `D` (`category-d.csv`). The scanner and V1-T replay support both. The existing three-output models keep their original A, B and X targets. The V1-C candlestick agent keeps its name.

For an already frozen close, `node V1/scan.cjs --fifteen-only` and `node V1/audit.cjs --fifteen-only` create and check a separate historical study. Reports can include that study when the date, coverage and closing prices match. It cannot add forecasts or Slack alerts to the frozen close. Regular scans use all five categories.

## Operation

From the project root run `node V1/test.cjs`, `node V1/update.cjs` and `node V1/scan.cjs`. Node 24 and curl were used. Check the date in latest.json before using any report. A failed refresh leaves old reports on disk.

| Output | Contents |
|---|---|
| universe.csv | Coverage and exclusion reasons |
| alerts.csv | Active research signals with validation and monitoring counts |
| watch.csv | All qualifying combinations, including inactive ones |
| snapshot.csv | Latest close, boundaries, benchmark decision, other raw signals |
| scores.csv | All validation, 2026 test and ongoing counts. selected marks benchmark rows |
| events.csv | Scored 2026 dates, realized first crossing and directional extreme percentage |
| latest.json | Current watchlist and active alerts with counts |
| history | First successful snapshot for each close and coverage set and notification receipts |
| challengers.csv | Experimental model scores, separate from benchmark |

The scheduled task StockUsaGPT-V1-Close runs monitor.ps1 at 06:30 Tuesday through Saturday in China Standard Time. It uses the signed-in Windows account, attempts missed starts and writes monitor.log. Qualifying signals appear in a three-minute desktop popup and alerts.log once per closing date. Notifications may be missed while away. No email, trading or cloud service is configured. To stop it run `Disable-ScheduledTask -TaskName StockUsaGPT-V1-Close`. If a runtime update moves Node, update node-path.txt with the full path to node.exe. Check future splits and exceptional closures manually.

The research process refits nine logistic variants per ticker and horizon at each refresh. It varies learning rate and signal threshold, ranks each direction over 504 sessions and separately measures outcomes from December 15, 2026 forward. The leader can change automatically. Challengers remain experimental and do not issue alerts. The daily job runs local software. It does not invoke GPT agents, invent strategies or guarantee improvement.
