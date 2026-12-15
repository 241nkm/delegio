// Тексты сообщений людям. Без внешнего ИИ: живой язык собирается по правилам.
// Правила (раздел 14.4 ТЗ): пишем как человек, коротко; приветствие — то, какое выбрано
// для этого человека, и только в начале разговора, а не в каждом сообщении; в первом
// сообщении по проекту — одна-две строки сути, дальше только название проекта;
// формулировки меняются от дела к делу, чтобы не звучать как рассылка.

import { firstName, fmtDate, fmtDue, genitive } from '../lib/format'
import type { Goal, Person, Settings, Task } from '../types'
import { isChild } from './roles'

type S = Pick<Settings, 'userName' | 'assistantName' | 'signature'>

/** Что известно о разговоре, когда пишем сообщение. */
export interface Ctx {
  now?: Date
  /** Начало разговора: давно не писали, поэтому здороваемся. */
  greet?: boolean
  project?: {
    title: string
    deadline?: string
    /** Коротко о проекте для исполнителей. */
    brief?: string
    /** Этому человеку по проекту ещё не писали. */
    first: boolean
    /** Сколько открытых шагов проекта на этом человеке, вместе с этим. */
    mine: number
  }
}

const tone = (p: Pick<Person, 'formal'>, formal: string, casual: string) => (p.formal ? formal : casual)
const due = (t: Pick<Task, 'due' | 'hasTime'>, now?: Date) => (t.due ? fmtDue(t.due, t.hasTime, now) : '')
const dot = (s: string) => s.trim().replace(/[.!?…]*$/, (m) => m || '.')
const lower = (s: string) => s.replace(/^./, (c) => c.toLowerCase())
const upper = (s: string) => s.replace(/^./, (c) => c.toUpperCase())

/** Устойчивый выбор варианта: одно и то же дело — один и тот же текст, разные дела — разные. */
function pick<T>(seed: string, list: T[]): T {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0
  return list[Math.abs(h) % list.length]
}

/** Приветствия на выбор в профиле человека. Пустая строка — без приветствия, только имя. */
export const GREETINGS: { value: string; label: string }[] = [
  { value: 'auto', label: 'По времени суток' },
  { value: 'Здравствуйте', label: 'Здравствуйте' },
  { value: 'Добрый день', label: 'Добрый день' },
  { value: 'Привет', label: 'Привет' },
  { value: 'Салам', label: 'Салам' },
  { value: 'Ассаляму алейкум', label: 'Ассаляму алейкум' },
  { value: 'Хай', label: 'Хай' },
  { value: '', label: 'Без приветствия' },
]

/** Как назвать человека в сообщении: своё обращение («Катюша», «Ахмет-бей», «мам») или имя. */
export const callOf = (p: Pick<Person, 'name' | 'callName'>) => p.callName?.trim() || firstName(p.name)

/** Слово приветствия для человека сейчас; '' — без приветствия. */
export function greetingOf(p: Pick<Person, 'formal' | 'greeting'>, now = new Date()): string {
  const g = p.greeting
  if (g !== undefined && g !== 'auto') return g.trim()
  const h = now.getHours()
  if (!p.formal) return h < 5 ? 'Привет' : h < 11 ? 'Доброе утро' : 'Привет'
  return h >= 5 && h < 11 ? 'Доброе утро' : h >= 11 && h < 18 ? 'Добрый день' : h >= 18 && h < 23 ? 'Добрый вечер' : 'Здравствуйте'
}

/**
 * Начало сообщения и сам текст. С приветствием: «Добрый день, Ахмет! Текст».
 * Без него: «Ахмет, текст» — так пишут в уже идущем разговоре.
 */
export function open(p: Pick<Person, 'name' | 'callName' | 'formal' | 'greeting'>, body: string, greet: boolean, now = new Date()): string {
  const name = callOf(p)
  const word = greet ? greetingOf(p, now) : ''
  if (word) return `${upper(word)}, ${name}! ${upper(body)}`
  return `${upper(name)}, ${lower(body)}`
}

