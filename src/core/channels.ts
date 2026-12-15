// Передача сообщений людям, пока мессенджеры не подключены к ассистенту напрямую.
// Ассистент готовит текст и открывает нужный чат с этим текстом: владельцу остаётся нажать «Отправить».
// Когда каналы подключим, этот же список «К отправке» ассистент будет разбирать сам.

import type { Message, Person } from '../types'

export interface Handoff {
  /** Куда уйдёт сообщение: «WhatsApp», «Telegram», «почта». */
  via: string
  /** Подпись кнопки. */
  label: string
  /** Ссылка, которая открывает чат с готовым текстом. Без неё текст копируется или уходит через «Поделиться». */
  url?: string
}

/** Телефон в международном виде, одни цифры: «+7 (916) 123-45-67» и «8 916 123-45-67» → «79161234567». Пусто — номера нет. */
export function phoneDigits(contact?: string): string {
  const raw = (contact ?? '').trim()
  if (!raw || /[a-zа-яё@]/i.test(raw)) return ''
  const d = raw.replace(/\D/g, '')
  if (d.length === 11 && d[0] === '8') return '7' + d.slice(1)
  if (raw.startsWith('+') ? d.length >= 8 : d.length >= 11) return d
  return ''
}

/** Ник в Telegram из «@nick», «nick» или ссылки t.me/nick. */
export function telegramNick(contact?: string): string {
  const raw = (contact ?? '').trim()
  const m = raw.match(/^(?:https?:\/\/)?t\.me\/([a-z][a-z0-9_]{3,31})\/?$/i) ?? raw.match(/^@([a-z][a-z0-9_]{3,31})$/i)
  return m ? m[1] : ''
}

const emailOf = (contact?: string): string => (contact ?? '').trim().match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)?.[0] ?? ''

/** Как передать сообщение этому человеку: ссылка в его мессенджер с готовым текстом. */
export function handoff(p: Pick<Person, 'channel' | 'contact'>, text: string, subject = ''): Handoff {
  const q = encodeURIComponent(text)
  if (p.channel === 'whatsapp') {
    const phone = phoneDigits(p.contact)
    // Без номера WhatsApp сам спросит, кому отправить
    return { via: 'WhatsApp', label: 'Открыть WhatsApp', url: `https://wa.me/${phone}?text=${q}` }
  }
  if (p.channel === 'telegram') {
    const nick = telegramNick(p.contact)
    const phone = phoneDigits(p.contact)
    if (nick) return { via: 'Telegram', label: 'Открыть Telegram', url: `https://t.me/${nick}?text=${q}` }
    if (phone) return { via: 'Telegram', label: 'Открыть Telegram', url: `https://t.me/+${phone}?text=${q}` }
    return { via: 'Telegram', label: 'Скопировать текст' }
  }
  if (p.channel === 'email') {
    const head = subject ? `subject=${encodeURIComponent(subject)}&` : ''
    return { via: 'почта', label: 'Открыть почту', url: `mailto:${emailOf(p.contact)}?${head}body=${q}` }
  }
  return { via: 'сообщение', label: 'Скопировать текст' }
}

/** Сколько подготовленное сообщение ждёт отправки: дальше оно теряет смысл и уходит из списка. */
export const FRESH_MS = 48 * 3600e3

/** Сообщение ассистента готово, но владелец его ещё не отправил. */
export function isPending(m: Message, now = new Date()): boolean {
  return m.from === 'assistant' && m.state === 'sent' && !m.handed && !m.sending && now.getTime() - new Date(m.at).getTime() < FRESH_MS
}

export interface OutboxItem {
  message: Message
  person: Person
}

/** Список «К отправке»: свежие сообщения, которые ждут, пока владелец их отправит. Новые сверху. */
export function outboxOf(messages: Message[], people: Person[], now = new Date()): OutboxItem[] {
  const out: OutboxItem[] = []
  for (const m of messages) {
    if (!isPending(m, now)) continue
    const person = people.find((p) => p.id === m.personId)
    if (person && person.consent.status !== 'stopped') out.push({ message: m, person })
  }
  return out.reverse()
}
