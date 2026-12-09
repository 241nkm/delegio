import { AlertTriangle, Check, Repeat, Target } from 'lucide-react'
import type { ReactNode } from 'react'
import { fmtDue, isOverdue, riskOf, useStore } from '../store'
import type { Person, Task } from '../types'

export function Avatar({ p, lg }: { p: Person; lg?: boolean }) {
  const ini = p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  return <span className={'ava' + (lg ? ' lg' : '')} style={{ background: p.color }} aria-hidden="true">{ini}</span>
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="sec">
      <div className="sec-h"><h2>{title}</h2>{right}</div>
      {children}
    </section>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="card empty">{children}</div>
}

export function TaskRow({ t, showAssignee = true }: { t: Task; showAssignee?: boolean }) {
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const goals = useStore((s) => s.goals)
  const setStatus = useStore((s) => s.setStatus)
  const openTask = useStore((s) => s.openTask)
  const p = people.find((x) => x.id === t.assigneeId)
  const g = goals.find((x) => x.id === t.goalId)
  const risk = riskOf(t, tasks)
  const done = t.status === 'done'
  return (
    <div className={'trow' + (done ? ' done' : '')}>
      <button
        className={'check' + (done ? ' on' : '') + (t.priority === 1 ? ' p1' : '')}
        aria-label={done ? 'Вернуть в работу' : 'Отметить выполненным'}
        onClick={() => setStatus(t.id, done ? 'todo' : 'done')}
      >
        {done && <Check size={14} strokeWidth={3.5} />}
      </button>
      <button className="tmain" onClick={() => openTask(t.id)}>
        <div className="ttitle">{t.title}</div>
        <div className="tmeta">
          {t.due && <span className={'chip' + (isOverdue(t) ? ' bad' : '')}>{fmtDue(t.due, t.hasTime)}</span>}
          {showAssignee && p && <span className="chip acc">{p.name.split(' ')[0]}</span>}
          {!done && t.status === 'doing' && <span className="chip ok">в работе</span>}
          {!done && t.status === 'review' && <span className="chip warn">на проверке</span>}
          {t.priority === 1 && !done && <span className="chip bad">важно</span>}
          {t.recur && <span className="chip"><Repeat size={12} />повтор</span>}
          {g && <span className="chip"><Target size={12} />{g.title.length > 22 ? g.title.slice(0, 20) + '…' : g.title}</span>}
          {risk && !isOverdue(t) && <span className={'chip ' + (risk.level === 'high' ? 'bad' : 'warn')} title={risk.why}><AlertTriangle size={12} />риск срыва</span>}
        </div>
      </button>
    </div>
  )
}

export function TaskList({ tasks, empty, showAssignee }: { tasks: Task[]; empty: string; showAssignee?: boolean }) {
  if (!tasks.length) return <Empty>{empty}</Empty>
  return <div className="card list">{tasks.map((t) => <TaskRow key={t.id} t={t} showAssignee={showAssignee} />)}</div>
}

export function sortTasks(a: Task, b: Task) {
  const da = a.due ? new Date(a.due).getTime() : Infinity
  const db = b.due ? new Date(b.due).getTime() : Infinity
  return da - db || a.priority - b.priority
}

export function toLocalInput(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
