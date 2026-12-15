// Знак «ваш ход» у дела с местом появляется, только когда вы рядом.
import { describe, expect, it } from 'vitest'
import { distance, setHere, syncPlaces } from '../core/place'
import { taskRing } from '../core/rings'
import type { Task } from '../types'

const home = { lat: 55.751, lng: 37.618 }
const t: Task = { id: 't1', title: 'Купить хлеб', spaceId: 's', status: 'todo', priority: 2, createdAt: new Date().toISOString(), source: 'ai', history: [], place: 'home' }
const d = { people: [], messages: [], tasks: [t] }

describe('место', () => {
  it('расстояние считается в метрах', () => {
    expect(Math.round(distance(home, { lat: 55.7555, lng: 37.618 }))).toBeGreaterThan(450)
    expect(Math.round(distance(home, { lat: 55.7555, lng: 37.618 }))).toBeLessThan(550)
  })
  it('далеко от дома — без знака, рядом — «ваш ход»', () => {
    syncPlaces({ home }, [])
    setHere({ lat: 55.80, lng: 37.70 })
    expect(taskRing(t, d).flag).toBe('none')
    expect(taskRing(t, d).sub).toMatch(/напомню у дома/)
    setHere({ lat: 55.7515, lng: 37.619 })
    const r = taskRing(t, d)
    expect(r.flag).toBe('you')
    expect(r.why).toMatch(/у дома/)
  })
  it('дом не отмечен — знака нет', () => {
    syncPlaces({}, [])
    setHere(home)
    expect(taskRing(t, d).flag).toBe('none')
  })
})
