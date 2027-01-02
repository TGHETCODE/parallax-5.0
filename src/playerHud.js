/* ==========================================================================
   PARALLAX // systems/playerHud.js
   Player HUD rendering and state for both heroes, the boss bar and the
   world-shift widget. Pure helpers are exported for unit tests; the DOM
   factory keeps all element queries and signature caching in one place.
   ========================================================================== */

export function hudChargePct(p) {
  const c = Number(p?.awakenCharge) || 0
  if (c <= 0) return 0
  return Math.round(Math.min(100, c))
}

export function hudDashPct(p) {
  return (1 - Math.max(0, Number(p?.dashCd) || 0) / 56) * 100
}

export function hudHpWidth(p) {
  const max = Number(p?.maxHp) || 100
  return (Math.max(0, Number(p?.hp) || 0) / max) * 100 + '%'
}

/** Short text shown on a hero panel: lost / down / reviving percent / HP. */
export function hudPanelText(p, t) {
  if (!p) return ''
  if (p.lost) return t('hud.lost')
  if (p.downed) {
    const reviveP = Math.max(0, Number(p.reviveP) || 0)
    if (reviveP > 0) return t('hud.reviving', { p: Math.min(100, Math.round((reviveP / 72) * 100)) })
    return t('hud.down')
  }
  return String(Math.ceil(p.hp))
}

/** Signature covers every piece of data that changes a hero panel. */
export function hudSignature(players, extra = {}) {
  const heroes = (players || [])
    .map(p =>
      [
        Math.ceil(p.hp),
        p.downed ? 1 : 0,
        p.lost ? 1 : 0,
        p.dashCd <= 0 ? 1 : 0,
        Math.round(p.awakenCharge || 0),
        p.awakenActive ? 1 : 0,
        p.awakenCinematic ? 1 : 0,
        p.awakenBurst ? 1 : 0,
        p.lastStand ? 1 : 0,
        Math.round(p.reviveP || 0)
      ].join('.')
    )
    .join('|')
  return (
    heroes +
    '|' +
    (extra.remnantsSpared || 0) +
    '|' +
    (extra.remnantsEliminated || 0) +
    '|' +
    (extra.bond || 0)
  )
}

