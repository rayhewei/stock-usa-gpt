'use strict'

// Each pair runs the same test on price and on its reflection through zero.
// In that coordinate system a positive candle advances in the signal direction,
// "down" describes a preceding adverse trend and "up" a continuation setup.
// These thresholds define this implementation, including the overlaps between
// families and their special cases. All distances use bar units, never dates.
const pairs = []
function pair(positive, negative) {
  const id = pairs.length
  pairs.push([positive, negative])
  return id
}
function both(name) { return pair('Bullish ' + name, 'Bearish ' + name) }

const hammer = pair('Hammer', 'Shooting Star')
const inverted = pair('Inverted Hammer', 'Hanging Man')
const tail = pair('Dragonfly Doji', 'Gravestone Doji')
const doji = both('Long-Legged Doji')
const spinning = both('Spinning Top')
const belt = both('Belt Hold')
const maru = both('Marubozu')
const openMaru = both('Opening Marubozu')
const closeMaru = both('Closing Marubozu')
const engulf = both('Engulfing')
const piercing = pair('Piercing Line', 'Dark Cloud Cover')
const harami = both('Harami')
const cross = both('Harami Cross')
const tweezer = pair('Tweezer Bottom', 'Tweezer Top')
const kicker = both('Kicker')
const dojiStar = both('Doji Star')
const meeting = both('Meeting Lines')
const matching = pair('Matching Low', 'Matching High')
const counter = pair('Homing Pigeon', 'Descending Hawk')
const separate = both('Separating Lines')
const windowGap = pair('Rising Window', 'Falling Window')
const tasuki = pair('Upside Tasuki Gap', 'Downside Tasuki Gap')
const gapMethods = pair('Upside Gap Three Methods', 'Downside Gap Three Methods')
const star = pair('Morning Star', 'Evening Star')
const starCross = pair('Morning Doji Star', 'Evening Doji Star')
const abandoned = both('Abandoned Baby')
const soldiers = pair('Three White Soldiers', 'Three Black Crows')
const inside = pair('Three Inside Up', 'Three Inside Down')
const outside = pair('Three Outside Up', 'Three Outside Down')
const triStar = both('Tri-Star')
const stick = both('Stick Sandwich')
const strike = pair('Bullish Three-Line Strike', 'Bearish Three-Line Strike')
const methods = pair('Rising Three Methods', 'Falling Three Methods')
const breakaway = both('Breakaway')
const names = Object.freeze(pairs.flat())
const signals = pairs.map(([bull, bear]) => [
  Object.freeze({name: bull, direction: 1}), Object.freeze({name: bear, direction: -1})
])

function fill(x, row, sign, trend, scale) {
  const o = x.o = sign * row.open
  const c = x.c = sign * row.close
  const h = x.h = sign > 0 ? row.high : -row.low
  const l = x.l = sign > 0 ? row.low : -row.high
  const r = x.r = h - l
  const hi = x.hi = Math.max(o, c)
  const lo = x.lo = Math.min(o, c)
  const b = x.b = hi - lo
  x.mid = (o + c) / 2
  x.top = h - hi
  x.bot = lo - l
  x.pos = c > o
  x.neg = c < o
  x.down = sign * trend < 0
  x.up = sign * trend > 0
  x.doji = b <= 0.1 * r
  x.small = b <= 0.35 * r
  x.long = b >= 0.6 * r && b >= 0.45 * scale
  x.shavedOpen = o - l <= 0.05 * r
  x.shavedClose = h - c <= 0.05 * r
  x.full = b >= 0.9 * r
}
function contains(x, y) { return x.lo <= y && y <= x.hi }
function engulfed(a, b) {
  return a.neg && !a.doji && b.pos && b.o <= a.c && b.c >= a.o && b.b > a.b
}
function nested(a, b) {
  return a.neg && a.long && b.hi < a.hi && b.lo > a.lo && b.b <= a.b * 0.6
}
function march(a, b, c) {
  return a.pos && b.pos && c.pos && a.long && b.long && c.long &&
    a.c < b.c && b.c < c.c && contains(a, b.o) && contains(b, c.o) &&
    a.top <= 0.2*a.r && b.top <= 0.2*b.r && c.top <= 0.2*c.r
}
function confined(a, b) { return b.h <= a.h && b.l >= a.l }

