"""Transactional monitoring ledger and durable, ambiguity-aware notification outbox."""
import hashlib
import json
from pathlib import Path
import sqlite3


class State:
    def __init__(self,path):
        Path(path).parent.mkdir(parents=True,exist_ok=True)
        self.connection=sqlite3.connect(path)
        self.connection.execute('PRAGMA journal_mode=DELETE')
        self.connection.executescript('''
            CREATE TABLE IF NOT EXISTS positions(symbol TEXT, version TEXT, session TEXT, state TEXT,
                PRIMARY KEY(symbol,version));
            CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, payload TEXT NOT NULL,
                status TEXT NOT NULL, run_id TEXT, receipt TEXT);
            CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
        ''')
        self.connection.commit()

    def previous(self,symbol,version):
        row=self.connection.execute('SELECT session,state FROM positions WHERE symbol=? AND version=?',(symbol,version)).fetchone()
        return dict(session=row[0],state=row[1]) if row else None

    def record(self,payload,*,update=None,event=None):
        with self.connection:
            self.connection.execute('INSERT INTO ledger(payload) VALUES(?)',(json.dumps(payload,sort_keys=True),))
            if update:
                self.connection.execute('INSERT OR REPLACE INTO positions VALUES(?,?,?,?)',update)
            if event:
                identifier=hashlib.sha256(json.dumps(event,sort_keys=True).encode()).hexdigest()
                self.connection.execute('INSERT OR IGNORE INTO events VALUES(?,?,?,NULL,NULL)',
                    (identifier,json.dumps(event,sort_keys=True),'PENDING'))

    def claim(self,run_id):
        with self.connection:
            # A prior process may have sent a claimed message before crashing.
            self.connection.execute("UPDATE events SET status='UNCERTAIN' WHERE status='SENDING'")
            rows=self.connection.execute("SELECT id,payload FROM events WHERE status IN ('PENDING','RETRYABLE') ORDER BY rowid").fetchall()
            for identifier,_ in rows:
                self.connection.execute("UPDATE events SET status='SENDING',run_id=? WHERE id=?",(run_id,identifier))
        return [dict(id=identifier,payload=json.loads(payload)) for identifier,payload in rows]

    def receipt(self,identifier,status,receipt):
        if status not in ('SENT','RETRYABLE','UNCERTAIN'): raise ValueError('Invalid delivery status')
        with self.connection:
            changed=self.connection.execute("UPDATE events SET status=?,receipt=? WHERE id=? AND status='SENDING'",
                (status,json.dumps(receipt,sort_keys=True),identifier)).rowcount
            if changed!=1: raise ValueError('Outbox claim no longer owned')

    def events(self):
        return [dict(id=r[0],status=r[1],payload=json.loads(r[2])) for r in self.connection.execute('SELECT id,status,payload FROM events ORDER BY rowid')]

    def close(self): self.connection.close()
