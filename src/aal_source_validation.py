"""Primary-source parsers for the Data role; no strategy generation or fitting."""
from pathlib import Path
import hashlib
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from bs4 import BeautifulSoup
import pandas as pd


def archive_entries(content):
    soup=BeautifulSoup(content,'html.parser');result=[]
    for stamp in soup.find_all('time',datetime=True):
        parent=stamp
        for _ in range(6):
            parent=parent.parent
            a=parent.find('a',href=re.compile('/news-releases/news-release-details/'))
            if a: break
        if not a: continue
        result.append(dict(title=a.get_text(' ',strip=True),url='https://americanairlines.gcs-web.com'+a['href'],
                           published_utc=pd.Timestamp(stamp['datetime']),summary=parent.get_text(' ',strip=True)))
    return result


def event_key(title,published):
    title=title.lower().replace('\xa0',' ')
    match=re.search(r'(first|second|third|fourth)[ -]+quarter',title)
    if not match: return None
    quarter={'first':1,'second':2,'third':3,'fourth':4}[match[1]]
    year=re.search(r'20\d{2}',title)
    year=int(year[0]) if year else pd.Timestamp(published).year-(quarter==4)
    return f'{year}Q{quarter}'


def schedule_time(body,published):
    text=BeautifulSoup(body,'html.parser').get_text(' ',strip=True)
    text=re.sub(r'\s+',' ',text)
    m=re.search(r'(?:Thursday|Friday|Monday|Tuesday|Wednesday),?\s+([A-Za-z]+\.?)\s+(\d{1,2})\s*,?\s+at\s+(\d{1,2})(?::(\d{2}))?\s*a\.?m\.?\s*(CT|CST|CDT)',text,re.I)
    if not m: raise ValueError('No explicit dated/time-zoned earnings call in original notice')
    day=pd.to_datetime(f'{m[1].rstrip(".")} {m[2]} {pd.Timestamp(published).year}')
    stamp=day+pd.Timedelta(hours=int(m[3]),minutes=int(m[4] or 0))
    stamp=stamp.tz_localize('America/Chicago',ambiguous='raise',nonexistent='raise')
    if m[5].upper()!='CT' and stamp.tzname()!=m[5].upper(): raise ValueError('Inconsistent source daylight-saving label')
    if stamp.date()<=pd.Timestamp(published).date(): raise ValueError('Notice is not in advance of the scheduled call')
    return stamp.tz_convert('UTC')


def issuer_earnings(raw,development_end):
    raw=Path(raw);entries=[];notices=[]
    for n in range(3): entries+=archive_entries((raw/f'ir_page_{n}.response').read_text())
    for year in range(2017,2023):
        path=raw/f'issuer_api_{year}.response'
        data=json.loads(path.read_text())['GetPressReleaseListResult']
        for item in data:
            title=item['Headline'];date=pd.to_datetime(item['PressReleaseDate'])
            if not re.search(r'announces webcast.*quarter.*financial results',title,re.I): continue
            key=event_key(title,date)
            matching=[e for e in entries if event_key(e['title'],e['published_utc'])==key and 'announces webcast' in e['title'].lower()]
            # Q4 timestamps do not declare their timezone. Bound availability by
            # the latest possible UTC instant of the published civil date (-12h).
            known=min(e['published_utc'] for e in matching) if matching else date.normalize().tz_localize('UTC')+pd.Timedelta(hours=36)
            planned=schedule_time(item['Body'],date)
            notices.append(dict(event_id=f'{key}-notice-{item["PressReleaseId"]}',logical_event_id=key,
                                announcement_timestamp=planned,known_at=known,
                                source='https://news.aa.com'+item['LinkToDetailPage'],
                                version_kind='advance_financial_results_call',publication_date_raw=item['PressReleaseDate'],
                                known_at_basis='IR archive UTC timestamp' if matching else 'Conservative upper bound for publisher civil date across all time zones',
                                source_payload_sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    # Some 2020 notices are in IR but absent from the newsroom API.
    known_keys={n['logical_event_id'] for n in notices}
    missing=[e for e in entries if 'announces webcast' in e['title'].lower() and 2017<=e['published_utc'].year<=2022 and event_key(e['title'],e['published_utc']) not in known_keys]
    for entry in missing:
        key=event_key(entry['title'],entry['published_utc'])
        path=raw/f'ir_notice_{key}.response'
        if not path.exists(): raise ValueError('Additional advance notice must be downloaded: '+entry['url'])
        planned=schedule_time(path.read_text(),entry['published_utc'])
        notices.append(dict(event_id=key+'-notice-ir',logical_event_id=key,announcement_timestamp=planned,
                            known_at=entry['published_utc'],source=entry['url'],version_kind='advance_financial_results_call',
                            known_at_basis='IR archive UTC timestamp',source_payload_sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    release_by_key={}
    for e in entries:
        title=e['title'].lower();key=event_key(title,e['published_utc'])
        is_release='report' in title or re.search(r'today reported.*quarter.*financial results',e['summary'],re.I)
        if not key or not is_release or 'correct' in title: continue
        if key not in release_by_key or e['published_utc']<release_by_key[key]['published_utc']:release_by_key[key]=e
    records=[]
    for n in notices:
        if n['announcement_timestamp'].tz_convert('America/New_York').date()>pd.Timestamp(development_end).date():continue
        e=release_by_key.get(n['logical_event_id'])
        if e is None: raise ValueError('Missing independently timestamped actual release: '+n['logical_event_id'])
        if e['published_utc'].tz_convert('America/New_York').date()!=n['announcement_timestamp'].tz_convert('America/New_York').date():
            raise ValueError('Announced call date and actual release date differ; schedule revision review required')
        records.append(n)
        records.append(dict(event_id=n['logical_event_id']+'-actual',logical_event_id=n['logical_event_id'],
                            announcement_timestamp=e['published_utc'],known_at=e['published_utc'],source=e['url'],
                            version_kind='actual_release',known_at_basis='Actual public release timestamp, never backdated',
                            source_payload_sha256=';'.join(hashlib.sha256((raw/f'ir_page_{i}.response').read_bytes()).hexdigest() for i in range(3))))
    result=pd.DataFrame(records).drop_duplicates('event_id').sort_values('known_at').reset_index(drop=True)
    expected={f'{y}Q{q}' for y in range(2017,2022) for q in range(1,5)}|{'2016Q4','2022Q1','2022Q2','2022Q3'}
    if set(result.logical_event_id)!=expected: raise ValueError('Incomplete quarterly issuer coverage')
    result.attrs.update(coverage_verified=True,coverage_scope='2017-01-03 through '+str(development_end),
                        historical_source='Issuer IR archive plus original advance notices; no current calendar backfill')
    return result


def ssga_distributions(path):
    ns={'x':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'};records=[]
    with zipfile.ZipFile(path) as z:
        strings=[''.join(e.itertext()) for e in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('x:si',ns)]
        for row in ET.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('x:sheetData/x:row',ns)[1:]:
            values={}
            for cell in row.findall('x:c',ns):
                value=cell.find('x:v',ns);value=value.text if value is not None else ''
                values[re.sub(r'\d','',cell.get('r'))]=strings[int(value)] if cell.get('t')=='s' else value
            if values.get('B') not in ('SPY','XLB'): continue
            cash=sum(float(values.get(k,'').strip() or 0) for k in ('G','H','I'))
            records.append(dict(symbol=values['B'],session=pd.Timestamp(values['D']),cash=cash))
    return pd.DataFrame(records)
