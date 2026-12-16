// Куда положить новое дело: в проект или разовым. Ассистент кладёт сам только при высокой уверенности
// и говорит почему; при средней — выбор из двух кнопок; при низкой — разовое (Horvitz 1999, Amershi 2019).

import type { Data } from '../types'
import { goalActive, goalName } from './projects'

export interface Placement {
  goalId?: string
  level: 'high' | 'mid' | 'low'
  why?: string
}

const stems = (s: string) => s.toLowerCase().split(/[^а-яёa-z0-9]+/i).filter((w) => w.length >= 4).map((w) => w.slice(0, 5))

/** Местная оценка + подсказка ИИ. Регулярное дело в проект само не кладём. */
export function placeDeal(title: string, assigneeId: string | undefined, d: Pick<Data, 'goals' | 'tasks'>, ai?: { goalId?: string; conf?: number; why?: string }, recur = false): Placement {
  if (recur) return { level: 'low' }
  const mine = new Set(stems(title))
  let best: { id: string; score: number; hits: string[] } | null = null
  for (const g of d.goals) {
    if (!goalActive(g) || g.group) continue
    const steps = d.tasks.filter((t) => t.goalId === g.id && t.status !== 'done')
    const words = new Set([...stems(g.title), ...stems(g.short ?? ''), ...(g.phases ?? []).flatMap(stems), ...steps.flatMap((t) => stems(t.title))])
    const hits = [...mine].filter((w) => words.has(w))
    let score = hits.length
    if (assigneeId && steps.some((t) => t.assigneeId === assigneeId)) score += 1
    if (!best || score > best.score) best = { id: g.id, score, hits }
  }
  const aiGoal = ai?.goalId && d.goals.some((g) => g.id === ai.goalId && goalActive(g)) ? ai.goalId : undefined
  const conf = ai?.conf ?? 0
  if (aiGoal && conf >= 0.8) return { goalId: aiGoal, level: 'high', why: ai?.why }
  if (best && best.score >= 3) return { goalId: best.id, level: 'high', why: `по словам ${best.hits.slice(0, 2).map((w) => `«${w}…»`).join(', ')}` }
  if (aiGoal && conf >= 0.5) return { goalId: aiGoal, level: 'mid', why: ai?.why }
  if (best && best.score >= 2) return { goalId: best.id, level: 'mid' }
  return { level: 'low' }
}

export const placeName = (goalId: string | undefined, d: Pick<Data, 'goals'>) => {
  const g = goalId ? d.goals.find((x) => x.id === goalId) : undefined
  return g ? goalName(g) : ''
}
