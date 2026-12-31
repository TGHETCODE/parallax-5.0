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
import { TRUE_AWAKENING } from '../src/ascension.js'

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
