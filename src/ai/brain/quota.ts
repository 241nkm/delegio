// Квота бесплатного Gemini на сутки. У Gemini на бесплатном ключе мало запросов в день, а он нужен
// для того, что умеет только он: рисовать значки, смотреть картинки, слушать голос и искать в Google.
// Поэтому порядок такой: значки → голос → планы → поиск для подсказок (не больше 5 в день).
// Подсказки и разбор идут через DeepSeek, Groq или Mistral, если они подключены.
// Счётчики — только на этом устройстве.

import type { Provider } from './cloud'

export type Use = 'draw' | 'see' | 'hear' | 'plan' | 'parse' | 'search' | 'hint'

const KEY = 'delegio:quota'
/** Поиск Google для подсказок: не больше стольких вызовов в день. */
export const SEARCH_PER_DAY = 5
/** Подсказки на Gemini, если других ключей нет: не больше стольких в день. */
export const HINT_GEMINI_PER_DAY = 2

interface Day { day: string; used: Partial<Record<string, number>>; limit: Partial<Record<Provider, boolean>> }

const today = () => new Date().toISOString().slice(0, 10)

function load(): Day {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null') as Day | null
    if (d && d.day === today()) return { day: d.day, used: d.used ?? {}, limit: d.limit ?? {} }
  } catch { /* нет хранилища или испорчено */ }
  return { day: today(), used: {}, limit: {} }
}
function save(d: Day) {
  try { localStorage.setItem(KEY, JSON.stringify(d)) } catch { /* без счётчика */ }
}

/** Отметить вызов: какая работа и у какого сервиса. */
export function spend(use: Use, provider: Provider): void {
  const d = load()
  const k = `${provider}:${use}`
  d.used[k] = (d.used[k] ?? 0) + 1
  save(d)
}

/** Сервис упёрся в дневной лимит. */
export function limitHit(provider: Provider): void {
  const d = load()
  d.limit[provider] = true
  save(d)
}

export const used = (use: Use, provider: Provider = 'gemini') => load().used[`${provider}:${use}`] ?? 0
export const geminiLimited = () => !!load().limit.gemini

/** Можно ли сегодня потратить Gemini на эту работу. */
export function quotaOk(use: Use): boolean {
  const d = load()
  if (d.limit.gemini && (use === 'search' || use === 'hint' || use === 'plan' || use === 'parse')) return false
  if (use === 'search') return (d.used['gemini:search'] ?? 0) < SEARCH_PER_DAY
  if (use === 'hint') return (d.used['gemini:hint'] ?? 0) < HINT_GEMINI_PER_DAY
  return true
}

/** Для тестов. */
export function resetQuota() {
  try { localStorage.removeItem(KEY) } catch { /* ничего */ }
}
