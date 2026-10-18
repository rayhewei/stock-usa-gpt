"""Data-role acquisition; immutable raw responses, no strategy or OOS performance."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
import hashlib,json,re,sys
from pathlib import Path
import pandas as pd
import requests
from bs4 import BeautifulSoup
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))


def fetch(folder,name,url,params=None):
    metadata=dict(url=url,parameters=params,retrieved_at=datetime.now(timezone.utc).isoformat())
    try:
        response=requests.get(url,params=params,headers={'User-Agent':'Mozilla/5.0','Accept':'application/json,text/html,*/*'},timeout=30)
        content=response.content
        (folder/(name+'.response')).write_bytes(content)
        metadata.update(status_code=response.status_code,sha256=hashlib.sha256(content).hexdigest())
        response.raise_for_status()
    except Exception as error: metadata['error']=str(error)
    (folder/(name+'.source.json')).write_text(json.dumps(metadata,indent=2),encoding='utf-8')
    return dict(name=name,**metadata)


def main():
    folder=ROOT/'data/raw'/('AA_five_year_'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    folder.mkdir(parents=True,exist_ok=False)
    items=json.loads((ROOT/'data/raw/20261016T041641820366Z/earnings_feed.response').read_bytes())['GetPressReleaseListResult']
    selected=[]
    for item in items:
        date=pd.Timestamp(datetime.strptime(item['PressReleaseDate'],'%m/%d/%Y %H:%M:%S'))
        if not pd.Timestamp('2021-09-01')<=date<pd.Timestamp('2024-10-16'): continue
        if not ('Schedules' in item['Headline'] and 'Earnings' in item['Headline'] or 'Results' in item['Headline'] and re.search(r'Quarter|[1-4]Q|Q[1-4]',item['Headline'])): continue
        slug=re.sub(r'[^a-z0-9]+','-',item['Headline'].lower()).strip('-')
        url=f'https://markets.financialcontent.com/stocks/article/bizwire-{date.year}-{date.month}-{date.day}-{slug}'
        selected.append(dict(headline=item['Headline'],issuer_civil_timestamp=item['PressReleaseDate'],
            name='wire_'+str(len(selected)),url=url,issuer_url='https://news.alcoa.com'+item['LinkToDetailPage']))
    (folder/'issuer_index.json').write_text(json.dumps(selected,indent=2),encoding='utf-8')
    requests_list=[(i['name'],i['url'],None) for i in selected]
    for symbol in ('AA','SPY','XLB'):
        requests_list.append(('yahoo_'+symbol,'https://query1.finance.yahoo.com/v8/finance/chart/'+symbol,
            dict(period1=int(pd.Timestamp('2021-10-18',tz='America/New_York').timestamp()),
                period2=int(pd.Timestamp('2026-10-17',tz='America/New_York').timestamp()),interval='1d',events='div,splits',includeAdjustedClose='true')))
    requests_list += [('nasdaq_AA','https://api.nasdaq.com/api/quote/AA/historical',dict(assetclass='stocks',fromdate='2021-10-18',todate='2026-10-16',limit=5000)),
        ('dividends_AA','https://api.nasdaq.com/api/quote/AA/dividends',dict(assetclass='stocks'))]
    prior=ROOT/'data/raw/AA_five_year_20261017T204724488813Z/yahoo_AA.response'
    actions=json.loads(prior.read_bytes())['chart']['result'][0].get('events',{}).get('dividends',{})
    for event in actions.values():
        day=pd.Timestamp(event['date'],unit='s',tz='UTC').tz_convert('America/New_York').date()
        if pd.Timestamp('2021-10-18').date()<=day<=pd.Timestamp('2024-10-15').date():
            requests_list.append(('calendar_'+str(day),'https://api.nasdaq.com/api/calendar/dividends',dict(date=str(day))))
    with ThreadPoolExecutor(max_workers=4) as pool:
        results=list(pool.map(lambda x:fetch(folder,*x),requests_list))
    (folder/'acquisition.json').write_text(json.dumps(results,indent=2),encoding='utf-8')
    print(json.dumps(dict(folder=str(folder),requests=len(results),failures=[r['name'] for r in results if r.get('error')],earnings_documents=len(selected))))


if __name__=='__main__':main()
