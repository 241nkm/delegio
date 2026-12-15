// Тарифы и пробный месяц. Один источник правды на все платформы: что входит в тариф,
// сколько осталось пробного периода и можно ли сделать действие прямо сейчас.
// Платит организатор (тот, кто ведёт людей и дела); исполнители всегда бесплатны.
// Сейчас тариф хранится на устройстве. Когда появятся аккаунты и оплата через App Store и Google Play,
// сюда же придёт статус подписки с сервера, а экраны менять не придётся.

import { create } from 'zustand'

export type Tier = 'basic' | 'pro' | 'family' | 'team'
export type Period = 'month' | 'year'
export type Feature = 'people' | 'bot'

export const TRIAL_DAYS = 30
/** Сколько человек можно вести в «Базовом». */
export const BASIC_PEOPLE = 3
/** Скидка на первый год для тех, кто оформляет годовой тариф до конца пробного месяца. */
export const EARLY_DISCOUNT = 0.4

export interface PlanDef {
  tier: Tier
  name: string
  who: string
  price: Record<Period, number>
  perks: string[]
}

/** Цены в долларах США; в других странах магазины пересчитывают их сами. */
export const PLANS: PlanDef[] = [
  {
    tier: 'basic', name: 'Базовый', who: 'Для себя', price: { month: 0, year: 0 },
    perks: ['Личные дела, голос, кольца', 'Напоминания на телефоне', `До ${BASIC_PEOPLE} человек в «Людях»`, 'Умный помощник на устройстве'],
  },
  {
    tier: 'pro', name: 'Pro', who: 'Руководитель, предприниматель', price: { month: 4.99, year: 39.99 },
    perks: ['Люди без ограничений', 'Telegram-бот пишет людям сам', 'Хранитель сроков, итоги дня и недели', 'Телефон и браузер вместе'],
  },
  {
    tier: 'family', name: 'Семья', who: 'До 6 человек одной семьи', price: { month: 7.99, year: 59.99 },
    perks: ['Всё из Pro на всю семью', 'Общие списки и дела детей', 'Одна подписка на всех'],
  },
  {
    tier: 'team', name: 'Команда', who: 'Отдел, малый бизнес', price: { month: 14.99, year: 119.99 },
    perks: ['Всё из Pro', 'До 10 руководителей, дальше +2 $ за каждого', 'Отделы и отчёт по людям'],
  },
]

export const planDef = (t: Tier) => PLANS.find((p) => p.tier === t)!

export interface PlanRecord {
  /** Когда начался пробный месяц (первый запуск этой версии). */
  trialStart: string
  /** Оплаченный тариф и до какого числа. Пока оплаты нет, поле пустое. */
  paid?: { tier: Exclude<Tier, 'basic'>; until: string; period: Period }
  /** Какие подсказки об окончании пробного месяца уже показаны. */
  shown?: Nudge[]
}

export type Nudge = 'offer' | 'ending' | 'ended' | 'late45' | 'late90'

export interface PlanState {
  /** Что действует сейчас. */
  tier: Tier
  trial: boolean
  /** Дней пробного месяца осталось (0, если закончился). */
  daysLeft: number
  /** Какой по счёту день с начала пробного месяца (с нуля). */
  day: number
  /** Действуют ли возможности Pro: пробный месяц или любой платный тариф. */
  pro: boolean
}

const DAY = 86400000

export function planState(rec: PlanRecord, now = new Date()): PlanState {
  const day = Math.max(0, Math.floor((now.getTime() - new Date(rec.trialStart).getTime()) / DAY))
  if (rec.paid && new Date(rec.paid.until).getTime() > now.getTime())
    return { tier: rec.paid.tier, trial: false, daysLeft: 0, day, pro: true }
  const daysLeft = Math.max(0, TRIAL_DAYS - day)
  return daysLeft > 0
    ? { tier: 'pro', trial: true, daysLeft, day, pro: true }
    : { tier: 'basic', trial: false, daysLeft: 0, day, pro: false }
}

/** Можно ли сейчас. people — сколько человек уже в «Людях». */
export function allows(st: PlanState, f: Feature, people = 0): boolean {
  if (st.pro) return true
  if (f === 'people') return people < BASIC_PEOPLE
  return false
}

/** Почему нельзя: короткая фраза для подсказки. */
export const WHY: Record<Feature, string> = {
  people: `В «Базовом» можно вести до ${BASIC_PEOPLE} человек. Больше — в Pro`,
  bot: 'В «Базовом» бот не пишет людям сам. Текст готов: отправьте его вручную или включите Pro',
}

/** Какую подсказку о тарифе показать сегодня (каждую один раз), либо ничего. */
export function nudgeOf(rec: PlanRecord, now = new Date()): Nudge | null {
  const st = planState(rec, now)
  if (rec.paid) return null
  const seen = new Set(rec.shown ?? [])
  const pick = (n: Nudge) => (seen.has(n) ? null : n)
  if (st.trial) {
    if (st.daysLeft <= 2) return pick('ending')
    if (st.day >= 23) return pick('offer')
    return null
  }
  if (st.day >= 90) return pick('late90')
  if (st.day >= 45) return pick('late45')
  return pick('ended')
}

/** Цена года в пересчёте на месяц и выгода против помесячной оплаты. */
export function yearDeal(p: PlanDef) {
  const perMonth = p.price.year / 12
  const save = p.price.month ? Math.round((1 - perMonth / p.price.month) * 100) : 0
  return { perMonth, save }
}

export const fmtUsd = (n: number) => (n === 0 ? '0 $' : `${n.toFixed(2).replace('.', ',')} $`)

// ───── Хранение на устройстве ─────
// Отдельный ключ, а не общие данные: тариф не сбрасывается при загрузке примера, копии или чистом листе.

const KEY = 'delegio:plan'

function load(): PlanRecord {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const r = JSON.parse(raw) as PlanRecord
      if (r && typeof r.trialStart === 'string' && !Number.isNaN(Date.parse(r.trialStart))) return r
    }
  } catch { /* нет доступа к хранилищу: начнём пробный месяц сейчас */ }
  const fresh: PlanRecord = { trialStart: new Date().toISOString() }
  save(fresh)
  return fresh
}

function save(r: PlanRecord) {
  try { localStorage.setItem(KEY, JSON.stringify(r)) } catch { /* приватный режим */ }
}

export const usePlan = create<PlanRecord>(() => load())

export function setPlan(patch: Partial<PlanRecord>) {
  usePlan.setState(patch)
  save(usePlan.getState())
}

export const markShown = (n: Nudge) => setPlan({ shown: [...(usePlan.getState().shown ?? []), n] })

/** Состояние тарифа прямо сейчас, без подписки на изменения (для логики в store). */
export const planNow = () => planState(usePlan.getState())

/** Для проверки в пробной версии: перемотать пробный месяц. Оплаты здесь нет. */
export function simulate(kind: 'ended' | 'offer' | 'reset') {
  const shift = kind === 'ended' ? TRIAL_DAYS + 1 : kind === 'offer' ? 23 : 0
  setPlan({ trialStart: new Date(Date.now() - shift * DAY).toISOString(), shown: [] })
}
