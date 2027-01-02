/* ==========================================================================
   PARALLAX // systems/dimension.js
   One shared world-shift cooldown per run (1 second, timestamp-based) and the
   Dimensional Prison seal that can override it. Co-op players share the same
   cooldown clock because they share one world.
   ========================================================================== */

import { gameState } from './state.js'
import { SHIFT_COOLDOWN_MS } from './playerRuntime.js'

export const SHIFT_COOLDOWN = SHIFT_COOLDOWN_MS // ms

// Per-run clock. Reset on run start / level load so stale timers cannot carry
// into a new session.
export function createShiftClock() {
  return {
    allowedAt: 0,          // performance.now() when the next shift is legal
    prison: false          // Dimensional Prison seal
  }
}

export function defaultShiftClock() {
  return createShiftClock()
}

// The clock lives on the live run state, not in saves. Re-create it when a
// restored state does not carry one yet.
function ensureShiftClock() {
  if (!gameState.shiftClock) gameState.shiftClock = createShiftClock()
  return gameState.shiftClock
}

// Initialise / reset the canonical clock that main.js owns.
export function resetShiftClock() {
  const c = ensureShiftClock()
  c.allowedAt = 0
  c.prison = false
}

// True when the player can shift right now (no cooldown AND no prison seal).
export function canShift(now) {
  const c = gameState.shiftClock
  if (!c) return true
  if (c.prison) return false
  if (now < c.allowedAt) return false
  return true
}

// Start the 1000ms recharge. Call this ONLY after the world change is
// confirmed, so a blocked destination never consumes or refreshes cooldown.
export function startShiftCooldown(now) {
  const c = ensureShiftClock()
  c.allowedAt = now + SHIFT_COOLDOWN
  return c.allowedAt
}

// Restore a saved cooldown remainder (0..SHIFT_COOLDOWN ms). A fresh clock is
// created when the restored state has none.
export function restoreShiftCooldown(remainingMs, now = performance.now()) {
  const c = ensureShiftClock()
  const remain = Math.max(0, Math.min(SHIFT_COOLDOWN, Number(remainingMs) || 0))
  c.allowedAt = remain > 0 ? now + remain : 0
  return c.allowedAt
}

// Local permission check for callers that only need the clock. Returns true
// only when a shift would be allowed; rejected attempts never move the timer.
export function tryShift(now) {
  if (!canShift(now)) return false
  startShiftCooldown(now)
  return true
}

// How much cooldown remains (0..1), for the HUD cooldown ring.
export function cooldownRemaining(now) {
  const c = gameState.shiftClock
  if (!c) return 0
  if (c.prison) return 1    // visually "locked" by prison
  const remain = c.allowedAt - now
  if (remain <= 0) return 0
  return Math.min(1, remain / SHIFT_COOLDOWN)
}

// Why a shift was blocked, for UI / feedback. One of: 'ok' | 'cooldown' | 'prison'
export function shiftBlockReason(now) {
  const c = gameState.shiftClock
  if (!c) return 'ok'
  if (c.prison) return 'prison'
  if (now < c.allowedAt) return 'cooldown'
  return 'ok'
}

// Dimensional Prison seal. Used by the Warden ultimate and cleared on boss death
// / run reset. It overrides cooldown and blocks all shifts while active.
export function prisonSealOn() {
  ensureShiftClock().prison = true
}

export function prisonSealOff() {
  ensureShiftClock().prison = false
}

export function prisonActive() {
  return !!(gameState.shiftClock && gameState.shiftClock.prison)
}
