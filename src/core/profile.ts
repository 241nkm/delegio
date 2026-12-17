// Что ассистент знает о владельце: факты, выборы, стиль. Только на этом устройстве.
// Явная правка человека важнее всего; «Машина: …» заменяет старую запись про машину.

import { uid } from '../lib/format'
import { useStore } from '../store'
import type { ProfileFact } from '../types'

const head = (t: string) => (t.includes(':') ? t.split(':')[0].trim().toLowerCase() : '')

/** Добавить факты. Запись с тем же началом до двоеточия заменяется, если её не правил сам человек. */
export function mergeFacts(cur: ProfileFact[], texts: string[], from: ProfileFact['from'], kind: ProfileFact['kind'] = 'fact', now = new Date().toISOString()): ProfileFact[] {
  let out = [...cur]
  for (const raw of texts) {
    const text = raw.trim().slice(0, 80)
    if (!text) continue
    const h = head(text)
    const same = out.find((f) => f.text.toLowerCase() === text.toLowerCase() || (h && head(f.text) === h))
    if (same) {
      if (same.from === 'edited' && from !== 'edited') continue
      out = out.map((f) => (f.id === same.id ? { ...f, text, at: now, from, kind } : f))
    } else out.push({ id: uid(), text, kind, at: now, from })
  }
  return out.slice(-200)
}

export function addFacts(texts: string[], from: ProfileFact['from'], kind: ProfileFact['kind'] = 'fact') {
  useStore.setState((s) => ({ profile: mergeFacts(s.profile ?? [], texts, from, kind) }))
}
