// «Проверить ИИ»: типовые дела прогоняются на ключах человека, и видно в цифрах, как быстро и как хорошо
// отвечает ассистент. Планы строятся двумя способами — прежним (одним запросом) и новым (каркас + этапы
// параллельно), чтобы сравнить «было/стало». Результаты хранятся только в этом браузере.

import { create } from 'zustand'
import { SENSE_SCHEMA, SENSE_SYSTEM } from '../sense'
import { styleOf } from '../style'
import { askJson } from './engine'
import { teamSize, useLastCall } from './cloud'
import { fastPlan, planUser, repairPlan, singlePlan } from './goal'
import { checkPlan, VAGUE, type PlanStepRaw } from './plancheck'
import { depthOf } from './speed'
import { readTaskAnswer, TASK_SCHEMA, taskPrompt } from './task'

export const BENCH_TASKS = [
  'Испечь блины на завтрак', 'Купить сыну зимнюю куртку', 'Поменять резину на зимнюю', 'Записаться к стоматологу',
  'Позвонить бухгалтеру насчёт отчёта', 'Подготовить подарок жене на годовщину', 'Оплатить страховку машины',
  'Проверить домашку по математике у дочки', 'Посмотреть фильм вечером с семьёй', 'Прочитать книгу по переговорам',
  'Собрать вещи в отпуск на море', 'Заказать уборку квартиры', 'Написать коммерческое предложение клиенту',
  'Найти репетитора английского для сына', 'Сделать генеральную уборку на балконе', 'Начать бегать по утрам',
  'Продлить загранпаспорт', 'Устроить день рождения ребёнку на 10 детей', 'Выбрать ноутбук для работы до 1000 $',
]
export const BENCH_PLANS = [
  'Открыть кофейню у дома', 'Построить завод стеклопакетов', 'Сделать ремонт в ванной',
  'Переехать в другую страну с семьёй', 'Запустить интернет-магазин одежды', 'Подготовиться к марафону за полгода',
]

export interface BenchRun {
  at: number
  size: number
  /** Понять дело (как при вводе): медиана, мс. */
  sense?: number
  /** Помощь по делу: медиана, мс, и доля ответов с конкретной помощью. */
  help?: number
  helpOk?: number
  /** Прежний план одним запросом: медиана полного времени, мс, и плохих шагов на план. */
  oldFull?: number
  oldBad?: number
  /** Новый план: каркас на экране, полный план, плохих шагов до и после точечного ремонта. */
  newFirst?: number
  newFull?: number
  newBad?: number
  fixedBad?: number
  /** Оценка второго ИИ вслепую, 1–10 (только при двух ключах и больше). */
  judgeOld?: number
  judgeNew?: number
  /** Кто отвечал. */
  by?: string
  errors: number
}

const KEY = 'delegio:bench'
export function benchHistory(): BenchRun[] {
  try { const xs = JSON.parse(localStorage.getItem(KEY) || '[]') as BenchRun[]; return Array.isArray(xs) ? xs : [] } catch { return [] }
}
function save(r: BenchRun) {
  try { localStorage.setItem(KEY, JSON.stringify([r, ...benchHistory()].slice(0, 8))) } catch { /* без истории */ }
}

export const useBench = create<{ running: boolean; step: string; done: number; total: number; stop: boolean }>(() => ({ running: false, step: '', done: 0, total: 0, stop: false }))

const median = (xs: number[]) => { if (!xs.length) return undefined; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.floor(s.length / 2)]) }
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : undefined)

const JUDGE_SCHEMA = { type: 'object', properties: { a: { type: 'integer' }, b: { type: 'integer' } }, required: ['a', 'b'] }
const JUDGE = `Ты — строгий эксперт-практик. Тебе дают дело и два плана, A и B. Оцени каждый от 1 до 10: насколько он ведёт к лучшему результату, насколько шаги конкретные (названия, цифры, площадки), лёгкие для человека, без воды и повторов, со сроками как у практиков. Ответ — JSON {"a": число, "b": число}.`

const brief = (steps: PlanStepRaw[], phases: unknown[] = []) => steps.map((s) => `[${String(phases[s.phase ?? 0] ?? '')}] ${s.title} (${s.who})`).join('\n')

