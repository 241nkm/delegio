// Связь с сервером Delegio: аккаунт по нику, связи с людьми, общие дела и пуши при закрытом приложении.
// Приложение по-прежнему работает без сети и хранит всё у себя. Сервер нужен, чтобы приложения членов
// семьи и сотрудников видели поручения друг друга: владелец поручает дело человеку с аккаунтом —
// дело появляется у того в приложении, его отметки «взял», «сдал», «не успеваю» возвращаются владельцу.
// Принять работу (сделать дело зелёным) может только владелец.

import { create } from 'zustand'
import { chatPersonOf, setAppRelay, useStore } from '../store'
import type { Task, TaskShare } from '../types'

export const API: string = import.meta.env.VITE_API ?? 'https://delegio-api.delegio.workers.dev'
const ACCOUNT_KEY = 'delegio:account'
const SEQ_KEY = 'delegio:sync-seq'

export interface Account {
  token: string
  user: { id: string; nick: string; name: string }
}

export interface Contact {
  id: string
  nick: string
  name: string
  status: 'pending_out' | 'pending_in' | 'accepted' | 'removed'
}

interface ServerState {
  account: Account | null
  contacts: Record<string, Contact>
  online: boolean
  lastSync: number | null
  error: string | null
  push: 'off' | 'on' | 'unsupported' | 'denied'
}

const read = <T,>(k: string): T | null => {
  try {
    const s = localStorage.getItem(k)
    return s ? (JSON.parse(s) as T) : null
  } catch {
    return null
  }
}
const write = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, JSON.stringify(v))
  } catch { /* память браузера недоступна */ }
}

export const useServer = create<ServerState>(() => ({
  account: read<Account>(ACCOUNT_KEY),
  contacts: read<Record<string, Contact>>('delegio:contacts') ?? {},
  online: true,
  lastSync: null,
  error: null,
  push: read<string>('delegio:push') === 'on' ? 'on' : 'off',
}))

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const MESSAGES: Record<string, string> = {
  nick_taken: 'Этот ник уже занят',
  bad_nick: 'Ник: от 3 до 24 латинских букв, цифр, точка или _',
  bad_code: 'Неверный или просроченный код',
  no_user: 'Такого ника нет',
  not_connected: 'Человек ещё не принял приглашение',
  self: 'Это ваш собственный ник',
  bad_invite: 'Приглашение устарело: попросите прислать новую ссылку',
  no_invite: 'Приглашения от этого человека нет',
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const acc = useServer.getState().account
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  if (opts.auth !== false && acc) headers.authorization = `Bearer ${acc.token}`
  let res: Response
  try {
    res = await fetch(API + path, { method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'), headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) })
  } catch {
    useServer.setState({ online: false })
    throw new ApiError(0, 'offline', 'Нет связи с сервером')
  }
  useServer.setState({ online: true })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && data.error === 'bad_token') setAccount(null)
    throw new ApiError(res.status, data.error ?? 'error', MESSAGES[data.error] ?? data.message ?? 'Сервер не ответил')
  }
  return data as T
}

function setAccount(acc: Account | null) {
  write(ACCOUNT_KEY, acc)
  if (!acc) { write(SEQ_KEY, null); write('delegio:contacts', null) }
  useServer.setState({ account: acc, ...(acc ? {} : { contacts: {}, push: 'off' as const }) })
}

const deviceName = () => (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : '')

export async function register(nick: string, name: string): Promise<void> {
  const r = await api<Account>('/v1/register', { body: { nick, name, device: deviceName() }, auth: false })
  setAccount(r)
  await acceptPendingInvite()
  void syncNow()
}

export async function loginWithCode(nick: string, code: string): Promise<void> {
  const r = await api<Account>('/v1/login', { body: { nick, code: code.replace(/\D/g, ''), device: deviceName() }, auth: false })
  setAccount(r)
  await acceptPendingInvite()
  void syncNow()
}

export const loginCode = () => api<{ code: string; expiresAt: number }>('/v1/login-code', { body: {} })

export async function logout(): Promise<void> {
  try { await api('/v1/logout', { body: {} }) } catch { /* всё равно выходим */ }
  setAccount(null)
}

/** Контакт по нику человека из «Людей». */
export const contactOf = (contacts: Record<string, Contact>, login?: string): Contact | undefined =>
  login ? Object.values(contacts).find((c) => c.nick === login.toLowerCase()) : undefined

