// База знаний ассистента: бытовые планы. Поездки, выпечка, праздники, ремонт, учёба, переезд, крупные покупки.

import { addDays, parseDate, startOfDay } from '../dates'
import { cityByName, dishOf, flightLinks, hotelLinks, RECIPES, routeLink, routeOf, searchLink, shoppingList, trainLinks, type Recipe } from '../life'
import { helpFor } from '../help'
import { styleOf } from '../style'
import { daysTo, deadlineOf, has, one, q, qDeadline, qWhen, st, type Archetype, type Blueprint, type PlanQuestion, type StepDef } from '../planner'
import type { Prepared } from '../../types'

const text = (title: string, body: string, note = 'Черновик из моего шаблона: замените текст в квадратных скобках на свои данные.'): Prepared => ({ kind: 'text', title, text: body, note })
const list = (title: string, items: string[], note?: string): Prepared => ({ kind: 'list', title, items, note })

const dm = (d: Date) => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
const dayGap = (later: Date, earlier: Date) => Math.round((startOfDay(later).getTime() - startOfDay(earlier).getTime()) / 864e5)
const nextWeekday = (now: Date, wd: number) => addDays(startOfDay(now), (wd - now.getDay() + 7) % 7 || 7)
const at = (d: Date, h: number, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x }
/** Привязка шага к моменту относительно события: за сколько дней и в какое время. */
const pin = (event: Date, when: Date) => ({ before: dayGap(event, when), atMin: when.getHours() * 60 + when.getMinutes() })

const MONTH_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре']
function monthOf(title: string, now: Date): Date | undefined {
  const i = MONTH_PREP.findIndex((m) => new RegExp(`(?:^|\\s)в\\s+${m}(?=[^а-яё]|$)`, 'i').test(title))
  if (i < 0) return undefined
  return new Date(now.getFullYear() + (i < now.getMonth() ? 1 : 0), i, 1, 12)
}

/** Дата из ответа на вопрос «когда»: готовые варианты или своя дата. */
function whenOf(answer: string, now: Date, base?: Date): Date | undefined {
  if (!answer) return undefined
  if (answer === 'today') return startOfDay(now)
  if (answer === 'tomorrow') return addDays(startOfDay(now), 1)
  if (answer === 'fri') return nextWeekday(now, 5)
  if (answer === 'sat') return nextWeekday(now, 6)
  if (answer === 'sun') return nextWeekday(now, 0)
  if (base && answer === 'early') return new Date(base.getFullYear(), base.getMonth(), 5, 12)
  if (base && answer === 'mid') return new Date(base.getFullYear(), base.getMonth(), 15, 12)
  if (base && answer === 'late') return new Date(base.getFullYear(), base.getMonth(), 25, 12)
  return deadlineOf(answer, now)
}

// ───── Поездка ─────

const NOT_TRAVEL = /театр|кино(?=[^а-яё]|$)|концерт|матч|выставк|музе[йя]|цирк|шоу|спектакл|фестивал|лотере/i

