# StockUSA daily signal dashboard

The [password-protected online dashboard](https://stockusa-signals-v1.open-mole-5662.chatgpt.site/) has a separate [publisher that runs every two hours](PUBLISHING.md). The local copy below remains available offline.

Open [index.html](index.html) in a current version of Chrome or Edge. Keep the dashboard folder together. No local server, sign-in or network connection is needed to read saved sessions. The page is read-only. It cannot issue predictions, send messages or place trades.

## Daily use

From the December 31, 2026 refresh, Data & definitions shows how many optionable US stocks and ETFs closed above $3 and traded more than 100,000 shares in the same session. Earlier sessions retain their original price screen. Cross-screen count differences are excluded from daily change comparisons.

* The latest available US close opens by default. Use the arrows, trading date menu or History to switch sessions. Selecting an older day keeps it open during updates. Latest returns to the newest close.
* The dashboard checks local data every minute while visible and when the browser tab becomes visible. The refresh button rereads the saved reports. V1-H runs V1-T on its existing 15-minute schedule while the PC is on. GitHub evidence and encrypted receipt synchronization have separate 30-minute cooldowns. A refresh does not force a market scan or Slack delivery.
* Select **Qualified tickers** for the unique ticker list. The default requires one method strictly above 90% and at least five completed historical predictions on that ticker. Select **All historical** to see smaller samples. Other filters show prospective accuracy, forward validation and additional T findings. The largest completed sample represents the ticker in the table. Select a row for each separate method, direction, category and record.
* Select **Slack signals** to compare approvals with actual delivery. Filter by category, level or delivery, then select a row for targets, evidence and settlement. Level 1 is a historical opportunity. Level 2 requires the existing forward validation checks. An unknown delivery has no confirmed outcome. Legacy messages predate the two levels.
* The delivery ring compares confirmed delivered signals with approved signals when those totals can be reconciled. It does not measure price prediction accuracy. The first-move bars are historical frequencies. Category X scores movement over 15% in either direction in five trading sessions. A and B require the indicated side to exceed 11% in five sessions or 15% in ten.
* C requires a move of at least 50% in the indicated direction within the next 15 trading sessions. D counts the same move in either direction. The reference price is the signal close. A daily high or low touching the target qualifies. D shows the historical frequency of each side reaching its target first for the same method and hint. The denominator includes same-day ties and misses. A dash in history means the category was unavailable.
* Export CSV uses the filtered results across all pages. Each matching method gets its own row. History exports a daily summary. The History change column compares unique five-prediction ticker counts on consecutive sessions with the same research scope, roster size and categories. Additions can reflect price reentry or coverage changes.

## Hit details

On the **Slack signals** tab, each X or D method shows the share of its completed predictions in which the bullish target or bearish target was reached first. Open a signal to see the sample size, same-day ties and misses. The percentages are historical frequencies, with forward results labeled separately. Several methods on one signal keep separate percentages.

The dashboard reads the distribution stored with the alert. For older receipts without this information, it checks each verified winning window through the original signal date and uses the original completed count for the denominator. An incomplete record is marked unavailable. No later price outcome enters this calculation.

Select **View hit moves** on a delivered Slack signal. The table for each method lists the forecast date and closing price, the first session that reached the target, the end of its trading window and the largest qualifying stock move with its date. **Export hits** downloads one row per winning prediction. The regular CSV also includes the moves per method.

* A, B and C show the highest high for a bullish call or the lowest low for a bearish call. A signed percentage equals 100 × (extreme / forecast close − 1). These percentages measure the underlying stock. They do not estimate option returns.
* D and X show both extremes when both targets were reached. That window still counts once. The high or low may occur after the first hit. Daily prices cannot establish intraday ordering.
* Historical hits come from replaying the same ticker, method, hint and category through the original signal close. Forward hits come from independently recorded predictions settled by that date. A later win on the displayed signal appears separately after the full window closes.
* The page distinguishes missing records, zero completed predictions and completed predictions with no hits. Missing data never counts as a win. The dashboard keeps previously verified details when a rolling source expires.

## Data and maintenance

V1-T calls [build.cjs](build.cjs) after its reports and CSVs are published. Run `node V1/dashboard/build.cjs` from the project root to rebuild from saved inputs without running the researchers. Run `node --test V1/dashboard/*.test.cjs` for dashboard checks. The normal V1-H log in `V1/supervisor/private/director.log` shows any publication warnings.

The dashboard retains dated compressed research panels and a delivery history in its ignored `work` directory. Keep those files private and backed up. The page loads only the selected session's method detail. A later receipt can update a prior signal, and a previously issued signal can settle after its ticker exits the $9 screen. No generated page includes the Slack token, private key, user IDs or message text.

Earlier qualification views use only the archived V1-A records when V1-T method evidence is unavailable. The initial legacy import uses messages verified against the archived December 15–18, 2026 signals above $9. The December 18 messages lacked method counts, so those fields come from matching archived records. December 24 uses the [reconciled Slack export](../director/work/slack-signals-2026-12-24.csv) checked against the actual message. This explains why it has verified delivery counts even though the earlier V1-T scorecard lacked monitor receipts for that date. Future checks use the existing authenticated local evidence, GitHub audit and encrypted receipt pipeline. Missing evidence remains labeled separately.

If the local price history cannot reproduce a delivered method, the scheduled publisher can recover a dated copy under `StockData/SignalHistory`. It checks the Nasdaq prices against Stock Analysis for the evaluation period, matches the original signal close and requires the method replay to reproduce the counts. Recovery leaves ordinary scanner inputs and issued forecasts unchanged.

The [standing ticker policy](../ticker-policy.txt) continues to govern qualification and live eligibility.
