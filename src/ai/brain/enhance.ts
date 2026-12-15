// Связка «мозга» с делами. Правила срабатывают сразу, как раньше, а модель следом дополняет
// новое дело: готовит помощь по существу, уточняет сферу и важность. Если модель выключена или
// не справилась, дело остаётся таким, каким его сделали правила.
// Подписка на хранилище, а не правка каждого места, где создаются дела: так ни одно новое дело не пропадёт.

import { useStore } from '../../store'
import type { Prepared, Task } from '../../types'
import { fmtDue } from '../../lib/format'
import { sphereOf } from '../parser'
import { askJson, brainReady, useBrain } from './engine'
import { readTaskAnswer, SPACE_TYPE, TASK_SCHEMA, taskPrompt, type TaskBrainResult } from './task'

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
export async function helpWith(taskId: string, o: { quiet?: boolean; force?: boolean } = {}): Promise<boolean> {
  seen.add(taskId)
  const s = useStore.getState()
  const t = s.tasks.find((x) => x.id === taskId)
  if (!t || !brainReady()) return false
  const person = s.people.find((p) => p.id === t.assigneeId)
  const { system, user } = taskPrompt({
    title: t.title,
    notes: t.notes,
    assignee: person ? `${person.name}${person.role ? `, ${person.role}` : ''}` : undefined,
    due: t.due ? fmtDue(t.due, t.hasTime) : undefined,
  })
  const r = readTaskAnswer(await askJson(system, user, TASK_SCHEMA, { maxTokens: 600 }))
  const now = useStore.getState()
  const fresh = now.tasks.find((x) => x.id === taskId)
  if (!fresh) return false
  if (!r || (!r.prepared && !o.force)) {
    if (!o.quiet) now.say('Не получилось придумать помощь по этому делу. Попробуйте описать его подробнее')
    return false
  }
  const patch = patchFrom(fresh, r, { spaces: now.spaces, defaultSpaceId: now.ui.spaceId })
  if (o.force && fresh.prepared?.items?.length && r.prepared) patch.prepared = { ...r.prepared, links: fresh.prepared.links }
  if (!Object.keys(patch).length) return false
  now.updateTask(taskId, patch, r.prepared ? `Ассистент: ${r.say.toLowerCase().replace(/\.$/, '')}` : undefined)
  if (r.prepared) now.say(`${r.say}: «${fresh.title}»`, { label: 'Открыть', run: () => useStore.getState().openTask(taskId) })
  return true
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
    const now = Date.now()
    const fresh = st.tasks.filter((t) => worth(t, now))
    // Если одной фразой создано много дел (повторы, «3 раза в день»), дополняем только первое.
    for (const t of fresh) seen.add(t.id)
    if (fresh.length) void helpWith(fresh[0].id, { quiet: true })
  })
}
