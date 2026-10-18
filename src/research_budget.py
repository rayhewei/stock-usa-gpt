"""Durable, atomic per-stock evaluation and external-spend reservations."""
from contextlib import contextmanager
from decimal import Decimal
import json,math,sqlite3,time
from pathlib import Path


class BudgetExceeded(RuntimeError):pass


class ResearchBudget:
    def __init__(self,path,limits):
        if any(type(v) is not int or v<1 for v in limits['evaluations'].values()):raise ValueError('Positive integer evaluation caps required')
        if any(type(v) not in (int,float) or not math.isfinite(v) or v<=0 for v in limits['runtime_seconds'].values()):raise ValueError('Finite positive runtime caps required')
        if type(limits['max_api_calls']) is not int or limits['max_api_calls']<0 or not Decimal(str(limits['max_cost_usd'])).is_finite() or Decimal(str(limits['max_cost_usd']))<0:raise ValueError('Invalid external budget')
        self.path=Path(path);self.path.parent.mkdir(parents=True,exist_ok=True);self.limits=limits
        with self.transaction() as db:
            db.execute('CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, limits TEXT)')
            db.execute('CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, stage TEXT, kind TEXT, amount TEXT, state TEXT)')
            if next(r[2] for r in db.execute('PRAGMA table_info(reservations)') if r[1]=='amount')!='TEXT':
                raise PermissionError('Exact-decimal budget migration required')
            db.execute('CREATE TABLE IF NOT EXISTS clocks (stage TEXT PRIMARY KEY, spent REAL, active REAL)')
            encoded=json.dumps(limits,sort_keys=True)
            previous=db.execute('SELECT limits FROM settings WHERE id=1').fetchone()
            if previous and previous[0]!=encoded:raise PermissionError('Persistent budget limits changed; explicit budget migration required')
            db.execute('INSERT OR IGNORE INTO settings VALUES (1,?)',(encoded,))

    @contextmanager
    def transaction(self):
        db=sqlite3.connect(self.path,timeout=30,isolation_level=None)
        try:
            db.execute('BEGIN IMMEDIATE');yield db;db.commit()
        except BaseException:db.rollback();raise
        finally:db.close()

    def reserve_evaluation(self,stage,key):
        with self.transaction() as db:
            if db.execute('SELECT 1 FROM reservations WHERE id=?',(key,)).fetchone():return False
            count=db.execute("SELECT count(*) FROM reservations WHERE stage=? AND kind='evaluation'",(stage,)).fetchone()[0]
            if count>=self.limits['evaluations'][stage]:raise BudgetExceeded(stage+' evaluation cap reached')
            db.execute('INSERT INTO reservations VALUES (?,?,?,?,?)',(key,stage,'evaluation',1,'RESERVED'))
        return True

    def reserve_api(self,key,maximum_cost_usd):
        """Call only for a provider-enforced maximum; unknown ceilings fail closed.

        Reservations remain charged after crashes/errors. This is deliberately
        conservative, not an estimate of externally incurred historical costs.
        No provider gateway is enabled by the default zero API/spend limits.
        """
        if maximum_cost_usd is None:raise PermissionError('Provider-enforced API cost ceiling required')
        cost=Decimal(str(maximum_cost_usd));cap=Decimal(str(self.limits['max_cost_usd']))
        if not cost.is_finite() or cost<0:raise ValueError('Finite nonnegative API cost required')
        with self.transaction() as db:
            if db.execute('SELECT 1 FROM reservations WHERE id=?',(key,)).fetchone():raise PermissionError('API reservation cannot be replayed')
            rows=db.execute("SELECT amount FROM reservations WHERE kind='api'").fetchall()
            if len(rows)>=self.limits['max_api_calls'] or sum((Decimal(str(r[0])) for r in rows),Decimal(0))+cost>cap:
                raise BudgetExceeded('API-call or monetary cap reached')
            db.execute('INSERT INTO reservations VALUES (?,?,?,?,?)',(key,'external','api',str(cost),'RESERVED'))

    def remaining_seconds(self,stage):
        now=time.time()
        with self.transaction() as db:rows=db.execute('SELECT stage,spent,active FROM clocks').fetchall()
        spent={s:seconds+(max(0,now-active) if active else 0) for s,seconds,active in rows}
        return max(0,min(self.limits['runtime_seconds'][stage]-spent.get(stage,0),self.limits['runtime_seconds']['per_stock']-sum(spent.values())))

    def start_clock(self,stage):
        with self.transaction() as db:
            row=db.execute('SELECT spent,active FROM clocks WHERE stage=?',(stage,)).fetchone();now=time.time()
            # An interrupted operation is charged through recovery, rather than
            # erasing unknown compute time. Completed operations do not charge downtime.
            spent=(row[0]+max(0,now-row[1]) if row and row[1] else row[0] if row else 0)
            db.execute('INSERT OR REPLACE INTO clocks VALUES (?,?,?)',(stage,spent,now))

    def stop_clock(self,stage):
        with self.transaction() as db:
            row=db.execute('SELECT spent,active FROM clocks WHERE stage=?',(stage,)).fetchone()
            if row and row[1]:db.execute('UPDATE clocks SET spent=?,active=NULL WHERE stage=?',(row[0]+max(0,time.time()-row[1]),stage))

    def finish(self,key,state):
        with self.transaction() as db:db.execute('UPDATE reservations SET state=? WHERE id=?',(state,key))

    def snapshot(self):
        with self.transaction() as db:
            rows=db.execute('SELECT stage,kind,count(*),sum(amount) FROM reservations GROUP BY stage,kind').fetchall()
        return dict(limits=self.limits,reservations=[dict(stage=s,kind=k,count=n,reserved_amount=a) for s,k,n,a in rows],
            remaining_seconds={s:self.remaining_seconds(s) for s in ('stage1','stage2')},
            external_api_execution_enabled=False,note='API ledger tracks reservations, not unverified externally incurred bills.')
