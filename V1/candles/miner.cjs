'use strict'
const {createHash}=require('node:crypto')
const hash=s=>createHash('sha256').update(s).digest('hex')

// Token order defines the bit positions in a candle's feature mask.
// Fractions use high-low, except range/open and changes from the previous bar.
const shapes=[
 'body>=50%','body<=25%','upper>=35%','lower>=35%',
 'upper<=15%','lower<=15%','range/open>=3%','range/open<=2%',
 'bull body>=25%','bear body>=25%','close in top third','close in bottom third'
]
const transitions=[
 'open>prev close','open<prev close','range>prev range','range<prev range',
 'volume>prev volume','volume<prev volume','higher high','lower low',
 'close>prev close','close<prev close'
]
const tokens=[...shapes,...transitions]
const bits=new Map(tokens.map((key,i)=>[key,1<<i]))

function generate(seed,parents=[],count=48){
 if(!Number.isSafeInteger(count)||count<0)throw RangeError('Invalid count')
 let state=parseInt(hash(seed).slice(0,8),16)
 function random(n){
  state=(state+0x6d2b79f5)>>>0
  let x=Math.imul(state^(state>>>15),state|1)
  x^=x+Math.imul(x^(x>>>7),x|61)
  return Math.floor(((x^(x>>>14))>>>0)/4294967296*n)
 }
 const pick=a=>a[random(a.length)]
 const fresh=n=>Array.from({length:n},(_,i)=>pick(i?tokens:shapes))
 const seen=new Set(parents.map(p=>p.name)),out=[]
 // Explore every length before repeating. Reserve half of later trials
 // for local substitutions, directional reversals and crossover.
 const lengths=Array.from({length:20},(_,i)=>i+1)
 for(let i=19;i>0;i--){
  const j=random(i+1)
  ;[lengths[i],lengths[j]]=[lengths[j],lengths[i]]
 }
 let trial=0
 while(out.length<count){
  const evolve=parents.length&&trial%2===0
  const length=lengths[Math.floor(trial/(parents.length?2:1))%20]
  trial++
  let sequence,direction,misses
  if(evolve){
   const p=pick(parents)
   sequence=p.sequence.slice()
   direction=p.direction
   misses=p.misses
   const i=random(sequence.length)
   switch(random(5)){
    case 0: direction=-direction; break
    case 1: sequence.splice(i,sequence.length-i,...pick(parents).sequence.slice(i)); break
    default: sequence[i]=pick(i?tokens:shapes)
   }
  }else{
   sequence=fresh(length)
   direction=pick([1,-1])
   misses=Math.floor((length-2)*pick([.3,.36,.42]))
  }
  const n=sequence.length
  misses=Math.max(0,Math.min(misses,Math.floor((n-2)*.42)))
  const name='Motif-'+hash(JSON.stringify([sequence,misses,direction])).slice(0,16)
  if(seen.has(name))continue
  seen.add(name)
  const description=(direction===1?'Bullish':'Bearish')+' | '+sequence.join(' → ')+
   (misses?' | endpoints required, up to '+misses+' interior misses':' | all required')
  out.push({name,description,length:n,sequence,misses,direction})
 }
 return out
}

function mask(r,p){
 const {open:o,close:c,high:h,low:l,volume:v}=r
 const range=h-l,body=Math.abs(c-o),upper=h-Math.max(o,c),lower=Math.min(o,c)-l
 if(!(range>0))return 0
 let m=(body>=.5*range)|((body<=.25*range)<<1)|((upper>=.35*range)<<2)|
  ((lower>=.35*range)<<3)|((upper<=.15*range)<<4)|((lower<=.15*range)<<5)|
  ((range>=.03*o)<<6)|((range<=.02*o)<<7)|((c-o>=.25*range)<<8)|
  ((o-c>=.25*range)<<9)|((3*(h-c)<=range)<<10)|((3*(c-l)<=range)<<11)
 if(p)m|=((o>p.close)<<12)|((o<p.close)<<13)|((range>p.high-p.low)<<14)|
  ((range<p.high-p.low)<<15)|((v>p.volume)<<16)|((v<p.volume)<<17)|
  ((h>p.high)<<18)|((l<p.low)<<19)|((c>p.close)<<20)|((c<p.close)<<21)
 return m
}

function scan(rows,rules){
 const result=Array.from({length:rows.length},()=>[])
 const features=new Uint32Array(rows.length)
 for(let i=0;i<rows.length;i++)features[i]=mask(rows[i],rows[i-1])
 for(const {name,direction,sequence,misses} of rules){
  const pattern=sequence.map(t=>bits.get(t)),last=pattern.length-1
  const start=pattern[0],end=pattern[last]
  windows: for(let i=last;i<rows.length;i++){
   if(!(features[i]&end)||!(features[i-last]&start))continue
   let allowed=misses
   for(let j=1;j<last;j++){
    if(!(features[i-last+j]&pattern[j])&&--allowed<0)continue windows
   }
   result[i].push({name,direction})
  }
 }
 return result
}
module.exports={generate,scan}
