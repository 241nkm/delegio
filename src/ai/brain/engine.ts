// «Мозг» ассистента: бесплатная модель, которая работает на самом устройстве.
// Два пути, оба без отправки текстов наружу:
//   chrome — встроенный ИИ браузера (Chrome Prompt API), если он уже готов работать на русском;
//   webllm — открытая модель Qwen 3.5, скачивается один раз в кэш браузера и считает на видеокарте.
// Если ни один путь недоступен или модель выключена, ассистент работает по правилам, как раньше.
// Настройка хранится отдельно от данных: модель привязана к устройству, а не к записям.

import { create } from 'zustand'
import { builtinLM, detect, RU, type DeviceInfo } from './device'
import { modelByKey, modelId, type ModelKey } from './models'
import { cloudAsk, cloudReady, useCloud, type Provider } from './cloud'
import type { Use } from './quota'
import { contextLine, PERSONA, profileLine } from './persona'

export type Backend = 'webllm' | 'chrome'
export type BrainStatus = 'off' | 'loading' | 'ready' | 'error'

export interface BrainPrefs {
  on: boolean
  backend: Backend
  model: ModelKey
  /** Можно искать в открытых источниках (Википедия, Open Library): уходит только запрос. */
  web: boolean
}

export interface BrainState {
  status: BrainStatus
  /** 0…1 во время загрузки. */
  progress: number
  /** Что сейчас происходит, для подписи под полосой. */
  text: string
  device: DeviceInfo | null
  prefs: BrainPrefs
  /** Модель занята ответом. */
  busy: boolean
  error?: string
  /** Модель, на которой приложение вылетело при загрузке: предлагаем выбрать меньше. */
  crashed?: ModelKey
}

const KEY = 'delegio:brain'
const DEFAULT: BrainPrefs = { on: false, backend: 'webllm', model: 'lite', web: true }

function loadPrefs(): BrainPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...DEFAULT, ...JSON.parse(raw) } : DEFAULT
  } catch {
    return DEFAULT
  }
}
function savePrefs(p: BrainPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* приватный режим: просто не запомним */ }
}

export const useBrain = create<BrainState>(() => ({ status: 'off', progress: 0, text: '', device: null, prefs: loadPrefs(), busy: false }))

const set = (p: Partial<BrainState>) => useBrain.setState(p)

// ───── Двигатели ─────

interface Runner {
  json(system: string, user: string, schema: object, maxTokens: number): Promise<string>
  /** Свободный текст по кусочкам: onDelta получает всё, что написано к этому моменту. */
  text(system: string, user: string, maxTokens: number, onDelta: (sofar: string) => void): Promise<string>
  unload(): Promise<void>
}

type WebLLM = typeof import('@mlc-ai/web-llm')
let webllm: Promise<WebLLM> | null = null
const lib = () => (webllm ??= import('@mlc-ai/web-llm'))

async function startWebLLM(key: ModelKey, f16: boolean): Promise<Runner> {
  const w = await lib()
  const id = modelId(modelByKey(key), f16)
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const engine = await w.CreateWebWorkerMLCEngine(worker, id, {
    initProgressCallback: (r) => set({ progress: r.progress, text: progressText(r.text, r.progress) }),
  })
  return {
    async json(system, user, schema, maxTokens) {
      const r = await engine.chat.completions.create({
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0.3,
        max_tokens: maxTokens,
        response_format: { type: 'json_object', schema: JSON.stringify(schema) },
        extra_body: { enable_thinking: false },
      })
      return r.choices[0]?.message?.content ?? ''
    },
    async text(system, user, maxTokens, onDelta) {
      const chunks = await engine.chat.completions.create({
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0.5,
        max_tokens: maxTokens,
        stream: true,
        extra_body: { enable_thinking: false },
      })
      let out = ''
      for await (const c of chunks) {
        out += c.choices[0]?.delta?.content ?? ''
        onDelta(out)
      }
      return out
    },
    async unload() {
      await engine.unload()
      worker.terminate()
    },
  }
}

