// Облачный ИИ на своём ключе. Человек сам получает бесплатный ключ у провайдера (Google Gemini,
// OpenRouter или другой совместимый) и вставляет его в Настройках. Ключ хранится только в этом
// браузере и уходит только выбранному провайдеру, нашего сервера в этой цепочке нет.
// Наружу уходит текст разбираемого дела и короткая инструкция ассистента, без имён и других дел.
// Если облако не ответило (лимит, нет сети, мусор), работает модель на устройстве или правила.

import { create } from 'zustand'
import { limitHit, quotaOk, spend, type Use } from './quota'
import { hedgeDelay, noteLatency, warmUp } from './speed'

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
  /** Главный ключ (первый подключённый). */
  prefs: CloudPrefs | null
  /** Ещё ключи других сервисов: работают вместе с главным и подменяют его, если он упёрся в лимит. */
  team: CloudPrefs[]
  /** Сервис упёрся в лимит: до этого времени его не спрашиваем. */
  paused: Partial<Record<Provider, number>>
  /** Проверка ключа идёт. */
  checking: boolean
  /** Что сейчас делает проверка: показываем живьём. */
  step?: string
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
    steps: ['Откройте OpenRouter и войдите через Google', 'В разделе Keys нажмите «Create Key»', 'Скопируйте ключ (начинается с sk-or-) и вернитесь сюда'],
    model: 'openrouter/free',
  },
  {
    id: 'groq',
    label: 'Groq',
    about: 'Бесплатно, очень быстро. Открытые модели GPT-OSS и Llama, по-русски понимают хорошо.',
    url: 'https://console.groq.com/keys',
    steps: ['Откройте Groq и войдите через Google (кнопка «Continue with Google»)', 'Нажмите «Create API Key», впишите любое имя и нажмите «Submit»', 'Нажмите «Copy» и вернитесь сюда'],
    model: 'openai/gpt-oss-120b',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    about: 'Бесплатный тариф Experiment, нужен только телефон для подтверждения. Европейская компания.',
    url: 'https://console.mistral.ai/api-keys',
    steps: ['Зарегистрируйтесь на console.mistral.ai и включите бесплатный план Experiment: Admin → Billing → Experiment, подтвердите телефон', 'Только после этого в разделе API Keys нажмите «Create new key»', 'Скопируйте ключ и вернитесь сюда. Новый ключ включается 1–3 минуты: подожду сам'],
    model: 'mistral-small-latest',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    about: 'Очень умный и дешёвый, но не бесплатный: нужно пополнить баланс от 2 $. Разбор дела стоит доли цента, 2 $ хватает на месяцы. Когда подключён, становится главным мозгом.',
    url: 'https://platform.deepseek.com/api_keys',
    steps: ['Откройте DeepSeek и войдите через Google (кнопка «Log in with Google»). В разделе Top up пополните баланс от 2 $ картой или PayPal', 'В разделе API keys нажмите «Create new API key», впишите любое имя и нажмите «Create»', 'Нажмите «Copy» и вернитесь сюда: ключ подхвачу сам'],
    model: 'deepseek-flash',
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

const TEAM = 'delegio:cloud:team'

function loadTeam(): CloudPrefs[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(TEAM) : null
    const xs = raw ? (JSON.parse(raw) as CloudPrefs[]) : []
    return Array.isArray(xs) ? xs.filter((p) => p?.key).map((p) => ({ ...{ heavyOnly: false, base: '', model: '' }, ...p })) : []
  } catch {
    return []
  }
}

export const useCloud = create<CloudState>(() => ({ prefs: load(), team: loadTeam(), paused: {}, checking: false, pauseUntil: 0 }))

/** Все подключённые ключи: главный первым. */
export const allKeys = (s: CloudState = useCloud.getState()): CloudPrefs[] => [...(s.prefs ? [s.prefs] : []), ...s.team.filter((t) => t.provider !== s.prefs?.provider)]

const usable = (p: CloudPrefs) => !!p.key && !!(p.model || p.provider !== 'custom') && Date.now() >= (useCloud.getState().paused[p.provider] ?? 0)

export const cloudReady = () => allKeys().some(usable)

/** Кто за что отвечает в связке. Быстрый Groq понимает дело на лету, Gemini и OpenRouter строят планы,
 * второй по силе проверяет план за первым. */
