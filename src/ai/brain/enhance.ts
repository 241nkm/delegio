// Связка «мозга» с делами. Правила срабатывают сразу, как раньше, а модель следом дополняет
// новое дело: готовит помощь по существу, уточняет сферу и важность. Если модель выключена или
// не справилась, дело остаётся таким, каким его сделали правила.
// Подписка на хранилище, а не правка каждого места, где создаются дела: так ни одно новое дело не пропадёт.

import { create } from 'zustand'
import { setAssistantReply, useStore } from '../../store'
import type { Prepared, Task } from '../../types'
import { fmtDue, uid } from '../../lib/format'
import { sphereOf } from '../parser'
import { askJson, askText, brainReady, useBrain } from './engine'
import { ANY_OFFER, execPrompt, liveBase, offerFor, preparedOf, readExec, workOf } from './executor'
import { gather, queryOf, sourcesBlock, type Source } from './web'
import { stepContext } from './context'
import { blockedBy } from '../../core/team'
import { readTaskAnswer, SPACE_TYPE, TASK_SCHEMA, taskPrompt, type TaskBrainResult } from './task'
import { roomy } from './cloud'
import { depthOf, memoGet, memoSet, normText } from './speed'

// ───── Помощь по делу заранее ─────
// Пока человек печатает, ассистент уже готовит помощь по этой фразе: к моменту, когда дело записано, она часто готова.
// Только на платном главном ИИ (DeepSeek): бесплатные лимиты на догадки не тратим.
const early = new Map<string, { at: number; p: Promise<unknown> }>()

const helpOpts = (title: string, background?: boolean) => {
  // Простые дела — быстрой моделью, важные — сильной: думать там, где это нужно
  const deep = depthOf(title) === 'deep'
  return { maxTokens: 600, quick: true, fast: !deep, background, profile: true, use: 'parse' as const }
}

/** Начать готовить помощь по фразе, которую человек сейчас печатает. */
export function prefetchHelp(title: string) {
  const t = title.trim()
  if (t.length < 6 || !brainReady() || !roomy() || memoGet('help', t)) return
  const k = normText(t)
  const hit = early.get(k)
  if (hit && Date.now() - hit.at < 120_000) return
  const { system, user } = taskPrompt({ title: t })
  early.set(k, { at: Date.now(), p: askJson(system, user, TASK_SCHEMA, helpOpts(t)) })
  if (early.size > 12) early.delete(early.keys().next().value as string)
}

/** Дела, которые уже были, когда приложение открылось, или уже прошли через модель. */
const seen = new Set<string>()
/** Дела, по которым модель сейчас думает: карточка показывает «Думаю…». */
export const useThinking = () => useBrain((s) => s.busy)

const FRESH_MS = 2 * 60e3

/** Дело стоит дополнять: новое, своё (не шаг плана), ещё без помощи по существу. */
function worth(t: Task, now: number): boolean {
  if (seen.has(t.id)) return false
  if (t.status === 'done' || t.goalId || t.by === 'assistant') return false
  if (now - new Date(t.createdAt).getTime() > FRESH_MS) return false
  return !hasRealHelp(t.prepared)
}

/**
 * Правила дали точную помощь, которую модель не улучшит: рецепт из встроенной базы с количествами.
 * Шаблоны правил («план звонка», «структура») общие для всех дел, их модель заменяет помощью по этому делу.
 */
export function hasRealHelp(p?: Prepared): boolean {
  if (!p) return false
  return /^Рецепт:/.test(p.title) && !!p.text?.trim()
}