interface LMSession {
  prompt(text: string, o?: object): Promise<string>
  promptStreaming(text: string, o?: object): AsyncIterable<string>
  clone(): Promise<LMSession>
  destroy(): void
}
async function startChrome(system: string): Promise<Runner> {
  const lm = builtinLM() as unknown as { create(o: object): Promise<LMSession> }
  const base = await lm.create({
    ...RU,
    initialPrompts: [{ role: 'system', content: system }],
    monitor(m: EventTarget) {
      m.addEventListener('downloadprogress', (e) => {
        const p = (e as unknown as { loaded: number }).loaded
        set({ progress: p, text: progressText('', p) })
      })
    },
  })
  return {
    async json(system, user, schema) {
      const s = await base.clone()
      try {
        // Задание у каждого вызова своё (вопросы, план, разбор дела), поэтому идёт вместе с запросом
        return await s.prompt(`${system}\n\n${user}`, { responseConstraint: schema })
      } finally {
        s.destroy()
      }
    },
    async text(system, user, _maxTokens, onDelta) {
      const s = await base.clone()
      try {
        let out = ''
        for await (const c of s.promptStreaming(`${system}\n\n${user}`)) {
          // В Chrome куски бывают и приращениями, и целым текстом: берём то, что длиннее.
          out = c.startsWith(out) ? c : out + c
          onDelta(out)
        }
        return out
      } finally {
        s.destroy()
      }
    },
    async unload() {
      base.destroy()
    },
  }
}

function progressText(raw: string, p: number): string {
  if (/cache|кэш/i.test(raw) && p > 0.99) return 'Готовлю модель к работе…'
  if (p >= 1) return 'Почти готово…'
  return p > 0 ? `Загружаю модель: ${Math.round(p * 100)}%` : 'Готовлю загрузку…'
}

// ───── Управление ─────

let runner: Runner | null = null
let starting: Promise<boolean> | null = null
/** Общая инструкция для встроенного ИИ Chrome: он хранит её в сессии. */
export const BASE_SYSTEM = 'Ты — личный ассистент в приложении дел. Отвечай только по-русски, коротко и по делу.'

export async function checkDevice(): Promise<DeviceInfo> {
  const d = await detect()
  const prefs = useBrain.getState().prefs
  set({ device: d })
  // Если человек ещё не включал помощника, ставим то, что подходит устройству:
  // встроенный ИИ браузера (ничего не качать), иначе модель по силам устройства.
  if (!prefs.on) {
    const backend: Backend = d.builtin !== 'no' ? 'chrome' : 'webllm'
    set({ prefs: { ...prefs, backend, model: d.recommend ?? prefs.model } })
  }
  return d
}

/** Включает модель. Первый раз скачивает её; дальше берёт из кэша браузера. */
export function enable(p: Partial<BrainPrefs> = {}): Promise<boolean> {
  const prefs = { ...useBrain.getState().prefs, ...p, on: true }
  savePrefs(prefs)
  set({ prefs })
  return start()
}

// Защита от вылета: большая модель может не поместиться в память телефона, и браузер закрывает
// страницу прямо во время загрузки. Перед загрузкой ставим метку, после успеха или ошибки снимаем.
// Если при следующем запуске метка осталась, значит прошлый раз приложение вылетело: сами не грузим.
const LOADING = 'delegio:brain:loading'
const mark = (model: string) => { try { localStorage.setItem(LOADING, JSON.stringify({ model, at: Date.now() })) } catch { /* ничего */ } }
const unmark = () => { try { localStorage.removeItem(LOADING) } catch { /* ничего */ } }
function crashedOn(): string | null {
  try { return (JSON.parse(localStorage.getItem(LOADING) ?? 'null') as { model?: string } | null)?.model ?? null } catch { return null }
}

