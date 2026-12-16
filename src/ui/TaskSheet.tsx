// Карточка дела: срок, исполнитель, критерий «готово, когда», подзадачи, материал ассистента и история.
// Если по делу нужно решение владельца (приёмка, перенос, вопрос, черновик сообщения), оно стоит первым.

import { useEffect, useRef, useState } from 'react'
import { SharedBox } from './SharedBox'
import { detectPlan, splitPlan } from '../ai/plans'
import { candidates, roleOfText } from '../ai/roles'
import { isPending } from '../core/channels'
import { isOverdue } from '../core/metrics'
import { taskRing } from '../core/rings'
import { goalActive, goalName } from '../core/projects'
import { decideOf } from '../core/attention'
import { ChatCount, Mark } from './focus'
import { firstName, fmtDue, fromDateTimeInput, toDateInput, toTimeInput } from '../lib/format'
import { channelName, useStore } from '../store'
import type { Prepared, Task } from '../types'
import { Check, OwnerLabel, SendButtons, Sheet, StageTrack, TaskRing, useNow, type OwnerOption } from './kit'
import { stageOf } from '../core/delegation'
import { PLACE_NAME, PLACE_NEAR } from '../core/place'
import { rememberPlace } from './Places'
import { BrainHelp } from './BrainHelp'

function preparedText(p: Prepared): string {
  if (p.kind === 'text') return p.text ?? ''
  if (p.kind === 'list') return [(p.items ?? []).map((x, i) => `${i + 1}. ${x}`).join('\n'), p.text ?? ''].filter(Boolean).join('\n\n')
  return (p.links ?? []).map((l) => `${l.label}: ${l.url}`).join('\n')
}

