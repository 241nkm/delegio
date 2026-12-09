// Локальный «ИИ-разборщик» русских фраз.
// Когда будет подключён ключ Claude, этот модуль заменяется вызовом модели
// с тем же контрактом (ParseResult), а правила остаются запасным режимом офлайн.

import type { Face, Person, Recur } from '../types'
import { parseDate } from './dates'

export type ParseResult =
  | {
      kind: 'task'
      title: string
      due?: Date
      hasTime: boolean
      assigneeId?: string
      priority: 1 | 2 | 3
      recur: Recur
      face: Face
    }
  | { kind: 'expense' | 'income'; amount: number; category: string; note: string; face: Face }
  | { kind: 'goal'; title: string; deadline?: Date; face: Face }
  | { kind: 'event'; title: string; start: Date; durationMin: number; withIds: string[]; face: Face }
  | { kind: 'fact'; personId: string; fact: string }

const HOME_WORDS = /(дом[ауе]?|семь|дет(и|ей|ям)|сын|доч|жен[аеуы]|муж|мам|пап|урок|школ|садик|продукт|квартир|дач)/i

const CATEGORIES: [RegExp, string][] = [
  [/(продукт|магазин|супермаркет|еда|пятёрочк|перекрёст|migros|carrefour)/i, 'Продукты'],
  [/(кафе|ресторан|кофе|обед|ужин|доставк)/i, 'Кафе и доставка'],
  [/(такси|бензин|топлив|метро|парковк|транспорт|машин)/i, 'Транспорт'],
  [/(аренд|коммунал|квартир|свет|интернет|связь)/i, 'Жильё и связь'],
  [/(школ|кружок|секци|игрушк|репетитор|садик|дет)/i, 'Дети'],
  [/(аптек|врач|клиник|лекарств|анализ)/i, 'Здоровье'],
  [/(реклам|маркетинг|таргет|продвижен)/i, 'Маркетинг'],
  [/(зарплат|оклад|аванс|премия)/i, 'Зарплаты'],
  [/(офис|канцеляр|оборудован|ноутбук|сервер|подписк)/i, 'Офис и сервисы'],
  [/(налог|ндс|пошлин)/i, 'Налоги'],
  [/(одежд|обув)/i, 'Одежда'],
  [/(подар)/i, 'Подарки'],
]

export function stemOf(name: string) {
  const first = name.trim().split(/\s+/)[0].toLowerCase()
  if (first.length <= 3) return first
  return first.replace(/(ия|ья|ей|ий|ая|а|я|ь|й|е|о)$/u, '')
}

export function findPerson(text: string, people: Person[]): Person | undefined {
  const words = text.toLowerCase().split(/[^а-яёa-z]+/u).filter(Boolean)
  for (const p of people) {
    const stem = stemOf(p.name)
    const full = p.name.split(/\s+/)[0].toLowerCase()
    if (stem.length < 2) continue
    if (words.some((w) => w === full || (w.startsWith(stem) && w.length <= full.length + 3))) return p
  }
  return undefined
}

function isInflectedLead(text: string, p: Person) {
  const first = text.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^а-яёa-z]/giu, '') ?? ''
  const nom = p.name.split(/\s+/)[0].toLowerCase()
  return first !== nom && first.startsWith(stemOf(p.name)) && /(у|е|ю|и)$/u.test(first)
}

function removePerson(text: string, p: Person) {
  const stem = stemOf(p.name)
  return text.replace(new RegExp(`(^|\\s)${stem}[а-яё]{0,4}(?=\\s|$|[,.:!?])`, 'iu'), ' ')
}

function detectRecur(text: string): { recur: Recur; rest: string } {
  const rules: [RegExp, Recur][] = [
    [/каждый\s+день|ежедневно/i, 'daily'],
    [/по\s+будням|каждый\s+будний\s+день/i, 'weekdays'],
    [/каждую\s+неделю|еженедельно|каждый\s+(понедельник|вторник|четверг)|каждую\s+(среду|пятницу|субботу)|каждое\s+воскресенье/i, 'weekly'],
    [/каждый\s+месяц|ежемесячно/i, 'monthly'],
  ]
  for (const [re, r] of rules) {
    const m = text.match(re)
    if (m) {
      // «каждый понедельник» оставляем день недели для расчёта первой даты
      const keepDay = m[1] ? ` в ${m[1]} ` : ' '
      return { recur: r, rest: text.replace(re, keepDay) }
    }
  }
  return { recur: null, rest: text }
}

function cleanTitle(s: string) {
  let t = s
    .replace(/^\s*(пожалуйста|надо|нужно|необходимо|не\s+забыть|напомни\s+мне|напомни|задача:?|добавь|создай)\s+/i, '')
    .replace(/\s+(пожалуйста)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;—-]+|[\s,.:;—-]+$/g, '')
    .trim()
  if (t) t = t[0].toUpperCase() + t.slice(1)
  return t
}

