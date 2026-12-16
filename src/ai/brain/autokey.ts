// Ключ ИИ без ручной возни.
// Google: человек входит своим аккаунтом, а приложение само создаёт на нём проект, включает Gemini API
// и выпускает ключ. Доступ к Google Cloud нужен один раз: сразу после выпуска ключа мы его отзываем.
// OpenRouter: штатный вход OAuth PKCE, ключ приходит в приложение сам.
// Всё идёт прямо из браузера в Google и OpenRouter; ключ хранится только на этом устройстве.

import { connectCloud, useCloud } from './cloud'

/** Публичный идентификатор входа Google (не секрет). Пусто — кнопка Google не показывается. */
export const GOOGLE_CLIENT_ID: string = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '328001943620-g1ktvtiob2jfrp8v52mfeup7ldh7nag9.apps.googleusercontent.com'
export const googleReady = () => !!GOOGLE_CLIENT_ID

const SCOPE = 'https://www.googleapis.com/auth/cloud-platform'
const CRM = 'https://cloudresourcemanager.googleapis.com/v3'
const SU = 'https://serviceusage.googleapis.com/v1'
const AK = 'https://apikeys.googleapis.com/v2'
const API = 'generativelanguage.googleapis.com'
const LABEL = 'aiassist'

type AutoKind = 'cancel' | 'tos' | 'popup' | 'quota' | 'other'
export class AutoKeyError extends Error {
  kind: AutoKind
  detail: string
  constructor(message: string, kind: AutoKind, detail = '') { super(message); this.kind = kind; this.detail = detail }
}

const step = (text: string) => useCloud.setState({ checking: true, error: undefined, detail: undefined, step: text })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ——— Вход Google (Google Identity Services, всплывающее окно) ———

interface TokenResponse { access_token?: string; error?: string; error_description?: string }
interface TokenClient { requestAccessToken: (o?: { prompt?: string }) => void }
interface GoogleOAuth2 {
  initTokenClient: (c: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type?: string; message?: string }) => void }) => TokenClient
  revoke: (token: string, done?: () => void) => void
}
const gis = () => (window as unknown as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google?.accounts?.oauth2

let gisLoading: Promise<void> | null = null
/** Скрипт входа Google. Грузим заранее, чтобы окно входа открылось прямо по нажатию (иначе браузер его заблокирует). */
export function preloadGoogle(): Promise<void> {
  if (gis()) return Promise.resolve()
  if (gisLoading) return gisLoading
  gisLoading = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => { gisLoading = null; reject(new AutoKeyError('Не удалось загрузить вход Google. Проверьте интернет.', 'other')) }
    document.head.appendChild(s)
  })
  return gisLoading
}

function googleToken(): Promise<string> {
  const o = gis()
  if (!o) return Promise.reject(new AutoKeyError('Вход Google ещё загружается, нажмите ещё раз.', 'other'))
  return new Promise((resolve, reject) => {
    const client = o.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        if (r.access_token) resolve(r.access_token)
        else reject(new AutoKeyError(r.error === 'access_denied' ? 'Вы не дали доступ, ключ не создан.' : 'Google не дал доступ.', r.error === 'access_denied' ? 'cancel' : 'other', r.error_description || r.error || ''))
      },
      error_callback: (e) => reject(e?.type === 'popup_failed_to_open'
        ? new AutoKeyError('Браузер заблокировал окно входа Google. Разрешите всплывающие окна для этого сайта и нажмите ещё раз.', 'popup')
        : new AutoKeyError('Окно входа закрыто, ключ не создан.', 'cancel', e?.message || e?.type || '')),
    })
    client.requestAccessToken({ prompt: 'consent' })
  })
}

// ——— Google Cloud: проект → Gemini API → ключ ———

async function call<T>(token: string, url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const text = await r.text()
  const data = text ? JSON.parse(text) : {}
  if (!r.ok) throw cloudError(r.status, data?.error?.message ?? text)
  return data as T
}

function cloudError(status: number, msg: string): AutoKeyError {
  if (/terms of service|tos/i.test(msg)) return new AutoKeyError(TOS, 'tos', msg)
  if (/quota|limit/i.test(msg) && status !== 401) return new AutoKeyError('В вашем аккаунте Google кончился лимит проектов. Удалите ненужный проект в console.cloud.google.com или получите ключ вручную.', 'quota', msg)
  return new AutoKeyError('Google не дал создать ключ.', 'other', `${status}: ${msg}`)
}

const TOS = 'Google просит один раз принять условия Google Cloud. Откройте console.cloud.google.com, нажмите «Agree and continue», вернитесь сюда и нажмите кнопку ещё раз.'

interface Op { name: string; done?: boolean; error?: { message?: string; code?: number }; response?: Record<string, unknown> }

async function until(token: string, base: string, op: Op, what: string): Promise<Op> {
  let cur = op
  for (let i = 0; !cur.done; i++) {
    if (i > 60) throw new AutoKeyError(`Google слишком долго ${what}. Попробуйте ещё раз через минуту.`, 'other')
    await wait(i < 5 ? 1000 : 2000)
    cur = await call<Op>(token, `${base}/${cur.name}`)
  }
  if (cur.error) throw cloudError(cur.error.code ?? 400, cur.error.message ?? '')
  return cur
}

const rnd = () => Math.random().toString(36).slice(2, 8)

/** Наш проект с прошлого раза или новый. */
async function project(token: string): Promise<string> {
  const found = await call<{ projects?: { projectId: string; state?: string }[] }>(token, `${CRM}/projects:search?query=${encodeURIComponent(`labels.app:${LABEL}`)}`).catch(() => ({ projects: [] }))
  const mine = found.projects?.find((p) => p.state === 'ACTIVE')
  if (mine) return mine.projectId
  step('Создаю для вас проект в Google…')
  const projectId = `ai-assist-${rnd()}${rnd()}`.slice(0, 26)
  const op = await call<Op>(token, `${CRM}/projects`, { method: 'POST', body: { projectId, displayName: 'AI Assist', labels: { app: LABEL } } })
  await until(token, CRM, op, 'создаёт проект')
  return projectId
}

