import { describe, expect, it } from 'vitest'
import { cleanGlyph } from '../ai/glyph'
import { topicOfDeal } from '../ai/brain/draw'

describe('значок от ИИ: фильтр безопасности', () => {
  it('оставляет фигуры с числами', () => {
    const s = cleanGlyph('<path d="M6 14c0-4 4.5-6 10-6"/><circle cx="9" cy="22" r="2.5"/>')
    expect(s).toBe('<path d="M6 14c0-4 4.5-6 10-6"/><circle cx="9" cy="22" r="2.5"/>')
  })
  it('выкидывает скрипты, ссылки, стили и обработчики', () => {
    const s = cleanGlyph('<script>alert(1)</script><path d="M1 1L5 5" onload="x()" style="fill:red"/><image href="http://x"/><a href="javascript:1"><rect x="1" y="1" width="4" height="4"/></a>')
    expect(s).toBe('<path d="M1 1L5 5"/><rect x="1" y="1" width="4" height="4"/>')
    expect(s).not.toMatch(/script|onload|style|href/)
  })
  it('не пропускает буквы в данных пути и заливку цветом', () => {
    expect(cleanGlyph('<path d="M1 1 url(x)"/>')).toBe('')
    expect(cleanGlyph('<circle cx="5" cy="5" r="1" fill="red"/>')).toBe('<circle cx="5" cy="5" r="1"/>')
    expect(cleanGlyph('<circle cx="5" cy="5" r="1" fill="#000"/>')).toBe('<circle cx="5" cy="5" r="1" fill="currentColor"/>')
  })
  it('пустое и мусор — пусто', () => {
    expect(cleanGlyph('')).toBe('')
    expect(cleanGlyph(undefined)).toBe('')
    expect(cleanGlyph('просто текст')).toBe('')
  })
})

describe('тема для художника без имён', () => {
  it('убирает имена людей в любых падежах', () => {
    expect(topicOfDeal('Попросить Дину сделать отчёт за ноябрь', ['Дина Сафина'])).toBe('попросить сделать отчёт за ноябрь')
    expect(topicOfDeal('Торт на ДР Лейлы', ['Лейла Демир'])).toBe('торт на др')
  })
})
