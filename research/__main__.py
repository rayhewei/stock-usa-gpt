"""One orchestrator, six logical roles; immutable artifacts and fail-closed gates."""
import argparse
import csv
import io
import json
import os
import traceback
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from .engine import digest, write_new, validate_rows, backtest, metrics, now
from .validation import recompute, compare
from .governance import require_execution


def acquire(cfg, folder, provider):
    symbol = cfg['active_symbol']
    if provider == 'alpha':
        key = os.environ.get('ALPHAVANTAGE_API_KEY')
        if not key:
            raise ValueError('Set ALPHAVANTAGE_API_KEY for verified adjusted-data acquisition')
        base = 'https://www.alphavantage.co/query'
        params = {'function':'TIME_SERIES_DAILY_ADJUSTED','symbol':symbol,'outputsize':'full','apikey':key}
        url = base+'?'+urllib.parse.urlencode(params)
        source = {**params,'apikey':'REDACTED'}
    elif provider == 'yahoo':
        base = 'https://query1.finance.yahoo.com/v8/finance/chart/'+symbol
        source = {'period1':int(datetime.fromisoformat(cfg['start']).replace(tzinfo=timezone.utc).timestamp()),
                  'period2':int(datetime.fromisoformat(cfg['end_exclusive']).replace(tzinfo=timezone.utc).timestamp()),
                  'interval':'1d','events':'div,splits','includeAdjustedClose':'true'}
        url = base+'?'+urllib.parse.urlencode(source)
    else:
        base = 'https://stooq.com/q/d/l/'
        source = {'s':symbol.lower()+'.us','i':'d','d1':cfg['start'].replace('-',''),
                  'd2':cfg['end_exclusive'].replace('-','')}
        url = base+'?'+urllib.parse.urlencode(source)
    write_new(folder/'request.json', {'provider':provider,'url':base,'parameters':source,'requested_utc':now()})
    request = urllib.request.Request(url, headers={'User-Agent':'StockGPT-Research/1.0'})
    raw = urllib.request.urlopen(request, timeout=60).read()
    (folder/'raw_response').write_bytes(raw)
    write_new(folder/'source.json', {'provider':provider,'url':base,'parameters':source,
              'retrieved_utc':now(),'sha256':__import__('hashlib').sha256(raw).hexdigest(),
              'adjustment_verified':False,
              'adjustment_status':'provider supplied; independent review pending' if provider in ('alpha','yahoo') else 'unknown'})
    rows = []
    if provider == 'alpha':
        payload = json.loads(raw)
        series = payload.get('Time Series (Daily)')
        if not series:
            raise ValueError('Provider did not return daily adjusted series; raw response preserved')
        for date,r in sorted(series.items()):
            rows.append(dict(date=date,open=float(r['1. open']),high=float(r['2. high']),
                        low=float(r['3. low']),close=float(r['4. close']),adjusted_close=float(r['5. adjusted close']),
                        volume=int(r['6. volume']),dividend=float(r['7. dividend amount']),split=float(r['8. split coefficient'])))
    elif provider == 'yahoo':
        quality = []
        rows = parse_yahoo(raw, symbol, quality)
        write_new(folder/'quality.json',{'excluded_bars':quality,'final_validation':'pending'})
    else:
        for r in csv.DictReader(io.StringIO(raw.decode())):
            rows.append(dict(date=r['Date'],**{k.lower():float(r[k]) for k in ('Open','High','Low','Close','Volume')},adjusted_close=float(r['Close'])))
    rows = [r for r in rows if cfg['start'] <= r['date'] < cfg['end_exclusive']]
    validate_rows(rows)
    # Development artifacts contain no locked observations.
    write_new(folder/'development.json',[r for r in rows if r['date'] < cfg['oos_start']])
    write_new(folder/'locked_oos.json',[r for r in rows if r['date'] >= cfg['oos_start']])
    return {'rows':len(rows),'development_rows':sum(r['date'] < cfg['oos_start'] for r in rows),
            'oos':'sealed; research code never opens this file'}


def parse_yahoo(raw, symbol, quality=None):
    chart = json.loads(raw)['chart']
    if chart.get('error') or not chart.get('result'):
        raise ValueError('Yahoo returned no chart; raw response preserved')
    result = chart['result'][0]
    if result['meta']['symbol'] != symbol or result['meta'].get('currency') != 'USD':
        raise ValueError('Unexpected Yahoo instrument/currency')
    stamps = result['timestamp']
    quotes = result['indicators']['quote'][0]
    adjusted = result['indicators']['adjclose'][0]['adjclose']
    if any(len(quotes[k]) != len(stamps) for k in ('open','high','low','close','volume')) or len(adjusted) != len(stamps):
        raise ValueError('Yahoo array length mismatch')
    rows = []
    for i,stamp in enumerate(stamps):
        values = {k:quotes[k][i] for k in ('open','high','low','close','volume')}
        if any(v is None for v in values.values()) or adjusted[i] is None:
            if quality is not None and i == len(stamps)-1:
                quality.append({'date':datetime.fromtimestamp(stamp,timezone.utc).date().isoformat(),
                                'reason':'incomplete terminal bar; preserved in raw response'})
                continue
            raise ValueError('Missing Yahoo bar; do not silently drop sessions')
        rows.append({'date':datetime.fromtimestamp(stamp,timezone.utc).date().isoformat(),
                     **values,'adjusted_close':adjusted[i]})
    return rows


