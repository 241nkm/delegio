// Как человек любит раскладывать дела. Ассистент смотрит, как он отвечает на уточняющие вопросы:
// пропускает их («Хватит вопросов»), отвечает одним нажатием или пишет подробно своими словами.
// По этому решает, сколько спрашивать и насколько мелко дробить. Хранится только на устройстве.

export type Style = 'short' | 'normal' | 'detailed'

interface Stats {
  /** Сколько раз раскладывал дело. */
  runs: number
  /** Сколько раз нажал «Хватит вопросов». */
  skips: number
  /** Ответы своими словами и их суммарная длина. */
  free: number
  freeChars: number
  /** Ответы нажатием. */
  taps: number
}

const KEY = 'delegio:style'
const EMPTY: Stats = { runs: 0, skips: 0, free: 0, freeChars: 0, taps: 0 }

function load(): Stats {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Stats>) } : { ...EMPTY }
  } catch {
    return { ...EMPTY }
  }
}

function save(s: Stats) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* нет места — не страшно */ }
}

/** Стиль по накопленным ответам. Пока данных мало — обычный. */
export function styleOf(s: Stats = load()): Style {
  if (s.runs < 2) return 'normal'
  if (s.skips / s.runs >= 0.5) return 'short'
  const answers = s.free + s.taps
  if (s.free >= 2 && (s.free / Math.max(1, answers) >= 0.4 || s.freeChars / Math.max(1, s.free) >= 40)) return 'detailed'
  return 'normal'
}

/** Отметить, как человек прошёл вопросы одного разбора. */
export function noteRun(r: { skipped: boolean; taps: number; free: string[] }) {
  const s = load()
  s.runs += 1
  if (r.skipped) s.skips += 1
  s.taps += r.taps
  s.free += r.free.length
  s.freeChars += r.free.reduce((n, x) => n + x.length, 0)
  save(s)
}

/** Сколько вопросов задавать и как мелко дробить при таком стиле. */
export const STYLE = {
  short: { questions: 1, say: 'Человек любит коротко: спрашивай только то, без чего никак, шагов поменьше.' },
  normal: { questions: 3, say: 'Спрашивай только то, что правда меняет план.' },
  detailed: { questions: 5, say: 'Человек любит раскладывать подробно: можно уточнить детали, шаги помельче, с подпунктами.' },
} as const

export const __test = { styleOf, EMPTY }
