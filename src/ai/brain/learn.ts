// Статьи для ленты «Знания»: по делам в работе ассистент находит материал (Википедия, научные
// работы OpenAlex), берёт фото с Wikimedia Commons с автором и лицензией и, если подключён ИИ,
// пересказывает найденное живым языком с выводом для вашего дела. Без ИИ — текст Википедии как есть.
// Наружу уходит только тема без личного (core/learn.ts topicOf); всё отправленное записывается.
// Статьи и настройки лежат на этом устройстве, в общие данные не попадают.

import { create } from 'zustand'
import { useStore } from '../../store'
import { uid } from '../../lib/format'
import { candidates, fromWiki, LEARN_DEFAULT, minutesOf, nextCandidate, type Article, type Candidate, type LearnPrefs, type Sent } from '../../core/learn'
import { askJson, brainReady } from './engine'
import { cloudReady, providerOf, useCloud } from './cloud'
import { useWork } from './enhance'
import { commonsPhoto, science, sourcesBlock, wiki, wikiPage, type Source } from './web'

const KEY = 'delegio:learn'
const KEEP = 60
const SENT_KEEP = 200

interface Saved { list: Article[]; sent: Sent[]; prefs: LearnPrefs }

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    return { list: raw?.list ?? [], sent: raw?.sent ?? [], prefs: { ...LEARN_DEFAULT, ...raw?.prefs } }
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
  try { localStorage.setItem(KEY, JSON.stringify({ list: list.slice(-KEEP), sent: sent.slice(-SENT_KEEP), prefs })) } catch { /* место кончилось: статьи не главное */ }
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

interface Queries { ru: string; en: string; angle: string }

const Q_SCHEMA = {
  type: 'object',
  properties: { ru: { type: 'string' }, en: { type: 'string' }, angle: { type: 'string' } },
  required: ['ru', 'en', 'angle'],
}

interface Draft { title: string; lead: string; paras: string[]; fact?: { big: string; text: string }; forTask: string[] }

const A_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    lead: { type: 'string' },
    paras: { type: 'array', items: { type: 'string' } },
    fact: { type: 'object', properties: { big: { type: 'string' }, text: { type: 'string' } } },
    forTask: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'lead', 'paras', 'forTask'],
}

const ARTICLE_SYSTEM = `Ты пишешь короткие научно-популярные статьи для ленты в приложении дел. Читатель сейчас делает дело на эту тему и листает ленту, пока ждёт.
Правила:
- Только факты из источников ниже. Ничего не выдумывай: ни цифр, ни названий, ни исследований. Где опираешься на источник, ставь его номер: [1].
- Заголовок цепляет: вопрос или неожиданный факт, до 90 знаков. Не кликбейт.
- lead: 1–2 предложения, о чём статья и почему это важно для дела.
- paras: 4–6 абзацев по 2–3 коротких предложения, простыми словами, интересно, по одной мысли на абзац.
- fact: одна цифра из источников крупно (big до 10 знаков, например «+7°» или «в 2 раза») и пояснение в одну строку. Если цифры в источниках нет — не заполняй.
- forTask: 2–3 конкретных пункта, что сделать в этом деле с учётом статьи, начиная с глагола: «Проверить дату выпуска на боковине».
- Пиши по-русски.`

function readDraft(r: Draft | null): Draft | null {
  if (!r || typeof r.title !== 'string' || !Array.isArray(r.paras)) return null
  const paras = r.paras.filter((x) => typeof x === 'string' && x.trim().length > 20).map((x) => x.trim()).slice(0, 7)
  if (paras.length < 2 || r.title.trim().length < 8) return null
  const forTask = (Array.isArray(r.forTask) ? r.forTask : []).filter((x) => typeof x === 'string' && x.trim().length > 4).map((x) => x.trim().replace(/\.$/, '')).slice(0, 3)
  const fact = r.fact && typeof r.fact.big === 'string' && r.fact.big.trim() && r.fact.big.length <= 14 && typeof r.fact.text === 'string' ? { big: r.fact.big.trim(), text: r.fact.text.trim() } : undefined
  return { title: r.title.trim().slice(0, 120), lead: (r.lead ?? '').trim().slice(0, 300), paras, fact, forTask }
}

