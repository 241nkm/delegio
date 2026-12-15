// Повторяющиеся напоминания из одной фразы: «3 раза в день до еды», «каждый день», «утром и вечером».
import { describe, expect, it } from 'vitest'
import { parsePhrase } from '../ai/parser'

const NOW = new Date(2026, 11, 15, 14, 0)
const ctx = { people: [], spaces: [{ id: 's1', name: 'Личное', type: 'personal' as const }], spaceId: 's1', now: NOW }
const task = (text: string) => {
  const r = parsePhrase(text, ctx)
  if (r.kind !== 'task') throw new Error(`не дело: ${r.kind}`)
  return r
}

describe('повтор из фразы', () => {
  it('«напомни мне пить лекарства 3 раза в день до еды»', () => {
    const r = task('Напомни мне пить лекарства 3 раза в день до еды')
    expect(r.recur).toBe('daily')
    expect(r.times).toEqual(['07:30', '12:30', '18:30'])
    expect(r.self).toBe(true)
    expect(r.title).toMatch(/^Пить лекарства до еды$/i)
    // Ближайшее время сегодня после 14:00 — 18:30
    expect(r.due?.getHours()).toBe(18)
    expect(r.hasTime).toBe(true)
  })
  it('«трижды в день после еды»', () => {
    expect(task('Пить таблетки трижды в день после еды').times).toEqual(['08:30', '13:30', '19:30'])
  })
  it('«каждый день» без времени: напоминание в 9:00 завтра', () => {
    const r = task('Каждый день делать зарядку')
    expect(r.recur).toBe('daily')
    expect(r.due?.getDate()).toBe(16)
    expect(r.due?.getHours()).toBe(9)
  })
  it('«каждый день в 7:00»', () => {
    const r = task('Каждый день в 7:00 зарядка')
    expect(r.recur).toBe('daily')
    expect(r.due?.getHours()).toBe(7)
    expect(r.times).toBeUndefined()
  })
  it('«утром и вечером»', () => {
    const r = task('Чистить зубы утром и вечером')
    expect(r.times).toEqual(['09:00', '20:00'])
    expect(r.title).toBe('Чистить зубы')
  })
  it('«каждое утро» — одно время', () => {
    const r = task('Каждое утро поливать цветы')
    expect(r.recur).toBe('daily')
    expect(r.times).toBeUndefined()
    expect(r.due?.getHours()).toBe(9)
  })
  it('«2 раза в день»', () => {
    expect(task('Кормить кота 2 раза в день').times).toEqual(['09:00', '21:00'])
  })
})

describe('напоминание у места', () => {
  it('«перед тем как приду домой купить хлеб»', () => {
    const r = task('Перед тем как приду домой, купить хлеб')
    expect(r.place).toBe('home')
    expect(r.title).toBe('Купить хлеб')
    expect(r.due).toBeUndefined()
  })
  it('«когда буду на работе распечатать договор»', () => {
    const r = task('Когда буду на работе, распечатать договор')
    expect(r.place).toBe('work')
    expect(r.title).toBe('Распечатать договор')
  })
  it('«по дороге домой забрать посылку»', () => {
    expect(task('По дороге домой забрать посылку').place).toBe('home')
  })
  it('«убраться дома» — не место, а само дело', () => {
    expect(task('Убраться дома в субботу').place).toBeUndefined()
  })
})
