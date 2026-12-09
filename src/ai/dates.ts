// Разбор русских выражений даты и времени из свободной фразы.
// Возвращает найденную дату и текст без распознанных фрагментов.

const WEEKDAYS: Record<string, number> = {
  'понедельник': 1, 'понедельника': 1,
  'вторник': 2, 'вторника': 2,
  'среду': 3, 'среда': 3, 'среды': 3,
  'четверг': 4, 'четверга': 4,
  'пятницу': 5, 'пятница': 5, 'пятницы': 5,
  'субботу': 6, 'суббота': 6, 'субботы': 6,
  'воскресенье': 0, 'воскресенья': 0,
}

const MONTHS: Record<string, number> = {
  'января': 0, 'январе': 0, 'февраля': 1, 'феврале': 1, 'марта': 2, 'марте': 2,
  'апреля': 3, 'апреле': 3, 'мая': 4, 'мае': 4, 'июня': 5, 'июне': 5,
  'июля': 6, 'июле': 6, 'августа': 7, 'августе': 7, 'сентября': 8, 'сентябре': 8,
  'октября': 9, 'октябре': 9, 'ноября': 10, 'ноябре': 10, 'декабря': 11, 'декабре': 11,
}

const NUM_WORDS: Record<string, number> = {
  'один': 1, 'одну': 1, 'два': 2, 'две': 2, 'три': 3, 'четыре': 4, 'пять': 5,
  'шесть': 6, 'семь': 7, 'десять': 10, 'пару': 2, 'полчаса': 0.5,
}

export interface DateParse {
  date?: Date
  hasTime: boolean
  rest: string
}

function startOfDay(d: Date) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