const trip: Archetype = {
  id: 'trip',
  label: 'Поездка',
  home: true,
  match: /билет|слетать|полет(?:еть|им|ит|ишь)|лететь|летим|съездить|поехать|едем\s+в|поездк|путешеств|в\s+отпуск|отпуск\s+в|командировк/i,
  questions(title, ctx) {
    const r = routeOf(title)
    const d = parseDate(title, ctx.now)
    const month = monthOf(title, ctx.now)
    const qs: PlanQuestion[] = []
    const cityOpts = (names: string[]): [string, string][] => names.map((n) => [n, n])
    if (!r.to) qs.push(q('to', 'Куда едем?', cityOpts(['Стамбул', 'Дубай', 'Сочи', 'Санкт-Петербург', 'Анталья']), { free: 'text', freeLabel: 'Другой город' }))
    if (!r.from && !ctx.settings.city) qs.push(q('from', 'Откуда выезжаете?', cityOpts(['Москва', 'Санкт-Петербург', 'Стамбул', 'Дубай', 'Алматы']), { free: 'text', freeLabel: 'Другой город', hint: 'Запомню город и больше не спрошу.' }))
    if (!d.date) {
      if (month) qs.push(q('date', `Когда туда? Вы назвали месяц: ${month.toLocaleDateString('ru-RU', { month: 'long' })}.`, [['early', 'В начале месяца'], ['mid', 'В середине'], ['late', 'В конце']], { free: 'date', freeLabel: 'Точная дата' }))
      else qs.push(q('date', 'Когда туда?', [['fri', 'В ближайшую пятницу'], ['sat', 'В субботу'], ['w2', 'Через две недели'], ['m1', 'Через месяц']], { free: 'date', freeLabel: 'Точная дата' }))
    }
    qs.push(q('back', 'Когда обратно?', [['oneway', 'В одну сторону'], ['3', 'Через 3 дня'], ['7', 'Через неделю'], ['14', 'Через две недели']], { free: 'date', freeLabel: 'Точная дата' }))
    qs.push(q('pax', 'Сколько человек едет?', [['1', 'Я один'], ['2', 'Двое'], ['3', 'Трое'], ['4', 'Четверо']]))
    qs.push(q('need', 'Что ещё подготовить?', [['hotel', 'Жильё'], ['insurance', 'Страховку'], ['transfer', 'Трансфер'], ['visa', 'Визу']], { multi: true, hint: 'Можно выбрать несколько или пропустить.' }))
    return qs
  },
  build(title, a, ctx): Blueprint {
    const now = ctx.now
    const r = routeOf(title)
    const to = r.to?.name ?? one(a, 'to') ?? ''
    const from = r.from?.name ?? (one(a, 'from') || ctx.settings.city || '')
    const depart = parseDate(title, now).date ?? whenOf(one(a, 'date'), now, monthOf(title, now)) ?? addDays(startOfDay(now), 14)
    depart.setHours(12, 0, 0, 0)
    const backAns = one(a, 'back')
    const back = !backAns || backAns === 'oneway' ? undefined : /^\d+$/.test(backAns) ? addDays(depart, Number(backAns)) : deadlineOf(backAns, now)
    const pax = Number(one(a, 'pax') || '1')
    const mode = /поезд|ж\/?д(?=[^а-яё]|$)|электричк/i.test(title) ? 'train' : /на\s+машине|за\s+рул|на\s+авто/i.test(title) ? 'car' : 'plane'
    const days = dayGap(depart, now)
    const route = `${from || 'ваш город'} — ${to || 'место назначения'}`
    const dates = `${dm(depart)}${back ? ' — ' + dm(back) : ''}`
    const s: StepDef[] = []
    const assumptions: string[] = []
    const warnings: string[] = []
    const soon = Math.max(days - 1, 0)

    const links = mode === 'plane' ? flightLinks(from, to, depart, back, pax) : mode === 'train' ? trainLinks(from, to, depart) : [routeLink(from, to)]
    const honest = 'Я подставил ваши города и даты в поиск. Цены и места увидите на сайте: сам покупать билеты я пока не могу.'
    if (mode === 'car') {
      s.push(st('route', 0, `Маршрут на машине: ${route}`, 0, 'ai', { prepared: { kind: 'links', title: 'Маршрут', links, note: 'Время в пути и пробки смотрите на карте перед выездом.' } }))
      s.push(st('car', 0, 'Проверить машину перед дорогой', 1, 'me', { before: Math.min(soon, 3), role: 'driver', sub: ['Масло, шины, омывайка', 'Страховка и документы на машину', 'Заправиться', 'Аптечка, зарядка, вода'] }))
    } else {
      s.push(st('search', 0, `Поиск билетов: ${route}, ${dates}`, 0, 'ai', { prepared: { kind: 'links', title: mode === 'plane' ? 'Билеты на самолёт' : 'Билеты на поезд', links, note: honest } }))
      s.push(st('buy', 0, 'Выбрать билеты и оплатить', 1, 'me', { before: soon, after: ['search'], crit: 'Билеты куплены, маршрутная квитанция в почте', note: 'Откройте подготовленный поиск в карточке шага «Поиск билетов».' }))
    }
    s.push(st('docs', 0, 'Проверить документы', 1, 'me', { before: soon, sub: ['Паспорт действует весь срок поездки, для заграницы лучше ещё полгода после', 'Нужна ли виза или электронное разрешение', 'Документы детей, если едут с вами', 'Права, если планируете брать машину'] }))
    if (has(a, 'need', 'visa')) {
      s.push(st('visa', 0, 'Подать документы на визу', 7, 'me', { before: Math.min(30, soon), crit: 'Документы поданы, известна дата готовности' }))
      if (days < 21) warnings.push('До поездки меньше трёх недель: визу можно не успеть. Проверьте сроки рассмотрения сегодня.')
    }
    if (has(a, 'need', 'hotel')) {
      s.push(st('hotels', 1, `Поиск жилья: ${to}, ${dates}`, 0, 'ai', { prepared: { kind: 'links', title: 'Жильё', links: hotelLinks(to, depart, back, pax), note: 'Я подставил город, даты и число гостей. Выбор и бронирование за вами.' } }))
      s.push(st('book', 1, 'Выбрать и забронировать жильё', 1, 'me', { before: Math.max(soon - 1, 0), after: ['hotels'], role: 'assistant' }))
    }
    if (has(a, 'need', 'insurance')) s.push(st('ins', 1, 'Оформить страховку путешественника', 1, 'me', { before: Math.min(3, soon) }))
    if (has(a, 'need', 'transfer')) s.push(st('transfer', 1, 'Заказать трансфер из аэропорта', 1, 'me', { before: Math.min(2, soon), role: 'assistant' }))
    s.push(st('packlist', 2, 'Список вещей в дорогу', 0, 'ai', { prepared: list('Что взять с собой', ['Паспорт, билеты, страховка (копии в телефоне)', 'Банковские карты и немного наличных', 'Телефон, зарядка, переходник для розеток', 'Лекарства, которые принимаете, и аптечка', 'Одежда по погоде на каждый день и одна тёплая вещь', 'Удобная обувь', 'Гигиенические принадлежности в прозрачном пакете для ручной клади', ...(pax > 1 ? ['Документы и вещи тех, кто едет с вами'] : [])], 'Общий список: добавьте своё.') }))
    s.push(st('pack', 2, 'Собрать вещи', 1, 'me', { before: Math.min(1, days), after: ['packlist'] }))
    if (mode === 'plane') s.push(st('checkin', 2, 'Пройти онлайн-регистрацию на рейс', 0, 'me', { ...pin(depart, at(addDays(depart, -Math.min(1, days)), 10)), durationMin: 10 }))
    s.push(st('go', 2, `Выезд: ${route}`, 0, 'me', { before: 0, note: 'Время выезда впишите после покупки билетов: я напомню заранее.' }))

    if (!from) assumptions.push('Не знаю, откуда вы выезжаете: впишите город в настройках, и я подставлю его в поиск.')
    else if (!r.from && !one(a, 'from')) assumptions.push(`Выезд из города ${from}: он записан в настройках.`)
    if (!cityByName(to) && mode === 'plane') assumptions.push(`Город «${to}» мне пока незнаком: поиск открою по названию, без кода аэропорта.`)
    if (days < 0) warnings.push('Дата выезда уже прошла: поправьте её.')
    return {
      title: `Поездка: ${route}, ${dates}`,
      phases: ['Билеты и документы', 'Жильё и дорога', 'Перед выездом'].filter((_, i) => s.some((x) => x.phase === i)),
      steps: renumber(s), assumptions, warnings, eventDate: depart,
    }
  },
}

/** Убирает пустые этапы: номера этапов у шагов идут подряд. */
function renumber(steps: StepDef[]): StepDef[] {
  const used = [...new Set(steps.map((s) => s.phase))].sort((a, b) => a - b)
  return steps.map((s) => ({ ...s, phase: used.indexOf(s.phase) }))
}

// ───── Выпечка и готовка ─────

const recipeIn = (title: string): Recipe | undefined => RECIPES.find((r) => r.match.test(title))

