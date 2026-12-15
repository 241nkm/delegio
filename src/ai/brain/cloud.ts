// Облачный ИИ на своём ключе. Человек сам получает бесплатный ключ у провайдера (Google Gemini,
// OpenRouter или другой совместимый) и вставляет его в Настройках. Ключ хранится только в этом
// браузере и уходит только выбранному провайдеру, нашего сервера в этой цепочке нет.
// Наружу уходит текст разбираемого дела и короткая инструкция ассистента, без имён и других дел.
// Если облако не ответило (лимит, нет сети, мусор), работает модель на устройстве или правила.

import { create } from 'zustand'

export type Provider = 'gemini' | 'openrouter' | 'groq' | 'mistral' | 'deepseek' | 'custom'

export interface CloudPrefs {
  provider: Provider
  key: string
  /** Модель провайдера. Для Gemini подбирается сама при подключении. */
  model: string
  /** Адрес для «другого» провайдера, совместимого с OpenAI: https://api.deepseek.com */
  base: string
  /** Простые подсказки к делам считать на устройстве, а в облако отправлять только сложные разборы. */
  heavyOnly: boolean
}

export interface CloudState {
  prefs: CloudPrefs | null
  /** Проверка ключа идёт. */
  checking: boolean
  error?: string
  /** Когда облако упёрлось в лимит: до этого времени не дёргаем его. */
  pauseUntil: number
}

export interface ProviderInfo {
  id: Provider
  label: string
  /** Что это и чем хорошо, одной строкой. */
  about: string
  /** Где получить ключ. */
  url: string
  steps: string[]
  /** Модель по умолчанию. */
  model: string
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    about: 'Бесплатно, без карты, быстро и хорошо по-русски. Советую начать с него.',
    url: 'https://aistudio.google.com/apikey',
    steps: ['Откройте страницу ключей Google AI Studio и войдите своим аккаунтом Google', 'Нажмите «Create API key» и согласитесь с условиями', 'Скопируйте ключ (начинается с AIza) и вставьте его ниже'],
    model: '',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    about: 'Один ключ к десяткам бесплатных моделей: DeepSeek, Llama, Qwen и другие. Сам выберет свободную.',
    url: 'https://openrouter.ai/settings/keys',
    steps: ['Зарегистрируйтесь на openrouter.ai', 'В разделе Keys нажмите «Create Key»', 'Скопируйте ключ (начинается с sk-or-) и вставьте его ниже'],
    model: 'openrouter/free',
  },
  {
    id: 'groq',
    label: 'Groq',
    about: 'Бесплатно, очень быстро. Открытые модели GPT-OSS и Llama, по-русски понимают хорошо.',
    url: 'https://console.groq.com/keys',
    steps: ['Зарегистрируйтесь на console.groq.com', 'В разделе API Keys нажмите «Create API Key»', 'Скопируйте ключ (начинается с gsk_) и вставьте его ниже'],
    model: 'openai/gpt-oss-120b',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    about: 'Бесплатный тариф Experiment, нужен только телефон для подтверждения. Европейская компания.',
    url: 'https://console.mistral.ai/api-keys',
    steps: ['Зарегистрируйтесь на console.mistral.ai и выберите тариф Experiment (бесплатный)', 'В разделе API Keys нажмите «Create new key»', 'Скопируйте ключ и вставьте его ниже'],
    model: 'mistral-small-latest',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    about: 'Очень умный и дешёвый, но не бесплатный: нужно пополнить баланс (разбор дела стоит доли цента).',
    url: 'https://platform.deepseek.com/api_keys',
    steps: ['Зарегистрируйтесь на platform.deepseek.com и пополните баланс на пару долларов', 'В разделе API keys нажмите «Create new API key»', 'Скопируйте ключ (начинается с sk-) и вставьте его ниже'],
    model: 'deepseek-chat',
  },
  {
    id: 'custom',
    label: 'Другой',
    about: 'Любой сервис, совместимый с OpenAI, если он принимает запросы прямо из браузера.',
    url: '',
    steps: ['Получите ключ у провайдера', 'Укажите адрес API и название модели из его документации', 'Вставьте ключ ниже'],
    model: '',
  },
]

const KEY = 'delegio:cloud'

function load(): CloudPrefs | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    const p = raw ? (JSON.parse(raw) as CloudPrefs) : null
    return p?.key ? { ...{ heavyOnly: false, base: '', model: '' }, ...p } : null
  } catch {
    return null
  }
}

