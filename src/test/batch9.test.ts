// Пакет 16.12: напоминание по «напомню», «половина готова», горящий срок, «Исполненные»,
// «Где остановились», совет о сроке, дело группе (за них, + исполнитель) и напоминание за час.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { REMIND } from '../ui/Bar'
import { parsePhrase, parseReply } from '../ai/parser'
import { hotOf } from '../core/rings'
import { buildDone } from '../core/posts'
import { whereNow } from '../core/projects'
import { readPlan, withDeadline } from '../ai/brain/goal'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })
const s = () => useStore.getState()

describe('пакет 16.12', () => {
  it('«напомню», «напомнить», «не забыть» в любом месте — напоминание; «напомню» уходит из названия', () => {
    for (const x of ['Напомню купить хлеб', 'напомнить позвонить маме', 'завтра напомни про врача', 'Не забыть оплатить свет']) expect(REMIND.test(x)).toBe(true)
    expect(REMIND.test('Купить хлеб')).toBe(false)
    const r = parsePhrase('Напомню купить хлеб', { people: [], spaces: s().spaces, spaceId: s().spaces[0]?.id ?? 'x', now: NOW })
    expect(r.kind === 'task' && r.title).toBe('Купить хлеб')
  })

  it('«Половина готова» — ещё в работе, «Вопрос» — вопрос', () => {
    expect(parseReply('Половина готова').type).toBe('doing')
    expect(parseReply('Вопрос').type).toBe('question')
    expect(parseReply('Готово').type).toBe('done')
  })

  it('горит срок: меньше 3 часов — плашка со временем, прошёл — «−N»', () => {
    const at = (h: number) => new Date(NOW.getTime() + h * 3600e3).toISOString()
    expect(hotOf({ due: at(0.5), hasTime: true, status: 'todo' }, NOW)).toMatchObject({ badge: '14:30', line: 'через 30 мин' })
    expect(hotOf({ due: at(5), hasTime: true, status: 'todo' }, NOW)).toBeNull()
    expect(hotOf({ due: at(-2), hasTime: true, status: 'todo' }, NOW)?.badge).toBe('−2 ч')
  })

  it('«Исполненные»: по дням, шаги одного проекта — одной строкой; «Где остановились»', () => {
    s().clearAll()
    const g = { id: 'g1', spaceId: s().spaces[0].id, title: 'Кафе' }
    useStore.setState((st) => ({ goals: [...st.goals, g] }))
    const a = s().addTask({ title: 'Найти помещение', goalId: 'g1' })
    const b = s().addTask({ title: 'Смета ремонта', goalId: 'g1' })
    s().addTask({ title: 'Подписать договор', goalId: 'g1' })
    s().setStatus(a.id, 'done'); s().setStatus(b.id, 'done')
    const days = buildDone(s(), NOW)
    expect(days[0].day).toBe('today')
    expect(days[0].rows).toHaveLength(1)
    expect(days[0].rows[0]).toMatchObject({ goalId: 'g1', title: 'Кафе' })
    expect(days[0].rows[0].taskIds).toHaveLength(2)
    expect(whereNow(s().goals.find((x) => x.id === 'g1')!, s().tasks, s().people, NOW)).toMatch(/^Сделано 2 из 3\. Сейчас: вы — подписать договор/)
  })

  it('совет о сроке: только если выбранный срок короче, чем у практиков', () => {
    const bp = readPlan({ phases: ['Помещение', 'Запуск'], steps: [{ title: 'Найти помещение', phase: 0, days: 30, who: 'me', done: 'Подписан договор аренды' }, { title: 'Сравнить поставщиков кофе', phase: 1, days: 3, who: 'ai', out: 'таблица 5 поставщиков' }], typicalDays: [120, 180], realistic: 'Обычно 4–6 мес.: ремонт и разрешения', short: 'Кафе' }, { trustAi: true })!
    expect(bp.short).toBe('Кафе')
    expect(bp.steps[0].crit).toBe('Подписан договор аренды')
    expect(bp.steps[1].note).toBe('Ассистент отдаст: таблица 5 поставщиков')
    const soon = withDeadline(bp, new Date(NOW.getTime() + 30 * 864e5), NOW)
    expect(soon.warnings?.[0]).toMatch(/^Реально 4–6 мес/)
    expect(withDeadline(bp, new Date(NOW.getTime() + 200 * 864e5), NOW).warnings).toBeUndefined()
  })

  it('дело группе: отметить за человека, добавить исполнителя, закрыть всё', () => {
    s().clearAll()
    const a = s().addPerson({ name: 'Абдулла', channel: 'telegram' })
    const z = s().addPerson({ name: 'Зарина', channel: 'telegram' })
    const r = s().addPerson({ name: 'Рустам', channel: 'telegram' })
    const grp = s().addGroup('Семья')!
    useStore.setState((st) => ({ groups: st.groups.map((x) => (x.id === grp.id ? { ...x, memberIds: [a.id, z.id] } : x)) }))
    const gid = grp.id
    const goal = s().sendToGroup(gid, 'ужин сегодня в 19:00')!
    expect(goal.group).toBe('Семья')
    const steps = () => s().tasks.filter((t) => t.goalId === goal.id)
    expect(steps()).toHaveLength(2)
    s().doneFor(steps()[0].id)
    expect(steps()[0].status).toBe('done')
    expect(steps()[0].history.at(-1)?.text).toMatch(/^Отмечено вами за/)
    s().addToGoal(goal.id, r.id)
    expect(steps().map((t) => t.assigneeId)).toContain(r.id)
    s().closeGoal(goal.id)
    expect(steps().every((t) => t.status === 'done')).toBe(true)
  })

  it('за час до срока исполнитель молчит — ассистент напоминает сам, один раз', () => {
    s().clearAll()
    s().setSettings({ onboarded: true, quietFrom: undefined, quietTo: undefined } as never)
    const p = s().addPerson({ name: 'Абдулла', channel: 'telegram' })
    const t = s().addTask({ title: 'Забрать торт', due: new Date(2026, 11, 15, 19, 0).toISOString(), hasTime: true })
    s().setAssignee(t.id, p.id)
    for (const m of s().messages) if (m.from === 'assistant' && !m.handed && m.state === 'sent') s().handOff(m.id, 'said')
    const count = () => s().messages.filter((m) => m.taskId === t.id && m.from === 'assistant' && m.state !== 'cancelled').length
    const before = count()
    vi.setSystemTime(new Date(2026, 11, 15, 17, 30)); s().tick()
    expect(count()).toBe(before)
    vi.setSystemTime(new Date(2026, 11, 15, 18, 10)); s().tick()
    expect(count()).toBe(before + 1)
    expect(s().tasks.find((x) => x.id === t.id)?.autoNudged).toBeTruthy()
    vi.setSystemTime(new Date(2026, 11, 15, 18, 40)); s().tick()
    expect(count()).toBe(before + 1)
    vi.setSystemTime(NOW)
  })
})
