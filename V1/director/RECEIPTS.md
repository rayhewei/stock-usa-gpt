# V1-T delivery evidence

V1-T measures the underlying stock price outcome of each signal line accepted by Slack. Acceptance does not establish that a person opened the message, entered a trade or made a profit.

## Evidence and scoring

* A successful Slack DM response records the exact lines and their contributing methods. V1-T retains each method for investigation and counts each line once in the overall and per-level statistics. The date-only duplicate marker stays in place even if receipt export fails.
* A clean check with zero lines records an empty event. An approval, preview, paper forecast, desktop alert or failed request cannot establish a Slack delivery. Pre-deployment history without itemized receipts remains unknown.
* The report shows the most recent observed close per source. Current coverage is observed when both sources have evidence for the requested close, partial when only some history is available and unavailable when no valid history is present. Counts refer only to confirmed records. A null accuracy means no completed measured outcomes.
* The scoring window starts after the original close and ends after five sessions for A and C or ten for B. A and B use the predicted side. C accepts either side. Exact touches do not count. Incomplete windows and revised entry prices outside the existing tolerance stay unresolved. Issued forecasts remain eligible for settlement if a ticker later leaves the price screen.
* Delivery results have no power to qualify a method, promote an experiment or send a message. An individual ticker's evidence stays separate.

## Deployment and recovery

Keep the matching public key in `V1/director/receipt-public.pem` and private key in the ignored local file `V1/director/work/receipt-private.pem`. Back up the private file securely offline. Never upload it or the local `work` directory. Running `node V1/director/receipt-crypto.cjs init` locally verifies an existing pair. It generates a pair only if both files are absent and stops if a file is missing or the keys disagree. On another machine, restore the matching private key from backup before syncing.

Deploy the director receipt modules, public key, sender and both workflow updates together. The existing GitHub Actions branch-write permission is sufficient. No additional Slack or GitHub secret is needed. The monitor and ensemble save encrypted histories to `codex/v1-receipts-monitor` and `codex/v1-receipts-ensemble`. A clean check and a successful DM use the same envelope format.

Only the hosted runner's temporary workspace contains the sanitized receipt before encryption. Each encrypted event uses a new AES-256-GCM key wrapped with RSA-OAEP and SHA-256. The encrypted data includes the source, close, UTC minute, ticker, category, method, direction, level, price, due date, signal grouping and evidence counts. The receipt excludes Slack text, recipient, channel, message ID and token. Public branch and commit activity, cadence and approximate padded sizes remain visible. Source authenticity relies on repository write permissions. Protect the receipt branches against unauthorized updates.

V1-H periodically runs `node V1/director/receipt-sync.cjs`. It reads the public branches of `rayhewei/stock-usa-gpt` or the repository specified by `V1_RECEIPTS_REPO`. The desktop decrypts records locally, checks source and ordering, validates timestamps and evidence, and rejects revisions or rollback of confirmed history. A failed fetch retains existing evidence. The director reads local receipts even while offline. Rerun the sync after restoring a key or resolving a repository outage.
