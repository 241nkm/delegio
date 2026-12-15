// Суть дела ещё до записи: какого оно масштаба и что под него предложить.
// «Позвонить в банк» — сегодня или завтра. «Купить куртку» — до выходных.
// «Создать с нуля капсульный эндоскоп» — проект на месяцы: главное действие «Разложить на этапы»,
// а не кнопки «Сегодня, Завтра». Люди — только те, кто подходит делу, а не все подряд.
// Правила работают сразу; умный помощник на устройстве уточняет поверх (brainSense).

import { detectPlan } from './plans'
import { candidates, roleOfText, ROLE_KEYS, type Candidate } from './roles'
import type { Person, Task } from '../types'

/** Значки для кольца дела: модель выбирает по смыслу. Те же ключи, что у картинок в кольцах. */
export const ICON_KEYS = ['work', 'home', 'doc', 'cart', 'book', 'car', 'money', 'phone', 'food', 'task', 'health', 'trip', 'gift', 'slides', 'store', 'flag', 'people', 'date', 'film', 'paint', 'sport', 'study', 'factory', 'tech', 'music']

export type Scale = 'quick' | 'task' | 'project'

export interface When { label: string; days: number }

export interface Sense {
  scale: Scale
  /** Срок, который подходит делу: две быстрые кнопки. */
  when: When[]
  /** Сколько по ощущению займёт проект: «несколько месяцев». */
  horizon?: string
  /** Кто нужен по смыслу. */
  roles: string[]
  /** Люди из «Людей», которые подходят делу (не больше двух). */
  fit: Candidate[]
  /** Одна фраза, что ассистент понял о деле. */
  note?: string
  /** Есть смысл кому-то поручать. Личное (почитать, тренировка, к врачу) не делегируют. */
  delegate: boolean
  /** Есть смысл ставить срок. Чтение и хобби — когда будет время. */
  deadline: boolean
  /** Одно уточнение под это дело: «Какой формат? Бумажная · Электронная · Аудиокнига». Ответ уйдёт в заметку. */
  ask?: { text: string; choices: string[] }
  /** Что ассистент может сделать сразу после записи: «Подобрать 5 книг». */
  assist?: string
  /** Значок кольца по смыслу, ключ из ICON_KEYS. Только от модели. */
  icon?: string
  /** Помощь прямо сейчас, ещё до записи: 3–5 фильмов с рейтингом, книги, идеи. Только от модели. */
  help?: { title: string; items: string[] }
}

/** Признаки большой работы, даже если предмет незнакомый: «с нуля», «нового типа», «изобрести». */
const PROJECT = /(с\s+нуля|нового\s+(типа|поколения|вида)|прототип|изобрест|спроектировать|сконструировать|разработать|запустить\s+(производств|бизнес|компани|стартап)|стартап|под\s+ключ|вывести\s+на\s+рынок|патент|сертифицир|регистрац[а-яё]*\s+(компан|медиз|издели))/i
const QUICK = /^(позвонить|набрать|написать|отправить|оплатить|заплатить|перевести|скинуть|напомнить|забрать|отвезти|записаться|купить\s+(хлеб|молок|продукт|воды|лекарств))/i
const BUY = /^(купить|заказать|подобрать|выбрать|приобрести)\s/i
/** Что-то, что делается к выходным или на неделе. */
const WEEKEND = /(уборк|убрать|постирать|погладить|разобрать|помыть\s+(машин|окн)|съездить|навестить|сходить\s+в\s+(кино|театр|парк))/i

/** Личное: делает сам человек, поручать некому. */
const PERSONAL = /(прочитать|почитать|дочитать|книг|посмотреть\s+(?:[а-яё]+\s+){0,3}(?:фильм|сериал|кино|мультфильм|лекци|видео)|выучить|изучить|пройти\s+курс|курс\s+по|тренировк|пробежк|пробежать|(?:^|\s)бег(?:ать|ом)?(?=\s|$)|в\s+зал|спортзал|йог|медитац|похудеть|выспаться|отдохнуть|к\s+врачу|стоматолог|анализ[а-яё]*\s+кров|массаж|подстричься|рисовать|научиться|играть\s+на|помолиться|намаз|подумать\s+о|позаниматься)/i
/** Без срока: делается, когда есть время. */
const NO_DATE = /(прочитать|почитать|дочитать|книг|посмотреть\s+(?:[а-яё]+\s+){0,3}(?:фильм|сериал|кино|мультфильм|лекци|видео)|научиться|рисовать|играть\s+на|хобби|подумать\s+о)/i
const BOOK = /(книг|прочитать|почитать|дочитать)/i

