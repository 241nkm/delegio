// Кольца дел: у каждого дела и проекта одно кольцо. Пока всё идёт своим чередом, в кольце нет знаков.
// Застряло у исполнителя — жёлтый треугольник. Нужен ход владельца — значок «ваш ход».
// Чистые функции: по данным и времени решают, что показать и почему.

import { dayDiff, firstName, fmtDue, plural } from '../lib/format'
import type { Data, Goal, Memo, Task } from '../types'
import { isPending } from './channels'
import { stageOf } from './delegation'
import { nearPlace, PLACE_NEAR } from './place'
import { memoAlert, memoTitle } from './feed'
import { isOverdue, riskOf } from './metrics'
import { notSent } from './pulse'

export type Flag = 'none' | 'stuck' | 'you'

export interface RingInfo {
  /** Ключ кольца: task:…, goal:…, memo:… */
  id: string
  kind: 'task' | 'goal' | 'memo'
  title: string
  /** Прогресс от 0 до 100. */
  pct: number
  flag: Flag
  /** Почему стоит знак: одна короткая фраза. Пусто, если всё идёт своим чередом. */
  why: string
  /** Кто делает и когда срок. */
  sub: string
  /** Что открыть по нажатию. */
  taskId?: string
  goalId?: string
  memoId?: string
  /** Срок для сортировки. */
  due?: string
  mine: boolean
}

const SILENT_MS = 48 * 3600e3
const SOON_MS = 15 * 60e3

const days = (n: number) => `${n} ${plural(n, ['день', 'дня', 'дней'])}`

/** Состояние одного дела: прогресс, знак и причина. */
export function taskRing(t: Task, d: Pick<Data, 'people' | 'messages' | 'tasks'>, now = new Date()): RingInfo {
  const p = d.people.find((x) => x.id === t.assigneeId)
  const name = p ? firstName(p.name) : ''
  const about = d.messages.filter((m) => m.taskId === t.id && m.from === 'assistant' && m.state !== 'cancelled')
  const pending = about.filter((m) => isPending(m, now))
  const handed = about.filter((m) => m.handed && m.handed !== 'old')
  const check = t.checklist?.length ? t.checklist.filter((c) => c.done).length / t.checklist.length : null

  let pct: number
  if (t.status === 'done') pct = 100
  else if (p) pct = t.status === 'review' ? 90 : t.status === 'doing' ? 60 : notSent(t) ? 5 : pending.length && !handed.length ? 15 : 30
  else pct = check !== null ? Math.round(check * 90) : t.status === 'doing' ? 50 : t.status === 'review' ? 90 : 0

  let flag: Flag = 'none'
  let why = ''
  const dec = t.decision
  const late = isOverdue(t, now)
  const lateBy = t.due ? -dayDiff(t.due, now) : 0
  if (t.status === 'done') {
    // готово: знаков нет
  } else if (dec) {
    flag = 'you'
    why = dec.kind === 'accept' ? `${name || 'Исполнитель'} говорит: готово. Примите или верните`
      : dec.kind === 'reschedule' ? `${name || 'Исполнитель'} просит другой срок: ${fmtDue(dec.due, dec.hasTime, now)}`
      : dec.kind === 'question' ? dec.text
      : `Поручение готово: осталось отправить${name ? `, ${name}` : ''}`
  } else if (p && t.announced === false) {
    // шаг плана ждёт своей очереди: знаков нет
  } else if (p && pending.length) {
    flag = 'you'
    why = `Сообщение готово: отправьте, ${name}`
  } else if (p) {
    const risk = riskOf(t, d.tasks, now)
    const last = handed[handed.length - 1]
    if (late) { flag = 'stuck'; why = lateBy > 0 ? `Срок прошёл ${days(lateBy)} назад` : 'Срок прошёл' }
    else if (risk) { flag = 'stuck'; why = risk.why }
    else if (t.status === 'todo' && last && now.getTime() - new Date(last.handed!).getTime() > SILENT_MS) { flag = 'stuck'; why = `${name} молчит больше двух дней` }
  } else if (t.by !== 'assistant') {
    if (t.place && nearPlace(t.place, now.getTime())) { flag = 'you'; why = `Вы ${PLACE_NEAR[t.place]}: самое время` }
    else if (late) { flag = 'you'; why = lateBy > 0 ? `Срок прошёл ${days(lateBy)} назад` : 'Срок прошёл' }
    else if (t.due && t.hasTime && new Date(t.due).getTime() - now.getTime() < SOON_MS) { flag = 'you'; why = `Пора: ${fmtDue(t.due, true, now)}` }
    else if (t.due && !t.hasTime && dayDiff(t.due, now) === 0) { flag = 'you'; why = 'Срок сегодня' }
  }

  const who = t.by === 'assistant' ? 'Ассистент' : p ? p.name : 'Вы'
  const when = t.status === 'done' ? 'готово' : t.due ? fmtDue(t.due, t.hasTime, now) : t.place ? `напомню ${PLACE_NEAR[t.place]}` : 'без срока'
  const stage = p && t.status !== 'done' ? stageOf(t, d, now) : null
  return { id: 'task:' + t.id, kind: 'task', title: t.title, pct, flag, why, sub: `${who}${stage ? ` · ${stage.short}` : ''} · ${when}`, taskId: t.id, due: t.due, mine: !p }
}

