// Большая цель, для которой в базе нет готового плана («разработать своё приложение»).
// Модель на устройстве сначала задаёт 3–4 уточняющих вопроса с вариантами, потом по ответам
// раскладывает цель на этапы и шаги. Сроки, исполнителей и проверку берёт на себя planner.ts,
// поэтому модель отдаёт тот же Blueprint, что и встроенные планы.

import { deadlineOf, fmtAnswer, st, type Answers, type Archetype, type Blueprint, type PlanQuestion, type StepDef } from '../planner'
import { roleOfText } from '../roles'
import { askJson } from './engine'
import { cloudReady, roomy, teamSize, useLastCall } from './cloud'
import { applyFixes, checkPlan, noteQuality, ownExamples, REPAIR_SCHEMA, REPAIR_SYSTEM, type PlanStepRaw } from './plancheck'
import { depthOf, type Depth } from './speed'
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
        properties: { text: { type: 'string' }, hint: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, multi: { type: 'boolean' }, free: { type: 'boolean' } },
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
Если от опыта человека в этой теме сильно зависит план, а по словам это не понятно, один из вопросов: «Делали такое раньше?» с вариантами «Впервые», «Немного», «Делаю регулярно».
К каждому вопросу поле hint: что изменится в плане от ответа, до 8 слов («От этого зависит оборудование и бюджет»).
Не пиши о себе и о том, как думаешь: только вопросы.
${STYLE[style].say}
Пиши по-русски. Ответ JSON.`
}

/** Вопросы модели под это дело. [] — уточнять нечего; null — модель не ответила. */
// Вопросы готовятся заранее, ещё в окне ввода: к нажатию «Разложить» они уже есть
const qCache = new Map<string, { at: number; p: Promise<PlanQuestion[] | null> }>()
const norm = (t: string) => t.toLowerCase().replace(/[^а-яёa-z0-9 ]/gi, ' ').replace(/\s+/g, ' ').trim()

/** Начать готовить вопросы к делу. Повторный вызов с тем же делом берёт уже начатое. */
export function prefetchQuestions(title: string, big = false): Promise<PlanQuestion[] | null> {
  const k = `${big ? 'b' : 's'}:${norm(title)}`
  const hit = qCache.get(k)
  if (hit && Date.now() - hit.at < 7 * 864e5) return hit.p
  const p = askQuestions(title, styleOf(), big).then((qs) => { if (!qs) qCache.delete(k); return qs })
  qCache.set(k, { at: Date.now(), p })
  if (qCache.size > 30) qCache.delete(qCache.keys().next().value as string)
  return p
}

export function aiQuestions(title: string, style: Style = styleOf(), big = false): Promise<PlanQuestion[] | null> {
  return style === styleOf() ? prefetchQuestions(title, big) : askQuestions(title, style, big)
}

async function askQuestions(title: string, style: Style, big: boolean): Promise<PlanQuestion[] | null> {
  // Вопросы — быстрая роль с подстраховкой: если первый сервис медлит, через 2,5 с спрашиваем второй
  const raw = await askJson<{ questions?: { text?: string; hint?: string; options?: unknown[]; multi?: boolean; free?: boolean }[] }>(qSystem(style, big), `Дело: ${title}`, Q_SCHEMA, { maxTokens: 700, timeoutMs: 60000, fast: true, profile: true, use: 'plan' })
  if (!raw) return null
  const qs = (raw.questions ?? [])
    .map((q, i): PlanQuestion | null => {
      const text = clean(q.text, 140)
      const opts = [...new Set((q.options ?? []).map((o) => clean(o, 40)).filter((o) => o && !/[\u4e00-\u9fff]/.test(o)))].slice(0, 5)
      if (!text || !CYR.test(text) || /срок|когда|к какому числу|неясн/i.test(text)) return null
      if (opts.length < 2 && !q.free) return null
      const hint = clean(q.hint, 80)
      return { id: /раньше|опыт/i.test(text) ? `lvl${i}` : `ai${i}`, text: text.endsWith('?') ? text : text + '?', hint: hint && CYR.test(hint) ? hint : undefined, options: opts.map((label, j) => ({ id: `o${j}`, label })), multi: !!q.multi, free: 'text', freeLabel: q.free ? 'Запишите или надиктуйте' : 'Или своими словами' }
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
          done: { type: 'string' },
          out: { type: 'string' },
        },
        required: ['title', 'phase', 'days', 'who'],
      },
    },
    assumptions: { type: 'array', items: { type: 'string' } },
    realistic: { type: 'string' },
    short: { type: 'string' },
    typicalDays: { type: 'array', items: { type: 'integer' } },
  },
  required: ['phases', 'steps'],
}

function pSystem(style: Style): string {
  return `Ты — сильный руководитель проектов и личный ассистент человека. Разложи его дело в план, который ведёт к лучшему результату, а не к самому простому, и при этом каждый шаг человека для него лёгкий.

