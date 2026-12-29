/* Regression tests for the PARALLAX 2027 World Shift repair:
   - strict order: prison -> cooldown -> destination collision -> switch -> cooldown
   - a blocked destination never consumes or refreshes the 1000ms cooldown
   - one shared clock for both co-op players
   - loading a save clears the runtime cooldown clock
   - VI / EN feedback strings */

import test from 'node:test'
import assert from 'node:assert/strict'

import { game, gameState, adoptState, serializeState } from '../src/state.js'
import { setWorldRuntime, blockedAt } from '../src/world.js'
import {
  SHIFT_COOLDOWN,
  resetShiftClock,
  canShift,
  tryShift,
  startShiftCooldown,
  cooldownRemaining,
  shiftBlockReason,
  prisonSealOn,
  prisonSealOff,
  prisonActive
} from '../src/dimension.js'
import { settings, t } from '../src/settings.js'

const HW = 11
const HH = 11

function arena(barriers = []) {
  game.world = 0
  game.flags.gateOpen = false
  for (const b of barriers) game.flags[b.flag] = false
  setWorldRuntime({ worlds: [{}, {}], redBlocks: [], barriers, gate: null })
}

// Same decision order as update() / shiftWorld() in main.js. The cooldown is
// started only after the world actually changes.
function attemptShift(now, players, target = 1 - game.world) {
  if (prisonActive()) return 'prison'
  if (!canShift(now)) return 'cooldown'
  const blocked = players.find(p => !p.lost && blockedAt(p.x, p.y, HW, HH, target))
  if (blocked) return 'blocked'
  game.world = target
  startShiftCooldown(now)
  return 'ok'
}

test('A -> B and B -> A shifts succeed and each starts a 1000ms cooldown', () => {
  arena()
  resetShiftClock()
  const players = [{ x: 150, y: 300 }]

  assert.equal(attemptShift(1000, players), 'ok')
  assert.equal(game.world, 1, 'A -> B')
  assert.equal(SHIFT_COOLDOWN, 1000)
  assert.equal(canShift(1001), false)
  assert.equal(canShift(1999), false)
  assert.equal(cooldownRemaining(1500), 0.5)
  assert.equal(shiftBlockReason(1500), 'cooldown')
  assert.equal(canShift(2000), true, 'unlocked at exactly 1000ms')

  assert.equal(attemptShift(2000, players), 'ok')
  assert.equal(game.world, 0, 'B -> A')
  assert.equal(canShift(2001), false)
  assert.equal(canShift(2999), false)
  assert.equal(canShift(3000), true)
})

test('rejected shift attempts never consume or refresh the cooldown', () => {
  arena()
  resetShiftClock()
  const players = [{ x: 150, y: 300 }]

  assert.equal(attemptShift(1000, players), 'ok')
  for (let time = 1010; time < 2000; time += 10) {
    assert.equal(attemptShift(time, players), 'cooldown')
  }
  assert.equal(canShift(1500), false)
  assert.equal(cooldownRemaining(1500), 0.5, 'timer was not moved by spam')
  assert.equal(game.world, 1, 'world did not change during cooldown')
  assert.equal(canShift(2000), true, 'cooldown still ends at 2000')
})

test('blocked destination is rejected without starting cooldown', () => {
  const barrier = { x: 140, y: 290, w: 30, h: 30, world: 1, flag: 'blockedDest' }
  arena([barrier])
  resetShiftClock()
  const players = [{ x: 150, y: 300 }]

  assert.equal(blockedAt(150, 300, HW, HH, 0), false, 'free in World A')
  assert.equal(blockedAt(150, 300, HW, HH, 1), true, 'blocked in World B')

  assert.equal(attemptShift(5000, players), 'blocked')
  assert.equal(game.world, 0, 'stay in World A')
  assert.equal(canShift(5000), true, 'cooldown was not started')
  assert.equal(cooldownRemaining(5000), 0)
  assert.equal(shiftBlockReason(5000), 'ok')

  // Once the obstacle is gone (barrier flag set / moved away) the SAME
  // clock allows the shift immediately, then the cooldown starts.
  game.flags.blockedDest = true
  assert.equal(attemptShift(5000, players), 'ok')
  assert.equal(game.world, 1)
  assert.equal(canShift(5001), false)
  assert.equal(canShift(6000), true)
})

