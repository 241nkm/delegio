import { describe, expect, it } from 'vitest'
import { parsePhrase } from '../ai/parser'
import { buildPlan, detectPlan, questionsFor } from '../ai/plans'
import { planStats, type PlanContext } from '../ai/planner'
import { makeSeed } from '../seed'

const NOW = new Date(2026, 11, 9, 20, 30) // среда, 9 декабря 2026, вечер
const seed = makeSeed(NOW)
const ctx: PlanContext = { people: seed.people, tasks: seed.tasks, spaces: seed.spaces, spaceId: 'work', settings: seed.settings, now: NOW }
const pctx = { people: seed.people, spaces: seed.spaces, spaceId: 'work', now: NOW }

describe('распознавание больших целей', () => {
  it('производство эндоскопа — это план, а не одно дело', () => {
    const r = parsePhrase('Нужно организовать производство эндоскопа в Москве', pctx)
    expect(r.kind).toBe('plan')
    if (r.kind === 'plan') {
      expect(r.archetype).toBe('manufacturing')
      expect(r.title).toBe('Организовать производство эндоскопа в Москве')
    }
  })
  it.each([
    ['Хочу испечь торт', 'cooking'],
    ['Купить билет в Стамбул на пятницу', 'trip'],
    ['Слетать в Стамбул в мае', 'trip'],
    ['Открыть кофейню в Казани', 'point'],
    ['Нанять менеджера по продажам', 'hiring'],
    ['Сделать ремонт в ванной', 'renovation'],
    ['Организовать свадьбу сестры', 'wedding'],
    ['Хочу выучить английский к лету', 'study'],
    ['Запустить интернет-магазин', 'product'],
    ['Наладить поставки из Китая', 'supply'],
    ['Купить машину', 'purchase'],
    ['Цель: выручка +30% к концу квартала', 'generic'],
  ])('%s → %s', (phrase, arch) => {
    expect(detectPlan(phrase)?.archetype).toBe(arch)
  })
  it.each([
    'Завтра в 10 позвонить бухгалтеру про отчёт',
    'Купить билеты в театр на субботу',
    'Съездить в банк',
    'Организовать встречу с инвестором',
    'Подготовить отчёт по рекламе',
    'Приготовить отчёт',
    'Купить продукты',
    'Выучить стих к пятнице',
  ])('обычное дело остаётся делом: %s', (phrase) => {
    expect(detectPlan(phrase)).toBeNull()
  })
  it('поручение человеку не превращается в план', () => {
    const r = parsePhrase('Ахмет, организуй производство образцов до пятницы', pctx)
    expect(r.kind).toBe('task')
    if (r.kind === 'task') expect(r.assigneeId).toBe(seed.people.find((p) => p.name.startsWith('Ахмет'))!.id)
    // обращение к человеку, которого ещё нет в «Людях», тоже остаётся поручением
    expect(parsePhrase('Иван, организуй производство образцов до пятницы', pctx).kind).toBe('task')
    expect(parsePhrase('Поручи Ахмету организовать производство образцов', pctx).kind).toBe('task')
  })
})

describe('дорожная карта производства', () => {
  const title = 'Организовать производство эндоскопа в Москве'
  it('задаёт от 3 до 7 вопросов с вариантами', () => {
    const qs = questionsFor('manufacturing', title, {}, ctx)
    expect(qs.length).toBeGreaterThanOrEqual(3)
    expect(qs.length).toBeLessThanOrEqual(7)
    expect(qs.every((q) => q.options.length >= 2)).toBe(true)
    expect(qs.some((q) => q.id === 'reg')).toBe(true)
  })
  it('строится даже без ответов и содержит 5+ этапов, сроки и исполнителей', () => {
    const plan = buildPlan('manufacturing', title, {}, ctx)
    expect(plan.phases.length).toBeGreaterThanOrEqual(5)
    expect(plan.steps.length).toBeGreaterThan(20)
    expect(plan.steps.every((s) => new Date(s.dueAt).getTime() >= new Date(s.startAt).getTime())).toBe(true)
    const st = planStats(plan)
    expect(st.ai).toBeGreaterThanOrEqual(4)
    expect(st.people + st.gapSteps).toBeGreaterThan(5)
    // у каждого шага ассистента есть готовый результат
    expect(plan.steps.filter((s) => s.who === 'assistant').every((s) => !!s.prepared)).toBe(true)
  })
  it('шаги идут после тех, от которых зависят', () => {
    const plan = buildPlan('manufacturing', title, { stage: ['proto'], mode: ['full'], site: ['none'], reg: ['no'], money: ['partly'], when: ['y1'] }, ctx)
    const by = new Map(plan.steps.map((s) => [s.key, s]))
    for (const s of plan.steps) for (const k of s.after ?? []) {
      const dep = by.get(k)
      if (dep && s.who !== 'assistant' && dep.who !== 'assistant') expect(new Date(s.startAt).getTime()).toBeGreaterThanOrEqual(new Date(dep.dueAt).getTime() - 3 * 864e5)
    }
  })
  it('честно предупреждает, если срок нереален', () => {
    const plan = buildPlan('manufacturing', title, { stage: ['idea'], reg: ['no'], when: ['m6'] }, ctx)
    expect(plan.warnings.join(' ')).toMatch(/не успеть/)
    expect(new Date(plan.finish).getTime()).toBeGreaterThan(new Date(plan.deadline!).getTime())
  })
  it('техническое изделие не требует регистрации в Росздравнадзоре', () => {
    const plan = buildPlan('manufacturing', title, { reg: ['tech'] }, ctx)
    expect(plan.steps.some((s) => /Росздравнадзор/.test(s.title))).toBe(false)
    expect(plan.steps.some((s) => /сертификат или декларацию/.test(s.title))).toBe(true)
  })
  it('подбирает исполнителей по профилю и объясняет выбор', () => {
    const plan = buildPlan('manufacturing', title, {}, ctx)
    const acc = plan.steps.find((s) => s.key === 'unit')!
    const olga = seed.people.find((p) => p.name.startsWith('Ольга'))!
    expect(acc.assigneeId).toBe(olga.id)
    expect(acc.why).toMatch(/бухгалтер/)
    expect(plan.gaps.length).toBeGreaterThan(0)
  })
})

