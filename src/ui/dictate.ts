// Диктовка в любое поле: нажал микрофон — говоришь, текст появляется в поле.
// Телефон сам обрывает распознавание после паузы, поэтому тихо перезапускаем, пока человек не закончит.
import { useEffect, useRef, useState } from 'react'
import { hasSpeech, micDeniedText, recognition, type Recognition } from './Bar'
import { useStore } from '../store'

export function useDictation(onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false)
  const rec = useRef<Recognition | null>(null)
  const on = useRef(false)
  const base = useRef('')
  const done = useRef('')
  const cb = useRef(onText)
  cb.current = onText
  const supported = hasSpeech()
    || typeof window !== 'undefined' && !!(window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition

  const fin = useRef('')
  const join = (...xs: string[]) => xs.map((x) => x.trim()).filter(Boolean).join(' ')
  // again — перезапуск без нажатия: тот же объект, иначе iPhone снова спрашивает микрофон или отказывает
  const run = (again = false) => {
    const r = again && rec.current ? rec.current : recognition()
    if (!r) { on.current = false; setListening(false); return }
    rec.current = r
    fin.current = ''
    r.lang = 'ru-RU'; r.interimResults = true; r.continuous = true
    r.onresult = (e) => {
      let f = '', mid = ''
      for (let i = 0; i < e.results.length; i++) {
        const x = e.results[i]
        if (x.isFinal) f += x[0].transcript + ' '
        else mid += x[0].transcript + ' '
      }
      fin.current = f
      cb.current(join(base.current, done.current, f, mid), !mid.trim())
    }
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        stop()
        if (!again) useStore.getState().say(micDeniedText())
      }
    }
    r.onend = () => {
      done.current = join(done.current, fin.current)
      fin.current = ''
      if (on.current) window.setTimeout(() => { if (on.current) run(true) }, 150); else setListening(false)
    }
    try { r.start() } catch { if (again) stop() }
  }
  const start = (from = '') => {
    if (on.current) return
    base.current = from; done.current = ''
    on.current = true
    setListening(true)
    run()
  }
  const stop = () => {
    on.current = false
    const r = rec.current
    rec.current = null
    setListening(false)
    if (!r) return
    try { r.stop() } catch { /* уже остановлен */ }
  }
  useEffect(() => () => { on.current = false; try { rec.current?.abort?.() } catch { /* нет */ } }, [])
  return { listening, start, stop, supported }
}
