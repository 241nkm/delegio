// Значок под каждое дело: ИИ рисует его сам, а не берёт из набора.
// Сразу после создания дела художник (сильная Gemini, затем OpenRouter, Mistral, любой другой ключ) рисует
// сценку 32×32 в двух вариантах, Gemini смотрит на оба и оставляет лучший. Фильтр (ai/glyph.ts) и проверка картинки
// отбрасывают плохое; одинаковые дела берут уже нарисованное из кэша, лимит не тратится.
// Наружу уходит только короткая тема дела без имён людей.

import { create } from 'zustand'
import { useStore } from '../../store'
import type { Goal, Task } from '../../types'
import { cleanGlyph, glyphProblem } from '../glyph'
import { canDraw, canSee, CloudError, drawAsk, lastDrawer } from './cloud'
import { parseJson } from './engine'

const CACHE_KEY = 'delegio:glyphs'
/** Когда дело в последний раз ставили в очередь: неудачу повторяем через 10 минут, а не никогда. */
const tried = new Map<string, number>()
const RETRY_MS = 10 * 60e3
const attempts = new Map<string, number>()
const pending = new Map<string, { id: string; kind: 'task' | 'goal'; topic: string; important: boolean; force?: boolean }>()
let timer: ReturnType<typeof setTimeout> | undefined
let started = false

export const DRAW_SYSTEM = `Ты рисуешь значок-сценку для одного дела в приложении дел. По значку сразу понятно, что это за дело.
Холст 32×32 (viewBox 0 0 32 32), отступ от края 2. Только линии: без fill, stroke, style, class — обводку задаёт приложение (чёрная, 1.6, скруглённые концы).
Разрешены path, circle, ellipse, rect, line, polyline, polygon. Без текста, букв, цифр, групп, градиентов.
Координаты — целые числа или .5.
Сценка из 6–14 фигур: ГЛАВНЫЙ ПРЕДМЕТ дела + КОНТЕКСТ (где или с чем) + ДЕЙСТВИЕ (инструмент, движение, результат).
Пример «заклеить плёнки на машину»: машина сбоку, рулон плёнки, ракель у двери.
Пример «проверить домашнее задание»: тетрадь в линейку, галочка, карандаш.
Пример «торт на день рождения»: торт в два яруса, свеча с огоньком, конфетти.
Образцы стиля:
1) машина и плёнка: <path d="M3 21h26v-4l-4-1-3-5H11l-4 5-4 1z"/><circle cx="9" cy="22" r="2.5"/><circle cx="23" cy="22" r="2.5"/><path d="M12 11v5M19 11v5"/><rect x="3" y="4" width="8" height="4" rx="2"/><path d="M11 6h6"/><path d="M22 4l5 3-1.5 2-5-3z"/>
2) тетрадь и галочка: <rect x="7" y="4" width="18" height="24" rx="2"/><path d="M11 10h10M11 14h10M11 18h6"/><path d="M17 22l2 2 4-5"/><path d="M5 26l6-6 2 2-6 6z"/>
3) книга с закладкой: <path d="M4 7c4-2 8-2 12 1 4-3 8-3 12-1v18c-4-2-8-2-12 1-4-3-8-3-12-1z"/><path d="M16 8v18"/><path d="M21 6v8l2-1.5 2 1.5V6"/><path d="M7 12h5M7 16h5M19 18h5"/>
Нарисуй ДВА разных варианта (a и b): другой ракурс или другая деталь.
Не повторяй то, что уже есть в списке «Уже есть».
Ответ JSON: {"what":"2–4 слова","a":"<фигуры>","b":"<фигуры>"} — только сами фигуры, без тега <svg>.`

// ───── Диагностика: сколько значков нарисовано и почему не вышло ─────
export type GlyphFail = 'long' | 'filter' | 'ink' | 'check' | 'limit' | 'empty' | 'net' | 'nokey'
export const FAIL_TEXT: Record<GlyphFail, string> = {
  long: 'рисунок слишком длинный', filter: 'в ответе нет фигур', ink: 'пустой или залитый рисунок', check: 'не похоже на дело',
  limit: 'кончился лимит ИИ', empty: 'ИИ не ответил', net: 'нет связи', nokey: 'нет ключа ИИ',
}
export interface GlyphStats { drawn: number; failed: number; last?: { reason: GlyphFail; at: string; model?: string } }
const STATS = 'delegio:glyphs:stats'
const loadStats = (): GlyphStats => { try { return { drawn: 0, failed: 0, ...JSON.parse(localStorage.getItem(STATS) || '{}') } } catch { return { drawn: 0, failed: 0 } } }
export const useGlyphStats = create<GlyphStats>(() => (typeof localStorage === 'undefined' ? { drawn: 0, failed: 0 } : loadStats()))
function note(ok: boolean, reason?: GlyphFail) {
  const cur = useGlyphStats.getState()
  const next: GlyphStats = ok ? { ...cur, drawn: cur.drawn + 1 } : { ...cur, failed: cur.failed + 1, last: { reason: reason ?? 'empty', at: new Date().toISOString(), model: lastDrawer || undefined } }
  useGlyphStats.setState(next)
  try { localStorage.setItem(STATS, JSON.stringify(next)) } catch { /* без счёта */ }
}
const failOf = (e: unknown): GlyphFail => e instanceof CloudError ? (e.kind === 'limit' || e.kind === 'nofree' ? 'limit' : e.kind === 'net' || e.kind === 'cors' ? 'net' : e.kind === 'auth' ? 'nokey' : 'empty') : 'empty'

