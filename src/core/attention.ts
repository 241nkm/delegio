// «Маркер ассистента»: что решаете вы, что не упустить и что идёт само.
// Лайм — только у фразы-просьбы, которую решаете вы. Не больше одного маркера на карточку.
// Чистые функции: данные и время, без интерфейса.

import { dayDiff, firstName, fmtDue } from '../lib/format'
import type { Data, Decision, Task } from '../types'
import { goalName, projectStats } from './projects'
import { buildZones, type QuickAct } from './zones'

export type Level = 'decide' | 'watch' | 'auto'
export type AttnKind = Decision['kind'] | 'work'

export interface Answer { label: string; act: QuickAct | 'reject' }

export interface Attn {
  id: string
  level: Level
  kind?: AttnKind
  taskId?: string
  goalId?: string
  memoId?: string
  personId?: string
  /** «Отчёты · Работа · 4 из 5 готово». */
  meta: string
  /** Факт перед маркером: «Дина сдала отчёт.» */
  lead?: string
  /** Фраза под маркером, со сроком: «Принять до 18:00?» */
  mark?: string
  /** Не больше двух строк; bold — ключевой факт. */
  brief?: { text: string; bold?: [number, number] }
  answers?: Answer[]
  /** Для «Не упустить»: «▲ 2 дня», «18:00», «22 дек». */
  time?: { text: string; late?: boolean; date?: boolean }
  /** Строка дела для «Не упустить» и «Идёт само». */
  title?: string
  /** Почему это сейчас: одна фраза. */
  why?: string
  rank: number[]
}

type D = Pick<Data, 'tasks' | 'goals' | 'people' | 'messages' | 'memos' | 'spaces'> & { settings?: Data['settings'] }

