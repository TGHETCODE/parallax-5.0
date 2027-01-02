/* PARALLAX 5.3 — balance and accessibility baseline tests.
   These pin current tuning and reduced-effects behaviour as evidence.
   No balance numbers are changed in 5.3; recommendations go to 5.4. */

import test from 'node:test'
import assert from 'node:assert/strict'

import { settings } from '../src/settings.js'
import { fx, resetFx, shake, stopHit, flash } from '../src/fx.js'
import { cb, makeEnemy } from '../src/combat.js'
import { drawTelegraphs } from '../src/entities.js'
import { TRUE_AWAKENING, JAILER_EXECUTION } from '../src/ascension.js'
import { JAILER } from '../src/jailer.js'

test('balance baseline: Awaken charge rate, buff window and Warden baseline', () => {
  assert.equal(TRUE_AWAKENING.maxCharge, 100)
  assert.equal(TRUE_AWAKENING.chargePerHit, 8)
  assert.equal(TRUE_AWAKENING.chargePerKill, 14)
  assert.equal(Math.ceil(TRUE_AWAKENING.maxCharge / TRUE_AWAKENING.chargePerHit), 13, '13 clean hits fill Awaken')
  assert.equal(TRUE_AWAKENING.cinematicFrames, 78)
  assert.equal(TRUE_AWAKENING.buffFrames, 540, '9 seconds of buff at 60 Hz')
  assert.equal(TRUE_AWAKENING.swingMul, 1.3)

  // Warden HP scales by the co-op multiplier (1.7x).
  const soloWarden = makeEnemy({ id: 'audit_w_solo', type: 'warden', x: 0, y: 0, world: 0 })
  assert.equal(soloWarden.maxHp, 900)
  const prevCoop = cb.coop
  try {
    cb.coop = true
    const coopWarden = makeEnemy({ id: 'audit_w_coop', type: 'warden', x: 0, y: 0, world: 0 })
    assert.equal(coopWarden.maxHp, 1530)
  } finally {
    cb.coop = prevCoop
  }

  // Jailer execution presentation stays fixed at 131 frames (2.18 s at 60 Hz).
  assert.equal(JAILER_EXECUTION.total, 131)
  assert.equal(JAILER.prison.maxUses, 2)
  assert.equal(JAILER.prison.firstDelay, 300)
})

test('accessibility: reduced-effects mode lowers shake, flash and hit-stop', () => {
  const prev = settings.fx
  try {
    settings.fx = 'high'
    resetFx()
    shake(10)
    stopHit(5)
    flash('#ffffff', 0.4)
    const normal = { shake: fx.shake, hitStop: fx.hitStop, flash: fx.flash }

    resetFx()
    settings.fx = 'low'
    shake(10)
    stopHit(5)
    flash('#ffffff', 0.4)
    const low = { shake: fx.shake, hitStop: fx.hitStop, flash: fx.flash }

    assert.ok(low.shake < normal.shake, 'low fx reduces screen shake')
    assert.equal(Math.round(low.shake * 100), Math.round(normal.shake * 35))
    assert.ok(low.flash < normal.flash, 'low fx reduces full-screen flash')
    assert.equal(Math.round(low.flash * 100), Math.round(normal.flash * 40))
    assert.ok(low.hitStop < normal.hitStop, 'low fx shortens hit-stop')
    assert.equal(low.hitStop, 3)
  } finally {
    settings.fx = prev
    resetFx()
  }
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
      return (...args) => ops.push([p, ...args])
    },
    set(t, p, v) {
      state[p] = v
      return true
    }
  })
  return ctx
}

test('accessibility: combat telegraphs carry shape cues beyond colour', () => {
  const e = makeEnemy({ id: 'audit_tel', type: 'warden', x: 100, y: 100, world: 0 })
  e.tels = []
  e.tel = null

  // Line telegraph: filled lane plus a separate arrowhead shape.
  let ctx = recordingCtx()
  e.tel = { kind: 'line', ang: 0, len: 100, w: 24 }
  drawTelegraphs(ctx, [e], 100)
  let names = ctx.ops.map(o => o[0])
  assert.ok(names.includes('fillRect'), 'line lane is a filled rectangle')
  assert.ok(names.includes('moveTo') && names.includes('lineTo'), 'line lane has an arrowhead path')
  assert.ok(names.includes('fill'), 'arrowhead is filled')

  // Circle telegraph: outer edge plus an inner progress ring.
  ctx = recordingCtx()
  e.tel = { kind: 'circle', x: 100, y: 100, r: 60, t: 10, max: 40 }
  drawTelegraphs(ctx, [e], 100)
  const arcs = ctx.ops.filter(o => o[0] === 'arc')
  assert.ok(arcs.length >= 2, 'circle telegraph draws edge and progress rings')
  assert.ok(ctx.ops.some(o => o[0] === 'stroke'), 'circle rings are stroked')

  // Rush telegraph: repeated chevron strokes instead of colour only.
  ctx = recordingCtx()
  e.tel = { kind: 'rush', x: 100, y: 100, ang: 0, len: 100, w: 24, t: 10, max: 30 }
  drawTelegraphs(ctx, [e], 100)
  assert.ok(ctx.ops.filter(o => o[0] === 'lineTo').length >= 3, 'rush lane has chevron progress markers')

  // Chain and Void Slash telegraphs: ring/crack and cone arc geometry.
  ctx = recordingCtx()
  e.tel = { kind: 'chain', x: 100, y: 100, r: 42, t: 10, max: 44 }
  drawTelegraphs(ctx, [e], 100)
  assert.ok(ctx.ops.filter(o => o[0] === 'arc').length >= 2, 'chain warning has ring geometry')
  assert.ok(ctx.ops.some(o => o[0] === 'lineTo'), 'chain warning has ground cracks')

  ctx = recordingCtx()
  e.tel = { kind: 'voidslash', x: 100, y: 100, ang: 0, len: 140, span: 1.1, t: 10, max: 30 }
  drawTelegraphs(ctx, [e], 100)
  assert.ok(ctx.ops.some(o => o[0] === 'arc'), 'void slash warning has cone arc geometry')
})
