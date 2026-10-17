# Research to approved monitoring

Status: engineering implementation, production disabled. No qualified strategy
is presently registered. A historical 100% SUCCESS rate counts completed OOS
trades only; it does not promise future accuracy or detection of every trend.

## Historical research first

`config/historical_research.yaml` is the current AA development policy: five
calendar years through the latest completed session at its reproducible as-of
date, then first-60% development only. On 2026-10-17 the window has 1,255 exchange
sessions (2021-10-18 through 2026-10-16); 753 development sessions end 2024-10-15.
Prior development reuse does not establish independent selection/OOS evidence.
The original protected legacy OOS cannot be moved into development. The isolated
historical loader binds Data/Features approvals, source hashes and window dates.

The scheduled quarterly earnings calendar uses attributed issuer-wire UTC
publication/revision timestamps. Current bodies are available at dateModified,
not retroactively at datePublished. After-close notices preserve explicit time
intervals; the earnings engine rejects an interval unless both endpoints imply
identical execution/blackout boundaries. Exact release times are never guessed
from conference-call times. Unscheduled preliminary news is retained separately;
the calendar cannot anticipate those events. This scope and the recorded daily
bar finalization assumption require explicit acceptance before production use.

Run `python -m src.historical_research --symbol AA --test-report <fresh full-suite
report>`. The Master CLI defaults to historical development. Explicit `--mode
clean_two_stage` retains untouched selection/OOS requirements. Historical
research cannot activate monitoring, grant clean OOS qualification or dispatch
independent evaluation with `--validate`.

## Optional prospective cohort for fresh independent evidence

`config/prospective_collection.yaml` proposes 500 new XNYS sessions starting
2026-10-19, shared across the five symbols and SPY/XLB. This is a preregistration
proposal, not a new research approval. It leaves research_rules.yaml unchanged:
300 development sessions (225 discovery, 75 reserved competition) and 200 locked
OOS sessions. The existing embargo and overlapping-label purging still apply.
Five hundred sessions is an explicit collection budget, not a claim that it
provides adequate trade evidence. A strategy may never qualify.

Only the Data role may inspect sealed collection. Strategy code receives only
approved discovery partitions. Enforce separate storage credentials or accounts
in deployment; Python scope checks and file hashes alone do not provide operating
system isolation. Do not publish sealed prices to the source-code repository.

Capture raw prices/actions and benchmark observations after each completed US
session, including source URL/parameters, HTTP status, content SHA256 and actual
retrieval time. Preserve every revision as another snapshot. Yahoo is an initial
capture source, not sufficient independent verification. Add a licensed or
otherwise trustworthy independent price/action source before Data approval.

Collect issuer earnings schedule notices when first published, and each revision
and actual earnings release. Preserve raw page, explicit publication timezone,
observed-at UTC, scheduled time/session, event ID and provenance. The date a
collector first observes a notice is the earliest conservative known-at time
unless contemporaneous publication evidence proves otherwise. An after-the-fact
earnings calendar cannot supply historical advance knowledge. A late notice
cannot silently authorize an impossible earlier exit. Point-in-time news capture
is a remaining provider connection, not implemented by the Yahoo price endpoint.

Pre-register the complete cohort dates and hashes, time budgets, eligible search
methods, thresholds, trade accounting and competition procedure before research.
After discovery is sealed, complete both stages, freeze finalists and consume
reserved selection once. Freeze the winner before independent OOS access. Keep
failed candidates/results; no replacement using the same OOS outcomes. Expand
research beyond AA only after current-source AA engineering acceptance.

Legacy quarantine is dataset-specific. The two-stage runner checks the actual
approved cohort manifest and its dates against preserved legacy exposure, rather
than allowing an old global contamination flag to permanently block all later
cohorts for the ticker. All Data, Features and engine-test gates still apply.
An approval flag cannot relabel old development or protected old OOS as a fresh
cohort. `python -m src.research_exposure --symbol AA` writes a metadata-only
exposure review without opening prices or OOS results. A completed quarantine
review does not approve an absent or uncollected dataset. Retrospective
exploratory research requires a separately authorized protocol and cannot qualify
a model for monitoring under the strict two-stage rules.
The metadata-only `config/exposure_register.yaml` preserves known AA exposure in
clean source checkouts even when private `locks/AA.json` is absent. When present,
the lock must match its registered hash; deleting private files cannot erase the
documented exposure. The register grants no data or strategy approval.

## Local execution

