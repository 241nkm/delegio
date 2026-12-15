// Суть дела ещё до записи: какого оно масштаба и что под него предложить.
// «Позвонить в банк» — сегодня или завтра. «Купить куртку» — до выходных.
// «Создать с нуля капсульный эндоскоп» — проект на месяцы: главное действие «Разложить на этапы»,
// а не кнопки «Сегодня, Завтра». Люди — только те, кто подходит делу, а не все подряд.
// Правила работают сразу; умный помощник на устройстве уточняет поверх (brainSense).

import { detectPlan } from './plans'
import { candidates, roleOfText, ROLE_KEYS, type Candidate } from './roles'
import type { Person, Task } from '../types'

export type Scale = 'quick' | 'task' | 'project'

export interface When { label: string; days: number }

export interface Sense {
  scale: Scale
  /** Срок, который подходит делу: две быстрые кнопки. */
  when: When[]
  /** Сколько по ощущению займёт проект: «несколько месяцев». */
  horizon?: string
  /** Кто нужен по смыслу. */
  roles: string[]
  /** Люди из «Людей», которые подходят делу (не больше двух). */
  fit: Candidate[]
  /** Одна фраза, что ассистент понял о деле. */
  note?: string
}

/** Признаки большой работы, даже если предмет незнакомый: «с нуля», «нового типа», «изобрести». */
const PROJECT = /(с\s+нуля|нового\s+(типа|поколения|вида)|прототип|изобрест|спроектировать|сконструировать|разработать|запустить\s+(производств|бизнес|компани|стартап)|стартап|под\s+ключ|вывести\s+на\s+рынок|патент|сертифицир|регистрац\w*\s+(компан|медиз|издели))/i
const QUICK = /^(позвонить|набрать|написать|отправить|оплатить|заплатить|перевести|скинуть|напомнить|забрать|отвезти|записаться|купить\s+(хлеб|молок|продукт|воды|лекарств))/i
const BUY = /^(купить|заказать|подобрать|выбрать|приобрести)\s/i
/** Что-то, что делается к выходным или на неделе. */
const WEEKEND = /(уборк|убрать|постирать|погладить|разобрать|помыть\s+(машин|окн)|съездить|навестить|сходить\s+в\s+(кино|театр|парк))/i

const daysToWeekend = (now: Date) => { const d = now.getDay(); return d === 6 || d === 0 ? 0 : 6 - d }

export function senseOf(title: string, ctx: { people: Person[]; tasks: Task[]; spaceId: string; now?: Date }): Sense {
  const now = ctx.now ?? new Date()
  const t = title.trim()
  const plan = detectPlan(t)
  const project = !!plan || PROJECT.test(t)
  const role = roleOfText(t)
  const roles = role ? [role] : []
  const fit = (role ? candidates(role, { ...ctx, now }, t) : []).slice(0, 2)
  if (project) {
    return {
      scale: 'project', roles, fit,
      when: [{ label: 'За 3 месяца', days: 91 }, { label: 'За год', days: 365 }],
      horizon: PROJECT.test(t) ? 'месяцы работы' : 'несколько недель',
      note: 'Это проект, а не одно дело. Разложу на этапы и спрошу только о главном.',
    }
  }
  if (QUICK.test(t)) return { scale: 'quick', roles, fit, when: [{ label: 'Сегодня', days: 0 }, { label: 'Завтра', days: 1 }] }
  const wk = daysToWeekend(now)
  if (BUY.test(t)) return { scale: 'task', roles, fit, when: [{ label: wk ? 'До выходных' : 'Сегодня', days: wk }, { label: 'За неделю', days: 7 }] }
  if (WEEKEND.test(t)) return { scale: 'task', roles, fit, when: [{ label: wk ? 'На выходных' : 'Сегодня', days: wk }, { label: 'На неделе', days: 3 }] }
  return { scale: 'task', roles, fit, when: [{ label: 'Завтра', days: 1 }, { label: 'На неделе', days: 4 }] }
}

/** Ответ модели поверх правил: масштаб, срок, роли и одна фраза. */
export interface BrainSense { scale?: Scale; days?: number; roles?: string[]; note?: string }

export const SENSE_SCHEMA = {
  type: 'object',
  properties: {
    scale: { type: 'string', enum: ['quick', 'task', 'project'] },
    days: { type: 'integer' },
    roles: { type: 'array', items: { type: 'string', enum: ROLE_KEYS } },
    note: { type: 'string' },
  },
  required: ['scale', 'days', 'note'],
}

export const SENSE_SYSTEM = `Ты — личный ассистент. Человек только что надиктовал дело. Пойми его масштаб и ответь JSON:
- scale: "quick" — одно действие на минуты (позвонить, оплатить); "task" — дело на часы или дни (купить куртку, поменять резину); "project" — много шагов, недели и месяцы (создать устройство, открыть кафе, ремонт).
- days: реалистичный срок в днях для такого дела.
- roles: какие специалисты понадобятся (0–3), только из списка.
- note: одна короткая фраза, что ты понял и что предлагаешь (до 120 знаков), без воды. Например: «Проект на 1–2 года: прототип, испытания, регистрация медизделия. Разложу на этапы.»
Пиши по-русски.`

const CYR = /[а-яё]/i

/** Накладывает ответ модели на правила. Негодные поля пропускаем. */
export function mergeSense(base: Sense, b: BrainSense | null, ctx: { people: Person[]; tasks: Task[]; spaceId: string; now?: Date }, title: string): Sense {
  if (!b) return base
  const scale = b.scale && ['quick', 'task', 'project'].includes(b.scale) ? b.scale : base.scale
  const days = Number.isFinite(b.days) ? Math.max(0, Math.min(1500, Math.round(Number(b.days)))) : undefined
  const roles = (b.roles ?? []).filter((r) => ROLE_KEYS.includes(r)).slice(0, 3)
  const allRoles = roles.length ? roles : base.roles
  const now = ctx.now ?? new Date()
  const seen = new Set<string>()
  const fit = allRoles.flatMap((r) => candidates(r, { ...ctx, now }, title)).filter((c) => !seen.has(c.person.id) && seen.add(c.person.id)).slice(0, 2)
  const note = typeof b.note === 'string' && CYR.test(b.note) ? b.note.replace(/\s+/g, ' ').trim().slice(0, 140) : base.note
  let when = base.when
  if (days !== undefined && scale !== base.scale) {
    // Модель поняла масштаб иначе: подстраиваем быстрые сроки под её оценку
    when = scale === 'project' ? [{ label: days > 200 ? 'За год' : `За ${Math.max(1, Math.round(days / 30))} мес.`, days }, { label: 'Без жёсткого срока', days: -1 }]
      : scale === 'quick' ? [{ label: 'Сегодня', days: 0 }, { label: 'Завтра', days: 1 }]
      : [{ label: days <= 1 ? 'Завтра' : `За ${days} дн.`, days: Math.max(1, days) }, { label: 'За неделю', days: 7 }]
  }
  return { ...base, scale, roles: allRoles, fit, note, when }
}
