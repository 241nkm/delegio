import { describe, expect, it } from 'vitest'
import { helpFor } from '../ai/help'
import { importanceOf, sphereOf } from '../ai/parser'
import { resultsOf } from '../core/results'
import type { Task } from '../types'

describe('помощь по делу', () => {
  it('вафли: рецепт и продукты галочками', () => {
    const h = helpFor('Выпечь вафли')!
    expect(h.prepared.title).toMatch(/Вафли/i)
    expect(h.prepared.text).toMatch(/Как готовить/)
    expect(h.checklist?.some((x) => /Мука/.test(x))).toBe(true)
  })
  it('незнакомое блюдо: поиск рецепта', () => {
    const h = helpFor('Приготовить хинкали')!
    expect(h.prepared.kind).toBe('links')
  })
  it('врач, звонок, подарок, уборка', () => {
    expect(helpFor('Записаться к стоматологу')?.prepared.title).toBe('К врачу')
    expect(helpFor('Позвонить в банк')?.prepared.items?.[0]).toMatch(/договора/)
    expect(helpFor('Подарок маме')?.prepared.title).toBe('Идеи подарка')
    expect(helpFor('Генеральная уборка')?.checklist?.length).toBeGreaterThan(3)
  })
  it('обычные дела без помощи', () => {
    expect(helpFor('Купить шоколадку')).toBeUndefined()
    expect(helpFor('Отправить фото')).toBeUndefined()
  })
})

describe('сфера и важность', () => {
  it('сфера по словам', () => {
    expect(sphereOf('выпечь вафли', 'work', 'home', 'work')).toBe('home')
    expect(sphereOf('подписать договор с клиентом', 'home', 'home', 'work')).toBe('work')
    expect(sphereOf('позвонить', 'work', 'home', 'work')).toBe('work')
  })
  it('важность по сути', () => {
    expect(importanceOf('оплатить налог')).toBe(1)
    expect(importanceOf('посмотреть фильм')).toBe(3)
    expect(importanceOf('выпечь вафли')).toBe(2)
    expect(importanceOf('вафли, не срочно')).toBe(3)
  })
})

describe('итоги', () => {
  it('по сферам и важному', () => {
    const now = new Date(2026, 11, 15, 12)
    const iso = (h: number) => new Date(2026, 11, 15, h).toISOString()
    const t = (x: Partial<Task>): Task => ({ id: Math.random().toString(36), title: 'x', spaceId: 'home', status: 'todo', priority: 2, createdAt: iso(8), source: 'manual', history: [], ...x }) as Task
    const r = resultsOf({
      spaces: [{ id: 'home', name: 'Дом', type: 'family' }, { id: 'work', name: 'Работа', type: 'company' }],
      tasks: [t({ due: iso(18) }), t({ status: 'done', doneAt: iso(10), due: iso(18) }), t({ spaceId: 'work', priority: 1, title: 'Налог', due: iso(18) })],
    }, now)
    expect(r.spheres.find((s) => s.id === 'home')).toMatchObject({ done: 1, total: 2 })
    expect(r.important).toMatchObject({ done: 0, total: 1 })
    expect(r.advice).toMatch(/Налог/)
  })
})
