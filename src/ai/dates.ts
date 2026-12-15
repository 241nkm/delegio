// Разбор русских выражений даты и времени из свободной фразы.
// Возвращает найденную дату и текст без распознанных фрагментов.

const WEEKDAYS: Record<string, number> = {
  'понедельник': 1, 'понедельника': 1, 'понедельнику': 1,
  'вторник': 2, 'вторника': 2, 'вторнику': 2,
  'среду': 3, 'среда': 3, 'среды': 3, 'среде': 3,
  'четверг': 4, 'четверга': 4, 'четвергу': 4,
  'пятницу': 5, 'пятница': 5, 'пятницы': 5, 'пятнице': 5,
  'субботу': 6, 'суббота': 6, 'субботы': 6, 'субботе': 6,
  'воскресенье': 0, 'воскресенья': 0, 'воскресенью': 0,
}

const MONTHS: Record<string, number> = {
  'января': 0, 'февраля': 1, 'марта': 2, 'апреля': 3, 'мая': 4, 'июня': 5,
  'июля': 6, 'августа': 7, 'сентября': 8, 'октября': 9, 'ноября': 10, 'декабря': 11,
}

const NUM_WORDS: Record<string, number> = {
  'один': 1, 'одну': 1, 'два': 2, 'две': 2, 'три': 3, 'четыре': 4, 'пять': 5,
  'шесть': 6, 'семь': 7, 'восемь': 8, 'десять': 10, 'пару': 2,
}

