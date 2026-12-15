// Фото человека и дела, вложения по делу (фото, видео, файлы). Файлы хранятся на устройстве (lib/media.ts).

import { Camera, FileText, Play, Plus, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { avatarFrom, dropBlob, saveMedia, useMediaUrl } from '../lib/media'
import { useStore } from '../store'
import type { MediaRef, Task } from '../types'

/** Кнопка «выбрать фото»: камера или галерея, результат — маленький data URL. */
export function PhotoPick({ onPick, children, className = '', label }: { onPick: (url: string) => void; children: React.ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.click()} aria-label={label}>{children}</button>
      <input ref={ref} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (!f) return
        try { onPick(await avatarFrom(f)) } catch { useStore.getState().say('Не получилось открыть фото') }
      }} />
    </>
  )
}

const sizeOf = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} кБ`)

/** Фото, видео и файлы по делу: сетка превью и кнопка «Добавить». */
export function MediaSection({ task }: { task: Task }) {
  const s = useStore()
  const ref = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState<MediaRef | null>(null)
  const [busy, setBusy] = useState(false)
  const list = task.media ?? []
  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const out: MediaRef[] = []
    for (const f of Array.from(files).slice(0, 10)) {
      try { out.push(await saveMedia(f)) } catch (e) { s.say((e as Error).message === 'too-big' ? `«${f.name}» больше 60 МБ — пока не помещается` : `Не получилось сохранить «${f.name}»`) }
    }
    setBusy(false)
    if (!out.length) return
    const fresh = useStore.getState().tasks.find((x) => x.id === task.id)
    s.updateTask(task.id, { media: [...(fresh?.media ?? []), ...out] }, out.length === 1 ? `Добавлено: ${out[0].kind === 'image' ? 'фото' : out[0].kind === 'video' ? 'видео' : out[0].name}` : `Добавлено файлов: ${out.length}`)
  }
  return (
    <section>
      <h3 className="slabel">Фото и файлы{list.length ? ` · ${list.length}` : ''}</h3>
      <div className="mgrid">
        {list.map((m) => (
          <button key={m.id} className={`mthumb ${m.kind}`} onClick={() => setOpen(m)} aria-label={`Открыть: ${m.name}`}>
            {m.thumb ? <img src={m.thumb} alt="" /> : m.kind === 'video' ? <Play size={26} /> : <FileText size={24} />}
            {m.kind === 'video' && m.thumb && <span className="mplay"><Play size={16} fill="#FFF" /></span>}
            {m.kind !== 'image' && <span className="mname">{m.name}</span>}
          </button>
        ))}
        <button className="mthumb add" onClick={() => ref.current?.click()} disabled={busy} aria-label="Добавить фото, видео или файл">
          {busy ? <span className="spin" /> : list.length ? <Plus size={26} /> : <Camera size={26} />}
          <span className="mname">{busy ? 'Сохраняю…' : 'Добавить'}</span>
        </button>
      </div>
      {!list.length && <p className="fhint">Сфотографируйте, что нужно: куртку в магазине, чек, документ. Файлы хранятся на этом телефоне.</p>}
      <input ref={ref} type="file" accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt" multiple hidden onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
      {open && <Viewer m={open} onClose={() => setOpen(null)} onDelete={() => {
        void dropBlob(open.id).catch(() => {})
        s.updateTask(task.id, { media: (useStore.getState().tasks.find((x) => x.id === task.id)?.media ?? []).filter((x) => x.id !== open.id) }, 'Файл удалён')
        setOpen(null)
      }} />}
    </section>
  )
}

function Viewer({ m, onClose, onDelete }: { m: MediaRef; onClose: () => void; onDelete: () => void }) {
  const url = useMediaUrl(m.id)
  return createPortal(
    <div className="mview" role="dialog" aria-label={m.name} onClick={onClose}>
      <div className="mview-top" onClick={(e) => e.stopPropagation()}>
        <span>{m.name} · {sizeOf(m.size)}</span>
        <button className="mview-btn" onClick={onDelete} aria-label="Удалить"><Trash2 size={20} /></button>
        <button className="mview-btn" onClick={onClose} aria-label="Закрыть"><X size={22} /></button>
      </div>
      <div className="mview-body" onClick={(e) => e.stopPropagation()}>
        {!url ? <span className="spin" /> : m.kind === 'image' ? <img src={url} alt={m.name} /> : m.kind === 'video' ? <video src={url} controls playsInline autoPlay /> : <a className="btn white big" href={url} download={m.name}>Открыть «{m.name}»</a>}
      </div>
    </div>,
    document.body,
  )
}
