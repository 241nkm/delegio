// Локальный разборщик русских фраз: запасной режим ассистента, который работает без сети.
// Когда появится ключ модели, те же функции (parsePhrase, parseReply, breakdownGoal)
// будет выполнять она, а правила ниже останутся для офлайна. Контракт результата общий.

import type { Person, PlaceKey, Recur, Space } from '../types'
import { parseDate } from './dates'
import { parseMemo, parsePersonIntro, type MemoDraft, type PersonDraft } from './life'
import { detectPlan } from './plans'

export interface ParseContext {
  people: Person[]
  spaces: Space[]
  spaceId: string
  now?: Date
}

export type ParseResult =
  | {
      kind: 'task'
      title: string
      due?: Date
      hasTime: boolean
      assigneeId?: string
      withIds: string[]
      priority: 1 | 2 | 3
      recur: Recur
      /** Время напоминаний для дел «3 раза в день»: каждое время — своё ежедневное напоминание, «08:00». */
      times?: string[]
      /** «Напомни мне…»: дело для себя, исполнителя не предлагать. */
      self?: boolean
      /** «Когда приду домой»: напомнить у места. */
      place?: PlaceKey
      /** «…потому что в понедельник контрольная»: причина, которую владелец назвал сам. */
      why?: string
      spaceId: string
    }
  | { kind: 'expense' | 'income'; amount: number; category: string; note: string; spaceId: string }
  /** Цель или дело из нескольких шагов: ассистент задаст вопросы и соберёт дорожную карту. */
  | { kind: 'plan'; title: string; archetype: string; fit: 'exact' | 'generic'; spaceId: string }
  /** Срок, который стоит помнить: страховка, документ, обслуживание. */
  | { kind: 'memo'; memo: MemoDraft; spaceId: string }
  /** Новый человек, описанный одной фразой. */
  | { kind: 'person'; draft: PersonDraft; spaceId: string }
  | { kind: 'event'; title: string; start: Date; durationMin: number; withIds: string[]; spaceId: string }
  | { kind: 'fact'; personId: string; fact: string }
  | { kind: 'promise'; personId: string; text: string }

const HOME_WORDS = /(^|[^а-яё])(дом[ауе]?|семь[яеию]|дет(и|ей|ям)|сын[ауе]?|доч[ькеи]+|жен[аеуы]|муж[ауе]?|мам[аеуы]|пап[аеуы]|урок[иа]?|школ[аеуы]|садик|продукт[ыов]*|квартир[аеуы]|дач[аеуи])([^а-яё]|$)/i

/** Рабочие слова: по ним дело уходит в «Работу», даже если сейчас открыт «Дом». */
const WORK_WORDS = /(клиент|договор|контракт|сделк|счёт|счет[аы]?(?=[^а-яё]|$)|инвойс|кп(?=[^а-яё]|$)|коммерческ|поставщик|сотрудник|совещани|планёрк|планерк|офис|отч[её]т|презентаци|бухгалт|налог|ндс|зарплат[уы]?\s+(команд|сотрудник)|тендер|отгрузк|склад|товар|заказчик|подрядчик|выручк|продаж|маркетинг|реклам|собеседован|ваканси|юрист|аудит|crm|бриф|дедлайн)/i
/** Домашние дела без слов о семье: готовка, покупки, уборка, здоровье, отдых. */
const HOME_MORE = /(испечь|выпечь|приготовить|сварить|пожарить|рецепт|вафл|торт|пирог|ужин|обед|завтрак|уборк|убра(ть|ться)|постира|погладить|пылесос|посуд|цвет[ыо]к|кот[ауе]?(?=[^а-яё]|$)|собак|врач|стоматолог|аптек|лекарств|спортзал|тренировк|пробежк|йог|день\s+рождени|подар|отпуск|кино|фильм|книг[уи]\s+почитать|коммуналк|ремонт\s+в\s+квартир|сантехник)/i

/** Сфера дела: дом или работа по словам фразы; если не ясно — то, что открыто сейчас. */
export function sphereOf(text: string, current: string, homeId?: string, workId?: string): string {
  const home = HOME_WORDS.test(text) || HOME_MORE.test(text)
  const work = WORK_WORDS.test(text)
  if (work && !home && workId) return workId
  if (home && !work && homeId) return homeId
  return current
}

/**
 * Важность: сказано прямо («срочно», «не к спеху») или видно по сути дела. Деньги, документы, здоровье,
 * дети, клиенты и сроки государства — важно. Досуг и «когда-нибудь» — не срочно.
 */
