/* ==========================================================================
   PARALLAX // systems/accessibility.js
   Visual-only accessibility palettes and intensity helpers.
   These values never change HP, damage, timers or gameplay rules.
   ========================================================================== */

export const COLOR_PALETTES = Object.freeze({
  default: Object.freeze({
    danger: '#ff5268',
    dangerEdge: '#ff7887',
    dangerLight: '#ff96a5',
    safe: '#54e38e',
    safeText: '#54e38e'
  }),
  colorblind: Object.freeze({
    // Okabe-Ito inspired orange/blue pair: readable with red-green colour blindness.
    danger: '#ffb000',
    dangerEdge: '#ffd166',
    dangerLight: '#ffe9b0',
    safe: '#56b4e9',
    safeText: '#56b4e9'
  })
})

export function normalizePalette(value) {
  return value === 'colorblind' ? 'colorblind' : 'default'
}

export function normalizeShake(value) {
  if (value === 'off' || value === 'low') return value
  return 'full'
}

export function normalizeFlash(value) {
  if (value === 'off' || value === 'low') return value
  return 'full'
}

export function paletteFor(settings) {
  return COLOR_PALETTES[normalizePalette(settings?.palette)] || COLOR_PALETTES.default
}

/** Convert #rrggbb to an rgba() string with the given alpha. */
export function rgba(hex, alpha = 1) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''))
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return `rgba(${r},${g},${b},${alpha})`
}

/** Screen-shake multiplier. Visual only: 0 disables shake completely. */
export function shakeFactor(settings) {
  const mode = normalizeShake(settings?.shake)
  if (mode === 'off') return 0
  if (mode === 'low') return 0.35
  return settings?.fx === 'low' ? 0.35 : 1
}

/** Flash opacity multiplier. Visual only: 'off' removes the full-screen flash. */
export function flashFactor(settings) {
  const mode = normalizeFlash(settings?.flash)
  if (mode === 'off') return 0
  if (mode === 'low') return 0.2
  return settings?.fx === 'low' ? 0.4 : 1
}
