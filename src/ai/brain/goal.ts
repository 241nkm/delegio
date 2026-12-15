// Большая цель, для которой в базе нет готового плана («разработать своё приложение»).
// Модель на устройстве сначала задаёт 3–4 уточняющих вопроса с вариантами, потом по ответам
// раскладывает цель на этапы и шаги. Сроки, исполнителей и проверку берёт на себя planner.ts,
// поэтому модель отдаёт тот же Blueprint, что и встроенные планы.

import { deadlineOf, fmtAnswer, st, type Answers, type Archetype, type Blueprint, type PlanQuestion, type StepDef } from '../planner'
import { roleOfText } from '../roles'
import { askJson } from './engine'
import { cloudReady, PROVIDERS, routeOf, teamSize } from './cloud'
import { offerFor } from './executor'
import { PLAN_EXAMPLES } from './persona'
import { STYLE, styleOf, type Style } from '../style'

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
        properties: { text: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, multi: { type: 'boolean' }, free: { type: 'boolean' } },
        required: ['text', 'options'],
      },
    },
  },
  required: ['questions'],
}

function qSystem(style: Style, big = false): string {
  const n = big ? Math.max(STYLE[style].questions, 4) : STYLE[style].questions
  return `Ты — внимательный личный ассистент и опытный консультант именно в той области, о которой дело. Человек записал дело или цель и попросил разложить его на шаги. Прежде чем раскладывать, реши, чего тебе не хватает, чтобы шаги были точными именно для этого дела.
Говори языком этой отрасли, как специалист, который в ней работал. Пример: «Построить завод стеклопакетов» — не «что есть по изделию», а «Какие стеклопакеты: однокамерные, двухкамерные, энергосберегающие?», «Какая мощность в месяц: до 5 000 м², 5–20 тыс. м², больше?», «Кому продавать: оконным компаниям, застройщикам, в розницу?», «Регион и есть ли участок или цех?».
Задай от 0 до ${n} уточняющих вопросов, только тех, без ответа на которые план будет неточным. Если всё понятно, верни пустой список.
Вопросы конкретные для этого дела, не общие. Примеры: «Купить сыну зимнюю куртку» — какой рост или размер, на маркетплейсе или в магазине, бюджет. «Поменять резину» — своя резина или покупать новую, в каком сервисе, нужна ли запись. «Разработать приложение» — для кого, что главное умеет, какие платформы.
Не спрашивай про срок, его я спрошу сам. Не спрашивай «что неясно», «хватает ли денег, людей, времени».
К каждому вопросу 2–4 коротких варианта ответа (до 5 слов). multi=true, если можно выбрать несколько. free=true, если удобнее ответить своими словами (размер, модель, адрес).
${STYLE[style].say}
Пиши по-русски. Ответ JSON.`
}

/** Вопросы модели под это дело. [] — уточнять нечего; null — модель не ответила. */
export async function aiQuestions(title: string, style: Style = styleOf(), big = false): Promise<PlanQuestion[] | null> {
  const raw = await askJson<{ questions?: { text?: string; options?: unknown[]; multi?: boolean; free?: boolean }[] }>(qSystem(style, big), `Дело: ${title}`, Q_SCHEMA, { maxTokens: 500, timeoutMs: 90000, heavy: true, quick: true })
  if (!raw) return null
  const qs = (raw.questions ?? [])
    .map((q, i): PlanQuestion | null => {
      const text = clean(q.text, 140)
      const opts = [...new Set((q.options ?? []).map((o) => clean(o, 40)).filter((o) => o && !/[\u4e00-\u9fff]/.test(o)))].slice(0, 5)
      if (!text || !CYR.test(text) || /срок|когда|к какому числу|неясн/i.test(text)) return null
      if (opts.length < 2 && !q.free) return null
      return { id: `ai${i}`, text: text.endsWith('?') ? text : text + '?', options: opts.map((label, j) => ({ id: `o${j}`, label })), multi: !!q.multi, free: 'text', freeLabel: q.free ? 'Запишите или надиктуйте' : 'Или своими словами' }
    })
    .filter((q): q is PlanQuestion => !!q)
    .slice(0, big ? Math.max(STYLE[style].questions, 4) : STYLE[style].questions)
  return qs
}

/** Ответы человеком словами: «Для кого: подростки, родители». */
export function answersText(qs: PlanQuestion[], a: Answers): string {
  return qs
    .filter((q) => a[q.id]?.length)
    .map((q) => `${q.text} ${fmtAnswer(q, a[q.id])}`)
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
    realistic: { type: 'string' },
  },
  required: ['phases', 'steps'],
}

function pSystem(style: Style): string {
  return `Ты — опытный руководитель проектов и личный ассистент. Разложи дело человека на шаги по смыслу, с учётом его ответов. Не используй общий шаблон вроде «ясность, работа, результат»: этапы и шаги должны быть про это конкретное дело.
- Размер плана по делу: небольшое дело (покупка, ремонт машины, звонок, поездка в сервис) — 1–2 этапа и 3–6 шагов; большая цель (бизнес, приложение, переезд) — 3–5 этапов и 8–14 шагов.
- phases: этапы по порядку, короткие названия.
- steps: title — действие с глаголом, понятное без пояснений («Выбрать 2–3 куртки на маркетплейсе по росту 128»). Используй данные из ответов. phase — номер этапа с 0. days — сколько дней займёт шаг.
- who: "ai" — шаг за компьютером текстом (обзор рынка, сравнение поставщиков и оборудования, расчёт затрат, бизнес-план, список требований, ТЗ, письма, тексты): ассистент сделает его сам сразу после запуска, отдавай ему всё такое; "team" — нужен специалист (мастер, разработчик, юрист, бухгалтер); "me" — решение или действие самого человека.
- sub: 0–3 подпункта шага.
- Сроки честные, как у опытного специалиста: учитывай поставку оборудования, разрешения, стройку, наём. Если человек хочет быстрее, чем реально, не подгоняй план под его срок.
- realistic: если желаемый срок нереален, одна фраза: сколько это займёт на самом деле и почему («Реально 14–18 мес.: линия стеклопакетов идёт 4–6 мес., ещё монтаж и пусконаладка»). Иначе пусто.
- assumptions: 0–2 допущения, которые ты сделал.
${STYLE[style].say}
Пиши по-русски, без воды. Ответ JSON.`
}

