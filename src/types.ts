// Модель данных по разделу 5.1 ТЗ: пространство, дело, человек, событие времени,
// денежная запись, цель. Все записи принадлежат пространству.

export type SpaceType = 'personal' | 'family' | 'company'
export interface Space {
  id: string
  name: string
  type: SpaceType
}

export type Channel = 'whatsapp' | 'telegram' | 'app' | 'email'
/** Уровень самостоятельности ассистента: 0 «Спроси меня», 1 «Сделай и скажи», 2 «Делай молча». */
export type Autonomy = 0 | 1 | 2
export type Recur = 'daily' | 'weekdays' | 'weekly' | 'monthly' | null
export type TaskStatus = 'todo' | 'doing' | 'review' | 'done'

export interface TaskHistory {
  at: string
  text: string
}

/** Вопрос, который ассистент выносит на решение владельца. */
export type Decision =
  | { kind: 'accept'; text: string; note?: string }
  | { kind: 'reschedule'; text: string; due: string; hasTime?: boolean }
  | { kind: 'question'; text: string }
  | { kind: 'draft'; text: string; draft: string }

/** Подзадача внутри дела: пункт списка, который можно отметить. */
export interface CheckItem {
  id: string
  text: string
  done: boolean
}

/** То, что ассистент подготовил сам: текст письма, список или ссылки на готовый поиск. */
export interface Prepared {
  kind: 'text' | 'list' | 'links'
  title: string
  text?: string
  items?: string[]
  links?: { label: string; url: string }[]
  /** Честная пометка о пределах: что именно сделано, а что остаётся человеку. */
  note?: string
}

export interface Task {
  /** Когда ассистент сам напомнил за час до срока, потому что исполнитель молчал. Один раз на дело. */
  autoNudged?: string
  id: string
  title: string
  notes?: string
  /** Критерий результата: по нему ассистент сверяет то, что прислал исполнитель. */
  criterion?: string
  spaceId: string
  status: TaskStatus
  priority: 1 | 2 | 3 // 1 — важно
  due?: string // ISO
  hasTime?: boolean
  durationMin?: number
  assigneeId?: string // пусто — делаю сам
  withIds?: string[] // люди, с которыми связано дело
  goalId?: string
  recur?: Recur
  createdAt: string
  doneAt?: string
  source: 'manual' | 'ai' | 'messenger' | 'inbox'
  decision?: Decision
  history: TaskHistory[]
  /** Этап плана, к которому относится дело. */
  phase?: string
  checklist?: CheckItem[]
  /** Когда к делу пора приступать (для дел из плана). */
  startAt?: string
  /** false — исполнителю ещё не сообщали: ассистент напишет, когда подойдёт срок начала. */
  announced?: boolean
  /** Дело взял на себя ассистент: он готовит результат, человек только принимает. */
  by?: 'assistant'
  prepared?: Prepared
  /** Дела плана, которые должны закончиться раньше этого. */
  after?: string[]
  /** Владелец отказался раскладывать это дело на план: больше не предлагать. */
  noPlan?: boolean
  /** Напомнить у места: «когда приду домой купить хлеб». */
  place?: PlaceKey
  /** Зачем это нужно, словами владельца («потому что в понедельник контрольная»): уходит исполнителю в поручении. */
  why?: string
  /** Обещание исполнителя его же словами («сделаю в четверг вечером»): напоминание потом цитирует его. */
  promise?: { text: string; at: string; due?: string }
  /** Картинка в кольце ленты, если владелец выбрал сам (ключ из STORY_ICONS). Пусто — лицо исполнителя или значок сферы. */
  icon?: string
  /** Значок, нарисованный ИИ под это дело: SVG 32×32, только чёрные линии (ai/glyph.ts). Важнее icon. */
  glyph?: string
  /** Своё фото дела в кольце: маленькая сжатая картинка (data URL). Важнее значка. */
  photo?: string
  /** Фото, видео и файлы по делу. Сами файлы лежат на устройстве (lib/media.ts, IndexedDB), здесь — ссылки. */
  media?: MediaRef[]
  /** Общее дело через сервер (связь приложений). */
  share?: TaskShare
  /** Как ассистент делал основу: шаги, выборы и почему. Показывается в ленте постом «Процесс». */
  work?: WorkLog
  /** Дело отменено вместе с проектом (ISO). status остаётся 'done' (дело закрыто), в «сделано» не считается. */
  cancelled?: string
  /** Записано без ИИ или без сети: разложить по проектам, когда появится ИИ. */
  unsorted?: boolean
}

/** Отчёт ассистента о работе по делу: что сделал, почему так, какие были другие варианты. */
export interface WorkLog {
  at: string
  /** Какую часть работы сделал, %. */
  share: number
  /** Одна фраза: почему начал именно так. */
  approach?: string
  /** Что сделал по шагам. */
  steps: string[]
  /** Ключевые выборы. verdict: 'ok' — владелец согласен, иначе текст выбранного им варианта. */
  decisions: WorkDecision[]
}

