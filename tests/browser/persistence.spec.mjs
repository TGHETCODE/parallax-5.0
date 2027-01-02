/* Browser regression tests for PARALLAX 5.3 co-op save/load persistence.
   Run with: npm run test:browser */

import { test, expect } from '@playwright/test'

async function boot(page) {
  await page.goto('/')
  await page.waitForFunction(() => !!window.__PARALLAX__, null, { timeout: 15000 })
}

async function startCoopLevel0(page) {
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.loadLevel(0, { announce: false })
    P.cb.enemies.length = 0
    P.cb.bullets.length = 0
  })
}

test('legacy v4 save without runtime extension loads with safe runtime defaults', async ({ page }) => {
  await boot(page)
  const result = await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.hideMenu()
    const legacy = {
      version: 4,
      savedAt: Date.now(),
      state: {
        version: 4,
        progress: { chapter: 0, sectorId: 'sector-01', world: 0, coop: true, riftMode: 'shared', elapsed: 5 },
        names: { p1: 'AN', p2: 'BINH' },
        runtime: {
          positions: { p1: { x: 140, y: 310 }, p2: { x: 160, y: 330 } },
          hp: [80, 60]
        }
      }
    }
    localStorage.setItem('parallax-save-v4', JSON.stringify(legacy))
    const loaded = P.continueFromSave({ notify: false })
    return {
      loaded,
      coop: P.game.coop,
      players: P.cb.players.map(p => ({ x: p.x, y: p.y, hp: p.hp, downed: p.downed, awakenCharge: p.awakenCharge })),
      runtimePlayers: P.state.runtime.players,
      shiftCooldown: P.state.runtime.shiftCooldown
    }
  })
  expect(result.loaded).toBe(true)
  expect(result.coop).toBe(true)
  expect(result.players).toEqual([
    { x: 140, y: 310, hp: 80, downed: false, awakenCharge: 0 },
    { x: 160, y: 330, hp: 60, downed: false, awakenCharge: 0 }
  ])
  expect(result.runtimePlayers.p1.awakenActive).toBe(false)
  expect(result.runtimePlayers.p1.awakenCinematic).toBe(false)
  expect(result.runtimePlayers.p2.reviveP).toBe(0)
  expect(result.shiftCooldown).toBe(0)
})

test('save/load restores Awaken charge, active buff, dash cooldown and HP', async ({ page }) => {
  await boot(page)
  await startCoopLevel0(page)
  const result = await page.evaluate(() => {
    const P = window.__PARALLAX__
    const p2 = P.cb.players[1]
    p2.x = 150
    p2.y = 300
    p2.hp = 65
    p2.awakenCharge = 55
    p2.awakenActive = true
    p2.awakenBuffRemaining = 300
    p2.dashCd = 17

    const saved = P.saveGame({ notify: false, force: true })
    const raw = JSON.parse(localStorage.getItem('parallax-save-v4')).state.runtime

    // Scramble the live hero, then load the same save again.
    p2.awakenCharge = 0
    p2.awakenActive = false
    p2.awakenBuffRemaining = 0
    p2.dashCd = 0
    p2.hp = 20
    const loaded = P.continueFromSave({ notify: false })
    const q = P.cb.players[1]
    return {
      saved,
      loaded,
      savedRuntime: raw,
      live: {
        hp: q.hp,
        awakenCharge: q.awakenCharge,
        awakenActive: q.awakenActive,
        awakenBuffRemaining: q.awakenBuffRemaining,
        dashCd: q.dashCd,
        x: q.x,
        y: q.y
      }
    }
  })
  expect(result.saved).toBe(true)
  expect(result.loaded).toBe(true)
  expect(result.savedRuntime.players.p2.awakenCharge).toBe(55)
  expect(result.savedRuntime.players.p2.awakenActive).toBe(true)
  expect(result.savedRuntime.players.p2.awakenBuffRemaining).toBe(300)
  expect(result.savedRuntime.players.p2.dashCd).toBe(17)
  expect(result.live).toEqual({
    hp: 65,
    awakenCharge: 55,
    awakenActive: true,
    awakenBuffRemaining: 300,
    dashCd: 17,
    x: 150,
    y: 300
  })
})

