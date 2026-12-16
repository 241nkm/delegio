// «Расскажите о человеке»: голосом или текстом, как угодно. Ассистент сам раскладывает по полям
// (ai/person.ts), показывает, как понял, и кнопками спрашивает только то, чего не хватает.

import { Camera, Mic, Plus, Square, UserPlus } from 'lucide-react'
import { PhotoPick } from './Media'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { missingOf, readPerson, ROLE_WHEEL } from '../ai/person'
import { fmtDate } from '../lib/format'
import { useStore } from '../store'
import type { Channel, Person } from '../types'
import { recognition, type Recognition } from './Bar'
import { Sheet } from './kit'

const CHANNELS: [Channel, string][] = [['telegram', 'Telegram'], ['whatsapp', 'WhatsApp'], ['email', 'Почта']]
const EXAMPLE = 'Например: «Ахмет, мой менеджер по продажам, сильный в переговорах, WhatsApp +90 555 123 45 67, на вы»'

export function PersonIntake({ onClose, voice }: { onClose: () => void; voice?: boolean }) {
  const s = useStore()
  const [text, setText] = useState('')
  const [listening, setListening] = useState(false)
  const rec = useRef<Recognition | null>(null)
  const said = useRef('')
  // Ответы на уточнения кнопками важнее того, что понято из речи
  const [fix, setFix] = useState<{ name?: string; role?: string; channel?: Channel | 'none'; contact?: string; groupId?: string; formal?: boolean; photo?: string; login?: string }>({})
  const done = useRef(false)
  const read = useMemo(() => readPerson(text), [text])
  const groupByName = (n?: string) => s.groups.find((g) => g.name.toLowerCase() === n?.toLowerCase())
  const name = fix.name ?? read.name ?? ''
  const channel = fix.channel ?? read.channel
  const contact = fix.contact ?? read.contact ?? ''
  const groupId = fix.groupId ?? groupByName(read.group)?.id
  const formal = fix.formal ?? read.formal
  const miss = missingOf({ ...read, name: name || undefined, contact: contact || (channel === 'none' ? '-' : undefined), group: groupId ? 'Дом' : undefined, formal })

  const stop = () => { const r = rec.current; rec.current = null; try { r?.stop() } catch { /* уже остановлен */ } setListening(false) }
  useEffect(() => () => { try { rec.current?.abort?.() } catch { /* закрыто */ } }, [])
  const mic = () => {
    if (listening) { stop(); return }
    const r = recognition()
    if (!r) { s.say('В этом браузере нет голосового ввода. Напишите текстом'); return }
    rec.current = r
    r.lang = 'ru-RU'
    r.interimResults = true
    r.continuous = true
    said.current = text ? text.trim() + ' ' : ''
    r.onresult = (e) => {
      let all = ''
      for (let i = 0; i < e.results.length; i++) all += e.results[i][0].transcript
      setText((said.current + all).trim())
    }
    r.onerror = (e) => { stop(); if (e.error !== 'aborted') s.say(e.error === 'not-allowed' ? 'Нет доступа к микрофону. Разрешите его или напишите текстом' : 'Не расслышал. Повторите или напишите') }
    r.onend = () => { rec.current = null; setListening(false) }
    r.start()
    setListening(true)
  }
  // Открыли кнопкой микрофона — сразу слушаем
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (voice) mic() }, [])

  // «Понял так» появляется не на первой букве, а когда человек сделал паузу, и потом не исчезает:
  // иначе под полем внезапно вырастал большой блок, и на iPhone поле уезжало из вида.
  const [shown, setShown] = useState(false)
  const typed = text.trim().length > 1 || name.trim().length > 0
  useEffect(() => {
    if (shown || !typed) return
    const id = setTimeout(() => setShown(true), 450)
    return () => clearTimeout(id)
  }, [typed, shown])

  const role = fix.role ?? read.role ?? ''
  /** Сохранить человека; then — что сделать после (поручить дело). Закрытие с именем тоже сохраняет. */
  const save = (then?: (p: Person) => void) => {
    if (!name.trim() || done.current) return
    done.current = true
    stop()
    const g = s.groups.find((x) => x.id === groupId)
    const home = s.spaces.find((x) => x.type === 'family')?.id
    const work = s.spaces.find((x) => x.type === 'company')?.id
    const spaceId = (g?.name === 'Дом' || g?.name === 'Друзья' ? home : work) ?? s.ui.spaceId
    if (!s.roomForPerson()) return
    const patch: Partial<Person> & { name: string } = {
      name: name.trim(), role, spaceId,
      ...(fix.photo ? { photo: fix.photo } : {}),
      ...(fix.login ? { login: fix.login } : {}), formal: formal ?? true,
      skills: read.skills, facts: read.facts,
      ...(channel && channel !== 'none' ? { channel } : {}),
      ...(contact && channel !== 'none' ? { contact } : {}),
      ...(read.callName ? { callName: read.callName } : {}),
      ...(read.birthday ? { birthday: read.birthday } : {}),
    }
    const p = s.addPerson(patch)
    if (g) s.toggleMember(g.id, p.id)
    s.say(`Добавил: ${p.name}${g ? ` · ${g.name}` : ''}`)
    onClose()
    then?.(p)
  }
  const close = () => { stop(); if (name.trim()) save(); else onClose() }

  const bdText = read.birthday ? fmtDate(`2000-${read.birthday}T12:00:00`).replace(/\s*2000.*$/, '') : ''
  const rows: [string, string | undefined][] = [
    ['Называть', read.callName],
    ['День рождения', bdText || undefined],
    ['Умеет', read.skills.join(', ') || undefined],
    ['Помнить', read.facts.join('; ') || undefined],
  ]

  return createPortal(
    <Sheet title="Новый человек" onClose={close} tall>
      <div className="intake">
        <div className="ik-head">
          <PhotoPick className="pphoto" label="Добавить фото" onPick={(url) => setFix({ ...fix, photo: url })}>
            {fix.photo ? <img src={fix.photo} alt="" /> : <span className="pphoto-ini ik-noph"><Camera size={26} /></span>}
            <span className="pphoto-cam"><Plus size={14} /></span>
          </PhotoPick>
          <input className={`inp ik-name ${miss.includes('name') && text.trim() ? 'need' : ''}`} value={name} onChange={(e) => setFix({ ...fix, name: e.target.value })} placeholder="Имя" aria-label="Имя" />
        </div>
        <div className={`ik-say ${listening ? 'live' : ''}`}>
          <textarea className="ik-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Расскажите о человеке как угодно: кто он, как с ним связаться, что умеет…" aria-label="Рассказ о человеке" rows={3} />
          <button className={`ik-mic ${listening ? 'live' : ''}`} onClick={mic} aria-label={listening ? 'Остановить запись' : 'Рассказать голосом'}>
            {listening ? <Square size={20} fill="currentColor" /> : <Mic size={24} />}
          </button>
        </div>
        {!text && <p className="fhint">{EXAMPLE}</p>}
        {listening && <p className="fhint">Слушаю. Говорите сколько угодно, потом нажмите на квадрат.</p>}

        {shown && (
          <>
            <h3 className="slabel">Понял так</h3>
            <div className="ik-card">
              <div className="ik-row col">
                <span>Кто это</span>
                <RoleWheel value={role} onChange={(v) => setFix({ ...fix, role: v })} />
              </div>
              {rows.filter(([, v]) => v).map(([k, v]) => (
                <div className="ik-row" key={k}><span>{k}</span><b>{v}</b></div>
              ))}

              <div className={`ik-row col ${miss.includes('group') ? 'need' : ''}`}>
                <span>Группа{miss.includes('group') ? ' — куда занести?' : ''}</span>
                <div className="gex">
                  {s.groups.map((g) => <button key={g.id} className={`pill ${groupId === g.id ? 'on' : ''}`} aria-pressed={groupId === g.id} onClick={() => setFix({ ...fix, groupId: g.id, formal: fix.formal ?? (g.name === 'Офис' ? undefined : false) })}>{g.name}</button>)}
                </div>
              </div>

              <div className={`ik-row col ${miss.includes('contact') ? 'need' : ''}`}>
                <span>{miss.includes('contact') ? 'Куда писать?' : 'Связь'}</span>
                <div className="gex">
                  {CHANNELS.map(([c, l]) => <button key={c} className={`pill ${channel === c ? 'on' : ''}`} aria-pressed={channel === c} onClick={() => setFix({ ...fix, channel: c })}>{l}</button>)}
                  <button className={`pill ${channel === 'none' ? 'on' : ''}`} onClick={() => setFix({ ...fix, channel: 'none' })}>Скажу лично</button>
                </div>
                {channel && channel !== 'none' && (
                  <input className="inp" value={contact} onChange={(e) => setFix({ ...fix, contact: e.target.value })} inputMode={channel === 'email' ? 'email' : channel === 'telegram' ? 'text' : 'tel'}
                    placeholder={channel === 'telegram' ? '@ник или номер' : channel === 'email' ? 'адрес почты' : 'номер телефона'} aria-label="Контакт" />
                )}
              </div>

              <div className={`ik-row col ${miss.includes('formal') ? 'need' : ''}`}>
                <span>{miss.includes('formal') ? 'Как обращаться в сообщениях?' : 'Обращение'}</span>
                <div className="gex">
                  <button className={`pill ${formal === false ? 'on' : ''}`} onClick={() => setFix({ ...fix, formal: false })}>На «ты»</button>
                  <button className={`pill ${formal === true ? 'on' : ''}`} onClick={() => setFix({ ...fix, formal: true })}>На «вы»</button>
                </div>
              </div>
              <div className="ik-row col">
                <span>Логин в приложении</span>
                <input className="inp" value={fix.login ?? ''} onChange={(e) => setFix({ ...fix, login: e.target.value.replace(/^@/, '').trim() })} placeholder="если у него уже есть приложение" autoCapitalize="off" autoCorrect="off" aria-label="Логин в приложении" />
                <span className="tiny muted">Пришлём приглашение, когда заработает связь приложений.</span>
              </div>
            </div>
            {miss.length > 0 && miss[0] !== 'name' && <p className="fhint">Можно добавить и так — недостающее спрошу, когда понадобится.</p>}
          </>
        )}
        {name.trim() && (
          <div className="ik-foot">
            <button className="btn big ik-save" onClick={() => save((p) => s.prefill(`${p.name.split(' ')[0]}, `))}>Поручить дело</button>
            <button className="link muted" onClick={() => save()}>Готово, поручу позже</button>
          </div>
        )}
      </div>
    </Sheet>,
    document.body,
  )
}

