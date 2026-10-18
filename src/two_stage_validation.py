"""Independent read-only frozen-strategy OOS evaluation and scalar ledger audit.

No discovery, candidate ranking or parameter fitting is imported from the
two-stage Strategy runner. Opening OOS consumes a durable per-symbol receipt.
"""
import hashlib
import json
import math
from decimal import Decimal
from pathlib import Path
import numpy as np
import pandas as pd
from src.backtest import load_rules, run_backtest
from src.strategies.common import ROOT, fingerprint, load_strategy, validate_frame
from src.strategy_search import write_json
from src.research_provenance import environment_versions


def source_hashes():
    return {p.relative_to(ROOT).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
            for directory in ('src','research','scripts','config','agents')
            for p in (ROOT/directory).rglob('*') if p.suffix in ('.py','.yaml','.md','.json')}


def audit_ledger(result,bars,signals,rules):
    """Independent scalar split/dividend/borrow/fee/P&L and timing reconciliation."""
    checks = 0
    initial = rules['execution']['initial_capital']
    fee = rules['execution']['transaction_cost_bps_each_side']/10000
    slip = rules['execution']['slippage_bps_each_side']/10000
    opens = pd.DatetimeIndex(bars.open_timestamp)
    signal_times = pd.DatetimeIndex(signals.signal_timestamp)
    def near(a,b):
        nonlocal checks
        if not math.isclose(float(a),float(b),rel_tol=1e-9,abs_tol=1e-7):
            raise ValueError(f'Independent accounting mismatch: {a} versus {b}')
        checks += 1
    for trade in result.trades.itertuples():
        entry = opens.get_loc(trade.entry_timestamp)
        decision = signal_times.get_loc(trade.entry_signal_timestamp)
        if entry != decision+1 or trade.entry_signal_timestamp >= trade.entry_timestamp:
            raise ValueError('Independent next-session execution check failed')
        if signals.state.iloc[decision] != trade.side: raise ValueError('Entry does not match prior signal')
        direction = 1 if trade.side == 'BULLISH' else -1
        near(trade.entry_price,bars.open.iloc[entry])
        near(trade.entry_fill_price,trade.entry_price*(1+direction*slip))
        near(trade.entry_fee,trade.entry_qty*trade.entry_fill_price*fee)
        closed = trade.classification != 'OPEN'
        end = opens.get_loc(trade.exit_timestamp) if closed else len(bars)-1
        qty,dividend,borrow = float(trade.entry_qty),0.,0.
        for pos in range(entry,end+1):
            if pos > entry:
                if direction == -1:
                    seconds = (bars.open_timestamp.iloc[pos]-bars.close_timestamp.iloc[pos-1]).total_seconds()
                    borrow += qty*bars.close.iloc[pos-1]*rules['execution']['annual_short_borrow_rate']*seconds/(rules['execution']['borrow_day_count']*86400)
                if bars.attrs['adjustment']['mode'] == 'raw_with_actions':
                    qty *= bars.split_ratio.iloc[pos]
                    dividend += direction*qty*bars.dividend.iloc[pos]
            if closed and pos == end: break
            if direction == -1:
                seconds = (bars.close_timestamp.iloc[pos]-bars.open_timestamp.iloc[pos]).total_seconds()
                borrow += qty*bars.close.iloc[pos]*rules['execution']['annual_short_borrow_rate']*seconds/(rules['execution']['borrow_day_count']*86400)
        near(trade.final_shares,qty)
        near(trade.split_factor,qty/trade.entry_qty)
        near(trade.dividend_cash,dividend)
        near(trade.borrow_cost,borrow)
        if closed:
            near(trade.exit_price,bars.open.iloc[end])
            near(trade.exit_fill_price,trade.exit_price*(1-direction*slip))
            near(trade.exit_fee,qty*trade.exit_fill_price*fee)
            adjusted_exit = trade.exit_price*trade.split_factor
            move = adjusted_exit/trade.entry_price-1 if direction == 1 else trade.entry_price/adjusted_exit-1
            near(trade.directional_return,move)
            c = rules['classification']
            entry_decimal,exit_decimal,factor_decimal = (Decimal(str(x)) for x in (trade.entry_price,trade.exit_price,trade.split_factor))
            exact_move = exit_decimal*factor_decimal/entry_decimal-1 if direction == 1 else entry_decimal/(exit_decimal*factor_decimal)-1
            expected = 'SUCCESS' if exact_move >= Decimal(str(c['success_min_directional_move'])) else 'PARTIAL' if exact_move >= Decimal(str(c['partial_min_directional_move'])) else 'FAILURE'
            if expected != trade.classification: raise ValueError('Independent classification mismatch')
            pnl = direction*(qty*trade.exit_fill_price-trade.entry_qty*trade.entry_fill_price)+dividend-trade.entry_fee-trade.exit_fee-borrow
            near(trade.net_pnl,pnl)
        else:
            if pd.notna(trade.exit_timestamp) or pd.notna(trade.directional_return): raise ValueError('OPEN incorrectly treated as completed')
            pnl = direction*(qty*bars.close.iloc[-1]-trade.entry_qty*trade.entry_fill_price)+dividend-trade.entry_fee-borrow
            near(trade.unrealized_net_pnl,pnl)
    total = initial+result.trades.net_pnl.fillna(0).sum()+result.trades.unrealized_net_pnl.fillna(0).sum()
    near(total,result.summary['final_equity'])
    near(total,result.equity.equity.iloc[-1])
    curve = pd.Series([initial]+result.equity.equity.tolist())
    near((curve/curve.cummax()-1).min(),result.summary['max_drawdown'])
    completed = result.trades.classification.ne('OPEN')
    if int(completed.sum()) != result.summary['completed_trades']: raise ValueError('Completed count mismatch')
    return dict(status='PASS',scalar_checks=checks,completed_trades=int(completed.sum()),OPEN=int((~completed).sum()),
                note='Scalar reconciliation independently recomputes timing and accounting. Frozen signal logic is checked by prefix invariance, not retuned.')


