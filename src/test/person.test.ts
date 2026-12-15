// Человек со слов: имя, кто он, группа, связь, ты/вы, день рождения, умения; недостающее — вопросы.
import { describe, expect, it } from 'vitest'
import { missingOf, readPerson } from '../ai/person'

describe('человек со слов', () => {
  it('сотрудник с контактом и обращением', () => {
    const p = readPerson('Это Ахмет Йылмаз, мой менеджер по продажам, сильный в переговорах, пиши ему в WhatsApp +90 555 123 45 67, на вы')
    expect(p).toMatchObject({ name: 'Ахмет Йылмаз', relation: 'менеджер по продажам', group: 'Офис', channel: 'whatsapp', contact: '+905551234567', formal: true })
    expect(p.skills).toEqual(['переговорах'])
    expect(missingOf(p)).toEqual([])
  })
  it('жена: Дом, на ты, день рождения, как называть', () => {
    const p = readPerson('Анна моя жена, день рождения 5 марта, называй её Анечка, любит розы')
    expect(p).toMatchObject({ name: 'Анна', relation: 'жена', group: 'Дом', formal: false, birthday: '03-05', callName: 'Анечка' })
    expect(p.facts).toEqual(['Любит розы'])
    expect(missingOf(p)).toEqual(['contact'])
  })
  it('сын с телеграмом', () => {
    const p = readPerson('сын Тимур, 12 лет, учится в 6 классе, телеграм @timur_2014')
    expect(p).toMatchObject({ name: 'Тимур', relation: 'сын', group: 'Дом', channel: 'telegram', contact: '@timur_2014' })
  })
  it('мало сказано — спрашиваем', () => {
    const p = readPerson('Марат')
    expect(p.name).toBe('Марат')
    expect(missingOf(p)).toEqual(['contact', 'group', 'formal'])
  })
  it('работает кем-то', () => {
    const p = readPerson('Лейла моя сестра, работает юристом, живёт в Москве')
    expect(p).toMatchObject({ name: 'Лейла', role: 'сестра, юрист', group: 'Дом' })
    expect(p.facts).toEqual(['Живёт в Москве'])
  })
  it('друг', () => {
    expect(readPerson('Добавь Руслана, друг из спортзала').group).toBe('Друзья')
    expect(readPerson('Добавь Руслана, друг из спортзала').name).toBe('Руслан')
  })
})