Как думать (в ответ не пиши):
1. Какой результат профессионалы этой области считают хорошим. План ведёт к нему. Короткий путь бери, только если результат не хуже.
2. Уровень человека в теме — по его словам, ответам и строке «Уровень». Новичок: шаги мельче, в sub — как начать и на что смотреть. Есть опыт: обычные шаги. Профессионал: крупнее, без очевидного. Если не ясно — считай, что новичок, но умный.
3. Сложное — на лёгкие шаги:
   - шаг человека — одно действие, понятно, с чего начать, делается за один подход (15–90 минут) или это ожидание чужого ответа;
   - большой шаг раздели на 2–4 шага или дай sub: 2–3 мелких действия по порядку;
   - знания и расчёты (сравнения, сметы, юридические и технические детали) не перекладывай на человека: их делает ассистент или специалист, человеку остаётся выбрать из готового.
4. Исполнители:
   - "ai" — всё, что делается текстом за компьютером: поиск и сравнение вариантов, расчёты, сметы, списки, ТЗ, бизнес-план, тексты, письма и сообщения людям, сценарий звонка, чек-листы, расписания. Отдавай ассистенту максимум. Смешанный шаг раздели: подготовку — "ai", решение или действие — человеку. В out — что именно ассистент отдаст («таблица 5 поставщиков: цена, срок, гарантия»).
   - "me" — то, что может только сам человек: решение и выбор из подготовленного, подпись, оплата, личная встреча, звонок от его имени, действие руками.
   - "team" — нужен человек с навыком (мастер, юрист, разработчик, бухгалтер) или сотрудник, член семьи. Пиши так, чтобы шаг можно было переслать как поручение: что сделать и какой результат сдать.
5. Порядок: сначала то, что снимает главный риск и неясность (часто это шаги ассистента — они идут сразу), потом решения человека, потом исполнение. Первый шаг человека — самый лёгкий, его можно сделать сегодня.
6. Сроки честные, как у практика: поставки, разрешения, очереди, ответы других людей. Под желание человека не подгоняй.