Use `.venv/Scripts/python.exe` on Windows or `.venv/bin/python` on Linux.

```powershell
.venv/Scripts/python.exe -m src.prospective_collection
.venv/Scripts/python.exe scripts/run_research_tests.py
.venv/Scripts/python.exe -m src.monitor_daily
```

The collector preserves raw responses under `data/prospective/<UTC run>/` and
never sets research approval. Before the first prospective close it reports
WAITING_FOR_FIRST_PROSPECTIVE_SESSION without fetching legacy locked prices.
The monitor defaults to a dry run; it writes a daily JSON report and JSONL ledger
without advancing live state or sending messages.

After a genuinely qualified independent run:

```powershell
.venv/Scripts/python.exe -m src.strategy_registry prepare --winner <winner.json> --validation <independent_oos_validation.json> --output <new-package>
.venv/Scripts/python.exe -m src.strategy_registry approve --package <new-package> --authorization <operator-approval.json>
```

The actual operator approval must include approved=true, model_sha256,
approved_by and timezone-aware approved_at. LOW_EVIDENCE additionally requires
accept_low_evidence=true. Approval is tied to immutable code/model/dependency
hashes. It does not activate scheduling. Joblib packages must come from a trusted
local validation workflow; checksums do not authenticate an untrusted publisher.

## Approved daily data contract

Provide a Data/Feature Agent-approved package at `data/monitoring/<symbol>/` or
an HTTPS `STOCKGPT_FEED_BASE_URL/<symbol>/`. No URL credentials or redirects.
The manifest must contain symbol, status=PASS, point_in_time_approved=true,
independent_adjustments_verified=true, sources, retrieved_at (UTC), adjustment
(the existing engine schema), earnings_coverage_verified=true and
earnings_coverage_through (at least 14 calendar days beyond the signal session).
Artifacts bars/features/earnings each declare a plain filename and SHA256.
Parquet fields follow existing backtest/features/earnings schemas. Features must
contain the exact frozen training context and every later exchange session;
historical revisions require review rather than silently replacing model inputs.
This package publisher remains an external Data Agent connection.

## GitHub Actions and durable state

`prospective-collection.yml` runs at 22:45 UTC on weekdays when repository
variable STOCKGPT_COLLECTION_ENABLED=true, or manually. It commits append-only
evidence to the stockgpt-prospective-data branch of a **separate private archive
repository**, with artifacts as secondary copies. Configure
STOCKGPT_ARCHIVE_REPOSITORY and a narrowly scoped STOCKGPT_ARCHIVE_TOKEN secret.
The archive repository must already have an initial commit. Strategy discovery
must not receive that token or repository access. Source-repository GITHUB_TOKEN
is intentionally insufficient for the sealed data archive.
`monitoring.yml` schedules 22:35 UTC when STOCKGPT_MONITORING_ENABLED=true; manual
runs default to dry-run. US holidays use the exchange calendar. GitHub scheduling
can be delayed, so this is a research alert workflow with no execution promise.

Both workflows require installation on the default branch and Actions enabled.
No schedule is active merely because a YAML file exists locally or on a draft PR.
Monitoring state persists in a separate stockgpt-monitoring-state branch using
GitHub contents SHA conflict protection. Notification claims are persisted before
delivery; ambiguous interruptions are never automatically resent. The ledger
contains requested trend states, not brokerage positions or proof of execution.

Portable CI excludes three local_data tests because their immutable provider
files are private and ignored by Git. The local full-suite research gate includes
them. Passing CI alone does not approve market data or a candidate.

## ChatGPT for Slack

The requested destination remains ChatGPT conversation D0C2MK8BDNW. Read access
was verified through the connected tool; no new message was sent for an unchanged
failure. No ChatGPT connector credential is copied into GitHub secrets.

Use the relay instructions in agents/SLACK_RELAY_PROMPT.md with an authorized
ChatGPT scheduled task or Workspace Agent. The official Workspace Agent API
requires an existing saved agent/API channel and authorized credentials; trigger
acceptance is asynchronous and does not establish delivery. Those resources are
not available/configured in this repository. Pending events remain RETRYABLE
until an actual connector receipt is recorded. Do not activate production
monitoring before testing this complete round trip.

Official references (checked 2026-10-17):
- https://learn.chatgpt.com/docs/third-party/slack
- https://developers.openai.com/cookbook/examples/chatgpt/workspace_agents/workspace-agents-api-trigger
- https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
