// «Подсказки от ассистента»: по делам в работе ассистент ищет свежие источники (Gemini с поиском Google,
// не больше 5 в день; иначе Википедия и научные работы OpenAlex), отбрасывает лишнее и пишет свою выжимку
// одного вида: ответ-заголовок, суть, 3 шага «В дело», цифра. Код проверяет, что каждая цифра есть в источниках.
// Наружу уходит только тема без личного (core/learn.ts topicOf); всё отправленное записывается.
// Статьи и настройки лежат на этом устройстве, в общие данные не попадают.

import { create } from 'zustand'
import { useStore } from '../../store'
import { uid } from '../../lib/format'
import { askedFor, candidates, LEARN_DEFAULT, minutesOf, nextCandidate, type Article, type Candidate, type LearnPrefs, type Sent } from '../../core/learn'
import { askJson, brainReady } from './engine'
import { cloudReady, freshSources, providerOf, useCloud } from './cloud'
import { quotaOk } from './quota'
import { useWork } from './enhance'
import { science, sourcesBlock, wiki, type Source } from './web'

const KEY = 'delegio:learn'
/** Версия отбора статей: старые статьи прежнего отбора не показываем. */
const VERSION = 3
const KEEP = 120
const SENT_KEEP = 200

interface Saved { list: Article[]; sent: Sent[]; prefs: LearnPrefs; v?: number }

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    return { list: raw?.v === VERSION ? raw.list ?? [] : (raw?.list ?? []).filter((a) => a.empty), sent: raw?.sent ?? [], prefs: { ...LEARN_DEFAULT, ...raw?.prefs } }
  } catch {
    return { list: [], sent: [], prefs: { ...LEARN_DEFAULT } }
  }
}

export interface LearnState extends Saved {
  /** По какому делу сейчас ищется статья. */
  busy: string | null
}

export const useLearn = create<LearnState>(() => ({ ...load(), busy: null }))

function save() {
  const { list, sent, prefs } = useLearn.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, list: list.slice(-KEEP), sent: sent.slice(-SENT_KEEP), prefs })) } catch { /* место кончилось: статьи не главное */ }
}

export function setLearnPrefs(p: Partial<LearnPrefs>) {
  useLearn.setState((s) => ({ prefs: { ...s.prefs, ...p } }))
  save()
}

export function patchArticle(id: string, p: Partial<Article>) {
  useLearn.setState((s) => ({ list: s.list.map((a) => (a.id === id ? { ...a, ...p } : a)) }))
  save()
}

function logSent(q: string, to: string) {
  useLearn.setState((s) => ({ sent: [...s.sent, { at: new Date().toISOString(), q, to }] }))
}

/** Куда уйдёт текст для пересказа: облако на ключе (его видно в листе) или модель на устройстве. */
function aiWhere(): string | null {
  if (!cloudReady()) return null
  const p = useCloud.getState().prefs
  return `ИИ: ${providerOf(p)?.label ?? 'облако'} на вашем ключе`
}

/** Шаг 1: стоит ли статья этого дела и какой главный практический вопрос. */
interface Plan { worth: boolean; question: string; ru: string[]; en: string }

const P_SCHEMA = {
  type: 'object',
  properties: {
    worth: { type: 'boolean' },
    question: { type: 'string' },
    ru: { type: 'array', items: { type: 'string' } },
    en: { type: 'string' },
  },
  required: ['worth', 'question', 'ru', 'en'],
}

const PLAN_SYSTEM = `Ты подбираешь подсказки к делам человека. Подсказка нужна, только если знания реально помогут сделать это дело лучше: выбрать, проверить, не ошибиться, сэкономить.
worth=false для рутины и того, где читать нечего: отчёт, звонок, встреча, покупка продуктов, уборка, «проверить договор» без сути, общие слова. Сомневаешься — false.
question: главный практический вопрос, на который человеку нужен ответ сейчас, конкретно: «Шипы или фрикционные шины для города с оттепелями?», «Какие пункты договора поставки защищают покупателя?». Не «Что такое шины».
ru: 1–3 запроса для поиска в русской Википедии — названия статей, где есть ответ (существительные, 1–4 слова): «Зимние шины», «Шипованная шина».
en: запрос по-английски для поиска научных исследований по этому вопросу (3–6 слов) или пусто, если наука тут не поможет.`

