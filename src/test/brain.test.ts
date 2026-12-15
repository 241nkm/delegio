import { describe, expect, it } from 'vitest'
import { pick } from '../ai/brain/device'
import { parseJson } from '../ai/brain/engine'
import { readTaskAnswer, taskPrompt } from '../ai/brain/task'

describe('мозг: выбор модели под устройство', () => {
  it('без WebGPU — только правила', () => {
    expect(pick({ webgpu: false, maxBufferMb: 0, mobile: true })).toBeNull()
  })
  it('обычному телефону — лёгкая, мощному — умная', () => {
    expect(pick({ webgpu: true, maxBufferMb: 512, ramGb: 4, mobile: true })).toBe('lite')
    expect(pick({ webgpu: true, maxBufferMb: 2048, ramGb: 8, mobile: true })).toBe('smart')
  })
  it('компьютеру с видеокартой — максимум', () => {
    expect(pick({ webgpu: true, maxBufferMb: 4096, ramGb: 8, mobile: false })).toBe('max')
    expect(pick({ webgpu: true, maxBufferMb: 1024, ramGb: 4, mobile: false })).toBe('smart')
  })
})

describe('мозг: разбор ответа модели', () => {
  it('достаёт JSON из обёртки и рассуждений', () => {
    expect(parseJson<{ a: number }>('<think>хм</think>```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseJson('не json')).toBeNull()
  })

  it('рецепт вафель становится списком покупок и шагами', () => {
    const r = readTaskAnswer({
      sphere: 'home', importance: 2, say: 'Нашёл рецепт вафель и список продуктов', help_title: 'Рецепт вафель',
      items: ['Мука — 250 г', 'Яйца — 3 шт.', 'Молоко — 300 мл', 'Яйца — 3 шт.', 'Butter 100 g'],
      steps: ['Растопить масло', 'Смешать яйца с сахаром', 'Добавить муку и молоко', 'Печь в вафельнице 3–4 минуты'],
      tip: 'Смажьте вафельницу перед первой вафлей',
    })!
    expect(r.sphere).toBe('home')
    expect(r.priority).toBe(2)
    expect(r.prepared?.kind).toBe('list')
    expect(r.prepared?.items).toEqual(['Мука — 250 г', 'Яйца — 3 шт.', 'Молоко — 300 мл'])
    expect(r.prepared?.text).not.toContain('Печь в вафельнице')
    expect(r.prepared?.text).toContain('Совет:')
    expect(r.checklist).toHaveLength(4)
  })

  it('мусор и чужой язык не принимаем', () => {
    expect(readTaskAnswer(null)).toBeNull()
    const r = readTaskAnswer({ sphere: 'space', importance: 9, items: ['做饭'], steps: ['cook'] })!
    expect(r.sphere).toBe('personal')
    expect(r.priority).toBe(2)
    expect(r.prepared).toBeUndefined()
  })

  it('подсказка содержит дело и пример формата', () => {
    const p = taskPrompt({ title: 'Испечь вафли', due: 'сегодня' })
    expect(p.user).toBe('Дело: Испечь вафли\nСрок: сегодня')
    expect(p.system).toContain('"sphere":"home"')
  })
})

import { patchFrom } from '../ai/brain/enhance'
import type { Task } from '../types'

describe('мозг: что модель может поменять в деле', () => {
  const spaces = [{ id: 'work', type: 'company' }, { id: 'home', type: 'family' }]
  const base = { id: 't', title: 'Записаться на английский', spaceId: 'work', status: 'todo', priority: 2, createdAt: '', source: 'ai', history: [] } as Task
  const r = readTaskAnswer({ sphere: 'home', importance: 3, say: 'Нашёл рецепт', help_title: 'Рецепт', items: ['Мука — 250 г'], steps: ['Смешать', 'Испечь'] })!

  it('неясную сферу и обычную важность уточняет', () => {
    const p = patchFrom(base, r, { spaces, defaultSpaceId: 'work' })
    expect(p.spaceId).toBe('home')
    expect(p.priority).toBe(3)
    expect(p.checklist).toHaveLength(2)
  })
  it('сказанное словами не трогает', () => {
    const p = patchFrom({ ...base, title: 'Отчёт для клиента', priority: 1 }, r, { spaces, defaultSpaceId: 'work' })
    expect(p.spaceId).toBeUndefined()
    expect(p.priority).toBeUndefined()
  })
})