/** Телефон или планшет: iPad в режиме компьютера тоже. */
export function isPhone(): boolean {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } }
  return nav.userAgentData?.mobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1))
}
/** iPhone и iPad: Safari даёт странице меньше памяти, чем Android. */
export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}
/** Модели, которые не помещаются в память телефона. */
export const TOO_BIG_FOR_PHONE: ModelKey[] = ['max', 'pro']
/** На iPhone не выдерживает даже «Умная» 1,3 ГБ: остаётся только лёгкая. */
export function tooBigHere(k: ModelKey): boolean {
  return (isIOS() && k !== 'lite') || (isPhone() && TOO_BIG_FOR_PHONE.includes(k))
}

export const CRASH_TEXT = 'Прошлый раз приложение закрылось, пока загружалась модель: похоже, ей не хватило памяти. Я не стал загружать её снова. Выберите модель меньше или удалите эту, чтобы освободить место.'

function start(): Promise<boolean> {
  if (starting) return starting
  starting = (async () => {
    const { prefs } = useBrain.getState()
    const device = useBrain.getState().device ?? (await checkDevice())
    set({ status: 'loading', progress: 0, text: 'Готовлю загрузку…', error: undefined })
    try {
      if (runner) { await runner.unload(); runner = null }
      if (prefs.backend === 'chrome') {
        if (device.builtin === 'no') throw new Error('Встроенный ИИ этого браузера недоступен на русском.')
        runner = await startChrome(BASE_SYSTEM)
      } else {
        if (!device.webgpu) throw new Error(device.why ?? 'Нет WebGPU.')
        mark(prefs.model)
        runner = await startWebLLM(prefs.model, device.f16)
      }
      unmark()
      set({ status: 'ready', progress: 1, text: '', crashed: undefined })
      return true
    } catch (e) {
      unmark()
      runner = null
      set({ status: 'error', error: humanError(e) })
      return false
    } finally {
      starting = null
    }
  })()
  return starting
}

function humanError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/quota|storage|space/i.test(m)) return 'Не хватило места на устройстве для модели. Освободите место или выберите лёгкую модель.'
  if (/fetch|network|Failed to load/i.test(m)) return 'Не получилось скачать модель. Проверьте интернет и попробуйте ещё раз.'
  if (/memory|OOM|device lost|allocate/i.test(m)) return 'Видеокарте не хватило памяти. Выберите модель полегче.'
  return m.length > 160 ? m.slice(0, 160) + '…' : m
}

/** Выключает модель. remove — ещё и стереть скачанные файлы. */
export async function disable(remove = false) {
  const prefs = { ...useBrain.getState().prefs, on: false }
  savePrefs(prefs)
  unmark()
  set({ prefs, status: 'off', progress: 0, text: '', crashed: undefined, error: undefined })
  if (runner) { await runner.unload().catch(() => {}); runner = null }
  if (remove && prefs.backend === 'webllm') {
    const w = await lib()
    const m = modelByKey(prefs.model)
    await Promise.all([m.f16, m.f32].map((id) => w.deleteModelAllInfoInCache(id).catch(() => {})))
  }
}

/** Стереть файлы модели, которая больше не нужна (после перехода на другую). */
/** После вылета: стереть большую модель и включить поменьше. */
export async function downsize(to: ModelKey) {
  const old = useBrain.getState().prefs.model
  set({ crashed: undefined, error: undefined })
  await removeModel(old).catch(() => {})
  return enable({ model: to, backend: 'webllm' })
}

export async function removeModel(key: ModelKey) {
  const w = await lib()
  const m = modelByKey(key)
  await Promise.all([m.f16, m.f32].map((id) => w.deleteModelAllInfoInCache(id).catch(() => {})))
}

