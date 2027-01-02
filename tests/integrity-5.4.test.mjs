/* PARALLAX 5.4 — gameplay integrity, HUD and accessibility unit tests.
   Covers rift save/load, Warden fight snapshot save/load, co-op split
   sanitising, revive HUD feedback and colour-blind / reduced-flash options. */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  game,
  gameState,
  resetRun,
  normalizeState,
  serializeState
} from '../src/state.js'
import { levels } from '../src/levels.js'
import { setWorldRuntime } from '../src/world.js'
import { cb, initCombat, makeEnemy } from '../src/combat.js'
import { rift, initRift, syncRiftToGame } from '../src/puzzles.js'
import { sanitizeRiftState, requiredRiftFlags } from '../src/progression.js'
import {
  readBossRuntime,
  applyBossRuntime,
  normalizeBossRuntime
} from '../src/bossRuntime.js'
import {
  hudSignature,
  hudPanelText,
  hudChargePct,
  hudDashPct,
  hudHpWidth
} from '../src/playerHud.js'
import { settings, t } from '../src/settings.js'
import { fx, resetFx, shake, flash } from '../src/fx.js'
import { drawTelegraphs } from '../src/entities.js'
import {
  COLOR_PALETTES,
  shakeFactor,
  flashFactor,
  rgba
} from '../src/accessibility.js'
import { TRUE_AWAKENING } from '../src/ascension.js'
import { HARDCORE } from '../src/hardcore.js'

function arena() {
  game.world = 0
  game.flags.gateOpen = false
  game.flags.hc = false
  setWorldRuntime({ worlds: [{}, {}], redBlocks: [], barriers: [], gate: null })
}

test('rift save/load keeps live positions, HP and split mode through serialize', () => {
  const lv = levels.find(l => l.kind === 'rift' && l.sectorId === 'sector-02')
  resetRun(gameState)
  try {
    game.coop = true
    initRift(lv, { coop: true, restore: false })
    const [p1, p2] = rift.players
    const s0 = lv.rift.starts[0]
    const s1 = lv.rift.starts[1]
    p1.x = s0.x + 16
    p1.y = s0.y
    p1.hp = 62
    p2.x = s1.x + 14
    p2.y = s1.y
    p2.hp = 47

    syncRiftToGame()
    const saved = normalizeState(JSON.parse(JSON.stringify(serializeState(gameState))))
    assert.equal(saved.progress.coop, true)
    assert.equal(saved.progress.riftMode, 'split')
    assert.equal(saved.runtime.positions.p1.x, s0.x + 16)
    assert.equal(saved.runtime.positions.p1.y, s0.y)
    assert.equal(saved.runtime.positions.p2.x, s1.x + 14)
    assert.deepEqual(saved.runtime.hp, [62, 47])

    // Restore into a clean live state and re-enter the rift room.
    resetRun(gameState)
    Object.assign(gameState, saved)
    initRift(lv, { coop: game.coop, restore: true })
    assert.equal(rift.mode, 'split')
    assert.equal(rift.players.length, 2)
    assert.equal(rift.players[0].wi, 0)
    assert.equal(rift.players[1].wi, 1)
    assert.equal(rift.players[0].x, s0.x + 16)
    assert.equal(rift.players[0].y, s0.y)
    assert.equal(rift.players[1].x, s1.x + 14)
    assert.equal(rift.players[0].hp, 62)
    assert.equal(rift.players[1].hp, 47)
    assert.equal(game.riftMode, 'split')
  } finally {
    resetRun(gameState)
  }
})

