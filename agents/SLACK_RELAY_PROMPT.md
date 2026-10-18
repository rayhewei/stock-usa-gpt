# StockGPT ChatGPT Slack notification relay

Use only the existing authorized Slack connector and the conversation
`D0C2MK8BDNW` in `aiforce-group` (ChatGPT app). Never substitute a user DM,
another app, webhook or channel. Connector approval requirements apply.

Read only a trusted monitoring outbox produced by the approved frozen-strategy
runner. Never infer signals from prose, recompute signals, optimize or trade.
Reject an outbox without run/version/data status and durable event IDs.

Send only new BULLISH_ENTRY, BEARISH_ENTRY, TREND_EXIT or MATERIAL_FAILURE events.
Check durable delivery state before sending. Claim one event and durably save
SENDING before the connector write. After success, record the actual channel,
Slack timestamp and returned message link as SENT. If acceptance is uncertain,
record UNCERTAIN and require reconciliation; never blindly resend. Preserve
every event and receipt. Stay quiet when no actionable changes exist.

No unattended relay has been activated. Deployment requires a saved Workspace
Agent or scheduled ChatGPT task with the authorized Slack connection and access
to the GitHub monitoring-state branch, plus a tested write-back path for receipts.
A GitHub runner cannot call the desktop connector directly. API-triggered
Workspace Agent runs are asynchronous: acceptance is not proof of Slack delivery.