const KEEP_SCHEMA = { type: 'object', properties: { keep: { type: 'array', items: { type: 'number' } } }, required: ['keep'] }

interface Draft {
  title: string; lead: string; todo: string[]; fact?: { big: string; text: string }
  important: string; how: string; mistakes: string; forYou: string; useful: number
}

const A_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    lead: { type: 'string' },
    todo: { type: 'array', items: { type: 'string' } },
    fact: { type: 'object', properties: { big: { type: 'string' }, text: { type: 'string' } } },
    important: { type: 'string' },
    how: { type: 'string' },
    mistakes: { type: 'string' },
    forYou: { type: 'string' },
    useful: { type: 'number' },
  },
  required: ['title', 'lead', 'todo', 'important', 'how', 'mistakes', 'forYou', 'useful'],
}

const HINT_SYSTEM = `Ты эксперт и пишешь подсказку для человека, который сейчас делает это дело. Подсказка отвечает на его практический вопрос своими словами, а не пересказывает энциклопедию.
Правила:
- title: ответ на вопрос, до 80 знаков. Без кликбейта.
- lead: одна фраза — суть ответа.
- todo: ровно 3 шага в этом деле, каждый начинается с глагола: «Проверить дату выпуска на боковине».
- fact: одна цифра из фактов источников крупно (big до 10 знаков) и пояснение в одну строку. Нет цифры — не заполняй.
- important, how, mistakes: по 2–3 коротких предложения — что важно, как сделать, частые ошибки.
- forYou: 1–2 предложения именно про это дело.
- Пиши своими словами по минимум двум источникам, цитаты не длиннее 15 слов. Каждая цифра — только из источников. Ни брендов, ни цен, ни моделей, которых нет в источниках. Ссылок и адресов сайтов не пиши.
- useful: честно от 0 до 10, насколько это поможет именно в этом деле. Нечего сказать по делу — меньше 5.
- По-русски.`

const MIN_USEFUL = 7

export function readDraft(r: Draft | null): Draft | null {
  if (!r || typeof r.title !== 'string' || !Array.isArray(r.todo)) return null
  const title = r.title.trim()
  if (title.length < 8 || title.length > 80) return null
  const todo = r.todo.filter((x) => typeof x === 'string' && x.trim().length > 4).map((x) => x.trim().replace(/\.$/, ''))
  if (todo.length < 3) return null
  const str = (x: unknown, n: number) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
  const fact = r.fact && typeof r.fact.big === 'string' && r.fact.big.trim() && r.fact.big.length <= 14 && typeof r.fact.text === 'string' && r.fact.text.trim() ? { big: r.fact.big.trim(), text: r.fact.text.trim() } : undefined
  const useful = Number(r.useful)
  const d: Draft = { title, lead: str(r.lead, 240), todo: todo.slice(0, 3), fact, important: str(r.important, 500), how: str(r.how, 500), mistakes: str(r.mistakes, 500), forYou: str(r.forYou, 300), useful: Number.isFinite(useful) ? useful : 0 }
  if (!d.important || !d.how) return null
  return d
}

/** Каждая цифра подсказки должна встречаться в источниках (кроме годов источников и цифр из названия дела). */
export function numbersOk(d: Draft, facts: string, allow = ''): boolean {
  const norm = (x: string) => x.replace(',', '.')
  const nums = (x: string) => (x.match(/\d+(?:[.,]\d+)?/g) ?? []).map(norm)
  const known = new Set([...nums(facts), ...nums(allow)])
  const text = [d.title, d.lead, ...d.todo, d.fact?.big ?? '', d.fact?.text ?? '', d.important, d.how, d.mistakes, d.forYou].join(' ')
  return nums(text).every((n) => known.has(n) || /^(1|2|3)$/.test(n))
}

/** Как дело выглядит для статьи: тема без личного и кто делает. Имён и сумм тут нет. */
function brief(c: Candidate, asked: string[] = []): string {
  const lines = [`Дело: ${c.topic}`]
  lines.push(c.goalId ? 'Это проект из нескольких шагов.' : c.theirs ? 'Делает сотрудник или близкий человек, читатель ставит задачу и принимает результат.' : 'Читатель делает сам.')
  if (asked.length) lines.push(`Статьи на эти вопросы уже были: ${asked.map((q) => `«${q}»`).join('; ')}. Возьми другой важный вопрос по этому делу, не похожий на них. Другого стоящего вопроса нет — worth=false.`)
  return lines.join('\n')
}

