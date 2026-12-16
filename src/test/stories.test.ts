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
    // Ответ по делу — карточка хода дела с последним словом исполнителя; на человека — только его дела
    expect(posts[0]).toMatchObject({ kind: 'progress', personId: dina.id, taskId: rep.id, quote: { text: 'Готово' } })
    expect(buildPosts(s(), NOW, son.id).every((p) => p.personId === son.id)).toBe(true)
  })

  it('короткие подписи и творительный падеж', () => {
    expect(shortTitle('Подготовить отчёт за ноябрь')).toBe('Подготовить отчёт')
    expect(shortTitle('На машине поменять резину на зимнюю')).toBe('Поменять резину')
    expect(shortTitle('Презентация')).toBe('Презентация')
    expect(withName('Дина')).toBe('Диной')
    expect(withName('Сын')).toBe('Сыном')
  })

  it('порядок колец: ваш ход и просроченное, застрявшее, сегодня, завтра, неделя, позже; важное раньше', () => {
    s().clearAll()
    const son = s().addPerson({ name: 'Сын', channel: 'telegram' })
    const give = (title: string, due: string | undefined, priority?: 1 | 2 | 3) => {
      const t = s().addTask({ title, due, priority })
      doing(t.id, son.id)
      return t
    }
    give('Позже без срока', undefined)
    give('Через две недели важное', at(14), 1)
    give('На неделе', at(4))
    give('На неделе важное', at(5), 1)
    give('Завтра', at(1))
    give('Сегодня', at(0))
    give('Просрочено', at(-2))
    const rep = s().addTask({ title: 'Ответ ждёт', due: at(3) })
    s().setAssignee(rep.id, son.id)
    s().incoming(son.id, 'Готово', rep.id)
    const st = buildStories(s(), NOW)
    const titles = st.rings.map((x) => x.ring.title)
    expect(titles.indexOf('Ответ ждёт')).toBeLessThan(titles.indexOf('Просрочено'))
    expect(titles.indexOf('Просрочено')).toBeLessThan(titles.indexOf('Сегодня'))
    // Колец не больше семи: последнее уходит за «+1»
    expect(titles).toHaveLength(7)
    expect(st.more).toBe(1)
    expect(titles.slice(-5)).toEqual(['Сегодня', 'Завтра', 'На неделе важное', 'На неделе', 'Через две недели важное'])
  })

  it('удаление дела: вернуть восстанавливает; исполнителю, которому писали, готовится «отбой»', () => {
    s().clearAll()
    const dina = s().addPerson({ name: 'Дина', channel: 'telegram', contact: '@dina' })
    const t = s().addTask({ title: 'Покрасить машину', due: at(3) })
    s().setAssignee(t.id, dina.id)
    useStore.setState((st) => ({ messages: st.messages.map((m) => (m.taskId === t.id ? { ...m, state: 'sent' as const, handed: new Date().toISOString() } : m)) }))
    s().removeTask(t.id)
    expect(s().tasks.find((x) => x.id === t.id)).toBeUndefined()
    expect(s().messages.some((m) => m.personId === dina.id && /отбой/.test(m.text))).toBe(true)
    s().ui.toast?.action?.run()
    expect(s().tasks.find((x) => x.id === t.id)?.title).toBe('Покрасить машину')
    expect(s().messages.some((m) => /отбой/.test(m.text))).toBe(false)
  })
})
