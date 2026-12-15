// Установка на телефон: приложение открывается с иконки на экране, без адресной строки, и работает без сети.
// Android и Chrome дают кнопку «Установить», на iPhone ставится через «Поделиться» → «На экран Домой».

import { Share, X } from 'lucide-react'
import { useEffect, useState } from 'react'

interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: InstallEvent | null = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallEvent
    listeners.forEach((f) => f())
  })
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()) })
}

const HIDE_KEY = 'delegio:install-hidden'

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
}
function isIOS(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}
function isPhone(): boolean {
  return isIOS() || /Android/.test(navigator.userAgent)
}

export function InstallCard() {
  const [, force] = useState(0)
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE_KEY) === '1' } catch { return false } })
  useEffect(() => {
    const f = () => force((n) => n + 1)
    listeners.add(f)
    return () => { listeners.delete(f) }
  }, [])
  if (hidden || isStandalone()) return null
  const ios = isIOS()
  if (!deferred && !ios && !isPhone()) return null

  const hide = () => {
    setHidden(true)
    try { localStorage.setItem(HIDE_KEY, '1') } catch { /* без хранилища просто скрываем */ }
  }
  const install = async () => {
    if (!deferred) return
    await deferred.prompt()
    const res = await deferred.userChoice
    if (res.outcome === 'accepted') hide()
    deferred = null
  }

  return (
    <div className="install">
      <div className="grow">
        <b>Поставьте на экран телефона</b>
        {ios ? (
          <span>Нажмите <Share size={15} style={{ verticalAlign: '-2px' }} aria-label="Поделиться" /> внизу Safari, затем «На экран „Домой“». Откроется как приложение, с иконкой и без адресной строки.</span>
        ) : deferred ? (
          <span>Откроется как приложение: с иконкой, на весь экран и без интернета.</span>
        ) : (
          <span>В меню браузера (⋮) выберите «Установить приложение» или «Добавить на главный экран».</span>
        )}
      </div>
      {deferred && <button className="btn dark" onClick={install}>Установить</button>}
      <button className="icon-btn" aria-label="Скрыть" onClick={hide}><X size={18} /></button>
    </div>
  )
}
