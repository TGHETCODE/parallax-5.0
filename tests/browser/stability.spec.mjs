/* Browser-level regression tests for timer, restart, Awaken and save races.
   Run with: npm run test:browser (needs Playwright Chromium). */

import { test, expect } from '@playwright/test'

async function boot(page) {
  await page.goto('/')
  await page.waitForFunction(() => !!window.__PARALLAX__, null, { timeout: 15000 })
}

async function setupWardenKill(page) {
  return page.evaluate(() => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.loadLevel(8, { announce: false })
    P.game.gateOpen = true
    P.game.flags.seal1 = true
    P.game.flags.seal2 = true
    P.game.flags.seal3 = true
    P.spawnEnemies([{ id: 'boss_warden', type: 'warden', x: 500, y: 300, world: 0 }])
    P.cb.enemies = P.cb.enemies.filter(e => e === P.cb.boss)
    const boss = P.cb.boss
    boss.invuln = false
    boss.armor = 0
    boss.hp = 1
    const hooks = { sfx: new Proxy({}, { get: () => () => {} }) }
    P.damageEnemy(boss, 9999, 0, 0, hooks)
    P.tick(200)
    return {
      dead: boss.dead,
      jailerDone: boss.jailerDone,
      ds: P.ds.isOpen(),
      cardHidden: document.querySelector('#jailer-continue-card').classList.contains('hidden'),
      players: P.cb.players.length,
      sector: P.level.sectorId
    }
  })
}

test('restart during the Warden victory hold cancels stale outro/card and jailer reveal', async ({ page }) => {
  await boot(page)
  const before = await setupWardenKill(page)
  expect(before.dead).toBe(true)
  expect(before.jailerDone).toBe(true)
  expect(before.ds).toBe(false)
  expect(before.cardHidden).toBe(true)
  expect(before.players).toBe(2)
  expect(before.sector).toBe('sector-09')

  // Press R in the same JS task, before the victory reveal rAF can run.
  await page.evaluate(() => window.__PARALLAX__.key('r'))
  await page.waitForTimeout(5000)

  const after = await page.evaluate(() => {
    const P = window.__PARALLAX__
    const jt = document.querySelector('#jailer-text')
    const card = document.querySelector('#jailer-continue-card')
    return {
      sector: P.level.sectorId,
      ds: P.ds.isOpen(),
      menu: P.menuOpen,
      cardHidden: card.classList.contains('hidden'),
      txtHidden: jt.classList.contains('hidden'),
      txtShow: jt.classList.contains('show'),
      txtReveal: jt.classList.contains('reveal'),
      boss: P.cb.boss?.id ?? null,
      enemies: P.cb.enemies.length,
      deadFlag: P.game.flags.dead_boss_warden ?? null,
      seal1: P.game.flags.seal1 ?? null,
      gateOpen: P.game.gateOpen,
      players: P.cb.players.map(p => ({ x: p.x, y: p.y, hp: p.hp }))
    }
  })
  expect(after.sector).toBe('sector-09')
  expect(after.ds).toBe(false)
  expect(after.menu).toBe(false)
  expect(after.cardHidden).toBe(true)
  expect(after.txtHidden).toBe(true)
  expect(after.txtShow).toBe(false)
  expect(after.txtReveal).toBe(false)
  expect(after.boss).toBeNull()
  expect(after.enemies).toBe(0)
  expect(after.deadFlag).toBeNull()
  expect(after.seal1).toBeNull()
  expect(after.gateOpen).toBe(false)
  expect(after.players).toEqual([
    { x: 90, y: 290, hp: 100 },
    { x: 90, y: 334, hp: 100 }
  ])
})

