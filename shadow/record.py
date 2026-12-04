"""Paired, prospective SHOP shadow ledger. Running the CLI uses only the real UTC clock."""
import argparse
import ast
import hashlib
import json
import math
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import exchange_calendars as xc
from source import Feed, NAMES, digest, now

HERE=Path(__file__).resolve().parent
INCUMBENT_BLOB="23c561330033aebba33fa53aba357a0b08c0703c"

def read(path):
    return json.loads(path.read_bytes())

def write(path,value,immutable=True):
    path.parent.mkdir(parents=True,exist_ok=True)
    if immutable and path.exists():
        if read(path)!=value:raise ValueError(f"Conflicting immutable receipt {path}")
        return
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value,sort_keys=True,indent=2,allow_nan=False)+"\n",encoding="utf-8")
    tmp.replace(path)

def identity():
    model=read(HERE/"candidate.json")
    manifest=read(HERE/"identity.json")
    if digest((HERE/"candidate.json").read_bytes())!=manifest["freeze_sha256"]:
        raise ValueError("Frozen challenger changed")
    impl=(HERE.parent/"monitor/strategies/shop.py").read_bytes()
    if hashlib.sha1(b"blob "+str(len(impl)).encode()+b"\0"+impl).hexdigest()!=INCUMBENT_BLOB:
        raise ValueError("Deployed incumbent changed")
    direction=next(n for n in ast.parse(impl).body if isinstance(n,ast.FunctionDef) and n.name=="direction")
    ns={"math":math}
    exec(compile(ast.Module([direction],type_ignores=[]),"<pinned incumbent>","exec"),ns)
    code_hash=digest((HERE/"record.py").read_bytes()+(HERE/"source.py").read_bytes())
    return model,dict(freeze_sha256=manifest["freeze_sha256"],incumbent_git_blob=INCUMBENT_BLOB,runner_sha256=code_hash),ns["direction"]

def challenger(rows,model):
    p=model["parameters"]
    k=p["lookback"]
    if p["family"]!="relative_momentum" or k!=15 or not p["reversal"]:
        raise ValueError("Unrecognized frozen rule")
    def momentum(symbol):
        values=rows[symbol]
        return math.log(float(values[-1]["close"])/float(values[-k-1]["close"]))
    raw=momentum("SHOP")-momentum("XLK")
    side=0 if abs(raw)<=model["cutoff"] else (1 if raw>0 else -1)
    if p["reversal"]:side=-side
    return {1:"bullish",-1:"bearish",0:None}[side],raw

def days_after(day,n):
    return (date.fromisoformat(day)+timedelta(days=n)).isoformat()

def observation(feed,days,horizon):
    day=days[-1]
    end=days_after(day,1)
    if day not in feed.status["complete_sessions"]:
        raise ValueError(f"Upstream has not completed {day}")
    market={s:feed.chart(s,days[0],end) for s in NAMES}
    history={s:[] for s in NAMES}
    for d in days:
        upstream=feed.daily(d)
        for s in NAMES:
            if d==day and s not in upstream:raise ValueError("Current pair incomplete")
            history[s].append(upstream[s] if s in upstream else market[s][0][d])
    blocks=[]
    splits={}
    for s in NAMES:
        bars,dates=market[s]
        if set(bars)!=set(days):raise ValueError(f"{s} split observation coverage incomplete")
        splits[s]=dates
        if dates:blocks.append(f"{s} split in feature history")
    try:
        events=feed.earnings()
        if not (any(days_after(day,-125)<=e["date"]<day for e in events)
                and any(day<=e["date"]<=days_after(day,125) for e in events)):
            blocks.append("incomplete SHOP earnings calendar")
        if any(day<=e["date"]<=horizon[-1] for e in events):blocks.append("scheduled SHOP earnings")
    except Exception as exc:
        events=None
        blocks.append("SHOP calendar unavailable: "+type(exc).__name__)
    index,_=feed.chart("^GSPC",days[-2],end)
    if set(index)!=set(days[-2:]):raise ValueError("Index coverage incomplete")
    if Decimal(index[day]["low"])*100<=93*Decimal(index[days[-2]]["close"]):
        blocks.append("observed S&P 500 intraday 7% decline proxy")
    return dict(history=history,splits=splits,earnings=events,index=index,blocks=blocks,upstream_ref=feed.ref)

def score(bars):
    opening=Decimal(bars[0]["open"])
    if len(bars)!=5:raise ValueError("Expected five outcome sessions")
    return {s:next((r["date"] for r in bars if (Decimal(r["high"])*100>=opening*111 if s=="bullish" else
                    Decimal(r["low"])*100<=opening*89)),None) for s in ("bullish","bearish")}

def capture(ledger,cal,schedule,model,ids,incumbent,feed,clock=now):
    t=clock()
    eligible=[d for d in schedule if cal.session_close(d)<t<cal.session_open(cal.next_session(d))]
    if not eligible:return
    day=eligible[0]
    path=ledger/"decisions"/(day+".json")
    if path.exists():return
    horizon=[cal.session_offset(day,i).date().isoformat() for i in range(1,6)]
    days=[cal.session_offset(day,i).date().isoformat() for i in range(-20,1)]
    obs=observation(feed,days,horizon)
    sides={"incumbent":incumbent(obs["history"]["SHOP"])}
    sides["challenger"],raw=challenger(obs["history"],model)
    recorded=clock()
    if not cal.session_close(day)<recorded<cal.session_open(horizon[0]):
        raise ValueError("Entry has opened; prospective capture expired")
    write(path,dict(session=day,horizon=horizon,recorded_at=recorded.isoformat(),identity=ids,
                    observation=obs,raw=sides,challenger_value=raw,
                    effective={s:None if obs["blocks"] else v for s,v in sides.items()}))