test('rift sanitizer uses the real co-op flag and clears a premature done flag', () => {
  const lv = levels.find(l => l.kind === 'rift' && l.sectorId === 'sector-02')
  const room = lv.rift
  const exit = { x: room.exit.x + room.exit.w / 2, y: room.exit.y + room.exit.h / 2 }
  const start = { x: room.starts[1].x, y: room.starts[1].y }

  const coop = normalizeState({
    progress: { chapter: 1, sectorId: 'sector-02', coop: true, riftMode: 'split' },
    flags: Object.fromEntries(requiredRiftFlags(lv).map(f => [f, true])),
    runtime: {
      collected: true,
      won: true,
      positions: { p1: exit, p2: start }
    }
  })
  coop.flags['rift_sector-02_core'] = true
  coop.flags['rift_sector-02_done'] = true
  sanitizeRiftState(coop, lv)
  assert.equal(coop.progress.coop, true)
  assert.equal(coop.flags['rift_sector-02_done'], undefined, 'P2 not on exit pad clears done')
  assert.equal(coop.runtime.won, false, 'co-op win requires both players on the exit pad')

  const solo = normalizeState({
    progress: { chapter: 1, sectorId: 'sector-02', coop: false, riftMode: 'shared' },
    flags: Object.fromEntries(requiredRiftFlags(lv).map(f => [f, true])),
    runtime: {
      collected: true,
      won: true,
      positions: { p1: exit, p2: start }
    }
  })
  solo.flags['rift_sector-02_core'] = true
  solo.flags['rift_sector-02_done'] = true
  sanitizeRiftState(solo, lv)
  assert.equal(solo.flags['rift_sector-02_done'], true, 'solo only needs P1 on the exit pad')
  assert.equal(solo.runtime.won, true)
})

test('Warden fight snapshot round-trips HP, armor, form, phase and jailer execution', () => {
  const boss = makeEnemy({ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 })
  boss.hp = 310
  boss.phase = 4
  boss.transformed = true
  boss.formScale = 1.4
  boss.armorMax = 200
  boss.armor = 75
  boss.armorBroken = false
  boss.enrage = true
  boss.flags.prisonUsed = true

  const snap = readBossRuntime(boss)
  assert.equal(snap.id, 'boss_warden')
  assert.equal(snap.hp, 310)
  assert.equal(snap.phase, 4)
  assert.equal(snap.armor, 75)
  assert.equal(snap.formScale, 1.4)
  assert.equal(snap.enrage, true)
  assert.equal(snap.flags.prisonUsed, true)

  const saved = normalizeState({ runtime: { boss: snap } })
  assert.deepEqual(saved.runtime.boss, snap)

  const restarted = makeEnemy({ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 })
  restarted.hp = 900
  restarted.maxHp = 900
  applyBossRuntime(restarted, saved.runtime.boss)
  assert.equal(restarted.hp, 310)
  assert.equal(restarted.phase, 4)
  assert.equal(restarted.transformed, true)
  assert.equal(restarted.formScale, 1.4)
  assert.equal(restarted.armor, 75)
  assert.equal(restarted.armorMax, 200)
  assert.equal(restarted.enrage, true)
  assert.equal(restarted.flags.prisonUsed, true)

  // Mid-Jailer Execution snapshot resumes the cinematic instead of a full HP boss.
  const executing = makeEnemy({ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 })
  executing.hp = 0
  executing.jailerExecution = 42
  const execSnap = readBossRuntime(executing)
  const resumed = makeEnemy({ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 })
  applyBossRuntime(resumed, execSnap)
  assert.equal(resumed.hp, 0)
  assert.equal(resumed.jailerExecution, 42)
  assert.equal(resumed.state, 'exec')
  assert.equal(resumed.invuln, true)

  // A defeated boss is not persisted; the story flag owns that victory.
  assert.equal(readBossRuntime({ ...boss, dead: true }), null)
  // Older saves without a boss snapshot normalize to null.
  assert.equal(normalizeState({ runtime: {} }).runtime.boss, null)
  assert.equal(normalizeBossRuntime({ id: '', type: 'warden' }), null)
  assert.equal(normalizeBossRuntime({ id: 'x', type: 'warden', hp: 99999, maxHp: 100 }).hp, 100)
})

test('combat restore keeps both players and a saved boss together', () => {
  resetRun(gameState)
  try {
    arena()
    game.coop = true
    game.hp = [55, 0]
    game.player = { x: 130, y: 300 }
    game.p2 = { x: 150, y: 300 }
    gameState.runtime.players.p2 = { downed: true, reviveP: 24 }
    gameState.runtime.boss = {
      id: 'boss_warden',
      type: 'warden',
      hp: 333,
      maxHp: 1530,
      x: 500,
      y: 300,
      world: 0,
      phase: 3,
      transformed: false,
      formScale: 1,
      armor: 0,
      armorMax: 0
    }
    initCombat({
      coop: true,
      positions: [game.player, game.p2],
      hp: [game.hp[0], game.hp[1]],
      enemies: [{ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 }]
    })
    applyBossRuntime(cb.boss, gameState.runtime.boss)
    assert.equal(cb.players.length, 2)
    assert.equal(cb.players[0].hp, 55)
    assert.equal(cb.players[1].hp, 0)
    assert.equal(cb.boss.hp, 333)
    assert.equal(cb.boss.phase, 3)
  } finally {
    resetRun(gameState)
  }
})

