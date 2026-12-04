"""Read-only, commit-pinned daily bars and time-stamped risk observations."""
import csv
import hashlib
import io
import json
import math
import re
from datetime import datetime, timezone
from functools import cache
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
REPO = "water80email/stock-data-usa"
NAMES = ("SHOP", "XLK")

def now():
    return datetime.now(timezone.utc)

def digest(blob):
    return hashlib.sha256(blob).hexdigest()

def get(url):
    with urlopen(Request(url,headers={"User-Agent":"Mozilla/5.0 SHOP shadow research"}), timeout=20) as response:
        return response.read()

def bar(row):
    values={k:str(row[k]) for k in ("open","high","low","close")}
    o,h,l,c=map(float,values.values())
    if not all(map(math.isfinite,(o,h,l,c))) or not 0<l<=min(o,c)<=max(o,c)<=h:
        raise ValueError("Invalid daily OHLC")
    return values

class Feed:
    def __init__(self):
        meta=json.loads(get(f"https://api.github.com/repos/{REPO}/branches/main"))
        self.ref=meta["commit"]["sha"]
        if not re.fullmatch(r"[0-9a-f]{40}",self.ref):
            raise ValueError("Invalid upstream commit")
        self.base=f"https://raw.githubusercontent.com/{REPO}/{self.ref}/data"
        self.status=json.loads(get(self.base+"/status.json"))

    @cache
    def daily(self,day):
        try:
            blob=get(f"{self.base}/daily/{day}.csv")
        except HTTPError as e:
            if e.code==404:
                return {}
            raise
        result={}
        for row in csv.DictReader(io.StringIO(blob.decode("utf-8-sig"))):
            symbol=row["ticker"]
            if symbol in NAMES:
                if row["date"]!=day or symbol in result:
                    raise ValueError("Duplicate or misdated upstream bar")
                result[symbol]=dict(date=day,**bar(row),source=f"{REPO}@{self.ref}",file_sha256=digest(blob))
        return result

    @cache
    def chart(self,symbol,start,end):
        # The end boundary is exclusive. The caller supplies midnight after the final requested date.
        timestamp=lambda date:int(datetime.fromisoformat(date).replace(tzinfo=ET).timestamp())
        url=(f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(symbol,safe='')}?"
             f"period1={timestamp(start)}&period2={timestamp(end)}&interval=1d&events=splits")
        blob=get(url)
        data=json.loads(blob)["chart"]["result"][0]
        meta=data["meta"]
        if meta["symbol"]!=symbol or meta["currency"]!="USD" or meta["exchangeTimezoneName"]!="America/New_York":
            raise ValueError("Unexpected symbol, listing currency or timezone")
        nyday=lambda ts:datetime.fromtimestamp(ts,ET).date().isoformat()
        bars={}
        quotes=data["indicators"]["quote"][0]
        for i,t in enumerate(data["timestamp"]):
            day=nyday(t)
            if not start<=day<end or day in bars:
                raise ValueError("Unexpected chart session")
            bars[day]=dict(date=day,**bar({k:quotes[k][i] for k in ("open","high","low","close")}),
                           source="Yahoo chart "+symbol,file_sha256=digest(blob))
        return bars,sorted(nyday(e["date"]) for e in data.get("events",{}).get("splits",{}).values())

    @cache
    def earnings(self):
        import yfinance as yf
        import pandas as pd
        data=yf.Ticker("SHOP").get_earnings_dates(limit=24)
        if data is None or data.empty or data.index.tz is None or "Reported EPS" not in data:
            raise ValueError("SHOP earnings snapshot unavailable")
        return [{"date":t.tz_convert(ET).date().isoformat(),"reported":bool(pd.notna(row["Reported EPS"]))}
                for t,row in data.iterrows()]