export const useCloud = create<CloudState>(() => ({ prefs: load(), checking: false, pauseUntil: 0 }))

export const cloudReady = () => {
  const s = useCloud.getState()
  return !!s.prefs?.key && !!(s.prefs.model || s.prefs.provider !== 'custom') && Date.now() >= s.pauseUntil
}

export class CloudError extends Error {
  kind: 'auth' | 'limit' | 'cors' | 'net' | 'bad'
  constructor(message: string, kind: CloudError['kind']) { super(message); this.kind = kind }
}

const human: Record<CloudError['kind'], string> = {
  auth: 'Ключ не подошёл. Проверьте, что скопировали его целиком.',
  limit: 'Бесплатный лимит на сейчас исчерпан. Подожду и попробую позже, пока работаю на устройстве.',
  cors: 'Этот сервис не принимает запросы прямо из браузера. Выберите Google Gemini, Groq или OpenRouter.',
  net: 'Не удалось связаться с сервисом. Проверьте интернет.',
  bad: 'Сервис ответил непонятно. Попробуйте другую модель.',
}

async function post(url: string, headers: Record<string, string>, body: object, timeoutMs: number): Promise<unknown> {
  const ctl = new AbortController()
  const id = setTimeout(() => ctl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal })
  } catch (e) {
    // Браузер прячет причину: и запрет CORS, и обрыв сети выглядят как TypeError
    throw new CloudError((e as Error).name === 'AbortError' ? 'timeout' : 'fetch failed', (e as Error).name === 'AbortError' ? 'net' : navigator.onLine === false ? 'net' : 'cors')
  } finally {
    clearTimeout(id)
  }
  if (res.status === 401 || res.status === 403) throw new CloudError(`HTTP ${res.status}`, 'auth')
  // Google отвечает на неверный ключ кодом 400 с API_KEY_INVALID
  if (res.status === 400) {
    const text = await res.text().catch(() => '')
    throw new CloudError(`HTTP 400 ${text.slice(0, 200)}`, /api[_ ]?key/i.test(text) ? 'auth' : 'bad')
  }
  if (res.status === 429) throw new CloudError('HTTP 429', 'limit')
  if (!res.ok) throw new CloudError(`HTTP ${res.status}`, res.status === 400 || res.status === 404 ? 'bad' : 'net')
  return res.json()
}

interface Call { system: string; user: string; json: boolean; maxTokens: number; timeoutMs: number }

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta'

async function gemini(p: CloudPrefs, c: Call): Promise<string> {
  const data = (await post(`${GEMINI}/models/${encodeURIComponent(p.model)}:generateContent`, { 'x-goog-api-key': p.key }, {
    systemInstruction: { parts: [{ text: c.system }] },
    contents: [{ role: 'user', parts: [{ text: c.user }] }],
    // Думающие модели тратят часть лимита на размышления: даём запас
    generationConfig: { temperature: 0.4, maxOutputTokens: Math.max(2048, c.maxTokens * 3), ...(c.json ? { responseMimeType: 'application/json' } : {}) },
  }, c.timeoutMs)) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }
  const text = (data.candidates?.[0]?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? '').join('')
  if (!text.trim()) throw new CloudError('empty', 'bad')
  return text
}

async function openai(base: string, p: CloudPrefs, c: Call): Promise<string> {
  const data = (await post(`${base.replace(/\/+$/, '')}/chat/completions`, { Authorization: `Bearer ${p.key}` }, {
    model: p.model,
    messages: [{ role: 'system', content: c.system }, { role: 'user', content: c.user }],
    max_tokens: Math.max(1024, c.maxTokens * 2),
    temperature: 0.4,
    ...(c.json ? { response_format: { type: 'json_object' } } : {}),
  }, c.timeoutMs)) as { choices?: { message?: { content?: string } }[] }
  const text = data.choices?.[0]?.message?.content ?? ''
  if (!text.trim()) throw new CloudError('empty', 'bad')
  return text
}

function baseOf(p: CloudPrefs): string {
  const fixed: Partial<Record<Provider, string>> = {
    openrouter: 'https://openrouter.ai/api/v1',
    groq: 'https://api.groq.com/openai/v1',
    mistral: 'https://api.mistral.ai/v1',
    deepseek: 'https://api.deepseek.com',
  }
  if (fixed[p.provider]) return fixed[p.provider]!
  const b = p.base.trim().replace(/\/+$/, '')
  return /\/v\d+$/.test(b) || /deepseek\.com$/.test(b) ? b : `${b}/v1`
}

