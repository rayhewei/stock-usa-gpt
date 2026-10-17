"""Symbol-generic approval loader, using explicitly synthetic fixture frames."""
import hashlib
import json
import pandas as pd
import pytest
from src import features


def test_approved_aal_dataset_is_loaded_without_aa_dependency(tmp_path,monkeypatch):
    monkeypatch.setattr(features,'ROOT',tmp_path)
    folder=tmp_path/'data/processed';folder.mkdir(parents=True)
    report=dict(symbol='AAL',status='PASS',dataset_approved=True,datasets={})
    for symbol in ('AAL','SPY','XLB'):
        path=folder/f'{symbol}.parquet'
        pd.DataFrame({'engineering_fixture':[1]}).to_parquet(path)
        report['datasets'][symbol]=dict(parquet=str(path.relative_to(tmp_path)),parquet_sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    p=tmp_path/'quality.json';p.write_text(json.dumps(report))
    assert set(features.approved_inputs(p))=={'AAL','SPY','XLB'}


def test_unapproved_aal_dataset_is_never_opened(tmp_path,monkeypatch):
    path=tmp_path/'quality.json'
    path.write_text(json.dumps(dict(symbol='AAL',status='FAIL',dataset_approved=False)))
    monkeypatch.setattr(pd,'read_parquet',lambda *args:pytest.fail('Unapproved AAL prices read'))
    with pytest.raises(PermissionError): features.approved_inputs(path)