export async function invite(nick: string): Promise<Contact['status']> {
  const r = await api<{ status: Contact['status']; contact: Omit<Contact, 'status'> }>('/v1/contacts/invite', { body: { nick } })
  mergeContacts([{ ...r.contact, status: r.status }])
  return r.status
}

export async function acceptInvite(nick: string): Promise<void> {
  const r = await api<{ status: Contact['status']; contact: Omit<Contact, 'status'> }>('/v1/contacts/accept', { body: { nick } })
  mergeContacts([{ ...r.contact, status: r.status }])
  void syncNow()
}

/** Адрес приложения для приглашений: тот же сайт, где открыто приложение. */
const appUrl = () => (typeof location !== 'undefined' ? location.origin + location.pathname : 'https://241nkm.github.io/delegio/')

/** Ссылка-приглашение: кто откроет её и заведёт ник, сразу окажется на связи со мной. */
export async function inviteLinkUrl(): Promise<string> {
  const acc = useServer.getState().account
  const r = await api<{ token: string }>('/v1/contacts/link', { body: {} })
  return `${appUrl()}?invite=${encodeURIComponent(r.token)}&from=${encodeURIComponent(acc?.user.nick ?? '')}`
}

const INVITE_KEY = 'delegio:invite'

/** Приложение открыли по ссылке-приглашению: запоминаем её до появления ника. */
export function catchInviteFromUrl(): void {
  if (typeof location === 'undefined') return
  const q = new URLSearchParams(location.search)
  const token = q.get('invite')
  if (!token) return
  write(INVITE_KEY, { token, from: (q.get('from') ?? '').toLowerCase() })
  q.delete('invite'); q.delete('from')
  const rest = q.toString()
  history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash)
}

export const pendingInvite = (): { token: string; from: string } | null => read(INVITE_KEY)

/** Принимает сохранённое приглашение, когда у человека уже есть ник. Пригласившего добавляет в «Люди». */
export async function acceptPendingInvite(): Promise<void> {
  const inv = pendingInvite()
  if (!inv || !useServer.getState().account) return
  try {
    const r = await api<{ status: Contact['status']; contact: Omit<Contact, 'status'> }>('/v1/contacts/accept', { body: { token: inv.token } })
    mergeContacts([{ ...r.contact, status: r.status }])
    ensurePerson(r.contact.nick, r.contact.name)
    useStore.getState().say(`Вы на связи с ${r.contact.name || '@' + r.contact.nick}`)
    write(INVITE_KEY, null)
    void syncNow()
  } catch (e) {
    if (e instanceof ApiError && e.status !== 0) {
      write(INVITE_KEY, null)
      useStore.getState().say(e.code === 'self' ? 'Это ваша собственная ссылка: отправьте её другому человеку' : 'Приглашение устарело: попросите прислать новую ссылку')
    }
  }
}

/**
 * Человек с этим ником есть в «Людях». Если там уже есть он же без ника (та же «Айгуль», записанная раньше),
 * связываем его, а не заводим двойника: иначе поручения «Айгуль, …» уходили бы старой записи мимо приложения.
 * Никого похожего нет — добавляем, чтобы ему можно было сразу поручать.
 */
export function ensurePerson(nick: string, name: string): void {
  const st = useStore.getState()
  if (st.people.some((p) => p.login?.toLowerCase() === nick)) return
  const low = (v?: string) => (v ?? '').trim().toLowerCase().replace(/ё/g, 'е')
  const full = low(name)
  const first = full.split(/\s+/)[0]
  const same = full ? st.people.filter((p) => !p.login && (low(p.name) === full || low(p.name).split(/\s+/)[0] === first || low(p.callName) === first)) : []
  if (same.length === 1) { st.updatePerson(same[0].id, { login: nick, channel: 'app' }); return }
  st.addPerson({ name: name || nick, login: nick, channel: 'app' })
}

/** Пригласить по нику прямо из настроек: человек появится в «Людях». */
export async function inviteByNick(nickRaw: string): Promise<Contact['status']> {
  const nick = nickRaw.trim().toLowerCase().replace(/^@/, '')
  const r = await api<{ status: Contact['status']; contact: Omit<Contact, 'status'> }>('/v1/contacts/invite', { body: { nick } })
  mergeContacts([{ ...r.contact, status: r.status }])
  ensurePerson(r.contact.nick, r.contact.name)
  return r.status
}

export async function declineInvite(nick: string): Promise<void> {
  await api('/v1/contacts/decline', { body: { nick } })
  void syncNow()
}

