// Живые сценарии: поручение ребёнку и сотруднику, лестница напоминаний, обещание своими словами,
// отказ, тихие часы, похвала ребёнку. С SCENARIOS=1 переписка печатается целиком, чтобы прочитать её на слух.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { parsePhrase } from '../ai/parser'
import { useStore } from '../store'

const s = () => useStore.getState()
const task = (id: string) => s().tasks.find((x) => x.id === id)!
const lines: string[] = []
const note = (line: string) => { lines.push(line) }
const show = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SCENARIOS
const at = (d: number, h: number, m = 0) => vi.setSystemTime(new Date(2026, 11, d, h, m))
/** Владелец передал всё, что ассистент подготовил (как будто нажал «Отправить» в WhatsApp). */
const handAll = () => { for (const m of s().messages) if (m.from === 'assistant' && !m.handed && m.via !== 'bot' && m.state === 'sent') s().handOff(m.id, 'said') }
const said = (taskId: string, from = 0) => s().messages.filter((m) => m.taskId === taskId).slice(from)
const dump = (title: string, taskId: string) => {
  note(`\n=== ${title} ===`)
  for (const m of said(taskId)) note(`${m.from === 'them' ? '  ← ' : '  → '}${m.text.replace(/\n/g, '\n     ')}`)
  const d = task(taskId).decision
  if (d) note(`  [владельцу] ${d.text}`)
}

beforeEach(() => { vi.useFakeTimers(); at(15, 10); s().clearAll(); s().setSettings({ onboarded: true }) })
afterAll(() => { vi.useRealTimers(); if (show) console.log(lines.join('\n')) })

const add = (phrase: string) => {
  const r = parsePhrase(phrase, { people: s().people, spaces: s().spaces, spaceId: s().ui.spaceId })
  s().apply(r, phrase)
  return s().tasks[0]
}

