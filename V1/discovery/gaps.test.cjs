'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {analyze} = require('./gaps.cjs')
const day = '2026-12-16'
const row = {origin:'2026-12-09',due:day,status:'win',category:'A',direction:1}
const state = (...entries) => ({day,ledger:{day,entries}})

test('pending paper entries supply no completed evidence and private data stays local',() => {
  const s = state({...row,status:'pending',due:'2026-12-23',id:'private-example'})
  const a = analyze({A:{...s,excluded:{XYZ:'private-example'}},B:{...s,excluded:['XYZ']},C:s},day)
  assert.deepEqual(a.engines.map(e => [e.pending,e.n,e.excluded]),[[1,0,1],[1,0,1],[1,0,0]])
  assert.deepEqual(a,JSON.parse(JSON.stringify(a)))
  assert.doesNotMatch(JSON.stringify(a),/private-example|winner/i)
  assert.equal(new Set(Object.values(a.weekly.budget)).size,1)
  assert.equal(a.weekly.engines[0].pending,0)
  assert.match(a.monthly.summary,/Continue collection/)
})

test('count only resolved windows and separate failures by side and category',() => {
  const s = state(row,{...row,status:'loss',reason:'below_target',shortfall:.03},
    {...row,status:'loss',reason:'opposite_move',category:'B',direction:-1,shortfall:.14},
    {...row,status:'missing'},{...row,status:'pending'})
  const a = analyze({A:s},day)
  const e = a.engines[0]
  assert.deepEqual([e.n,e.wins,e.origins,e.shortfall,e.opposite,e.missing,e.overdue],[3,1,1,1,1,1,1])
  assert.equal(e.groups.find(g => g.side==='bear' && g.category==='B').opposite,1)
  assert.equal(e.groups.find(g => g.side==='bull' && g.category==='A').shortfall,1)
  assert.ok(a.gaps.some(g => g.topic==='Direction errors'))
  assert.equal(a.gaps[0].priority,1)
})

test('reject future snapshots, invalid entries and malformed dates',() => {
  const a = analyze({A:{...state(row),day:'2026-12-17'},B:state(null,{...row,settled:'2026-12-18'})},day)
  assert.deepEqual(a.engines.map(e => e.n),[0,0,0])
  assert.equal(a.engines[1].invalid,2)
  assert.equal(a.engines[2].day,null)
  assert.throws(() => analyze({},'2026-02-30'))
})

test('rolling reviews use due dates and assign research effort by origin coverage',() => {
  const s = state(row,...['2026-12-10','2026-12-09','2026-11-17','2026-11-16'].map(due =>
    ({...row,origin:'2026-11-02',due})))
  const a = analyze({A:s,B:s,C:state(row)},day)
  assert.equal(a.weekly.engines[0].n,2)
  assert.equal(a.monthly.engines[0].n,4)
  assert.deepEqual(a.weekly.budget,{A:30,B:30,C:40})
})
