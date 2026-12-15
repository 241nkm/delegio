// Статьи для ленты «Знания»: по делам в работе ассистент находит материал (Википедия, научные
// работы OpenAlex), берёт фото с Wikimedia Commons с автором и лицензией. ИИ решает, нужна ли делу
// статья, отбрасывает источники не по делу и пишет ответ на главный практический вопрос. Без ИИ статей нет.
// Наружу уходит только тема без личного (core/learn.ts topicOf); всё отправленное записывается.
// Статьи и настройки лежат на этом устройстве, в общие данные не попадают.

import { create } from 'zustand'
import { useStore } from '../../store'
import { uid } from '../../lib/format'
import { askedFor, candidates, LEARN_DEFAULT, minutesOf, nextCandidate, type Article, type Candidate, type LearnPrefs, type Sent } from '../../core/learn'
import { askJson, brainReady } from './engine'
import { cloudReady, providerOf, useCloud } from './cloud'
import { useWork } from './enhance'
import { commonsPhoto, science, sourcesBlock, wiki, wikiPage, type Source } from './web'

const KEY = 'delegio:learn'
/** Версия отбора статей: старые статьи прежнего отбора не показываем. */
const VERSION = 2
const KEEP = 120
const SENT_KEEP = 200

interface Saved { list: Article[]; sent: Sent[]; prefs: LearnPrefs; v?: number }

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    return { list: raw?.v === VERSION ? raw.list ?? [] : [], sent: raw?.sent ?? [], prefs: { ...LEARN_DEFAULT, ...raw?.prefs } }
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

const PLAN_SYSTEM = `Ты подбираешь экспертные статьи к делам человека. Статья нужна, только если знания реально помогут сделать это дело лучше: выбрать, проверить, не ошибиться, сэкономить.
worth=false для рутины и того, где читать нечего: отчёт, звонок, встреча, покупка продуктов, уборка, «проверить договор» без сути, общие слова. Сомневаешься — false.
question: главный практический вопрос, на который человеку нужен ответ сейчас, конкретно: «Шипы или фрикционные шины для города с оттепелями?», «Какие пункты договора поставки защищают покупателя?». Не «Что такое шины».
ru: 1–3 запроса для поиска в русской Википедии — названия статей, где есть ответ (существительные, 1–4 слова): «Зимние шины», «Шипованная шина».
en: запрос по-английски для поиска научных исследований по этому вопросу (3–6 слов) или пусто, если наука тут не поможет.`

const KEEP_SCHEMA = { type: 'object', properties: { keep: { type: 'array', items: { type: 'number' } } }, required: ['keep'] }

interface Draft { title: string; lead: string; paras: string[]; fact?: { big: string; text: string }; forTask: string[]; useful: number }

const A_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    lead: { type: 'string' },
    paras: { type: 'array', items: { type: 'string' } },
    fact: { type: 'object', properties: { big: { type: 'string' }, text: { type: 'string' } } },
    forTask: { type: 'array', items: { type: 'string' } },
    useful: { type: 'number' },
  },
  required: ['title', 'lead', 'paras', 'forTask', 'useful'],
}

const ARTICLE_SYSTEM = `Ты эксперт и пишешь короткую статью для ленты в приложении дел. Читатель сейчас делает это дело и хочет решить его лучше. Статья отвечает на его практический вопрос, а не пересказывает энциклопедию.
Правила:
- Ответ на вопрос — в заголовке или первых строках. Заголовок до 90 знаков, цепляет: ответ, вопрос или неожиданный факт. Без кликбейта.
- lead: 1–2 предложения — суть ответа.
- paras: 3–5 абзацев по 2–3 коротких предложения: как выбрать или сделать, на что смотреть, частые ошибки. Простыми словами, по одной мысли на абзац, без истории понятия и определений.
- Цифры, названия, исследования — только из источников, с номером [1]. Общие экспертные советы можно и без источника, но без выдуманных цифр, брендов и цен.
- fact: одна цифра из источников крупно (big до 10 знаков) и пояснение в одну строку. Нет цифры в источниках — не заполняй.
- forTask: 2–3 конкретных шага в этом деле, начиная с глагола: «Проверить дату выпуска на боковине».
- useful: честно от 0 до 10, насколько статья поможет именно в этом деле. Если источники не про то и сказать по делу нечего — ставь меньше 5.
- По-русски.`

const MIN_USEFUL = 7

