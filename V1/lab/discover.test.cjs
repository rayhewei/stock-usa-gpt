'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {generate,features,signal} = require('./discover.cjs')

test('deterministic populations survive JSON and evolve without modifying parents', () => {
  const parents = generate('a', [], 64)
  const copy = JSON.parse(JSON.stringify(parents))
  const children = generate('b', parents, 256)
  assert.deepEqual(parents, copy)
  assert.deepEqual(children, generate('b', copy, 256))
  assert.notDeepEqual(children, generate('b', [], 256))
  const all = parents.concat(children)
  assert.equal(new Set(all.map(r => r.id)).size, 320)
  assert.equal(new Set(all.map(r => r.description)).size, 320)
  assert.ok(children.some(c => parents.some(p => c.a === p.a && c.b === p.b &&
    c.min === p.min && c.confirm === p.confirm && c.g === p.g && c.cut === p.cut)))
  assert.deepEqual(generate('a', [], 0), [])
  assert.throws(() => generate('a', [], -1), RangeError)
})

const bars = Array.from({length:80}, (_,i) => ({
  open:99+i, high:102+i, low:98+i, close:100+i, volume:100+i
}))
test('warmup, prefix invariance and zero denominators', () => {
  const f = features(bars)
  assert.deepEqual(f.slice(0,20), Array(20).fill(null))
  for (let i=20; i<bars.length; i++) {
    assert.deepEqual(features(bars.slice(0,i+1)).at(-1),f[i])
  }
  assert.ok(Math.abs(f[20][4]-20)<1e-10)
  assert.equal(f[20][10],1)
  assert.equal(f[20][11],120/109.5)
  const flat = Array(21).fill({open:1,high:1,low:1,close:1,volume:0})
  assert.ok(features(flat).at(-1).every(Number.isFinite))
})
test('confirmation, filter, reversal and abstention', () => {
  const r = {a:0,min:2,b:1,align:-1,confirm:1,g:2,above:1,cut:2,side:1}
  assert.equal(signal(r,null),0)
  assert.equal(signal(r,[2,-1,2]),1)
  assert.equal(signal(r,[-2,1,2]),-1)
  assert.equal(signal(r,[2,1,2]),0)
  assert.equal(signal(r,[2,-1,1]),0)
  assert.equal(signal({...r,side:-1,above:-1},[2,-1,1]),-1)
})
