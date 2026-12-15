// Кружок исполнителя у дела или шага проекта. Нажатие открывает короткий список людей:
// одно касание — и дело поручено, а сообщение исполнителю готово (или ушло через бота).

import { Plus, UserRound } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { candidates, roleOfText } from '../ai/roles'
import { initials } from '../lib/format'
import { channelName, useStore } from '../store'
import type { Task } from '../types'
import { Sheet, useNow } from './kit'
import { offerFor } from '../ai/brain/executor'
import { doBase } from '../ai/brain/enhance'
import { useBrain } from '../ai/brain/engine'

export function AssignSlot({ task: t }: { task: Task }) {
  const [open, setOpen] = useState(false)
  const person = useStore((s) => s.people.find((p) => p.id === t.assigneeId))
  if (!t) return null
  const ai = t.by === 'assistant'
  const label = person ? `Исполнитель: ${person.name}. Поменять` : ai ? 'Делает ассистент. Поручить человеку' : 'Делаете вы. Поручить'
  return (
    <>
      <button className={`aslot ${person ? 'them' : ai ? 'ai' : 'mine'}`} style={person ? { background: person.color } : undefined} onClick={() => setOpen(true)} aria-label={label} title={label}>
        {person ? initials(person.name) : ai ? 'А' : <UserRound size={16} strokeWidth={2.2} />}
      </button>
      {open && createPortal(<Picker task={t} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

export function Picker({ task: t, onClose }: { task: Task; onClose: () => void }) {
  const now = useNow()
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const botOn = useStore((s) => !!s.settings.tgToken)
  const [name, setName] = useState('')
  const a = useStore.getState
  const offer = offerFor(t.title)
  const brainOn = useBrain((s) => s.status === 'ready')
  const byAi = () => {
    a().setAssignee(t.id, undefined)
    onClose()
    a().openTask(t.id)
    if (brainOn) void doBase(t.id)
    else a().openMore('settings')
  }
  const cands = candidates(roleOfText(t.title), { people, tasks, spaceId: t.spaceId, now }, t.title)
  const rest = people.filter((p) => !cands.some((c) => c.person.id === p.id))
  const load = (id: string) => tasks.filter((x) => x.assigneeId === id && x.status !== 'done').length
  const pick = (id: string | undefined) => {
    a().setAssignee(t.id, id)
    onClose()
  }
  const how = (id: string) => {
    const p = people.find((x) => x.id === id)!
    return p.tgChat && botOn ? 'уйдёт само в Telegram' : channelName(p.channel)
  }
  const Opt = ({ id, hint, best }: { id: string; hint: string; best?: boolean }) => {
    const p = people.find((x) => x.id === id)!
    const on = t.assigneeId === id
    return (
      <button className={`apick ${on ? 'on' : ''} ${best ? 'best' : ''}`} onClick={() => pick(id)} aria-pressed={on}>
        <span className="apick-c" style={{ background: p.color }}>{initials(p.name)}</span>
        <span className="apick-t">
          <b>{p.name}</b>
          <span>{best ? 'Советую · ' : ''}{hint} · {how(id)}</span>
        </span>
      </button>
    )
  }
  return (
    <Sheet title="Кто делает" onClose={onClose}>
      <div className="small" style={{ fontWeight: 600 }}>{t.title}</div>
      <div className="apicks">
        <button className={`apick ${!t.assigneeId && t.by !== 'assistant' ? 'on' : ''}`} onClick={() => pick(undefined)}>
          <span className="apick-c mine"><UserRound size={18} /></span>
          <span className="apick-t"><b>Сделаю сам</b><span>дело остаётся в вашей линии</span></span>
        </button>
        {offer && (
          <button className="apick best" onClick={byAi}>
            <span className="apick-c ai">А</span>
            <span className="apick-t"><b>Ассистент сделает основу</b><span>{offer.what}, примерно {offer.share}%{brainOn ? ' · сразу, на устройстве' : ' · включите умного помощника'}</span></span>
          </button>
        )}
        {cands.map((c, i) => <Opt key={c.person.id} id={c.person.id} hint={c.why} best={i === 0 && !t.assigneeId && !offer} />)}
        {rest.map((p) => <Opt key={p.id} id={p.id} hint={`${p.role || 'без роли'} · открытых дел ${load(p.id)}`} />)}
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (!n || !a().roomForPerson()) return; const p = a().addPerson({ name: n }); pick(p.id) }}>
        <input className="inp grow" style={{ flex: '1 1 180px' }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Новый человек: имя" aria-label="Имя нового человека" />
        <button className="btn line" type="submit" disabled={!name.trim()}><Plus size={16} /> Поручить</button>
      </form>
      <span className="tiny muted">После выбора я подготовлю сообщение{people.some((p) => p.tgChat) && botOn ? ': подключённым к боту оно уйдёт само, остальным откроется их мессенджер с готовым текстом' : ' и открою мессенджер человека с готовым текстом'}. Ответы появятся в переписке дела.</span>
    </Sheet>
  )
}