// DeepSeek, если подключён, — главный: разбирает дела и строит планы. Gemini тогда проверяет планы, рисует значки и смотрит картинки.
const FAST: Provider[] = ['deepseek', 'groq', 'gemini', 'mistral', 'openrouter', 'custom']
const STRONG: Provider[] = ['deepseek', 'gemini', 'openrouter', 'mistral', 'groq', 'custom']
/** Для больших планов у DeepSeek берём сильную модель, для всего остального — быструю. */
export const DEEPSEEK_PRO = 'deepseek-v4-pro'

export function routeOf(kind: 'fast' | 'heavy' | 'review'): CloudPrefs[] {
  const order = kind === 'fast' ? FAST : STRONG
  const xs = allKeys().filter(usable).sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider))
  // Проверяющий — не тот, кто строил: второй в очереди
  if (kind === 'review') return xs.length > 1 ? [...xs.slice(1), xs[0]] : []
  // План DeepSeek строит сильной моделью; не ответила — та же быстрая подхватит следующей в очереди
  if (kind === 'heavy') return xs.flatMap((p) => p.provider === 'deepseek' && p.model !== DEEPSEEK_PRO ? [{ ...p, model: DEEPSEEK_PRO }, p] : [p])
  return xs
}

export const teamSize = () => allKeys().filter(usable).length

/** Главный сервис платный и без жёсткого лимита запросов в минуту (DeepSeek): можно думать заранее и параллельно. */
export const roomy = () => routeOf('fast')[0]?.provider === 'deepseek'

/** Открыть соединение с подключёнными сервисами заранее (при запуске и когда человек начал печатать). */
export function warmCloud() {
  const xs = routeOf('fast')
  if (xs.length) warmUp(xs)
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
    : status === 402 || /insufficient balance/i.test(all) ? 'nofree'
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

interface Call { system: string; user: string; json: boolean; maxTokens: number; timeoutMs: number; /** Быстрый ответ: модель думает поменьше. */ fast?: boolean; /** Текст по мере написания. */ onDelta?: (text: string) => void; /** Проверка связи: важен ответ 200, текст не важен. */ ping?: boolean; /** Картинка PNG (base64 без префикса) рядом с вопросом: только Gemini. */ image?: string; /** Gemini ищет в Google (поиск Google внутри ответа). */ grounded?: boolean; /** Звук рядом с вопросом (base64): только Gemini. */ audio?: { mime: string; data: string }; /** Какая это работа: для счёта квоты Gemini. */ use?: Use; /** Насколько глубоко думать Gemini. */ think?: 'low' | 'medium' | 'high'; /** Каких сервисов избегать (если есть другие). */ avoid?: Provider[] }

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta'

/** Модели, которые не приняли настройку «думать меньше»: больше её не шлём. */
const noThinkCfg = new Set<string>()

async function gemini(p: CloudPrefs, c: Call): Promise<string> {
  // Быстрые ответы (понять дело, подобрать фильмы) — с коротким размышлением, иначе ждать 20+ секунд
  const level = c.think ?? (c.fast ? 'low' : undefined)
  const think = level && /^gemini-(3|flash)/.test(p.model) && !noThinkCfg.has(p.model) ? { thinkingConfig: { thinkingLevel: level } } : {}
  const body = (cfg: object) => ({
    systemInstruction: { parts: [{ text: c.system }] },
    ...(c.grounded ? { tools: [{ google_search: {} }] } : {}),
    contents: [{ role: 'user', parts: [...(c.image ? [{ inlineData: { mimeType: 'image/png', data: c.image } }] : []), ...(c.audio ? [{ inlineData: { mimeType: c.audio.mime, data: c.audio.data } }] : []), { text: c.user }] }],
    // Думающие модели тратят часть лимита на размышления: даём запас
    generationConfig: { temperature: 0.4, maxOutputTokens: Math.max(8192, c.maxTokens * 4), ...(c.json ? { responseMimeType: 'application/json' } : {}), ...cfg },
  })
  const url = `${GEMINI}/models/${encodeURIComponent(p.model)}:generateContent`
  if (c.onDelta && !c.json) {
    const part = (j: unknown) => ((j as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }).candidates?.[0]?.content?.parts ?? []).filter((x) => !x.thought).map((x) => x.text ?? '').join('')
    try {
      return await sse(url.replace(':generateContent', ':streamGenerateContent?alt=sse'), { 'x-goog-api-key': p.key }, body(think), c, part)
    } catch (e) {
      if (!(e instanceof CloudError) || e.kind !== 'bad') throw e
    }
  }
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
  const body = {
    model: p.model,
    messages: [{ role: 'system', content: c.system }, { role: 'user', content: c.user }],
    max_tokens: Math.max(1024, c.maxTokens * 2),
    temperature: 0.4,
    ...(c.json ? { response_format: { type: 'json_object' } } : {}),
    // gpt-oss на Groq думает перед ответом: для быстрых ответов — коротко
    ...(p.provider === 'groq' && /gpt-oss/.test(p.model) ? { reasoning_effort: c.fast ? 'low' : 'medium' } : {}),
  }
  const url = `${base.replace(/\/+$/, '')}/chat/completions`
  if (c.onDelta && !c.json) {
    try {
      return await sse(url, { Authorization: `Bearer ${p.key}` }, { ...body, stream: true }, c, (j) => (j as { choices?: { delta?: { content?: string } }[] }).choices?.[0]?.delta?.content ?? '')
    } catch (e) {
      // Поток не пошёл (сервис не умеет или прокси режет) — обычным ответом
      if (!(e instanceof CloudError) || e.kind !== 'bad') throw e
    }
  }
  const data = (await post(url, { Authorization: `Bearer ${p.key}` }, body, c.timeoutMs)) as { choices?: { message?: { content?: string } }[] }
  const text = data.choices?.[0]?.message?.content ?? ''
  if (!text.trim() && !c.ping) throw new CloudError('empty', 'bad', 'Пустой ответ модели')
  return text
}

