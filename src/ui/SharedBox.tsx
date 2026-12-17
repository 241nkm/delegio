// Общее дело в карточке: кто поручил или у кого оно в приложении, и кнопки хода для исполнителя.
// Кнопки зависят от вида дела, а вид — от того, кем люди приходятся друг другу:
//   поручение (от руководителя, родителя) — «Сделаю · Готово · Попросить пересмотреть» (отказаться нельзя);
//   просьба (от равного) — «Сделаю · Позже · Не смогу»;
//   решение (сотрудник руководителю) — «Утвердить · Не сейчас».

import { useState } from 'react'
import { askReconsider, requestDecline, requestLater, useServer } from '../core/server'
import { KIND_LABEL } from '../core/rel'
import { fmtDue, fromDateTimeInput, toDateInput } from '../lib/format'
import { useStore } from '../store'
import type { Review, Task } from '../types'

const OWNER_TEXT: Record<string, string> = {
  todo: 'ещё не начато', doing: 'в работе', review: 'готово, ждёт вашей приёмки', done: 'принято', stuck: 'просит пересмотреть',
  reconsider: 'просит пересмотреть', declined: 'не сможет', cancelled: 'отменено',
}

/** Причины «Попросить пересмотреть»: одна кнопка — и понятно, что не так. */
export const REASONS = ['Не успеваю к сроку', 'Сейчас много других дел', 'Не хватает данных', 'Нужна помощь', 'Не моя задача']
const OFFERS: { type: NonNullable<Review['offer']>['type']; label: string }[] = [
  { type: 'due', label: 'Другой срок' }, { type: 'part', label: 'Сделаю часть' }, { type: 'person', label: 'Пусть поможет кто-то ещё' }, { type: 'other', label: 'Без предложения' },
]

/** Лист «Попросить пересмотреть»: причина в одно нажатие, по желанию — что предлагаете. Причина уходит в чат дела. */
export function ReviewSheet({ task: t, onDone }: { task: Task; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [offer, setOffer] = useState<NonNullable<Review['offer']>['type']>('other')
  const [due, setDue] = useState(toDateInput(t.due))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    if (!reason) return
    setBusy(true)
    const o = offer === 'other' ? undefined : { type: offer, text: offer === 'due' && due ? `Предлагаю срок ${fmtDue(fromDateTimeInput(due, '').due ?? '', false)}` : OFFERS.find((x) => x.type === offer)!.label, ...(offer === 'due' && due ? { due: fromDateTimeInput(due, '').due } : {}) }
    const msg = [`Прошу пересмотреть: ${reason.toLowerCase()}.`, o?.text, text.trim()].filter(Boolean).join(' ')
    try { await askReconsider(t.id, reason, msg, o) } finally { setBusy(false); onDone() }
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className="small"><b>Что не так?</b></span>
      <div className="row">{REASONS.map((r) => <button key={r} className={`pill ${reason === r ? 'on' : ''}`} onClick={() => setReason(r)}>{r}</button>)}</div>
      {reason && <>
        <span className="small"><b>Что предлагаете?</b></span>
        <div className="row">{OFFERS.map((o) => <button key={o.type} className={`pill ${offer === o.type ? 'on' : ''}`} onClick={() => setOffer(o.type)}>{o.label}</button>)}</div>
        {offer === 'due' && <input className="inp" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Новый срок" />}
        <input className="inp" value={text} onChange={(e) => setText(e.target.value)} placeholder="Пару слов, если нужно" aria-label="Пояснение" />
        <div className="row">
          <button className="btn dark" disabled={busy} onClick={() => void send()}>Отправить</button>
          <button className="btn line" onClick={onDone}>Отмена</button>
        </div>
      </>}
    </div>
  )
}

export function SharedBox({ task: t }: { task: Task }) {
  const share = t.share!
  const people = useStore((s) => s.people)
  const contacts = useServer((s) => s.contacts)
  const a = useStore.getState
  const [mode, setMode] = useState<'review' | 'later' | 'decline' | null>(null)
  const [why, setWhy] = useState('')
  const [later, setLater] = useState(toDateInput(t.due))
  const who = people.find((p) => p.login?.toLowerCase() === share.nick)?.name
    || Object.values(contacts).find((c) => c.nick === share.nick)?.name || '@' + share.nick
  const pending = share.pending ? ' · отправится, когда появится связь' : ''
  const kind = share.kind ?? 'order'

  if (share.role === 'owner') {
    return <div className="note">{KIND_LABEL[kind][0].toUpperCase() + KIND_LABEL[kind].slice(1)} · у {who} в приложении: {OWNER_TEXT[share.status] ?? share.status}{share.note ? ` — «${share.note}»` : ''}{pending}</div>
  }
  const done = t.status === 'done' || share.status === 'done'
  const waitingOwner = share.status === 'reconsider' || share.status === 'stuck'
  const title = kind === 'decision' ? `${who} просит вашего решения` : kind === 'request' ? `${who} просит` : `Поручил ${who}`
  const r = t.review
  return (
    <div className="note stack" style={{ gap: 8 }}>
      <span>{title}{share.status === 'done' ? ' · принято' : share.status === 'review' ? ' · вы сдали, ждём приёмки' : waitingOwner ? ' · вы попросили пересмотреть, ждём ответа' : share.status === 'declined' ? ' · вы отказались' : ''}{pending}</span>
      {t.firm && kind === 'order' && <span className="tiny muted">Помечено как обязательное</span>}
      {r?.answer && <span className="small">{r.answer === 'revised' ? `${who} пересмотрел(а)` : `${who} оставил(а) как есть`}{r.answerText ? `: «${r.answerText}»` : ''}</span>}
      {!done && share.status !== 'review' && share.status !== 'declined' && !mode && (
        <div className="row">
          {kind === 'decision' ? (
            <>
              <button className="btn dark" onClick={() => a().setStatus(t.id, 'done')}>Утвердить</button>
              <button className="btn line" onClick={() => setMode('decline')}>Не сейчас</button>
            </>
          ) : (
            <>
              {share.status !== 'doing' && <button className="btn line" onClick={() => a().setStatus(t.id, 'doing')}>Сделаю</button>}
              <button className="btn dark" onClick={() => a().setStatus(t.id, 'done')}>Готово</button>
              {kind === 'request' ? (
                <>
                  <button className="btn line" onClick={() => setMode('later')}>Позже</button>
                  <button className="btn line" onClick={() => setMode('decline')}>Не смогу</button>
                </>
              ) : !waitingOwner && <button className="btn line" onClick={() => setMode('review')}>Попросить пересмотреть</button>}
            </>
          )}
        </div>
      )}
      {mode === 'review' && <ReviewSheet task={t} onDone={() => setMode(null)} />}
      {mode === 'later' && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); const d = fromDateTimeInput(later, '18:00'); if (d.due) void requestLater(t.id, d.due); setMode(null) }}>
          <input className="inp grow" type="date" value={later} onChange={(e) => setLater(e.target.value)} aria-label="Когда сделаете" autoFocus />
          <button className="btn dark" type="submit">Перенести</button>
          <button className="btn line" type="button" onClick={() => setMode(null)}>Отмена</button>
        </form>
      )}
      {mode === 'decline' && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); void requestDecline(t.id, why.trim() || (kind === 'decision' ? 'Не сейчас' : 'Не смогу')); setMode(null) }}>
          <input className="inp grow" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Почему — пару слов" autoFocus />
          <button className="btn dark" type="submit">Отправить</button>
          <button className="btn line" type="button" onClick={() => setMode(null)}>Отмена</button>
        </form>
      )}
    </div>
  )
}
