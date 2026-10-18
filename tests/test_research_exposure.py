"""Metadata fixtures only; no historical market prices or future observations."""
import json
import pytest
from src.research_exposure import review,assert_unexposed_cohort


def legacy(tmp_path):
    (tmp_path/'locks').mkdir()
    lock=tmp_path/'locks/AA.json'
    lock.write_text(json.dumps(dict(config=dict(active_symbol='AA',start='2017-01-01',
        oos_start='2025-01-01',end_exclusive='2026-10-16',windows=[20,50,100,200]),
        status='frozen; OOS not evaluated')))
    (tmp_path/'config').mkdir()
    (tmp_path/'config/prospective_collection.yaml').write_text("collection_start: '2026-10-19'\n")
    return lock


def test_review_preserves_lock_and_never_approves_dataset(tmp_path):
    lock=legacy(tmp_path);original=lock.read_bytes()
    result=review('AA',root=tmp_path)
    assert result['status']=='REVIEW_COMPLETE_LEGACY_QUARANTINED'
    assert result['minimum_new_cohort_start']=='2026-10-19'
    assert result['clean_dataset_approved'] is False and result['price_rows_loaded']==0
    assert lock.read_bytes()==original


@pytest.mark.parametrize('start',['2017-01-03','2024-01-02','2025-01-02','2026-10-16'])
def test_relabeling_legacy_development_or_protected_oos_is_rejected(tmp_path,start):
    legacy(tmp_path)
    with pytest.raises(PermissionError,match='quarantined'):
        assert_unexposed_cohort(dict(symbol='AA',development_start=start,clean_split_approved=True),root=tmp_path)


def test_future_cohort_is_not_permanently_poisoned_by_legacy_lock(tmp_path):
    legacy(tmp_path)
    result=assert_unexposed_cohort(dict(symbol='AA',development_start='2026-10-19'),root=tmp_path)
    assert result['legacy'] and result['clean_dataset_approved'] is False


def test_no_lock_does_not_claim_clean_approval(tmp_path):
    result=review('AAL',root=tmp_path)
    assert result['status']=='NO_LEGACY_LOCK_FOUND' and result['clean_dataset_approved'] is False


def test_missing_prospective_dataset_is_reported_precisely(tmp_path):
    from research.governance import require_execution
    legacy(tmp_path)
    with pytest.raises(PermissionError,match='approved clean two-stage dataset unavailable'):
        require_execution('strategy',symbol='AA',dataset_scope='two_stage',data_root=tmp_path)


def test_unknown_dataset_scope_is_not_an_escape_hatch():
    from research.governance import require_execution
    with pytest.raises(PermissionError,match='Unknown research dataset scope'):
        require_execution('strategy',symbol='AA',dataset_scope='ignore_legacy')


def test_deleting_private_lock_does_not_erase_registered_exposure(tmp_path):
    import yaml,hashlib
    lock=legacy(tmp_path)
    evidence=review('AA',root=tmp_path)
    register=dict(symbols={'AA':dict(legacy=evidence['legacy'],minimum_new_cohort_start='2026-10-19',
        lock_sha256=hashlib.sha256(lock.read_bytes()).hexdigest())})
    (tmp_path/'config/exposure_register.yaml').write_text(yaml.safe_dump(register))
    lock.unlink()
    with pytest.raises(PermissionError,match='quarantined'):
        assert_unexposed_cohort(dict(symbol='AA',development_start='2024-01-02'),root=tmp_path)
    assert review('AA',root=tmp_path)['minimum_new_cohort_start']=='2026-10-19'


def test_changed_legacy_lock_requires_new_exposure_review(tmp_path):
    import yaml
    lock=legacy(tmp_path)
    evidence=review('AA',root=tmp_path)
    (tmp_path/'config/exposure_register.yaml').write_text(yaml.safe_dump(dict(symbols={'AA':dict(
        legacy=evidence['legacy'],lock_sha256='wrong')})))
    with pytest.raises(PermissionError,match='differs'):
        review('AA',root=tmp_path)
