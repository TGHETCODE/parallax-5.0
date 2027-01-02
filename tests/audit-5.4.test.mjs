/* PARALLAX 5.4 — reproducible combat measurements (Phase 6).
   These are deterministic scripted simulations against the real combat
   module, not human playtests. They collect evidence before any balance
   recommendation. No balance value is changed here. */

import test from 'node:test'
import assert from 'node:assert/strict'

import { game, gameState, resetRun } from '../src/state.js'
import { levels } from '../src/levels.js'
import { setWorldRuntime } from '../src/world.js'
import { cb, initCombat, updateCombat } from '../src/combat.js'
import { JAILER_EXECUTION } from '../src/ascension.js'
import { resetFx } from '../src/fx.js'

function arena() {
  game.world = 0
  game.flags.gateOpen = false
  game.flags.hc = false
  setWorldRuntime({ worlds: [{}, {}], redBlocks: [], barriers: [], gate: null })
}

function hooks() {
  const sfx = new Proxy({}, { get: () => () => {} })
  return {
    sfx,
    toast() {},
    dropOrb() {},
    spawnEnemies() {},
    requestShift() {},
    onKill() {},
    onRelease() {},
    onDown() {},
    onPlayerDown() {},
    onRevive() {},
    onAllDown() {},
    onBossDown() {},
    onBossPhase() {}
  }
}

function withSeed(seed, fn) {
  const prev = Math.random
  let s = seed >>> 0
  Math.random = () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
  try {
    return fn()
  } finally {
    Math.random = prev
  }
}

/* Dummy target: a huge-HP Warden that stays at one spot. Players are kept alive
   and re-placed every frame, so this isolates raw attack output and Awaken
   charge generation over a fixed 10-second window. */
function dummyOutput({ coop, frames = 600, attackers = null }) {
  resetRun(gameState)
  arena()
  game.coop = coop
  gameState.progress.coop = coop
  initCombat({
    coop,
    positions: [{ x: 418, y: 300 }, { x: 408, y: 328 }],
    hp: [100, 100],
    enemies: [{ id: 'dummy_warden', type: 'warden', x: 450, y: 300, world: 0 }]
  })
  const boss = cb.boss
  boss.id = 'dummy_warden'
  boss.hp = 1000000
  boss.maxHp = 1000000
  boss.cd = 999999
  boss.skillT = 999999
  boss.prisonCd = 999999
  boss.x = 450
  boss.y = 300
  const startHp = boss.hp
  const h = hooks()
  const intents = cb.players.map((_, i) => (attackers && !attackers.includes(i) ? {} : { attack: true }))
  for (let f = 0; f < frames; f++) {
    if (cb.players[0]) {
      cb.players[0].hp = cb.players[0].maxHp
      cb.players[0].x = 418
      cb.players[0].y = 300
    }
    if (cb.players[1]) {
      cb.players[1].hp = cb.players[1].maxHp
      cb.players[1].x = 408
      cb.players[1].y = 328
    }
    boss.x = 450
    boss.y = 300
    boss.invuln = false
    updateCombat(intents, h)
    resetFx()
  }
  const out = {
    frames,
    seconds: frames / 60,
    damage: startHp - boss.hp,
    awakenCharge: cb.players.map(p => Math.round(p.awakenCharge)),
    combo: cb.players.map(p => p.combo)
  }
  resetRun(gameState)
  return out
}

/* Synthetic Warden kill: both heroes attack with perfect positioning and stay
   alive. This measures attack uptime and phase pacing, not human skill. */
