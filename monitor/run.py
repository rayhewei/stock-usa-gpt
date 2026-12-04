"""Evaluate deployed, independently qualified strategy adapters on closed sessions."""
import csv
import importlib
import io
import json
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

import exchange_calendars as xc

HERE = Path(__file__).resolve().parent
UPSTREAM = "https://api.github.com/repos/water80email/stock-data-usa"


def fetch(url, *, raw=False, payload=None, token=None):
    headers = {"User-Agent": "qualified-stock-monitor", "Accept": "application/vnd.github.raw+json" if raw else "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    if payload is not None:
        headers["Content-Type"] = "application/json"
    req = Request(url, headers=headers, data=json.dumps(payload).encode() if payload is not None else None)
    with urlopen(req, timeout=30) as response:
        return response.read().decode()


def slack(method, payload):
    result = json.loads(fetch("https://slack.com/api/" + method, payload=payload, token=os.environ["SLACK_BOT_TOKEN"]))
    if not result["ok"]:
        raise RuntimeError("Slack: " + result["error"])
    return result


def main():
    now = datetime.now(timezone.utc)
    cal = xc.get_calendar("XNYS", start=(now - timedelta(days=30)).date(), end=(now + timedelta(days=30)).date())
    closed = [s for s in cal.sessions if cal.session_close(s) <= now]
    session = closed[-1]
    day = session.date().isoformat()
    if now < cal.session_close(session) + timedelta(hours=8):
        print(f"{day}: eight-hour delay has not elapsed")
        return
    ref = json.loads(fetch(UPSTREAM + "/branches/main"))["commit"]["sha"]
    def read(path):
        return fetch(f"{UPSTREAM}/contents/{path}?ref={ref}", raw=True)
    status = json.loads(read("data/status.json"))
    if day not in status["complete_sessions"] and day not in status.get("missing_by_session", {}):
        sys.exit(f"{day}: upstream session incomplete; scheduled retries enabled")
    bars = {row["ticker"]: row for row in csv.DictReader(io.StringIO(read(f"data/daily/{day}.csv")))}
    if len(bars) + len(status.get("missing_by_session", {}).get(day, [])) != status["tracked_symbols"] or any(row["date"] != day for row in bars.values()):
        raise ValueError("Upstream coverage mismatch")
    registry = json.loads((HERE / "qualified.json").read_text())
    rules = registry["qualified"] + registry.get("exploratory", [])
    print(f"{day}: read {len(bars)} tickers from {ref}; {len(rules)} enabled rules")
    ledger = HERE / "delivered.json"
    sent = json.loads(ledger.read_text()) if ledger.exists() else {}
    for rule in rules:
        ticker = rule["ticker"]
        exploratory_shop = rule in registry.get("exploratory", []) and ticker == "SHOP" and rule.get("adapter") == "shop"
        if not exploratory_shop and (not rule.get("independent_validation_receipt") or not rule.get("qualified")):
            raise ValueError(f"{ticker}: missing independent qualification")
        # An approved adapter owns past-only inputs, earnings checks, and entry basis.
        if ticker not in bars:
            sys.exit(f"{ticker}: awaiting upstream bar")
        signal = importlib.import_module("strategies." + rule["adapter"]).evaluate(day, bars[ticker], ref)
        if signal is None:
            continue
        side = signal["direction"]
        if side not in ("bullish", "bearish") or signal["reference_price"] <= 0:
            raise ValueError("Invalid signal")
        target = signal["reference_price"] * (1.11 if side == "bullish" else 0.89)
        deadline = cal.session_offset(session, 5).date()
        key = f"{ticker}/{day}/{side}"
        if key in sent:
            continue
        channel = slack("conversations.open", {"users": os.environ["SLACK_USER_ID"]})["channel"]["id"]
        label = "Exploratory" if exploratory_shop else "Qualified"
        message = (f"{label} | {ticker} | {side} | signal session {day}\n"
                   f"11% target: ${target:.2f} (reference: {signal['reference_basis']} "
                   f"${signal['reference_price']:.2f})\n"
                   f"Five-session deadline: {deadline} | historical backtest hit rate: "
                   f"{rule['hits'] / rule['forecasts']:.1%} ({rule['hits']}/{rule['forecasts']})")
        result = slack("chat.postMessage", {"channel": channel, "text": message,
                       "client_msg_id": str(uuid.uuid5(uuid.NAMESPACE_URL, key))})
        sent[key] = result["ts"]
        ledger.write_text(json.dumps(sent, indent=2) + "\n")


if __name__ == "__main__":
    main()
