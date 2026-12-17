// Общие части карточки дела в ленте (v8, монохром с лаймом).
// Карточка одна для ассистента и для людей: кто ведёт, когда дело родилось и сколько оно в работе,
// значок дела, тонкая лаймовая шкала «N из M», шаги с галочками и последнее слово исполнителя.

import { Zap } from 'lucide-react'
import type { Goal, Person, Task } from '../types'
import { fmtShort, initials } from '../lib/format'
import { DealIcon } from './Story'
import { cleanGlyph } from '../ai/glyph'
import { countsDone, goalName } from '../core/projects'

export interface Step { text: string; state: 'done' | 'now' | 'next'; at?: string }

/** «2 д 6 ч», «5 ч», «40 мин». */
export function span(fromIso: string, to: Date): string {
  const m = Math.max(0, Math.round((to.getTime() - new Date(fromIso).getTime()) / 60000))
  if (m < 60) return `${Math.max(1, m)} мин`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} ч`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d} д ${h % 24} ч` : `${d} д`
}

/** «Родилось вчера, 18:40 · в работе 14 ч» или «Поручено 3 дня назад · в работе 2 д 6 ч». */
export function bornLine(t: Task, now: Date, by: 'person' | 'me' | 'assistant'): string {
  const verb = by === 'person' ? 'Поручено' : 'Родилось'
  const born = `${verb} ${fmtShort(t.createdAt, now)}`
  if (t.status === 'done' && t.doneAt) return `${born} · сделано за ${span(t.createdAt, new Date(t.doneAt))}`
  return `${born} · в работе ${span(t.createdAt, now)}`
}

/** Шаги дела для карточки: пункты дела, а если их нет — что уже было и что сейчас. Не больше max. */
export function stepsOf(t: Task, nowText: string | undefined, max = 4): { steps: Step[]; done: number; total: number } {
  if (t.checklist?.length) {
    const first = t.checklist.findIndex((c) => !c.done)
    const all: Step[] = t.checklist.map((c, i) => ({ text: c.text, state: c.done ? 'done' : i === first ? 'now' : 'next' }))
    const done = t.checklist.filter((c) => c.done).length
    // Показываем окно вокруг текущего шага: два сделанных до него и следующие
    const from = Math.max(0, Math.min((first < 0 ? all.length : first) - 2, all.length - max))
    return { steps: all.slice(from, from + max), done, total: all.length }
  }
  const hist = t.history.slice(-(max - 1)).map<Step>((h) => ({ text: h.text, state: 'done', at: h.at }))
  const steps = [...hist]
  if (t.status !== 'done' && nowText) steps.push({ text: nowText, state: 'now' })
  return { steps: steps.slice(-max), done: hist.length, total: hist.length + (t.status !== 'done' ? 1 : 0) }
}

/** Кто ведёт дело: кружок слева в шапке карточки. */
export function WhoMark({ person, assistant }: { person?: Person; assistant?: boolean }) {
  if (assistant) return <span className="dc-av ai" aria-hidden="true"><Zap size={17} strokeWidth={2} /></span>
  return <span className="dc-av" aria-hidden="true">{person?.photo ? <img src={person.photo} alt="" /> : person ? initials(person.name) : 'Я'}</span>
}

/** Значок дела справа в шапке: тот же, что в кольце. */
export function DealBadge({ t, icon }: { t?: Task; icon?: string }) {
  return <span className="dc-ico" aria-hidden="true"><DealIcon glyph={cleanGlyph(t?.glyph)} icon={t?.icon ?? icon} size={22} /></span>
}

export function StepList({ steps, now }: { steps: Step[]; now: Date }) {
  if (!steps.length) return null
  return (
    <ul className="dc-steps">
      {steps.map((x, i) => (
        <li key={i} className={`st-${x.state}`}>
          <span className="ck" aria-hidden="true" />
          <span className="st-t">{x.text}</span>
          {x.at && <span className="st-at">{fmtShort(x.at, now)}</span>}
        </li>
      ))}
    </ul>
  )
}

/** Адрес дела — первая строка карточки, мелко и серым: значок проекта · имя · сфера · «2 из 5 готово».
 *  У разового дела адреса нет (слово «Разовое» на каждой карточке — шум). Сфера — только если их больше одной. */
export function AddressLine({ t, goal, goals, tasks, spaceName, onOpen }: {
  t?: Task; goal?: Goal; goals?: Goal[]; tasks: Task[]; spaceName?: string; onOpen?: (goalId: string) => void
}) {
  const g = goal ?? (t?.goalId ? goals?.find((x) => x.id === t.goalId) : undefined)
  if (!g || (t?.recur && !goal)) return null
  const steps = tasks.filter((x) => x.goalId === g.id && !x.recur && !x.cancelled)
  const doneN = steps.filter(countsDone).length
  const step = steps.length > 1 ? `${doneN} из ${steps.length} готово` : ''
  const body = (
    <>
      <DealIcon glyph={cleanGlyph(g.glyph)} icon={g.icon ?? 'flag'} size={14} />
      <b>{goalName(g)}</b>
      {spaceName && <span>· {spaceName}</span>}
      {step && <span>· {step}</span>}
    </>
  )
  return onOpen
    ? <button className="dc-addr" onClick={(e) => { e.stopPropagation(); onOpen(g.id) }} aria-label={`Открыть проект ${g.title}`}>{body}</button>
    : <span className="dc-addr">{body}</span>
}
