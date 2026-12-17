'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {features, fields} = require('./features.cjs')
const near = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-9, a + ' vs ' + b)
function rows(multiplier, n = 121) {
  let close = 100
  return Array.from({length: n}, (_, i) => {
    if (i) close *= 1 + multiplier * (i % 2 ? .01 : -.01)
    const date = new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10)
    return {date, close, volume: i === 20 ? 300 : 100}
  })
}

test('window boundaries, units and beta', () => {
  const input = rows(2)
  const out = features(new Map([['X', input], ['SPY', rows(1)]]))
  const x = out.get('X')
  assert.deepEqual(Object.keys(x[0]), fields)
  for (const n of [5,20,60,120]) {
    assert.equal(x[n-1]['ret'+n], null)
    near(x[n]['ret'+n], input[n].close - 100)
  }
  assert.equal(x[19].vol20, null)
  near(x[20].vol20, 2)
  near(x[20].relVol, 3)
  near(x[21].relVol, 100/110)
  near(x[20].relative20, x[20].ret20 - out.get('SPY')[20].ret20)
  assert.equal(x[59].beta60, null)
  near(x[60].beta60, 2)
  near(x[60].residual5, x[60].ret5 - 2 * out.get('SPY')[60].ret5)
  assert.equal(x[31].season, 2)
})

test('observed peers, ties, missing dates and prefix invariance', () => {
  const data = new Map([['X', rows(2)], ['QQQ', rows(2)], ['IWM', rows(0)], ['late', rows(1).slice(50)]])
  const x = features(data).get('X')
  assert.equal(x[0].breadth, null)
  near(x[1].breadth, 2/3)
  near(x[1].dispersion, Math.sqrt(8/9))
  near(x[20].rank20, .25)
  near(x[20].qqq20, x[20].ret20)
  near(x[20].iwm20, 0)
  assert.equal(x[60].relative20, null)
  data.get('QQQ').splice(25, 1)
  const all = features(data)
  assert.equal(all.get('X')[25].qqq20, null)
  const prefix = features(new Map([...data].map(([key, r]) => [key, r.filter(row => row.date <= data.get('X')[64].date)])))
  for (const [key, partial] of prefix) assert.deepEqual(partial, all.get(key).slice(0, partial.length))
})

test('undefined denominators and unaligned SPY intervals', () => {
  const spy = rows(1)
  spy.splice(55, 1)
  const x = features(new Map([['X', rows(2)], ['SPY', spy]])).get('X')
  assert.equal(x[55].spy20, null)
  assert.equal(x[60].beta60, null)
  near(x[116].beta60, 2)
  const flat = features(new Map([['SPY', rows(0).map(r => ({...r, volume: 0}))]])).get('SPY')[60]
  for (const k of ['beta60','residual5','relVol','dispersion','rank20']) assert.equal(flat[k], null)
})