export function importanceOf(text: string): 1 | 2 | 3 {
  const t = text.toLowerCase()
  if (/(когда-нибудь|не\s+срочно|не\s+к\s+спеху|по\s+возможности|если\s+успею)/i.test(t)) return 3
  if (/(срочно|важно|горит|asap|немедленно|сейчас\s+же|обязательно|кровь\s+из\s+носа)/i.test(t)) return 1
  if (/(оплатить|заплатить|погасить|налог|штраф|кредит|ипотек|договор|контракт|подписать|паспорт|виз[ау]|суд|нотариус|врач|анализ|лекарств|больниц|клиент|дедлайн|зарплат|аренд|страховк|осаго|школ[аеуы]\s+(собрани|документ)|забрать\s+(сына|дочь|ребёнка|ребенка|детей))/i.test(t)) return 1
  if (/(посмотреть\s+(фильм|сериал|видео)|почитать|прогуляться|поиграть|идея|подумать\s+о|разобрать\s+(фото|шкаф))/i.test(t)) return 3
  return 2
}

const CATEGORIES: [RegExp, string][] = [
  [/(продукт|магазин|супермаркет|еда|еду|пятёрочк|перекрёст|migros|carrefour)/i, 'Продукты'],
  [/(кафе|ресторан|кофе|обед|ужин|доставк)/i, 'Кафе и доставка'],
  [/(такси|бензин|топлив|метро|парковк|транспорт|машин)/i, 'Транспорт'],
  [/(аренд|коммунал|квартир|свет|интернет|связь)/i, 'Жильё и связь'],
  [/(школ|кружок|кружк|секци|игрушк|репетитор|садик|детск)/i, 'Дети'],
  [/(аптек|врач|клиник|лекарств|анализ)/i, 'Здоровье'],
  [/(реклам|маркетинг|таргет|продвижен)/i, 'Маркетинг'],
  [/(зарплат|оклад|аванс|преми)/i, 'Зарплаты'],
  [/(офис|канцеляр|оборудован|ноутбук|сервер|подписк)/i, 'Офис и сервисы'],
  [/(налог|ндс|пошлин)/i, 'Налоги'],
  [/(одежд|обув)/i, 'Одежда'],
  [/(подар)/i, 'Подарки'],
]

// Уменьшительные формы имён: «Поручи Диме» должно находить Дмитрия
const ALIASES: Record<string, string[]> = {
  'александр': ['саша', 'шура'], 'александра': ['саша'], 'алексей': ['лёша', 'леша'], 'анастасия': ['настя'],
  'анна': ['аня'], 'андрей': ['андрюша'], 'виктор': ['витя'], 'виктория': ['вика'], 'владимир': ['вова', 'володя'],
  'галина': ['галя'], 'дарья': ['даша'], 'дмитрий': ['дима', 'митя'], 'евгений': ['женя'], 'евгения': ['женя'],
  'екатерина': ['катя'], 'елена': ['лена'], 'иван': ['ваня'], 'ирина': ['ира'], 'константин': ['костя'],
  'ксения': ['ксюша'], 'людмила': ['люда'], 'мария': ['маша'], 'михаил': ['миша'], 'наталья': ['наташа'],
  'николай': ['коля'], 'ольга': ['оля'], 'павел': ['паша'], 'пётр': ['петя'], 'полина': ['поля'],
  'светлана': ['света'], 'сергей': ['серёжа', 'сережа'], 'софья': ['соня'], 'татьяна': ['таня'], 'юлия': ['юля'],
  'юрий': ['юра'],
}

/** Падежные формы имени или слова: «иван» → иван, ивана, ивану, иваном, иване. */
export function wordForms(word: string): string[] {
  const w = word.toLowerCase()
  if (!/^[а-яё]+$/.test(w)) return [w]
  const stem = w.slice(0, -1)
  const last = w.slice(-1)
  if (w.endsWith('ия')) return [w, stem + 'и', stem + 'ю', stem + 'ей']
  if (last === 'а') {
    const soft = /[гкхжчшщ]$/.test(stem)
    return [w, stem + (soft ? 'и' : 'ы'), stem + 'е', stem + 'у', stem + 'ой', stem + 'ей']
  }
  if (last === 'я') return [w, stem + 'и', stem + 'е', stem + 'ю', stem + 'ей']
  if (last === 'й') return [w, stem + 'я', stem + 'ю', stem + 'ем', stem + 'е', stem + 'и']
  if (last === 'ь') return [w, stem + 'я', stem + 'ю', stem + 'ем', stem + 'е']
  if (/[бвгджзклмнпрстфхцчшщ]/.test(last)) return [w, w + 'а', w + 'у', w + 'ом', w + 'е']
  return [w]
}

interface PersonHit {
  person: Person
  word: string // слово во фразе, по которому нашли человека
  index: number // номер слова во фразе
  byRole: boolean
}

const tokenize = (text: string) => text.toLowerCase().split(/[^а-яёa-z0-9-]+/i).filter(Boolean)

