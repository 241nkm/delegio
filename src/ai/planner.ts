// Планировщик: превращает крупную задачу в дорожную карту.
// Фраза → вид плана из базы знаний → несколько вопросов с вариантами ответа →
// этапы, дела, подзадачи, сроки и исполнители. Часть дел ассистент берёт на себя
// и сразу готовит результат (черновик письма, список, готовый поиск).
//
// Работает на устройстве без сети. Когда подключим модель, она будет отдавать
// тот же самый Blueprint, а расчёт сроков и подбор людей останутся здесь.

import { fmtDate } from '../lib/format'
import { addDays } from './dates'
import { candidates, roleLabel, roleOfText, type Candidate } from './roles'
import type { Person, Prepared, Settings, Space, Task } from '../types'

export interface PlanOption {
  id: string
  label: string
  hint?: string
}

export interface PlanQuestion {
  id: string
  text: string
  hint?: string
  options: PlanOption[]
  multi?: boolean
  /** Поле для своего ответа рядом с вариантами. */
  free?: 'text' | 'date' | 'days'
  freeLabel?: string
  /** Вопрос задаётся только при таких ответах на предыдущие. */
  when?: (a: Answers) => boolean
}

/** Ответы: id вопроса → выбранные варианты или свой текст. */
export type Answers = Record<string, string[]>

export const one = (a: Answers, q: string): string => a[q]?.[0] ?? ''
export const has = (a: Answers, q: string, id: string): boolean => !!a[q]?.includes(id)

export interface StepDef {
  key: string
  phase: number
  title: string
  /** Длительность в днях. */
  days: number
  /** Меньше этого срока шаг не сжать. */
  min?: number
  /** Внешнее ожидание (экспертиза, поставка): не сжимается. */
  rigid?: boolean
  after?: string[]
  who: 'me' | 'assistant' | 'delegate'
  /** Какая роль нужна, если дело поручается. */
  role?: string
  crit?: string
  sub?: string[]
  prepared?: Prepared
  note?: string
  /** Для планов с датой события: за сколько дней до события дело должно быть готово. */
  before?: number
  /** Точное время срока в минутах от начала дня (для дел, привязанных ко времени). */
  atMin?: number
  durationMin?: number
}

export interface Blueprint {
  /** Название плана, если ассистент может назвать его точнее, чем фраза владельца. */
  title?: string
  phases: string[]
  steps: StepDef[]
  assumptions: string[]
  /** Жёсткий срок всего плана, если владелец его назвал. */
  deadline?: Date
  /** Дата события, от которой план считается назад (поездка, праздник). */
  eventDate?: Date
  events?: { title: string; start: Date; end: Date }[]
  warnings?: string[]
  /** Короткое имя для кольца («Кафе»). */
  short?: string
  /** Сколько дней такое дело занимает у практиков: [от, до]. */
  typicalDays?: [number, number]
}

export interface PlanContext {
  people: Person[]
  tasks: Task[]
  spaces: Space[]
  spaceId: string
  settings: Settings
  now: Date
}

export interface Archetype {
  id: string
  /** Как ассистент называет вид плана: «Производство», «Поездка». */
  label: string
  match: RegExp
  /** Пространство по умолчанию для таких планов. */
  home?: boolean
  questions(title: string, ctx: PlanContext): PlanQuestion[]
  build(title: string, a: Answers, ctx: PlanContext): Blueprint
}

export interface PlanStep extends StepDef {
  startAt: string
  dueAt: string
  hasTime: boolean
  /** Включён ли шаг в план (владелец может снять галочку). */
  on: boolean
  assigneeId?: string
  /** Почему ассистент предлагает этого человека. */
  why?: string
  options: Candidate[]
  /** Шаг определяет срок всего плана. */
  critical: boolean
}

export interface Plan {
  title: string
  archetype: string
  label: string
  spaceId: string
  phases: string[]
  steps: PlanStep[]
  assumptions: string[]
  warnings: string[]
  short?: string
  start: string
  finish: string
  deadline?: string
  /** Роли, на которые в «Людях» никого нет. */
  gaps: string[]
  events: { title: string; start: string; end: string }[]
}

/** Короткая запись шага: who — 'me', 'ai' или ключ роли исполнителя. */
export function st(key: string, phase: number, title: string, days: number, who: string, extra: Partial<StepDef> = {}): StepDef {
  const mine = who === 'me'
  const ai = who === 'ai'
  return { key, phase, title, days, who: mine ? 'me' : ai ? 'assistant' : 'delegate', role: mine || ai ? undefined : who, ...extra }
}

export const addMonths = (d: Date, n: number): Date => {
  const x = new Date(d)
  x.setMonth(x.getMonth() + n)
  return x
}

