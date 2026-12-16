// Диктовка в любое поле: нажал микрофон — говоришь, текст появляется в поле.
// Телефон сам обрывает распознавание после паузы, поэтому тихо перезапускаем, пока человек не закончит.
import { useEffect, useRef, useState } from 'react'
import { recognition, type Recognition } from './Bar'

export function useDictation(onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false)
  const rec = useRef<Recognition | null>(null)
  const on = useRef(false)
  const base = useRef('')
  const done = useRef('')
  const cb = useRef(onText)
  cb.current = onText
  const supported = typeof window !== 'undefined' && !!(window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition
    || typeof window !== 'undefined' && !!(window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition

  const fin = useRef('')
  const join = (...xs: string[]) => xs.map((x) => x.trim()).filter(Boolean).join(' ')
  const run = () => {
    const r = recognition()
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
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') stop() }
    r.onend = () => {
      done.current = join(done.current, fin.current)
      fin.current = ''
      if (on.current) run(); else setListening(false)
    }
    try { r.start() } catch { /* уже идёт */ }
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
