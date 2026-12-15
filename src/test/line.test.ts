// «Одна линия»: дела и проекты на одной оси времени, проект раскрывается в ветку шагов,
// свёрнутый проект показывает только шаги со знаком. Плюс новые цели в базе знаний и ответы исполнителей.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { parseReply } from '../ai/parser'
import { buildPlan, detectPlan } from '../ai/plans'
import { partsOf } from '../ai/plans/home'
import type { PlanContext } from '../ai/planner'
import { bucketOf, buildLine, busyPeople, personLine, projectSteps } from '../core/line'
import { makeSeed } from '../seed'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })
const s = () => useStore.getState()
const at = (days: number) => { const d = new Date(NOW); d.setDate(d.getDate() + days); d.setHours(12, 0, 0, 0); return d.toISOString() }

describe('одна линия', () => {
  it('раскладывает сроки по отрезкам', () => {
    expect(bucketOf(at(-2), 'none', NOW)).toBe('late')
    expect(bucketOf(at(0), 'none', NOW)).toBe('today')
    expect(bucketOf(at(1), 'none', NOW)).toBe('tomorrow')
    expect(bucketOf(at(5), 'none', NOW)).toBe('week')
    expect(bucketOf(at(30), 'none', NOW)).toBe('later')
    expect(bucketOf(undefined, 'none', NOW)).toBe('none')
    expect(bucketOf(undefined, 'you', NOW)).toBe('today')
  })

  it('дело и проект стоят на одной линии, шаги проекта — в его ветке по этапам', () => {
    s().clearAll()
    const p = s().addPerson({ name: 'Ахмет', channel: 'telegram' })
    s().addTask({ title: 'Позвонить в банк', due: at(0) })
    const gid = 'g1'
    useStore.setState((st) => ({ goals: [...st.goals, { id: gid, spaceId: st.ui.spaceId, title: 'Открыть второй магазин', phases: ['Помещение', 'Команда'] }] }))
    const a = s().addTask({ title: 'Нанять продавцов', goalId: gid, phase: 'Команда', due: at(20) })
    const b = s().addTask({ title: 'Подписать аренду', goalId: gid, phase: 'Помещение', due: at(3) })
    s().setAssignee(b.id, p.id)
    s().incoming(p.id, 'Готово', b.id)

    const line = buildLine(s(), NOW)
    const items = line.flatMap((x) => x.items)
    expect(items.map((i) => i.ring.title)).toEqual(expect.arrayContaining(['Позвонить в банк', 'Открыть второй магазин']))
    // шаги проекта не дублируются на линии отдельными делами
    expect(items.some((i) => i.ring.title === 'Нанять продавцов')).toBe(false)
    const proj = items.find((i) => i.steps)!
    expect(proj.steps!.map((x) => x.task.title)).toEqual(['Подписать аренду', 'Нанять продавцов'])
    expect(proj.steps!.map((x) => x.phase)).toEqual(['Помещение', 'Команда'])
    // проект стоит на линии по ближайшему сроку шага, а сданный шаг виден и в свёрнутом виде
    expect(line.find((x) => x.items.includes(proj))!.bucket).toBe('week')
    expect(proj.urgent!.map((x) => x.task.id)).toEqual([b.id])
    expect(projectSteps(s().goals[0], s(), NOW)).toHaveLength(2)
    expect(a.goalId).toBe(gid)
  })

  it('аватар над линией показывает всё, где мяч у человека, со всех проектов', () => {
    const p = s().people.find((x) => x.name === 'Ахмет')!
    const t = s().addTask({ title: 'Купить кассу' })
    s().setAssignee(t.id, p.id)
    const mine = personLine(p.id, s(), NOW)
    expect(mine.map((x) => x.task.title)).toEqual(expect.arrayContaining(['Подписать аренду', 'Купить кассу']))
    expect(mine.find((x) => x.task.title === 'Подписать аренду')!.project).toBe('Открыть второй магазин')
    const busy = busyPeople(s())
    expect(busy[0]).toMatchObject({ id: p.id, open: 2, flagged: true })
  })

  it('ответ из Telegram-бота помечен как пришедший сам', () => {
    const p = s().people.find((x) => x.name === 'Ахмет')!
    const t = s().tasks.find((x) => x.title === 'Купить кассу')!
    s().incoming(p.id, 'Беру', t.id, 'bot')
    const m = s().messages.filter((x) => x.taskId === t.id && x.from === 'them').pop()!
    expect(m.via).toBe('bot')
  })
})

describe('ответы исполнителей', () => {
  it('понимает короткие ответы на напоминание', () => {
    expect(parseReply('По плану', NOW).type).toBe('doing')
    expect(parseReply('👍', NOW).type).toBe('doing')
    const r = parseReply('Нужен ещё день', NOW)
    expect(r.type).toBe('reschedule')
    if (r.type === 'reschedule') expect(r.due?.getDate()).toBe(16)
    expect(parseReply('нужно еще два дня', NOW).type).toBe('reschedule')
  })
})

describe('база знаний: новые цели', () => {
  const seed = makeSeed(NOW)
  const ctx: PlanContext = { people: seed.people, tasks: seed.tasks, spaces: seed.spaces, spaceId: 'work', settings: seed.settings, now: NOW }
  it.each([
    ['Хочу похудеть на 10 кг к лету', 'health'],
    ['Бросить курить', 'health'],
    ['Увеличить продажи магазина', 'growth'],
    ['Запустить рекламу в инстаграм', 'growth'],
    ['Свадьба в июне', 'wedding'],
  ])('«%s» → %s', (phrase, id) => {
    expect(detectPlan(phrase)?.archetype).toBe(id)
    const plan = buildPlan(id, phrase, {}, ctx)
    expect(plan.steps.length).toBeGreaterThan(5)
    expect(plan.phases.length).toBe(3)
  })

  it('перечисленные части цели становятся отдельными шагами', () => {
    expect(partsOf('Сделать сайт, логотип и визитки')).toEqual(['сайт', 'логотип', 'визитки'])
    expect(partsOf('Наладить учёт на складе')).toEqual([])
    const plan = buildPlan('generic', 'Сделать сайт, логотип и визитки', { size: ['m'] }, ctx)
    expect(plan.steps.map((x) => x.title)).toEqual(expect.arrayContaining(['Сделать сайт', 'Сделать логотип', 'Сделать визитки']))
  })
})