function parseAmount(text: string): number | undefined {
  const m = text.match(/(\d[\d\s]*(?:[.,]\d+)?)\s*(к|тыс\.?|тысяч[иа]?|млн)?\s*(₽|руб|р\.?|\$|usd|€|eur|лир|tl|aed|дирхам)?/i)
  if (!m) return undefined
  let n = Number(m[1].replace(/\s/g, '').replace(',', '.'))
  const mult = m[2]?.toLowerCase()
  if (mult) n *= mult.startsWith('млн') ? 1_000_000 : 1000
  return Number.isFinite(n) && n > 0 ? n : undefined
}

export function parsePhrase(input: string, people: Person[], face: Face, now = new Date()): ParseResult {
  const raw = input.trim()
  const low = raw.toLowerCase()

  // Запомнить факт о человеке
  const fm = raw.match(/^(запомни|заметка)[,:]?\s*(?:что\s+)?(.+)$/i)
  if (fm) {
    const p = findPerson(fm[2], people)
    if (p) return { kind: 'fact', personId: p.id, fact: cleanTitle(fm[2]) }
  }

  // Деньги
  const isIncome = /^(получил[аи]?|доход|пришл[оа]|заработал[аи]?|поступлени[ея]|оплатил[аи]?\s+клиент|клиент\s+оплатил)/i.test(low)
  const isExpense = /^(потратил[аи]?|купил[аи]?|заплатил[аи]?|оплатил[аи]?|расход|траты?|минус)(?=\s|$)/i.test(low)
  if (isIncome || isExpense) {
    const amount = parseAmount(raw.replace(/^\D+/, (m) => m))
    if (amount) {
      const cat = CATEGORIES.find(([re]) => re.test(low))?.[1] ?? (isIncome ? 'Поступления' : 'Прочее')
      const note = cleanTitle(
        raw
          .replace(/^(потратил[аи]?|купил[аи]?|заплатил[аи]?|оплатил[аи]?|расход|траты?|минус|получил[аи]?|доход|пришл[оа]|заработал[аи]?|поступлени[ея])\s*/i, '')
          .replace(/(\d[\d\s]*(?:[.,]\d+)?)\s*(к|тыс\.?|тысяч[иа]?|млн)?\s*(₽|руб(лей|ля)?|р\.?|\$|usd|€|eur|лир[ыа]?|tl|aed|дирхам(ов)?)?/i, '')
          .replace(/^\s*(на|за)\s+/i, ''),
      )
      return {
        kind: isIncome ? 'income' : 'expense',
        amount,
        category: cat,
        note: note || cat,
        face: HOME_WORDS.test(low) || cat === 'Продукты' || cat === 'Дети' ? 'home' : face,
      }
    }
  }

  // Цель
  const gm = raw.match(/^(цель|моя\s+цель|хочу)\s*[:—-]?\s*(.+)$/i)
  if (gm && (/^цель|моя\s+цель/i.test(low) || /\s(к|до)\s/i.test(gm[2]))) {
    const d = parseDate(gm[2], now)
    let title = d.rest
    const season = title.match(/\s*(?:к|до)\s+(лету|осени|зиме|весне|нового\s+года|концу\s+года)\s*/i)
    let deadline = d.date
    if (season) {
      const y = now.getFullYear()
      const map: Record<string, Date> = {
        'лету': new Date(y + (now.getMonth() >= 5 ? 1 : 0), 5, 1),
        'осени': new Date(y + (now.getMonth() >= 8 ? 1 : 0), 8, 1),
        'зиме': new Date(y, 11, 1),
        'весне': new Date(y + (now.getMonth() >= 2 ? 1 : 0), 2, 1),
      }
      const key = season[1].toLowerCase()
      deadline = map[key] ?? new Date(y, 11, 31)
      title = title.replace(season[0], ' ')
    }
    return { kind: 'goal', title: cleanTitle(title.replace(/\s(к|до)\s*$/i, '')), deadline, face: HOME_WORDS.test(low) ? 'home' : face }
  }

  // Встреча / созвон
  if (/^(встреч[аиу]|созвон|звонок|совещание|планёрк|планерк|собрание|митинг|зум|zoom)/i.test(low)) {
    const d = parseDate(raw, now)
    if (d.date && d.hasTime) {
      const withIds: string[] = []
      let title = d.rest
      for (const p of people) {
        if (findPerson(title, [p])) {
          withIds.push(p.id)
        }
      }
      const dur = raw.match(/на\s+(\d+)\s*(минут|мин|час)/i)
      const durationMin = dur ? Number(dur[1]) * (dur[2].startsWith('час') ? 60 : 1) : 60
      title = title.replace(/на\s+\d+\s*(минут[уы]?|мин|час(а|ов)?)/i, '')
      return { kind: 'event', title: cleanTitle(title), start: d.date, durationMin, withIds, face }
    }
  }

  // Задача / поручение
  const { recur, rest: noRecur } = detectRecur(' ' + raw + ' ')
  const priority: 1 | 2 | 3 = /(срочно|важно|горит|asap|немедленно|сейчас\s+же)/i.test(low) ? 1 : /(когда-нибудь|не\s+срочно|потом)/i.test(low) ? 3 : 2
  let text = noRecur.replace(/\s*,?\s*(срочно|важно|горит|asap|немедленно|не\s+срочно|когда-нибудь)\s*,?/gi, ' ')

  let assignee: Person | undefined
  const delegate = text.match(/^\s*(поручи|поручить|скажи|попроси|передай|пусть|напомни|делегируй)\s+/i)
  const person = findPerson(text, people)
  if (person && (delegate || /^\s*[А-ЯЁ][а-яё]+(у|е|ю|и)?[,:]/u.test(text))) {
    assignee = person
    text = removePerson(text, person)
  } else if (person && isInflectedLead(text, person)) {
    // «Лене забрать посылку» — имя в дательном падеже в начале фразы
    assignee = person
    text = removePerson(text, person)
  } else if (person && /(поручи|скажи|попроси|передай|пусть)/i.test(text)) {
    assignee = person
    text = removePerson(text, person)
  }
  text = text.replace(/^\s*(поручи|поручить|скажи|попроси|передай|пусть|напомни|делегируй)\s+/i, ' ')
  text = text.replace(/^\s*,?\s*(чтобы|что\s+нужно|что\s+надо|что)\s+/i, ' ')

  const d = parseDate(text, now)
  const title = cleanTitle(d.rest.replace(/\s(до|к|на)\s*$/i, ''))

  return {
    kind: 'task',
    title: title || 'Новая задача',
    due: d.date,
    hasTime: d.hasTime,
    assigneeId: assignee?.id,
    priority,
    recur,
    face: HOME_WORDS.test(low) && !assignee ? 'home' : assignee ? assignee.face : face,
  }
}

