// Лента «Ждут вашего решения». Карточки не хранятся: они каждый раз выводятся из данных,
// поэтому решённый вопрос исчезает сам, а новый появляется без отдельной записи.
// У каждой карточки не больше двух действий: ассистент приходит с готовым предложением.

import { MEMO_KINDS } from '../ai/life'
import { detectPlan } from '../ai/plans'
import { candidates } from '../ai/roles'
import { dayDiff, firstName, fmtDate, fmtDue, plural } from '../lib/format'
import type { State } from '../store'
import type { Data, Memo, Person, Task } from '../types'
import { handoff, outboxOf } from './channels'
import { autoplan, isOverdue, riskOf } from './metrics'

export interface FeedAction {
  label: string
  primary?: boolean
  /** Строка-итог, если действие само ничего не сообщает. */
  run(s: State): string | void
}

export interface FeedCard {
  id: string
  tag: string
  tone: 'risk' | 'check' | 'plain'
  title: string
  body?: string
  actions: FeedAction[]
  weight: number
  /**
   * Подсказка, а не решение: ассистент предлагает, но дело от ответа не зависит
   * (срок через месяц, день рождения, входящее). На экране подсказки свёрнуты в одну строку.
   */
  hint?: boolean
}

/** Ниже этого веса карточка считается подсказкой. */
const HINT_BELOW = 61

const cut = (text: string, n = 150) => (text.length > n ? text.slice(0, n - 1).trimEnd() + '…' : text)
const hiddenNow = (d: Pick<Data, 'hidden'>, key: string, now: Date) => !!d.hidden[key] && new Date(d.hidden[key]) > now

/** Ближайший день рождения: дата и сколько дней осталось. */
export function nextBirthday(mmdd: string | undefined, now = new Date()): { date: Date; days: number } | null {
  const m = mmdd?.match(/^(\d{2})-(\d{2})$/)
  if (!m) return null
  let date = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]), 10)
  if (dayDiff(date.toISOString(), now) < 0) date = new Date(now.getFullYear() + 1, Number(m[1]) - 1, Number(m[2]), 10)
  return { date, days: dayDiff(date.toISOString(), now) }
}

export interface MemoAlert {
  memo: Memo
  days: number
  /** Пора напоминать: срок вошёл в окно, владелец не отложил и дело ещё не поставлено. */
  active: boolean
  task?: Task
  /** Кому можно поручить продление. */
  helper?: { person: Person; why: string }
  todo: string[]
}

/** Состояние срока из «Памяти»: сколько осталось и пора ли о нём говорить. */
export function memoAlert(memo: Memo, d: Pick<Data, 'tasks' | 'people'>, now = new Date()): MemoAlert {
  const days = dayDiff(memo.until, now)
  const task = d.tasks.find((t) => t.id === memo.taskId && t.status !== 'done')
  const snoozed = !!memo.snoozeUntil && new Date(memo.snoozeUntil) > now
  const kind = MEMO_KINDS.find((k) => k.kind === memo.kind)
  const c = kind?.role ? candidates(kind.role, { people: d.people, tasks: d.tasks, spaceId: memo.spaceId, now })[0] : undefined
  return { memo, days, active: days <= memo.leadDays && !snoozed && !task, task, helper: c && { person: c.person, why: c.why }, todo: kind?.todo ?? [] }
}

export function memoTitle(a: MemoAlert): string {
  const { memo, days } = a
  if (days < 0) return `${memo.title}: срок истёк ${-days} ${plural(-days, ['день', 'дня', 'дней'])} назад`
  if (days === 0) return `${memo.title}: срок истекает сегодня`
  if (days === 1) return `${memo.title}: срок истекает завтра`
  return `${memo.title}: ${plural(days, ['остался', 'осталось', 'осталось'])} ${days} ${plural(days, ['день', 'дня', 'дней'])}`
}

