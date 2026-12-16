// Голосовой ввод: системное распознавание iOS/Android на русском, промежуточный текст сразу в строку.
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { useCallback, useRef, useState } from 'react'

/** Кто сейчас слушает: распознавание одно на всё приложение, а хуков несколько (окно ввода, ответ на вопрос плана). */
let owner = 0
let seq = 0

export function useVoice(onText: (text: string, final: boolean) => void) {
  const [me] = useState(() => ++seq)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cb = useRef(onText)
  cb.current = onText

  useSpeechRecognitionEvent('start', () => { if (owner === me) setListening(true) })
  useSpeechRecognitionEvent('end', () => setListening(false))
  useSpeechRecognitionEvent('result', (e) => {
    if (owner !== me) return
    const text = e.results[0]?.transcript ?? ''
    if (text) cb.current(text, e.isFinal)
  })
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false)
    if (owner !== me) return
    if (e.error === 'no-speech' || e.error === 'aborted') return
    setError(e.error === 'not-allowed' ? 'Нет доступа к микрофону. Разрешите его в Настройках iPhone' : 'Не расслышал. Скажите ещё раз или наберите текстом')
  })

  const start = useCallback(async () => {
    setError(null)
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) { setError('Голосовой ввод недоступен. Наберите текстом'); return }
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (!perm.granted) { setError('Нет доступа к микрофону. Разрешите его в Настройках iPhone'); return }
      owner = me
      ExpoSpeechRecognitionModule.start({ lang: 'ru-RU', interimResults: true, continuous: false, addsPunctuation: true })
    } catch {
      setError('Голосовой ввод недоступен. Наберите текстом')
    }
  }, [me])
  const stop = useCallback(() => {
    if (owner !== me) return
    try { ExpoSpeechRecognitionModule.stop() } catch { /* уже остановлено */ }
  }, [me])
  return { listening, error, start, stop }
}