// Разбор ответа участника из мессенджера (WhatsApp/Telegram) по задаче
export type ReplyIntent =
  | { type: 'done' }
  | { type: 'doing' }
  | { type: 'reschedule'; due?: Date }
  | { type: 'question'; text: string }
  | { type: 'promise'; due?: Date }
  | { type: 'unknown' }

export function parseReply(text: string, now = new Date()): ReplyIntent {
  const t = text.toLowerCase()
  if (/(не\s+успе|перенес|перенест|можно\s+(до|к|на)|задерж|не\s+получ|не\s+смогу)/i.test(t)) {
    const d = parseDate(text, now)
    return { type: 'reschedule', due: d.date }
  }
  if (/(готово|сделал|сделала|сделано|выполнил|выполнено|закончил|отправил|отправила|done|ок,?\s*всё|все\s+готово)/i.test(t)) return { type: 'done' }
  if (/(сделаю|будет\s+готово|успею)/i.test(t)) {
    const d = parseDate(text, now)
    return { type: 'promise', due: d.date }
  }
  if (/(делаю|в\s+работе|начал|начала|занимаюсь|принял|принято|ок|хорошо|понял|поняла)/i.test(t)) return { type: 'doing' }
  if (t.includes('?')) return { type: 'question', text }
  return { type: 'unknown' }
}

// Разбивка цели на шаги (шаблоны до подключения модели)
export function breakdownGoal(title: string): string[] {
  const t = title.toLowerCase()
  if (/(запуст|открыт|магазин|филиал|сайт|продукт|приложени)/.test(t))
    return ['Сформулировать, что считается успешным запуском (цифры)', 'Собрать список работ и ответственных', 'Посчитать бюджет и сроки', 'Сделать минимальную версию', 'Показать 5–10 первым клиентам и собрать отзывы', 'Доработать по отзывам', 'Официальный запуск и анонс']
  if (/(выуч|англ|язык|курс|экзамен|сертиф)/.test(t))
    return ['Определить текущий уровень (тест)', 'Выбрать программу и формат занятий', 'Поставить 3 занятия в неделю в календарь', 'Каждую неделю — мини-проверка прогресса', 'Пробный экзамен за месяц до срока']
  if (/(похуд|вес|спорт|бег|марафон|здоров|зал)/.test(t))
    return ['Зафиксировать стартовые показатели', 'Выбрать план тренировок', 'Поставить тренировки в календарь (3 раза в неделю)', 'Настроить питание', 'Еженедельный замер и корректировка']
  if (/(продаж|выручк|клиент|доход|прибыл)/.test(t))
    return ['Разобрать текущую воронку: откуда клиенты и где теряются', 'Выбрать 2–3 главных рычага роста', 'Назначить ответственных по каждому рычагу', 'Еженедельный отчёт по цифрам', 'Разбор итогов месяца и корректировка']
  if (/(ремонт|переезд|квартир|дом)/.test(t))
    return ['Составить список работ и бюджет', 'Выбрать подрядчиков (3 предложения)', 'Согласовать график', 'Контроль этапов раз в неделю', 'Приёмка и закрытие']
  return ['Сформулировать, как поймём, что цель достигнута', 'Разбить на 3–5 этапов', 'Назначить срок и ответственного по каждому этапу', 'Сделать первый шаг на этой неделе', 'Еженедельная сверка прогресса']
}
