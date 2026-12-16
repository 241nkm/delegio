// Тарифы и пробный месяц. Один источник правды на все платформы: что входит в тариф,
// сколько осталось пробного периода и можно ли сделать действие прямо сейчас.
// Платит организатор (тот, кто поручает людям); исполнители и дела для себя бесплатны всегда.
// Пробный месяц Pro включается не с установки, а с первого Pro-действия, и само действие сразу выполняется.
// Сейчас тариф хранится на устройстве. Когда появятся аккаунты и оплата через App Store и Google Play,
// сюда же придёт статус подписки с сервера, а экраны менять не придётся.

import { create } from 'zustand'
import { plural } from '../lib/format'

export type Tier = 'free' | 'pro' | 'family' | 'team'
export type Period = 'month' | 'year'

export const TRIAL_DAYS = 30
/** Скидка на первый год для тех, кто оформляет годовой тариф до конца пробного месяца. */
export const EARLY_DISCOUNT = 0.4
/** Что бесплатно навсегда: один свой активный проект до 10 шагов, хранитель сроков до 5. */
export const FREE = { projects: 1, projectSteps: 10, memos: 5 }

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
    tier: 'free', name: 'Бесплатно', who: 'Для себя и для тех, кому поручают', price: { month: 0, year: 0 },
    perks: ['Принимать поручения от любых людей без лимита, отвечать, переписка', 'Свои дела, напоминания, голос, колесо времени — без лимита', 'ИИ-помощь по делу', `1 свой проект до ${FREE.projectSteps} шагов, хранитель сроков до ${FREE.memos}`, 'Свой индекс надёжности'],
  },
  {
    tier: 'pro', name: 'Pro', who: 'Руководитель, предприниматель, родитель', price: { month: 4.99, year: 39.99 },
    perks: ['Поручать людям — сколько угодно', 'Ход дел у людей: кольца и лента по каждому', 'Автонапоминания исполнителям, бот пишет сам', 'Проекты без лимита, ассистент сам делает свои шаги', 'Итоги и надёжность по всем вашим людям'],
  },
  {
    tier: 'family', name: 'Семья', who: 'До 6 человек одной семьи', price: { month: 7.99, year: 59.99 },
    perks: ['Всё из Pro на всю семью', 'Общие списки и дела детей', 'Одна подписка на всех'],
  },
  {
    tier: 'team', name: 'Команда', who: 'Отдел, малый бизнес', price: { month: 14.99, year: 119.99 },
    perks: ['Всё из Pro', 'Скоро: Pro заму или начальнику отдела одним нажатием, места по 2 $', 'Отделы и отчёт по людям'],
  },
]

export const planDef = (t: Tier) => PLANS.find((p) => p.tier === t)!

export interface PlanRecord {
  /** Когда начался пробный месяц Pro: с первого Pro-действия («Поручить», второй проект, большой проект). */
  trialStart?: string
  /** Оплаченный тариф и до какого числа. Пока оплаты нет, поле пустое. */
  paid?: { tier: Exclude<Tier, 'free'>; until: string; period: Period }
  /** Когда последний раз напоминали про Pro: не чаще раза в неделю. */
  lastOffer?: string
  /** Версия правил: 2 — пробный с первого Pro-действия. */
  v?: 2
}

export interface PlanState {
  /** Что действует сейчас. */
  tier: Tier
  trial: boolean
  /** Дней пробного месяца осталось (0, если закончился или не начат). */
  daysLeft: number
  /** Какой по счёту день с начала пробного месяца (с нуля). */
  day: number
  /** Действуют ли возможности Pro: пробный месяц или любой платный тариф. */
  pro: boolean
  /** Пробный ещё не начинали: первое Pro-действие его включит. */
  fresh: boolean
}

const DAY = 86400000

export function planState(rec: PlanRecord, now = new Date()): PlanState {
  if (rec.paid && new Date(rec.paid.until).getTime() > now.getTime())
    return { tier: rec.paid.tier, trial: false, daysLeft: 0, day: 0, pro: true, fresh: false }
  if (!rec.trialStart) return { tier: 'free', trial: false, daysLeft: 0, day: 0, pro: false, fresh: true }
  const day = Math.max(0, Math.floor((now.getTime() - new Date(rec.trialStart).getTime()) / DAY))
  const daysLeft = Math.max(0, TRIAL_DAYS - day)
  return daysLeft > 0
    ? { tier: 'pro', trial: true, daysLeft, day, pro: true, fresh: false }
    : { tier: 'free', trial: false, daysLeft: 0, day, pro: false, fresh: false }
}