test('R on the Warden victory card closes it only; a second R restarts the sector', async ({ page }) => {
  await boot(page)
  const before = await setupWardenKill(page)
  expect(before.jailerDone).toBe(true)

  await page.waitForTimeout(4500)
  const advanced = await page.evaluate(async () => {
    const P = window.__PARALLAX__
    for (let i = 0; i < 25 && P.ds.isOpen(); i++) {
      if (document.querySelectorAll('#dialogue-choices .choice').length) P.key('2')
      else P.key(' ')
      await new Promise(r => setTimeout(r, 120))
    }
    return {
      ds: P.ds.isOpen(),
      cardHidden: document.querySelector('#jailer-continue-card').classList.contains('hidden')
    }
  })
  expect(advanced.ds).toBe(false)
  expect(advanced.cardHidden).toBe(false)

  await page.evaluate(() => window.__PARALLAX__.key('r'))
  const afterFirstR = await page.evaluate(() => {
    const P = window.__PARALLAX__
    return {
      sector: P.level.sectorId,
      cardHidden: document.querySelector('#jailer-continue-card').classList.contains('hidden'),
      deadFlag: P.game.flags.dead_boss_warden ?? null,
      bossDead: P.cb.boss?.dead ?? null,
      p1x: P.cb.players[0].x
    }
  })
  expect(afterFirstR.sector).toBe('sector-09')
  expect(afterFirstR.cardHidden).toBe(true)
  expect(afterFirstR.deadFlag).toBe(true)
  expect(afterFirstR.bossDead).toBe(true)
  expect(afterFirstR.p1x).toBe(90)

  await page.evaluate(() => window.__PARALLAX__.key('r'))
  const afterSecondR = await page.evaluate(() => {
    const P = window.__PARALLAX__
    return {
      boss: P.cb.boss?.id ?? null,
      deadFlag: P.game.flags.dead_boss_warden ?? null,
      seal1: P.game.flags.seal1 ?? null,
      gateOpen: P.game.gateOpen
    }
  })
  expect(afterSecondR.boss).toBeNull()
  expect(afterSecondR.deadFlag).toBeNull()
  expect(afterSecondR.seal1).toBeNull()
  expect(afterSecondR.gateOpen).toBe(false)
})

test('P2 downed mid-Awaken cancels the cinematic, refunds charge and can revive/retrigger', async ({ page }) => {
  await boot(page)
  const result = await page.evaluate(async () => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.loadLevel(0, { announce: false })
    P.cb.enemies.length = 0
    P.cb.bullets.length = 0
    const { hurtPlayer } = await import('/src/combat.js')
    const [p1, p2] = P.cb.players
    p1.x = 130
    p1.y = 300
    p2.x = 150
    p2.y = 300
    p2.inv = 0
    p2.awakenCharge = 100

    P.key("'")
    P.tick(15)
    P.keyUp("'")
    const mid = { cin: p2.awakenCinematic, cf: p2.awakenCinematicFrame, lock: p2.awakenInputLock, charge: p2.awakenCharge }

    const hooks = { sfx: new Proxy({}, { get: () => () => {} }), onPlayerDown: () => {} }
    hurtPlayer(p2, 999, 0, 0, hooks)
    // hurtPlayer starts 3 frames of hit-stop; the cancel runs on the first live step.
    P.tick(4)
    const cancelled = {
      downed: p2.downed,
      cin: p2.awakenCinematic,
      cf: p2.awakenCinematicFrame,
      lock: p2.awakenInputLock,
      active: p2.awakenActive,
      charge: p2.awakenCharge
    }

    // P1 holds interact next to P2 to revive.
    P.key('f')
    P.tick(80)
    P.keyUp('f')
    const revived = { downed: p2.downed, hp: p2.hp, charge: p2.awakenCharge }

    P.key("'")
    P.tick(1)
    P.keyUp("'")
    const retriggered = { cin: p2.awakenCinematic, lock: p2.awakenInputLock }
    P.tick(80)
    const final = { cin: p2.awakenCinematic, active: p2.awakenActive }
    return { mid, cancelled, revived, retriggered, final }
  })

  expect(result.mid.cin).toBe(true)
  expect(result.mid.charge).toBe(0)
  expect(result.cancelled.downed).toBe(true)
  expect(result.cancelled.cin).toBe(false)
  expect(result.cancelled.cf).toBe(0)
  expect(result.cancelled.lock).toBe(0)
  expect(result.cancelled.active).toBe(false)
  expect(result.cancelled.charge).toBe(100)
  expect(result.revived.downed).toBe(false)
  expect(result.revived.hp).toBeGreaterThan(0)
  expect(result.revived.charge).toBe(100)
  expect(result.retriggered.cin).toBe(true)
  expect(result.final.cin).toBe(false)
  expect(result.final.active).toBe(true)
})

