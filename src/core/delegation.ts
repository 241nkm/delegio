// Где мяч по поручению. Галочки как в мессенджерах: одна серая — поручение ушло, две — исполнитель взял дело в работу,
// «сдал» — исполнитель говорит, что готово, и ждёт вашей приёмки. Зелёная галочка только после приёмки.
// Владелец сам не ставит исполнителю «готово» одним касанием: сначала ответ исполнителя, потом приёмка.

import { firstName } from '../lib/format'
import type { Data, Task } from '../types'
import { isPending } from './channels'

export type Stage = 'wait' | 'draft' | 'sent' | 'taken' | 'review' | 'done'

export interface StageInfo {
  stage: Stage
  /** Короткая подпись для строки: «отправлено», «в работе». */
  short: string
  /** Фраза для карточки дела. */
  text: string
  /** На чьей стороне мяч. */
  ball: 'you' | 'them' | 'none'
}

/** Шаги ленты в карточке поручения, по порядку. */
export const STEPS: { stage: Stage; label: string }[] = [
  { stage: 'sent', label: 'Отправлено' },
  { stage: 'taken', label: 'В работе' },
  { stage: 'review', label: 'Сдано' },
  { stage: 'done', label: 'Принято' },
]

export const stageRank = (s: Stage) => ['wait', 'draft', 'sent', 'taken', 'review', 'done'].indexOf(s)

/** Стадия поручения. Для дел без исполнителя возвращает null. */
export function stageOf(t: Task, d: Pick<Data, 'people' | 'messages'>, now = new Date()): StageInfo | null {
  const p = d.people.find((x) => x.id === t.assigneeId)
  if (!p) return null
  const name = firstName(p.name)
  if (t.status === 'done') return { stage: 'done', short: 'принято', text: 'Готово: вы приняли результат', ball: 'none' }
  if (t.status === 'review' || t.decision?.kind === 'accept') return { stage: 'review', short: 'сдано, примите', text: `${name}: «готово». Проверьте и примите или верните`, ball: 'you' }
  const about = d.messages.filter((m) => m.taskId === t.id && m.personId === p.id && m.from === 'assistant' && m.state !== 'cancelled')
  const sent = about.some((m) => !!m.handed || m.via === 'bot')
  if (t.status === 'doing') return { stage: 'taken', short: 'в работе', text: `${name}: в работе. Мяч у исполнителя, я слежу за сроком`, ball: 'them' }
  if (sent) return { stage: 'sent', short: 'отправлено', text: `Поручение ушло. Ждём ответа: ${name}`, ball: 'them' }
  if (t.announced === false) return { stage: 'wait', short: 'ждёт очереди', text: 'Ещё не отправлено: поручение уйдёт, когда подойдёт очередь этого шага', ball: 'none' }
  const pending = about.some((m) => isPending(m, now))
  return { stage: 'draft', short: 'не отправлено', text: pending || t.decision?.kind === 'draft' ? 'Поручение готово, но ещё не отправлено: мяч пока у вас' : 'Исполнителю ещё не сообщали', ball: 'you' }
}
