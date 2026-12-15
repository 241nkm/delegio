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
  /** Ответ сервиса как есть, для понимания причины. */
  detail?: string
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
    steps: ['Откройте страницу ключей Google AI Studio и войдите своим аккаунтом Google', 'Нажмите «Create API key» и согласитесь с условиями', 'Скопируйте ключ (значок копирования рядом с ключом) и вставьте его ниже'],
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

export type CloudKind = 'auth' | 'disabled' | 'region' | 'nofree' | 'limit' | 'model' | 'cors' | 'net' | 'bad'

export class CloudError extends Error {
  kind: CloudKind
  /** Что ответил сам сервис: показываем мелко, чтобы причину было видно. */
  detail: string
  constructor(message: string, kind: CloudKind, detail = '') { super(message); this.kind = kind; this.detail = detail }
}

/** Разбирает ошибку провайдера: Google и OpenAI-совместимые отдают { error: { message, status, details } }. */
export function classify(status: number, body: string): CloudError {
  let msg = body.slice(0, 300)
  let st = ''
  try {
    const j = JSON.parse(body) as { error?: { message?: string; status?: string; details?: { reason?: string }[] } | string; message?: string }
    const e = typeof j.error === 'object' ? j.error : undefined
    msg = (e?.message ?? (typeof j.error === 'string' ? j.error : j.message) ?? msg).slice(0, 300)
    st = [e?.status, ...(e?.details ?? []).map((d) => d.reason)].filter(Boolean).join(' ')
  } catch { /* не JSON */ }
  const all = `${st} ${msg}`
  const kind: CloudKind =
    /API_KEY_INVALID|API key not valid|ACCESS_TOKEN_TYPE_UNSUPPORTED|invalid api key|incorrect api key|invalid_api_key/i.test(all) || status === 401 ? 'auth'
    : /location is not supported|not available in your (country|region)|unsupported_country|region/i.test(all) ? 'region'
    : /SERVICE_DISABLED|has not been used in project|is disabled|API_DISABLED/i.test(all) ? 'disabled'
    : status === 429 && /limit:\s*0\b|free_tier|free tier/i.test(all) ? 'nofree'
    : status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(all) ? 'limit'
    : status === 404 || /no longer available|not found|is not supported for generateContent|NOT_FOUND|does not exist|model_not_found/i.test(all) ? 'model'
    // 403 без слов о ключе: у ключа нет доступа к этой модели, другая может подойти
    : status === 403 ? 'model'
    : status >= 500 ? 'net'
    : 'bad'
  return new CloudError(`HTTP ${status}`, kind, msg)
}

export const human: Record<CloudKind, string> = {
  auth: 'Ключ не подошёл. Проверьте, что скопировали его целиком, без пробелов.',
  disabled: 'В проекте этого ключа выключен Gemini API. В AI Studio нажмите «Create API key» и создайте ключ в новом проекте.',
  region: 'Сервис недоступен в вашей стране или сети. Попробуйте Groq или OpenRouter.',
  nofree: 'У этого ключа сейчас нулевой бесплатный лимит. Так бывает у только что созданных проектов: подождите 10–30 минут и нажмите «Подключить» ещё раз или выберите Groq.',
  model: 'Не нашёл подходящую модель. Укажите модель вручную («Своя модель»).',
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
  if (!res.ok) throw classify(res.status, await res.text().catch(() => ''))
  return res.json()
}

interface Call { system: string; user: string; json: boolean; maxTokens: number; timeoutMs: number; /** Быстрый ответ: модель думает поменьше. */ fast?: boolean; /** Проверка связи: важен ответ 200, текст не важен. */ ping?: boolean }

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta'

/** Модели, которые не приняли настройку «думать меньше»: больше её не шлём. */
const noThinkCfg = new Set<string>()