const cooking: Archetype = {
  id: 'cooking',
  label: 'Готовим',
  home: true,
  match: /(испечь|сварить|пожарить|запечь|напечь)\s+\S+|приготовить\s+(?:\S+\s+){0,2}(ужин|обед|завтрак|торт|пирог|суп|борщ|плов|салат|блюд|мясо|рыб|десерт|хлеб|блин|сырник|пицц|паст[уы]|куриц|шашлык|чизкейк|медовик|наполеон|шарлотк)|(сделать|хочу)\s+(?:\S+\s+){0,2}(торт|пирог|хлеб|блин|сырник|чизкейк|медовик|наполеон|шарлотк)/i,
  questions(title, ctx) {
    const qs: PlanQuestion[] = []
    const known = recipeIn(title)
    if (!known) {
      if (/торт|пирог|десерт|выпечк|сладк/i.test(title)) qs.push(q('dish', 'Какой торт?', RECIPES.filter((r) => r.group === 'cake').map((r) => [r.id, r.name] as [string, string]), { free: 'text', freeLabel: 'Другой' }))
      else if (/хлеб|булк|батон/i.test(title)) qs.push(q('dish', 'Какой хлеб?', RECIPES.filter((r) => r.group === 'bread').map((r) => [r.id, r.name] as [string, string]), { free: 'text', freeLabel: 'Другой' }))
    }
    const group = known?.group ?? (/хлеб|булк|батон/i.test(title) ? 'bread' : 'cake')
    if (group !== 'bread') qs.push(q('size', 'На сколько человек?', [['s', '4–6'], ['m', '8–10'], ['l', '12 и больше']]))
    if (!parseDate(title, ctx.now).date) {
      const late = ctx.now.getHours() >= 15
      qs.push(q('serve', 'Когда подавать?', [...(late ? [] : [['today', 'Сегодня вечером'] as [string, string]]), ['tomorrow', 'Завтра'], ['sat', 'В субботу'], ['sun', 'В воскресенье']], { free: 'date', freeLabel: 'Другой день' }))
    }
    return qs
  },
  build(title, a, ctx): Blueprint {
    const now = ctx.now
    const dishAns = one(a, 'dish')
    const r = recipeIn(title) ?? RECIPES.find((x) => x.id === dishAns) ?? (dishAns ? recipeIn(dishAns) : undefined)
    const parsed = parseDate(title, now)
    let serve = parsed.date ?? whenOf(one(a, 'serve') || 'tomorrow', now) ?? addDays(startOfDay(now), 1)
    if (!parsed.hasTime) serve = at(serve, 19)
    const who = one(a, 'size')
    const factor = who === 's' ? 0.5 : who === 'l' ? 1.5 : 1
    const verb = /испечь|торт|пирог|хлеб|выпечк/i.test(title) || r?.group !== 'other' ? 'Испечь' : 'Приготовить'
    const s: StepDef[] = []
    const assumptions: string[] = []
    const warnings: string[] = []

    if (!r) {
      const dish = dishAns && !RECIPES.some((x) => x.id === dishAns) ? dishAns : dishOf(title) || 'блюдо'
      s.push(st('find', 0, `Поиск рецепта: ${dish}`, 0, 'ai', { prepared: { kind: 'links', title: 'Рецепты', links: [searchLink('Рецепты с фото и отзывами', `${dish} рецепт пошагово`)], note: `Рецепта «${dish}» нет в моей встроенной базе. Я подготовил поиск; с подключением ИИ пришлю рецепт и список продуктов сам.` } }))
      s.push(st('pick', 0, 'Выбрать рецепт и проверить, что есть дома', 0, 'me', { ...pin(serve, new Date(Math.max(now.getTime() + 3600e3, serve.getTime() - 26 * 3600e3))), after: ['find'] }))
      s.push(st('shop', 0, 'Купить недостающие продукты', 0, 'home', { ...pin(serve, new Date(Math.max(now.getTime() + 2 * 3600e3, serve.getTime() - 5 * 3600e3))) }))
      s.push(st('cook', 1, `${verb} ${dish}`, 0, 'me', { ...pin(serve, new Date(serve.getTime() - 3600e3)), role: 'cook', durationMin: 90 }))
      return { title: `${verb} ${dish}: ${dm(serve)}`, phases: ['Продукты', 'Готовим'], steps: s, assumptions: [], warnings, eventDate: serve }
    }

    const cookEnd = new Date(serve.getTime() - r.restHours * 3600e3)
    const cookStart = new Date(cookEnd.getTime() - r.activeMin * 60000)
    const shopDue = new Date(cookStart.getTime() - 3600e3)
    const scale = factor === 1 ? '' : factor < 1 ? ' (половина рецепта)' : ' (полторы порции рецепта)'
    s.push(st('list', 0, `Список продуктов: ${r.name.toLowerCase()}${scale}`, 0, 'ai', { prepared: list(`Продукты: ${r.name}`, shoppingList(r, factor), 'Отметьте то, что уже есть дома: в деле «Купить продукты» список можно вычёркивать.') }))
    s.push(st('shop', 0, `Купить продукты: ${r.acc}`, 0, 'home', { ...pin(serve, shopDue < now ? new Date(now.getTime() + 3600e3) : shopDue), after: ['list'], sub: shoppingList(r, factor), durationMin: 40 }))
    s.push(st('recipe', 1, `Рецепт по шагам: ${r.name.toLowerCase()}`, 0, 'ai', { prepared: list(`${r.name}: как готовить`, r.steps, `На ${r.serves}. У плиты около ${Math.round(r.activeMin / 10) * 10} минут${r.restHours ? `, потом ${r.restHours} ч на отдых` : ''}.`) }))
    s.push(st('cook', 1, `${verb} ${r.acc}`, 0, 'me', { ...pin(serve, cookStart < now ? new Date(now.getTime() + 2 * 3600e3) : cookEnd), after: ['shop', 'recipe'], role: 'cook', sub: r.steps, durationMin: r.activeMin, crit: undefined }))
    if (r.restHours >= 2) s.push(st('serve', 1, 'Достать и подать', 0, 'me', { ...pin(serve, serve), durationMin: 10 }))

    if (cookStart < now) warnings.push(`Времени впритык: на ${r.acc} нужно около ${Math.round((r.activeMin / 60 + r.restHours) * 2) / 2} ч вместе с отдыхом${r.restHours >= 6 ? ' (пропитка и охлаждение)' : ''}. К выбранному времени может не успеть настояться: перенесите подачу или начните прямо сейчас.`)
    else if (r.restHours >= 6) assumptions.push(`${r.name} должен постоять ${r.restHours} ч, поэтому готовим заранее: закончить нужно к ${cookEnd.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}, ${dm(cookEnd)}.`)
    if (factor !== 1) assumptions.push(factor < 1 ? 'Половина рецепта: возьмите форму или коржи диаметром 16–18 см.' : 'Полторы порции: форма 26–28 см или два торта поменьше.')
    assumptions.push('Рецепт из моей встроенной базы: классические пропорции.')
    return { title: `${r.name}: ${dm(serve)}`, phases: ['Продукты', 'Готовим'], steps: s, assumptions, warnings, eventDate: serve }
  },
}