/** Ответ потоком (SSE): текст показывается по мере написания. */
async function sse(url: string, headers: Record<string, string>, body: object, c: Call, pick: (j: unknown) => string): Promise<string> {
  const ctl = new AbortController()
  const id = setTimeout(() => ctl.abort(), c.timeoutMs)
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal })
  } catch (e) {
    clearTimeout(id)
    throw new CloudError((e as Error).name === 'AbortError' ? 'timeout' : 'fetch failed', (e as Error).name === 'AbortError' ? 'net' : 'cors')
  }
  if (!res.ok || !res.body) { clearTimeout(id); throw classify(res.status, await res.text().catch(() => '')) }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) {
        const d = line.replace(/^data:\s*/, '').trim()
        if (!line.startsWith('data:') || !d || d === '[DONE]') continue
        try { text += pick(JSON.parse(d)); c.onDelta?.(text) } catch { /* неполный кусок */ }
      }
    }
  } finally {
    clearTimeout(id)
  }
  if (!text.trim()) throw new CloudError('empty', 'bad', 'Пустой ответ модели')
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

/** Кто ответил последним и за сколько: видно человеку под ответом. */
export const useLastCall = create<{ provider?: Provider; ms?: number }>(() => ({}))

/** Последний отказ облака: показать человеку честную причину, а не молча подсунуть шаблон. */
export const useLastFail = create<{ provider?: Provider; kind?: CloudKind; at?: number }>(() => ({}))

async function timed(p: CloudPrefs, c: Call): Promise<string> {
  const t0 = performance.now()
  try {
    const out = await once(p, c)
    const ms = Math.round(performance.now() - t0)
    useLastCall.setState({ provider: p.provider, ms })
    // Замеряем только быстрые ответы: по ним решаем, когда звать запасного
    if (c.fast && !c.onDelta && !c.ping && c.maxTokens <= SHORT_TOKENS) noteLatency(p.provider, ms)
    if (c.use) spend(c.use, p.provider)
    return out
  } catch (e) {
    useLastFail.setState({ provider: p.provider, kind: e instanceof CloudError ? e.kind : 'net', at: Date.now() })
    if (e instanceof CloudError && (e.kind === 'limit' || e.kind === 'nofree')) {
      useCloud.setState((s) => ({ paused: { ...s.paused, [p.provider]: Date.now() + 60_000 } }))
      if (p.provider === 'gemini' && e.kind === 'limit' && /day|daily|PerDay/i.test(e.detail)) limitHit('gemini')
    }
    throw e
  }
}

