// Состояние приложения и действия. Всё, что ассистент делает с делами и людьми, проходит здесь:
// разбор входящего → привязка к делу и человеку → решение по уровню самостоятельности →
// действие или вопрос владельцу. Каждое действие ассистента пишется в журнал (раздел 10 ТЗ).

import { create } from 'zustand'
import { addDays } from './ai/dates'
import * as say from './ai/compose'
import { helpFor } from './ai/help'
import { MEMO_KINDS } from './ai/life'
import { checkResult, parsePhrase, parseReply, type ParseResult } from './ai/parser'
import { GROUP_COLORS, membersOf } from './core/groups'
import { addMonths, type Plan } from './ai/planner'
import { isChild, roleLabel as roleName } from './ai/roles'
import { handoff, isPending } from './core/channels'
import { tg, tgFile, tgMediaOf, tgSend, tgSendFile, tgUpdates, tokenLooksRight } from './core/telegram'
import { getBlob, putBlob, saveMedia } from './lib/media'
import { canMessage, inQuietHours, isOverdue, levelWith } from './core/metrics'
import { firstName, fmtDate, fmtDue, fmtMoney, plural, uid } from './lib/format'
import { FREE, isUserAction, proGate, proNow, TRIAL_DAYS, type ProAction } from './core/plan'
import { goalActive, goalName } from './core/projects'
import { backupData, loadBackup, loadData, migrate, saveData, SCHEMA } from './lib/storage'
import { makeEmpty, makeSeed } from './seed'
import type { CalEvent, Channel, Data, Goal, Group, Memo, MediaRef, Message, Person, Recur, Space, SpaceType, Task, TaskStatus } from './types'

export type Tab = 'today' | 'projects' | 'people' | 'memory'
export type MoreView = 'menu' | 'tasks' | 'outbox' | 'calendar' | 'money' | 'inbox' | 'week' | 'plans' | 'settings' | 'profile'

/** Цель, которую ассистент сейчас раскладывает на план. */
export interface FlowSeed {
  raw: string
  title: string
  archetype: string
  fit: 'exact' | 'generic'
  spaceId: string
  /** Дело, из которого вырос план: после запуска оно заменяется проектом. */
  fromTaskId?: string
}

export interface Toast {
  text: string
  action?: { label: string; run: () => void }
  /** Сколько держать тост; по умолчанию 4 с, с кнопкой 7 с. */
  ms?: number
}

/** Пока идёт «решение с отменой», отправка ботом откладывается, пока не пройдут 5 секунд. */
let holdOut = false
let held: (() => void)[] = []
let heldTimer: ReturnType<typeof setTimeout> | null = null
const flushHeld = () => {
  if (heldTimer) clearTimeout(heldTimer)
  heldTimer = null
  const run = held
  held = []
  for (const f of run) f()
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushHeld() })

export interface UI {
  /** Пространство по умолчанию для новых записей. */
  spaceId: string
  tab: Tab
  goalId: string | null
  personId: string | null
  /** Человек, раскрытый в списке «Люди». */
  focusPersonId: string | null
  taskId: string | null
  memoId: string | null
  more: MoreView | null
  flow: FlowSeed | null
  toast: Toast | null
  /** Текст, который нужно подставить в строку ассистента. */
  prefill: string | null
  /** Открыть главный экран с фильтром «дела с этим человеком» (из «Людей»). */
  talkWith?: string | null
  /** Открытый чат по делу. */
  chatTaskId?: string | null
  /** Почему открыли «Тариф»: одна фраза наверху. */
  planReason?: ProAction | null
}

const closed = { goalId: null, personId: null, taskId: null, memoId: null, more: null, flow: null } as const

interface Actions {
  setTab(tab: Tab): void
  openGoal(id: string | null): void
  openPerson(id: string | null): void
  focusPerson(id: string | null): void
  /** Главный экран с делами, которые надо обсудить с человеком. */
  talkTo(personId: string): void
  openTask(id: string | null): void
  openMemo(id: string | null): void
  openMore(view: MoreView | null): void
  /** Экран «Тариф» с причиной (какое действие требует Pro). */
  openPlans(reason?: ProAction): void
  startFlow(seed: FlowSeed): void
  closeFlow(): void
  prefill(text: string | null): void
  say(text: string, action?: Toast['action'], ms?: number): void
  /** Открыть чат с исполнителем по делу; null — закрыть. Входящие помечаются прочитанными. */
  openChat(taskId: string | null): void
  /** Сделать сразу, но 5 секунд дать «Отменить»; сообщения уходят только после этого. */
  withUndo(fn: () => void, text?: string): void
  hide(key: string, days: number): void

  apply(r: ParseResult, raw: string): void
  addTask(t: Partial<Task> & { title: string }): Task
  updateTask(id: string, patch: Partial<Task>, note?: string): void
  setStatus(id: string, status: TaskStatus, note?: string): void
  deleteTask(id: string): void
  /** Удалить дело с возможностью вернуть (7 с). Если исполнителю уже писали — готовит ему «отбой», но не отправляет сам. */
  removeTask(id: string): void
  setAssignee(taskId: string, personId: string | undefined): void
  /** Владелец сказал «да» черновику поручения. open — сразу открыть чат с текстом, quiet — без подсказки. */
  sendDraft(taskId: string, text: string, mode?: 'open' | 'quiet'): void
  dropDraft(taskId: string): void
  decide(taskId: string, accept: boolean, note?: string): void
  answer(taskId: string, text: string): void
  /** Готовит напоминание исполнителю; open — сразу открыть чат с текстом. */
  remind(taskId: string, open?: boolean): void
  /** Написать исполнителю по делу: через бота, если человек подключён, иначе открыть его мессенджер с текстом. */
  tell(taskId: string, text: string): void
  /**
   * Сообщение в чате дела с файлами. Через бота уходит само; иначе возвращает 'manual' —
   * тогда экран чата предлагает «Поделиться» (телефон) или открывает мессенджер с текстом.
   */
  sendInChat(taskId: string, text: string, files: File[], duration?: number): Promise<{ message: Message | null; via: 'bot' | 'app' | 'manual' | 'none' }>
  /** Записать ответ исполнителя вручную, с файлами. */
  addTheirs(taskId: string, text: string, files: File[]): Promise<void>
  /** Совместный шаг: кто делает (я и люди). Один человек — обычное поручение, двое и больше — команда. */
  setTeam(taskId: string, who: string[]): void
  /** Вопрос ассистенту в чате шага: ответ приходит туда же, с контекстом проекта. */
  askAssistant(taskId: string, text: string): Promise<void>
  /** Заметка шага: закреплена сверху чата, ассистент её тоже читает. */
  addNote(taskId: string, text: string, priv?: boolean): void
  /** «Что собрать»: заменить список пунктов. */
  setNeed(taskId: string, need: Task['need']): void
  /** Написать человеку без дела: через бота, если подключён, иначе открыть его мессенджер с текстом. */
  write(personId: string, text: string): void
  shiftDue(taskId: string, days: number): void
  moveToTomorrow(ids: string[]): void
  toggleCheck(taskId: string, itemId: string): void
  addCheck(taskId: string, text: string): void
  removeCheck(taskId: string, itemId: string): void

  /** Запускает план: создаёт проект и дела, своё ассистент готовит сразу. Возвращает id проекта. */
  createPlan(plan: Plan, opts: { raw: string; fromTaskId?: string }): string

  addMemo(m: Partial<Memo> & { title: string; until: string }): Memo
  updateMemo(id: string, patch: Partial<Memo>): void
  deleteMemo(id: string): void
  /** Срок продлён: запоминаем новую дату (по обычному сроку действия или названную). */
  renewMemo(id: string, until?: string): void
  snoozeMemo(id: string): void
  memoToTask(id: string, assigneeId?: string): void

  /** Ответ человека. via 'bot' — пришёл через Telegram-бота сам, иначе его записал владелец. */
  incoming(personId: string, text: string, taskId?: string, via?: 'bot'): void
  tick(): void
  undo(logId: string): void
  sendNow(messageId: string): void
  /**
   * Передать готовое сообщение человеку. Мессенджеры к ассистенту ещё не подключены, поэтому он открывает
   * чат с готовым текстом (или копирует текст), а отправляет владелец. said — владелец уже сказал сам.
   */
  handOff(messageId: string, how?: 'copy' | 'said'): void
  /** Не отправлять подготовленное сообщение. */
  skipMessage(messageId: string): void
  dismissNotice(id: string): void

  addPerson(p: Partial<Person> & { name: string }): Person
  /** Есть ли место для ещё одного человека по тарифу. Если нет — подсказывает про Pro и возвращает false. */
  roomForPerson(): boolean
  updatePerson(id: string, patch: Partial<Person>): void
  deletePerson(id: string): void

  addGroup(name: string): Group | null
  updateGroup(id: string, patch: Partial<Pick<Group, 'name' | 'color'>>): void
  deleteGroup(id: string): void
  /** Добавить человека в группу или убрать из неё. */
  toggleMember(groupId: string, personId: string): void
  /**
   * Одно дело всей группе: «Ужин сегодня в 19:00». Создаётся общий проект «Дом: ужин»,
   * у каждого участника — свой шаг с тем же сроком; сообщения уходят всем, ответы видны по каждому.
   */
  sendToGroup(groupId: string, text: string): Goal | null
  /** Отметить дело сделанным за исполнителя (он не ответил, но сделано). */
  doneFor(taskId: string): void
  /** Закрыть все открытые шаги проекта разом. */
  closeGoal(goalId: string): void
  /** Завершить проект: уходит в «Исполненные» одной строкой. Открытые шаги не трогаем. */
  finishGoal(id: string): void
  /** Отменить проект: открытые шаги отменяются (не «сделаны»), исполнителям — «отбой» черновиком. */
  cancelGoal(id: string): void
  /** В архив: из колец и «Всех дел» уходит, в «Проектах» — свёрнутый раздел «Архив». */
  archiveGoal(id: string): void
  reopenGoal(id: string): void
  /** Ведущий проекта: проект целиком у человека. */
  setGoalLead(id: string, personId?: string): void
  /** Перенести дело в другой проект или сделать разовым. */
  moveTask(taskId: string, goalId: string | null): void
  /** Добавить человека в идущее дело: ему уходит то же поручение. */
  addToGoal(goalId: string, personId: string): void
  /** Просто сообщить всем в группе, без дела: каждому готовится своё сообщение. Возвращает, скольким готово. */
  tellGroup(groupId: string, text: string): number

  addTxn(t: { type: 'expense' | 'income'; amount: number; category: string; note: string; spaceId: string }): void
  deleteTxn(id: string): void
  updateGoal(id: string, patch: Partial<Goal>): void
  /** Удаляет проект: незакрытые дела уходят вместе с ним, сделанные остаются в истории. */
  deleteGoal(id: string): void
  addEvent(e: Omit<CalEvent, 'id'>): void
  deleteEvent(id: string): void
  inboxToTask(id: string): void
  inboxDismiss(id: string): void

  addSpace(name: string, type: SpaceType): void
  updateSpace(id: string, patch: Partial<Space>): void
  deleteSpace(id: string): void

  setSettings(patch: Partial<Data['settings']>): void
  /** Подключает Telegram-бота владельца. Возвращает текст ошибки или null. */
  connectBot(token: string): Promise<string | null>
  disconnectBot(): void
  /** Забирает у бота новые сообщения: приглашения и ответы исполнителей. */
  /** Ссылка, по которой владелец подключает к боту себя: всё, что он туда пишет или пересылает, становится делом. */
  ownerBotLink(): string | null
  pollBot(): Promise<void>
  resetDemo(): void
  clearAll(): void
  importData(raw: unknown): boolean
  /** Есть ли копия записей, сделанная перед загрузкой примера. */
  restoreBackup(): boolean
}

export type State = Data & { ui: UI } & Actions

