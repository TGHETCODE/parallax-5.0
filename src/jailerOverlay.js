/* ==========================================================================
   PARALLAX // systems/jailerOverlay.js
   Owns the JAILER EXECUTION victory text overlay and the continue card:
   DOM content, reveal animation frame, fallback timer and open state.
   Timers and animation frames come from the caller's lifecycle scopes.
   ========================================================================== */

export function createJailerOverlay({ isDialogueOpen, timers, runTimers, t, esc }) {
  let cardTimer = null
  let revealRaf = 0
  let victoryOpen = false

  function reveal() {
    runTimers.clearTimeout(cardTimer)
    cardTimer = null
    victoryOpen = true
    const card = document.querySelector('#jailer-continue-card')
    if (card) card.classList.remove('hidden')
  }

  function show() {
    const jt = document.querySelector('#jailer-text')
    if (!jt) return
    jt.classList.remove('hidden')
    jt.innerHTML = `
      <div class="jt-rule"></div>
      <div class="jt-kicker">${esc(t('jailer.victoryKicker'))}</div>
      <div class="jt-title">${esc(t('jailer.victoryTitle'))}</div>
      <div class="jt-sub">${esc(t('jailer.victorySub'))}</div>
      <div class="jt-rule"></div>`
    timers.cancelAnimationFrame(revealRaf)
    revealRaf = timers.requestAnimationFrame(() => {
      revealRaf = 0
      // A restart may hide the victory layer before this frame runs.
      if (jt.classList.contains('hidden')) return
      jt.classList.add('show')
      jt.classList.add('reveal')
    })
    // The victory line holds on screen while the outro transmission plays; the
    // card is revealed when that transmission ends (see onBossDown). Fallback
    // timer in case the encounter has no outro dialogue.
    runTimers.clearTimeout(cardTimer)
    const waitCard = () => {
      if (isDialogueOpen()) {
        cardTimer = runTimers.setTimeout(waitCard, 400)
        return
      }
      reveal()
    }
    cardTimer = runTimers.setTimeout(waitCard, 7000)
  }

  function hide() {
    runTimers.clearTimeout(cardTimer)
    cardTimer = null
    timers.cancelAnimationFrame(revealRaf)
    revealRaf = 0
    victoryOpen = false
    const jt = document.querySelector('#jailer-text')
    if (jt) {
      jt.classList.remove('show', 'reveal')
      jt.classList.add('hidden')
      jt.innerHTML = ''
    }
    document.querySelector('#jailer-continue-card')?.classList.add('hidden')
  }

  return {
    show,
    hide,
    reveal,
    isOpen: () => victoryOpen
  }
}
