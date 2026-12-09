// «Пульс»: динамика владельца и людей, которым он поручает.
// Одна мера на всех: доля дел со сроком, закрытых вовремя. По ней строятся кольцо, линия за 8 недель и вывод одной фразой.

import { dayDiff, firstName, plural } from '../lib/format'
import type { Person, Task } from '../types'
import { isOverdue } from './metrics'

const DAY = 864e5
const WEEKS = 8

export interface Pulse {
  /** Доля дел в срок по неделям, от давней к текущей; null — в окне не было дел со сроком. */
  points: (number | null)[]
  /** Доля дел в срок за все 8 недель; null — данных ещё нет. */
  pct: number | null
  /** Изменение за месяц в процентных пунктах; null — сравнивать не с чем. */
  trend: number | null
  onTime: number
  late: number
  /** Дела в работе: уже у человека. */
  active: number
  /** Шаги планов, которые человеку ещё не отправлены: очередь не дошла или владелец не сказал «да». */
  planned: number
  overdueNow: number
}

/** Поручение ещё не у исполнителя: шаг плана ждёт своей очереди или сообщение ждёт «да» владельца. */
export const notSent = (t: Task): boolean => !!t.assigneeId && (t.announced === false || t.decision?.kind === 'draft')

/** Дела человека; для владельца (null) — его собственные: без исполнителя и не взятые ассистентом. */
export function tasksOf(personId: string | null, tasks: Task[]): Task[] {
  return personId ? tasks.filter((t) => t.assigneeId === personId) : tasks.filter((t) => !t.assigneeId && t.by !== 'assistant')
}

/** Сколько дел со сроком в окне (from, to] закрыто вовремя и сколько сорвано, по состоянию на конец окна. */
function share(list: Task[], from: number, to: number): { on: number; late: number } {
  let on = 0
  let late = 0
  const end = new Date(to)
  for (const t of list) {
    if (!t.due) continue
    const due = new Date(t.due).getTime()
    if (due <= from || due > to) continue
    const doneAt = t.status === 'done' && t.doneAt ? new Date(t.doneAt).getTime() : null
    if (doneAt !== null && doneAt <= to) {
      if (dayDiff(t.doneAt!, new Date(t.due)) <= 0) on++
      else late++
    } else if (dayDiff(t.due, end) < 0) late++
  }
  return { on, late }
}

const pctOf = (x: { on: number; late: number }): number | null => (x.on + x.late ? Math.round((x.on / (x.on + x.late)) * 100) : null)

export function pulseOf(personId: string | null, tasks: Task[], now = new Date()): Pulse {
  const list = tasksOf(personId, tasks)
  const t = now.getTime()
  // Каждая точка — скользящее окно в три недели: так линия не скачет от одного дела
  const points = Array.from({ length: WEEKS }, (_, k) => {
    const end = t - (WEEKS - 1 - k) * 7 * DAY
    return pctOf(share(list, end - 21 * DAY, end))
  })
  const all = share(list, t - WEEKS * 7 * DAY, t)
  const last = points[WEEKS - 1]
  const before = points[WEEKS - 5]
  const open = list.filter((x) => x.status !== 'done')
  const sent = open.filter((x) => !notSent(x))
  return {
    points,
    pct: pctOf(all),
    trend: last !== null && before !== null ? last - before : null,
    onTime: all.on,
    late: all.late,
    active: sent.length,
    planned: open.length - sent.length,
    overdueNow: sent.filter((x) => isOverdue(x, now)).length,
  }
}

export type Tone = 'ok' | 'mid' | 'bad' | 'none'

/** Цвет несёт смысл: зелёный — в срок, акцент — терпимо, красно-оранжевый — срывы. */
export function toneOf(pct: number | null): Tone {
  if (pct === null) return 'none'
  return pct >= 90 ? 'ok' : pct >= 80 ? 'mid' : 'bad'
}

export function trendMark(trend: number | null): { arrow: string; text: string; tone: Tone } {
  if (trend === null) return { arrow: '', text: 'нет данных', tone: 'none' }
  if (trend >= 5) return { arrow: '↑', text: 'растёт', tone: 'ok' }
  if (trend <= -5) return { arrow: '↓', text: 'падает', tone: 'bad' }
  return { arrow: '→', text: 'ровно', tone: 'none' }
}

const WEEKDAYS = ['воскресеньям', 'понедельникам', 'вторникам', 'средам', 'четвергам', 'пятницам', 'субботам']

