'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {detect, names} = require('./patterns.cjs')

// Fixtures use [open, close, low?, high?] and reflect around price 100.
const decline = [[16,15],[15,14],[14,13],[13,12],[12,11]]
const advance = decline.map(([o,c]) => [20-o,20-c])
const red = [11,7]
const cross = [6,6,5,7]
const climb = [[10,13],[12,15],[14,17]]
const gap = [[9,11],[13,15]]
const cases = [
  ['Hammer', [10,11,7]],
  ['Inverted Hammer', [10,11,10,14]],
  ['Dragonfly Doji', [10,10,7]],
  ['Bullish Long-Legged Doji', [10,10,8,12]],
  ['Bullish Spinning Top', [10,11,9,12]],
  ['Bullish Belt Hold', [10,14]],
  ['Bullish Marubozu', [10,14]],
  ['Bullish Opening Marubozu', [10,14,10,15]],
  ['Bullish Closing Marubozu', [10,14,9]],
  ['Bullish Engulfing', red,[6,12]],
  ['Piercing Line', red,[6,10]],
  ['Bullish Harami', red,[8,10]],
  ['Bullish Harami Cross', red,[9,9,8,10]],
  ['Tweezer Bottom', red,[7,9]],
  ['Bullish Kicker', red,[12,16]],
  ['Bullish Doji Star', red,cross],
  ['Bullish Meeting Lines', red,[4,7]],
  ['Matching Low', red,[9,7]],
  ['Homing Pigeon', red,[10,8]],
  ['Bullish Separating Lines', red,[11,15]],
  ['Rising Window', ...gap],
  ['Upside Tasuki Gap', ...gap,[14,12]],
  ['Upside Gap Three Methods', ...gap,[14,10]],
  ['Morning Star', red,[5,6,4,7],[7,10]],
  ['Morning Doji Star', red,cross,[7,10]],
  ['Bullish Abandoned Baby', red,[5,5,4,6],[7,10]],
  ['Three White Soldiers', ...climb],
  ['Three Inside Up', red,[8,10],[10,12]],
  ['Three Outside Up', red,[6,12],[11,13]],
  ['Bullish Tri-Star', [9,9,8,10],cross,[8,8,7,9]],
  ['Bullish Stick Sandwich', red,[8,10],[11,7]],
  ['Bullish Three-Line Strike', ...climb,[18,9]],
  ['Rising Three Methods', [9,17],[16,15],[15,14],[14,13],[14,18]],
  ['Bullish Breakaway', red,[5,4],[4,3],[3,2],[2,6]]
]
function rows(data, flip = false) {
  return data.map(([o,c,l=Math.min(o,c),h=Math.max(o,c)],i) => {
    const [open, close, low, high] = flip ? [200-o,200-c,200-h,200-l] : [o,c,l,h]
    return {open, close, low, high, date:i, volume:100}
  })
}
test('each registered direction fires on its fixture', () => {
  assert.equal(new Set(names).size, names.length)
  assert.ok(names.length >= 60)
  assert.deepEqual(names.filter((_,i) => i%2 === 0), cases.map(c => c[0]))
  for (const [i, [, ...bars]] of cases.entries()) {
    const prefix = [19,20,21,22,31,32].includes(i) ? advance : decline
    for (const side of [0,1]) {
      const hits = detect(rows([...prefix,...bars],side)).at(-1)
      const name = names[2*i+side]
      assert.deepEqual(hits.find(h => h.name === name), {name,direction:side ? -1 : 1}, name)
    }
  }
})
test('trend precedes the pattern and distinguishes identical geometry', () => {
  for (const [prefix,expected] of [[decline,'Hammer'],[advance,'Hanging Man'],[[],undefined]]) {
    const hits = detect(rows([...prefix,[10,11,7]])).at(-1)
    assert.deepEqual(hits.map(h => h.name).filter(n => ['Hammer','Hanging Man'].includes(n)),
      expected ? [expected] : [])
  }
})
test('prefixes are stable, invalid bars break context and output stays aligned', () => {
  const data = rows([...decline,red,[6,12],[12,12],...decline,[10,11,7]])
  data.splice(12,0,null)
  const all = detect(data)
  assert.equal(all.length,data.length)
  assert.deepEqual(all[7],[])
  assert.deepEqual(all.at(-1),[])
  for (let i=0;i<=data.length;i++) assert.deepEqual(detect(data.slice(0,i)),all.slice(0,i))
})
