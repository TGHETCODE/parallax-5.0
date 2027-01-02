/* PARALLAX 5.3 — co-op save/load persistence regression tests.
   Covers the additive v4 runtime extension, Awaken charge/cinematic/buff,
   downed + revive progress, dash cooldown, shift cooldown and unified HP rules. */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  game,
  gameState,
  resetRun,
  createInitialState,
  normalizeState,
  serializeState,
  migrateSave,
  SAVE_VERSION
} from '../src/state.js'
import { levels } from '../src/levels.js'
import { setWorldRuntime } from '../src/world.js'
import { cb, initCombat, updateCombat, makePlayer } from '../src/combat.js'
import {
  TRUE_AWAKENING,
  awakenAdvanceCinematic,
  awakenCombatExpiration,
  awakenBuffActive
} from '../src/ascension.js'
import {
  freshPlayerRuntime,
  normalizePlayerRuntime,
  restorePlayerHp,
  resolveRestoredHp,
  readPlayerRuntime,
  applyPlayerRuntime,
  REVIVE_FRAMES,
  DASH_COOLDOWN_FRAMES,
  AWAKEN_CINEMATIC_FRAMES,
  AWAKEN_BUFF_FRAMES,
  SHIFT_COOLDOWN_MS
} from '../src/playerRuntime.js'
import {
  resetShiftClock,
  restoreShiftCooldown,
  canShift,
  prisonSealOn,
  prisonSealOff,
  prisonActive
} from '../src/dimension.js'
import { rift, initRift } from '../src/puzzles.js'

function arena() {
  game.world = 0
  game.flags.gateOpen = false
  game.flags.hc = false
  setWorldRuntime({ worlds: [{}, {}], redBlocks: [], barriers: [], gate: null })
}

function sfxStub() {
  return new Proxy({}, { get: () => () => {} })
}

test('legacy v4 saves without the runtime extension still load with safe defaults', () => {
  const legacy = {
    version: SAVE_VERSION,
    progress: { chapter: 1, sectorId: 'sector-02', world: 0, coop: true, elapsed: 12 },
    runtime: {
      positions: { p1: { x: 111, y: 222 }, p2: { x: 133, y: 244 } },
      hp: [80, 60]
    }
  }
  const s = migrateSave(legacy)
  assert.equal(s.version, SAVE_VERSION)
  assert.deepEqual(s.runtime.positions, { p1: { x: 111, y: 222 }, p2: { x: 133, y: 244 } })
  assert.deepEqual(s.runtime.hp, [80, 60])
  assert.deepEqual(s.runtime.players, { p1: freshPlayerRuntime(), p2: freshPlayerRuntime() })
  assert.equal(s.runtime.shiftCooldown, 0)
  // Normalizing again is stable.
  assert.deepEqual(normalizeState(s), s)
})

test('v4 runtime extension round-trips Awaken, downed/revive, dash and shift cooldown', () => {
  const s = createInitialState({
    progress: { chapter: 1, sectorId: 'sector-02', world: 0, coop: true, riftMode: 'shared', elapsed: 5 },
    runtime: {
      positions: { p1: { x: 100, y: 200 }, p2: { x: 120, y: 220 } },
      hp: [70, 0],
      players: {
        p1: {
          awakenCharge: 80,
          awakenActive: true,
          awakenBuffRemaining: 300,
          dashCd: 12
        },
        p2: {
          awakenCharge: 0,
          awakenCinematic: true,
          awakenCinematicFrame: 30,
          awakenInputLock: 48,
          downed: true,
          reviveP: 20,
          dashCd: 0
        }
      },
      shiftCooldown: 650
    }
  })

  const round = normalizeState(JSON.parse(JSON.stringify(serializeState(s))))
  assert.equal(round.runtime.hp[0], 70)
  assert.equal(round.runtime.hp[1], 0, 'downed hero stays at 0 HP in the save')
  assert.equal(round.runtime.players.p1.awakenCharge, 80)
  assert.equal(round.runtime.players.p1.awakenActive, true)
  assert.equal(round.runtime.players.p1.awakenBuffRemaining, 300)
  assert.equal(round.runtime.players.p1.dashCd, 12)
  assert.equal(round.runtime.players.p2.awakenCinematic, true)
  assert.equal(round.runtime.players.p2.awakenCinematicFrame, 30)
  assert.equal(round.runtime.players.p2.awakenInputLock, 48)
  assert.equal(round.runtime.players.p2.downed, true)
  assert.equal(round.runtime.players.p2.reviveP, 20)
  assert.equal(round.runtime.shiftCooldown, 650)
  assert.deepEqual(normalizeState(round), round)
})

