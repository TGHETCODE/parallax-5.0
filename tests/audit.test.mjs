/* Regression tests for the PARALLAX 5.2 gameplay / co-op audit.
   - MIRA's Pulse Pistol and LIỆT QUANG build True Awakening charge and honor
     the outgoing damage multiplier (Awaken burst / True Awakening / Last Stand)
   - clearSectorProgress also clears boss helper death flags, so Sentinel-9
     and Warden adds respawn after a sector restart or replay */

import test from 'node:test'
import assert from 'node:assert/strict'

import { game, createInitialState, normalizeState } from '../src/state.js'
import { levels } from '../src/levels.js'
import { clearSectorProgress } from '../src/progression.js'
import { setWorldRuntime } from '../src/world.js'
import { cb, initCombat, updateCombat, makeEnemy, firePistol } from '../src/combat.js'
import {
  TRUE_AWAKENING,
  awakenStartCinematic,
  awakenAdvanceCinematic,
  awakenCombatExpiration,
  awakenBuffActive,
  awakenCancelCinematic,
  lockAwakenCinematicInput
} from '../src/ascension.js'
import { readIntents, releaseAll, clearEdges, keys } from '../src/input.js'

function arena() {
  game.world = 0
  game.flags.gateOpen = false
  game.flags.hc = false
  setWorldRuntime({ worlds: [{}, {}], redBlocks: [], barriers: [], gate: null })
}

function sfxStub() {
  return new Proxy({}, { get: () => () => {} })
}

function makeHooks() {
  return { sfx: sfxStub(), toast: () => {} }
}

function coopSetup() {
  arena()
  initCombat({
    coop: true,
    positions: [{ x: 100, y: 300 }, { x: 200, y: 300 }],
    hp: [100, 100],
    enemies: []
  })
  const [p1, p2] = cb.players
  p1.aim = { x: 1, y: 0 }
  p2.aim = { x: 1, y: 0 }
  return [p1, p2]
}

function idleDummy(id, x, hp = 500) {
  const e = makeEnemy({ id, type: 'turret', x, y: 300, world: 0 })
  e.hp = hp
  e.maxHp = hp
  e.state = 'idle'
  e.cd = 9999
  return e
}

test('MIRA Pulse Pistol hits build her True Awakening charge, never KAI\'s', () => {
  const [kai, mira] = coopSetup()
  const dummy = idleDummy('audit_pulse', 260)
  cb.enemies.push(dummy)

  updateCombat([{}, { attack: true }], makeHooks())
  assert.equal(cb.bullets.filter(b => b.owner === 'player').length, 1, 'MIRA fires a pulse bolt')
  for (let i = 0; i < 20; i++) updateCombat([{}, {}], makeHooks())

  assert.equal(dummy.hp, 500 - 8, 'unbuffed pulse bolt deals 8')
  assert.equal(mira.awakenCharge, TRUE_AWAKENING.chargePerHit, 'MIRA gains charge from her hit')
  assert.equal(kai.awakenCharge, 0, 'KAI charge is untouched by MIRA\'s hit')
})

test('MIRA pulse bolt and LIỆT QUANG use the outgoing damage multiplier while Awakened', () => {
  const [, mira] = coopSetup()
  mira.awakenActive = true
  const expectedPulse = Math.round(8 * TRUE_AWAKENING.swingMul)
  const expectedBeam = Math.round(34 * TRUE_AWAKENING.swingMul)
  assert.equal(expectedPulse, 10)
  assert.equal(expectedBeam, 44)

  // Pulse bolt
  const dummy = idleDummy('audit_pulse_awaken', 260, 800)
  cb.enemies.push(dummy)
  updateCombat([{}, { attack: true }], makeHooks())
  for (let i = 0; i < 20; i++) updateCombat([{}, {}], makeHooks())
  assert.equal(dummy.hp, 800 - expectedPulse, 'Awaken buff applies to MIRA pulse bolts')
  mira.awakenCharge = 0

  // LIỆT QUANG beam: 34 base * 1.3 = 44 for an unbuffed target.
  mira.atkCd = 0
  mira.charge = 5
  mira.aim = { x: 1, y: 0 }
  const beamTarget = idleDummy('audit_beam', 320, 800)
  cb.enemies.push(beamTarget)
  firePistol(mira, makeHooks())
  assert.equal(beamTarget.hp, 800 - expectedBeam, 'Awaken buff applies to LIỆT QUANG')
  assert.equal(mira.awakenCharge, TRUE_AWAKENING.chargePerHit * 2, 'each enemy pierced by the beam builds charge')
})

