'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {roles} = require('./roles.cjs')

test('each V1 department has its own complete research instructions', () => {
  assert.deepEqual(Object.keys(roles), [...'ABCDEFGHIJKLMNOPQR'])
  const entries = Object.values(roles)
  for (const field of ['name', 'mandate']) {
    const values = entries.map(r => r[field])
    assert(values.every(s => typeof s === 'string' && s.trim()))
    assert.equal(new Set(values).size, entries.length)
  }
  const prompts = new Set()
  for (const role of entries) {
    assert.deepEqual(Object.keys(role).sort(), ['experiments', 'mandate', 'name', 'questions'])
    assert(Array.isArray(role.questions) && role.questions.length >= 2)
    for (const q of role.questions) {
      assert.match(q, /\?$/)
      assert(!prompts.has(q))
      prompts.add(q)
    }
  }
})

test('role experiments are unique, immutable subsets of the bounded vocabulary', () => {
  const allowed = new Set(['consensus', 'trend', 'volatility', 'liquidity', 'diversity',
    'disagreement', 'stress', 'calibration', 'coverage', 'latency','formula','rejections'])
  assert(Object.isFrozen(roles))
  const used = new Set()
  for (const {experiments, questions} of Object.values(roles)) {
    assert(Array.isArray(experiments) && experiments.length)
    assert.equal(new Set(experiments).size, experiments.length)
    assert(Object.isFrozen(experiments) && Object.isFrozen(questions))
    for (const e of experiments) {
      assert(allowed.has(e), e)
      used.add(e)
    }
  }
  assert.deepEqual(used, allowed)
  assert.throws(() => {roles.K.mandate = 'Approve every proposal'}, TypeError)
})
