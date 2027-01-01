const fs=require('node:fs')
process.chdir(__dirname)
const official=JSON.parse(fs.readFileSync('summary.json'))
const {day,requested,priceScreen:p,scanned,excluded,alerts}=official
const check=JSON.parse(fs.readFileSync('quote-check.json'))
const quotes=new Map(check.day===day?check.checks.map(x=>[x.symbol,x.status]):[])
const {historicalTickers}=require('./qualification.cjs')
const {categoryLabel,spec}=require('./categories.cjs')
const {label}=require('./direction.cjs')
const latest=JSON.parse(fs.readFileSync('latest.json'))
// Only the original close can supply active alerts. An optional matching
// study supplies the two new historical rows without reissuing that close.
const panel=fs.existsSync('fifteen.cjs')?require('./fifteen.cjs').withStudy(latest):latest
const {snapshot,watch,day:watchDay,supplemental}=panel
const summary=supplemental?panel.summary:official.summary
if(watchDay!==day||watch.some(r=>r.day!==day))throw Error('Stale watchlist')
const extra=['C15','D']
const extended=summary.some(r=>extra.includes(r.category))
if(extended&&!extra.every(c=>summary.some(r=>r.category===c)))throw Error('Incomplete 15-session summary')
const tables=extended?['C',...extra]:['C']
const exportRows=new Map()
for(const category of tables){
 const rows=snapshot.filter(x=>x.category===category)
 if(rows.length!==scanned||rows.some(x=>x.day!==day)||new Set(rows.map(x=>x.symbol)).size!==scanned)
  throw Error('Stale Category '+categoryLabel(category)+' snapshot')
 exportRows.set(category,rows)
}
const qualified=historicalTickers(watch)
const total=new Set(qualified.map(r=>r.symbol)).size
const five=new Set(qualified.filter(r=>r.atLeastFive).map(r=>r.symbol)).size
const records=qualified.map(r=>{
 const history=r.records.map(x=>x.method+' '+x.direction+(spec(x.category).either?' hint':'')+' '+x.wins+'/'+x.n+' ('+(100*x.wins/x.n).toFixed(2)+'%)'+(x.category==='D'?' · '+label(x):''))
 return [day,categoryLabel(r.category),r.symbol,r.methods,r.atLeastFive,history.join(' | ')].join(',')
})
fs.writeFileSync('qualified-tickers.csv',['closeDate,category,ticker,distinctMethods,hasMethodWithFiveOrMorePredictions,historicalRecords',...records].join('\n')+'\n')
const links=[]
for(const [category,rows] of exportRows){
 const {either,inclusive}=spec(category)
 const file='category-'+category.toLowerCase()+'.csv'
 const active=new Set(alerts.filter(r=>r.category===category).map(r=>r.symbol))
 const header=['symbol','signalCloseDate','close','through',...(inclusive?['atOrAbove','atOrBelow']:['above','below']),
  'qualifiedAlert',either?'benchmarkHint':'benchmarkDirection','benchmarkMethod','benchmarkHits','benchmarkWindows',either?'benchmarkMovePct':'benchmarkDirectionalPct']
 if(either)header.push('directionN','bullFirstPct','bearFirstPct','bothSameDayPct','neitherPct')
 if(inclusive)header.push('researchOnly',either?'selectedHint':'selectedDirection')
 const records=rows.map(x=>{
  const row=[x.symbol,x.day,x.close,x.through,x.bullAbove,x.bearBelow,active.has(x.symbol),x.forecast==='abstain'?'':x.forecast,
   x.method,x.wins,x.n,x.n?+(100*x.wins/x.n).toFixed(2):'']
  if(either)row.push(x.directionN,x.bullFirstPct,x.bearFirstPct,x.bothSameDayPct,x.neitherPct)
  if(inclusive)row.push(!!supplemental,x.selectedDirection)
  return row.map(v=>JSON.stringify(v)).join(',')
 })
 fs.writeFileSync(file,[header.join(','),...records].join('\n')+'\n')
 links.push('[Category '+categoryLabel(category)+' results]('+file+')')
}
function target(a){
 const {either,inclusive}=spec(a.category)
 const up=inclusive?'at or above ':'above ',down=inclusive?'at or below ':'below '
 return either?up+a.bullAbove+' or '+down+a.bearBelow:(a.direction==='bull'?up:down)+a.threshold
}
const out=[
 '# V1 closing scan for '+day,
 '',
 ...(p.minimumVolume?[
  p.optionable+' of '+p.total+' roster entries have listed US options. '+p.above+' closed above $'+p.minimum+
  ' and traded more than '+p.minimumVolume.toLocaleString('en-US')+' shares in that session.',
  '',p.atOrBelow+' closed at or below the price cutoff. '+p.lowVolume+' cleared the price cutoff but missed the volume requirement. '+
  p.missing+' optionable tickers lacked a valid current bar. [Full screen including volumes](screen.csv)'
 ]:[p.above+' of '+p.total+' tickers closed above $'+p.minimum+'. '+p.atOrBelow+' closed at or below the cutoff. '+p.missing+' lacked a valid close.']),
 '',
 scanned+' tickers passed all data checks. The coverage denominator of '+requested+' includes missing closes. [Full coverage](universe.csv) · [All forecasts](snapshot.csv) · '+links.join(' · '),
 ...(extended?['','Category C requires a rise of at least 50% for a bullish forecast or a fall of at least 50% for a bearish forecast. Category D counts either move. Both use intraday stock highs and lows in the next 15 trading sessions, measured from the signal close.']:[]),
 ...(supplemental?['','**C and D are historical research only for this close.** Their active counts are zero. The original forecasts and alerts remain unchanged.']:[]),
 '',
 '## Historically qualified tickers',
 '',
 total+' unique tickers have at least one method strictly above 90%. '+five+' have a qualifying method with at least five completed predictions. Category counts overlap. [Ticker and method records](qualified-tickers.csv)',
 '',
 '| Category | Qualified tickers | One method | Multiple methods | At least five predictions on a qualifying method |',
 '|---|---:|---:|---:|---:|',
 ...summary.map(({category})=>{
  const rows=qualified.filter(r=>r.category===category)
  const single=rows.filter(r=>r.methods===1).length
  return '| '+[categoryLabel(category),rows.length,single,rows.length-single,rows.filter(r=>r.atLeastFive).length].join(' | ')+' |'
 }),
 '',
 'Each method uses its own completed windows for this ticker, category and side. '+(extended?'D and X':'Category X')+' sides are hints. Further methods are optional. A live notification requires a current signal, the applicable evidence checks and verified prices.',
 '',
 '## Fixed benchmark, completed 2026 windows',
 '',
 '| Category | Selected symbols | Hits | Predictions | Precision |',
 '|---|---:|---:|---:|---:|',
 ...summary.map(s=>'| '+categoryLabel(s.category)+' | '+s.selected+' | '+s.hits+' | '+s.n+' | '+(s.pct===null?'N/A':s.pct+'%')+' |'),
 '',
 '## Exploratory screen above 90%',
 '',
 '| Category | Qualifying methods by ticker and side | Perfect records | Largest sample | Active |',
 '|---|---:|---:|---:|---:|',
 ...summary.map(s=>'| '+[categoryLabel(s.category),s.watch,s.perfect,s.maxN,s.alerts].join(' | ')+' |'),
 '',
 'These results were selected after inspecting outcomes. A perfect record on a small sample provides little evidence of repeatability. Dollar levels refer to the underlying stock. A requires a move exceeding 11% within five sessions. B requires more than 15% within ten. Category X counts a move beyond 15% on either side within five sessions. Its hit rate measures the move. Direction percentages use completed matching forecasts since 2026 for each ticker, method and hint. Both means both barriers first crossed on the same day. Neither means no crossing. The CSV shows benchmark history. Alert rows use the triggering method.',
 '',
 '| Symbol | Category | Direction | Close | Price target | Through | Method | Since 2026 | 2022–25 | Close check |',
 '|---|---|---|---:|---:|---|---|---:|---:|---|',
 ...alerts.map(a=>'| '+[a.symbol,categoryLabel(a.category),spec(a.category).either?label(a):a.direction,a.close,target(a),a.through,a.method,a.wins+'/'+a.n,a.valN?a.valWins+'/'+a.valN:'—',quotes.get(a.symbol)||'unchecked'].join(' | ')+' |'),
 alerts.length?'':'No active signals.',
 '',
 '## Excluded symbols',
 '',
 ...excluded.map(x=>'- '+x.symbol+' — '+x.reason),
 '',
 '[Methodology](README.md) · [Full backtest](scores.csv) · [Price checks](quote-check.json)'
]
fs.writeFileSync('report.md',out.join('\n')+'\n')
