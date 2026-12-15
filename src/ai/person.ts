// Человек со слов: владелец рассказывает как угодно, ассистент сам раскладывает по полям.
// «Это Ахмет Йылмаз, мой менеджер по продажам, сильный в переговорах, пиши ему в WhatsApp +90 555 123 45 67, на вы».
// Чего не хватает — возвращаем списком вопросов, чтобы спросить кнопками. Работает без сети, по правилам.

import type { Channel } from '../types'

export type GroupHint = 'Дом' | 'Офис' | 'Друзья'

export interface PersonRead {
  name?: string
  role?: string
  /** Кем приходится владельцу: жена, сын, коллега. */
  relation?: string
  group?: GroupHint
  channel?: Channel
  contact?: string
  formal?: boolean
  callName?: string
  birthday?: string // MM-DD
  skills: string[]
  facts: string[]
}

export type Missing = 'name' | 'contact' | 'group' | 'formal'

const FAMILY = ['жена', 'муж', 'сын', 'дочь', 'дочка', 'мама', 'мать', 'папа', 'отец', 'брат', 'сестра', 'бабушка', 'дедушка', 'дядя', 'тётя', 'тетя', 'племянник', 'племянница', 'тесть', 'тёща', 'теща', 'свекровь', 'свёкор', 'зять', 'невестка', 'внук', 'внучка', 'няня', 'домработница']
const FRIENDS = ['друг', 'подруга', 'приятель', 'приятельница', 'сосед', 'соседка', 'знакомый', 'знакомая', 'одноклассник', 'однокурсник', 'кум', 'кума']
const WORK = ['коллега', 'партнёр', 'партнер', 'сотрудник', 'сотрудница', 'помощник', 'помощница', 'ассистент', 'секретарь', 'менеджер', 'бухгалтер', 'юрист', 'водитель', 'подрядчик', 'директор', 'руководитель', 'дизайнер', 'программист', 'разработчик', 'маркетолог', 'курьер', 'логист', 'кладовщик', 'прораб', 'продавец', 'администратор', 'аналитик', 'инженер', 'риелтор', 'риэлтор', 'электрик', 'сантехник', 'мастер', 'повар', 'официант', 'оператор', 'специалист', 'клиент', 'поставщик', 'стажёр', 'стажер', 'заместитель', 'зам', 'начальник', 'тренер', 'репетитор', 'учитель', 'врач']
const ROLE_RE = new RegExp(`(?<![а-яёa-z])(${[...FAMILY, ...FRIENDS, ...WORK].join('|')})(?:[а-яё]{0,3})(?![а-яё])((?:\\s+по\\s+[а-яё]+)?)`, 'i')
const MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма[йя]', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр']
const NOT_NAME = /^(Это|Его|Её|Ее|Зовут|Мой|Моя|Мое|Моё|Наш|Наша|Он|Она|В|На|Пиши|Пишите|Добавь|Добавить|Запиши|Новый|Новая|Человек|Сотрудник|Сотрудница|WhatsApp|Telegram|Телеграм|Ватсап)$/

const base = (w: string) => {
  // Падеж роли к именительному: «менеджером» → «менеджер», «сестрой» → «сестра»
  const l = w.toLowerCase()
  return [...FAMILY, ...FRIENDS, ...WORK].find((x) => l.startsWith(x.slice(0, Math.max(3, x.length - 1)))) ?? l
}

