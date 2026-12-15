// Кому поручить: словарь ролей и подбор исполнителя по профилю человека.
// Ассистент смотрит, кем человек приходится владельцу, что он умеет (навыки),
// что о нём запомнено, насколько он надёжен и чем сейчас загружен.

import { reliability } from '../core/metrics'
import { plural } from '../lib/format'
import type { Person, Task } from '../types'

export interface RoleDef {
  key: string
  /** Короткий навык для профиля человека: «юрист», «продажи». */
  label: string
  /** По каким словам в профиле узнаём роль. */
  kw: RegExp
  /** По каким словам в названии дела понимаем, что нужна эта роль. */
  task?: RegExp
}

export const ROLES: RoleDef[] = [
  { key: 'lawyer', label: 'юрист', kw: /юрист|юридич|адвокат|правов|нотариус/i, task: /договор|контракт|юридич|иск(?=\s|$)|претензи|доверенност|устав|регистрац\S* (компан|ооо|ип|фирм)|товарн\S* знак|патент/i },
  { key: 'accountant', label: 'бухгалтерия и финансы', kw: /бухгалт|финанс|налог|экономист|казнач|аудит/i, task: /бухгалт|налог|сверк|счёт|счет(?=\s|$|а|у)|оплат|платёж|платеж|бюджет|смет|финмодел|отчётност|отчетност|зарплат|касс|банк/i },
  { key: 'sales', label: 'продажи и переговоры', kw: /продаж|сейлз|коммерч|переговор|аккаунт|клиентск/i, task: /клиент|продаж|коммерческ\S* предложен|(?:^|\s)кп(?=\s|$)|сделк|перезвон|переговор|дистрибь|дилер/i },
  { key: 'marketing', label: 'маркетинг и реклама', kw: /маркет|реклам|smm|пиар|контент|бренд|продвижен|таргет/i, task: /реклам|маркет|баннер|креатив|пост(?=\s|$|ы|а)|соцсет|лендинг|презентац|бренд|анонс|рассылк|упаковк\S* (бренд|продукт)/i },
  { key: 'designer', label: 'дизайн', kw: /дизайн|иллюстрат|художни/i, task: /дизайн|макет|логотип|вёрстк|верстк|фирменн\S* стил/i },
  { key: 'hr', label: 'подбор людей', kw: /(?:^|[^a-z])hr(?:[^a-z]|$)|кадр|подбор|рекрут|персонал/i, task: /ваканси|собеседован|подбор|нанять|найм|резюме|кандидат|адаптаци\S* сотрудник|штатн/i },
  { key: 'assistant', label: 'организация и бронирования', kw: /помощни|секретар|офис-менедж|администратор|координатор/i, task: /заброниров|бронь|переговорн|билет|гостиниц|отель|трансфер|кейтеринг|пригласи|разослать|организовать встреч/i },
  { key: 'engineer', label: 'техника и производство', kw: /инженер|технолог|конструктор|производств|механик|наладчик|электронщик/i, task: /оборудован|чертёж|чертеж|конструкторск|техпроцесс|технологич|монтаж|пусконалад|опытн\S* образ|испытан|станк|сборк/i },
  { key: 'quality', label: 'качество и разрешения', kw: /регулятор|сертифик|качеств|регистрационн|регистрац\S*\s+(?:мед|издел|продукц|препарат)|росздрав|(?:^|[^a-zа-я])смк|iso|лицензи/i, task: /сертифик|регистрационн|росздрав|лицензи|декларац|стандарт|(?:^|[^a-zа-я])смк|iso|качеств|разрешен|досье/i },
  { key: 'purchasing', label: 'закупки и логистика', kw: /закуп|снабжен|логист|вэд|импорт|таможен|склад/i, task: /закуп|поставщик|поставк|логист|таможн|доставк|склад|комплектующ|сырь|импорт|инвойс/i },
  { key: 'it', label: 'сайты и программы', kw: /программист|разработчик|айти|(?:^|[^a-z])it(?:[^a-z]|$)|сисадмин|веб/i, task: /сайт|приложени|сервер|домен|интеграц|crm|программ|бот(?=\s|$|а)|настроить (почт|телефони)|(?:^|\s)код(?=\s|$|а)|разработк/i },
  { key: 'builder', label: 'ремонт и стройка', kw: /прораб|строител|ремонт|отделочник|электрик|сантехник|мастер/i, task: /ремонт|отделк|электрик|сантехник|планировк|стройматериал|плитк|мебель собрать|починить/i },
  { key: 'realty', label: 'недвижимость', kw: /риелтор|риэлтор|недвижимост|аренд/i, task: /помещени|(найти|снять|подобрать)\s+(квартир|офис|дом|склад)/i },
  { key: 'manager', label: 'управление проектами', kw: /руководител|директор|управля|менеджер проект|заместител|партнёр|партнер/i },
  { key: 'doctor', label: 'медицина', kw: /врач|медик|доктор|медицин|хирург|эндоскопист/i, task: /клиническ|врач|медицинск\S* (эксперт|консульт)/i },
  { key: 'driver', label: 'водит машину', kw: /водител|за рулём|за рулем|машин|авто/i, task: /отвезти|забрать (из|с|от)|встретить в аэропорт|подвезти|шиномонтаж|резин|шин[уы]?(?=\s|$)|техосмотр|автосервис|(?:^|\s)то(?=\s|$)/i },
  { key: 'cook', label: 'готовит', kw: /готовит|повар|кулинар|выпечк|печёт|печет/i, task: /приготов|испечь|ужин на|торт|пирог/i },
  { key: 'home', label: 'домашние дела и покупки', kw: /жена|муж|мама|мать|папа|отец|брат|сестра|друг|подруга|сосед|няня|домработ|тётя|тетя|дядя|бабушк|дедушк|родственни|домашн|покупк/i, task: /купить|продукт|магазин|аптек|посылк|химчистк|оплатить (кружок|садик|школ|коммунал)|убрать|уборк|прачечн/i },
  { key: 'kid', label: 'учёба и свои дела', kw: /сын|дочь|ребёнок|ребенок|школьни|внук|внучк/i, task: /урок|домашн\S* задан|упражнен|прочитать главу|убрать комнат|кружок|тренировк/i },
]

