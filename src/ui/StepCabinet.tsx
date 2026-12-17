// Кабинет шага: каждое дело — маленький кабинет. Адрес в проекте, кто делает вместе (вы, люди, ассистент),
// что собрать и у кого, ответ на «Попросить пересмотреть», ссылка участнику без приложения и тонкие настройки.

import { Check as CheckIcon, Link2, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { answerReview, guestLink, isLinked } from '../core/server'
import { crew, isTeam, needProgress, teamHint } from '../core/team'
import { firstName, fmtDue, fromDateTimeInput, toDateInput, uid } from '../lib/format'
import { useStore } from '../store'
import type { NeedItem, Task } from '../types'

/** «Регистрация ООО · шаг 3 из 7» — где шаг стоит в проекте. */
export function stepAddress(t: Task, tasks: Task[], goalTitle?: string): string | null {
  if (!t.goalId || !goalTitle) return null
  const steps = tasks.filter((x) => x.goalId === t.goalId && !x.recur)
  const i = steps.findIndex((x) => x.id === t.id)
  return i >= 0 ? `${goalTitle} · шаг ${i + 1} из ${steps.length}` : goalTitle
}

/** Автору: исполнитель попросил пересмотреть. Два ответа: «Пересмотреть» (срок, объём) или «Оставить как есть» с фразой. */
export function ReviewCard({ task: t }: { task: Task }) {
  const people = useStore((s) => s.people)
  const r = t.review!
  const who = people.find((p) => p.id === r.by)
  const [mode, setMode] = useState<'revise' | 'keep' | null>(null)
  const [due, setDue] = useState(toDateInput(r.offer?.due ?? t.due))
  const [text, setText] = useState('')
  const name = who ? firstName(who.name) : 'Исполнитель'
  const revise = () => {
    const d = fromDateTimeInput(due, '')
    const patch: Partial<Task> = d.due && d.due !== t.due ? { due: d.due, hasTime: false } : {}
    void answerReview(t.id, 'revised', text.trim() || (patch.due ? `Хорошо, новый срок — ${fmtDue(patch.due, false)}.` : 'Хорошо, пересмотрел.'), patch)
    setMode(null)
  }
  const keep = () => { void answerReview(t.id, 'kept', text.trim() || 'Давай всё-таки как договаривались, это важно.'); setMode(null) }
  return (
    <div className="fix f-you stack" style={{ gap: 8 }}>
      <b>{name} просит пересмотреть</b>
      <span className="small">Причина: {r.reason}{r.offer?.text ? ` · предлагает: ${r.offer.text}` : ''}</span>
      {!mode && (
        <div className="row">
          <button className="qbtn" onClick={() => setMode('revise')}>Пересмотреть</button>
          <button className="qbtn2" onClick={() => setMode('keep')}>Оставить как есть</button>
        </div>
      )}
      {mode === 'revise' && (
        <div className="stack" style={{ gap: 8 }}>
          <label className="tiny muted">Новый срок<input className="inp" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <input className="inp" value={text} onChange={(e) => setText(e.target.value)} placeholder="Пару слов: что меняете" />
          <div className="row"><button className="qbtn" onClick={revise}>Отправить</button><button className="btn line" onClick={() => setMode(null)}>Отмена</button></div>
        </div>
      )}
      {mode === 'keep' && (
        <div className="stack" style={{ gap: 8 }}>
          <input className="inp" value={text} onChange={(e) => setText(e.target.value)} placeholder="Почему важно оставить — человеку легче, когда понятно" autoFocus />
          <div className="row"><button className="qbtn" onClick={keep}>Отправить</button><button className="btn line" onClick={() => setMode(null)}>Отмена</button></div>
        </div>
      )}
    </div>
  )
}

/** «Делаем вместе»: вы, люди и ассистент. Нажатие «Изменить» — выбрать участников; подсказка из текста шага. */
export function CrewBlock({ task: t }: { task: Task }) {
  const people = useStore((s) => s.people)
  const a = useStore.getState
  const [edit, setEdit] = useState(false)
  const [pick, setPick] = useState<string[]>(crew(t))
  const [busy, setBusy] = useState<string | null>(null)
  const who = crew(t)
  const team = isTeam(t)
  const hint = teamHint(t.title)
  const done = t.status === 'done'
  const name = (id: string) => (id === 'me' ? 'Вы' : people.find((p) => p.id === id)?.name.split(' ')[0] ?? '—')
  const offline = who.filter((id) => id !== 'me' && !isLinked(people.find((p) => p.id === id)?.login))
  const share = async (id: string) => {
    setBusy(id)
    try {
      const url = t.guests?.[id] ?? await guestLink(t.id, id)
      if (!url) { a().say('Ссылка появится, когда шаг уйдёт на сервер: нужен ник в Настройках → Семья и команда'); return }
      const p = people.find((x) => x.id === id)
      const text = `${p ? firstName(p.callName || p.name) + ', ' : ''}это по шагу «${t.title}». Здесь всё видно и можно прислать фото или файл, без приложения: ${url}`
      const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> }
      if (nav.share) { try { await nav.share({ text }); return } catch { /* отменили */ } }
      await navigator.clipboard.writeText(text)
      a().say('Ссылка скопирована: отправьте её в любом мессенджере')
    } catch { a().say('Не получилось сделать ссылку: нет связи') } finally { setBusy(null) }
  }
  if (!team && !edit) {
    if (done) return null
    return (
      <div className="row" style={{ alignItems: 'center' }}>
        {hint?.count && <span className="tiny muted">Похоже, шаг на {hint.count} человек.</span>}
        <button className="link" style={{ padding: 0 }} onClick={() => { setPick(who); setEdit(true) }}>Делать вместе с кем-то</button>
      </div>
    )
  }
  return (
    <div className="field">
      <span className="label">{team ? 'Делаем вместе' : 'Кто делает'}</span>
      {!edit ? (
        <div className="row" style={{ alignItems: 'center' }}>
          {who.map((id) => <span key={id} className="pill">{name(id)}</span>)}
          {!t.noAssistant && <span className="pill"><Sparkles size={12} /> Ассистент</span>}
          {!done && <button className="link" onClick={() => { setPick(who); setEdit(true) }}>{team ? 'Изменить' : 'Делать вместе'}</button>}
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {hint?.count && <span className="tiny muted">По тексту шага нужно {hint.count} {hint.role ?? 'человек'}: отметьте их.</span>}
          <div className="row">
            {[{ id: 'me', name: 'Вы' }, ...people].map((p) => {
              const on = pick.includes(p.id)
              return <button key={p.id} className={`pill ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPick(on ? pick.filter((x) => x !== p.id) : [...pick, p.id])}>{on && <CheckIcon size={12} />} {p.name}</button>
            })}
          </div>
          <div className="row">
            <button className="qbtn" onClick={() => { a().setTeam(t.id, pick.length ? pick : ['me']); setEdit(false) }}>Готово</button>
            <button className="btn line" onClick={() => setEdit(false)}>Отмена</button>
          </div>
        </div>
      )}
      {team && t.share && offline.length > 0 && !done && (
        <div className="row">
          {offline.map((id) => (
            <button key={id} className="btn line" disabled={busy === id} onClick={() => void share(id)}><Link2 size={14} /> Ссылка для {name(id)}</button>
          ))}
          <span className="tiny muted" style={{ flex: '1 1 100%' }}>У них нет приложения: по ссылке видно шаг, свою часть и можно прислать файл.</span>
        </div>
      )}
    </div>
  )
}

/** «Что собрать»: пункты, у кого они, получено или нет. Ассистент сам отмечает пункт, когда в чате приходит файл. */
export function NeedTable({ task: t }: { task: Task }) {
  const people = useStore((s) => s.people)
  const a = useStore.getState
  const [what, setWhat] = useState('')
  const [who, setWho] = useState(crew(t)[0] ?? 'me')
  const need = t.need ?? []
  const { got, all } = needProgress(t)
  const done = t.status === 'done'
  if (!need.length && (done || !isTeam(t))) return null
  const name = (id: string) => (id === 'me' ? 'вы' : people.find((p) => p.id === id)?.name.split(' ')[0] ?? '')
  const set = (n: NeedItem, patch: Partial<NeedItem>) => a().setNeed(t.id, need.map((x) => (x.id === n.id ? { ...x, ...patch } : x)))
  const STATUS: Record<NeedItem['status'], string> = { wait: 'ждём', got: 'есть', bad: 'не подходит' }
  const next: Record<NeedItem['status'], NeedItem['status']> = { wait: 'got', got: 'bad', bad: 'wait' }
  return (
    <div className="field">
      <span className="label">Что собрать{all ? ` · ${got} из ${all}` : ''}</span>
      {need.map((n) => (
        <div className="listrow" key={n.id} style={{ alignItems: 'center' }}>
          <span className={`t ${n.status === 'got' ? 'strike' : ''}`}>{n.what} <span className="tiny muted">· {name(n.who)}</span></span>
          <button className={`pill ${n.status === 'got' ? 'on' : ''}`} onClick={() => set(n, { status: next[n.status] })}>{STATUS[n.status]}</button>
          {!done && <button className="x" aria-label={`Убрать: ${n.what}`} onClick={() => a().setNeed(t.id, need.filter((x) => x.id !== n.id))}><X size={14} /></button>}
        </div>
      ))}
      {!done && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (!what.trim()) return; a().setNeed(t.id, [...need, { id: uid(), what: what.trim(), who, status: 'wait' }]); setWhat('') }}>
          <input className="inp grow" style={{ flex: '1 1 160px' }} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Например: скан паспорта" aria-label="Что собрать" />
          <select className="inp" style={{ flex: '0 0 auto', width: 'auto' }} value={who} onChange={(e) => setWho(e.target.value)} aria-label="У кого">
            {crew(t).map((id) => <option key={id} value={id}>{name(id)}</option>)}
          </select>
          <button className="btn line" type="submit" disabled={!what.trim()}>Добавить</button>
        </form>
      )}
    </div>
  )
}

/** Тонкие настройки шага: обязательное (без пересмотра), без ассистента, закрыть самому, когда всё собрано. */
export function StepOptions({ task: t }: { task: Task }) {
  const a = useStore.getState
  const row = (on: boolean | undefined, label: string, hint: string, patch: Partial<Task>) => (
    <label className="row small" style={{ gap: 8, alignItems: 'flex-start' }}>
      <input type="checkbox" checked={!!on} onChange={(e) => a().updateTask(t.id, e.target.checked ? patch : Object.fromEntries(Object.keys(patch).map((k) => [k, undefined])))} />
      <span className="grow">{label}<span className="tiny muted" style={{ display: 'block' }}>{hint}</span></span>
    </label>
  )
  return (
    <div className="field">
      <span className="label">Ещё</span>
      {t.assigneeId && row(t.firm, 'Обязательно', 'Исполнитель увидит пометку; попросить пересмотреть всё равно сможет — так честнее', { firm: true })}
      {row(t.noAssistant, 'Без ассистента', 'Ассистент не участвует в этом шаге и не пишет в его чат', { noAssistant: true })}
      {!!t.need?.length && row(t.autoClose, 'Закрыть шаг сам, когда всё собрано', 'Ассистент отметит шаг готовым и скажет вам', { autoClose: true })}
    </div>
  )
}