export function readPerson(input: string): PersonRead {
  const raw = input.replace(/\s+/g, ' ').trim()
  const out: PersonRead = { skills: [], facts: [] }
  if (!raw) return out

  // Контакты
  const tg = raw.match(/@([A-Za-z0-9_]{4,32})/)
  const mail = raw.match(/[\w.+-]+@[\w-]+\.[\w.]+/)
  const phone = raw.match(/\+?\d[\d\s()-]{8,}\d/)
  if (mail) { out.contact = mail[0]; out.channel = 'email' }
  if (tg && !mail) { out.contact = '@' + tg[1]; out.channel = 'telegram' }
  if (phone && !out.contact) out.contact = phone[0].replace(/[^\d+]/g, '')
  if (/whats\s?app|ватс?ап|вотсап|вацап|в\s+вц/i.test(raw)) out.channel = 'whatsapp'
  else if (/telegram|телеграм|телеге|телега|в\s+тг\b/i.test(raw)) out.channel = 'telegram'
  else if (/почт|e-?mail|имейл|мейл/i.test(raw) && !out.channel) out.channel = 'email'
  if (out.contact && !out.channel) out.channel = 'whatsapp'

  // Имя: «зовут Ахмет», «это Ахмет», иначе первые слова с большой буквы
  const clean = raw.replace(/@\w+|[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s()-]{8,}\d/g, ' ')
  const named = clean.match(/(?:зовут|это|имя)\s+([А-ЯЁA-Z][а-яёa-z-]+(?:\s+[А-ЯЁA-Z][а-яёa-z-]+)?)/)
  if (named) out.name = named[1]
  else {
    const caps = clean.split(/[\s,.;:—–-]+/).filter(Boolean)
    const i = caps.findIndex((w) => /^[А-ЯЁA-Z][а-яёa-z]+$/.test(w) && !NOT_NAME.test(w))
    if (i >= 0) out.name = /^[А-ЯЁA-Z][а-яёa-z]+$/.test(caps[i + 1] ?? '') && !NOT_NAME.test(caps[i + 1]) && !ROLE_RE.test(caps[i + 1]) ? `${caps[i]} ${caps[i + 1]}` : caps[i]
  }
  // «Ахмета» после «зовут» не бывает, но «добавь Ахмета» — бывает: убираем окончание винительного у мужских имён
  if (out.name && /^добав|^запиш/i.test(raw) && /[^и]а$/.test(out.name.split(' ')[0])) {
    const first = out.name.split(' ')[0]
    if (/(та|да|ра|ла|на|ма|са|ва)$/.test(first) && !/(Дина|Лейла|Анна|Мира|Сара|Яна|Ира|Вера|Нина|Алла|Эльмира|Камила|Мадина|Зарина|Амина)$/.test(first)) out.name = out.name.replace(first, first.slice(0, -1))
  }

  // Кто он
  const role = clean.match(ROLE_RE)
  if (role) {
    const r = base(role[1]) + (role[2] ?? '')
    out.relation = r.trim()
    const l = base(role[1])
    out.group = FAMILY.includes(l) ? 'Дом' : FRIENDS.includes(l) ? 'Друзья' : 'Офис'
  }
  const job = clean.match(/(?:работает|трудится)\s+([а-яё]+(?:\s+по\s+[а-яё]+)?)/i)?.[1]
  const jobN = job ? base(job.split(' ')[0]) + (job.includes(' по ') ? ' ' + job.split(' ').slice(1).join(' ') : '') : undefined
  out.role = [out.relation, jobN && jobN !== out.relation ? jobN : undefined].filter(Boolean).join(', ') || undefined
  if (/(в|из)\s+офис|с\s+работы|по\s+работе/i.test(raw)) out.group = 'Офис'
  if (/из\s+дома|домашн|семь/i.test(raw) && !out.group) out.group = 'Дом'
  const explicit = raw.match(/(?:в\s+группу|группа)\s+«?([А-ЯЁа-яё]+)/i)?.[1]
  if (explicit && /^(дом|офис|друзья)$/i.test(explicit)) out.group = (explicit[0].toUpperCase() + explicit.slice(1).toLowerCase()) as GroupHint

  // Ты или вы
  if (/на\s+«?вы»?|обращаться\s+на\s+вы|по\s+имени[- ]отчеству/i.test(raw)) out.formal = true
  else if (/на\s+«?ты»?/i.test(raw)) out.formal = false
  else if (out.group === 'Дом' || out.group === 'Друзья') out.formal = false

  // Как называть
  const call = raw.match(/(?:называ(?:й|ть|ю)|зову|зовём|зовем)\s+(?:его|её|ее|их)?\s*«?([А-ЯЁ][а-яё-]+)/)
  if (call && call[1] !== out.name?.split(' ')[0]) out.callName = call[1]

  // День рождения: «день рождения 5 марта», «родился 12.04»
  const bd = raw.match(new RegExp(`(?:день\\s+рождения|родил(?:ся|ась)|др)\\D{0,6}(\\d{1,2})(?:\\s+(${MONTHS.join('|')})[а-я]*|[./](\\d{1,2}))`, 'i'))
  if (bd) {
    const d = Number(bd[1])
    const m = bd[3] ? Number(bd[3]) : MONTHS.findIndex((x) => new RegExp('^' + x, 'i').test(bd[2])) + 1
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) out.birthday = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  // Умения и что важно помнить
  for (const s of raw.split(/[,.;]\s*|\s+и\s+(?=(?:умеет|знает|отвечает|сильн|хорошо|может))/i)) {
    const sk = s.match(/(?:умеет|может|разбирается\s+в|отвечает\s+за|силь(?:ён|на|ный|ная)\s+в|хорош(?:о|ий|ая)\s+(?:знает|умеет|в)?)\s+(.+)/i)?.[1]
    if (sk) { out.skills.push(sk.trim()); continue }
    const fact = s.trim()
    if (fact.length > 6 && /(живёт|живет|любит|не\s+любит|аллерги|учится|ходит|занимается|просил|важно|у\s+него|у\s+неё|у\s+нее|есть)/i.test(fact)) out.facts.push(fact.charAt(0).toUpperCase() + fact.slice(1))
  }
  return out
}

/** Что ещё спросить, чтобы человек был готов к поручениям. */
export function missingOf(p: PersonRead): Missing[] {
  const m: Missing[] = []
  if (!p.name) m.push('name')
  if (!p.contact) m.push('contact')
  if (!p.group) m.push('group')
  if (p.formal === undefined) m.push('formal')
  return m
}

/** Варианты для колеса «Кто это»: родные, друзья, работа. Последний пункт — свой вариант. */
export const ROLE_WHEEL: [string, string[]][] = [
  ['Семья', ['жена', 'муж', 'сын', 'дочь', 'мама', 'папа', 'брат', 'сестра', 'бабушка', 'дедушка', 'няня']],
  ['Друзья', ['друг', 'подруга', 'сосед', 'знакомый']],
  ['Работа', ['сотрудник', 'менеджер', 'менеджер по продажам', 'бухгалтер', 'юрист', 'помощник', 'водитель', 'дизайнер', 'программист', 'маркетолог', 'курьер', 'логист', 'директор', 'партнёр', 'подрядчик', 'мастер', 'клиент', 'поставщик']],
]
