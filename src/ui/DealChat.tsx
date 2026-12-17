// Чат в каждом деле: с исполнителем, со всеми участниками общего шага и с ассистентом.
// Нет исполнителя — это разговор с ассистентом по шагу. Есть — адресат переключается «Человеку / Ассистенту».
// Сверху закреплено решение, которое ждёт вас. Системные строки ассистента — серым по центру; заметки — карточкой.
// Файлы хранятся на устройстве (IndexedDB). Через бота уходят сами; без бота — «Поделиться» на телефоне или мессенджер с текстом.

import { Camera, File as FileIcon, Image as ImageIcon, MapPin, Mic, Play, Plus, Send, Sparkles, StickyNote } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { decideOf } from '../core/attention'
import { fileUrl } from '../core/server'
import { crewPeople, isTeam } from '../core/team'
import { getBlob, useMediaUrl } from '../lib/media'
import { firstName } from '../lib/format'
import { channelName, chatPersonOf, useStore } from '../store'
import type { MediaRef, Message } from '../types'
import { useDictation } from './dictate'
import { Mark, runAnswer } from './focus'
import { startAudio, type AudioRec } from './recorder'
import { Sheet } from './kit'
import { Face } from './Story'

/** Что из истории дела показывать в чате строкой ассистента. */
const SYSTEM = /напомнил|доставлено|отправлено через|прочитал|в работе|готово|принят|отбой|перен[её]с|взял/i

type Row = { kind: 'msg'; at: string; m: Message } | { kind: 'sys'; at: string; text: string }

