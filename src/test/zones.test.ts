// «Пульт»: дела раскладываются по тому, у кого мяч; всё, что идёт хорошо, сжато по людям.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildZones, quickAct } from '../core/zones'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })
const s = () => useStore.getState()
const at = (days: number) => { const d = new Date(NOW); d.setDate(d.getDate() + days); d.setHours(12, 0, 0, 0); return d.toISOString() }
const titles = (xs: { ring: { title: string } }[]) => xs.map((x) => x.ring.title)

describe('пульт', () => {
  it('раскладывает по зонам и сворачивает спокойные дела по людям', () => {
    s().clearAll()
    const dina = s().addPerson({ name: 'Дина', channel: 'telegram' })
    const own = s().addTask({ title: 'Позвонить в банк', due: at(0) })
    s().addTask({ title: 'Купить подарок', due: at(10) })
    s().addTask({ title: 'Сдать отчёт в налоговую', due: at(4) })
    const rep = s().addTask({ title: 'Отчёт', due: at(2) })
    s().setAssignee(rep.id, dina.id)
    s().incoming(dina.id, 'Готово', rep.id)
    for (const [i, t] of ['Сверка', 'Счета', 'Акт'].entries()) {
      const x = s().addTask({ title: t, due: at(3 + i) })
      // Поручение уже отправлено и взято в работу: без черновиков и неотправленных сообщений
      useStore.setState((st) => ({ tasks: st.tasks.map((y) => (y.id === x.id ? { ...y, assigneeId: dina.id, announced: true, decision: undefined, status: 'doing' } : y)) }))
    }

    const z = buildZones(s(), NOW)
    expect(titles(z.you)).toEqual(['Отчёт'])
    expect(quickAct(z.you[0], s())).toBe('accept')
    expect(titles(z.mine)).toEqual(['Позвонить в банк', 'Сдать отчёт в налоговую'])
    expect(quickAct(z.mine[0], s())).toBe('done')
    expect(z.flow).toHaveLength(1)
    expect(z.flow[0].personId).toBe(dina.id)
    expect(titles(z.flow[0].items)).toEqual(['Сверка', 'Счета', 'Акт'])
    expect(z.flowCount).toBe(3)
    expect(titles(z.later)).toEqual(['Купить подарок'])
    expect(own.id).toBeTruthy()
  })

  it('важное идёт первым внутри зоны, фильтр сферы работает', () => {
    s().clearAll()
    const a = s().addTask({ title: 'Обычное', due: at(0) })
    const b = s().addTask({ title: 'Важное', due: at(0), priority: 1 })
    const z = buildZones(s(), NOW)
    expect(titles(z.mine)).toEqual(['Важное', 'Обычное'])
    const other = s().spaces.find((x) => x.id !== b.spaceId)
    if (other) {
      s().updateTask(a.id, { spaceId: other.id })
      expect(titles(buildZones(s(), NOW, other.id).mine)).toEqual(['Обычное'])
    }
  })
})