const same = (a: string, b: string) => {
  const w = (x: string) => new Set(x.toLowerCase().replace(/[^а-яёa-z0-9 ]/g, ' ').split(/\s+/).filter((t) => t.length > 3).map((t) => t.slice(0, 4)))
  const x = w(a), y = w(b)
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase()
  let n = 0
  for (const t of x) if (y.has(t)) n++
  return n / Math.min(x.size, y.size) >= 0.7
}

/**
 * Собрать одну статью по делу. null — статья этому делу не нужна или ничего достойного не нашлось.
 * Лучше ничего не показать, чем мусор: без ИИ статей нет, ИИ сначала решает, нужна ли статья,
 * потом отбрасывает источники не по делу, а готовую статью оценивает сам и слабую не показывает.
 */
export async function makeArticle(c: Candidate, asked: string[] = []): Promise<Article | null> {
  if (!brainReady()) return null
  const where = aiWhere()
  // 1. Нужна ли статья и какой главный вопрос
  if (where) logSent(c.topic, where)
  const plan = await askJson<Plan>(PLAN_SYSTEM, brief(c, asked), P_SCHEMA, { maxTokens: 260, fast: true, background: true, use: 'hint', avoid: ['gemini'] }).catch(() => null)
  if (!plan || plan.worth !== true || typeof plan.question !== 'string' || plan.question.trim().length < 8) return null
  const question = plan.question.trim().slice(0, 200)
  if (asked.some((q) => same(q, question))) return null
  const ru = (Array.isArray(plan.ru) ? plan.ru : []).filter((x) => typeof x === 'string' && x.trim().length > 2).map((x) => x.trim().slice(0, 60)).slice(0, 3)
  const en = typeof plan.en === 'string' ? plan.en.trim().slice(0, 80) : ''
  // 2. Источники: свежий поиск Google через Gemini (если квота не нужна значкам), иначе Википедия и научные работы
  let fresh: { title: string; domain: string; date?: string; facts: string[] }[] = []
  if (quotaOk('search')) {
    logSent(question, 'Gemini с поиском Google')
    fresh = await freshSources(question).catch(() => [])
  }
  let sources: Source[] = fresh.map((x) => ({ title: x.title || x.domain, url: `https://${x.domain}`, text: x.facts.join(' '), from: 'science' as const }))
  const dates = new Map(fresh.map((x) => [`https://${x.domain}`, x.date]))
  if (sources.length < 2) {
    for (const q of ru) logSent(q, 'Википедия')
    if (en) logSent(en, 'OpenAlex, научные работы')
    const [pages, sci] = await Promise.all([
      Promise.all(ru.map((q) => wiki(q, 'ru', 1, 1400).catch(() => [] as Source[]))).then((x) => x.flat()),
      en ? science(en, 3).catch(() => [] as Source[]) : Promise.resolve([] as Source[]),
    ])
    sources = [...sources, ...pages, ...sci]
  }
  const seen = new Set<string>()
  sources = sources.filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true))).slice(0, 6)
  // 3. Отбор: оставляем только то, что помогает ответить на вопрос
  if (sources.length) {
    if (where) logSent(`${question} + заголовки и начала найденных источников`, where)
    const list = sources.map((x, i) => `[${i + 1}] ${x.title}: ${x.text.slice(0, 300)}`).join('\n')
    const r = await askJson<{ keep: number[] }>(
      'Оставь только источники, которые прямо помогают ответить на практический вопрос. Общие определения, история понятия, другие значения слова, не та тема — выкинь. Верни номера подходящих. Ни один не подходит — пустой список.',
      `Вопрос: ${question}\nИсточники:\n${list}`, KEEP_SCHEMA, { maxTokens: 80, fast: true, background: true, use: 'hint', avoid: ['gemini'] },
    ).catch(() => null)
    const keep = new Set((r?.keep ?? []).filter((n) => Number.isInteger(n)).map((n) => n - 1))
    sources = sources.filter((_, i) => keep.has(i))
  }
  // 4. Своя выжимка; слабую или с цифрой не из источников не показываем
  if (where) logSent(`${question} + текст подходящих источников`, where)
  const user = [brief(c), `Главный вопрос: ${question}`, sources.length ? `Источники:\n${sourcesBlock(sources, 3600)}` : 'Подходящих источников не нашлось: пиши только то, в чём уверен как эксперт, без цифр и названий.'].join('\n')
  const d = readDraft(await askJson<Draft>(HINT_SYSTEM, user, A_SCHEMA, { maxTokens: 1400, quick: true, timeoutMs: 120000, background: true, use: 'hint', avoid: ['gemini'] }).catch(() => null))
  if (!d) return null
  const factsText = sources.map((x) => x.text).join(' ')
  const noDigits = !/\d/.test([d.title, d.lead, ...d.todo, d.important, d.how, d.mistakes, d.forYou, d.fact?.big ?? ''].join(' '))
  if (sources.length < 2 && !(noDigits && d.useful >= 8)) return null
  if (d.useful < MIN_USEFUL) return null
  if (!numbersOk(d, factsText, c.topic + ' ' + [...dates.values()].join(' '))) return null
  const domains = [...new Set(sources.map((x) => { try { return new URL(x.url).hostname.replace(/^www\./, '') } catch { return '' } }).filter(Boolean))].slice(0, 4)
  const month = [...dates.values()].filter((x): x is string => !!x).sort().at(-1)
  const paras = [d.important, d.how, d.mistakes].filter(Boolean)
  return {
    id: uid(), key: c.key, at: new Date().toISOString(), topic: c.topic, question,
    sources: sources.map((x) => ({ title: x.title, url: x.url, from: x.from })),
    title: d.title, lead: d.lead, paras, fact: d.fact, forTask: d.todo,
    sections: { important: d.important, how: d.how, mistakes: d.mistakes, forYou: d.forYou },
    domains, month,
    minutes: minutesOf([d.lead, ...paras, d.forYou].join(' ')), by: 'ai',
  }
}