function mergeContacts(list: Contact[]) {
  if (!list.length) return
  queueMicrotask(shareOpen)
  const next = { ...useServer.getState().contacts }
  for (const c of list) next[c.id] = c
  write('delegio:contacts', next)
  useServer.setState({ contacts: next })
  // Связь принята (с любой стороны, в том числе по моей ссылке): человек должен быть в «Людях», иначе ему не поручить
  for (const c of list) if (c.status === 'accepted') ensurePerson(c.nick, c.name)
}

// ——— Общие дела ———

/** Пока приложение само применяет пришедшее с сервера, слежение за изменениями молчит, чтобы не отправить их обратно. */
let applying = false

const SHARED_FIELDS = ['title', 'notes', 'due', 'hasTime', 'why', 'criterion', 'checklist', 'priority'] as const
const payload = (t: Task) => {
  const out: Record<string, unknown> = {}
  for (const k of SHARED_FIELDS) if (t[k] !== undefined) out[k] = t[k]
  return out
}

interface SharedRow {
  id: string
  role: 'owner' | 'assignee'
  owner: { id: string; nick: string }
  assignee: { id: string; nick: string }
  status: TaskShare['status']
  note?: string
  task: Partial<Task> & { title: string }
}

const nameOf = (nick: string) => {
  const p = useStore.getState().people.find((x) => x.login?.toLowerCase() === nick)
  const c = Object.values(useServer.getState().contacts).find((x) => x.nick === nick)
  return p?.name || c?.name || '@' + nick
}

function applyShared(rows: SharedRow[]) {
  if (!rows.length) return
  const st = useStore.getState()
  const now = new Date().toISOString()
  applying = true
  try {
    for (const r of rows) {
      const local = st.tasks.find((t) => t.id === r.id)
      if (r.role === 'assignee') {
        const from = nameOf(r.owner.nick)
        const status: Task['status'] = r.status === 'done' ? 'done' : r.status === 'review' ? 'review' : r.status === 'doing' ? 'doing' : 'todo'
        const share: TaskShare = { role: 'assignee', status: r.status, nick: r.owner.nick, note: r.note }
        if (r.status === 'cancelled') {
          if (local) useStore.getState().updateTask(r.id, { share, status: 'done', doneAt: now }, `${from}: дело отменено`)
          continue
        }
        if (!local) {
          useStore.getState().addTask({
            ...pick(r.task), id: r.id, title: r.task.title, status, source: 'messenger', share,
            history: [{ at: now, text: `Поручил ${from}` }],
          })
        } else {
          const note = local.share?.status !== r.status && r.status === 'done' ? `${from}: работа принята` : undefined
          useStore.getState().updateTask(r.id, { ...pick(r.task), share, status: local.status === 'done' && r.status !== 'done' && r.status !== 'todo' ? 'done' : status }, note)
        }
      } else if (local) {
        const who = nameOf(r.assignee.nick)
        const prev = local.share?.status
        const share: TaskShare = { ...local.share, role: 'owner', status: r.status, nick: r.assignee.nick, note: r.note }
        if (prev === r.status && local.share?.note === r.note) { if (!local.share) useStore.getState().updateTask(r.id, { share }); continue }
        const u = useStore.getState()
        if (r.status === 'doing') u.updateTask(r.id, { share, status: local.status === 'done' ? 'done' : 'doing', announced: true }, `${who}: в работе`)
        else if (r.status === 'review') {
          u.updateTask(r.id, {
            share, status: 'review',
            decision: { kind: 'accept', text: `${who}: готово, примите работу${r.note && r.note !== 'Готово' ? ` («${r.note}»)` : ''}`, note: r.note },
          }, `${who}: готово, ждёт приёмки`)
        } else if (r.status === 'stuck') {
          u.updateTask(r.id, { share, decision: { kind: 'question', text: `${who}: не успеваю${r.note && r.note !== 'Не успеваю' ? ` — «${r.note}»` : ''}` } }, `${who}: не успевает`)
        } else if (r.status === 'todo' && prev && prev !== 'todo') u.updateTask(r.id, { share, status: 'todo' }, `${who}: снова в списке`)
        else u.updateTask(r.id, { share }, r.note && r.note !== local.share?.note ? `${who}: ${r.note}` : undefined)
        // Заметка исполнителя из приложения падает в чат дела
        const pid = local.assigneeId
        if (pid && r.note && r.note !== local.share?.note && !/^(Готово|Не успеваю|Нужно доработать)$/.test(r.note)) {
          useStore.setState((st) => ({ messages: [...st.messages, { id: `sh:${r.id}:${Date.now()}`, personId: pid, at: new Date().toISOString(), from: 'them' as const, text: r.note!, taskId: r.id, state: 'sent' as const }] }))
        }
      }
    }
  } finally {
    applying = false
  }
}