/** Суть проекта для того, кто видит его впервые: то, что владелец написал, или срок. */
export function briefOf(g: Pick<Goal, 'brief' | 'why'>): string {
  if (g.brief?.trim()) return g.brief.trim()
  if (g.why && !/^Вы сказали/.test(g.why)) return g.why.trim()
  return ''
}

const isVerb = (title: string) => /^[а-яё]+(ть|ти|чь|ться|тись)(\s|$)/i.test(title.trim())

/** Как владелец называет себя в приглашении. */
export function introOf(s: S): string {
  const owner = s.userName ? ' ' + genitive(s.userName) : ''
  return s.signature === 'owner' || !s.assistantName ? `ИИ-ассистент${owner}` : `${s.assistantName}, ИИ-ассистент${owner}`
}

/** Приглашение: первое сообщение новому человеку, просьба о согласии. */
export function invite(p: Person, s: S, now?: Date): string {
  const who = s.userName
    ? tone(p, `${s.userName} хочет вести с вами задачи через ассистента.`, `${s.userName} хочет вести с тобой дела через ассистента.`)
    : tone(p, 'Через меня вам будут приходить задачи и напоминания.', 'Через меня тебе будут приходить дела и напоминания.')
  const ask = tone(p, 'Ответьте ДА, чтобы получать сообщения по делам, или СТОП, чтобы отказаться.', 'Ответь ДА, чтобы получать сообщения по делам, или СТОП, чтобы отказаться.')
  return open(p, `это ${introOf(s)}. ${who} ${ask}`, true, now)
}

export function consentThanks(p: Person): string {
  return tone(p, 'Спасибо! Буду присылать задачи и напоминания сюда.', 'Спасибо! Буду присылать дела и напоминания сюда.')
}

export function stopAck(p: Person): string {
  return tone(p, 'Хорошо, больше не пишу. Чтобы вернуть сообщения, ответьте ДА.', 'Хорошо, больше не пишу. Чтобы вернуть сообщения, ответь ДА.')
}

/**
 * Сообщение о новом поручении. Написано от первого лица: владелец отправляет его сам
 * из своего чата с человеком (или бот — от его имени).
 * Строение: [приветствие] + что нужно (+ суть проекта в первый раз) + срок + как понять, что готово + шаги + как ответить.
 */
