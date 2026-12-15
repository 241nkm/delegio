// «Сообщения» (самолётик): как привычный мессенджер. Сверху группы — написать всем сразу или создать новую,
// ниже — что ждёт отправки, потом переписка с каждым человеком. Касание человека — его чат.

import { Send } from 'lucide-react'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { isPending, outboxOf } from '../core/channels'
import { firstName, fmtDue, initials } from '../lib/format'
import { channelName, useStore } from '../store'
import type { Message, Person } from '../types'
import { GroupStrip } from './Groups'
import { SendButtons, Sheet, useNow } from './kit'
import { PersonIntake } from './PersonIntake'
import { faceBg } from './Story'

interface ChatItem { person: Person; last?: Message; waiting: number }

export function Chats() {
  const now = useNow()
  const messages = useStore((s) => s.messages)
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const close = useStore((s) => s.openMore)
  const a = useStore.getState
  const [open, setOpen] = useState<string | null>(null)
  const [intake, setIntake] = useState(false)
  const outbox = useMemo(() => outboxOf(messages, people, now), [messages, people, now])
  const chats = useMemo<ChatItem[]>(() => {
    const list = people.map((person) => {
      const mine = messages.filter((m) => m.personId === person.id && m.state !== 'cancelled')
      return { person, last: mine[mine.length - 1], waiting: mine.filter((m) => isPending(m, now)).length }
    })
    // Сначала те, с кем недавно говорили; без переписки — по имени в конце
    return list.sort((x, y) => (y.last?.at ?? '').localeCompare(x.last?.at ?? '') || x.person.name.localeCompare(y.person.name, 'ru'))
  }, [messages, people, now])
  const who = people.find((p) => p.id === open)
  return (
    <section className="in stack chats" aria-label="Сообщения">
      <button className="back" onClick={() => close(null)}>← Назад</button>
      <h1 className="page-h">Сообщения</h1>

      <GroupStrip />

      {outbox.length > 0 && (
        <>
          <h3 className="slabel">Ждут отправки · {outbox.length}</h3>
          {outbox.map(({ message: m, person: p }) => {
            const t = tasks.find((x) => x.id === m.taskId)
            return (
              <div className="card pad stack" key={m.id} style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <button className="link" style={{ padding: 0, fontWeight: 600, color: 'var(--ink)' }} onClick={() => setOpen(p.id)}>{p.name}</button>
                  <span className="tiny muted">{channelName(p.channel)} · {fmtDue(m.at, true, now)}</span>
                </div>
                <div className="msg out" style={{ alignSelf: 'stretch', maxWidth: 'none' }}>{m.text}</div>
                {t && <button className="link muted" style={{ padding: 0, alignSelf: 'flex-start', textAlign: 'left' }} onClick={() => a().openTask(t.id)}>По делу: {t.title}</button>}
                <SendButtons message={m} person={p} />
              </div>
            )
          })}
          <p className="fhint">Мессенджеры ко мне пока не подключены: я готовлю текст и открываю чат, вам остаётся нажать «Отправить».</p>
        </>
      )}

      <h3 className="slabel">Чаты</h3>
      <div className="chatlist">
        {chats.map(({ person: p, last, waiting }) => (
          <button key={p.id} className="chatrow" onClick={() => setOpen(p.id)}>
            <span className="chat-av" style={{ background: faceBg(p.color) }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}</span>
            <span className="chat-mid">
              <b>{p.name}</b>
              <span className={last ? '' : 'muted'}>{last ? `${last.from === 'them' ? '' : 'Вы: '}${last.text}` : p.role || 'Написать'}</span>
            </span>
            <span className="chat-end">
              {last && <span className="tiny muted">{fmtDue(last.at, true, now)}</span>}
              {waiting > 0 && <span className="chat-badge" aria-label={`ждут отправки: ${waiting}`}>{waiting}</span>}
            </span>
          </button>
        ))}
      </div>
      <button className="btn big ik-open" onClick={() => setIntake(true)}>Добавить человека</button>

      {who && createPortal(<ChatSheet key={who.id} person={who} onClose={() => setOpen(null)} />, document.body)}
      {intake && createPortal(<PersonIntake onClose={() => setIntake(false)} />, document.body)}
    </section>
  )
}

function ChatSheet({ person: p, onClose }: { person: Person; onClose: () => void }) {
  const now = useNow()
  const s = useStore()
  const [text, setText] = useState('')
  const chat = s.messages.filter((m) => m.personId === p.id && m.state !== 'cancelled')
  const name = firstName(p.name)
  const send = () => { if (text.trim()) { s.write(p.id, text); setText('') } }
  return (
    <Sheet title={p.name} onClose={onClose}>
      <div className="chatsheet">
        <div className="chat-meta">
          <span className="tiny muted">{!p.contact && p.channel !== 'app' ? `${channelName(p.channel)} · контакта нет` : `${channelName(p.channel)}${p.contact ? ` · ${p.contact}` : ''}`}</span>
          <button className="link" style={{ padding: 0 }} onClick={() => { onClose(); s.openPerson(p.id) }}>Профиль</button>
        </div>
        {chat.length === 0 && <p className="fhint">Переписки пока нет. Напишите что угодно — открою {p.channel === 'email' ? 'почту' : 'чат'} с этим текстом.</p>}
        {chat.map((m) => {
          const t = m.taskId ? s.tasks.find((x) => x.id === m.taskId) : undefined
          const wait = isPending(m, now)
          return (
            <div key={m.id} className={`chat-msg ${m.from === 'them' ? 'cm-them' : 'cm-me'}`}>
              <div className={`bub ${m.from === 'them' ? 'b-them' : 'b-me'} ${wait ? 'wait' : ''}`}>{m.text}</div>
              <span className="tiny muted">
                {fmtDue(m.at, true, now)}
                {t && <> · <button className="link muted" style={{ padding: 0, fontSize: 'inherit' }} onClick={() => { onClose(); s.openTask(t.id) }}>{t.title}</button></>}
                {wait && ' · не отправлено'}
              </span>
              {wait && <SendButtons message={m} person={p} small />}
            </div>
          )
        })}
        <form className="schat" onSubmit={(e) => { e.preventDefault(); send() }}>
          <input className="inp schat-inp" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Написать ${name}…`} aria-label={`Сообщение для ${p.name}`} enterKeyHint="send" />
          <button className="schat-send" type="submit" disabled={!text.trim()} aria-label="Отправить"><Send size={20} /></button>
        </form>
        <button className="btn line" onClick={() => { onClose(); s.prefill(`${name}, `) }}>Поручить дело</button>
      </div>
    </Sheet>
  )
}