/** Прогнать проверку. quick — 10 дел (7 обычных и 3 плана), иначе все 25. */
export async function runBench(quick: boolean): Promise<BenchRun> {
  const tasks = quick ? BENCH_TASKS.filter((_, i) => i % 3 === 0).slice(0, 7) : BENCH_TASKS
  const plans = quick ? BENCH_PLANS.slice(0, 3) : BENCH_PLANS
  const total = tasks.length + plans.length
  useBench.setState({ running: true, step: '', done: 0, total, stop: false })
  const sense: number[] = [], help: number[] = [], helpOk: number[] = []
  const oldFull: number[] = [], oldBad: number[] = [], newFirst: number[] = [], newFull: number[] = [], newBad: number[] = [], fixedBad: number[] = []
  const jOld: number[] = [], jNew: number[] = []
  const by = new Set<string>()
  let errors = 0
  const stopped = () => useBench.getState().stop
  const tick = (step: string) => useBench.setState((s) => ({ step, done: s.done + (step ? 0 : 1) }))
  try {
    for (const title of tasks) {
      if (stopped()) break
      tick(`Дело: ${title}`)
      let t0 = performance.now()
      const s = await askJson(SENSE_SYSTEM, `Дело: ${title}`, SENSE_SCHEMA, { maxTokens: 700, timeoutMs: 30000, fast: true })
      if (s) sense.push(performance.now() - t0); else errors++
      const p = useLastCall.getState().provider; if (p) by.add(p)
      const { system, user } = taskPrompt({ title })
      t0 = performance.now()
      const raw = await askJson(system, user, TASK_SCHEMA, { maxTokens: 600, quick: true, fast: depthOf(title) !== 'deep', profile: true, use: 'parse' })
      const r = readTaskAnswer(raw as Parameters<typeof readTaskAnswer>[0])
      if (raw) help.push(performance.now() - t0); else errors++
      const items = [...(r?.checklist ?? []).map((c) => c.text), ...(r?.prepared?.items ?? [])]
      helpOk.push(r?.prepared && items.length >= 2 && !items.some((x) => VAGUE.test(x)) ? 100 : 0)
      tick('')
    }
    const style = styleOf()
    for (const title of plans) {
      if (stopped()) break
      tick(`План: ${title}`)
      const user = planUser(title, [], {})
      // Прежний способ: один большой ответ
      let t0 = performance.now()
      const old = await singlePlan(user, style)
      if (old?.steps?.length) { oldFull.push(performance.now() - t0); oldBad.push(checkPlan(old.steps).length) } else errors++
      // Новый способ: каркас, этапы параллельно, точечный ремонт
      t0 = performance.now()
      let first = 0
      const neu = await fastPlan(user, style, depthOf(title), '', () => { if (!first) first = performance.now() - t0 })
      if (neu?.steps?.length) {
        newFirst.push(first || performance.now() - t0)
        newFull.push(performance.now() - t0)
        newBad.push(checkPlan(neu.steps).length)
        const fixed = await repairPlan(neu, user).catch(() => null)
        fixedBad.push(fixed ? checkPlan(fixed.raw.steps ?? []).length : checkPlan(neu.steps).length)
        // Слепая оценка вторым ИИ: порядок A/B случайный
        if (old?.steps?.length && teamSize() > 1) {
          const swap = Math.random() < 0.5
          const A = swap ? neu : old, B = swap ? old : neu
          const j = await askJson<{ a?: number; b?: number }>(JUDGE, `Дело: ${title}\n\nПлан A:\n${brief(A.steps ?? [], A.phases)}\n\nПлан B:\n${brief(B.steps ?? [], B.phases)}`, JUDGE_SCHEMA, { maxTokens: 120, review: true, quick: true })
          const a = Number(j?.a), b = Number(j?.b)
          if (a > 0 && b > 0) { jNew.push(swap ? a : b); jOld.push(swap ? b : a) }
        }
      } else errors++
      tick('')
    }
  } finally {
    useBench.setState({ running: false, step: '' })
  }
  const run: BenchRun = {
    at: Date.now(), size: total,
    sense: median(sense), help: median(help), helpOk: avg(helpOk),
    oldFull: median(oldFull), oldBad: avg(oldBad), newFirst: median(newFirst), newFull: median(newFull), newBad: avg(newBad), fixedBad: avg(fixedBad),
    judgeOld: avg(jOld), judgeNew: avg(jNew), by: [...by].join(', '), errors,
  }
  save(run)
  return run
}
