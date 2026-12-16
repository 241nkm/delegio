// Значок под каждое дело: ИИ рисует его сам, а не берёт из набора.
// Кольцо сразу показывает встроенный значок; в фоне художник (Gemini, затем OpenRouter, Mistral, любой другой ключ)
// рисует чёрный линейный значок 32×32 для пачки новых дел. Фильтр (ai/glyph.ts) и проверка картинки
// отбрасывают плохое; одинаковые дела берут уже нарисованное из кэша, лимит не тратится.
// Наружу уходит только короткая тема дела без имён людей.

import { useStore } from '../../store'
import type { Goal, Task } from '../../types'
import { cleanGlyph } from '../glyph'
import { canDraw, canSee, drawAsk } from './cloud'
import { inBackground, parseJson } from './engine'

const CACHE_KEY = 'delegio:glyphs'
const BATCH = 4
/** Когда дело в последний раз ставили в очередь: неудачу повторяем через 10 минут, а не никогда. */
const tried = new Map<string, number>()
const RETRY_MS = 10 * 60e3
const attempts = new Map<string, number>()
const pending = new Map<string, { id: string; kind: 'task' | 'goal'; topic: string; important: boolean; force?: boolean }>()
let timer: ReturnType<typeof setTimeout> | undefined
let started = false

export const DRAW_SYSTEM = `Ты рисуешь значки для приложения дел. Под каждое дело — свой уникальный значок, по которому сразу понятно, что это за дело.
Правила для каждого значка:
- SVG-фигуры для холста 32×32 (viewBox 0 0 32 32), отступ от края 3.
- Только линии: каждая фигура без заливки, обводка задаётся снаружи (чёрная, толщина 1.6, скруглённые концы). Атрибуты fill, stroke, style, class не пиши.
- Разрешены только path, circle, ellipse, rect, line, polyline, polygon. Без текста, букв, цифр, групп и градиентов.
- 3–8 фигур. Один узнаваемый предмет плюс одна деталь именно этого дела: отчёт — лист со столбиками, договор — лист с подписью, купить хлеб — буханка с надрезами, покрасить машину — машина и брызги краски, торт на день рождения — торт со свечой.
- Каждый значок отличается от других: свой предмет и своя деталь. Не повторяй уже нарисованное из списка «Уже есть».
- what — что нарисовано, 2–4 слова.
Ответ: {"icons":[{"id":"…","what":"…","svg":"<path d=\\"…\\"/>…"}]} — в svg только сами фигуры, без тега <svg>.`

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

/** Картинка значка в PNG (base64) — показать художнику и спросить, что на ней. */
async function png(svg: string): Promise<string | null> {
  try {
    const c = document.createElement('canvas')
    c.width = 128; c.height = 128
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#FFF'; ctx.fillRect(0, 0, 128, 128)
    const img = new Image()
    const full = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 32 32" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${svg.replace(/currentColor/g, '#000')}</svg>`
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('svg')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(full)}` })
    ctx.drawImage(img, 0, 0)
    return c.toDataURL('image/png').split(',')[1] ?? null
  } catch { return null }
}

/** Второй взгляд для проектов: художник смотрит на готовый значок и говорит, подходит ли он делу. */
async function looksRight(svg: string, topic: string): Promise<boolean> {
  const image = await png(svg)
  if (!image) return true
  try {
    const raw = await drawAsk({ system: 'Ты проверяешь значки приложения дел. Посмотри на картинку.', user: `Дело: «${topic}». Что нарисовано и узнаётся ли в этом значке это дело? Ответ JSON {"what":"одно-два слова","ok":true|false}`, json: true, maxTokens: 120, timeoutMs: 30000, fast: true, image })
    const j = parseJson<{ ok?: boolean }>(raw)
    return j?.ok !== false
  } catch { return true }
}

function apply(kind: 'task' | 'goal', id: string, svg: string) {
  const s = useStore.getState()
  if (kind === 'goal') s.updateGoal(id, { glyph: svg })
  else s.updateTask(id, { glyph: svg })
}

type Item = { id: string; kind: 'task' | 'goal'; topic: string; important: boolean; force?: boolean }

/** Рисует пачку. Возвращает дела, которые не получились: их повторим по одному. */
async function drawBatch(list: Item[]): Promise<Item[]> {
  const had = loadCache()
  const seen = Object.values(had).sort((a, b) => b.at - a.at).map((x) => x.what).filter(Boolean).slice(0, 30)
  const raw = await drawAsk({ system: DRAW_SYSTEM, user: `${seen.length ? `Уже есть: ${seen.join(', ')}.\n` : ''}Нарисуй значки для дел:\n${list.map((x) => `- id ${x.id}: ${x.topic}`).join('\n')}`, json: true, maxTokens: 450 * list.length, timeoutMs: 60000, fast: true })
  const out = parseJson<{ icons?: { id?: string; svg?: string; what?: string }[] }>(raw)
  const cache = loadCache()
  const failed: Item[] = []
  for (const x of list) {
    const got = out?.icons?.find((i) => i.id === x.id) ?? (list.length === 1 ? out?.icons?.[0] : undefined)
    const svg = cleanGlyph(got?.svg)
    if (!svg || !(await inkOk(svg)) || (x.important && canSee() && !(await looksRight(svg, x.topic)))) { failed.push(x); continue }
    apply(x.kind, x.id, svg)
    cache[cacheKey(x.topic)] = { svg, at: Date.now(), what: typeof got?.what === 'string' ? got.what.slice(0, 40) : undefined }
  }
  saveCache(cache)
  return failed
}

function flush() {
  timer = undefined
  if (!pending.size || !canDraw()) return
  const list = [...pending.values()].slice(0, BATCH)
  for (const x of list) pending.delete(x.id)
  // Не вышло — каждое дело ещё раз по одному (один раз); дальше встроенный значок до попытки через 10 минут
  const again = (xs: Item[]) => { for (const x of xs) { const n = attempts.get(x.id) ?? 0; if (n < 1) { attempts.set(x.id, n + 1); pending.set(x.id, x) } } }
  void inBackground(() => drawBatch(list)).then((bad) => again(bad ?? [])).catch(() => again(list)).finally(() => {
    if (pending.size && !timer) timer = setTimeout(flush, 1500)
  })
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
