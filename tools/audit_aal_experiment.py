"""Independent arithmetic/accounting checks on saved DEVELOPMENT artifacts only."""
from pathlib import Path
import json
import math
import sys
from collections import Counter
import numpy as np
import pandas as pd


def audit(folder):
    folder=Path(folder);contract=json.loads((folder/'study/contract.json').read_text())
    rules=contract['rules'];initial=rules['execution']['initial_capital'];fee=rules['execution']['transaction_cost_bps_each_side']/10000
    trials=json.loads((folder/'study/all_trials.json').read_text())
    counts=Counter();rejects=Counter();checks=0;closed_total=0;open_total=0
    for trial in trials:
        counts[trial['status']]+=1;metrics=trial.get('metrics',{})
        rejects.update(metrics.get('rejection_reasons',[]))
        parent=folder/'study/trend_following'/f'trial_{trial["trial"]:05d}'
        report=json.loads((parent/'walk_forward_report.json').read_text())
        assert report['scope']=='development_only' and report['oos_rows_loaded']==0
        assert len(report['folds'])==rules['development']['folds']
        for i,fold in enumerate(report['folds']):
            source=parent/f'fold_{i}'
            ledger=pd.read_csv(source/'trades.csv')
            signals=pd.read_csv(source/'signals.csv',index_col=0)
            equity=pd.read_csv(source/'equity.csv')
            summary=json.loads((source/'metrics.json').read_text())
            assert pd.Timestamp(fold['validation'][-1]['session'])<=pd.Timestamp(contract['identity']['manifest']['development_end'])
            signal_positions={pd.Timestamp(t):j for j,t in enumerate(signals.signal_timestamp)}
            open_timestamps={pd.Timestamp(row['open_timestamp']):j for j,row in enumerate(fold['validation'])}
            for t in ledger.itertuples():
                assert pd.Timestamp(t.entry_signal_timestamp)<pd.Timestamp(t.entry_timestamp)
                assert open_timestamps[pd.Timestamp(t.entry_timestamp)]==signal_positions[pd.Timestamp(t.entry_signal_timestamp)]+1
                assert math.isclose(t.entry_fee,t.entry_qty*t.entry_fill_price*fee,rel_tol=1e-10)
                if t.classification=='OPEN':
                    assert pd.isna(t.exit_timestamp) and pd.isna(t.directional_return)
                    open_total+=1;continue
                closed_total+=1
                move=(t.exit_price*t.split_factor/t.entry_price-1 if t.side=='BULLISH'
                      else t.entry_price/(t.exit_price*t.split_factor)-1)
                assert math.isclose(move,t.directional_return,abs_tol=1e-12)
                cl=rules['classification'];expected='SUCCESS' if move>=cl['success_min_directional_move'] else 'PARTIAL' if move>=cl['partial_min_directional_move'] else 'FAILURE'
                assert expected==t.classification
                side=1 if t.side=='BULLISH' else -1
                pnl=side*(t.final_shares*t.exit_fill_price-t.entry_qty*t.entry_fill_price)+t.dividend_cash-t.entry_fee-t.exit_fee-t.borrow_cost
                assert math.isclose(pnl,t.net_pnl,abs_tol=1e-7)
                assert math.isclose(t.exit_fee,t.final_shares*t.exit_fill_price*fee,rel_tol=1e-10)
                checks+=5
            terminal=initial+ledger.net_pnl.fillna(0).sum()+ledger.unrealized_net_pnl.fillna(0).sum()
            assert math.isclose(terminal,summary['final_equity'],abs_tol=1e-6)
            assert math.isclose(terminal,float(equity.equity.iloc[-1]),abs_tol=1e-6)
            assert summary['completed_trades']==int((ledger.classification!='OPEN').sum())
            assert summary['OPEN']==int((ledger.classification=='OPEN').sum())
            checks+=4
    summary=json.loads((folder/'study/summary.json').read_text())
    assert summary['locked_oos_qualification']['status']=='NOT_EVALUATED'
    result=dict(status='PASS',trials=len(trials),folds=len(trials)*rules['development']['folds'],
                trial_states=dict(counts),rejection_reasons=dict(rejects),completed_trade_records=closed_total,
                open_position_records=open_total,arithmetic_checks=checks,valid_candidate=summary['best_per_family']['trend_following'],
                oos_loaded=False,note='Repeated trade records across different candidates are separate experiments, not independent evidence.')
    (folder/'development_artifact_audit.json').write_text(json.dumps(result,indent=2))
    return result


if __name__=='__main__':print(json.dumps(audit(sys.argv[1]),indent=2))