type Cache = Record<string, { svg: string; at: number; what?: string }>
function loadCache(): Cache {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Cache } catch { return {} }
}
function saveCache(c: Cache) {
  const keys = Object.keys(c)
  if (keys.length > 300) for (const k of keys.sort((a, b) => c[a].at - c[b].at).slice(0, keys.length - 300)) delete c[k]
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)) } catch { /* место кончилось — без кэша */ }
}

/** Тема дела без имён людей и мелочей: «Попросить Дину сделать отчёт за ноябрь» → «попросить сделать отчёт за ноябрь». */
export function topicOfDeal(title: string, names: string[]): string {
  let s = ` ${title.toLowerCase()} `
  for (const n of names) {
    for (const w of n.toLowerCase().split(/\s+/).filter((x) => x.length > 2)) {
      const stem = w.length > 3 ? w.slice(0, -1) : w
      s = s.replace(new RegExp(`(^|[\\s,.:;!?«»"()])${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[а-яёa-z]{0,3}(?=$|[\\s,.:;!?«»"()])`, 'gi'), '$1')
    }
  }
  return s.replace(/[«»"“”!?]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

const cacheKey = (topic: string) => topic.replace(/^(напомнить|надо|нужно|не забыть)\s+/, '').replace(/[.,:;]/g, '').trim()

function names(): string[] {
  const s = useStore.getState()
  return s.people.flatMap((p) => [p.name, p.callName ?? '']).filter(Boolean)
}

/** Проверка картинки: значок не пустой, не залит сплошь и не вылезает за края. В среде без холста — пропускаем. */
export async function inkOk(svg: string): Promise<boolean> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return true
  try {
    const c = document.createElement('canvas')
    c.width = 64; c.height = 64
    const ctx = c.getContext('2d')
    if (!ctx) return true
    const img = new Image()
    const full = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${svg.replace(/currentColor/g, '#000')}</svg>`
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('svg')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(full)}` })
    ctx.drawImage(img, 0, 0, 64, 64)
    const d = ctx.getImageData(0, 0, 64, 64).data
    let ink = 0
    let edge = 0
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      if (d[(y * 64 + x) * 4 + 3] > 60) { ink++; if (x < 2 || y < 2 || x > 61 || y > 61) edge++ }
    }
    const share = ink / 4096
    return share > 0.03 && share < 0.45 && edge < 40
  } catch {
    return true
  }
}

