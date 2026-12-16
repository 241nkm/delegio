// Фото, видео и файлы на устройстве. В записях данных (localStorage) хранятся только ссылки и маленькие превью,
// сами файлы — в IndexedDB браузера: там места намного больше. Общий доступ для исполнителя появится с сервером.

import { useEffect, useState } from 'react'
import type { MediaRef } from '../types'
import { uid } from './format'

const DB = 'delegio-media'
const STORE = 'files'
/** Видео и файлы больше этого не берём: телефону тяжело, а поделиться пока нельзя. */
export const MAX_FILE = 60 * 1024 * 1024

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  return new Promise((ok, fail) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => ok(req.result)
    req.onerror = () => fail(req.error)
  })
}

export const putBlob = (id: string, b: Blob) => tx('readwrite', (s) => s.put(b, id))
export const getBlob = (id: string) => tx<Blob | undefined>('readonly', (s) => s.get(id))
export const dropBlob = (id: string) => tx('readwrite', (s) => s.delete(id))

/** Сжать картинку: длинная сторона не больше max, JPEG. Возвращает Blob. */
export async function shrink(file: Blob, max: number, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  c.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  bmp.close?.()
  return new Promise((ok) => c.toBlob((b) => ok(b ?? file), 'image/jpeg', quality))
}

export const toDataUrl = (b: Blob) => new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(b) })

/** Аватар или фото дела: квадратное превью 192 px в data URL (около 15 кБ). */
export async function avatarFrom(file: File): Promise<string> {
  return toDataUrl(await shrink(file, 192, 0.8))
}

/** Сохранить вложение: фото сжимаем до 1600 px, видео и файлы кладём как есть. */
export async function saveMedia(file: File): Promise<MediaRef> {
  const kind: MediaRef['kind'] = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'file'
  if (kind !== 'image' && file.size > MAX_FILE) throw new Error('too-big')
  const id = uid()
  const blob = kind === 'image' ? await shrink(file, 1600) : file
  await putBlob(id, blob)
  const thumb = kind === 'image' ? await toDataUrl(await shrink(file, 240, 0.7)) : undefined
  return { id, kind, name: file.name || (kind === 'image' ? 'Фото' : kind === 'video' ? 'Видео' : kind === 'audio' ? 'Голосовое' : 'Файл'), size: blob.size, at: new Date().toISOString(), thumb }
}

/** Ссылка на файл из IndexedDB для <img>/<video>; освобождается сама. */
export function useMediaUrl(id: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!id) return
    let u: string | null = null
    let live = true
    getBlob(id).then((b) => { if (b && live) { u = URL.createObjectURL(b); setUrl(u) } }).catch(() => {})
    return () => { live = false; if (u) URL.revokeObjectURL(u); setUrl(null) }
  }, [id])
  return url
}
