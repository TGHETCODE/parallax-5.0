/* Regression tests for the PARALLAX 5.1 co-op / Awaken fixes:
   - P1 (Q) and P2 (') Awaken inputs are separate; charge/state per hero
   - co-op cannot be turned off while a hero is downed, lost or reviving
   - revive works in both directions and never revives a lost hero
   - Shared <-> Split Rift switches keep both players and valid positions
   - co-op save/load keeps both players; reset clears old co-op state
   - Rift core / exit requires every player (co-op completion) */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  game,
  gameState,
  resetRun,
  createInitialState,
  serializeState,
  normalizeState
} from '../src/state.js'
import { levels } from '../src/levels.js'
import { requiredRiftFlags } from '../src/progression.js'
import { setWorldRuntime } from '../src/world.js'
import {
  cb,
  initCombat,
  updateCombat,
  hurtPlayer,
  findDownedPlayer,
  coopDisableBlocked
} from '../src/combat.js'
import {
  TRUE_AWAKENING,
  awakenAddCharge,
  awakenCanTrigger,
  awakenStartCinematic,
  awakenAdvanceCinematic,
  awakenCombatExpiration,
  awakenBuffActive
} from '../src/ascension.js'
import { KEYMAP, keys, tapped, readIntents, releaseAll, clearEdges } from '../src/input.js'
import { rift, initRift, syncRiftCoop, updateRift, riftBlockedAt, riftHarmAt } from '../src/puzzles.js'

function arena() {
  game.world = 0
  game.flags.gateOpen = false
  game.flags.hc = false
  setWorldRuntime({ worlds: [{}, {}], redBlocks: [], barriers: [], gate: null })
}

function sfxStub() {
  return new Proxy({}, { get: () => () => {} })
}

function coopSetup(x1 = 120, x2 = 160) {
  arena()
  initCombat({
    coop: true,
    positions: [{ x: x1, y: 300 }, { x: x2, y: 300 }],
    hp: [100, 100],
    enemies: []
  })
  return cb.players
}

/* ----------------------------- 1. Awaken input --------------------------- */

test('Awaken keys are separate: P1 Q never reaches P2 and P2 apostrophe never reaches P1', () => {
  assert.equal(KEYMAP[0].awaken, 'q')
  assert.equal(KEYMAP[1].awaken, "'")
  releaseAll()
  clearEdges()

  // P1 presses Q: only P1 intent gets awaken.
  keys.q = true
  tapped.q = true
  let [p1, p2] = readIntents(2)
  assert.equal(p1.awaken, true, 'P1 Q triggers P1 awaken')
  assert.equal(p2.awaken, false, 'P1 Q does not trigger P2 awaken')

  // Holding Q is edge-triggered: no repeated awaken.
  ;[p1, p2] = readIntents(2)
  assert.equal(p1.awaken, false)
  assert.equal(p2.awaken, false)
  keys.q = false
  readIntents(2)

  // P2 presses apostrophe: only P2 intent gets awaken.
  keys["'"] = true
  tapped["'"] = true
  ;[p1, p2] = readIntents(2)
  assert.equal(p1.awaken, false, 'P2 apostrophe does not trigger P1 awaken')
  assert.equal(p2.awaken, true, 'P2 apostrophe triggers P2 awaken')

  // Solo read works with P1 Q.
  releaseAll()
  clearEdges()
  keys.q = true
  tapped.q = true
  const solo = readIntents(1)
  assert.equal(solo.length, 1)
  assert.equal(solo[0].awaken, true)
  releaseAll()
  clearEdges()
})

/* --------------------- 2. Awaken charge / state per hero ----------------- */

