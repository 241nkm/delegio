// «Одна линия»: дневные дела, проекты и сроки на одной оси времени.
// Проект стоит на линии одной строкой с кольцом и раскрывается в ветку своих шагов.
// Свёрнутый проект всё равно показывает шаги, где нужен ваш ход или что-то застряло.
// Чистые функции: только данные и время, без интерфейса.

import { dayDiff } from '../lib/format'
import type { Data, Goal, Task } from '../types'
import { buildRings, taskRing, type Flag, type RingInfo } from './rings'

export type Bucket = 'late' | 'today' | 'tomorrow' | 'week' | 'later' | 'none'

export const BUCKET_TITLE: Record<Bucket, string> = {
  late: 'Срок прошёл',
  today: 'Сегодня',
  tomorrow: 'Завтра',
  week: 'На неделе',
  later: 'Позже',
  none: 'Без срока',
}

const ORDER: Bucket[] = ['late', 'today', 'tomorrow', 'week', 'later', 'none']

/** Шаг проекта на ветке. phase — подпись этапа, если с этого шага начинается новый этап. */
export interface StepRow {
  ring: RingInfo
  task: Task
  phase?: string
}

export interface LineItem {
  ring: RingInfo
  /** Для проекта: все шаги по порядку этапов и сроков. */
  steps?: StepRow[]
  /** Для проекта: шаги, которые видны и в свёрнутом виде (ваш ход и застрявшие). */
  urgent?: StepRow[]
}

export interface LineSection {
  bucket: Bucket
  title: string
  items: LineItem[]
}

/** В какой отрезок линии попадает срок. Без срока, но со знаком «ваш ход» — в «Сегодня». */
export function bucketOf(due: string | undefined, flag: Flag, now = new Date()): Bucket {
  if (!due) return flag === 'you' ? 'today' : 'none'
  const d = dayDiff(due, now)
  if (d < 0) return 'late'
  if (d === 0) return 'today'
  if (d === 1) return 'tomorrow'
  if (d <= 7) return 'week'
  return 'later'
}

const time = (iso?: string) => (iso ? new Date(iso).getTime() : Infinity)

/** Шаги проекта по порядку: этап, затем начало и срок. Новый этап получает подпись. */
export function projectSteps(g: Goal, d: Pick<Data, 'tasks' | 'people' | 'messages'>, now = new Date()): StepRow[] {
  const phases = g.phases ?? []
  const idx = (t: Task) => {
    const i = t.phase ? phases.indexOf(t.phase) : -1
    return i < 0 ? phases.length : i
  }
  const list = d.tasks
    .filter((t) => t.goalId === g.id && !t.recur)
    .sort((a, b) => idx(a) - idx(b) || time(a.startAt ?? a.due) - time(b.startAt ?? b.due) || time(a.due) - time(b.due) || a.createdAt.localeCompare(b.createdAt))
  let last: string | undefined = '\u0000'
  return list.map((t) => {
    const phase = phases.length > 1 && t.phase && t.phase !== last ? t.phase : undefined
    if (t.phase !== undefined) last = t.phase
    return { ring: taskRing(t, d, now), task: t, phase }
  })
}

const FLAG_ORDER: Record<Flag, number> = { you: 0, stuck: 1, none: 2 }

/** Ближайший открытый срок проекта: по нему проект стоит на линии. */
function projectDue(steps: StepRow[], g: Goal): string | undefined {
  const open = steps.filter((s) => s.task.status !== 'done' && s.task.due).sort((a, b) => time(a.task.due) - time(b.task.due))
  return open[0]?.task.due ?? g.deadline
}

/** Вся линия: отрезки времени, в каждом дела и проекты. Сначала то, где нужен ход, потом по сроку. */
export function buildLine(d: Pick<Data, 'tasks' | 'goals' | 'people' | 'messages' | 'memos'>, now = new Date()): LineSection[] {
  const rings = buildRings(d, now)
  const sections = new Map<Bucket, LineItem[]>()
  for (const r of rings) {
    let item: LineItem = { ring: r }
    let due = r.due
    if (r.kind === 'goal' && r.goalId) {
      const g = d.goals.find((x) => x.id === r.goalId)!
      const steps = projectSteps(g, d, now)
      due = projectDue(steps, g)
      item = { ring: { ...r, due }, steps, urgent: steps.filter((s) => s.task.status !== 'done' && s.ring.flag !== 'none') }
    }
    const b = bucketOf(due, r.flag, now)
    if (!sections.has(b)) sections.set(b, [])
    sections.get(b)!.push(item)
  }
  return ORDER.filter((b) => sections.has(b)).map((b) => ({
    bucket: b,
    title: BUCKET_TITLE[b],
    items: sections.get(b)!.sort((x, y) => FLAG_ORDER[x.ring.flag] - FLAG_ORDER[y.ring.flag] || time(x.ring.due) - time(y.ring.due)),
  }))
}

/** Всё, где мяч у человека: его открытые дела со всех проектов, по сроку. */
export function personLine(personId: string, d: Pick<Data, 'tasks' | 'goals' | 'people' | 'messages'>, now = new Date()): { ring: RingInfo; task: Task; project?: string }[] {
  return d.tasks
    .filter((t) => t.assigneeId === personId && t.status !== 'done')
    .map((t) => ({ ring: taskRing(t, d, now), task: t, project: d.goals.find((g) => g.id === t.goalId)?.title }))
    .sort((a, b) => FLAG_ORDER[a.ring.flag] - FLAG_ORDER[b.ring.flag] || time(a.task.due) - time(b.task.due))
}

/** Люди, у которых сейчас есть открытые поручения: для ленты аватаров над линией. */
export function busyPeople(d: Pick<Data, 'tasks' | 'people'>): { id: string; name: string; color: string; open: number; flagged: boolean }[] {
  return d.people
    .map((p) => {
      const open = d.tasks.filter((t) => t.assigneeId === p.id && t.status !== 'done')
      return { id: p.id, name: p.name, color: p.color, open: open.length, flagged: open.some((t) => t.status === 'review' || !!t.decision) }
    })
    .filter((x) => x.open > 0)
    .sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.open - a.open)
}
