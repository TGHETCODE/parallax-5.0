/* PARALLAX 5.3 — centralized timer / animation-frame ownership tests. */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createLifecycle } from '../src/lifecycle.js'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('lifecycle clearAll cancels owned timeouts, intervals and rAF callbacks', async () => {
  const lc = createLifecycle()
  let timeoutFired = 0
  let intervalFired = 0
  let rafFired = 0

  lc.setTimeout(() => { timeoutFired++ }, 20)
  lc.setInterval(() => { intervalFired++ }, 10)
  const originalRaf = globalThis.requestAnimationFrame
  const originalCancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = fn => setTimeout(() => fn(Date.now()), 10)
  globalThis.cancelAnimationFrame = id => clearTimeout(id)
  try {
    lc.requestAnimationFrame(() => { rafFired++ })
    assert.equal(lc.size(), 3)
    lc.clearAll()
    assert.equal(lc.size(), 0)
    await wait(45)
    assert.equal(timeoutFired, 0)
    assert.equal(intervalFired, 0)
    assert.equal(rafFired, 0)
  } finally {
    globalThis.requestAnimationFrame = originalRaf
    globalThis.cancelAnimationFrame = originalCancel
    lc.clearAll()
  }
})

test('lifecycle clearTimeout only cancels its own timer', async () => {
  const lc = createLifecycle()
  let a = 0
  let b = 0
  const idA = lc.setTimeout(() => { a++ }, 15)
  lc.setTimeout(() => { b++ }, 15)
  lc.clearTimeout(idA)
  await wait(35)
  assert.equal(a, 0)
  assert.equal(b, 1)
  lc.clearAll()
})
