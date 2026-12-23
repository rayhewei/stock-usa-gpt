'use strict'
const {DatabaseSync}=require('node:sqlite')
const {digest}=require('../organization/validation.cjs')
const channels=['findings','opportunities','disagreements','requests','failures','regime','data','competition','resources','supervision','memory','incidents']
class Board{
 constructor(file,scope,day,now=new Date()){
  this.db=new DatabaseSync(file);this.scope=scope;this.day=day;this.now=now.toISOString()
  this.db.exec(`PRAGMA busy_timeout=10000;
    CREATE TABLE IF NOT EXISTS posts(
      id TEXT PRIMARY KEY,scope TEXT,day TEXT,thread TEXT,channel TEXT,author TEXT,
      recipient TEXT,kind TEXT,parent TEXT,created TEXT,body TEXT,data TEXT,evidence TEXT);
    CREATE INDEX IF NOT EXISTS by_day ON posts(scope,day,channel);
    CREATE INDEX IF NOT EXISTS thread ON posts(scope,thread);
    CREATE INDEX IF NOT EXISTS inbox ON posts(recipient,kind,day);
    CREATE INDEX IF NOT EXISTS replies ON posts(parent,kind);
    CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(thread,channel,author,body,data);
    CREATE TRIGGER IF NOT EXISTS searchable AFTER INSERT ON posts BEGIN
      INSERT INTO search(rowid,thread,channel,author,body,data) VALUES(new.rowid,new.thread,new.channel,new.author,new.body,new.data);
    END;
    CREATE TRIGGER IF NOT EXISTS noedit BEFORE UPDATE ON posts BEGIN SELECT RAISE(ABORT,'append only'); END;
    CREATE TRIGGER IF NOT EXISTS nodelete BEFORE DELETE ON posts BEGIN SELECT RAISE(ABORT,'append only'); END;`)
  this.insert=this.db.prepare('INSERT OR IGNORE INTO posts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
  this.lookup=this.db.prepare('SELECT * FROM posts WHERE id=?')
 }
 put(p){
  if(!channels.includes(p.channel)||!['local','cloud'].includes(p.scope)||!/^20\d\d-\d\d-\d\d$/.test(p.day))throw Error('Invalid board record')
  const values=['scope','day','thread','channel','author','recipient','kind','parent','created','body','data','evidence'].map(k=>p[k])
  if(!values.every(v=>typeof v==='string'))throw Error('Invalid message fields')
  const id=digest(values.filter((_,i)=>i!==8))
  if(p.id&&p.id!==id)throw Error('Message digest mismatch')
  this.insert.run(id,...values)
  return id
 }
 send(thread,channel,author,recipient,kind,body,data={},parent='',evidence=this.evidence||''){
  return this.put({scope:this.scope,day:this.day,thread,channel,author,recipient,kind,parent,
   created:new Date().toISOString(),body,data:JSON.stringify(data),evidence})
 }
 read(id){return this.lookup.get(id)}
 search(query,limit=50){
  const q=query.trim().split(/\s+/).filter(Boolean).map(s=>'"'+s.replaceAll('"','""')+'"').join(' AND ')
  if(!q)return []
  return this.db.prepare('SELECT p.* FROM search JOIN posts p ON p.rowid=search.rowid WHERE search MATCH ? ORDER BY p.day DESC,p.rowid DESC LIMIT ?').all(q,limit)
 }
 today(scope=this.scope){
  return this.db.prepare('SELECT * FROM posts WHERE scope=? AND day=? ORDER BY rowid').all(scope,this.day)
 }
 unanswered(){
  return this.db.prepare(`SELECT p.* FROM posts p WHERE p.scope=? AND p.kind='request'
   AND NOT EXISTS (SELECT 1 FROM posts q WHERE q.parent=p.id AND q.kind IN ('complete','expired'))`).all(this.scope)
 }
 transaction(fn){
  this.db.exec('BEGIN IMMEDIATE')
  try{const v=fn();this.db.exec('COMMIT');return v}catch(e){this.db.exec('ROLLBACK');throw e}
 }
 close(){this.db.close()}
}
module.exports={Board,channels}
