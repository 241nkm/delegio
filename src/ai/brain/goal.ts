// Большая цель, для которой в базе нет готового плана («разработать своё приложение»).
// Модель на устройстве сначала задаёт 3–4 уточняющих вопроса с вариантами, потом по ответам
// раскладывает цель на этапы и шаги. Сроки, исполнителей и проверку берёт на себя planner.ts,
// поэтому модель отдаёт тот же Blueprint, что и встроенные планы.

import { st, type Answers, type Archetype, type Blueprint, type PlanQuestion, type StepDef } from '../planner'
import { roleOfText } from '../roles'
import { askJson } from './engine'
import { offerFor } from './executor'

const CYR = /[а-яё]/i
const clean = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').replace(/^[-•*\d.)\s]+/, '').trim().slice(0, n) : '')

// ───── Вопросы ─────

const Q_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, multi: { type: 'boolean' } },
        required: ['text', 'options'],
      },
    },
  },
  required: ['questions'],
}

const Q_SYSTEM = `Ты — опытный консультант и личный ассистент. Человек назвал большую цель. Прежде чем раскладывать её на шаги, задай 4 самых важных уточняющих вопроса, без которых план будет пустым.
Вопросы конкретные для этой цели (для приложения: для кого, что главное умеет, какие платформы, есть ли команда и бюджет, срок). К каждому 3–4 коротких варианта ответа (до 5 слов). multi=true, если можно выбрать несколько.
Пиши по-русски. Ответ JSON.`

export async function aiQuestions(title: string): Promise<PlanQuestion[] | null> {
  const raw = await askJson<{ questions?: { text?: string; options?: unknown[]; multi?: boolean }[] }>(Q_SYSTEM, `Цель: ${title}`, Q_SCHEMA, { maxTokens: 500, timeoutMs: 90000 })
  const qs = (raw?.questions ?? [])
    .map((q, i): PlanQuestion | null => {
      const text = clean(q.text, 140)
      const opts = [...new Set((q.options ?? []).map((o) => clean(o, 40)).filter((o) => o && !/[\u4e00-\u9fff]/.test(o)))].slice(0, 5)
      if (!text || !CYR.test(text) || opts.length < 2) return null
      return { id: `ai${i}`, text: text.endsWith('?') ? text : text + '?', options: opts.map((label, j) => ({ id: `o${j}`, label })), multi: !!q.multi, free: 'text', freeLabel: 'Или своими словами' }
    })
    .filter((q): q is PlanQuestion => !!q)
    .slice(0, 4)
  return qs.length >= 2 ? qs : null
}

/** Ответы человеком словами: «Для кого: подростки, родители». */
export function answersText(qs: PlanQuestion[], a: Answers): string {
  return qs
    .filter((q) => a[q.id]?.length)
    .map((q) => `${q.text} ${a[q.id].map((v) => q.options.find((o) => o.id === v)?.label ?? v).join(', ')}`)
    .join('\n')
}

// ───── План ─────

const P_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    phases: { type: 'array', items: { type: 'string' } },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          phase: { type: 'integer' },
          days: { type: 'integer' },
          who: { type: 'string', enum: ['me', 'ai', 'team'] },
          sub: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'phase', 'days', 'who'],
      },
    },
    assumptions: { type: 'array', items: { type: 'string' } },
  },
  required: ['phases', 'steps'],
}

const P_SYSTEM = `Ты — опытный руководитель проектов и личный ассистент. Разложи цель человека на дорожную карту по его ответам.
- phases: 3–5 этапов по порядку, короткие названия.
- steps: 10–16 конкретных шагов. title — действие с глаголом, понятное без пояснений. phase — номер этапа с 0. days — сколько дней займёт шаг.
- who: "ai" — если шаг можно сделать за столом текстом (анализ, план, тексты, список требований, сравнение, вопросы, презентация): это сделает ассистент; "team" — нужен специалист (разработчик, дизайнер, юрист, бухгалтер); "me" — решение или действие самого человека.
- sub: 0–3 подпункта шага.
- assumptions: 1–3 допущения, которые ты сделал.
Пиши по-русски, без воды. Ответ JSON.`

interface RawStep { title?: string; phase?: number; days?: number; who?: string; sub?: unknown[] }

/** Переводит ответ модели в Blueprint. null — ответ негодный. */
export function readPlan(raw: { title?: string; phases?: unknown[]; steps?: RawStep[]; assumptions?: unknown[] } | null): Blueprint | null {
  if (!raw) return null
  const phases = (raw.phases ?? []).map((p) => clean(p, 40)).filter((p) => p && CYR.test(p)).slice(0, 5)
  if (phases.length < 2) return null
  const steps: StepDef[] = []
  const byPhase: string[][] = phases.map(() => [])
  for (const [i, s] of (raw.steps ?? []).slice(0, 18).entries()) {
    const title = clean(s.title, 120)
    if (!title || !CYR.test(title)) continue
    const phase = Math.max(0, Math.min(phases.length - 1, Math.round(Number(s.phase) || 0)))
    const days = Math.max(1, Math.min(45, Math.round(Number(s.days) || 3)))
    const sub = (s.sub ?? []).map((x) => clean(x, 100)).filter((x) => x && CYR.test(x)).slice(0, 3)
    // «ai» оставляем ассистенту, только если он правда умеет такую работу; иначе это дело владельца
    const who = s.who === 'ai' && offerFor(title) ? 'ai' : s.who === 'team' ? (roleOfText(title) ?? 'manager') : 'me'
    const key = `s${i}`
    // Шаги одного этапа идут параллельно, этап начинается, когда закончен предыдущий
    const before = phase > 0 ? byPhase.slice(0, phase).reverse().find((x) => x.length) : undefined
    steps.push(st(key, phase, title, days, who, { sub: sub.length ? sub : undefined, after: before ? [...before] : undefined }))
    byPhase[phase].push(key)
  }
  if (steps.length < 4) return null
  const assumptions = (raw.assumptions ?? []).map((x) => clean(x, 200)).filter((x) => x && CYR.test(x)).slice(0, 3)
  return {
    title: clean(raw.title, 80) || undefined,
    phases,
    steps,
    assumptions: [...assumptions, 'План разложил ИИ на вашем устройстве по вашим ответам. Шаги можно переименовать, убрать или добавить.'],
  }
}

export async function aiPlan(title: string, qs: PlanQuestion[], a: Answers): Promise<Blueprint | null> {
  const user = `Цель: ${title}\nОтветы человека:\n${answersText(qs, a) || 'не ответил, реши сам'}`
  return readPlan(await askJson(P_SYSTEM, user, P_SCHEMA, { maxTokens: 1400, timeoutMs: 180000 }))
}

/** План «как разложил ИИ»: вопросы и каркас уже получены от модели, остальное считает planner. */
export function aiArchetype(qs: PlanQuestion[], bp: () => Blueprint | null, fallback: Archetype): Archetype {
  return {
    id: 'ai',
    label: 'Разложено ИИ',
    match: /$^/,
    questions: () => qs,
    build: (title, a, ctx) => bp() ?? fallback.build(title, a, ctx),
  }
}
