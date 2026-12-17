// Запись голоса для точной расшифровки: MediaRecorder рядом с распознаванием браузера.
// 24 кбит/с — 15 минут ≈ 2,7 МБ. На iPhone запись и распознавание иногда мешают друг другу:
// тогда на этом устройстве больше не пишем звук, работает одно распознавание.

export interface AudioRec { stop(): Promise<Blob | null> }

const SOLO = 'delegio:rec:solo'

export async function startAudio(): Promise<AudioRec | null> {
  try {
    if (localStorage.getItem(SOLO) || typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported?.(m))
    const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 24000 })
    const parts: Blob[] = []
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    rec.start(1000)
    return {
      stop: () => new Promise<Blob | null>((resolve) => {
        const done = () => { stream.getTracks().forEach((t) => t.stop()); resolve(parts.length ? new Blob(parts, { type: rec.mimeType || mime || 'audio/webm' }) : null) }
        if (rec.state === 'inactive') { done(); return }
        rec.onstop = done
        try { rec.stop() } catch { done() }
      }),
    }
  } catch {
    return null
  }
}