const pick = (t: Partial<Task>): Partial<Task> => {
  const out: Partial<Task> = {}
  for (const k of SHARED_FIELDS) if (t[k] !== undefined) (out as Record<string, unknown>)[k] = t[k]
  return out
}

async function patchShared(id: string, body: Record<string, unknown>) {
  try {
    const r = await api<{ status: TaskShare['status'] }>(`/v1/shared/${id}`, { method: 'PATCH', body })
    applying = true
    try {
      const t = useStore.getState().tasks.find((x) => x.id === id)
      if (t?.share) useStore.getState().updateTask(id, { share: { ...t.share, status: r.status, pending: undefined } })
    } finally { applying = false }
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) markPending(id, body)
  }
}

/** Нет сети — запоминаем отметку и отправим при следующей синхронизации. */
function markPending(id: string, body: Record<string, unknown>) {
  const t = useStore.getState().tasks.find((x) => x.id === id)
  if (!t?.share) return
  applying = true
  try { useStore.getState().updateTask(id, { share: { ...t.share, pending: { ...t.share.pending, ...body } } }) } finally { applying = false }
}

const creating = new Set<string>()

async function shareTask(t: Task, nick: string) {
  if (creating.has(t.id)) return
  creating.add(t.id)
  try {
    await api('/v1/shared', { body: { id: t.id, to: nick, task: payload(t) } })
    applying = true
    try {
      const cur = useStore.getState().tasks.find((x) => x.id === t.id)
      useStore.getState().updateTask(t.id, { share: { role: 'owner', status: 'todo', nick }, announced: true, ...(cur?.decision?.kind === 'draft' ? { decision: undefined } : {}) }, `Отправлено в приложение ${nameOf(nick)}`)
    } finally { applying = false }
    // Текст поручения, подготовленный до отправки дела, уходит первым сообщением в чат дела
    const fresh = useStore.getState().tasks.find((x) => x.id === t.id)
    if (fresh?.share) for (const m of useStore.getState().messages) if (m.taskId === t.id && m.from === 'assistant' && m.via === 'app' && m.text) relaySend(fresh, m.text, m.id)
  } catch (e) {
    if (e instanceof ApiError && e.code === 'exists') {
      applying = true
      try { useStore.getState().updateTask(t.id, { share: { role: 'owner', status: 'todo', nick } }) } finally { applying = false }
    }
  } finally {
    creating.delete(t.id)
  }
}

/** Что из локальных изменений нужно отправить на сервер. */
function outgoing(tasks: Task[], prev: Task[]) {
  const acc = useServer.getState().account
  if (!acc) return
  const before = new Map(prev.map((t) => [t.id, t]))
  for (const t of tasks) {
    const old = before.get(t.id)
    if (old === t) continue
    if (!t.share || !old?.share) continue
    if (t.share.role === 'owner') {
      // Проект отменён: у исполнителя дело отменяется, а не «принято»
      if (t.cancelled && !old.cancelled && t.share.status !== 'cancelled') void patchShared(t.id, { status: 'cancelled' })
      else if (t.status === 'done' && old.status !== 'done' && t.share.status !== 'done') void patchShared(t.id, { status: 'done' })
      else if (t.status === 'doing' && old.status === 'review' && t.share.status === 'review') void patchShared(t.id, { status: 'doing', note: 'Нужно доработать' })
      else if (SHARED_FIELDS.some((k) => JSON.stringify(t[k]) !== JSON.stringify(old[k]))) void patchShared(t.id, { task: payload(t) })
      // Владелец передал дело другому человеку или взял себе: у прежнего исполнителя дело отменяется.
      if (old.assigneeId && t.assigneeId !== old.assigneeId && t.share.status !== 'cancelled') {
        void patchShared(t.id, { status: 'cancelled' }).then(() => {
          applying = true
          try { useStore.getState().updateTask(t.id, { share: undefined }) } finally { applying = false }
        })
      }
    } else if (t.status !== old.status) {
      const map: Record<Task['status'], TaskShare['status']> = { todo: 'todo', doing: 'doing', review: 'review', done: 'review' }
      const want = map[t.status]
      if (want !== t.share.status) void patchShared(t.id, { status: want, ...(t.status === 'done' ? { note: 'Готово' } : {}) })
    }
  }
  // Владелец удалил поручённое дело — у исполнителя оно отменяется.
  const now = new Set(tasks.map((t) => t.id))
  for (const old of prev) if (!now.has(old.id) && old.share?.role === 'owner' && old.share.status !== 'done') void api(`/v1/shared/${old.id}`, { method: 'PATCH', body: { status: 'cancelled' } }).catch(() => {})
}