/** При запуске приложения: если модель была включена, поднять её из кэша, не мешая первому экрану. */
export function boot() {
  // Безопасный режим: ?safe=1 в адресе выключает модель на устройстве, дела не трогаем
  if (typeof location !== 'undefined' && /[?&]safe=1\b/.test(location.search)) {
    const off = { ...useBrain.getState().prefs, on: false }
    savePrefs(off)
    unmark()
    set({ prefs: off, status: 'error', error: CRASH_TEXT, crashed: useBrain.getState().prefs.model })
    return
  }
  const { prefs } = useBrain.getState()
  if (!prefs.on) { unmark(); return }
  // Прошлая загрузка оборвалась (приложение вылетело) или на телефоне включена слишком большая модель:
  // не грузим сами, иначе вылет повторится при каждом запуске
  const crashed = prefs.backend === 'webllm' ? crashedOn() ?? (tooBigHere(prefs.model) ? prefs.model : null) : null
  if (crashed) {
    unmark()
    set({ status: 'error', error: CRASH_TEXT, crashed: prefs.model })
    return
  }
  const go = () => { void start() }
  const idle = (globalThis as { requestIdleCallback?: (f: () => void, o?: object) => void }).requestIdleCallback
  if (idle) idle(go, { timeout: 4000 })
  else setTimeout(go, 1500)
}

export function setWeb(web: boolean) {
  const prefs = { ...useBrain.getState().prefs, web }
  savePrefs(prefs)
  set({ prefs })
}

const localReady = () => useBrain.getState().status === 'ready' && !!runner
/** Для экранов: умный помощник работает (облако или устройство). */
export function useSmart(): boolean {
  const local = useBrain((s) => s.status === 'ready')
  const cloud = useCloud((s) => !!s.prefs?.key)
  return local || cloud
}

/** Есть чем думать: облако на своём ключе или модель на устройстве. */
export const brainReady = () => localReady() || cloudReady()

export interface AskOpts {
  maxTokens?: number
  timeoutMs?: number
  /** Сложный разбор (вопросы под цель, план, работа за человека): в облако, даже если простое считаем на устройстве. */
  heavy?: boolean
  /** Примеры хороших ответов: только для облака, маленькой модели они мешают. */
  examples?: string
  /** Нужен быстрый ответ, пока человек смотрит на экран. */
  fast?: boolean
  /** Проверка чужого ответа: идёт второму сервису связки. */
  review?: boolean
  /** Сервис тот же, что для сложных разборов, но думать коротко: ответ нужен, пока человек ждёт. */
  quick?: boolean
  /** Фоновая работа (статьи, подготовка к сроку): ждёт, пока человек не ждёт ответа, и идёт по одной. */
  background?: boolean
  /** Какая это работа: для квоты Gemini (ai/brain/quota.ts). */
  use?: Use
  /** Каких сервисов избегать, если есть другие. */
  avoid?: Provider[]
  /** Добавить то, что ассистент знает о человеке (только разбор, планы и помощь по делу). */
  profile?: boolean
}

// ───── Живые запросы важнее фоновых ─────
// Бесплатные лимиты — несколько запросов в минуту. Если фон займёт их, человек будет ждать ответа на своё дело.
let fgBusy = 0
let fgLast = 0
let bgChain: Promise<unknown> = Promise.resolve()

async function fg<T>(run: () => Promise<T>): Promise<T> {
  fgBusy++
  try { return await run() } finally { fgBusy--; fgLast = Date.now() }
}

function bg<T>(run: () => Promise<T>): Promise<T> {
  const go = async () => {
    // Ждём, пока человек 15 с ничего не спрашивал (не дольше 2 минут), и идём по одной
    for (let i = 0; i < 240 && (fgBusy > 0 || Date.now() - fgLast < 15000); i++) await new Promise((r) => setTimeout(r, 500))
    return run()
  }
  const p = bgChain.then(go, go)
  bgChain = p.catch(() => {})
  return p
}

const lane = <T>(o: AskOpts, run: () => Promise<T>) => (o.background ? bg(run) : fg(run))

/** Фоновая работа в общей очереди: ждёт, пока человек не ждёт ответа. */
export const inBackground = <T>(run: () => Promise<T>) => bg(run)

/** Идти ли в облако с этим запросом. */
function useCloudFor(o: AskOpts): boolean {
  if (!cloudReady()) return false
  const p = useCloud.getState().prefs
  return !(p?.heavyOnly && !o.heavy && localReady())
}

