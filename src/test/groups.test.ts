// Группы людей: стартовые группы для старых записей, «Дом, ужин в 19:00» — дело у каждого участника.
import { describe, expect, it } from 'vitest'
import { defaultGroups, groupHit } from '../core/groups'
import { migrate } from '../lib/storage'
import { useStore } from '../store'

const s = () => useStore.getState()

describe('группы', () => {
  it('старые записи без групп получают Дом, Офис, Друзья по сферам людей', () => {
    const d = migrate({ schema: 2, tasks: [], settings: {}, spaces: [{ id: 'work', name: 'Работа', type: 'company' }, { id: 'home', name: 'Дом', type: 'family' }],
      people: [{ id: 'a', name: 'Анна', spaceId: 'home' }, { id: 'b', name: 'Ахмет', spaceId: 'work' }] })!
    expect(d.groups.map((g) => g.name)).toEqual(['Дом', 'Офис', 'Друзья'])
    expect(d.groups[0].memberIds).toEqual(['a'])
    expect(d.groups[1].memberIds).toEqual(['b'])
    const kept = migrate({ ...d, groups: [{ id: 'x', name: 'Спорт', color: '#000', memberIds: ['a'] }] })!
    expect(kept.groups.map((g) => g.name)).toEqual(['Спорт'])
  })

  it('узнаёт фразу для группы', () => {
    const gs = defaultGroups([{ id: 'home', name: 'Дом', type: 'family' }], [{ id: 'a', spaceId: 'home' } as never])
    expect(groupHit('Дом, ужин сегодня в 19:00', gs)?.rest).toBe('ужин сегодня в 19:00')
    expect(groupHit('дом: ужин', gs)?.group.name).toBe('Дом')
    expect(groupHit('Офис, планёрка в 8', gs)).toBeNull() // в Офисе никого
    expect(groupHit('Домашнее задание', gs)).toBeNull()
  })

  it('дело всей группе: проект и шаг у каждого со сроком', () => {
    s().clearAll()
    const a = s().addPerson({ name: 'Анна', channel: 'telegram', contact: '@anna' })
    const b = s().addPerson({ name: 'Соня', channel: 'telegram', contact: '@sonya' })
    const g = s().addGroup('Семья')!
    s().toggleMember(g.id, a.id)
    s().toggleMember(g.id, b.id)
    const goal = s().sendToGroup(g.id, 'ужин сегодня в 19:00')!
    expect(goal.title).toBe('Семья: Ужин')
    const steps = s().tasks.filter((t) => t.goalId === goal.id)
    expect(steps.map((t) => t.assigneeId).sort()).toEqual([a.id, b.id].sort())
    expect(steps.every((t) => t.hasTime && new Date(t.due!).getHours() === 19)).toBe(true)
    expect(s().messages.filter((m) => steps.some((t) => t.id === m.taskId)).length).toBeGreaterThanOrEqual(2)
    s().toggleMember(g.id, b.id)
    expect(s().groups.find((x) => x.id === g.id)!.memberIds).toEqual([a.id])
    s().deletePerson(a.id)
    expect(s().groups.find((x) => x.id === g.id)!.memberIds).toEqual([])
  })
})
