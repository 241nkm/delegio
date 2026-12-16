import { defaultGroups } from './core/groups'
// Демо-данные: небольшая компания, семья и близкие. Даты считаются от текущего момента,
// чтобы пример выглядел живым в любое время. Имён реальных людей здесь нет.

import { uid } from './lib/format'
import { DEFAULT_SETTINGS, DEFAULT_SPACES, SCHEMA } from './lib/storage'
import type { AiAction, CalEvent, Consent, Data, Goal, InboxItem, Memo, Message, Person, Task, Txn } from './types'

export function makeSeed(now = new Date()): Data {
  const at = (dayOffset: number, h = 10, m = 0) => {
    const d = new Date(now)
    d.setDate(d.getDate() + dayOffset)
    d.setHours(h, m, 0, 0)
    return d.toISOString()
  }
  /** Сегодня в это время, а если оно уже прошло — завтра. */
  const soon = (h: number, m = 0) => {
    const d = new Date(now)
    d.setHours(h, m, 0, 0)
    return at(d.getTime() - now.getTime() > 30 * 60000 ? 0 : 1, h, m)
  }
  const inMonth = (dayOffset: number) => at(Math.max(dayOffset, 1 - now.getDate()))
  const agreed = (via: Person['channel'], days: number): Consent => ({ status: 'yes', at: at(-days), via, text: 'ДА' })
  const nextSaturday = () => {
    const d = new Date(now)
    d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7))
    return d
  }
  const mmdd = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

  const P = { dina: uid(), leyla: uid(), ahmet: uid(), mark: uid(), olga: uid(), anna: uid(), sonya: uid(), kamila: uid(), timur: uid(), mama: uid() }
  const G = { sales: uid(), run: uid(), english: uid() }
  const base = { facts: [] as string[], promises: [] as string[], skills: [] as string[] }

  const people: Person[] = [
    { ...base, id: P.dina, name: 'Дина Сафина', role: 'Аналитик', spaceId: 'work', channel: 'telegram', contact: '@dina', autonomy: 2, formal: true, consent: agreed('telegram', 90), color: '#1C7A4A',
      skills: ['финансы и расчёты', 'отчёты'], facts: ['Закрывает задачи раньше срока', 'Любит, когда задача описана цифрами'] },
    { ...base, id: P.leyla, name: 'Лейла Демир', role: 'Юрист', spaceId: 'work', channel: 'whatsapp', contact: '+90 5•• ••• 12 40', autonomy: 1, formal: true, consent: agreed('whatsapp', 120), color: '#4B3FF0',
      skills: ['договоры', 'регистрация компаний'], facts: ['Отвечает вечером, после 17:00'], promises: ['Обсудить ставку в январе'] },
    { ...base, id: P.ahmet, name: 'Ахмет Йылмаз', role: 'Менеджер по продажам', spaceId: 'work', channel: 'whatsapp', contact: '+90 5•• ••• 31 18', autonomy: 1, formal: true, consent: agreed('whatsapp', 60), color: '#D9480F',
      skills: ['продажи и переговоры'], facts: ['Сильный в переговорах, с отчётами тянет', 'Срывает сроки, когда нет промежуточной точки'] },
    { ...base, id: P.mark, name: 'Марк Ольсен', role: 'Дизайнер и маркетолог', spaceId: 'work', channel: 'app', contact: 'в приложении', autonomy: 1, formal: false, consent: { status: 'yes', at: at(-30), via: 'app' }, color: '#7E22CE',
      skills: ['дизайн', 'маркетинг и реклама'], facts: ['Работает в приложении сам, напоминания не нужны'] },
    { ...base, id: P.olga, name: 'Ольга Смирнова', role: 'Бухгалтер', spaceId: 'work', channel: 'telegram', contact: '@olga_buh', autonomy: 2, formal: true, consent: agreed('telegram', 200), color: '#0369A1',
      skills: ['бухгалтерия и финансы'], facts: ['Закрывает месяц до 5-го числа'] },
    { ...base, id: P.anna, name: 'Анна', role: 'Жена', spaceId: 'home', channel: 'whatsapp', contact: '+90 5•• ••• 00 11', autonomy: 1, formal: false, consent: agreed('whatsapp', 300), color: '#BE185D',
      skills: ['готовит', 'домашние дела и покупки', 'водит машину'], facts: ['Любит пионы', 'Годовщина 21 июня'], birthday: '08-02', promises: ['Сходить в театр в декабре'] },
    { ...base, id: P.sonya, name: 'Соня', role: 'Дочь, 12 лет', spaceId: 'home', channel: 'telegram', contact: '@sonya', autonomy: 0, formal: false, consent: agreed('telegram', 40), color: '#1D4ED8',
      facts: ['Английский по вторникам и четвергам', 'Аллергия на орехи'], promises: ['Купить коньки до Нового года'] },
    { ...base, id: P.kamila, name: 'Камила', role: 'Сестра, риелтор', spaceId: 'home', channel: 'whatsapp', contact: '+7 9•• ••• 44 02', autonomy: 0, formal: false, consent: agreed('whatsapp', 400), color: '#0E7C66',
      skills: ['недвижимость'], facts: ['Живёт: Москва', 'Знает рынок аренды помещений', 'Не просить чаще раза в месяц'] },
    { ...base, id: P.timur, name: 'Тимур', role: 'Друг, инженер-оптик', spaceId: 'home', channel: 'telegram', contact: '@timur', autonomy: 0, formal: false, consent: { status: 'none' }, color: '#A16207',
      skills: ['техника и производство'], facts: ['Живёт: Москва', '15 лет в оптическом приборостроении'] },
    { ...base, id: P.mama, name: 'Мама', role: 'Мама', spaceId: 'home', channel: 'whatsapp', contact: '+7 9•• ••• 10 10', autonomy: 0, formal: false, consent: agreed('whatsapp', 500), color: '#C2410C',
      facts: ['Любит пионы', 'В прошлом году звонили ей в 10 утра'], birthday: mmdd(nextSaturday()) },
  ]

  const h = (text: string, d = -1) => [{ at: at(d, 9), text }]
  const tb = { priority: 2 as const, source: 'manual' as const }
  const T = { kp: uid(), report: uid(), lease: uid(), calls: uid(), deck: uid(), math: uid(), budget: uid() }
  const tasks: Task[] = [
    // Мои дела
    { ...tb, id: T.budget, title: 'Согласовать бюджет маркетинга', notes: 'Просят 1,2 млн. Три канала: соцсети, поиск, выставка.', spaceId: 'work', status: 'todo', priority: 1, due: soon(10, 30), hasTime: true, durationMin: 30, goalId: G.sales, createdAt: at(-2), history: h('Создано голосом') },
    { ...tb, id: uid(), title: 'Подписать договор с поставщиком', spaceId: 'work', status: 'todo', due: at(0, 12), durationMin: 30, createdAt: at(-2), history: h('Создано') },
    { ...tb, id: uid(), title: 'Обратная связь Ахмету по звонкам', spaceId: 'work', status: 'todo', due: at(2, 12), durationMin: 20, withIds: [P.ahmet], createdAt: at(-1), history: h('Создано') },
    { ...tb, id: uid(), title: 'Длинная пробежка 16 км', spaceId: 'home', status: 'todo', due: at(((7 - now.getDay()) % 7) || 7, 9), hasTime: true, durationMin: 110, goalId: G.run, createdAt: at(-6), history: h('Шаг плана «Полумарафон»') },
    // Поручения
    { ...tb, id: T.kp, title: 'КП для клиента Nova', criterion: 'КП ушло клиенту, вы в копии', spaceId: 'work', status: 'todo', priority: 1, due: at(1, 18), hasTime: true, assigneeId: P.ahmet, goalId: G.sales, createdAt: at(-4), history: h('Поручено, сообщение ушло в WhatsApp', -4) },
    { ...tb, id: T.calls, title: 'Звонки 10 старым клиентам', spaceId: 'work', status: 'doing', due: at(3, 12), assigneeId: P.ahmet, goalId: G.sales, createdAt: at(-3), checklist: Array.from({ length: 10 }, (_, i) => ({ id: uid(), text: `Клиент ${i + 1}`, done: i < 3 })), history: h('Поручено', -3) },
    { ...tb, id: T.report, title: 'Отчёт за ноябрь', criterion: 'Цифры по продажам, расходам и возвратам с выводами', spaceId: 'work', status: 'review', due: at(0, 12), assigneeId: P.dina, createdAt: at(-6), history: [{ at: at(-6, 9), text: 'Поручено' }, { at: at(0, 8, 40), text: 'Дина: «Готово, отчёт во вложении»' }],
      decision: { kind: 'accept', text: 'Дина сдала отчёт за ноябрь', note: 'Исполнитель прислал описание результата. Критерий: «цифры по продажам, расходам и возвратам с выводами». Сверьте, есть ли выводы по возвратам.' } },
    { ...tb, id: T.lease, title: 'Проверить договор аренды офиса', criterion: 'Список рисков и правок на одну страницу', spaceId: 'work', status: 'doing', due: at(2, 12), assigneeId: P.leyla, createdAt: at(-3), history: [{ at: at(-3, 9), text: 'Поручено' }, { at: at(-1, 18, 20), text: 'Лейла: «Можно до понедельника? Жду ответ от арендодателя»' }],
      decision: { kind: 'reschedule', text: 'Лейла просит перенести срок: «жду ответ от арендодателя»', due: at(5, 12) } },
    { ...tb, id: T.deck, title: 'Презентация для инвесторов', criterion: '12 слайдов, финальный PDF', spaceId: 'work', status: 'doing', due: at(4, 12), assigneeId: P.mark, createdAt: at(-5), history: h('Поручено', -5) },
    // Дом
    { ...tb, id: uid(), title: 'Купить продукты на неделю', spaceId: 'home', status: 'todo', due: soon(19), hasTime: true, assigneeId: P.anna, createdAt: at(-1), recur: 'weekly', history: h('Повтор каждую неделю') },
    { ...tb, id: T.math, title: 'Математика, страница 42', criterion: 'Фото тетради с решёнными примерами', spaceId: 'home', status: 'doing', due: soon(17), hasTime: true, assigneeId: P.sonya, goalId: G.english, createdAt: at(-1), history: h('Сообщение ушло Соне в Telegram') },
  ]

  // История за десять недель: на ней строятся «Пульс», кривые надёжности и итоги.
  // Доли дел, сданных вовремя, по неделям — от давних к свежим.
  const curves: [string, string, number[], string[]][] = [
    ['', 'work', [0.5, 0.75, 0.75, 0.75, 0.75, 0.75, 1, 0.75, 1, 1], ['Разобрать почту', 'Планёрка', 'Встреча с клиентом', 'Отчёт собственнику', 'Согласовать счёт']],
    [P.dina, 'work', [1, 1, 0.75, 1, 1, 1, 1, 1, 1, 1], ['Отчёт по продажам', 'Анализ цен', 'Сводка расходов', 'Прогноз на месяц']],
    [P.leyla, 'work', [1, 0.75, 1, 0.75, 1, 1, 0.75, 1, 1, 0.75], ['Проверка договора', 'Ответ на претензию', 'Доверенность', 'Правки в оферту']],
    [P.ahmet, 'work', [1, 1, 0.75, 1, 0.75, 0.75, 0.75, 0.5, 0.75, 0.5], ['КП клиенту', 'Звонки по базе', 'Встреча с клиентом', 'Отчёт по воронке']],
    [P.mark, 'work', [0.75, 1, 1, 1, 0.75, 1, 1, 1, 1, 1], ['Баннер', 'Пост к акции', 'Макет буклета', 'Правки сайта']],
    [P.olga, 'work', [1, 1, 1, 0.75, 1, 1, 1, 1, 0.75, 1], ['Закрыть месяц', 'Налоговый платёж', 'Акт сверки', 'Зарплатная ведомость']],
    [P.anna, 'home', [0.75, 1, 1, 0.75, 1, 1, 1, 0.75, 1, 1], ['Оплатить кружок', 'Продукты на неделю', 'Запись к врачу', 'Подарок учителю']],
    [P.sonya, 'home', [0.25, 0.5, 0.5, 0.75, 0.5, 0.75, 0.75, 0.75, 1, 0.75], ['Математика', 'Английский, слова', 'Прочитать главу', 'Убрать комнату']],
  ]
  for (const [pid, spaceId, curve, titles] of curves)
    curve.forEach((share, w) => {
      const weeksAgo = curve.length - w
      for (let i = 0; i < 4; i++) {
        const dueOff = -weeksAgo * 7 + 1 + i
        const onTime = i < Math.round(share * 4)
        tasks.push({ ...tb, id: uid(), title: titles[(w + i) % titles.length], spaceId, status: 'done', due: at(dueOff, 18), doneAt: at(dueOff + (onTime ? 0 : 1 + (i % 2)), onTime ? 16 : 11), assigneeId: pid || undefined, createdAt: at(dueOff - 3), history: [{ at: at(dueOff, 16), text: 'Выполнено' }] })
      }
    })

  const goals: Goal[] = [
    { id: G.sales, spaceId: 'work', title: 'Выручка первого квартала +20%', deadline: at(105), why: 'Переехать в новый офис без кредита', phases: ['Воронка', 'Рычаги роста', 'Контроль'], createdAt: at(-20), madeBy: 'local' },
    { id: G.run, spaceId: 'home', title: 'Полумарафон в апреле', deadline: at(130), phases: ['База', 'Объём', 'Подводка'], createdAt: at(-40), madeBy: 'local' },
    { id: G.english, spaceId: 'home', title: 'Английский B1 для Сони к лету', deadline: at(170), why: 'Языковой лагерь', phases: ['Старт', 'Ритм', 'Финиш'], createdAt: at(-30), madeBy: 'local' },
  ]
  // Шаги целей: кто делает (я, ассистент или человек), на каком этапе и готово ли
  const steps: [string, string, string, number, 'me' | 'ai' | string, boolean, number][] = [
    [G.sales, 'work', 'Разобрать воронку: где теряем клиентов', 0, P.dina, true, -12],
    [G.sales, 'work', 'План обзора воронки', 0, 'ai', true, -19],
    [G.sales, 'work', 'Выбрать три рычага роста', 0, 'me', true, -8],
    [G.sales, 'work', 'Письмо старым клиентам', 1, 'ai', true, -7],
    [G.sales, 'work', 'Закрыть сделку с Nova', 1, P.ahmet, false, 6],
    [G.sales, 'work', 'Запустить рекламу на новых клиентов', 1, P.mark, false, 14],
    [G.sales, 'work', 'Раз в неделю сверять цифры с планом', 2, 'me', false, 21],
    [G.sales, 'work', 'Разбор итогов квартала', 2, 'me', false, 100],
    [G.run, 'home', 'Проверить здоровье у врача', 0, 'me', true, -30],
    [G.run, 'home', 'План тренировок на 16 недель', 0, 'ai', true, -38],
    [G.run, 'home', 'Три пробежки в неделю: первый месяц', 0, 'me', true, -10],
    [G.run, 'home', 'Пробежать 10 км без остановки', 1, 'me', true, -3],
    [G.run, 'home', 'Контрольный забег 18 км', 1, 'me', false, 60],
    [G.run, 'home', 'Регистрация на забег и стартовый пакет', 2, 'me', false, 90],
    [G.english, 'home', 'Стартовый тест уровня', 0, P.sonya, true, -25],
    [G.english, 'home', 'Недельный план занятий', 0, 'ai', true, -29],
    [G.english, 'home', 'Найти репетитора на субботу', 0, P.anna, true, -15],
    [G.english, 'home', 'Три недели занятий без пропусков', 1, P.sonya, false, 9],
    [G.english, 'home', 'Пробный тест в марте', 2, P.sonya, false, 95],
  ]
  for (const [goalId, spaceId, title, phaseIdx, who, done, off] of steps) {
    const goal = goals.find((g) => g.id === goalId)!
    const person = who !== 'me' && who !== 'ai' ? who : undefined
    tasks.push({
      ...tb, id: uid(), title, spaceId, status: done ? 'done' : 'todo', due: at(off, 12), doneAt: done ? at(off, 11) : undefined, goalId, phase: goal.phases![phaseIdx], createdAt: at(off - 10), source: 'ai',
      assigneeId: person, by: who === 'ai' ? 'assistant' : undefined, announced: person ? true : undefined,
      prepared: who === 'ai' ? { kind: 'text', title, text: 'Готовый материал из примера. В ваших планах здесь будет текст, список или подготовленный поиск.' } : undefined,
      history: h(who === 'ai' ? 'Подготовил ассистент' : 'Шаг плана', off - 10),
    })
  }

  const msg = (personId: string, dayOff: number, hh: number, mm: number, from: Message['from'], text: string, taskId?: string, state: Message['state'] = 'sent'): Message =>
    // В примере прежние сообщения уже отправлены владельцем: список «К отправке» начинается пустым
    ({ id: uid(), personId, at: at(dayOff, hh, mm), from, text, taskId, state, handed: from === 'assistant' ? at(dayOff, hh, mm) : undefined })
  const messages: Message[] = [
    msg(P.ahmet, -4, 10, 5, 'assistant', 'Ахмет, здравствуйте! Есть дело: «КП для клиента Nova». Что считается готовым: КП ушло клиенту, руководитель в копии. Напишите «готово», когда сделаете, или если нужен другой срок.', T.kp),
    msg(P.ahmet, -4, 13, 20, 'them', 'Принял', T.kp),
    msg(P.dina, -6, 9, 0, 'assistant', 'Дина, здравствуйте! Есть дело: «Отчёт за ноябрь». Что считается готовым: цифры по продажам, расходам и возвратам с выводами.', T.report),
    msg(P.dina, 0, 8, 40, 'them', 'Готово, отчёт во вложении', T.report),
    msg(P.leyla, -3, 9, 0, 'assistant', 'Лейла, здравствуйте! Есть дело: «Проверить договор аренды офиса». Что считается готовым: список рисков и правок на одну страницу.', T.lease),
    msg(P.leyla, -1, 18, 20, 'them', 'Можно до понедельника? Жду ответ от арендодателя', T.lease),
    msg(P.sonya, -1, 16, 0, 'assistant', 'Соня, привет! Сегодня математика: страница 42. Ответь «готово», когда сделаешь.', T.math),
    msg(P.sonya, -1, 16, 5, 'them', 'Делаю', T.math),
  ]

  const txns: Txn[] = [
    { id: uid(), spaceId: 'work', type: 'income', amount: 420000, category: 'Поступления', note: 'Оплата от Nova', at: inMonth(-6) },
    { id: uid(), spaceId: 'work', type: 'income', amount: 185000, category: 'Поступления', note: 'Оплата от «Восток»', at: inMonth(-2) },
    { id: uid(), spaceId: 'work', type: 'expense', amount: 95000, category: 'Маркетинг', note: 'Реклама в поиске', at: inMonth(-5) },
    { id: uid(), spaceId: 'work', type: 'expense', amount: 240000, category: 'Зарплаты', note: 'Аванс команде', at: inMonth(-4) },
    { id: uid(), spaceId: 'work', type: 'expense', amount: 60000, category: 'Жильё и связь', note: 'Аренда офиса', at: inMonth(-3) },
    { id: uid(), spaceId: 'home', type: 'income', amount: 150000, category: 'Поступления', note: 'Зарплата', at: inMonth(-7) },
    { id: uid(), spaceId: 'home', type: 'expense', amount: 8400, category: 'Продукты', note: 'Продукты на неделю', at: inMonth(-5) },
    { id: uid(), spaceId: 'home', type: 'expense', amount: 6500, category: 'Дети', note: 'Английский Сони', at: inMonth(-4) },
    { id: uid(), spaceId: 'home', type: 'expense', amount: 3200, category: 'Кафе и доставка', note: 'Ужин в субботу', at: inMonth(-3) },
  ]

  const call = soon(14)
  const events: CalEvent[] = [
    { id: uid(), spaceId: 'work', title: 'Созвон с Nova', start: call, end: new Date(new Date(call).getTime() + 2700000).toISOString(), withIds: [P.ahmet] },
    { id: uid(), spaceId: 'home', title: 'Родительское собрание', start: at(2, 18), end: at(2, 19) },
    { id: uid(), spaceId: 'work', title: 'Обед с партнёрами', start: at(3, 13), end: at(3, 14, 30) },
  ]

  const inbox: InboxItem[] = [
    { id: uid(), at: at(0, 7, 50), spaceId: 'work', source: 'email', from: 'Банк', text: 'Просим до пятницы прислать подписанную заявку на продление кредитной линии.' },
    { id: uid(), at: at(0, 9, 2), spaceId: 'home', source: 'telegram', from: 'Школа Сони', text: 'Напоминаем: родительское собрание в пятницу в 18:00.' },
  ]

  const memos: Memo[] = [
    { id: uid(), spaceId: 'home', title: 'ОСАГО на автомобиль', kind: 'osago', until: at(12, 12), termMonths: 12, leadDays: 30, note: 'Оформлено год назад. Срок посчитан от даты оформления.', createdAt: at(-353) },
    { id: uid(), spaceId: 'home', title: 'Загранпаспорт: Соня', kind: 'passport', until: at(100, 12), termMonths: 60, leadDays: 240, note: 'Срок назван вами.', createdAt: at(-200) },
    { id: uid(), spaceId: 'home', title: 'Техосмотр автомобиля', kind: 'inspection', until: at(40, 12), termMonths: 12, leadDays: 30, createdAt: at(-325) },
    { id: uid(), spaceId: 'work', title: 'Договор аренды офиса', kind: 'lease', until: at(75, 12), termMonths: 11, leadDays: 60, createdAt: at(-260) },
    { id: uid(), spaceId: 'work', title: 'Домен и хостинг', kind: 'domain', until: at(190, 12), termMonths: 12, leadDays: 30, createdAt: at(-175) },
  ]

  const aiLog: AiAction[] = [
    { id: uid(), at: at(0, 8, 45), spaceId: 'work', text: 'Сверил ответ Дины с критерием: ждёт вашего решения.' },
    { id: uid(), at: at(0, 8, 0), spaceId: 'home', text: 'ОСАГО заканчивается через 12 дней: карточка ждёт в «Памяти».' },
    { id: uid(), at: at(-1, 18, 25), spaceId: 'work', text: 'Лейла попросила перенос: вынес на ваше решение.' },
    { id: uid(), at: at(-1, 16, 0), spaceId: 'home', text: 'Подготовил напоминание Соне про математику.' },
    { id: uid(), at: at(-1, 10, 0), spaceId: 'work', text: 'Подготовил напоминание Ахмету про КП для Nova.' },
  ]

  return {
    schema: SCHEMA,
    spaces: DEFAULT_SPACES.map((s) => ({ ...s })),
    groups: defaultGroups(DEFAULT_SPACES, people),
    tasks, people, messages, txns, goals, events, inbox, aiLog, notices: [], memos, hidden: {}, profile: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

/** Пустые данные для старта с чистого листа. */
export function makeEmpty(): Data {
  return {
    schema: SCHEMA,
    spaces: DEFAULT_SPACES.map((s) => ({ ...s })),
    groups: defaultGroups(DEFAULT_SPACES, []),
    tasks: [], people: [], messages: [], txns: [], goals: [], events: [], inbox: [], aiLog: [], notices: [], memos: [], hidden: {}, profile: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}
