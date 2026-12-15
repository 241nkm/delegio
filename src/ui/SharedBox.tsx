// Общее дело в карточке: кто поручил или у кого оно в приложении, и кнопки хода для исполнителя.

import { useState } from 'react'
import { cantMakeIt, useServer } from '../core/server'
import { useStore } from '../store'
import type { Task } from '../types'

const OWNER_TEXT: Record<string, string> = {
  todo: 'ещё не начато', doing: 'в работе', review: 'готово, ждёт вашей приёмки', done: 'принято', stuck: 'не успевает', cancelled: 'отменено',
}

export function SharedBox({ task: t }: { task: Task }) {
  const share = t.share!
  const people = useStore((s) => s.people)
  const contacts = useServer((s) => s.contacts)
  const a = useStore.getState
  const [why, setWhy] = useState<string | null>(null)
  const who = people.find((p) => p.login?.toLowerCase() === share.nick)?.name
    || Object.values(contacts).find((c) => c.nick === share.nick)?.name || '@' + share.nick
  const pending = share.pending ? ' · отправится, когда появится связь' : ''

  if (share.role === 'owner') {
    return <div className="note">В приложении у {who}: {OWNER_TEXT[share.status] ?? share.status}{share.note ? ` — «${share.note}»` : ''}{pending}</div>
  }
  const done = t.status === 'done' || share.status === 'done'
  return (
    <div className="note stack" style={{ gap: 8 }}>
      <span>Поручил {who}{share.status === 'done' ? ' · работа принята' : share.status === 'review' ? ' · вы сдали, ждём приёмки' : share.status === 'stuck' ? ' · вы сообщили, что не успеваете' : ''}{pending}</span>
      {!done && share.status !== 'review' && (
        <div className="row">
          {share.status !== 'doing' && <button className="btn line" onClick={() => a().setStatus(t.id, 'doing')}>Взял в работу</button>}
          <button className="btn dark" onClick={() => a().setStatus(t.id, 'done')}>Готово</button>
          <button className="btn line" onClick={() => setWhy(why === null ? '' : null)}>Не успеваю</button>
        </div>
      )}
      {why !== null && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); void cantMakeIt(t.id, why.trim() || 'Не успеваю'); setWhy(null) }}>
          <input className="inp grow" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Что мешает или когда успеете" autoFocus />
          <button className="btn dark" type="submit">Отправить</button>
        </form>
      )}
    </div>
  )
}