describe('живые сценарии', () => {
  it('Маша, 10 лет: причина в поручении, три разных напоминания, четвёртого нет', () => {
    s().addPerson({ name: 'Маша', role: 'Дочь, 10 лет', channel: 'whatsapp', contact: '+7 916 111-11-11', formal: false })
    const t = add('Маша, английский к пятнице, потому что в понедельник контрольная')
    expect(t.title).toBe('Английский')
    expect(t.why).toMatch(/контрольная/)
    const first = said(t.id)[0].text
    expect(first).toMatch(/помощ|для тебя/)
    expect(first).toMatch(/потому что в понедельник контрольная/)
    expect(first).not.toMatch(/получишь|баллы|награ/)
    handAll()
    // Четверг, пятница, суббота: напоминания идут раз в сутки, и каждое другое
    for (const [d, h] of [[17, 10], [18, 10], [19, 10], [20, 10], [21, 10]] as const) { at(d, h); s().tick(); handAll() }
    const nudges = said(t.id).filter((m) => m.nudge)
    expect(nudges.map((m) => m.nudge)).toEqual([1, 2, 3])
    expect(new Set(nudges.map((m) => m.text)).size).toBe(3)
    expect(nudges[2].text).toMatch(/перенес|не смогу/)
    expect(task(t.id).decision?.text).toMatch(/поговорить лично/)
    dump('Маша, 10 лет: молчит', t.id)
  })

  it('Ахмет: обещание своими словами, напоминание цитирует его, ответ сбрасывает лестницу', () => {
    s().addPerson({ name: 'Ахмет Йылмаз', role: 'Менеджер', channel: 'whatsapp', contact: '+90 532 000 00 00', formal: true })
    const t = add('Ахмет, отчёт по продажам к пятнице')
    handAll()
    at(15, 12)
    s().incoming(t.assigneeId!, 'Сделаю в четверг вечером', t.id)
    expect(task(t.id).promise?.text).toBe('Сделаю в четверг вечером')
    expect(task(t.id).status).toBe('doing')
    at(16, 10); s().tick()
    expect(said(t.id).filter((m) => m.nudge)).toHaveLength(0) // до обещанного дня не дёргаем
    at(17, 10); s().tick(); handAll()
    const n1 = said(t.id).find((m) => m.nudge === 1)!
    expect(n1.text).toMatch(/вы писали: «Сделаю в четверг вечером»/i)
    at(17, 15)
    s().incoming(t.assigneeId!, 'По плану', t.id)
    at(18, 10); s().tick(); handAll()
    // Человек ответил, поэтому лестница начинается заново с мягкого
    const after = said(t.id).filter((m) => m.nudge)
    expect(after[after.length - 1].nudge).toBe(1)
    dump('Ахмет: обещал сам', t.id)
  })

  it('«Не смогу» — решение владельцу, а не перенос', () => {
    s().addPerson({ name: 'Олег', role: 'Водитель', channel: 'whatsapp', contact: '+7 916 222-22-22', formal: false })
    const t = add('Олег, забрать посылку завтра')
    handAll()
    s().incoming(t.assigneeId!, 'Не смогу, извини', t.id)
    expect(task(t.id).decision?.kind).toBe('question')
    expect(task(t.id).decision?.text).toMatch(/не сможет/)
    s().incoming(t.assigneeId!, 'не смогу в пятницу, можно в субботу?', t.id)
    dump('Олег: отказ', t.id)
  })

  it('ночью не пишем', () => {
    s().addPerson({ name: 'Лейла', role: 'Жена', channel: 'whatsapp', contact: '+90 532 111 11 11', formal: false })
    const t = add('Лейла, купить молоко сегодня')
    handAll()
    at(15, 22, 30); s().tick()
    expect(said(t.id).filter((m) => m.nudge)).toHaveLength(0)
    at(16, 9, 30); s().tick()
    expect(said(t.id).filter((m) => m.nudge)).toHaveLength(1)
    dump('Лейла: просрочено, утро', t.id)
  })

  it('«чтобы» остаётся в деле, причина — отдельно', () => {
    const t = add('Позвонить, чтобы записаться к врачу')
    expect(t.title).toMatch(/записаться к врачу/)
    expect(t.why).toBeUndefined()
  })

  it('ребёнок сделал три дела за неделю — родителю подсказка похвалить, раз в неделю', () => {
    const p = s().addPerson({ name: 'Петя', role: 'Сын, 8 лет', channel: 'whatsapp', contact: '+7 916 333-33-33', formal: false })
    const ids = ['Покормить кота', 'Полить цветы', 'Убрать игрушки', 'Вынести мусор'].map((x) => s().addTask({ title: x, assigneeId: p.id }).id)
    ids.forEach((id, i) => { s().incoming(p.id, 'готово', id); s().decide(id, true); if (i === 0) note(`\n=== Петя, 8 лет: приёмка ===\n  → ${said(id).pop()!.text}`) })
    const hints = s().notices.filter((n) => n.personId === p.id)
    expect(hints).toHaveLength(1)
    note(`  [владельцу] ${hints[0].text}`)
  })
})

describe('переслал боту — значит записал', () => {
  it('владелец подключает свой чат и пересылает сообщение из чата класса', async () => {
    const sent: string[] = []
    let queue: unknown[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const u = new URL(url)
      const method = u.pathname.split('/').pop()
      if (method === 'getUpdates') { const r = queue; queue = []; return { json: async () => ({ ok: true, result: r }) } }
      if (method === 'sendMessage') sent.push(u.searchParams.get('text') ?? '')
      return { json: async () => ({ ok: true, result: {} }) }
    })
    s().setSettings({ tgToken: '1234567:' + 'a'.repeat(35), tgBot: 'my_helper_bot', tgOffset: 0 })
    const link = s().ownerBotLink()!
    const key = link.split('start=')[1]
    expect(link).toMatch(/^https:\/\/t\.me\/my_helper_bot\?start=own_/)
    // Чужой не может стать владельцем, угадав ссылку
    queue = [{ update_id: 1, message: { text: '/start own_wrong', chat: { id: 99, type: 'private' } } }]
    await s().pollBot()
    expect(s().settings.tgOwnerChat).toBeUndefined()
    queue = [{ update_id: 2, message: { text: `/start ${key}`, chat: { id: 7, type: 'private' } } }]
    await s().pollBot()
    expect(s().settings.tgOwnerChat).toBe(7)
    queue = [{ update_id: 3, message: { text: 'Принести поделку к 20-му', chat: { id: 7, type: 'private' } } }]
    await s().pollBot()
    const t = s().tasks[0]
    expect(t.title).toMatch(/поделку/i)
    expect(new Date(t.due!).getDate()).toBe(20)
    note(`\n=== Переслал боту ===\n  ← Принести поделку к 20-му\n  → ${sent[sent.length - 1]}`)
    vi.unstubAllGlobals()
  })
})