const iso = () => new Date().toISOString()
const clip = (s: string, n = 80) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export function channelName(c: Channel | 'voice' | 'note'): string {
  return { whatsapp: 'WhatsApp', telegram: 'Telegram', app: 'приложение', email: 'почта', voice: 'голос', note: 'заметка' }[c]
}

export function nextDue(due: string | undefined, recur: Recur, now = new Date()): string | undefined {
  if (!recur) return undefined
  let d = due ? new Date(due) : new Date(now)
  const step = () => {
    if (recur === 'daily') d = addDays(d, 1)
    else if (recur === 'weekly') d = addDays(d, 7)
    else if (recur === 'monthly') { d = new Date(d); d.setMonth(d.getMonth() + 1) }
    else { d = addDays(d, 1); while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1) }
  }
  step()
  // Если дело закрыли с опозданием, следующий повтор не должен оказаться в прошлом
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  while (d < today) step()
  return d.toISOString()
}

const COLORS = ['#4B3FF0', '#1C7A4A', '#C2410C', '#7E22CE', '#BE185D', '#1D4ED8', '#0369A1', '#A16207']

function pickData(s: State): Data {
  const { schema, spaces, groups, tasks, people, messages, txns, goals, events, inbox, aiLog, notices, memos, hidden, profile, settings } = s
  return { schema, spaces, groups, tasks, people, messages, txns, goals, events, inbox, aiLog, notices, memos, hidden, profile, settings }
}

/** С какого слова начинается дело по сроку из «Памяти». */
const MEMO_VERB: Record<string, string> = {
  checkup: 'Пройти', dentist: 'Записаться', vaccine: 'Сделать', inspection: 'Пройти', 'car-service': 'Пройти',
  warranty: 'Проверить до конца срока', filter: 'Заменить', tax: 'Оплатить', meter: 'Сделать', passport: 'Заменить', license: 'Заменить',
}

let polling = false

/**
 * Связь приложений (core/server.ts подключает её при запуске). Человек на связи в приложении —
 * сообщения ему уходят туда через сервер, а не готовятся для пересылки в мессенджер.
 */
export interface AppRelay {
  linked(p: Person): boolean
  /** Отправить текст в чат общего дела. Без сети сообщение ждёт и уйдёт при следующей синхронизации. */
  send(t: Task, text: string, messageId: string, files?: { blob: Blob; name: string }[]): void
}
let appRelay: AppRelay | null = null
export const setAppRelay = (r: AppRelay | null) => { appRelay = r }

/** Ответ ассистента в чате шага (подключается из ai/brain, чтобы хранилище не зависело от ИИ). */
let assistantReply: ((taskId: string, text: string) => Promise<string | null>) | null = null
export const setAssistantReply = (f: typeof assistantReply) => { assistantReply = f }

/** С кем чат по делу: у моего поручения — исполнитель, у поручения мне — тот, кто поручил. */
export function chatPersonOf(people: Person[], t: Task | undefined): Person | undefined {
  if (!t) return undefined
  if (t.share?.role === 'assignee') return people.find((p) => p.login?.toLowerCase() === t.share!.nick)
  return people.find((p) => p.id === t.assigneeId)
}