async function once(p: CloudPrefs, c: Call): Promise<string> {
  return p.provider === 'gemini' ? gemini(p, c) : openai(baseOf(p), p, c)
}

/** Спросить облако. Бросает CloudError; лимит ставит облако на паузу на минуту. */
export async function cloudAsk(c: Call): Promise<string> {
  const p = useCloud.getState().prefs
  if (!p) throw new CloudError('off', 'auth')
  try {
    return await once(p, c)
  } catch (e) {
    if (e instanceof CloudError && e.kind === 'limit') useCloud.setState({ pauseUntil: Date.now() + 60_000 })
    throw e
  }
}

/** Модели Gemini, которые умеют отвечать текстом: сначала новые «flash», потом остальные. */
export function geminiCandidates(names: string[]): string[] {
  const ver = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0)
  const ok = names.map((n) => n.replace(/^models\//, '')).filter((n) => /^gemini-[\d.]+-flash(-lite)?(-\d{3})?$/.test(n))
  const score = (n: string) => ver(n) * 10 - (/lite/.test(n) ? 3 : 0) - (/-\d{3}$/.test(n) ? 1 : 0)
  return [...new Set(ok)].sort((a, b) => score(b) - score(a))
}

const FALLBACK_GEMINI = ['gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite']

async function geminiModels(key: string): Promise<string[]> {
  try {
    const res = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } })
    if (res.status === 400 || res.status === 401 || res.status === 403) throw new CloudError(`HTTP ${res.status}`, 'auth')
    if (!res.ok) return FALLBACK_GEMINI
    const data = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }
    const list = geminiCandidates((data.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name))
    return list.length ? list : FALLBACK_GEMINI
  } catch (e) {
    if (e instanceof CloudError) throw e
    throw new CloudError('fetch failed', 'net')
  }
}

const PING: Omit<Call, 'system'> = { user: 'Ответь JSON {"ok": true}', json: true, maxTokens: 20, timeoutMs: 30000 }

/** Подключить: проверяем ключ живым запросом и для Gemini подбираем модель, которая отвечает бесплатно. */
export async function connectCloud(input: { provider: Provider; key: string; model?: string; base?: string }): Promise<boolean> {
  const key = input.key.trim()
  if (!key) return false
  useCloud.setState({ checking: true, error: undefined })
  const info = PROVIDERS.find((x) => x.id === input.provider)!
  const draft: CloudPrefs = { provider: input.provider, key, model: input.model?.trim() || info.model, base: input.base?.trim() ?? '', heavyOnly: useCloud.getState().prefs?.heavyOnly ?? false }
  try {
    const tries = draft.provider === 'gemini' && !draft.model ? (await geminiModels(key)).slice(0, 5) : [draft.model]
    let last: CloudError | null = null
    for (const model of tries) {
      try {
        await once({ ...draft, model }, { system: 'Ты проверка связи.', ...PING })
        const prefs = { ...draft, model }
        localStorage.setItem(KEY, JSON.stringify(prefs))
        useCloud.setState({ prefs, checking: false, error: undefined, pauseUntil: 0 })
        return true
      } catch (e) {
        last = e instanceof CloudError ? e : new CloudError(String(e), 'net')
        // Ключ неверный или сервис не пускает из браузера: другие модели не помогут
        if (last.kind === 'auth' || last.kind === 'cors') break
      }
    }
    throw last ?? new CloudError('no model', 'bad')
  } catch (e) {
    const kind = e instanceof CloudError ? e.kind : 'net'
    useCloud.setState({ checking: false, error: human[kind] })
    return false
  }
}

export function disconnectCloud() {
  try { localStorage.removeItem(KEY) } catch { /* ничего */ }
  useCloud.setState({ prefs: null, error: undefined, pauseUntil: 0 })
}

export function setHeavyOnly(heavyOnly: boolean) {
  const p = useCloud.getState().prefs
  if (!p) return
  const prefs = { ...p, heavyOnly }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* ничего */ }
  useCloud.setState({ prefs })
}

export const providerOf = (p: CloudPrefs | null) => PROVIDERS.find((x) => x.id === p?.provider)