export function parseDate(input: string, now = new Date()): DateParse {
  let text = ' ' + input.replace(/[?!,;]+/g, ' ').replace(/\.+(\s|$)/g, ' ') + ' '
  let date: Date | undefined
  let hasTime = false
  let hour: number | undefined
  let minute = 0

  const cut = (re: RegExp) => {
    text = text.replace(re, ' ')
  }

  // через N минут/часов/дней/недель
  const rel = text.match(/\s(?:через|спустя)\s+(\d+|[а-я]+)?\s*(минут[уы]?|час(?:а|ов)?|полчаса|д(?:ень|ня|ней)|недел[юиь]|месяц(?:а|ев)?)\s/i)
  if (rel) {
    const nRaw = rel[1]?.toLowerCase()
    let n = nRaw ? (Number(nRaw) || NUM_WORDS[nRaw] || 1) : 1
    const unit = rel[2].toLowerCase()
    const d = new Date(now)
    if (unit.startsWith('полчаса')) { n = 0.5; d.setMinutes(d.getMinutes() + 30); hasTime = true }
    else if (unit.startsWith('минут')) { d.setMinutes(d.getMinutes() + n); hasTime = true }
    else if (unit.startsWith('час')) { d.setMinutes(d.getMinutes() + n * 60); hasTime = true }
    else if (unit.startsWith('д')) { d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0) }
    else if (unit.startsWith('недел')) { d.setDate(d.getDate() + 7 * n); d.setHours(0, 0, 0, 0) }
    else { d.setMonth(d.getMonth() + n); d.setHours(0, 0, 0, 0) }
    date = d
    cut(rel[0].trimEnd().length ? new RegExp(escapeRe(rel[0].trim()), 'i') : /$^/)
  }

  if (!date) {
    if (/\sпослезавтра\s/i.test(text)) { date = addDays(startOfDay(now), 2); cut(/\s(?:к\s|до\s)?послезавтра\s/i) }
    else if (/\sзавтра\s/i.test(text)) { date = addDays(startOfDay(now), 1); cut(/\s(?:к\s|до\s)?завтра\s/i) }
    else if (/\sсегодня\s/i.test(text)) { date = startOfDay(now); cut(/\s(?:к\s|до\s)?сегодня\s/i) }
    else if (/\s(?:на\s)?следующей\s+неделе\s/i.test(text)) {
      const d = startOfDay(now)
      const diff = ((8 - d.getDay()) % 7) || 7
      date = addDays(d, diff)
      cut(/\s(?:на\s)?следующей\s+неделе\s/i)
    } else if (/\s(?:в\s)?конц[еау]\s+недели\s/i.test(text)) {
      const d = startOfDay(now)
      date = addDays(d, (5 - d.getDay() + 7) % 7)
      cut(/\s(?:к\s|до\s|в\s)?конц[еау]\s+недели\s/i)
    } else if (/\s(?:в\s)?конц[еау]\s+месяца\s/i.test(text)) {
      date = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      cut(/\s(?:к\s|до\s|в\s)?конц[еау]\s+месяца\s/i)
    }
  }

  if (!date) {
    const wd = text.match(/\s(?:в|во|к|до|на)?\s*(следующ(?:ий|ую|ее)\s+)?(понедельник[а]?|вторник[а]?|сред[уаы]|четверг[а]?|пятниц[уаы]|суббот[уаы]|воскресень[ея])\s/i)
    if (wd) {
      const target = WEEKDAYS[wd[2].toLowerCase()]
      const d = startOfDay(now)
      let diff = (target - d.getDay() + 7) % 7
      if (diff === 0) diff = 7
      if (wd[1]) diff += diff < 7 ? 7 : 0
      date = addDays(d, diff)
      cut(new RegExp(escapeRe(wd[0].trim()), 'i'))
    }
  }

  if (!date) {
    const dm = text.match(/\s(?:к|до|на)?\s*(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+(\d{4}))?\s/i)
    if (dm) {
      const y = dm[3] ? Number(dm[3]) : now.getFullYear()
      let d = new Date(y, MONTHS[dm[2].toLowerCase()], Number(dm[1]))
      if (!dm[3] && d < startOfDay(now)) d = new Date(y + 1, d.getMonth(), d.getDate())
      date = d
      cut(new RegExp(escapeRe(dm[0].trim()), 'i'))
    } else {
      const dd = text.match(/\s(?:к|до|на)?\s*(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\s/)
      if (dd) {
        let y = dd[3] ? Number(dd[3]) : now.getFullYear()
        if (y < 100) y += 2000
        let d = new Date(y, Number(dd[2]) - 1, Number(dd[1]))
        if (!dd[3] && d < startOfDay(now)) d = new Date(y + 1, d.getMonth(), d.getDate())
        date = d
        cut(new RegExp(escapeRe(dd[0].trim())))
      }
    }
  }

  // время
  const tm = text.match(/\s(?:в|к|до|на)\s+(\d{1,2})[:.](\d{2})\s/i) || text.match(/\s(\d{1,2}):(\d{2})\s/)
  if (tm) {
    hour = Number(tm[1]); minute = Number(tm[2])
    cut(new RegExp(escapeRe(tm[0].trim()), 'i'))
  } else {
    const th = text.match(/\s(?:в|к|до)\s+(\d{1,2})\s*(?:час(?:а|ов)?)?\s*(утра|дня|вечера|ночи)?\s/i)
    if (th && Number(th[1]) <= 23) {
      hour = Number(th[1])
      const part = th[2]?.toLowerCase()
      if ((part === 'дня' || part === 'вечера') && hour < 12) hour += 12
      if (!part && hour < 8) hour += 12
      cut(new RegExp(escapeRe(th[0].trim()), 'i'))
    } else if (/\sутром\s/i.test(text)) { hour = 9; cut(/\sутром\s/i) }
    else if (/\s(?:днём|днем)\s/i.test(text)) { hour = 13; cut(/\s(?:днём|днем)\s/i) }
    else if (/\sвечером\s/i.test(text)) { hour = 19; cut(/\sвечером\s/i) }
  }

  if (hour !== undefined) {
    hasTime = true
    if (!date) {
      date = startOfDay(now)
      date.setHours(hour, minute)
      if (date < now) date = addDays(date, 1)
    } else {
      date = new Date(date)
      date.setHours(hour, minute, 0, 0)
    }
  }

  return { date, hasTime, rest: text.replace(/\s+/g, ' ').trim() }
}

export function addDays(d: Date, n: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