test('Awaken charge, cinematic and buff are tracked per hero and never leak across players', () => {
  const [p1, p2] = coopSetup()
  assert.equal(awakenCanTrigger(p1), false, 'no charge: cannot trigger')
  assert.equal(awakenCanTrigger(p2), false)

  awakenAddCharge(p1, TRUE_AWAKENING.maxCharge)
  assert.equal(awakenCanTrigger(p1), true)
  assert.equal(awakenCanTrigger(p2), false, 'P1 charge does not charge P2')

  // P1 activates: P2 is untouched.
  assert.equal(awakenStartCinematic(p1), true)
  assert.equal(p1.awakenCinematic, true)
  assert.equal(p1.awakenActive, false)
  assert.equal(p1.awakenCharge, 0)
  assert.equal(p2.awakenCinematic, false)
  assert.equal(p2.awakenActive, false)

  // P1 is locked during its own cinematic; P2 can still charge and activate.
  assert.equal(awakenCanTrigger(p1), false, 'cannot re-trigger while cinematic is running')
  awakenAddCharge(p2, TRUE_AWAKENING.maxCharge)
  assert.equal(awakenStartCinematic(p2), true, 'P2 activates independently')
  assert.equal(p2.awakenCinematic, true)

  // Advance both cinematics the same number of frames: both become active.
  for (let i = 0; i < TRUE_AWAKENING.cinematicFrames; i++) {
    awakenAdvanceCinematic(p1, 1)
    awakenAdvanceCinematic(p2, 1)
  }
  assert.equal(p1.awakenCinematic, false)
  assert.equal(p2.awakenCinematic, false)
  assert.equal(p1.awakenActive, true)
  assert.equal(p2.awakenActive, true)
  assert.equal(awakenBuffActive(p1), true)
  assert.equal(awakenBuffActive(p2), true)

  // Expire only P1's buff: P2 stays active.
  for (let i = 0; i < TRUE_AWAKENING.buffFrames; i++) awakenCombatExpiration(p1, 1)
  assert.equal(p1.awakenActive, false, 'P1 buff ended')
  assert.equal(awakenBuffActive(p2), true, 'P2 buff is unaffected')
  awakenCombatExpiration(p2, TRUE_AWAKENING.buffFrames)
  assert.equal(awakenBuffActive(p2), false)

  // Downed hero cannot trigger even at full charge.
  awakenAddCharge(p1, TRUE_AWAKENING.maxCharge)
  p1.downed = true
  assert.equal(awakenCanTrigger(p1), false)
  assert.equal(awakenStartCinematic(p1), false)
  p1.downed = false
  assert.equal(awakenCanTrigger(p1), true)

  // Full charge does nothing for the other player who has no charge.
  assert.equal(awakenCanTrigger(p2), false)
})

/* ----------------- 3. Co-op disable guard + revive in combat --------------- */

test('co-op disable guard blocks when any hero is downed, lost or reviving', () => {
  assert.equal(coopDisableBlocked([{ downed: false, lost: false, reviveP: 0 }]), false)
  assert.equal(coopDisableBlocked([{ downed: true, lost: false, reviveP: 0 }, {}]), true, 'P1 downed')
  assert.equal(coopDisableBlocked([{}, { downed: true, lost: false, reviveP: 0 }]), true, 'P2 downed')
  assert.equal(coopDisableBlocked([{ downed: false, lost: true, reviveP: 0 }, {}]), true, 'lost hero')
  assert.equal(coopDisableBlocked([{}, { downed: true, lost: false, reviveP: 10 }]), true, 'revive in progress')
})

test('P2 revives downed P1 by holding interact; P1 keeps its state and P2 is unchanged', () => {
  const [p1, p2] = coopSetup(120, 160)
  const hooks = { sfx: sfxStub(), onRevive: () => { revived++ } }
  let revived = 0

  p1.inv = 0
  hurtPlayer(p1, 999, 0, 0, hooks)
  assert.equal(p1.downed, true)
  assert.equal(p1.lost, false)
  assert.equal(coopDisableBlocked(cb.players), true, 'co-op toggle must be blocked while P1 is downed')

  // P2 far away: no revive progress.
  p2.x = 320
  updateCombat([{}, { interactHeld: true }], hooks)
  assert.equal(p1.reviveP, 0, 'revive needs P2 within range')

  // P2 next to P1, holding interact: revive completes in 72 steps.
  p2.x = 160
  for (let i = 0; i < 72; i++) updateCombat([{}, { interactHeld: true }], hooks)
  assert.equal(p1.downed, false, 'P1 revived')
  assert.equal(p1.lost, false)
  assert.ok(p1.hp > 0, 'P1 revived with HP')
  assert.equal(p1.reviveP, 0)
  assert.equal(revived, 1, 'onRevive fired exactly once')
  assert.equal(p2.hp, 100, 'P2 HP untouched')
  assert.equal(p2.downed, false)
  assert.equal(coopDisableBlocked(cb.players), false, 'toggle allowed again after revive')
})