export interface DateParse {
  date?: Date
  hasTime: boolean
  rest: string
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export function startOfDay(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function parseDate(input: string, now = new Date()): DateParse {
  // Знаки препинания мешают границам слов; точки и двоеточия внутри чисел сохраняем
  let text = ' ' + input.replace(/[?!,;]+/g, ' ').replace(/\.+(\s|$)/g, ' ') + ' '
  let date: Date | undefined
  let hasTime = false
  let hour: number | undefined
  let minute = 0

  const cut = (fragment: string) => {
    text = text.replace(new RegExp(escapeRe(fragment.trim()), 'i'), ' ')
  }
  const today = startOfDay(now)

  // через N минут / часов / дней / недель / месяцев
  const rel = text.match(/\s(?:через|спустя)\s+(?:(\d+|[а-яё]+)\s+)?(минут[уы]?|час(?:а|ов)?|полчаса|д(?:ень|ня|ней)|недел[юиь]|месяц(?:а|ев)?)\s/i)
  if (rel) {
    const raw = rel[1]?.toLowerCase()
    const n = raw ? Number(raw) || NUM_WORDS[raw] || 1 : 1
    const unit = rel[2].toLowerCase()
    const d = new Date(now)
    if (unit === 'полчаса') { d.setMinutes(d.getMinutes() + 30); hasTime = true }
    else if (unit.startsWith('минут')) { d.setMinutes(d.getMinutes() + n); hasTime = true }
    else if (unit.startsWith('час')) { d.setMinutes(d.getMinutes() + n * 60); hasTime = true }
    else if (unit.startsWith('недел')) { d.setDate(d.getDate() + 7 * n); d.setHours(0, 0, 0, 0) }
    else if (unit.startsWith('месяц')) { d.setMonth(d.getMonth() + n); d.setHours(0, 0, 0, 0) }
    else { d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0) }
    date = d
    cut(rel[0])
  }

  if (!date) {
    let m: RegExpMatchArray | null
    if ((m = text.match(/\s(?:к\s+|до\s+|на\s+)?послезавтра\s/i))) { date = addDays(today, 2); cut(m[0]) }
    else if ((m = text.match(/\s(?:к\s+|до\s+|на\s+)?завтра\s/i))) { date = addDays(today, 1); cut(m[0]) }
    else if ((m = text.match(/\s(?:к\s+|до\s+|на\s+)?сегодня\s/i))) { date = today; cut(m[0]) }
    else if ((m = text.match(/\s(?:на\s+|к\s+|до\s+)?следующей\s+недел[еи]\s/i))) {
      date = addDays(today, ((8 - today.getDay()) % 7) || 7)
      cut(m[0])
    } else if ((m = text.match(/\s(?:к\s+|до\s+|в\s+)?конц[еау]\s+недели\s/i))) {
      date = addDays(today, (5 - today.getDay() + 7) % 7)
      cut(m[0])
    } else if ((m = text.match(/\s(?:к\s+|до\s+|в\s+)?конц[еау]\s+месяца\s/i))) {
      date = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      cut(m[0])
    } else if ((m = text.match(/\s(?:на|в)\s+выходны[ех]\s/i))) {
      date = addDays(today, (6 - today.getDay() + 7) % 7 || 7)
      cut(m[0])
    }
  }

  if (!date) {
    const wd = text.match(/\s(?:(?:в|во|к|до|на)\s+)?(следующ(?:ий|ую|ее|его|ей|ему)\s+)?(понедельник[ау]?|вторник[ау]?|сред[уаые]|четверг[ау]?|пятниц[уаые]|суббот[уаые]|воскресень[еяю])\s/i)
    if (wd) {
      const target = WEEKDAYS[wd[2].toLowerCase()]
      let diff = (target - today.getDay() + 7) % 7
      if (diff === 0) diff = 7
      if (wd[1] && diff < 7) diff += 7
      date = addDays(today, diff)
      cut(wd[0])
    }
  }

  if (!date) {
    const dm = text.match(/\s(?:(?:к|до|на)\s+)?(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+(\d{4}))?\s/i)
    const dd = text.match(/\s(?:(?:к|до|на)\s+)?(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\s/)
    const dn = text.match(/\s(?:(?:к|до|на)\s+)?(\d{1,2})(?:-?го|-?му|\s+числ[ау])(?:\s+числ[ау])?\s/i)
    if (dm) {
      const y = dm[3] ? Number(dm[3]) : now.getFullYear()
      let d = new Date(y, MONTHS[dm[2].toLowerCase()], Number(dm[1]))
      if (!dm[3] && d < today) d = new Date(y + 1, d.getMonth(), d.getDate())
      date = d
      cut(dm[0])
    } else if (dd && Number(dd[2]) >= 1 && Number(dd[2]) <= 12 && Number(dd[1]) <= 31) {
      let y = dd[3] ? Number(dd[3]) : now.getFullYear()
      if (y < 100) y += 2000
      let d = new Date(y, Number(dd[2]) - 1, Number(dd[1]))
      if (!dd[3] && d < today) d = new Date(y + 1, d.getMonth(), d.getDate())
      date = d
      cut(dd[0])
    } else if (dn && Number(dn[1]) >= 1 && Number(dn[1]) <= 31) {
      let d = new Date(now.getFullYear(), now.getMonth(), Number(dn[1]))
      if (d < today) d = new Date(now.getFullYear(), now.getMonth() + 1, Number(dn[1]))
      date = d
      cut(dn[0])
    }
  }

  // время суток
  const tm = text.match(/\s(?:(?:в|к|до|на)\s+)?(\d{1,2})[:.](\d{2})\s/)
  // «в 3 раза», «в 2 этапа», «к 5 клиентам» — это не время
  const th = text.match(/\s(?:в|к|до)\s+(\d{1,2})(?:\s*час(?:а|ов)?)?(?:\s+(утра|дня|вечера|ночи))?\s(?!\s*(?:раз|этап|шаг|клиент|человек|штук|процент|вариант|мест|экземпляр|комнат|минут|дн|недел|месяц))/i)
  let m: RegExpMatchArray | null
  if (tm && Number(tm[1]) <= 23 && Number(tm[2]) <= 59) {
    hour = Number(tm[1])
    minute = Number(tm[2])
    cut(tm[0])
  } else if (th && Number(th[1]) <= 23) {
    hour = Number(th[1])
    const part = th[2]?.toLowerCase()
    if ((part === 'дня' || part === 'вечера') && hour < 12) hour += 12
    if (!part && hour < 8) hour += 12 // «в 3» почти всегда значит 15:00
    cut(th[0])
  } else if ((m = text.match(/\sутром\s/i))) { hour = 9; cut(m[0]) }
  else if ((m = text.match(/\s(?:в\s+)?полдень\s/i))) { hour = 12; cut(m[0]) }
  else if ((m = text.match(/\s(?:днём|днем|в\s+обед)\s/i))) { hour = 13; cut(m[0]) }
  else if ((m = text.match(/\sвечером\s/i))) { hour = 19; cut(m[0]) }

  if (hour !== undefined) {
    hasTime = true
    if (!date) {
      date = new Date(today)
      date.setHours(hour, minute)
      if (date < now) date = addDays(date, 1)
    } else {
      date = new Date(date)
      date.setHours(hour, minute, 0, 0)
    }
  }

  return { date, hasTime, rest: text.replace(/\s+/g, ' ').trim() }
}
