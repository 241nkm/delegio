// Тарифы: бесплатно для себя и исполнителей; пробный месяц Pro включается первым Pro-действием, а не установкой.
import { describe, expect, it } from 'vitest'
import { offerLine, planState, PLANS, proGate, setPlan, simulate, usePlan, yearDeal, type PlanRecord } from '../core/plan'
import { useStore } from '../store'

const START = new Date(2026, 11, 1, 10, 0)
const at = (day: number) => new Date(START.getTime() + day * 86400000 + 3600000)
const rec = (extra: Partial<PlanRecord> = {}): PlanRecord => ({ v: 2, trialStart: START.toISOString(), ...extra })

describe('тариф', () => {
  it('новый пользователь — бесплатно, пробный не начат', () => {
    expect(planState({ v: 2 }, at(0))).toMatchObject({ tier: 'free', trial: false, pro: false, fresh: true })
  })

  it('30 дней Pro с первого Pro-действия, потом бесплатно', () => {
    expect(planState(rec(), at(0))).toMatchObject({ tier: 'pro', trial: true, daysLeft: 30, pro: true })
    expect(planState(rec(), at(29))).toMatchObject({ trial: true, daysLeft: 1 })
    expect(planState(rec(), at(30))).toMatchObject({ tier: 'free', trial: false, pro: false, fresh: false })
  })

  it('оплаченный тариф действует до своей даты', () => {
    const paid = rec({ paid: { tier: 'family', until: at(60).toISOString(), period: 'year' } })
    expect(planState(paid, at(40))).toMatchObject({ tier: 'family', pro: true })
    expect(planState(paid, at(61)).tier).toBe('free')
  })

  it('первое «Поручить» включает пробный, после пробного — блок', () => {
    simulate('fresh')
    expect(proGate('delegate')).toBe('trial')
    expect(usePlan.getState().trialStart).toBeTruthy()
    expect(proGate('delegate')).toBe('ok')
    simulate('ended')
    expect(proGate('delegate')).toBe('blocked')
  })

  it('фоновые действия пробный не включают', () => {
    simulate('fresh')
    expect(proGate('bot')).toBe('blocked')
    expect(proGate('autoNudge')).toBe('blocked')
    expect(usePlan.getState().trialStart).toBeUndefined()
  })

  it('строка «Pro бесплатно» — в первый день, в последние 3 дня и раз в неделю', () => {
    expect(offerLine(rec({ lastOffer: at(0).toISOString() }), at(0))).toMatch(/30 дней/)
    expect(offerLine(rec({ lastOffer: at(1).toISOString() }), at(3))).toBeNull()
    expect(offerLine(rec({ lastOffer: at(1).toISOString() }), at(9))).toMatch(/осталось/)
    expect(offerLine(rec({ lastOffer: at(20).toISOString() }), at(28))).toMatch(/осталось 2 дня/)
    expect(offerLine({ v: 2 }, at(3))).toBeNull()
  })

  it('год дешевле помесячной оплаты на треть', () => {
    const pro = PLANS.find((p) => p.tier === 'pro')!
    expect(yearDeal(pro).save).toBeGreaterThanOrEqual(30)
  })

  it('в текстах нет «Базового» и «до 3 человек»', () => {
    const all = JSON.stringify(PLANS)
    expect(all).not.toMatch(/Базов|до 3 человек/)
  })
})

describe('ворота в приложении', () => {
  const s = () => useStore.getState()

  it('люди бесплатно, поручить после пробного нельзя — дело остаётся на мне', () => {
    s().clearAll()
    simulate('ended')
    for (const n of ['Аня', 'Борис', 'Вера', 'Гоша']) { expect(s().roomForPerson()).toBe(true); s().addPerson({ name: n }) }
    const t = s().addTask({ title: 'Сделать отчёт' })
    s().setAssignee(t.id, s().people[0].id)
    expect(s().tasks.find((x) => x.id === t.id)?.assigneeId).toBeUndefined()
    expect(s().ui.more).toBe('plans')
    expect(s().ui.planReason).toBe('delegate')
  })

  it('новый пользователь: первое поручение уходит и включает пробный', () => {
    s().clearAll()
    simulate('fresh')
    const p = s().addPerson({ name: 'Дина' })
    const t = s().addTask({ title: 'Сделать отчёт' })
    s().setAssignee(t.id, p.id)
    expect(s().tasks.find((x) => x.id === t.id)?.assigneeId).toBe(p.id)
    expect(planState(usePlan.getState()).trial).toBe(true)
    setPlan({ trialStart: undefined })
    simulate('reset')
  })
})
