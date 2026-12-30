'use strict'
const {session,next} = require('../calendar.cjs')

const {monitorCategories,spec,hitChange}=require('../categories.cjs')
const key = ({id,category}) => JSON.stringify([id,category])
const series = ({id,category,symbol}) => JSON.stringify([id,category,symbol])
const {windowFor,originClose}=require('../settlement.cjs')
const {eligible}=require('../universe.cjs')

function settle(entry,day,rows) {
  if (entry.due > day || ['win','loss'].includes(entry.status)) return entry
  const {origin,due,base,direction,category} = entry
  const {t:threshold,either} = spec(category)
  const window=windowFor(rows,origin,base,category,due)
  if(!window.bars)return {...entry,status:'missing',...window}
  let best = -Infinity, worst = -Infinity, hit = null, firstSide = 'neither'
  for (const r of window.bars) {
    const date=r.date
    const up = r.high/base-1, down = 1-r.low/base
    best = Math.max(best,either ? Math.max(up,down) : direction === 1 ? up : down)
    worst = Math.max(worst,direction === 1 ? down : up)
    if (!hit && hitChange(best,category)) {
      hit = date
      if (category === 'D') {
        const bull = hitChange(up,category), bear = hitChange(down,category)
        firstSide = bull && bear ? 'both' : bull ? 'up' : 'down'
      }
    }
  }
  const result = {...entry,status:hit ? 'win' : 'loss',settled:day,best,worst,hit}
  // Daily bars cannot identify which side crossed first on a two-sided day.
  if (category === 'D') result.firstSide = firstSide
  delete result.missingDate
  delete result.missingReason
  if (!hit) {
    result.reason = hitChange(worst,category) ? 'opposite_move' : 'below_target'
    result.shortfall = Math.max(0,threshold-best)
  }
  return result
}

function summarize(entries,previous) {
  const prior = new Map(previous.map(s => [key(s),s]))
  const groups = new Map()
  for (const e of entries) {
    const k = key(e)
    if (!groups.has(k)) groups.set(k,{
      id:e.id,category:e.category,wins:0,n:0,pending:0,missing:0,origins:new Set()
    })
    const s = groups.get(k)
    if (e.status === 'pending' || e.status === 'missing') s[e.status]++
    else {
      s.origins.add(e.origin)
      s.n++
      if (e.status === 'win') s.wins++
    }
  }
  // Same-day picks can be highly correlated. These are descriptive paper
  // results only, even after the minimum distinct-origin requirement.
  return Array.from(groups,([k,s]) => {
    const old = prior.get(k)
    s.origins = s.origins.size
    s.rate = s.n ? s.wins/s.n : null
    const enough = s.n >= 20 && s.origins >= 20
    const passes = s.wins*10 > 9*s.n
    const retired = old?.status === 'retired' || (old?.everQualified && !passes)
    s.status = retired ? 'retired' :
      enough && passes && !s.missing ? 'qualified' : 'collecting'
    s.everQualified = !!old?.everQualified || s.status === 'qualified'
    return s
  })
}

function canIssue(day,now=new Date()){
 const a=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]))
 return [a.year,a.month,a.day].join('-')+'T'+a.hour+':'+a.minute<next(day)+'T09:30'
}

function needsC(ledger,day,now=new Date()) {
  return ledger?.day === day && !ledger.cIssued &&
    !ledger.entries.some(e => e.category === 'C' && e.origin === day) && canIssue(day,now)
}

function advance(previous,day,bySymbol,picks,now=new Date()) {
  if (typeof day !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(day) ||
      day < '2015-01-01' || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0,10) !== day || !session(day))
    throw new Error('Expected a trading session within calendar coverage')
  if (previous && day < previous.day) throw new Error('Cannot backdate forecasts')
  const same = previous?.day === day
  const migrate = needsC(previous,day,now)
  const entries = migrate ? previous.entries.slice() : (previous?.entries ?? []).map(e => settle(e,day,bySymbol.get(e.symbol)))
  const blocked = new Set(entries.filter(e => e.due > day).map(series))
  // Freeze the complete slate on first issue. Reruns may repair missing bars.
  if (!same || migrate) for (const {id,symbol,category,direction} of picks) {
    if (same && category !== 'C') continue
    if (!id || !symbol || !monitorCategories.includes(category) || ![1,-1].includes(direction))
      throw new Error('Invalid paper forecast')
    const k = series({id,symbol,category})
    if (blocked.has(k)) continue
    const base = originClose(bySymbol.get(symbol),day)
    if (!eligible(base)) continue
    entries.push({id,symbol,category,direction,origin:day,base,
      due:next(day,spec(category).h),status:'pending'})
    blocked.add(k)
  }
  const stats = summarize(entries,previous?.stats ?? [])
  return {day,cIssued:true,entries,stats,failures:entries.filter(e => e.status === 'loss')}
}

module.exports = {advance,needsC,canIssue,summarize}
