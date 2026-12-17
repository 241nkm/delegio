// «Проекты»: большие цели. В списке видно, сколько сделал ассистент, владелец и команда, и когда финиш.
// Внутри проекта — вертикальная дорожка этапов: текущий раскрыт, пройденные и будущие свёрнуты.

import { Check as CheckIcon, MoreHorizontal } from 'lucide-react'
import { useMemo, useState } from 'react'
import { parseDate } from '../ai/dates'
import { candidates, roleOfText } from '../ai/roles'
import { isOverdue, sortTasks } from '../core/metrics'
import { decideOf } from '../core/attention'
import { Mark } from './focus'
import { boosts, goalName, goalStatus, projectStats, recurOfGoal, tasksOfGoal, whereNow, type Boost } from '../core/projects'
import { recurLabel } from '../core/rings'
import { dayDiff, firstName, fmtDue, fmtRange, fmtShort, initials, plural } from '../lib/format'
import { useStore } from '../store'
import type { Goal, Person, Task } from '../types'
import { Bar3, Check, Legend, OwnerLabel, StageMark, useNow, type OwnerOption } from './kit'
import { stageOf } from '../core/delegation'

const barLabel = (st: ReturnType<typeof projectStats>) =>
  `Готово ${st.done} из ${st.total}: ассистент ${st.aiDone}, вы ${st.meDone}, команда ${st.teamDone}`

function whoOf(t: Task, people: Person[]): string {
  if (t.by === 'assistant') return 'ассистент'
  const p = people.find((x) => x.id === t.assigneeId)
  return p ? firstName(p.name) : 'вы'
}

export function Projects() {
  const now = useNow()
  const goals = useStore((s) => s.goals)
  const tasks = useStore((s) => s.tasks)
  const people = useStore((s) => s.people)
  const openGoal = useStore((s) => s.openGoal)
  const [showDone, setShowDone] = useState(false)

  const rows = useMemo(() => goals.map((g) => ({ g, st: projectStats(g, tasks, now) })), [goals, tasks, now])
  const [showArch, setShowArch] = useState(false)
  // Состояние проекта решает человек («Завершить», «Отменить», «В архив»), а не только доля сделанных шагов
  const active = rows.filter((r) => goalStatus(r.g) === 'active' && (r.st.done < r.st.total || !r.st.total)).sort((a, b) => (a.st.next?.due ? new Date(a.st.next.due).getTime() : Infinity) - (b.st.next?.due ? new Date(b.st.next.due).getTime() : Infinity))
  const finished = rows.filter((r) => goalStatus(r.g) === 'done' || goalStatus(r.g) === 'cancelled' || (goalStatus(r.g) === 'active' && r.st.total > 0 && r.st.done === r.st.total))
  const archived = rows.filter((r) => goalStatus(r.g) === 'archived')

  const card = ({ g, st }: (typeof rows)[number]) => (
    <button className="card click proj" key={g.id} onClick={() => openGoal(g.id)}>
      <span className="top-line"><span className="ttl">{g.title}</span><span className="pct">{goalStatus(g) === 'cancelled' ? 'отменён' : goalStatus(g) === 'done' ? 'завершён' : `${st.done} из ${st.total} готово`}</span></span>
      <Bar3 ai={st.ai} me={st.me} team={st.team} label={barLabel(st)} />
      {st.next && <span className="small" style={{ color: 'var(--text2)' }}>Дальше: {st.next.title} · {whoOf(st.next, people)}{st.next.due ? ` · ${fmtDue(st.next.due, st.next.hasTime, now)}` : ''}</span>}
      <span className={`tiny ${st.ok ? 'ok' : 'bad'}`} style={{ fontWeight: 600 }}>{st.forecast}</span>
    </button>
  )

  return (
    <section className="in" aria-label="Проекты" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ marginBottom: 8 }}>
        <h1 className="page-h">Проекты</h1>
        <p className="page-p">Большие цели, разложенные на этапы. Видно, что сделал я, что вы, что команда, и когда финиш.</p>
      </div>
      {active.map(card)}
      {!goals.length && (
        <div className="card empty">
          Проектов пока нет. Скажите цель в строке внизу, например «Организовать производство эндоскопов в Москве»: задам несколько вопросов и соберу карту с этапами, сроками и исполнителями.
        </div>
      )}
      {goals.length > 0 && <Legend />}
      {finished.length > 0 && (
        <>
          <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>Завершённые · {finished.length}</button>
          {showDone && finished.map(card)}
        </>
      )}
      {archived.length > 0 && (
        <>
          <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => setShowArch((v) => !v)} aria-expanded={showArch}>Архив · {archived.length}</button>
          {showArch && archived.map(card)}
        </>
      )}
    </section>
  )
}

