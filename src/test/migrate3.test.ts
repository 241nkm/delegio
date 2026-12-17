import { describe, expect, it } from 'vitest'
import { migrate } from '../lib/storage'

const base = (extra: object = {}) => ({
  schema: 2,
  spaces: [{ id: 'work', name: 'Работа', type: 'company' }],
  groups: [],
  people: [{ id: 'p1', name: 'Дина', role: '', spaceId: 'work', channel: 'telegram', autonomy: 1, formal: true, consent: { status: 'yes' }, facts: [], skills: [], promises: [], color: '#000' }],
  tasks: [
    { id: 't1', title: 'Шаг 1', spaceId: 'work', status: 'done', priority: 2, goalId: 'g1', createdAt: '2026-12-01', doneAt: '2026-12-02T10:00:00Z', source: 'manual', history: [] },
    { id: 't2', title: 'Шаг 2', spaceId: 'work', status: 'done', priority: 2, goalId: 'g1', createdAt: '2026-12-01', doneAt: '2026-12-03T10:00:00Z', source: 'manual', history: [] },
    { id: 't3', title: 'Шаг', spaceId: 'work', status: 'todo', priority: 2, goalId: 'g2', createdAt: '2026-12-01', source: 'manual', history: [] },
  ],
  goals: [{ id: 'g1', spaceId: 'work', title: 'Готовый' }, { id: 'g2', spaceId: 'work', title: 'Идёт' }],
  messages: [{ id: 'm1', personId: 'p1', at: '2026-12-02T10:00:00Z', from: 'them', text: 'готово', state: 'sent' }],
  txns: [], events: [], inbox: [], aiLog: [], notices: [], memos: [], hidden: {},
  settings: { userName: '', assistantName: '', signature: 'owner', currency: '₽', aiAutonomy: 1, workStart: 9, workEnd: 19, quietFrom: 21, quietTo: 8, onboarded: true },
  ...extra,
})

describe('миграция схемы 2 → 3', () => {
  it('ничего не теряет', () => {
    const d = migrate(base())!
    expect(d.schema).toBeGreaterThanOrEqual(3)
    expect(d.tasks.map((t) => t.id)).toEqual(['t1', 't2', 't3'])
    expect(d.goals.map((g) => g.id)).toEqual(['g1', 'g2'])
    expect(d.people).toHaveLength(1)
    expect(d.profile).toEqual([])
  })
  it('полностью сделанный проект становится завершённым, идущий остаётся', () => {
    const d = migrate(base())!
    expect(d.goals[0].status).toBe('done')
    expect(d.goals[0].doneAt).toBe('2026-12-03T10:00:00Z')
    expect(d.goals[1].status).toBeUndefined()
  })
  it('старая переписка считается прочитанной', () => {
    const d = migrate(base())!
    expect(d.messages[0].seen).toBe('2026-12-02T10:00:00Z')
  })
  it('повторная миграция ничего не меняет', () => {
    const once = migrate(base())!
    expect(migrate(JSON.parse(JSON.stringify(once)))).toEqual(once)
  })
})
