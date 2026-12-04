"""SHOP exploratory candle-flow reversal, selected in the threshold11 study."""
import csv
import io
import json
import math
from datetime import date, timedelta
from pathlib import Path

import exchange_calendars as xc

from run import UPSTREAM, fetch


def direction(rows):
    flow = []
    for previous, current in zip(rows, rows[1:]):
        close, high, low = (float(current[k]) for k in ("close", "high", "low"))
        if not low <= close <= high or low <= 0 or high == low:
            return None
        flow.append(max(-1, min(1, (close - float(previous["close"])) / (high - low))))
    score = math.fsum(flow) / 20
    return "bearish" if score > .30 else "bullish" if score < -.30 else None


def evaluate(day, bar, ref):
    day_date = date.fromisoformat(day)
    cal = xc.get_calendar("XNYS", start=day_date-timedelta(days=70), end=day_date+timedelta(days=20))
    sessions = [s.date().isoformat() for s in cal.sessions if s.date() <= day_date][-21:]
    seed = json.loads(Path(__file__).with_name("shop_seed.json").read_text())
    rows = []
    for d in sessions:
        if d == day:
            row = bar
        elif d in seed:
            row = seed[d]
        else:
            data = fetch(f"{UPSTREAM}/contents/data/daily/{d}.csv?ref={ref}", raw=True)
            row = next(r for r in csv.DictReader(io.StringIO(data)) if r["ticker"] == "SHOP")
        if row["date"] != d:
            raise ValueError("SHOP history session mismatch")
        rows.append(row)
    side = direction(rows)
    print(f"SHOP {day}: {side or 'no signal'}")
    if not side:
        return None
    import yfinance as yf
    ticker = yf.Ticker("SHOP")
    deadline = cal.session_offset(day, 5).date()
    events = ticker.get_earnings_dates(limit=12)
    if events is None or events.empty:
        raise RuntimeError("SHOP earnings calendar unavailable")
    dates = {t.date() for t in events.index.tz_convert("America/New_York")}
    if not any(day_date-timedelta(days=125) <= d < day_date for d in dates) or not any(day_date <= d <= day_date+timedelta(days=125) for d in dates):
        raise RuntimeError("SHOP earnings schedule coverage incomplete")
    if any(day_date <= d <= deadline for d in dates):
        print("Suppressed during earnings window")
        return None
    history = ticker.history(start=sessions[0], end=day_date+timedelta(days=1), actions=True)
    if len(history) != 21 or "Stock Splits" not in history:
        raise RuntimeError("SHOP split coverage incomplete")
    if history["Stock Splits"].any():
        return None
    index = yf.Ticker("^GSPC").history(start=sessions[-2], end=day_date+timedelta(days=1), auto_adjust=False)
    if list(index.index.strftime("%Y-%m-%d")) != sessions[-2:] or index[["Low","Close"]].isna().any().any():
        raise RuntimeError("Circuit breaker check unavailable")
    if index.Low.iloc[-1] <= index.Close.iloc[-2] * .93:
        return None
    return dict(direction=side, reference_price=float(bar["close"]), reference_basis="decision close, provisional until next open")