// ───── Праздник или мероприятие ─────

const event: Archetype = {
  id: 'event',
  label: 'Праздник',
  home: true,
  match: /(организовать|провести|устроить|подготовить|отпраздновать|отметить|спланировать)\s+(?:\S+\s+){0,3}(мероприят|конференц|свадьб|день\s+рождени|юбиле|корпоратив|праздник|вечеринк|банкет|тимбилдинг|новый\s+год|годовщин|выпускн|семинар|форум|детск\S+\s+праздник)/i,
  questions(title, ctx) {
    const qs: PlanQuestion[] = []
    if (!parseDate(title, ctx.now).date) qs.push(qWhen('Когда событие?', [['w2', 'Через две недели'], ['m1', 'Через месяц'], ['m2', 'Через два месяца'], ['m3', 'Через три месяца']], 'date'))
    qs.push(q('guests', 'Сколько гостей?', [['s', 'До 10'], ['m', '10–30'], ['l', '30–100'], ['xl', 'Больше 100']]))
    qs.push(q('place', 'Где проводим?', [['home', 'Дома'], ['hall', 'Ресторан или зал'], ['out', 'На природе'], ['unknown', 'Ещё не решили']]))
    qs.push(q('need', 'Что нужно?', [['food', 'Еда и напитки'], ['host', 'Ведущий и программа'], ['photo', 'Фото и видео'], ['decor', 'Украшение'], ['gifts', 'Подарки']], { multi: true }))
    return qs
  },
  build(title, a, ctx): Blueprint {
    const date = parseDate(title, ctx.now).date ?? deadlineOf(one(a, 'date'), ctx.now) ?? addDays(ctx.now, 30)
    const when = at(date, parseDate(title, ctx.now).hasTime ? date.getHours() : 18)
    const days = dayGap(when, ctx.now)
    const big = has(a, 'guests', 'l') || has(a, 'guests', 'xl')
    const place = one(a, 'place') || 'unknown'
    const need = a.need ?? ['food']
    const b = (n: number) => Math.min(n, Math.max(days - 1, 0))
    const s: StepDef[] = []
    s.push(st('idea', 0, 'Решить формат, бюджет и список гостей', 2, 'me', { before: b(big ? 45 : 21), crit: 'Записаны: формат, сумма, список гостей' }))
    s.push(st('invite', 0, 'Текст приглашения', 0, 'ai', { prepared: text('Приглашение', `[Имя], приглашаем на [событие]!\n\nКогда: ${dm(when)}, ${when.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}\nГде: [адрес]\n\n[Одна тёплая фраза: почему нам важно, чтобы вы были.]\n\nНапишите, пожалуйста, до [дата], сможете ли прийти.`) }))
    if (place !== 'home') s.push(st('venue', 0, place === 'unknown' ? 'Выбрать и забронировать место: сравнить три варианта' : 'Забронировать место и внести предоплату', 5, 'assistant', { before: b(big ? 40 : 18), crit: 'Место забронировано, условия записаны' }))
    s.push(st('send', 0, 'Разослать приглашения и собрать ответы', 3, 'assistant', { before: b(big ? 30 : 14), after: ['invite'], crit: 'Известно, кто придёт' }))
    if (need.includes('food')) s.push(st('menu', 1, place === 'home' ? 'Составить меню и список покупок' : 'Согласовать меню с площадкой или кейтерингом', 3, place === 'home' ? 'cook' : 'assistant', { before: b(10) }))
    if (need.includes('host')) s.push(st('host', 1, 'Найти ведущего и согласовать программу', 7, 'assistant', { before: b(big ? 30 : 14) }))
    if (need.includes('photo')) s.push(st('photo', 1, 'Договориться с фотографом', 5, 'assistant', { before: b(14) }))
    if (need.includes('decor')) s.push(st('decor', 1, 'Украшение: что купить и кто оформляет', 3, 'home', { before: b(5) }))
    if (need.includes('gifts')) s.push(st('gifts', 1, 'Купить подарки', 3, 'home', { before: b(5) }))
    s.push(st('timeline', 2, 'План дня события по минутам', 0, 'ai', { prepared: list('План дня', ['За 3 часа: место готово, техника проверена', 'За 1 час: еда и напитки на месте, музыка включена', 'Начало: встреча гостей', 'Через 30 минут: первое слово и тост', 'Середина: главное событие вечера', 'За 30 минут до конца: торт или финал', 'После: расчёт с площадкой, забрать вещи, написать гостям «спасибо»'], 'Каркас: подставьте своё время и события.') }))
    s.push(st('remind', 2, 'Напомнить гостям за день и подтвердить подрядчиков', 1, 'assistant', { before: b(1) }))
    if (need.includes('food') && place === 'home') s.push(st('shop', 2, 'Купить продукты и напитки', 1, 'home', { before: b(1), after: ['menu'] }))
    s.push(st('day', 2, 'Провести событие', 0, 'me', { before: 0 }))
    const warnings = days < 7 ? ['До события меньше недели: часть сроков я поставил на ближайшие дни, проверьте их.'] : []
    return { phases: ['Основа', 'Наполнение', 'Последние дни'], steps: s, assumptions: [], warnings, eventDate: when }
  },
}

// ───── Ремонт ─────

