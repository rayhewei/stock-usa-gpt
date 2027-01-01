'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {build}=require('./refresh.cjs')
const day='20261231',stamp='File Creation Time: 1231202618:02||||'
const listed=(s,test='N',etf='N')=>['Y',s,'Example','Q','G',etf,'100',test,''].join('|')
const series=(s,date='01/15/2027',pending='N')=>[s,'N','C',date,'10.000',s,'Example',pending].join('|')
function fixture(){
 return {
  nasdaq:['Nasdaq Traded|Symbol|other fields',listed('BRK.B'),listed('X'),listed('ABC','N','Y'),listed('XYZ'),
   listed('DEAD'),listed('PEND'),listed('TEST','Y'),listed('FLEX'),stamp].join('\n'),
  options:['Root Symbol|Options Closing Type|other fields',series('XYZ'),series('X'),series('DEAD','12/31/2026'),
   series('PEND','01/15/2027','Y'),stamp].join('\n'),
  occ:['BRKB','X1','TEST','GONE','FLEX'].map(s=>[s,s==='X1'?'X':s,'Example','ABC','1',s==='FLEX'?'EF':'EU'].join('\t')).join('\n'),
  cboe:['Company Name, Stock Symbol, DPM Name','"Sample, Inc","ABC","DPM"','"Duplicate","X","DPM"'].join('\n')
 }
}
test('one option venue suffices, exchange test issues, pending series and expired contracts cannot enter',()=>{
 const result=build(day,fixture())
 assert.deepEqual(result.names,['ABC','BRK.B','X','XYZ'])
 assert.equal(result.ETFs,1)
 assert.deepEqual(result.counts,{OCC:2,Cboe:2,Nasdaq:2})
 assert.deepEqual(result.unmatched,['GONE','TEST'])
 assert.match(result.csv,/X,Q,N,N,Y,Y,Y\n/)
 assert.match(result.csv,/BRK.B,Q,N,Y,Y,N,N\n/)
})
test('directory dates and complete files are mandatory',()=>{
 const data=fixture()
 assert.throws(()=>build('20261230',data),/date/)
 assert.throws(()=>build(day,{...data,options:data.options.replace(stamp,'')}),/date/)
 assert.throws(()=>build(day,{...data,cboe:'Invalid directory'}),/Cboe/)
})
