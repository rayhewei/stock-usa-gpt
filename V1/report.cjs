const fs=require('node:fs')
process.chdir(__dirname)
const {day,requested,priceScreen:p,scanned,excluded,summary,alerts}=JSON.parse(fs.readFileSync('summary.json'))
const check=JSON.parse(fs.readFileSync('quote-check.json'))
const quotes=new Map(check.day===day?check.checks.map(x=>[x.symbol,x.status]):[])
const {historicalTickers}=require('./qualification.cjs')
const {categoryLabel}=require('./categories.cjs')
const {snapshot,watch,day:watchDay}=JSON.parse(fs.readFileSync('latest.json'))
if(watchDay!==day||watch.some(r=>r.day!==day))throw Error('Stale watchlist')
const qualified=historicalTickers(watch)
const total=new Set(qualified.map(r=>r.symbol)).size
const five=new Set(qualified.filter(r=>r.atLeastFive).map(r=>r.symbol)).size
const records=qualified.map(r=>{
 const history=r.records.map(x=>x.method+' '+x.direction+(x.category==='C'?' hint':'')+' '+x.wins+'/'+x.n+' ('+(100*x.wins/x.n).toFixed(2)+'%)')
 return [day,categoryLabel(r.category),r.symbol,r.methods,r.atLeastFive,history.join(' | ')].join(',')
})
fs.writeFileSync('qualified-tickers.csv',['closeDate,category,ticker,distinctMethods,hasMethodWithFiveOrMorePredictions,historicalRecords',...records].join('\n')+'\n')
const cRows=snapshot.filter(x=>x.category==='C')
if(cRows.length!==scanned||cRows.some(x=>x.day!==day))throw Error('Stale Category X snapshot')
const cTable=cRows.map(x=>[
 x.symbol, x.day, x.close, x.through, x.bullAbove, x.bearBelow,
 alerts.some(a=>a.category==='C'&&a.symbol===x.symbol), x.forecast==='abstain'?'':x.forecast,
 x.method, x.wins, x.n, x.n?+(100*x.wins/x.n).toFixed(2):'',
 x.directionN,x.bullFirstPct,x.bearFirstPct,x.bothSameDayPct,x.neitherPct
])
fs.writeFileSync('category-c.csv',['symbol,signalCloseDate,close,through,above,below,qualifiedAlert,benchmarkHint,benchmarkMethod,benchmarkHits,benchmarkWindows,benchmarkMovePct,directionN,bullFirstPct,bearFirstPct,bothSameDayPct,neitherPct',
 ...cTable.map(row=>row.map(x=>JSON.stringify(x)).join(','))].join('\n')+'\n')
const out=[
 '# V1 closing scan for '+day,
 '',
 p.above+' of '+p.total+' tickers closed above $'+p.minimum+'. '+p.atOrBelow+' closed at or below the cutoff. '+p.missing+' lacked a valid close.',
 '',
 scanned+' tickers passed all data checks. The coverage denominator of '+requested+' includes missing closes. [Full coverage](universe.csv) · [All forecasts](snapshot.csv) · [Category X results](category-c.csv)',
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
 'Each method uses its own completed windows for this ticker, category and side. Category X sides are hints. Further methods are optional. A live notification also requires a current signal, prospective evidence and price checks.',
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
 '| Symbol | Category | Direction | Close | Strict target | Through | Method | Since 2026 | 2022–25 | Close check |',
 '|---|---|---|---:|---:|---|---|---:|---:|---|',
 ...alerts.map(a=>'| '+[a.symbol,categoryLabel(a.category),a.category==='C'?require('./direction.cjs').label(a):a.direction,a.close,a.category==='C'?'above '+a.bullAbove+' or below '+a.bearBelow:(a.direction==='bull'?'above ':'below ')+a.threshold,a.through,a.method,a.wins+'/'+a.n,a.valN?a.valWins+'/'+a.valN:'—',quotes.get(a.symbol)||'unchecked'].join(' | ')+' |'),
 alerts.length?'':'No active signals.',
 '',
 '## Excluded symbols',
 '',
 ...excluded.map(x=>'- '+x.symbol+' — '+x.reason),
 '',
 '[Methodology](README.md) · [Full backtest](scores.csv) · [Price checks](quote-check.json)'
]
fs.writeFileSync('report.md',out.join('\n')+'\n')