Формат:
- title: название плана до 6 слов; short: 1–2 слова для кольца («Кафе», «Куртка сыну»).
- phases: этапы по смыслу этого дела, не «подготовка / работа / итог». Небольшое дело — 1–2 этапа и 3–7 шагов; большая цель — 3–5 этапов и 8–16 шагов.
- steps: title — с глагола, конкретно, с данными из ответов, с названиями, марками, площадками, цифрами («Сравнить 3 линии: Lisec, Bystronic, LiHong — цена, поставка, сервис»). phase — номер этапа с 0. days — сколько дней займёт. who — "ai", "me" или "team". sub — 0–3 мелких действия по порядку. done — как понять, что шаг сделан, до 10 слов. out — только для "ai": что ассистент отдаст.
- typicalDays: [от, до] — сколько дней такое дело занимает у практиков целиком.
- realistic: одна фраза, сколько это занимает на самом деле и почему («Обычно 14–18 мес.: линия идёт 4–6 мес., ещё монтаж и пусконаладка»). Если указан срок и он реален — пусто.
- assumptions: 0–2 допущения, от которых зависит план.
Нельзя: общие шаги («изучить рынок», «выбрать подходящий вариант», «обратиться к специалисту»); шаги-мысли («определиться», «подумать») без того, что решить и из чего выбрать; слова о себе и о том, как составлен план; вода.
${STYLE[style].say}
Пиши по-русски. Ответ — JSON.`
}

type RawPlan = { title?: string; short?: unknown; phases?: unknown[]; steps?: RawStep[]; assumptions?: unknown[]; realistic?: unknown; typicalDays?: unknown[] }

const REVIEW_SYSTEM = `Ты — придирчивый эксперт, проверяешь план, который составил коллега-ассистент. Исправь его:
- сроки: реальные ли для этой отрасли (поставка оборудования, разрешения, наём)? Если человек хочет нереально быстро, заполни realistic одной фразой;
- пропущенные важные шаги — добавь, лишние и повторы — убери;
- who: шаги за компьютером (обзоры, расчёты, сравнения, тексты) — "ai", специалисты — "team", решения человека — "me". Отдай ассистенту максимум: смешанный шаг раздели на подготовку ("ai") и решение человека;
- мелкость: каждый шаг человека — одно понятное действие на 15–90 минут; общие шаги («изучить рынок», «определиться») замени конкретными;
- у каждого шага done (как понять, что готово), у шагов "ai" — out (что ассистент отдаст).
Верни исправленный план целиком в том же JSON. Пиши по-русски.`

type RawStep = PlanStepRaw

/** Переводит ответ модели в Blueprint. null — ответ негодный. */
export function readPlan(raw: RawPlan | null, o: { trustAi?: boolean } = {}): Blueprint | null {
  if (!raw) return null
  const phases = (raw.phases ?? []).map((p) => clean(p, 40)).filter((p) => p && CYR.test(p)).slice(0, 5)
  if (!phases.length) return null
  const steps: StepDef[] = []
  const byPhase: string[][] = phases.map(() => [])
  for (const [i, s] of (raw.steps ?? []).slice(0, 24).entries()) {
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
    const done = clean(s.done, 80)
    const out = who === 'ai' ? clean(s.out, 120) : ''
    // Честная уверенность: факт, в котором ИИ не уверен (цена, адрес, срок ведомства), помечен «проверить», а не выдан за правду
    const check = clean(s.check, 120)
    const note = [out && CYR.test(out) ? `Ассистент отдаст: ${out}` : '', check && CYR.test(check) ? `Проверить: ${check}` : ''].filter(Boolean).join('. ')
    steps.push(st(key, phase, title, days, who, { sub: sub.length ? sub : undefined, after: before ? [...before] : undefined, crit: done && CYR.test(done) ? done : undefined, note: note || undefined }))
    byPhase[phase].push(key)
  }
  if (steps.length < 2) return null
  const real = clean(raw.realistic, 240)
  const assumptions = [...(raw.assumptions ?? []).map((x) => clean(x, 200)).filter((x) => x && CYR.test(x)).slice(0, 3)]
  const td = (raw.typicalDays ?? []).map((x) => Math.round(Number(x))).filter((x) => x > 0 && x < 3650)
  const short = clean(raw.short, 16)
  return {
    title: clean(raw.title, 80) || undefined,
    short: short && CYR.test(short) ? short : undefined,
    phases,
    steps,
    assumptions,
    // Честный срок на виду: если желаемый нереален, говорим сразу, а не прячем в допущения
    warnings: real && CYR.test(real) ? [real] : undefined,
    typicalDays: td.length ? [Math.min(...td), Math.max(...td)] : undefined,
  }
}

const PLAN_KEY = 'delegio:plans'
type Cached = { at: number; raw: RawPlan }
function planCache(): Record<string, Cached> {
  try { return JSON.parse(localStorage.getItem(PLAN_KEY) || '{}') as Record<string, Cached> } catch { return {} }
}
function planSave(k: string, raw: RawPlan) {
  try {
    const all = planCache()
    all[k] = { at: Date.now(), raw }
    const keep = Object.entries(all).filter(([, v]) => Date.now() - v.at < 30 * 864e5).sort((x, y) => y[1].at - x[1].at).slice(0, 30)
    localStorage.setItem(PLAN_KEY, JSON.stringify(Object.fromEntries(keep)))
  } catch { /* место кончилось — без кэша */ }
}

/** Уровень человека в теме: из ответа на «Делали такое раньше?», иначе по стилю. */
function levelOf(qs: PlanQuestion[], a: Answers): string {
  const q = qs.find((x) => x.id.startsWith('lvl'))
  const v = q && a[q.id]?.[0] ? fmtAnswer(q, a[q.id]).toLowerCase() : ''
  if (/впервые|никогда|нет/.test(v)) return 'новичок'
  if (/регулярно|часто|профи|постоянно/.test(v)) return 'профессионал'
  if (v) return 'есть опыт'
  return ''
}

/** Срок, который выбрал человек, и честный срок практиков: если не успеть — совет на карте. */
export function withDeadline(bp: Blueprint, due: Date | undefined, now = new Date()): Blueprint {
  const out: Blueprint = { ...bp, deadline: due }
  const td = bp.typicalDays
  const days = due ? Math.max(1, Math.round((due.getTime() - now.getTime()) / 864e5)) : 0
  const short = !!(due && td && days < td[0] * 0.85)
  const span = td ? (td[1] >= 60 ? `${Math.max(1, Math.round(td[0] / 30))}–${Math.max(1, Math.round(td[1] / 30))} мес.` : `${td[0]}–${td[1]} дн.`) : ''
  const real = bp.warnings?.[0]
  if (short) out.warnings = [real && /\d/.test(real) ? real.replace(/^Обычно/, 'Реально') : `Реально ${span}: к выбранному сроку не успеть без потери качества.`]
  else out.warnings = due ? undefined : bp.warnings && td && td[0] > 90 ? bp.warnings : undefined
  return out
}

// ───── Быстрый план: каркас за 1–2 с, этапы параллельно ─────
// Один большой ответ на весь план — это 25–40 с пустого экрана. Поэтому сначала быстрая модель даёт только
// каркас (этапы и срок), он сразу на экране; потом каждый этап прорабатывается отдельным запросом, все
// одновременно. Время — как у самого долгого этапа, а не сумма. Каждый запрос думает над одним этапом,
// видит весь каркас и чем заняты соседние этапы, поэтому шаги точнее и не повторяются.

const SK_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    short: { type: 'string' },
    phases: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, goal: { type: 'string' } }, required: ['name', 'goal'] } },
    typicalDays: { type: 'array', items: { type: 'integer' } },
    realistic: { type: 'string' },
    assumptions: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'phases'],
}

function skSystem(style: Style): string {
  return `Ты — сильный руководитель проектов. Человек описал дело. Дай только КАРКАС плана, без шагов: этапы по смыслу именно этого дела, в правильном порядке (сначала то, что снимает главный риск и неясность).