test('runtime extension normalizer clamps corrupt fields and keeps flags consistent', () => {
  const p1 = normalizePlayerRuntime({
    awakenCharge: 999,
    awakenCinematic: true,
    awakenCinematicFrame: 500,
    awakenInputLock: -5,
    awakenActive: true,
    awakenBuffRemaining: 9999,
    awakenBurst: true
  })
  assert.equal(p1.awakenCharge, 100)
  assert.equal(p1.awakenCinematic, true)
  assert.equal(p1.awakenCinematicFrame, AWAKEN_CINEMATIC_FRAMES - 1)
  assert.equal(p1.awakenInputLock, 0)
  assert.equal(p1.awakenActive, false, 'cinematic and active buff stay exclusive')
  assert.equal(p1.awakenBuffRemaining, 0)

  const p2 = normalizePlayerRuntime({
    awakenActive: true,
    awakenBuffRemaining: 0,
    awakenBurst: true,
    downed: true,
    reviveP: 999,
    dashCd: 999
  })
  assert.equal(p2.awakenActive, false, 'active with no remaining frames is dropped')
  assert.equal(p2.awakenBurst, false, 'downed hero never keeps burst')
  assert.equal(p2.downed, true)
  assert.equal(p2.reviveP, REVIVE_FRAMES - 1)
  assert.equal(p2.dashCd, DASH_COOLDOWN_FRAMES)

  const s = normalizeState({
    runtime: {
      players: 'not-an-object',
      shiftCooldown: 99999
    }
  })
  assert.deepEqual(s.runtime.players, { p1: freshPlayerRuntime(), p2: freshPlayerRuntime() })
  assert.equal(s.runtime.shiftCooldown, SHIFT_COOLDOWN_MS)
  const negative = normalizeState({ runtime: { shiftCooldown: -50 } })
  assert.equal(negative.runtime.shiftCooldown, 0)
})

test('HP restore rule is unified: standing 0 HP restores at 40, downed stays downed', () => {
  assert.equal(restorePlayerHp(0), 40)
  assert.equal(restorePlayerHp(-12), 40)
  assert.equal(restorePlayerHp(NaN), 100)
  assert.equal(restorePlayerHp(undefined), 100)
  assert.equal(restorePlayerHp(65), 65)
  assert.equal(restorePlayerHp(150), 100)
  assert.equal(resolveRestoredHp(0, { downed: true }), 0)
  assert.equal(resolveRestoredHp(70, { downed: true }), 0)
  assert.equal(resolveRestoredHp(0, { downed: false }), 40)
})

