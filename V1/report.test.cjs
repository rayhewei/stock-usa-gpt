'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const day='2026-12-24'
function runReport(input,study){
 const output={}
 const files={
  readFileSync:name=>JSON.stringify(input[name]),
  existsSync:name=>name==='fifteen.cjs'&&!!study,
  writeFileSync:(name,value)=>{output[name]=value}
 }
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'report.cjs'),'utf8'),{
  __dirname,process:{chdir(){}},
  require:id=>id==='node:fs'?files:id==='./fifteen.cjs'?{withStudy:study}:require(id)
 })
 return output
}

test('closing report labels legacy records X and keeps both targets and direction frequencies',()=>{
 const alert={day,category:'C',symbol:'EXAMPLE',method:'Trend',close:100,direction:'bull',wins:5,n:5,
  through:'2027-01-04',bullAbove:115,bearBelow:85,directionN:5,bullFirstPct:80,bearFirstPct:20}
 const input={
  'summary.json':{day,requested:1,scanned:1,excluded:[],priceScreen:{above:1,total:1,minimum:9,atOrBelow:0,missing:0},
   summary:['A','B','C'].map(category=>({category,selected:1,hits:5,n:5,pct:100,watch:1,perfect:1,maxN:5,alerts:1})),alerts:[alert]},
  'quote-check.json':{day,checks:[]},
  'latest.json':{day,snapshot:[alert],watch:[alert]}
 }
 // Capture the standalone reporting script's outputs without touching a live scan.
 const output=runReport(input)
 assert.deepEqual(runReport(input,x=>x),output)
 assert.equal(output['category-d.csv'],undefined)
 const md=output['report.md']
 assert.doesNotMatch(md,/Category C\b|\| C \|/)
 assert.equal(md.match(/^\| X \|/gm).length,3)
 assert.match(md,/\| EXAMPLE \| X \| Bullish first 80% \/ Bearish first 20% .*above 115 or below 85/)
 assert.match(output['qualified-tickers.csv'],/2026-12-24,X,EXAMPLE,1,true,Trend bull hint 5\/5/)
 assert.match(output['category-c.csv'],/115,85,true/)
})

function fixture(){
 const common={day,symbol:'EXAMPLE',close:100,wins:10,n:10,method:'Trend',direction:'bull',selectedDirection:'bull',forecast:'bull'}
 const side={...common,directionN:10,bullFirstPct:60,bearFirstPct:30,bothSameDayPct:10,neitherPct:0}
 const long={through:'2027-01-19',bullAbove:150,bearBelow:50}
 const rows=[
  {...side,category:'C',through:'2027-01-04',bullAbove:115,bearBelow:85},
  {...common,...long,category:'C15',threshold:150},
  {...side,...long,category:'D'}
 ]
 const summary=['A','B','C','C15','D'].map(category=>({category,selected:1,hits:10,n:10,pct:100,watch:1,perfect:1,maxN:10,alerts:1}))
 const priceScreen={above:1,total:1,minimum:9,atOrBelow:0,missing:0}
 return {
  'summary.json':{day,requested:1,scanned:1,excluded:[],priceScreen,summary,
   alerts:[...rows,{...rows[1],method:'Breakout',direction:'bear',threshold:50}]},
  'latest.json':{day,snapshot:rows,watch:rows,summary},
  'quote-check.json':{day,checks:[{symbol:'EXAMPLE',status:'matched'}]}
 }
}
test('all five categories retain their own thresholds and D reports historical first sides',()=>{
 const result=runReport(fixture()),md=result['report.md']
 assert.match(md,/1 unique tickers have at least one method/)
 assert.match(md,/\| EXAMPLE \| C \| bull \| 100 \| at or above 150/)
 assert.match(md,/\| EXAMPLE \| C \| bear \| 100 \| at or below 50/)
 assert.match(md,/\| EXAMPLE \| D \| Bullish first 60% \/ Bearish first 30% \/ Both same day 10% .*at or above 150 or at or below 50/)
 assert.match(md,/\| EXAMPLE \| X .*above 115 or below 85/)
 assert.match(md,/next 15 trading sessions/)
 assert.match(result['category-c15.csv'],/atOrAbove,atOrBelow,qualifiedAlert,benchmarkDirection/)
 assert.match(result['category-c15.csv'],/150,50,true,"bull","Trend",10,10,100,false,"bull"/)
 assert.match(result['category-d.csv'],/150,50,true,"bull","Trend",10,10,100,10,60,30,10,0,false,"bull"/)
 assert.match(result['qualified-tickers.csv'],/D,EXAMPLE,1,true,Trend bull hint .*Bullish first 60% \/ Bearish first 30%/)
 assert.match(result['qualified-tickers.csv'],/C,EXAMPLE,1,true,Trend bull 10\/10/)
 assert.doesNotMatch(md,/\bC15\b/)
})
test('optional study supplies C and D historical records without changing original alerts',()=>{
 const input=fixture(),original=input['summary.json'],full=input['latest.json']
 original.alerts=original.alerts.slice(0,1)
 original.summary=original.summary.slice(0,3)
 input['latest.json']={...full,summary:original.summary,watch:full.watch.slice(0,1),snapshot:full.snapshot.slice(0,1)}
 const result=runReport(input,panel=>{
  assert.equal(panel.snapshot.length,1)
  return {...full,supplemental:true,summary:full.summary.map(s=>({...s,alerts:0})),
   snapshot:full.snapshot.map(r=>({...r,forecast:'abstain'})),alerts:full.watch}
 })
 const md=result['report.md']
 assert.match(md,/C and D are historical research only/)
 assert.match(md,/\| EXAMPLE \| X /)
 assert.doesNotMatch(md,/\| EXAMPLE \| [CD] /)
 assert.match(result['category-d.csv'],/150,50,false,"","Trend",10,10,100,10,60,30,10,0,true,"bull"/)
 assert.match(result['category-c15.csv'],/150,50,false,"","Trend",10,10,100,true,"bull"/)
 assert.match(result['qualified-tickers.csv'],/D,EXAMPLE/)
})
test('an incomplete new category cannot be presented as a completed study',()=>{
 const input=fixture()
 input['latest.json'].snapshot=input['latest.json'].snapshot.slice(0,2)
 assert.throws(()=>runReport(input),/Stale Category D snapshot/)
})