def settle(ledger,cal,feed,clock=now):
    for path in sorted((ledger/"decisions").glob("*.json")):
        d=read(path); days=d["horizon"]; out=ledger/"outcomes"/path.name
        if out.exists() or cal.session_close(days[-1])>=clock():continue
        bars=[feed.daily(day).get("SHOP") for day in days]
        if not all(bars):continue
        # Verify corporate actions before comparing unadjusted daily bars across sessions.
        chart,splits=feed.chart("SHOP",days[0],days_after(days[-1],1))
        if set(chart)!=set(days):continue
        interruptions=[]
        if splits:interruptions.append(dict(kind="SHOP split",dates=splits))
        try:
            events=feed.earnings()
            interruptions.extend(dict(kind="SHOP reported EPS observed",date=e["date"]) for e in events
                                 if e["reported"] and d["session"]<=e["date"]<=days[-1])
        except Exception:
            interruptions.append(dict(kind="earnings observation unavailable"))
            events=None
        market,_=feed.chart("^GSPC",d["session"],days_after(days[-1],1))
        span=[d["session"],*days]
        for left,right in zip(span,span[1:]):
            if Decimal(market[right]["low"])*100<=93*Decimal(market[left]["close"]):
                interruptions.append(dict(kind="S&P 7% decline proxy",date=right))
        write(out,dict(session=d["session"],recorded_at=clock().isoformat(),bars=bars,upstream_ref=feed.ref,
                       decision_sha256=digest(path.read_bytes()),first_touch=None if splits else score(bars),
                       outcome_status="unscorable_split" if splits else "scored",interruptions=interruptions,
                       earnings_observed=events,index=market,split_chart=chart))

def summarize(ledger,activation,cal,time):
    scheduled=activation["sessions"]
    due=[d for d in scheduled if cal.session_open(cal.next_session(d))<=time]
    decisions=[read(p) for p in sorted((ledger/"decisions").glob("*.json"))]
    scored=[]
    unscorable=[]
    pending=[]
    for d in decisions:
        p=ledger/"outcomes"/(d["session"]+".json")
        if p.exists():
            outcome=read(p)
            if outcome["first_touch"] is not None:scored.append((d,outcome["first_touch"]))
            else:unscorable.append(d["session"])
        else:pending.append(d["session"])
    opportunities=sum(bool(v) for _,hit in scored for v in hit.values())
    metrics={}
    for name in ("incumbent","challenger"):
        alerts=hits=independent=independent_hits=0
        last=""
        for d,h in scored:
            side=d["effective"][name]
            if side:
                alerts+=1; hits+=bool(h[side])
                if d["horizon"][0]>last:
                    independent+=1; independent_hits+=bool(h[side]); last=d["horizon"][-1]
        metrics[name]=dict(alerts=alerts,hits=hits,precision=hits/alerts if alerts else None,
                           nonoverlap_alerts=independent,nonoverlap_hits=independent_hits,
                           recall=hits/opportunities if opportunities else None)
        raw=[(d["raw"][name],h) for d,h in scored if d["raw"][name]]
        metrics[name]["raw_ungated_alerts"]=len(raw)
        metrics[name]["raw_ungated_hits"]=sum(bool(h[side]) for side,h in raw)
    complete=time>cal.session_close(cal.session_offset(scheduled[-1],5))
    status="collecting"
    if complete:
        a,b=metrics["incumbent"],metrics["challenger"]
        if len(scored)!=len(scheduled) or min(a["nonoverlap_alerts"],b["nonoverlap_alerts"])<20 or not opportunities:
            status="inconclusive"
        else:
            status="passes_descriptive_screen" if b["precision"]>=a["precision"]+.05 and b["recall"]>=a["recall"] else "does_not_pass_screen"
    return dict(phase=status,scheduled=len(scheduled),captured=len(decisions),scored=len(scored),
                missed=[x for x in due if x not in {d["session"] for d in decisions}],pending=pending,
                unscorable=unscorable,directional_opportunities=opportunities,
                metrics=metrics,qualified=False)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--ledger",type=Path,required=True)
    ledger=ap.parse_args().ledger
    model,ids,incumbent=identity()
    now_utc=now()
    apath=ledger/"activation.json"
    activation=read(apath) if apath.exists() else None
    base=date.fromisoformat(activation["activated_at"][:10]) if activation else now_utc.date()
    cal=xc.get_calendar("XNYS",start=base-timedelta(days=80),end=base+timedelta(days=400))
    if not activation:
        schedule=[s.date().isoformat() for s in cal.sessions if cal.session_close(s)>now_utc][:126]
        if len(schedule)!=126:raise ValueError("Calendar coverage incomplete")
        activation=dict(activated_at=now_utc.isoformat(),sessions=schedule,identity=ids)
        write(apath,activation)
    if ids!=activation["identity"]:raise ValueError("Shadow identity changed after activation")
    prior=read(ledger/"summary.json") if (ledger/"summary.json").exists() else None
    if prior and prior["phase"]!="collecting" and (not prior.get("pending") or
            now_utc>cal.session_close(cal.session_offset(activation["sessions"][-1],5))+timedelta(days=7)):
        return
    if any(cal.session_close(d)<now_utc<cal.session_open(cal.next_session(d)) for d in activation["sessions"]) or (ledger/"decisions").exists():
        feed=Feed()
        try:capture(ledger,cal,activation["sessions"],model,ids,incumbent,feed)
        finally:
            try:settle(ledger,cal,feed)
            finally:write(ledger/"summary.json",summarize(ledger,activation,cal,now()),immutable=False)
    else:
        write(ledger/"summary.json",summarize(ledger,activation,cal,now()),immutable=False)

if __name__=="__main__":main()