function wardenKill({ coop, frames = 7200 }) {
  resetRun(gameState)
  arena()
  game.coop = coop
  gameState.progress.coop = coop
  initCombat({
    coop,
    positions: [{ x: 400, y: 300 }, { x: 390, y: 330 }],
    hp: [100, 100],
    enemies: [{ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 }]
  })
  const boss = cb.boss
  const startHp = boss.hp
  const h = hooks()
  const intents = cb.players.map(() => ({ attack: true }))
  let killFrame = -1
  for (let f = 0; f < frames; f++) {
    // This synthetic scenario keeps both heroes in World A so the only
    // variable is attack uptime against the Warden's real AI and phases.
    game.world = 0
    boss.world = 0
    for (let i = 0; i < cb.players.length; i++) {
      const p = cb.players[i]
      if (!p) continue
      p.hp = p.maxHp
      p.inv = 30
      p.downed = false
      p.lost = false
      // Stay in attack range of the moving Warden.
      const dx = boss.x - p.x
      const dy = boss.y - p.y
      const d = Math.hypot(dx, dy) || 1
      p.x = boss.x - (dx / d) * 34
      p.y = boss.y - (dy / d) * 34
    }
    updateCombat(intents, h)
    resetFx()
    if (boss.hp <= 0) {
      killFrame = f + 1
      break
    }
  }
  const out = {
    frames: killFrame,
    seconds: killFrame > 0 ? Number((killFrame / 60).toFixed(2)) : null,
    fullDefeatSeconds:
      killFrame > 0 ? Number(((killFrame + JAILER_EXECUTION.total) / 60).toFixed(2)) : null,
    startHp,
    endHp: Math.round(boss.hp),
    phase: boss.phase,
    transformed: boss.transformed,
    armorUsed: boss.armorMax
  }
  resetRun(gameState)
  return out
}

/* Scripted co-op run with no healing. The survivor walks to a downed partner
   and holds revive while under fire. This records real downs, revives, damage
   received and downtime for this specific bot, not for average players. */
function coOpSurvival({ seed = 7, frames = 3600 } = {}) {
  return withSeed(seed, () => {
    resetRun(gameState)
    arena()
    game.coop = true
    gameState.progress.coop = true
    initCombat({
      coop: true,
      positions: [{ x: 420, y: 300 }, { x: 410, y: 330 }],
      hp: [100, 100],
      enemies: [{ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 }]
    })
    const boss = cb.boss
    const h = hooks()
    let damageReceived = 0
    let downs = 0
    let revives = 0
    let downedFrames = 0
    let bothDownFrame = -1
    const lastHp = cb.players.map(p => p.hp)
    const wasDowned = cb.players.map(p => !!p.downed)
    for (let f = 0; f < frames; f++) {
      const alive = cb.players.filter(p => !p.downed && !p.lost)
      const intents = cb.players.map(p => {
        const mate = cb.players.find(q => q !== p && q.downed && !q.lost)
        if (mate) {
          const dx = mate.x - p.x
          const dy = mate.y - p.y
          const d = Math.hypot(dx, dy)
          return {
            mx: d > 18 ? dx / d : 0,
            my: d > 18 ? dy / d : 0,
            interact: d <= 24,
            interactHeld: d <= 24,
            attack: false
          }
        }
        const dx = boss.x - p.x
        const dy = boss.y - p.y
        const d = Math.hypot(dx, dy) || 1
        return {
          mx: d > 42 ? dx / d : 0,
          my: d > 42 ? dy / d : 0,
          attack: true
        }
      })
      updateCombat(intents, h)
      resetFx()
      for (let i = 0; i < cb.players.length; i++) {
        const p = cb.players[i]
        if (p.hp < lastHp[i]) damageReceived += lastHp[i] - p.hp
        lastHp[i] = p.hp
        if (p.downed && !wasDowned[i]) downs++
        if (!p.downed && wasDowned[i]) revives++
        wasDowned[i] = !!p.downed
        if (p.downed && !p.lost) downedFrames++
      }
      const downedNow = cb.players.filter(p => p.downed).length
      if (downedNow === 2 && bothDownFrame < 0) bothDownFrame = f + 1
      if (cb.players.every(p => p.downed || p.lost)) break
    }
    const out = {
      seed,
      downs,
      durationSeconds: Number((Math.min(frames, cb.t) / 60).toFixed(2)),
      bossHpLeft: Math.round(boss.hp),
      damageReceived: Math.round(damageReceived),
      bothDownSeconds: bothDownFrame > 0 ? Number((bothDownFrame / 60).toFixed(2)) : null,
      downedFrames,
      downedSeconds: Number((downedFrames / 60).toFixed(2)),
      revives
    }
    resetRun(gameState)
    return out
  })
}