/** Срок из ответа: m1, m3, y1… или дата из поля ввода (ГГГГ-ММ-ДД). */
export function deadlineOf(answer: string, now: Date): Date | undefined {
  if (!answer || answer === 'none') return undefined
  const m = answer.match(/^([dwmy])(\d+)$/)
  if (m) {
    const n = Number(m[2])
    if (m[1] === 'd') return addDays(now, n)
    if (m[1] === 'w') return addDays(now, n * 7)
    if (m[1] === 'm') return addMonths(now, n)
    return addMonths(now, n * 12)
  }
  const iso = answer.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12)
  return undefined
}

/** Срок: две быстрые кнопки и ползунок с датой (ответ — w1, m1 или ГГГГ-ММ-ДД). */
export const qDeadline = (text = 'К какому сроку?', id = 'when'): PlanQuestion => ({
  id, text, options: [{ id: 'w1', label: 'За неделю' }, { id: 'm1', label: 'За месяц' }], free: 'days', freeLabel: 'Или выберите дату',
})

/** Ответ словами: подписи вариантов, свой текст или дата «22 декабря». */
export function fmtAnswer(q: PlanQuestion, values: string[]): string {
  return values.map((v) => q.options.find((o) => o.id === v)?.label ?? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v + 'T12:00:00') : v)).join(', ')
}

/** Сколько дней до срока из ответа; undefined — срок не задан. */
export function daysTo(answer: string, now: Date): number | undefined {
  const d = deadlineOf(answer, now)
  return d ? Math.max(1, Math.round((d.getTime() - now.getTime()) / 864e5)) : undefined
}

export const qWhen = (text: string, options: [string, string][], id = 'when'): PlanQuestion => ({
  id, text, options: options.map(([oid, label]) => ({ id: oid, label })), free: 'date', freeLabel: 'Своя дата',
})

export const q = (id: string, text: string, options: [string, string, string?][], extra: Partial<PlanQuestion> = {}): PlanQuestion => ({
  id, text, options: options.map(([oid, label, hint]) => ({ id: oid, label, hint })), ...extra,
})

// ───── Расчёт сроков ─────

interface Span { s: number; e: number }

function durOf(st: StepDef, factor: number): number {
  if (st.rigid || factor >= 1) return st.days
  const min = st.min ?? Math.max(1, Math.ceil(st.days * 0.5))
  return Math.max(min, Math.round(st.days * factor))
}

/** Раскладывает шаги по дням от начала с учётом зависимостей. */
function layout(steps: StepDef[], factor: number): { spans: Map<string, Span>; total: number } {
  const spans = new Map<string, Span>()
  const left = [...steps]
  let guard = steps.length * steps.length + 5
  while (left.length && guard-- > 0) {
    const i = left.findIndex((s) => (s.after ?? []).every((k) => spans.has(k) || !steps.some((x) => x.key === k)))
    const step = left.splice(i < 0 ? 0 : i, 1)[0]
    const start = Math.max(0, ...(step.after ?? []).map((k) => spans.get(k)?.e ?? 0))
    spans.set(step.key, { s: start, e: start + durOf(step, factor) })
  }
  const total = Math.max(0, ...[...spans.values()].map((x) => x.e))
  return { spans, total }
}

/** Шаги без запаса времени: сдвиг любого из них сдвигает финиш. */
function criticalKeys(steps: StepDef[], spans: Map<string, Span>, total: number): Set<string> {
  const latest = new Map<string, number>()
  const order = [...steps].sort((a, b) => (spans.get(b.key)?.e ?? 0) - (spans.get(a.key)?.e ?? 0))
  for (const s of order) {
    const followers = steps.filter((x) => x.after?.includes(s.key))
    const lf = followers.length ? Math.min(...followers.map((f) => (latest.get(f.key) ?? total) - ((spans.get(f.key)?.e ?? 0) - (spans.get(f.key)?.s ?? 0)))) : total
    latest.set(s.key, lf)
  }
  const out = new Set<string>()
  for (const s of steps) if ((latest.get(s.key) ?? total) - (spans.get(s.key)?.e ?? 0) <= 0) out.add(s.key)
  return out
}

const fmtD = (d: Date) => fmtDate(d.toISOString())

const noon = (d: Date): Date => {
  const x = new Date(d)
  x.setHours(12, 0, 0, 0)
  return x
}

/** Рабочие планы не ставят сроки на выходные: переносим на понедельник. */
function workday(d: Date, on: boolean): Date {
  if (!on) return d
  const x = new Date(d)
  while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1)
  return x
}

/**
 * Собирает готовый план: считает сроки, подбирает исполнителей по профилям людей,
 * отмечает шаги, от которых зависит финиш, и честно предупреждает, если срок нереален.
 */
