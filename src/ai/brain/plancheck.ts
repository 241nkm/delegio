// Качество плана без лишнего ожидания:
// 1) код проверяет ответ ИИ по чёткому списку (общие слова, повторы, шаги без действия, цены без «примерно»);
// 2) ИИ переделывает только плохие шаги, а не весь план;
// 3) планы, которые человек принял, становятся образцами для следующих похожих целей;
// 4) счёт качества по каждому сервису: сколько шагов пришлось чинить.
// Всё хранится только в этом браузере.

import type { Provider } from './cloud'
import { normText } from './speed'

export interface PlanStepRaw { title?: string; phase?: number; days?: number; who?: string; sub?: unknown[]; done?: unknown; out?: unknown; check?: unknown }
export interface Issue { i: number; why: string }

/** Общие слова вместо дела: такие шаги ничего не говорят человеку. */
export const VAGUE = /изучить рынок|изучить вопрос|выбрать подходящ|подобрать подходящ|обратиться к специалист|определиться\s*$|подумать|решить вопрос|проработать вопрос|рассмотреть вариант|собрать информаци|провести анализ\s*$|найти вариант\s*$|оптимизировать процесс/i
/** Шаг начинается с действия: «Сравнить», «Записаться», «Заказать». */
const VERB = /^[а-яё]+(ть|ться|ти|тись|чь|чься)$/i
const PRICE = /\d[\d\s.,]*\s*(₽|руб|р\.|\$|€|usd|eur|тыс|млн|лир|tl\b)/i
const APPROX = /примерно|около|~|≈|от\s*\d|до\s*\d|\d\s*[–—-]\s*\d|ориентир|в среднем|порядка/i

const words = (t: string) => new Set(normText(t).split(' ').filter((w) => w.length > 2).map((w) => w.slice(0, 5)))
const overlap = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n / Math.min(a.size, b.size)
}

/** Проверка шагов плана. Возвращает номера плохих шагов и причину словами для ИИ. */
export function checkPlan(steps: PlanStepRaw[]): Issue[] {
  const out: Issue[] = []
  const seen: Set<string>[] = []
  steps.forEach((s, i) => {
    const title = typeof s.title === 'string' ? s.title.trim() : ''
    const why: string[] = []
    if (!title) why.push('пустое название')
    else {
      if (VAGUE.test(title)) why.push('общие слова вместо конкретного действия — назови, что именно сделать, с названиями и цифрами')
      const first = title.split(/[\s,:—-]+/)[0] ?? ''
      if (!VERB.test(first)) why.push('название должно начинаться с глагола-действия («Сравнить», «Записаться», «Заказать»)')
      if (PRICE.test(title) && !APPROX.test(title)) why.push('цена без пометки «примерно» или диапазона')
      const w = words(title)
      if (seen.some((x) => overlap(x, w) >= 0.85)) why.push('повтор другого шага — объедини или замени другим нужным шагом')
      seen.push(w)
    }
    if (s.who === 'ai' && !(typeof s.out === 'string' && s.out.trim())) why.push('у шага ассистента нет out: что именно он отдаст')
    if (why.length) out.push({ i, why: why.join('; ') })
  })
  return out
}

export const REPAIR_SCHEMA = {
  type: 'object',
  properties: {
    fixes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, title: { type: 'string' }, sub: { type: 'array', items: { type: 'string' } }, done: { type: 'string' }, out: { type: 'string' }, days: { type: 'integer' }, who: { type: 'string', enum: ['me', 'ai', 'team'] } },
        required: ['i', 'title'],
      },
    },
  },
  required: ['fixes'],
}

export const REPAIR_SYSTEM = `Ты — придирчивый редактор планов. Тебе дают план и список плохих шагов с причинами.
Исправь ТОЛЬКО эти шаги: сохрани их смысл и место в плане, но сделай конкретными — глагол в начале, названия, марки, площадки, цифры; цены только «примерно» или диапазоном.
Для каждого плохого шага верни объект с тем же номером i и исправленными полями. Остальные шаги не трогай и не возвращай. Пиши по-русски. Ответ — JSON.`