def validate_winner(winner_path,output,*,root=ROOT):
    output = Path(output)
    output.mkdir(parents=True,exist_ok=False)
    report = dict(status='NOT_RUN',oos_evaluated=False,monitoring_approved=False)
    try:
        winner = json.loads(Path(winner_path).read_text())
        if winner['status'] != 'FROZEN_WINNER' or not winner.get('winner'):
            report['reason'] = 'No frozen selected winner; OOS remains unopened'
            return report
        record = winner['winner']['finalist']
        if record.get('validation_mode')=='prospective_only':
            raise PermissionError('This Bayesian winner requires new prospective data; historical OOS evaluation is disabled')
        rules = load_rules()
        if record['source_sha256'] != source_hashes() or record['rules_sha256'] != fingerprint(rules):
            raise PermissionError('Frozen source/rules changed')
        if record['environment'] != environment_versions(): raise PermissionError('Frozen dependency environment changed')
        model_file = Path(record['model_directory'])/'strategy.joblib'
        if hashlib.sha256(model_file.read_bytes()).hexdigest() != record['model_sha256']:
            raise PermissionError('Frozen model hash mismatch')
        symbol = winner['symbol']
        folder = Path(root)/'data/locked_oos'/symbol
        manifest = json.loads((folder/'manifest.json').read_text())
        if manifest.get('status') != 'PASS' or manifest.get('scope') != 'locked_oos' or manifest.get('clean_oos_approved') is not True or manifest.get('symbol') != symbol:
            raise PermissionError('Independent clean locked-OOS manifest required')
        development = json.loads((Path(root)/'data/two_stage'/symbol/'manifest.json').read_text())
        if fingerprint(development) != record['data_manifest_sha256']:
            raise PermissionError('Original split provenance changed')
        report['evidence'] = development.get('evidence','ACTUAL_APPROVED_MARKET_DATA')
        registry_path = Path(record['model_directory']).parents[2]/'frozen_finalists.json'
        registry = json.loads(registry_path.read_text())
        selection_receipt = json.loads((Path(root)/'data/two_stage'/symbol/'selection_consumed.json').read_text())
        if record not in registry or selection_receipt.get('finalists_sha256') != fingerprint(registry):
            raise PermissionError('Winner must belong to the consumed frozen-finalist competition')
        with (folder/'evaluation_consumed.json').open('x',encoding='utf-8') as stream:
            json.dump({'symbol':symbol,'frozen_model_sha256':record['model_sha256'],'status':'CONSUMED'},stream,indent=2)
        frames = {}
        for name in ('bars','features','earnings','context_features'):
            item = manifest['artifacts'][name]
            file = (Path(root)/item['path']).resolve()
            if not file.is_relative_to(folder.resolve()): raise PermissionError('OOS artifact path escape')
            if hashlib.sha256(file.read_bytes()).hexdigest() != item['sha256']: raise ValueError('OOS artifact hash mismatch')
            frames[name] = pd.read_parquet(file)
        bars,features,context = (frames[k] for k in ('bars','features','context_features'))
        expected_count = development['total_session_count']-development['partition_plan']['development_count']
        if not bars.index.equals(features.index) or len(bars) != expected_count or str(bars.index[0].date()) != development['locked_oos_start']:
            raise PermissionError('Original locked OOS indices/count violated')
        if context.index[-1] != pd.Timestamp(development['development_end']): raise PermissionError('OOS context boundary mismatch')
        validate_frame(context,rules)
        model = load_strategy(record['model_directory'])
        original_scope_end = model.development_end
        # Evaluation boundary only; no fit, threshold change, parameters or file
        # modification. The exact pre-selection trained artifact stays frozen.
        model.development_end = features.index[-1]
        signals = model.generate_signals(features,history=context)
        pd.testing.assert_frame_equal(signals.iloc[:2],model.generate_signals(features.iloc[:2],history=context))
        result = run_backtest(bars,signals,frames['earnings'],rules)
        if result.metadata['provisional']: raise PermissionError('Provisional OOS cannot qualify')
        reconciliation = audit_ledger(result,bars,signals,rules)
        result.trades.to_csv(output/'trades.csv',index=False)
        result.trades.loc[result.trades.classification.eq('OPEN')].to_csv(output/'open_positions.csv',index=False)
        result.equity.to_csv(output/'equity.csv')
        signals.to_csv(output/'signals.csv')
        successes = int(result.trades.classification.eq('SUCCESS').sum())
        n = result.summary['completed_trades']
        qualified = bool(n >= 1 and successes == n)
        report.update(status='PASS',oos_evaluated=True,qualification='HISTORICAL_QUALIFIED' if qualified else 'NOT_QUALIFIED',
            evidence='LOW_EVIDENCE' if n < rules['validation']['low_evidence_below_completed_trades'] else 'SAMPLE_THRESHOLD_MET',
            performance=result.summary,independent_reconciliation=reconciliation,engine=result.metadata,
            frozen_model_sha256=record['model_sha256'],original_development_scope_end=str(original_scope_end),
            evaluation_scope_end=str(features.index[-1]),training_or_tuning_executed=False,
            multiple_testing_note='Winner followed two research stages and reserved selection. Trial counts are in the frozen run; OOS is single-use, not a future guarantee.')
        if hashlib.sha256(model_file.read_bytes()).hexdigest() != record['model_sha256']: raise PermissionError('Frozen artifact changed during validation')
        return report
    except Exception as exc:
        report.update(status='FAIL',error=f'{type(exc).__name__}: {exc}')
        return report
    finally: write_json(output/'independent_oos_validation.json',report)
