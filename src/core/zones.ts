// «Пульт»: главный экран раскладывает дела не по датам, а по тому, у кого сейчас мяч.
// Ваш ход (решения по чужой работе и входящему) → Застряло → Мои дела (неделя) → Идёт само (свёрнуто по людям) → Позже.
// Так при 30+ делах глаз видит 10–12 строк, а всё, что идёт хорошо, сжато в одну строку на человека.
// Чистые функции: только данные и время, без интерфейса.

import { dayDiff } from '../lib/format'
import type { Data, Task } from '../types'
import { buildLine, type LineItem } from './line'

export type ZoneId = 'you' | 'stuck' | 'mine' | 'flow' | 'later'

/** Строка «Идёт само»: всё, что идёт хорошо у одного человека (или проекты, или память о сроках). */
export interface FlowGroup {
  id: string
  kind: 'person' | 'projects' | 'memos'
  personId?: string
  items: LineItem[]
  /** Ближайший срок в группе. */
  due?: string
}

export interface Zones {
  you: LineItem[]
  stuck: LineItem[]
  mine: LineItem[]
  flow: FlowGroup[]
  later: LineItem[]
  /** Сколько дел свёрнуто в «Идёт само». */
  flowCount: number
}

/** Кнопка решения прямо в строке: одно нажатие вместо открытия карточки. */
export type QuickAct = 'accept' | 'agree' | 'send' | 'answer' | 'done' | 'remind' | 'open'

export const QUICK_LABEL: Record<QuickAct, string> = {
  accept: 'Принять',
  agree: 'Согласен',
  send: 'Отправить',
  answer: 'Ответить',
  done: 'Готово',
  remind: 'Напомнить',
  open: 'Открыть',
}

const time = (iso?: string) => (iso ? new Date(iso).getTime() : Infinity)
const imp = (t?: Task) => (t?.priority === 1 && t.status !== 'done' ? 0 : 1)

/** Внутри зоны: сначала важное, потом по сроку. */
function sortZone(items: LineItem[], d: Pick<Data, 'tasks'>): LineItem[] {
  const task = (it: LineItem) => (it.ring.taskId ? d.tasks.find((t) => t.id === it.ring.taskId) : undefined)
  return items.sort((a, b) => imp(task(a)) - imp(task(b)) || time(a.ring.due) - time(b.ring.due))
}

/** Раскладка всех открытых дел, проектов и сроков по зонам. space — фильтр по сфере. */
export function buildZones(d: Pick<Data, 'tasks' | 'goals' | 'people' | 'messages' | 'memos'>, now = new Date(), space?: string | null): Zones {
  const spaceOf = (it: LineItem) => it.ring.goalId && it.ring.kind === 'goal'
    ? d.goals.find((g) => g.id === it.ring.goalId)?.spaceId
    : it.ring.taskId ? d.tasks.find((t) => t.id === it.ring.taskId)?.spaceId : undefined
  const items = buildLine(d, now).flatMap((s) => s.items).filter((it) => !space || it.ring.kind === 'memo' || spaceOf(it) === space)

  const you: LineItem[] = []
  const stuck: LineItem[] = []
  const mine: LineItem[] = []
  const later: LineItem[] = []
  const groups = new Map<string, FlowGroup>()
  const group = (id: string, kind: FlowGroup['kind'], personId?: string) => {
    if (!groups.has(id)) groups.set(id, { id, kind, personId, items: [] })
    return groups.get(id)!
  }

  for (const it of items) {
    const r = it.ring
    const t = r.kind === 'task' ? d.tasks.find((x) => x.id === r.taskId) : undefined
    // Своё дело, у которого просто подошёл срок, — это «Моё сегодня», а не решение по чужой работе
    if (r.flag === 'you' && t && !t.assigneeId && !t.decision) { mine.push(it); continue }
    if (r.flag === 'you') { you.push(it); continue }
    if (r.flag === 'stuck') { stuck.push(it); continue }
    if (r.kind === 'memo') { group('memos', 'memos').items.push(it); continue }
    if (r.kind === 'goal') { group('projects', 'projects').items.push(it); continue }
    if (t?.assigneeId) { group('p:' + t.assigneeId, 'person', t.assigneeId).items.push(it); continue }
    // Своё на ближайшую неделю и только что записанное — на виду; дальше — в «Позже»
    const fresh = !!t && now.getTime() - new Date(t.createdAt).getTime() < 3600e3
    if ((r.due && dayDiff(r.due, now) <= 7) || (!r.due && fresh)) mine.push(it)
    else later.push(it)
  }

  const flow = [...groups.values()].map((g) => {
    g.items.sort((a, b) => time(a.ring.due) - time(b.ring.due))
    g.due = g.items[0]?.ring.due
    return g
  })
  // Люди — по ближайшему сроку; проекты и память о сроках — в конце
  const rank = (g: FlowGroup) => (g.kind === 'person' ? 0 : g.kind === 'projects' ? 1 : 2)
  flow.sort((a, b) => rank(a) - rank(b) || time(a.due) - time(b.due))

  return {
    you: sortZone(you, d),
    stuck: sortZone(stuck, d),
    mine: sortZone(mine, d),
    flow,
    later: later.sort((a, b) => time(a.ring.due) - time(b.ring.due)),
    flowCount: flow.reduce((n, g) => n + g.items.length, 0),
  }
}

/** Какое решение можно принять прямо из строки. Проекты раскрываются, поэтому кнопки у них нет. */
export function quickAct(it: LineItem, d: Pick<Data, 'tasks'>): QuickAct | null {
  const r = it.ring
  if (r.kind === 'goal') return null
  if (r.kind === 'memo') return 'open'
  const t = d.tasks.find((x) => x.id === r.taskId)
  if (!t || t.status === 'done') return null
  if (r.flag === 'stuck') return t.assigneeId ? 'remind' : 'open'
  if (r.flag !== 'you') return t.assigneeId ? null : 'done'
  const dec = t.decision
  if (dec?.kind === 'accept') return 'accept'
  if (dec?.kind === 'reschedule') return 'agree'
  if (dec?.kind === 'draft') return 'send'
  if (dec?.kind === 'question') return 'answer'
  if (t.assigneeId) return 'send'
  return 'done'
}