/** Собирает правку дела из ответа модели, не затирая то, что задал человек или правила. */
export function patchFrom(t: Task, r: TaskBrainResult, ctx: { spaces: { id: string; type: string }[]; defaultSpaceId: string }): Partial<Task> {
  const patch: Partial<Task> = {}
  if (r.prepared) {
    // Ссылки на поиск от правил оставляем внизу помощи.
    const links = t.prepared?.links?.length ? t.prepared.links : undefined
    patch.prepared = { ...r.prepared, links }
  }
  if (r.checklist && !t.checklist?.length) patch.checklist = r.checklist
  // Важность из фразы («срочно») главнее; модель уточняет только обычные дела.
  if (t.priority === 2 && r.priority !== 2) patch.priority = r.priority
  // Сферу меняем, только если дело попало в пространство по умолчанию и в словах не было подсказки
  // («дома», «для клиента»): то, что ясно из слов, правила уже решили сами.
  const cur = ctx.spaces.find((s) => s.id === t.spaceId)
  const want = SPACE_TYPE[r.sphere]
  const homeId = ctx.spaces.find((s) => s.type === 'family')?.id
  const workId = ctx.spaces.find((s) => s.type === 'company')?.id
  const unclear = sphereOf(t.title, '\u0000', homeId, workId) === '\u0000'
  if (unclear && t.spaceId === ctx.defaultSpaceId && cur && cur.type !== want) {
    const to = ctx.spaces.find((s) => s.type === want)
    if (to) patch.spaceId = to.id
  }
  return patch
}

/** Спросить модель про одно дело и применить ответ. Возвращает, получилось ли. */
export async function helpWith(taskId: string, o: { quiet?: boolean; force?: boolean; background?: boolean; search?: boolean } = {}): Promise<boolean> {
  seen.add(taskId)
  const s = useStore.getState()
  const t = s.tasks.find((x) => x.id === taskId)
  if (!t || !brainReady()) return false
  const person = s.people.find((p) => p.id === t.assigneeId)
  const context = stepContext(t, s)
  const { system, user } = taskPrompt({
    title: t.title,
    notes: t.notes,
    assignee: person ? `${person.name}${person.role ? `, ${person.role}` : ''}` : undefined,
    due: t.due ? fmtDue(t.due, t.hasTime) : undefined,
    context,
  })
  // То же дело недавно уже разбирали — ответ из памяти сразу; заранее начатый ответ (пока печатал) — берём его
  const plain = !t.notes?.trim() && !person && !o.force && !context
  const k = normText(t.title)
  const pre = plain ? early.get(k) : undefined
  const remembered = plain ? memoGet<unknown>('help', t.title) : undefined
  if (pre) early.delete(k)
  const raw = remembered ?? (pre && Date.now() - pre.at < 120_000 ? await pre.p.catch(() => null) : null) ?? await askJson(system, user, TASK_SCHEMA, o.force || context ? { ...helpOpts(t.title, o.background), maxTokens: 1200, quick: false, fast: false } : helpOpts(t.title, o.background)).catch(() => null)
  const r = readTaskAnswer(raw as Parameters<typeof readTaskAnswer>[0])
  if (r?.prepared && plain && !remembered) memoSet('help', t.title, raw)
  const now = useStore.getState()
  const fresh = now.tasks.find((x) => x.id === taskId)
  if (!fresh) return false
  // Нажали «Помоги» — никогда не молчим: если не вышло, говорим и даём повторить
  const fail = () => {
    if (!o.quiet || o.force) now.say('Не получилось подготовить помощь.', { label: 'Повторить', run: () => void helpWith(taskId, { force: true }) })
    return false
  }
  if (!r || !r.prepared) return fail()
  const patch = patchFrom(fresh, r, { spaces: now.spaces, defaultSpaceId: now.ui.spaceId })
  if (o.force && fresh.prepared?.items?.length && r.prepared) patch.prepared = { ...r.prepared, links: fresh.prepared.links }
  if (!Object.keys(patch).length) return fail()
  now.updateTask(taskId, patch, r.prepared ? `Ассистент: ${r.say.toLowerCase().replace(/\.$/, '')}` : undefined)
  if (r.prepared) now.say(`${r.say}: «${fresh.title}»`, { label: 'Открыть', run: () => useStore.getState().openTask(taskId) })
  return true
}

/** Проработка после «Выгрузи всё из головы»: по одному делу в фоне — варианты, где купить, что выбрать. */
export function queueWorkup(ids: string[]) {
  for (const id of ids) void helpWith(id, { background: true, quiet: true })
}

let started = false

