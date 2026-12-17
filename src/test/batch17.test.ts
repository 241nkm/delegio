import { describe, expect, it } from 'vitest'
import { migrate } from '../lib/storage'
import { kindFor, mirrorRel, needsRelChip, relOf, rightsOf } from '../core/rel'
import { blockedBy, crew, isTeam, needProgress, teamHint } from '../core/team'
import { stepContext } from '../ai/brain/context'
import type { Task } from '../types'

const task = (o: Partial<Task>): Task => ({ id: 't', title: 'Шаг', spaceId: 'w', status: 'todo', priority: 2, createdAt: '2026-12-01', source: 'manual', history: [], ...o } as Task)

describe('миграция 3 → 4: автор сообщения', () => {
  it('проставляет authorId и ничего не теряет', () => {
    const d = migrate({
      schema: 3, spaces: [], groups: [], people: [], tasks: [], goals: [], txns: [], events: [], inbox: [], aiLog: [], notices: [], memos: [], hidden: {},
      settings: { userName: '', assistantName: '', signature: 'owner', currency: '₽', aiAutonomy: 1, workStart: 9, workEnd: 19, quietFrom: 21, quietTo: 8, onboarded: true },
      messages: [
        { id: 'a', personId: 'p1', at: '2026-12-02', from: 'them', text: 'готово', state: 'sent' },
        { id: 'b', personId: 'p1', at: '2026-12-02', from: 'assistant', text: 'сделай', state: 'sent' },
      ],
    })!
    expect(d.schema).toBe(4)
    expect(d.messages.map((m) => m.authorId)).toEqual(['p1', 'me'])
  })
})

describe('роли из профиля', () => {
  it('связь из роли и вид дела', () => {
    expect(relOf({ role: 'сын, 12 лет' })).toBe('child')
    expect(relOf({ role: 'бухгалтер' })).toBe('employee')
    expect(kindFor({ role: 'бухгалтер' })).toBe('order')
    expect(kindFor({ role: 'жена' })).toBe('request')
    expect(kindFor({ role: 'начальник' }, 'Утвердить бюджет')).toBe('decision')
    expect(kindFor({ role: 'бухгалтер', allowsOrders: false })).toBe('request')
    expect(needsRelChip({ role: '' })).toBe(true)
    expect(mirrorRel('employee')).toBe('boss')
    expect(rightsOf({ role: 'папа' }).canOrder).toBe(true)
    expect(rightsOf({ role: 'папа', rights: { canOrder: false } }).canOrder).toBe(false)
  })
})

describe('совместный шаг', () => {
  it('команда, сбор, зависимости, подсказка', () => {
    const t = task({ team: [{ who: 'me' }, { who: 'p1' }, { who: 'p2' }], need: [{ id: 'n1', what: 'паспорт', who: 'p1', status: 'got' }, { id: 'n2', what: 'ИНН', who: 'p2', status: 'wait' }] })
    expect(isTeam(t)).toBe(true)
    expect(crew(t)).toEqual(['me', 'p1', 'p2'])
    expect(needProgress(t).got).toBe(1)
    const a = task({ id: 'a' }), b = task({ id: 'b', after: ['a'] })
    expect(blockedBy(b, [a, b]).map((x) => x.id)).toEqual(['a'])
    expect(teamHint('Собрать сканы паспортов 3 учредителей')?.count).toBe(3)
  })
  it('контекст шага знает проект и место шага', () => {
    const s1 = task({ id: 's1', title: 'Выбрать название', goalId: 'g', status: 'done' })
    const s2 = task({ id: 's2', title: 'Сканы паспортов', goalId: 'g' })
    const ctx = stepContext(s2, { tasks: [s1, s2], goals: [{ id: 'g', spaceId: 'w', title: 'Регистрация ООО' } as never], people: [], messages: [] })!
    expect(ctx).toContain('Регистрация ООО')
    expect(ctx).toContain('шаг 2 из 2')
    expect(ctx.length).toBeLessThanOrEqual(1500)
  })
})