/** Вывод одной фразой: что происходит с человеком и что с этим делать. */
export function insightOf(p: Pulse, person: Person | null, tasks: Task[], now = new Date()): string {
  const list = tasksOf(person?.id ?? null, tasks)
  if (!person) {
    if (p.pct === null) return 'Своих дел со сроком пока мало: динамика появится после первой недели.'
    const byDay = [0, 0, 0, 0, 0, 0, 0]
    for (const t of list) if (t.status === 'done' && t.doneAt && now.getTime() - new Date(t.doneAt).getTime() < WEEKS * 7 * DAY) byDay[new Date(t.doneAt).getDay()]++
    const best = byDay.indexOf(Math.max(...byDay))
    const day = Math.max(...byDay) >= 3 ? ` Больше всего дел вы закрываете по ${WEEKDAYS[best]}.` : ''
    if (p.overdueNow) return `Сейчас у вас ${p.overdueNow} ${plural(p.overdueNow, ['просроченное дело', 'просроченных дела', 'просроченных дел'])}: закройте или перенесите, чтобы список снова был честным.${day}`
    if (p.trend !== null && p.trend >= 10) return `Вы стали закрывать дела вовремя чаще: +${p.trend} п.п. за месяц.${day}`
    if (p.trend !== null && p.trend <= -10) return `За месяц доля дел в срок упала на ${-p.trend} п.п. Возможно, на день приходится слишком много: часть можно поручить.${day}`
    return `За 8 недель вовремя закрыто ${p.onTime} из ${p.onTime + p.late}.${day}`
  }
  const name = firstName(person.name)
  const queued = p.planned ? `В планах для него ${p.planned} ${plural(p.planned, ['дело', 'дела', 'дел'])}: поручения уйдут после вашего «да», когда до них дойдёт очередь.` : ''
  if (p.pct === null) return p.active ? `${name}: первые поручения ещё в работе. Динамика появится, когда закроются два-три дела со сроком.` : queued || 'Поручений со сроком пока не было. Динамика появится после первых двух-трёх дел.'
  const overdue = list.find((t) => t.status !== 'done' && !notSent(t) && isOverdue(t, now))
  if (overdue) return `Сейчас просрочено: «${overdue.title}». Напомните или сдвиньте срок, пока это не задержало остальное.`
  const hint = person.facts.find((f) => /срок|опазд|срыва|тянет|напомин/i.test(f))
  if (p.trend !== null && p.trend <= -10) return `За месяц доля дел в срок упала на ${-p.trend} п.п.${hint ? ` Вы запомнили: «${hint}».` : ' Помогает промежуточная точка: попросить показать черновик за день до срока.'}`
  if (p.active >= 4) return `В работе ${p.active} ${plural(p.active, ['дело', 'дела', 'дел'])}. Новое лучше отдать кому-то ещё или сдвинуть сроки.`
  if (p.trend !== null && p.trend >= 10) return `Растёт: +${p.trend} п.п. за месяц. Можно давать задачи сложнее.`
  if (p.pct >= 90) return `Стабильно сдаёт вовремя: ${p.onTime} из ${p.onTime + p.late} за 8 недель. Можно поручать без напоминаний.`
  if (p.pct < 70) return `Вовремя сдаёт ${p.pct}% дел.${hint ? ` Вы запомнили: «${hint}».` : ' Ставьте срок с запасом в день и просите показать промежуточный результат.'}`
  return `За 8 недель вовремя сдано ${p.onTime} из ${p.onTime + p.late}. Обычное опоздание: один-два дня.`
}

/** Чем человек занят прямо сейчас: ближайшее открытое дело. */
export function nowOf(personId: string | null, tasks: Task[]): Task | undefined {
  // Шаги плана, до которых очередь не дошла, и неотправленные черновики человек ещё не делает
  return tasksOf(personId, tasks)
    .filter((t) => t.status !== 'done' && !notSent(t))
    .sort((a, b) => (a.due ? new Date(a.due).getTime() : Infinity) - (b.due ? new Date(b.due).getTime() : Infinity))[0]
}

/** Кольцо дня владельца: сколько сегодняшних дел уже закрыто. */
export function dayRing(tasks: Task[], now = new Date()): { done: number; total: number } {
  const mine = tasksOf(null, tasks)
  const done = mine.filter((t) => t.status === 'done' && t.doneAt && dayDiff(t.doneAt, now) === 0).length
  const open = mine.filter((t) => t.status !== 'done' && t.due && dayDiff(t.due, now) <= 0).length
  return { done, total: done + open }
}