function PreparedBlock({ p, mine }: { p: Prepared; mine: boolean }) {
  const say = useStore((s) => s.say)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(preparedText(p))
      say('Скопировал')
    } catch {
      say('Не получилось скопировать: выделите текст вручную')
    }
  }
  return (
    <div className="prep">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{mine ? 'Подготовил ассистент' : 'Помогу'}: {p.title}</b>
        {p.kind !== 'links' && <button className="btn line" onClick={copy}>Скопировать</button>}
      </div>
      {!!p.items?.length && <ol>{p.items.map((x) => <li key={x}>{x}</li>)}</ol>}
      {p.text && <pre>{p.text}</pre>}
      {(p.links ?? []).map((l) => <a className="go" key={l.url} href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
      {p.note && <div className="tiny muted">{p.note}</div>}
    </div>
  )
}

export function TaskSheet({ task: t }: { task: Task }) {
  const now = useNow()
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const messages = useStore((s) => s.messages)
  const botOn = useStore((s) => !!s.settings.tgToken)
  const notifyOn = useStore((s) => !!s.settings.notify)
  const places = useStore((s) => s.settings.places)
  const goal = useStore((s) => s.goals.find((g) => g.id === t.goalId))
  const spaces = useStore((s) => s.spaces)
  const a = useStore.getState
  const person = people.find((p) => p.id === t.assigneeId)
  const [note, setNote] = useState('')
  const [answer, setAnswer] = useState('')
  const [draft, setDraft] = useState(t.decision?.kind === 'draft' ? t.decision.draft : '')
  const [item, setItem] = useState('')
  const [reply, setReply] = useState('')
  const [msg, setMsg] = useState('')
  const [allHistory, setAllHistory] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [full, setFull] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { setDraft(t.decision?.kind === 'draft' ? t.decision.draft : '') }, [t.id, t.decision])
  useEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [t.title])

  const done = t.status === 'done'
  const ai = t.by === 'assistant'
  const cands = candidates(roleOfText(t.title), { people, tasks, spaceId: t.spaceId, now }, t.title)
  const best = !t.assigneeId && !ai && !done ? cands[0] : undefined
  const options: OwnerOption[] = [
    { id: 'me', label: 'Вы', hint: 'Дело в вашем плане', on: !t.assigneeId },
    ...cands.map((c) => ({ id: c.person.id, label: c.person.name, hint: c.why, on: t.assigneeId === c.person.id })),
    ...people.filter((p) => !cands.some((c) => c.person.id === p.id)).map((p) => ({ id: p.id, label: p.name, hint: p.role || undefined, on: t.assigneeId === p.id })),
  ]
  const groups: Record<number, string> = {}
  if (cands.length) groups[1] = 'Подходят по профилю'
  if (people.length > cands.length) groups[1 + cands.length] = cands.length ? 'Остальные' : 'Люди'
  const d = t.decision
  const history = allHistory ? t.history : t.history.slice(-3)
  const plan = !t.goalId && !done && !ai ? detectPlan(t.title) : null
  const ring = taskRing(t, { people, tasks, messages }, now)
  const waiting = person ? messages.find((m) => m.taskId === t.id && isPending(m, now)) : undefined
  const fix = !done && !d && ring.flag !== 'none'
  const stage = stageOf(t, { people, messages }, now)
  const thread = messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled').sort((x, y) => x.at.localeCompare(y.at)).slice(-30)
  const said = (text: string) => person && a().incoming(person.id, text, t.id)
  const setDue = (date: string, time: string) => a().updateTask(t.id, fromDateTimeInput(date, time))

  return (
    <Sheet title={ai ? 'Сделал ассистент' : person ? `Поручение · ${person.name}` : 'Дело'} onClose={() => a().openTask(null)}>
      <div>
        <textarea ref={titleRef} className={`title-inp ${done && !ai ? 'strike' : ''}`} rows={1} value={t.title} onChange={(e) => a().updateTask(t.id, { title: e.target.value.replace(/\n/g, ' ') })} aria-label="Название дела" />
        <div className="small muted">
          {goal ? <>Проект: <button className="link" style={{ padding: 0, fontWeight: 500 }} onClick={() => a().openGoal(goal.id)}>{goal.title}</button>{t.phase ? ` · этап «${t.phase}»` : ''}</> : null}
          {!goal && (done ? 'Готово' : isOverdue(t, now) ? <span className="bad">Срок прошёл</span> : t.due ? `Срок: ${fmtDue(t.due, t.hasTime, now)}` : t.place ? `Напомню ${PLACE_NEAR[t.place]}` : 'Без срока')}
        </div>
      </div>

      {t.share && <SharedBox task={t} />}
      {t.share?.role === 'assignee' && <p className="tiny muted" style={{ margin: 0 }}>Поручено через AI Assist Pro</p>}

      {t.place && !done && (
        <div className="note" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 220px' }}>{!!places?.[t.place] ? `Напомню, когда будете в 500 м от места «${PLACE_NAME[t.place]}». Пока это сайт, нужно, чтобы приложение было открыто.` : `Чтобы напомнить ${PLACE_NEAR[t.place]}, отметьте место, когда будете там.`}</span>
          {!!!places?.[t.place] && <button className="btn line" onClick={() => { void rememberPlace(t.place!) }}>{t.place === 'home' ? 'Я сейчас дома' : 'Я сейчас на работе'}</button>}
          <button className="link muted" onClick={() => a().updateTask(t.id, { place: undefined })}>Не привязывать к месту</button>
        </div>
      )}

      {!ai && (
        <div className="tmeta" role="group" aria-label="Сфера и важность">
          {spaces.length > 1 && spaces.map((sp) => (
            <button key={sp.id} className={`pill ${t.spaceId === sp.id ? 'on' : ''}`} aria-pressed={t.spaceId === sp.id} onClick={() => a().updateTask(t.id, { spaceId: sp.id })}>{sp.name}</button>
          ))}
          <span className="tmeta-gap" aria-hidden="true" />
          {([[1, 'Важное'], [2, 'Обычное'], [3, 'Не срочно']] as const).map(([v, label]) => (
            <button key={v} className={`pill ${t.priority === v ? 'on' : ''} ${v === 1 ? 'imp' : ''}`} aria-pressed={t.priority === v} onClick={() => a().updateTask(t.id, { priority: v })}>{label}</button>
          ))}
        </div>
      )}

      {stage && stage.stage !== 'wait' && (
        <div className="field stage-box">
          <span className="label">Где поручение</span>
          <StageTrack info={stage} />
          <span className="small" style={{ color: 'var(--text2)' }}>{stage.text}</span>
          {person && !person.tgChat && (stage.stage === 'sent' || stage.stage === 'taken') && (
            <div className="row">
              <span className="tiny muted" style={{ flex: '1 1 100%' }}>Ответ пришёл лично или в мессенджере? Отметьте его:</span>
              {stage.stage === 'sent' && <button className="btn line" onClick={() => said('Взял в работу')}>Взято в работу</button>}
              <button className="btn line" onClick={() => said('Готово')}>Говорит: готово</button>
              <button className="btn line" onClick={() => said('Не успеваю')}>Не успевает</button>
            </div>
          )}
        </div>
      )}

      {fix && (
        <div className={`fix f-${ring.flag}`}>
          <div className="fh">
            <TaskRing pct={ring.pct} flag={ring.flag} size={56} />
            <span className="fw">{waiting && person ? `Сообщение готово: ${person.name}, ${channelName(person.channel)}` : ring.why}</span>
          </div>
          {waiting && person ? (
            <>
              <div className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{waiting.text}</div>
              <SendButtons message={waiting} person={person} />
            </>
          ) : person ? (
            <div className="row">
              <button className="qbtn" onClick={() => a().remind(t.id, true)}>Напомнить</button>
              {t.due && <button className="btn line" onClick={() => a().shiftDue(t.id, 1)}>Дать ещё день</button>}
              {t.due && <button className="btn line" onClick={() => a().shiftDue(t.id, 3)}>Ещё 3 дня</button>}
              <button className="btn line" onClick={() => a().setAssignee(t.id, undefined)}>Сделаю сам</button>
            </div>
          ) : (
            <div className="row">
              <button className="qbtn" onClick={() => { a().setStatus(t.id, 'done'); a().openTask(null) }}>Готово</button>
              {t.due && <button className="btn line" onClick={() => a().shiftDue(t.id, 1)}>На завтра</button>}
              {t.due && <button className="btn line" onClick={() => a().shiftDue(t.id, 7)}>Через неделю</button>}
              {best && <button className="btn line" onClick={() => a().setAssignee(t.id, best.person.id)}>Поручить: {firstName(best.person.name)}</button>}
            </div>
          )}
        </div>
      )}

      {d && !done && (
        <div className={`fix f-you`} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(() => { const fa = decideOf(t, a(), now); return fa?.mark ? (
            <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
              <b className="grow" style={{ fontSize: 17, lineHeight: '23px' }}>{fa.lead} <Mark>{fa.mark}</Mark></b>
              <ChatCount taskId={t.id} />
            </div>
          ) : null })()}
          {d.kind !== 'accept' && <span className="small" style={{ color: 'var(--text2)' }}>{d.kind === 'draft' ? `${person?.name ?? 'Исполнитель'}${person ? `, ${channelName(person.channel)}` : ''}` : d.text}</span>}
          {d.kind === 'accept' && (
            <>
              {d.note && <div className="small" style={{ color: 'var(--text2)' }}>{d.note}</div>}
              <textarea className="inp" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Если нужно доработать, напишите что именно" aria-label="Замечание" />
              <div className="row">
                <button className="qbtn" onClick={() => a().withUndo(() => a().decide(t.id, true))}>Принять</button>
                <button className="qbtn2" onClick={() => a().withUndo(() => a().decide(t.id, false, note))}>Вернуть с правкой</button>
              </div>
            </>
          )}
          {d.kind === 'reschedule' && (
            <div className="row">
              <button className="qbtn" onClick={() => a().withUndo(() => a().decide(t.id, true))}>Согласиться: {fmtDue(d.due, d.hasTime, now)}</button>
              <button className="qbtn2" onClick={() => a().withUndo(() => a().decide(t.id, false))}>Отказать</button>
            </div>
          )}
          {d.kind === 'question' && (
            <form className="row" onSubmit={(e) => { e.preventDefault(); a().answer(t.id, answer); setAnswer('') }}>
              <input className="inp grow" style={{ flex: '1 1 200px' }} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Ваш ответ" aria-label="Ваш ответ" />
              <button className="qbtn" type="submit" disabled={!answer.trim()}>Ответить</button>
              <button className="btn line" type="button" onClick={() => a().decide(t.id, true)}>Вопрос снят</button>
            </form>
          )}
          {d.kind === 'draft' && (
            <>
              <textarea className="inp" style={{ minHeight: 120 }} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Текст сообщения" />
              <div className="row">
                <button className="qbtn" onClick={() => a().withUndo(() => a().sendDraft(t.id, draft))}>Отправить</button>
                <button className="qbtn2" onClick={() => a().dropDraft(t.id)}>Скажу сам</button>
              </div>
            </>
          )}
        </div>
      )}

      {t.prepared && <PreparedBlock p={t.prepared} mine={ai || /^основа/.test(t.prepared.title)} />}
      {!ai && !done && <BrainHelp task={t} />}

      {!ai && (full || !(fix || (d && !done))) && (
        <>
          <div className="two">
            <div className="field">
              <label htmlFor="t-date">Срок</label>
              <input id="t-date" className="inp" type="date" value={toDateInput(t.due)} onChange={(e) => setDue(e.target.value, toTimeInput(t.due, t.hasTime))} />
            </div>
            <div className="field">
              <label htmlFor="t-time">Время, если важно</label>
              <input id="t-time" className="inp" type="time" value={toTimeInput(t.due, t.hasTime)} disabled={!t.due} onChange={(e) => setDue(toDateInput(t.due), e.target.value)} />
            </div>
          </div>
          {!person && t.due && !done && (
            <span className="tiny muted" style={{ marginTop: -8 }}>Напомню {t.hasTime ? 'за 15 минут до времени' : 'в день срока'}: кольцо получит знак «ваш ход»{notifyOn ? ' и придёт оповещение на телефон' : '. Оповещения сейчас выключены, их можно включить на главном экране или в настройках'}.</span>
          )}
          <div className="field">
            <span className="label">Кто делает</span>
            <div className="row">
              <OwnerLabel kind={person ? 'them' : 'me'} text={person ? `→ ${firstName(person.name)}` : 'Вы'} options={done ? undefined : options} groups={groups} onPick={(id) => a().setAssignee(t.id, id === 'me' ? undefined : id)} onAdd={done ? undefined : (n) => { if (!a().roomForPerson()) return; const p = a().addPerson({ name: n }); a().setAssignee(t.id, p.id) }} />
              {person && !done && !fix && <button className="btn line" onClick={() => a().remind(t.id)}>Напомнить</button>}
            </div>
            {best && !fix && (
              <div className="note" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 220px' }}>Можно поручить: <b>{best.person.name}</b>. {best.why[0].toUpperCase() + best.why.slice(1)}.</span>
                <button className="btn line" onClick={() => a().setAssignee(t.id, best.person.id)}>Поручить</button>
              </div>
            )}
          </div>
          {full && <div className="field">
            <label htmlFor="t-crit">Готово, когда</label>
            <textarea id="t-crit" className="inp" style={{ minHeight: 56 }} value={t.criterion ?? ''} onChange={(e) => a().updateTask(t.id, { criterion: e.target.value || undefined })} placeholder="По этому признаку я сверю результат: «КП ушло клиенту, вы в копии»" />
          </div>}
        </>
      )}

      {(t.checklist?.length || (full && !ai && !done)) && (
        <div className="field">
          <span className="label">Шаги внутри{t.checklist?.length ? ` · ${t.checklist.filter((c) => c.done).length} из ${t.checklist.length}` : ''}</span>
          {t.checklist?.map((c) => (
            <div className="listrow" key={c.id} style={{ alignItems: 'center' }}>
              <Check on={c.done} onClick={() => a().toggleCheck(t.id, c.id)} label={c.text} />
              <span className={`t ${c.done ? 'strike' : ''}`}>{c.text}</span>
              <button className="x" onClick={() => a().removeCheck(t.id, c.id)} aria-label={`Удалить шаг: ${c.text}`}>×</button>
            </div>
          ))}
          {!done && (
            <form className="row" onSubmit={(e) => { e.preventDefault(); a().addCheck(t.id, item); setItem('') }}>
              <input className="inp grow" style={{ flex: '1 1 180px' }} value={item} onChange={(e) => setItem(e.target.value)} placeholder="Добавить шаг" aria-label="Новый шаг" />
              <button className="btn line" type="submit" disabled={!item.trim()}>Добавить</button>
            </form>
          )}
        </div>
      )}

      {person && thread.length > 0 && (
        <div className="field">
          <span className="label">Переписка по делу</span>
          <div className="thread" aria-live="polite">
            {thread.map((m) => {
              const out = m.from === 'assistant'
              const draft = out && !m.handed && m.via !== 'bot'
              const where = out
                ? m.via === 'bot' ? 'Telegram, ушло само' : m.handed ? `${channelName(person.channel)}, отправили вы` : 'Черновик: ещё не отправлено'
                : m.via === 'bot' ? `${firstName(person.name)} · Telegram` : `${firstName(person.name)} · записано вами`
              return (
                <div key={m.id} className={`tmsg ${out ? 'out' : 'in'} ${draft ? 'draft' : ''}`}>
                  <div className="b">{m.text}</div>
                  <div className="src">{where} · {fmtDue(m.at, true, now)}</div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {person && !done && (
        <div className="field">
          <label htmlFor="t-msg">Написать {firstName(person.name)}</label>
          <form className="row" onSubmit={(e) => { e.preventDefault(); a().tell(t.id, msg); setMsg('') }}>
            <input id="t-msg" className="inp grow" style={{ flex: '1 1 180px' }} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Например: «как успехи?»" enterKeyHint="send" />
            <button className="btn dark" type="submit" disabled={!msg.trim()}>Отправить</button>
          </form>
          <span className="tiny muted">{person.tgChat && botOn ? 'Уйдёт через вашего Telegram-бота, ответ вернётся сюда.' : `Откроется ${channelName(person.channel)} с этим текстом, останется нажать «Отправить».`}</span>
        </div>
      )}

      {!ai && (full || t.notes) && (
        <div className="field">
          <label htmlFor="t-notes">Заметка</label>
          <textarea id="t-notes" className="inp" style={{ minHeight: 56 }} value={t.notes ?? ''} onChange={(e) => a().updateTask(t.id, { notes: e.target.value || undefined })} placeholder="Контекст, ссылки, детали" />
        </div>
      )}

      {person && !done && (full || !person.tgChat) && (
        <div className="field">
          <span className="label">Ответ человека</span>
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) { a().incoming(person.id, reply, t.id); setReply('') } }}>
            <input className="inp grow" style={{ flex: '1 1 180px' }} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={`Что ответил ${firstName(person.name)}: «готово», «можно до пятницы?»`} aria-label="Ответ человека" />
            <button className="btn line" type="submit" disabled={!reply.trim()}>Записать</button>
          </form>
          <span className="tiny muted">{person.tgChat ? 'Ответы из Telegram приходят сами. Здесь можно записать то, что человек сказал лично.' : botOn ? 'Этот человек ещё не подключён к вашему боту, поэтому ответ записываете вы. Пригласить можно в его карточке.' : 'Ответ записываете вы: «готово» вынесу вам на приёмку, просьбу о переносе на ваше решение. С Telegram-ботом ответы будут приходить сами: он подключается в настройках.'}</span>
        </div>
      )}

      {plan && full && (
        <div className="note ai" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 220px' }}>Похоже, это больше, чем одно дело. Могу разложить на этапы и взять часть на себя.</span>
          <button className="btn accent" onClick={() => a().startFlow({ raw: t.title, title: plan.title, archetype: plan.archetype, fit: plan.fit, spaceId: t.spaceId, fromTaskId: t.id })}>Разложить</button>
        </div>
      )}

      {full && !done && <MoveRow task={t} />}

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="row">
          {!ai && !(person && d?.kind === 'accept') && <button className={person && !done ? 'qbtn2' : 'qbtn'} onClick={() => { a().setStatus(t.id, done ? 'todo' : 'done', person && !done ? 'Принято вами без отчёта исполнителя' : undefined); if (!done) a().openTask(null) }}>{done ? 'Вернуть в работу' : person ? 'Принять как готовое' : 'Готово'}</button>}
          {full && !plan && !t.goalId && !done && !ai && (
            <button className="btn line" onClick={() => { const hit = splitPlan(t.title); a().startFlow({ raw: t.title, title: hit.title, archetype: hit.archetype, fit: hit.fit, spaceId: t.spaceId, fromTaskId: t.id }) }}>Разложить на шаги</button>
          )}
        </span>
        {confirm ? (
          <span className="row"><button className="btn danger" onClick={() => a().removeTask(t.id)}>Удалить</button><button className="btn line" onClick={() => setConfirm(false)}>Отмена</button></span>
        ) : (
          <button className="link muted" onClick={() => setConfirm(true)}>Удалить</button>
        )}
      </div>

      {!full && <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setFull(true)}>Подробнее: шаги, критерий, история</button>}

      {full && <div className="field">
        <span className="label">История</span>
        {history.map((h, i) => (
          <div className="listrow" key={i} style={{ fontSize: 14 }}>
            <span className="muted num" style={{ flex: '0 0 auto', width: 124, whiteSpace: 'nowrap' }}>{fmtDue(h.at, true, now)}</span>
            <span className="t">{h.text}</span>
          </div>
        ))}
        {t.history.length > 3 && <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => setAllHistory((v) => !v)}>{allHistory ? 'Свернуть' : `Вся история · ${t.history.length}`}</button>}
      </div>}
    </Sheet>
  )
}

/** «Проект: …» — сменить проект дела или сделать его разовым. */
function MoveRow({ task }: { task: Task }) {
  const goals = useStore((s) => s.goals)
  const list = goals.filter((g) => goalActive(g) || g.id === task.goalId)
  if (!list.length) return null
  return (
    <label className="row tiny muted" style={{ gap: 8 }}>
      Проект
      <select className="input sm" value={task.goalId ?? ''} onChange={(e) => useStore.getState().moveTask(task.id, e.target.value || null)} aria-label="Сменить проект">
        <option value="">Без проекта</option>
        {list.map((g) => <option key={g.id} value={g.id}>{goalName(g)}</option>)}
      </select>
    </label>
  )
}
