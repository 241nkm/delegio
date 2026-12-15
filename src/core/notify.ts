// Оповещения браузера: когда в каком-то кольце появляется знак, приложение показывает уведомление.
// Работает, пока вкладка или установленное приложение открыты: сервера у этой версии нет.

import type { RingInfo } from './rings'

const seen = new Set<string>()
let primed = false

export const canNotify = (): boolean => typeof Notification !== 'undefined'
export const notifyState = (): 'granted' | 'denied' | 'default' | 'none' => (canNotify() ? Notification.permission : 'none')

/** Ключи колец со знаком: новое появление ключа — повод для оповещения. */
export function flagged(rings: RingInfo[]): string[] {
  return rings.filter((r) => r.flag !== 'none').map((r) => `${r.id}:${r.flag}:${r.why}`)
}

/** Что из нынешних знаков новое. Первый вызов только запоминает картину: при открытии не шумим. */
export function freshFlags(rings: RingInfo[]): RingInfo[] {
  const now = rings.filter((r) => r.flag !== 'none')
  const fresh = primed ? now.filter((r) => !seen.has(`${r.id}:${r.flag}:${r.why}`)) : []
  primed = true
  seen.clear()
  for (const k of flagged(rings)) seen.add(k)
  return fresh
}

export function notify(r: RingInfo) {
  if (notifyState() !== 'granted') return
  try {
    const n = new Notification(r.flag === 'you' ? `Ваш ход: ${r.title}` : `Застряло: ${r.title}`, { body: r.why, tag: r.id })
    n.onclick = () => { window.focus(); n.close() }
  } catch {
    /* на некоторых телефонах оповещения доступны только установленному приложению */
  }
}