const renovation: Archetype = {
  id: 'renovation',
  label: 'Ремонт',
  home: true,
  match: /(сделать|начать|закончить|организовать|провести|затеять)\s+(?:\S+\s+){0,2}ремонт|отремонтировать|ремонт\s+(?:в\s+)?(квартир|кухн|ванн|комнат|офис|дом|дач|детск|спальн)/i,
  questions() {
    return [
      q('scope', 'Какой ремонт?', [['light', 'Косметический'], ['full', 'Капитальный'], ['replan', 'С перепланировкой']]),
      q('who', 'Кто делает?', [['crew', 'Бригада'], ['self', 'Сами'], ['unknown', 'Ещё не решили']]),
      q('design', 'Нужен дизайн-проект?', [['yes', 'Да'], ['no', 'Нет, знаем, чего хотим']]),
      qWhen('К какому сроку закончить?', [['m1', 'Через месяц'], ['m2', 'Через два месяца'], ['m3', 'Через три месяца'], ['m6', 'Через полгода'], ['none', 'Срок не жёсткий']]),
    ]
  },
  build(_title, a, ctx): Blueprint {
    const scope = one(a, 'scope') || 'light'
    const who = one(a, 'who') || 'unknown'
    const heavy = scope !== 'light'
    const s: StepDef[] = []
    s.push(st('wish', 0, 'Записать, что хотим получить, комната за комнатой', 2, 'me', { crit: 'Список работ и пожеланий по каждому помещению' }))
    s.push(st('budgetq', 0, 'Статьи сметы', 0, 'ai', { prepared: list('Смета ремонта: что посчитать', ['Демонтаж и вывоз мусора', 'Электрика: кабель, щиток, розетки', 'Сантехника: трубы, приборы', 'Стены, пол, потолок: черновые материалы', 'Чистовая отделка: плитка, краска, обои, покрытие пола', 'Двери и окна', 'Кухня, встроенная мебель, техника', 'Работа бригады', 'Доставка и подъём', 'Запас 15–20%: в ремонте он почти всегда нужен']) }))
    if (has(a, 'design', 'yes')) s.push(st('design', 0, 'Заказать дизайн-проект', 21, 'designer', { after: ['wish'], crit: 'Планировка, развёртки стен, схема электрики и список материалов' }))
    if (scope === 'replan') s.push(st('permit', 0, 'Согласовать перепланировку', 45, 'lawyer', { after: ['wish'], rigid: true, note: 'Порядок согласования зависит от города: уточните у юриста или в управляющей компании.' }))
    const ready = [has(a, 'design', 'yes') ? 'design' : 'wish', ...(scope === 'replan' ? ['permit'] : [])]
    s.push(st('estimate', 0, 'Посчитать смету', 5, 'me', { after: [ready[0], 'budgetq'], crit: 'Смета с запасом, понятно, где можно сэкономить' }))
    if (who !== 'self') {
      s.push(st('crew', 1, 'Выбрать бригаду: сравнить три предложения и посмотреть их объекты', 14, 'builder', { after: ['estimate'], crit: 'Выбрана бригада, есть отзывы живых клиентов' }))
      s.push(st('contract', 1, 'Подписать договор с этапами и оплатой по факту', 3, 'lawyer', { after: ['crew'] }))
    }
    const start = who !== 'self' ? ['contract', ...ready.slice(1)] : ['estimate', ...ready.slice(1)]
    s.push(st('rough', 1, 'Закупить черновые материалы', 5, 'home', { after: start }))
    if (heavy) s.push(st('demo', 2, 'Демонтаж и вывоз мусора', 7, 'builder', { after: ['rough'] }))
    if (heavy) s.push(st('wires', 2, 'Электрика и сантехника', 14, 'builder', { after: ['demo'], crit: 'Проверено до закрытия стен: фото разводки сохранены' }))
    s.push(st('walls', 2, heavy ? 'Черновая отделка: стены, пол, потолок' : 'Подготовка стен и потолка', heavy ? 21 : 7, 'builder', { after: heavy ? ['wires'] : ['rough'] }))
    s.push(st('finishbuy', 2, 'Выбрать и заказать чистовые материалы, двери, кухню', 10, 'me', { after: ['estimate'], note: 'Кухни и двери часто делают 3–6 недель: заказывайте заранее.' }))
    s.push(st('finish', 3, 'Чистовая отделка', heavy ? 21 : 10, 'builder', { after: ['walls', 'finishbuy'] }))
    s.push(st('furn', 3, 'Мебель, свет, техника', 7, 'home', { after: ['finish'] }))
    s.push(st('checklist', 3, 'Чек-лист приёмки', 0, 'ai', { prepared: list('Приёмка ремонта', ['Стены и потолок: ровные, без трещин и пятен, при боковом свете', 'Пол: не скрипит, стыки ровные, плинтус прилегает', 'Плитка: без пустот (простучать), швы ровные', 'Все розетки и выключатели работают, автоматы подписаны', 'Вода: нет течей, хороший напор, слив уходит', 'Двери и окна открываются и закрываются без усилия', 'Вентиляция тянет', 'Мусор вывезен, окна и полы вымыты', 'Получены чеки, гарантия и схема проводки']) }))
    s.push(st('accept', 3, 'Принять работу по чек-листу и закрыть расчёты', 2, 'me', { after: ['furn', 'checklist'], crit: 'Замечания устранены, последний платёж сделан' }))
    return { phases: ['План и смета', 'Подрядчик и материалы', 'Работы', 'Финиш'], steps: s, assumptions: ['Сроки работ средние: бригада назовёт точные после осмотра.'], deadline: deadlineOf(one(a, 'when'), ctx.now) }
  },
}

// ───── Учёба и экзамены ─────

