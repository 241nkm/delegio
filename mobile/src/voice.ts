// Голосовой ввод: системное распознавание iOS/Android на русском, промежуточный текст сразу в строку.
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { useCallback, useRef, useState } from 'react'

export function useVoice(onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cb = useRef(onText)
  cb.current = onText

  useSpeechRecognitionEvent('start', () => setListening(true))
  useSpeechRecognitionEvent('end', () => setListening(false))
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript ?? ''
    if (text) cb.current(text, e.isFinal)
  })
  useSpeechRecognitionEvent('error', (e) => {
    setListening(false)
    if (e.error === 'no-speech' || e.error === 'aborted') return
    setError(e.error === 'not-allowed' ? 'Нет доступа к микрофону. Разрешите его в Настройках iPhone' : 'Не расслышал. Скажите ещё раз или наберите текстом')
  })

  const start = useCallback(async () => {
    setError(null)
    try {
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) { setError('Голосовой ввод недоступен. Наберите текстом'); return }
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (!perm.granted) { setError('Нет доступа к микрофону. Разрешите его в Настройках iPhone'); return }
      ExpoSpeechRecognitionModule.start({ lang: 'ru-RU', interimResults: true, continuous: false, addsPunctuation: true })
    } catch {
      setError('Голосовой ввод недоступен. Наберите текстом')
    }
  }, [])
  const stop = useCallback(() => { try { ExpoSpeechRecognitionModule.stop() } catch { /* уже остановлено */ } }, [])
  return { listening, error, start, stop }
}