/** Запускается один раз при старте: следит за новыми делами и отдаёт их модели. */
export function watchTasks() {
  if (started) return
  started = true
  for (const t of useStore.getState().tasks) seen.add(t.id)
  useStore.subscribe((st, prev) => {
    if (st.tasks === prev.tasks) return
    if (!brainReady()) {
      // Модель ещё не готова: новые дела оставим правилам, но не будем трогать их задним числом.
      for (const t of st.tasks) seen.add(t.id)
      return
    }
    // Закрытые шаги запускают следующие шаги ассистента
    for (const t of st.tasks) if (t.status === 'done' && prev.tasks.find((x) => x.id === t.id)?.status !== 'done') startUnblocked(t.id)
    const now = Date.now()
    const fresh = st.tasks.filter((t) => worth(t, now))
    // Если одной фразой создано много дел (повторы, «3 раза в день»), дополняем только первое.
    for (const t of fresh) seen.add(t.id)
    const first = fresh[0]
    if (!first) return
    const o = offerFor(first.title)
    if (o) {
      // Работу, которую ассистент может сделать сам, он предлагает, а не делает молча: это дольше и не всегда нужно.
      setTimeout(() => useStore.getState().say(`Могу сделать сам ${o.what}, примерно ${o.share}% работы`, { label: 'Сделай', run: () => { useStore.getState().openTask(first.id); void doBase(first.id) } }), 1800)
    // На платном главном ИИ помощь готовится сразу, а не ждёт, пока человек перестанет пользоваться приложением
    } else void helpWith(first.id, { quiet: true, background: !roomy() })
  })
}

// ───── Ассистент делает основу сам ─────

/**
 * Ассистент делает основу дела: текст, план, конспект. onDelta показывает текст по мере написания.
 * Возвращает, получилось ли. Дело остаётся за человеком: основа лежит в нём, а «что осталось» становится пунктами.
 */
/** Над каким делом ассистент сейчас работает и что уже написал: карточка показывает это вживую. */
export const useWork = create<{ taskId: string | null; text: string }>(() => ({ taskId: null, text: '' }))

export async function doBase(taskId: string, opt: { any?: boolean; hint?: string; background?: boolean } = {}): Promise<boolean> {
  if (useWork.getState().taskId) return false
  seen.add(taskId)
  const s = useStore.getState()
  const t = s.tasks.find((x) => x.id === taskId)
  const o = t && (offerFor(t.title) ?? (opt.any ? ANY_OFFER : null))
  if (!t || !o || !brainReady()) return false
  useWork.setState({ taskId, text: '' })
  let sources: Source[] = []
  if (o.web && useBrain.getState().prefs.web) {
    const q = queryOf(t.title)
    useWork.setState({ text: `Ищу в интернете: «${q}»…` })
    sources = await gather([q], { book: o.web === 'book' }).catch(() => [])
    useWork.setState({ text: sources.length ? `Нашёл ${sources.length}: ${sources.map((x) => x.title).join(', ')}. Пишу основу…` : 'В открытых источниках ничего не нашёл, пишу по своим знаниям…' })
  }
  const { system, user } = execPrompt(t, o, sources.length ? sourcesBlock(sources) : undefined, opt.hint, stepContext(t, s))
  const raw = await askText(system, user, { maxTokens: 1100, background: opt.background, onDelta: (x) => { const live = liveBase(x); if (live) useWork.setState({ text: live }) } }).finally(() => useWork.setState({ taskId: null, text: '' }))
  const r = raw ? readExec(raw, o.share) : null
  const now = useStore.getState()
  const fresh = now.tasks.find((x) => x.id === taskId)
  if (!fresh) return false
  if (!r) {
    now.say('Не получилось сделать основу. Попробуйте ещё раз или опишите задачу подробнее')
    return false
  }
  const had = new Set((fresh.checklist ?? []).map((c) => c.text.toLowerCase()))
  const add = r.left.filter((x) => !had.has(x.toLowerCase())).map((text) => ({ id: uid(), text, done: false }))
  now.updateTask(taskId, {
    prepared: preparedOf(o, r, sources),
    checklist: add.length ? [...(fresh.checklist ?? []), ...add] : fresh.checklist,
    // Как делал и почему: пост «Процесс» в ленте вместо всплывающей плашки
    work: workOf(r, new Date().toISOString(), uid),
  }, opt.hint ? `Ассистент переделал основу: ${opt.hint.slice(0, 80)}` : `Ассистент сделал основу, примерно ${r.share}%`)
  return true
}