test('P1 revives downed P2; revive progress does not jump or revive the wrong hero', () => {
  const [p1, p2] = coopSetup(120, 160)
  const hooks = { sfx: sfxStub(), onRevive: () => { revived++ } }
  let revived = 0

  p2.inv = 0
  hurtPlayer(p2, 999, 0, 0, hooks)
  assert.equal(p2.downed, true)
  assert.equal(p1.downed, false)

  for (let i = 0; i < 30; i++) updateCombat([{ interactHeld: true }, {}], hooks)
  const half = p2.reviveP
  assert.ok(half > 0 && half < 72, 'progress is building')
  assert.equal(p1.reviveP, 0, 'standing P1 has no revive progress')
  assert.equal(p1.downed, false, 'wrong hero is not affected')

  // P1 lets go: progress decays, it does not reset to zero abruptly.
  updateCombat([{}, {}], hooks)
  assert.equal(p2.reviveP, Math.max(0, half - 2), 'progress decays by 2 when not held')
  assert.equal(p2.downed, true)

  // Hold again until revived.
  for (let i = 0; i < 80 && p2.downed; i++) updateCombat([{ interactHeld: true }, {}], hooks)
  assert.equal(p2.downed, false, 'P2 revived')
  assert.ok(p2.hp > 0)
  assert.equal(revived, 1)
  assert.equal(p1.hp, 100)
})

test('a fully lost hero cannot be revived; only a downed partner can be', () => {
  const [p1, p2] = coopSetup(120, 160)
  const hooks = { sfx: sfxStub() }
  p1.hp = 0
  p1.downed = true
  p1.lost = true
  p1.reviveP = 0
  assert.equal(findDownedPlayer(p2), null, 'lost hero is not a revive target')
  for (let i = 0; i < 100; i++) updateCombat([{}, { interactHeld: true }], hooks)
  assert.equal(p1.downed, true)
  assert.equal(p1.lost, true)
  assert.equal(p1.reviveP, 0)
  assert.equal(coopDisableBlocked(cb.players), true)
})

test('when P1 is downed, P2 can still move, attack and complete the revive without game over', () => {
  const [p1, p2] = coopSetup(120, 200)
  const hooks = { sfx: sfxStub(), onAllDown: () => { allDown++ } }
  let allDown = 0
  p1.inv = 0
  hurtPlayer(p1, 999, 0, 0, hooks)
  const x0 = p2.x
  updateCombat([{}, { mx: 1, my: 0 }], hooks)
  assert.ok(p2.x > x0, 'P2 moves left/right independently')
  assert.equal(cb.over, false, 'run is not over while P2 stands')
  assert.equal(allDown, 0)
  assert.equal(p1.lost, false)
  // P2 comes back and revives P1.
  p2.x = 150
  for (let i = 0; i < 72; i++) updateCombat([{}, { interactHeld: true }], hooks)
  assert.equal(p1.downed, false)
})

/* -------------------- 4. Shared / Split Rift switching -------------------- */

test('Rift co-op switch keeps both players, valid positions, HP and mode', () => {
  const lv = levels.find(l => l.kind === 'rift' && l.sectorId === 'sector-02')
  assert.ok(lv, 'sector-02 rift exists')
  resetRun(gameState)
  try {
    initRift(lv, { coop: false, restore: false })
    assert.equal(rift.players.length, 1)
    assert.equal(rift.mode, 'shared')
    const p1 = rift.players[0]
    p1.x = 100
    p1.y = 200
    p1.hp = 73

    // Shared -> Split.
    assert.equal(syncRiftCoop(true), true)
    assert.equal(rift.players.length, 2)
    assert.equal(rift.mode, 'split')
    assert.equal(game.riftMode, 'split')
    assert.equal(p1.wi, 0, 'P1 fixed to World A')
    const p2 = rift.players.find(p => p.id === 1)
    assert.ok(p2, 'P2 exists')
    assert.equal(p2.wi, 1, 'P2 in World B')
    assert.equal(p1.hp, 73, 'P1 HP kept')
    assert.equal(riftBlockedAt(lv.rift, 0, p1.x, p1.y), false, 'P1 position valid in World A')
    assert.equal(riftBlockedAt(lv.rift, 1, p2.x, p2.y), false, 'P2 position valid in World B')
    assert.ok(!riftHarmAt(lv.rift, 1, p2.x, p2.y), 'P2 not on a hazard')

    // Split -> Shared.
    assert.equal(syncRiftCoop(false), true)
    assert.equal(rift.players.length, 1)
    assert.equal(rift.players[0].id, 0, 'only P1 remains')
    assert.equal(rift.players[0].hp, 73, 'P1 HP kept')
    assert.equal(rift.mode, 'shared')
    assert.equal(game.riftMode, 'shared')
    assert.equal(rift.players[0].wi, 0)
    assert.equal(riftBlockedAt(lv.rift, 0, rift.players[0].x, rift.players[0].y), false)

    // Blocked while a player is downed.
    syncRiftCoop(true)
    rift.players[1].downed = true
    assert.equal(syncRiftCoop(false), false, 'cannot drop P2 while downed')
    assert.equal(rift.players.length, 2)
  } finally {
    resetRun(gameState)
  }
})

