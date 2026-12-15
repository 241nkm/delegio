// Кольца-сторис и лента: порядок колец, фильтр по человеку, короткие подписи, конечная лента.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildPosts } from '../core/posts'
import { buildStories, shortTitle, withName } from '../core/stories'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })
const s = () => useStore.getState()
const at = (days: number) => { const d = new Date(NOW); d.setDate(d.getDate() + days); d.setHours(12, 0, 0, 0); return d.toISOString() }
const doing = (id: string, assigneeId: string) =>
  useStore.setState((st) => ({ tasks: st.tasks.map((y) => (y.id === id ? { ...y, assigneeId, announced: true, decision: undefined, status: 'doing' } : y)) }))

describe('кольца-сторис', () => {
  it('ваш ход слева, своё на сегодня внизу, фильтр по человеку', () => {
    s().clearAll()
    const dina = s().addPerson({ name: 'Дина', channel: 'telegram' })
    const son = s().addPerson({ name: 'Сын', channel: 'telegram' })
    s().addTask({ title: 'Позвонить в банк', due: at(0) })
    const calm = s().addTask({ title: 'Сверка', due: at(3) })
    doing(calm.id, dina.id)
    const hw = s().addTask({ title: 'Уроки', due: at(2) })
    doing(hw.id, son.id)
    const rep = s().addTask({ title: 'Отчёт', due: at(2) })
    s().setAssignee(rep.id, dina.id)
    s().incoming(dina.id, 'Готово', rep.id)

    const st = buildStories(s(), NOW)
    expect(st.rings[0].ring.title).toBe('Отчёт')
    expect(st.rings.map((x) => x.ring.title)).not.toContain('Позвонить в банк')
    expect([st.now?.title, ...st.mine.map((t) => t.title)]).toContain('Позвонить в банк')

    const withDina = buildStories(s(), NOW, { kind: 'person', id: dina.id }).rings.map((x) => x.ring.title)
    expect(withDina.sort()).toEqual(['Отчёт', 'Сверка'])
    expect(buildStories(s(), NOW, { kind: 'person', id: son.id }).rings.map((x) => x.ring.title)).toEqual(['Уроки'])

    const posts = buildPosts(s(), NOW)
    expect(posts[0]).toMatchObject({ kind: 'reply', personId: dina.id, taskId: rep.id })
    expect(buildPosts(s(), NOW, son.id)).toHaveLength(0)
  })

  it('короткие подписи и творительный падеж', () => {
    expect(shortTitle('Подготовить отчёт за ноябрь')).toBe('Подготовить отчёт')
    expect(shortTitle('На машине поменять резину на зимнюю')).toBe('Поменять резину')
    expect(shortTitle('Презентация')).toBe('Презентация')
    expect(withName('Дина')).toBe('Диной')
    expect(withName('Сын')).toBe('Сыном')
  })
})
