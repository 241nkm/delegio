// Производные показатели: просрочки, индекс надёжности, прогноз срыва, автоплан дня, тихие часы.
// Чистые функции: получают данные и текущее время, ничего не меняют.

import { dayDiff } from '../lib/format'
import type { CalEvent, Person, Settings, Task } from '../types'

export function isOverdue(t: Task, now = new Date()): boolean {
  if (t.status === 'done' || !t.due) return false
  return t.hasTime ? new Date(t.due) < now : dayDiff(t.due, now) < 0
}

export interface Reliability {
  /** Доля поручений, закрытых в срок, в процентах; null — данных пока нет. */
  score: number | null
  done: number
  onTime: number
  overdueNow: number
  active: number
}

/** Индекс надёжности человека. Считается только по поручениям со сроком, чтобы его можно было объяснить и оспорить. */
export function reliability(personId: string, tasks: Task[], now = new Date()): Reliability {
  const mine = tasks.filter((t) => t.assigneeId === personId)
  const done = mine.filter((t) => t.status === 'done')
  const onTime = done.filter((t) => !t.due || !t.doneAt || dayDiff(t.doneAt, now) <= dayDiff(t.due, now)).length
  const overdueNow = mine.filter((t) => isOverdue(t, now)).length
  const total = done.length + overdueNow
  const active = mine.length - done.length
  if (!total) return { score: null, done: 0, onTime: 0, overdueNow, active }
  return { score: Math.round((onTime / total) * 100), done: done.length, onTime, overdueNow, active }
}

export interface Risk {
  level: 'high' | 'mid'
  why: string
}

/** Прогноз срыва срока по поручению или своему делу. */
export function riskOf(t: Task, tasks: Task[], now = new Date()): Risk | null {
  if (t.status === 'done' || t.status === 'review' || !t.due) return null
  if (isOverdue(t, now)) return { level: 'high', why: 'Срок прошёл' }
  const diff = dayDiff(t.due, now)
  if (t.assigneeId) {
    const r = reliability(t.assigneeId, tasks, now)
    if (r.score !== null && r.score < 70 && diff <= 2 && t.status === 'todo')
      return { level: 'high', why: `Исполнитель срывает ${100 - r.score}% сроков и ещё не начал` }
    if (diff <= 0 && t.status === 'todo') return { level: 'mid', why: 'Срок сегодня, а работа не начата' }
    if (r.active >= 4 && diff <= 2) return { level: 'mid', why: `У исполнителя ${r.active} активных поручений` }
  } else if (diff <= 0 && t.status === 'todo' && t.priority === 1) {
    return { level: 'mid', why: 'Важное дело на сегодня не начато' }
  }
  return null
}

export interface Slot {
  start: Date
  end: Date
  title: string
  kind: 'event' | 'task'
  id: string
  /** true — время задано человеком; false — окно подобрал ассистент. */
  fixed: boolean
}

function roundUp15(d: Date): Date {
  const x = new Date(d)
  x.setMinutes(Math.ceil(x.getMinutes() / 15) * 15, 0, 0)
  return x
}

/**
 * Автоплан дня: встречи и дела со временем стоят на месте, остальные дела на сегодня
 * раскладываются по свободным окнам без наложений. Что не поместилось, возвращается отдельно.
 */
export function autoplan(
  tasks: Task[],
  events: CalEvent[],
  settings: Pick<Settings, 'workStart' | 'workEnd'>,
  /** null — все пространства сразу: день у человека один. */
  spaceId: string | null,
  now = new Date(),
): { slots: Slot[]; overflow: Task[] } {
  const at = (h: number) => {
    const d = new Date(now)
    d.setHours(h, 0, 0, 0)
    return d
  }
  const slots: Slot[] = []
  for (const e of events)
    if ((spaceId === null || e.spaceId === spaceId) && dayDiff(e.start, now) === 0)
      slots.push({ start: new Date(e.start), end: new Date(e.end), title: e.title, kind: 'event', id: e.id, fixed: true })

  const mine = tasks.filter((t) => (spaceId === null || t.spaceId === spaceId) && !t.assigneeId && t.by !== 'assistant' && t.status !== 'done' && t.due && dayDiff(t.due, now) <= 0)
  const timedToday = (t: Task) => !!t.hasTime && dayDiff(t.due!, now) === 0
  for (const t of mine.filter(timedToday)) {
    const start = new Date(t.due!)
    slots.push({ start, end: new Date(start.getTime() + (t.durationMin ?? 30) * 60000), title: t.title, kind: 'task', id: t.id, fixed: true })
  }

  const flex = mine
    .filter((t) => !timedToday(t))
    .sort((a, b) => a.priority - b.priority || dayDiff(a.due!, now) - dayDiff(b.due!, now))
  const overflow: Task[] = []
  const endDay = at(settings.workEnd)
  let cursor = new Date(Math.max(at(settings.workStart).getTime(), roundUp15(now).getTime()))
  for (const t of flex) {
    const dur = (t.durationMin ?? 30) * 60000
    let placed = false
    while (cursor.getTime() + dur <= endDay.getTime()) {
      const from = cursor.getTime()
      const clash = slots.find((x) => x.start.getTime() < from + dur && x.end.getTime() > from)
      if (clash) {
        cursor = new Date(clash.end.getTime() + 10 * 60000)
        continue
      }
      slots.push({ start: new Date(from), end: new Date(from + dur), title: t.title, kind: 'task', id: t.id, fixed: false })
      cursor = new Date(from + dur + 10 * 60000)
      placed = true
      break
    }
    if (!placed) overflow.push(t)
  }
  slots.sort((a, b) => a.start.getTime() - b.start.getTime())
  return { slots, overflow }
}

/** Попадает ли момент в тихие часы (интервал может переходить через полночь). */
export function inQuietHours(d: Date, s: Pick<Settings, 'quietFrom' | 'quietTo'>): boolean {
  const h = d.getHours()
  if (s.quietFrom === s.quietTo) return false
  return s.quietFrom < s.quietTo ? h >= s.quietFrom && h < s.quietTo : h >= s.quietFrom || h < s.quietTo
}

/** Ближайший момент, когда тихие часы закончатся. */
export function quietEnd(d: Date, s: Pick<Settings, 'quietFrom' | 'quietTo'>): Date {
  const x = new Date(d)
  x.setMinutes(0, 0, 0)
  x.setHours(s.quietTo)
  if (x <= d) x.setDate(x.getDate() + 1)
  return x
}

/** Действующий уровень самостоятельности с человеком: меньший из общего и личного. */
export function levelWith(p: Pick<Person, 'autonomy'>, s: Pick<Settings, 'aiAutonomy'>): 0 | 1 | 2 {
  return Math.min(p.autonomy, s.aiAutonomy) as 0 | 1 | 2
}

/**
 * Можно ли готовить сообщения человеку. Пока сообщения отправляет сам владелец из своего мессенджера,
 * согласие на переписку с ассистентом не нужно; нельзя только тем, кто просил не писать.
 */
export function canMessage(p: Pick<Person, 'consent'>): boolean {
  return p.consent.status !== 'stopped'
}

export function sortTasks(a: Task, b: Task): number {
  const da = a.due ? new Date(a.due).getTime() : Infinity
  const db = b.due ? new Date(b.due).getTime() : Infinity
  return da - db || a.priority - b.priority
}
