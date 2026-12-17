'use strict'

const fields = [
  'ret5', 'ret20', 'ret60', 'ret120', 'vol20', 'relVol',
  'spy20', 'qqq20', 'iwm20', 'breadth', 'rank20', 'relative20',
  'beta60', 'residual5', 'dispersion', 'season'
]

function change(rows, i, n) {
  return i < n ? null : 100 * (rows[i].close / rows[i - n].close - 1)
}

function benchmark(rows = []) {
  return new Map(rows.map(({date}, i) => [date, {
    index: i, daily: change(rows, i, 1), ret5: change(rows, i, 5),
    ret20: change(rows, i, 20)
  }]))
}

// Population standard deviations. Compute centered moments to avoid cancellation.
function volatility(daily, i) {
  let mean = 0, m2 = 0
  for (let k = 0; k < 20; k++) {
    const x = daily[i - k], delta = x - mean
    mean += delta / (k + 1)
    m2 += delta * (x - mean)
  }
  return Math.sqrt(m2 / 20)
}

function beta(daily, market, i) {
  let mx = 0, my = 0, covariance = 0, variance = 0
  for (let k = 0; k < 60; k++) {
    const x = market[i - k], y = daily[i - k], dx = x - mx
    mx += dx / (k + 1)
    my += (y - my) / (k + 1)
    covariance += dx * (y - my)
    variance += dx * (x - mx)
  }
  return variance > 1e-20 ? covariance / variance : null
}

function finishDay({members, n, advancing, m2}) {
  const breadth = n ? advancing / n : null
  const dispersion = n >= 2 ? Math.sqrt(m2 / n) : null
  for (const f of members) {
    f.breadth = breadth
    f.dispersion = dispersion
  }
  const ranked = members.filter(f => f.ret20 !== null).sort((a, b) => a.ret20 - b.ret20)
  // Average tied ranks, with 0 and 1 at the extremes of an untied sample.
  if (ranked.length < 2) return
  for (let i = 0; i < ranked.length;) {
    let end = i + 1
    while (end < ranked.length && ranked[end].ret20 === ranked[i].ret20) end++
    const percentile = (i + end - 1) / (2 * (ranked.length - 1))
    while (i < end) ranked[i++].rank20 = percentile
  }
}

// Input is validated, ascending daily data. All fields become available at close.
// Each date includes only symbols observed then, including ETFs if supplied.
function features(data) {
  const spy = benchmark(data.get('SPY')), qqq = benchmark(data.get('QQQ'))
  const iwm = benchmark(data.get('IWM')), days = new Map(), result = new Map()
  for (const [symbol, rows] of data) {
    const daily = new Float64Array(rows.length), market = new Float64Array(rows.length)
    let volume = 0, matched = 0, previous = -2
    result.set(symbol, rows.map(({date, volume: current}, i) => {
      let day = days.get(date)
      if (!day) {
        day = {members: [], n: 0, advancing: 0, mean: 0, m2: 0}
        days.set(date, day)
      }
      if (i) {
        const x = daily[i] = change(rows, i, 1)
        const delta = x - day.mean
        day.mean += delta / ++day.n
        day.m2 += delta * (x - day.mean)
        if (x > 0) day.advancing++
      }
      const s = spy.get(date)
      // Require matching return intervals across the whole regression window.
      matched = s && s.index === previous + 1 ? matched + 1 : 0
      previous = s?.index ?? -2
      if (matched) market[i] = s.daily
      const beta60 = matched >= 60 ? beta(daily, market, i) : null
      const ret5 = change(rows, i, 5), ret20 = change(rows, i, 20)
      const f = {
        ret5, ret20, ret60: change(rows, i, 60), ret120: change(rows, i, 120),
        vol20: i >= 20 ? volatility(daily, i) : null,
        relVol: i >= 20 && volume > 0 ? current / (volume / 20) : null,
        spy20: s?.ret20 ?? null, qqq20: qqq.get(date)?.ret20 ?? null,
        iwm20: iwm.get(date)?.ret20 ?? null, breadth: null, rank20: null,
        relative20: matched >= 20 ? ret20 - s.ret20 : null,
        beta60, residual5: beta60 === null ? null : ret5 - beta60 * s.ret5,
        dispersion: null, season: Number(date.slice(5, 7))
      }
      // The denominator excludes today's volume.
      volume += current
      if (i >= 20) volume -= rows[i - 20].volume
      day.members.push(f)
      return f
    }))
  }
  for (const day of days.values()) finishDay(day)
  return result
}

module.exports = {features, fields}