/** Шаги, которые человек отдал ассистенту: делаем по одному, пока занят — ждём. */
export async function runAssistant(ids: string[]): Promise<void> {
  for (const id of ids) {
    for (let i = 0; i < 600 && useWork.getState().taskId; i++) await new Promise((r) => setTimeout(r, 500))
    const st = useStore.getState()
    const t = st.tasks.find((x) => x.id === id)
    if (!t || t.prepared) continue
    // Шаг не начинается, пока не готовы предыдущие: «ОКВЭД и пакет» ждёт сканы из шага 1.
    // Он стартует сам, когда предыдущий закроют (startUnblocked).
    if (blockedBy(t, st.tasks).length) continue
    await doBase(id, { any: true }).catch(() => false)
  }
}

/** Шаг закрыли: шаги ассистента, которые его ждали, стартуют сами и видят его материалы. */
export function startUnblocked(doneId: string) {
  const st = useStore.getState()
  const ready = st.tasks.filter((t) => t.by === 'assistant' && !t.prepared && t.status !== 'done' && t.after?.includes(doneId) && !blockedBy(t, st.tasks).length)
  if (ready.length) void runAssistant(ready.map((t) => t.id))
}

// ───── К напоминанию дело уже подготовлено ─────

const readied = new Set<string>()
let lastPrep = 0
const PREP_AHEAD = 3 * 3600e3

/**
 * Дела, срок которых наступает в ближайшие 3 часа: ассистент заранее готовит по ним помощь
 * (что сделать, материалы, черновик сообщения), чтобы к напоминанию всё было в деле.
 * Работает, пока приложение открыто: без сервера браузер не может разбудить ИИ сам.
 * Возвращает id дела, которое взял в работу, или null.
 */
export function prepareDue(now = Date.now()): string | null {
  // Не чаще раза в минуту: бесплатные лимиты нужны живым запросам
  if (!brainReady() || useWork.getState().taskId || now - lastPrep < 60_000) return null
  const t = useStore.getState().tasks.find((x) =>
    x.status !== 'done' && x.due && !x.prepared && !readied.has(x.id) && x.by !== 'assistant' &&
    new Date(x.due).getTime() - now < PREP_AHEAD && new Date(x.due).getTime() > now - 3600e3)
  if (!t) return null
  readied.add(t.id)
  seen.add(t.id)
  lastPrep = now
  if (offerFor(t.title)) void doBase(t.id, { background: true })
  else void helpWith(t.id, { quiet: true, background: true })
  return t.id
}

// ───── Ассистент в чате шага ─────
// В своём шаге — напарник: советует, делает свою часть, даёт варианты. В шаге исполнителя — менеджер:
// подсказывает, как узнать ход дела и что написать человеку, но сам людям не пишет.
setAssistantReply(async (taskId, text) => {
  const st = useStore.getState()
  const t = st.tasks.find((x) => x.id === taskId)
  if (!t || !brainReady()) return null
  const mine = !t.assigneeId || (t.team ?? []).some((s) => s.who === 'me')
  const role = mine
    ? 'Ты напарник владельца по этому шагу: отвечай по существу, предлагай 2–3 варианта, где выбор неочевиден, и сразу делай свою часть (текст, список, расчёт).'
    : 'Шаг делает другой человек, ты помогаешь владельцу как менеджер: подскажи, как узнать ход дела, что написать исполнителю, что можно сделать самому. Людям сам не пиши и не обещай этого.'
  const system = `Ты — ассистент в приложении-задачнике. ${role} Пиши коротко, простыми словами, без вступлений. Если не хватает данных — задай один уточняющий вопрос.`
  const ctx = stepContext(t, st)
  const user = `Шаг: ${t.title}${t.notes ? `\nЗаметка: ${t.notes}` : ''}${ctx ? `\n${ctx}` : ''}\n\nВопрос владельца: ${text}`
  return askText(system, user, { maxTokens: 900, use: 'parse' })
})