test('save/load mid-Awaken cinematic resumes and finishes the transformation', async ({ page }) => {
  await boot(page)
  await startCoopLevel0(page)
  const result = await page.evaluate(() => {
    const P = window.__PARALLAX__
    const p2 = P.cb.players[1]
    p2.x = 150
    p2.y = 300
    p2.awakenCharge = 100
    P.key("'")
    P.tick(15)
    P.keyUp("'")
    const before = {
      cinematic: p2.awakenCinematic,
      frame: p2.awakenCinematicFrame,
      lock: p2.awakenInputLock,
      charge: p2.awakenCharge
    }
    const saved = P.saveGame({ notify: false, force: true })
    const savedRt = JSON.parse(localStorage.getItem('parallax-save-v4')).state.runtime.players.p2
    const loaded = P.continueFromSave({ notify: false })
    const q = P.cb.players[1]
    const restored = {
      cinematic: q.awakenCinematic,
      frame: q.awakenCinematicFrame,
      lock: q.awakenInputLock,
      charge: q.awakenCharge,
      active: q.awakenActive
    }
    P.tick(80)
    const finished = {
      cinematic: q.awakenCinematic,
      active: q.awakenActive,
      buffRemaining: q.awakenBuffRemaining
    }
    return { before, saved, savedRt, loaded, restored, finished }
  })
  expect(result.before.cinematic).toBe(true)
  expect(result.before.charge).toBe(0)
  expect(result.saved).toBe(true)
  expect(result.loaded).toBe(true)
  expect(result.savedRt.awakenCinematic).toBe(true)
  expect(result.savedRt.awakenCinematicFrame).toBe(result.before.frame)
  expect(result.savedRt.awakenInputLock).toBe(result.before.lock)
  expect(result.restored).toEqual({
    cinematic: true,
    frame: result.before.frame,
    lock: result.before.lock,
    charge: 0,
    active: false
  })
  expect(result.finished.cinematic).toBe(false)
  expect(result.finished.active).toBe(true)
  expect(result.finished.buffRemaining).toBeGreaterThan(0)
})

test('save/load keeps P2 downed with revive progress and the partner can finish the revive', async ({ page }) => {
  await boot(page)
  await startCoopLevel0(page)
  const result = await page.evaluate(async () => {
    const P = window.__PARALLAX__
    const { hurtPlayer } = await import('/src/combat.js')
    const [p1, p2] = P.cb.players
    p1.x = 130
    p1.y = 300
    p2.x = 150
    p2.y = 300
    p2.inv = 0
    const hooks = { sfx: new Proxy({}, { get: () => () => {} }), onPlayerDown: () => {} }
    hurtPlayer(p2, 999, 0, 0, hooks)
    P.tick(4)
    P.key('f')
    P.tick(12)
    P.keyUp('f')
    const before = { downed: p2.downed, reviveP: p2.reviveP, hp: p2.hp }
    const saved = P.saveGame({ notify: false, force: true })
    const savedRt = JSON.parse(localStorage.getItem('parallax-save-v4')).state.runtime
    const loaded = P.continueFromSave({ notify: false })
    P.cb.enemies.length = 0
    P.cb.bullets.length = 0
    const q = P.cb.players[1]
    const restored = {
      downed: q.downed,
      reviveP: q.reviveP,
      hp: q.hp,
      dashCd: q.dashCd
    }
    P.key('f')
    P.tick(90)
    P.keyUp('f')
    const revived = { downed: q.downed, hp: q.hp, reviveP: q.reviveP }
    return { before, saved, savedRt, loaded, restored, revived }
  })
  expect(result.before.downed).toBe(true)
  expect(result.before.reviveP).toBeGreaterThan(0)
  expect(result.saved).toBe(true)
  expect(result.savedRt.hp[1]).toBe(0)
  expect(result.savedRt.players.p2.downed).toBe(true)
  expect(result.savedRt.players.p2.reviveP).toBe(result.before.reviveP)
  expect(result.loaded).toBe(true)
  expect(result.restored).toEqual({
    downed: true,
    reviveP: result.before.reviveP,
    hp: 0,
    dashCd: 0
  })
  expect(result.revived.downed).toBe(false)
  expect(result.revived.hp).toBeGreaterThan(0)
  expect(result.revived.reviveP).toBe(0)
})

