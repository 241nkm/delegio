import { describe, expect, it } from 'vitest'
import { assign, greetingOf, open, remind } from '../ai/compose'
import type { Person, Task } from '../types'

const base: Person = { id: 'p1', name: 'Катя Иванова', role: '', spaceId: 'home', channel: 'whatsapp', autonomy: 1, formal: false, consent: { status: 'yes' }, facts: [], skills: [], promises: [], color: '#000' }
const t: Task = { id: 't1', title: 'Заказать торт', spaceId: 'home', status: 'todo', createdAt: new Date().toISOString() } as Task
const S = { userName: '', assistantName: '', signature: 'owner' as const }
const morning = new Date(2026, 11, 15, 9, 0)
const evening = new Date(2026, 11, 15, 20, 0)

describe('живые сообщения', () => {
  it('приветствие по выбору человека', () => {
    expect(greetingOf({ ...base, formal: true }, morning)).toBe('Доброе утро')
    expect(greetingOf({ ...base, formal: true }, evening)).toBe('Добрый вечер')
    expect(greetingOf({ ...base, greeting: 'Салам' }, evening)).toBe('Салам')
    expect(open({ ...base, greeting: 'Салам' }, 'есть дело', true)).toBe('Салам, Катя! Есть дело')
    expect(open({ ...base, greeting: '' }, 'Есть дело', true)).toBe('Катя, есть дело')
    expect(open({ ...base, callName: 'Катюша' }, 'есть дело', false)).toBe('Катюша, есть дело')
  })
  it('в первом сообщении по проекту суть, дальше только название', () => {
    const first = assign(base, { ...t, goalId: 'g' }, S, { now: morning, greet: true, project: { title: 'День рождения мамы', brief: 'Собираем всех у нас, сюрприз', first: true, mine: 2 } })
    expect(first).toMatch(/«День рождения мамы»/)
    expect(first).toMatch(/Собираем всех у нас, сюрприз\./)
    expect(first).toMatch(/На тебе 2 шага/)
    const next = assign(base, { ...t, id: 't2', goalId: 'g' }, S, { now: morning, greet: false, project: { title: 'День рождения мамы', brief: 'Собираем всех у нас, сюрприз', first: false, mine: 1 } })
    expect(next).not.toMatch(/сюрприз/)
    expect(next).toMatch(/^Катя, /)
    expect(next).toMatch(/когда (займёшься|возьмёшься)/)
  })
  it('без приветствия в идущем разговоре', () => {
    expect(remind(base, t, { now: morning, greet: false })).toMatch(/^Катя, /)
  })
  it('просьба первой строкой, проект — ниже', () => {
    const m = assign(base, { ...t, goalId: 'g' }, S, { now: morning, greet: false, project: { title: 'День рождения мамы', first: true, mine: 1 } })
    const [line1, ...rest] = m.split('\n')
    expect(line1.toLowerCase()).toMatch(/торт/)
    expect(line1).not.toMatch(/День рождения мамы/)
    expect(rest.join('\n')).toMatch(/«День рождения мамы»/)
  })
  it('скрытое название проекта не уходит исполнителю', () => {
    const m = assign(base, { ...t, goalId: 'g' }, S, { now: morning, greet: false, project: { first: true, mine: 2 } })
    expect(m).not.toMatch(/проект/i)
    expect(m.toLowerCase()).toMatch(/торт/)
  })
})
