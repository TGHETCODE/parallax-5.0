/* ==========================================================================
   PARALLAX // systems/frameGate.js
   One central frame-level and input-level gate.
   It names every pause/lock reason in one place so combat, dialogue,
   cutscenes, hit-stop, prison, cinematic and downed states stay consistent.
   Pure logic: no DOM, no game modules.
   ========================================================================== */

/**
 * Overlay priority for full-screen panels. Returns the active reason or null.
 * Order matches main.js key handling: menu, echo wing, first person, cutscene,
 * modal, ending, game over.
 */
export function overlayBlocked({
  menuOpen = false,
  echoWingOpen = false,
  firstPersonOpen = false,
  cutsceneOpen = false,
  modalOpen = false,
  endingOpen = false,
  gameOverOpen = false
} = {}) {
  if (menuOpen) return 'menu'
  if (echoWingOpen) return 'echoWing'
  if (firstPersonOpen) return 'firstPerson'
  if (cutsceneOpen) return 'cutscene'
  if (modalOpen) return 'modal'
  if (endingOpen) return 'ending'
  if (gameOverOpen) return 'gameOver'
  return null
}

/**
 * Frame-level gate for one fixed 60 Hz step.
 *
 * - Overlays stop the step completely.
 * - Hit-stop stops the step and consumes one hit-stop frame.
 * - Dialogue / won / combat-over still run timers and effects, but no world
 *   simulation or new input is read.
 */
export function frameGate({
  menuOpen = false,
  echoWingOpen = false,
  firstPersonOpen = false,
  cutsceneOpen = false,
  modalOpen = false,
  endingOpen = false,
  gameOverOpen = false,
  hitStop = 0,
  combatOver = false,
  dialogueOpen = false,
  gameWon = false
} = {}) {
  const overlay = overlayBlocked({
    menuOpen,
    echoWingOpen,
    firstPersonOpen,
    cutsceneOpen,
    modalOpen,
    endingOpen,
    gameOverOpen
  })

  if (overlay) {
    return {
      proceed: false,
      reason: overlay,
      tickHitStop: false,
      runTimers: false,
      worldActive: false,
      readInput: false,
      advanceCinematic: false
    }
  }

  if (hitStop > 0) {
    return {
      proceed: false,
      reason: 'hitStop',
      tickHitStop: true,
      runTimers: false,
      worldActive: false,
      readInput: false,
      advanceCinematic: false
    }
  }

  const reason = combatOver ? 'combatOver' : dialogueOpen ? 'dialogue' : gameWon ? 'won' : 'play'
  const worldActive = reason === 'play'

  return {
    proceed: true,
    reason,
    tickHitStop: false,
    runTimers: true,
    worldActive,
    readInput: worldActive,
    advanceCinematic: worldActive
  }
}

/**
 * Per-player action gate. Covers downed/lost, Awaken cinematic lock and the
 * Dimensional Prison seal. `canAttemptShift` stays true during prison so the
 * player still gets the "sealed" feedback instead of silent input loss.
 */
export function playerActionGate(player, { prison = false } = {}) {
  const downed = !!(player && (player.downed || player.lost))
  const cinematic = !!(player && (player.awakenCinematic || player.awakenInputLock > 0))
  const active = !downed && !cinematic

  return {
    active,
    canAct: active,
    canMove: active,
    canAttack: active,
    canDash: active,
    canInteract: active,
    canAwaken: active && !player?.awakenCinematic,
    canRevive: !!(player && !player.downed && !player.lost && !cinematic),
    canAttemptShift: active,
    canShift: active && !prison,
    cinematicLocked: cinematic && !downed,
    downed
  }
}
