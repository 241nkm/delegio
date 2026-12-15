// Группы людей на экране «Люди»: кружки «Дом», «Офис», «Друзья» и свои.
// Касание группы — шторка: одно дело или сообщение всем сразу, состав группы, прошлые общие дела.

import { Plus, Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { membersOf } from '../core/groups'
import { projectSteps } from '../core/line'
import { firstName, initials, plural } from '../lib/format'
import { useStore } from '../store'
import type { Group } from '../types'
import { Sheet, useNow } from './kit'
import { faceBg } from './Story'

const EXAMPLES: Record<string, string[]> = {
  дом: ['Ужин сегодня в 19:00', 'Уборка в субботу в 11:00'],
  офис: ['Планёрка завтра в 8:00', 'Отчёты к пятнице'],
  друзья: ['Встреча в субботу в 18:00'],
}

export function GroupStrip() {
  const groups = useStore((s) => s.groups)
  const people = useStore((s) => s.people)
  const [open, setOpen] = useState<string | null>(null)
  const [fresh, setFresh] = useState(false)
  const g = groups.find((x) => x.id === open)
  return (
    <>
      <div className="strip gstrip" role="list" aria-label="Группы">
        {groups.map((x) => {
          const ms = membersOf(x, people)
          return (
            <button key={x.id} role="listitem" className="scell" onClick={() => { setFresh(false); setOpen(x.id) }} aria-label={`Группа ${x.name}: ${ms.length} ${plural(ms.length, ['человек', 'человека', 'человек'])}`}>
              <span className="gcircle" style={{ background: faceBg(x.color) }}>
                <b>{x.name.slice(0, 1).toUpperCase()}</b>
                <span className="gcount">{ms.length}</span>
              </span>
              <span className="slab">{x.name}</span>
            </button>
          )
        })}
        <button className="scell" onClick={() => { const n = useStore.getState().addGroup(`Группа ${groups.length + 1}`); if (n) { setFresh(true); setOpen(n.id) } }} aria-label="Создать группу">
          <span className="sring add"><Plus size={26} strokeWidth={2.2} /></span>
          <span className="slab">Группа</span>
        </button>
      </div>
      {/* Экран «Люди» появляется с анимацией transform, поэтому шторку выносим в body */}
      {g && createPortal(<GroupSheet key={g.id} g={g} fresh={fresh} onClose={() => setOpen(null)} />, document.body)}
    </>
  )
}

function GroupSheet({ g, fresh, onClose }: { g: Group; fresh: boolean; onClose: () => void }) {
  const now = useNow()
  const s = useStore()
  const [name, setName] = useState(g.name)
  const [text, setText] = useState('')
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (fresh) { nameRef.current?.focus(); nameRef.current?.select() } }, [fresh])
  const members = membersOf(g, s.people)
  const past = s.goals.filter((x) => x.title.startsWith(`${g.name}: `)).slice(0, 3)
  const ex = EXAMPLES[g.name.toLowerCase()] ?? ['Встреча завтра в 10:00']
  const send = (value = text) => {
    if (!value.trim() || !members.length) return
    if (s.sendToGroup(g.id, value)) { setText(''); onClose() }
  }
  return (
    <Sheet title="Группа" onClose={() => { if (name.trim() && name !== g.name) s.updateGroup(g.id, { name }); onClose() }}>
      <div className="gsheet">
        <div className="gname">
          <span className="gcircle sm" style={{ background: faceBg(g.color) }}><b>{(name || g.name).slice(0, 1).toUpperCase()}</b></span>
          <input ref={nameRef} className="inp gname-inp" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && s.updateGroup(g.id, { name })} aria-label="Название группы" />
        </div>

        <section className="gsend">
          <h3 className="slabel">Всем в группе{members.length ? ` · ${members.length}` : ''}</h3>
          {members.length ? (
            <>
              <form className="schat" onSubmit={(e) => { e.preventDefault(); send() }}>
                <input className="inp" value={text} onChange={(e) => setText(e.target.value)} placeholder={ex[0]} aria-label={`Дело или сообщение для группы ${g.name}`} enterKeyHint="send" />
                <button className="btn dark" type="submit" disabled={!text.trim()} aria-label="Отправить всем"><Send size={18} /></button>
              </form>
              {text.trim()
                ? <button className="link" style={{ padding: '2px 0', alignSelf: 'flex-start' }} onClick={() => { if (s.tellGroup(g.id, text)) { setText(''); onClose() } }}>Просто сообщить всем, без дела</button>
                : <div className="gex">{ex.map((x) => <button key={x} className="pill" onClick={() => setText(x)}>{x}</button>)}</div>}
              <p className="fhint">Стрелка — у каждого появится своё дело с этим сроком и напоминанием, кто ответил — видно в кольце. «Просто сообщить» — только текст, без дела.</p>
            </>
          ) : <p className="fhint">Отметьте ниже, кто в группе, — и сможете писать всем сразу.</p>}
        </section>

        <section>
          <h3 className="slabel">Кто в группе</h3>
          {s.people.length ? (
            <div className="fgrid">
              {s.people.map((p) => {
                const on = g.memberIds.includes(p.id)
                return (
                  <button key={p.id} className={`fperson ${on ? 'on' : 'off'}`} aria-pressed={on} onClick={() => s.toggleMember(g.id, p.id)} aria-label={`${p.name}: ${on ? 'в группе' : 'не в группе'}`}>
                    <span className="fp-av" style={{ background: faceBg(p.color) }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}{on && <b>✓</b>}</span>
                    <span className="fp-n">{firstName(p.name)}</span>
                  </button>
                )
              })}
            </div>
          ) : <p className="fhint">Сначала добавьте людей на экране «Люди».</p>}
        </section>

        {past.length > 0 && (
          <section>
            <h3 className="slabel">Общие дела</h3>
            {past.map((x) => {
              const steps = projectSteps(x, s, now)
              const done = steps.filter((t) => t.task.status === 'done').length
              return (
                <button key={x.id} className="crow" onClick={() => { onClose(); s.openGoal(x.id) }}>
                  <span className="grow"><span className="crow-t">{x.title.slice(g.name.length + 2)}</span><span className="crow-s">Готово у {done} из {steps.length}</span></span>
                </button>
              )
            })}
          </section>
        )}

        <button className="link muted" onClick={() => { s.deleteGroup(g.id); onClose() }}>Удалить группу (люди останутся)</button>
      </div>
    </Sheet>
  )
}
