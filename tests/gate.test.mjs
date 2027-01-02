/* PARALLAX 5.3 — centralized frame/input gate tests. */

import test from 'node:test'
import assert from 'node:assert/strict'

import { frameGate, overlayBlocked, playerActionGate } from '../src/frameGate.js'

test('overlay gate names every full-screen pause source in priority order', () => {
  assert.equal(overlayBlocked({}), null)
  assert.equal(overlayBlocked({ menuOpen: true, cutsceneOpen: true }), 'menu')
  assert.equal(overlayBlocked({ echoWingOpen: true, firstPersonOpen: true }), 'echoWing')
  assert.equal(overlayBlocked({ firstPersonOpen: true, cutsceneOpen: true }), 'firstPerson')
  assert.equal(overlayBlocked({ cutsceneOpen: true, modalOpen: true }), 'cutscene')
  assert.equal(overlayBlocked({ modalOpen: true, endingOpen: true }), 'modal')
  assert.equal(overlayBlocked({ endingOpen: true, gameOverOpen: true }), 'ending')
  assert.equal(overlayBlocked({ gameOverOpen: true }), 'gameOver')
})

test('frame gate stops for overlays without consuming hit-stop, then consumes hit-stop', () => {
  for (const key of ['menuOpen', 'echoWingOpen', 'firstPersonOpen', 'cutsceneOpen', 'modalOpen', 'endingOpen', 'gameOverOpen']) {
    const g = frameGate({ [key]: true, hitStop: 3 })
    assert.equal(g.proceed, false, key)
    assert.equal(g.reason === 'hitStop', false, key + ' must win before hit-stop tick')
    assert.equal(g.tickHitStop, false, key + ' must not consume hit-stop')
    assert.equal(g.worldActive, false)
    assert.equal(g.readInput, false)
  }

  const hs = frameGate({ hitStop: 2, dialogueOpen: true })
  assert.equal(hs.proceed, false)
  assert.equal(hs.reason, 'hitStop')
  assert.equal(hs.tickHitStop, true, 'hit-stop decrements once per step')
  assert.equal(hs.readInput, false)
})

test('dialogue, won and combat-over stop world input while timers still run', () => {
  const dlg = frameGate({ dialogueOpen: true })
  assert.equal(dlg.proceed, true)
  assert.equal(dlg.reason, 'dialogue')
  assert.equal(dlg.runTimers, true)
  assert.equal(dlg.worldActive, false)
  assert.equal(dlg.readInput, false)
  assert.equal(dlg.advanceCinematic, false)

  const won = frameGate({ gameWon: true })
  assert.equal(won.reason, 'won')
  assert.equal(won.worldActive, false)

  const over = frameGate({ combatOver: true })
  assert.equal(over.reason, 'combatOver')
  assert.equal(over.worldActive, false)

  const play = frameGate({})
  assert.equal(play.proceed, true)
  assert.equal(play.reason, 'play')
  assert.equal(play.worldActive, true)
  assert.equal(play.readInput, true)
  assert.equal(play.advanceCinematic, true)
})

test('player action gate covers downed, lost, cinematic and prison states', () => {
  const free = playerActionGate({})
  assert.equal(free.active, true)
  assert.equal(free.canMove, true)
  assert.equal(free.canAttack, true)
  assert.equal(free.canDash, true)
  assert.equal(free.canInteract, true)
  assert.equal(free.canAwaken, true)
  assert.equal(free.canShift, true)
  assert.equal(free.downed, false)

  const downed = playerActionGate({ downed: true })
  assert.equal(downed.active, false)
  assert.equal(downed.canMove, false)
  assert.equal(downed.canAttack, false)
  assert.equal(downed.canDash, false)
  assert.equal(downed.canInteract, false)
  assert.equal(downed.canAwaken, false)
  assert.equal(downed.canAttemptShift, false)
  assert.equal(downed.downed, true)

  const lost = playerActionGate({ lost: true })
  assert.equal(lost.active, false)
  assert.equal(lost.downed, true)

  const cinematic = playerActionGate({ awakenInputLock: 12 })
  assert.equal(cinematic.active, false)
  assert.equal(cinematic.cinematicLocked, true)
  assert.equal(cinematic.canAwaken, false)
  assert.equal(cinematic.canRevive, false)
  assert.equal(cinematic.downed, false)

  const sealed = playerActionGate({}, { prison: true })
  assert.equal(sealed.active, true)
  assert.equal(sealed.canAttemptShift, true, 'sealed shift still attempts so feedback shows')
  assert.equal(sealed.canShift, false)

  const partner = playerActionGate({}, { prison: false })
  assert.equal(partner.canRevive, true)
})
