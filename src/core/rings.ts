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
import { countsDone, goalActive, goalName } from './projects'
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
  /** Горит срок: текст плашки на кольце («19:00», «−2 д»). */
  hot?: string
  /** Важное: дуга толще, подпись жирнее. */
  important?: boolean
  /** Проект: дуга отрезками по шагам. */
  segments?: { n: number; done: number }
  /** Кто делает: id людей или 'ai'. Своё дело — пусто. */
  who?: string[]
  /** Вторая строка подписи: что сейчас («ваш ход», «через 40 мин», «Дина · пт»). */
  now?: string
  /** Короткое имя проекта для подписи. */
  short?: string
  /** Сколько решений ждут владельца в проекте: цифра в чёрной точке, если больше одного. */
  need?: number
  /** Регулярное дело: подпись «каждую неделю», сплошная дуга. */
  recur?: string
}

const RECUR_LABEL: Record<string, string> = { daily: 'каждый день', weekdays: 'по будням', weekly: 'каждую неделю', monthly: 'каждый месяц' }
export const recurLabel = (r?: string | null) => (r ? RECUR_LABEL[r] ?? '' : '')

const SILENT_MS = 48 * 3600e3
const SOON_MS = 15 * 60e3

const days = (n: number) => `${n} ${plural(n, ['день', 'дня', 'дней'])}`
const HOT_MS = 3 * 3600e3
const pad = (n: number) => String(n).padStart(2, '0')

/** Горит ли срок: до него меньше 3 часов или он прошёл. Плашка и вторая строка подписи. */
export function hotOf(t: Pick<Task, 'due' | 'hasTime' | 'status'>, now = new Date()): { badge: string; line: string } | null {
  if (!t.due || t.status === 'done') return null
  const at = new Date(t.due)
  const ms = at.getTime() - now.getTime()
  if (!t.hasTime) {
    const dd = dayDiff(t.due, now)
    return dd < 0 ? { badge: `−${-dd} д`, line: 'просрочено' } : null
  }
  if (ms < 0) {
    const h = Math.floor(-ms / 3600e3)
    return { badge: h >= 24 ? `−${Math.floor(h / 24)} д` : h >= 1 ? `−${h} ч` : `−${Math.max(1, Math.round(-ms / 60e3))} мин`, line: 'просрочено' }
  }
  if (ms > HOT_MS) return null
  const m = Math.round(ms / 60e3)
  return { badge: `${pad(at.getHours())}:${pad(at.getMinutes())}`, line: m < 60 ? `через ${Math.max(1, m)} мин` : `через ${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ''}` }
}

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
/** Срок коротко для подписи под кольцом: «19:00», «завтра», «пт», «28 дек». */
function shortDue(iso: string, hasTime: boolean | undefined, now: Date): string {
  const d = new Date(iso)
  const dd = dayDiff(iso, now)
  if (dd === 0) return hasTime ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : 'сегодня'
  if (dd === 1) return 'завтра'
  if (dd > 1 && dd < 7) return WD[d.getDay()]
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '')
}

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
  const hot = t.status === 'done' ? null : hotOf(t, now)
  const whoIds = t.by === 'assistant' ? ['ai'] : [...(p ? [p.id] : []), ...(t.withIds ?? []).filter((x) => x !== p?.id)]
  const nowLine = flag === 'you' ? (dec?.kind === 'accept' ? 'принять работу' : dec?.kind === 'draft' || pending.length ? 'отправить' : 'ваш ход')
    : hot ? hot.line
    : flag === 'stuck' && why.includes('молчит') ? 'молчит'
    : [name, t.due ? shortDue(t.due, t.hasTime, now) : t.place ? (t.place === 'home' ? 'дома' : 'на работе') : ''].filter(Boolean).join(' · ')
  const rl = t.recur ? recurLabel(t.recur) : ''
  return { id: 'task:' + t.id, kind: 'task', title: t.title, pct, flag, why, sub: `${who}${stage ? ` · ${stage.short}` : ''} · ${when}`, taskId: t.id, due: t.due, mine: !p,
    hot: hot?.badge, important: t.priority === 1, who: whoIds, now: flag === 'none' && !hot && rl ? rl : nowLine, ...(rl ? { recur: rl } : {}) }
}

const time = (iso?: string) => (iso ? new Date(iso).getTime() : Infinity)

