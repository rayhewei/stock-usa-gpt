'use strict'
const { createHash } = require('node:crypto')

// The first group is directional. The second group filters market conditions.
const axes = ['return1%', 'return3%', 'return5%', 'return10%', 'return20%',
  'gap%', 'body%', 'closeLocation', 'channel20', 'distanceSMA20%', 'volumeFlow5']
const gates = ['relativeVolume20', 'range%', 'avgRange20%', 'rangeExpansion', 'relativeVolume5']
const levels = [
  [0.5,1,2,3,5,8], [1,2,3,5,8,12], [1,2,4,6,10,15],
  [2,4,6,10,15,20], [3,6,10,15,20,30], [0.25,0.5,1,2,3,5],
  [0.5,1,2,3,5,8], [0.2,0.4,0.6,0.75,0.85,0.95],
  [0.2,0.4,0.6,0.8,1,1.2], [1,2,4,6,10,15], [0.1,0.2,0.3,0.5,0.7,0.9]
]
const filters = [
  [0.7,1,1.2,1.5,2,3], [1,2,3,4,6,8], [1,2,3,4,5,6],
  [0.7,1,1.25,1.5,2,3], [0.7,1,1.2,1.5,2,3]
]
const pct = (a,b) => 100 * (a/b - 1)
function features(rows) {
  return rows.map(({open,high,low,close,volume}, i) => {
    if (i < 20) return null
    let hi = -Infinity, lo = Infinity, sum = 0, ranges = 0, vol = 0, recent = 0, flow = 0
    for (let k = 1; k <= 20; k++) {
      const r = rows[i-k]
      hi = Math.max(hi,r.high)
      lo = Math.min(lo,r.low)
      ranges += 100 * (r.high-r.low)/r.close
      sum += r.close
      vol += r.volume
      if (k <= 5) {
        recent += r.volume
        flow += Math.sign(rows[i-k+1].close-r.close) * rows[i-k+1].volume
      }
    }
    const total = recent - rows[i-5].volume + volume
    const range = 100 * (high-low)/close
    const prev = rows[i-1].close
    return [pct(close,prev), pct(close,rows[i-3].close), pct(close,rows[i-5].close),
      pct(close,rows[i-10].close), pct(close,rows[i-20].close), pct(open,prev),
      pct(close,open), high > low ? 2*(close-low)/(high-low)-1 : 0,
      hi > lo ? 2*(close-lo)/(hi-lo)-1 : 0, pct(close,sum/20), total ? flow/total : 0,
      vol ? 20*volume/vol : 0, range, ranges/20, ranges ? 20*range/ranges : 0,
      recent ? 5*volume/recent : 0]
  })
}

// Trigger sign sets the reference direction. Confirmation can agree or diverge.
function signal(r, f) {
  if (!f) return 0
  const x = f[r.a]
  if (Math.abs(x) < r.min) return 0
  const d = x > 0 ? 1 : -1
  if (!(d * r.align * f[r.b] >= r.confirm)) return 0
  if (!(r.above * f[r.g] >= r.above * r.cut)) return 0
  return d * r.side
}

function generate(seed, parents, count) {
  const capacity = axes.length * (axes.length-1) * gates.length * 6**3 * 2**3
  const seen = new Set(parents.map(p => p.id))
  if (!Number.isSafeInteger(count) || count < 0 || count > capacity-seen.size) throw RangeError('Invalid population size')
  let state = createHash('sha256').update(seed).digest().readUInt32LE() || 1
  function index(n) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return Math.floor((state >>> 0) * n / 4294967296)
  }
  const pick = xs => xs[index(xs.length)]
  const sign = () => index(2) ? 1 : -1
  function fresh() {
    const a = index(axes.length), b = (a+1+index(axes.length-1)) % axes.length
    const g = index(gates.length)
    return {a, min:pick(levels[a]), b, confirm:pick(levels[b]), align:sign(),
      g:g+axes.length, cut:pick(filters[g]), above:sign(), side:sign()}
  }
  const rules = []
  while (rules.length < count) {
    const donor = fresh()
    let r = donor
    if (parents.length && index(5)) {
      const p = pick(parents), q = pick(parents)
      r = {a:p.a, min:p.min, b:p.b, confirm:p.confirm, align:p.align,
        g:p.g, cut:p.cut, above:p.above, side:p.side}
      if (index(2)) {
        r.b = q.b
        r.confirm = q.confirm
        r.align = q.align
      }
      if (index(2)) {
        r.g = q.g
        r.cut = q.cut
        r.above = q.above
      }
      switch (index(9)) {
        case 0: r.a = donor.a; r.min = donor.min; break
        case 1: r.b = donor.b; r.confirm = donor.confirm; break
        case 2: r.g = donor.g; r.cut = donor.cut; break
        case 3: r.min = pick(levels[r.a]); break
        case 4: r.confirm = pick(levels[r.b]); break
        case 5: r.cut = pick(filters[r.g-axes.length]); break
        case 6: r.align *= -1; break
        case 7: r.above *= -1; break
        case 8: r.side *= -1; break
      }
      if (r.a === r.b) continue
    }
    const id = createHash('sha256').update('pv1/'+JSON.stringify(r)).digest('hex').slice(0,20)
    if (seen.has(id)) continue
    seen.add(id)
    const description = [
      r.side > 0 ? 'follow' : 'fade', axes[r.a], '|x| >=', r.min,
      'and', axes[r.b], r.align > 0 ? 'same sign' : 'opposite sign', '|x| >=', r.confirm,
      'and', gates[r.g-axes.length], r.above > 0 ? '>=' : '<=', r.cut
    ].join(' ')
    rules.push({...r,id,description})
  }
  return rules
}
module.exports = { generate, features, signal }
