"""Record real monitoring readiness failures without evaluating unapproved strategies."""
import hashlib
import json
import sys
from datetime import datetime,timezone
from pathlib import Path
import exchange_calendars as xcals
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from research.governance import load_configuration
from research.engine import write_new


def append_ledger(path, event):
    path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('a',encoding='utf-8') as handle:
        handle.write(json.dumps(event,allow_nan=False)+'\n')
        handle.flush()


def main():
    if sys.prefix == sys.base_prefix:
        raise RuntimeError('Use .venv')
    now = datetime.now(timezone.utc)
    stamp = now.strftime('%Y%m%dT%H%M%S%fZ')
    folder = ROOT/'reports/monitoring'/stamp
    folder.mkdir(parents=True,exist_ok=False)
    cfg = load_configuration()
    symbols = ['AA','AAL','AAOI','AAP','AAPL']
    cal = xcals.get_calendar('XNYS')
    sessions = cal.sessions_in_range((pd.Timestamp(now)-pd.Timedelta(days=14)).date(),now.date())
    completed = [s for s in sessions if cal.session_close(s) <= pd.Timestamp(now)]
    session = completed[-1].date().isoformat() if completed else None
    blockers = ['No independently approved frozen strategy registry is deployed',
                'Independent validation gate has not passed',
                'Research rules and earnings verification remain unapproved/incomplete']
    entries = []
    for symbol in symbols:
        manifest = ROOT/'strategies/approved'/(symbol+'.json')
        entries.append({'symbol':symbol,'status':'BLOCKED','approved_strategy_manifest_exists':manifest.exists(),
                        'strategy_version':None,'signal':None,'signal_date':None,'earliest_execution_session':None,
                        'data_status':'NOT_FETCHED_APPROVAL_GATE_FAILED','earnings_blackout':'NOT_EVALUATED',
                        'previous_session_comparison':'NOT_EXECUTED','issues':blockers})
    # Do not imply that manifest presence alone validates approval or integrity.
    if any(e['approved_strategy_manifest_exists'] for e in entries):
        blockers.append('Approved strategy hash/signature verification and executable monitoring adapter require implementation')
    failure_id = hashlib.sha256(json.dumps({'symbols':symbols,'blockers':blockers},sort_keys=True).encode()).hexdigest()
    receipt_path = ROOT/'monitoring/notification_receipts.jsonl'
    receipts = [json.loads(line) for line in receipt_path.read_text().splitlines()] if receipt_path.exists() else []
    sent_before = any(r.get('failure_id')==failure_id and r.get('status')=='SENT' for r in receipts)
    report = {'run_id':stamp,'created_utc':now.isoformat(),'status':'BLOCKED_MATERIAL_EXECUTION_FAILURE',
              'latest_completed_XNYS_session':session,'calendar':'exchange_calendars XNYS',
              'symbols':entries,'failure_id':failure_id,'notification_required':not sent_before,
              'notification_status':'SUPPRESSED_ALREADY_REPORTED' if sent_before else 'PENDING_CONNECTOR_SEND',
              'prices_fetched':False,'signals_evaluated':False,'strategies_modified':False,'orders_placed':False}
    write_new(folder/'daily_report.json',report)
    append_ledger(ROOT/'monitoring/ledger.jsonl',{'event':'MONITORING_BLOCKED','report':str(folder/'daily_report.json'),**report})
    write_new(folder/'notification_outbox.json',{'failure_id':failure_id,'required':not sent_before,
              'category':'MATERIAL_EXECUTION_FAILURE','symbols':symbols,'status':report['notification_status']})
    print(json.dumps({'report':str(folder/'daily_report.json'),'ledger':str(ROOT/'monitoring/ledger.jsonl'),
                      'status':report['status'],'latest_completed_session':session,
                      'notification_required':not sent_before,'failure_id':failure_id},indent=2))
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
