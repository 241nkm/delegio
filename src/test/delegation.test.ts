// Поручение: галочки показывают, где мяч. Готово только после ответа исполнителя и вашей приёмки.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { stageOf } from '../core/delegation'
import { taskRing } from '../core/rings'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })

const s = () => useStore.getState()
const task = (id: string) => s().tasks.find((x) => x.id === id)!
const stage = (id: string) => stageOf(task(id), s(), NOW)!.stage

describe('поручение проходит стадии', () => {
  it('не отправлено → отправлено → в работе → сдано → принято', () => {
    s().clearAll()
    const p = s().addPerson({ name: 'Руслан', channel: 'whatsapp', contact: '+7 916 000-00-00' })
    const t = s().addTask({ title: 'Найти помещение 60 м²' })
    s().setAssignee(t.id, p.id)
    expect(stage(t.id)).toBe('draft')
    expect(task(t.id).status).toBe('todo')

    // Владелец отправил поручение из мессенджера
    const m = s().messages.find((x) => x.taskId === t.id && x.from === 'assistant')!
    s().handOff(m.id, 'said')
    expect(stage(t.id)).toBe('sent')
    expect(task(t.id).status).not.toBe('done')
    expect(taskRing(task(t.id), s(), NOW).sub).toMatch(/отправлено/)

    s().incoming(p.id, 'Взял в работу', t.id)
    expect(stage(t.id)).toBe('taken')

    s().incoming(p.id, 'Готово', t.id)
    expect(stage(t.id)).toBe('review')
    expect(task(t.id).status).toBe('review')
    expect(taskRing(task(t.id), s(), NOW).flag).toBe('you')

    s().decide(t.id, true)
    expect(stage(t.id)).toBe('done')
    expect(task(t.id).status).toBe('done')
  })

  it('сообщение исполнителю не ставит галочку «готово»', () => {
    s().clearAll()
    const p = s().addPerson({ name: 'Маша', channel: 'whatsapp', contact: '+7 916 111-11-11' })
    const t = s().addTask({ title: 'Сдать английский', assigneeId: p.id })
    s().tell(t.id, 'Как успехи?')
    expect(task(t.id).status).toBe('todo')
    expect(['draft', 'sent']).toContain(stage(t.id))
  })

  it('передали другому: прежнее «в работе» не переходит к новому исполнителю', () => {
    s().clearAll()
    const a = s().addPerson({ name: 'Ахмет', channel: 'whatsapp', contact: '+7 916 222-22-22' })
    const b = s().addPerson({ name: 'Дина', channel: 'whatsapp', contact: '+7 916 333-33-33' })
    const t = s().addTask({ title: 'Договор аренды', assigneeId: a.id })
    s().incoming(a.id, 'Взял', t.id)
    expect(stage(t.id)).toBe('taken')
    s().setAssignee(t.id, b.id)
    expect(task(t.id).status).toBe('todo')
    expect(stage(t.id)).toBe('draft')
  })

  it('заготовку ассистента отдали сотруднику: дело снова открыто', () => {
    s().clearAll()
    const p = s().addPerson({ name: 'Руслан', channel: 'whatsapp', contact: '+7 916 444-44-44' })
    const t = s().addTask({ title: 'Текст объявления', by: 'assistant', status: 'done', doneAt: NOW.toISOString() })
    s().setAssignee(t.id, p.id)
    expect(task(t.id).status).toBe('todo')
    expect(task(t.id).doneAt).toBeUndefined()
  })
})