test('Dimensional Prison blocks shifts without consuming cooldown', () => {
  arena()
  resetShiftClock()
  const players = [{ x: 150, y: 300 }]

  prisonSealOn()
  assert.equal(prisonActive(), true)
  assert.equal(attemptShift(5000, players), 'prison')
  assert.equal(game.world, 0)
  assert.equal(shiftBlockReason(5000), 'prison')
  assert.equal(cooldownRemaining(5000), 1, 'ring shows the sealed state')
  assert.equal(canShift(999999), false)

  prisonSealOff()
  assert.equal(prisonActive(), false)
  assert.equal(canShift(5000), true, 'no cooldown was consumed while sealed')
  assert.equal(attemptShift(5000, players), 'ok')
  assert.equal(game.world, 1)
  assert.equal(canShift(5001), false)
  resetShiftClock()
})

test('co-op: every player must have a free destination and shares one clock', () => {
  const barrier = { x: 390, y: 290, w: 30, h: 30, world: 1, flag: 'coopBlock' }
  arena([barrier])
  resetShiftClock()
  const p1 = { x: 150, y: 300 }
  const p2 = { x: 400, y: 300 }
  const players = [p1, p2]

  assert.equal(blockedAt(p1.x, p1.y, HW, HH, 1), false)
  assert.equal(blockedAt(p2.x, p2.y, HW, HH, 1), true)
  assert.equal(attemptShift(7000, players), 'blocked', 'P2 destination is occupied')
  assert.equal(game.world, 0)
  assert.equal(canShift(7000), true)

  // P2 steps to a free spot: the shift succeeds for both.
  p2.x = 500
  assert.equal(attemptShift(7000, players), 'ok')
  assert.equal(game.world, 1)
  assert.equal(canShift(7001), false)
  assert.equal(canShift(7999), false)
  // P1 pressing during P2's cooldown is rejected by the shared clock.
  assert.equal(attemptShift(7500, players), 'cooldown')
  assert.equal(canShift(8000), true)
  assert.equal(attemptShift(8000, players), 'ok')
  assert.equal(game.world, 0)
})

test('loading a save clears the runtime cooldown clock and shift works again', () => {
  arena()
  resetShiftClock()
  assert.equal(tryShift(1000), true)
  assert.equal(canShift(1500), false)

  // A save never stores runtime shift timers; adopting it replaces the live state.
  const saved = JSON.parse(JSON.stringify(serializeState(gameState)))
  adoptState(gameState, saved)

  assert.equal(gameState.shiftClock, undefined, 'runtime clock is not part of the save')
  assert.equal(prisonActive(), false)
  assert.equal(canShift(1500), true, 'shift is ready after load')
  assert.equal(cooldownRemaining(1500), 0)
  assert.equal(shiftBlockReason(1500), 'ok')

  // The first shift after loading creates a fresh clock instead of crashing.
  assert.equal(attemptShift(1500, [{ x: 150, y: 300 }]), 'ok')
  assert.equal(canShift(1501), false)
  assert.equal(canShift(2500), true)
})

test('blocked and cooldown feedback strings exist in both languages', () => {
  const previous = settings.lang
  try {
    settings.lang = 'vi'
    assert.equal(t('shift.cooldown'), 'ĐANG HỒI')
    assert.equal(t('shift.blocked'), 'KHÔNG THỂ DỊCH CHUYỂN: VỊ TRÍ ĐANG BỊ CHẮN')
    settings.lang = 'en'
    assert.equal(t('shift.cooldown'), 'RECHARGING')
    assert.equal(t('shift.blocked'), 'SHIFT BLOCKED: DESTINATION OCCUPIED')
  } finally {
    settings.lang = previous
  }
})