test('save/load restores the world-shift cooldown and it finishes normally', async ({ page }) => {
  await boot(page)
  await startCoopLevel0(page)
  const result = await page.evaluate(async () => {
    const P = window.__PARALLAX__
    const [p1, p2] = P.cb.players
    p1.x = 150
    p1.y = 300
    p2.x = 120
    p2.y = 300
    P.tick(1)
    P.key('e')
    P.tick(1)
    P.keyUp('e')
    const shiftedWorld = P.game.world
    const saved = P.saveGame({ notify: false, force: true })
    const savedCooldown = JSON.parse(localStorage.getItem('parallax-save-v4')).state.runtime.shiftCooldown
    const loaded = P.continueFromSave({ notify: false })
    const dim = await import('/src/dimension.js')
    return {
      shiftedWorld,
      saved,
      savedCooldown,
      loaded,
      world: P.game.world,
      runtimeCooldown: P.state.runtime.shiftCooldown,
      blockedNow: !dim.canShift(performance.now())
    }
  })
  expect(result.shiftedWorld).toBe(1)
  expect(result.saved).toBe(true)
  expect(result.savedCooldown).toBeGreaterThan(0)
  expect(result.savedCooldown).toBeLessThanOrEqual(1000)
  expect(result.loaded).toBe(true)
  expect(result.world).toBe(1)
  expect(result.runtimeCooldown).toBeGreaterThan(0)
  expect(result.blockedNow).toBe(true)

  await page.waitForTimeout(1150)
  const ready = await page.evaluate(async () => {
    const dim = await import('/src/dimension.js')
    return dim.canShift(performance.now())
  })
  expect(ready).toBe(true)
})

test('restart clears persisted Awaken, downed and shift runtime state', async ({ page }) => {
  await boot(page)
  await startCoopLevel0(page)
  const result = await page.evaluate(() => {
    const P = window.__PARALLAX__
    const [p1, p2] = P.cb.players
    p2.awakenActive = true
    p2.awakenCharge = 80
    p2.awakenBuffRemaining = 200
    p2.downed = true
    p2.hp = 0
    p2.reviveP = 30
    p1.x = 150
    p1.y = 300
    P.tick(1)
    P.saveGame({ notify: false, force: true })
    P.key('r')
    P.tick(1)
    const q = P.cb.players[1]
    return {
      runtimePlayers: P.state.runtime.players,
      shiftCooldown: P.state.runtime.shiftCooldown,
      live: {
        hp: q.hp,
        downed: q.downed,
        reviveP: q.reviveP,
        awakenActive: q.awakenActive,
        awakenCharge: q.awakenCharge,
        awakenBuffRemaining: q.awakenBuffRemaining
      }
    }
  })
  expect(result.runtimePlayers.p1.awakenCharge).toBe(0)
  expect(result.runtimePlayers.p2.awakenActive).toBe(false)
  expect(result.runtimePlayers.p2.downed).toBe(false)
  expect(result.runtimePlayers.p2.reviveP).toBe(0)
  expect(result.shiftCooldown).toBe(0)
  expect(result.live).toEqual({
    hp: 100,
    downed: false,
    reviveP: 0,
    awakenActive: false,
    awakenCharge: 0,
    awakenBuffRemaining: 0
  })
})
