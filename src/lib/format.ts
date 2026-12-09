// Форматирование дат, денег и русских слов. Чистые функции без состояния.

export const uid = (): string =>
  globalThis.crypto && 'randomUUID' in globalThis.crypto
    ? globalThis.crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)

const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

/** Разница в календарных днях между датой и сегодня (0 — сегодня, 1 — завтра, −1 — вчера). */
export function dayDiff(iso: string, now = new Date()): number {
  const a = new Date(iso)
  a.setHours(0, 0, 0, 0)
  const b = new Date(now)
  b.setHours(0, 0, 0, 0)
  return Math.round((a.getTime() - b.getTime()) / 864e5)
}

export function fmtTime(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function fmtDue(iso: string, hasTime?: boolean, now = new Date()): string {
  const d = new Date(iso)
  const diff = dayDiff(iso, now)
  let day: string
  if (diff === 0) day = 'сегодня'
  else if (diff === 1) day = 'завтра'
  else if (diff === -1) day = 'вчера'
  else if (diff > 1 && diff < 7) day = `${WD[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}`
  else day = `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : ''}`
  return hasTime ? `${day}, ${fmtTime(iso)}` : day
}

const MON_FULL = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

/** Дата словами: «21 декабря», а для другого года — «21 декабря 2027». */
export function fmtDate(iso: string, now = new Date()): string {
  const d = new Date(iso)
  return `${d.getDate()} ${MON_FULL[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : ''}`
}

/** Короткая дата без дня недели: «9 дек», «14 янв 2027». */
export function fmtShort(iso: string, now = new Date()): string {
  const d = new Date(iso)
  return `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : ''}`
}

/** Промежуток дат: «9 дек – 14 янв 2027»; один день — одной датой. */
export function fmtRange(from: string, to: string, now = new Date()): string {
  return dayDiff(from, new Date(to)) === 0 ? fmtDue(to, false, now) : `${fmtShort(from, now)} – ${fmtShort(to, now)}`
}

/** Сколько осталось: «сегодня», «завтра», «через 12 дней», «3 дня назад». */
export function fmtLeft(iso: string, now = new Date()): string {
  const n = dayDiff(iso, now)
  if (n === 0) return 'сегодня'
  if (n === 1) return 'завтра'
  if (n === -1) return 'вчера'
  const a = Math.abs(n)
  const span = a < 60 ? `${a} ${plural(a, ['день', 'дня', 'дней'])}` : a < 730 ? `${Math.round(a / 30)} мес.` : `${Math.round(a / 365)} ${plural(Math.round(a / 365), ['год', 'года', 'лет'])}`
  return n > 0 ? `через ${span}` : `${span} назад`
}

/** Инициалы для кружка: «Дина Сафина» → «ДС», «Мама» → «М». */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase()
}

export function fmtMoney(n: number, cur: string): string {
  const s = String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${n < 0 ? '−' : ''}${s} ${cur}`
}

/** Форма слова после числа: plural(3, ['дело', 'дела', 'дел']) → «дела». */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 10
  const b = Math.abs(n) % 100
  return forms[a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? 1 : 2]
}

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? ''

const GEN_EXCEPTIONS: Record<string, string> = {
  'павел': 'Павла', 'лев': 'Льва', 'пётр': 'Петра', 'петр': 'Петра', 'любовь': 'Любови',
}

/** Родительный падеж имени: «ассистент Анвара», «ассистент Ольги». Незнакомые формы не трогаем. */
export function genitive(name: string): string {
  const n = firstName(name)
  if (!n || !/^[а-яё-]+$/i.test(n)) return n
  const low = n.toLowerCase()
  if (GEN_EXCEPTIONS[low]) return GEN_EXCEPTIONS[low]
  const cut = (k: number, add: string) => n.slice(0, n.length - k) + add
  if (low.endsWith('ия')) return cut(1, 'и')
  if (low.endsWith('я')) return cut(1, 'и')
  if (low.endsWith('а')) return /[гкхжчшщ]а$/.test(low) ? cut(1, 'и') : cut(1, 'ы')
  if (low.endsWith('й')) return cut(1, 'я')
  if (low.endsWith('ь')) return cut(1, 'я')
  if (/[бвгджзклмнпрстфхцчшщ]$/.test(low)) return n + 'а'
  return n
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Значение для <input type="date"> в местном времени. */
export function toDateInput(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Значение для <input type="time"> в местном времени. */
export function toTimeInput(iso?: string, hasTime?: boolean): string {
  if (!iso || !hasTime) return ''
  return fmtTime(iso)
}

/** Собирает срок из полей даты и времени; без времени срок — конец дня не подразумевается, это просто день. */
export function fromDateTimeInput(date: string, time: string): { due?: string; hasTime: boolean } {
  if (!date) return { due: undefined, hasTime: false }
  const [y, m, d] = date.split('-').map(Number)
  if (time) {
    const [h, mi] = time.split(':').map(Number)
    return { due: new Date(y, m - 1, d, h, mi).toISOString(), hasTime: true }
  }
  return { due: new Date(y, m - 1, d, 12, 0).toISOString(), hasTime: false }
}