/** Если быстрый молчит дольше этого, параллельно спрашиваем следующего и берём первый ответ. */
const HEDGE_MS = 2500
/** DeepSeek главный и думает дольше Groq: запасного зовём, только если DeepSeek совсем завис. */
const HEDGE_DEEPSEEK_MS = 9000
/** Короткие ответы (понять дело, вопросы): по ним копим замеры времени. Длинные (этап плана) сравнивать с ними нельзя. */
const SHORT_TOKENS = 700

/** Просьба найти что-то в интернете: свежие факты нужны из поиска, а не из памяти модели. */
export const wantsSearch = (text: string) => /в\s+интернете|в\s+сети|загугл|погугл|поищи|найди|найти|узнай|свеж\S*\s+(?:данн|новост|цен)|актуальн/i.test(text)

/** Gemini ищет в Google и коротко пересказывает найденное. Пусто, если Gemini нет или поиск не ответил. */
async function searchFacts(query: string): Promise<string> {
  const g = allKeys().filter(usable).find((p) => p.provider === 'gemini')
  if (!g) return ''
  try {
    return (await once(g, {
      system: 'Ты помощник по поиску. Найди в Google свежие точные факты по запросу и перескажи их по-русски коротко: цифры, названия, даты. Без вступлений.',
      user: query, json: false, maxTokens: 700, timeoutMs: 20000, fast: true, grounded: true,
    })).trim()
  } catch { return '' }
}

/** Спросить облако. Идём по связке ключей: не ответил один (лимит, сбой, нет модели) — спрашиваем следующего.
 * Для быстрых ответов не ждём зависшего: через 2,5 с подключаем запасного и берём того, кто ответит первым.
 * Бросает CloudError, если не ответил никто; лимит ставит этот сервис на паузу на минуту. */