test('combat player runtime round-trips Awaken cinematic, active buff and dash cooldown', () => {
  const p = makePlayer(0, 100, 300, 70)
  p.awakenCharge = 75
  p.awakenCinematic = true
  p.awakenCinematicFrame = 20
  p.awakenInputLock = 58
  p.dashCd = 20
  const saved = readPlayerRuntime(p)

  const loaded = makePlayer(0, 100, 300, 70)
  applyPlayerRuntime(loaded, saved)
  assert.equal(loaded.awakenCharge, 75)
  assert.equal(loaded.awakenCinematic, true)
  assert.equal(loaded.awakenCinematicFrame, 20)
  assert.equal(loaded.awakenInputLock, 58)
  assert.equal(loaded.dashCd, 20)

  // The restored cinematic finishes into an active buff with the full duration.
  for (let i = 0; i < AWAKEN_CINEMATIC_FRAMES - 20; i++) awakenAdvanceCinematic(loaded, 1)
  assert.equal(loaded.awakenCinematic, false)
  assert.equal(loaded.awakenActive, true)
  assert.equal(loaded.awakenBuffRemaining, TRUE_AWAKENING.buffFrames)

  // Save mid-buff: remaining frames and charge survive.
  loaded.awakenBuffRemaining = 123
  loaded.awakenCharge = 40
  const buffRound = makePlayer(0, 100, 300, 70)
  applyPlayerRuntime(buffRound, readPlayerRuntime(loaded))
  assert.equal(buffRound.awakenActive, true)
  assert.equal(buffRound.awakenBuffRemaining, 123)
  assert.equal(buffRound.awakenCharge, 40)
  awakenCombatExpiration(buffRound, 123)
  assert.equal(buffRound.awakenActive, false)
  assert.equal(awakenBuffActive(buffRound), false)
})

test('saved downed P2 keeps revive progress and can be revived after restore', () => {
  arena()
  initCombat({
    coop: true,
    positions: [{ x: 100, y: 300 }, { x: 120, y: 300 }],
    hp: [100, 0],
    enemies: []
  })
  const [p1, p2] = cb.players
  assert.equal(p2.downed, true)
  applyPlayerRuntime(p2, {
    downed: true,
    reviveP: 20,
    dashCd: DASH_COOLDOWN_FRAMES
  })
  assert.equal(p2.downed, true)
  assert.equal(p2.reviveP, 20)
  assert.equal(p2.dashCd, DASH_COOLDOWN_FRAMES)
  assert.equal(p2.hp, 0)

  const hooks = { sfx: sfxStub(), toast: () => {} }
  let revived = false
  for (let f = 0; f < REVIVE_FRAMES - 20 + 1; f++) {
    hooks.onRevive = () => { revived = true }
    updateCombat([{ interactHeld: true }, {}], hooks)
  }
  assert.equal(revived, true)
  assert.equal(p2.downed, false)
  assert.equal(p2.reviveP, 0)
  assert.equal(p2.hp, 40, 'normal revive restores 40 HP')
  assert.equal(p1.hp, 100)
})

test('rift restore uses the same HP floor rule as combat', () => {
  const lv = levels.find(l => l.kind === 'rift' && l.sectorId === 'sector-02')
  resetRun(gameState)
  try {
    game.coop = true
    game.hp = [0, 70]
    game.player = { ...lv.rift.starts[0] }
    game.p2 = { ...lv.rift.starts[1] }
    initRift(lv, { coop: true, restore: true })
    assert.equal(rift.players[0].hp, 40, 'standing legacy 0 HP restores at 40')
    assert.equal(rift.players[1].hp, 70)

    game.hp = [150, -4]
    initRift(lv, { coop: true, restore: true })
    assert.equal(rift.players[0].hp, 100)
    assert.equal(rift.players[1].hp, 40)
  } finally {
    resetRun(gameState)
  }
})

test('shift cooldown helper restores a saved remainder and prison stays independent', () => {
  resetRun(gameState)
  resetShiftClock()
  restoreShiftCooldown(650, 1000)
  assert.equal(canShift(1649), false)
  assert.equal(canShift(1650), true)
  restoreShiftCooldown(120, 5000)
  assert.equal(canShift(5119), false)
  assert.equal(canShift(5120), true)

  // Prison seal still blocks after a cooldown restore.
  prisonSealOn()
  assert.equal(prisonActive(), true)
  restoreShiftCooldown(0, 6000)
  assert.equal(canShift(6001), false)
  prisonSealOff()
  assert.equal(canShift(6001), true)
  resetShiftClock()
})