/** Действия, для которых нужен Pro. Фоновые (бот, автонапоминания, ассистент сам) пробный не включают. */
export type ProAction = 'delegate' | 'project2' | 'bigProject' | 'memo6' | 'bot' | 'autoNudge' | 'autoAssistant' | 'peopleStats'
const BACKGROUND: ProAction[] = ['bot', 'autoNudge', 'autoAssistant', 'peopleStats']
export const isUserAction = (a: ProAction) => !BACKGROUND.includes(a)

/** Решение по Pro-действию: ok — можно; trial — только что включили пробный (действие выполнить);
 *  blocked — нельзя (для действий человека показать «Тариф»). Включает пробный сам. */
export function proGate(a: ProAction, now = new Date()): 'ok' | 'trial' | 'blocked' {
  const st = planState(usePlan.getState(), now)
  if (st.pro) return 'ok'
  if (st.fresh && isUserAction(a)) {
    setPlan({ trialStart: now.toISOString(), lastOffer: now.toISOString() })
    return 'trial'
  }
  return 'blocked'
}

/** Без побочных эффектов: действует ли сейчас Pro. */
export const proNow = (now = new Date()) => planState(usePlan.getState(), now).pro

/** Строка «Pro бесплатно, осталось N дней»: в первый день, в последние 3 дня и не чаще раза в неделю. */
export function offerLine(rec: PlanRecord, now = new Date()): string | null {
  const st = planState(rec, now)
  if (!st.trial) return null
  const last = rec.lastOffer ? new Date(rec.lastOffer).getTime() : 0
  const due = st.day === 0 || st.daysLeft <= 3 || now.getTime() - last >= 7 * DAY
  return due ? `Pro бесплатно, осталось ${st.daysLeft} ${plural(st.daysLeft, ['день', 'дня', 'дней'])}` : null
}

/** Почему нужен Pro: одна фраза наверху экрана «Тариф». */
export const WHY_PRO: Record<ProAction, string> = {
  delegate: 'Поручать людям — в Pro. Розданные поручения доводятся до конца, ничего не удаляется.',
  project2: `Бесплатно — ${FREE.projects} свой проект. Больше проектов — в Pro.`,
  bigProject: `Бесплатно — проект до ${FREE.projectSteps} шагов. Большие проекты — в Pro.`,
  memo6: `Бесплатно хранитель помнит ${FREE.memos} сроков. Больше — в Pro.`,
  bot: 'Чтобы бот писал людям сам — нужен Pro. Текст готов: отправьте его вручную.',
  autoNudge: 'Автонапоминания исполнителям — в Pro.',
  autoAssistant: 'Ассистент сам делает свои шаги в Pro. Бесплатно — по кнопке «Сделать».',
  peopleStats: 'Итоги и надёжность по людям — в Pro.',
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
      const r = JSON.parse(raw) as PlanRecord & { shown?: unknown }
      if (r && typeof r === 'object') {
        if (r.v === 2) return r
        // Старые правила: пробный шёл с установки. Идущий не сбрасываем; закончившийся начнётся заново
        // с первого Pro-действия — по новым правилам бесплатная версия шире прежнего «Базового».
        const started = typeof r.trialStart === 'string' && !Number.isNaN(Date.parse(r.trialStart)) ? r.trialStart : undefined
        const going = started && planState({ trialStart: started }).trial
        const next: PlanRecord = { v: 2, ...(going ? { trialStart: started } : {}), ...(r.paid ? { paid: r.paid } : {}) }
        save(next)
        return next
      }
    }
  } catch { /* нет доступа к хранилищу */ }
  const fresh: PlanRecord = { v: 2 }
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


/** Состояние тарифа прямо сейчас, без подписки на изменения (для логики в store). */
export const planNow = () => planState(usePlan.getState())

/** Для проверки в пробной версии: перемотать пробный месяц. Оплаты здесь нет. */
export function simulate(kind: 'ended' | 'offer' | 'reset' | 'fresh') {
  if (kind === 'fresh') { usePlan.setState({ trialStart: undefined, lastOffer: undefined, v: 2 }, true); save(usePlan.getState()); return }
  const shift = kind === 'ended' ? TRIAL_DAYS + 1 : kind === 'offer' ? 27 : 0
  setPlan({ trialStart: new Date(Date.now() - shift * DAY).toISOString() })
}