test('HUD helpers refresh revive progress and compute readable metrics', () => {
  const down = { hp: 0, maxHp: 100, downed: true, reviveP: 0, lost: false }
  const reviving = { ...down, reviveP: 36 }
  assert.notEqual(hudSignature([down]), hudSignature([reviving]), 'revive progress refreshes the panel')

  const prevLang = settings.lang
  try {
    settings.lang = 'en'
    assert.equal(hudPanelText(down, t), 'DOWN')
    assert.equal(hudPanelText(reviving, t), 'REVIVE 50%')
    settings.lang = 'vi'
    assert.equal(hudPanelText(reviving, t), 'HỒI SINH 50%')
  } finally {
    settings.lang = prevLang
  }

  assert.equal(hudChargePct({ awakenCharge: 50 }), 50)
  assert.equal(hudChargePct({ awakenCharge: 999 }), 100)
  assert.equal(hudChargePct({}), 0)
  assert.equal(hudDashPct({ dashCd: 0 }), 100)
  assert.equal(hudDashPct({ dashCd: 28 }), 50)
  assert.equal(hudHpWidth({ hp: 70, maxHp: 100 }), '70%')
})

function recordingCtx() {
  const ops = []
  const state = { globalAlpha: 1, lineWidth: 1, fillStyle: '#000', strokeStyle: '#000' }
  const target = {
    ops,
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 10 })
  }
  const ctx = new Proxy(target, {
    get(t, p) {
      if (p in t) return t[p]
      if (p in state) return state[p]
      return (...args) => ops.push([p, state.fillStyle, state.strokeStyle, ...args])
    },
    set(t, p, v) {
      state[p] = v
      return true
    }
  })
  return ctx
}

test('accessibility palette changes telegraph colours, not gameplay numbers', () => {
  const prev = { palette: settings.palette, shake: settings.shake, flash: settings.flash, fx: settings.fx }
  try {
    const e = makeEnemy({ id: 'a11y_tel', type: 'warden', x: 100, y: 100, world: 0 })
    e.tels = []
    e.tel = { kind: 'line', ang: 0, len: 100, w: 24 }

    settings.palette = 'default'
    let ctx = recordingCtx()
    drawTelegraphs(ctx, [e], 100)
    const defaultOps = JSON.stringify(ctx.ops)

    settings.palette = 'colorblind'
    ctx = recordingCtx()
    drawTelegraphs(ctx, [e], 100)
    const cbOps = JSON.stringify(ctx.ops)

    assert.notEqual(defaultOps, cbOps, 'colour-blind palette draws different telegraph colours')
    assert.ok(defaultOps.includes('rgba(255,82,104'), 'default uses the red danger colour')
    assert.ok(cbOps.includes('rgba(255,176,0'), 'colour-blind mode uses the orange danger colour')
    assert.equal(COLOR_PALETTES.colorblind.danger, '#ffb000')
    assert.equal(rgba('#ffb000', 0.5), 'rgba(255,176,0,0.5)')

    // Shake / flash options are visual only.
    settings.shake = 'off'
    settings.flash = 'off'
    resetFx()
    shake(20)
    flash('#ffffff', 0.6)
    assert.equal(fx.shake, 0)
    assert.equal(fx.flash, 0)
    assert.equal(shakeFactor({ shake: 'low' }), 0.35)
    assert.equal(flashFactor({ flash: 'low' }), 0.2)
    assert.equal(shakeFactor({ shake: 'full', fx: 'low' }), 0.35)
    assert.equal(flashFactor({ flash: 'full', fx: 'low' }), 0.4)

    assert.equal(TRUE_AWAKENING.chargePerHit, 8, 'Awaken damage rules unchanged')
    assert.equal(TRUE_AWAKENING.chargePerKill, 14)
    assert.equal(HARDCORE.enemyDmg, 1.22, 'Hardcore damage rules unchanged')
  } finally {
    settings.palette = prev.palette
    settings.shake = prev.shake
    settings.flash = prev.flash
    settings.fx = prev.fx
    resetFx()
  }
})
