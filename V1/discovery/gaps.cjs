'use strict'

const {categories}=require('../categories.cjs')
const keys = ['A','B','C']
const validDay = d => typeof d === 'string' && /^20\d\d-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d

function counts(rows) {
  const done = rows.filter(r => r.status === 'win' || r.status === 'loss')
  const losses = done.filter(r => r.status === 'loss')
  const opposite = losses.filter(r => r.reason === 'opposite_move').length
  const shortfall = losses.filter(r => r.reason === 'below_target').length
  return {
    pending:rows.filter(r => r.status === 'pending').length,
    wins:done.length-losses.length, n:done.length,
    origins:new Set(done.map(r => r.origin)).size,
    missing:rows.filter(r => r.status === 'missing').length,
    opposite, shortfall, unclassified:losses.length-opposite-shortfall
  }
}

function read(engine,state,day) {
  const asOf = state?.day ?? state?.ledger?.day
  const entries = state?.ledger?.entries
  const available = validDay(asOf) && asOf <= day && Array.isArray(entries) &&
    (state.ledger.day ?? asOf) === asOf
  const rows = available ? entries.filter(r => validDay(r?.origin) && r.origin <= asOf &&
    validDay(r.due) && r.due > r.origin && categories.includes(r.category) &&
    [1,-1].includes(r.direction) && ['pending','missing','win','loss'].includes(r.status) &&
    (r.status === 'pending' || r.due <= asOf) &&
    (r.settled == null || (validDay(r.settled) && r.settled <= asOf))) : []
  const groups = categories.flatMap(category => [1,-1].map(direction => ({
    category, side:direction === 1 ? 'bull' : 'bear',
    ...counts(rows.filter(r => r.category === category && r.direction === direction))
  })))
  const summary = {
    engine, day:available ? asOf : null, available, ...counts(rows), groups,
    excluded:available ? Object.keys(state.excluded ?? {}).length : 0,
    invalid:available ? entries.length-rows.length : 0,
    overdue:rows.filter(r => r.status === 'pending' && r.due <= day).length
  }
  return {summary,rows}
}

function analyze(states,day) {
  if (!validDay(day)) throw Error('Expected an ISO analysis date')
  const sources = keys.map(k => read(k,states?.[k],day))
  const engines = sources.map(s => s.summary)
  const gaps = []
  const add = (priority,topic,reason,engine) => gaps.push({topic,priority,reason,engine})
  for (const e of engines) {
    const k = e.engine
    if (!e.available) {
      add(1,'Ledger availability','No consistent ledger available as of the review date.',k)
      continue
    }
    if (e.day < day) add(1,'Refresh stale ledger','Latest snapshot dated '+e.day,k)
    if (e.missing || e.overdue || e.invalid)
      add(1,'Resolve data gaps',e.missing+' missing windows, '+e.overdue+' overdue, '+e.invalid+' invalid entries.',k)
    if (e.origins < 20)
      add(2,'Forward evidence',e.origins+' distinct completed origin dates out of 20 for review. '+e.pending+' pending.',k)
    if (e.excluded) add(3,'Universe coverage',e.excluded+' excluded symbols. Check coverage bias.',k)
    for (const g of e.groups) {
      const label = g.category+' '+g.side
      if (g.opposite) add(2,'Direction errors',label+' had '+g.opposite+' opposite moves in '+g.n+' completed forecasts. Test market regime controls.',k)
      if (g.shortfall) add(2,'Move size',label+' had '+g.shortfall+' below-target losses in '+g.n+' completed forecasts. Test volatility filters.',k)
      if (!g.n && !g.pending && !g.missing) add(3,'Signal coverage',label+' has no recorded forecasts.',k)
    }
  }
  gaps.sort((a,b) => a.priority-b.priority)

  // Compare the same maturity window across horizons, including unresolved windows.
  function review(days) {
    const from = new Date(Date.parse(day)-(days-1)*86400000).toISOString().slice(0,10)
    return {from,to:day,engines:sources.map(({summary,rows}) => ({
      engine:summary.engine, available:summary.available, day:summary.day,
      ...counts(rows.filter(r => r.due >= from && r.due <= day))
    }))}
  }
  const weekly = review(7)
  const monthly = review(30)
  const blocked = engines.some(e => e.day !== day || e.missing || e.overdue || e.invalid)
  const thin = monthly.engines.some(e => e.origins < 20)
  monthly.summary = blocked ? 'Resolve ledger gaps before comparing engines.' :
    thin ? 'Continue collection. At least one engine has fewer than 20 completed origin dates in the last 30 days.' :
    'Review paired dates, symbols, horizons and directions for overlapping exposure and recurring errors before reallocating research.'
  // Reserve extra replication effort for a uniquely under-sampled engine.
  const fewest = Math.min(...monthly.engines.map(e => e.origins))
  const scarce = monthly.engines.filter(e => e.origins === fewest)
  const focus = !blocked && thin && scarce.length === 1 ? scarce[0].engine : null
  weekly.budget = Object.fromEntries(keys.map(k => [k,focus ? (k === focus ? 40 : 30) : 100/3]))
  weekly.summary = focus ? 'Assign 40% of research time to '+focus+' for its fewest completed origin dates in 30 days. Allocate 30% to each other engine.' :
    'Split research time equally across engines. Review the last seven days of due forecasts separately from open windows.'
  return {engines,gaps,weekly,monthly}
}
module.exports = {analyze}
