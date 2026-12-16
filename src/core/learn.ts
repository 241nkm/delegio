// Посты «Знания» в ленте: статьи по делам, которые сейчас в работе, ваши и ваших людей.
// Здесь только решения без сети: какие дела достойны статьи, какая тема уходит наружу (без имён,
// сумм, телефонов и адресов), сколько статей в день и какие из готовых показать.
// Поиск и пересказ — в ai/brain/learn.ts.

import type { Data, Goal } from '../types'

export interface Article {
  id: string
  /** К какому делу или проекту статья: task:<id> или goal:<id>. */
  key: string
  at: string
  /** Тема, которая уходила наружу. */
  topic: string
  /** Главный практический вопрос дела, на который отвечает статья. */
  question?: string
  title: string
  lead: string
  paras: string[]
  /** Одна цифра крупно: «+7°» и пояснение. */
  fact?: { big: string; text: string }
  /** Что это значит для вашего дела: пункты, которые можно добавить в дело. */
  forTask: string[]
  minutes: number
  image?: { url: string; credit: string; page: string }
  sources: { title: string; url: string; from: string }[]
  /** ai — пересказ ИИ по источникам; wiki — текст Википедии как есть. */
  by: 'ai' | 'wiki'
  liked?: boolean
  /** «Не то»: больше не показывать и не искать по этому делу. */
  hidden?: boolean
  /** Пункты уже добавлены в дело. */
  added?: boolean
  /** Выжимка подсказки: что важно, как сделать, частые ошибки, для вашего дела. */
  sections?: { important: string; how: string; mistakes: string; forYou: string }
  /** Откуда собрано: домены источников и месяц самого свежего. */
  domains?: string[]
  month?: string
  read?: boolean
  /** Попытка без результата: ничего не нашлось. Не показывается, повтор не раньше чем через три дня. */
  empty?: boolean
}

/** Что уходило наружу: видно в листе «Что ушло в интернет». */
export interface Sent {
  at: string
  q: string
  to: string
}

export interface LearnPrefs {
  /** Статьи по моим делам. */
  on: boolean
  /** Статьи и по делам моих людей. */
  people: boolean
  /** Сколько новых статей в день. */
  perDay: number
}

export const LEARN_DEFAULT: LearnPrefs = { on: true, people: true, perDay: 5 }
export const PER_DAY_MAX = 10

/** Дела, где знания помогают решить лучше: выбор, покупка, договор, найм, поездка, здоровье, учёба, запуск. */
const WORTH = /(купить|выбрать|подобрать|сменить|поменять|заменить|договор|контракт|сделк|нанять|найм|собеседован|ваканси|ремонт|переезд|поездк|путешеств|отпуск|маршрут|врач|лечени|анализ|здоров|диет|питани|трениров|спорт|урок|экзамен|егэ|огэ|учёб|учеб|курс|обучени|запуск|разработ|открыть|бизнес|маркетинг|продаж|реклам|переговор|инвест|вклад|кредит|ипотек|страхов|налог|бюджет|финанс|стратеги|план|исследова|рынок|рынк|конкурент|клиент|команд|сотрудник|производств|поставщик|закупк|склад|логистик|сайт|приложени|дизайн|презентац|свадьб|праздник|день рождени|юбилей|подар|ребён|ребен|детск|сад|огород|машин|авто|шин|резин|квартир|дом(?![а-яё])|дача|кухн|мебел|техник|ноутбук|телефон|стул|кресл)/i

/** То, где читать нечего: звонки, забрать, отвезти, оплатить, напомнить. */
const SKIP = /^(позвонить|набрать|забрать|отвезти|привезти|встретить|оплатить|заплатить|перевести деньги|напомнить|написать|ответить|отправить|переслать|скинуть|сходить за|вынести|помыть|убрать|погладить)(?![а-яё])/i

export function worthLearning(title: string): boolean {
  const t = title.trim()
  if (t.length < 6 || SKIP.test(t)) return false
  return WORTH.test(t)
}

