// Тарифы: 30 дней Pro без карты, потом «Базовый» без потери записей; подсказки по одному разу.
import { describe, expect, it } from 'vitest'
import { allows, BASIC_PEOPLE, nudgeOf, planState, PLANS, setPlan, simulate, yearDeal, type PlanRecord } from '../core/plan'
import { useStore } from '../store'

const START = new Date(2026, 11, 1, 10, 0)
const at = (day: number) => new Date(START.getTime() + day * 86400000 + 3600000)
const rec = (extra: Partial<PlanRecord> = {}): PlanRecord => ({ trialStart: START.toISOString(), ...extra })

describe('пробный месяц', () => {
  it('30 дней Pro, потом Базовый', () => {
    expect(planState(rec(), at(0))).toMatchObject({ tier: 'pro', trial: true, daysLeft: 30, pro: true })
    expect(planState(rec(), at(29))).toMatchObject({ trial: true, daysLeft: 1 })
    expect(planState(rec(), at(30))).toMatchObject({ tier: 'basic', trial: false, daysLeft: 0, pro: false })
  })

  it('оплаченный тариф действует до своей даты', () => {
    const paid = rec({ paid: { tier: 'family', until: at(60).toISOString(), period: 'year' } })
    expect(planState(paid, at(40))).toMatchObject({ tier: 'family', pro: true, trial: false })
    expect(planState(paid, at(61)).tier).toBe('basic')
  })

  it('в Базовом: до трёх человек и без бота', () => {
    const basic = planState(rec(), at(31))
    expect(allows(basic, 'people', BASIC_PEOPLE - 1)).toBe(true)
    expect(allows(basic, 'people', BASIC_PEOPLE)).toBe(false)
    expect(allows(basic, 'bot')).toBe(false)
    expect(allows(planState(rec(), at(5)), 'bot')).toBe(true)
  })

  it('подсказки: 23-й день, за 2 дня, после конца, 45 и 90 — каждая один раз', () => {
    expect(nudgeOf(rec(), at(10))).toBeNull()
    expect(nudgeOf(rec(), at(23))).toBe('offer')
    expect(nudgeOf(rec({ shown: ['offer'] }), at(24))).toBeNull()
    expect(nudgeOf(rec({ shown: ['offer'] }), at(28))).toBe('ending')
    expect(nudgeOf(rec({ shown: ['offer', 'ending'] }), at(30))).toBe('ended')
    expect(nudgeOf(rec({ shown: ['offer', 'ending', 'ended'] }), at(40))).toBeNull()
    expect(nudgeOf(rec({ shown: ['offer', 'ending', 'ended'] }), at(46))).toBe('late45')
    expect(nudgeOf(rec({ shown: ['offer', 'ending', 'ended', 'late45'] }), at(91))).toBe('late90')
    expect(nudgeOf(rec({ paid: { tier: 'pro', until: at(400).toISOString(), period: 'year' } }), at(23))).toBeNull()
  })

  it('год дешевле помесячной оплаты на треть', () => {
    const pro = PLANS.find((p) => p.tier === 'pro')!
    expect(yearDeal(pro).save).toBeGreaterThanOrEqual(30)
  })
})

describe('ограничения в приложении', () => {
  const s = () => useStore.getState()

  it('после пробного месяца четвёртого человека не добавить, записи остаются', () => {
    s().clearAll()
    simulate('ended')
    for (const n of ['Аня', 'Борис', 'Вера']) {
      expect(s().roomForPerson()).toBe(true)
      s().addPerson({ name: n })
    }
    expect(s().roomForPerson()).toBe(false)
    expect(s().ui.toast?.text).toMatch(/Базов/)
    s().apply({ kind: 'person', spaceId: s().spaces[0].id, draft: { name: 'Гоша', role: 'бухгалтер', skills: [], facts: [] } } as never, 'Гоша — бухгалтер')
    expect(s().people.map((p) => p.name)).toEqual(['Аня', 'Борис', 'Вера'])

    simulate('reset')
    expect(s().roomForPerson()).toBe(true)
    setPlan({ shown: [] })
  })
})