async function gemini(p: CloudPrefs, c: Call): Promise<string> {
  // Быстрые ответы (понять дело, подобрать фильмы) — с коротким размышлением, иначе ждать 20+ секунд
  const think = c.fast && /^gemini-(3|flash)/.test(p.model) && !noThinkCfg.has(p.model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {}
  const body = (cfg: object) => ({
    systemInstruction: { parts: [{ text: c.system }] },
    contents: [{ role: 'user', parts: [{ text: c.user }] }],
    // Думающие модели тратят часть лимита на размышления: даём запас
    generationConfig: { temperature: 0.4, maxOutputTokens: Math.max(8192, c.maxTokens * 4), ...(c.json ? { responseMimeType: 'application/json' } : {}), ...cfg },
  })
  const url = `${GEMINI}/models/${encodeURIComponent(p.model)}:generateContent`
  let raw: unknown
  try {
    raw = await post(url, { 'x-goog-api-key': p.key }, body(think), c.timeoutMs)
  } catch (e) {
    if (!('thinkingConfig' in think) || !(e instanceof CloudError) || e.kind !== 'bad') throw e
    noThinkCfg.add(p.model)
    raw = await post(url, { 'x-goog-api-key': p.key }, body({}), c.timeoutMs)
  }
  const data = raw as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }
  const text = (data.candidates?.[0]?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? '').join('')
  if (!text.trim() && !c.ping) throw new CloudError('empty', 'bad', 'Пустой ответ модели')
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
  if (!text.trim() && !c.ping) throw new CloudError('empty', 'bad', 'Пустой ответ модели')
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

/** Модели Gemini, которые умеют отвечать текстом: сначала новые «flash», потом «lite», потом Gemma. */
export function geminiCandidates(names: string[]): string[] {
  const ver = (n: string) => Number(n.match(/(?:gemini|gemma)-(\d+(?:\.\d+)?)/)?.[1] ?? 0)
  const skip = /image|tts|audio|live|embedding|vision|computer|robotics|native|aqa|learnlm|exp-\d|thinking/i
  const ok = names.map((n) => n.replace(/^models\//, '')).filter((n) => /^(gemini-[\d.]+-flash|gemma-)/.test(n) && !skip.test(n))
  const score = (n: string) =>
    (/^gemma/.test(n) ? -1000 : 0) + ver(n) * 10 - (/lite/.test(n) ? 50 : 0) - (/preview/.test(n) ? 2 : 0) - (/-\d{3}$/.test(n) ? 1 : 0) - (/gemma-\d+-\d+b/.test(n) ? 0 : 0)
  return [...new Set(ok)].sort((a, b) => score(b) - score(a))
}

// Запас, если список моделей не пришёл. 2.5 для новых ключей уже закрыта (404 «no longer available to new users»)
const FALLBACK_GEMINI = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest']

async function geminiModels(key: string): Promise<string[]> {
  let res: Response
  try {
    res = await fetch(`${GEMINI}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } })
  } catch {
    throw new CloudError('fetch failed', navigator.onLine === false ? 'net' : 'cors')
  }
  if (!res.ok) {
    const e = classify(res.status, await res.text().catch(() => ''))
    if (e.kind === 'model' || e.kind === 'bad') return FALLBACK_GEMINI
    throw e
  }
  const data = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }
  const list = geminiCandidates((data.models ?? []).filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent')).map((m) => m.name))
  // «…-latest» — псевдонимы Google, которые не исчезают со сменой версий
  return [...new Set([...list.slice(0, 6), 'gemini-flash-latest', 'gemini-flash-lite-latest', ...list.slice(6)])]
}

const PING: Omit<Call, 'system'> = { user: 'Ответь одним словом: ок', json: false, maxTokens: 20, timeoutMs: 20000, ping: true }

// Какая ошибка важнее показать человеку, если не подошла ни одна модель
const RANK: CloudKind[] = ['auth', 'disabled', 'region', 'cors', 'nofree', 'limit', 'net', 'model', 'bad']

/** Подключить: проверяем ключ живым запросом и для Gemini подбираем модель, которая отвечает бесплатно. */
export async function connectCloud(input: { provider: Provider; key: string; model?: string; base?: string }): Promise<boolean> {
  const key = input.key.trim()
  if (!key) return false
  useCloud.setState({ checking: true, error: undefined, detail: undefined })
  const info = PROVIDERS.find((x) => x.id === input.provider)!
  const draft: CloudPrefs = { provider: input.provider, key, model: input.model?.trim() || info.model, base: input.base?.trim() ?? '', heavyOnly: useCloud.getState().prefs?.heavyOnly ?? false }
  try {
    // Gemini: список моделей приходит только на рабочий ключ. Сначала «lite» — отвечает быстрее всех
    // и почти всегда есть в бесплатном тарифе; потом в фоне пробуем модель посильнее.
    const listed = draft.provider === 'gemini' && !draft.model ? await geminiModels(key) : null
    const keyOk = !!listed
    const tries = listed ? liteFirst(listed).slice(0, 6) : [draft.model]
    let last: CloudError | null = null
    const seen: CloudError[] = []
    for (const model of tries) {
      try {
        await once({ ...draft, model }, { system: 'Ты проверка связи.', ...PING })
        const prefs = { ...draft, model }
        localStorage.setItem(KEY, JSON.stringify(prefs))
        useCloud.setState({ prefs, checking: false, error: undefined, detail: undefined, pauseUntil: 0 })
        if (listed) void upgradeGemini(prefs, listed)
        return true
      } catch (e) {
        last = e instanceof CloudError ? e : new CloudError(String(e), 'net', String(e))
        // Список моделей уже пришёл, значит ключ рабочий: «нет доступа» относится к модели
        if (keyOk && last.kind === 'auth') last = new CloudError(last.message, 'model', last.detail)
        seen.push(last)
        // Ключ, проект, страна или браузер: другие модели не помогут
        if (['auth', 'disabled', 'region', 'cors'].includes(last.kind)) break
      }
    }
    throw seen.sort((a, b) => RANK.indexOf(a.kind) - RANK.indexOf(b.kind))[0] ?? last ?? new CloudError('no model', 'model')
  } catch (e) {
    const err = e instanceof CloudError ? e : new CloudError(String(e), 'net', String(e))
    useCloud.setState({ checking: false, error: human[err.kind], detail: err.detail || err.message })
    return false
  }
}

/** Порядок проверки: сначала самые свежие «lite», потом остальные. */
export function liteFirst(list: string[]): string[] {
  const lite = list.filter((m) => /flash-lite/.test(m) && !/latest/.test(m))
  return [...new Set([...lite.slice(0, 2), ...list])]
}

/** После подключения на «lite»: тихо пробуем сильную «flash» и переходим на неё, если отвечает бесплатно. */
async function upgradeGemini(p: CloudPrefs, listed: string[]) {
  if (/flash$|flash-latest$/.test(p.model) && !/lite/.test(p.model)) return
  for (const model of listed.filter((m) => /flash/.test(m) && !/lite/.test(m)).slice(0, 3)) {
    try {
      await once({ ...p, model }, { system: 'Ты проверка связи.', ...PING })
      const cur = useCloud.getState().prefs
      if (!cur || cur.key !== p.key) return
      const prefs = { ...cur, model }
      localStorage.setItem(KEY, JSON.stringify(prefs))
      useCloud.setState({ prefs })
      return
    } catch { /* остаёмся на lite */ }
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