function scan(out, side, n, x, p, q, t, u) {
  // x is the current bar. p, q, t, u precede it, newest first.
  function hit(id) { out.push(signals[id][side]) }
  if (x.down) {
    if (x.small && !x.doji) {
      if (x.bot >= 2*x.b && x.top <= 0.1*x.r) hit(hammer)
      if (x.top >= 2*x.b && x.bot <= 0.1*x.r) hit(inverted)
      if (x.top >= 0.25*x.r && x.bot >= 0.25*x.r) hit(spinning)
    }
    if (x.doji && x.top <= 0.1*x.r) hit(tail)
    if (x.doji && x.top >= 0.35*x.r && x.bot >= 0.35*x.r) hit(doji)
    if (x.pos && x.long && x.shavedOpen) hit(belt)
  }
  if (x.pos && x.long) {
    if (x.shavedOpen && x.shavedClose) hit(maru)
    else if (x.shavedOpen) hit(openMaru)
    else if (x.shavedClose) hit(closeMaru)
  }
  if (n < 2) return
  // Equal opens, closes or extremes allow 5% of the larger bar's range.
  const eps = 0.05 * Math.max(x.r, p.r)
  if (p.down && p.neg) {
    if (engulfed(p, x)) hit(engulf)
    if (p.long && x.pos && x.o < p.l && x.c > p.mid && x.c < p.o) hit(piercing)
    if (nested(p, x)) {
      if (x.doji) hit(cross)
      else if (x.pos) hit(harami)
      else hit(counter)
    }
    if (x.pos && Math.abs(x.l-p.l) <= eps) hit(tweezer)
    if (p.long && x.doji && x.hi < p.lo) hit(dojiStar)
    if (p.long && x.long && x.pos && x.o < p.l && Math.abs(x.c-p.c) <= eps) hit(meeting)
    if (p.long && x.neg && Math.abs(x.c-p.c) <= eps) hit(matching)
  }
  if (p.neg && p.full && x.pos && x.full && x.o > p.o) hit(kicker)
  if (p.up && p.neg && x.pos && x.long && x.shavedOpen && Math.abs(x.o-p.o) <= eps) hit(separate)
  if (p.up && x.l > p.h) hit(windowGap)
  if (n < 3) return
  if (q.down) {
    if (q.neg && q.long && p.small && p.hi < q.lo && x.pos && x.long &&
        x.o > p.hi && x.c > q.mid) {
      hit(p.doji ? starCross : star)
      if (p.doji && p.h < q.l && p.h < x.l) hit(abandoned)
    }
    if (march(q, p, x)) hit(soldiers)
    if (nested(q, p) && (p.pos || p.doji) && x.pos && x.c > q.o) hit(inside)
    if (engulfed(q, p) && x.pos && x.c > p.c) hit(outside)
    if (q.doji && p.doji && x.doji && p.hi < q.lo && p.hi < x.lo) hit(triStar)
    if (q.neg && p.pos && p.l > q.c && x.neg && x.o > p.c &&
        Math.abs(x.c-q.c) <= 0.05*Math.max(q.r,x.r)) hit(stick)
  }
  if (q.up && q.pos && p.pos && p.l > q.h && x.neg && contains(p, x.o)) {
    if (q.h < x.c && x.c < p.l) hit(tasuki)
    if (contains(q, x.c)) hit(gapMethods)
  }
  if (n < 4) return
  if (t.up && x.neg && x.o >= p.c && x.c < t.o && march(t,q,p)) hit(strike)
  if (n < 5) return
  if (u.up && u.pos && u.long && x.pos && x.long && x.c > u.h &&
      confined(u,t) && confined(u,q) && confined(u,p) &&
      t.b < u.b/2 && q.b < u.b/2 && p.b < u.b/2 &&
      t.c > q.c && q.c > p.c && (t.neg + q.neg + p.neg) >= 2 && x.o > p.c) hit(methods)
  if (u.down && u.neg && u.long && t.neg && t.hi < u.lo && q.l < t.l &&
      p.neg && p.l < q.l && x.pos && x.long && x.c > t.hi && x.c < u.lo) hit(breakaway)
}

function detect(rows) {
  const result = new Array(rows.length)
  for (let side = 0; side < 2; side++) {
    let x = {}, p = {}, q = {}, t = {}, u = {}, n = 0
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      if (!side) result[i] = []
      // A zero-range or malformed candle breaks all multi-bar sequences.
      if (!row || !Number.isFinite(row.high - row.low) || !(row.high > row.low &&
          row.low <= row.open && row.open <= row.high && row.low <= row.close &&
          row.close <= row.high) || !Number.isFinite(row.open) || !Number.isFinite(row.close)) {
        n = 0
        continue
      }
      // Store context on each bar so a pattern uses the trend BEFORE its first
      // bar. Require a net move of at least half a mean range in 3?5 prior bars.
      const k = Math.min(n, 5)
      let scale = 0
      for (let j = i-k; j < i; j++) scale += rows[j].high - rows[j].low
      if (k) scale /= k
      const move = k >= 3 ? rows[i-1].close - rows[i-k].close : 0
      fill(x, row, side ? -1 : 1, Math.abs(move) >= scale/2 ? move : 0, scale)
      scan(result[i], side, ++n, x, p, q, t, u)
      const tmp = u
      u = t
      t = q
      q = p
      p = x
      x = tmp
    }
  }
  return result
}

module.exports = {detect, names}
