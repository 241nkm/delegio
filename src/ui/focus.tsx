// «Маркер ассистента» на экране: шапка-сводка, раскрытое решение, очередь, «Не упустить», «Идёт само» и счётчик чата.
// Лайм — только маркер на фразе-просьбе. Кнопки тихие, контурные.

import { Check, ChevronDown, MessageCircle } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Answer, Attn } from '../core/attention'
import { firstName } from '../lib/format'
import { useStore } from '../store'
import { Face } from './Story'

type S = ReturnType<typeof useStore.getState>

/** Маркер-текстовыделитель. fresh — провести слева направо. */
export function Mark({ children, fresh }: { children: ReactNode; fresh?: boolean }) {
  const long = typeof children === 'string' && children.length > 24
  return <mark className={`mk${long ? ' long' : ''}${fresh ? ' fresh' : ''}`}>{children}</mark>
}

/** Текст с жирным ключевым фактом. */
function Bold({ text, bold }: { text: string; bold?: [number, number] }) {
  if (!bold) return <>{text}</>
  return <>{text.slice(0, bold[0])}<b>{text.slice(bold[0], bold[1])}</b>{text.slice(bold[1])}</>
}

/** Сколько сообщений по делу; точка — есть непрочитанные от человека. */
export function ChatCount({ taskId, personId }: { taskId?: string; personId?: string }) {
  const msgs = useStore((s) => s.messages)
  const tasks = useStore((s) => s.tasks)
  const ids = taskId ? new Set([taskId]) : new Set(tasks.filter((t) => personId && t.assigneeId === personId && t.status !== 'done').map((t) => t.id))
  const list = msgs.filter((m) => m.taskId && ids.has(m.taskId) && m.state !== 'cancelled' && m.kind !== 'system')
  const unread = list.some((m) => m.from === 'them' && !m.seen)
  const open = () => {
    const id = taskId ?? list.at(-1)?.taskId ?? [...ids][0]
    if (id) useStore.getState().openChat(id)
  }
  if (!taskId && !ids.size) return null
  return (
    <button className={`ccount${unread ? ' new' : ''}`} onClick={(e) => { e.stopPropagation(); open() }} aria-label={`Чат по делу: ${list.length} ${unread ? ', есть новые' : ''}`}>
      <MessageCircle size={18} strokeWidth={1.8} />
      {list.length > 0 && <span>{list.length}</span>}
      {unread && <i />}
    </button>
  )
}

/** Ответ на решение. Всё, что уходит человеку, 5 секунд можно отменить. */
export function runAnswer(a: Attn, ans: Answer, s: S = useStore.getState()) {
  const t = a.taskId ? s.tasks.find((x) => x.id === a.taskId) : undefined
  if (!t) { if (a.memoId) s.openMemo?.(a.memoId); return }
  const d = t.decision
  if (ans.act === 'accept' || ans.act === 'agree') s.withUndo(() => s.decide(t.id, true))
  else if (ans.act === 'send' && d?.kind === 'draft') s.withUndo(() => s.sendDraft(t.id, d.draft, 'quiet'), `Отправлено: ${firstName(s.people.find((p) => p.id === t.assigneeId)?.name ?? '')}`.replace(/: $/, ''))
  else if (ans.act === 'reject') {
    if (d?.kind === 'reschedule') s.withUndo(() => s.decide(t.id, false))
    else if (d?.kind === 'draft') s.withUndo(() => s.dropDraft(t.id), 'Не отправил: расскажете сами')
    else s.openTask(t.id)
  } else s.openTask(t.id)
}

let sessionMax = 0

/** «Сегодня» + одна строка о том, что нужно от вас, и отрезки по числу решений. */
export function HeaderSummary({ decide, summary }: { decide: Attn[]; summary: { mark?: string; rest: string } }) {
  sessionMax = Math.max(sessionMax, decide.length)
  const solved = sessionMax - decide.length
  if (!decide.length) sessionMax = 0
  return (
    <section className="hsum" aria-label="Сводка">
      <div className="hsum-h">Сегодня</div>
      <p className="hsum-t">{summary.mark && <><Mark>{summary.mark}</Mark> </>}{summary.rest}</p>
      {solved + decide.length > 1 && (
        <div className="hs-segs" aria-hidden="true">
          {Array.from({ length: solved + decide.length }, (_, i) => <span key={i} className={`hs-seg${i < solved ? ' on' : ''}`} />)}
        </div>
      )}
    </section>
  )
}