/** Строка под шагом-поручением: где мяч. */
const STAGE_LINE: Partial<Record<string, string>> = {
  draft: 'Ещё не отправлено: мяч у вас',
  sent: 'Отправлено, ждём ответа',
  taken: 'В работе у исполнителя',
}

function stateOf(t: Task, people: Person[], now: Date): { text: string; cls?: string } {
  if (t.status === 'done') return { text: t.by === 'assistant' ? 'Готово: подготовил ассистент, откройте материал' : 'Готово', cls: t.by === 'assistant' ? undefined : 'ok' }
  const d = t.decision
  if (d?.kind === 'draft') return { text: 'Сообщение готово и ждёт вашего «да»', cls: 'mid' }
  if (d?.kind === 'accept') return { text: 'Сдано, ждёт вашей приёмки', cls: 'mid' }
  if (d?.kind === 'reschedule') return { text: 'Исполнитель просит перенести срок', cls: 'mid' }
  if (d?.kind === 'question') return { text: 'Есть вопрос к вам', cls: 'mid' }
  if (isOverdue(t, now)) { const n = Math.max(1, -dayDiff(t.due!, now)); return { text: `Просрочено на ${n} ${plural(n, ['день', 'дня', 'дней'])}`, cls: 'bad' } }
  if (t.assigneeId && t.announced === false) return { text: t.startAt && dayDiff(t.startAt, now) > 0 ? `Начнётся ${fmtShort(t.startAt, now)}: тогда и предложу отправить поручение` : 'Ждёт предыдущих шагов' }
  if (/Некому поручить/.test(t.notes ?? '') && !t.assigneeId) return { text: 'Некому поручить: пока дело на вас' }
  const done = t.checklist?.filter((c) => c.done).length ?? 0
  if (t.checklist?.length && (done || t.status === 'doing')) return { text: `В работе: ${done} из ${t.checklist.length}` }
  if (t.status === 'doing') return { text: 'В работе' }
  if (t.status === 'review') return { text: 'На проверке' }
  if (t.criterion) return { text: `Готово, когда: ${t.criterion}` }
  if (t.checklist?.length) return { text: `${t.checklist.length} ${plural(t.checklist.length, ['шаг', 'шага', 'шагов'])} внутри` }
  return { text: p(t, people) }
}
const p = (t: Task, people: Person[]) => people.find((x) => x.id === t.assigneeId)?.role ?? ''