/** Находит во фразе людей по имени, уменьшительной форме или роли («бухгалтеру»). */
export function findPeople(text: string, people: Person[], preferSpaceId?: string): PersonHit[] {
  const words = tokenize(text)
  const hits: PersonHit[] = []
  const ordered = [...people].sort((a, b) => Number(b.spaceId === preferSpaceId) - Number(a.spaceId === preferSpaceId))
  for (const p of ordered) {
    const first = p.name.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
    if (first.length < 2) continue
    const names = [first, ...(ALIASES[first] ?? [])]
    const forms = new Set(names.flatMap(wordForms))
    const i = words.findIndex((w) => forms.has(w))
    if (i >= 0 && !hits.some((h) => h.index === i)) hits.push({ person: p, word: words[i], index: i, byRole: false })
  }
  // По роли ищем только если она однозначна: «бухгалтеру» при одном бухгалтере
  const heads = new Map<string, Person[]>()
  for (const p of ordered) {
    const head = p.role.trim().split(/[\s,]+/)[0]?.toLowerCase() ?? ''
    if (head.length >= 4 && /^[а-яё]+$/.test(head)) heads.set(head, [...(heads.get(head) ?? []), p])
  }
  for (const [head, list] of heads) {
    if (list.length !== 1 || hits.some((h) => h.person.id === list[0].id)) continue
    const forms = new Set(wordForms(head))
    const i = words.findIndex((w) => forms.has(w))
    if (i >= 0 && !hits.some((h) => h.index === i)) hits.push({ person: list[0], word: words[i], index: i, byRole: true })
  }
  return hits.sort((a, b) => a.index - b.index)
}

function removeWord(text: string, word: string): string {
  return text.replace(new RegExp(`(^|[^а-яёa-z])${word}(?=[^а-яёa-z]|$)[,:]?`, 'i'), '$1')
}

