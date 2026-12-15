// Итоги: что дают все надиктованные за день дела. По сферам (работа, дом), по важности и за неделю.
// Цель — не «тетрадка сверху вниз», а ответ на вопрос «как идут дела и что сделать первым».

import { dayDiff } from '../lib/format'
import type { Data, Task } from '../types'
import { isOverdue } from './metrics'

export interface SphereStat {
  id: string
  name: string
  /** Сделано сегодня. */
  done: number
  /** Дел на сегодня: сделанные сегодня плюс открытые со сроком до конца дня или просроченные. */
  total: number
  /** Сколько из открытых просрочено. */
  late: number
}

export interface Results {
  spheres: SphereStat[]
  important: { done: number; total: number; open: Task[] }
  week: { done: number; byPeople: number; onTimePct: number | null; late: number }
  /** Одна фраза о главном: с чего начать или как идёт. */
  advice: string
}

const doneOn = (t: Task, now: Date) => t.status === 'done' && !!t.doneAt && dayDiff(t.doneAt, now) === 0 && t.by !== 'assistant'
const dueToday = (t: Task, now: Date) => t.status !== 'done' && !!t.due && dayDiff(t.due, now) <= 0

export function resultsOf(d: Pick<Data, 'tasks' | 'spaces'>, now = new Date()): Results {
  const tasks = d.tasks.filter((t) => t.by !== 'assistant')
  const today = tasks.filter((t) => doneOn(t, now) || dueToday(t, now))
  const spheres = d.spaces.map((s) => {
    const mine = today.filter((t) => t.spaceId === s.id)
    return { id: s.id, name: s.name, done: mine.filter((t) => t.status === 'done').length, total: mine.length, late: mine.filter((t) => isOverdue(t, now)).length }
  }).filter((s) => s.total > 0)

  // Важное: открытое со сроком в ближайшую неделю или без срока, и сделанное сегодня
  const impOpen = tasks.filter((t) => t.priority === 1 && t.status !== 'done' && (!t.due || dayDiff(t.due, now) <= 7))
    .sort((a, b) => (a.due ? dayDiff(a.due, now) : 99) - (b.due ? dayDiff(b.due, now) : 99))
  const impDone = tasks.filter((t) => t.priority === 1 && doneOn(t, now)).length

  const week = tasks.filter((t) => t.status === 'done' && t.doneAt && dayDiff(t.doneAt, now) > -7)
  const timed = week.filter((t) => t.due)
  const onTime = timed.filter((t) => new Date(t.doneAt!).getTime() <= new Date(t.due!).getTime() + (t.hasTime ? 0 : 24 * 3600e3)).length
  const late = tasks.filter((t) => isOverdue(t, now)).length

  const first = impOpen[0]
  const advice = first
    ? `Сначала важное: «${first.title}»${first.due && dayDiff(first.due, now) <= 0 ? ', срок сегодня' : ''}.`
    : late ? `Просрочено ${late}: перенесите или поручите, чтобы не висело.`
    : today.length && today.every((t) => t.status === 'done') ? 'На сегодня всё сделано. Хороший день.'
    : week.length ? `За неделю закрыто ${week.length}. Так держать.`
    : 'Скажите дело или цель большой кнопкой внизу: я разложу и напомню.'

  return {
    spheres,
    important: { done: impDone, total: impDone + impOpen.length, open: impOpen.slice(0, 3) },
    week: { done: week.length, byPeople: week.filter((t) => t.assigneeId).length, onTimePct: timed.length ? Math.round((onTime / timed.length) * 100) : null, late },
    advice,
  }
}
