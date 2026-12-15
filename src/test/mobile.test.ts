// Сценарии из проверки мобильной версии: перенос срока своего дела, сообщение исполнителю, память о сроках.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildRings, taskRing } from '../core/rings'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })

const s = () => useStore.getState()

describe('своё дело: срок прошёл, перенёс на завтра', () => {
  it('сегодня знака нет, завтра появляется «ваш ход: срок сегодня»', () => {
    s().clearAll()
    const late = new Date(NOW); late.setDate(late.getDate() - 6); late.setHours(12, 0, 0, 0)
    const t = s().addTask({ title: 'Подписать договор с поставщиком', due: late.toISOString(), hasTime: false })
    expect(taskRing(s().tasks.find((x) => x.id === t.id)!, s(), NOW).flag).toBe('you')

    s().shiftDue(t.id, 1)
    const moved = s().tasks.find((x) => x.id === t.id)!
    const tomorrow = new Date(NOW); tomorrow.setDate(tomorrow.getDate() + 1)
    expect(new Date(moved.due!).toDateString()).toBe(tomorrow.toDateString())
    expect(taskRing(moved, s(), NOW).flag).toBe('none')

    const tomorrowMorning = new Date(tomorrow); tomorrowMorning.setHours(9, 0, 0, 0)
    const r = taskRing(moved, s(), tomorrowMorning)
    expect(r.flag).toBe('you')
    expect(r.why).toBe('Срок сегодня')
    // Владелец видит, что будет дальше
    expect(s().ui.toast?.text).toMatch(/кольцо получит знак/)
  })

  it('дело со временем получает знак за 15 минут', () => {
    s().clearAll()
    const at = new Date(NOW); at.setHours(16, 0, 0, 0)
    const t = s().addTask({ title: 'Позвонить в банк', due: at.toISOString(), hasTime: true })
    const task = s().tasks.find((x) => x.id === t.id)!
    expect(taskRing(task, s(), new Date(at.getTime() - 20 * 60e3)).flag).toBe('none')
    expect(taskRing(task, s(), new Date(at.getTime() - 10 * 60e3)).flag).toBe('you')
  })
})

describe('написать исполнителю из карточки дела', () => {
  it('сообщение привязано к делу и записано в историю', () => {
    s().clearAll()
    const p = s().addPerson({ name: 'Маша Иванова', channel: 'whatsapp', contact: '+7 916 123-45-67' })
    const t = s().addTask({ title: 'Сдать английский на отлично', assigneeId: p.id })
    const before = s().messages.length
    s().tell(t.id, 'Как успехи с английским?')
    const sent = s().messages.slice(before).filter((m) => m.taskId === t.id && m.personId === p.id)
    expect(sent.map((m) => m.text)).toContain('Как успехи с английским?')
    const task = s().tasks.find((x) => x.id === t.id)!
    expect(task.history.some((h) => h.text === 'Сообщение для Маша: «Как успехи с английским?»')).toBe(true)
  })

  it('пустое сообщение не уходит', () => {
    s().clearAll()
    const p = s().addPerson({ name: 'Дина', channel: 'telegram', contact: '@dina' })
    const t = s().addTask({ title: 'Отчёт', assigneeId: p.id })
    const before = s().messages.length
    s().tell(t.id, '   ')
    expect(s().messages.length).toBe(before)
  })
})

describe('память о сроках', () => {
  it('знак только за неделю до срока', () => {
    s().clearAll()
    const far = new Date(NOW); far.setDate(far.getDate() + 20)
    const near = new Date(NOW); near.setDate(near.getDate() + 5)
    s().addMemo({ title: 'ОСАГО', until: far.toISOString(), leadDays: 30 })
    s().addMemo({ title: 'Паспорт', until: near.toISOString(), leadDays: 30 })
    const rings = buildRings(s(), NOW).filter((r) => r.kind === 'memo')
    expect(rings.find((r) => r.title === 'ОСАГО')?.flag).toBe('none')
    expect(rings.find((r) => r.title === 'Паспорт')?.flag).toBe('you')
  })
})