export function assign(p: Person, t: Task, _s: S, ctx: Ctx | Date = {}): string {
  const c: Ctx = ctx instanceof Date ? { now: ctx } : ctx
  const now = c.now ?? new Date()
  const seed = t.id + t.title
  const what = lower(t.title.trim().replace(/[.!]+$/, ''))
  const f = p.formal
  const pr = c.project

  let lead: string
  if (pr && pr.first) {
    const when = pr.deadline ? `, ${pick(seed + 'd', ['к', 'до'])} ${fmtDate(pr.deadline, now)}` : ''
    const brief = briefOf({ brief: pr.brief })
    const about = `${pick(seed + 'p', f ? ['Пишу по проекту', 'Есть просьба по проекту', 'Готовим проект'] : ['Пишу по проекту', 'Есть просьба по проекту', 'Затеваем проект'])} «${pr.title}»${when}.${brief ? ' ' + dot(brief) : ''}`
    const part = pr.mine > 1
      ? (f ? `На вас ${pr.mine} ${pr.mine < 5 ? 'шага' : 'шагов'}, начнём с первого: ${what}.` : `На тебе ${pr.mine} ${pr.mine < 5 ? 'шага' : 'шагов'}, начнём с первого: ${what}.`)
      : pick(seed + 'q', f ? [`Ваша часть: ${what}.`, `Хочу попросить вас об одной части: ${what}.`] : [`Твоя часть: ${what}.`, `С тебя одна часть: ${what}.`])
    lead = `${about} ${part}`
  } else if (pr) {
    lead = pick(seed + 'n', [`следующий шаг по «${pr.title}»: ${what}.`, `ещё одно по «${pr.title}»: ${what}.`, `по «${pr.title}» дошли до ${f ? 'вашей' : 'твоей'} части: ${what}.`])
  } else if (isChild(p)) {
    // Детям — просьба о помощи и роль помощника, без приказов и без обещанных наград
    lead = pick(seed + 'v', [`нужна твоя помощь: ${what}. Ты у нас в этом главный помощник.`, `будешь сегодня моим помощником? Нужно: ${what}.`, `есть дело как раз для тебя: ${what}.`])
  } else if (isVerb(what)) {
    lead = pick(seed + 'v', f ? [`сможете ${what}?`, `хочу попросить вас ${what}.`, `нужна ваша помощь: ${what}.`] : [`сможешь ${what}?`, `можешь ${what}?`, `просьба: ${what}.`])
  } else {
    lead = pick(seed + 'v', f ? [`нужна ваша помощь: ${what}.`, `просьба к вам: ${what}.`] : [`нужна твоя помощь: ${what}.`, `просьба: ${what}.`])
  }

  const d = due(t, now)
  const when = t.due ? ' ' + pick(seed + 't', [`Срок — ${d}.`, `По сроку: ${d}.`]) : ''
  const why = t.why?.trim() ? ` ${upper(pick(seed + 'w', ['это важно, потому что', 'нужно это, потому что']))} ${lower(dot(t.why.trim().replace(/^(потому\s+что|так\s+как|ведь)\s+/i, '')))}` : ''
  const crit = t.criterion ? `\nГотово, когда ${lower(dot(t.criterion))}` : ''
  const open1 = t.checklist?.filter((x) => !x.done).slice(0, 6) ?? []
  const steps = open1.length ? `\n${open1.map((x, i) => `${i + 1}. ${x.text}`).join('\n')}` : ''
  // Пример ответа под срок: на завтрашнее дело «в четверг» звучит странно
  const soon = !!t.due && new Date(t.due).getTime() - now.getTime() < 36 * 3600e3
  const ex = soon ? '«сегодня вечером»' : '«завтра вечером»'
  // Просим ответить своими словами, когда человек возьмётся: своё обещание выполняют чаще, чем навязанное
  const ask = isChild(p)
    ? pick(seed + 'a', ['Напиши, когда займёшься, например «после уроков». Как сделаешь, напиши «готово».', 'Когда тебе удобно? Напиши, например «вечером». Сделаешь — просто «готово».'])
    : pick(seed + 'a', f
      ? [`Если берёте, напишите, когда займётесь, например ${ex}. Срок не подходит — скажите, подстроимся. По готовности просто «готово».`, `Напишите, когда сможете взяться, например ${ex}. Не успеваете — скажите, подстроимся. Как закончите, «готово».`]
      : [`Возьмёшь? Напиши, когда займёшься, например ${ex}. Не успеваешь — скажи, подвинем. Сделаешь — просто «готово».`, `Если ок, напиши, когда возьмёшься, например ${ex}. Не успеваешь — скажи, подвинем. Сделаешь — «готово».`])
  return `${open(p, lead, c.greet ?? true, now)}${why}${when}${crit}${steps}\n${ask}`
}

export function remind(p: Person, t: Task, ctx: Ctx | Date = {}): string {
  const c: Ctx = ctx instanceof Date ? { now: ctx } : ctx
  const now = c.now ?? new Date()
  const seed = t.id + 'r' + now.toDateString()
  const when = t.due ? ` Срок — ${due(t, now)}.` : ''
  const lead = pick(seed, p.formal
    ? [`как продвигается «${t.title}»?`, `напоминаю про «${t.title}».`, `как дела с «${t.title}»? Всё по плану?`]
    : [`как там «${t.title}»?`, `напоминаю про «${t.title}».`, `как дела с «${t.title}»? Успеваешь?`])
  const ask = p.formal ? 'Ответьте одним словом: «по плану», «нужен ещё день» или «готово».' : 'Ответь одним словом: «по плану», «нужен ещё день» или «готово».'
  return `${open(p, lead, c.greet ?? false, now)}${when} ${ask}`
}