function readDraft(r: Draft | null): Draft | null {
  if (!r || typeof r.title !== 'string' || !Array.isArray(r.paras)) return null
  const paras = r.paras.filter((x) => typeof x === 'string' && x.trim().length > 20).map((x) => x.trim()).slice(0, 6)
  if (paras.length < 2 || r.title.trim().length < 8) return null
  const forTask = (Array.isArray(r.forTask) ? r.forTask : []).filter((x) => typeof x === 'string' && x.trim().length > 4).map((x) => x.trim().replace(/\.$/, '')).slice(0, 3)
  if (forTask.length < 1) return null
  const fact = r.fact && typeof r.fact.big === 'string' && r.fact.big.trim() && r.fact.big.length <= 14 && typeof r.fact.text === 'string' && r.fact.text.trim() ? { big: r.fact.big.trim(), text: r.fact.text.trim() } : undefined
  const useful = Number(r.useful)
  return { title: r.title.trim().slice(0, 120), lead: (r.lead ?? '').trim().slice(0, 300), paras, fact, forTask, useful: Number.isFinite(useful) ? useful : 0 }
}

async function photoFor(file?: string): Promise<Article['image']> {
  if (!file) return undefined
  return (await commonsPhoto(file).catch(() => null)) ?? undefined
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
  const plan = await askJson<Plan>(PLAN_SYSTEM, brief(c, asked), P_SCHEMA, { maxTokens: 260, heavy: true, background: true }).catch(() => null)
  if (!plan || plan.worth !== true || typeof plan.question !== 'string' || plan.question.trim().length < 8) return null
  const question = plan.question.trim().slice(0, 200)
  if (asked.some((q) => same(q, question))) return null
  const ru = (Array.isArray(plan.ru) ? plan.ru : []).filter((x) => typeof x === 'string' && x.trim().length > 2).map((x) => x.trim().slice(0, 60)).slice(0, 3)
  const en = typeof plan.en === 'string' ? plan.en.trim().slice(0, 80) : ''
  // 2. Источники: статьи Википедии по названиям и научные работы
  for (const q of ru) logSent(q, 'Википедия')
  if (en) logSent(en, 'OpenAlex, научные работы')
  const [pages, sci] = await Promise.all([
    Promise.all(ru.map((q) => wiki(q, 'ru', 1, 1400).catch(() => [] as Source[]))).then((x) => x.flat()),
    en ? science(en, 3).catch(() => [] as Source[]) : Promise.resolve([] as Source[]),
  ])
  const seen = new Set<string>()
  let sources = [...pages, ...sci].filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true))).slice(0, 6)
  // 3. Отбор: оставляем только то, что помогает ответить на вопрос
  if (sources.length) {
    if (where) logSent(`${question} + заголовки и начала найденных источников`, where)
    const list = sources.map((x, i) => `[${i + 1}] ${x.title}: ${x.text.slice(0, 300)}`).join('\n')
    const r = await askJson<{ keep: number[] }>(
      'Оставь только источники, которые прямо помогают ответить на практический вопрос. Общие определения, история понятия, другие значения слова, не та тема — выкинь. Верни номера подходящих. Ни один не подходит — пустой список.',
      `Вопрос: ${question}\nИсточники:\n${list}`, KEEP_SCHEMA, { maxTokens: 80, fast: true, background: true },
    ).catch(() => null)
    const keep = new Set((r?.keep ?? []).filter((n) => Number.isInteger(n)).map((n) => n - 1))
    sources = sources.filter((_, i) => keep.has(i))
  }
  // 4. Статья по вопросу; слабую не показываем
  if (where) logSent(`${question} + текст подходящих источников`, where)
  const user = [brief(c), `Главный вопрос: ${question}`, sources.length ? `Источники:\n${sourcesBlock(sources, 3600)}` : 'Подходящих источников не нашлось: пиши только то, в чём уверен как эксперт, без цифр и названий.'].join('\n')
  const d = readDraft(await askJson<Draft>(ARTICLE_SYSTEM, user, A_SCHEMA, { maxTokens: 1400, heavy: true, quick: true, timeoutMs: 120000, background: true }).catch(() => null))
  if (!d || d.useful < MIN_USEFUL + (sources.length ? 0 : 1)) return null
  const wikiPick = sources.find((x) => x.from === 'wiki')
  const page = wikiPick ? await wikiPage(wikiPick.title).catch(() => null) : null
  const image = await photoFor(page?.image)
  return {
    id: uid(), key: c.key, at: new Date().toISOString(), topic: c.topic, question, image,
    sources: sources.map((x) => ({ title: x.title, url: x.url, from: x.from })),
    title: d.title, lead: d.lead, paras: d.paras, fact: d.fact, forTask: d.forTask, minutes: minutesOf([d.lead, ...d.paras].join(' ')), by: 'ai',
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