let running = false

/** Как прошла попытка: новая статья, ничего достойного, искать больше не по чему, уже ищется или нельзя. */
export type TickResult = 'made' | 'none' | 'done' | 'busy' | 'off'

async function tick(now: Date, more: boolean): Promise<TickResult> {
  const st = useLearn.getState()
  if (!st.prefs.on || !brainReady()) return 'off'
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'off'
  if (running || useWork.getState().taskId) return 'busy'
  const c = nextCandidate(candidates(useStore.getState(), st.prefs, now), st.list, st.prefs, now, more)
  if (!c) return 'done'
  running = true
  useLearn.setState({ busy: c.key })
  try {
    const a = await makeArticle(c, askedFor(st.list, c.key))
    // Не нашлось: запомним пустую попытку, чтобы не спрашивать снова и снова
    const item: Article = a ?? { id: uid(), key: c.key, at: new Date().toISOString(), topic: c.topic, title: '', lead: '', paras: [], forTask: [], minutes: 0, sources: [], by: 'wiki', empty: true }
    useLearn.setState((s) => ({ list: [...s.list, item] }))
    return a ? 'made' : 'none'
  } finally {
    running = false
    useLearn.setState({ busy: null })
    save()
  }
}

/** Фоном: если сегодня ещё можно, найти статью для следующего дела. Одна за раз и не во время работы ассистента. */
export async function learnTick(now = new Date()): Promise<boolean> {
  return (await tick(now, false)) === 'made'
}

/**
 * Человек долистал до конца или потянул вниз: найти ещё статью сейчас, без дневного лимита.
 * Пробует несколько дел подряд, пока одна статья не пройдёт отбор. Мусор так же не показывается.
 */
export async function learnMore(tries = 3): Promise<TickResult> {
  let r: TickResult = 'none'
  for (let i = 0; i < tries; i++) {
    r = await tick(new Date(), true)
    if (r !== 'none') return r
  }
  return r
}

/** «В дело»: пункты статьи добавляются в дело (или в первый открытый шаг проекта). */
export function addToTask(a: Article): number {
  const s = useStore.getState()
  const [kind, id] = a.key.split(':')
  const taskId = kind === 'task' ? id : s.tasks.find((t) => t.goalId === id && t.status !== 'done')?.id
  if (!taskId || !a.forTask.length) return 0
  const t = s.tasks.find((x) => x.id === taskId)
  const had = new Set((t?.checklist ?? []).map((c) => c.text.toLowerCase()))
  let n = 0
  for (const x of a.forTask) if (!had.has(x.toLowerCase())) { s.addCheck(taskId, x); n++ }
  patchArticle(a.id, { added: true })
  return n
}