type RawPlan = { title?: string; phases?: unknown[]; steps?: RawStep[]; assumptions?: unknown[]; realistic?: unknown }

const REVIEW_SYSTEM = `Ты — придирчивый эксперт, проверяешь план, который составил коллега-ассистент. Исправь его:
- сроки: реальные ли для этой отрасли (поставка оборудования, разрешения, наём)? Если человек хочет нереально быстро, заполни realistic одной фразой;
- пропущенные важные шаги — добавь, лишние и повторы — убери;
- who: шаги за компьютером (обзоры, расчёты, сравнения, тексты) — "ai", специалисты — "team", решения человека — "me".
Верни исправленный план целиком в том же JSON. Пиши по-русски.`

interface RawStep { title?: string; phase?: number; days?: number; who?: string; sub?: unknown[] }

/** Переводит ответ модели в Blueprint. null — ответ негодный. */
export function readPlan(raw: RawPlan | null, o: { trustAi?: boolean } = {}): Blueprint | null {
  if (!raw) return null
  const phases = (raw.phases ?? []).map((p) => clean(p, 40)).filter((p) => p && CYR.test(p)).slice(0, 5)
  if (!phases.length) return null
  const steps: StepDef[] = []
  const byPhase: string[][] = phases.map(() => [])
  for (const [i, s] of (raw.steps ?? []).slice(0, 18).entries()) {
    const title = clean(s.title, 120)
    if (!title || !CYR.test(title)) continue
    const phase = Math.max(0, Math.min(phases.length - 1, Math.round(Number(s.phase) || 0)))
    const days = Math.max(1, Math.min(o.trustAi ? 240 : 45, Math.round(Number(s.days) || 3)))
    const sub = (s.sub ?? []).map((x) => clean(x, 100)).filter((x) => x && CYR.test(x)).slice(0, 3)
    // «ai» оставляем ассистенту, только если он правда умеет такую работу; иначе это дело владельца
    const who = s.who === 'ai' && (o.trustAi || offerFor(title)) ? 'ai' : s.who === 'team' ? (roleOfText(title) ?? 'manager') : 'me'
    const key = `s${i}`
    // Шаги одного этапа идут параллельно, этап начинается, когда закончен предыдущий
    const before = phase > 0 ? byPhase.slice(0, phase).reverse().find((x) => x.length) : undefined
    steps.push(st(key, phase, title, days, who, { sub: sub.length ? sub : undefined, after: before ? [...before] : undefined }))
    byPhase[phase].push(key)
  }
  if (steps.length < 2) return null
  const real = clean(raw.realistic, 240)
  const assumptions = [...(raw.assumptions ?? []).map((x) => clean(x, 200)).filter((x) => x && CYR.test(x)).slice(0, 3)]
  return {
    title: clean(raw.title, 80) || undefined,
    phases,
    steps,
    assumptions: [...assumptions, 'План разложил ИИ по вашим ответам. Шаги можно переименовать, убрать или добавить.'],
    // Честный срок на виду: если желаемый нереален, говорим сразу, а не прячем в допущения
    warnings: real && CYR.test(real) ? [real] : undefined,
  }
}

/** План от ИИ. Показываем сразу; если ключей несколько, второй ИИ проверяет его фоном и, если поправил,
 * присылает исправленный план в onReviewed — человек не ждёт проверку. */
export async function aiPlan(title: string, qs: PlanQuestion[], a: Answers, now = new Date(), style: Style = styleOf(), onReviewed?: (bp: Blueprint) => void): Promise<Blueprint | null> {
  const due = deadlineOf(a.when?.[0] ?? '', now)
  const when = due ? `\nСрок: до ${due.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })} (${Math.max(1, Math.round((due.getTime() - now.getTime()) / 864e5))} дн.)` : ''
  const user = `Дело: ${title}${when}\nОтветы человека:\n${answersText(qs.filter((q) => q.id !== 'when'), a) || 'уточнять не понадобилось'}`
  const first = await askJson<RawPlan>(pSystem(style), user, P_SCHEMA, { maxTokens: 2000, timeoutMs: 180000, heavy: true, quick: true, examples: PLAN_EXAMPLES })
  const bp = readPlan(first, { trustAi: cloudReady() })
  if (!bp) return null
  if (first && teamSize() > 1 && onReviewed) {
    const by = routeOf('review')[0]
    void askJson<RawPlan>(REVIEW_SYSTEM, `${user}\nПлан коллеги:\n${JSON.stringify(first)}`, P_SCHEMA, { maxTokens: 2000, timeoutMs: 120000, heavy: true, quick: true, review: true }).then((fixed) => {
      const b2 = readPlan(fixed, { trustAi: cloudReady() })
      if (!b2) return
      b2.assumptions = [`План проверил второй ИИ (${PROVIDERS.find((x) => x.id === by?.provider)?.label ?? 'другой сервис'}).`, ...(b2.assumptions ?? [])]
      onReviewed({ ...b2, deadline: due })
    }).catch(() => {})
  }
  return { ...bp, deadline: due }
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
