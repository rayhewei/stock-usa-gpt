"""Only explicitly approved, hashed Data/Feature Agent packages may drive signals."""
import hashlib
import json
import os
from pathlib import Path
from urllib.parse import urlparse
import pandas as pd
import requests
from src.backtest import validate_data
from src.strategies.common import validate_frame


def load_feed(symbol,config,rules,now,latest,*,get=requests.get):
    folder=Path(config['local_root'])/symbol
    base=os.environ.get(config.get('base_url_environment',''))
    def read(name):
        if Path(name).name!=name or name in ('.','..') or '\\' in name:
            raise ValueError('Feed artifact must be a plain filename')
        if base:
            if urlparse(base).scheme!='https' or urlparse(base).username or urlparse(base).password:
                raise ValueError('HTTPS data feed required without embedded credentials')
            headers={}
            token=os.environ.get(config.get('bearer_token_environment',''))
            if token: headers['Authorization']='Bearer '+token
            response=get(base.rstrip('/')+'/'+symbol+'/'+name,headers=headers,
                timeout=config['timeout_seconds'],allow_redirects=False)
            response.raise_for_status()
            if response.status_code!=200: raise ValueError('Feed redirects are not permitted')
            value=response.content
        else: value=(folder/name).read_bytes()
        if len(value)>100_000_000: raise ValueError('Feed artifact exceeds size limit')
        return value
    manifest=json.loads(read('manifest.json'))
    if manifest.get('symbol')!=symbol or manifest.get('status')!='PASS' or manifest.get('point_in_time_approved') is not True:
        raise PermissionError('Data Agent approval and point-in-time evidence required')
    if manifest.get('independent_adjustments_verified') is not True or not manifest.get('sources'):
        raise PermissionError('Independent adjustments and field source records required')
    retrieved=pd.Timestamp(manifest['retrieved_at'])
    if retrieved.tzinfo is None or retrieved>now or now-retrieved>pd.Timedelta(hours=config['maximum_age_hours']):
        raise ValueError('Data package retrieval is stale or invalid')
    from io import BytesIO
    frames={}
    for name in ('bars','features','earnings'):
        entry=manifest['artifacts'][name]
        content=read(entry['path'])
        if hashlib.sha256(content).hexdigest()!=entry['sha256']: raise ValueError('Feed checksum mismatch: '+name)
        frames[name]=pd.read_parquet(BytesIO(content))
    bars,features,earnings=(frames[k] for k in ('bars','features','earnings'))
    if not bars.index.equals(features.index) or bars.index[-1]!=latest:
        raise ValueError('Latest completed session is missing or data contain an unfinished/future session')
    bars.attrs['adjustment']=manifest['adjustment']
    validate_data(bars,rules)
    validate_frame(features,rules)
    if (pd.to_datetime(features.signal_timestamp_utc,utc=True)>now).any():
        raise ValueError('Feature availability is in the future')
    if (pd.to_datetime(bars.available_at,utc=True)>now).any(): raise ValueError('Bar is not yet available')
    if (pd.to_datetime(features.signal_timestamp_utc,utc=True)<pd.to_datetime(bars.available_at,utc=True)).any():
        raise ValueError('Feature predates its input bar')
    if manifest.get('earnings_coverage_verified') is not True:
        raise PermissionError('Point-in-time earnings coverage required')
    if pd.Timestamp(manifest['earnings_coverage_through'])<latest+pd.Timedelta(days=14):
        raise ValueError('Earnings coverage horizon is too short')
    earnings.attrs['coverage_verified']=True
    return frames,manifest
