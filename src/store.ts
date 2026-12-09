import { create } from 'zustand'
import { addDays } from './ai/dates'
import { parseReply, breakdownGoal, type ParseResult } from './ai/parser'
import { makeSeed, uid, type Data } from './seed'
import type { Channel, Face, Message, Person, Recur, Task, TaskStatus } from './types'

const KEY = 'delegio:v1'
const SCHEMA = 1 // версия формата данных, повышается вместе с миграцией

// Хранилище с запасным вариантом в памяти (если localStorage недоступен)
const mem: Record<string, string> = {}
const storage = {
  get(k: string) {
    try { return localStorage.getItem(k) } catch { return mem[k] ?? null }
  },
  set(k: string, v: string) {
    try { localStorage.setItem(k, v) } catch { mem[k] = v }
  },
}

function load(): Data {
  const raw = storage.get(KEY)
  if (raw) {
    try { return JSON.parse(raw) as Data } catch { /* повреждённые данные — берём демо */ }
  }
  return makeSeed()
}

export interface UI {
  face: Face
  view: string
  personId: string | null
  taskId: string | null
  toast: string | null
}

interface Actions {
  setFace(f: Face): void
  go(view: string): void
  openPerson(id: string | null): void
  openTask(id: string | null): void
  say(text: string): void
  apply(r: ParseResult, raw: string): void
  addTask(t: Partial<Task> & { title: string }): Task
  updateTask(id: string, patch: Partial<Task>, note?: string): void
  setStatus(id: string, status: TaskStatus, note?: string): void
  deleteTask(id: string): void
  decide(id: string, accept: boolean): void
  simulateReply(taskId: string, text: string): void
  remind(taskId: string): void
  addPerson(p: Partial<Person> & { name: string }): void
  updatePerson(id: string, patch: Partial<Person>): void
  addTxn(t: { type: 'expense' | 'income'; amount: number; category: string; note: string; face: Face }): void
  deleteTxn(id: string): void
  addGoal(title: string, face: Face, deadline?: string, withSteps?: boolean): void
  deleteGoal(id: string): void
  deleteEvent(id: string): void
  inboxToTask(id: string): void
  inboxDismiss(id: string): void
  setSettings(patch: Partial<Data['settings']>): void
  resetDemo(): void
  clearAll(): void
  importData(d: Data): void
}

export type State = Data & { ui: UI } & Actions

const now = () => new Date().toISOString()

export function channelName(c: Channel) {
  return { whatsapp: 'WhatsApp', telegram: 'Telegram', app: 'Приложение', email: 'Почта' }[c]
}

function nextDue(due: string | undefined, recur: Recur): string | undefined {
  if (!recur) return undefined
  let d = due ? new Date(due) : new Date()
  const today = new Date()
  do {
    if (recur === 'daily') d = addDays(d, 1)
    else if (recur === 'weekly') d = addDays(d, 7)
    else if (recur === 'monthly') { d = new Date(d); d.setMonth(d.getMonth() + 1) }
    else { d = addDays(d, 1); while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1) }
  } while (d < today && d.toDateString() !== today.toDateString())
  return d.toISOString()
}

