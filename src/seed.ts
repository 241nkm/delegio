import type { AiAction, CalEvent, Goal, InboxItem, Message, Person, Settings, Task, Txn } from './types'

export const uid = () =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto
    ? globalThis.crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36))

function at(dayOffset: number, h = 10, m = 0) {
  const d = new Date()
  d.setDate(d.getDate() + dayOffset)
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

export interface Data {
  tasks: Task[]
  people: Person[]
  messages: Message[]
  txns: Txn[]
  goals: Goal[]
  events: CalEvent[]
  inbox: InboxItem[]
  aiLog: AiAction[]
  settings: Settings
}

export function makeSeed(): Data {
  const P = {
    ivan: uid(), olga: uid(), dima: uid(), anna: uid(), lena: uid(), masha: uid(),
  }
  const G = { sales: uid(), english: uid() }

  const people: Person[] = [
    { id: P.ivan, name: 'Иван Петров', role: 'Менеджер по продажам', face: 'work', channel: 'whatsapp', contact: '+90 5•• ••• 12 40', autonomy: 1, color: '#3D3BF3',
      facts: ['Лучше пишет утром, после 19:00 не отвечает', 'Сын Артём, 7 лет', 'Сильный в переговорах, слабый в отчётах'], birthday: '03-14', promises: ['Обсудить повышение плана в январе'] },
    { id: P.olga, name: 'Ольга Смирнова', role: 'Бухгалтер', face: 'work', channel: 'telegram', contact: '@olga_buh', autonomy: 2, color: '#0E9F6E',
      facts: ['Закрывает месяц до 5 числа', 'Предпочитает голосовые'], promises: [] },
    { id: P.dima, name: 'Дмитрий Козлов', role: 'Маркетолог', face: 'work', channel: 'app', contact: 'приложение', autonomy: 1, color: '#E8590C',
      facts: ['Ведёт рекламу в Instagram и Google', 'Часто срывает сроки по креативам'], promises: ['Согласовать бюджет на январь'] },
    { id: P.anna, name: 'Анна Белова', role: 'Помощник руководителя', face: 'work', channel: 'whatsapp', contact: '+90 5•• ••• 77 01', autonomy: 2, color: '#9C36B5',
      facts: ['Ведёт календарь и бронирования'], promises: [] },
    { id: P.lena, name: 'Лена', role: 'Жена', face: 'home', channel: 'whatsapp', contact: '+90 5•• ••• 00 11', autonomy: 2, color: '#D6336C',
      facts: ['Любит пионы', 'Годовщина 21 июня'], birthday: '08-02', promises: ['Сходить в театр в декабре'] },
    { id: P.masha, name: 'Маша', role: 'Дочь, 11 лет', face: 'home', channel: 'telegram', contact: '@masha', autonomy: 0, color: '#1C7ED6',
      facts: ['Английский по вторникам и четвергам', 'Аллергия на орехи'], promises: ['Купить коньки до Нового года'] },
  ]

  const h = (text: string, d = 0) => [{ at: at(d - 1, 9), text }]
  const tasks: Task[] = [
    // Мои дела на сегодня
    { id: uid(), title: 'Подписать договор с поставщиком', face: 'work', status: 'todo', priority: 1, due: at(0, 11), hasTime: true, durationMin: 30, createdAt: at(-2), source: 'manual', history: h('Создано голосом') },
    { id: uid(), title: 'Созвониться с банком по кредитной линии', face: 'work', status: 'todo', priority: 2, due: at(0), durationMin: 30, createdAt: at(-1), source: 'inbox', history: h('Из письма банка') },
    { id: uid(), title: 'Подготовить план продаж на январь', face: 'work', status: 'doing', priority: 1, due: at(1), durationMin: 90, goalId: G.sales, createdAt: at(-3), source: 'ai', history: h('Шаг цели «Выручка +30%»') },
    { id: uid(), title: 'Проверить отчёт по рекламе', face: 'work', status: 'todo', priority: 2, due: at(-1), durationMin: 20, createdAt: at(-4), source: 'manual', history: h('Создано') },
    { id: uid(), title: 'Планёрка с командой', face: 'work', status: 'todo', priority: 2, due: at(0, 9, 30), hasTime: true, durationMin: 30, recur: 'weekdays', createdAt: at(-30), source: 'manual', history: h('Повтор по будням') },
    // Поручения
    { id: uid(), title: 'Отправить КП клиенту «Арсенал»', face: 'work', status: 'doing', priority: 1, due: at(0, 18), hasTime: true, assigneeId: P.ivan, goalId: G.sales, createdAt: at(-2), source: 'manual', history: h('Поручено голосом, отправлено в WhatsApp') },
    { id: uid(), title: 'Сделать креативы для январской рекламы', face: 'work', status: 'todo', priority: 2, due: at(1), assigneeId: P.dima, createdAt: at(-3), source: 'manual', history: h('Поручено') },
    { id: uid(), title: 'Сверка с поставщиками за ноябрь', face: 'work', status: 'review', priority: 2, due: at(0), assigneeId: P.olga, createdAt: at(-5), source: 'manual', needsDecision: 'Ольга прислала сверку. Принять результат?', checkNote: 'ИИ проверил: суммы сходятся, расхождение 0 ₽. Не хватает подписи «Альфа-Трейд».', history: h('Ольга: «Готово, файл во вложении»') },
    { id: uid(), title: 'Перезвонить 12 клиентам из списка «тёплые»', face: 'work', status: 'todo', priority: 2, due: at(2), assigneeId: P.ivan, goalId: G.sales, createdAt: at(-1), source: 'ai', proposedDue: at(4), needsDecision: 'Иван просит перенести на понедельник: «много встреч на этой неделе»', history: h('Иван: «Можно до понедельника?»') },
    { id: uid(), title: 'Забронировать переговорную на 15-е', face: 'work', status: 'todo', priority: 3, due: at(3), assigneeId: P.anna, createdAt: at(0, 8), source: 'manual', history: h('Поручено') },
    // Дом
    { id: uid(), title: 'Купить продукты на неделю', face: 'home', status: 'todo', priority: 2, due: at(0, 19), hasTime: true, createdAt: at(-1), source: 'manual', recur: 'weekly', history: h('Повтор каждую неделю') },
    { id: uid(), title: 'Сделать английский (упр. 5–8)', face: 'home', status: 'todo', priority: 2, due: at(0, 17), hasTime: true, assigneeId: P.masha, goalId: G.english, createdAt: at(-1), source: 'manual', recur: 'weekly', history: h('Отправлено Маше в Telegram') },
    { id: uid(), title: 'Записать машину на ТО', face: 'home', status: 'todo', priority: 3, due: at(5), createdAt: at(-2), source: 'manual', history: h('Создано') },
    { id: uid(), title: 'Забрать Машу с тренировки', face: 'home', status: 'todo', priority: 2, due: at(1, 18, 30), hasTime: true, assigneeId: P.lena, createdAt: at(-1), source: 'manual', history: h('Поручено') },
  ]

  // История выполненных — для индекса надёжности и итогов
  const doneHistory: [string, string, number, number][] = [
    // [personId, title, dueOffset, doneOffset]
    [P.ivan, 'Встреча с клиентом «Восток»', -6, -6], [P.ivan, 'Отчёт по звонкам', -5, -3], [P.ivan, 'Обновить CRM', -4, -4],
    [P.ivan, 'Счёт для «Арсенала»', -3, -2], [P.olga, 'Закрыть ноябрь', -6, -6], [P.olga, 'Налоговый платёж', -4, -5],
    [P.olga, 'Акт сверки «Ромашка»', -2, -2], [P.dima, 'Баннер для сайта', -7, -4], [P.dima, 'Отчёт по рекламе', -5, -5],
    [P.dima, 'Пост к акции', -3, -1], [P.anna, 'Билеты в Дубай', -5, -6], [P.anna, 'Обед с партнёрами', -2, -2],
    [P.masha, 'Прочитать главу', -3, -3], [P.masha, 'Убрать комнату', -2, -1], [P.lena, 'Оплатить кружок', -4, -4],
    ['', 'Подготовить презентацию инвестору', -3, -3], ['', 'Ответить юристу', -1, -1], ['', 'Тренировка', -1, -1],
  ]
  for (const [pid, title, due, done] of doneHistory) {
    const person = people.find((p) => p.id === pid)
    tasks.push({
      id: uid(), title, face: person?.face ?? 'work', status: 'done', priority: 2, due: at(due, 18), doneAt: at(done, 16),
      assigneeId: pid || undefined, createdAt: at(due - 3), source: 'manual', history: h('Выполнено', done),
    })
  }

  const messages: Message[] = [
    { id: uid(), personId: P.ivan, at: at(-2, 10, 5), from: 'assistant', text: 'Иван, добрый день! Нужно отправить КП клиенту «Арсенал», срок в задаче. Напишите «готово», когда отправите. Это Делли, ИИ-ассистент.' },
    { id: uid(), personId: P.ivan, at: at(-2, 10, 20), from: 'them', text: 'Принял, сделаю' },
    { id: uid(), personId: P.ivan, at: at(-1, 15, 0), from: 'them', text: 'По звонкам «тёплым» — можно до понедельника? Много встреч на этой неделе' },
    { id: uid(), personId: P.olga, at: at(0, 8, 40), from: 'them', text: 'Готово, сверка во вложении' },
    { id: uid(), personId: P.dima, at: at(-3, 12), from: 'assistant', text: 'Дмитрий, здравствуйте! Нужны креативы для январской рекламы, срок в задаче. Напомню накануне. Это Делли, ИИ-ассистент.' },
    { id: uid(), personId: P.masha, at: at(-1, 16), from: 'assistant', text: 'Маша, привет! Сегодня английский: упражнения 5–8. Напиши «готово», когда сделаешь. Это Делли, ИИ-помощник.' },
  ]

  const txns: Txn[] = [
    { id: uid(), face: 'work', type: 'income', amount: 420000, category: 'Поступления', note: 'Оплата от «Арсенал»', at: at(-6) },
    { id: uid(), face: 'work', type: 'income', amount: 185000, category: 'Поступления', note: 'Оплата от «Восток»', at: at(-2) },
    { id: uid(), face: 'work', type: 'expense', amount: 95000, category: 'Маркетинг', note: 'Реклама Google, декабрь', at: at(-5) },
    { id: uid(), face: 'work', type: 'expense', amount: 240000, category: 'Зарплаты', note: 'Аванс команде', at: at(-4) },
    { id: uid(), face: 'work', type: 'expense', amount: 60000, category: 'Жильё и связь', note: 'Аренда офиса', at: at(-3) },
    { id: uid(), face: 'work', type: 'expense', amount: 12900, category: 'Офис и сервисы', note: 'Подписки на сервисы', at: at(-1) },
    { id: uid(), face: 'home', type: 'expense', amount: 8400, category: 'Продукты', note: 'Продукты на неделю', at: at(-5) },
    { id: uid(), face: 'home', type: 'expense', amount: 6500, category: 'Дети', note: 'Английский Маши, декабрь', at: at(-4) },
    { id: uid(), face: 'home', type: 'expense', amount: 3200, category: 'Кафе и доставка', note: 'Ужин в субботу', at: at(-3) },
    { id: uid(), face: 'home', type: 'expense', amount: 2100, category: 'Транспорт', note: 'Такси', at: at(-1) },
    { id: uid(), face: 'home', type: 'income', amount: 150000, category: 'Поступления', note: 'Зарплата', at: at(-7) },
  ]

  const goals: Goal[] = [
    { id: G.sales, face: 'work', title: 'Выручка +30% к концу квартала', deadline: at(80), why: 'Выйти на новый офис без кредита' },
    { id: G.english, face: 'home', title: 'Маша сдаёт английский на «отлично»', deadline: at(160), why: 'Поступление в языковую школу' },
  ]
  for (const [gid, steps] of [
    [G.sales, ['Разобрать воронку продаж', 'Назначить ответственных по рычагам', 'Еженедельный отчёт по цифрам']],
    [G.english, ['Пробный тест уровня', 'Найти репетитора на субботу']],
  ] as [string, string[]][]) {
    steps.forEach((title, i) => {
      tasks.push({ id: uid(), title, face: gid === G.sales ? 'work' : 'home', status: i === 0 ? 'done' : 'todo', priority: 2, due: at(3 + i * 4), doneAt: i === 0 ? at(-2) : undefined, goalId: gid, createdAt: at(-5), source: 'ai', history: h('Шаг цели (разбивка ИИ)') })
    })
  }

  const events: CalEvent[] = [
    { id: uid(), face: 'work', title: 'Встреча с инвестором', start: at(0, 14), end: at(0, 15), withIds: [] },
    { id: uid(), face: 'work', title: 'Созвон с Иваном по «Арсеналу»', start: at(1, 11), end: at(1, 11, 30), withIds: [P.ivan] },
    { id: uid(), face: 'home', title: 'Родительское собрание', start: at(2, 18), end: at(2, 19), withIds: [] },
    { id: uid(), face: 'work', title: 'Обед с партнёрами', start: at(3, 13), end: at(3, 14, 30), withIds: [P.anna] },
  ]

  const inbox: InboxItem[] = [
    { id: uid(), at: at(0, 7, 50), source: 'email', from: 'Банк «Капитал»', text: 'Просим до пятницы прислать подписанную заявку на продление кредитной линии.' },
    { id: uid(), at: at(0, 8, 15), source: 'whatsapp', from: 'Клиент «Арсенал»', text: 'Добрый день! Ждём КП сегодня, и можно ли созвониться завтра в 11?' },
    { id: uid(), at: at(0, 9, 2), source: 'telegram', from: 'Школа Маши', text: 'Напоминаем: родительское собрание в пятницу в 18:00.' },
  ]

  const aiLog: AiAction[] = [
    { id: uid(), at: at(0, 7, 0), face: 'work', text: 'Напомнил Дмитрию про креативы (срок завтра) — он ответил «делаю».' },
    { id: uid(), at: at(0, 7, 5), face: 'work', text: 'Разобрал 14 писем: 3 превратил в дела, 9 в архив, 2 ждут вас во «Входящих».' },
    { id: uid(), at: at(0, 7, 10), face: 'work', text: 'Проверил сверку Ольги: суммы сходятся, нет одной подписи.' },
    { id: uid(), at: at(0, 7, 20), face: 'home', text: 'Напомнил Маше про английский на 17:00.' },
    { id: uid(), at: at(-1, 20, 0), face: 'work', text: 'Продлил планёрку по будням и разослал повестку команде.' },
  ]

  const settings: Settings = {
    userName: '',
    assistantName: 'Делли',
    currency: '₽',
    aiAutonomy: 1,
    workStart: 9,
    workEnd: 19,
    onboarded: false,
  }

  return { tasks, people, messages, txns, goals, events, inbox, aiLog, settings }
}
