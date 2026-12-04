# SHOP prospective shadow

This bundle records a paired observation for a frozen SHOP challenger and the incumbent deployed in `rayhewei/stock-signal-gpt`. The challenger takes the opposite side when SHOP’s 15-session log return differs from XLK’s by strictly more than 0.0830500781233709. A SHA-256 digest binds the training receipt. The runner checks the installed incumbent adapter against its Git blob and calls its pure direction function. The action has no Slack step or trading credentials.

## Activation

Copy `shadow/` and `.github/workflows/shop-shadow.yml` to the corresponding paths on the target repository’s main branch. Preserve the candidate JSON bytes. Grant the workflow contents-write access for its dedicated `shop-shadow-ledger` branch. Dispatch the workflow on main once to create the activation receipt. Scheduled runs then use the same branch. The bundle itself does not activate a study.

The first decision session is the first XNYS session whose close follows the actual activation timestamp. The schedule covers 126 decision sessions, with five more trading sessions for the final outcome. Each paired record must finish after the decision session closes and strictly before the next regular open. Late runs leave a missed observation. The production CLI accepts no clock override. The Ubuntu workflow checks at 01:22, 04:22, 07:22, 10:22 and 12:22 UTC Monday through Saturday, including retries after shortened sessions.

## Evidence

The last 21 observations of SHOP and XLK come from a single commit of `water80email/stock-data-usa` where available. Historical warm-up gaps use dated Yahoo chart bars. Both current bars must exist in the completed daily upstream snapshot. The recorder preserves the actual price inputs, dates, provider hashes, upstream Git revision and real UTC capture time. Inspection of a complete Yahoo chart supplies reported split events. The contemporaneous SHOP earnings snapshot checks for recent and upcoming coverage and suppresses both rules when the scheduled release falls from decision through deadline inclusive. The S&P 500 intraday decline check is a 7% price proxy for market stress. Data-source downtime can leave missing observations. An unavailable earnings schedule produces a recorded abstention.

Each decision stores raw and gated directions for both models, including abstentions. Each outcome references the decision by digest and records five daily bars. A bullish hit requires daily high × 100 ≥ entry open × 111. A bearish hit requires daily low × 100 ≤ entry open × 89. Entry is the next regular session open. A later reported earnings date or S&P proxy event is recorded as an interruption, while the realized price result stays in the comparison. A reported split during the outcome makes raw cross-session prices unscorable. The ledger distinguishes scored, unscorable, missing and pending observations. Actual year-round halt coverage and complete earnings announcements are provider-dependent.

## Comparison

The summary reports hit precision over effective alerts and recall over realized directional opportunities in the paired observations. A day touching both targets contributes two directional opportunities. Nonoverlap support selects alerts chronologically for each rule and admits a new alert when its entry follows the previous selected alert’s fifth session. The descriptive screen requires at least 20 nonoverlapping alerts per rule, a challenger precision improvement of at least five percentage points and challenger recall at least as high as incumbent recall. Incomplete paired coverage or insufficient support yields an inconclusive result. The recorder never promotes a strategy.

Raw ungated alerts and hits are also retained so feed-related abstentions remain visible. The last outcome can be ingested for seven calendar days after it matures. This ingestion grace never creates additional decisions or extends a price horizon.

The independent boundary tests run with `python shadow/test_record.py` using the workflow dependencies. The retained incumbent source snapshot is a fixture. Production always checks the installed adapter. Within the original research workspace, `python verify_historical.py` replays all 762 deployed rule decisions against the previously examined 381 paired dates.
