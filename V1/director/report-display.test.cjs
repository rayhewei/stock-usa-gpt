'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const day='2026-12-24'

test('research director labels both evidence sets and coverage priorities without changing agent names or data keys',()=>{
 const {render}=require('./report.cjs')
 const counts={historical:8,five:6,additional:2,prospective:3,validated:1,approved:0}
 const level={delivered:0,hits:0,completed:0,pending:0,missing:0}
 const report={day,counts:{A:counts,B:counts,C:counts},distinctFive:6,newDistinctFive:2,completeHistory:true,
  delivery:{coverage:'observed',levels:{1:level,2:level}},roster:{above:8,total:8,missing:0},
  organization:{stage:'frozen',aligned:8},plan:{history:['C','B','A']},issues:['V1-C awaiting review']}
 const md=render(report)
 assert.match(md,/\| X \| 8 \| 6 \| 2 \|/)
 assert.match(md,/\| X \| 3 \| 1 \| 0 \|/)
 assert.match(md,/coverage gap is X, B, A\./)
 assert.match(md,/V1-C awaiting review/)
 assert.deepEqual(report.plan.history,['C','B','A'])
 assert.deepEqual(Object.keys(report.counts),['A','B','C'])
})