test('clearSectorProgress clears boss helper death flags on restart (Sentinel-9 and Warden)', () => {
  const level = id => levels.find(l => l.sectorId === id)

  // Sector 05: Sentinel-9 shard adds.
  const s5 = normalizeState(createInitialState())
  s5.flags.dead_boss_sentinel = true
  s5.flags.dead_boss_sentinel_s1 = true
  s5.flags.dead_boss_sentinel_b2 = true
  s5.flags.bossintro_boss_sentinel = true
  s5.flags.dead_c5_h1 = true
  s5.flags.dead_boss_warden_add0 = true
  s5.flags.read_log03 = true
  clearSectorProgress(s5, level('sector-05'))
  assert.equal(s5.flags.dead_boss_sentinel, undefined, 'boss death flag cleared')
  assert.equal(s5.flags.dead_boss_sentinel_s1, undefined, 'Sentinel-9 spread add flag cleared')
  assert.equal(s5.flags.dead_boss_sentinel_b2, undefined, 'Sentinel-9 breaker add flag cleared')
  assert.equal(s5.flags.bossintro_boss_sentinel, undefined)
  assert.equal(s5.flags.dead_boss_warden_add0, true, 'other sector boss helpers untouched')
  assert.equal(s5.flags.read_log03, true, 'story flags stay')

  // Sector 09: Warden shadow adds.
  const s9 = normalizeState(createInitialState())
  s9.flags.dead_boss_warden = true
  s9.flags.dead_boss_warden_add0 = true
  s9.flags.dead_boss_warden_add7 = true
  s9.flags.dead_c5_h1 = true
  s9.flags.dead_boss_sentinel_s1 = true
  s9.flags.knowsRemnants = true
  clearSectorProgress(s9, level('sector-09'))
  assert.equal(s9.flags.dead_boss_warden, undefined, 'Warden death flag cleared')
  assert.equal(s9.flags.dead_boss_warden_add0, undefined, 'Warden helper flags cleared')
  assert.equal(s9.flags.dead_boss_warden_add7, undefined)
  assert.equal(s9.flags.dead_boss_sentinel_s1, true, 'other sector boss helpers untouched')
  assert.equal(s9.flags.knowsRemnants, true, 'story flags stay')
})


test('P2 full Awaken flow: apostrophe trigger, 78-frame input lock, active buff, expiration', () => {
  const [kai, mira] = coopSetup()
  mira.x = 150
  kai.x = 100
  mira.awakenCharge = TRUE_AWAKENING.maxCharge
  releaseAll()
  clearEdges()

  // P2 presses apostrophe: only P2 can trigger.
  keys["'"] = true
  // readIntents uses edge state from keys; first step sees the key down.
  let intents = readIntents(2)
  assert.equal(intents[0].awaken, false, 'P2 key does not reach KAI')
  assert.equal(intents[1].awaken, true, 'P2 apostrophe reaches MIRA')
  assert.equal(awakenStartCinematic(mira), true, 'MIRA starts her cinematic')
  assert.equal(awakenStartCinematic(kai), false, 'KAI has no charge')
  assert.equal(mira.awakenInputLock, TRUE_AWAKENING.cinematicFrames)
  assert.equal(kai.awakenCinematic, false)

  // Holding move + attack during the whole cinematic must do nothing for P2.
  keys.arrowright = true
  keys['.'] = true
  const x0 = mira.x
  for (let f = 0; f < TRUE_AWAKENING.cinematicFrames; f++) {
    intents = readIntents(2)
    assert.equal(intents[1].mx, 1, 'raw input reaches the frame before the lock')
    lockAwakenCinematicInput(cb.players, intents)
    assert.equal(intents[1].mx, 0, 'locked P2 cannot move')
    assert.equal(intents[1].attack, false, 'locked P2 cannot attack')
    assert.equal(intents[1].dash, false, 'locked P2 cannot dash')
    assert.equal(intents[1].interactHeld, false, 'locked P2 cannot interact')
    updateCombat(intents, makeHooks())
    if (mira.awakenCinematic) awakenAdvanceCinematic(mira, 1)
  }
  assert.equal(mira.x, x0, 'P2 did not move during the cinematic')
  assert.equal(mira.awakenActive, true, 'buff turns on after 78 frames')
  assert.equal(awakenBuffActive(mira), true)
  assert.equal(mira.awakenInputLock, 0)
  assert.equal(kai.awakenActive, false, 'KAI is still unaffected')

  // Control returns on the next step.
  intents = readIntents(2)
  lockAwakenCinematicInput(cb.players, intents)
  assert.equal(intents[1].mx, 1, 'P2 input passes once the lock is over')

  // A locked hero's intents are untouched for an unlocked partner.
  const partnerIntents = [{ mx: 1, my: -1, attack: true, dash: true, shift: true, interact: true, interactHeld: true, awaken: false }, { mx: 1 }]
  const lockedPlayers = [{ awakenInputLock: 0 }, { awakenInputLock: 5 }]
  lockAwakenCinematicInput(lockedPlayers, partnerIntents)
  assert.equal(partnerIntents[0].mx, 1)
  assert.equal(partnerIntents[0].attack, true)
  assert.equal(partnerIntents[1].mx, 0)
  assert.equal(lockedPlayers[1].awakenInputLock, 4)

  // Buff expires after buffFrames.
  awakenCombatExpiration(mira, TRUE_AWAKENING.buffFrames)
  assert.equal(mira.awakenActive, false)
  assert.equal(awakenBuffActive(mira), false)
  releaseAll()
  clearEdges()
})