export const useStore = create<State>((set, get) => {
  const msg = (personId: string, from: Message['from'], text: string, taskId?: string): Message => ({ id: uid(), personId, at: now(), from, text, taskId })

  const delegateText = (p: Person, t: Task) => {
    const s = get().settings
    const first = p.name.split(' ')[0]
    const casual = p.face === 'home'
    const when = t.due ? ` Срок: ${fmtDue(t.due, t.hasTime)}.` : ''
    const what = s.userName ? `${s.userName} просит: «${t.title}».` : `Новое поручение: «${t.title}».`
    const ask = casual
      ? 'Ответь «готово», когда сделаешь, или напиши, если нужен другой срок.'
      : 'Ответьте «готово», когда сделаете, или напишите, если нужен другой срок.'
    return `${first}, ${casual ? 'привет' : 'здравствуйте'}! ${what}${when} ${ask} Это ${s.assistantName}, ИИ-ассистент.`
  }

  return {
    ...load(),
    ui: { face: 'work', view: 'today', personId: null, taskId: null, toast: null },

    setFace: (face) => set((s) => ({ ui: { ...s.ui, face, personId: null, taskId: null } })),
    go: (view) => set((s) => ({ ui: { ...s.ui, view, personId: null, taskId: null } })),
    openPerson: (personId) => set((s) => ({ ui: { ...s.ui, personId, taskId: null } })),
    openTask: (taskId) => set((s) => ({ ui: { ...s.ui, taskId, personId: null } })),
    say: (toast) => {
      set((s) => ({ ui: { ...s.ui, toast } }))
      setTimeout(() => { if (get().ui.toast === toast) set((s) => ({ ui: { ...s.ui, toast: null } })) }, 3500)
    },

    addTask: (t) => {
      const task: Task = {
        id: uid(), face: get().ui.face, status: 'todo', priority: 2, createdAt: now(), source: 'manual',
        history: [{ at: now(), text: 'Создано' }], ...t,
      }
      set((s) => ({ tasks: [task, ...s.tasks] }))
      if (task.assigneeId) {
        const p = get().people.find((x) => x.id === task.assigneeId)
        if (p) {
          set((s) => ({
            messages: [...s.messages, msg(p.id, 'assistant', delegateText(p, task), task.id)],
            aiLog: [{ id: uid(), at: now(), face: task.face, text: `Отправил поручение «${task.title}» — ${p.name}, ${channelName(p.channel)}.` }, ...s.aiLog],
          }))
        }
      }
      return task
    },

    updateTask: (id, patch, note) =>
      set((s) => ({
        tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch, history: note ? [...t.history, { at: now(), text: note }] : t.history } : t)),
      })),

    setStatus: (id, status, note) => {
      const t = get().tasks.find((x) => x.id === id)
      if (!t) return
      const labels: Record<TaskStatus, string> = { todo: 'Возвращено в работу', doing: 'В работе', review: 'На проверке', done: 'Выполнено' }
      get().updateTask(id, { status, doneAt: status === 'done' ? now() : undefined, needsDecision: status === 'done' ? undefined : t.needsDecision }, note ?? labels[status])
      // автоповтор
      if (status === 'done' && t.recur && t.status !== 'done') {
        const due = nextDue(t.due, t.recur)
        set((s) => ({
          tasks: [{ ...t, id: uid(), status: 'todo', due, doneAt: undefined, needsDecision: undefined, checkNote: undefined, proposedDue: undefined, createdAt: now(), history: [{ at: now(), text: 'Создано автоповтором' }] }, ...s.tasks],
        }))
      }
    },

    deleteTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id), ui: { ...s.ui, taskId: null } })),

    decide: (id, accept) => {
      const t = get().tasks.find((x) => x.id === id)
      if (!t) return
      const p = get().people.find((x) => x.id === t.assigneeId)
      if (t.proposedDue) {
        if (accept) {
          get().updateTask(id, { due: t.proposedDue, proposedDue: undefined, needsDecision: undefined }, `Перенос согласован: ${fmtDue(t.proposedDue)}`)
          if (p) set((s) => ({ messages: [...s.messages, msg(p.id, 'assistant', `Перенос согласован, новый срок: ${fmtDue(t.proposedDue!)}.`, id)] }))
        } else {
          get().updateTask(id, { proposedDue: undefined, needsDecision: undefined }, 'В переносе отказано')
          if (p) set((s) => ({ messages: [...s.messages, msg(p.id, 'assistant', `К сожалению, срок остаётся прежним: ${t.due ? fmtDue(t.due, t.hasTime) : 'как договаривались'}.`, id)] }))
        }
      } else if (t.status === 'review') {
        if (accept) {
          get().setStatus(id, 'done', 'Результат принят')
          if (p) set((s) => ({ messages: [...s.messages, msg(p.id, 'assistant', `Принято, спасибо! «${t.title}» закрыто.`, id)] }))
        } else {
          get().updateTask(id, { status: 'doing', needsDecision: undefined }, 'Возвращено на доработку')
          if (p) set((s) => ({ messages: [...s.messages, msg(p.id, 'assistant', `По «${t.title}» нужна доработка. ${t.checkNote ?? ''}`.trim(), id)] }))
        }
      } else {
        get().updateTask(id, { needsDecision: undefined }, accept ? 'Решение: да' : 'Решение: нет')
      }
      get().say(accept ? 'Готово, я передал решение' : 'Понял, сообщил исполнителю')
    },

    // Имитация ответа участника в мессенджере (до подключения WhatsApp/Telegram)
    simulateReply: (taskId, text) => {
      const t = get().tasks.find((x) => x.id === taskId)
      const p = get().people.find((x) => x.id === t?.assigneeId)
      if (!t || !p) return
      set((s) => ({ messages: [...s.messages, msg(p.id, 'them', text, taskId)] }))
      const intent = parseReply(text)
      const auto = Math.min(get().settings.aiAutonomy, p.autonomy)
      const first = p.name.split(' ')[0]
      if (intent.type === 'done') {
        // По ТЗ решение о приёмке в MVP всегда за человеком, ассистент только готовит его
        get().updateTask(taskId, { status: 'review', needsDecision: `${first} сообщает, что готово. Принять результат?`, checkNote: 'Ассистент: ответ получен, вложений нет.' }, `${first}: «${text}»`)
      } else if (intent.type === 'reschedule') {
        const due = (intent.due ?? addDays(t.due ? new Date(t.due) : new Date(), 1)).toISOString()
        const within = t.due ? (new Date(due).getTime() - new Date(t.due).getTime()) / 864e5 <= 1 : true
        if (auto >= 2 && within && t.priority !== 1) {
          get().updateTask(taskId, { due }, `Запрошен перенос, согласовано автоматически: ${fmtDue(due)}`)
          set((s) => ({
            messages: [...s.messages, msg(p.id, 'assistant', `Хорошо, переносим на ${fmtDue(due)}.`, taskId)],
            aiLog: [{ id: uid(), at: now(), face: t.face, text: `Согласовал перенос «${t.title}» на ${fmtDue(due)} (${p.name}).` }, ...s.aiLog],
          }))
        } else {
          get().updateTask(taskId, { proposedDue: due, needsDecision: `${first} просит перенести на ${fmtDue(due)}: «${text}»` }, `${first}: «${text}»`)
        }
      } else if (intent.type === 'doing' || intent.type === 'promise') {
        get().updateTask(taskId, { status: 'doing' }, `${first}: «${text}»`)
      } else if (intent.type === 'question') {
        get().updateTask(taskId, { needsDecision: `${first} спрашивает: «${text}»` }, `${first}: «${text}»`)
      } else {
        get().updateTask(taskId, {}, `${first}: «${text}»`)
      }
    },

    remind: (taskId) => {
      const t = get().tasks.find((x) => x.id === taskId)
      const p = get().people.find((x) => x.id === t?.assigneeId)
      if (!t || !p) return
      const first = p.name.split(' ')[0]
      set((s) => ({ messages: [...s.messages, msg(p.id, 'assistant', `${first}, напоминаю про «${t.title}»${t.due ? `, срок ${fmtDue(t.due, t.hasTime)}` : ''}. Как продвигается?`, taskId)] }))
      get().updateTask(taskId, {}, `Напоминание отправлено (${channelName(p.channel)})`)
      get().say(`Напомнил: ${p.name}, ${channelName(p.channel)}`)
    },

    apply: (r, raw) => {
      const a = get()
      if (r.kind === 'task') {
        const t = a.addTask({ title: r.title, due: r.due?.toISOString(), hasTime: r.hasTime, assigneeId: r.assigneeId, priority: r.priority, recur: r.recur, face: r.face, source: 'ai', history: [{ at: now(), text: `Из фразы: «${raw}»` }] })
        const p = a.people.find((x) => x.id === t.assigneeId)
        a.say(p ? `Поручил: ${p.name}, ${channelName(p.channel)}` : 'Добавил в ваши дела')
      } else if (r.kind === 'expense' || r.kind === 'income') {
        a.addTxn({ type: r.kind, amount: r.amount, category: r.category, note: r.note, face: r.face })
        a.say(r.kind === 'expense' ? 'Записал расход' : 'Записал доход')
      } else if (r.kind === 'goal') {
        a.addGoal(r.title, r.face, r.deadline?.toISOString(), true)
        a.say('Создал цель и разбил на шаги')
      } else if (r.kind === 'event') {
        const end = new Date(r.start.getTime() + r.durationMin * 60000)
        set((s) => ({ events: [...s.events, { id: uid(), face: r.face, title: r.title, start: r.start.toISOString(), end: end.toISOString(), withIds: r.withIds }] }))
        a.say('Поставил в календарь')
      } else if (r.kind === 'fact') {
        set((s) => ({ people: s.people.map((p) => (p.id === r.personId ? { ...p, facts: [...p.facts, r.fact] } : p)) }))
        a.say('Запомнил')
      }
    },

    addPerson: (p) =>
      set((s) => ({
        people: [...s.people, { id: uid(), role: '', face: s.ui.face, channel: 'whatsapp', autonomy: 1, facts: [], promises: [], color: ['#3D3BF3', '#0E9F6E', '#E8590C', '#9C36B5', '#D6336C', '#1C7ED6'][s.people.length % 6], ...p }],
      })),
    updatePerson: (id, patch) => set((s) => ({ people: s.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),

    addTxn: (t) => set((s) => ({ txns: [{ id: uid(), at: now(), ...t }, ...s.txns] })),
    deleteTxn: (id) => set((s) => ({ txns: s.txns.filter((t) => t.id !== id) })),

    addGoal: (title, face, deadline, withSteps) => {
      const id = uid()
      set((s) => ({ goals: [...s.goals, { id, title, face, deadline }] }))
      if (withSteps) {
        const steps = breakdownGoal(title)
        const end = deadline ? new Date(deadline) : addDays(new Date(), 60)
        const span = Math.max(steps.length, (end.getTime() - Date.now()) / 864e5)
        const tasks: Task[] = steps.map((st, i) => ({
          id: uid(), title: st, face, status: 'todo', priority: 2, goalId: id, createdAt: now(), source: 'ai',
          due: addDays(new Date(), Math.round((span / steps.length) * (i + 1))).toISOString(),
          history: [{ at: now(), text: 'Шаг цели (разбивка ИИ)' }],
        }))
        set((s) => ({ tasks: [...tasks, ...s.tasks] }))
      }
    },
    deleteGoal: (id) => set((s) => ({ goals: s.goals.filter((g) => g.id !== id), tasks: s.tasks.map((t) => (t.goalId === id ? { ...t, goalId: undefined } : t)) })),
    deleteEvent: (id) => set((s) => ({ events: s.events.filter((e) => e.id !== id) })),

    inboxToTask: (id) => {
      const it = get().inbox.find((x) => x.id === id)
      if (!it) return
      const title = it.text.length > 70 ? it.text.slice(0, 67) + '…' : it.text
      get().addTask({ title: `${it.from}: ${title}`, notes: it.text, source: 'inbox', due: addDays(new Date(), 1).toISOString(), history: [{ at: now(), text: `Из входящего (${it.from})` }] })
      set((s) => ({ inbox: s.inbox.map((x) => (x.id === id ? { ...x, processed: true } : x)) }))
      get().say('Превратил в дело')
    },
    inboxDismiss: (id) => set((s) => ({ inbox: s.inbox.map((x) => (x.id === id ? { ...x, processed: true } : x)) })),

    setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
    resetDemo: () => set(() => ({ ...makeSeed(), settings: { ...makeSeed().settings, onboarded: true } })),
    clearAll: () =>
      set((s) => ({ tasks: [], people: [], messages: [], txns: [], goals: [], events: [], inbox: [], aiLog: [], settings: { ...s.settings, onboarded: true } })),
    importData: (d) => set(() => ({ ...d })),
  }
})