const VERBS = /^(купить|выбрать|подобрать|сменить|поменять|заменить|сделать|провести|подготовить|подготовиться\s+к|разработать|организовать|запустить|проверить|заказать|нанять|найти|составить|изучить|разобраться\s+с|спланировать|открыть|улучшить|придумать|начать|записаться\s+(?:к|на))\s+/i
/** Кому и когда: это личное и для поиска не нужно. */
const TAILS = /\s+(сыну|дочке|дочери|дочь|сыну|ребёнку|ребенку|детям|жене|мужу|маме|папе|бабушке|дедушке|брату|сестре|себе|домой|в офис|на работу|к\s+(?:понедельнику|вторнику|среде|четвергу|пятнице|субботе|воскресенью|утру|вечеру|обеду|концу\s+\S+|\d+\S*)|до\s+(?:понедельника|вторника|среды|четверга|пятницы|субботы|воскресенья|утра|вечера|обеда|конца\s+\S+|\d+\S*)|сегодня|завтра|послезавтра|на этой неделе|на следующей неделе|в понедельник|во вторник|в среду|в четверг|в пятницу|в субботу|в воскресенье)(?![а-яё])/gi

/**
 * Тема для поиска без личного: имена людей из записной книжки, числа с валютой, телефоны, почта,
 * ссылки, названия в кавычках («ООО Ромашка») и «кому/когда» убираются. Наружу уходит только она.
 */
