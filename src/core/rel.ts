// Связь с человеком и вид поручения. Роль записана при добавлении («сотрудник», «сын, 11 лет»):
// отдельно «Кто он вам?» не спрашиваем. Из связи выводится направление:
//   поручение — сверху вниз (руководитель→сотрудник, родитель→ребёнок): отказаться нельзя, только «попросить пересмотреть»;
//   просьба — между равными и снизу вверх: можно «позже» и «не смогу»;
//   «нужно ваше решение» — сотрудник→руководитель (утвердить, подписать, дать ресурс).
// Снизу вверх ничего не блокируется: меняются только вид и тон.

import { ageOf } from '../ai/roles'
import type { Person, Rel, TaskKind } from '../types'

const WORDS: [RegExp, Rel][] = [
  [/сын|доч|ребён|ребен|внук|внучк|школьни/i, 'child'],
  [/мам|мать|пап|отец|бабушк|дедушк/i, 'parent'],
  [/жена|муж|супруг/i, 'spouse'],
  [/брат|сестр/i, 'sibling'],
  [/тёт|тет|дяд|родствен|кузен|племян|свекр|тёщ|тещ|зять|невестк/i, 'relative'],
  [/зам(?:еститель)?(?:\s|$|\.)|заместител/i, 'deputy'],
  [/директор|руковод|начальник|шеф|босс|владелец компании/i, 'boss'],
  [/коллег|партн[её]р/i, 'colleague'],
  [/клиент|заказчик/i, 'client'],
  [/подрядчик|поставщик|мастер|исполнитель|фрилансер|курьер/i, 'contractor'],
  [/сотрудни|менеджер|бухгалт|юрист|помощни|водител|дизайнер|программист|маркетолог|логист|секретар|няня|домработ|работни|продав|офис/i, 'employee'],
  [/друг|подруг|сосед/i, 'friend'],
]

/** Кем человек приходится владельцу: заданное вручную или из роли. */
export function relOf(p: Pick<Person, 'role' | 'rel'>): Rel {
  if (p.rel) return p.rel
  const role = (p.role ?? '').trim()
  for (const [re, rel] of WORDS) if (re.test(role)) return rel
  return 'other'
}

/** Роль пустая или «знакомый» — один раз предложить чипы прямо в профиле. */
export const needsRelChip = (p: Pick<Person, 'role' | 'rel'>) => relOf(p) === 'other'

export const REL_LABEL: Record<Rel, string> = {
  child: 'ребёнок', parent: 'родитель', spouse: 'супруг(а)', sibling: 'брат или сестра', relative: 'родственник',
  employee: 'сотрудник', deputy: 'заместитель', boss: 'руководитель', colleague: 'коллега', client: 'клиент',
  contractor: 'подрядчик', friend: 'друг', other: 'знакомый',
}

/** Как я записан у человека («Вы у Ахмета: сотрудник»): кем я прихожусь ему. */
export function mirrorRel(rel: Rel): Rel {
  switch (rel) {
    case 'employee': case 'deputy': return 'boss'
    case 'boss': return 'employee'
    case 'child': return 'parent'
    case 'parent': return 'child'
    case 'client': return 'contractor'
    case 'contractor': return 'client'
    default: return rel
  }
}

/** Права по умолчанию из связи; «Настроить вручную» в профиле меняет их. */
export function rightsOf(p: Pick<Person, 'role' | 'rel' | 'rights'>): { canOrder: boolean; freeReschedule: boolean } {
  const rel = relOf(p)
  return {
    // Может ли ЭТОТ человек давать поручения МНЕ (я решаю сам).
    canOrder: p.rights?.canOrder ?? (rel === 'boss' || rel === 'parent'),
    freeReschedule: p.rights?.freeReschedule ?? !(rel === 'employee' || rel === 'deputy' || rel === 'child'),
  }
}

const DECIDE = /утверд|подпис|соглас|оплат|выдел|доступ|одобр|разреш|бюджет/i

/** Вид дела, которое я даю человеку: из связи, без вопросов. */
export function kindFor(p: Pick<Person, 'role' | 'rel' | 'allowsOrders'> | undefined, title = ''): TaskKind {
  if (!p) return 'order'
  const rel = relOf(p)
  if (rel === 'boss') return DECIDE.test(title) ? 'decision' : 'request'
  if ((rel === 'employee' || rel === 'deputy' || rel === 'child') && p.allowsOrders !== false) return 'order'
  return 'request'
}

export const childAge = (p: Pick<Person, 'role'>) => ageOf(p)

export const KIND_LABEL: Record<TaskKind, string> = { order: 'поручение', request: 'просьба', decision: 'нужно ваше решение' }
