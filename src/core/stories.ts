// Кольца-сторис: лента колец дел сверху главного экрана и спокойная часть под ней.
// Слева всегда то, что ждёт владельца (ваш ход, потом застрявшее), дальше спокойные дела по сроку.
// Фильтр один: все, сфера (Работа/Дом) или человек — «встретился с Диной: что с ней обсудить».
// Чистые функции: только данные и время, без интерфейса.

import { dayDiff } from '../lib/format'
import { ringLabel } from './meaning'
import type { Data, Task } from '../types'
import type { LineItem } from './line'
import { buildZones } from './zones'

/** В памяти держится около 4–7 вещей: колец не больше семи, остальное — за кольцом «+N». */
export const STORY_LIMIT = 7

export type StoryFilter = { kind: 'all' } | { kind: 'space'; id: string } | { kind: 'person'; id: string } | { kind: 'group'; id: string }

export interface Stories {
  rings: LineItem[]
  /** Сколько дел не влезло в ленту. */
  more: number
  /** Своё дело, которое надо сделать сейчас (со временем сегодня или важное на сегодня). */
  now?: Task
  /** Остальные свои дела на сегодня. */
  mine: Task[]
  /** «Остальное идёт само»: сколько дел и у скольких людей. */
  flow: { count: number; people: number }
  total: number
}

type D = Pick<Data, 'tasks' | 'goals' | 'people' | 'messages' | 'memos'> & { groups?: Data['groups'] }

const time = (iso?: string) => (iso ? new Date(iso).getTime() : Infinity)

/** Связано ли дело или проект с человеком: он делает, он в «с кем» или делает шаг проекта. */
export function involves(it: LineItem, personId: string, d: Pick<Data, 'tasks'>): 'does' | 'with' | null {
  const r = it.ring
  if (r.kind === 'goal') {
    const steps = d.tasks.filter((t) => t.goalId === r.goalId && t.status !== 'done')
    if (steps.some((t) => t.assigneeId === personId)) return 'does'
    return steps.some((t) => t.withIds?.includes(personId)) ? 'with' : null
  }
  const t = d.tasks.find((x) => x.id === r.taskId)
  if (!t) return null
  if (t.assigneeId === personId) return 'does'
  return t.withIds?.includes(personId) ? 'with' : null
}

export function buildStories(d: D, now = new Date(), f: StoryFilter = { kind: 'all' }): Stories {
  const z = buildZones(d, now, f.kind === 'space' ? f.id : null)
  const you = new Set(z.you.map((it) => it.ring.id))
  const stuck = new Set(z.stuck.map((it) => it.ring.id))
  const key = (it: LineItem) => orderKey(it, d, now, you.has(it.ring.id), stuck.has(it.ring.id))
  const seen = new Set<string>()
  const pool = [...z.you, ...z.stuck, ...z.mine, ...z.flow.flatMap((g) => g.items), ...z.later].filter((it) => !seen.has(it.ring.id) && !!seen.add(it.ring.id))
  const keys = new Map(pool.map((it) => [it.ring.id, key(it)]))
  let all = pool.sort((a, b) => cmp(keys.get(a.ring.id)!, keys.get(b.ring.id)!))
  if (f.kind === 'person') all = all.filter((it) => involves(it, f.id, d))
  if (f.kind === 'group') {
    const ids = d.groups?.find((g) => g.id === f.id)?.memberIds ?? []
    all = all.filter((it) => ids.some((id) => involves(it, id, d)))
  }

  // Своё на сегодня — в спокойную часть экрана, а не в ленту, если ничего не горит
  const own = (it: LineItem) => {
    const t = it.ring.kind === 'task' ? d.tasks.find((x) => x.id === it.ring.taskId) : undefined
    return t && !t.assigneeId && !t.decision && t.due && dayDiff(t.due, now) <= 0 ? t : undefined
  }
  const mineToday = f.kind === 'person' || f.kind === 'group' ? [] : all.map(own).filter((t): t is Task => !!t)
  const nowTask = mineToday.filter((t) => t.hasTime).sort((a, b) => time(a.due) - time(b.due))[0]
    ?? mineToday.find((t) => t.priority === 1)
  const rings = all.filter((it) => !own(it) || f.kind === 'person' || f.kind === 'group')

  const flowItems = z.flow.filter((g) => g.kind === 'person')
  return {
    rings: rings.slice(0, STORY_LIMIT),
    more: Math.max(0, rings.length - STORY_LIMIT),
    now: nowTask,
    mine: mineToday.filter((t) => t !== nowTask),
    flow: { count: flowItems.reduce((n, g) => n + g.items.length, 0), people: flowItems.length },
    total: all.length,
  }
}

/**
 * Порядок колец — чтобы ничего не упустить и время шло на главное:
 * 0 — ваш ход; 1 — горит срок (меньше 3 часов или прошёл); 2 — застряло у исполнителя; 3 — сегодня; 4 — завтра; 5 — на неделе; 6 — позже.
 * Внутри ступени: важное раньше, дальше по сроку.
 */
export function orderKey(it: LineItem, d: Pick<Data, 'tasks'>, now: Date, yourMove: boolean, isStuck: boolean): number[] {
  const due = it.ring.due
  const t = it.ring.taskId ? d.tasks.find((x) => x.id === it.ring.taskId) : undefined
  const day = due ? dayDiff(due, now) : Infinity
  const late = !!due && (t?.hasTime ? time(due) < now.getTime() : day < 0)
  const soon = !!t?.hasTime && time(due) - now.getTime() < 3 * 3600e3
  const hot = late || soon || !!it.ring.hot
  const tier = yourMove ? 0 : hot ? 1 : isStuck ? 2 : day <= 0 ? 3 : day === 1 ? 4 : day <= 7 ? 5 : 6
  const imp = it.ring.important || t?.priority === 1 ? 0 : 1
  // Последний ключ — дата создания: порядок не скачет, пока ничего не поменялось
  const born = t?.createdAt ? time(t.createdAt) : 0
  return [tier, imp, time(due), born]
}

const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
  return 0
}

/** Люди для фильтра: у кого есть открытые дела с владельцем, по числу дел. */
export function peopleWithDeals(d: D, now = new Date()): { id: string; n: number }[] {
  const items = (() => { const z = buildZones(d, now); return [...z.you, ...z.stuck, ...z.mine, ...z.flow.flatMap((g) => g.items), ...z.later] })()
  return d.people
    .map((p) => ({ id: p.id, n: items.filter((it) => involves(it, p.id, d)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
}

/** Подпись под кольцом: суть дела в две строки (см. core/meaning.ts). */
export function shortTitle(title: string): string {
  return ringLabel(title)
}

/** Творительный падеж имени для «Дела с Диной». Неизвестное окончание — как есть. */
export function withName(name: string): string {
  const n = name.trim().split(/\s+/)[0] ?? name
  if (/[жшчщц]а$/i.test(n)) return n.slice(0, -1) + 'ей'
  if (/а$/i.test(n)) return n.slice(0, -1) + 'ой'
  if (/я$/i.test(n)) return n.slice(0, -1) + 'ей'
  if (/й$/i.test(n)) return n.slice(0, -1) + 'ем'
  if (/[бвгдзклмнпрстфх]$/i.test(n)) return n + 'ом'
  if (/[жшчщц]$/i.test(n)) return n + 'ем'
  return n
}
