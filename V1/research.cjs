'use strict'

const {spec,hitChange,isEither}=require('./categories.cjs')
// Only the original three targets had a unique (h,t) pair. Keep older
// directional callers working and carry an explicit category for D.
function scoringRule(h,t,category){
  if(category===undefined&&h===15&&t===.5)category='C15'
  if(category===undefined)return {either:isEither(h,t),hit:x=>x>t+1e-10}
  const rule=spec(category)
  if(rule.h!==h||rule.t!==t)throw Error('Inconsistent category horizon or threshold')
  return {either:rule.either,hit:change=>hitChange(change,category)}
}

// Each call starts fresh for one ticker and one horizon. Signals are known at close.
function research(rows, h, t, cutoff='2026', step=.04, floor=.25, confidence=null, category) {
  const names = ['VolumeBreakout', 'TrendPullback', 'GapFollowThrough',
    'FailedBreakout', 'ShockReversal', 'RangeExpansion', 'VolatileMomentum',
    'OnlineLogit']
  const methods = names.map(name => ({ name, signals: Array(rows.length).fill(0) }))
  const features = []
  const {either,hit}=scoringRule(h,t,category)
  const weights = (either?[1,-1,0]:[1,-1]).map(() => [-2.2, ...Array(10).fill(0)])
  const clip = x => Math.min(2, Math.max(-2, x))
  const probability = (w, x) => 1 / (1 + Math.exp(-w.reduce((v, a, k) => v + a*x[k], 0)))
  let trained = 0
  for (let i = 60; i < rows.length; i++) {
    const {open, high, low, close, volume, date} = rows[i]
    const prev = rows[i-1].close
    let sum60 = 0, sum20 = 0, vol = 0, atr = 0, upper = -Infinity, lower = Infinity
    for (let j = i-1; j >= i-60; j--) {
      const bar = rows[j]
      sum60 += bar.close
      if (j < i-20) continue
      sum20 += bar.close
      vol += bar.volume
      upper = Math.max(upper, bar.high)
      lower = Math.min(lower, bar.low)
      const prior = rows[j-1].close
      atr += Math.max(bar.high, prior) - Math.min(bar.low, prior)
    }
    atr = Math.max(atr / 20, prev * 1e-6)
    const ma = sum20 / 20, trend = (ma - sum60 / 60) / atr
    const rv = vol ? 20 * volume / vol : 0
    const pos = high > low ? (2 * close - high - low) / (high - low) : 0
    const gap = (open - prev) / atr, move = (close - prev) / atr
    const five = (close - rows[i-5].close) / atr
    const range = (high - low) / atr
    const volatility = atr / prev * Math.sqrt(h) / t
    const signal = (m,d) => { methods[m].signals[i] = d }
    if (rv >= 1.3) signal(0, close > upper ? 1 : close < lower ? -1 : 0)
    if (trend > 1 && low <= ma && close > ma && pos > .4) signal(1,1)
    if (trend < -1 && high >= ma && close < ma && pos < -.4) signal(1,-1)
    if (Math.abs(gap) > .75 && (close-open)*gap > 0 && rv > 1.2) signal(2,Math.sign(gap))
    if (low < lower && close > lower && pos > .5) signal(3,1)
    if (high > upper && close < upper && pos < -.5) signal(3,-1)
    if (Math.abs(move) > 1.5 && rv > 1.5) signal(4,-Math.sign(move))
    if (range > 1.6 && Math.abs(pos) > .6) signal(5,Math.sign(pos))
    if (volatility > .85 && Math.abs(five) > 1.5) signal(6,Math.sign(five))

    // Two independent binary targets allow both thresholds to be hit.
    features[i] = [1, volatility-1, move, five/2, trend/3, rv-1, gap, pos,
      range-1, (close-ma)/(3*atr), Math.abs(move)].map(clip)
    const b = i-h
    if (features[b] && rows[b].date >= '2015' && date < cutoff) {
      const base = rows[b].close
      let up = 0, down = 0
      for (let j = b+1; j <= i; j++) {
        if (hit(rows[j].high/base-1)) up = 1
        if (hit(1-rows[j].low/base)) down = 1
      }
      const x = features[b], rate = step / Math.sqrt(1 + trained/500)
      weights.forEach((w,d) => {
        const error = (d===2 ? Math.max(up,down) : d ? down : up) - probability(w,x)
        for (let k = 0; k < w.length; k++)
          w[k] += rate * (error*x[k] - (k ? .002*w[k] : 0))
      })
      trained++
    }
    if (trained >= 252) {
      const [p,q,any] = weights.map(w => probability(w,features[i]))
      if(confidence)confidence[i]=either?any:Math.max(p,q)
      if(either){if(any>=floor)signal(7,p>=q?1:-1);continue}
      if (Math.max(p,q) >= floor && Math.abs(p-q) >= .05) signal(7,p > q ? 1 : -1)
    }
  }
  return methods
}

module.exports = {research,scoringRule}