/** Уточнение и помощь ассистента под это дело. */
function extrasOf(t: string): Pick<Sense, 'ask' | 'assist'> {
  if (BOOK.test(t)) {
    const unnamed = /(книг[а-яё]*\s+(?:про|о|об|по|на\s+тему)\s|интересн[а-яё]*\s+книг|какую-?нибудь\s+книг|лучш[а-яё]*\s+книг|что\s+почитать)/i.test(t)
    return { ask: { text: 'Какой формат удобнее?', choices: ['Бумажная', 'Электронная', 'Аудиокнига'] }, assist: unnamed ? 'Подобрать 5 книг' : 'Сделать конспект' }
  }
  if (/посмотреть\s+(?:[а-яё]+\s+){0,3}(?:фильм|сериал|кино|мультфильм)/i.test(t)) return { ask: { text: 'С кем смотреть?', choices: ['Один', 'С семьёй', 'С детьми'] } }
  if (/(тренировк|пробежк|в\s+зал|спортзал|йог)/i.test(t)) return { ask: { text: 'Как часто?', choices: ['Один раз', '2–3 раза в неделю', 'Каждый день'] } }
  if (/(выучить|изучить|научиться|курс)/i.test(t)) return { ask: { text: 'Сколько времени в неделю?', choices: ['1–2 часа', '3–5 часов', 'Больше'] }, assist: 'Составить план занятий' }
  return {}
}

const daysToWeekend = (now: Date) => { const d = now.getDay(); return d === 6 || d === 0 ? 0 : 6 - d }

export function senseOf(title: string, ctx: { people: Person[]; tasks: Task[]; spaceId: string; now?: Date }): Sense {
  const now = ctx.now ?? new Date()
  const t = title.trim()
  const plan = detectPlan(t)
  const project = !!plan || PROJECT.test(t)
  const role = roleOfText(t)
  const roles = role ? [role] : []
  const personal = PERSONAL.test(t)
  const fit = personal ? [] : (role ? candidates(role, { ...ctx, now }, t) : []).slice(0, 2)
  const more = { delegate: !personal, deadline: !NO_DATE.test(t), ...extrasOf(t) }
  if (project) {
    return {
      ...more, delegate: true, deadline: true,
      scale: 'project', roles, fit,
      when: [{ label: 'За 3 месяца', days: 91 }, { label: 'За год', days: 365 }],
      horizon: PROJECT.test(t) ? 'месяцы работы' : 'несколько недель',
      note: 'Это проект, а не одно дело. Разложу на этапы и спрошу только о главном.',
    }
  }
  if (QUICK.test(t)) return { ...more, scale: 'quick', roles, fit, when: [{ label: 'Сегодня', days: 0 }, { label: 'Завтра', days: 1 }] }
  const wk = daysToWeekend(now)
  if (BUY.test(t)) return { ...more, scale: 'task', roles, fit, when: [{ label: wk ? 'До выходных' : 'Сегодня', days: wk }, { label: 'За неделю', days: 7 }] }
  if (WEEKEND.test(t)) return { ...more, scale: 'task', roles, fit, when: [{ label: wk ? 'На выходных' : 'Сегодня', days: wk }, { label: 'На неделе', days: 3 }] }
  return { ...more, scale: 'task', roles, fit, when: [{ label: 'Завтра', days: 1 }, { label: 'На неделе', days: 4 }] }
}

/** Ответ модели поверх правил: масштаб, срок, роли и одна фраза. */
export interface BrainSense { scale?: Scale; days?: number; roles?: string[]; note?: string; delegate?: boolean; deadline?: boolean; ask?: { text?: string; choices?: unknown[] }; assist?: string; icon?: string; help?: { title?: string; items?: unknown[] } }

export const SENSE_SCHEMA = {
  type: 'object',
  properties: {
    scale: { type: 'string', enum: ['quick', 'task', 'project'] },
    days: { type: 'integer' },
    roles: { type: 'array', items: { type: 'string', enum: ROLE_KEYS } },
    note: { type: 'string' },
    delegate: { type: 'boolean' },
    deadline: { type: 'boolean' },
    ask: { type: 'object', properties: { text: { type: 'string' }, choices: { type: 'array', items: { type: 'string' } } } },
    assist: { type: 'string' },
    icon: { type: 'string', enum: ICON_KEYS },
    help: { type: 'object', properties: { title: { type: 'string' }, items: { type: 'array', items: { type: 'string' } } } },
  },
  required: ['scale', 'days', 'note', 'delegate', 'deadline'],
}

