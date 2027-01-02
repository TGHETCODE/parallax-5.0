/* ==========================================================================
   PARALLAX // systems/bossRuntime.js
   Additive save/load snapshot for an active boss fight (Warden / Sentinel).
   Pure logic: no DOM, no game modules. Older saves have no runtime.boss and
   restore exactly as before. A defeated boss is not persisted because the
   story flag `dead_<id>` already records that victory.
   ========================================================================== */

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n))
}

function num(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function intIn(value, min, max, fallback = min) {
  return Math.floor(clamp(num(value, fallback), min, max))
}

export function freshBossRuntime() {
  return null
}

/** Total normalizer for one active boss snapshot. Returns null when absent. */
export function normalizeBossRuntime(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : ''
  const type = typeof raw.type === 'string' && raw.type.trim() ? raw.type.trim().slice(0, 40) : ''
  if (!id || !type) return null
  const maxHp = intIn(raw.maxHp, 1, 100000, 1)
  const hp = intIn(raw.hp, 0, maxHp, maxHp)
  const armorMax = intIn(raw.armorMax, 0, 100000, 0)
  const armor = intIn(raw.armor, 0, armorMax || 100000, 0)
  const jailerRaw = raw.jailerExecution
  const jailerExecution =
    jailerRaw === null || jailerRaw === undefined
      ? null
      : intIn(jailerRaw, 0, 100000, 0)
  const flagsSrc = raw.flags && typeof raw.flags === 'object' && !Array.isArray(raw.flags) ? raw.flags : {}
  return {
    id,
    type,
    hp,
    maxHp,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    world: raw.world === 1 ? 1 : 0,
    phase: intIn(raw.phase, 1, 5, 1),
    transformed: !!raw.transformed,
    formScale: clamp(num(raw.formScale, 1), 1, 2),
    armor,
    armorMax,
    armorBroken: !!raw.armorBroken,
    enrage: !!raw.enrage,
    jailerExecution,
    flags: {
      prisonUsed: !!flagsSrc.prisonUsed,
      prisonCollapsePlayed: !!flagsSrc.prisonCollapsePlayed
    }
  }
}

/** Capture a live boss for saving. Dead bosses are represented by story flags. */
export function readBossRuntime(boss) {
  if (!boss || boss.dead) return null
  return normalizeBossRuntime({
    id: boss.id,
    type: boss.type,
    hp: boss.hp,
    maxHp: boss.maxHp,
    x: boss.x,
    y: boss.y,
    world: boss.world,
    phase: boss.phase,
    transformed: boss.transformed,
    formScale: boss.formScale,
    armor: boss.armor,
    armorMax: boss.armorMax,
    armorBroken: boss.armorBroken,
    enrage: boss.enrage,
    jailerExecution: boss.jailerExecution,
    flags: {
      prisonUsed: !!boss.flags?.prisonUsed,
      prisonCollapsePlayed: !!boss.flags?.prisonCollapsePlayed
    }
  })
}

/** Apply a saved snapshot to a freshly spawned live boss. */
export function applyBossRuntime(boss, raw) {
  const r = normalizeBossRuntime(raw)
  if (!boss || !r || boss.id !== r.id || boss.type !== r.type) return boss
  boss.hp = r.hp
  boss.maxHp = r.maxHp
  boss.x = r.x
  boss.y = r.y
  boss.world = r.world
  boss.phase = r.phase
  boss.transformed = r.transformed
  boss.formScale = r.formScale
  boss.armor = r.armor
  boss.armorMax = r.armorMax
  boss.armorBroken = r.armorBroken
  boss.enrage = r.enrage
  if (!boss.flags || typeof boss.flags !== 'object') boss.flags = {}
  boss.flags.prisonUsed = r.flags.prisonUsed
  boss.flags.prisonCollapsePlayed = r.flags.prisonCollapsePlayed
  if (r.jailerExecution !== null) {
    // Resume an interrupted Jailer Execution cinematic from where it stopped.
    boss.jailerExecution = r.jailerExecution
    boss.state = 'exec'
    boss.tel = null
    boss.tels = []
    boss.zones = []
    boss.prisonActive = false
    boss.invuln = true
  } else {
    delete boss.jailerExecution
  }
  return boss
}