/** «Кто это»: на телефоне выбор крутится колесом (обычный select), последний пункт — написать своё. */
export function RoleWheel({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) {
  const known = ROLE_WHEEL.some(([, xs]) => xs.includes(value.toLowerCase()))
  const [own, setOwn] = useState(!!value && !known)
  if (own) return (
    <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <input id={id} className="inp grow" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Сестра, риелтор" autoFocus={!value} />
      <button className="btn line" onClick={() => { setOwn(false); if (!known) onChange('') }}>Список</button>
    </div>
  )
  return (
    <select id={id} className="inp" value={known ? value.toLowerCase() : ''} onChange={(e) => { if (e.target.value === '__own') { setOwn(true); onChange('') } else onChange(e.target.value) }}>
      <option value="">Выбрать…</option>
      {ROLE_WHEEL.map(([g, xs]) => <optgroup key={g} label={g}>{xs.map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</optgroup>)}
      <option value="__own">Другое — написать…</option>
    </select>
  )
}

/** «Добавить человека» и рядом микрофон: рассказать голосом. */
export function AddPerson() {
  const [open, setOpen] = useState<null | 'type' | 'voice'>(null)
  return (
    <>
      <div className="addp">
        <button className="btn big ik-open" onClick={() => setOpen('type')}><UserPlus size={20} /> Добавить человека</button>
        <button className="addp-mic" onClick={() => setOpen('voice')} aria-label="Добавить человека голосом"><Mic size={22} /></button>
      </div>
      {open && <PersonIntake voice={open === 'voice'} onClose={() => setOpen(null)} />}
    </>
  )
}