export const SENSE_SYSTEM = `Ты — личный ассистент. Человек только что надиктовал дело. Пойми его масштаб и ответь JSON:
- scale: "quick" — одно действие на минуты (позвонить, оплатить); "task" — дело на часы или дни (купить куртку, поменять резину); "project" — много шагов, недели и месяцы (создать устройство, открыть кафе, ремонт).
- days: реалистичный срок в днях для такого дела.
- roles: какие специалисты понадобятся (0–3), только из списка.
- note: одна короткая фраза, что ты понял и какой следующий конкретный шаг (до 120 знаков), без воды и без пересказа дела. Например: «Проект на 1–2 года: прототип, испытания, регистрация медизделия. Разложу на этапы.»
- delegate: true, только если это дело правда отдают другому человеку — сотруднику или домашнему (отчёт, звонок клиенту, забрать ребёнка, купить продукты). Личное, хотелки и мечты (почитать, посмотреть фильм, покрасить свою машину в красивый цвет, тренировка, к врачу) — false. Сомневаешься — false.
- deadline: true, только если у дела есть настоящий срок (документы, оплата, встреча, подарок к празднику). Хотелки, хобби и «когда-нибудь» — false.
- icon: значок дела одним словом из списка: ${ICON_KEYS.join(', ')}.
- ask: один самый полезный следующий вопрос под это дело с 2–4 короткими вариантами (если есть help — вопрос, который логично задать после выбора варианта: «Покрасить: глянец, матовый, перламутр, хамелеон?») (книга: бумажная, электронная, аудио). Не про срок и не про исполнителя. Если уточнять нечего, не заполняй.
- help: если можешь помочь по сути прямо сейчас своими знаниями — дай это сразу. title: 2–5 слов («Фильмы ужасов с рейтингом 8+»), items: 3–5 конкретных пунктов, каждый одна строка: название, год или автор, рейтинг, почему стоит, где найти («Нечто (1982) — IMDb 8.2, классика Карпентера, Кинопоиск»; для «покрасить машину»: «Nardo Grey (Audi) — матовый серый, плёнка ≈150–250 тыс. ₽, 3–5 дней»). Фильм, сериал, книга, рецепт, подарок, идеи, куда сходить — заполняй обязательно. Учитывай условия из дела (жанр, рейтинг, бюджет). Не выдумывай: только то, в чём уверен. Человек выберет один вариант нажатием, поэтому каждый пункт — самостоятельный вариант до 90 знаков. Если помочь сразу нечем (позвонить, оплатить), не заполняй.
- assist: что ты можешь сделать сам после записи, 2–4 слова с глаголом («Сделать конспект», «Составить план»), или пусто. Не повторяй то, что уже дал в help.
Пиши по-русски.`

const CYR = /[а-яё]/i

/** Накладывает ответ модели на правила. Негодные поля пропускаем. */
export function mergeSense(base: Sense, b: BrainSense | null, ctx: { people: Person[]; tasks: Task[]; spaceId: string; now?: Date }, title: string): Sense {
  if (!b) return base
  const scale = b.scale && ['quick', 'task', 'project'].includes(b.scale) ? b.scale : base.scale
  const days = Number.isFinite(b.days) ? Math.max(0, Math.min(1500, Math.round(Number(b.days)))) : undefined
  const roles = (b.roles ?? []).filter((r) => ROLE_KEYS.includes(r)).slice(0, 3)
  const allRoles = roles.length ? roles : base.roles
  const now = ctx.now ?? new Date()
  const seen = new Set<string>()
  const fit = allRoles.flatMap((r) => candidates(r, { ...ctx, now }, title)).filter((c) => !seen.has(c.person.id) && seen.add(c.person.id)).slice(0, 2)
  const note = typeof b.note === 'string' && CYR.test(b.note) ? b.note.replace(/\s+/g, ' ').trim().slice(0, 140) : base.note
  let when = base.when
  if (days !== undefined && scale !== base.scale) {
    // Модель поняла масштаб иначе: подстраиваем быстрые сроки под её оценку
    when = scale === 'project' ? [{ label: days > 200 ? 'За год' : `За ${Math.max(1, Math.round(days / 30))} мес.`, days }, { label: 'Без жёсткого срока', days: -1 }]
      : scale === 'quick' ? [{ label: 'Сегодня', days: 0 }, { label: 'Завтра', days: 1 }]
      : [{ label: days <= 1 ? 'Завтра' : `За ${days} дн.`, days: Math.max(1, days) }, { label: 'За неделю', days: 7 }]
  }
  const choices = (b.ask?.choices ?? []).filter((x): x is string => typeof x === 'string' && CYR.test(x)).map((x) => x.trim().slice(0, 24)).slice(0, 4)
  const askText = typeof b.ask?.text === 'string' && CYR.test(b.ask.text) ? b.ask.text.trim().slice(0, 60) : ''
  const ask = askText && choices.length >= 2 ? { text: askText, choices } : base.ask
  const items = (b.help?.items ?? []).filter((x): x is string => typeof x === 'string' && x.trim().length > 2).map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 180)).slice(0, 6)
  const helpTitle = typeof b.help?.title === 'string' && CYR.test(b.help.title) ? b.help.title.trim().slice(0, 60) : 'Подобрал'
  const help = items.length >= 2 ? { title: helpTitle, items } : undefined
  const assist = typeof b.assist === 'string' && CYR.test(b.assist) && b.assist.length <= 32 ? b.assist.trim() : base.assist
  // Решает модель: она понимает дело целиком. Правила только запрещают (личное не поручают, хобби без срока)
  const delegate = base.delegate && (typeof b.delegate === 'boolean' ? b.delegate : true)
  const deadline = base.deadline && (typeof b.deadline === 'boolean' ? b.deadline : true)
  const icon = typeof b.icon === 'string' && ICON_KEYS.includes(b.icon) ? b.icon : undefined
  return { ...base, scale, roles: allRoles, fit: delegate ? fit : [], note, when, ask, assist: help && /подобрать|найти/i.test(assist ?? '') ? undefined : assist, help, icon, delegate, deadline }
}
