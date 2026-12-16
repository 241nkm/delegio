// Проекты: прогресс, вклад каждого (ассистент, владелец, люди), прогноз финиша и подсказка «что ускорит».

import { suggestFor } from '../ai/roles'
import { dayDiff, fmtDate, plural } from '../lib/format'
import type { Goal, Person, Task } from '../types'
import { isOverdue, sortTasks } from './metrics'

export interface ProjectStats {
  total: number
  done: number
  pct: number
  /** Доли сделанного от всех дел проекта, в процентах: ассистент, владелец, люди. */
  ai: number
  me: number
  team: number
  aiDone: number
  meDone: number
  teamDone: number
  next?: Task
  finish?: string
  /** На сколько дней прогноз позже срока; 0 — идём по плану. */
  slipDays: number
  blocker?: Task
  forecast: string
  ok: boolean
}

/** Шаг проекта: дело в проекте, но не регулярное (повторы живут отдельной строкой «Регулярно»). */
export const isStep = (t: Task) => !!t.goalId && !t.recur
/** Сделано по-настоящему: отменённые вместе с проектом не считаются. */
export const countsDone = (t: Task) => t.status === 'done' && !t.cancelled
export const goalStatus = (g: Goal) => g.status ?? 'active'
export const goalActive = (g: Goal) => goalStatus(g) === 'active'
/** Одно имя проекта на кольце, в адресе дела и в сообщениях. Полное имя — только в шапке проекта. */
export const goalName = (g: Goal) => g.short?.trim() || shortTitle(g.title)
/** Короткое имя из длинного: первые одно-два слова. */
export function shortTitle(title: string): string {
  const words = title.replace(/[«»"]/g, '').trim().split(/\s+/)
  const one = words[0] ?? ''
  const two = words.slice(0, 2).join(' ')
  return (two.length <= 16 ? two : one).replace(/[.,:;]$/, '')
}
/** Регулярные дела проекта: отдельной строкой, в «k из n» не входят. */
export const recurOfGoal = (goalId: string, tasks: Task[]): Task[] => tasks.filter((t) => t.goalId === goalId && !!t.recur && t.status !== 'done')

/** Шаги проекта (без регулярных). */
export const tasksOfGoal = (goalId: string, tasks: Task[]): Task[] => tasks.filter((t) => t.goalId === goalId && !t.recur)

export function projectStats(goal: Goal, tasks: Task[], now = new Date()): ProjectStats {
  const list = tasksOfGoal(goal.id, tasks)
  const done = list.filter(countsDone)
  const open = list.filter((t) => t.status !== 'done').sort(sortTasks)
  const total = list.filter((t) => !t.cancelled).length
  const share = (n: number) => (total ? (n / total) * 100 : 0)
  const aiDone = done.filter((t) => t.by === 'assistant').length
  const teamDone = done.filter((t) => t.assigneeId && t.by !== 'assistant').length
  const meDone = done.length - aiDone - teamDone

  // Прогноз: самый поздний срок открытых дел плюс то, на сколько уже отстаём
  const overdue = open.filter((t) => isOverdue(t, now)).sort((a, b) => new Date(a.due!).getTime() - new Date(b.due!).getTime())
  const blocker = overdue[0]
  const lag = blocker ? Math.max(1, -dayDiff(blocker.due!, now)) : 0
  const lastDue = Math.max(0, ...open.filter((t) => t.due).map((t) => new Date(t.due!).getTime()))
  const finish = lastDue ? new Date(lastDue + lag * 864e5).toISOString() : undefined
  const slipDays = goal.deadline && finish ? Math.max(0, dayDiff(finish, new Date(goal.deadline))) : lag

  let forecast: string
  let ok = true
  if (!total) forecast = 'В проекте пока нет дел'
  else if (!open.length) forecast = 'Готово: все дела закрыты'
  else if (slipDays > 0) {
    ok = false
    const days = `${slipDays} ${plural(slipDays, ['день', 'дня', 'дней'])}`
    forecast = blocker ? `Отстаём на ${days}. Держит: «${blocker.title}»` : `Финиш выходит на ${fmtDate(finish!, now)}: на ${days} позже срока`
  } else forecast = finish ? `Идёт по плану. Финиш: ${fmtDate(finish, now)}` : 'Идёт по плану'

  return {
    total, done: done.length, pct: total ? Math.round((done.length / total) * 100) : 0,
    ai: share(aiDone), me: share(meDone), team: share(teamDone), aiDone, meDone, teamDone,
    next: open[0], finish, slipDays, blocker, forecast, ok,
  }
}

export interface Boost {
  text: string
  /** Дело, к которому относится совет. */
  taskId?: string
  /** Кому можно поручить это дело прямо сейчас. */
  personId?: string
  action?: string
}

/** «Что ускорит?»: до трёх конкретных шагов, которые сдвинут финиш. */
export function boosts(goal: Goal, tasks: Task[], people: Person[], now = new Date()): Boost[] {
  const list = tasksOfGoal(goal.id, tasks)
  const open = list.filter((t) => t.status !== 'done').sort(sortTasks)
  const out: Boost[] = []
  const waitingOn = (id: string) => open.filter((t) => t.after?.includes(id)).length

  const overdue = open.filter((t) => isOverdue(t, now)).sort((a, b) => waitingOn(b.id) - waitingOn(a.id))[0]
  if (overdue) {
    const n = waitingOn(overdue.id)
    const who = people.find((p) => p.id === overdue.assigneeId)
    out.push({
      taskId: overdue.id,
      text: `Закрыть «${overdue.title}»: срок прошёл${n ? `, от него зависят ещё ${n} ${plural(n, ['дело', 'дела', 'дел'])}` : ''}.${who ? ` Исполнитель: ${who.name}.` : ''}`,
      action: who ? 'Напомнить' : 'Открыть',
    })
  }

  // Своё дело на ближайшие две недели, которое можно отдать человеку с подходящим профилем
  for (const t of open) {
    if (out.length >= 3) break
    if (t.assigneeId || t.by === 'assistant' || t.id === overdue?.id) continue
    if (t.due && dayDiff(t.due, now) > 14) continue
    const c = suggestFor(t.title, { people, tasks, spaceId: goal.spaceId, now })
    if (c) out.push({ taskId: t.id, personId: c.person.id, text: `Поручить «${t.title}»: подходит ${c.person.name} (${c.why}).`, action: 'Поручить' })
    if (out.filter((x) => x.personId).length >= 2) break
  }

  const blocked = open.find((t) => /Некому поручить/.test(t.notes ?? '') && !t.assigneeId)
  if (blocked && out.length < 3) out.push({ taskId: blocked.id, text: `«${blocked.title}» некому поручить: добавьте нужного человека в «Люди», и я предложу его сам.`, action: 'Открыть' })

  const longest = open.filter((t) => t.startAt && t.due).sort((a, b) => new Date(b.due!).getTime() - new Date(b.startAt!).getTime() - (new Date(a.due!).getTime() - new Date(a.startAt!).getTime()))[0]
  if (longest && out.length < 3) {
    const days = Math.round((new Date(longest.due!).getTime() - new Date(longest.startAt!).getTime()) / 864e5)
    if (days >= 21 && longest.id !== overdue?.id) out.push({ taskId: longest.id, text: `Самый долгий шаг: «${longest.title}», около ${days} ${plural(days, ['дня', 'дней', 'дней'])}. Всё, что для него нужно, стоит подготовить заранее.`, action: 'Открыть' })
  }
  if (!out.length) out.push({ text: open.length ? 'Узких мест не вижу: ближайшие дела идут в срок.' : 'Все дела закрыты.' })
  return out.slice(0, 3)
}

/** «Где остановились»: 1–2 предложения, чтобы вернуться в проект после перерыва. Без ИИ, по шагам. */
export function whereNow(goal: Goal, tasks: Task[], people: Person[], now = new Date()): string {
  const list = tasks.filter((t) => t.goalId === goal.id && !t.recur && !t.cancelled)
  if (!list.length) return ''
  const done = list.filter((t) => t.status === 'done').length
  const open = list.filter((t) => t.status !== 'done').sort(sortTasks)
  if (!open.length) return `Все ${list.length} ${plural(list.length, ['шаг', 'шага', 'шагов'])} сделаны.`
  const who = (t: Task) => (t.by === 'assistant' ? 'ассистент' : people.find((p) => p.id === t.assigneeId)?.name.split(' ')[0] ?? 'вы')
  const when = (t: Task) => (t.due ? ` до ${fmtDate(t.due, now)}` : '')
  const cur = open.find((t) => t.status === 'doing') ?? open[0]
  const late = open.filter((t) => isOverdue(t, now)).length
  const next = open.find((t) => t !== cur)
  const parts = [`Сделано ${done} из ${list.length}.`, `Сейчас: ${who(cur)} — ${cur.title.charAt(0).toLowerCase() + cur.title.slice(1)}${when(cur)}.`]
  if (late) parts.push(`Просрочено: ${late}.`)
  else if (next) parts.push(`Дальше: ${who(next)} — ${next.title.charAt(0).toLowerCase() + next.title.slice(1)}.`)
  return parts.join(' ')
}