/** Проект: доля закрытых шагов; знак берётся от самого срочного шага. */
export function goalRing(g: Goal, d: Pick<Data, 'people' | 'messages' | 'tasks'>, now = new Date()): RingInfo | null {
  const steps = d.tasks.filter((t) => t.goalId === g.id)
  if (!steps.length) return null
  const done = steps.filter((t) => t.status === 'done').length
  const open = steps.filter((t) => t.status !== 'done').map((t) => taskRing(t, d, now))
  const byDue = (a: RingInfo, b: RingInfo) => (a.due ? new Date(a.due).getTime() : Infinity) - (b.due ? new Date(b.due).getTime() : Infinity)
  const you = open.filter((r) => r.flag === 'you').sort(byDue)
  const stuck = open.filter((r) => r.flag === 'stuck').sort(byDue)
  const top = you[0] ?? stuck[0]
  const n = you.length || stuck.length
  const why = top ? (n > 1 ? `${you.length ? 'Ждут вас' : 'Застряли'}: ${n}. Первое: ${top.title}` : `${top.title}. ${top.why}`) : ''
  return {
    id: 'goal:' + g.id, kind: 'goal', title: g.title, pct: Math.round((done / steps.length) * 100),
    flag: you.length ? 'you' : stuck.length ? 'stuck' : 'none', why,
    sub: `Проект · ${done} из ${steps.length}`, goalId: g.id, taskId: top?.taskId, due: top?.due ?? g.deadline, mine: true,
  }
}

function memoRing(m: Memo, d: Pick<Data, 'tasks' | 'people'>, now: Date): RingInfo | null {
  const a = memoAlert(m, d, now)
  if (!a.active) return null
  const span = Math.max(m.leadDays, 1)
  return {
    id: 'memo:' + m.id, kind: 'memo', title: m.title, pct: Math.max(0, Math.min(100, Math.round(((span - a.days) / span) * 100))),
    // Срок далеко — кольцо просто заполняется; знак появляется за неделю до срока
    flag: a.days <= 7 ? 'you' : 'none', why: a.days <= 7 ? memoTitle(a).replace(m.title + ': ', '').replace(/^./, (c) => c.toUpperCase()) : '', sub: `Память о сроках · ${memoTitle(a).replace(m.title + ': ', '')}`, memoId: m.id, due: m.until, mine: true,
  }
}

const ORDER: Record<Flag, number> = { you: 0, stuck: 1, none: 2 }

/** Все кольца главного экрана: открытые дела, проекты и сроки, о которых пора вспомнить. Сначала те, где нужен ход. */
export function buildRings(d: Pick<Data, 'tasks' | 'goals' | 'people' | 'messages' | 'memos'>, now = new Date()): RingInfo[] {
  const out: RingInfo[] = []
  for (const g of d.goals) {
    const r = goalRing(g, d, now)
    if (r && r.pct < 100) out.push(r)
  }
  for (const t of d.tasks) {
    if (t.status === 'done' || t.by === 'assistant') continue
    if (t.goalId && d.goals.some((g) => g.id === t.goalId)) continue
    out.push(taskRing(t, d, now))
  }
  for (const m of d.memos) {
    const r = memoRing(m, d, now)
    if (r) out.push(r)
  }
  const time = (r: RingInfo) => (r.due ? new Date(r.due).getTime() : Infinity)
  return out.sort((a, b) => ORDER[a.flag] - ORDER[b.flag] || time(a) - time(b))
}

/** Дела, закрытые сегодня: их показываем свёрнуто, чтобы был виден итог дня. */
export function doneToday(d: Pick<Data, 'tasks' | 'people' | 'messages'>, now = new Date()): RingInfo[] {
  return d.tasks.filter((t) => t.status === 'done' && t.doneAt && dayDiff(t.doneAt, now) === 0 && t.by !== 'assistant').map((t) => taskRing(t, d, now))
}
