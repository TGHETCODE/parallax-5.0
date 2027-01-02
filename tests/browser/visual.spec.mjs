/* Visual smoke and regression tests for PARALLAX 5.3.
   Checks layout, visibility, text, computed presentation and canvas output for
   the HUD, jailer overlay, Warden victory card, ending flow and co-op indicators.
   Run with: npm run test:browser */

import { test, expect } from '@playwright/test'

async function boot(page) {
  await page.goto('/')
  await page.waitForFunction(() => !!window.__PARALLAX__, null, { timeout: 15000 })
}

async function startCoop(page) {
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
    return { dead: boss.dead, jailerDone: boss.jailerDone }
  })
}

test('HUD renders both hero panels, Awaken meter, HP bar and shift widget', async ({ page }) => {
  await boot(page)
  await startCoop(page)
  const hud = await page.evaluate(() => {
    const P = window.__PARALLAX__
    const [p1, p2] = P.cb.players
    p1.hp = 70
    p2.hp = 64
    p2.awakenCharge = 50
    p2.awakenActive = true
    p2.awakenBuffRemaining = 300
    p2.dashCd = 22
    P.tick(1)
    const panels = [...document.querySelectorAll('#players-hud .ph')]
    const canvas = document.querySelector('#game')
    const ctx = canvas.getContext('2d')
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let lit = 0
    for (let i = 0; i < data.length; i += 160) if (data[i + 3] > 0) lit++
    return {
      panels: panels.map(el => ({
        id: el.dataset.id,
        name: el.querySelector('.ph-name')?.textContent || '',
        hp: el.querySelector('.ph-hp')?.textContent || '',
        hpWidth: el.querySelector('.ph-bar i')?.style.width || '',
        awakenWidth: el.querySelector('.ph-awaken-fill')?.style.width || '',
        dashWidth: el.querySelector('.ph-dash i')?.style.width || '',
        classes: [...el.classList].sort(),
        rect: el.getBoundingClientRect().toJSON()
      })),
      shiftState: document.querySelector('#shift-cooldown-state')?.textContent || '',
      shiftClasses: [...document.querySelector('#shift-cooldown').classList].sort(),
      bossHidden: document.querySelector('#boss-bar').classList.contains('hidden'),
      canvasLit: lit
    }
  })
  // Charge-only change must refresh the meter without any HP/status change.
  const chargeOnly = await page.evaluate(() => {
    const P = window.__PARALLAX__
    const p2 = P.cb.players[1]
    p2.awakenCharge = 75
    P.tick(1)
    return document.querySelector('.ph-1 .ph-awaken-fill')?.style.width || ''
  })
  expect(hud.panels).toHaveLength(2)
  expect(hud.panels[0].hp).toBe('70')
  expect(hud.panels[0].hpWidth).toBe('70%')
  expect(hud.panels[1].hp).toBe('64')
  expect(hud.panels[1].awakenWidth).toBe('50%')
  expect(hud.panels[1].classes).toContain('awakened')
  expect(chargeOnly).toBe('75%')
  expect(parseFloat(hud.panels[1].dashWidth)).toBeGreaterThan(0)
  expect(hud.panels[0].rect.width).toBeGreaterThan(80)
  expect(hud.panels[0].rect.height).toBeGreaterThan(30)
  expect(hud.shiftClasses).toContain('ready')
  expect(hud.shiftState.length).toBeGreaterThan(0)
  expect(hud.bossHidden).toBe(true)
  expect(hud.canvasLit).toBeGreaterThan(100)
})

test('co-op player indicators show two heroes and collapse to one in solo', async ({ page }) => {
  await boot(page)
  await startCoop(page)
  const coop = await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.tick(1)
    return {
      chips: [...document.querySelectorAll('#players-hud .ph')].map(el => el.dataset.id),
      footerP1: !!document.querySelector('#footer .f-p1'),
      footerP2: !!document.querySelector('#footer .f-p2'),
      coopOn: document.querySelector('#btn-coop').classList.contains('on'),
      coopLabel: document.querySelector('#btn-coop').textContent
    }
  })
  expect(coop.chips).toEqual(['0', '1'])
  expect(coop.footerP1).toBe(true)
  expect(coop.footerP2).toBe(true)
  expect(coop.coopOn).toBe(true)

  const solo = await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.toggleCoop()
    P.tick(1)
    return {
      chips: [...document.querySelectorAll('#players-hud .ph')].map(el => el.dataset.id),
      footerP1: !!document.querySelector('#footer .f-p1'),
      footerP2: !!document.querySelector('#footer .f-p2'),
      coopOn: document.querySelector('#btn-coop').classList.contains('on')
    }
  })
  expect(solo.chips).toEqual(['0'])
  expect(solo.footerP1).toBe(true)
  expect(solo.footerP2).toBe(false)
  expect(solo.coopOn).toBe(false)
})

