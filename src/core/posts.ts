// Лента под кольцами — как в соцсети, но только про ваши дела: что ответили люди, что сделано, итог дня.
// Лента конечная: за последние двое суток и не больше 12 записей, в конце «Вы всё посмотрели».
// Чистые функции: только данные и время.

import type { Data, Task } from '../types'

export const POST_LIMIT = 12
const WINDOW = 48 * 3600_000

export type Post =
  | { kind: 'reply'; id: string; at: string; personId: string; taskId?: string; text: string }
  | { kind: 'done'; id: string; at: string; personId?: string; taskId: string }

type D = Pick<Data, 'tasks' | 'messages' | 'people'>

/** Записи ленты: ответы людей и сделанные дела, новые сверху. personId — только связанное с человеком. */
export function buildPosts(d: D, now = new Date(), personId?: string): Post[] {
  const from = now.getTime() - WINDOW
  const fresh = (iso?: string) => !!iso && new Date(iso).getTime() >= from && new Date(iso).getTime() <= now.getTime() + 60_000
  const tasks = new Map(d.tasks.map((t) => [t.id, t]))
  const people = new Set(d.people.map((p) => p.id))
  const out: Post[] = []
  // Ответ человека: одна запись на дело — последняя реплика
  const seen = new Set<string>()
  const msgs = d.messages.filter((m) => m.from === 'them' && m.state !== 'cancelled' && fresh(m.at) && people.has(m.personId))
    .sort((a, b) => b.at.localeCompare(a.at))
  for (const m of msgs) {
    const key = m.taskId ?? `p:${m.personId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ kind: 'reply', id: `r:${m.id}`, at: m.at, personId: m.personId, taskId: m.taskId, text: m.text })
  }
  for (const t of d.tasks) {
    if (t.status !== 'done' || !fresh(t.doneAt) || t.by === 'assistant') continue
    out.push({ kind: 'done', id: `d:${t.id}`, at: t.doneAt!, personId: t.assigneeId, taskId: t.id })
  }
  const about = (p: Post) => {
    if (!personId) return true
    if (p.personId === personId) return true
    const t: Task | undefined = p.taskId ? tasks.get(p.taskId) : undefined
    return !!t?.withIds?.includes(personId)
  }
  return out.filter(about).sort((a, b) => b.at.localeCompare(a.at)).slice(0, POST_LIMIT)
}

/** Итог дня для последней карточки: сколько дел на сегодня закрыто. */
export function dayScore(d: Pick<Data, 'tasks'>, now = new Date()): { done: number; total: number } {
  const start = new Date(now); start.setHours(0, 0, 0, 0)
  const end = new Date(start); end.setDate(end.getDate() + 1)
  const today = (iso?: string) => !!iso && new Date(iso) >= start && new Date(iso) < end
  const done = d.tasks.filter((t) => t.status === 'done' && today(t.doneAt) && t.by !== 'assistant').length
  const open = d.tasks.filter((t) => t.status !== 'done' && t.due && new Date(t.due) < end).length
  return { done, total: done + open }
}