test('Rift core and exit need both players in co-op; one player alone cannot finish', () => {
  const lv = levels.find(l => l.kind === 'rift' && l.sectorId === 'sector-02')
  const room = lv.rift
  resetRun(gameState)
  try {
    initRift(lv, { coop: true, restore: false })
    const [p1, p2] = rift.players
    for (const f of requiredRiftFlags(lv)) gameState.flags[f] = true

    // Only P1 on the core: not collected.
    p1.x = room.core.x
    p1.y = room.core.y
    p2.x = room.starts[1].x
    p2.y = room.starts[1].y
    updateRift([{}, {}], {})
    assert.equal(gameState.flags['rift_sector-02_core'], undefined, 'core needs both players')

    // Both on the core: collected.
    p2.x = room.core.x
    p2.y = room.core.y
    updateRift([{}, {}], {})
    assert.equal(gameState.flags['rift_sector-02_core'], true, 'core collected with both')

    // Only P1 on exit pad: not done.
    p1.x = room.exit.x + room.exit.w / 2
    p1.y = room.exit.y + room.exit.h / 2
    p2.x = room.starts[1].x
    p2.y = room.starts[1].y
    assert.equal(updateRift([{}, {}], {}), false, 'exit needs both players')

    // Both on exit pad: done.
    p2.x = p1.x
    p2.y = p1.y
    assert.equal(updateRift([{}, {}], {}), true, 'both on exit completes the rift')
    assert.equal(gameState.flags['rift_sector-02_done'], true)
  } finally {
    resetRun(gameState)
  }
})

/* --------------------------- 5. Save / load / reset ------------------------ */

test('co-op save/load keeps both players, positions and HP; restart clears old co-op state', () => {
  const s = createInitialState({
    progress: { chapter: 0, sectorId: 'sector-01', world: 0, coop: true, riftMode: 'shared', elapsed: 12 },
    runtime: {
      positions: { p1: { x: 111, y: 222 }, p2: { x: 133, y: 244 } },
      hp: [80, 65]
    }
  })
  const round = normalizeState(JSON.parse(JSON.stringify(serializeState(s))))
  assert.equal(round.progress.coop, true, 'co-op flag survives save/load')
  assert.deepEqual(round.runtime.positions.p1, { x: 111, y: 222 })
  assert.deepEqual(round.runtime.positions.p2, { x: 133, y: 244 }, 'P2 position survives')
  assert.deepEqual(round.runtime.hp, [80, 65], 'both HP values survive')

  // Loading into the live view keeps both players in combat.
  resetRun(gameState)
  Object.assign(gameState, round)
  arena()
  initCombat({
    coop: game.coop,
    positions: [game.player, game.p2],
    hp: game.hp,
    enemies: []
  })
  assert.equal(cb.coop, true)
  assert.equal(cb.players.length, 2, 'P2 restored on load')
  assert.equal(cb.players[0].hp, 80)
  assert.equal(cb.players[1].hp, 65)
  assert.equal(cb.players[1].x, 133)
  assert.equal(cb.players[1].y, 244)

  // Restart (fresh run) clears co-op and every transient hero state.
  resetRun(gameState)
  game.coop = false
  game.flags.coop = false
  arena()
  initCombat({ coop: game.coop, positions: [{ x: 90, y: 290 }], hp: [100], enemies: [] })
  assert.equal(game.coop, false)
  assert.equal(cb.players.length, 1, 'no P2 left after restart in solo')
  assert.equal(cb.players[0].awakenActive, false)
  assert.equal(cb.players[0].downed, false)
})
