const test=require('node:test'),assert=require('node:assert/strict')
const {signal,select}=require('./run.cjs')
test('Directional and either-side probabilities',()=>{
 const p=[.6,.2,.1,.4,.2,.3,.1,.4]
 assert.equal(signal(p,0).score,.6)
 assert.equal(signal(p,1).direction,-1)
 assert.deepEqual(signal(p,2),{bull:.2,bear:.3,direction:-1,score:.6})
 assert.throws(()=>signal([...p.slice(0,7),0],2))
})
test('Keep initial champion until forward evidence matures',()=>{
 const stats=['pretrained','scratch'].map((id,i)=>({id,category:'C',n:25,wins:18+i,origins:19}))
 const choose=()=>select(stats,'C','pretrained')
 assert.equal(choose(),'pretrained')
 stats.forEach(s=>s.origins++)
 assert.equal(choose(),'scratch')
 stats[1].status='retired'
 assert.equal(choose(),'pretrained')
})
