// Лента под кольцами — только где нужен ваш взгляд: как идёт дело у исполнителя (ход, последнее слово),
// как ассистент сделал свою часть и почему выбрал так (пост «Процесс»). Сделанное — в «Исполненных».
// Лента конечная: за последние двое суток и не больше 12 записей, в конце «Вы всё посмотрели».
// Чистые функции: только данные и время.

import type { Data, Task } from '../types'

export const POST_LIMIT = 12
const WINDOW = 48 * 3600_000

export type Post =
  | { kind: 'reply'; id: string; at: string; personId: string; taskId?: string; text: string }
  /** Как идёт дело у исполнителя: что сейчас, последнее слово, можно вмешаться прямо из карточки. На проект — одна карточка. */
  | { kind: 'progress'; id: string; at: string; personId?: string; taskId: string; goalId?: string; quote?: { text: string; at: string }; more: number }
  /** Ассистент сделал часть работы: что, как и почему. Висит, пока по выбору ассистента ждут вашего слова. */
  | { kind: 'work'; id: string; at: string; personId?: string; taskId: string; open: number; goalId?: string; more?: number }

/** Решение ассистента ждёт вашего «Согласен» или другого варианта не дольше недели. */
const WAIT = 7 * 24 * 3600_000
/** Поручение в ленте, пока по нему что-то происходило за неделю или оно ждёт вас. */
const LIVE = 7 * 24 * 3600_000

type D = Pick<Data, 'tasks' | 'messages' | 'people'>

const last = <T,>(xs: T[]) => xs[xs.length - 1]