export async function cloudAsk(c: Call & { role?: 'fast' | 'heavy' | 'review'; search?: boolean }): Promise<string> {
  const all = routeOf(c.role ?? (c.fast ? 'fast' : 'heavy'))
  // Квота Gemini бережётся под значки, голос и поиск: работу, которую могут сделать другие, отдаём им
  const avoid = [...(c.avoid ?? []), ...(c.use && !quotaOk(c.use) ? ['gemini' as Provider] : [])]
  const kept = avoid.length ? all.filter((p) => !avoid.includes(p.provider)) : all
  const route = kept.length ? kept : all
  if (!route.length) throw new CloudError('off', 'auth')
  // «Найди в интернете…»: сначала Gemini ищет в Google, потом главный ИИ (DeepSeek) отвечает по найденному
  const search = c.role !== 'review' && (c.search ?? wantsSearch(c.user))
  if (search && route[0].provider !== 'gemini') {
    const facts = await searchFacts(c.user)
    if (facts) c = { ...c, user: `${c.user}\n\nСвежие данные из поиска Google (опирайся на них, а не на память):\n${facts}` }
  } else if (search && route[0].provider === 'gemini' && !c.json) {
    c = { ...c, grounded: true }
  }
  // Запасного зовём, когда главный превысил своё обычное время на этом устройстве (по замерам), а не по жёсткому таймеру
  const fixed = route[0].provider === 'deepseek' ? HEDGE_DEEPSEEK_MS : HEDGE_MS
  const hedgeMs = c.maxTokens <= SHORT_TOKENS ? hedgeDelay(route[0].provider, fixed) : fixed
  if ((c.role ?? (c.fast ? 'fast' : 'heavy')) === 'fast' && route.length > 1 && !c.onDelta) {
    // Быстрый ответ: каждому не больше 12 с, запасной стартует, если первый молчит 2,5 с
    const short = { ...c, timeoutMs: Math.min(c.timeoutMs, route[0].provider === 'deepseek' ? 25000 : 12000) }
    return new Promise<string>((resolve, reject) => {
      let left = 2
      let done = false
      let last: unknown
      const fail = (e: unknown) => { last = e; if (--left === 0 && !done) { done = true; reject(last) } }
      const win = (t: string) => { if (!done) { done = true; resolve(t) } }
      let second = false
      const start2 = () => { if (second || done) return; second = true; timed(route[1], short).then(win, fail) }
      timed(route[0], short).then(win, (e) => { start2(); fail(e) })
      setTimeout(start2, hedgeMs)
    }).catch(async (e) => {
      for (const p of route.slice(2)) { try { return await timed(p, c) } catch (x) { e = x } }
      throw e
    })
  }
  let last: unknown
  for (const p of route) {
    try {
      return await timed(p, c)
    } catch (e) {
      last = e
    }
  }
  throw last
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
  useCloud.setState({ checking: true, error: undefined, detail: undefined, step: 'Проверяю ключ…' })
  const info = PROVIDERS.find((x) => x.id === input.provider)!
  const draft: CloudPrefs = { provider: input.provider, key, model: input.model?.trim() || info.model, base: input.base?.trim() ?? '', heavyOnly: useCloud.getState().prefs?.heavyOnly ?? false }
  try {
    // Gemini: список моделей приходит только на рабочий ключ. Сначала «lite» — отвечает быстрее всех
    // и почти всегда есть в бесплатном тарифе; потом в фоне пробуем модель посильнее.
    const listed = draft.provider === 'gemini' && !draft.model ? await geminiModels(key) : null
    const keyOk = !!listed
    if (keyOk) useCloud.setState({ step: 'Ключ рабочий. Подбираю бесплатную модель…' })
    // DeepSeek меняет имена моделей: пробуем нынешнее и прежнее
    const tries = listed ? liteFirst(listed).slice(0, 6) : draft.provider === 'deepseek' && !input.model?.trim() ? ['deepseek-flash', 'deepseek-chat'] : [draft.model]
    let last: CloudError | null = null
    const seen: CloudError[] = []
    for (const model of tries) {
      try {
        if (keyOk) useCloud.setState({ step: `Пробую ${model}…` })
        await pingWithWait(draft, model)
        const prefs = { ...draft, model }
        saveKey(prefs)
        useCloud.setState({ checking: false, error: undefined, detail: undefined, pauseUntil: 0, step: undefined })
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
    const text = draft.provider === 'mistral' && err.kind === 'auth' ? MISTRAL_AUTH : draft.provider === 'deepseek' && err.kind === 'nofree' ? DEEPSEEK_PAY : human[err.kind]
    useCloud.setState({ checking: false, error: text, detail: err.detail || err.message, step: undefined })
    return false
  }
}

const DEEPSEEK_PAY = 'Ключ рабочий, но на балансе DeepSeek пока ноль: бесплатного тарифа у DeepSeek нет. Пополните баланс от 2 $ в разделе Top up на platform.deepseek.com и нажмите «Попробовать ещё раз».'

const MISTRAL_AUTH = 'Mistral пока не принимает ключ. Проверьте две вещи: в console.mistral.ai выбран бесплатный план Experiment (Admin → Billing → Experiment, подтверждение по телефону) и ключ создан уже после этого. Новый ключ иногда включается до 5 минут — тогда просто нажмите «Попробовать ещё раз» чуть позже.'

/** Проверка связи. Новый ключ Mistral включается пару минут: на 401 ждём и пробуем снова, до ~2 минут. */
async function pingWithWait(draft: CloudPrefs, model: string) {
  const tries = draft.provider === 'mistral' ? 5 : 1
  for (let i = 0; ; i++) {
    try {
      return await once({ ...draft, model }, { system: 'Ты проверка связи.', ...PING })
    } catch (e) {
      if (!(e instanceof CloudError) || e.kind !== 'auth' || i >= tries - 1) throw e
      for (let s = 30; s > 0; s -= 5) {
        useCloud.setState({ step: `Mistral ещё включает новый ключ, это бывает 1–3 минуты. Пробую снова через ${s} с… (попытка ${i + 2} из ${tries})` })
        await new Promise((r) => setTimeout(r, 5000))
      }
    }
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
      const cur = allKeys().find((x) => x.key === p.key)
      if (!cur) return
      saveKey({ ...cur, model })
      return
    } catch { /* остаёмся на lite */ }
  }
}

/** Сохранить ключ: тот же сервис — заменяем, новый сервис — добавляем в связку. */
function saveKey(p: CloudPrefs) {
  const s = useCloud.getState()
  if (!s.prefs || s.prefs.provider === p.provider) {
    try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* ничего */ }
    useCloud.setState({ prefs: p })
  } else {
    const team = [...s.team.filter((t) => t.provider !== p.provider), p]
    try { localStorage.setItem(TEAM, JSON.stringify(team)) } catch { /* ничего */ }
    useCloud.setState({ team })
  }
}

