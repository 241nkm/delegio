// Кольца-сторис: лента колец дел сверху главного экрана и спокойная часть под ней.
// Слева всегда то, что ждёт владельца (ваш ход, потом застрявшее), дальше спокойные дела по сроку.
// Фильтр один: все, сфера (Работа/Дом) или человек — «встретился с Диной: что с ней обсудить».
// Чистые функции: только данные и время, без интерфейса.

import { dayDiff } from '../lib/format'
import type { Data, Task } from '../types'
import type { LineItem } from './line'
import { buildZones } from './zones'

/** Больше десяти колец почти не листают: остальное — за кольцом «+N». */
export const STORY_LIMIT = 10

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
  const imp = (it: LineItem) => {
    const t = it.ring.taskId ? d.tasks.find((x) => x.id === it.ring.taskId) : undefined
    return t?.priority === 1 ? 0 : 1
  }
  const calm = [...z.mine, ...z.flow.flatMap((g) => g.items), ...z.later]
    .sort((a, b) => imp(a) - imp(b) || time(a.ring.due) - time(b.ring.due))
  let all = [...z.you, ...z.stuck, ...calm]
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

/** Люди для фильтра: у кого есть открытые дела с владельцем, по числу дел. */
export function peopleWithDeals(d: D, now = new Date()): { id: string; n: number }[] {
  const items = (() => { const z = buildZones(d, now); return [...z.you, ...z.stuck, ...z.mine, ...z.flow.flatMap((g) => g.items), ...z.later] })()
  return d.people
    .map((p) => ({ id: p.id, n: items.filter((it) => involves(it, p.id, d)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
}

const VERB = /(ть|ться|ти)$/i
const SMALL = new Set(['в', 'во', 'на', 'за', 'к', 'ко', 'с', 'со', 'у', 'о', 'об', 'для', 'по', 'до', 'от', 'из', 'и', 'а', 'не'])

/** Короткая подпись под кольцом, до 10 знаков: без глагола в начале и без предлогов в конце. */
export function shortTitle(title: string): string {
  const words = title.replace(/[«»"“”.,:;!?]/g, '').split(/\s+/).filter(Boolean)
  while (words.length > 1 && VERB.test(words[0])) words.shift()
  let out = words[0] ?? title
  const next = words[1]
  if (next && !SMALL.has(next.toLowerCase()) && (out + ' ' + next).length <= 11) out += ' ' + next
  out = out.charAt(0).toUpperCase() + out.slice(1)
  return out.length > 10 ? out.slice(0, 9).trimEnd() + '…' : out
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
