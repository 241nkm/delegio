// Реестр планов: по фразе определяет, что перед нами большая цель или дело из нескольких шагов,
// и какой план из базы знаний ей подходит.

import { routeOf } from '../life'
import { assemble, type Answers, type Archetype, type Plan, type PlanContext, type PlanQuestion } from '../planner'
import { BUSINESS } from './business'
import { BUY, generic, HOME, NOT_TRAVEL } from './home'
import { MORE } from './more'

export const ARCHETYPES: Archetype[] = [...MORE, ...HOME, ...BUSINESS, generic]

/** Планы, которые собираются на лету (их раскладывает ИИ на устройстве): id → вид плана. */
export const DYNAMIC = new Map<string, Archetype>()

export const archetypeById = (id: string): Archetype => DYNAMIC.get(id) ?? ARCHETYPES.find((a) => a.id === id) ?? generic

/** Одно действие, а не проект: такие фразы остаются обычным делом. */
const SMALL = /^(организовать|провести|назначить|запланировать|подготовить)\s+(?:\S+\s+)?(встреч|созвон|звонок|совещан|планёрк|планерк|собрани|обед|ужин|доставк|такси|отч[её]т|презентаци|письм|документ|справк)/i

/** Глаголы и предметы, по которым видно большую цель, даже если готового плана для неё нет. */
const BIG_VERB = /^(организовать|запустить|открыть|построить|наладить|создать|разработать|внедрить|вывести|увеличить|поднять|удвоить|автоматизировать|перестроить|продать|получить|оформить|зарегистрировать|собрать|привлечь|выйти)\s/i
const BIG_OBJECT = /(бизнес|компани|фирм|проект|систем[ау]|отдел|процесс|продаж|выручк|прибыл|рынок|рынк|бренд|команд|инвестиц|кредит|ипотек|лицензи|сертификац|тендер|франшиз|склад|логистик|crm|учёт|учет|ооо|ип(?=[^а-яё]|$)|стартап|фонд|клуб|сообществ|канал|блог|книг|приложени|сайт|сервис|платформ|интернет-магазин|ресторан|производств)/i

/** Убирает вводные слова: «Нужно организовать…» → «Организовать…». */
export function planTitle(text: string): string {
  let t = text.trim().replace(/[.!]+$/, '')
  t = t.replace(/^(?:а\s+)?(?:мне\s+|нам\s+)?(?:нужно|надо|необходимо|хочу|хотим|хочется|хотел[аи]?\s+бы|давай|планирую|планируем|собираюсь|мечтаю|цель|моя\s+цель|проект|задача)\s*[:—-]?\s*/i, '')
  t = t.replace(/\s+/g, ' ').trim()
  return t ? t[0].toUpperCase() + t.slice(1) : ''
}

export interface PlanHit {
  archetype: string
  title: string
  /** exact — в базе есть готовый план; generic — общий каркас для большой цели. */
  fit: 'exact' | 'generic'
}

/** Узнаёт во фразе цель или дело из нескольких шагов. null — это обычное дело. */
export function detectPlan(text: string): PlanHit | null {
  const title = planTitle(text)
  if (!title || title.split(' ').length < 2) return null
  if (SMALL.test(title)) return null
  for (const a of ARCHETYPES) {
    if (a.id === 'generic' || !a.match.test(title)) continue
    if (a.id === 'trip') {
      if (NOT_TRAVEL.test(title)) continue
      // «Съездить в банк» — обычное дело; поездка начинается с билетов, отпуска или знакомого города
      const strong = /билет|слетать|полет|лететь|летим|путешеств|отпуск|командировк/i.test(title)
      if (!strong && !routeOf(title).to) continue
    }
    return { archetype: a.id, title, fit: 'exact' }
  }
  const asGoal = /^(?:моя\s+)?(?:цель|проект)\s*[:—-]/i.test(text.trim())
  if (asGoal || (BIG_VERB.test(title) && BIG_OBJECT.test(title) && title.split(' ').length >= 3)) return { archetype: 'generic', title, fit: 'generic' }
  return null
}

/** Человек сам нажал «Разложить на шаги»: подбираем план по смыслу дела, даже если это простое дело.
 * Готовый план из базы → он; покупка → план покупки; иначе общий каркас (с умным помощником его заменит ИИ). */
export function splitPlan(text: string): PlanHit {
  const title = planTitle(text) || text.trim()
  const hit = detectPlan(text)
  if (hit) return hit
  if (BUY.test(title)) return { archetype: 'buy', title, fit: 'exact' }
  return { archetype: 'generic', title, fit: 'generic' }
}

/** Вопросы, которые ещё имеют смысл при уже данных ответах. */
export function questionsFor(archetype: string, title: string, answers: Answers, ctx: PlanContext): PlanQuestion[] {
  return archetypeById(archetype).questions(title, ctx).filter((q) => !q.when || q.when(answers))
}

/** Собирает дорожную карту. Работает и с неполными ответами: недостающее берётся по умолчанию. */
export function buildPlan(archetype: string, title: string, answers: Answers, ctx: PlanContext): Plan {
  const arch = archetypeById(archetype)
  // Бытовые планы живут в домашнем пространстве: там же в первую очередь ищем помощников
  const home = arch.home ? (ctx.spaces.find((s) => s.type === 'family') ?? ctx.spaces.find((s) => s.type === 'personal'))?.id : undefined
  const c = home ? { ...ctx, spaceId: home } : ctx
  return assemble(title, arch, arch.build(title, answers, c), c)
}