const study: Archetype = {
  id: 'study',
  label: 'Учёба',
  home: true,
  match: /(выучить|подтянуть|освоить)\s+(?:\S+\s+)?(язык|английск|немецк|французск|испанск|турецк|китайск|арабск|итальянск|математик|физик|хими|программирован|python|вождени)|научиться\s+\S+|сдать\s+(?:\S+\s+){0,2}(экзамен|егэ|огэ|ielts|toefl|на\s+права|сесси)|получить\s+(?:\S+\s+){0,2}(права|сертификат|диплом)|подготовить\S*\s+к\s+(экзамен|егэ|огэ|поступлени)/i,
  questions() {
    return [
      q('level', 'С какого уровня начинаем?', [['zero', 'С нуля'], ['some', 'Что-то знаю'], ['good', 'Хороший уровень, нужно дотянуть']]),
      q('time', 'Сколько времени в неделю?', [['2', '2 часа'], ['4', '4 часа'], ['7', 'По часу каждый день']]),
      q('how', 'Как занимаемся?', [['tutor', 'С репетитором'], ['course', 'Курс или школа'], ['self', 'Самостоятельно']]),
      qWhen('К какому сроку нужен результат?', [['m1', 'Через месяц'], ['m3', 'Через три месяца'], ['m6', 'Через полгода'], ['y1', 'Через год'], ['none', 'Срок не жёсткий']]),
    ]
  },
  build(_title, a, ctx): Blueprint {
    const how = one(a, 'how') || 'self'
    const s: StepDef[] = []
    s.push(st('goal', 0, 'Записать результат, который можно проверить', 1, 'me', { crit: 'Например: «сдать тест на уровень B1» или «проехать по городу с инструктором без подсказок»' }))
    s.push(st('test', 0, 'Пройти стартовый тест, чтобы знать точку отсчёта', 3, 'me', { after: ['goal'] }))
    if (how === 'tutor') s.push(st('tutor', 0, 'Найти репетитора: три пробных занятия у разных', 14, 'me', { after: ['test'], crit: 'Выбран репетитор, есть расписание' }))
    if (how === 'course') s.push(st('course', 0, 'Выбрать курс: сравнить три по программе и отзывам', 7, 'me', { after: ['test'] }))
    s.push(st('plan', 0, 'Недельный план занятий', 0, 'ai', { prepared: list('Недельный план', has(a, 'time', '7') ? ['Каждый день: 40 минут нового материала и 20 минут повторения', 'Суббота: большой блок практики', 'Воскресенье: проверка недели по тесту'] : ['Два-три занятия в постоянные дни и часы', 'Между занятиями: 15 минут повторения в день', 'Раз в неделю: короткий тест по пройденному'], 'Поставьте занятия в одни и те же часы: так их не вытесняют другие дела.') }))
    s.push(st('habit', 1, 'Поставить занятия в календарь и продержаться первые три недели', 21, 'me', { after: ['plan', ...(how === 'tutor' ? ['tutor'] : how === 'course' ? ['course'] : ['test'])], crit: 'Три недели без пропусков' }))
    s.push(st('mid', 1, 'Проверка на середине: тест и разбор слабых мест', 30, 'me', { after: ['habit'] }))
    s.push(st('mock', 2, 'Пробный экзамен в условиях, близких к настоящим', 30, 'me', { after: ['mid'] }))
    s.push(st('fix', 2, 'Закрыть пробелы по итогам пробного экзамена', 14, 'me', { after: ['mock'] }))
    s.push(st('final', 2, 'Итоговая проверка результата', 1, 'me', { after: ['fix'] }))
    return { phases: ['Старт', 'Ритм', 'Финиш'], steps: s, assumptions: ['Если учится ребёнок, переключите шаги на него: я буду напоминать ему и показывать вам прогресс.'], deadline: deadlineOf(one(a, 'when'), ctx.now) }
  },
}

// ───── Переезд ─────

const move: Archetype = {
  id: 'move',
  label: 'Переезд',
  home: true,
  match: /переехать|переезд|перевезти\s+(офис|вещи|семью|мебель)/i,
  questions() {
    return [
      q('what', 'Что перевозим?', [['flat', 'Квартиру'], ['office', 'Офис'], ['city', 'Переезд в другой город или страну']]),
      q('place', 'Новое место уже есть?', [['yes', 'Да'], ['no', 'Нужно найти']]),
      qWhen('Когда переезд?', [['w2', 'Через две недели'], ['m1', 'Через месяц'], ['m2', 'Через два месяца'], ['m3', 'Через три месяца']]),
    ]
  },
  build(_title, a, ctx): Blueprint {
    const s: StepDef[] = []
    if (has(a, 'place', 'no')) {
      s.push(st('find', 0, 'Найти новое место: посмотреть три варианта', 14, 'realty', { crit: 'Выбран вариант, условия понятны' }))
      s.push(st('deal', 0, 'Проверить и подписать договор', 5, 'lawyer', { after: ['find'] }))
    }
    const ready = has(a, 'place', 'no') ? ['deal'] : []
    s.push(st('sort', 0, 'Разобрать вещи: что везём, что продаём, что выбрасываем', 7, 'me', {}))
    s.push(st('movers', 1, 'Выбрать перевозчика: сравнить три предложения', 5, 'assistant', { after: ready, crit: 'Забронированы машина и грузчики на дату' }))
    s.push(st('boxlist', 1, 'Список для упаковки', 0, 'ai', { prepared: list('Упаковка', ['Коробки, скотч, плёнка, маркеры', 'Подписывать каждую коробку: комната и что внутри', 'Отдельная сумка «первый день»: документы, зарядки, лекарства, посуда на вечер, постель', 'Хрупкое завернуть и подписать', 'Сфотографировать подключение техники перед разборкой', 'Ценное и документы везти с собой']) }))
    s.push(st('pack', 1, 'Упаковать вещи', 5, 'home', { after: ['sort', 'boxlist'] }))
    s.push(st('addr', 1, 'Сменить адрес: банк, доставка, подписки, почта', 3, 'me', { after: ready }))
    if (has(a, 'what', 'city')) s.push(st('docs', 1, 'Документы для нового города: школа, врач, регистрация', 14, 'me', { after: ready }))
    s.push(st('day', 2, 'День переезда', 1, 'me', { after: ['pack', 'movers'] }))
    s.push(st('settle', 2, 'Разобрать коробки и проверить, что всё работает', 7, 'home', { after: ['day'] }))
    s.push(st('old', 2, 'Сдать старое место: уборка, ключи, счётчики', 3, 'me', { after: ['day'] }))
    return { phases: ['Подготовка', 'Сборы', 'Переезд'], steps: s, assumptions: [], deadline: deadlineOf(one(a, 'when'), ctx.now) }
  },
}

// ───── Крупная покупка ─────

