'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const day='2026-12-24'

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
 const output={}
 const files={readFileSync:name=>JSON.stringify(input[name]),writeFileSync:(name,value)=>{output[name]=value}}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'report.cjs'),'utf8'),{
  __dirname,process:{chdir(){}},require:id=>id==='node:fs'?files:require(id)
 })
 const md=output['report.md']
 assert.doesNotMatch(md,/Category C\b|\| C \|/)
 assert.equal(md.match(/^\| X \|/gm).length,3)
 assert.match(md,/\| EXAMPLE \| X \| Bullish first 80% \/ Bearish first 20% .*above 115 or below 85/)
 assert.match(output['qualified-tickers.csv'],/2026-12-24,X,EXAMPLE,1,true,Trend bull hint 5\/5/)
 assert.match(output['category-c.csv'],/115,85,true/)
})
