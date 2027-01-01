# Online dashboard updates

The protected [online dashboard](https://stockusa-signals-v1.open-mole-5662.chatgpt.site/) uses a dedicated Windows task named `StockUsaGPT-V1-Dashboard-Publish`. Every two hours it checks encrypted delivery receipts from the existing GitHub workflows and publishes the latest saved V1-H research. It can run when the browser is closed. The PC must be running with the task owner signed in. The website retains its last confirmed snapshot while this PC is offline. An open dashboard checks for updates every minute.

V1-H continues to prepare research independently. The publisher reads encrypted receipts into a separate local cache. It checks them against the director's records, retains the longer consistent history and avoids duplicate signals. Viewing or refreshing the website never triggers research, a Slack message or a trade.

## Setup and recovery

1. From the project root, run `node V1/dashboard/upload.cjs init`. It creates a P-256 signing key in the ignored `V1/dashboard/work/online-private.pem` file on first use and prints only its public SPKI in base64. Keep the private file readable only by the supervisor account. On Windows, verify the owner-only ACL with `Get-Acl V1/dashboard/work/online-private.pem | Format-List Access`.
2. Install the public SPKI as the hosted verifier. The website password is independent of this signing key.
3. Run `node V1/dashboard/upload.cjs --enable` to synchronize and verify the hosted timestamp and session revisions. Success creates the local `V1/dashboard/work/online-enabled` marker.
4. Run `& ./V1/dashboard/install-publisher.ps1` in PowerShell to register the task and launch a refresh. Check `V1/dashboard/work/online-publish.log` for the latest result. A failed update retries next cycle. Run `node V1/dashboard/upload.cjs` for a manual retry without changing the schedule.

Rename the marker to pause automatic uploads. This leaves the existing online snapshot available. Run the enable command again to resume. To replace a lost signing key, install the new public SPKI on the host before enabling.

The publisher accepts only validated JSON from the local dashboard manifest and its matching dated panels. It hides local exception details, uploads changed panels before the manifest, refuses stale or incomplete replacement histories, and sends each request to a fixed HTTPS destination with redirects disabled. It does not read the Slack credentials or send messages.