const purchase: Archetype = {
  id: 'purchase',
  label: 'Крупная покупка',
  home: true,
  match: /(купить|приобрести|выбрать)\s+(?:\S+\s+){0,2}(машин|автомобил|квартир|дом(?=[^а-яё]|$)|участок|дач[уа]|недвижимост)/i,
  questions(title) {
    const car = /машин|автомобил/i.test(title)
    return [
      q('money', 'Как платим?', car ? [['own', 'Свои деньги'], ['credit', 'Кредит'], ['trade', 'С обменом старой']] : [['own', 'Свои деньги'], ['credit', 'Ипотека'], ['mix', 'Продаём старое и доплачиваем']]),
      q('kind', car ? 'Какая машина?' : 'Что ищем?', car ? [['new', 'Новая'], ['used', 'С пробегом']] : [['new', 'Новостройка'], ['used', 'Вторичное жильё'], ['land', 'Дом или участок']]),
      qWhen('Когда хотите купить?', [['m1', 'В течение месяца'], ['m3', 'За три месяца'], ['m6', 'За полгода'], ['none', 'Срок не жёсткий']]),
    ]
  },
  build(title, a, ctx): Blueprint {
    const car = /машин|автомобил/i.test(title)
    const s: StepDef[] = []
    s.push(st('budget', 0, 'Определить бюджет с учётом всех расходов', 2, 'me', { sub: car ? ['Цена машины', 'Страховка, регистрация, шины', 'Содержание в год'] : ['Цена объекта', 'Налоги, оценка, страховка, риелтор', 'Ремонт и мебель', 'Запас на полгода платежей'] }))
    s.push(st('criteria', 0, 'Критерии выбора', 0, 'ai', { prepared: list('Что важно при выборе', car ? ['Для чего машина: город, трасса, семья, работа', 'Сколько человек и багажа возите обычно', 'Расход, стоимость обслуживания и страховки', 'Надёжность модели и цена запчастей', 'Как быстро и за сколько её потом можно продать'] : ['Район: дорога до работы и школы', 'Площадь и планировка, которые нужны на 5–7 лет', 'Этаж, свет, шум, соседи', 'Состояние дома и двора, парковка', 'Юридическая чистота и история объекта']) }))
    if (!has(a, 'money', 'own')) s.push(st('loan', 0, car ? 'Получить одобрение кредита в двух банках' : 'Получить одобрение ипотеки в двух банках', 10, 'me', { after: ['budget'], rigid: true }))
    s.push(st('search', 1, 'Отобрать пять вариантов и посмотреть лучшие вживую', 21, car ? 'driver' : 'realty', { after: ['budget', 'criteria'], crit: 'Два финалиста с плюсами и минусами' }))
    s.push(st('check', 1, car ? 'Проверить машину: история, диагностика в независимом сервисе' : 'Проверить документы объекта и продавца', 5, car ? 'driver' : 'lawyer', { after: ['search'], crit: 'Письменное заключение: можно брать или нет' }))
    s.push(st('bargain', 2, 'Договориться о цене', 3, 'me', { after: ['check'] }))
    s.push(st('deal', 2, 'Сделка и оплата', 5, car ? 'me' : 'lawyer', { after: ['bargain', ...(has(a, 'money', 'own') ? [] : ['loan'])] }))
    s.push(st('after', 2, car ? 'Страховка, регистрация, первый сервис' : 'Регистрация права, страховка, ключи', 7, 'me', { after: ['deal'], note: 'Сроки страховки и техосмотра я запомню и напомню заранее: скажите мне, когда оформите.' }))
    return { phases: ['Бюджет и критерии', 'Поиск и проверка', 'Сделка'], steps: s, assumptions: [], deadline: deadlineOf(one(a, 'when'), ctx.now) }
  },
}

// ───── Обычная покупка, которую человек сам захотел разложить ─────
// «Купить сыну зимнюю куртку»: без нажатия «Разложить» это одно дело с подсказкой.
// Нажал — спрашиваем то, от чего зависят шаги: где покупаем, что уже известно, к какому сроку.

export const BUY = /^(купить|заказать|подобрать|выбрать|приобрести|найти)\s+\S+/i
const WEAR = /(куртк|пуховик|комбинезон|пальто|шапк|варежк|перчат|ботин|сапог|кроссовк|обув|штаны|брюк|джинс|платье|костюм|форм[уы]|одежд|кофт|свитер|шуб|жилет)/i
const KID = /(сын|доч|ребён|ребен|дет|внук|внучк|малыш)/i

export const buy: Archetype = {
  id: 'buy',
  label: 'Покупка',
  home: true,
  match: /$^/, // само не срабатывает: только когда человек нажал «Разложить на шаги»
  questions(title) {
    const wear = WEAR.test(title)
    const short = styleOf() === 'short'
    return [
      q('where', 'Где удобнее купить?', [['online', 'На маркетплейсе'], ['shop', 'Съезжу в магазин'], ['any', 'Пока не знаю']]),
      ...(short ? [] : [q('known', wear ? 'Что уже известно? Размер, рост, цвет, бюджет' : 'Что уже известно? Модель, бюджет, пожелания', [['none', 'Пока ничего, надо узнать']], { free: 'text', freeLabel: 'Запишите или надиктуйте' })]),
      qDeadline('К какому сроку купить?'),
    ]
  },
  build(title, a, ctx): Blueprint {
    const wear = WEAR.test(title)
    const kid = KID.test(title)
    const shoes = /(ботин|сапог|кроссовк|обув)/i.test(title)
    const where = one(a, 'where') || 'any'
    const known = one(a, 'known')
    const knows = !!known && known !== 'none'
    const days = daysTo(one(a, 'when'), ctx.now) ?? 14
    const tips = helpFor(title)?.prepared
    const what = title.replace(BUY, (m) => m.split(/\s+/)[1] ?? '').trim()
    const s: StepDef[] = []
    const need: string[] = []
    if (!knows) {
      if (wear && kid) s.push(st('size', 0, shoes ? 'Обвести стопу ребёнка и узнать размер' : 'Измерить рост и обхват груди ребёнка', 1, 'me', { sub: shoes ? ['Длина стопы + 1 см на носок'] : ['Взять на размер больше «на вырост», не больше'] }))
      else if (wear) s.push(st('size', 0, 'Свериться с размером любимой вещи', 1, 'me'))
      else s.push(st('size', 0, 'Решить, что именно нужно и какой бюджет', 1, 'me'))
      need.push('size')
    }
    const mind = knows ? [`Учесть: ${known}`.slice(0, 100)] : []
    if (tips) { s.push(st('tips', 0, tips.title, 0, 'ai', { prepared: tips })); need.push('tips') }
    const choose = Math.max(1, Math.min(3, Math.round(days / 5)))
    if (where === 'online') {
      s.push(st('pick', 1, 'Выделить полчаса и выбрать 2–3 варианта на маркетплейсе', choose, 'me', { after: need, sub: [...mind, 'Фильтр по размеру и цене', 'Отзывы с фото', ...(wear ? ['Таблица размеров продавца'] : [])] }))
      s.push(st('order', 1, 'Заказать лучший вариант', 1, 'me', { after: ['pick'] }))
      s.push(st('get', 2, wear ? 'Забрать заказ и примерить' : 'Забрать заказ и проверить', Math.max(2, Math.min(5, days - choose - 1)), 'me', { after: ['order'], note: 'Не подошло — оформить возврат в пункте выдачи сразу.' }))
    } else if (where === 'shop') {
      s.push(st('plan', 1, 'Выбрать магазин и время, когда съездить', 1, 'me', { after: need, sub: [...mind, 'Проверить на сайте магазина, что нужный размер есть'] }))
      s.push(st('go', 1, wear ? `Съездить${kid ? ' с ребёнком' : ''}, примерить и купить` : 'Съездить и купить', Math.max(1, Math.min(7, days - 2)), 'me', { after: ['plan'], rigid: true }))
    } else {
      s.push(st('look', 1, 'Посмотреть цены и варианты онлайн', choose, 'me', { after: need, sub: mind.length ? mind : undefined }))
      s.push(st('decide', 1, 'Решить: заказать или съездить в магазин', 1, 'me', { after: ['look'] }))
      s.push(st('buy', 2, `Купить ${what}`.trim(), Math.max(1, Math.min(7, days - choose - 1)), 'me', { after: ['decide'] }))
      if (wear) s.push(st('fit', 2, 'Примерить, при необходимости обменять', 1, 'me', { after: ['buy'] }))
    }
    const single = where === 'shop'
    return {
      phases: single ? ['Подготовка', 'Покупка'] : ['Подготовка', 'Выбор', 'Покупка'],
      steps: s,
      assumptions: knows ? [`Учёл, что вы написали: ${known}`] : [],
      deadline: deadlineOf(one(a, 'when'), ctx.now),
    }
  },
}

