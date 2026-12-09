// Тексты сообщений ассистента людям. Сейчас это шаблоны; с подключением модели
// тексты будет писать она, но правила остаются те же (раздел 14.4 ТЗ):
// живой язык, честное представление в первом сообщении, честный ответ на вопрос «ты бот?».

import { firstName, fmtDue, genitive } from '../lib/format'
import type { Person, Settings, Task } from '../types'

type S = Pick<Settings, 'userName' | 'assistantName' | 'signature'>

const tone = (p: Pick<Person, 'formal'>, formal: string, casual: string) => (p.formal ? formal : casual)
const due = (t: Pick<Task, 'due' | 'hasTime'>, now?: Date) => (t.due ? fmtDue(t.due, t.hasTime, now) : '')

/** Как ассистент называет себя: «Делли, ИИ-ассистент Анвара» или «ИИ-ассистент Анвара». */
export function introOf(s: S): string {
  const owner = s.userName ? ' ' + genitive(s.userName) : ''
  return s.signature === 'owner' || !s.assistantName ? `ИИ-ассистент${owner}` : `${s.assistantName}, ИИ-ассистент${owner}`
}

/** Приглашение: первое сообщение новому человеку, просьба о согласии. */
export function invite(p: Person, s: S): string {
  const who = s.userName
    ? tone(p, `${s.userName} хочет вести с вами задачи через ассистента.`, `${s.userName} хочет вести с тобой дела через ассистента.`)
    : tone(p, 'Через меня вам будут приходить задачи и напоминания.', 'Через меня тебе будут приходить дела и напоминания.')
  const ask = tone(
    p,
    'Ответьте ДА, чтобы получать сообщения по делам, или СТОП, чтобы отказаться.',
    'Ответь ДА, чтобы получать сообщения по делам, или СТОП, чтобы отказаться.',
  )
  return `${firstName(p.name)}, ${tone(p, 'здравствуйте', 'привет')}! Это ${introOf(s)}. ${who} ${ask}`
}

export function consentThanks(p: Person): string {
  return tone(p, 'Спасибо! Буду присылать задачи и напоминания сюда.', 'Спасибо! Буду присылать дела и напоминания сюда.')
}

export function stopAck(p: Person): string {
  return tone(p, 'Хорошо, больше не пишу. Чтобы вернуть сообщения, ответьте ДА.', 'Хорошо, больше не пишу. Чтобы вернуть сообщения, ответь ДА.')
}

/**
 * Сообщение о новом поручении. Написано от первого лица: пока мессенджеры не подключены,
 * владелец отправляет его сам, из своего чата с этим человеком.
 */
export function assign(p: Person, t: Task, _s: S, now?: Date): string {
  const when = t.due ? ` Срок: ${due(t, now)}.` : ''
  const crit = t.criterion ? ` Что считается готовым: ${t.criterion.replace(/\.+$/, '')}.` : ''
  const ask = tone(
    p,
    'Напишите «готово», когда сделаете, или если нужен другой срок.',
    'Напиши «готово», когда сделаешь, или если нужен другой срок.',
  )
  return `${firstName(p.name)}, ${tone(p, 'здравствуйте', 'привет')}! Есть дело: «${t.title}».${when}${crit} ${ask}`
}

export function remind(p: Person, t: Task, now?: Date): string {
  const when = t.due ? `, срок ${due(t, now)}` : ''
  return `${firstName(p.name)}, напоминаю про «${t.title}»${when}. ${tone(p, 'Как продвигается? Если нужна помощь, напишите.', 'Как продвигается? Если нужна помощь, напиши.')}`
}

export function overduePing(p: Person, t: Task, now?: Date): string {
  return `${firstName(p.name)}, срок по «${t.title}» прошёл (${due(t, now)}). ${tone(p, 'Когда будет готово?', 'Когда сделаешь?')}`
}

export function rescheduleOk(newDue: string, hasTime?: boolean, now?: Date): string {
  return `Хорошо, переносим. Новый срок: ${fmtDue(newDue, hasTime, now)}.`
}

export function rescheduleNo(t: Task, now?: Date): string {
  return t.due ? `Перенести не получится, срок остаётся: ${due(t, now)}.` : 'Перенести не получится, срок остаётся прежним.'
}

export function accepted(t: Task): string {
  return `Принято, спасибо! «${t.title}» закрыто.`
}

export function returned(t: Task, note: string): string {
  const n = note.trim()
  return n ? `По «${t.title}» нужна доработка: ${n}` : `По «${t.title}» нужна доработка.`
}

export function takenBack(p: Person, t: Task): string {
  return tone(p, `«${t.title}» больше не за вами, спасибо.`, `«${t.title}» больше не за тобой, спасибо.`)
}

/** Честный ответ на вопрос «ты бот?». Отключить его нельзя. */
export function honest(p: Person, s: S): string {
  const owner = s.userName || 'владелец этого номера'
  return `Да, я ${introOf(s)}: помогаю вести задачи и напоминаю о сроках. Решения принимает ${owner}. ${tone(p, 'Если удобнее, напишите напрямую.', 'Если удобнее, напиши напрямую.')}`
}