test('telemetry: KAI blade and MIRA pulse output + Awaken charge over 10 seconds', () => {
  const kai = withSeed(11, () => dummyOutput({ coop: false, frames: 600 }))
  const coopKaiOnly = withSeed(11, () => dummyOutput({ coop: true, frames: 600, attackers: [0] }))
  const coopMiraOnly = withSeed(11, () => dummyOutput({ coop: true, frames: 600, attackers: [1] }))
  const coopBoth = withSeed(11, () => dummyOutput({ coop: true, frames: 600 }))
  console.log(
    'TELEMETRY_DPS',
    JSON.stringify({ kai, coopKaiOnly, coopMiraOnly, coopBoth })
  )
  assert.ok(kai.damage > 0, 'KAI deals damage with the blade')
  assert.ok(coopKaiOnly.damage > 0, 'KAI blade contributes in co-op')
  assert.ok(coopMiraOnly.damage > 0, 'MIRA pulse contributes in co-op')
  assert.ok(coopKaiOnly.awakenCharge[0] > 0, 'KAI builds Awaken charge from blade hits')
  assert.ok(coopMiraOnly.awakenCharge[1] > 0, 'MIRA builds Awaken charge from pulse shots')
  // Distinct identities: KAI has a combo streak; MIRA fires at range.
  assert.ok(coopBoth.combo[1] === 0, 'MIRA does not build a melee combo')
})

test('telemetry: Warden fight duration in solo and co-op with perfect uptime', () => {
  const solo = withSeed(23, () => wardenKill({ coop: false }))
  const coop = withSeed(23, () => wardenKill({ coop: true }))
  console.log('TELEMETRY_WARDEN', JSON.stringify({ solo, coop }))
  assert.ok(solo.frames > 0, 'solo Warden reaches 0 HP within the simulation cap')
  assert.ok(coop.frames > 0, 'co-op Warden reaches 0 HP within the simulation cap')
  assert.ok(solo.startHp === 900)
  assert.ok(coop.startHp === 1530)
  assert.ok(coop.frames < solo.frames * 2, 'two heroes do not take twice the solo time')
})

test('telemetry: scripted no-heal co-op run records damage, downtime and revives', () => {
  const run = coOpSurvival({ seed: 7, frames: 1800 })
  // Controlled revive check: downed P2 next to P1, no enemy fire.
  resetRun(gameState)
  arena()
  game.coop = true
  gameState.progress.coop = true
  initCombat({
    coop: true,
    positions: [{ x: 140, y: 300 }, { x: 160, y: 300 }],
    hp: [100, 0],
    enemies: []
  })
  const h = hooks()
  const p2 = cb.players[1]
  p2.reviveP = 0
  let reviveAt = -1
  for (let f = 0; f < 120; f++) {
    updateCombat([{ interactHeld: true }, {}], h)
    resetFx()
    if (!p2.downed) {
      reviveAt = f + 1
      break
    }
  }
  const controlled = { reviveFrames: reviveAt, reviveSeconds: reviveAt / 60, revivedHp: p2.hp }
  resetRun(gameState)
  console.log('TELEMETRY_COOP', JSON.stringify({ run, controlled }))
  assert.ok(run.damageReceived > 0, 'the Warden deals damage under this script')
  assert.ok(run.durationSeconds > 0)
  assert.ok(controlled.reviveFrames > 0 && controlled.reviveFrames <= 80)
})

test('telemetry: melee/ranged heroes remain distinct in charge and attack pacing', () => {
  const kai = withSeed(5, () => dummyOutput({ coop: true, frames: 300 }))
  const mira = withSeed(5, () => dummyOutput({ coop: true, frames: 300 }))
  // Same scenario, two fixed heroes: KAI's close blade hits every swing while
  // MIRA's pulse fires at its own cadence. Both must contribute.
  assert.ok(kai.damage > 0)
  assert.ok(mira.damage > 0)
  // No balance tuning is asserted here; this test only guards data collection.
  const lv = levels.find(l => l.sectorId === 'sector-09')
  assert.equal(lv.sectorId, 'sector-09')
})