const hm = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
function dayLabel(iso: string, now: Date) {
  const d = new Date(iso); const a = new Date(now); a.setHours(0, 0, 0, 0)
  const diff = Math.round((a.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5)
  return diff === 0 ? 'Сегодня' : diff === 1 ? 'Вчера' : `${d.getDate()} ${MONTHS[d.getMonth()]}`
}
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1e3))} КБ`)
const secs = (n?: number) => (n ? `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}` : '')

function Attach({ r }: { r: MediaRef }) {
  const url = useMediaUrl(r.kind === 'file' ? null : r.id)
  if (r.kind === 'image') return url ? <a href={url} target="_blank" rel="noreferrer"><img className="ch-img" src={url} alt={r.name} /></a> : r.thumb ? <img className="ch-img" src={r.thumb} alt={r.name} /> : null
  if (r.kind === 'video') return url ? <video className="ch-img" src={url} controls preload="metadata" /> : <span className="ch-file"><Play size={16} /> Видео {secs(r.duration)}</span>
  if (r.kind === 'audio') return url ? <audio className="ch-audio" src={url} controls preload="metadata" /> : <span className="ch-file"><Mic size={16} /> Голосовое {secs(r.duration)}</span>
  const ext = (r.name.split('.').pop() ?? '').slice(0, 4).toUpperCase()
  const open = async () => { const b = await getBlob(r.id); if (b) { const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000) } }
  return <button className="ch-file" onClick={open}><FileIcon size={16} /><span className="grow">{r.name}</span><small>{ext} · {size(r.size)}</small></button>
}

/** Файл общего шага, лежащий на сервере (пришёл от другого участника). */
function ServerFile({ id }: { id: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [type, setType] = useState('')
  useEffect(() => { let on = true; void fileUrl(id).then(async (u) => { if (!on || !u) return; setUrl(u); try { setType((await fetch(u).then((r) => r.blob())).type) } catch { /* */ } }); return () => { on = false } }, [id])
  if (!url) return <span className="ch-file"><FileIcon size={16} /> Файл загружается…</span>
  if (type.startsWith('image/')) return <a href={url} target="_blank" rel="noreferrer"><img className="ch-img" src={url} alt="Фото" /></a>
  if (type.startsWith('audio/')) return <audio className="ch-audio" src={url} controls preload="metadata" />
  return <a className="ch-file" href={url} download><FileIcon size={16} /><span className="grow">Файл</span></a>
}

export function DealChat({ taskId }: { taskId: string }) {
  const s = useStore()
  const t = s.tasks.find((x) => x.id === taskId)
  const p = chatPersonOf(s.people, t)
  const [text, setText] = useState('')
  const [menu, setMenu] = useState(false)
  const [theirs, setTheirs] = useState(false)
  const [toAi, setToAi] = useState(false)
  const [note, setNote] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rec, setRec] = useState<{ r: AudioRec; at: number } | null>(null)
  const pick = useRef<HTMLInputElement>(null)
  const cam = useRef<HTMLInputElement>(null)
  const any = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const press = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dict = useDictation((v) => setText(v))
  const close = () => s.openChat(null)
  const now = new Date()

  const rows = useMemo<Row[]>(() => {
    if (!t) return []
    const msgs: Row[] = s.messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled').map((m) => ({ kind: 'msg', at: m.at, m }))
    const sys: Row[] = (t.history ?? []).filter((h) => SYSTEM.test(h.text) && !/^Сообщение для/.test(h.text) && !/^[^:]{1,40}: «/.test(h.text)).map((h) => ({ kind: 'sys', at: h.at, text: h.text }))
    return [...msgs, ...sys].sort((a, b) => a.at.localeCompare(b.at))
  }, [t, s.messages])

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [rows.length])
  // Новые ответы, пока чат открыт, сразу прочитаны
  useEffect(() => {
    if (rows.some((r) => r.kind === 'msg' && r.m.from === 'them' && !r.m.seen)) s.openChat(taskId)
  }, [rows, taskId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!t) return null
  // Без исполнителя — чат с ассистентом по шагу
  const solo = !p
  const ai = solo || toAi
  const team = isTeam(t)
  const crewList = crewPeople(t, s.people)
  const name = p ? p.callName || firstName(p.name) : 'ассистенту'
  const authorName = (m: Message) => {
    const id = m.authorId ?? (m.from === 'them' ? m.personId : 'me')
    if (id === 'assistant') return 'Ассистент'
    if (id === 'me') return 'Вы'
    return s.people.find((x) => x.id === id)?.name.split(' ')[0] ?? ''
  }
  const fa = decideOf(t, s, now)

  const send = async (files: File[] = [], duration?: number) => {
    if (busy) return
    const body = text
    if (!body.trim() && !files.length) return
    setBusy(true)
    try {
      if (note) { s.addNote(t.id, body); setText(''); setNote(false); return }
      if (ai) { setText(''); await s.askAssistant(t.id, body); return }
      if (theirs) { await s.addTheirs(t.id, body, files); setText(''); setTheirs(false); return }
      const res = await s.sendInChat(t.id, body, files, duration)
      setText('')
      if (res.via !== 'manual' || !res.message) return
      // Без бота: на телефоне — «Поделиться» с файлами, иначе мессенджер с текстом, файлы скачиваются
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
      if (files.length && nav.canShare?.({ files })) {
        try {
          await nav.share({ files, text: body || undefined })
          useStore.setState((st) => ({ messages: st.messages.map((m) => (m.id === res.message!.id ? { ...m, handed: new Date().toISOString() } : m)) }))
          return
        } catch { /* отменили */ }
      }
      if (body.trim() || files.length) {
        if (files.length) for (const f of files) { const u = URL.createObjectURL(f); const a = document.createElement('a'); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000) }
        s.handOff(res.message.id)
      }
    } finally { setBusy(false) }
  }

  const onFiles = (list: FileList | null) => { setMenu(false); if (list?.length) void send([...list]) }
  const place = () => {
    setMenu(false)
    if (!navigator.geolocation) { s.say('Геолокация недоступна'); return }
    navigator.geolocation.getCurrentPosition(
      (pos) => setText((v) => `${v ? v + ' ' : ''}Я здесь: https://maps.google.com/?q=${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)}`),
      () => s.say('Не удалось узнать место'),
      { timeout: 10000 },
    )
  }
  // Микрофон: коротко — диктовка в поле, удержание — голосовое
  const micDown = () => {
    press.current = setTimeout(async () => {
      press.current = null
      const r = await startAudio()
      if (r) setRec({ r, at: Date.now() })
      else s.say('Голосовые на этом устройстве не записываются: продиктуйте текстом')
    }, 400)
  }
  const micUp = async () => {
    if (press.current) { clearTimeout(press.current); press.current = null; if (dict.listening) dict.stop(); else dict.start(text); return }
    if (!rec) return
    const blob = await rec.r.stop()
    const dur = Math.round((Date.now() - rec.at) / 1000)
    setRec(null)
    if (blob && dur >= 1) void send([new File([blob], 'Голосовое.' + (blob.type.includes('mp4') ? 'm4a' : 'webm'), { type: blob.type })], dur)
  }

  let lastDay = ''
  return (
    <Sheet tall onClose={close} title={undefined}>
      <div className="ch">
        <header className="ch-h">
          {p ? <Face p={p} size={36} /> : <span className="ch-ai"><Sparkles size={18} /></span>}
          <span className="grow"><b>{team ? `Вместе: ${crewList.map((x) => x.name.split(' ')[0]).join(', ')}` : p ? p.name : 'Ассистент'}</b>
            <small>{t.title}{p ? ` · ${t.share ? 'в приложении' : p.tgChat && s.settings.tgToken ? 'Telegram-бот' : channelName(p.channel)}` : ' · помогает по шагу'}</small></span>
          <button className="qbtn2" onClick={() => { close(); s.openTask(t.id) }}>Дело</button>
        </header>
        {fa?.mark && (
          <div className="ch-pin">
            <span className="grow small"><span className="muted">Ждёт вас · </span><Mark>{fa.mark}</Mark></span>
            {fa.answers?.[0] && <button className="qbtn" onClick={() => runAnswer(fa, fa.answers![0])}>{fa.answers[0].label}</button>}
          </div>
        )}
        <div className="ch-list" aria-live="polite">
          {!rows.length && <p className="ch-empty">{solo ? 'Спросите ассистента о шаге: что сделать первым, что написать, где найти. Он знает весь проект.' : team ? 'Общий чат шага: всё, что здесь пишут и присылают, видят все участники.' : `Здесь будет переписка с ${name} по этому делу: текст, фото, видео, файлы.`}</p>}
          {rows.map((r, i) => {
            const day = dayLabel(r.at, now)
            const sep = day !== lastDay ? <div className="ch-day" key={'d' + i}>{day}</div> : null
            lastDay = day
            if (r.kind === 'sys') return [sep, <div key={'s' + i} className="ch-sys">{r.text} · {hm(r.at)}</div>]
            const m = r.m
            if (m.kind === 'note') return [sep, (
              <div key={m.id} className="ch-note"><StickyNote size={14} /> <span className="grow">{m.text}</span><small>{hm(m.at)} · видите только вы</small></div>
            )]
            const bySelf = m.authorId ? m.authorId === 'me' : m.from === 'assistant'
            const isAi = m.authorId === 'assistant'
            const out = bySelf
            const state = out ? (!m.personId ? '' : m.sending ? 'отправляется' : m.via === 'bot' ? 'ушло через бота' : m.via === 'app' ? 'в приложении' : m.handed ? 'отправили вы' : 'не отправлено') : isAi ? '' : m.via === 'bot' ? 'Telegram' : m.via === 'app' ? '' : 'записано вами'
            const who = !out && (team || isAi) ? authorName(m) : ''
            return [sep, (
              <div key={m.id} className={`ch-msg ${out ? 'out' : 'in'}${isAi ? ' ai' : ''}${out && m.personId && !m.handed && m.via !== 'bot' && !m.sending ? ' draft' : ''}`}>
                {who && <div className="ch-who">{isAi && <Sparkles size={12} />} {who}</div>}
                {m.media?.map((x) => <Attach key={x.id} r={x} />)}
                {!m.media?.length && m.files?.map((id) => <ServerFile key={id} id={id} />)}
                {m.text && <div className="ch-b">{m.text}</div>}
                <div className="ch-src">{hm(m.at)}{state ? ` · ${state}` : ''}</div>
              </div>
            )]
          })}
          <div ref={end} />
        </div>
        {menu && (
          <div className="attach-menu">
            {!ai && <><button onClick={() => pick.current?.click()}><ImageIcon size={18} /> Фото или видео</button>
            <button onClick={() => cam.current?.click()}><Camera size={18} /> Снять сейчас</button>
            <button onClick={() => any.current?.click()}><FileIcon size={18} /> Файл</button>
            <button onClick={place}><MapPin size={18} /> Место</button></>}
            <button onClick={() => { setNote((v) => !v); setMenu(false) }}><StickyNote size={18} /> {note ? 'Писать сообщение' : 'Заметка для себя'}</button>
            {p && !team && !ai && <button onClick={() => { setTheirs((v) => !v); setMenu(false) }}>{theirs ? 'Писать от себя' : `Записать ответ ${name}`}</button>}
          </div>
        )}
        {p && !note && !theirs && (
          <div className="ch-to" role="radiogroup" aria-label="Кому">
            <button type="button" className={!toAi ? 'on' : ''} onClick={() => setToAi(false)}>{team ? 'Всем' : name}</button>
            <button type="button" className={toAi ? 'on' : ''} onClick={() => setToAi(true)}><Sparkles size={13} /> Ассистенту</button>
          </div>
        )}
        <form className="ch-in" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <button type="button" className="ch-ib" aria-label="Вложить" onClick={() => setMenu((v) => !v)}><Plus size={22} /></button>
          <input className="inp grow" value={rec ? 'Запись… отпустите, чтобы отправить' : text} readOnly={!!rec} onChange={(e) => setText(e.target.value)}
            placeholder={note ? 'Заметка — увидите только вы' : theirs ? `Что ответил(а) ${name}` : ai ? 'Спросить ассистента…' : team ? 'Сообщение всем…' : `Сообщение ${name}…`} enterKeyHint="send" aria-label="Сообщение" />
          {text.trim() ? (
            <button type="submit" className="ch-ib send" aria-label="Отправить" disabled={busy}><Send size={20} /></button>
          ) : (
            <button type="button" className={`ch-ib${dict.listening || rec ? ' on' : ''}`} aria-label="Коротко — диктовка, удерживать — голосовое"
              onPointerDown={micDown} onPointerUp={() => void micUp()} onPointerLeave={() => { if (rec) void micUp() }}><Mic size={20} /></button>
          )}
        </form>
        <input ref={pick} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
        <input ref={cam} type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
        <input ref={any} type="file" accept="*/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
      </div>
    </Sheet>
  )
}
