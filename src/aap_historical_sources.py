"""Data-role extraction of original scheduled earnings notices, not call times."""
import json,re
from pathlib import Path
import pandas as pd
from src.aa_historical_sources import publication,quarter
import hashlib


def notice_interval(text,calendar):
    match=re.search(r'(before the market opens|after the market closes) on (?:Monday|Tuesday|Wednesday|Thursday|Friday),?\s+([A-Za-z]+ \d{1,2},? 20\d{2})',text,re.I)
    if not match:raise ValueError('Explicit release date and premarket/after-close statement required; call time is not a release time')
    day=pd.Timestamp(match[2]);midnight=day.tz_localize('America/New_York')
    if match[1].lower().startswith('before'):
        return midnight.tz_convert('UTC'),calendar.session_open(day),'premarket_interval'
    return calendar.session_close(day),(midnight+pd.Timedelta(days=1)).tz_convert('UTC'),'after_close_interval'


def issuer_earnings(folder,development_end,calendar):
    folder=Path(folder);records=[];actual={};notices={};additional=[]
    for item in json.loads((folder/'AAP_issuer_index.json').read_text()):
        if 'CORRECTING' in item['headline']:
            additional.append(dict(**item,treatment='Corrected financial-results body not used to derive signals or rewrite original release time. Original wire and current issuer feed retained.'))
            continue
        metadata=json.loads((folder/(item['name']+'.source.json')).read_text())
        if metadata.get('error') or metadata.get('status_code')!=200:raise ValueError('Required issuer-wire source unavailable: '+item['name'])
        if item['headline']=='Advance Auto Parts Reports First Quarter 2024 Results':
            # This original wire URL now displays a corrected release published
            # later the same day. The original public 8-K bounds the first
            # announcement without fabricating the missing exact wire time.
            proof_path=folder/'original_filing_evidence.json'
            proof=json.loads(proof_path.read_text())
            source=Path(__file__).resolve().parents[1]/proof['submissions_path']
            recent=json.loads(source.read_bytes())['filings']['recent']
            ix=recent['accessionNumber'].index(proof['accession_number'])
            accepted=pd.Timestamp(recent['acceptanceDateTime'][ix])
            day=pd.Timestamp(proof['reported_release_date'])
            if recent['form'][ix]!='8-K' or '2.02' not in recent['items'][ix] or recent['reportDate'][ix]!=str(day.date()) or accepted.tzinfo is None:
                raise ValueError('Original SEC earnings filing evidence mismatch')
            if proof['logical_event_id']!='2024Q1' or proof['reported_financial_quarter']!='2024Q1' or not day.tz_localize('America/New_York')<accepted<calendar.session_open(day):
                raise ValueError('SEC filing does not establish an unambiguous premarket event')
            key='2024Q1';actual[key]=accepted
            records.append(dict(event_id=key+'-actual',logical_event_id=key,announcement_timestamp=pd.NaT,
                announcement_earliest=day.tz_localize('America/New_York').tz_convert('UTC'),announcement_latest=accepted+pd.Timedelta(nanoseconds=1),
                announcement_precision='premarket_interval',known_at=accepted,source=proof['filing_url'],version_kind='original_SEC_release_upper_bound',
                source_payload_sha256=hashlib.sha256(source.read_bytes()).hexdigest(),extracted_facts_sha256=hashlib.sha256(proof_path.read_bytes()).hexdigest()))
            continue
        try:parsed=publication(folder/(item['name']+'.response'),item['headline'],issuer='Advance Auto Parts, Inc.')
        except ValueError as error:raise ValueError(item['name']+': '+str(error)) from error
        key=quarter(item['headline'],parsed['published'])
        row=dict(logical_event_id=key,known_at=parsed['known_at'],source=item['url'],original_wire_url=parsed['wire_url'],source_payload_sha256=parsed['sha256'])
        if 'Announces Date' in item['headline']:
            lower,upper,precision=notice_interval(parsed['text'],calendar)
            if parsed['known_at']>=lower:raise ValueError('Notice not available before announced release')
            notices[key]=(lower,upper)
            row.update(event_id=key+'-notice',announcement_timestamp=pd.NaT,announcement_earliest=lower,announcement_latest=upper,
                announcement_precision=precision,version_kind='original_advance_notice')
        else:
            actual[key]=parsed['published']
            row.update(event_id=key+'-actual',announcement_timestamp=parsed['published'],announcement_precision='publisher_utc',version_kind='actual_publication')
        if parsed['published'].tz_convert('America/New_York').date()<=pd.Timestamp(development_end).date():records.append(row)
    expected={'2021Q3','2021Q4',*[f'{y}Q{q}' for y in (2022,2023) for q in range(1,5)],'2024Q1','2024Q2'}
    if set(actual)!=expected or set(notices)!=expected:raise ValueError('Incomplete scheduled earnings/advance-notice coverage')
    for key,event in actual.items():
        lower,upper=notices[key]
        if not lower<=event<upper:raise ValueError('Announcement outside original schedule; revision review required: '+key)
    result=pd.DataFrame(records).sort_values('known_at').reset_index(drop=True)
    for col in ('known_at','announcement_timestamp','announcement_earliest','announcement_latest'):result[col]=pd.to_datetime(result.get(col,pd.Series(pd.NaT,index=result.index)),utc=True)
    result.attrs.update(coverage_verified=True,coverage_scope='Scheduled quarterly releases over the isolated development window',
        source_basis='Original issuer Business Wire releases, matched to issuer feed; publisher datePublished/dateModified carry explicit UTC',
        revision_policy='Current body is available only at dateModified; no backdating of revised information',additional_publications=additional,
        uncertainty='Advance-notice release times are explicit calendar-equivalent intervals. Unscheduled news is not anticipated.')
    return result
