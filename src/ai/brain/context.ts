// Контекст шага для ИИ: проект, где шаг стоит, соседние шаги, договорённости, материалы, команда, чат.
// Без него «Помоги с этим» на шаге «Собрать сканы паспортов 3 учредителей» не знает, что речь о регистрации ООО.

import { blockedBy, crew } from '../../core/team'
import type { Data, Task } from '../../types'

const MAX = 1500

export function stepContext(t: Task, s: Pick<Data, 'tasks' | 'goals' | 'people' | 'messages'>): string | undefined {
  const g = t.goalId ? s.goals.find((x) => x.id === t.goalId) : undefined
  const lines: string[] = []
  if (g) {
    const steps = s.tasks.filter((x) => x.goalId === g.id && !x.recur)
    const i = steps.findIndex((x) => x.id === t.id)
    lines.push(`Проект: ${g.title}${g.brief ? ` — ${g.brief}` : ''}${g.why ? ` (зачем: ${g.why})` : ''}`)
    if (i >= 0) lines.push(`Это шаг ${i + 1} из ${steps.length}.`)
    const before = steps.slice(Math.max(0, i - 3), Math.max(0, i)).map((x) => `${x.status === 'done' ? '✓' : '○'} ${x.title}`)
    const after = steps.slice(i + 1, i + 4).map((x) => `○ ${x.title}`)
    if (before.length) lines.push(`До него: ${before.join('; ')}`)
    if (after.length) lines.push(`После него: ${after.join('; ')}`)
    if (g.facts?.length) lines.push(`Договорённости: ${g.facts.slice(-8).map((f) => `${f.key}: ${f.value}`).join('; ')}`)
    const mats = steps.flatMap((x) => (x.media ?? []).map((m) => `${m.name} (из шага «${x.title.slice(0, 40)}»)`)).slice(0, 8)
    if (mats.length) lines.push(`Материалы проекта: ${mats.join(', ')}`)
  }
  const who = crew(t).map((w) => (w === 'me' ? 'владелец' : s.people.find((p) => p.id === w)?.name ?? '')).filter(Boolean)
  if (who.length > 1 || (who[0] && who[0] !== 'владелец')) lines.push(`Делают: ${who.join(', ')}`)
  const wait = blockedBy(t, s.tasks)
  if (wait.length) lines.push(`Ждёт шагов: ${wait.map((x) => x.title).join('; ')}`)
  if (t.need?.length) lines.push(`Что собрать: ${t.need.map((n) => `${n.what} — ${n.status === 'got' ? 'есть' : 'нет'}`).join('; ')}`)
  const chat = s.messages.filter((m) => m.taskId === t.id && m.text && m.state !== 'cancelled').slice(-20)
  if (chat.length) {
    const name = (m: (typeof chat)[number]) => m.authorId === 'assistant' || m.kind === 'system' ? 'Ассистент' : m.from === 'them' ? s.people.find((p) => p.id === (m.authorId ?? m.personId))?.name ?? 'Участник' : 'Владелец'
    lines.push('Чат шага:\n' + chat.map((m) => `${name(m)}: ${m.text.slice(0, 200)}`).join('\n'))
  }
  if (!lines.length) return undefined
  let out = lines.join('\n')
  if (out.length > MAX) out = out.slice(0, MAX - 1) + '…'
  return out
}
