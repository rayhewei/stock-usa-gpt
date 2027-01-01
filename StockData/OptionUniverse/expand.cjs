'use strict'
const fs=require('fs'),path=require('path')
process.chdir(__dirname)
if(fs.existsSync('active.json'))throw Error('December 2026 bootstrap already complete. Use refresh.cjs for subsequent directories.')
const file='../../StockTicker.txt',backup='StockTicker.before-20261222.txt'
const read=f=>fs.readFileSync(f,'utf8').trim().split(/\r?\n/)
const original=fs.readFileSync(file,'utf8')
if(!fs.existsSync(backup))fs.writeFileSync(backup,original,{flag:'wx'})
const old=new Set(original.trim().split(/\s+/))
const listed=new Map(read('nasdaq').slice(1,-1).map(l=>l.split('|')).filter(x=>x[7]==='N').map(x=>[x[1],x]))
const aliases=new Map(['BF.A','BF.B','BRK.B','HEI.A','MOG.A','PBR.A','UHAL.B'].map(s=>[s.replace('.',''),s]))
const evidence=new Map(),unlisted=new Set(),standard=new Set()
function add(sym,source){
 const s=aliases.get(sym)||sym
 if(!listed.has(s)){if(source==='OCC')unlisted.add(sym);return}
 if(!/^[A-Z]+(?:\.[A-Z]+)?$/.test(s))throw Error(s)
 if(!evidence.has(s))evidence.set(s,new Set())
 evidence.get(s).add(source)
}
for(const line of read('20261221.txt')){
 const [root,s,,,,type]=line.split('\t')
 if(type!=='EU')continue
 add(s,'OCC')
 if(s===root)standard.add(aliases.get(s)||s)
}
for(const line of read('cboe').slice(1))add(line.split('","')[1],'Cboe')
for(const line of read('options').slice(1,-1)){
 const [root,,,date,,s,,pending]=line.split('|')
 const [m,d,y]=date.split('/')
 if(pending==='N'&&y+m+d>'20261222')add(s,'Nasdaq')
}
const names=[...evidence.keys()].sort(),extra=names.filter(s=>!old.has(s))
const retained=[...old].filter(s=>!evidence.has(s))
const rows=names.map(s=>[s,listed.get(s)[3],listed.get(s)[5],standard.has(s)?'Y':'N',...['OCC','Cboe','Nasdaq'].map(k=>evidence.get(s).has(k)?'Y':'N')])
if(names.length<5000||names.some(s=>s==='SPX'||s==='VIX'))throw Error('Unexpected coverage')
fs.writeFileSync('universe.csv',['symbol,exchange,ETF,matchingOCCRoot,OCC,Cboe,Nasdaq',...rows.map(r=>r.join(','))].join('\n')+'\n')
fs.writeFileSync('retained.txt',retained.join('\n')+'\n')
fs.writeFileSync('unmatched-occ.txt',[...unlisted].sort().join('\n')+'\n')
const output=original.trimEnd()+'\r\n'+(extra.length?extra.join('\r\n')+'\r\n':'')
if(extra.length){if(fs.readFileSync(file,'utf8')!==original)throw Error('Ticker list changed');fs.writeFileSync(file+'.tmp',output,{flag:'wx'});fs.renameSync(file+'.tmp',file)}
console.log({existing:old.size,optionable:names.length,added:extra.length,retained:retained.length,total:old.size+extra.length,ETFs:rows.filter(r=>r[2]==='Y').length,nonETF:rows.filter(r=>r[2]==='N').length,unmatched:unlisted.size,adjustedOnly:rows.filter(r=>r[3]==='N').length})
console.log(retained)
