// Совместный шаг: кто делает (я, люди, ассистент), что собрать, от каких шагов зависит.

import type { Person, Task } from '../types'

/** Все, кто делает шаг: 'me' и Person.id. Ассистент не хранится — он в команде всегда, если не noAssistant. */
export function crew(t: Pick<Task, 'team' | 'assigneeId'>): string[] {
  if (t.team?.length) return [...new Set(t.team.map((s) => s.who))]
  return [t.assigneeId ?? 'me']
}

export const isTeam = (t: Pick<Task, 'team'>) => (t.team?.length ?? 0) >= 2

/** Люди шага без меня. */
export const crewPeople = (t: Pick<Task, 'team' | 'assigneeId'>, people: Person[]) =>
  crew(t).filter((w) => w !== 'me').map((id) => people.find((p) => p.id === id)).filter(Boolean) as Person[]

export function needProgress(t: Pick<Task, 'need'>): { got: number; all: number; missing: NonNullable<Task['need']> } {
  const all = t.need ?? []
  const missing = all.filter((n) => n.status !== 'got')
  return { got: all.length - missing.length, all: all.length, missing }
}

/** Шаги, которые должны закончиться раньше и ещё не закрыты. Пусто — можно начинать. */
export function blockedBy(t: Pick<Task, 'after'>, tasks: Task[]): Task[] {
  return (t.after ?? []).map((id) => tasks.find((x) => x.id === id)).filter((x): x is Task => !!x && x.status !== 'done')
}

const NUM: Record<string, number> = { двух: 2, двоих: 2, трёх: 3, трех: 3, троих: 3, четырёх: 4, четырех: 4, четверых: 4, пяти: 5, пятерых: 5, шести: 6 }

/**
 * Подсказка команды из текста шага: «сканы паспортов 3 учредителей» → 3 человека «учредители»,
 * «с женой» → супруг(а), «всем отделом» → весь отдел.
 */
export function teamHint(title: string): { count?: number; role?: string; spouse?: boolean; all?: boolean } | null {
  const t = title.toLowerCase()
  const out: { count?: number; role?: string; spouse?: boolean; all?: boolean } = {}
  const m = /(\d{1,2}|двух|двоих|тр[её]х|троих|четыр[её]х|четверых|пяти|пятерых|шести)\s+(учредител\S*|сотрудник\S*|участник\S*|человек|партн[её]р\S*|родител\S*|дет\S*|член\S*)/i.exec(t)
  if (m) {
    out.count = /\d/.test(m[1]) ? Number(m[1]) : NUM[m[1]] ?? undefined
    out.role = m[2].replace(/(ей|ов|ам|ями|ях|и|а|ы)$/i, '').replace(/учредител$/, 'учредитель').replace(/сотрудник$/, 'сотрудник')
  }
  if (/с жен|с муж|вместе с супруг/.test(t)) out.spouse = true
  if (/всем отдел|всей команд|всей семь|все вместе/.test(t)) out.all = true
  return Object.keys(out).length ? out : null
}