export function assemble(title: string, arch: Archetype, bp: Blueprint, ctx: PlanContext): Plan {
  const now = ctx.now
  const start = noon(now)
  const space = ctx.spaces.find((s) => s.id === ctx.spaceId)
  const skipWeekends = space?.type === 'company' && !bp.eventDate
  const warnings = [...(bp.warnings ?? [])]
  const assumptions = [...bp.assumptions]

  const flow = bp.steps.filter((s) => s.before === undefined)
  let { spans, total } = layout(flow, 1)
  if (bp.deadline && !bp.eventDate) {
    const room = Math.round((bp.deadline.getTime() - start.getTime()) / 864e5)
    if (total > room) {
      const tight = layout(flow, 0)
      if (tight.total <= room) {
        // Подбираем наименьшее сжатие, при котором план укладывается в срок
        let lo = 0
        let hi = 1
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2
          if (layout(flow, mid).total <= room) lo = mid
          else hi = mid
        }
        ;({ spans, total } = layout(flow, lo))
        warnings.push(`Чтобы успеть к ${fmtD(bp.deadline)}, я сжал сроки: запаса почти нет. В спокойном темпе план занял бы на ${Math.round((layout(flow, 1).total - room) / 7)} нед. дольше.`)
      } else {
        const longest = [...flow].filter((s) => s.rigid).sort((a, b) => b.days - a.days)[0]
        warnings.push(
          `К ${fmtD(bp.deadline)} не успеть: даже при самом плотном графике финиш выходит на ${fmtD(addDays(start, tight.total))}. ` +
            `Я поставил реалистичные сроки.${longest ? ` Дольше всего занимает «${longest.title}»: это ожидание, которое от вас не зависит.` : ''}`,
        )
      }
    } else if (room - total > 21) {
      assumptions.push(`По расчёту есть запас около ${Math.round((room - total) / 7)} нед. до вашего срока.`)
    }
  }
  const crit = criticalKeys(flow, spans, total)

  const used = new Map<string, number>()
  const gaps = new Set<string>()
  const steps: PlanStep[] = bp.steps.map((s) => {
    let startAt: Date
    let dueAt: Date
    let hasTime = false
    if (s.before !== undefined && bp.eventDate) {
      dueAt = addDays(bp.eventDate, -s.before)
      if (s.atMin !== undefined) {
        dueAt = new Date(dueAt)
        dueAt.setHours(0, s.atMin, 0, 0)
        hasTime = true
      } else if (s.before > 0) dueAt = noon(dueAt)
      else hasTime = bp.eventDate.getHours() !== 12 || bp.eventDate.getMinutes() !== 0
      if (dueAt < now) dueAt = hasTime ? new Date(now.getTime() + 3600e3) : noon(now)
      startAt = addDays(dueAt, -s.days)
      if (startAt < start) startAt = start
    } else if (s.who === 'assistant' && bp.eventDate) {
      // В планах от даты события своё ассистент готовит сразу
      startAt = now
      dueAt = now
      hasTime = true
    } else {
      const sp = spans.get(s.key) ?? { s: 0, e: s.days }
      startAt = workday(addDays(start, sp.s), skipWeekends)
      dueAt = workday(addDays(start, sp.e), skipWeekends)
    }
    // Кандидатов считаем для каждого шага: владелец может переключить любой шаг на «Поручить».
    // Чтобы не свалить всё на одного человека, каждое уже предложенное дело немного снижает его приоритет.
    const role = s.role ?? roleOfText(s.title)
    const options: Candidate[] = candidates(role, { people: ctx.people, tasks: ctx.tasks, spaceId: ctx.spaceId, now }, s.title)
      .map((c) => ({ ...c, score: c.score - (used.get(c.person.id) ?? 0) * 0.12 }))
      .sort((a, b) => b.score - a.score)
    let assigneeId: string | undefined
    let why: string | undefined
    if (s.who === 'delegate') {
      const best = options[0]
      if (best) {
        assigneeId = best.person.id
        why = best.why
        used.set(best.person.id, (used.get(best.person.id) ?? 0) + 1)
      } else if (s.role) gaps.add(roleLabel(s.role))
    }
    return { ...s, startAt: startAt.toISOString(), dueAt: dueAt.toISOString(), hasTime, on: true, assigneeId, why, options, critical: crit.has(s.key) }
  })

  const finish = bp.eventDate ?? new Date(Math.max(start.getTime(), ...steps.map((s) => new Date(s.dueAt).getTime())))
  return {
    title: bp.title ?? title, short: bp.short, archetype: arch.id, label: arch.label, spaceId: ctx.spaceId, phases: bp.phases, steps, assumptions, warnings,
    start: start.toISOString(), finish: finish.toISOString(), deadline: bp.deadline?.toISOString(), gaps: [...gaps],
    events: (bp.events ?? []).map((e) => ({ title: e.title, start: e.start.toISOString(), end: e.end.toISOString() })),
  }
}

/** Итог плана одной строкой: сколько дел, кому и когда финиш. */
export function planStats(p: Plan): { total: number; mine: number; ai: number; people: number; gapSteps: number } {
  const on = p.steps.filter((s) => s.on)
  return {
    total: on.length,
    mine: on.filter((s) => s.who === 'me' || (s.who === 'delegate' && !s.assigneeId)).length,
    ai: on.filter((s) => s.who === 'assistant').length,
    people: on.filter((s) => s.who === 'delegate' && s.assigneeId).length,
    gapSteps: on.filter((s) => s.who === 'delegate' && !s.assigneeId).length,
  }
}