test('P2 Awaken lock pauses under hit-stop and dialogue, then resumes', async ({ page }) => {
  await boot(page)
  const result = await page.evaluate(async () => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.loadLevel(0, { announce: false })
    P.cb.enemies.length = 0
    P.cb.bullets.length = 0
    const { hurtPlayer } = await import('/src/combat.js')
    const p2 = P.cb.players[1]
    p2.x = 150
    p2.y = 300
    p2.inv = 0
    p2.awakenCharge = 100
    P.key("'")
    P.tick(1)
    P.keyUp("'")
    P.tick(10)
    const started = { cf: p2.awakenCinematicFrame, lock: p2.awakenInputLock }

    const hooks = { sfx: new Proxy({}, { get: () => () => {} }), onPlayerDown: () => {} }
    hurtPlayer(p2, 5, 0, 0, hooks)
    P.tick(3)
    const duringHitStop = { cf: p2.awakenCinematicFrame, lock: p2.awakenInputLock, hp: p2.hp }
    P.tick(1)
    const afterHitStop = { cf: p2.awakenCinematicFrame, lock: p2.awakenInputLock }

    P.ds.start('ch1_voice', () => {})
    P.tick(10)
    const duringDialogue = { cf: p2.awakenCinematicFrame, lock: p2.awakenInputLock, ds: P.ds.isOpen() }
    P.ds.close()
    P.tick(1)
    const afterDialogue = { cf: p2.awakenCinematicFrame, lock: p2.awakenInputLock, ds: P.ds.isOpen() }
    return { started, duringHitStop, afterHitStop, duringDialogue, afterDialogue }
  })

  expect(result.started.cf).toBe(10)
  expect(result.duringHitStop.cf).toBe(10)
  expect(result.duringHitStop.lock).toBe(result.started.lock)
  expect(result.duringHitStop.hp).toBe(95)
  expect(result.afterHitStop.cf).toBe(11)
  expect(result.afterHitStop.lock).toBe(result.started.lock - 1)
  expect(result.duringDialogue.ds).toBe(true)
  expect(result.duringDialogue.cf).toBe(11)
  expect(result.duringDialogue.lock).toBe(result.afterHitStop.lock)
  expect(result.afterDialogue.ds).toBe(false)
  expect(result.afterDialogue.cf).toBe(12)
  expect(result.afterDialogue.lock).toBe(result.afterHitStop.lock - 1)
})

test('co-op save/load restores both players, positions and HP through continueFromSave', async ({ page }) => {
  await boot(page)
  const result = await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.loadLevel(0, { announce: false })
    P.cb.enemies.length = 0
    P.cb.bullets.length = 0
    const [p1, p2] = P.cb.players
    p1.x = 111
    p1.y = 222
    p1.hp = 80
    p2.x = 133
    p2.y = 244
    p2.hp = 65
    P.tick(1)
    const saved = P.saveGame({ notify: false, force: true })

    // Change live state, then load the save again.
    p1.x = 300
    p2.x = 500
    p2.hp = 10
    P.tick(1)
    const loaded = P.continueFromSave({ notify: false })
    return {
      saved,
      loaded,
      coop: P.game.coop,
      sector: P.level.sectorId,
      players: P.cb.players.map(p => ({ id: p.id, x: p.x, y: p.y, hp: p.hp }))
    }
  })

  expect(result.saved).toBe(true)
  expect(result.loaded).toBe(true)
  expect(result.coop).toBe(true)
  expect(result.sector).toBe('sector-01')
  expect(result.players).toEqual([
    { id: 0, x: 111, y: 222, hp: 80 },
    { id: 1, x: 133, y: 244, hp: 65 }
  ])
})
