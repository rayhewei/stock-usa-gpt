"""Data-role parsers for attributed issuer-wire publications; no strategy logic."""
import hashlib,json,re
from pathlib import Path
import pandas as pd
from bs4 import BeautifulSoup


def publication(path,expected_headline,*,issuer='Alcoa'):
    content=Path(path).read_bytes();soup=BeautifulSoup(content,'html.parser')
    articles=[]
    for tag in soup.find_all('script',type='application/ld+json'):
        data=json.loads(tag.get_text())
        for item in data if isinstance(data,list) else [data]:
            if item.get('@type')=='NewsArticle':articles.append(item)
    if len(articles)!=1: raise ValueError('Exactly one timestamped publication required')
    article=articles[0]
    norm=lambda value:re.sub(r'[^a-z0-9]+','',value.lower())
    if norm(article['headline'])!=norm(expected_headline):raise ValueError('Publication headline mismatch')
    published=pd.Timestamp(article['datePublished'])
    if published.tzinfo is None:raise ValueError('Publisher UTC/offset timestamp required')
    modified=pd.Timestamp(article.get('dateModified',published))
    if modified.tzinfo is None or modified<published:
        raise ValueError('Invalid publication revision timestamp')
    text=soup.get_text(' ',strip=True)
    if issuer+' via Business Wire' not in text: raise ValueError('Issuer-wire attribution required')
    links=[a['href'] for a in soup.find_all('a',href=True) if 'businesswire.com/news/home/' in a['href']]
    if not links: raise ValueError('Original wire identifier required')
    return dict(published=published.tz_convert('UTC'),known_at=modified.tz_convert('UTC'),text=text,wire_url=links[0],
        sha256=hashlib.sha256(content).hexdigest(),headline=article['headline'])


def quarter(headline,published):
    m=re.search(r'(first|second|third|fourth)[ -]+quarter',headline,re.I)
    q=({'first':1,'second':2,'third':3,'fourth':4}[m[1].lower()] if m else None)
    compact=re.search(r'([1-4])Q(\d{2})',headline,re.I)
    if compact:return f'20{compact[2]}Q{compact[1]}'
    if q is None: raise ValueError('Publication has no financial quarter')
    year=re.search(r'20\d{2}',headline)
    year=int(year[0]) if year else published.year-(q==4 and published.month<4)
    return f'{year}Q{q}'


def issuer_earnings(folder,development_end,calendar):
    folder=Path(folder);records=[];keys_actual=set();keys_notices=set();additional=[]
    for item in json.loads((folder/'issuer_index.json').read_text()):
        source=json.loads((folder/(item['name']+'.source.json')).read_text())
        if source.get('status_code')!=200 or source.get('error'): raise ValueError('Publication retrieval failed')
        parsed=publication(folder/(item['name']+'.response'),item['headline'])
        if 'Preliminary' in item['headline']:
            additional.append(dict(headline=item['headline'],source=item['url'],published=str(parsed['published']),known_at=str(parsed['known_at']),
                treatment='Unscheduled preliminary news retained separately, not substituted for the scheduled quarterly reporting event'))
            continue
        key=quarter(item['headline'],parsed['published'])
        row=dict(logical_event_id=key,known_at=parsed['known_at'],source=item['url'],
                 original_wire_url=parsed['wire_url'],source_payload_sha256=parsed['sha256'])
        if 'Schedules' in item['headline']:
            match=re.search(r'financial results on (?:Monday|Tuesday|Wednesday|Thursday|Friday),?\s+([A-Za-z]+ \d{1,2})(?:,? (20\d{2}))?,?\s+after the close of trading',parsed['text'],re.I)
            if not match:raise ValueError('Original after-close schedule statement missing: '+key)
            year=int(match[2]) if match[2] else parsed['published'].year
            day=pd.Timestamp(match[1]+' '+str(year));lower=calendar.session_close(day)
            if lower<=parsed['known_at']:raise ValueError('Advance schedule is not historically available before its event')
            upper=pd.Timestamp(day.date(),tz='America/New_York')+pd.Timedelta(days=1)
            row.update(event_id=key+'-notice',announcement_timestamp=pd.NaT,
                announcement_precision='after_close_interval',announcement_earliest=lower,
                announcement_latest=upper.tz_convert('UTC'),version_kind='original_advance_notice')
            keys_notices.add(key)
        else:
            row.update(event_id=key+'-actual',announcement_timestamp=parsed['published'],
                       announcement_precision='publisher_utc',version_kind='actual_publication')
            keys_actual.add(key)
        if parsed['published'].tz_convert('America/New_York').date()<=pd.Timestamp(development_end).date():records.append(row)
    expected={'2021Q3','2021Q4',*[f'2022Q{q}' for q in range(1,5)],*[f'2023Q{q}' for q in range(1,5)],'2024Q1','2024Q2'}
    if keys_actual!=expected or not expected.issubset(keys_notices):
        raise ValueError('Incomplete issuer quarter coverage: actual='+str(sorted(expected-keys_actual))+' notices='+str(sorted(expected-keys_notices)))
    result=pd.DataFrame(records).sort_values('known_at').reset_index(drop=True)
    if result.event_id.duplicated().any():raise ValueError('Duplicate earnings versions')
    for name in ('announcement_timestamp','announcement_earliest','announcement_latest','known_at'):
        result[name]=pd.to_datetime(result.get(name,pd.Series(pd.NaT,index=result.index)),utc=True)
    result.attrs.update(coverage_verified=True,source_basis='Original Alcoa via Business Wire publications, publisher UTC metadata, matched advance notices',
        uncertainty='After-close notice times remain explicit intervals. No exact announcement timestamp is fabricated.',
        revision_scope='Current publication body is treated as available only at dateModified, never backdated to datePublished. Deleted/unpublished revisions cannot be asserted absent.',
        scope='Scheduled quarterly financial-results releases and their original advance notices. Unscheduled preliminary news is retained separately.',
        additional_publications=additional)
    return result