/** Раскрытое решение: мета, вопрос с маркером, бриф, тихие кнопки и чат. */
export function FocusCard({ a, fresh, s }: { a: Attn; fresh?: boolean; s: S }) {
  const ref = useRef<HTMLElement>(null)
  const [why, setWhy] = useState(false)
  const press = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [main, second] = a.answers ?? []
  return (
    <article ref={ref} className="fcard" tabIndex={0} title={a.why}
      onPointerDown={() => { press.current = setTimeout(() => setWhy(true), 500) }}
      onPointerUp={() => { if (press.current) clearTimeout(press.current) }}
      onPointerLeave={() => { if (press.current) clearTimeout(press.current) }}
      onClick={(e) => { if ((e.target as HTMLElement).closest('button')) return; if (a.taskId) s.openTask(a.taskId) }}>
      {a.meta && <div className="fc-meta">{a.meta}</div>}
      <h3 className="fc-t">{a.lead} {a.mark && <Mark fresh={fresh}>{a.mark}</Mark>}</h3>
      {a.brief && <p className="fc-b"><Bold text={a.brief.text} bold={a.brief.bold} /></p>}
      {why && a.why && <p className="fc-why">Почему сейчас: {a.why}</p>}
      <div className="fc-acts">
        {main && <button className="qbtn" onClick={() => runAnswer(a, main, s)}><Check size={15} strokeWidth={2.4} />{main.label}</button>}
        {second && <button className="qbtn2" onClick={() => runAnswer(a, second, s)}>{second.label}</button>}
        <span className="grow" />
        {a.taskId && <ChatCount taskId={a.taskId} />}
      </div>
    </article>
  )
}

/** Строка очереди решений: «Ахмет: [перенести плитку на пн?]». Маркер только у первой. */
export function QueueRow({ a, marked, s }: { a: Attn; marked?: boolean; s: S }) {
  const p = a.personId ? s.people.find((x) => x.id === a.personId) : undefined
  return (
    <div className="qrow" role="button" tabIndex={0} title={a.why} onClick={(e) => { if ((e.target as HTMLElement).closest('button')) return; if (a.taskId) s.openTask(a.taskId) }}>
      {p ? <Face p={p} size={40} /> : <span className="qrow-i" aria-hidden="true">✦</span>}
      <span className="grow">
        <span className="qrow-t">{p ? `${firstName(p.name)}: ` : ''}{marked ? <Mark>{lower(a.mark ?? '')}</Mark> : lower(a.mark ?? '')}</span>
        <span className="qrow-s">{a.title}{a.meta ? ` · ${a.meta.split(' · ')[0]}` : ''}</span>
      </span>
      {a.taskId && <ChatCount taskId={a.taskId} />}
    </div>
  )
}

const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s)

/** «Не упустить»: колонка времени слева, без кнопок и маркеров. */
export function TimeRow({ a, s }: { a: Attn; s: S }) {
  const open = () => { if (a.taskId) s.openTask(a.taskId); else if (a.memoId) s.openMemo?.(a.memoId) }
  return (
    <button className="trow" onClick={open} title={a.why}>
      <span className={`trow-time${a.time?.late ? ' late' : ''}${a.time?.date ? ' date' : ''}`}>{a.time?.text}</span>
      <span className="grow">
        <span className="trow-t">{a.title}</span>
        {a.why && <span className="trow-s">{a.why}</span>}
      </span>
    </button>
  )
}

/** «Идёт само»: одна строка, по нажатию — список, где у каждого дела видно, что сейчас. */
export function AutoRow({ items, s }: { items: Attn[]; s: S }) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  const faces = [...new Set(items.map((a) => a.personId).filter((x): x is string => !!x))].slice(0, 3)
    .map((id) => s.people.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p)
  const n = items.length
  const word = n % 10 === 1 && n % 100 !== 11 ? 'дело идёт' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'дела идут' : 'дел идут'
  return (
    <section className="arow-box">
      <button className="arow" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="arow-faces">{faces.map((p) => <Face key={p.id} p={p} size={24} />)}</span>
        <span className="grow">Ещё {n} {word} сами</span>
        <ChevronDown size={18} style={{ transform: open ? 'rotate(180deg)' : undefined, color: 'var(--muted)' }} />
      </button>
      {open && items.map((a) => (
        <div key={a.id} className="arow-i" role="button" tabIndex={0} onClick={(e) => { if ((e.target as HTMLElement).closest('button')) return; if (a.taskId) s.openTask(a.taskId); else if (a.goalId) s.openGoal?.(a.goalId); else if (a.memoId) s.openMemo?.(a.memoId) }}>
          <span className="grow"><span className="arow-t">{a.title}</span>{a.why && <span className="arow-s">Сейчас: {lower(a.why)}</span>}</span>
          {a.taskId && a.personId && <ChatCount taskId={a.taskId} />}
        </div>
      ))}
    </section>
  )
}

/** В разработке: не больше трёх маркеров на экране и ни одной лаймовой кнопки. */
export function useAccentCheck(dep: unknown) {
  useEffect(() => {
    if (!import.meta.env.DEV || typeof document === 'undefined') return
    const n = document.querySelectorAll('.screen .mk').length
    if (n > 3) console.warn(`Маркеров на экране ${n}, а можно не больше 3`)
    if (document.querySelector('.btn-focus, .dc-cta.lime')) console.warn('На экране лаймовая кнопка')
  }, [dep])
}