/** Применяет исправления к шагам: только к тем, что были плохими, и только если стало лучше. */
export function applyFixes(steps: PlanStepRaw[], issues: Issue[], fixes: unknown): PlanStepRaw[] {
  const bad = new Set(issues.map((x) => x.i))
  const list = Array.isArray((fixes as { fixes?: unknown[] })?.fixes) ? (fixes as { fixes: Record<string, unknown>[] }).fixes : []
  const out = steps.map((s) => ({ ...s }))
  for (const f of list) {
    const i = Number(f.i)
    if (!bad.has(i) || !out[i] || typeof f.title !== 'string' || !/[а-яё]/i.test(f.title)) continue
    const next: PlanStepRaw = { ...out[i], title: f.title }
    if (Array.isArray(f.sub)) next.sub = f.sub
    if (typeof f.done === 'string') next.done = f.done
    if (typeof f.out === 'string') next.out = f.out
    if (Number(f.days) > 0) next.days = Number(f.days)
    if (f.who === 'me' || f.who === 'ai' || f.who === 'team') next.who = f.who
    // Исправленный шаг берём, только если он сам прошёл проверку лучше прежнего
    const before = checkPlan([out[i]]).length ? checkPlan([out[i]])[0].why.split(';').length : 0
    const after = checkPlan([next]).length ? checkPlan([next])[0].why.split(';').length : 0
    if (after < before) out[i] = next
  }
  return out
}

// ───── Счёт качества по сервисам ─────

const Q_KEY = 'delegio:quality'
type Quality = Partial<Record<Provider, { steps: number; bad: number }>>

export function noteQuality(p: Provider | undefined, steps: number, bad: number) {
  if (!p || steps <= 0) return
  try {
    const all = JSON.parse(localStorage.getItem(Q_KEY) || '{}') as Quality
    const cur = all[p] ?? { steps: 0, bad: 0 }
    // Скользящий счёт: старое постепенно забывается
    let next = { steps: cur.steps + steps, bad: cur.bad + bad }
    if (next.steps > 400) next = { steps: next.steps * 0.8, bad: next.bad * 0.8 }
    all[p] = next
    localStorage.setItem(Q_KEY, JSON.stringify(all))
  } catch { /* без счёта */ }
}

/** Доля хороших шагов у сервиса, 0–100; undefined — мало данных. */
export function qualityOf(p: Provider): number | undefined {
  try {
    const q = (JSON.parse(localStorage.getItem(Q_KEY) || '{}') as Quality)[p]
    return q && q.steps >= 10 ? Math.round(100 * (1 - q.bad / q.steps)) : undefined
  } catch { return undefined }
}

// ───── Свои удачные примеры ─────

const EX_KEY = 'delegio:goodplans'
export interface GoodPlan { at: number; title: string; answers: string; phases: string[]; steps: { t: string; w: string; p: number }[]; dropped: string[] }

function loadExamples(): GoodPlan[] {
  try { const xs = JSON.parse(localStorage.getItem(EX_KEY) || '[]') as GoodPlan[]; return Array.isArray(xs) ? xs : [] } catch { return [] }
}

/** Человек запустил план: запоминаем его как образец (с правками человека и тем, что он убрал). */
export function savePlanExample(x: Omit<GoodPlan, 'at'>, now = Date.now()) {
  if (x.steps.length < 2) return
  try {
    const xs = loadExamples().filter((e) => normText(e.title) !== normText(x.title))
    xs.unshift({ ...x, at: now })
    localStorage.setItem(EX_KEY, JSON.stringify(xs.slice(0, 20)))
  } catch { /* без образцов */ }
}

/** 1–2 самых похожих своих плана словами для ИИ. Пусто, если похожих нет. */
export function ownExamples(title: string): string {
  const w = words(title)
  const xs = loadExamples().map((e) => ({ e, s: overlap(w, words(e.title)) })).filter((x) => x.s >= 0.34).sort((a, b) => b.s - a.s).slice(0, 2)
  if (!xs.length) return ''
  const who = (c: string) => (c === 'ai' ? 'ai' : c === 'me' ? 'me' : 'team')
  const lines = xs.map(({ e }, i) => {
    const steps = e.steps.slice(0, 14).map((s) => `«${s.t}» (${who(s.w)})`).join(', ')
    const drop = e.dropped.length ? `\n   Эти шаги человек убрал — так не надо: ${e.dropped.slice(0, 5).map((d) => `«${d}»`).join(', ')}.` : ''
    return `${i + 1}) «${e.title}»${e.answers ? `, ответы: ${e.answers.slice(0, 160)}` : ''} →\n   этапы: ${e.phases.map((p) => `«${p}»`).join(', ')}; шаги: ${steps}.${drop}`
  })
  return `Похожие планы, которые этот человек сам принял и запустил. Держи такой же уровень детализации, стиль и долю шагов ассистента:\n${lines.join('\n')}`
}
