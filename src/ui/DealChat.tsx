// Чат с исполнителем по одному делу: текст, фото, видео, файлы, голосовые и место.
// Сверху закреплено решение, которое ждёт вас. Системные строки ассистента — серым по центру.
// Файлы хранятся на устройстве (IndexedDB). Через бота уходят сами; без бота — «Поделиться» на телефоне или мессенджер с текстом.

import { Camera, File as FileIcon, Image as ImageIcon, MapPin, Mic, Play, Plus, Send } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { decideOf } from '../core/attention'
import { getBlob, useMediaUrl } from '../lib/media'
import { firstName } from '../lib/format'
import { channelName, useStore } from '../store'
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

export function DealChat({ taskId }: { taskId: string }) {
  const s = useStore()
  const t = s.tasks.find((x) => x.id === taskId)
  const p = t ? s.people.find((x) => x.id === t.assigneeId) : undefined
  const [text, setText] = useState('')
  const [menu, setMenu] = useState(false)
  const [theirs, setTheirs] = useState(false)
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
    const sys: Row[] = (t.history ?? []).filter((h) => SYSTEM.test(h.text) && !/^Сообщение для/.test(h.text)).map((h) => ({ kind: 'sys', at: h.at, text: h.text }))
    return [...msgs, ...sys].sort((a, b) => a.at.localeCompare(b.at))
  }, [t, s.messages])

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [rows.length])
  // Новые ответы, пока чат открыт, сразу прочитаны
  useEffect(() => {
    if (rows.some((r) => r.kind === 'msg' && r.m.from === 'them' && !r.m.seen)) s.openChat(taskId)
  }, [rows, taskId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!t || !p) return null
  const name = p.callName || firstName(p.name)
  const fa = decideOf(t, s, now)

  const send = async (files: File[] = [], duration?: number) => {
    if (busy) return
    const body = text
    if (!body.trim() && !files.length) return
    setBusy(true)
    try {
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
          <Face p={p} size={36} />
          <span className="grow"><b>{p.name}</b><small>{t.title} · {p.tgChat && s.settings.tgToken ? 'Telegram-бот' : channelName(p.channel)}</small></span>
          <button className="qbtn2" onClick={() => { close(); s.openTask(t.id) }}>Дело</button>
        </header>
        {fa?.mark && (
          <div className="ch-pin">
            <span className="grow small"><span className="muted">Ждёт вас · </span><Mark>{fa.mark}</Mark></span>
            {fa.answers?.[0] && <button className="qbtn" onClick={() => runAnswer(fa, fa.answers![0])}>{fa.answers[0].label}</button>}
          </div>
        )}
        <div className="ch-list" aria-live="polite">
          {!rows.length && <p className="ch-empty">Здесь будет переписка с {name} по этому делу: текст, фото, видео, файлы.</p>}
          {rows.map((r, i) => {
            const day = dayLabel(r.at, now)
            const sep = day !== lastDay ? <div className="ch-day" key={'d' + i}>{day}</div> : null
            lastDay = day
            if (r.kind === 'sys') return [sep, <div key={'s' + i} className="ch-sys">Ассистент: {r.text.charAt(0).toLowerCase() + r.text.slice(1)} · {hm(r.at)}</div>]
            const m = r.m
            const out = m.from === 'assistant'
            const state = out ? (m.sending ? 'отправляется' : m.via === 'bot' ? 'ушло через бота' : m.handed ? 'отправили вы' : 'не отправлено') : m.via === 'bot' ? 'Telegram' : 'записано вами'
            return [sep, (
              <div key={m.id} className={`ch-msg ${out ? 'out' : 'in'}${out && !m.handed && m.via !== 'bot' && !m.sending ? ' draft' : ''}`}>
                {m.media?.map((x) => <Attach key={x.id} r={x} />)}
                {m.text && <div className="ch-b">{m.text}</div>}
                <div className="ch-src">{hm(m.at)} · {state}</div>
              </div>
            )]
          })}
          <div ref={end} />
        </div>
        {menu && (
          <div className="attach-menu">
            <button onClick={() => pick.current?.click()}><ImageIcon size={18} /> Фото или видео</button>
            <button onClick={() => cam.current?.click()}><Camera size={18} /> Снять сейчас</button>
            <button onClick={() => any.current?.click()}><FileIcon size={18} /> Файл</button>
            <button onClick={place}><MapPin size={18} /> Место</button>
            <button onClick={() => { setTheirs((v) => !v); setMenu(false) }}>{theirs ? 'Писать от себя' : `Записать ответ ${name}`}</button>
          </div>
        )}
        <form className="ch-in" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <button type="button" className="ch-ib" aria-label="Вложить" onClick={() => setMenu((v) => !v)}><Plus size={22} /></button>
          <input className="inp grow" value={rec ? 'Запись… отпустите, чтобы отправить' : text} readOnly={!!rec} onChange={(e) => setText(e.target.value)}
            placeholder={theirs ? `Что ответил(а) ${name}` : `Сообщение ${name}…`} enterKeyHint="send" aria-label="Сообщение" />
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