/** Два варианта рядом в одной картинке 256×128 — художник смотрит и ставит оценки. */
async function pngPair(a: string, b: string): Promise<string | null> {
  try {
    const c = document.createElement('canvas')
    c.width = 256; c.height = 128
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#FFF'; ctx.fillRect(0, 0, 256, 128)
    for (const [i, svg] of [a, b].entries()) {
      const img = new Image()
      const full = `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 32 32" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${svg.replace(/currentColor/g, '#000')}</svg>`
      await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('svg')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(full)}` })
      ctx.drawImage(img, 8 + i * 128, 8)
    }
    return c.toDataURL('image/png').split(',')[1] ?? null
  } catch { return null }
}

/** Оценка двух вариантов глазами Gemini: насколько каждый узнаваемо про это дело, 1–10. */
async function score(a: string, b: string, topic: string): Promise<{ a: number; b: number } | null> {
  const image = await pngPair(a, b)
  if (!image) return null
  try {
    const raw = await drawAsk({ system: 'Ты проверяешь значки приложения дел. Посмотри на картинку.', user: `Дело: «${topic}». Слева значок A, справа B. Насколько каждый узнаваемо про это дело, от 1 до 10. Ответ JSON {"a":n,"b":n}`, json: true, maxTokens: 80, timeoutMs: 30000, fast: true, image, use: 'see' })
    const j = parseJson<{ a?: number; b?: number }>(raw)
    return j && typeof j.a === 'number' && typeof j.b === 'number' ? { a: j.a, b: j.b } : null
  } catch { return null }
}

function apply(kind: 'task' | 'goal', id: string, svg: string) {
  const s = useStore.getState()
  if (kind === 'goal') s.updateGoal(id, { glyph: svg })
  else s.updateTask(id, { glyph: svg })
}

type Item = { id: string; kind: 'task' | 'goal'; topic: string; important: boolean; force?: boolean }

/** Один рисунок: два варианта, лучший по оценке. Вернёт причину неудачи или null. */
async function drawOne(x: Item, retry = false): Promise<GlyphFail | null> {
  const had = loadCache()
  const seen = Object.values(had).sort((p, q) => q.at - p.at).map((v) => v.what).filter(Boolean).slice(0, 30)
  let raw: string
  try {
    raw = await drawAsk({ system: DRAW_SYSTEM, user: `${seen.length ? `Уже есть: ${seen.join(', ')}.\n` : ''}Дело: ${x.topic}`, json: true, maxTokens: 1200, timeoutMs: 60000, think: 'medium', use: 'draw' })
  } catch (e) { return failOf(e) }
  const out = parseJson<{ what?: string; a?: string; b?: string; svg?: string }>(raw)
  const variants: string[] = []
  let problem: GlyphFail = 'empty'
  for (const v of [out?.a, out?.b, out?.svg]) {
    if (!v) continue
    const svg = cleanGlyph(v)
    if (!svg) { problem = glyphProblem(v) ?? 'filter'; continue }
    if (!(await inkOk(svg))) { problem = 'ink'; continue }
    variants.push(svg)
  }
  if (!variants.length) return problem
  let best = variants[0]
  if (variants.length > 1 && canSee()) {
    const sc = await score(variants[0], variants[1], x.topic)
    if (sc) {
      const top = Math.max(sc.a, sc.b)
      best = sc.b > sc.a ? variants[1] : variants[0]
      if (top < 7 && !retry) return drawOne(x, true)
      if (top < 5) return 'check'
    }
  }
  apply(x.kind, x.id, best)
  const cache = loadCache()
  cache[cacheKey(x.topic)] = { svg: best, at: Date.now(), what: typeof out?.what === 'string' ? out.what.slice(0, 40) : undefined }
  saveCache(cache)
  return null
}

/** Своя очередь рисования: по одному делу сразу, не дожидаясь простоя и не за статьями. */
let chain: Promise<void> = Promise.resolve()
let busy = false
function flush() {
  timer = undefined
  if (busy || !pending.size) return
  if (!canDraw()) { note(false, 'nokey'); pending.clear(); return }
  const x = pending.values().next().value as Item
  pending.delete(x.id)
  busy = true
  chain = chain.then(async () => {
    const bad = await drawOne(x).catch((e) => failOf(e))
    note(!bad, bad ?? undefined)
    // Не вышло — ещё раз одна попытка; дальше встроенный значок до попытки через 10 минут
    if (bad && bad !== 'nokey' && bad !== 'limit') { const n = attempts.get(x.id) ?? 0; if (n < 1) { attempts.set(x.id, n + 1); pending.set(x.id, x) } }
  }).finally(() => {
    busy = false
    if (pending.size && !timer) timer = setTimeout(flush, 400)
  })
}

/** Перерисовать все открытые дела и проекты без своего значка. */
export function redrawMissing() {
  const s = useStore.getState()
  for (const t of s.tasks) if (!t.glyph && !t.photo && !t.goalId && t.status !== 'done') { attempts.delete(t.id); requestGlyph('task', t, true) }
  for (const g of s.goals) if (!g.glyph && (g.status ?? 'active') === 'active') { attempts.delete(g.id); requestGlyph('goal', g, true) }
}

/** Поставить дело в очередь на значок. Из кэша — сразу, без запроса. force — перерисовать заново. */
export function requestGlyph(kind: 'task' | 'goal', item: Task | Goal, force = false) {
  const topic = topicOfDeal(item.title, names())
  if (!topic) return
  if (!force) {
    const hit = loadCache()[cacheKey(topic)]
    if (hit && cleanGlyph(hit.svg)) { apply(kind, item.id, hit.svg); return }
  }
  pending.set(item.id, { id: item.id, kind, topic, important: kind === 'goal', force })
  if (!timer) timer = setTimeout(flush, force ? 300 : 800)
}

function wants(t: Task): boolean {
  const at = tried.get(t.id)
  return t.glyph === undefined && !t.photo && !t.goalId && t.status !== 'done' && (at === undefined || Date.now() - at > RETRY_MS)
}

/** Следим за делами: у нового дела без значка — заказываем рисунок. Уже нарисованные и выбранные вручную не трогаем. */
export function watchGlyphs() {
  if (started) return
  started = true
  const scan = () => {
    if (!canDraw()) return
    const s = useStore.getState()
    for (const t of s.tasks) if (wants(t)) { tried.set(t.id, Date.now()); attempts.delete(t.id); requestGlyph('task', t) }
    for (const g of s.goals) {
      const at = tried.get(g.id)
      if (g.glyph === undefined && (at === undefined || Date.now() - at > RETRY_MS)) { tried.set(g.id, Date.now()); attempts.delete(g.id); requestGlyph('goal', g) }
    }
  }
  useStore.subscribe((st, prev) => { if (st.tasks !== prev.tasks || st.goals !== prev.goals) scan() })
  setTimeout(scan, 2500)
  setInterval(scan, RETRY_MS)
}