export const useStore = create<State>((set, get) => {
  const person = (id?: string) => get().people.find((p) => p.id === id)
  const task = (id?: string) => get().tasks.find((t) => t.id === id)

  const patchTask = (id: string, patch: Partial<Task>, note?: string) =>
    set((s) => ({
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch, history: note ? [...t.history, { at: iso(), text: note }] : t.history } : t)),
    }))

  const log = (spaceId: string, text: string, messageId?: string) =>
    set((s) => ({ aiLog: [{ id: uid(), at: iso(), spaceId, text, messageId }, ...s.aiLog].slice(0, 300) }))

  const push = (m: Omit<Message, 'id' | 'at'>): Message => {
    const full: Message = { id: uid(), at: iso(), ...m }
    set((s) => ({ messages: [...s.messages, full] }))
    return full
  }

  /**
   * Сообщение человеку. Мессенджеры к ассистенту ещё не подключены, поэтому он только готовит текст:
   * сообщение ждёт в списке «К отправке», пока владелец не отправит его сам (handOff).
   * null — человек просил ему не писать.
   */
  const post = (personId: string, text: string, taskId?: string): Message | null => {
    const p = person(personId)
    if (!p || !canMessage(p)) return null
    const m = push({ personId, from: 'assistant', text, taskId, state: 'sent' })
    return deliver(m) ? { ...(get().messages.find((x) => x.id === m.id) ?? m), sending: true } : m
  }

  /** Напоминание из лестницы: помечаем ступень, по ней ассистент выбирает следующее. */
  const postNudge = (personId: string, text: string, taskId: string, step: 1 | 2 | 3): Message | null => {
    const p = person(personId)
    if (!p || !canMessage(p)) return null
    const m = push({ personId, from: 'assistant', text, taskId, state: 'sent', nudge: step })
    return deliver(m) ? { ...(get().messages.find((x) => x.id === m.id) ?? m), sending: true } : m
  }

  /** Ребёнок сделал несколько дел за неделю: тихо подсказать родителю похвалить его лично. Не чаще раза в неделю. */
  const praiseKid = (personId?: string) => {
    const p = person(personId)
    if (!p || !isChild(p)) return
    const week = Date.now() - 7 * 864e5
    if (p.praisedAt && new Date(p.praisedAt).getTime() > week) return
    const done = get().tasks.filter((x) => x.assigneeId === p.id && x.status === 'done' && x.doneAt && new Date(x.doneAt).getTime() > week)
    if (done.length < 3) return
    get().updatePerson(p.id, { praisedAt: iso() })
    set((st) => ({ notices: [{ id: uid(), at: iso(), spaceId: p.spaceId, personId: p.id, text: say.praiseHint(p, done.map((x) => x.title)) }, ...st.notices] }))
  }

  /** Что известно о разговоре с человеком: давно ли писали и писали ли уже по этому проекту. */
  const ctxOf = (p: Person, t: Task, now = new Date()): say.Ctx => {
    const msgs = get().messages.filter((m) => m.personId === p.id && m.state !== 'cancelled')
    const last = msgs.reduce((a, m) => Math.max(a, new Date(m.at).getTime()), 0)
    const greet = now.getTime() - last > 6 * 3600e3
    const g = t.goalId ? get().goals.find((x) => x.id === t.goalId) : undefined
    if (!g) return { now, greet }
    const steps = get().tasks.filter((x) => x.goalId === g.id && !x.recur)
    const ids = new Set(steps.filter((x) => x.id !== t.id).map((x) => x.id))
    const first = !msgs.some((m) => m.from === 'assistant' && m.taskId && ids.has(m.taskId))
    const mine = steps.filter((x) => x.assigneeId === p.id && x.status !== 'done').length
    // Название проекта уходит наружу только с разрешения: по умолчанию «да» для работы и «нет» для семьи
    const mode = g.shareTitle ?? (get().spaces.find((x) => x.id === g.spaceId)?.type === 'company' ? 'own' : 'hide')
    const title = mode === 'own' ? goalName(g) : mode === 'alias' ? g.alias : undefined
    return { now, greet, project: { title, deadline: g.deadline, brief: title ? say.briefOf(g) : undefined, first, mine: Math.max(1, mine) } }
  }

  /** Pro-действие: первое включает пробный месяц (действие выполняется), после пробного — экран «Тариф». */
  const gate = (a: ProAction): boolean => {
    const r = proGate(a)
    if (r === 'trial') get().say(`Pro бесплатно на ${TRIAL_DAYS} дней. Карта не нужна`, { label: 'Тариф', run: () => get().openMore('plans') })
    if (r === 'blocked') { if (isUserAction(a)) get().openPlans(a); return false }
    return true
  }

  const patchMessage = (id: string, patch: Partial<Message>) => set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) }))

  /** Если человек подключён к боту владельца, сообщение уходит само. true — бот взял отправку на себя. */
  const deliver = (m: Message): boolean => {
    const p = person(m.personId)
    // Человек на связи в приложении: поручение придёт к нему само, остальное уходит в чат дела
    if (p && appRelay?.linked(p)) {
      patchMessage(m.id, { handed: iso(), via: 'app' })
      const t = m.taskId ? task(m.taskId) : undefined
      if (t?.share) appRelay.send(t, m.text, m.id)
      return true
    }
    const token = get().settings.tgToken
    if (!p?.tgChat || !token || typeof fetch === 'undefined') return false
    if (!proNow()) return false
    patchMessage(m.id, { sending: true })
    if (holdOut) {
      // Отложить до конца окна «Отменить»: если решение отменят, сообщения уже не будет
      held.push(() => { const cur = get().messages.find((x) => x.id === m.id); if (cur?.sending && cur.state !== 'cancelled') send() })
      return true
    }
    send()
    return true
    function send() {
    tgSend(token!, p!.tgChat!, m.text)
      .then(() => {
        patchMessage(m.id, { sending: undefined, handed: iso(), via: 'bot' })
        if (m.taskId) patchTask(m.taskId, {}, 'Отправлено через Telegram-бота')
      })
      .catch(() => {
        patchMessage(m.id, { sending: undefined })
        get().say(`${firstName(p!.name)}: бот не смог отправить. Сообщение ждёт в разделе «Сообщения»`)
      })
    }
  }
  /** Как назвать сделанное в журнале: бот отправил или текст только подготовлен. */
  const did = (m: Message | null) => (m?.sending ? (m.via === 'app' ? 'Отправил в приложение' : 'Отправил через бота') : 'Подготовил')

  /** Подсказка с кнопкой, которая сразу открывает чат с готовым текстом. */
  const offer = (text: string, m: Message | null, fallback?: Toast['action']) => {
    const p = m ? person(m.personId) : undefined
    if (m?.sending) {
      get().say(text.replace(/\.?\s*(Сообщение исполнителю готово|Сообщение готово|Ответ исполнителю готов)/, '').replace('Напоминание готово', 'Напоминание') + (m.via === 'app' ? '. Ушло в приложение' : '. Отправил через бота'))
      return
    }
    get().say(text, m && p ? { label: handoff(p, m.text).label, run: () => get().handOff(m.id) } : fallback)
  }

  /** Готовит сообщение о поручении. null — человек просил не писать: поручение придётся передать лично. */
  const sendAssignment = (taskId: string, text?: string): Message | null => {
    const t = task(taskId)
    const p = person(t?.assigneeId)
    if (!t || !p) return null
    const m = post(p.id, text ?? say.assign(p, t, get().settings, ctxOf(p, t)), taskId)
    if (!m) {
      patchTask(taskId, {}, `${firstName(p.name)}: просил не писать, поручение передайте лично`)
      return null
    }
    if (!m.sending) patchTask(taskId, {}, 'Сообщение о поручении готово')
    log(t.spaceId, `${did(m)} сообщение о поручении «${t.title}»: ${p.name}.`)
    return m
  }
  const NO_WRITE = 'просил не писать: передайте лично'

  /** К какому делу относится сообщение человека: названное, единственное открытое или то, о котором писали последним. */
  const bindTask = (personId: string, taskId?: string): Task | undefined => {
    if (taskId) return task(taskId)
    const open = get().tasks.filter((t) => t.assigneeId === personId && t.status !== 'done')
    if (open.length === 1) return open[0]
    const last = [...get().messages].reverse().find((m) => m.personId === personId && m.from === 'assistant' && m.taskId && open.some((t) => t.id === m.taskId))
    return last ? task(last.taskId) : undefined
  }

  const memo = (id?: string | null) => get().memos.find((m) => m.id === id)

  /**
   * Поручение из плана: ассистент предложил исполнителя сам, поэтому сообщение уходит только
   * после «да» владельца. Без вопроса — лишь на уровне «Делай молча» и не близким людям.
   */
  const announce = (taskId: string) => {
    const t = task(taskId)
    const p = person(t?.assigneeId)
    if (!t || !p) return
    const close = get().spaces.find((x) => x.id === p.spaceId)?.type !== 'company'
    if (levelWith(p, get().settings) >= 2 && !close) {
      patchTask(taskId, { announced: true })
      sendAssignment(taskId)
    } else {
      patchTask(taskId, { announced: true, decision: { kind: 'draft', text: `Поручить: ${p.name}`, draft: say.assign(p, t, get().settings, ctxOf(p, t)) } })
    }
  }

  /** Шаги плана, до которых дошла очередь: срок начала близко и всё, от чего они зависят, закрыто. */
  const announceReady = (horizonMs: number) => {
    const now = Date.now()
    for (const t of get().tasks) {
      if (t.announced !== false || !t.assigneeId || t.status === 'done' || t.decision) continue
      if ((t.startAt ? new Date(t.startAt).getTime() : 0) - now > horizonMs) continue
      if ((t.after ?? []).some((id) => { const d = task(id); return !!d && d.status !== 'done' })) continue
      announce(t.id)
    }
  }

  const initial = loadData() ?? makeSeed()

  return {
    ...initial,
    ui: { spaceId: initial.spaces[0].id, tab: 'today', ...closed, focusPersonId: null, toast: null, prefill: null },

    setTab: (tab) => set((s) => ({ ui: { ...s.ui, ...closed, tab, focusPersonId: null } })),
    openGoal: (goalId) => set((s) => ({ ui: { ...s.ui, ...closed, goalId, tab: goalId ? 'projects' : s.ui.tab } })),
    openPerson: (personId) => set((s) => ({ ui: { ...s.ui, personId, taskId: null, memoId: null } })),
    talkTo: (personId) => set((s) => ({ ui: { ...s.ui, ...closed, tab: 'today', focusPersonId: null, talkWith: personId } })),
    focusPerson: (focusPersonId) => set((s) => ({ ui: { ...s.ui, ...closed, tab: 'people', focusPersonId } })),
    openTask: (taskId) => set((s) => ({ ui: { ...s.ui, taskId, personId: null, memoId: null } })),
    openChat: (chatTaskId) => {
      if (chatTaskId) {
        const at = iso()
        set((s) => ({ messages: s.messages.map((m) => (m.taskId === chatTaskId && m.from === 'them' && !m.seen ? { ...m, seen: at } : m)) }))
      }
      set((s) => ({ ui: { ...s.ui, chatTaskId } }))
    },
    openMemo: (memoId) => set((s) => ({ ui: { ...s.ui, memoId, taskId: null, personId: null } })),
    openMore: (more) => set((s) => ({ ui: { ...s.ui, ...closed, more, planReason: more === 'plans' ? s.ui.planReason : null } })),
    openPlans: (reason) => set((s) => ({ ui: { ...s.ui, ...closed, more: 'plans', planReason: reason ?? null } })),
    startFlow: (flow) => set((s) => ({ ui: { ...s.ui, ...closed, flow } })),
    closeFlow: () => set((s) => ({ ui: { ...s.ui, flow: null } })),
    prefill: (prefill) => set((s) => ({ ui: { ...s.ui, prefill } })),
    say: (text, action, ms) => {
      if (!text) return
      const toast: Toast = { text, action, ms }
      set((s) => ({ ui: { ...s.ui, toast } }))
      setTimeout(() => {
        if (get().ui.toast === toast) set((s) => ({ ui: { ...s.ui, toast: null } }))
      }, ms ?? (action ? 7000 : 4000))
    },
    withUndo: (fn, text) => {
      flushHeld()
      const snap = { tasks: get().tasks, messages: get().messages, goals: get().goals, aiLog: get().aiLog }
      const before = get().ui.toast
      holdOut = true
      try { fn() } finally { holdOut = false }
      const after = get().ui.toast
      const said = after && after !== before ? after.text : ''
      const msg = text ?? (said || 'Готово')
      if (!held.length && !text && !said) return
      heldTimer = setTimeout(flushHeld, 5000)
      get().say(msg, { label: 'Отменить', run: () => {
        if (heldTimer) clearTimeout(heldTimer)
        heldTimer = null
        held = []
        set(snap)
        get().say('Отменено')
      } }, 5000)
    },
    hide: (key, days) => set((s) => ({ hidden: { ...s.hidden, [key]: addDays(new Date(), days).toISOString() } })),

    // ───── Дела ─────

    addTask: (t) => {
      const full: Task = {
        id: uid(), spaceId: get().ui.spaceId, status: 'todo', priority: 2, createdAt: iso(), source: 'manual',
        history: [{ at: iso(), text: 'Создано' }], ...t,
      }
      set((s) => ({ tasks: [full, ...s.tasks] }))
      return full
    },

    updateTask: (id, patch, note) => patchTask(id, patch, note),

    setStatus: (id, status, note) => {
      const t = task(id)
      if (!t || t.status === status) return
      const labels: Record<TaskStatus, string> = { todo: 'Возвращено в работу', doing: 'В работе', review: 'На проверке', done: 'Выполнено' }
      patchTask(id, { status, doneAt: status === 'done' ? iso() : undefined, decision: status === 'done' ? undefined : t.decision }, note ?? labels[status])
      if (status === 'done' && t.recur) {
        // Автоповтор: закрытое дело сразу создаёт следующее
        const next: Task = { ...t, id: uid(), status: 'todo', due: nextDue(t.due, t.recur), doneAt: undefined, decision: undefined, createdAt: iso(), checklist: t.checklist?.map((c) => ({ ...c, id: uid(), done: false })), history: [{ at: iso(), text: 'Создано автоповтором' }] }
        set((s) => ({ tasks: [next, ...s.tasks] }))
      }
      if (status === 'done') {
        // Закрытый шаг плана открывает следующие; закрытое дело о сроке обновляет «Память»
        announceReady(24 * 3600e3)
        const m = get().memos.find((x) => x.taskId === id)
        if (m) {
          if (m.termMonths) get().renewMemo(m.id)
          else {
            get().updateMemo(m.id, { taskId: undefined })
            get().openMemo(m.id)
            get().say('Дело закрыто. Впишите новый срок, и я напомню заранее')
          }
        }
      }
    },

    deleteTask: (id) =>
      set((s) => ({
        tasks: s.tasks.filter((t) => t.id !== id).map((t) => (t.after?.includes(id) ? { ...t, after: t.after.filter((x) => x !== id) } : t)),
        memos: s.memos.map((m) => (m.taskId === id ? { ...m, taskId: undefined } : m)),
        messages: s.messages.map((m) => (m.taskId === id && (m.state === 'queued' || m.state === 'scheduled' || isPending(m)) ? { ...m, state: 'cancelled' as const } : m)),
        ui: { ...s.ui, taskId: s.ui.taskId === id ? null : s.ui.taskId },
      })),

    removeTask: (id) => {
      const s0 = get()
      const t = task(id)
      if (!t) return
      const p = person(t.assigneeId)
      const told = !!p && t.status !== 'done' && s0.messages.some((m) => m.taskId === id && m.personId === p.id && m.from === 'assistant' && m.state === 'sent' && !!m.handed)
      const idx = s0.tasks.indexOf(t)
      const memoIds = s0.memos.filter((m) => m.taskId === id).map((m) => m.id)
      const states = new Map(s0.messages.filter((m) => m.taskId === id).map((m) => [m.id, m.state]))
      const afterIds = s0.tasks.filter((x) => x.after?.includes(id)).map((x) => x.id)
      get().deleteTask(id)
      // «Отбой» только готовим: человек получит его, когда вы нажмёте «Отправить»
      const note = told && p ? push({ personId: p.id, from: 'assistant', text: `${firstName(p.name)}, отбой по делу «${t.title}»: больше не нужно. Спасибо!`, state: 'sent' }) : null
      get().say(`Удалено: ${t.title}${note && p ? `. ${firstName(p.name)}: «отбой» ждёт отправки в «Сообщениях»` : ''}`, {
        label: 'Вернуть',
        run: () => {
          set((st) => ({
            tasks: [...st.tasks.slice(0, idx), t, ...st.tasks.slice(idx)].map((x) => (afterIds.includes(x.id) ? { ...x, after: [...(x.after ?? []), id] } : x)),
            memos: st.memos.map((m) => (memoIds.includes(m.id) ? { ...m, taskId: id } : m)),
            messages: st.messages.filter((m) => m.id !== note?.id).map((m) => (states.has(m.id) ? { ...m, state: states.get(m.id)! } : m)),
          }))
          get().say(`Вернул: ${t.title}`)
        },
      })
    },

    setAssignee: (taskId, personId) => {
      const t = task(taskId)
      if (!t || (t.assigneeId ?? undefined) === personId) return
      const prev = person(t.assigneeId)
      // Неотправленные сообщения прежнему исполнителю больше не нужны
      set((s) => ({ messages: s.messages.map((m) => (m.taskId === taskId && (m.state === 'queued' || m.state === 'scheduled' || isPending(m)) ? { ...m, state: 'cancelled' as const } : m)) }))
      // Если он уже получил поручение, готовим сообщение, что дело с него снято
      const told = get().messages.some((m) => m.taskId === taskId && m.personId === prev?.id && m.state === 'sent' && m.from === 'assistant' && !!m.handed)
      if (prev && told) post(prev.id, say.takenBack(prev, t), taskId)
      const p = person(personId)
      if (!p) {
        patchTask(taskId, { assigneeId: undefined, decision: undefined, announced: undefined }, 'Беру на себя')
        return
      }
      // Поручать людям — Pro. Уже розданное этому человеку раньше доводится до конца бесплатно
      const before = t.history.some((h) => h.text === `Исполнитель: ${p.name}`)
      if (!before && !gate('delegate')) return
      // Дело проекта остаётся в пространстве проекта, отдельное дело переезжает к человеку
      patchTask(taskId, { assigneeId: p.id, spaceId: t.goalId ? t.spaceId : p.spaceId, decision: undefined, announced: true, by: undefined, status: t.status === 'done' && t.by !== 'assistant' ? 'done' : 'todo', doneAt: t.status === 'done' && t.by !== 'assistant' ? t.doneAt : undefined }, `Исполнитель: ${p.name}`)
      const fresh = task(taskId)!
      if (levelWith(p, get().settings) >= 1) {
        const m = sendAssignment(taskId)
        offer(m ? `Поручил: ${p.name}. Сообщение готово` : `${p.name} ${NO_WRITE}`, m)
      } else {
        // «Спроси меня»: ассистент показывает черновик и ждёт подтверждения
        patchTask(taskId, { decision: { kind: 'draft', text: `Поручить: ${p.name}`, draft: say.assign(p, fresh, get().settings, ctxOf(p, fresh)) } })
        get().say(`Подготовил сообщение: ${p.name}. Оно ждёт вашего «да»`)
      }
    },

    sendDraft: (taskId, text, mode) => {
      const t = task(taskId)
      if (!t || t.decision?.kind !== 'draft') return
      patchTask(taskId, { decision: undefined })
      const m = sendAssignment(taskId, text.trim() || t.decision.draft)
      const p = person(t.assigneeId)
      if (m && mode === 'open') get().handOff(m.id)
      else if (mode !== 'quiet') offer(m ? `Сообщение готово: ${p?.name ?? 'исполнитель'}` : `${p?.name ?? 'Исполнитель'} ${NO_WRITE}`, m)
    },

    dropDraft: (taskId) => {
      if (task(taskId)?.decision?.kind !== 'draft') return
      patchTask(taskId, { decision: undefined }, 'Сообщение не отправлено: расскажете сами')
    },

    decide: (taskId, accept, note) => {
      const t = task(taskId)
      const d = t?.decision
      if (!t || !d) return
      const pid = t.assigneeId
      if (d.kind === 'reschedule') {
        if (accept) {
          patchTask(taskId, { due: d.due, hasTime: !!d.hasTime, decision: undefined }, `Перенос согласован: ${fmtDue(d.due, d.hasTime)}`)
          offer('Перенос согласован. Ответ исполнителю готов', pid ? post(pid, say.rescheduleOk(d.due, d.hasTime), taskId) : null)
        } else {
          patchTask(taskId, { decision: undefined }, 'В переносе отказано')
          offer('В переносе отказано. Ответ исполнителю готов', pid ? post(pid, say.rescheduleNo(t), taskId) : null)
        }
      } else if (d.kind === 'accept') {
        if (accept) {
          get().setStatus(taskId, 'done', 'Результат принят')
          offer('Принято, дело закрыто. Ответ исполнителю готов', pid ? post(pid, say.accepted(t, person(pid)), taskId) : null)
          praiseKid(pid)
        } else {
          patchTask(taskId, { status: 'doing', decision: undefined }, note?.trim() ? `Возвращено с замечанием: ${note.trim()}` : 'Возвращено на доработку')
          offer('Вернул на доработку. Сообщение исполнителю готово', pid ? post(pid, say.returned(t, note ?? '', person(pid)), taskId) : null)
        }
      } else if (d.kind === 'draft') {
        if (accept) get().sendDraft(taskId, d.draft)
        else get().dropDraft(taskId)
      } else {
        patchTask(taskId, { decision: undefined })
      }
    },

    answer: (taskId, text) => {
      const t = task(taskId)
      const body = text.trim()
      if (!t || !body) return
      patchTask(taskId, { decision: undefined }, `Ваш ответ: «${body}»`)
      offer('Ответ записал. Сообщение исполнителю готово', t.assigneeId ? post(t.assigneeId, body, taskId) : null)
    },

    remind: (taskId, open) => {
      const t = task(taskId)
      const p = person(t?.assigneeId)
      if (!t || !p) return
      const m = post(p.id, say.remind(p, t, ctxOf(p, t)), taskId)
      if (!m) { get().say(`${p.name} ${NO_WRITE}`); return }
      if (!m.sending) patchTask(taskId, {}, 'Напоминание готово')
      if (m.sending) offer(`Напоминание готово: ${p.name}`, m)
      else if (open) get().handOff(m.id)
      else offer(`Напоминание готово: ${p.name}`, m)
    },

    tell: (taskId, text) => {
      const t = task(taskId)
      const p = chatPersonOf(get().people, t)
      const body = text.trim()
      if (!t || !p || !body) return
      patchTask(taskId, {}, `Сообщение для ${firstName(p.name)}: «${body}»`)
      const m = post(p.id, body, taskId)
      if (!m) { get().say(`${p.name} ${NO_WRITE}`); return }
      if (m.sending) { get().say(m.via === 'app' ? `Ушло ${firstName(p.name)} в приложение` : `Отправил ${firstName(p.name)} через бота`); return }
      get().handOff(m.id)
    },

    sendInChat: async (taskId, text, files, duration) => {
      const t = task(taskId)
      const p = chatPersonOf(get().people, t)
      const body = text.trim()
      if (!t || !p || (!body && !files.length)) return { message: null, via: 'none' }
      if (!canMessage(p)) { get().say(`${p.name} ${NO_WRITE}`); return { message: null, via: 'none' } }
      const media: MediaRef[] = []
      for (const f of files) {
        try { media.push({ ...(await saveMedia(f)), ...(duration && f.type.startsWith('audio/') ? { duration } : {}) }) } catch { get().say(`«${f.name}» больше 60 МБ: отправьте его прямо в мессенджере`) }
      }
      if (!body && !media.length) return { message: null, via: 'none' }
      const team = (t.team?.length ?? 0) > 1
      const m = push({ personId: p.id, from: 'assistant', authorId: 'me', text: body, taskId, state: 'sent', ...(media.length ? { media } : {}), ...(team ? { to: 'team' as const } : {}) })
      if (media.length) patchTask(taskId, { media: [...(t.media ?? []), ...media] })
      patchTask(taskId, {}, `Сообщение для ${firstName(p.name)}${body ? `: «${clip(body)}»` : ''}${media.length ? ` + файлов: ${media.length}` : ''}`)
      // Общее дело с человеком в приложении: текст и файлы (фото, PDF, голосовые до 1,5 МБ) уходят через сервер всем участникам
      if (t.share && appRelay?.linked(p)) {
        const blobs: { blob: Blob; name: string }[] = []
        for (const r of media) { const b = await getBlob(r.id); if (b) blobs.push({ blob: b, name: r.name }) }
        patchMessage(m.id, { handed: iso(), via: 'app' })
        appRelay.send(t, body, m.id, blobs)
        return { message: { ...m, via: 'app' }, via: 'app' }
      }
      const token = get().settings.tgToken
      if (p.tgChat && token && proNow() && typeof fetch !== 'undefined') {
        patchMessage(m.id, { sending: true })
        try {
          if (body) await tgSend(token, p.tgChat, body)
          for (const r of media) {
            const blob = await getBlob(r.id)
            if (blob) await tgSendFile(token, p.tgChat, blob, r.kind, r.name)
          }
          patchMessage(m.id, { sending: undefined, handed: iso(), via: 'bot' })
          return { message: { ...m, via: 'bot' }, via: 'bot' }
        } catch {
          patchMessage(m.id, { sending: undefined })
          get().say(`${firstName(p.name)}: бот не смог отправить. Отправьте вручную`)
          return { message: m, via: 'manual' }
        }
      }
      return { message: m, via: 'manual' }
    },

    setTeam: (taskId, who) => {
      const t = task(taskId)
      if (!t) return
      const ids = [...new Set(who)]
      const people = ids.filter((w) => w !== 'me')
      if (people.length <= 1 && !(people.length === 1 && ids.includes('me'))) {
        // Один человек или только я — как раньше
        patchTask(taskId, { team: undefined })
        get().setAssignee(taskId, people[0])
        return
      }
      if (!gate('delegate')) return
      const names = people.map((id) => person(id)?.name).filter(Boolean).join(', ')
      const first = people[0]
      patchTask(taskId, { team: ids.map((w) => ({ who: w })), assigneeId: first, announced: true, by: undefined }, `Делают вместе: ${ids.includes('me') ? 'вы, ' : ''}${names}`)
      // Участники проекта: следующие шаги «про них» ставятся на них же
      if (t.goalId) {
        const g = get().goals.find((x) => x.id === t.goalId)
        if (g) {
          const have = new Set((g.members ?? []).map((m) => m.personId))
          const add = people.filter((id) => !have.has(id)).map((personId) => ({ personId }))
          if (add.length) get().updateGoal(g.id, { members: [...(g.members ?? []), ...add] })
        }
      }
      // Тем, у кого нет приложения, — просьба их каналом
      for (const id of people) {
        const p = person(id)
        if (p && !appRelay?.linked(p) && levelWith(p, get().settings) >= 1 && canMessage(p)) post(p.id, say.assign(p, task(taskId)!, get().settings, ctxOf(p, task(taskId)!)), taskId)
      }
    },

    askAssistant: async (taskId, text) => {
      const t = task(taskId)
      const body = text.trim()
      if (!t || !body) return
      push({ personId: '', from: 'assistant', authorId: 'me', text: body, taskId, state: 'sent', handed: iso(), seen: iso() })
      const reply = await assistantReply?.(taskId, body).catch(() => null)
      push({ personId: '', from: 'assistant', authorId: 'assistant', kind: 'system', text: reply || 'Не получилось ответить: нет связи с ИИ. Подключите ключ ИИ в настройках или повторите позже.', taskId, state: 'sent', handed: iso(), seen: iso() })
    },

    addNote: (taskId, text, priv) => {
      const body = text.trim()
      if (!body) return
      push({ personId: '', from: 'assistant', authorId: 'me', kind: 'note', text: body, taskId, state: 'sent', handed: iso(), seen: iso(), ...(priv ? { private: true } : {}) })
      patchTask(taskId, {}, `Заметка: «${clip(body)}»`)
    },

    setNeed: (taskId, need) => patchTask(taskId, { need: need?.length ? need : undefined }),

    addTheirs: async (taskId, text, files) => {
      const t = task(taskId)
      const p = chatPersonOf(get().people, t)
      if (!t || !p) return
      const media: MediaRef[] = []
      for (const f of files) { try { media.push(await saveMedia(f)) } catch { /* слишком большой файл */ } }
      const body = text.trim()
      if (body) get().incoming(p.id, body, taskId)
      else if (media.length) push({ personId: p.id, from: 'them', text: '', taskId, state: 'sent', seen: iso() })
      if (!media.length) return
      const last = [...get().messages].reverse().find((m) => m.personId === p.id && m.from === 'them' && m.taskId === taskId)
      if (last) patchMessage(last.id, { media: [...(last.media ?? []), ...media], seen: iso() })
      patchTask(taskId, { media: [...(task(taskId)?.media ?? []), ...media] })
    },

    write: (personId, text) => {
      const p = person(personId)
      const body = text.trim()
      if (!p || !body) return
      const m = post(p.id, body)
      if (!m) { get().say(`${p.name} ${NO_WRITE}`); return }
      if (m.sending) { get().say(`Отправил ${firstName(p.name)} через бота`); return }
      get().handOff(m.id)
    },

    shiftDue: (taskId, days) => {
      const t = task(taskId)
      if (!t?.due) return
      const base = isOverdue(t) ? new Date() : new Date(t.due)
      const due = addDays(base, days)
      if (t.hasTime) { const old = new Date(t.due); due.setHours(old.getHours(), old.getMinutes(), 0, 0) }
      patchTask(taskId, { due: due.toISOString() }, `Срок сдвинут: ${fmtDue(due.toISOString(), t.hasTime)}`)
      const m = t.assigneeId ? post(t.assigneeId, say.rescheduleOk(due.toISOString(), t.hasTime), taskId) : null
      const when = fmtDue(due.toISOString(), t.hasTime)
      offer(t.assigneeId ? `Новый срок: ${when}${m ? '. Сообщение исполнителю готово' : ''}`
        : `Новый срок: ${when}. ${t.hasTime ? 'За 15 минут' : 'В этот день'} кольцо получит знак «ваш ход»${get().settings.notify ? ' и придёт оповещение' : ''}`, m)
    },

    moveToTomorrow: (ids) => {
      const d = addDays(new Date(), 1)
      d.setHours(12, 0, 0, 0)
      for (const id of ids) patchTask(id, { due: d.toISOString(), hasTime: false }, 'Перенесено на завтра')
      get().say('Перенёс на завтра')
    },

    toggleCheck: (taskId, itemId) => {
      const t = task(taskId)
      if (!t?.checklist) return
      patchTask(taskId, { checklist: t.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)), status: t.status === 'todo' ? 'doing' : t.status })
    },
    addCheck: (taskId, text) => {
      const t = task(taskId)
      const body = text.trim()
      if (!t || !body) return
      patchTask(taskId, { checklist: [...(t.checklist ?? []), { id: uid(), text: body, done: false }] })
    },
    removeCheck: (taskId, itemId) => {
      const t = task(taskId)
      if (!t?.checklist) return
      patchTask(taskId, { checklist: t.checklist.filter((c) => c.id !== itemId) })
    },

    // ───── План: проект, дела, свои шаги ассистента ─────

    createPlan: (plan, opts) => {
      const goalId = uid()
      let on = plan.steps.filter((x) => x.on)
      // Бесплатно — один свой активный проект до 10 шагов; больше включает пробный Pro
      const active = get().goals.filter((g) => goalActive(g) && !g.group && !g.leadId).length
      if (active >= FREE.projects && !gate('project2')) return ''
      if (on.length > FREE.projectSteps && !gate('bigProject')) return ''
      if (on.some((x) => x.who === 'delegate' && x.assigneeId) && !proNow() && !gate('delegate')) on = on.map((x) => (x.who === 'delegate' ? { ...x, assigneeId: undefined } : x))
      const ids = new Map(on.map((x) => [x.key, uid()]))
      // Если желаемый срок недостижим, владелец запускает план с реальными сроками: они и становятся сроком проекта.
      // Иначе проект с первого дня числился бы опаздывающим. Само предупреждение остаётся в заметках к плану.
      const deadline = plan.deadline && plan.finish <= plan.deadline ? plan.deadline : plan.finish
      const goal: Goal = {
        id: goalId, spaceId: plan.spaceId, title: plan.title, deadline, phases: plan.phases,
        archetype: plan.archetype, assumptions: plan.assumptions, createdAt: iso(), madeBy: plan.archetype === 'ai' ? 'ai' : 'local',
        short: plan.short, advice: plan.warnings[0] ? { text: plan.warnings.join(' ') } : undefined,
        why: opts.raw && opts.raw !== plan.title ? `Вы сказали: «${opts.raw}»` : undefined,
      }
      const tasks: Task[] = on.map((x) => {
        const p = x.who === 'delegate' ? person(x.assigneeId) : undefined
        const ai = x.who === 'assistant' && !!x.prepared
        // Шаг ассистента без заготовки: он сделает его сам после запуска (runAssistant)
        const mineLater = x.who === 'assistant' && !x.prepared
        const role = x.who === 'delegate' && !p && x.role ? `Некому поручить: в «Людях» нет человека с навыком «${roleName(x.role)}».` : ''
        return {
          id: ids.get(x.key)!, title: x.title, spaceId: plan.spaceId, status: ai ? 'done' : 'todo', priority: x.critical ? 1 : 2,
          due: x.dueAt, hasTime: x.hasTime || undefined, durationMin: x.durationMin, goalId, phase: plan.phases[x.phase],
          criterion: x.crit, notes: [x.note, role].filter(Boolean).join(' ') || undefined,
          checklist: x.sub?.map((text) => ({ id: uid(), text, done: false })),
          startAt: x.startAt, after: (x.after ?? []).map((k) => ids.get(k)).filter((v): v is string => !!v),
          createdAt: iso(), doneAt: ai ? iso() : undefined, source: 'ai',
          assigneeId: p?.id, announced: p ? false : undefined, by: ai || mineLater ? 'assistant' : undefined, prepared: x.prepared,
          history: [{ at: iso(), text: ai ? 'Подготовил ассистент' : p ? `Шаг плана. Исполнитель: ${p.name}${x.why ? ` (${x.why})` : ''}` : 'Шаг плана' }],
        } satisfies Task
      })
      const events: CalEvent[] = plan.events.map((e) => ({ id: uid(), spaceId: plan.spaceId, title: e.title, start: e.start, end: e.end }))
      set((s) => ({
        goals: [...s.goals, goal],
        tasks: [...tasks, ...s.tasks.filter((t) => t.id !== opts.fromTaskId)],
        events: [...s.events, ...events],
      }))
      const mine = tasks.filter((t) => t.by === 'assistant').length
      const theirs = tasks.filter((t) => t.assigneeId).length
      log(plan.spaceId, `Собрал план «${plan.title}»: ${tasks.length} ${plural(tasks.length, ['дело', 'дела', 'дел'])}.${mine ? ` Своё подготовил сразу: ${mine}.` : ''}${theirs ? ` Поручений: ${theirs}: каждое покажу вам перед отправкой.` : ''}`)
      // Поручения, которые начинаются в ближайшие дни, сразу выносим на подтверждение
      announceReady(3 * 24 * 3600e3)
      return goalId
    },

    // ───── Память о сроках ─────

    addMemo: (m) => {
      const full: Memo = { id: uid(), spaceId: get().ui.spaceId, kind: 'other', leadDays: 30, createdAt: iso(), ...m }
      set((s) => ({ memos: [...s.memos, full] }))
      return full
    },
    updateMemo: (id, patch) => set((s) => ({ memos: s.memos.map((m) => (m.id === id ? { ...m, ...patch, id } : m)) })),
    deleteMemo: (id) => set((s) => ({ memos: s.memos.filter((m) => m.id !== id), ui: { ...s.ui, memoId: s.ui.memoId === id ? null : s.ui.memoId } })),

    renewMemo: (id, until) => {
      const m = memo(id)
      if (!m) return
      const now = new Date()
      // Продлили с опозданием — новый срок считается от сегодняшнего дня
      const base = new Date(m.until) > now ? new Date(m.until) : now
      const next = until ? new Date(until) : addMonths(base, m.termMonths || 12)
      next.setHours(12, 0, 0, 0)
      const open = task(m.taskId)
      get().updateMemo(id, { until: next.toISOString(), snoozeUntil: undefined, taskId: undefined })
      if (open && open.status !== 'done') patchTask(open.id, { status: 'done', doneAt: iso(), decision: undefined }, 'Срок продлён')
      log(m.spaceId, `Запомнил новый срок: ${m.title}, до ${fmtDate(next.toISOString())}.`)
      get().say(`Запомнил: ${m.title}, до ${fmtDate(next.toISOString())}. Напомню за ${m.leadDays} ${plural(m.leadDays, ['день', 'дня', 'дней'])}`, { label: 'Поправить дату', run: () => get().openMemo(id) })
    },

    snoozeMemo: (id) => {
      const m = memo(id)
      if (!m) return
      // Лестница напоминаний: за неделю, накануне, в день срока
      const until = new Date(m.until).getTime()
      const now = Date.now()
      const steps = [until - 7 * 864e5, until - 864e5, until].filter((x) => x > now + 12 * 3600e3)
      const next = new Date(steps[0] ?? now + 864e5)
      next.setHours(8, 0, 0, 0)
      get().updateMemo(id, { snoozeUntil: next.toISOString() })
      get().say(`Хорошо, напомню ${fmtDue(next.toISOString())}`)
    },

    memoToTask: (id, assigneeId) => {
      const m = memo(id)
      if (!m) return
      if (task(m.taskId) && task(m.taskId)!.status !== 'done') { get().openTask(m.taskId!); return }
      const kind = MEMO_KINDS.find((k) => k.kind === m.kind)
      const tomorrow = addDays(new Date(), 1)
      const due = new Date(Math.max(tomorrow.getTime(), new Date(m.until).getTime() - 3 * 864e5))
      due.setHours(12, 0, 0, 0)
      const t = get().addTask({
        title: `${MEMO_VERB[m.kind] ?? 'Продлить'}: ${m.title[0].toLowerCase() === m.title[0] ? m.title : m.title[0].toLowerCase() + m.title.slice(1)}`.replace(/: (осаго|каско|дмс|то)(?=[^а-яё]|$)/i, (x) => x.toUpperCase()),
        spaceId: m.spaceId, due: due.toISOString(), source: 'ai', priority: 1,
        criterion: 'Новый срок записан в «Памяти»',
        checklist: kind?.todo.map((text) => ({ id: uid(), text, done: false })),
        history: [{ at: iso(), text: `Из «Памяти»: срок до ${fmtDate(m.until)}` }],
      })
      get().updateMemo(id, { taskId: t.id, snoozeUntil: undefined })
      log(m.spaceId, `Поставил дело по сроку: ${m.title}, до ${fmtDate(m.until)}.`)
      if (assigneeId) get().setAssignee(t.id, assigneeId)
      else get().say(`Поставил дело на ${fmtDue(due.toISOString())}`, { label: 'Открыть', run: () => get().openTask(t.id) })
    },

    // ───── Входящее сообщение человека ─────
    // Сейчас его вводят вручную в карточке; после подключения мессенджеров сюда же придёт вебхук.

    incoming: (personId, text, taskId, via) => {
      const body = text.trim()
      const p = person(personId)
      if (!p || !body) return
      const first = firstName(p.name)
      const s = get().settings
      const intent = parseReply(body)
      const t = bindTask(personId, taskId)
      push({ personId, from: 'them', text: body, taskId: t?.id, state: 'sent', ...(via ? { via } : {}) })

      if (intent.type === 'stop') {
        // Человек просит не писать: ассистент перестаёт готовить для него сообщения
        get().updatePerson(personId, { consent: { status: 'stopped', at: iso(), via: p.channel, text: body } })
        set((st) => ({
          messages: st.messages.map((m) => (m.personId === personId && m.from === 'assistant' && (m.state === 'queued' || m.state === 'scheduled' || isPending(m)) ? { ...m, state: 'cancelled' as const } : m)),
          notices: [{ id: uid(), at: iso(), spaceId: p.spaceId, personId, text: `${p.name} просит больше не писать по делам. Сообщения для него я больше не готовлю: договоритесь лично.` }, ...st.notices],
        }))
        return
      }

      if (!t) {
        // Не к чему привязать: показываем владельцу как есть
        set((st) => ({ inbox: [{ id: uid(), at: iso(), spaceId: p.spaceId, source: p.channel, from: p.name, text: body }, ...st.inbox] }))
        get().say('Не понял, к какому делу это относится: положил во «Входящие»')
        return
      }

      const quote = `${first}: «${body}»`
      const level = levelWith(p, s)
      const asReschedule = (due: Date | undefined) => {
        const target = due ?? addDays(t.due ? new Date(t.due) : new Date(), 1)
        const hasTime = !!due && (due.getHours() !== 0 || due.getMinutes() !== 0)
        const dueIso = target.toISOString()
        const small = !!t.due && (target.getTime() - new Date(t.due).getTime()) / 864e5 <= 1
        if (level >= 2 && small && t.priority !== 1) {
          // «Заместитель» сам согласует перенос не больше чем на день по обычным делам
          patchTask(t.id, { due: dueIso, hasTime }, `${quote}. Перенос согласован ассистентом: ${fmtDue(dueIso, hasTime)}`)
          const m = post(personId, say.rescheduleOk(dueIso, hasTime), t.id)
          log(t.spaceId, `Согласовал перенос «${t.title}» на ${fmtDue(dueIso, hasTime)}: ${p.name}. Ответ ждёт отправки.`, m?.id)
        } else {
          patchTask(t.id, { decision: { kind: 'reschedule', text: `${first} просит перенести срок: «${body}»`, due: dueIso, hasTime } }, quote)
        }
      }

      if (intent.type === 'done') {
        // По ТЗ решение о приёмке всегда за человеком, ассистент только готовит его
        patchTask(t.id, { status: 'review', decision: { kind: 'accept', text: `${first} сообщает, что готово. Принять результат?`, note: checkResult(t.criterion, body) } }, quote)
      } else if (intent.type === 'reschedule') {
        asReschedule(intent.due)
      } else if (intent.type === 'decline') {
        patchTask(t.id, { decision: { kind: 'question', text: `${first} не сможет: «${body}». Передать дело другому или сделать самим?` } }, quote)
      } else if (intent.type === 'promise') {
        // Обещание его же словами: напоминание потом процитирует его
        patchTask(t.id, { promise: { text: body, at: iso(), due: intent.due?.toISOString() } })
        if (intent.due && t.due && intent.due.getTime() > new Date(t.due).getTime() && !(intent.due.getHours() === 0 && fmtDue(intent.due.toISOString()) === fmtDue(t.due))) asReschedule(intent.due)
        else patchTask(t.id, { status: t.status === 'todo' ? 'doing' : t.status }, quote)
      } else if (intent.type === 'doing' || intent.type === 'yes') {
        patchTask(t.id, { status: t.status === 'todo' ? 'doing' : t.status }, quote)
      } else {
        // Вопрос или непонятное сообщение передаём владельцу
        patchTask(t.id, { decision: { kind: 'question', text: intent.type === 'question' ? `${first} спрашивает: «${body}»` : `${first} пишет: «${body}»` } }, quote)
      }
    },

    // ───── Фоновая работа ассистента: отложенные сообщения и напоминания ─────

    tick: () => {
      const now = new Date()
      const s = get()
      if (s.messages.some((m) => m.state === 'scheduled' && m.sendAt && new Date(m.sendAt) <= now))
        set((st) => ({ messages: st.messages.map((m) => (m.state === 'scheduled' && m.sendAt && new Date(m.sendAt) <= now ? { ...m, state: 'sent' as const, at: now.toISOString(), sendAt: undefined } : m)) }))
      if (!s.settings.onboarded) return
      announceReady(24 * 3600e3)
      // За час до срока исполнитель молчит — ассистент напоминает сам, один раз. Бот отправит сразу,
      // без бота сообщение встанет готовым к отправке, а кольцо получит «ваш ход» и оповещение.
      for (const t of get().tasks) {
        if (!proNow()) break
        if (!t.assigneeId || !t.due || !t.hasTime || t.status !== 'todo' || t.decision || t.announced === false || t.autoNudged) continue
        const p = person(t.assigneeId)
        if (!p || !canMessage(p) || p.autoNudge === false) continue
        const about = get().messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled')
        const first = about.find((m) => m.from === 'assistant')
        if (!first || about.some((m) => m.from === 'them') || about.some((m) => isPending(m, now))) continue
        const due = new Date(t.due).getTime()
        const start = new Date(first.at).getTime()
        const lead = due - start < 2 * 3600e3 ? (due - start) / 2 : 3600e3
        const left = due - now.getTime()
        if (left <= 0 || left > lead) continue
        patchTask(t.id, { autoNudged: iso() }, `Напомнил сам за ${Math.max(1, Math.round(left / 60e3))} мин: ответа не было`)
        const m = post(p.id, say.remind(p, t, ctxOf(p, t, now)), t.id)
        log(t.spaceId, `${did(m)} напоминание перед сроком про «${t.title}»: ${p.name}.`, m?.id)
      }
      // Лестница напоминаний: не чаще раза в сутки, не в тихие часы, не больше трёх подряд без ответа
      if (inQuietHours(now, s.settings)) return
      for (const t of get().tasks) {
        if (!t.assigneeId || t.decision || t.status === 'done' || t.status === 'review' || t.announced === false) continue
        const p = person(t.assigneeId)
        if (!p || !canMessage(p) || levelWith(p, s.settings) < 1) continue
        const about = get().messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled')
        const last = about[about.length - 1]
        // Не раньше, чем владелец отправит предыдущее сообщение по этому делу
        if (last && (now.getTime() - new Date(last.at).getTime() < 20 * 3600e3 || about.some((m) => isPending(m, now)))) continue
        // Ступень считаем с последнего ответа человека: ответил — лестница начинается заново
        const lastReply = about.reduce((a, m) => (m.from === 'them' ? Math.max(a, new Date(m.at).getTime()) : a), 0)
        const steps = about.filter((m) => m.nudge && new Date(m.at).getTime() > lastReply).length
        const promised = t.promise?.due && new Date(t.promise.due).getTime() > lastReply - 1 ? new Date(t.promise.due) : undefined
        // Когда пора: срок ближе суток, или наступил день, который человек сам назвал
        const dueSoon = !!t.due && new Date(t.due).getTime() - now.getTime() < 24 * 3600e3
        const promiseDay = !!promised && promised.getTime() - now.getTime() < 12 * 3600e3
        if (!steps && !dueSoon && !promiseDay) continue
        if (steps >= 3) {
          if (t.history.some((h) => h.text === 'Три напоминания без ответа' && new Date(h.at).getTime() > lastReply)) continue
          // Четвёртого напоминания нет: дальше говорит владелец
          patchTask(t.id, { decision: { kind: 'question', text: say.talkInPerson(p, t) } }, 'Три напоминания без ответа')
          continue
        }
        if (steps === 0 && t.status === 'doing' && !promiseDay && !isOverdue(t, now)) continue
        const step = (steps + 1) as 1 | 2 | 3
        const m = postNudge(p.id, say.nudge(p, t, step, ctxOf(p, t, now)), t.id, step)
        log(t.spaceId, `${did(m)} напоминание ${step} из 3 про «${t.title}»: ${p.name}.`, m?.id)
      }
    },

    undo: (logId) => {
      const entry = get().aiLog.find((a) => a.id === logId)
      const m = get().messages.find((x) => x.id === entry?.messageId)
      if (!entry || !m || m.state !== 'scheduled') return
      set((s) => ({
        messages: s.messages.map((x) => (x.id === m.id ? { ...x, state: 'cancelled' as const } : x)),
        aiLog: s.aiLog.map((a) => (a.id === logId ? { ...a, undone: true } : a)),
      }))
      get().say('Отменил, сообщение не уйдёт')
    },

    sendNow: (messageId) =>
      set((s) => ({ messages: s.messages.map((m) => (m.id === messageId && m.state === 'scheduled' ? { ...m, state: 'sent' as const, at: iso(), sendAt: undefined } : m)) })),

    handOff: (messageId, how) => {
      const m = get().messages.find((x) => x.id === messageId)
      const p = person(m?.personId)
      if (!m || !p) return
      if (m.sending || m.via === 'bot') { get().say('Это сообщение уже отправил бот'); return }
      const t = task(m.taskId)
      const mark = (note: string) => {
        set((st) => ({ messages: st.messages.map((x) => (x.id === messageId ? { ...x, state: 'sent' as const, handed: iso() } : x)) }))
        if (t) patchTask(t.id, {}, note)
      }
      if (how === 'said') {
        mark(`${firstName(p.name)}: вы передали сами`)
        get().say('Отметил: вы передали сами')
        return
      }
      const h = handoff(p, m.text, t?.title)
      if (h.url && how !== 'copy' && typeof window !== 'undefined') {
        // Почта открывается в этой же вкладке, мессенджеры — в новой
        if (h.url.startsWith('mailto:')) window.location.href = h.url
        else window.open(h.url, '_blank', 'noopener')
        mark(`Открыт чат с готовым текстом: ${h.via}`)
        get().say(`${firstName(p.name)}: открыл ${h.via === 'почта' ? 'почту' : h.via} с готовым текстом, осталось нажать «Отправить»`)
        return
      }
      const nav = typeof navigator !== 'undefined' ? navigator : undefined
      const copied = () => {
        mark('Текст сообщения скопирован')
        get().say(`${firstName(p.name)}: текст скопирован, вставьте его в чат и отправьте`)
      }
      // На телефоне без прямой ссылки открываем системное «Поделиться»: там можно выбрать любой мессенджер
      if (how !== 'copy' && nav?.share && typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) {
        nav.share({ text: m.text }).then(() => mark('Отправлено через «Поделиться»'), () => {})
        return
      }
      if (nav?.clipboard) nav.clipboard.writeText(m.text).then(copied, () => get().say('Не получилось скопировать. Выделите текст в профиле человека и скопируйте вручную'))
      else get().say('Браузер не дал скопировать. Выделите текст в профиле человека и скопируйте вручную')
    },

    skipMessage: (messageId) =>
      set((s) => ({ messages: s.messages.map((m) => (m.id === messageId && isPending(m) ? { ...m, state: 'cancelled' as const } : m)) })),

    dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),

    // ───── Строка ввода: применить разобранную фразу ─────

    apply: (r, raw) => {
      const a = get()
      const elsewhere = (spaceId: string) => {
        const sp = a.spaces.find((x) => x.id === spaceId)
        return spaceId !== a.ui.spaceId && sp ? ` · «${sp.name}»` : ''
      }
      if (r.kind === 'plan') {
        a.startFlow({ raw, title: r.title, archetype: r.archetype, fit: r.fit, spaceId: r.spaceId })
      } else if (r.kind === 'task') {
        // Поручение без Pro: после пробного дело записывается на себя, «Тариф» объясняет почему
        if (r.assigneeId && !gate('delegate')) r = { ...r, assigneeId: undefined }
        const help = helpFor(r.title)
        const t = a.addTask({
          title: r.title, due: r.due?.toISOString(), hasTime: r.hasTime, assigneeId: r.assigneeId, withIds: r.withIds.length ? r.withIds : undefined,
          priority: r.priority, recur: r.recur, spaceId: r.spaceId, source: 'ai', announced: r.assigneeId ? true : undefined, place: r.place, why: r.why,
          history: [{ at: iso(), text: `Из фразы: «${raw}»` }],
          ...(help ? { prepared: help.prepared, checklist: help.checklist?.map((text) => ({ id: uid(), text, done: false })) } : {}),
        })
        const when = t.due ? `, ${fmtDue(t.due, t.hasTime)}` : ''
        const open = { label: 'Открыть', run: () => get().openTask(t.id) }
        const p = person(t.assigneeId)
        if (p) {
          const m = sendAssignment(t.id)
          offer(m ? `Поручил: ${p.name}${when}. Сообщение готово` : `Записал поручение. ${p.name} ${NO_WRITE}`, m, open)
        } else a.say(`Записал: «${t.title}»${when}` + elsewhere(r.spaceId) + (help ? `. ${help.say}` : ''), help ? { label: 'Посмотреть', run: () => get().openTask(t.id) } : open)
      } else if (r.kind === 'memo') {
        const m = a.addMemo({ title: r.memo.title, kind: r.memo.kind, until: r.memo.until.toISOString(), termMonths: r.memo.termMonths, leadDays: r.memo.leadDays, note: r.memo.note, spaceId: r.spaceId })
        log(r.spaceId, `Запомнил срок: ${m.title}, до ${fmtDate(m.until)}.`)
        set((st) => ({ ui: { ...st.ui, ...closed, tab: 'memory' } }))
        a.say(`Запомнил: ${m.title}, до ${fmtDate(m.until)}. Напомню за ${m.leadDays} ${plural(m.leadDays, ['день', 'дня', 'дней'])}`, { label: 'Проверить', run: () => get().openMemo(m.id) })
      } else if (r.kind === 'person') {
        const d = r.draft
        if (!a.roomForPerson()) return
        const p = a.addPerson({ name: d.name, role: d.role[0].toUpperCase() + d.role.slice(1), spaceId: r.spaceId, channel: d.channel ?? 'whatsapp', skills: d.skills, facts: d.facts })
        set((st) => ({ ui: { ...st.ui, ...closed, tab: 'people', focusPersonId: p.id } }))
        a.say(`Добавил в «Люди»: ${p.name}, ${d.role}`, { label: 'Дополнить профиль', run: () => get().openPerson(p.id) })
      } else if (r.kind === 'event') {
        a.addEvent({ spaceId: r.spaceId, title: r.title, start: r.start.toISOString(), end: new Date(r.start.getTime() + r.durationMin * 60000).toISOString(), withIds: r.withIds.length ? r.withIds : undefined })
        a.say(`Поставил в календарь: ${fmtDue(r.start.toISOString(), true)}` + elsewhere(r.spaceId), { label: 'Календарь', run: () => get().openMore('calendar') })
      } else if (r.kind === 'fact') {
        const p = person(r.personId)
        if (p) a.updatePerson(p.id, { facts: [...p.facts, r.fact] })
        a.say(`Запомнил${p ? ': ' + p.name : ''}`, p ? { label: 'Открыть', run: () => get().openPerson(p.id) } : undefined)
      } else if (r.kind === 'promise') {
        const p = person(r.personId)
        if (p) a.updatePerson(p.id, { promises: [...p.promises, r.text] })
        a.say(`Записал обещание${p ? ': ' + p.name : ''}`, p ? { label: 'Открыть', run: () => get().openPerson(p.id) } : undefined)
      } else {
        a.addTxn({ type: r.kind, amount: r.amount, category: r.category, note: r.note, spaceId: r.spaceId })
        a.say(`${r.kind === 'expense' ? 'Записал расход' : 'Записал доход'}: ${fmtMoney(r.amount, a.settings.currency)}, ${r.category.toLowerCase()}` + elsewhere(r.spaceId), { label: 'Деньги', run: () => get().openMore('money') })
      }
    },

    // ───── Люди ─────

    addPerson: (p) => {
      const s = get()
      const spaceId = p.spaceId ?? s.ui.spaceId
      const family = s.spaces.find((x) => x.id === spaceId)?.type === 'family'
      const full: Person = {
        id: uid(), role: '', spaceId, channel: 'whatsapp', autonomy: 1, formal: !family, consent: { status: 'none' },
        facts: [], promises: [], skills: [], color: COLORS[s.people.length % COLORS.length], ...p,
      }
      set((st) => ({ people: [...st.people, full] }))
      return full
    },

    addGroup: (name) => {
      const n = name.trim()
      if (!n) return null
      const s = get()
      if (s.groups.some((g) => g.name.toLowerCase() === n.toLowerCase())) { s.say(`Группа «${n}» уже есть`); return null }
      const g: Group = { id: uid(), name: n, color: GROUP_COLORS[s.groups.length % GROUP_COLORS.length], memberIds: [] }
      set((st) => ({ groups: [...st.groups, g] }))
      return g
    },
    updateGroup: (id, patch) => set((s) => ({ groups: s.groups.map((g) => (g.id === id ? { ...g, ...patch, name: patch.name?.trim() || g.name } : g)) })),
    deleteGroup: (id) => set((s) => ({ groups: s.groups.filter((g) => g.id !== id) })),
    toggleMember: (groupId, personId) =>
      set((s) => ({
        groups: s.groups.map((g) => (g.id !== groupId ? g : { ...g, memberIds: g.memberIds.includes(personId) ? g.memberIds.filter((x) => x !== personId) : [...g.memberIds, personId] })),
      })),

    sendToGroup: (groupId, text) => {
      const s = get()
      const g = s.groups.find((x) => x.id === groupId)
      const body = text.trim()
      if (!g || !body) return null
      const members = membersOf(g, s.people)
      if (!members.length) { s.say(`В группе «${g.name}» пока никого нет`); return null }
      if (!gate('delegate')) return null
      // Срок и суть берём из фразы; имена людей не ищем — получатели уже известны
      const r = parsePhrase(body, { people: [], spaces: s.spaces, spaceId: members[0].spaceId })
      // «Планёрка завтра в 8» разбирается как встреча: у группы это то же дело со временем
      const title0 = r.kind === 'task' || r.kind === 'event' ? r.title : body
      const what = title0.charAt(0).toUpperCase() + title0.slice(1)
      const due = r.kind === 'task' && r.due ? r.due.toISOString() : r.kind === 'event' ? new Date(r.start).toISOString() : undefined
      const hasTime = r.kind === 'task' ? r.hasTime : r.kind === 'event'
      const spaceId = members.every((p) => p.spaceId === members[0].spaceId) ? members[0].spaceId : s.ui.spaceId
      const goal: Goal = { id: uid(), spaceId, title: `${g.name}: ${what}`, short: what.split(/\s+/).slice(0, 2).join(' '), group: g.name, deadline: due, brief: body, createdAt: iso(), madeBy: 'local' }
      set((st) => ({ goals: [goal, ...st.goals] }))
      let sent = 0
      for (const p of members) {
        const t = get().addTask({ title: what, due, hasTime, goalId: goal.id, spaceId, priority: r.kind === 'task' ? r.priority : 2 })
        get().setAssignee(t.id, p.id)
        const d = task(t.id)?.decision
        if (d?.kind === 'draft') get().sendDraft(t.id, d.draft, 'quiet')
        if (get().messages.some((m) => m.taskId === t.id && m.from === 'assistant' && m.state !== 'cancelled')) sent++
      }
      const left = members.length - sent
      get().say(`«${g.name}»: ${what}. Сообщения готовы для ${sent} из ${members.length}${left ? `, у ${left} нет контакта` : ''}. Ответы каждого — в кольце проекта`,
        { label: 'Сообщения', run: () => get().openMore('outbox') })
      return goal
    },

    doneFor: (taskId) => {
      const t = task(taskId)
      if (!t || t.status === 'done') return
      const who = get().people.find((p) => p.id === t.assigneeId)
      get().setStatus(taskId, 'done', who ? `Отмечено вами за ${firstName(who.name)}` : undefined)
    },

    closeGoal: (goalId) => {
      for (const t of get().tasks.filter((x) => x.goalId === goalId && x.status !== 'done')) get().doneFor(t.id)
    },

    finishGoal: (id) => {
      const g = get().goals.find((x) => x.id === id)
      if (!g) return
      const prev = { status: g.status, doneAt: g.doneAt }
      set((s) => ({ goals: s.goals.map((x) => (x.id === id ? { ...x, status: 'done' as const, doneAt: iso() } : x)), ui: { ...s.ui, goalId: s.ui.goalId === id ? null : s.ui.goalId } }))
      get().say(`Проект «${g.short || g.title}» завершён`, { label: 'Отменить', run: () => set((s) => ({ goals: s.goals.map((x) => (x.id === id ? { ...x, ...prev } : x)) })) })
    },

    cancelGoal: (id) => {
      const s0 = get()
      const g = s0.goals.find((x) => x.id === id)
      if (!g) return
      const snap = { tasks: s0.tasks, messages: s0.messages, goals: s0.goals }
      const open = s0.tasks.filter((t) => t.goalId === id && t.status !== 'done')
      const now = iso()
      let told = 0
      for (const t of open) {
        const p = person(t.assigneeId)
        const sent = !!p && s0.messages.some((m) => m.taskId === t.id && m.personId === p.id && m.from === 'assistant' && m.state === 'sent' && !!m.handed)
        if (p && sent) { push({ personId: p.id, from: 'assistant', text: `${firstName(p.name)}, отбой по делу «${t.title}»: проект отменён, больше не нужно. Спасибо!`, state: 'sent', taskId: t.id }); told++ }
      }
      const ids = new Set(open.map((t) => t.id))
      set((s) => ({
        goals: s.goals.map((x) => (x.id === id ? { ...x, status: 'cancelled' as const, doneAt: now } : x)),
        tasks: s.tasks.map((t) => (ids.has(t.id) ? { ...t, status: 'done' as const, doneAt: now, cancelled: now, decision: undefined, history: [...t.history, { at: now, text: 'Отменено вместе с проектом' }] } : t)),
        messages: s.messages.map((m) => (m.taskId && ids.has(m.taskId) && isPending(m) && !/отбой/.test(m.text) ? { ...m, state: 'cancelled' as const } : m)),
        ui: { ...s.ui, goalId: s.ui.goalId === id ? null : s.ui.goalId },
      }))
      get().say(`Проект «${g.short || g.title}» отменён${told ? `. «Отбой» готов для ${told} ${plural(told, ['человека', 'человек', 'человек'])}` : ''}`, { label: 'Отменить', run: () => set(snap) })
    },

    archiveGoal: (id) => {
      const g = get().goals.find((x) => x.id === id)
      if (!g) return
      const prev = g.status
      set((s) => ({ goals: s.goals.map((x) => (x.id === id ? { ...x, status: 'archived' as const } : x)), ui: { ...s.ui, goalId: s.ui.goalId === id ? null : s.ui.goalId } }))
      get().say(`«${g.short || g.title}» в архиве`, { label: 'Отменить', run: () => set((s) => ({ goals: s.goals.map((x) => (x.id === id ? { ...x, status: prev } : x)) })) })
    },

    reopenGoal: (id) => set((s) => ({ goals: s.goals.map((x) => (x.id === id ? { ...x, status: 'active' as const, doneAt: undefined } : x)) })),

    setGoalLead: (id, personId) => {
      if (personId && !gate('delegate')) return
      set((s) => ({ goals: s.goals.map((x) => (x.id === id ? { ...x, leadId: personId } : x)) }))
    },

    moveTask: (taskId, goalId) => {
      const t = task(taskId)
      if (!t || (t.goalId ?? null) === goalId) return
      const from = t.goalId
      const g = goalId ? get().goals.find((x) => x.id === goalId) : undefined
      const p = person(t.assigneeId)
      const told = !!p && get().messages.some((m) => m.taskId === taskId && m.from === 'assistant' && m.state === 'sent' && !!m.handed)
      patchTask(taskId, { goalId: goalId ?? undefined, phase: undefined, ...(g ? { spaceId: g.spaceId } : {}) }, g ? `Перенесено в проект «${g.short || g.title}»` : 'Теперь без проекта')
      if (told && p && g && !t.decision) patchTask(taskId, { decision: { kind: 'question', text: `Сообщить ${firstName(p.name)}, что дело теперь в «${g.short || g.title}»?` } })
      get().say(g ? `Перенёс в «${g.short || g.title}»` : 'Теперь без проекта', { label: 'Отменить', run: () => patchTask(taskId, { goalId: from, decision: t.decision }) })
    },

    addToGoal: (goalId, personId) => {
      if (!gate('delegate')) return
      const g = get().goals.find((x) => x.id === goalId)
      const like = get().tasks.filter((x) => x.goalId === goalId).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))[0]
      if (!g || !like) return
      if (get().tasks.some((x) => x.goalId === goalId && x.assigneeId === personId && x.status !== 'done')) return
      const t = get().addTask({ title: like.title, due: like.due, hasTime: like.hasTime, goalId, phase: like.phase, spaceId: like.spaceId, priority: like.priority })
      get().setAssignee(t.id, personId)
      const d = task(t.id)?.decision
      if (d?.kind === 'draft') get().sendDraft(t.id, d.draft, 'quiet')
    },

    tellGroup: (groupId, text) => {
      const s = get()
      const g = s.groups.find((x) => x.id === groupId)
      const body = text.trim()
      if (!g || !body) return 0
      const members = membersOf(g, s.people)
      let ready = 0
      for (const p of members) if (post(p.id, body)) ready++
      const left = members.length - ready
      get().say(`«${g.name}»: сообщение готово для ${ready} из ${members.length}${left ? `, ${left} просили не писать` : ''}`,
        { label: 'Сообщения', run: () => get().openMore('outbox') })
      return ready
    },

    // Люди — бесплатно, как контакты. Платно — именно поручать им (ворота в setAssignee)
    roomForPerson: () => true,

    updatePerson: (id, patch) => set((s) => ({ people: s.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),

    deletePerson: (id) =>
      set((s) => ({
        people: s.people.filter((p) => p.id !== id),
        groups: s.groups.map((g) => ({ ...g, memberIds: g.memberIds.filter((x) => x !== id) })),
        messages: s.messages.filter((m) => m.personId !== id),
        notices: s.notices.filter((n) => n.personId !== id),
        tasks: s.tasks.map((t) => {
          if (t.assigneeId !== id && !t.withIds?.includes(id)) return t
          return { ...t, assigneeId: t.assigneeId === id ? undefined : t.assigneeId, decision: t.assigneeId === id ? undefined : t.decision, withIds: t.withIds?.filter((x) => x !== id) }
        }),
        events: s.events.map((e) => (e.withIds?.includes(id) ? { ...e, withIds: e.withIds.filter((x) => x !== id) } : e)),
        ui: { ...s.ui, personId: s.ui.personId === id ? null : s.ui.personId, focusPersonId: s.ui.focusPersonId === id ? null : s.ui.focusPersonId },
      })),

    // ───── Деньги, цели, календарь, входящие ─────

    addTxn: (t) => set((s) => ({ txns: [{ id: uid(), at: iso(), ...t }, ...s.txns] })),
    deleteTxn: (id) => set((s) => ({ txns: s.txns.filter((t) => t.id !== id) })),

    updateGoal: (id, patch) => set((s) => ({ goals: s.goals.map((g) => (g.id === id ? { ...g, ...patch, id } : g)) })),
    deleteGoal: (id) => {
      // Проект со сделанными шагами не удаляем: он уходит в архив, иначе шаги молча стали бы «разовыми»
      if (get().tasks.some((t) => t.goalId === id && t.status === 'done' && !t.cancelled)) { get().archiveGoal(id); return }
      set((s) => {
        const gone = new Set(s.tasks.filter((t) => t.goalId === id && t.status !== 'done').map((t) => t.id))
        return {
          goals: s.goals.filter((g) => g.id !== id),
          tasks: s.tasks.filter((t) => !gone.has(t.id)).map((t) => (t.goalId === id ? { ...t, goalId: undefined } : t)),
          messages: s.messages.map((m) => (m.taskId && gone.has(m.taskId) && (m.state === 'queued' || m.state === 'scheduled') ? { ...m, state: 'cancelled' as const } : m)),
          memos: s.memos.map((m) => (m.taskId && gone.has(m.taskId) ? { ...m, taskId: undefined } : m)),
          ui: { ...s.ui, goalId: s.ui.goalId === id ? null : s.ui.goalId },
        }
      })
    },

    addEvent: (e) => set((s) => ({ events: [...s.events, { id: uid(), ...e }] })),
    deleteEvent: (id) => set((s) => ({ events: s.events.filter((e) => e.id !== id) })),

    inboxToTask: (id) => {
      const it = get().inbox.find((x) => x.id === id)
      if (!it) return
      const short = it.text.length > 70 ? it.text.slice(0, 67) + '…' : it.text
      const due = addDays(new Date(), 1)
      due.setHours(12, 0, 0, 0)
      const from = get().people.find((p) => p.name === it.from)
      get().addTask({ title: `${it.from}: ${short}`, notes: it.text, spaceId: it.spaceId, source: 'inbox', due: due.toISOString(), withIds: from ? [from.id] : undefined, history: [{ at: iso(), text: `Из входящего: ${it.from}, ${channelName(it.source)}` }] })
      set((s) => ({ inbox: s.inbox.map((x) => (x.id === id ? { ...x, processed: true } : x)) }))
      get().say('Сделал делом на завтра')
    },
    inboxDismiss: (id) => set((s) => ({ inbox: s.inbox.map((x) => (x.id === id ? { ...x, processed: true } : x)) })),

    // ───── Пространства ─────

    addSpace: (name, type) => {
      const id = uid()
      set((s) => ({ spaces: [...s.spaces, { id, name, type }] }))
    },
    updateSpace: (id, patch) => set((s) => ({ spaces: s.spaces.map((x) => (x.id === id ? { ...x, ...patch, id } : x)) })),
    deleteSpace: (id) =>
      set((s) => {
        if (s.spaces.length < 2) return {}
        const spaces = s.spaces.filter((x) => x.id !== id)
        const gone = new Set(s.people.filter((p) => p.spaceId === id).map((p) => p.id))
        const keep = <T extends { spaceId: string }>(list: T[]) => list.filter((x) => x.spaceId !== id)
        return {
          spaces,
          tasks: keep(s.tasks), people: keep(s.people), txns: keep(s.txns), goals: keep(s.goals), events: keep(s.events),
          inbox: keep(s.inbox), aiLog: keep(s.aiLog), notices: keep(s.notices), memos: keep(s.memos),
          messages: s.messages.filter((m) => !gone.has(m.personId)),
          ui: { ...s.ui, ...closed, spaceId: s.ui.spaceId === id ? spaces[0].id : s.ui.spaceId },
        }
      }),

    // ───── Настройки и данные ─────

    setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

    // ───── Telegram-бот владельца ─────

    connectBot: async (raw) => {
      const token = raw.trim()
      if (!tokenLooksRight(token)) return 'Это не похоже на ключ бота. Он выглядит так: 1234567890:AAH… Скопируйте его целиком из сообщения BotFather'
      try {
        const me = await tg<{ username: string }>(token, 'getMe')
        get().setSettings({ tgToken: token, tgBot: me.username, tgOffset: 0 })
        get().say(`Бот @${me.username} подключён`)
        return null
      } catch (e) {
        return /unauthorized|not found/i.test(String(e)) ? 'Telegram не принял ключ. Проверьте, что он скопирован целиком' : 'Не получилось связаться с Telegram. Проверьте интернет и попробуйте ещё раз'
      }
    },
    disconnectBot: () => {
      set((s) => ({ settings: { ...s.settings, tgToken: undefined, tgBot: undefined, tgOffset: undefined, tgOwnerChat: undefined, tgOwnerKey: undefined }, people: s.people.map((p) => ({ ...p, tgChat: undefined })) }))
      get().say('Бот отключён. Сообщения снова готовлю для отправки вручную')
    },
    ownerBotLink: () => {
      const st = get().settings
      if (!st.tgBot) return null
      const key = st.tgOwnerKey ?? uid().replace(/-/g, '').slice(0, 16)
      if (!st.tgOwnerKey) get().setSettings({ tgOwnerKey: key })
      return `https://t.me/${st.tgBot}?start=own_${key}`
    },
    pollBot: async () => {
      const token = get().settings.tgToken
      if (!token || polling) return
      polling = true
      try {
        const ups = await tgUpdates(token, get().settings.tgOffset ?? 0)
        for (const u of ups) {
          const msg = u.message
          if (!msg || msg.chat.type !== 'private') continue
          const file = tgMediaOf(msg)
          if (!msg.text && file) {
            // Фото, видео, файл или голосовое от исполнителя: кладём в чат дела
            const p = get().people.find((x) => x.tgChat === msg.chat.id)
            if (!p) continue
            const t = bindTask(p.id)
            let ref: MediaRef | null = null
            if ((file.size ?? 0) <= 20 * 1024 * 1024) {
              try {
                const blob = await tgFile(token, file.id)
                const id = uid()
                await putBlob(id, blob)
                ref = { id, kind: file.kind, name: file.name, size: blob.size, at: iso(), ...(file.duration ? { duration: file.duration } : {}) }
              } catch { ref = null }
            }
            const what = file.kind === 'image' ? 'фото' : file.kind === 'video' ? 'видео' : file.kind === 'audio' ? 'голосовое' : 'файл'
            const caption = msg.caption?.trim() ?? ''
            if (caption) get().incoming(p.id, caption, t?.id, 'bot')
            else push({ personId: p.id, from: 'them', text: ref ? '' : `${firstName(p.name)} ${/[ая]$/i.test(firstName(p.name)) ? 'прислала' : 'прислал'} ${what} — откройте в Telegram`, taskId: t?.id, state: 'sent', via: 'bot' })
            if (ref) {
              const last = [...get().messages].reverse().find((m) => m.personId === p.id && m.from === 'them')
              if (last) patchMessage(last.id, { media: [...(last.media ?? []), ref] })
              if (t) patchTask(t.id, { media: [...(task(t.id)?.media ?? []), ref] }, `${firstName(p.name)}: прислал ${what}`)
            }
            continue
          }
          if (!msg.text) continue
          const text = msg.text.trim()
          const chat = msg.chat.id
          const start = text.match(/^\/start(?:\s+(\S+))?/)
          const owner = firstName(get().settings.userName)
          const plain = (t: string) => tg(token, 'sendMessage', { chat_id: chat, text: t, reply_markup: JSON.stringify({ remove_keyboard: true }) }).catch(() => {})
          const key = get().settings.tgOwnerKey
          if (start && key && start[1] === `own_${key}`) {
            get().setSettings({ tgOwnerChat: chat })
            plain('Готово, это ваш чат с ассистентом. Пишите сюда дела или пересылайте сообщения из других чатов: «Принести поделку к 20-му» станет делом со сроком.')
            get().say('Ваш Telegram подключён: пересылайте боту сообщения, и они станут делами')
            continue
          }
          if (chat === get().settings.tgOwnerChat && !start) {
            // Владелец пишет или пересылает своему боту: разбираем как фразу из строки ввода
            const a = get()
            const r = parsePhrase(text, { people: a.people, spaces: a.spaces, spaceId: a.ui.spaceId })
            if (r.kind === 'task') {
              a.apply(r, text)
              const t = get().tasks[0]
              const who = person(t?.assigneeId)
              plain(t ? `Записал: «${t.title}»${t.due ? `, ${fmtDue(t.due, t.hasTime)}` : ''}${who ? `. Поручил: ${firstName(who.name)}` : ''}` : 'Записал')
            } else {
              set((st) => ({ inbox: [{ id: uid(), at: iso(), spaceId: a.ui.spaceId, source: 'telegram', from: 'Вы', text }, ...st.inbox] }))
              plain('Положил во «Входящие»: разберём в приложении')
            }
            continue
          }
          if (start) {
            const p = get().people.find((x) => x.id === start[1])
            if (!p) {
              tgSend(token, chat, 'Здравствуйте! Чтобы получать здесь дела, откройте ссылку-приглашение, которую вам прислали.').catch(() => {})
              continue
            }
            set((s) => ({ people: s.people.map((x) => (x.id === p.id ? { ...x, tgChat: chat, channel: 'telegram' as const, consent: { status: 'yes' as const, at: iso(), via: 'telegram' as const, text: '/start' } } : x.tgChat === chat ? { ...x, tgChat: undefined } : x)) }))
            tgSend(token, chat, `${firstName(p.name)}, готово. Сюда будут приходить дела и напоминания${owner ? `. Отправитель: ${owner}` : ''}. Отвечайте кнопками или словами: «готово», «взял в работу», «не успеваю, можно до пятницы?».`).catch(() => {})
            log(p.spaceId, `${p.name}: подключился к боту в Telegram. Поручения и напоминания теперь уходят сами.`)
            get().say(`${p.name}: Telegram подключён`)
            // То, что ждало ручной отправки, бот отправляет сразу
            for (const m of get().messages) if (m.personId === p.id && isPending(m)) deliver(m)
            continue
          }
          const p = get().people.find((x) => x.tgChat === chat)
          if (p) get().incoming(p.id, text, undefined, 'bot')
          else tgSend(token, chat, 'Я вас пока не знаю. Откройте ссылку-приглашение, которую вам прислали.').catch(() => {})
        }
        if (ups.length) get().setSettings({ tgOffset: ups[ups.length - 1].update_id + 1 })
      } catch (e) {
        if (/unauthorized/i.test(String(e))) {
          get().setSettings({ tgToken: undefined })
          get().say('Telegram больше не принимает ключ бота. Подключите бота заново в настройках')
        }
      } finally {
        polling = false
      }
    },
    resetDemo: () =>
      set((s) => {
        // Прежние записи не пропадают: копию можно вернуть в настройках
        backupData({ ...pickData(s), schema: SCHEMA })
        const seed = makeSeed()
        return { ...seed, settings: { ...seed.settings, userName: s.settings.userName, city: s.settings.city, onboarded: true }, ui: { ...s.ui, ...closed, spaceId: seed.spaces[0].id, focusPersonId: null } }
      }),
    clearAll: () =>
      set((s) => {
        backupData({ ...pickData(s), schema: SCHEMA })
        const empty = makeEmpty()
        return { ...empty, settings: { ...s.settings, onboarded: true, fromV1: undefined }, ui: { ...s.ui, ...closed, spaceId: empty.spaces[0].id, focusPersonId: null } }
      }),
    importData: (raw) => {
      const d = migrate(raw)
      if (!d) return false
      set((s) => ({ ...d, ui: { ...s.ui, ...closed, spaceId: d.spaces[0].id, focusPersonId: null } }))
      return true
    },
    restoreBackup: () => {
      const d = loadBackup()
      if (!d) return false
      set((s) => {
        backupData({ ...pickData(s), schema: SCHEMA })
        return { ...d, ui: { ...s.ui, ...closed, spaceId: d.spaces[0].id, focusPersonId: null } }
      })
      return true
    },
  }
})

// Сохранение на устройстве при каждом изменении данных
let lastSaved = ''
useStore.subscribe((s) => {
  const json = JSON.stringify({ ...pickData(s), schema: SCHEMA })
  if (json === lastSaved) return
  lastSaved = json
  saveData(JSON.parse(json))
})

export function exportData(): string {
  return JSON.stringify({ ...pickData(useStore.getState()), schema: SCHEMA }, null, 2)
}

/** Подпись состояния сообщения в переписке: отправил ли его владелец. */
export function messageState(m: Message, now = new Date()): string {
  if (m.from !== 'assistant' || m.handed === 'old') return ''
  if (m.sending) return 'отправляется'
  if (m.via === 'bot') return 'отправлено ботом'
  if (m.handed) return 'отправлено вами'
  return isPending(m, now) ? 'ждёт отправки' : 'не отправлено'
}
