/* ==========================================================================
   PARALLAX // systems/lifecycle.js
   Small ownership helpers for timers and animation frames. Each scope owns
   every callback it creates, so a level load, restart or overlay close can
   cancel them as one group. No DOM or game imports.
   ========================================================================== */

export function createLifecycle() {
  const timeouts = new Set()
  const intervals = new Set()
  const frames = new Set()

  return {
    setTimeout(fn, ms) {
      const id = setTimeout(() => {
        timeouts.delete(id)
        fn()
      }, ms)
      timeouts.add(id)
      return id
    },
    clearTimeout(id) {
      if (id === null || id === undefined) return
      clearTimeout(id)
      timeouts.delete(id)
    },
    setInterval(fn, ms) {
      const id = setInterval(fn, ms)
      intervals.add(id)
      return id
    },
    clearInterval(id) {
      if (id === null || id === undefined) return
      clearInterval(id)
      intervals.delete(id)
    },
    requestAnimationFrame(fn) {
      const id = requestAnimationFrame(now => {
        frames.delete(id)
        fn(now)
      })
      frames.add(id)
      return id
    },
    cancelAnimationFrame(id) {
      if (id === null || id === undefined) return
      cancelAnimationFrame(id)
      frames.delete(id)
    },
    clearAll() {
      for (const id of timeouts) clearTimeout(id)
      for (const id of intervals) clearInterval(id)
      for (const id of frames) cancelAnimationFrame(id)
      timeouts.clear()
      intervals.clear()
      frames.clear()
    },
    size() {
      return timeouts.size + intervals.size + frames.size
    }
  }
}