const time = (iso?: string) => (iso ? new Date(iso).getTime() : Infinity)
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
const fem = (name: string) => /[ая]$/i.test(name)
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const dateShort = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]}` }

/** Первое число со знаком, процентом или валютой: его выделяем жирным. */
export function boldOf(text: string): [number, number] | undefined {
  const m = /[+−-]?\d[\d\s.,]*\s?(%|₽|\$|€|ч\b|дн)/.exec(text)
  if (!m) return undefined
  const s = m.index
  const val = m[0].trimEnd()
  return [s, s + val.length]
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)
const short = (t: Task) => clip(t.title.replace(/[.!]+$/, ''), 40)

/** Срок к просьбе: «до 18:00» сегодня, «до завтра», «до 22 дек». */
function until(t: Task, now: Date): string {
  if (!t.due) return ''
  const dd = dayDiff(t.due, now)
  if (dd < 0) return ''
  if (dd === 0) return t.hasTime ? ` до ${hhmm(t.due)}` : ' сегодня'
  if (dd === 1) return ' до завтра'
  return ` до ${dateShort(t.due)}`
}

function metaOf(t: Task, d: D): string {
  const sp = d.spaces.find((s) => s.id === t.spaceId)?.name
  const g = t.goalId ? d.goals.find((x) => x.id === t.goalId) : undefined
  if (!g) return sp ?? ''
  const st = projectStats(g, d.tasks)
  return [goalName(g), sp, `${st.done} из ${st.total} готово`].filter(Boolean).join(' · ')
}

function briefOf(t: Task, d: D, now: Date, used: string): Attn['brief'] {
  const theirs = d.messages.filter((m) => m.taskId === t.id && m.from === 'them' && m.state !== 'cancelled').sort((a, b) => a.at.localeCompare(b.at)).at(-1)
  const dec = t.decision
  const note = dec?.kind === 'accept' ? dec.note : undefined
  const raw = theirs?.text || note || (dec && dec.text !== used ? dec.text : '') || (t.due ? `Срок ${fmtDue(t.due, t.hasTime, now)}.` : '')
  if (!raw) return undefined
  const text = clip(raw.replace(/\s+/g, ' ').trim(), 140)
  return { text, bold: boldOf(text) }
}

/** Решение по одному делу — то же, что на главном. */
export function decideOf(t: Task, d: D, now: Date = new Date()): Attn | null {
  const p = d.people.find((x) => x.id === t.assigneeId)
  const name = p ? firstName(p.name) : ''
  const dec = t.decision
  const base = { id: 'task:' + t.id, level: 'decide' as const, taskId: t.id, goalId: t.goalId, personId: p?.id, meta: metaOf(t, d), title: t.title }
  const rank = [t.due ? 0 : 1, time(t.due), time(t.createdAt)]
  if (dec?.kind === 'accept') {
    const lead = name ? `${name} ${fem(name) ? 'сдала' : 'сдал'} «${short(t)}».` : `Готово «${short(t)}».`
    return { ...base, kind: 'accept', lead, mark: `Принять${until(t, now)}?`, brief: briefOf(t, d, now, ''), answers: [{ label: 'Принять', act: 'accept' }, { label: 'Вернуть с правкой', act: 'reject' }], why: t.due ? `Срок ${fmtDue(t.due, t.hasTime, now)}` : 'Работа сдана и ждёт приёмки', rank }
  }
  if (dec?.kind === 'reschedule') {
    const lead = `${name || 'Исполнитель'} просит перенести «${short(t)}».`
    return { ...base, kind: 'reschedule', lead, mark: `Согласиться на ${fmtDue(dec.due, dec.hasTime, now)}?`, brief: briefOf(t, d, now, dec.text), answers: [{ label: 'Согласен', act: 'agree' }, { label: 'Отказать', act: 'reject' }], why: 'Человек ждёт ответа, чтобы планировать', rank }
  }
  if (dec?.kind === 'question') {
    const lead = name ? `${name} ${fem(name) ? 'спрашивает' : 'спрашивает'} про «${short(t)}».` : `Вопрос по «${short(t)}».`
    return { ...base, kind: 'question', lead, mark: `Ответить${until(t, now)}?`, brief: { text: clip(dec.text, 140), bold: boldOf(dec.text) }, answers: [{ label: 'Ответить', act: 'answer' }], why: 'Без ответа дело стоит', rank }
  }
  if (dec?.kind === 'draft') {
    const lead = `Поручение «${short(t)}» готово.`
    return { ...base, kind: 'draft', lead, mark: name ? `Отправить ${name}?` : 'Отправить?', brief: { text: clip(dec.draft.replace(/\s+/g, ' '), 140) }, answers: [{ label: 'Отправить', act: 'send' }, { label: 'Не отправлять', act: 'reject' }], why: 'Пока не отправлено, человек не знает о деле', rank }
  }
  // Исполнитель просит пересмотреть моё поручение — мой ход
  if (t.review && !t.review.answer && t.review.by !== 'me') {
    const by = d.people.find((x) => x.id === t.review!.by)
    const who = by ? firstName(by.name) : name || 'Исполнитель'
    return { ...base, kind: 'question', lead: `${who} просит пересмотреть «${short(t)}».`, mark: 'Пересмотреть или оставить?', brief: { text: clip(`${t.review.reason}${t.review.offer?.text ? ' · ' + t.review.offer.text : ''}`, 140) }, answers: [{ label: 'Ответить', act: 'answer' }], why: 'Человек ждёт ответа, чтобы планировать', rank }
  }
  // Меня просят решить (сотрудник → руководитель) — мой ход, пока не утвердил или не ответил «Не сейчас»
  if (t.share?.role === 'assignee' && t.share.kind === 'decision' && (t.share.status === 'todo' || t.share.status === 'doing')) {
    return { ...base, kind: 'question', lead: `Просят вашего решения: «${short(t)}».`, mark: `Утвердить${until(t, now)}?`, brief: { text: `Просит @${t.share.nick}` }, answers: [{ label: 'Открыть', act: 'answer' }], why: 'Без вашего решения дело стоит', rank }
  }
  const open = t.work?.decisions.filter((x) => !x.verdict) ?? []
  if (open.length) {
    const first = open[0]
    return { ...base, kind: 'work', lead: `Ассистент сделал основу «${short(t)}».`, mark: 'Согласиться с выбором?', brief: { text: clip(`${first.chose}${first.why ? ': ' + first.why : ''}`, 140) }, answers: [{ label: 'Посмотреть', act: 'open' }], why: 'Ассистент ждёт вашего слова, чтобы продолжить', rank: [1, Infinity, time(t.work!.at)] }
  }
  return null
}

/** Раскладка на «решаете вы», «не упустить», «идёт само». */
export function attention(d: D, now = new Date()): { decide: Attn[]; watch: Attn[]; auto: Attn[] } {
  const muted = new Set(d.settings?.attn?.muted ?? [])
  const decide: Attn[] = []
  const taken = new Set<string>()
  for (const t of d.tasks) {
    if (t.status === 'done' || t.cancelled) continue
    const a = decideOf(t, d, now)
    if (!a) continue
    if (a.kind && muted.has(a.kind)) a.rank = [9, ...a.rank]
    else a.rank = [0, ...a.rank]
    decide.push(a)
    taken.add(t.id)
  }
  decide.sort((a, b) => cmp(a.rank, b.rank))

  const z = buildZones({ ...d, memos: d.memos ?? [] }, now)
  const watch: Attn[] = []
  const auto: Attn[] = []
  const seen = new Set<string>()
  const taskOf = (id?: string) => (id ? d.tasks.find((x) => x.id === id) : undefined)
  for (const it of z.stuck) {
    const r = it.ring
    if (r.taskId && taken.has(r.taskId)) continue
    seen.add(r.id)
    const t = taskOf(r.taskId)
    const late = r.due ? -dayDiff(r.due, now) : 0
    const text = late > 0 ? `▲ ${late} ${late === 1 ? 'день' : late < 5 ? 'дня' : 'дней'}` : '▲'
    watch.push({ id: r.id, level: 'watch', taskId: r.taskId, goalId: r.goalId, personId: t?.assigneeId, meta: t ? metaOf(t, d) : '', title: r.title, why: r.why || r.sub, time: { text, late: true }, rank: [2, time(r.due)] })
  }
  for (const g of z.flow) for (const it of g.items) {
    const r = it.ring
    if (seen.has(r.id) || (r.taskId && taken.has(r.taskId))) continue
    const t = taskOf(r.taskId)
    const ms = r.due ? time(r.due) - now.getTime() : Infinity
    if (r.kind === 'memo' && r.due && dayDiff(r.due, now) <= 7) {
      watch.push({ id: r.id, level: 'watch', memoId: r.memoId, meta: '', title: r.title, why: r.why || r.sub, time: { text: dateShort(r.due), date: true }, rank: [5, time(r.due)] })
    } else if (t && r.due && t.hasTime && ms < 24 * 3600e3) {
      const hot = ms < 3 * 3600e3
      watch.push({ id: r.id, level: 'watch', taskId: t.id, goalId: t.goalId, personId: t.assigneeId, meta: metaOf(t, d), title: r.title, why: r.why || r.sub, time: { text: ms < 0 ? `▲ ${hhmm(r.due)}` : hhmm(r.due), late: ms < 0 || hot }, rank: [ms < 0 ? 1 : hot ? 2 : 3, time(r.due)] })
    } else {
      auto.push({ id: r.id, level: 'auto', taskId: r.taskId, goalId: r.goalId, memoId: r.memoId, personId: t?.assigneeId, meta: t ? metaOf(t, d) : '', title: r.title, why: r.why || r.sub, rank: [time(r.due)] })
    }
  }
  watch.sort((a, b) => cmp(a.rank, b.rank))
  auto.sort((a, b) => cmp(a.rank, b.rank))
  return { decide, watch, auto }
}

const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0) ? -1 : 1
  return 0
}

const WORDS = ['', 'Одно', 'Два', 'Три', 'Четыре', 'Пять', 'Шесть', 'Семь', 'Восемь', 'Девять']

/** Шапка «Сегодня»: маркер — только на фразе о решениях. */
export function summary(decide: Attn[], next?: { title: string; due?: string; hasTime?: boolean }, now = new Date()): { mark?: string; rest: string } {
  const n = decide.length
  if (!n) {
    const tail = next?.due ? ` Следующее — ${fmtDue(next.due, next.hasTime, now)}: ${clip(next.title, 40)}.` : ''
    return { rest: `Всё идёт само. От вас ничего не нужно.${tail}` }
  }
  if (n === 1) return { mark: 'Одно решение.', rest: 'Остальное идёт само.' }
  const secs = n * 30
  const word = n < WORDS.length ? WORDS[n] : String(n)
  const dur = secs <= 60 ? 'около минуты' : `около ${Math.ceil(secs / 60)} минут`
  const noun = n % 10 >= 2 && n % 10 <= 4 && (n < 10 || n > 20) ? 'решения' : 'решений'
  return { mark: `${word} ${noun}, ${dur}.`, rest: 'Остальное идёт само.' }
}

/** Ближайший срок у исполнителей — «что будет дальше», когда решать нечего. */
export function nextUp(d: Pick<Data, 'tasks'>, now = new Date()): Task | undefined {
  return d.tasks.filter((t) => t.status !== 'done' && !t.cancelled && t.assigneeId && t.due && time(t.due) > now.getTime())
    .sort((a, b) => time(a.due) - time(b.due))[0]
}

/** «Люди»: «[Дина ждёт ответа], Ахмет молчит 2 дня.» */
export function peopleSummary(d: D, now = new Date()): { mark?: string; rest: string } {
  const { decide, watch } = attention(d, now)
  const waiting = [...new Set(decide.map((a) => a.personId).filter((x): x is string => !!x))]
  const silent = [...new Set(watch.filter((a) => a.time?.late && a.personId).map((a) => a.personId!))].filter((id) => !waiting.includes(id))
  const nm = (id: string) => firstName(d.people.find((p) => p.id === id)?.name ?? '')
  const mark = waiting.length ? (waiting.length === 1 ? `${nm(waiting[0])} ждёт ответа` : `${waiting.length} человека ждут ответа`) : undefined
  const rest = silent.length ? `${silent.slice(0, 2).map(nm).join(', ')} ${silent.length > 1 ? 'молчат' : 'молчит'}.` : mark ? '' : 'Все при деле, от вас ничего не ждут.'
  return { mark, rest }
}