/** Лента «В работе»: только где нужен ваш взгляд. Сделанное — в «Исполненных», на проект одна карточка. */
export function buildPosts(d: D, now = new Date(), personId?: string): Post[] {
  const from = now.getTime() - WINDOW
  const fresh = (iso?: string) => !!iso && new Date(iso).getTime() >= from && new Date(iso).getTime() <= now.getTime() + 60_000
  const tasks = new Map(d.tasks.map((t) => [t.id, t]))
  const people = new Set(d.people.map((p) => p.id))
  const out: Post[] = []
  // Ответ человека без дела: одна запись на человека — последняя реплика
  const seen = new Set<string>()
  const msgs = d.messages.filter((m) => m.from === 'them' && m.state !== 'cancelled' && fresh(m.at) && people.has(m.personId) && !(m.taskId && tasks.has(m.taskId)))
    .sort((a, b) => b.at.localeCompare(a.at))
  for (const m of msgs) {
    const key = `p:${m.personId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ kind: 'reply', id: `r:${m.id}`, at: m.at, personId: m.personId, text: m.text })
  }
  for (const t of d.tasks) {
    const w = t.work
    if (!w || t.status === 'done') continue
    const open = w.decisions.filter((x) => !x.verdict).length
    const age = now.getTime() - new Date(w.at).getTime()
    if (age < 0 || (age > WINDOW && !(open && age < WAIT))) continue
    out.push({ kind: 'work', id: `w:${t.id}:${w.at}`, at: w.at, personId: t.assigneeId, taskId: t.id, open, goalId: t.goalId })
  }
  // Поручения в ходу: ход дела у исполнителя виден без созвонов
  for (const t of d.tasks) {
    if (t.status === 'done' || !t.assigneeId || !people.has(t.assigneeId) || t.announced === false || t.work) continue
    const about = d.messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled').sort((a, b) => a.at.localeCompare(b.at))
    const theirs = about.filter((m) => m.from === 'them')
    const q = last(theirs)
    const at = [t.createdAt, last(about)?.at, last(t.history ?? [])?.at].filter((x): x is string => !!x).sort().at(-1)!
    const live = now.getTime() - new Date(at).getTime() < LIVE
    if (!live && !t.decision) continue
    out.push({ kind: 'progress', id: `g:${t.id}`, at, personId: t.assigneeId, taskId: t.id, goalId: t.goalId, quote: q ? { text: q.text, at: q.at } : undefined, more: 0 })
  }
  const about = (p: Post) => {
    if (!personId) return true
    if (p.personId === personId) return true
    const t: Task | undefined = p.taskId ? tasks.get(p.taskId) : undefined
    return !!t?.withIds?.includes(personId)
  }
  // Сначала то, где ждут вашего слова, потом всё по времени
  const wait = (p: Post) => (p.kind === 'work' && p.open > 0 ? 1 : p.kind === 'progress' && p.taskId && tasks.get(p.taskId)?.decision ? 1 : 0)
  const sorted = out.filter(about).sort((a, b) => wait(b) - wait(a) || b.at.localeCompare(a.at))
  // Один проект — одна карточка: остальные события того же проекта сворачиваются в «ещё N»
  const byGoal = new Map<string, Post>()
  const res: Post[] = []
  for (const p of sorted) {
    const g = p.kind === 'reply' ? undefined : p.goalId
    // Решения не прячем в «ещё N»: каждое, где ждут вашего слова, — отдельной карточкой
    if (!g || wait(p)) { res.push(p); continue }
    const head = byGoal.get(g)
    if (head) { if (head.kind !== 'reply') head.more = (head.more ?? 0) + 1; continue }
    byGoal.set(g, p)
    res.push(p)
  }
  return res.slice(0, POST_LIMIT)
}

export interface DoneRow { id: string; at: string; title: string; taskIds: string[]; goalId?: string; personId?: string; by?: 'assistant' }
export interface DoneDay { day: 'today' | 'yesterday' | 'week'; rows: DoneRow[] }

/** «Исполненные» за неделю по дням. Шаги одного проекта за день — одной строкой. */
export function buildDone(d: Pick<Data, 'tasks' | 'goals'>, now = new Date(), days = 7): DoneDay[] {
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const dayOf = (iso: string): DoneDay['day'] | null => {
    const t = new Date(iso).getTime()
    if (t >= start.getTime()) return 'today'
    if (t >= start.getTime() - 864e5) return 'yesterday'
    return t >= start.getTime() - days * 864e5 ? 'week' : null
  }
  const out: Record<DoneDay['day'], DoneRow[]> = { today: [], yesterday: [], week: [] }
  const goals = new Map(d.goals.map((g) => [g.id, g]))
  const done = d.tasks.filter((t) => t.status === 'done' && !t.cancelled && t.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!))
  for (const t of done) {
    const k = dayOf(t.doneAt!)
    if (!k) continue
    const g = t.goalId ? goals.get(t.goalId) : undefined
    const row = g && out[k].find((r) => r.goalId === g.id)
    if (row) { row.taskIds.push(t.id); continue }
    const tail = g?.status === 'done' ? ' · завершён' : g?.status === 'cancelled' ? ' · отменён' : ''
    out[k].push({ id: `${k}:${g ? 'g:' + g.id : t.id}`, at: t.doneAt!, title: g ? g.title + tail : t.title, taskIds: [t.id], goalId: g?.id, personId: t.assigneeId, by: t.by === 'assistant' ? 'assistant' : undefined })
  }
  return (['today', 'yesterday', 'week'] as const).map((day) => ({ day, rows: out[day] })).filter((x) => x.rows.length)
}

/** Сколько исполнено за неделю (для переключателя). */
export function doneCount(d: Pick<Data, 'tasks'>, now = new Date(), days = 7): number {
  const from = new Date(now); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - days)
  return d.tasks.filter((t) => t.status === 'done' && !t.cancelled && t.doneAt && new Date(t.doneAt) >= from).length
}

/** Итог дня для последней карточки: сколько дел на сегодня закрыто. */
export function dayScore(d: Pick<Data, 'tasks'>, now = new Date()): { done: number; total: number } {
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const end = new Date(start); end.setDate(end.getDate() + 1)
  const today = (iso?: string) => !!iso && new Date(iso) >= start && new Date(iso) < end
  const done = d.tasks.filter((t) => t.status === 'done' && !t.cancelled && today(t.doneAt) && t.by !== 'assistant').length
  const open = d.tasks.filter((t) => t.status !== 'done' && t.due && new Date(t.due) < end).length
  return { done, total: done + open }
}