async function enable(token: string, projectId: string) {
  step('Включаю Gemini в проекте…')
  const op = await call<Op>(token, `${SU}/projects/${projectId}/services/${API}:enable`, { method: 'POST', body: {} })
  await until(token, SU, op, 'включает Gemini')
}

async function newKey(token: string, projectId: string): Promise<string> {
  step('Выпускаю ваш личный ключ…')
  const op = await call<Op>(token, `${AK}/projects/${projectId}/locations/global/keys`, {
    method: 'POST',
    // Ключ годится только для Gemini: даже если утечёт, другим сервисам Google он бесполезен
    body: { displayName: 'AI Assist', restrictions: { apiTargets: [{ service: API }] } },
  })
  const done = await until(token, AK, op, 'выпускает ключ')
  const res = done.response as { name?: string; keyString?: string } | undefined
  if (res?.keyString) return res.keyString
  if (!res?.name) throw new AutoKeyError('Google не вернул ключ.', 'other', JSON.stringify(done.response ?? {}))
  const got = await call<{ keyString: string }>(token, `${AK}/${res.name}/keyString`)
  return got.keyString
}

/** Вся цепочка по нажатию «Войти через Google». true — ключ подключён. */
export async function googleAutoKey(): Promise<boolean> {
  let token = ''
  try {
    await preloadGoogle()
    token = await googleToken()
    step('Вы вошли. Готовлю ключ, это около минуты…')
    const id = await project(token)
    await enable(token, id)
    const key = await newKey(token, id)
    revoke(token); token = ''
    // Новый ключ и только что включённый Gemini доходят до серверов Google не сразу: ждём и пробуем ещё
    for (let i = 0; i < 8; i++) {
      if (await connectCloud({ provider: 'gemini', key })) return true
      if (i === 7) break
      for (let s = 15; s > 0; s -= 5) {
        step(`Ключ готов, Google включает его на своих серверах. Проверю снова через ${s} с…`)
        await wait(5000)
      }
    }
    return false
  } catch (e) {
    const err = e instanceof AutoKeyError ? e : new AutoKeyError('Не получилось создать ключ.', 'other', String(e))
    useCloud.setState({ checking: false, step: undefined, error: err.kind === 'cancel' ? undefined : err.message, detail: err.kind === 'cancel' ? undefined : err.detail })
    return false
  } finally {
    if (token) revoke(token)
  }
}

function revoke(token: string) {
  try { gis()?.revoke(token) } catch { /* токен и так живёт час */ }
}

// ——— OpenRouter: вход OAuth PKCE ———

const OR_VERIFIER = 'delegio:or:verifier'

const b64url = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Где ждём человека обратно: та же страница без лишних параметров. */
export const backUrl = () => location.origin + location.pathname

/** Уйти на страницу входа OpenRouter. Вернётся сюда же с ?code=… */
export async function openrouterLogin() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  try { localStorage.setItem(OR_VERIFIER, verifier) } catch { /* приватный режим: вход не завершится */ }
  const q = new URLSearchParams({ callback_url: backUrl(), code_challenge: challenge, code_challenge_method: 'S256', key_label: 'AI Assist' })
  location.assign(`https://openrouter.ai/auth?${q}`)
}

/** Мы вернулись со входа OpenRouter? Тогда экран ключей надо показать. */
export function openrouterReturning(): boolean {
  try { return /[?&]code=/.test(location.search) && !!localStorage.getItem(OR_VERIFIER) } catch { return false }
}

/** Снято при загрузке страницы, до того как код уберём из адреса. */
export const cameFromOpenrouter = typeof location !== 'undefined' && openrouterReturning()

/** Обменять код на ключ и подключить. Вызывается один раз при старте. */
export async function finishOpenrouter(): Promise<boolean> {
  if (!openrouterReturning()) return false
  const q = new URLSearchParams(location.search)
  const code = q.get('code') ?? ''
  const verifier = localStorage.getItem(OR_VERIFIER) ?? ''
  localStorage.removeItem(OR_VERIFIER)
  q.delete('code'); q.delete('state')
  history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash)
  step('Вы вошли в OpenRouter. Получаю ключ…')
  try {
    const r = await fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    })
    const data = await r.json().catch(() => ({})) as { key?: string; error?: { message?: string } }
    if (!r.ok || !data.key) throw new Error(data.error?.message || `HTTP ${r.status}`)
    return await connectCloud({ provider: 'openrouter', key: data.key })
  } catch (e) {
    useCloud.setState({ checking: false, step: undefined, error: 'OpenRouter не выдал ключ. Нажмите «Войти через OpenRouter» ещё раз.', detail: String(e instanceof Error ? e.message : e) })
    return false
  }
}

// ——— Мастер для сервисов без входа: ключ сам подхватывается из буфера ———

/** Похож ли текст на ключ именно этого сервиса (чтобы не вставить из буфера что попало). */
export function keyFor(provider: string, text: string): boolean {
  const k = text.trim()
  if (!/^[A-Za-z0-9._-]{24,}$/.test(k)) return false
  switch (provider) {
    case 'groq': return /^gsk_/.test(k)
    case 'openrouter': return /^sk-or-/.test(k)
    case 'gemini': return /^AIza/.test(k)
    case 'deepseek': return /^sk-[a-f0-9]{20,}$/i.test(k)
    case 'mistral': return /^[A-Za-z0-9]{32}$/.test(k)
    default: return false
  }
}