test('gamepad LB/LT triggers Awaken for P1 and P2, edge-triggered and isolated per pad', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const pad = pressed => ({
    connected: true,
    axes: [0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) }))
  })
  const pads = [pad([]), pad([4])]
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => pads },
    configurable: true
  })
  try {
    releaseAll()
    clearEdges()
    let [p1, p2] = readIntents(2)
    assert.equal(p1.awaken, false, 'P1 pad has no button pressed')
    assert.equal(p2.awaken, true, 'P2 LB triggers P2 Awaken')
    ;[p1, p2] = readIntents(2)
    assert.equal(p2.awaken, false, 'holding LB is edge-triggered')

    // Release pad 2, then press LT (6) on pad 1.
    pads[1] = pad([])
    readIntents(2)
    pads[0] = pad([6])
    ;[p1, p2] = readIntents(2)
    assert.equal(p1.awaken, true, 'P1 LT triggers P1 Awaken')
    assert.equal(p2.awaken, false, 'P2 pad untouched')
  } finally {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc)
    releaseAll()
    clearEdges()
  }
})


test('Awaken cinematic cancellation clears the lock and can refund the full charge', () => {
  const [kai, mira] = coopSetup()
  mira.awakenCharge = TRUE_AWAKENING.maxCharge
  assert.equal(awakenStartCinematic(mira), true)
  assert.equal(mira.awakenCinematic, true)
  assert.equal(mira.awakenInputLock, TRUE_AWAKENING.cinematicFrames)
  assert.equal(awakenCancelCinematic(mira, { refund: true }), true)
  assert.equal(mira.awakenCinematic, false)
  assert.equal(mira.awakenCinematicFrame, 0)
  assert.equal(mira.awakenInputLock, 0)
  assert.equal(mira.awakenCharge, TRUE_AWAKENING.maxCharge, 'spent charge is refunded')
  assert.equal(mira.awakenActive, false, 'no free buff after cancellation')
  assert.equal(awakenCancelCinematic(mira, { refund: true }), false, 'cancelling twice is a no-op')
  assert.equal(kai.awakenCinematic, false)

  // Cancelling without a buff removes the lock but does not grant a refund.
  mira.awakenCharge = TRUE_AWAKENING.maxCharge
  awakenStartCinematic(mira)
  assert.equal(awakenCancelCinematic(mira), true)
  assert.equal(mira.awakenCharge, 0)
  assert.equal(mira.awakenInputLock, 0)
})

test('gamepad parity: P1 and P2 share movement, attack, dash, interact, shift and Awaken', () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const pad = (pressed, axes = [1, 0]) => ({
    connected: true,
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) }))
  })
  const pads = [pad([0, 1, 2, 3, 4]), pad([0, 1, 2, 3, 4])]
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => pads },
    configurable: true
  })
  try {
    releaseAll()
    clearEdges()
    let [p1, p2] = readIntents(2)
    for (const [label, it] of [['P1', p1], ['P2', p2]]) {
      assert.equal(it.mx, 1, label + ' move X')
      assert.equal(it.my, 0, label + ' move Y')
      assert.equal(it.attack, true, label + ' attack')
      assert.equal(it.dash, true, label + ' dash')
      assert.equal(it.interact, true, label + ' interact edge')
      assert.equal(it.interactHeld, true, label + ' interact hold')
      assert.equal(it.shift, true, label + ' world shift')
      assert.equal(it.awaken, true, label + ' Awaken')
    }
    ;[p1, p2] = readIntents(2)
    assert.equal(p1.dash, false, 'holding dash is edge-triggered')
    assert.equal(p2.dash, false)
    assert.equal(p1.interact, false)
    assert.equal(p2.interact, false)
    assert.equal(p1.shift, false)
    assert.equal(p2.shift, false)
    assert.equal(p1.awaken, false)
    assert.equal(p2.awaken, false)
    assert.equal(p1.attack, true, 'attack stays held')
    assert.equal(p2.attack, true)

    // Release everything, then LT (6) triggers Awaken on P2 only.
    pads[0] = pad([], [0, 0])
    pads[1] = pad([], [0, 0])
    readIntents(2)
    pads[1] = pad([6], [0, 0])
    ;[p1, p2] = readIntents(2)
    assert.equal(p2.awaken, true, 'P2 LT Awaken')
    assert.equal(p1.awaken, false)
  } finally {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc)
    releaseAll()
    clearEdges()
  }
})