describe('бытовые планы', () => {
  it('торт: список продуктов и шаги по времени', () => {
    const qs = questionsFor('cooking', 'Испечь торт', {}, ctx)
    expect(qs[0].text).toBe('Какой торт?')
    const plan = buildPlan('cooking', 'Испечь торт', { dish: ['medovik'], size: ['m'], serve: ['sat'] }, ctx)
    expect(plan.title).toMatch(/Медовик/)
    const shop = plan.steps.find((s) => s.key === 'shop')!
    expect(shop.sub!.some((x) => /Мука пшеничная — 480 г/.test(x))).toBe(true)
    const cook = plan.steps.find((s) => s.key === 'cook')!
    // медовик должен пропитаться: готовим не позже чем за 8 часов до подачи
    expect(new Date(plan.finish).getTime() - new Date(cook.dueAt).getTime()).toBeGreaterThanOrEqual(8 * 3600e3)
    expect(new Date(shop.dueAt).getTime()).toBeLessThan(new Date(cook.dueAt).getTime())
    // покупки предлагаются домашним
    const wife = seed.people.find((p) => p.role === 'Жена')!
    expect(shop.assigneeId).toBe(wife.id)
  })
  it('половина рецепта пересчитывает продукты', () => {
    const plan = buildPlan('cooking', 'Испечь медовик', { size: ['s'], serve: ['sun'] }, ctx)
    const list = plan.steps.find((s) => s.key === 'list')!.prepared!.items!
    expect(list).toContain('Мука пшеничная — 240 г')
    expect(list).toContain('Яйца — 2 шт.')
  })
  it('незнакомое блюдо: честно говорит, что рецепта нет, и готовит поиск', () => {
    const plan = buildPlan('cooking', 'Испечь торт Прага', { dish: ['Прага'] }, ctx)
    const find = plan.steps.find((s) => s.key === 'find')!
    expect(find.prepared!.note).toMatch(/нет в моей встроенной базе/)
    expect(find.prepared!.links![0].url).toMatch(/^https:\/\/www\.google\.com\/search\?q=/)
  })
  it('билеты: готовый поиск с городами и датами', () => {
    const c = { ...ctx, settings: { ...ctx.settings, city: 'Москва' } }
    const qs = questionsFor('trip', 'Купить билет в Стамбул на пятницу', {}, c)
    expect(qs.map((q) => q.id)).toEqual(['back', 'pax', 'need'])
    const plan = buildPlan('trip', 'Купить билет в Стамбул на пятницу', { back: ['7'], pax: ['2'], need: ['hotel'] }, c)
    expect(plan.title).toBe('Поездка: Москва — Стамбул, 11 декабря — 18 декабря')
    const search = plan.steps.find((s) => s.key === 'search')!
    expect(search.prepared!.links![0].url).toBe('https://www.aviasales.ru/search/MOW1112IST18122')
    expect(plan.steps.some((s) => s.key === 'hotels')).toBe(true)
  })
  it('поездка без города отправления спрашивает его', () => {
    const qs = questionsFor('trip', 'Слетать в Стамбул в мае', {}, ctx)
    expect(qs.map((q) => q.id)).toEqual(['from', 'date', 'back', 'pax', 'need'])
  })
})