// ───── Общий каркас для любой большой цели ─────

/** Части цели, перечисленные через запятую или «и»: «сделать сайт, логотип и визитки» → три части. */
export function partsOf(title: string): string[] {
  const body = title.replace(/^\S+\s+/, '').replace(/\s+(к|до|за)\s+\S+(\s+\S+)?$/i, '')
  if (!/,|\sи\s/.test(body)) return []
  const parts = body.split(/\s*,\s*|\s+и\s+/).map((x) => x.trim()).filter((x) => x.length > 1)
  return parts.length >= 2 && parts.length <= 8 ? parts : []
}

export const generic: Archetype = {
  id: 'generic',
  label: 'Цель',
  match: /$^/,
  questions() {
    const qs = [qDeadline('К какому сроку нужно сделать?')]
    // Кто любит коротко, тому только срок
    if (styleOf() !== 'short') qs.push(q('who', 'Кто будет делать?', [['me', 'В основном я'], ['mix', 'Я и помощники'], ['team', 'В основном другие люди']]))
    return qs
  },
  build(title, a, ctx): Blueprint {
    // Без срока считаем, что на дело около месяца; общий каркас занимает примерно 31 день
    const days = daysTo(one(a, 'when'), ctx.now) ?? 30
    const k = Math.max(0.1, days / 31)
    const d = (n: number) => Math.max(1, Math.round(n * k))
    const team = !has(a, 'who', 'me')
    const s: StepDef[] = []
    s.push(st('result', 0, 'Записать результат одной фразой и как его проверить', 1, 'me', { crit: 'Фраза вида «к такой-то дате есть то-то, это видно по тому-то»' }))
    s.push(st('qs', 0, 'Вопросы, которые стоит решить до старта', 0, 'ai', { prepared: list('До старта', ['Что именно должно получиться и к какому числу', 'Кто принимает результат и по какому признаку', 'Что уже есть: люди, деньги, наработки', 'Что может сорвать план и что тогда делаем', 'Какой первый шаг можно сделать на этой неделе', 'От кого мы зависим и знают ли они об этом']) }))
    s.push(st('works', 0, 'Собрать список всех работ и разложить по порядку', d(3), 'me', { after: ['result', 'qs'], crit: 'Список работ с грубой оценкой времени' }))
    if (has(a, 'block', 'money')) s.push(st('money', 0, 'Посчитать, сколько нужно денег, и решить, где их взять', d(5), 'accountant', { after: ['works'] }))
    if (has(a, 'block', 'people') || team) s.push(st('people', 0, 'Решить, кто за что отвечает, и договориться с каждым', d(4), 'me', { after: ['works'], crit: 'У каждой работы есть имя и срок' }))
    if (has(a, 'block', 'time')) s.push(st('cut', 0, 'Вычеркнуть или отложить то, что не влияет на результат', d(1), 'me', { after: ['works'] }))
    const prep = ['works', ...(s.some((x) => x.key === 'people') ? ['people'] : []), ...(s.some((x) => x.key === 'money') ? ['money'] : [])]
    s.push(st('first', 1, 'Сделать первый шаг, после которого назад уже не хочется', d(4), 'me', { after: prep }))
    // Если во фразе перечислены части («сайт, логотип и визитки»), каждая становится своим шагом
    const parts = partsOf(title)
    let lastWork = 'main2'
    if (parts.length >= 2) {
      const verb = title.match(/^\S+/)?.[0] ?? ''
      parts.forEach((p, i) => s.push(st('part' + i, 1, `${verb} ${p}`.trim().replace(/^./, (c) => c.toUpperCase()), d(7), team ? 'manager' : 'me', { after: ['first'] })))
      s.push(st('mid', 1, 'Проверка: всё ли из перечисленного готово и сходится', 1, 'me', { after: parts.map((_, i) => 'part' + i), crit: 'Решение: доделываем или меняем план' }))
      lastWork = 'mid'
    } else {
      s.push(st('main1', 1, 'Первая половина работ', d(10), team ? 'manager' : 'me', { after: ['first'] }))
      s.push(st('mid', 1, 'Проверка на середине: идём ли к результату', 1, 'me', { after: ['main1'], crit: 'Решение: продолжаем как есть или меняем план' }))
      s.push(st('main2', 1, 'Вторая половина работ', d(10), team ? 'manager' : 'me', { after: ['mid'] }))
    }
    s.push(st('check', 2, 'Сверить результат с тем, что записали в начале', d(2), 'me', { after: [lastWork] }))
    s.push(st('close', 2, 'Закрыть хвосты и записать, что учесть в следующий раз', d(2), 'me', { after: ['check'] }))
    return {
      phases: ['Подготовка', 'Работа', 'Проверка'], steps: s,
      assumptions: ['Для такой цели в моей базе нет готового плана, поэтому это общий каркас. Переименуйте шаги под себя. С умным помощником (Настройки) я разложу её по смыслу.'],
      deadline: deadlineOf(one(a, 'when'), ctx.now),
    }
  },
}

export const HOME: Archetype[] = [cooking, trip, event, renovation, study, move, purchase, buy]
export { NOT_TRAVEL }
