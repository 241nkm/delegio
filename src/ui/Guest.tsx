// Страница участника без приложения: открывается по личной ссылке #/s/<токен>.
// Видно шаг, кто поручил, что нужно от человека; можно написать и прислать фото или файл. Без аккаунта и установки.

import { useEffect, useRef, useState } from 'react'
import { API } from '../core/server'

interface View { title: string; name: string; owner: string; need: { id: string; what: string; status: string }[]; messages: { id: string; by: string; text: string; at: number; files?: string[] }[] }

const hm = (ms: number) => new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function Guest({ token }: { token: string }) {
  const base = `${API}/v1/guest/${token}`
  const [v, setV] = useState<View | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const load = async () => {
    try {
      const r = await fetch(base)
      if (!r.ok) { setErr(r.status === 404 || r.status === 410 ? 'Ссылка устарела. Попросите прислать новую.' : 'Не получилось открыть. Попробуйте позже.'); return }
      setV(await r.json())
    } catch { setErr('Нет связи. Проверьте интернет.') }
  }
  useEffect(() => { void load(); const id = setInterval(() => void load(), 20000); return () => clearInterval(id) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (files: File[] = []) => {
    if (busy || (!text.trim() && !files.length)) return
    setBusy(true)
    try {
      const ids: string[] = []
      for (const f of files) {
        const r = await fetch(`${base}/files`, { method: 'POST', headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name) }, body: f })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) { setErr(r.status === 413 ? `«${f.name}» больше 1,5 МБ` : 'Файл не отправился'); continue }
        ids.push(d.id)
      }
      if (!text.trim() && !ids.length) return
      const r = await fetch(`${base}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: text.trim(), files: ids }) })
      if (r.ok) { setText(''); setErr(null); await load() } else setErr('Не отправилось. Попробуйте ещё раз.')
    } catch { setErr('Нет связи. Проверьте интернет.') } finally { setBusy(false) }
  }

  if (err && !v) return <main className="guest"><p className="note warn">{err}</p></main>
  if (!v) return <main className="guest"><p className="muted">Открываю…</p></main>
  return (
    <main className="guest stack" style={{ gap: 14 }}>
      <p className="small muted">{v.owner} просит вас помочь</p>
      <h1 style={{ margin: 0, fontSize: 24, lineHeight: 1.25 }}>{v.title}</h1>
      {v.need.length > 0 && (
        <div className="card pad stack" style={{ gap: 6 }}>
          <b>Что нужно от вас</b>
          {v.need.map((n) => <span key={n.id} className={n.status === 'got' ? 'strike muted' : ''}>{n.status === 'got' ? '✓ ' : '○ '}{n.what}</span>)}
        </div>
      )}
      <div className="stack" style={{ gap: 8 }}>
        {v.messages.map((m) => (
          <div key={m.id} className="card pad" style={{ padding: '8px 12px' }}>
            <div className="tiny muted">{m.by} · {hm(m.at)}</div>
            {m.text && <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>}
            {m.files?.map((f) => <a key={f} className="small" href={`${base}/files/${f}`} target="_blank" rel="noreferrer">📎 Файл</a>)}
          </div>
        ))}
      </div>
      <form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void send() }}>
        <textarea className="inp" value={text} onChange={(e) => setText(e.target.value)} placeholder="Написать…" style={{ minHeight: 70 }} />
        <div className="row">
          <button className="btn dark" type="submit" disabled={busy || !text.trim()}>Отправить</button>
          <button className="btn line" type="button" disabled={busy} onClick={() => file.current?.click()}>Прислать фото или файл</button>
        </div>
        <input ref={file} type="file" accept="image/*,application/pdf,*/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; if (l.length) void send(l) }} />
      </form>
      {err && <p className="note warn">{err}</p>}
      <p className="tiny muted">Это личная ссылка: не пересылайте её другим. Сделано в AI Assist.</p>
    </main>
  )
}
