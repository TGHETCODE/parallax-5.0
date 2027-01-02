/* ==========================================================================
   PARALLAX // systems/playerRuntime.js
   Shared player runtime rules for save/load and restore.
   Pure logic: no DOM, no imports, safe for state.js, combat.js and puzzles.js.

   Save runtime extension (v4-compatible, additive):
   - runtime.players.p1 / p2 hold Awaken charge, cinematic state, active buff,
     Awaken burst, downed/revive progress and dash cooldown.
   - runtime.shiftCooldown holds remaining world-shift cooldown in ms.
   Older v4/v3/v2 saves have no runtime.players -> defaults apply.
   ========================================================================== */

export const PLAYER_MAX_HP = 100
export const RESTORE_HP_FLOOR = 40
export const REVIVE_FRAMES = 72
export const DASH_COOLDOWN_FRAMES = 44
export const SHIFT_COOLDOWN_MS = 1000

export const AWAKEN_MAX_CHARGE = 100
export const AWAKEN_CINEMATIC_FRAMES = 78
export const AWAKEN_BUFF_FRAMES = 540

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n))
}

function num(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function intIn(value, min, max, fallback = 0) {
  return Math.floor(clamp(num(value, fallback), min, max))
}

/** One hero's persisted runtime state with safe defaults. */
export function freshPlayerRuntime() {
  return {
    awakenCharge: 0,
    awakenActive: false,
    awakenCinematic: false,
    awakenCinematicFrame: 0,
    awakenInputLock: 0,
    awakenBuffRemaining: 0,
    awakenBurst: false,
    downed: false,
    reviveP: 0,
    dashCd: 0
  }
}

/**
 * Total normalizer for one player's runtime block. Never throws.
 * Keeps mutually exclusive flags consistent (cinematic vs active buff).
 */
export function normalizePlayerRuntime(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const base = freshPlayerRuntime()

  const cinematic = !!src.awakenCinematic
  let awakenCinematicFrame = 0
  let awakenInputLock = 0
  if (cinematic) {
    awakenCinematicFrame = intIn(src.awakenCinematicFrame, 0, AWAKEN_CINEMATIC_FRAMES - 1, 0)
    const fallbackLock = Math.max(0, AWAKEN_CINEMATIC_FRAMES - awakenCinematicFrame)
    awakenInputLock = intIn(src.awakenInputLock, 0, AWAKEN_CINEMATIC_FRAMES, fallbackLock)
  }

  let awakenActive = !cinematic && !!src.awakenActive
  let awakenBuffRemaining = 0
  if (awakenActive) {
    awakenBuffRemaining = intIn(src.awakenBuffRemaining, 0, AWAKEN_BUFF_FRAMES, AWAKEN_BUFF_FRAMES)
    if (awakenBuffRemaining <= 0) awakenActive = false
  }

  const downed = !!src.downed
  const reviveP = downed ? intIn(src.reviveP, 0, REVIVE_FRAMES - 1, 0) : 0

  return {
    awakenCharge: intIn(src.awakenCharge, 0, AWAKEN_MAX_CHARGE, base.awakenCharge),
    awakenActive,
    awakenCinematic: cinematic,
    awakenCinematicFrame,
    awakenInputLock,
    awakenBuffRemaining,
    awakenBurst: !downed && !!src.awakenBurst,
    downed,
    reviveP,
    dashCd: intIn(src.dashCd, 0, DASH_COOLDOWN_FRAMES, base.dashCd)
  }
}

/**
 * Unified HP restore rule for combat and rift.
 * Missing/NaN HP -> full HP. A zero or negative HP on a standing hero
 * (legacy save) restores at the safe floor (40). Living HP is 1..100.
 */
export function restorePlayerHp(rawHp) {
  const n = Number(rawHp)
  if (!Number.isFinite(n)) return PLAYER_MAX_HP
  const rounded = Math.round(n)
  if (rounded <= 0) return RESTORE_HP_FLOOR
  return clamp(rounded, 1, PLAYER_MAX_HP)
}

/** HP after restore, honouring a saved downed hero (stays at 0 HP). */
export function resolveRestoredHp(rawHp, savedPlayer) {
  if (savedPlayer && savedPlayer.downed) return 0
  return restorePlayerHp(rawHp)
}

/** Capture one live combat player for saving. */
export function readPlayerRuntime(p) {
  if (!p) return freshPlayerRuntime()
  return normalizePlayerRuntime({
    awakenCharge: p.awakenCharge,
    awakenActive: p.awakenActive,
    awakenCinematic: p.awakenCinematic,
    awakenCinematicFrame: p.awakenCinematicFrame,
    awakenInputLock: p.awakenInputLock,
    awakenBuffRemaining: p.awakenBuffRemaining,
    awakenBurst: p.awakenBurst,
    downed: p.downed,
    reviveP: p.reviveP,
    dashCd: p.dashCd
  })
}

/** Apply one saved runtime block to a live combat player. */
export function applyPlayerRuntime(p, raw) {
  if (!p) return p
  const r = normalizePlayerRuntime(raw)
  p.awakenCharge = r.awakenCharge
  p.awakenActive = r.awakenActive
  p.awakenCinematic = r.awakenCinematic
  p.awakenCinematicFrame = r.awakenCinematicFrame
  p.awakenInputLock = r.awakenInputLock
  p.awakenBuffRemaining = r.awakenBuffRemaining
  p.awakenBurst = r.awakenBurst
  p.downed = r.downed
  p.reviveP = r.reviveP
  p.dashCd = r.dashCd
  if (r.downed) {
    p.hp = 0
    p.downT = 1500
    p.moving = false
  } else {
    if (p.hp <= 0) p.hp = restorePlayerHp(p.hp)
    p.downT = 0
  }
  return p
}