/**
 * Лестница напоминаний: каждое следующее не громче, а другое. Повторять одно и то же бесполезно,
 * люди перестают замечать одинаковые сигналы. Поэтому:
 * 1 — мягко спросить (и напомнить человеку его же обещание),
 * 2 — предложить маленький первый шаг на 10 минут,
 * 3 — дать честный выход: перенести или отдать. Четвёртого нет: дальше говорит владелец.
 */
export function nudge(p: Person, t: Task, step: 1 | 2 | 3, ctx: Ctx | Date = {}): string {
  const c: Ctx = ctx instanceof Date ? { now: ctx } : ctx
  const now = c.now ?? new Date()
  const seed = t.id + 'n' + step
  const f = p.formal
  const kid = isChild(p)
  const late = !!t.due && new Date(t.due).getTime() < now.getTime()
  const name = `«${t.title}»`
  const when = t.due ? (late ? ` Срок был ${due(t, now)}.` : ` Срок — ${due(t, now)}.`) : ''
  const said = t.promise?.text.trim().replace(/[.!]+$/, '')
  let body: string
  if (step === 1) {
    const quote = said ? (f ? `вы писали: «${said}». Как идёт ${name}?` : `помню твоё «${said}». Как идёт ${name}?`) : ''
    body = quote || pick(seed, f
      ? [`как продвигается ${name}?`, `как дела с ${name}? Всё по плану?`]
      : kid ? [`как там ${name}?`, `помнишь про ${name}?`]
      : [`как там ${name}?`, `как дела с ${name}? Успеваешь?`])
    const simple = !t.checklist?.length && t.title.trim().split(/\s+/).length <= 3
    if (!quote && late && simple) body = tone(p, `получилось с ${name}?`, `получилось с ${name}?`)
    // Мягко: без слова «просрочено» и без упрёка. Помощь «чтобы начать» — только для настоящей работы, не для молока
    const tail = late && simple ? tone(p, 'Если не вышло, ничего, скажите, когда удобнее.', 'Если не вышло, ничего, скажи, когда удобнее.')
      : simple || quote ? tone(p, 'Успеваете?', 'Успеваешь?')
      : tone(p, 'Если нужна помощь, чтобы начать, скажите.', 'Если нужна помощь, чтобы начать, скажи.')
    body += when + ' ' + tail
  } else if (step === 2) {
    const first = t.checklist?.find((x) => !x.done)?.text
    const small = first ? lower(dot(first)) : tone(p, 'просто откройте и сделайте первый шаг.', 'просто открой и сделай первый шаг.')
    body = `${pick(seed, ['можно начать с малого', 'предлагаю начать с малого'])}: ${small.replace(/\.$/, '')}. ${pick(seed + 'm', ['Минут 10, дальше как пойдёт.', 'Это минут на 10, а дальше видно будет.'])}`
    body += ` ${tone(p, `Напишите, как с ${name}: «по плану», «нужен ещё день» или «готово».`, `Напиши, как с ${name}: «по плану», «нужен ещё день» или «готово».`)}`
  } else {
      body = `если сейчас не до этого, ничего страшного. ${name}: ${tone(p, 'перенесём или передать кому-то другому? Ответьте «перенести на …» или «не смогу».', 'перенесём или отдать кому-то другому? Ответь «перенести на …» или «не смогу».')}`
  }
  return open(p, body, c.greet ?? false, now)
}

/** Владельцу, когда лестница кончилась: дальше напоминания не помогут, нужен живой разговор. */
export function talkInPerson(p: Person, t: Task): string {
  return `${firstName(p.name)}: три напоминания про «${t.title}» остались без ответа. Больше не напоминаю, дальше это не поможет. Лучше поговорить лично или передать дело другому`
}