export interface WorkDecision {
  id: string
  chose: string
  why: string
  alts: string[]
  verdict?: string
}

/** Дело, общее с другим человеком через сервер: владелец поручил, исполнитель видит у себя. */
export interface TaskShare {
  /** owner — я поручил; assignee — поручили мне. */
  role: 'owner' | 'assignee'
  status: 'todo' | 'doing' | 'review' | 'done' | 'stuck' | 'cancelled'
  /** Ник другой стороны. */
  nick: string
  note?: string
  /** Отметка, которая не ушла без сети: отправится при следующей синхронизации. */
  pending?: Record<string, unknown>
}

export interface MediaRef {
  id: string
  kind: 'image' | 'video' | 'file' | 'audio'
  /** Длительность видео и голосовых, секунды. */
  duration?: number
  name: string
  size: number
  at: string
  /** Маленькое превью для ленты и кольца (data URL), у видео и файлов может не быть. */
  thumb?: string
}

export type PlaceKey = 'home' | 'work'
export interface Spot {
  lat: number
  lng: number
}

/** Согласие человека получать сообщения ассистента (раздел 14.5 ТЗ). */
export interface Consent {
  status: 'none' | 'invited' | 'yes' | 'stopped'
  at?: string
  via?: Channel
  text?: string
}

export interface Person {
  /** false — не напоминать человеку самому за час до срока. */
  autoNudge?: boolean
  id: string
  name: string
  role: string
  spaceId: string
  channel: Channel
  contact?: string
  autonomy: Autonomy
  formal: boolean // обращаться на «вы»
  /** Как называть в сообщениях: «Катюша», «Ахмет-бей», «мам». Пусто — по имени. */
  callName?: string
  /** Приветствие в начале разговора: 'auto' или пусто в поле — по времени суток, '' — без приветствия. */
  greeting?: string
  consent: Consent
  facts: string[] // память о человеке
  /** Чем человек может помочь: по этим словам ассистент подсказывает, кому поручить. */
  skills: string[]
  /** Чат человека с ботом владельца в Telegram: появляется, когда человек нажал «Запустить» по приглашению. */
  tgChat?: number
  birthday?: string // MM-DD
  promises: string[] // что владелец обещал этому человеку
  /** Когда ассистент последний раз подсказывал владельцу похвалить этого ребёнка: не чаще раза в неделю. */
  praisedAt?: string
  color: string
  /** Фото человека (маленькое, data URL). Позже — из его профиля в приложении. */
  photo?: string
  /** Логин человека в приложении: по нему отправим приглашение, когда заработает связь приложений. */
  login?: string
}

export interface Message {
  id: string
  personId: string
  at: string
  from: 'them' | 'assistant'
  text: string
  taskId?: string
  /**
   * sent — текст готов (для сообщений человека: получено); cancelled — отменено.
   * queued и scheduled остались от первой версии: новые сообщения в эти состояния не попадают.
   */
  state: 'sent' | 'queued' | 'scheduled' | 'cancelled'
  sendAt?: string
  /**
   * Мессенджеры к ассистенту ещё не подключены, поэтому сообщение отправляет сам владелец:
   * ассистент открывает чат с готовым текстом. Здесь время, когда владелец это сделал.
   */
  handed?: string
  /** bot — сообщение отправил Telegram-бот владельца; app — ушло в приложение человека через сервер. */
  via?: 'bot' | 'app'
  /** Ступень напоминания: 1 — мягкое, 2 — с маленьким первым шагом, 3 — с выходом (перенести или отдать). */
  nudge?: 1 | 2 | 3
  /** Бот отправляет сообщение прямо сейчас. */
  sending?: boolean
  /** Вложения сообщения: файлы на устройстве (lib/media.ts). */
  media?: MediaRef[]
  /** Для сообщений человека: когда владелец прочитал. Нет поля — не прочитано. */
  seen?: string
  /** system — строка ассистента в чате дела, исполнителю не уходит. */
  kind?: 'system'
}

export interface Txn {
  id: string
  spaceId: string
  type: 'expense' | 'income'
  amount: number
  category: string
  note: string
  at: string
}