export function createPlayerHud({
  cb,
  game,
  t,
  esc,
  isHardcore,
  hcBossStageLabel,
  hcBossEnraged,
  prisonActive,
  cooldownRemaining,
  shiftBlockReason,
  playersHud,
  bossBar,
  bossName,
  bossFill,
  bossArmor,
  bossArmorNum,
  bossArmorFill
}) {
  let hudSig = ''
  let lastShiftState = ''

  function build() {
    playersHud.innerHTML =
      cb.players
        .map(
          p => `
      <div class="ph ph-${p.id}" data-id="${p.id}" role="group">
        <div class="ph-top">
          <span class="ph-name">P${p.id + 1} // ${esc(p.name)}</span>
          <span class="ph-hp">100</span>
        </div>
        <div class="ph-bar"><i></i></div>
        <div class="ph-awaken"><i class="ph-awaken-fill"></i></div>
        <div class="ph-dash"><i></i></div>
      </div>`
        )
        .join('') +
      '<div class="ph-stats" id="ph-stats"></div>'
    hudSig = ''
  }

  function invalidate() {
    hudSig = ''
  }

  function updateShiftHud() {
    const now = performance.now()
    const rem = cooldownRemaining(now)
    const reason = shiftBlockReason(now)
    const shiftEl = document.querySelector('#shift-cooldown')
    const shiftIcon = document.querySelector('#shift-cooldown-icon')
    const shiftState = document.querySelector('#shift-cooldown-state')
    if (!shiftEl) return
    if (prisonActive()) {
      shiftEl.classList.add('prison')
      shiftEl.classList.remove('cooldown', 'ready')
      shiftEl.title = t('shift.prisonSealed')
      if (shiftIcon) shiftIcon.style.setProperty('--cf', '0')
      if (shiftState) shiftState.textContent = t('shift.sealed')
    } else if (reason === 'cooldown') {
      shiftEl.classList.add('cooldown')
      shiftEl.classList.remove('prison', 'ready')
      shiftEl.title = t('shift.cooldownTip')
      if (shiftIcon) shiftIcon.style.setProperty('--cf', String(Math.max(0, Math.min(1, 1 - rem))))
      if (shiftState) shiftState.textContent = Math.max(0, rem).toFixed(1) + 's'
    } else {
      shiftEl.classList.remove('cooldown', 'prison')
      shiftEl.classList.add('ready')
      shiftEl.title = t('shift.readyTip')
      if (shiftIcon) shiftIcon.style.setProperty('--cf', '1')
      if (shiftState) shiftState.textContent = t('shift.ready')
    }
    const bossForWarn = cb.boss
    const warning = document.querySelector('#boss-warning')
    if (warning) {
      const charging = bossForWarn && !bossForWarn.dead && bossForWarn.state === 'prisonCharge'
      const prisonOn = prisonActive() || !!(bossForWarn && !bossForWarn.dead && bossForWarn.prisonActive)
      warning.classList.toggle('hidden', !charging && !prisonOn)
      warning.classList.toggle('charging', !!charging && !prisonOn)
      warning.classList.toggle('active', prisonOn)
      const wt = document.querySelector('#boss-warning-title')
      const ws = document.querySelector('#boss-warning-sub')
      if (wt) wt.textContent = prisonOn ? t('boss.warningTitle') : t('boss.chargingTitle')
      if (ws) ws.textContent = prisonOn ? t('boss.warningSub') : t('boss.chargingSub')
      lastShiftState = prisonOn ? 'prison' : reason
    }
  }

  function updatePlayersHud() {
    if (playersHud.children.length !== cb.players.length + 1) build()

    const sig = hudSignature(cb.players, {
      remnantsSpared: game.combat.remnantsSpared,
      remnantsEliminated: game.combat.remnantsEliminated,
      bond: game.stats.bond
    })

    if (sig !== hudSig) {
      hudSig = sig
      for (const p of cb.players) {
        const el = playersHud.querySelector('.ph-' + p.id)
        if (!el) continue
        el.querySelector('.ph-bar i').style.width = hudHpWidth(p)
        el.querySelector('.ph-hp').textContent = hudPanelText(p, t)
        el.classList.toggle('down', p.downed || p.lost)
        el.classList.toggle('low', !p.downed && p.hp <= 30)
        el.classList.toggle('reviving', !!p.downed && (p.reviveP || 0) > 0)
        el.classList.toggle('last-stand', !!p.lastStand)
        const cEl = el.querySelector('.ph-awaken-fill')
        if (cEl) cEl.style.width = hudChargePct(p) + '%'
        el.classList.toggle('awakened', !!p.awakenActive || !!p.awakenCinematic)
        el.classList.toggle('burst', !!p.awakenBurst && !p.downed && !p.lost)
        el.setAttribute(
          'aria-label',
          `P${p.id + 1} ${p.name}: ${hudPanelText(p, t)}, Awaken ${hudChargePct(p)}%`
        )
      }
      const stats = playersHud.querySelector('#ph-stats')
      if (stats) {
        stats.innerHTML =
          `<span title="${esc(t('hud.sparedTitle'))}">${esc(t('hud.spared'))} <b>${game.combat.remnantsSpared || 0}</b></span>` +
          `<span title="${esc(t('hud.killedTitle'))}">${esc(t('hud.killed'))} <b>${game.combat.remnantsEliminated || 0}</b></span>` +
          (game.coop ? `<span title="${esc(t('hud.bondTitle'))}">${esc(t('hud.bond'))} <b>${game.stats.bond || 0}</b></span>` : '')
      }
    }

    for (const p of cb.players) {
      const el = playersHud.querySelector('.ph-' + p.id + ' .ph-dash i')
      if (el) el.style.width = hudDashPct(p) + '%'
    }

    const boss = cb.boss
    if (boss && !boss.dead) {
      bossBar.classList.remove('hidden')
      const darkForm = (boss.formScale || 1) > 1
      bossName.textContent =
        boss.name +
        (darkForm ? '  //  DẠNG BÓNG TỐI' : '') +
        (boss.invuln ? '  //  ' + t('hud.invuln') : '')
      bossFill.style.width = Math.max(0, (boss.hp / boss.maxHp) * 100) + '%'
      bossBar.classList.toggle('shielded', !!boss.invuln)
      bossBar.classList.toggle('dark-form', darkForm)
      const phaseEl = document.querySelector('#boss-phase')
      if (phaseEl) {
        const label = boss.type === 'warden' ? hcBossStageLabel(boss) : 'BOSS'
        phaseEl.textContent =
          (isHardcore() ? 'HARDCORE // ' : '') +
          label +
          (!!boss.prisonActive || boss.state === 'prisonCharge' ? '  //  DIMENSIONAL PRISON' : '')
      }
      bossBar.classList.toggle('prison', !!(boss.prisonActive || boss.state === 'prisonCharge'))
      bossBar.classList.toggle('hc', isHardcore())
      bossBar.classList.toggle('enraged', isHardcore() && (!!boss.enrage || hcBossEnraged(boss)))

      const hasArmor = boss.armorMax > 0 && boss.armor > 0
      bossArmor?.classList.toggle('hidden', !hasArmor)
      if (hasArmor) {
        const pct = Math.max(0, Math.min(100, (boss.armor / boss.armorMax) * 100))
        if (bossArmorFill) bossArmorFill.style.width = pct + '%'
        if (bossArmorNum) bossArmorNum.textContent = Math.ceil(boss.armor) + ' / ' + boss.armorMax
      }
    } else {
      bossBar.classList.add('hidden')
      bossArmor?.classList.add('hidden')
    }
  }

  return {
    build,
    invalidate,
    updatePlayersHud,
    updateShiftHud,
    get signature() {
      return hudSig
    },
    get lastShiftState() {
      return lastShiftState
    }
  }
}