function cloudSystem(system: string, o: AskOpts, schema?: object): string {
  // Сначала то, что не меняется от запроса к запросу (рамка, задача, примеры, схема), потом то, что меняется.
  // Одинаковое начало запроса DeepSeek и Gemini узнают и не перечитывают: первый ответ быстрее и почти бесплатно.
  return [PERSONA, 'Задача:', system, o.examples ?? '', schema ? `Ответ — один JSON-объект по этой схеме: ${JSON.stringify(schema)}` : '', contextLine(), o.profile ? profileLine() : ''].filter(Boolean).join('\n\n')
}

// Модель отвечает по одному запросу за раз: очередь, чтобы ответы не перемешались.
let queue: Promise<unknown> = Promise.resolve()

/** Спросить модель и получить JSON по схеме. null — модель недоступна, не ответила вовремя или ответила мусором.
 * Сначала облако на своём ключе (если подключено), при сбое — модель на устройстве. */
export async function askJson<T>(system: string, user: string, schema: object, o: AskOpts = {}): Promise<T | null> {
  if (!brainReady()) return null
  if (useCloudFor(o)) {
    try {
      const out = parseJson<T>(await lane(o, () => cloudAsk({ system: cloudSystem(system, o, schema), user, json: true, maxTokens: o.maxTokens ?? 500, timeoutMs: Math.min(o.timeoutMs ?? 60000, 45000), fast: o.fast || o.quick, role: o.review ? 'review' : o.fast ? 'fast' : 'heavy', use: o.use, avoid: o.avoid })))
      if (out) return out
    } catch { /* облако не ответило: ниже модель на устройстве */ }
  }
  return localJson<T>(system, user, schema, o)
}

function localJson<T>(system: string, user: string, schema: object, o: AskOpts): Promise<T | null> {
  if (!localReady()) return Promise.resolve(null)
  const run = async (): Promise<T | null> => {
    const r = runner
    if (!r) return null
    set({ busy: true })
    try {
      const out = await Promise.race([
        r.json(system, user, schema, o.maxTokens ?? 500),
        new Promise<string>((_, rej) => setTimeout(() => rej(new Error('timeout')), o.timeoutMs ?? 60000)),
      ])
      return parseJson<T>(out)
    } catch {
      return null
    } finally {
      set({ busy: false })
    }
  }
  const p = queue.then(run, run)
  queue = p.catch(() => {})
  return p
}

/** Попросить модель написать текст. onDelta показывает текст по мере написания. null — не получилось. */
export async function askText(system: string, user: string, o: AskOpts & { onDelta?: (s: string) => void } = {}): Promise<string | null> {
  if (!brainReady()) return null
  if (useCloudFor({ ...o, heavy: o.heavy ?? true })) {
    try {
      set({ busy: true })
      // Потоком: текст появляется по мере написания, а не через полминуты целиком
      const out = await lane(o, () => cloudAsk({ system: cloudSystem(system, o), user, json: false, maxTokens: o.maxTokens ?? 900, timeoutMs: 90000, onDelta: o.onDelta, use: o.use, avoid: o.avoid }))
      o.onDelta?.(out)
      return out
    } catch { /* ниже модель на устройстве */ } finally { set({ busy: false }) }
  }
  if (!localReady()) return null
  const run = async (): Promise<string | null> => {
    const r = runner
    if (!r) return null
    set({ busy: true })
    try {
      return await Promise.race([
        r.text(system, user, o.maxTokens ?? 900, o.onDelta ?? (() => {})),
        new Promise<string>((_, rej) => setTimeout(() => rej(new Error('timeout')), o.timeoutMs ?? 180000)),
      ])
    } catch {
      return null
    } finally {
      set({ busy: false })
    }
  }
  const p = queue.then(run, run)
  queue = p.catch(() => {})
  return p
}

/** Достаёт JSON из ответа: модели иногда оборачивают его в ```json … ``` или пишут лишнее вокруг. */
export function parseJson<T>(raw: string): T | null {
  const s = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    return JSON.parse(s.slice(a, b + 1)) as T
  } catch {
    return null
  }
}