- title: название плана до 6 слов; short: 1–2 слова для кольца («Кафе», «Куртка сыну»).
- phases: небольшое дело — 1–2 этапа, большая цель — 3–5. name — до 4 слов, не «подготовка / работа / итог»; goal — одной фразой, какой результат у этапа («Выбрана линия и подписан договор поставки»).
- typicalDays: [от, до] — сколько дней такое дело занимает у практиков целиком.
- realistic: одна фраза, сколько это занимает на самом деле и почему, если желаемый срок нереален или дело долгое; иначе пусто.
- assumptions: 0–2 допущения, от которых зависит план.
${STYLE[style].say}
Пиши по-русски. Ответ — JSON.`
}

const PH_SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' }, days: { type: 'integer' }, who: { type: 'string', enum: ['me', 'ai', 'team'] },
          sub: { type: 'array', items: { type: 'string' } }, done: { type: 'string' }, out: { type: 'string' }, check: { type: 'string' },
        },
        required: ['title', 'days', 'who'],
      },
    },
  },
  required: ['steps'],
}

/** Задача одного этапа: те же правила, что для целого плана, но шаги только этого этапа. */
function phSystem(style: Style): string {
  return pSystem(style).replace(/\n\nФормат:[\s\S]*$/, `

Сейчас ты прорабатываешь ОДИН этап из каркаса. Шаги других этапов делают коллеги: не повторяй их работу.
Формат ответа: steps — шаги только этого этапа по порядку.
- title — с глагола, конкретно, с данными из ответов, с названиями, марками, площадками, цифрами. days — сколько дней займёт. who — "ai", "me" или "team". sub — 0–3 мелких действия по порядку. done — как понять, что шаг сделан, до 10 слов. out — только для "ai": что ассистент отдаст.
- check — только если в шаге есть факт, в котором ты не уверен (цена, адрес, срок ведомства, наличие): что именно проверить, до 8 слов. Иначе пусто.
Нельзя: общие шаги («изучить рынок», «выбрать подходящий вариант», «обратиться к специалисту»); шаги-мысли без того, что решить и из чего выбрать; вода.
${STYLE[style].say}
Пиши по-русски. Ответ — JSON.`)
}

/** Что видно на экране, пока план строится: этапы сразу, шаги этапа — как только он готов. */
export interface PlanProgress { phases: string[]; steps: (string[] | null)[]; ms?: number }

type Skeleton = { title?: string; short?: unknown; phases?: { name?: unknown; goal?: unknown }[]; typicalDays?: unknown[]; realistic?: unknown; assumptions?: unknown[] }

/** Сколько этапов прорабатывать одновременно: у DeepSeek нет жёсткого лимита запросов в минуту, у бесплатных ключей есть. */
const parallel = () => (roomy() ? 5 : 2)

async function pool<T, R>(xs: T[], n: number, run: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => {
    while (next < xs.length) { const i = next++; out[i] = await run(xs[i], i) }
  }))
  return out
}

/** Сколько шагов просить на этап: всего у небольшого дела 3–7, у большой цели 8–16. */
const perPhase = (phases: number, depth: Depth) => Math.max(2, Math.min(6, Math.ceil((depth === 'simple' ? 6 : depth === 'normal' ? 10 : 15) / Math.max(1, phases))))

/** Каркас и этапы параллельно. null — не вышло, тогда план одним запросом, как раньше. */
export async function fastPlan(user: string, style: Style, depth: Depth, examples: string, onProgress?: (p: PlanProgress) => void): Promise<RawPlan | null> {
  const t0 = Date.now()
  const sk = await askJson<Skeleton>(skSystem(style), user, SK_SCHEMA, { maxTokens: 450, timeoutMs: 30000, fast: true, profile: true, use: 'plan', examples: examples || undefined })
  const ph = (sk?.phases ?? []).map((p) => ({ name: clean(p?.name, 40), goal: clean(p?.goal, 160) })).filter((p) => p.name && CYR.test(p.name)).slice(0, 5)
  if (!sk || !ph.length) return null
  const prog: PlanProgress = { phases: ph.map((p) => p.name), steps: ph.map(() => null), ms: Date.now() - t0 }
  onProgress?.({ ...prog, steps: [...prog.steps] })
  const outline = ph.map((p, i) => `${i + 1}. ${p.name} — ${p.goal}`).join('\n')
  const n = perPhase(ph.length, depth)
  // Глубокие и важные дела — сильной моделью; остальные — быстрой, с коротким размышлением
  const opts = depth === 'deep'
    ? { heavy: true, quick: true }
    : depth === 'normal' ? { heavy: true, quick: true, fast: true } : { fast: true }
  const one = (i: number) => askJson<{ steps?: RawStep[] }>(phSystem(style), `${user}\nКаркас плана:\n${outline}\nПрорабатываешь этап ${i + 1}: «${ph[i].name}» — ${ph[i].goal}. От 1 до ${n} шагов.`, PH_SCHEMA, { maxTokens: Math.max(800, 260 * n), timeoutMs: 60000, profile: true, use: 'plan', examples: examples || undefined, ...opts })
  const parts = await pool(ph, parallel(), async (_, i) => {
    let r = await one(i)
    // Этап не пришёл или пришёл мусором — ещё раз, второй раз уже следующим сервисом связки
    if (!r?.steps?.length) r = await one(i)
    const steps = (r?.steps ?? []).filter((x) => x && typeof x.title === 'string')
    prog.steps[i] = steps.length ? steps.map((x) => clean(x.title, 120)) : []
    onProgress?.({ ...prog, steps: [...prog.steps] })
    return steps
  })
  if (parts.some((p) => !p.length)) return null
  return {
    title: sk.title,
    short: sk.short,
    phases: ph.map((p) => p.name),
    steps: parts.flatMap((xs, i) => xs.map((x) => ({ ...x, phase: i }))),
    assumptions: sk.assumptions,
    realistic: sk.realistic,
    typicalDays: sk.typicalDays,
  }
}

/** План одним запросом (прежний способ): запас, если каркас не вышел, и для сравнения в «Проверить ИИ». */
export async function singlePlan(user: string, style: Style, examples = ''): Promise<RawPlan | null> {
  return askJson<RawPlan>(pSystem(style), user, P_SCHEMA, { maxTokens: 2400, timeoutMs: 180000, heavy: true, quick: true, examples: [examples, PLAN_EXAMPLES].filter(Boolean).join('\n\n'), profile: true, use: 'plan' })
}

/** Код проверил план и нашёл плохие шаги — ИИ переделывает только их (1–2 с, а не новый план). */
export async function repairPlan(raw: RawPlan, user: string): Promise<{ raw: RawPlan; issues: number; fixed: number }> {
  const steps = raw.steps ?? []
  const issues = checkPlan(steps)
  if (!issues.length) return { raw, issues: 0, fixed: 0 }
  const list = issues.map((x) => `${x.i}. «${steps[x.i]?.title ?? ''}» — ${x.why}`).join('\n')
  const plan = steps.map((x, i) => `${i}. [${raw.phases?.[x.phase ?? 0] ?? ''}] ${x.title} (${x.who})`).join('\n')
  const fixes = await askJson(REPAIR_SYSTEM, `${user}\nПлан:\n${plan}\nПлохие шаги:\n${list}`, REPAIR_SCHEMA, { maxTokens: 140 * issues.length + 200, timeoutMs: 30000, fast: true, use: 'plan' })
  if (!fixes) return { raw, issues: issues.length, fixed: 0 }
  const next = applyFixes(steps, issues, fixes)
  const left = checkPlan(next).length
  return { raw: { ...raw, steps: next }, issues: issues.length, fixed: Math.max(0, issues.length - left) }
}

/** Текст запроса о цели: дело, уровень человека и его ответы. */
export function planUser(title: string, qs: PlanQuestion[], a: Answers): string {
  const lvl = levelOf(qs, a)
  return `Дело: ${title}${lvl ? `\nУровень: ${lvl}` : ''}\nОтветы человека:\n${answersText(qs.filter((q) => q.id !== 'when' && !q.id.startsWith('lvl')), a) || 'уточнять не понадобилось'}`
}

/** План от ИИ без срока: стартует, пока человек ещё отвечает (срок не меняет состав шагов).
 * Повтор той же цели с теми же ответами за месяц — из памяти, мгновенно.
 * onReviewed — план стал лучше фоном (код нашёл и ИИ переделал плохие шаги, второй ИИ проверил);
 * onProgress — каркас и готовые этапы по мере появления. */
export async function aiPlanDraft(title: string, qs: PlanQuestion[], a: Answers, style: Style = styleOf(), onReviewed?: (bp: Blueprint) => void, onProgress?: (p: PlanProgress) => void, o: { noCache?: boolean; big?: boolean } = {}): Promise<Blueprint | null> {
  const user = planUser(title, qs, a)
  const key = norm(user + style)
  const hit = o.noCache ? undefined : planCache()[key]
  if (hit && Date.now() - hit.at < 30 * 864e5) {
    const bp = readPlan(hit.raw, { trustAi: cloudReady() })
    if (bp) return bp
  }
  const depth = depthOf(title, o.big)
  const examples = ownExamples(title)
  let first = await fastPlan(user, style, depth, examples, onProgress).catch(() => null)
  let by = useLastCall.getState().provider
  if (!readPlan(first, { trustAi: true })) { first = await singlePlan(user, style, examples); by = useLastCall.getState().provider }
  const bp = readPlan(first, { trustAi: cloudReady() })
  if (!bp || !first) return null
  planSave(key, first)
  // Улучшение фоном: план уже на экране, плохие шаги тихо переделываются, затем (для важного) второй ИИ проверяет
  void (async () => {
    let cur = first
    const r = await repairPlan(cur, user).catch(() => null)
    noteQuality(by, cur.steps?.length ?? 0, r?.issues ?? 0)
    let better = false
    if (r && r.fixed > 0) { cur = r.raw; better = true }
    if (teamSize() > 1 && depth !== 'simple') {
      const fixed = await askJson<RawPlan>(REVIEW_SYSTEM, `${user}\nПлан коллеги:\n${JSON.stringify(cur)}`, P_SCHEMA, { maxTokens: 2400, timeoutMs: 120000, heavy: true, quick: true, review: true }).catch(() => null)
      // Проверку берём, только если она не хуже по той же проверке кодом
      if (fixed && readPlan(fixed, { trustAi: cloudReady() }) && checkPlan(fixed.steps ?? []).length <= checkPlan(cur.steps ?? []).length) { cur = fixed; better = true }
    }
    if (!better) return
    const b2 = readPlan(cur, { trustAi: cloudReady() })
    if (!b2) return
    planSave(key, cur)
    onReviewed?.({ ...b2, short: b2.short ?? bp.short, typicalDays: b2.typicalDays ?? bp.typicalDays })
  })().catch(() => {})
  return bp
}

/** План от ИИ со сроком (для старых вызовов и тестов). */
export async function aiPlan(title: string, qs: PlanQuestion[], a: Answers, now = new Date(), style: Style = styleOf(), onReviewed?: (bp: Blueprint) => void): Promise<Blueprint | null> {
  const due = deadlineOf(a.when?.[0] ?? '', now)
  const bp = await aiPlanDraft(title, qs, a, style, onReviewed && ((b2) => onReviewed(withDeadline(b2, due, now))))
  return bp && withDeadline(bp, due, now)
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