export function memoBody(a: MemoAlert, now = new Date()): string {
  const until = `До ${fmtDate(a.memo.until, now)}.`
  if (a.task) return `${until} Дело уже поставлено: «${a.task.title}».`
  const plan = a.todo.length ? ` Поставлю дело с шагами: ${a.todo.map((x) => x[0].toLowerCase() + x.slice(1)).slice(0, 2).join(', ')}${a.todo.length > 2 ? ' и дальше по списку' : ''}.` : ' Поставлю дело заранее, чтобы не делать в последний день.'
  const who = a.helper ? ` Можно поручить: ${a.helper.person.name}.` : ''
  return until + plan + who
}

export function buildFeed(d: Data, now = new Date()): FeedCard[] {
  const out: FeedCard[] = []
  const person = (id?: string) => d.people.find((p) => p.id === id)
  const goal = (id?: string) => d.goals.find((g) => g.id === id)

  // Первая встреча с новой версией: записи на месте, пример можно загрузить одним нажатием
  if (d.settings.fromV1)
    out.push({
      id: 'update', tag: 'Обновление', tone: 'check', weight: 100,
      title: 'Delegio обновился: теперь он раскладывает цели на планы',
      body: 'Ваши записи на месте. Большую цель скажите одной фразой внизу: задам несколько вопросов и соберу карту с этапами, сроками и исполнителями. Можно загрузить новый пример с людьми, динамикой и сроками: прежние записи сохранятся в копии.',
      actions: [
        { label: 'Оставить мои записи', primary: true, run: (s) => { s.setSettings({ fromV1: undefined }); return 'Записи на месте. Пример всегда можно загрузить в настройках' } },
        { label: 'Загрузить пример', run: (s) => { s.resetDemo(); return 'Загрузил новый пример. Прежние записи можно вернуть в настройках' } },
      ],
    })

  // Дело, которое на самом деле проект: предлагаем разложить
  for (const t of d.tasks) {
    if (t.status === 'done' || t.goalId || t.noPlan || t.assigneeId || t.by) continue
    const hit = detectPlan(t.title)
    if (!hit) continue
    out.push({
      id: 'big:' + t.id, tag: 'План', tone: 'check', weight: 95,
      title: `«${cut(t.title, 70)}» больше, чем одно дело`,
      body: 'Разложу на этапы и шаги со сроками, часть возьму на себя и предложу, кому поручить остальное. Спрошу только самое нужное.',
      actions: [
        { label: 'Разложить', primary: true, run: (s) => s.startFlow({ raw: t.title, title: hit.title, archetype: hit.archetype, fit: hit.fit, spaceId: t.spaceId, fromTaskId: t.id }) },
        { label: 'Оставить делом', run: (s) => { s.updateTask(t.id, { noPlan: true }); return 'Оставил одним делом' } },
      ],
    })
    break
  }

  // Решения по делам: приёмка, перенос, вопрос, черновик поручения
  const drafts = new Map<string, Task[]>()
  for (const t of d.tasks) {
    const dec = t.decision
    if (!dec || t.status === 'done') continue
    const p = person(t.assigneeId)
    const name = p ? firstName(p.name) : 'Исполнитель'
    if (dec.kind === 'accept')
      out.push({
        id: 'dec:' + t.id, tag: 'Проверка', tone: 'check', weight: 90,
        title: `${name}: готово «${cut(t.title, 60)}»`,
        body: cut(dec.note ?? (t.criterion ? `Готово, когда: ${t.criterion}` : 'Критерий результата не задан: посмотрите сами.'), 190),
        actions: [
          { label: 'Принять', primary: true, run: (s) => s.decide(t.id, true) },
          { label: 'Вернуть', run: (s) => s.openTask(t.id) },
        ],
      })
    else if (dec.kind === 'reschedule')
      out.push({
        id: 'dec:' + t.id, tag: 'Перенос', tone: 'plain', weight: 85,
        title: `${name} просит перенести «${cut(t.title, 50)}»`,
        body: `${t.due ? `Сейчас срок ${fmtDue(t.due, t.hasTime, now)}, ` : ''}просит ${fmtDue(dec.due, dec.hasTime, now)}. ${cut(dec.text, 110)}`,
        actions: [
          { label: 'Согласиться', primary: true, run: (s) => s.decide(t.id, true) },
          { label: 'Отказать', run: (s) => s.decide(t.id, false) },
        ],
      })
    else if (dec.kind === 'question')
      out.push({
        id: 'dec:' + t.id, tag: 'Вопрос', tone: 'plain', weight: 80,
        title: cut(dec.text, 110),
        body: `По делу «${cut(t.title, 70)}»`,
        actions: [
          { label: 'Ответить', primary: true, run: (s) => s.openTask(t.id) },
          { label: 'Вопрос снят', run: (s) => { s.decide(t.id, true); return 'Снял вопрос' } },
        ],
      })
    else {
      const key = t.goalId ?? 'single:' + t.id
      drafts.set(key, [...(drafts.get(key) ?? []), t])
    }
  }
  for (const [key, list] of drafts) {
    const first = list[0]
    const p = person(first.assigneeId)
    if (list.length === 1 && first.decision?.kind === 'draft') {
      const draft = first.decision.draft
      out.push({
        id: 'dec:' + first.id, tag: 'Поручение', tone: 'check', weight: 75,
        title: `Поручить «${cut(first.title, 60)}»: ${p?.name ?? 'исполнитель'}`,
        body: `Сообщение готово: «${cut(draft, 120)}»`,
        actions: [
          // Мессенджеры к ассистенту не подключены: кнопка открывает чат с готовым текстом, отправляет владелец
          { label: p ? handoff(p, draft).label : 'Отправить', primary: true, run: (s) => s.sendDraft(first.id, draft, 'open') },
          { label: 'Скажу сам', run: (s) => { s.dropDraft(first.id); return 'Сообщение убрал: расскажете сами' } },
        ],
      })
      continue
    }
    const names = [...new Set(list.map((t) => person(t.assigneeId)?.name).filter(Boolean))] as string[]
    out.push({
      id: 'drafts:' + key, tag: 'Поручения', tone: 'check', weight: 76,
      title: `${goal(first.goalId)?.title ?? 'План'}: ${list.length} ${plural(list.length, ['поручение ждёт', 'поручения ждут', 'поручений ждут'])} вашего «да»`,
      body: `Сообщения готовы: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` и ещё ${names.length - 4}` : ''}. После «да» покажу их списком: каждое отправляется одним нажатием.`,
      actions: [
        {
          label: 'Да, поручить', primary: true,
          run: (s) => {
            for (const t of list) if (t.decision?.kind === 'draft') s.sendDraft(t.id, t.decision.draft, 'quiet')
            s.openMore('outbox')
            return `Поручения записал: ${list.length}. Сообщения ждут отправки`
          },
        },
        { label: 'Посмотреть', run: (s) => (first.goalId ? s.openGoal(first.goalId) : s.openTask(first.id)) },
      ],
    })
  }

  // Сообщения, которые ассистент подготовил, а владелец ещё не отправил
  const outbox = outboxOf(d.messages, d.people, now)
  if (outbox.length === 1) {
    const { message: m, person: p } = outbox[0]
    out.push({
      id: 'out:' + m.id, tag: 'Сообщение', tone: 'check', weight: 74,
      title: `Сообщение готово: ${p.name}`,
      body: `«${cut(m.text, 170)}»`,
      actions: [
        { label: handoff(p, m.text).label, primary: true, run: (s) => s.handOff(m.id) },
        { label: 'Не отправлять', run: (s) => { s.skipMessage(m.id); return 'Сообщение убрал' } },
      ],
    })
  } else if (outbox.length > 1 && !hiddenNow(d, 'out:all', now)) {
    const names = [...new Set(outbox.map((x) => firstName(x.person.name)))]
    out.push({
      id: 'out:all', tag: 'Сообщения', tone: 'check', weight: 74,
      title: `Сообщения готовы: ${outbox.length}`,
      body: `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` и ещё ${names.length - 4}` : ''}. Мессенджеры ко мне ещё не подключены, поэтому отправляете вы: я открываю чат с готовым текстом.`,
      actions: [
        { label: 'Открыть список', primary: true, run: (s) => s.openMore('outbox') },
        { label: 'Позже', run: (s) => { s.hide('out:all', 1); return 'Хорошо, напомню завтра. Список есть в меню: «Сообщения»' } },
      ],
    })
  }

  // Сообщения, которые нельзя пропустить (например, человек написал СТОП)
  for (const n of d.notices)
    out.push({
      id: 'note:' + n.id, tag: 'Важно', tone: 'risk', weight: 72, title: cut(n.text, 150),
      actions: [
        { label: 'Понятно', primary: true, run: (s) => { s.dismissNotice(n.id); return 'Принято' } },
        ...(n.personId ? [{ label: 'Открыть профиль', run: (s: State) => s.openPerson(n.personId!) }] : []),
      ],
    })

  // Риски: просрочки и поручения, которые скорее всего сорвутся
  const risks: FeedCard[] = []
  for (const t of d.tasks) {
    if (t.decision || t.status === 'done' || t.by === 'assistant' || t.announced === false) continue
    const r = riskOf(t, d.tasks, now)
    if (!r) continue
    const p = person(t.assigneeId)
    const late = isOverdue(t, now)
    if (!p && !late) continue
    const days = t.due ? -dayDiff(t.due, now) : 0
    if (p)
      risks.push({
        id: 'risk:' + t.id, tag: 'Риск', tone: 'risk', weight: r.level === 'high' ? 70 + Math.min(days, 9) / 10 : 35,
        title: late ? `${firstName(p.name)}: просрочено «${cut(t.title, 60)}»` : `${firstName(p.name)} может не успеть «${cut(t.title, 55)}»`,
        body: `${late ? `Срок был ${fmtDue(t.due!, t.hasTime, now)}.` : `Срок ${fmtDue(t.due!, t.hasTime, now)}. ${r.why}.`} Подготовлю напоминание или сдвину срок на день.`,
        actions: [
          { label: 'Напомнить', primary: true, run: (s) => s.remind(t.id, true) },
          { label: 'Сдвинуть на день', run: (s) => s.shiftDue(t.id, 1) },
        ],
      })
    else if (days >= 1)
      risks.push({
        id: 'risk:' + t.id, tag: 'Риск', tone: 'risk', weight: 62 + Math.min(days, 9) / 10,
        title: `Просрочено: «${cut(t.title, 70)}»`,
        body: `Срок был ${fmtDue(t.due!, t.hasTime, now)}.${goal(t.goalId) ? ` Проект: ${goal(t.goalId)!.title}.` : ''} Закрыть или перенести?`,
        actions: [
          { label: 'Сделано', primary: true, run: (s) => { s.setStatus(t.id, 'done'); return `Закрыл «${cut(t.title, 60)}»` } },
          { label: 'На завтра', run: (s) => s.moveToTomorrow([t.id]) },
        ],
      })
  }
  out.push(...risks.sort((a, b) => b.weight - a.weight).slice(0, 3))

  // Сроки из «Памяти»
  for (const m of d.memos) {
    const a = memoAlert(m, d, now)
    if (!a.active) continue
    out.push({
      id: 'memo:' + m.id, tag: 'Срок', tone: a.days <= 7 ? 'risk' : 'plain', weight: a.days <= 7 ? 68 : 45,
      title: memoTitle(a), body: memoBody(a, now),
      actions: [
        a.helper
          ? { label: `Поручить: ${firstName(a.helper.person.name)}`, primary: true, run: (s) => s.memoToTask(m.id, a.helper!.person.id) }
          : { label: 'Поставить дело', primary: true, run: (s) => s.memoToTask(m.id) },
        { label: 'Позже', run: (s) => s.snoozeMemo(m.id) },
      ],
    })
  }

  // Дни рождения на ближайшую неделю
  for (const p of d.people) {
    const b = nextBirthday(p.birthday, now)
    if (!b || b.days > 7) continue
    const key = `bday:${p.id}:${b.date.getFullYear()}`
    if (hiddenNow(d, key, now)) continue
    const when = b.days === 0 ? 'сегодня' : b.days === 1 ? 'завтра' : fmtDue(b.date.toISOString(), false, now)
    out.push({
      id: key, tag: 'Дата', tone: 'plain', weight: b.days <= 2 ? 58 : 40,
      title: `${p.name}: день рождения ${when}`,
      body: p.facts.length ? `Вы запомнили: ${p.facts.slice(0, 2).map((f) => `«${f}»`).join(', ')}.` : 'Поставлю напоминание на утро этого дня.',
      actions: [
        {
          label: 'Напомнить утром', primary: true,
          run: (s) => {
            s.addTask({ title: `Поздравить: ${p.name}`, due: b.date.toISOString(), hasTime: true, durationMin: 10, spaceId: p.spaceId, withIds: [p.id], source: 'ai', notes: p.facts.slice(0, 3).join('. ') || undefined })
            s.hide(key, 30)
            return `Напомню ${when} в 10:00`
          },
        },
        { label: 'Не нужно', run: (s) => { s.hide(key, 30); return 'Хорошо, не напоминаю' } },
      ],
    })
  }

  // День не резиновый: что не помещается, предлагаем перенести
  const dayKey = `over:${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`
  if (!hiddenNow(d, dayKey, now)) {
    const overflow = autoplan(d.tasks, d.events, d.settings, null, now).overflow.filter((t) => !isOverdue(t, now) || dayDiff(t.due!, now) === 0)
    // Одно оставшееся дело и так стоит в карточке «Сейчас»: отдельная карточка его бы только повторяла
    if (overflow.length > 1) {
      const evening = now.getHours() >= d.settings.workEnd
      out.push({
        id: dayKey, tag: 'День', tone: 'plain', weight: 60,
        title: evening ? `День закончился, осталось ${overflow.length} ${plural(overflow.length, ['дело', 'дела', 'дел'])}` : `Сегодня не помещается ${overflow.length} ${plural(overflow.length, ['дело', 'дела', 'дел'])}`,
        body: cut(overflow.map((t) => `«${t.title}»`).join(', '), 170),
        actions: [
          { label: 'Перенести на завтра', primary: true, run: (s) => s.moveToTomorrow(overflow.map((t) => t.id)) },
          { label: 'Оставить', run: (s) => { s.hide(dayKey, 1); return 'Оставил на сегодня' } },
        ],
      })
    }
  }

  // Входящие, которые ещё никто не разобрал
  const inbox = d.inbox.filter((i) => !i.processed)
  if (inbox.length) {
    const it = inbox[0]
    out.push({
      id: 'inbox:' + it.id, tag: 'Входящее', tone: 'plain', weight: 50,
      title: `${it.from}: ${cut(it.text, 90)}`,
      body: inbox.length > 1 ? `И ещё ${inbox.length - 1} во входящих.` : 'Сделаю делом на завтра или уберу.',
      actions: [
        { label: 'Сделать делом', primary: true, run: (s) => s.inboxToTask(it.id) },
        { label: 'Убрать', run: (s) => { s.inboxDismiss(it.id); return 'Убрал из входящих' } },
      ],
    })
  }

  return out.sort((a, b) => b.weight - a.weight).map((c) => (c.weight < HINT_BELOW ? { ...c, hint: true } : c))
}

/** Сколько решений ждёт владельца (без подсказок). */
export const decisionsIn = (feed: FeedCard[]): number => feed.filter((c) => !c.hint).length