/** Отключить один сервис (или все, если не сказано какой). Главным становится следующий. */
export function disconnectCloud(provider?: Provider) {
  const s = useCloud.getState()
  const rest = provider ? allKeys(s).filter((p) => p.provider !== provider) : []
  const [prefs, ...team] = rest
  try {
    if (prefs) localStorage.setItem(KEY, JSON.stringify(prefs)); else localStorage.removeItem(KEY)
    if (team.length) localStorage.setItem(TEAM, JSON.stringify(team)); else localStorage.removeItem(TEAM)
  } catch { /* ничего */ }
  useCloud.setState({ prefs: prefs ?? null, team, error: undefined, pauseUntil: 0, paused: {} })
}

export function setHeavyOnly(heavyOnly: boolean) {
  const p = useCloud.getState().prefs
  if (!p) return
  const prefs = { ...p, heavyOnly }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* ничего */ }
  useCloud.setState({ prefs })
}

export const providerOf = (p: CloudPrefs | null) => PROVIDERS.find((x) => x.id === p?.provider)

/** Какой сервис по виду ключа. Только для выбора провайдера, ключ по префиксу не отвергаем. */
export function providerByKey(key: string): Provider {
  const k = key.trim()
  if (/^sk-or-/i.test(k)) return 'openrouter'
  if (/^gsk_/i.test(k)) return 'groq'
  return 'gemini'
}

/** Похоже на целый ключ: длинная строка без пробелов. */
export const looksLikeKey = (key: string) => /^[A-Za-z0-9._\-]{30,}$/.test(key.trim())

/** Зачем этот сервис в связке, простыми словами. */
export const ROLE_ABOUT: Partial<Record<Provider, string>> = {
  gemini: 'Главный мозг: понимает дела, задаёт вопросы как специалист, строит планы',
  groq: 'Самый быстрый: понимает новое дело за секунду, пока вы смотрите на экран',
  openrouter: 'Десятки бесплатных моделей: проверяет планы за главным и подменяет его',
  mistral: 'Европейский: проверяет планы и подменяет других, если у них кончился лимит',
  deepseek: 'Главный мозг, когда подключён: разбирает дела и строит планы. Платный, но копеечный',
}

/** Чем занят каждый подключённый сервис прямо сейчас. */
export function teamRoles(): { p: CloudPrefs; does: string }[] {
  const fast = routeOf('fast')[0]
  const heavy = routeOf('heavy')[0]
  const review = routeOf('review')[0]
  return allKeys().map((p) => {
    const xs = [fast?.provider === p.provider && 'разбирает новые дела', heavy?.provider === p.provider && 'строит планы', review?.provider === p.provider && 'проверяет планы'].filter(Boolean) as string[]
    return { p, does: xs.length ? xs.join(', ') : 'на подмене, если у других лимит' }
  })
}

// ───── Рисование значков ─────
/** Кто рисует SVG лучше: Gemini (верх рейтинга SVG), затем OpenRouter (Kimi и др.), затем Mistral. Groq рисует слабо — не зовём. */
const DRAWERS: Provider[] = ['gemini', 'openrouter', 'mistral']
/** Лучшие бесплатные модели Gemini для рисования, по порядку; последней — модель самого человека. */
const GEMINI_DRAW = ['gemini-3.8-flash', 'gemini-3.6-flash']
const drawSkip = new Set<string>()
/** Какая модель нарисовала последний значок: для строки диагностики. */
export let lastDrawer = ''