/** Подсказка родителю: заметить старание ребёнка словами. Неожиданная похвала поддерживает интерес, обещанная награда его гасит. */
export function praiseHint(p: Person, titles: string[]): string {
  const n = titles.length
  const list = titles.slice(0, 3).map((x) => `«${x}»`).join(', ')
  return `У ${genitive(firstName(p.name))} за неделю ${n} ${n === 1 ? 'дело готово' : n < 5 ? 'дела готовы' : 'дел готовы'}: ${list}. Скажите об этом лично, например за ужином: живая похвала за старание работает лучше наград и баллов`
}

export function overduePing(p: Person, t: Task, ctx: Ctx | Date = {}): string {
  const c: Ctx = ctx instanceof Date ? { now: ctx } : ctx
  const now = c.now ?? new Date()
  const body = pick(t.id + 'o', [
    `срок по «${t.title}» был ${due(t, now)}. ${tone(p, 'Что-то мешает? Напишите в двух словах и когда успеете, подстроимся.', 'Что-то мешает? Напиши в двух словах и когда успеешь, подстроимся.')}`,
    `по «${t.title}» срок уже прошёл (${due(t, now)}). ${tone(p, 'Подскажите, когда будет готово? Если нужна помощь, скажите.', 'Когда будет готово? Если нужна помощь, скажи.')}`,
  ])
  return open(p, body, c.greet ?? false, now)
}

export function rescheduleOk(newDue: string, hasTime?: boolean, now?: Date): string {
  return `Хорошо, переносим. Новый срок: ${fmtDue(newDue, hasTime, now)}.`
}

export function rescheduleNo(t: Task, now?: Date): string {
  return t.due ? `Перенести не получится, срок остаётся: ${due(t, now)}.` : 'Перенести не получится, срок остаётся прежним.'
}

export function accepted(t: Task, p?: Pick<Person, 'formal'> & Partial<Pick<Person, 'role'>>): string {
  const f = p?.formal ?? true
  // Ребёнку — спасибо за старание и помощь, без баллов
  if (p?.role !== undefined && isChild({ role: p.role })) return pick(t.id + 'ok', [`Спасибо за помощь! «${t.title}» готово, это здорово.`, `«${t.title}» готово. Видно старание, спасибо!`, `Спасибо! «${t.title}» — отличная работа.`])
  return pick(t.id + 'ok', [
    `Принято, спасибо! «${t.title}» закрыто.`,
    `Отлично, спасибо! «${t.title}» принял.`,
    f ? `Спасибо, всё получил. «${t.title}» закрыто, хорошая работа.` : `Спасибо, всё супер. «${t.title}» закрыто.`,
  ])
}

export function returned(t: Task, note: string, p?: Pick<Person, 'formal'>): string {
  const f = p?.formal ?? true
  const n = note.trim().replace(/\.+$/, '')
  const fix = n ? `по «${t.title}» нужно поправить: ${n}.` : `по «${t.title}» нужна небольшая доработка.`
  return `Спасибо! ${upper(fix)} ${f ? 'Как будет готово, напишите «готово».' : 'Как поправишь, напиши «готово».'}`
}

export function takenBack(p: Person, t: Task): string {
  return tone(p, `«${t.title}» больше не за вами, спасибо.`, `«${t.title}» больше не за тобой, спасибо.`)
}

/** Честный ответ на вопрос «ты бот?». Отключить его нельзя. */
export function honest(p: Person, s: S): string {
  const owner = s.userName || 'владелец этого номера'
  return `Да, я ${introOf(s)}: помогаю вести задачи и напоминаю о сроках. Решения принимает ${owner}. ${tone(p, 'Если удобнее, напишите напрямую.', 'Если удобнее, напиши напрямую.')}`
}