export interface Goal {
  id: string
  spaceId: string
  title: string
  /** Картинка в кольце ленты (ключ из STORY_ICONS). */
  icon?: string
  /** Значок, нарисованный ИИ под проект (ai/glyph.ts). */
  glyph?: string
  deadline?: string
  why?: string
  /** Коротко о проекте для исполнителей: уходит в первом сообщении человеку по этому проекту. */
  brief?: string
  /** Этапы плана по порядку; пусто — простая цель со списком шагов. */
  phases?: string[]
  /** Вид плана из базы знаний ассистента (производство, поездка, выпечка…). */
  archetype?: string
  /** Что ассистент предположил, когда строил план. */
  assumptions?: string[]
  createdAt?: string
  /** local — план собран на устройстве по базе знаний; ai — уточнён моделью. */
  madeBy?: 'local' | 'ai'
  /** Короткое имя для кольца и адреса дела («Кафе»). */
  short?: string
  /** Совет ассистента о реальном сроке: живёт в проекте, пока его не закрыли. */
  advice?: { text: string; closed?: boolean }
  /** Дело всей группе («Дом: ужин»): имя группы. */
  group?: string
  /** Нет поля — проект идёт. */
  status?: 'active' | 'done' | 'cancelled' | 'archived'
  doneAt?: string
  /** Ведущий проекта (Person.id). Пусто — ведёт владелец. */
  leadId?: string
  /** Как называть проект в сообщениях исполнителям. Нет поля — по сфере: работа — как есть, остальное — не показывать. */
  shareTitle?: 'own' | 'hide' | 'alias'
  alias?: string
}

/** Что ассистент знает о владельце. Только на этом устройстве. */
export interface ProfileFact {
  id: string
  /** «Машина: Тойота Камри». До 80 знаков. */
  text: string
  kind: 'fact' | 'choice' | 'style'
  at: string
  from: 'said' | 'chosen' | 'edited'
}

/** Память о сроках: страховка, документы, обслуживание. Ассистент напоминает заранее. */
export interface Memo {
  id: string
  spaceId: string
  title: string
  kind: string
  /** Дата, когда срок истекает. */
  until: string
  /** На сколько месяцев обычно продлевается: нужно, чтобы после продления запомнить новый срок. */
  termMonths?: number
  /** За сколько дней начинать напоминать. */
  leadDays: number
  note?: string
  createdAt: string
  /** Дело на продление, если ассистент его уже создал. */
  taskId?: string
  snoozeUntil?: string
}

export interface CalEvent {
  id: string
  spaceId: string
  title: string
  start: string
  end: string
  withIds?: string[]
}

export interface InboxItem {
  id: string
  at: string
  spaceId: string
  source: 'email' | 'whatsapp' | 'telegram' | 'app' | 'voice' | 'note'
  from: string
  text: string
  processed?: boolean
}

/** Запись журнала: что ассистент сделал сам. Действие с сообщением можно отменить, пока оно не ушло. */
export interface AiAction {
  id: string
  at: string
  spaceId: string
  text: string
  messageId?: string
  undone?: boolean
}

/** Уведомление владельцу, которое не привязано к делу. */
export interface Notice {
  id: string
  at: string
  spaceId: string
  text: string
  personId?: string
}

export interface Settings {
  userName: string
  assistantName: string
  /** Как ассистент представляется: именем или как «ассистент владельца». */
  signature: 'name' | 'owner'
  currency: string
  aiAutonomy: Autonomy
  workStart: number // час
  workEnd: number
  quietFrom: number // тихие часы: с какого часа не беспокоить
  quietTo: number
  onboarded: boolean
  /** Город, из которого владелец обычно выезжает: нужен для подготовки поездок. */
  city?: string
  /** Записи перенесены из первой версии: один раз рассказываем, что изменилось. */
  fromV1?: boolean
  /** Ключ Telegram-бота владельца. Хранится только на этом устройстве. */
  tgToken?: string
  /** Имя бота без @. */
  tgBot?: string
  /** Секрет ссылки, по которой владелец подключает к боту себя: дела можно пересылать боту. */
  tgOwnerKey?: string
  /** Чат владельца с его ботом: всё, что он туда пишет или пересылает, становится делом. */
  tgOwnerChat?: number
  /** С какого обновления бота читать дальше. */
  tgOffset?: number
  /** Владелец включил оповещения браузера. */
  notify?: boolean
  /** Где дом и работа: для напоминаний у места. Только на этом устройстве. */
  places?: Partial<Record<PlaceKey, Spot>>
  /** Обучение: сколько раз отложены решения каждого вида и какие не поднимать наверх. */
  attn?: { skips: Record<string, number>; muted: string[] }
}

/** Своя группа людей: «Дом», «Офис», «Друзья». Человек может быть в нескольких. */
export interface Group {
  id: string
  name: string
  color: string
  memberIds: string[]
}

export interface Data {
  schema: number
  spaces: Space[]
  /** Группы людей, которые владелец собрал сам. */
  groups: Group[]
  tasks: Task[]
  people: Person[]
  messages: Message[]
  txns: Txn[]
  goals: Goal[]
  events: CalEvent[]
  inbox: InboxItem[]
  aiLog: AiAction[]
  notices: Notice[]
  memos: Memo[]
  /** Подсказки ассистента, которые владелец отложил: ключ карточки → до какого момента не показывать. */
  hidden: Record<string, string>
  /** Что ассистент знает о владельце. */
  profile: ProfileFact[]
  settings: Settings
}
