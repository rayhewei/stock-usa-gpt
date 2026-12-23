// Extend the limited history window only when overlap validates the price scale.
const fs=require('node:fs'),{next}=require('./calendar.cjs')
process.chdir(__dirname)
const log=fs.existsSync('backfill.json')?JSON.parse(fs.readFileSync('backfill.json')):{}
const queue=fs.readFileSync('../StockTicker.txt','utf8').trim().split(/\s+/).filter(x=>/^[A-Z.-]+$/.test(x))
function save(){fs.writeFileSync('backfill.json.tmp',JSON.stringify(log,null,2));fs.renameSync('backfill.json.tmp','backfill.json')}
async function extend(s){
 const p='../StockData/'+require('./price-file.cjs').priceFile(s)
 if(!fs.existsSync(p))return
 const orig=fs.readFileSync(p,'utf8'),[head,...lines]=orig.trim().split(/\r?\n/),start=lines[0].slice(0,10)
 if(start<'2016-12-12'||start>'2017-01-10')return
 const r=await fetch('https://stock.finance.sina.com.cn/usstock/api/json_v2.php/US_MinKService.getDailyK?symbol='+s,{signal:AbortSignal.timeout(18000)})
 const data=await r.json(),idx=data.findIndex(x=>x.d===start)
 if(idx<1)throw Error('No earlier overlapping rows')
 const ratios=lines.slice(0,15).map((l,j)=>{
   const x=data[idx+j],a=l.split(',')
   if(x?.d!==a[0]||!(+x.c>0))throw Error('Unmatched overlap')
   return a[4]/x.c
 }).sort((a,b)=>a-b)
 let scale=ratios[7]
 if(Math.abs(scale-1)<.0005)scale=1
 if(!Number.isFinite(scale)||scale<=0||ratios.some(v=>Math.abs(v/scale-1)>.005))throw Error('Inconsistent overlap')
 const prev=[]
 let end=start,open=+data[idx].o,reason=''
 for(let i=idx-1;i>=0&&data[i].d>='2015';i--){
   const x=data[i],v=[x.o,x.h,x.l,x.c].map(Number)
   if(next(x.d)!==end||!require('./calendar.cjs').session(x.d)||!v.every(z=>z>0&&isFinite(z))||v[1]<Math.max(v[0],v[3])||v[2]>Math.min(v[0],v[3])||!(+x.v>0)||Math.abs(Math.log(open/v[3]))>.27){
     reason='Stopped at possible split, gap or invalid row '+x.d;break
   }
   prev.push([x.d,...v.map(z=>+(z*scale).toFixed(8)),Math.round(x.v/scale)].join(','))
   open=v[0];end=x.d
 }
 if(!prev.length)throw Error(reason||'No usable earlier data')
 if(fs.readFileSync(p,'utf8')!==orig)throw Error('Concurrent refresh')
 fs.writeFileSync(p+'.early',[head,...prev.reverse(),...lines].join('\n')+'\n')
 fs.renameSync(p+'.early',p)
 log[s]={first:end,joined:start,added:prev.length,scale,reason}
}
async function work(){while(queue.length){const s=queue.shift();try{await extend(s)}catch(e){log[s]={error:e.message}}if(queue.length%20===0)save()}}
Promise.all(Array.from({length:6},work)).then(()=>{save();console.log(Object.keys(log).length,'attempted',Object.values(log).filter(r=>r.added).length,'extended')})
