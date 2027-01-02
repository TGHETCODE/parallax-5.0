/* PARALLAX 5.4 — pixel-baseline screenshot regression tests.
   Fixed viewport, seeded Math.random, frozen Date.now, no CSS animations and a
   paused game loop with manual tick()/render() keep pixels stable. Baselines
   live in tests/browser/__screenshots__ and are compared with a small
   maxDiffPixelRatio for cross-machine font antialiasing. */

import { test, expect } from '@playwright/test'

const VIEWPORT = { width: 1280, height: 760 }

async function boot(page) {
  await page.addInitScript(() => {
    let seed = 0x12345678
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    window.__resetRandom = () => {
      seed = 0x12345678
    }
    // Freeze wall-clock decorations (torches, NPC idle, station scanlines).
    Date.now = () => 1700000000000
  })
  await page.setViewportSize(VIEWPORT)
  await page.goto('/')
  await page.waitForFunction(() => !!window.__PARALLAX__, null, { timeout: 15000 })
  await page.addStyleTag({
    content: `
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        caret-color: transparent !important;
      }
      html { scrollbar-width: none; }
    `
  })
  await page.evaluate(() => window.__PARALLAX__.setLoopPaused(true))
}

async function resetRandom(page) {
  await page.evaluate(() => window.__resetRandom && window.__resetRandom())
}

async function startCoop(page, levelIndex = 0) {
  await resetRandom(page)
  await page.evaluate(index => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.loadLevel(index, { announce: false })
    P.cb.enemies.length = 0
    P.cb.bullets.length = 0
  }, levelIndex)
}

async function startWarden(page) {
  await resetRandom(page)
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
    return { bossId: boss.id }
  })
}

async function finishWarden(page) {
  return page.evaluate(() => {
    const P = window.__PARALLAX__
    const boss = P.cb.boss
    const hooks = { sfx: new Proxy({}, { get: () => () => {} }) }
    P.damageEnemy(boss, 9999, 0, 0, hooks)
    P.tick(200)
    return { dead: boss.dead, jailerDone: boss.jailerDone }
  })
}

test.beforeEach(async ({ page }) => {
  await boot(page)
})

test('baseline: main HUD solo', async ({ page }) => {
  await resetRandom(page)
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: false })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.loadLevel(0, { announce: false })
    P.cb.enemies.length = 0
    P.cb.bullets.length = 0
    // Advance past the 24-frame scene fade-in so the arena is fully lit.
    P.tick(26)
    P.cb.players[0].hp = 72
    P.tick(2)
  })
  await expect(page).toHaveScreenshot('hud-main.png')
})

test('baseline: KAI and MIRA co-op indicators', async ({ page }) => {
  await startCoop(page, 0)
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.tick(26)
    const [p1, p2] = P.cb.players
    p1.hp = 84
    p2.hp = 61
    p2.awakenCharge = 50
    p2.dashCd = 22
    P.tick(2)
  })
  await expect(page.locator('#players-hud')).toHaveScreenshot('hud-coop-indicators.png')
})

test('baseline: Awaken meter active state', async ({ page }) => {
  await startCoop(page, 0)
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.tick(26)
    const [p1, p2] = P.cb.players
    p1.hp = 70
    p2.hp = 64
    p2.awakenCharge = 75
    p2.awakenActive = true
    p2.awakenBuffRemaining = 300
    P.tick(2)
  })
  await expect(page.locator('#players-hud')).toHaveScreenshot('hud-awaken-meter.png')
})

test('baseline: Warden boss arena', async ({ page }) => {
  await startWarden(page)
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    const boss = P.cb.boss
    boss.hp = Math.round(boss.maxHp * 0.62)
    P.tick(26)
    boss.x = 500
    boss.y = 300
    boss.state = 'hover'
    boss.t = 12
    boss.cd = 999
    boss.skillT = 999
    boss.tel = null
    P.render()
  })
  await expect(page).toHaveScreenshot('warden-arena.png')
})

test('baseline: Jailer victory overlay', async ({ page }) => {
  await startWarden(page)
  const before = await finishWarden(page)
  expect(before.jailerDone).toBe(true)
  await page.waitForFunction(
    () => {
      const el = document.querySelector('#jailer-text')
      return el && el.classList.contains('show') && el.classList.contains('reveal')
    },
    null,
    { timeout: 5000 }
  )
  await expect(page.locator('#jailer-text')).toHaveScreenshot('jailer-overlay.png')
})

test('baseline: Warden victory card', async ({ page }) => {
  await startWarden(page)
  await finishWarden(page)
  await page.waitForTimeout(4500)
  await page.evaluate(async () => {
    const P = window.__PARALLAX__
    for (let i = 0; i < 25 && P.ds.isOpen(); i++) {
      if (document.querySelectorAll('#dialogue-choices .choice').length) P.key('2')
      else P.key(' ')
      await new Promise(r => setTimeout(r, 120))
    }
  })
  await page.waitForFunction(
    () => !document.querySelector('#jailer-continue-card').classList.contains('hidden'),
    null,
    { timeout: 5000 }
  )
  await expect(page.locator('#jailer-continue-card')).toHaveScreenshot('victory-card.png')
})

test('baseline: ending screen a new dawn', async ({ page }) => {
  await resetRandom(page)
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.game.names.p1 = 'KAI'
    P.game.names.p2 = 'MIRA'
    P.showEnding('a_new_dawn', true)
  })
  await expect(page.locator('#ending')).toHaveScreenshot('ending-a-new-dawn.png')
})

test('baseline: ending screen true parallax', async ({ page }) => {
  await resetRandom(page)
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.game.names.p1 = 'KAI'
    P.game.names.p2 = 'MIRA'
    P.showEnding('true_parallax', false)
  })
  await expect(page.locator('#ending')).toHaveScreenshot('ending-true-parallax.png')
})

test('baseline: co-op split-screen rift UI', async ({ page }) => {
  const idx = await page.evaluate(() => window.__PARALLAX__.levels.findIndex(l => l.sectorId === 'sector-02'))
  expect(idx).toBeGreaterThanOrEqual(0)
  await startCoop(page, idx)
  await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.tick(28)
  })
  await expect(page).toHaveScreenshot('rift-split-coop.png')
})