async function photoFor(file?: string): Promise<Article['image']> {
  if (!file) return undefined
  return (await commonsPhoto(file).catch(() => null)) ?? undefined
}

/** Собрать одну статью по делу. null — не нашлось ничего достойного. */
export async function makeArticle(c: Candidate): Promise<Article | null> {
  const ai = brainReady()
  const where = aiWhere()
  // 1. Запросы: по-русски для Википедии, по-английски для научных работ. Без ИИ — тема как есть.
  let q: Queries = { ru: c.topic, en: '', angle: '' }
  if (ai) {
    if (where) logSent(c.topic, where)
    const r = await askJson<Queries>(
      'Человек делает дело на тему ниже. Дай: ru — короткий запрос для поиска статьи в русской Википедии (2–4 слова, существительные, без глаголов); en — запрос по-английски для поиска научных исследований (3–6 слов); angle — что полезнее всего знать сейчас, чтобы сделать дело лучше (одна фраза).',
      `Тема дела: ${c.topic}`, Q_SCHEMA, { maxTokens: 160, fast: true, background: true },
    ).catch(() => null)
    if (r && typeof r.ru === 'string' && r.ru.trim().length > 2) q = { ru: r.ru.trim().slice(0, 60), en: (r.en ?? '').trim().slice(0, 80), angle: (r.angle ?? '').trim().slice(0, 200) }
  }
  // 2. Источники
  logSent(q.ru, 'Википедия')
  const [page, sci] = await Promise.all([
    wikiPage(q.ru).catch(() => null),
    ai && q.en ? (logSent(q.en, 'OpenAlex, научные работы'), science(q.en).catch(() => [] as Source[])) : Promise.resolve([] as Source[]),
  ])
  const extra = page ? [] : await wiki(q.ru, 'ru', 2, 1200).catch(() => [] as Source[])
  const sources: Source[] = [...(page ? [page] : extra), ...sci]
  if (!sources.length) return null
  const image = await photoFor(page?.image)
  const base = { id: uid(), key: c.key, at: new Date().toISOString(), topic: c.topic, image, sources: sources.map((s) => ({ title: s.title, url: s.url, from: s.from })) }
  // 3. Пересказ ИИ по источникам
  if (ai) {
    if (where) logSent(`${c.topic} + текст найденных источников`, where)
    const user = [`Тема дела: ${c.topic}`, q.angle ? `Что важно сейчас: ${q.angle}` : '', `Источники:\n${sourcesBlock(sources, 3600)}`].filter(Boolean).join('\n')
    const d = readDraft(await askJson<Draft>(ARTICLE_SYSTEM, user, A_SCHEMA, { maxTokens: 1400, heavy: true, quick: true, timeoutMs: 120000, background: true }).catch(() => null))
    if (d) return { ...base, ...d, minutes: minutesOf([d.lead, ...d.paras].join(' ')), by: 'ai' }
  }
  // 4. Без ИИ: Википедия как есть, с указанием авторов
  if (!page) return null
  const w = fromWiki(page.text)
  if (w.paras.length < 1) return null
  return { ...base, title: page.title, lead: w.lead, paras: w.paras, forTask: [], minutes: minutesOf(page.text), by: 'wiki' }
}

let running = false

/** Если сегодня ещё можно, найти статью для следующего дела. Одна за раз и не во время работы ассистента. */
export async function learnTick(now = new Date()): Promise<boolean> {
  const st = useLearn.getState()
  if (running || !st.prefs.on || useWork.getState().taskId) return false
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  const c = nextCandidate(candidates(useStore.getState(), st.prefs, now), st.list, st.prefs, now)
  if (!c) return false
  running = true
  useLearn.setState({ busy: c.key })
  try {
    const a = await makeArticle(c)
    // Не нашлось: запомним пустую попытку, чтобы не спрашивать снова и снова
    const item: Article = a ?? { id: uid(), key: c.key, at: new Date().toISOString(), topic: c.topic, title: '', lead: '', paras: [], forTask: [], minutes: 0, sources: [], by: 'wiki', empty: true }
    useLearn.setState((s) => ({ list: [...s.list, item] }))
    return !!a
  } finally {
    running = false
    useLearn.setState({ busy: null })
    save()
  }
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