/**
 * Поручения людям, у которых есть аккаунт и принято приглашение, уходят в их приложение:
 * и новые, и те, что были поручены до того, как человек подключился.
 */
function shareOpen() {
  if (!useServer.getState().account) return
  const { people, tasks } = useStore.getState()
  const contacts = useServer.getState().contacts
  for (const t of tasks) {
    if (t.share || !t.assigneeId || t.status === 'done' || t.announced === false || t.by === 'assistant') continue
    const p = people.find((x) => x.id === t.assigneeId)
    const c = contactOf(contacts, p?.login)
    if (c?.status === 'accepted') void shareTask(t, c.nick)
  }
}

// ——— Чат общего дела ———

const CHAT_OUT = 'delegio:chat-out'
interface ChatOut { taskId: string; id: string; text: string; at: number }

/** Человек на связи: у него есть ник в «Людях» и он принял приглашение. */
export const isLinked = (login?: string): boolean => {
  if (!login || !useServer.getState().account) return false
  return contactOf(useServer.getState().contacts, login)?.status === 'accepted'
}

let flushing = false
/** Отправляет накопленные сообщения чата. Без сети они ждут; дело ещё не дошло до сервера — ждут до часа. */
export async function flushChat(): Promise<void> {
  if (flushing || !useServer.getState().account) return
  flushing = true
  try {
    let list = read<ChatOut[]>(CHAT_OUT) ?? []
    for (const m of [...list]) {
      try {
        await api(`/v1/shared/${m.taskId}/messages`, { body: { id: m.id, text: m.text } })
      } catch (e) {
        if (!(e instanceof ApiError) || e.status === 0) break
        if (e.status === 404 && Date.now() - m.at < 3600e3) continue
      }
      list = list.filter((x) => x.id !== m.id)
      write(CHAT_OUT, list.length ? list : null)
    }
  } finally { flushing = false }
}

function relaySend(t: Task, text: string, messageId: string) {
  const list = read<ChatOut[]>(CHAT_OUT) ?? []
  if (list.some((x) => x.id === messageId)) return
  write(CHAT_OUT, [...list, { taskId: t.id, id: messageId, text, at: Date.now() }])
  void flushChat()
}

setAppRelay({ linked: (p) => isLinked(p.login), send: relaySend })

/** Сообщение из приложения другого человека в чат общего дела. */
function chatIn(m: { taskId: string; msgId: string; text: string; by: string; at?: number }) {
  const st = useStore.getState()
  if (st.messages.some((x) => x.id === m.msgId)) return
  const t = st.tasks.find((x) => x.id === m.taskId)
  const p = chatPersonOf(st.people, t) ?? st.people.find((x) => x.login?.toLowerCase() === m.by)
  if (!p) return
  const open = st.ui.chatTaskId === m.taskId
  const at = new Date(m.at ?? Date.now()).toISOString()
  useStore.setState((s) => ({ messages: [...s.messages, { id: m.msgId, personId: p.id, at, from: 'them' as const, text: m.text, taskId: t?.id, state: 'sent' as const, via: 'app' as const, ...(open ? { seen: new Date().toISOString() } : {}) }] }))
  if (!open) st.say(`${p.name}: «${m.text.length > 60 ? m.text.slice(0, 60) + '…' : m.text}»`, t ? { label: 'Открыть', run: () => useStore.getState().openChat(t.id) } : undefined)
}

/** Исполнитель нажал «Не успеваю» в своём приложении. */
export const cantMakeIt = (taskId: string, note: string) => patchShared(taskId, { status: 'stuck', note })

// ——— Синхронизация ———

interface InboxRow { id: number; kind: string; [k: string]: unknown }

let syncing: Promise<void> | null = null

export function syncNow(): Promise<void> {
  if (!useServer.getState().account) return Promise.resolve()
  if (!syncing) syncing = doSync().finally(() => { syncing = null })
  return syncing
}

