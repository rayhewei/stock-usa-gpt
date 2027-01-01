'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {compile}=require('./formula.cjs')
const {plan,critique}=require('./strategy.cjs')
const {roles}=require('./roles.cjs')
const {validate,schema}=require('./llm.cjs')
const {tickets,queue,knowledge,search,replyKey}=require('./knowledge.cjs')
const {runTrial}=require('./trials.cjs')
const {next}=require('../calendar.cjs')
const {digest}=require('../organization/validation.cjs')
const day='2025-01-02'
const record=(id,when=day,to='A')=>({id,day:when,hash:digest([id,when]),proposal:{agent:id,category:'B',experiment:'trend',threshold:.5,relation:'above',hypothesis:'Momentum',falsifier:'No lift',question:'Investigate this finding',recipient:to,lesson:'Lesson'},trial:{picks:[{symbol:'AAA'}],summary:{eligible:2,available:2,selected:1}}})
test('Q distributes unique test slots and routes exactly one question to each role',()=>{
 const history=[]
 for(let i=0;i<22;i++){
  const today=next(day,i)
  const p=plan(today,history),a=Object.entries(p.assignments)
  assert.equal(a.length,18)
  assert.equal(new Set(a.map(([k,v])=>v.recipient)).size,18)
  assert.equal(new Set(a.map(([k,v])=>v.category+'/'+v.experiment)).size,18)
  for(const [id,v] of a){
   assert.notEqual(v.recipient,id)
   assert(roles[id].experiments.includes(v.experiment))
  }
  assert.equal(a.filter(([id,v])=>v.experiment==='formula').length,3)
  assert.equal(p.priority,i?'B':'A')
  history.push(record('Q',today))
  assert.deepEqual(plan(today,history),p)
 }
})
test('R checks repeated samples and challenges overfit without executing model code',()=>{
 const reviewed=critique([record('A'),record('B'),record('R')])
 assert.equal(reviewed.distinct,1)
 assert.equal(reviewed.duplicateGroups,1)
 assert(reviewed.docket.every(r=>r.flags.includes('small selection')))
 for(const bad of ['','x','trend trend avg','gap max','gap trend','gap trend avg process','gap trend avg;','trend liquidity product '+'flip '.repeat(15)+'root','gap eval(1)','trend __proto__']){
  assert.throws(()=>compile(bad))
 }
 const fn=compile('trend liquidity product disagreement flip avg')
 assert.equal(fn(x=>({trend:.5,liquidity:.5,disagreement:.25})[x]),.5)
 assert.equal(fn(()=>null),null)
 const row={origin:day,category:'A',due:next(day,5),base:10,symbol:'AAA',calls:{equal:{p:.5,d:-1}},trend:-.2,relativeVolume:1}
 const proposal={category:'A',experiment:'formula',relation:'above',threshold:.5,formula:'trend liquidity avg'}
 const test=runTrial(proposal,[row])
 assert.equal(test.picks[0].direction,-1)
 assert.equal(runTrial(proposal,[{...row,trend:null}]).summary.missing,1)
 assert.throws(()=>runTrial(proposal,[{...row,win:true}]))
 assert.equal(runTrial({...proposal,experiment:'rejections'},[row],[],{A:{accepted:1,rejected:1,collapsed:2}}).summary.measurement,.25)
})
test('O accepts an answer only from the owner on a later close and tracks deferral',()=>{
 const r=record('C'),key=replyKey(r.hash)
 const d=record('A',next(day),'J');d.proposal[key]='DEFER Await full horizon.'
 const a=record('A',next(day,2),'O');a.proposal[key]='ANSWER No benefit measured.'
 assert.equal(queue('A',[r],day).length,0)
 assert.equal(queue('A',[r],next(day))[0].key,key)
 assert.equal(tickets([r,d],next(day))[0].status,'deferred')
 assert.equal(tickets([r,d],next(day,2))[0].escalation,'H')
 assert.equal(tickets([r,d,a],next(day,2))[0].status,'answered')
 assert.throws(()=>tickets([r,{...a,id:'B'}],next(day,2)))
 assert.equal(queue('A',[r,d,a],next(day,3)).length,0)
 const db=knowledge({day:next(day,2)},[r,d,a].map(record=>({record,score:{pending:1}})))
 assert.equal(search(db,['answered']).tasks.length,1)
 assert.equal(search(db,['momentum','pending']).entries.length,3)
})
test('assignment and reply obligations cannot be bypassed by returned JSON',()=>{
 const assignment=plan(day,[]).assignments.R
 const input={assignment,requests:[{key:'reply_abc'}]}
 const example={...record('R').proposal,...assignment,observation:'No evidence',formula:'trend liquidity avg',reply_abc:'ANSWER Measured separately.'}
 assert(schema('R',roles.R,input).required.includes('reply_abc'))
 validate('R',roles.R,example,input)
 for(const extra of [{category:'B'},{formula:'eval'},{recipient:'M'},{reply_abc:'Done'},{threshold:2}]){
  assert.throws(()=>validate('R',roles.R,{...example,...extra},input))
 }
})
test('searchable notebook escapes generated text and filters by status and keywords',()=>{
 const {notebook}=require('./notebook.cjs')
 const r=record('C')
 r.proposal.question='<script>outside()</script>'
 const db=knowledge({day},[{record:r,score:{pending:1}}])
 const body=notebook(db)
 assert(!body.includes('<script>outside'))
 const text={value:'momentum',addEventListener(k,fn){this.change=fn}}
 const state={value:'pending',addEventListener(k,fn){this.change=fn}}
 const shown={}
 const rows=[{dataset:{state:'pending'},textContent:'Momentum gate'},{dataset:{state:'open'},textContent:'Question'}]
 const script=body.split('<script>')[1].split('</script>')[0]
 const hash=require('node:crypto').createHash('sha256').update(script).digest('base64')
 assert(body.includes('sha256-'+hash))
 require('node:vm').runInNewContext(script,{document:{getElementById:id=>({text,state,shown})[id],querySelectorAll:()=>rows}})
 assert.equal(shown.textContent,'1 of 2 records')
 assert(rows[1].hidden)
 state.value='open';state.change()
 assert.equal(shown.textContent,'0 of 2 records')
 text.value='';text.change()
 assert(!rows[1].hidden)
})