const NUM: Record<string, number> = { 'один': 1, 'одного': 1, 'два': 2, 'две': 2, 'три': 3, 'четыре': 4, 'пять': 5 }
const pad = (h: number, m = 0) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`

/** Время приёма: до еды — за полчаса до завтрака, обеда и ужина, после еды — через полчаса. */
function timesFor(n: number, text: string): string[] {
  const before = /(до|перед)\s+(ед(ы|ой)|завтрак|обед|ужин|пищ)|натощак/i.test(text)
  const after = /после\s+(ед(ы|ой)|завтрак|обед|ужин|пищ)/i.test(text)
  const meals = n === 1 ? [8] : n === 2 ? [8, 19] : n === 3 ? [8, 13, 19] : null
  if (meals && before) return meals.map((h) => pad(h - 1, 30))
  if (meals && after) return meals.map((h) => pad(h, 30))
  if (n === 1) return [pad(9)]
  if (n === 2) return [pad(9), pad(21)]
  if (n === 3) return [pad(9), pad(14), pad(20)]
  // 4 раза и больше: равномерно с 8 до 22
  const step = Math.floor((14 * 60) / (n - 1))
  return Array.from({ length: n }, (_, i) => pad(8 + Math.floor((i * step) / 60), (i * step) % 60))
}

/** «Когда приду домой», «перед тем как приду домой», «по дороге домой», «как буду на работе», «в офисе». */
function detectPlace(text: string): { place: PlaceKey; rest: string } | null {
  const go = '(?:приду|прийду|приеду|подъеду|подъезжаю|доеду|дойду|подойду|вернусь|буду|окажусь|зайду|прихожу|возвращаюсь)'
  const pre = `(?:перед\\s+тем\\s*,?\\s+как|когда|как\\s+только|как|только)`
  const home = '(?:домой|дома|до\\s+дома|к\\s+дому)'
  const work = '(?:на\\s+работу|на\\s+работе|в\\s+офис|в\\s+офисе|на\\s+работ[уе])'
  const rules: [RegExp, PlaceKey][] = [
    [new RegExp(`${pre}\\s+(?:я\\s+)?${go}\\s+${home}`, 'i'), 'home'],
    [new RegExp(`(?:по\\s+дороге|на\\s+пути|по\\s+пути)\\s+домой`, 'i'), 'home'],
    [new RegExp(`(?:^|\\s)(?:у|возле|около|рядом\\s+с)\\s+дома(?=[\\s,.!]|$)`, 'i'), 'home'],
    [new RegExp(`${pre}\\s+(?:я\\s+)?${go}\\s+${work}`, 'i'), 'work'],
    [new RegExp(`(?:по\\s+дороге|на\\s+пути|по\\s+пути)\\s+(?:на\\s+работу|в\\s+офис)`, 'i'), 'work'],
  ]
  for (const [re, place] of rules) {
    const m = text.match(re)
    if (m) return { place, rest: text.replace(m[0], ' ').replace(/^\s*[,—-]\s*/, ' ').replace(/\s+[,—-]\s+/, ' ') }
  }
  return null
}

/** «3 раза в день», «трижды в день», «утром и вечером», «каждые 6 часов», «каждое утро». */
function detectDaily(text: string): { times: string[]; rest: string } | null {
  const n = text.match(/(?<![\dа-яё])(\d|один|одного|два|две|три|четыре|пять)\s+раз(а)?\s+(в\s+день|в\s+сутки|ежедневно|каждый\s+день)/i)
  if (n) {
    const k = /\d/.test(n[1]) ? Number(n[1]) : NUM[n[1].toLowerCase()]
    if (k >= 1 && k <= 8) return { times: timesFor(k, text), rest: text.replace(n[0], ' ') }
  }
  const w = text.match(/(?<![а-яё])(дважды|трижды)\s+(в\s+день|в\s+сутки|ежедневно)/i)
  if (w) return { times: timesFor(/дважды/i.test(w[1]) ? 2 : 3, text), rest: text.replace(w[0], ' ') }
  const once = text.match(/(?<![а-яё])раз\s+в\s+(день|сутки)/i)
  if (once) return { times: timesFor(1, text), rest: text.replace(once[0], ' ') }
  const h = text.match(/кажды[ей]\s+(\d{1,2})\s+час(а|ов)?/i)
  if (h) {
    const step = Number(h[1])
    if (step >= 2 && step <= 12) {
      const times: string[] = []
      for (let t = 8; t <= 22; t += step) times.push(pad(t))
      return { times, rest: text.replace(h[0], ' ') }
    }
  }
  const parts = text.match(/(?<![а-яё])(утром|днём|днем|вечером)((\s*(,|и)\s*(утром|днём|днем|вечером))+)/i)
  if (parts) {
    const at: Record<string, string> = { 'утром': pad(9), 'днём': pad(14), 'днем': pad(14), 'вечером': pad(20) }
    const list = [...new Set(parts[0].toLowerCase().match(/утром|днём|днем|вечером/g)!.map((x) => at[x]))].sort()
    return { times: list, rest: text.replace(parts[0], ' ') }
  }
  const each = text.match(/(?<![а-яё])(каждое\s+утро|по\s+утрам|каждый\s+вечер|по\s+вечерам|перед\s+сном\s+каждый\s+день)/i)
  if (each) return { times: [/утр/i.test(each[1]) ? pad(9) : /сном/i.test(each[1]) ? pad(22) : pad(20)], rest: text.replace(each[0], ' ') }
  return null
}

function detectRecur(text: string): { recur: Recur; rest: string } {
  const rules: [RegExp, Recur][] = [
    [/каждый\s+день|ежедневно/i, 'daily'],
    [/по\s+будням|каждый\s+будний\s+день/i, 'weekdays'],
    [/каждую\s+неделю|еженедельно|кажд(?:ый|ую|ое)\s+(понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)/i, 'weekly'],
    [/каждый\s+месяц|ежемесячно/i, 'monthly'],
  ]
  for (const [re, r] of rules) {
    const m = text.match(re)
    // «каждый понедельник» оставляем как «в понедельник», чтобы посчитать первую дату
    if (m) return { recur: r, rest: text.replace(re, m[1] ? ` в ${m[1]} ` : ' ') }
  }
  return { recur: null, rest: text }
}

function cleanTitle(s: string): string {
  let t = s
    .replace(/^\s*(пожалуйста|надо|нужно|необходимо|не\s+забыть|напомни\s+мне|напомнить\s+мне|напомни|напомню|напомнить|напоминай|задача:?|добавь|создай)\s+/i, '')
    .replace(/\s+пожалуйста(?=\s|$)/gi, '')
    .replace(/\s+(до|к|на|в|с)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;—-]+|[\s,.:;—-]+$/g, '')
    .trim()
  if (t) t = t[0].toUpperCase() + t.slice(1)
  return t
}

const AMOUNT = /(\d[\d\s]*(?:[.,]\d+)?)\s*(к(?=\s|$)|тыс\.?|тысяч[иа]?|млн)?\s*(₽|руб(?:лей|ля|\.)?|р\.?(?=\s|$)|\$|usd|€|eur|лир[ыа]?|tl|aed|дирхам(?:ов|а)?)?/gi

/** Сумма из фразы: число с валютой или множителем важнее, иначе самое большое число. */
export function parseAmount(text: string): { amount: number; match: string } | undefined {
  let best: { amount: number; match: string; marked: boolean } | undefined
  for (const m of text.matchAll(AMOUNT)) {
    let n = Number(m[1].replace(/\s/g, '').replace(',', '.'))
    if (!Number.isFinite(n) || n <= 0) continue
    const mult = m[2]?.toLowerCase()
    if (mult) n *= mult.startsWith('млн') ? 1_000_000 : 1000
    const marked = !!(m[2] || m[3])
    if (!best || (marked && !best.marked) || (marked === best.marked && n > best.amount)) best = { amount: n, match: m[0], marked }
  }
  return best && { amount: best.amount, match: best.match }
}

const SPEND = /^(потратил[аи]?|купил[аи]?|заплатил[аи]?|оплатил[аи]?|расход|траты?|минус)(?=\s|:|$)/i
const EARN = /^(получил[аи]?|доход|пришл[оаи]|заработал[аи]?|поступлени[ея]|плюс)(?=\s|:|$)/i
const DELEGATE = /^\s*(поручи|поручить|скажи|попроси|передай|пусть|делегируй|напомни)\s+/i

export function parsePhrase(input: string, ctx: ParseContext): ParseResult {
  const now = ctx.now ?? new Date()
  const raw = input.trim()
  const low = raw.toLowerCase()
  const home = ctx.spaces.find((s) => s.type === 'family') ?? ctx.spaces.find((s) => s.type === 'personal')
  const work = ctx.spaces.find((s) => s.type === 'company')
  const spaceFor = (text: string) => sphereOf(text, ctx.spaceId, home?.id, work?.id)

  // «Запомни, что Дмитрий в отпуске до 20-го» — факт о человеке
  const fm = raw.match(/^(?:запомни|заметка)[,:]?\s*(?:что\s+)?(.+)$/i)
  if (fm) {
    const hit = findPeople(fm[1], ctx.people, ctx.spaceId)[0]
    if (hit) return { kind: 'fact', personId: hit.person.id, fact: cleanTitle(fm[1]) }
  }

  // «Обещал Ивану обсудить повышение» — обещание в карточку человека
  const pm = raw.match(/^(?:я\s+)?(?:по)?обещал[аи]?\s+(.+)$/i)
  if (pm) {
    const hit = findPeople(pm[1], ctx.people, ctx.spaceId)[0]
    if (hit) return { kind: 'promise', personId: hit.person.id, text: cleanTitle(removeWord(pm[1], hit.word)) }
  }

  // Деньги
  const earn = EARN.test(low)
  const spend = SPEND.test(low)
  if (earn || spend) {
    const body = raw.replace(spend ? SPEND : EARN, '')
    const found = parseAmount(body)
    if (found) {
      const category = CATEGORIES.find(([re]) => re.test(low))?.[1] ?? (earn ? 'Поступления' : 'Прочее')
      const note = cleanTitle(body.replace(found.match, ' ').replace(/^\s*[:—-]?\s*(на|за)\s+/i, ' ').replace(/\s+(на|за)\s*$/i, ''))
      const homey = category === 'Продукты' || category === 'Дети' || HOME_WORDS.test(low)
      return { kind: earn ? 'income' : 'expense', amount: found.amount, category, note: note || category, spaceId: home && homey ? home.id : ctx.spaceId }
    }
  }

  // Новый человек одной фразой: «Лейла — моя сестра, живёт в Москве, работает риелтором»
  const intro = parsePersonIntro(raw)
  if (intro) {
    const known = findPeople(intro.name, ctx.people)[0]?.person
    const surname = (n: string) => n.trim().split(/\s+/)[1]?.toLowerCase()
    // Тёзка — другой человек: названа другая фамилия либо это родственник, а в «Людях» под этим именем коллега
    const namesake = !!known && ((!!surname(intro.name) && !!surname(known.name) && surname(intro.name) !== surname(known.name)) || (intro.home && known.spaceId !== home?.id))
    if (!known || namesake) return { kind: 'person', draft: intro, spaceId: intro.home && home ? home.id : ctx.spaceId }
    // О знакомом человеке рассказали подробнее: дописываем в его профиль, а не заводим дело
    return { kind: 'fact', personId: known.id, fact: cleanTitle(raw.replace(/^[^—–:-]+?\s*(?:—|–|-|это|:)\s*/, '')) }
  }

  // Срок, который стоит помнить: «оформил ОСАГО на машину», «загранпаспорт до 12 мая 2031»
  const memo = parseMemo(raw, now)
  if (memo) return { kind: 'memo', memo, spaceId: /(?:компани|офис|фирм|сотрудник|домен|хостинг|договор)/i.test(low) ? ctx.spaceId : home?.id ?? ctx.spaceId }

  // Встреча или созвон с точным временем — событие календаря
  if (/^(встреч[аиу]|созвон|звонок|совещани[ея]|планёрк[аиу]|планерк[аиу]|собрани[ея]|митинг|зум|zoom)(?=\s|$)/i.test(low)) {
    const dur = raw.match(/\sна\s+(\d+)\s*(минут[уы]?|мин|час(?:а|ов)?)(?=\s|$)/i)
    const d = parseDate(dur ? raw.replace(dur[0], ' ') : raw, now)
    if (d.date && d.hasTime) {
      const hits = findPeople(d.rest, ctx.people, ctx.spaceId)
      const durationMin = dur ? Number(dur[1]) * (dur[2].toLowerCase().startsWith('час') ? 60 : 1) : 60
      return { kind: 'event', title: cleanTitle(d.rest), start: d.date, durationMin, withIds: hits.map((h) => h.person.id), spaceId: hits[0]?.person.spaceId ?? spaceFor(low) }
    }
  }

  // Большая цель или дело из нескольких шагов. Поручение человеку («Иван, организуй…») остаётся поручением.
  const leadName = findPeople(raw, ctx.people, ctx.spaceId).find((h) => h.index === 0)
  // «Иван, организуй…»: обращение по имени и повелительная форма, даже если человека ещё нет в «Людях»
  const addressed = /^\s*[А-ЯЁ][а-яё]+\s*,\s*(?![а-яё]*(?:ть|ться|чь|ти)\s)[а-яё]+(?:й|и|ь|те)\s/.test(raw)
  if (!DELEGATE.test(raw) && !addressed && !(leadName && new RegExp(`^\\s*${leadName.word}\\s*[,:]`, 'i').test(raw))) {
    const plan = detectPlan(raw)
    if (plan) return { kind: 'plan', title: plan.title, archetype: plan.archetype, fit: plan.fit, spaceId: spaceFor(low) }
  }

  // Дело или поручение
  const at = detectPlace(' ' + raw + ' ')
  const base = at ? at.rest : ' ' + raw + ' '
  const daily = detectDaily(base)
  const found = daily ? { recur: 'daily' as Recur, rest: daily.rest } : detectRecur(base)
  const { recur } = found
  const noRecur = found.rest
  const priority = importanceOf(low)
  let text = noRecur.replace(/\s*,?\s*(не\s+срочно|не\s+к\s+спеху|срочно|важно|горит|asap|немедленно|когда-нибудь)\s*[,!]?/gi, ' ').trim()

  const hits = findPeople(text, ctx.people, ctx.spaceId)
  let assignee: Person | undefined
  const selfReminder = /^\s*напомни\s+мне(?=\s|$)/i.test(text)
  const lead = hits.find((h) => h.index === 0)
  if (!selfReminder && DELEGATE.test(text) && hits.length) {
    assignee = hits[0].person
    text = removeWord(text.replace(DELEGATE, ' '), hits[0].word)
  } else if (lead) {
    const nominative = lead.person.name.trim().split(/\s+/)[0].toLowerCase()
    const vocative = new RegExp(`^\\s*${lead.word}\\s*[,:]`, 'i').test(text)
    // «Иван, подготовь КП» или «Лене забрать посылку»: имя в начале фразы — это исполнитель
    if (vocative || lead.word !== nominative) {
      assignee = lead.person
      text = removeWord(text, lead.word)
    }
  }
  text = text.replace(/^\s*,?\s*(чтобы|что\s+нужно|что\s+надо|что)\s+/i, ' ')
  const d = parseDate(text, now)
  // Причина уходит исполнителю отдельной фразой, а не в название дела. «Чтобы» не трогаем:
  // «позвонить, чтобы записаться к врачу» — это само дело, а не причина.
  let why: string | undefined
  const because = d.rest.match(/\s*[,—-]?\s*(?:потому\s+что|так\s+как|т\.\s?к\.|ведь)\s+(.+)$/i)
  if (because && because.index! > 0) {
    why = cleanTitle(because[1]).replace(/^./, (c) => c.toLowerCase()) || undefined
    d.rest = d.rest.slice(0, because.index)
  }
  const withIds = hits.filter((h) => h.person.id !== assignee?.id).map((h) => h.person.id)
  // Повтор без даты: первое напоминание — ближайшее время сегодня или завтра
  let times = daily?.times
  let due = d.date
  let hasTime = d.hasTime
  if (recur && !due && !at) {
    const list = times ?? [pad(9)]
    const at = (hm: string, add = 0) => { const x = new Date(now); x.setDate(x.getDate() + add); x.setHours(Number(hm.slice(0, 2)), Number(hm.slice(3)), 0, 0); return x }
    const next = list.map((hm) => at(hm)).find((x) => x > now) ?? at(list[0], 1)
    due = next
    hasTime = true
  } else if (times && due && d.hasTime) {
    // «три раза в день, начиная с 8:00» — время из фразы главнее
    times = undefined
  }
  if (times && times.length < 2) times = undefined
  return {
    kind: 'task',
    title: cleanTitle(d.rest) || 'Новое дело',
    due,
    hasTime,
    times,
    self: selfReminder || undefined,
    place: at?.place,
    why,
    assigneeId: assignee?.id,
    withIds,
    priority,
    recur,
    spaceId: assignee ? assignee.spaceId : hits[0] ? hits[0].person.spaceId : spaceFor(low),
  }
}

// ───── Ответ участника из мессенджера ─────

export type ReplyIntent =
  | { type: 'stop' }
  | { type: 'yes' }
  | { type: 'bot' }
  | { type: 'done' }
  | { type: 'doing' }
  | { type: 'reschedule'; due?: Date }
  | { type: 'promise'; due?: Date }
  /** «Не смогу», «отдайте кому-нибудь»: человек отказывается, решать владельцу. */
  | { type: 'decline' }
  | { type: 'question' }
  | { type: 'unknown' }

const W = (words: string) => new RegExp(`(^|[^а-яёa-z])(${words})([^а-яёa-z]|$)`, 'i')

export function parseReply(text: string, now = new Date()): ReplyIntent {
  const t = text.toLowerCase().trim()
  if (/^(стоп|stop)(?=[^а-яёa-z]|$)/i.test(t) || /не\s+пишите\s+мне|отпишите\s+меня/i.test(t)) return { type: 'stop' }
  if (W('бот|робот|нейросеть|нейросети').test(t) || /(ты|вы)\s+(живой\s+)?человек|искусственн/i.test(t)) return { type: 'bot' }
  const more = t.match(/нуж\S*\s+(?:ещё|еще)\s+(день|два\s+дня|пару\s+дней|три\s+дня|недел)/i)
  if (more) {
    const n = /недел/.test(more[1]) ? 7 : /три/.test(more[1]) ? 3 : /два|пару/.test(more[1]) ? 2 : 1
    const d = new Date(now)
    d.setDate(d.getDate() + n)
    d.setHours(18, 0, 0, 0)
    return { type: 'reschedule', due: parseDate(text, now).date ?? d }
  }
  // Отказ без нового срока: «не смогу», «не возьмусь», «отдайте кому-нибудь»
  if ((/не\s+(смогу|возьмусь|буду)(?![а-яё])|отда(й|йте)\s+(кому|другому)|откажусь/i.test(t)) && !/можно|до\s|к\s|на\s|в\s|завтра|послезавтра|понедельник|вторник|сред|четверг|пятниц|суббот|воскрес/i.test(t)) return { type: 'decline' }
  if (/(не\s+успе|перенес|перенест|можно\s+(до|к|на|в|во)\s|задерж|не\s+получ|не\s+смогу|опозда)/i.test(t)) return { type: 'reschedule', due: parseDate(text, now).date }
  if (/(ещё|еще)?\s*не\s+(готов|сделал|выполн|закончил|отправил)/i.test(t)) return { type: 'doing' }
  // «Половина готова», «наполовину», «частично сделал» — ещё в работе, а не готово
  if (/половин|наполовину|частично|почти\s+(готов|сделал)/i.test(t)) return { type: 'doing' }
  if (/^вопрос[\s.!:]*$/i.test(t)) return { type: 'question' }
  if (W('готово|готов|готова|сделал|сделала|сделали|сделано|выполнил|выполнила|выполнено|закончил|закончила|отправил|отправила|done').test(t)) return { type: 'done' }
  if (W('сделаю|успею|пришлю|отправлю|закончу').test(t) || /будет\s+готово/i.test(t)) return { type: 'promise', due: parseDate(text, now).date }
  if (/^(да|yes|ок|ok|окей|хорошо|согласен|согласна)[\s.!)]*$/i.test(t)) return { type: 'yes' }
  if (W('делаю|начал|начала|занимаюсь|принял|приняла|принято|понял|поняла|беру|взял|взяла').test(t) || /в\s+работе|по\s+плану|👍/i.test(t)) return { type: 'doing' }
  if (t.includes('?')) return { type: 'question' }
  return { type: 'unknown' }
}

/** Сверка ответа исполнителя с критерием результата. Локально проверить содержание нельзя, поэтому честно говорим, что именно проверено. */
export function checkResult(criterion: string | undefined, reply: string): string {
  const got = reply.trim().length > 40 ? 'Исполнитель прислал описание результата.' : 'Исполнитель сообщил, что готово, без подробностей.'
  if (!criterion?.trim()) return `${got} Критерий результата не задан, проверьте сами.`
  return `${got} Критерий: «${criterion.trim()}». Сверка по содержанию появится с подключением ИИ-модели, пока проверьте сами.`
}

const partOfDay = (hm: string) => { const h = Number(hm.slice(0, 2)); return h < 11 ? 'утром' : h < 17 ? 'днём' : 'вечером' }

/**
 * «3 раза в день»: одно ежедневное напоминание на каждое время. Каждое получает ближайшую дату
 * (сегодня, если время ещё не прошло, иначе завтра), а в названии — часть дня, чтобы строки различались.
 */
export function splitTimes(r: ParseResult, now = new Date()): ParseResult[] {
  if (r.kind !== 'task' || !r.times?.length) return [r]
  const labels = r.times.map(partOfDay)
  const unique = new Set(labels).size === labels.length
  return r.times.map((hm, i) => {
    const due = new Date(now)
    due.setHours(Number(hm.slice(0, 2)), Number(hm.slice(3)), 0, 0)
    if (due <= now) due.setDate(due.getDate() + 1)
    return { ...r, times: undefined, due, hasTime: true, title: `${r.title} (${unique ? labels[i] : hm})` }
  })
}

// ───── «Выгрузи всё из головы»: одна фраза → несколько отдельных дел ─────

/** Частые повелительные и неопределённые формы, с которых начинается дело. */
const ACT_WORDS = /^(купи|позвони|напиши|забери|запиши|сходи|проверь|прочитай|прочти|отвези|отправь|закажи|оплати|сделай|подготовь|найди|узнай|договорись|запишись|спроси|скажи|попроси|передай|поручи|напомни|не\s+забудь|приготовь|испеки|убери|помой|постирай|отнеси|принеси|почини|замени|продли|сдай|получи|встреть|отведи|позови|выбери|посмотри|забронируй|отмени|перенеси|согласуй|пришли|скинь|вынеси|заклей|покрась|повесь)$/i
const INF = /^[а-яё]+(ть|ти|чь|ться|тись)$/i
const NOT_ACT = /^(есть|быть|чуть|путь|часть|сеть|мать|дочь|ночь|речь|печь|помощь|мощь|вещь|кровать|тетрадь|площадь|лошадь|десять|девять|пять|шесть|сколько|опять)$/i

function startsWithAct(chunk: string, names: string[]): boolean {
  const words = chunk.trim().toLowerCase().replace(/^[«"(]+/, '').split(/\s+/)
  const w = (words[0] ?? '').replace(/[.,;:!?»")]+$/, '')
  if (!w) return false
  if (names.some((n) => n && (w === n || (n.length > 3 && w.startsWith(n.slice(0, -1)))))) return true
  if (ACT_WORDS.test(w) || ACT_WORDS.test(`${w} ${(words[1] ?? '').replace(/[.,;:!?]+$/, '')}`)) return true
  // «завтра купить», «в пятницу позвонить»: глагол вторым-третьим словом после слов времени
  const lead = /^(завтра|сегодня|послезавтра|утром|вечером|днём|потом|ещё|еще|также|в|во|на|до|к|после)$/i
  for (let i = 0; i < Math.min(words.length, 4); i++) {
    const x = words[i].replace(/[.,;:!?]+$/, '')
    if (INF.test(x) && !NOT_ACT.test(x)) return true
    if (ACT_WORDS.test(x)) return true
    if (!lead.test(x) && !/^\d/.test(x) && !/^(понедельник|вторник|сред[уа]|четверг|пятниц[уа]|суббот[уа]|воскресенье)$/i.test(x)) return false
  }
  return false
}

/** Делит сказанное на отдельные дела. Без ИИ: границы — «,», «;», «.», « и », «а ещё», «ещё», «потом», «также», «плюс»,
 *  но только если следующий кусок начинается с действия или с имени человека. «хлеб и молоко» не делится.
 *  Возвращает куски исходного текста по порядку. */
export function splitDeals(text: string, names: string[] = []): string[] {
  const src = text.replace(/\s+/g, ' ').trim()
  if (!src) return []
  const low = names.map((n) => n.toLowerCase().split(/\s+/)[0]).filter((n) => n.length > 1)
  // Кандидаты на границу: знаки и связки. Режем жадно, потом склеиваем то, что не начинается с действия
  const parts = src.split(/\s*(?:[;.!?]+\s+|,\s*(?:а\s+)?(?:ещё|еще|потом|также|плюс)?\s*|\s+(?:и|а\s+ещё|а\s+еще|а\s+также|ещё|еще|потом|также|плюс)\s+)/i).filter((x) => x && x.trim())
  const out: string[] = []
  // Сказано на одном дыхании, без запятых: «купить обувь заклеить плёнки» — режем перед вторым глаголом
  const isVerb = (w: string) => { const x = w.toLowerCase().replace(/[.,;:!?»")]+$/, ''); return (INF.test(x) && !NOT_ACT.test(x)) || ACT_WORDS.test(x) }
  const pieces = parts.flatMap((p) => {
    const ws = p.trim().split(/\s+/)
    const res: string[] = []
    let cur: string[] = []
    let hasVerb = false
    for (const w of ws) {
      if (isVerb(w) && hasVerb && cur.length >= 2) { res.push(cur.join(' ')); cur = []; hasVerb = false }
      cur.push(w)
      if (isVerb(w)) hasVerb = true
    }
    if (cur.length) res.push(cur.join(' '))
    return res
  })
  for (const p of pieces) {
    const piece = p.trim().replace(/[.;,]+$/, '')
    if (!piece) continue
    // «в 9, 13 и 18» — продолжение того же дела, а не новое
    if (out.length && /^\d/.test(piece)) { out[out.length - 1] = `${out[out.length - 1]}, ${piece}`; continue }
    const short = piece.split(/\s+/).length < 2 && !startsWithAct(piece, low)
    if (out.length && (short || !startsWithAct(piece, low))) {
      out[out.length - 1] = `${out[out.length - 1]} и ${piece}`.replace(/\s+и\s+и\s+/g, ' и ')
      continue
    }
    // «Ахмет, подготовить отчёт»: обращение без действия — часть следующего дела
    const prev = out[out.length - 1]
    if (prev !== undefined && prev.split(/\s+/).length <= 2 && !prev.split(/\s+/).some(isVerb)) { out[out.length - 1] = `${prev}, ${piece}`; continue }
    out.push(piece)
  }
  // Если первый кусок без действия, а дальше дела, он тоже остаётся делом (ИИ уточнит)
  return out
}