const byKey = new Map(ROLES.map((r) => [r.key, r]))
export const ROLE_KEYS: string[] = ROLES.map((r) => r.key)
export const roleLabel = (key?: string): string => (key && byKey.get(key)?.label) || ''

/** Подсказки навыков для профиля: то, что ассистент умеет сопоставлять с делами. */
export const SKILL_HINTS: string[] = ROLES.filter((r) => r.key !== 'kid').map((r) => r.label)

/** Возраст из строки «Дочь, 11 лет»; undefined — не указан. */
export function ageOf(p: Pick<Person, 'role'>): number | undefined {
  const m = p.role.match(/(\d{1,2})\s*(?:лет|года|год)(?=[^а-яё]|$)/i)
  return m ? Number(m[1]) : undefined
}
export const isChild = (p: Pick<Person, 'role'>): boolean => (ageOf(p) ?? 99) < 14

/** Какая роль нужна для дела, судя по названию. */
export function roleOfText(title: string): string | undefined {
  return ROLES.find((r) => r.task?.test(title))?.key
}

export interface Candidate {
  person: Person
  score: number
  /** Объяснение простыми словами: почему ассистент предлагает этого человека. */
  why: string
}

export interface SuggestContext {
  people: Person[]
  tasks: Task[]
  spaceId: string
  now?: Date
}

/** Насколько профиль человека подходит роли: 3 — навык указан, 2 — видно по должности или родству, 1 — по запомненным фактам. */
function strength(p: Person, role: RoleDef): { level: number; hit: string } {
  const skill = p.skills.find((s) => s.toLowerCase() === role.label || role.kw.test(s))
  if (skill) return { level: 3, hit: `навык «${skill}»` }
  if (role.kw.test(p.role)) return { level: 2, hit: p.role.trim().toLowerCase() }
  const fact = p.facts.find((f) => role.kw.test(f))
  if (fact) return { level: 1, hit: `вы запомнили: «${fact}»` }
  return { level: 0, hit: '' }
}

/**
 * Кому можно поручить дело с такой ролью. Сначала те, у кого роль видна в профиле,
 * затем учитываются надёжность и загрузка. Пустой список значит, что подходящего человека нет.
 */
export function candidates(roleKey: string | undefined, ctx: SuggestContext, title = ''): Candidate[] {
  const role = roleKey ? byKey.get(roleKey) : undefined
  if (!role) return []
  const now = ctx.now ?? new Date()
  const out: Candidate[] = []
  for (const p of ctx.people) {
    if (p.consent.status === 'stopped') continue
    const child = isChild(p)
    if (child !== (role.key === 'kid')) continue
    const s = strength(p, role)
    if (!s.level) continue
    const r = reliability(p.id, ctx.tasks, now)
    const parts = [s.hit]
    if (r.score !== null) parts.push(`${r.score}% в срок`)
    else parts.push('поручений ещё не было')
    parts.push(r.active ? `${r.active} ${plural(r.active, ['дело', 'дела', 'дел'])} в работе` : 'сейчас без поручений')
    // Упоминание человека по смыслу дела усиливает совпадение («Английский» у Маши)
    const bonus = title && p.facts.some((f) => title.toLowerCase().split(/\s+/).some((w) => w.length > 4 && f.toLowerCase().includes(w.slice(0, 5)))) ? 0.4 : 0
    const score = s.level + (r.score ?? 70) / 100 - Math.min(r.active, 6) * 0.15 + (p.spaceId === ctx.spaceId ? 0.3 : 0) + bonus
    out.push({ person: p, score, why: parts.join(' · ') })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** Подсказка для обычного дела: кому его можно поручить. */
export function suggestFor(title: string, ctx: SuggestContext): Candidate | undefined {
  const key = roleOfText(title)
  return key ? candidates(key, ctx, title)[0] : undefined
}