def develop(cfg, snapshot, folder):
    require_execution('strategy')
    rows = json.loads((snapshot/'development.json').read_text())
    validate_rows(rows)
    if any(r['date'] >= cfg['oos_start'] for r in rows):
        raise ValueError('OOS contamination')
    train = [r for r in rows if r['date'] < cfg['validation_start']]
    valid = [r for r in rows if r['date'] >= cfg['validation_start']]
    if min(len(train),len(valid)) < cfg['min_segment_rows']:
        raise ValueError('Insufficient development coverage')
    prices = [r['adjusted_close'] for r in rows]
    experiments = []
    for window in cfg['windows']:
        ret = backtest(prices,window,cfg['cost_bps'])
        compare(ret,recompute(prices,window,cfg['cost_bps']))
        # Prefix invariance verifies that future prices cannot change past outputs.
        cut = len(train)
        compare(ret[:cut-1],backtest(prices[:cut],window,cfg['cost_bps']))
        trial = {'window':window,'train':metrics(ret[:cut-1]),'validation':metrics(ret[cut-1:]),
                 'independent_reconciliation':'passed','prefix_invariance':'passed'}
        write_new(folder/f'experiment-{window}.json',trial)
        experiments.append(trial)
    winner = max(experiments,key=lambda r:r['validation']['sharpe_zero_rf'])
    frozen = {'config':cfg,'config_hash':digest(cfg),'window':winner['window'],
              'snapshot':str(snapshot.resolve()),'development_hash':digest(rows),
              'oos_file_hash':__import__('hashlib').sha256((snapshot/'locked_oos.json').read_bytes()).hexdigest(),
              'selection':'maximum validation Sharpe; all trials retained',
              'code_hash':code_hash(),'status':'frozen; OOS not evaluated'}
    lock = Path('locks')/(cfg['active_symbol']+'.json')
    write_new(lock,frozen)
    return frozen


def code_hash():
    return digest({str(p):p.read_text() for p in sorted(Path('research').glob('*.py'))})


def evaluate(cfg, folder):
    require_execution('validation')
    lockpath = Path('locks')/(cfg['active_symbol']+'.json')
    frozen = json.loads(lockpath.read_text())
    if frozen['config_hash'] != digest(cfg) or frozen['code_hash'] != code_hash():
        raise ValueError('Frozen configuration/code changed')
    snapshot = Path(frozen['snapshot'])
    source = json.loads((snapshot/'source.json').read_text())
    if not source['adjustment_verified']:
        raise ValueError('Corporate-action provenance unverified: final OOS gate blocked')
    # Consume before reading: failed final evaluations are never silently retried.
    write_new(Path('locks')/(cfg['active_symbol']+'-oos-consumed.json'),{'run':str(folder),'frozen_hash':digest(frozen)})
    dev = json.loads((snapshot/'development.json').read_text())
    if digest(dev) != frozen['development_hash']:
        raise ValueError('Development snapshot changed')
    oos = json.loads((snapshot/'locked_oos.json').read_text())
    if __import__('hashlib').sha256((snapshot/'locked_oos.json').read_bytes()).hexdigest() != frozen['oos_file_hash']:
        raise ValueError('Locked OOS snapshot changed')
    if len(oos) < cfg['min_segment_rows'] or any(r['date'] < cfg['oos_start'] for r in oos):
        raise ValueError('Invalid OOS coverage')
    rows = dev+oos
    validate_rows(rows)
    prices = [r['adjusted_close'] for r in rows]
    ret = backtest(prices,frozen['window'],cfg['cost_bps'])
    compare(ret,recompute(prices,frozen['window'],cfg['cost_bps']))
    result = {'strategy':metrics(ret[len(dev)-1:]),'buy_hold':metrics([prices[i]/prices[i-1]-1 for i in range(len(dev),len(prices))]),
              'validation':'numerical reconciliation passed; external data/calendar review still required',
              'expansion_authorized':False}
    write_new(folder/'oos-report.json',result)
    return result


def main():
    p = argparse.ArgumentParser()
    p.add_argument('action',choices=['acquire','develop','evaluate'])
    p.add_argument('--provider',choices=['alpha','stooq','yahoo'],default='alpha')
    p.add_argument('--snapshot',type=Path)
    args = p.parse_args()
    cfg = json.loads(Path('config.json').read_text())
    if cfg['active_symbol'] != 'AA':
        raise ValueError('AA validation/expansion gate has not been cleared')
    folder = Path('runs')/now()
    folder.mkdir(parents=True)
    write_new(folder/'config.json',cfg)
    try:
        if args.action == 'acquire':
            result = acquire(cfg,folder,args.provider)
        elif args.action == 'develop':
            if args.snapshot is None: raise ValueError('--snapshot is required')
            result = develop(cfg,args.snapshot,folder)
        else:
            result = evaluate(cfg,folder)
        write_new(folder/'result.json',result)
        print(json.dumps({'run':str(folder),'result':result},indent=2))
    except Exception as exc:
        write_new(folder/'failure.json',{'error':str(exc),'traceback':traceback.format_exc()})
        raise
    finally:
        # Monitoring emits a local notification for review; never sends implicitly.
        write_new(folder/'notification.json',{'project':cfg['project'],'symbol':'AA','action':args.action,
                  'run':str(folder),'status':'failed' if (folder/'failure.json').exists() else 'completed',
                  'delivery':'pending destination and connected-tool approval'})


if __name__ == '__main__':
    main()