/** Проект: доля закрытых шагов; знак берётся от самого срочного шага. */
export function goalRing(g: Goal, d: Pick<Data, 'people' | 'messages' | 'tasks'>, now = new Date()): RingInfo | null {
  // Шаги проекта: регулярные дела и отменённые не считаются — «2 из 5 готово» значит именно готово
  const steps = d.tasks.filter((t) => t.goalId === g.id && !t.recur && !t.cancelled)
  if (!steps.length) return null
  const done = steps.filter(countsDone).length
  const open = steps.filter((t) => t.status !== 'done').map((t) => taskRing(t, d, now))
  const byDue = (a: RingInfo, b: RingInfo) => (a.due ? new Date(a.due).getTime() : Infinity) - (b.due ? new Date(b.due).getTime() : Infinity)
  const you = open.filter((r) => r.flag === 'you').sort(byDue)
  const stuck = open.filter((r) => r.flag === 'stuck').sort(byDue)
  const top = you[0] ?? stuck[0]
  const n = you.length || stuck.length
  const why = top ? (n > 1 ? `${you.length ? 'Ждут вас' : 'Застряли'}: ${n}. Первое: ${top.title}` : `${top.title}. ${top.why}`) : ''
  const openSteps = steps.filter((t) => t.status !== 'done')
  const hotStep = openSteps.map((t) => ({ t, h: hotOf(t, now) })).filter((x) => x.h).sort((a, b) => time(a.t.due) - time(b.t.due))[0]
  const ids = [...new Set(openSteps.flatMap((t) => (t.by === 'assistant' ? ['ai'] : t.assigneeId ? [t.assigneeId] : [])))]
  // Дело группе: пока никто не ответил — «отправлено N, ждём», а не «0%»
  const heard = (t: Task) => d.messages.some((m) => m.taskId === t.id && m.from === 'them') || t.status !== 'todo'
  const waiting = g.group && !steps.some(heard) ? `отправлено ${steps.length}, ждём` : ''
  const cur = openSteps.find((t) => t.status === 'doing') ?? openSteps.sort((a, b) => time(a.due) - time(b.due))[0]
  const flag: Flag = you.length ? 'you' : stuck.length ? 'stuck' : 'none'
  const nowLine = flag === 'you' ? 'ваш ход' : hotStep ? hotStep.h!.line : waiting || (g.group ? `${done} из ${steps.length} готово` : `${done}/${steps.length}${cur ? ` · ${cur.title.split(/\s+/)[0].toLowerCase()}` : ''}`)
  return {
    id: 'goal:' + g.id, kind: 'goal', title: g.title, pct: Math.round((done / steps.length) * 100),
    flag, why,
    sub: `Проект · ${done} из ${steps.length} готово`, goalId: g.id, taskId: top?.taskId, due: top?.due ?? g.deadline, mine: !g.leadId,
    hot: hotStep?.h?.badge, segments: steps.length > 1 && steps.length <= 10 ? { n: steps.length, done } : undefined, who: g.leadId ? [g.leadId] : ids, now: nowLine, short: goalName(g),
    need: you.length || undefined,
    important: openSteps.some((t) => t.priority === 1 && !!t.due && dayDiff(t.due, now) <= 1),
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
    if (!goalActive(g)) continue
    const r = goalRing(g, d, now)
    if (r && r.pct < 100) out.push(r)
  }
  for (const t of d.tasks) {
    if (t.status === 'done' || t.by === 'assistant') continue
    // Шаг проекта живёт в кольце проекта; регулярное дело проекта — своим кольцом
    if (t.goalId && !t.recur && d.goals.some((g) => g.id === t.goalId)) continue
    out.push(taskRing(t, d, now))
  }
  for (const m of d.memos) {
    const r = memoRing(m, d, now)
    if (r) out.push(r)
  }
  return out.sort((a, b) => ORDER[a.flag] - ORDER[b.flag] || time(a.due) - time(b.due))
}

/** Дела, закрытые сегодня: их показываем свёрнуто, чтобы был виден итог дня. */
export function doneToday(d: Pick<Data, 'tasks' | 'people' | 'messages'>, now = new Date()): RingInfo[] {
  return d.tasks.filter((t) => countsDone(t) && t.doneAt && dayDiff(t.doneAt, now) === 0 && t.by !== 'assistant').map((t) => taskRing(t, d, now))
}