export function Project({ goal }: { goal: Goal }) {
  const now = useNow()
  const tasks = useStore((s) => s.tasks)
  const people = useStore((s) => s.people)
  const messages = useStore((s) => s.messages)
  const a = useStore.getState
  const list = useMemo(() => tasksOfGoal(goal.id, tasks), [goal.id, tasks])
  const st = useMemo(() => projectStats(goal, tasks, now), [goal, tasks, now])
  const [showBoost, setShowBoost] = useState(false)
  const [menu, setMenu] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const [adding, setAdding] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [adder, setAdder] = useState(false)
  const where = useMemo(() => whereNow(goal, tasks, people, now), [goal, tasks, people, now])
  const regular = useMemo(() => recurOfGoal(goal.id, tasks), [goal.id, tasks])
  const status = goalStatus(goal)
  const lead = people.find((x) => x.id === goal.leadId)
  const share = goal.shareTitle ?? (useStore.getState().spaces.find((x) => x.id === goal.spaceId)?.type === 'company' ? 'own' : 'hide')
  const aiOpen = list.filter((t) => t.by === 'assistant' && t.status !== 'done').length
  const aiDone = list.filter((t) => t.by === 'assistant' && t.status === 'done').length
  // Дело группе: по человеку на строку — видно, кто молчит, можно отметить за него или добавить ещё
  const group = goal.group ? list.filter((t) => t.assigneeId) : []
  const renamePhase = (from: string, to: string) => {
    const name = to.trim()
    setRenaming(null)
    if (!name || name === from || goal.phases?.includes(name)) return
    a().updateGoal(goal.id, { phases: (goal.phases ?? []).map((x) => (x === from ? name : x)) })
    for (const t of list) if (t.phase === from) a().updateTask(t.id, { phase: name })
    setToggled((m) => ({ ...m, [name]: true }))
  }

  const phases = useMemo(() => {
    const names = goal.phases?.length ? [...goal.phases] : []
    const extra = list.some((t) => !t.phase || !names.includes(t.phase))
    const groups = names.map((name) => ({ name, tasks: list.filter((t) => t.phase === name).sort(sortTasks) }))
    if (extra || !names.length) groups.push({ name: names.length ? 'Вне этапов' : 'Шаги', tasks: list.filter((t) => !t.phase || !names.includes(t.phase)).sort(sortTasks) })
    return groups.filter((g) => g.tasks.length || !names.length)
  }, [goal.phases, list])
  const current = phases.findIndex((ph) => ph.tasks.some((t) => t.status !== 'done'))
  const tips = useMemo<Boost[]>(() => (showBoost ? boosts(goal, tasks, people, now) : []), [showBoost, goal, tasks, people, now])

  const optionsOf = (t: Task): { list: OwnerOption[]; groups: Record<number, string> } => {
    const out: OwnerOption[] = [{ id: 'me', label: 'Я', hint: 'Забрать дело себе', on: !t.assigneeId }]
    const cands = candidates(roleOfText(t.title), { people, tasks, spaceId: goal.spaceId, now }, t.title)
    const groups: Record<number, string> = {}
    if (cands.length) groups[out.length] = 'Подходят по профилю'
    for (const c of cands) out.push({ id: c.person.id, label: c.person.name, hint: c.why, on: t.assigneeId === c.person.id })
    const rest = people.filter((x) => !cands.some((c) => c.person.id === x.id))
    if (rest.length) groups[out.length] = cands.length ? 'Остальные' : 'Люди'
    for (const x of rest) out.push({ id: x.id, label: x.name, hint: x.role || undefined, on: t.assigneeId === x.id })
    return { list: out, groups }
  }

  const addStep = (phase: string) => {
    const raw = draft.trim()
    if (!raw) return
    const d = parseDate(raw, now)
    a().addTask({ title: d.rest.trim() ? d.rest.trim()[0].toUpperCase() + d.rest.trim().slice(1) : raw, due: d.date?.toISOString(), hasTime: d.hasTime, goalId: goal.id, phase: goal.phases?.includes(phase) ? phase : undefined, spaceId: goal.spaceId })
    setDraft('')
    setAdding(null)
  }

  return (
    <section className="flow in" aria-label="Проект" style={{ gap: 22 }}>
      <button className="back" onClick={() => a().openGoal(null)}>← Проекты</button>
      <div>
        <div className="eyebrow">{goal.group ? `Группа «${goal.group}»` : 'Проект'}</div>
        <h1 className="map-h">{goal.title}</h1>
        {status !== 'active' && (
          <p className="map-p"><b>{status === 'done' ? 'Проект завершён' : status === 'cancelled' ? 'Проект отменён' : 'Проект в архиве'}</b> · <button className="link" onClick={() => a().reopenGoal(goal.id)}>Вернуть в работу</button></p>
        )}
        <p className={`map-p ${st.ok ? '' : 'bad'}`} style={{ fontWeight: st.ok ? 400 : 600 }}>{st.forecast}{st.ok && goal.deadline && st.total > st.done && (!st.finish || dayDiff(goal.deadline, new Date(st.finish)) !== 0) ? ` · срок ${fmtShort(goal.deadline, now)}` : ''}</p>
      </div>

      {(() => {
        const st = useStore.getState()
        const w = tasks.filter((t) => t.goalId === goal.id && t.status !== 'done' && !t.cancelled).map((t) => decideOf(t, st, now)).find((x) => !!x)
        return w ? <button className="where wait" onClick={() => st.openTask(w.taskId!)}><b>Ждёт вас</b><span>{w.lead} <Mark>{w.mark}</Mark></span></button> : null
      })()}
      {where && <div className="where"><b>Где остановились</b><span>{where}</span>{aiOpen + aiDone > 0 && <span className="where-ai">⚡ Ассистент: в работе {aiOpen} · готово {aiDone}</span>}</div>}
      {goal.advice && !goal.advice.closed && (
        <div className="advice"><b>Совет ассистента</b><span>{goal.advice.text}</span>
          <button className="icon-btn" aria-label="Скрыть совет" onClick={() => a().updateGoal(goal.id, { advice: { ...goal.advice!, closed: true } })}>×</button>
        </div>
      )}
      {group.length > 0 && (
        <div className="card pad grp">
          <div className="grp-h"><b>Кто что делает</b><span className="muted small">{group.filter((t) => t.status === 'done').length} из {group.length} готово</span></div>
          {group.map((t) => {
            const p = people.find((x) => x.id === t.assigneeId)
            const sg = stageOf(t, { people, messages }, now)
            return (
              <div className="grp-row" key={t.id}>
                <span className="grp-av">{initials(p?.name ?? '?')}</span>
                <span className="grp-n"><b>{p ? firstName(p.name) : 'Без исполнителя'}</b><span className="muted small">{t.status === 'done' ? (t.history?.at(-1)?.text?.startsWith('Отмечено вами') ? 'отмечено вами' : 'сделано') : (sg ? STAGE_LINE[sg.stage] ?? sg.text : 'в работе')}</span></span>
                {t.status !== 'done' && <button className="btn line sm" onClick={() => a().remind(t.id)}>Напомнить</button>}
                {t.status !== 'done' ? <button className="btn line sm" aria-label={`Сделано за ${p ? firstName(p.name) : 'исполнителя'}`} onClick={() => a().doneFor(t.id)}>✓ за {p ? firstName(p.name) : 'него'}</button> : <span className="grp-ok">✓</span>}
              </div>
            )
          })}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {adder ? (
              <select className="inp" autoFocus defaultValue="" onChange={(e) => { if (e.target.value) a().addToGoal(goal.id, e.target.value); setAdder(false) }} aria-label="Кого добавить">
                <option value="" disabled>Кого добавить?</option>
                {people.filter((x) => !group.some((t) => t.assigneeId === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            ) : <button className="btn line" onClick={() => setAdder(true)}>+ Исполнитель</button>}
            {group.some((t) => t.status !== 'done') && <button className="qbtn" onClick={() => a().closeGoal(goal.id)}>Всё сделано</button>}
          </div>
        </div>
      )}

      <div className="field" style={{ marginTop: -8 }}>
        <label htmlFor="g-brief">Коротко для исполнителей</label>
        <textarea id="g-brief" className="inp" rows={2} value={goal.brief ?? ''} onChange={(e) => a().updateGoal(goal.id, { brief: e.target.value })}
          placeholder="Одна-две фразы: зачем проект и что важно. Например: «Открываем второй офис, всё должно быть готово к приезду клиентов»" />
        <span className="tiny muted">Уйдёт человеку один раз, в первом сообщении по этому проекту. Дальше я пишу только название.</span>
      </div>

      <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span><span style={{ fontSize: 26, fontWeight: 600 }}>{st.done} из {st.total}</span> <span className="small muted">готово</span></span>
          <span className="row" style={{ position: 'relative' }}>
            <button className="btn line" onClick={() => setShowBoost((v) => !v)} aria-expanded={showBoost}>Что ускорит?</button>
            <button className="icon-btn" onClick={() => { setMenu((v) => !v); setConfirm(false) }} aria-label="Действия с проектом" aria-expanded={menu}><MoreHorizontal size={20} /></button>
            {menu && (
              <div className="menu" style={{ top: 44 }}>
                {confirm ? (
                  <>
                    <div className="small" style={{ padding: '8px 12px' }}>Открытые шаги отменятся (не «сделаны»). Исполнителям, кому поручение уже ушло, подготовлю «отбой».</div>
                    <button onClick={() => { setMenu(false); a().cancelGoal(goal.id) }} style={{ color: 'var(--bad)' }}>Отменить проект</button>
                    <button onClick={() => { setConfirm(false); setMenu(false) }}>Не отменять</button>
                  </>
                ) : (
                  <>
                    {status === 'active' && <button onClick={() => { setMenu(false); a().finishGoal(goal.id) }}>Завершить проект</button>}
                    {status === 'active' && <button onClick={() => setConfirm(true)}>Отменить проект…</button>}
                    {status !== 'archived' && <button onClick={() => { setMenu(false); a().archiveGoal(goal.id) }}>В архив</button>}
                    <div className="small muted" style={{ padding: '8px 12px 2px' }}>Название для исполнителей</div>
                    <button aria-pressed={share === 'own'} onClick={() => a().updateGoal(goal.id, { shareTitle: 'own' })}>{share === 'own' ? '✓ ' : ''}Как есть: «{goalName(goal)}»</button>
                    <button aria-pressed={share === 'hide'} onClick={() => a().updateGoal(goal.id, { shareTitle: 'hide' })}>{share === 'hide' ? '✓ ' : ''}Не показывать</button>
                    <button aria-pressed={share === 'alias'} onClick={() => { const v = window.prompt('Как называть проект в сообщениях исполнителям?', goal.alias ?? ''); if (v && v.trim()) a().updateGoal(goal.id, { shareTitle: 'alias', alias: v.trim().slice(0, 40) }) }}>{share === 'alias' ? `✓ Другое имя: «${goal.alias}»` : 'Другое имя…'}</button>
                  </>
                )}
              </div>
            )}
          </span>
        </div>
        <Bar3 ai={st.ai} me={st.me} team={st.team} label={barLabel(st)} />
        <Legend ai={st.aiDone} me={st.meDone} team={st.teamDone} />
        {showBoost && (
          <div className="stack in" style={{ gap: 8 }}>
            {tips.map((b, i) => (
              <div className="note" key={i} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="grow" style={{ flex: '1 1 260px' }}>{b.text}</span>
                {b.taskId && b.action && (
                  <button className="btn line" onClick={() => {
                    if (b.action === 'Поручить' && b.personId) a().setAssignee(b.taskId!, b.personId)
                    else if (b.action === 'Напомнить') a().remind(b.taskId!)
                    else a().openTask(b.taskId!)
                  }}>{b.action}</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {goal.assumptions && goal.assumptions.length > 0 && (
        <details className="small" style={{ color: 'var(--text2)' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--muted)' }}>Допущения плана · {goal.assumptions.length}</summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{goal.assumptions.map((x) => <li key={x}>{x}</li>)}</ul>
        </details>
      )}

      <div>
        {phases.map((ph, i) => {
          const done = ph.tasks.filter((t) => t.status === 'done').length
          const all = ph.tasks.length > 0 && done === ph.tasks.length
          const open = toggled[ph.name] ?? (i === current || phases.length === 1)
          const dated = ph.tasks.filter((t) => t.due)
          const from = dated.reduce((m, t) => ((t.startAt ?? t.due!) < m ? t.startAt ?? t.due! : m), dated[0]?.startAt ?? dated[0]?.due ?? '')
          const to = dated.reduce((m, t) => (t.due! > m ? t.due! : m), dated[0]?.due ?? '')
          return (
            <div className="phase" key={ph.name}>
              <div className="rail" aria-hidden="true"><span className={`n ${all ? 'done' : i > current && current >= 0 ? 'wait' : ''}`}>{all ? <CheckIcon size={13} strokeWidth={3} /> : i + 1}</span></div>
              <div className="body">
                {renaming === ph.name ? (
                  <form className="row" style={{ paddingBottom: 6 }} onSubmit={(e) => { e.preventDefault(); renamePhase(ph.name, newName) }}>
                    <input className="inp grow" style={{ flex: '1 1 180px' }} autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Название этапа" />
                    <button className="qbtn" type="submit">Сохранить</button>
                  </form>
                ) : (
                  <button className="head" onClick={() => setToggled((m) => ({ ...m, [ph.name]: !open }))} aria-expanded={open}>
                    <h3>{ph.name}</h3>
                    <span className="when">{done} из {ph.tasks.length}{from && to ? ` · ${fmtRange(from, to, now)}` : ''} {open ? '▴' : '▾'}</span>
                  </button>
                )}
                {open && ph.tasks.map((t) => {
                  const person = people.find((x) => x.id === t.assigneeId)
                  const kind = t.by === 'assistant' ? 'ai' : person ? 'them' : 'me'
                  const text = kind === 'ai' ? 'Ассистент' : person ? `→ ${firstName(person.name)}` : 'Я'
                  const stage = person ? stageOf(t, { people, messages }, now) : null
                  const state = stage && !t.decision && !isOverdue(t, now) && STAGE_LINE[stage.stage] ? { text: STAGE_LINE[stage.stage]!, cls: stage.ball === 'you' ? 'mid' : undefined } : stateOf(t, people, now)
                  const o = t.status === 'done' ? undefined : optionsOf(t)
                  return (
                    <div className="step" key={t.id}>
                      {stage ? <StageMark info={stage} label={t.title} onClick={() => a().openTask(t.id)} /> : (
                        <Check on={t.status === 'done'} ai={t.by === 'assistant'} label={t.status === 'done' ? `Вернуть в работу: ${t.title}` : `Готово: ${t.title}`}
                          onClick={t.by === 'assistant' ? undefined : () => a().setStatus(t.id, t.status === 'done' ? 'todo' : 'done')} />
                      )}
                      <OwnerLabel kind={kind} text={text} options={o?.list} groups={o?.groups} onPick={(id) => a().setAssignee(t.id, id === 'me' ? undefined : id)} onAdd={(n) => { if (!a().roomForPerson()) return; const p = a().addPerson({ name: n }); a().setAssignee(t.id, p.id) }} />
                      <button className="mid" onClick={() => a().openTask(t.id)}>
                        <div className={`ttl ${t.status === 'done' && t.by !== 'assistant' ? 'strike' : ''}`}>{t.title}</div>
                        {state.text && <div className={`sub ${state.cls === 'bad' ? 'bad' : state.cls === 'mid' ? 'tone-mid' : state.cls === 'ok' ? 'ok' : ''}`}>{state.text}</div>}
                      </button>
                      {t.due && t.status !== 'done' && <span className={`due ${isOverdue(t, now) ? 'late' : ''}`}>{fmtDue(t.due, t.hasTime, now)}</span>}
                    </div>
                  )
                })}
                {open && (adding === ph.name ? (
                  <form className="row" style={{ padding: '10px 0' }} onSubmit={(e) => { e.preventDefault(); addStep(ph.name) }}>
                    <input className="inp grow" style={{ flex: '1 1 200px' }} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Новый шаг, можно со сроком: «Позвонить подрядчику в пятницу»" aria-label="Новый шаг" />
                    <button className="qbtn" type="submit" disabled={!draft.trim()}>Добавить</button>
                    <button className="btn line" type="button" onClick={() => { setAdding(null); setDraft('') }}>Отмена</button>
                  </form>
                ) : (
                  <span className="row" style={{ gap: 16 }}>
                    <button className="link" onClick={() => { setAdding(ph.name); setDraft('') }}>+ Шаг</button>
                    {goal.phases?.includes(ph.name) && <button className="link muted" onClick={() => { setRenaming(ph.name); setNewName(ph.name) }}>Переименовать этап</button>}
                  </span>
                ))}
              </div>
            </div>
          )
        })}
        {!list.length && (
          <div className="card empty stack" style={{ gap: 10 }}>
            <span>В проекте пока нет дел. Добавьте первый шаг — или пусть ассистент разложит сам.</span>
            <span><button className="qbtn" onClick={() => a().startFlow({ raw: goal.title, title: goal.title, archetype: 'generic', fit: 'generic', spaceId: goal.spaceId })}>Разложи на шаги</button></span>
          </div>
        )}
      </div>
      {regular.length > 0 && (
        <div className="card pad stack" style={{ gap: 8 }} aria-label="Регулярно">
          <b>Регулярно</b>
          <span className="tiny muted">Повторяются и в «готово из» не считаются</span>
          {regular.map((t) => (
            <button key={t.id} className="row link" style={{ justifyContent: 'space-between', textAlign: 'left', color: 'var(--ink)' }} onClick={() => a().openTask(t.id)}>
              <span>{t.title}</span><span className="small muted">{recurLabel(t.recur)}</span>
            </button>
          ))}
        </div>
      )}
      {!goal.group && (
        <div className="row small" style={{ gap: 8, alignItems: 'center' }}>
          <span className="muted">Ведёт:</span>
          <select className="inp" style={{ width: 'auto', minHeight: 36, padding: '4px 10px' }} value={goal.leadId ?? ''} onChange={(e) => a().setGoalLead(goal.id, e.target.value || undefined)} aria-label="Кто ведёт проект">
            <option value="">Я</option>
            {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          {lead && <span className="tiny muted">В ленте — только вехи и «застряло»</span>}
        </div>
      )}
    </section>
  )
}
