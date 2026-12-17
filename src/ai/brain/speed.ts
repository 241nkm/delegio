// Скорость ИИ: замеры по каждому сервису на этом устройстве, прогрев связи и память готовых ответов.
// Всё хранится только в этом браузере.

import type { Provider } from './cloud'

// ───── Замеры: сколько реально отвечает каждый сервис ─────

const LAT_KEY = 'delegio:lat'
/** Последние замеры на сервис (мс). */
type Lat = Partial<Record<Provider, number[]>>
let lat: Lat | null = null

function latAll(): Lat {
  if (lat) return lat
  try { lat = JSON.parse(localStorage.getItem(LAT_KEY) || '{}') as Lat } catch { lat = {} }
  return lat
}

/** Записать, за сколько ответил сервис. Короткие ответы (быстрая роль) и длинные смешивать нельзя: пишем только быстрые. */
export function noteLatency(p: Provider, ms: number) {
  if (!(ms > 0) || ms > 120_000) return
  const all = latAll()
  all[p] = [...(all[p] ?? []), Math.round(ms)].slice(-30)
  try { localStorage.setItem(LAT_KEY, JSON.stringify(all)) } catch { /* без замеров */ }
}

/** Перцентиль замеров сервиса; undefined — замеров меньше 5. */
export function latencyOf(p: Provider, q = 0.9): number | undefined {
  const xs = [...(latAll()[p] ?? [])].sort((a, b) => a - b)
  if (xs.length < 5) return undefined
  return xs[Math.min(xs.length - 1, Math.floor(q * xs.length))]
}

/** Через сколько звать запасного: когда главный превысил своё обычное время (90-й перцентиль с запасом). */
export function hedgeDelay(p: Provider, fallback: number): number {
  const p90 = latencyOf(p, 0.9)
  if (p90 === undefined) return fallback
  return Math.max(1500, Math.min(fallback, Math.round(p90 * 1.25)))
}

/** Сбросить замеры (для тестов). */
export function resetLatency() { lat = {}; try { localStorage.removeItem(LAT_KEY) } catch { /* нет хранилища */ } }

// ───── Прогрев связи ─────
// Первый запрос к сервису тратит 0,2–0,6 с на установку защищённого соединения. Открываем его заранее:
// при запуске приложения и когда человек начал печатать, затем не чаще раза в 50 с.

const warmAt = new Map<string, number>()

/** Адреса сервисов, к которым стоит держать соединение открытым. */
export function warmUrls(keys: { provider: Provider; key: string; base: string }[]): { url: string; headers: Record<string, string> }[] {
  const out: { url: string; headers: Record<string, string> }[] = []
  for (const k of keys.slice(0, 3)) {
    if (k.provider === 'gemini') out.push({ url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', headers: { 'x-goog-api-key': k.key } })
    else if (k.provider === 'deepseek') out.push({ url: 'https://api.deepseek.com/models', headers: { Authorization: `Bearer ${k.key}` } })
    else if (k.provider === 'groq') out.push({ url: 'https://api.groq.com/openai/v1/models', headers: { Authorization: `Bearer ${k.key}` } })
    else if (k.provider === 'mistral') out.push({ url: 'https://api.mistral.ai/v1/models', headers: { Authorization: `Bearer ${k.key}` } })
    else if (k.provider === 'openrouter') out.push({ url: 'https://openrouter.ai/api/v1/models', headers: {} })
  }
  return out
}

/** Открыть соединения заранее. Запрос списка моделей бесплатный и не тратит лимиты на ответы. */
export function warmUp(keys: { provider: Provider; key: string; base: string }[], now = Date.now()) {
  if (typeof fetch === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
  for (const { url, headers } of warmUrls(keys)) {
    const host = new URL(url).host
    if (now - (warmAt.get(host) ?? 0) < 50_000) continue
    warmAt.set(host, now)
    try {
      if (typeof document !== 'undefined' && !document.querySelector(`link[rel=preconnect][href="https://${host}"]`)) {
        const l = document.createElement('link')
        l.rel = 'preconnect'; l.href = `https://${host}`; l.crossOrigin = 'anonymous'
        document.head.appendChild(l)
      }
    } catch { /* без подсказки браузеру */ }
    void fetch(url, { headers, cache: 'no-store' }).then((r) => r.body?.cancel()).catch(() => {})
  }
}

// ───── Память готовых ответов ─────
// То же дело за последние 30 дней — ответ сразу из памяти, а свежий тихо обновляется следом.

const MEMO_KEY = 'delegio:memo'
const MEMO_DAYS = 30
type Memo = Record<string, { at: number; v: unknown }>

export const normText = (t: string) => t.toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim()

function memoAll(): Memo {
  try { return JSON.parse(localStorage.getItem(MEMO_KEY) || '{}') as Memo } catch { return {} }
}

export function memoGet<T>(kind: string, text: string, now = Date.now()): T | undefined {
  const hit = memoAll()[`${kind}:${normText(text)}`]
  return hit && now - hit.at < MEMO_DAYS * 864e5 ? (hit.v as T) : undefined
}

export function memoSet(kind: string, text: string, v: unknown, now = Date.now()) {
  try {
    const all = memoAll()
    all[`${kind}:${normText(text)}`] = { at: now, v }
    const keep = Object.entries(all).filter(([, x]) => now - x.at < MEMO_DAYS * 864e5).sort((a, b) => b[1].at - a[1].at).slice(0, 150)
    localStorage.setItem(MEMO_KEY, JSON.stringify(Object.fromEntries(keep)))
  } catch { /* место кончилось — без памяти */ }
}

// ───── Глубина по делу ─────

/** Важные дела: деньги, бизнес, машина, жильё, здоровье, документы. Им — сильная модель и проверка. */
const IMPORTANT = /бизнес|компан|завод|производ|инвест|кредит|ипотек|квартир|дом\b|участ|ремонт|машин|авто|автомоб|здоров|врач|операц|лечени|юрист|суд|договор|налог|документ|виз[аы]|переезд|свадьб|стартап|приложени|магазин|кафе|ресторан|салон|открыть|запуст|построить|миллион|млн/i

export type Depth = 'simple' | 'normal' | 'deep'

/** Насколько глубоко думать над целью. big — большой проект по разбору правил (завод, продукт). */
export function depthOf(title: string, big = false): Depth {
  if (big || IMPORTANT.test(title)) return 'deep'
  const words = normText(title).split(' ').filter(Boolean).length
  return words <= 4 ? 'simple' : 'normal'
}
