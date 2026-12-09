import { describe, expect, it } from 'vitest'
import { handoff, isPending, outboxOf, phoneDigits, telegramNick } from '../core/channels'
import { buildFeed, decisionsIn } from '../core/feed'
import { notSent, pulseOf } from '../core/pulse'
import { parsePhrase } from '../ai/parser'
import { migrate, SCHEMA } from '../lib/storage'
import { makeSeed } from '../seed'
import type { Message, Task } from '../types'
import v1 from './fixtures/v1-demo.json'

const NOW = new Date(2026, 11, 9, 20, 30)
const seed = makeSeed(NOW)
const pctx = { people: seed.people, spaces: seed.spaces, spaceId: 'work', now: NOW }

describe('контакты и ссылки для отправки', () => {
  it('телефон: только настоящие номера', () => {
    expect(phoneDigits('+7 (916) 123-45-67')).toBe('79161234567')
    expect(phoneDigits('8 916 123 45 67')).toBe('79161234567')
    expect(phoneDigits('+90 5•• ••• 12 40')).toBe('')
    expect(phoneDigits('@dina')).toBe('')
    expect(phoneDigits('')).toBe('')
  })
  it('ник Telegram', () => {
    expect(telegramNick('@dina_s')).toBe('dina_s')
    expect(telegramNick('https://t.me/dina_s')).toBe('dina_s')
    expect(telegramNick('+79161234567')).toBe('')
  })
  it('WhatsApp открывается с готовым текстом', () => {
    const h = handoff({ channel: 'whatsapp', contact: '+7 916 123-45-67' }, 'Привет, как дела?')
    expect(h.url).toBe('https://wa.me/79161234567?text=' + encodeURIComponent('Привет, как дела?'))
    expect(handoff({ channel: 'whatsapp', contact: '' }, 'a b').url).toBe('https://wa.me/?text=a%20b')
  })
  it('Telegram: по нику, по номеру или копирование', () => {
    expect(handoff({ channel: 'telegram', contact: '@dina_s' }, 'a').url).toBe('https://t.me/dina_s?text=a')
    expect(handoff({ channel: 'telegram', contact: '+79161234567' }, 'a').url).toBe('https://t.me/+79161234567?text=a')
    const none = handoff({ channel: 'telegram', contact: '' }, 'a')
    expect(none.url).toBeUndefined()
    expect(none.label).toBe('Скопировать текст')
  })
  it('почта: тема и текст', () => {
    const h = handoff({ channel: 'email', contact: 'a@b.co' }, 'Текст', 'Тема')
    expect(h.url).toBe(`mailto:a@b.co?subject=${encodeURIComponent('Тема')}&body=${encodeURIComponent('Текст')}`)
  })
  it('ждёт отправки только свежее и не отправленное', () => {
    const m = (over: Partial<Message>): Message => ({ id: 'm', personId: seed.people[0].id, at: NOW.toISOString(), from: 'assistant', text: 't', state: 'sent', ...over })
    expect(isPending(m({}), NOW)).toBe(true)
    expect(isPending(m({ handed: NOW.toISOString() }), NOW)).toBe(false)
    expect(isPending(m({ handed: 'old' }), NOW)).toBe(false)
    expect(isPending(m({ from: 'them' }), NOW)).toBe(false)
    expect(isPending(m({ at: new Date(NOW.getTime() - 49 * 3600e3).toISOString() }), NOW)).toBe(false)
    const stopped = { ...seed.people[0], consent: { status: 'stopped' as const } }
    expect(outboxOf([m({})], [stopped], NOW)).toHaveLength(0)
    expect(outboxOf([m({})], seed.people, NOW)).toHaveLength(1)
  })
})

describe('знакомство с человеком', () => {
  it('новый человек становится профилем', () => {
    const r = parsePhrase('Рустам Валиев — мой брат, хорошо разбирается в машинах', pctx)
    expect(r.kind).toBe('person')
  })
  it('известный человек получает заметку, а не второй профиль', () => {
    const r = parsePhrase('Лейла Демир — отлично знает турецкое право', pctx)
    expect(r.kind).toBe('fact')
  })
  it('однофамильцев не склеиваем', () => {
    const r = parsePhrase('Лейла Каримова — моя сестра, врач', pctx)
    expect(r.kind).toBe('person')
  })
})

describe('перенос записей первой версии', () => {
  const d = migrate(JSON.parse(JSON.stringify(v1)))!
  it('ничего не теряется', () => {
    expect(d).not.toBeNull()
    expect(d.schema).toBe(SCHEMA)
    expect(d.tasks).toHaveLength(v1.tasks.length)
    expect(d.people).toHaveLength(v1.people.length)
    expect(d.txns).toHaveLength(v1.txns.length)
    expect(d.goals).toHaveLength(v1.goals.length)
    expect(d.events).toHaveLength(v1.events.length)
    expect(d.messages).toHaveLength(v1.messages.length)
    expect(d.settings.userName).toBe(v1.settings.userName)
    expect(d.settings.fromV1).toBe(true)
  })
  it('у всего есть пространство, старые сообщения не просятся к отправке', () => {
    expect(d.tasks.every((t) => t.spaceId === 'work' || t.spaceId === 'home')).toBe(true)
    expect(d.people.every((p) => p.spaceId === 'work' || p.spaceId === 'home')).toBe(true)
    expect(outboxOf(d.messages, d.people, new Date(d.messages[0].at))).toHaveLength(0)
  })
  it('лента строится на перенесённых данных', () => {
    expect(() => buildFeed(d, NOW)).not.toThrow()
  })
  it('повторный перенос ничего не меняет', () => {
    expect(migrate(JSON.parse(JSON.stringify(d)))).toEqual(d)
  })
  it('мусор не читается', () => {
    expect(migrate(null)).toBeNull()
    expect(migrate({ tasks: 'x' })).toBeNull()
  })
})

describe('лента и пульс', () => {
  it('подсказки не считаются решениями', () => {
    const feed = buildFeed(seed, NOW)
    expect(feed.length).toBeGreaterThan(0)
    expect(decisionsIn(feed)).toBe(feed.filter((c) => !c.hint).length)
    expect(decisionsIn(feed)).toBeLessThanOrEqual(feed.length)
  })
  it('готовое сообщение появляется карточкой', () => {
    const p = seed.people[0]
    const m: Message = { id: 'new-msg', personId: p.id, at: NOW.toISOString(), from: 'assistant', text: 'Текст', state: 'sent' }
    const feed = buildFeed({ ...seed, messages: [...seed.messages, m] }, NOW)
    expect(feed.some((c) => c.id === 'out:new-msg' || c.id === 'out:all')).toBe(true)
  })
  it('неотправленное поручение не идёт в счёт исполнителя', () => {
    const p = seed.people[0]
    const base: Task = { ...seed.tasks[0], id: 'x1', assigneeId: p.id, status: 'todo', decision: undefined, announced: false }
    expect(notSent(base)).toBe(true)
    expect(notSent({ ...base, announced: true })).toBe(false)
    const before = pulseOf(p.id, seed.tasks, NOW)
    const after = pulseOf(p.id, [...seed.tasks, base], NOW)
    expect(after.active).toBe(before.active)
    expect(after.planned).toBe(before.planned + 1)
  })
})