test('Jailer victory overlay reveals its title with the expected presentation', async ({ page }) => {
  await boot(page)
  const before = await setupWardenKill(page)
  expect(before.jailerDone).toBe(true)

  await page.waitForFunction(() => {
    const el = document.querySelector('#jailer-text')
    return el && el.classList.contains('show') && el.classList.contains('reveal')
  }, null, { timeout: 5000 })

  const overlay = await page.evaluate(() => {
    const el = document.querySelector('#jailer-text')
    const title = el.querySelector('.jt-title')
    const card = document.querySelector('#jailer-continue-card')
    const style = getComputedStyle(title)
    return {
      hidden: el.classList.contains('hidden'),
      classes: [...el.classList].sort(),
      title: title?.textContent?.trim() || '',
      titleSize: parseFloat(style.fontSize || '0'),
      titleColor: style.color,
      ruleCount: el.querySelectorAll('.jt-rule').length,
      cardHidden: card.classList.contains('hidden')
    }
  })
  expect(overlay.hidden).toBe(false)
  expect(overlay.classes).toContain('show')
  expect(overlay.classes).toContain('reveal')
  expect(overlay.title.length).toBeGreaterThan(0)
  expect(overlay.titleSize).toBeGreaterThan(16)
  expect(overlay.titleColor).not.toBe('rgba(0, 0, 0, 0)')
  expect(overlay.ruleCount).toBe(2)
  expect(overlay.cardHidden).toBe(true)
})

test('Warden victory card appears only after the outro and closes on R', async ({ page }) => {
  await boot(page)
  await setupWardenKill(page)
  await page.waitForTimeout(4500)
  const advanced = await page.evaluate(async () => {
    const P = window.__PARALLAX__
    for (let i = 0; i < 25 && P.ds.isOpen(); i++) {
      if (document.querySelectorAll('#dialogue-choices .choice').length) P.key('2')
      else P.key(' ')
      await new Promise(r => setTimeout(r, 120))
    }
    return document.querySelector('#jailer-continue-card').classList.contains('hidden')
  })
  expect(advanced).toBe(false)

  const card = await page.evaluate(() => {
    const el = document.querySelector('#jailer-continue-card')
    const btn = document.querySelector('#jailer-continue')
    const style = getComputedStyle(el)
    return {
      hidden: el.classList.contains('hidden'),
      display: style.display,
      opacity: parseFloat(style.opacity || '1'),
      width: el.getBoundingClientRect().width,
      height: el.getBoundingClientRect().height,
      buttonText: btn?.textContent?.trim() || '',
      buttonVisible: !!btn && btn.getBoundingClientRect().width > 0
    }
  })
  expect(card.hidden).toBe(false)
  expect(card.display).not.toBe('none')
  expect(card.opacity).toBeGreaterThan(0)
  expect(card.width).toBeGreaterThan(120)
  expect(card.height).toBeGreaterThan(40)
  expect(card.buttonVisible).toBe(true)
  expect(card.buttonText.length).toBeGreaterThan(0)

  await page.evaluate(() => window.__PARALLAX__.key('r'))
  const closed = await page.evaluate(() => document.querySelector('#jailer-continue-card').classList.contains('hidden'))
  expect(closed).toBe(true)
})

test('ending flow renders title, scene lines and action buttons', async ({ page }) => {
  await boot(page)
  const ending = await page.evaluate(() => {
    const P = window.__PARALLAX__
    P.startNewGame({ coop: true })
    P.key('escape')
    P.ds.close?.()
    P.hideMenu()
    P.showEnding('a_new_dawn', true)
    const el = document.querySelector('#ending')
    const card = el.querySelector('.ending-card')
    const style = getComputedStyle(el)
    return {
      hidden: el.classList.contains('hidden'),
      display: style.display,
      cardWidth: card?.getBoundingClientRect().width || 0,
      title: el.querySelector('.ending-title')?.textContent?.trim() || '',
      viTitle: el.querySelector('.ending-vi')?.textContent?.trim() || '',
      lines: el.querySelectorAll('.ending-line').length,
      message: el.querySelector('.ending-message')?.textContent?.trim() || '',
      restart: !!el.querySelector('#ending-restart'),
      archive: !!el.querySelector('#ending-archive'),
      tag: el.querySelector('.ending-tag')?.textContent?.trim() || ''
    }
  })
  expect(ending.hidden).toBe(false)
  expect(ending.display).not.toBe('none')
  expect(ending.cardWidth).toBeGreaterThan(200)
  expect(ending.title.length).toBeGreaterThan(0)
  expect(ending.viTitle.length).toBeGreaterThan(0)
  expect(ending.lines).toBeGreaterThan(0)
  expect(ending.message.length).toBeGreaterThan(0)
  expect(ending.restart).toBe(true)
  expect(ending.archive).toBe(true)
  expect(ending.tag.length).toBeGreaterThan(0)
})
