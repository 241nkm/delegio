// Голосовой ввод: системное распознавание iOS/Android на русском, промежуточный текст сразу в строку.
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { useCallback, useRef, useState } from 'react'

/** Кто сейчас слушает: распознавание одно на всё приложение, а хуков несколько (окно ввода, ответ на вопрос плана). */
let owner = 0
let seq = 0

const join = (a: string, b: string) => [a.trim(), b.trim()].filter(Boolean).join(' ')

/** long: диктовка без обрыва на паузе. iOS сам завершает сеанс (пауза, ~1 минута) — тогда тихо продолжаем
 *  новым сеансом и приклеиваем текст к уже сказанному, пока человек не нажмёт «стоп». Так влезает и 1000 слов. */
export function useVoice(onText: (text: string, final: boolean) => void, opts: { long?: boolean } = {}) {
  const [me] = useState(() => ++seq)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cb = useRef(onText)
  cb.current = onText
  const long = !!opts.long
  const want = useRef(false) // человек ещё не нажал «стоп»
  const base = useRef('') // сказанное в прошлых сеансах (и набранное до диктовки)
  const last = useRef('') // текст текущего сеанса
  const empty = useRef(0) // сеансы подряд без слов: после двух перестаём слушать

  const begin = () => ExpoSpeechRecognitionModule.start({ lang: 'ru-RU', interimResults: true, continuous: long, addsPunctuation: true })

  useSpeechRecognitionEvent('start', () => { if (owner === me) setListening(true) })
  useSpeechRecognitionEvent('end', () => {
    if (owner === me && long && want.current) {
      if (last.current) { base.current = join(base.current, last.current); last.current = ''; empty.current = 0 } else empty.current++
      if (empty.current < 2) { try { begin(); return } catch { /* не удалось продолжить */ } }
    }
    want.current = false
    setListening(false)
  })
  useSpeechRecognitionEvent('result', (e) => {
    if (owner !== me) return
    const text = e.results[0]?.transcript ?? ''
    if (!text) return
    last.current = text
    cb.current(long ? join(base.current, text) : text, e.isFinal)
  })
  useSpeechRecognitionEvent('error', (e) => {
    if (owner !== me) { setListening(false); return }
    if (e.error === 'no-speech' || e.error === 'aborted') { if (!(long && want.current)) setListening(false); return }
    want.current = false
    setListening(false)
    setError(e.error === 'not-allowed' ? 'Нет доступа к микрофону. Разрешите его в Настройках iPhone' : 'Не расслышал. Скажите ещё раз или наберите текстом')
  })

  const start = useCallback(async (before = '') => {
    setError(null)
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) { setError('Голосовой ввод недоступен. Наберите текстом'); return }
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (!perm.granted) { setError('Нет доступа к микрофону. Разрешите его в Настройках iPhone'); return }
      owner = me
      want.current = true; base.current = long ? before : ''; last.current = ''; empty.current = 0
      begin()
    } catch {
      setError('Голосовой ввод недоступен. Наберите текстом')
    }
  }, [me, long])
  const stop = useCallback(() => {
    if (owner !== me) return
    want.current = false
    try { ExpoSpeechRecognitionModule.stop() } catch { /* уже остановлено */ }
  }, [me])
  return { listening, error, start, stop }
}
