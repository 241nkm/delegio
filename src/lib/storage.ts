// Хранение на устройстве (local-first). Данные пользователя нельзя терять при обновлениях:
// каждое изменение формата получает номер схемы и шаг переноса в migrate().

import { defaultGroups } from '../core/groups'
import type { Data, Decision, Settings, Space } from '../types'

export const SCHEMA = 4
const KEY = 'delegio:v1' // имя ключа не меняется, версия формата лежит внутри записи

const mem: Record<string, string> = {}
const store = {
  get(k: string): string | null {
    try { return localStorage.getItem(k) } catch { return mem[k] ?? null }
  },
  set(k: string, v: string) {
    try { localStorage.setItem(k, v) } catch { mem[k] = v }
  },
}

export const DEFAULT_SPACES: Space[] = [
  { id: 'work', name: 'Работа', type: 'company' },
  { id: 'home', name: 'Дом', type: 'family' },
]

export const DEFAULT_SETTINGS: Settings = {
  userName: '',
  assistantName: '',
  signature: 'owner',
  currency: '₽',
  aiAutonomy: 1,
  workStart: 9,
  workEnd: 19,
  quietFrom: 21,
  quietTo: 8,
  onboarded: false,
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any

/** Перенос данных первой версии (пара «Работа/Дом», поле face) в схему 2. */
function v1to2(d: Any): Any {
  const sp = (x: Any) => {
    const { face, ...rest } = x
    return { ...rest, spaceId: face === 'home' ? 'home' : 'work' }
  }
  const now = new Date().toISOString()
  return {
    ...d,
    schema: 2,
    spaces: DEFAULT_SPACES,
    tasks: (d.tasks ?? []).map((t: Any) => {
      const { needsDecision, proposedDue, checkNote, aiDone: _aiDone, ...rest } = sp(t)
      let decision: Decision | undefined
      if (needsDecision && rest.status !== 'done') {
        if (proposedDue) decision = { kind: 'reschedule', text: needsDecision, due: proposedDue }
        else if (rest.status === 'review') decision = { kind: 'accept', text: needsDecision, note: checkNote }
        else decision = { kind: 'question', text: needsDecision }
      }
      return { ...rest, assigneeId: rest.assigneeId || undefined, decision }
    }),
    people: (d.people ?? []).map((p: Any) => {
      const x = sp(p)
      return { ...x, formal: x.spaceId !== 'home', consent: { status: 'yes', at: now, via: x.channel, text: 'Перенесено из первой версии' } }
    }),
    // Сообщения первой версии остаются историей: в список «К отправке» они не попадают
    messages: (d.messages ?? []).map((m: Any) => ({ ...m, from: m.from === 'them' ? 'them' : 'assistant', state: 'sent', handed: m.from === 'them' ? undefined : 'old' })),
    txns: (d.txns ?? []).map(sp),
    goals: (d.goals ?? []).map(sp),
    events: (d.events ?? []).map(sp),
    inbox: (d.inbox ?? []).map((i: Any) => ({ ...i, spaceId: 'work' })),
    aiLog: (d.aiLog ?? []).map(sp),
    notices: [],
    settings: { ...d.settings, signature: d.settings?.assistantName ? 'name' : 'owner', quietFrom: 21, quietTo: 8, fromV1: true },
  }
}

/** Схема 3: у проекта есть состояние (идёт / завершён / отменён / архив), у сообщений — вложения и «прочитано»,
 *  у владельца — то, что ассистент о нём знает. Ничего не удаляется. */
function v2to3(d: Any): Any {
  const tasks: Any[] = Array.isArray(d.tasks) ? d.tasks : []
  const goals = (Array.isArray(d.goals) ? d.goals : []).map((g: Any) => {
    if (g.status) return g
    const steps = tasks.filter((t) => t.goalId === g.id && !t.recur)
    if (!steps.length || steps.some((t) => t.status !== 'done')) return g
    const doneAt = steps.map((t) => t.doneAt).filter(Boolean).sort().pop()
    return { ...g, status: 'done', ...(doneAt ? { doneAt } : {}) }
  })
  // Старую переписку считаем прочитанной: иначе после обновления везде вспыхнули бы точки «новое»
  const messages = (Array.isArray(d.messages) ? d.messages : []).map((m: Any) => (m.from === 'them' && !m.seen ? { ...m, seen: m.at } : m))
  return { ...d, schema: 3, goals, messages, profile: Array.isArray(d.profile) ? d.profile : [] }
}

/** Схема 4: у сообщений есть автор (общий чат шага: вы, люди, ассистент). Остальное новое вычисляется по ходу. */
function v3to4(d: Any): Any {
  return { ...d, schema: 4, messages: (Array.isArray(d.messages) ? d.messages : []).map((m: Any) => (m.authorId ? m : { ...m, authorId: authorOf(m) })) }
}

const authorOf = (m: Any): string => (m.from === 'them' ? m.personId || 'me' : m.kind === 'system' ? 'assistant' : 'me')

/** Приводит сохранённые данные любой прошлой версии к текущей схеме. null — данные не читаются. */
export function migrate(raw: unknown): Data | null {
  if (!raw || typeof raw !== 'object') return null
  let d = raw as Any
  if (!Array.isArray(d.tasks) || !d.settings) return null
  if ((d.schema ?? 1) < 2) d = v1to2(d)
  if ((d.schema ?? 1) < 3) d = v2to3(d)
  if ((d.schema ?? 1) < 4) d = v3to4(d)
  // Подстраховка: новые поля получают значения по умолчанию, списки всегда существуют
  const spaces: Space[] = Array.isArray(d.spaces) && d.spaces.length ? d.spaces : DEFAULT_SPACES
  const list = (x: Any) => (Array.isArray(x) ? x : [])
  return {
    schema: SCHEMA,
    spaces,
    groups: Array.isArray(d.groups) ? d.groups.map((g: Any) => ({ ...g, memberIds: list(g.memberIds) })) : defaultGroups(spaces, list(d.people)),
    tasks: list(d.tasks).map((t: Any) => ({ ...t, history: list(t.history) })),
    people: list(d.people).map((p: Any) => ({ ...p, facts: list(p.facts), promises: list(p.promises), skills: list(p.skills), formal: p.formal ?? true, consent: p.consent ?? { status: 'none' } })),
    messages: list(d.messages).map((m: Any) => ({ ...m, state: m.state ?? 'sent', sending: undefined, authorId: m.authorId ?? authorOf(m) })),
    txns: list(d.txns),
    goals: list(d.goals),
    events: list(d.events),
    inbox: list(d.inbox),
    aiLog: list(d.aiLog),
    notices: list(d.notices),
    memos: list(d.memos),
    hidden: d.hidden && typeof d.hidden === 'object' ? d.hidden : {},
    profile: list(d.profile),
    settings: { ...DEFAULT_SETTINGS, ...d.settings },
  }
}

/** true — запись сделана более новой версией приложения: читать и перезаписывать её нельзя. */
export let newerData = false

export function loadData(): Data | null {
  const raw = store.get(KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed?.schema === 'number' && parsed.schema > SCHEMA) {
      newerData = true
      return null
    }
    const data = migrate(parsed)
    if (data) return data
  } catch {
    /* запись не читается */
  }
  // Нечитаемую запись не стираем молча: откладываем копию, чтобы её можно было восстановить
  store.set(KEY + ':broken', raw)
  return null
}

export function saveData(d: Data) {
  if (newerData) return
  store.set(KEY, JSON.stringify(d))
}

/** Копия записей перед заменой примером: её можно вернуть в настройках. */
export function backupData(d: Data) {
  store.set(KEY + ':backup', JSON.stringify(d))
}

export function loadBackup(): Data | null {
  const raw = store.get(KEY + ':backup')
  if (!raw) return null
  try { return migrate(JSON.parse(raw)) } catch { return null }
}
