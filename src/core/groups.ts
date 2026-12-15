// Группы людей: «Дом», «Офис», «Друзья» и свои. Владелец создаёт их сам; одно сообщение или дело уходит всем сразу.

import type { Group, Person, Space } from '../types'

export const GROUP_COLORS = ['#B45309', '#3F51D0', '#0E7490', '#BE185D', '#7A3FD0', '#0F766E', '#475569']

/** Стартовые группы: Дом и Офис по сферам людей, Друзья пустая. Нужны и для старых записей без групп. */
export function defaultGroups(spaces: Space[], people: Person[]): Group[] {
  const home = spaces.find((s) => s.type === 'family')?.id
  const work = spaces.find((s) => s.type === 'company')?.id
  return [
    { id: 'g-home', name: 'Дом', color: GROUP_COLORS[0], memberIds: people.filter((p) => p.spaceId === home).map((p) => p.id) },
    { id: 'g-office', name: 'Офис', color: GROUP_COLORS[1], memberIds: people.filter((p) => p.spaceId === work).map((p) => p.id) },
    { id: 'g-friends', name: 'Друзья', color: GROUP_COLORS[2], memberIds: [] },
  ]
}

/** Участники группы, которые ещё есть среди людей. */
export function membersOf(g: Group, people: Person[]): Person[] {
  return g.memberIds.map((id) => people.find((p) => p.id === id)).filter((p): p is Person => !!p)
}

/** «Дом, ужин сегодня в 19:00» или «Офис: планёрка в 8» — фраза для всей группы. Только группы, где есть люди. */
export function groupHit(text: string, groups: Group[]): { group: Group; rest: string } | null {
  const raw = text.trim()
  for (const g of [...groups].sort((a, b) => b.name.length - a.name.length)) {
    if (!g.memberIds.length) continue
    const esc = g.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const m = raw.match(new RegExp(`^(?:всем\\s+|группе\\s+|в\\s+)?${esc}\\s*[,:—–-]\\s*(.{2,})$`, 'i'))
    if (m) return { group: g, rest: m[1].trim() }
  }
  return null
}