async function doSync() {
  // Отметки, не ушедшие без сети, отправляем первыми.
  for (const t of useStore.getState().tasks) if (t.share?.pending) await patchShared(t.id, t.share.pending)
  let since = read<number>(SEQ_KEY) ?? 0
  for (let i = 0; i < 10; i++) {
    let r: { seq: number; more: boolean; contacts: Contact[]; shared: SharedRow[]; inbox: InboxRow[] }
    try {
      r = await api('/v1/sync', { body: { since } })
    } catch (e) {
      useServer.setState({ error: e instanceof Error ? e.message : 'Ошибка' })
      return
    }
    mergeContacts(r.contacts)
    applyShared(r.shared)
    for (const m of r.inbox) {
      if (m.kind === 'shared_msg') chatIn(m as unknown as Parameters<typeof chatIn>[0])
      else if (m.kind === 'contact_accepted') {
        const by = m.by as { nick: string; name: string }
        useStore.getState().say(`${by.name || '@' + by.nick} принял приглашение: теперь можно поручать дела прямо в приложение`)
      }
    }
    since = r.seq
    write(SEQ_KEY, since)
    if (!r.more) break
  }
  useServer.setState({ lastSync: Date.now(), error: null })
  shareOpen()
  void flushChat()
  void pushReminders()
}

// ——— Пуши и напоминания ———

const b64ToBytes = (s: string) => {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0))
}

export function pushSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window
}

export async function enablePush(): Promise<ServerState['push']> {
  if (!pushSupported()) { useServer.setState({ push: 'unsupported' }); return 'unsupported' }
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') { useServer.setState({ push: 'denied' }); return 'denied' }
  const reg = await navigator.serviceWorker.ready
  const { publicKey } = await api<{ publicKey: string }>('/v1/push/key', { auth: false })
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) })
  await api('/v1/push/subscribe', { body: sub.toJSON() })
  write('delegio:push', 'on')
  useServer.setState({ push: 'on' })
  void pushReminders(true)
  return 'on'
}

export async function disablePush(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      await api('/v1/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {})
      await sub.unsubscribe()
    }
  } catch { /* нечего отключать */ }
  write('delegio:push', null)
  useServer.setState({ push: 'off' })
}

export const testPush = () => api<{ delivered: number }>('/v1/push/test', { body: {} })

/** Ближайшие напоминания по моим делам со временем: сервер пришлёт их пушем, даже если приложение закрыто. */
export function reminderItems(tasks: Task[], now = Date.now()) {
  const horizon = now + 7 * 86400e3
  return tasks
    .filter((t) => t.due && t.hasTime && t.status !== 'done' && (!t.assigneeId || t.share?.role === 'assignee'))
    .map((t) => ({ id: t.id, at: new Date(t.due!).getTime(), title: t.title, body: t.share?.role === 'assignee' ? `Поручил ${nameOf(t.share.nick)}` : 'Пора' }))
    .filter((r) => r.at > now - 60e3 && r.at < horizon)
    .slice(0, 200)
}

let lastReminders = ''
async function pushReminders(force = false) {
  if (useServer.getState().push !== 'on' || !useServer.getState().account) return
  const items = reminderItems(useStore.getState().tasks)
  const key = JSON.stringify(items)
  if (!force && key === lastReminders) return
  try {
    await api('/v1/reminders', { method: 'PUT', body: { items } })
    lastReminders = key
  } catch { /* отправим при следующей синхронизации */ }
}

// ——— Запуск ———

let started = false
export function startServerSync(): void {
  if (started || typeof window === 'undefined') return
  started = true
  catchInviteFromUrl()
  void acceptPendingInvite()
  let timer: ReturnType<typeof setTimeout> | null = null
  useStore.subscribe((st, prev) => {
    if (applying || (st.tasks === prev.tasks && st.people === prev.people)) return
    if (st.tasks !== prev.tasks) outgoing(st.tasks, prev.tasks)
    shareOpen()
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void pushReminders(), 3000)
  })
  const tick = () => { if (document.visibilityState === 'visible') void syncNow() }
  window.addEventListener('focus', tick)
  window.addEventListener('online', tick)
  document.addEventListener('visibilitychange', tick)
  setInterval(tick, 15000)
  // Нажатие на уведомление открывает приложение: сразу подтягиваем свежее.
  navigator.serviceWorker?.addEventListener?.('message', (e) => { if ((e.data as { type?: string })?.type === 'sync') void syncNow() })
  tick()
}