// Сохранение (local-first): всё состояние, кроме интерфейса, лежит на устройстве
useStore.subscribe((s) => {
  const { tasks, people, messages, txns, goals, events, inbox, aiLog, settings } = s
  storage.set(KEY, JSON.stringify({ schema: SCHEMA, tasks, people, messages, txns, goals, events, inbox, aiLog, settings }))
})

export function exportData(): string {
  const { tasks, people, messages, txns, goals, events, inbox, aiLog, settings } = useStore.getState()
  return JSON.stringify({ tasks, people, messages, txns, goals, events, inbox, aiLog, settings }, null, 2)
}

// ───── Форматирование и производные показатели ─────

const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

export function dayDiff(iso: string) {
  const a = new Date(iso); a.setHours(0, 0, 0, 0)
  const b = new Date(); b.setHours(0, 0, 0, 0)
  return Math.round((a.getTime() - b.getTime()) / 864e5)
}

export function fmtTime(iso: string) {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function fmtDue(iso: string, hasTime?: boolean) {
  const d = new Date(iso)
  const diff = dayDiff(iso)
  let day: string
  if (diff === 0) day = 'сегодня'
  else if (diff === 1) day = 'завтра'
  else if (diff === -1) day = 'вчера'
  else if (diff > 1 && diff < 7) day = WD[d.getDay()] + ', ' + d.getDate() + ' ' + MON[d.getMonth()]
  else day = d.getDate() + ' ' + MON[d.getMonth()]
  return hasTime ? `${day}, ${fmtTime(iso)}` : day
}

export function fmtMoney(n: number, cur: string) {
  return Math.round(n).toLocaleString('ru-RU').replace(/,/g, ' ') + ' ' + cur
}

export function isOverdue(t: Task) {
  if (t.status === 'done' || !t.due) return false
  return t.hasTime ? new Date(t.due) < new Date() : dayDiff(t.due) < 0
}

// Индекс надёжности: доля поручений, выполненных в срок, с поправкой на текущие просрочки
export function reliability(personId: string, tasks: Task[]) {
  const mine = tasks.filter((t) => t.assigneeId === personId)
  const done = mine.filter((t) => t.status === 'done')
  const onTime = done.filter((t) => !t.due || !t.doneAt || dayDiff(t.doneAt) - dayDiff(t.due) <= 0).length
  const overdueNow = mine.filter(isOverdue).length
  const total = done.length + overdueNow
  if (!total) return { score: null as number | null, done: 0, onTime: 0, overdueNow, active: mine.length - done.length }
  return { score: Math.round((onTime / total) * 100), done: done.length, onTime, overdueNow, active: mine.length - done.length }
}

// Прогноз срыва срока
export function riskOf(t: Task, tasks: Task[]): { level: 'high' | 'mid' | 'low'; why: string } | null {
  if (t.status === 'done' || !t.due) return null
  if (isOverdue(t)) return { level: 'high', why: 'Срок прошёл' }
  const diff = dayDiff(t.due)
  if (t.assigneeId) {
    const r = reliability(t.assigneeId, tasks)
    if (r.score !== null && r.score < 70 && diff <= 2 && t.status === 'todo') return { level: 'high', why: `Исполнитель срывает ${100 - r.score}% сроков и ещё не начал` }
    if (diff <= 0 && t.status === 'todo') return { level: 'mid', why: 'Срок сегодня, а работа не начата' }
    if (r.active >= 4 && diff <= 2) return { level: 'mid', why: `У исполнителя ${r.active} активных задач` }
  } else if (diff <= 0 && t.status === 'todo' && t.priority === 1) return { level: 'mid', why: 'Важное дело на сегодня не начато' }
  return null
}

// Автоплан дня: раскладывает дела без времени в свободные окна между встречами
export interface Slot { start: Date; end: Date; title: string; kind: 'event' | 'task'; id: string; fixed: boolean }

export function autoplan(s: Pick<State, 'tasks' | 'events' | 'settings'>, face: Face): { slots: Slot[]; overflow: Task[] } {
  const day = new Date()
  const at = (h: number, m = 0) => { const d = new Date(day); d.setHours(h, m, 0, 0); return d }
  const fixed: Slot[] = []
  for (const e of s.events) if (e.face === face && dayDiff(e.start) === 0) fixed.push({ start: new Date(e.start), end: new Date(e.end), title: e.title, kind: 'event', id: e.id, fixed: true })
  const mine = s.tasks.filter((t) => t.face === face && !t.assigneeId && t.status !== 'done' && t.due && dayDiff(t.due) <= 0)
  for (const t of mine.filter((t) => t.hasTime && dayDiff(t.due!) === 0)) {
    const st = new Date(t.due!)
    fixed.push({ start: st, end: new Date(st.getTime() + (t.durationMin ?? 30) * 60000), title: t.title, kind: 'task', id: t.id, fixed: true })
  }
  fixed.sort((a, b) => a.start.getTime() - b.start.getTime())
  const flex = mine.filter((t) => !(t.hasTime && dayDiff(t.due!) === 0)).sort((a, b) => a.priority - b.priority || dayDiff(a.due!) - dayDiff(b.due!))
  const slots: Slot[] = [...fixed]
  const overflow: Task[] = []
  let cursor = new Date(Math.max(at(s.settings.workStart).getTime(), roundUp(new Date()).getTime()))
  const endDay = at(s.settings.workEnd)
  for (const t of flex) {
    const dur = (t.durationMin ?? 30) * 60000
    let placed = false
    while (cursor.getTime() + dur <= endDay.getTime()) {
      const clash = slots.find((x) => x.start.getTime() < cursor.getTime() + dur && x.end.getTime() > cursor.getTime())
      if (clash) { cursor = new Date(clash.end.getTime() + 10 * 60000); continue }
      slots.push({ start: new Date(cursor), end: new Date(cursor.getTime() + dur), title: t.title, kind: 'task', id: t.id, fixed: false })
      cursor = new Date(cursor.getTime() + dur + 10 * 60000)
      placed = true
      break
    }
    if (!placed) overflow.push(t)
  }
  slots.sort((a, b) => a.start.getTime() - b.start.getTime())
  return { slots, overflow }
}

function roundUp(d: Date) {
  const x = new Date(d)
  x.setMinutes(Math.ceil(x.getMinutes() / 15) * 15, 0, 0)
  return x
}