export function topicOf(title: string, names: string[] = []): string {
  let s = ` ${title} `
  s = s.replace(/https?:\/\/\S+/g, ' ').replace(/\S+@\S+/g, ' ')
  s = s.replace(/\+?\d[\d\s()-]{7,}\d/g, ' ')
  s = s.replace(/\d[\d\s.,]*(?:\s*(₽|руб[а-яё.]*|\$|€|usd|eur|тыс[а-яё.]*|млн|k(?![a-z])|к(?![а-яё])|лир[а-яё]*|tl(?![a-z])|aed|дирх[а-яё]*))+/gi, ' ')
  s = s.replace(/[«"“][^»"”]{1,60}[»"”]/g, ' ')
  s = s.replace(/(^|\s)(ооо|оао|зао|ип|llc|ltd|inc|gmbh)\s+\S+/gi, ' ')
  for (const n of names) {
    const w = n.trim()
    if (w.length < 2) continue
    const stem = w.length > 4 ? w.slice(0, -1) : w
    s = s.replace(new RegExp(`(^|[\\s,:;.!?])${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[а-яёa-z]*`, 'gi'), '$1')
  }
  // Предлоги, от которых после чистки ничего не осталось: «договор с на» → «договор»
  for (let k = 0; k < 3; k++) s = s.replace(/(^|\s)(с|со|на|для|у|в|во|к|о|об|от|по|за)(?=\s+(с|со|на|для|у|в|во|к|о|об|от|по|за)(\s|$)|\s*[,.;:!?]*\s*$)/gi, ' ')
  s = s.replace(/^[\s,:;.!?-]+/, ' ').replace(/\s+/g, ' ').trim()
  s = s.replace(VERBS, '')
  s = s.replace(TAILS, '')
  return s.replace(/[,:;.!?-]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 80)
}

/** Имена людей в любом виде, в каком их могут упомянуть: полное, первое, как называть. */
export function namesOf(d: Pick<Data, 'people' | 'settings'>): string[] {
  const out = new Set<string>()
  for (const p of d.people) {
    for (const part of p.name.split(/\s+/)) if (part.length > 1) out.add(part)
    if (p.callName) out.add(p.callName)
  }
  if (d.settings.userName) for (const part of d.settings.userName.split(/\s+/)) if (part.length > 1) out.add(part)
  return [...out]
}

export interface Candidate {
  key: string
  title: string
  topic: string
  taskId?: string
  goalId?: string
  /** Дело человека, а не ваше. */
  theirs: boolean
}

/**
 * Дела в работе, по которым стоит статья. Проект идёт одним кандидатом (не каждый его шаг).
 * Порядок: проекты и дела со сроком поближе — раньше.
 */
export function candidates(d: Pick<Data, 'tasks' | 'goals' | 'people' | 'settings'>, prefs: LearnPrefs, now = new Date()): Candidate[] {
  if (!prefs.on) return []
  const names = namesOf(d)
  const out: (Candidate & { rank: number })[] = []
  const openGoal = (g: Goal) => d.tasks.some((t) => t.goalId === g.id && t.status !== 'done')
  for (const g of d.goals) {
    if (!openGoal(g)) continue
    const topic = topicOf(g.title, names)
    if (topic.length < 3) continue
    out.push({ key: `goal:${g.id}`, title: g.title, topic, goalId: g.id, theirs: false, rank: 0 })
  }
  for (const t of d.tasks) {
    if (t.status === 'done' || t.goalId || !worthLearning(t.title)) continue
    const theirs = !!t.assigneeId
    if (theirs && !prefs.people) continue
    const topic = topicOf(t.title, names)
    if (topic.length < 3) continue
    const due = t.due ? new Date(t.due).getTime() - now.getTime() : Infinity
    out.push({ key: `task:${t.id}`, title: t.title, topic, taskId: t.id, theirs, rank: due < 0 ? 1 : due < 7 * 864e5 ? 1 : 2 })
  }
  return out.sort((a, b) => a.rank - b.rank).map((c): Candidate => ({ key: c.key, title: c.title, topic: c.topic, taskId: c.taskId, goalId: c.goalId, theirs: c.theirs }))
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** Сколько статей уже сделано сегодня. */
export const madeToday = (list: Article[], now = new Date()) => list.filter((a) => !a.empty && dayKey(new Date(a.at)) === dayKey(now)).length

/** Сколько статей можно догрузить по одному делу за сутки, когда человек сам листает дальше. */
export const MORE_PER_TASK = 3

/**
 * Следующее дело, по которому нужна статья.
 * Сам (фоном): дело без статьи совсем или со статьёй старше трёх дней, не больше perDay в день.
 * more — человек долистал до конца или потянул вниз: дневного лимита нет, по делу можно ещё статью
 * на другой вопрос, но не больше MORE_PER_TASK попыток за сутки; меньше попыток — раньше.
 */
export function nextCandidate(cands: Candidate[], list: Article[], prefs: LearnPrefs, now = new Date(), more = false): Candidate | null {
  if (!more && madeToday(list, now) >= prefs.perDay) return null
  const last = new Map<string, Article>()
  for (const a of list) {
    const was = last.get(a.key)
    if (!was || was.at < a.at) last.set(a.key, a)
  }
  const blocked = new Set(list.filter((a) => a.hidden && !a.empty).map((a) => a.key))
  for (const c of cands) {
    if (blocked.has(c.key)) continue
    const a = last.get(c.key)
    if (!a) return c
  }
  for (const c of cands) {
    if (blocked.has(c.key)) continue
    const a = last.get(c.key)!
    const age = now.getTime() - new Date(a.at).getTime()
    if (age > 3 * 864e5) return c
  }
  if (!more) return null
  const day = now.getTime() - 864e5
  const tries = (key: string) => list.filter((a) => a.key === key && new Date(a.at).getTime() > day).length
  let best: Candidate | null = null
  let bestN = MORE_PER_TASK
  for (const c of cands) {
    if (blocked.has(c.key)) continue
    const n = tries(c.key)
    if (n < bestN) { best = c; bestN = n }
  }
  return best
}

/** Вопросы, на которые по этому делу уже были статьи: следующая статья берёт другой. */
export const askedFor = (list: Article[], key: string) => list.filter((a) => a.key === key && !a.empty && a.question).map((a) => a.question!)

/** Статьи для ленты: только по делам, которые ещё в работе, новые сверху, не больше limit. */
export function shownArticles(list: Article[], d: Pick<Data, 'tasks' | 'goals'>, limit = 40): Article[] {
  const live = (key: string) => {
    const [kind, id] = key.split(':')
    if (kind === 'task') return d.tasks.some((t) => t.id === id && t.status !== 'done')
    return d.goals.some((g) => g.id === id) && d.tasks.some((t) => t.goalId === id && t.status !== 'done')
  }
  // Подсказка живёт неделю и уходит, когда дело закрыто
  const week = Date.now() - 7 * 864e5
  return list.filter((a) => !a.hidden && !a.empty && live(a.key) && new Date(a.at).getTime() >= week).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
}

/** Минуты чтения: 180 слов в минуту, от 1 до 8. */
export function minutesOf(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.min(8, Math.round(words / 180)))
}

/** Текст Википедии как статья без ИИ: заголовок, первое предложение — подводка, абзацы по 2–3 предложения. */
export function fromWiki(text: string): { lead: string; paras: string[] } {
  const sents = text.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]+(\s|$)/g)?.map((x) => x.trim()) ?? [text]
  const lead = sents[0] ?? ''
  const rest = sents.slice(1)
  const paras: string[] = []
  for (let i = 0; i < rest.length && paras.length < 8; i += 3) paras.push(rest.slice(i, i + 3).join(' '))
  return { lead, paras }
}
