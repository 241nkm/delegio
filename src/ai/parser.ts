// Локальный разборщик русских фраз: запасной режим ассистента, который работает без сети.
// Когда появится ключ модели, те же функции (parsePhrase, parseReply, breakdownGoal)
// будет выполнять она, а правила ниже останутся для офлайна. Контракт результата общий.

import type { Person, Recur, Space } from '../types'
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
    .replace(/^\s*(пожалуйста|надо|нужно|необходимо|не\s+забыть|напомни\s+мне|напомни|задача:?|добавь|создай)\s+/i, '')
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
  const spaceFor = (text: string) => (home && HOME_WORDS.test(text) ? home.id : ctx.spaceId)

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
  const { recur, rest: noRecur } = detectRecur(' ' + raw + ' ')
  const priority: 1 | 2 | 3 = /(срочно|важно|горит|asap|немедленно|сейчас\s+же)/i.test(low) ? 1 : /(когда-нибудь|не\s+срочно|не\s+к\s+спеху)/i.test(low) ? 3 : 2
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
  const withIds = hits.filter((h) => h.person.id !== assignee?.id).map((h) => h.person.id)
  return {
    kind: 'task',
    title: cleanTitle(d.rest) || 'Новое дело',
    due: d.date,
    hasTime: d.hasTime,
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
  if (/(не\s+успе|перенес|перенест|можно\s+(до|к|на|в|во)\s|задерж|не\s+получ|не\s+смогу|опозда)/i.test(t)) return { type: 'reschedule', due: parseDate(text, now).date }
  if (/(ещё|еще)?\s*не\s+(готов|сделал|выполн|закончил|отправил)/i.test(t)) return { type: 'doing' }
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