/** Попросить нарисовать: идём по художникам и их сильным моделям. Лимит или нет модели — следующая модель, без паузы всего сервиса. */
export async function drawAsk(c: Call): Promise<string> {
  // Сначала лучшие художники, но рисовать может любой подключённый ИИ: без значков лучше не оставаться
  const rank = (p: Provider) => (DRAWERS.includes(p) ? DRAWERS.indexOf(p) : DRAWERS.length)
  const keys = allKeys().filter(usable).sort((a, b) => rank(a.provider) - rank(b.provider))
  if (!keys.length) throw new CloudError('off', 'auth')
  let last: unknown
  for (const p of keys) {
    const models = p.provider === 'gemini' ? [...GEMINI_DRAW, p.model] : p.provider === 'mistral' ? ['mistral-large-latest', p.model] : [p.model]
    for (const model of [...new Set(models.filter(Boolean))]) {
      const id = `${p.provider}:${model}`
      if (drawSkip.has(id)) continue
      try {
        const out = await once({ ...p, model }, c)
        lastDrawer = id
        if (c.use) spend(c.use, p.provider)
        return out
      } catch (e) {
        last = e
        if (p.provider === 'gemini' && e instanceof CloudError && e.kind === 'limit' && /day|daily|PerDay/i.test(e.detail)) limitHit('gemini')
        if (e instanceof CloudError && e.kind === 'model') { drawSkip.add(id); continue }
        if (e instanceof CloudError && (e.kind === 'limit' || e.kind === 'nofree' || e.kind === 'bad' || e.kind === 'net')) continue
        break
      }
    }
  }
  throw last
}

/** Можно ли сейчас рисовать значки: есть любой рабочий ключ ИИ. */
export const canDraw = () => allKeys().filter(usable).length > 0
/** Есть ли художник, который видит картинки (для проверки значка глазами). */
export const canSee = () => allKeys().filter(usable).some((p) => p.provider === 'gemini')

/** Можно ли расшифровать звук: есть рабочий ключ Gemini. */
export const canHear = () => allKeys().filter(usable).some((p) => p.provider === 'gemini')

/** Расшифровка записи голоса: лёгкая Gemini слушает звук и пишет текст дословно. Пусто — не вышло. */
export async function hearAsk(blob: Blob): Promise<string> {
  const g = allKeys().filter(usable).find((p) => p.provider === 'gemini')
  if (!g) return ''
  const data = await blobToBase64(blob)
  const mime = (blob.type || 'audio/webm').split(';')[0]
  const models = [...new Set([...liteFirst([g.model]).filter((m) => /lite/.test(m)), 'gemini-flash-lite-latest', g.model])]
  for (const model of models) {
    try {
      const out = await once({ ...g, model }, { system: 'Ты расшифровываешь голосовые заметки.', user: 'Дословная расшифровка по-русски, с пунктуацией, без комментариев и пояснений. Только сам текст.', json: false, maxTokens: 4000, timeoutMs: 90000, fast: true, audio: { mime, data } })
      spend('hear', 'gemini')
      return out.trim()
    } catch (e) {
      if (e instanceof CloudError && e.kind === 'model') continue
      return ''
    }
  }
  return ''
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(bin)
}

export interface Source { title: string; domain: string; date?: string; facts: string[] }

/** Свежие источники по вопросу: один вызов Gemini с поиском Google. Пусто — нет Gemini, квоты или ответа. */
export async function freshSources(question: string): Promise<Source[]> {
  const g = allKeys().filter(usable).find((p) => p.provider === 'gemini')
  if (!g || !quotaOk('search')) return []
  try {
    const raw = await once(g, {
      system: 'Ты исследователь. Ищешь в Google свежие надёжные источники и выписываешь из них факты с цифрами.',
      user: `Вопрос: ${question}\nНайди 3–5 свежих источников (последние 12–24 месяца; старше — только справочные). Верни ТОЛЬКО JSON-массив без пояснений: [{"title":"…","domain":"site.ru","date":"YYYY-MM","facts":["3–5 фактов с цифрами"]}]`,
      json: false, maxTokens: 1500, timeoutMs: 30000, fast: true, grounded: true,
    })
    spend('search', 'gemini')
    const m = raw.match(/\[[\s\S]*\]/)
    const xs = m ? (JSON.parse(m[0]) as Source[]) : []
    return Array.isArray(xs) ? xs.filter((x) => x && typeof x.domain === 'string' && Array.isArray(x.facts)).map((x) => ({ title: String(x.title ?? '').slice(0, 160), domain: x.domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].slice(0, 60), date: typeof x.date === 'string' ? x.date.slice(0, 7) : undefined, facts: x.facts.map(String).slice(0, 5) })).slice(0, 5) : []
  } catch (e) {
    if (e instanceof CloudError && e.kind === 'limit') limitHit('gemini')
    return []
  }
}
