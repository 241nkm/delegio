// «Выгрузи всё из головы»: человек говорит как хочет, одной длинной фразой. ИИ делит сказанное на ВСЕ отдельные
// дела и отдаёт их по одному (одна строка JSON на дело), чтобы первое появилось на экране через пару секунд.
// Ничего не теряется: кусок, которого нет в ответе ИИ, становится строкой «Уточнить».
// Без ИИ работает местный делитель (ai/parser.ts splitDeals).

import { useStore } from '../../store'
import { goalActive, goalName } from '../../core/projects'
import { splitDeals } from '../parser'
import { cloudAsk, cloudReady } from './cloud'
import { parseJson } from './engine'
import { contextLine, PERSONA, profileLine } from './persona'

export type DumpKind = 'buy' | 'choose' | 'find' | 'fix' | 'check' | 'read' | 'trip' | 'work' | 'family' | 'call' | 'other'

export interface DumpItem {
  /** Название с глагола, коротко. */
  title: string
  kind: DumpKind
  /** Срок как сказано: «завтра в 15». */
  when?: string
  /** Имя из списка людей. */
  who?: string
  /** id проекта из списка. */
  goalId?: string
  /** Уверенность в проекте 0..1. */
  conf?: number
  /** Почему этот проект: «по словам „офис“». */
  why?: string
  /** Что неясно: есть — строка «Уточнить». */
  unclear?: string
  /** 0–3 коротких варианта решения. */
  options?: string[]
  /** Факты о владельце из речи: «Машина: Тойота Камри». */
  facts?: string[]
  important?: boolean
  /** Нужен свежий поиск (сеансы, цены, наличие). */
  search?: boolean
  /** Кусок исходного текста. */
  src: string
}

export const DUMP_SYSTEM = `Человек надиктовал всё, что у него в голове. Раздели сказанное на ВСЕ отдельные дела.
Правила:
- Не объединяй несвязанное («купить обувь и прочитать книгу» — два дела), но не дели одно дело («купить хлеб и молоко» — одно).
- Не теряй ни одного куска. Непонятное верни отдельным делом с полем unclear.
- title — с глагола, коротко, как человек сказал по смыслу («Заклеить плёнки на машину»).
- when — срок словами, как сказано («завтра в 15», «к пятнице»); нет — пропусти.
- who — имя человека из списка «Люди», если дело ему; иначе пропусти.
- goalId — id проекта из списка «Проекты», если дело явно оттуда; conf — уверенность 0..1; why — почему, 3–6 слов.
- kind — один из: buy, choose, find, fix, check, read, trip, work, family, call, other.
- options — до 3 коротких вариантов решения или уточнения, если они правда помогут; иначе пропусти.
- facts — факты о самом человеке из речи («Машина: Тойота Камри», «Размер обуви: 43»); нет — пропусти.
- important — true для денег, авто, жилья, здоровья, бизнеса. search — true, если нужен свежий поиск (сеансы, цены, наличие).
- src — точный кусок исходного текста, к которому относится дело.
Ответ — NDJSON: одно дело — одна строка JSON-объекта, без обёртки, без пояснений, без markdown.`

function context(): string {
  const s = useStore.getState()
  const people = s.people.map((p) => p.name.split(/\s+/)[0]).slice(0, 40)
  const goals = s.goals.filter((g) => goalActive(g) && !g.group).slice(0, 20).map((g) => {
    const steps = s.tasks.filter((t) => t.goalId === g.id && t.status !== 'done').slice(-3).map((t) => t.title).join('; ')
    return `${g.id} — ${goalName(g)} — ${steps}`
  })
  const now = new Date()
  const day = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
  return [`Сегодня: ${day}.`, people.length ? `Люди: ${people.join(', ')}.` : 'Люди: нет.', goals.length ? `Проекты:\n${goals.join('\n')}` : 'Проекты: нет.'].join('\n')
}

const KINDS = new Set(['buy', 'choose', 'find', 'fix', 'check', 'read', 'trip', 'work', 'family', 'call', 'other'])

/** Приводит ответ ИИ к безопасному виду: строки обрезаны, лишнее отброшено. */
export function cleanItem(x: unknown, text: string): DumpItem | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const str = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined)
  const title = str(o.title, 120)
  const unclear = str(o.unclear, 120)
  if (!title && !unclear) return null
  const goalId = str(o.goalId, 40)
  const s = useStore.getState()
  return {
    title: title ?? `Уточнить: ${unclear}`,
    kind: typeof o.kind === 'string' && KINDS.has(o.kind) ? (o.kind as DumpKind) : 'other',
    when: str(o.when, 60),
    who: str(o.who, 40),
    goalId: goalId && s.goals.some((g) => g.id === goalId && goalActive(g)) ? goalId : undefined,
    conf: typeof o.conf === 'number' ? Math.max(0, Math.min(1, o.conf)) : undefined,
    why: str(o.why, 80),
    unclear,
    options: Array.isArray(o.options) ? o.options.filter((v): v is string => typeof v === 'string').map((v) => v.slice(0, 60)).slice(0, 3) : undefined,
    facts: Array.isArray(o.facts) ? o.facts.filter((v): v is string => typeof v === 'string').map((v) => v.slice(0, 80)).slice(0, 5) : undefined,
    important: o.important === true,
    search: o.search === true,
    src: str(o.src, 400) ?? title ?? text.slice(0, 80),
  }
}

const stems = (s: string) => new Set(s.toLowerCase().split(/[^а-яёa-z0-9]+/i).filter((w) => w.length >= 4).map((w) => w.slice(0, 5)))

/** Куски речи, которые ИИ потерял: их нет ни в одном src/title. */
export function lostPieces(text: string, items: DumpItem[], names: string[] = []): string[] {
  const have = new Set(items.flatMap((x) => [...stems(`${x.src} ${x.title}`)]))
  return splitDeals(text, names).filter((p) => {
    const st = [...stems(p)]
    return st.length > 0 && !st.some((w) => have.has(w))
  })
}

/** Разбор сказанного ИИ. Дела приходят по одному в onItem. null — ИИ нет или он не ответил. */
export async function parseDump(text: string, onItem: (it: DumpItem) => void): Promise<DumpItem[] | null> {
  if (!cloudReady() || !text.trim()) return null
  const names = useStore.getState().people.map((p) => p.name.split(/\s+/)[0])
  const items: DumpItem[] = []
  let used = 0
  const take = (line: string) => {
    const t = line.trim().replace(/^[-*]\s*/, '').replace(/,$/, '')
    if (!t.startsWith('{')) return
    const it = cleanItem(parseJson(t), text)
    if (it) { items.push(it); onItem(it) }
  }
  const expect = Math.max(2, splitDeals(text, names).length)
  try {
    const raw = await cloudAsk({
      system: [PERSONA, contextLine(), profileLine(), 'Задача:', DUMP_SYSTEM].filter(Boolean).join('\n\n'),
      user: `${context()}\n\nСказанное:\n${text}`,
      json: false, maxTokens: 160 * expect + 300, timeoutMs: 60000, role: text.length > 2000 ? 'heavy' : 'fast', use: 'parse',
      onDelta: (all) => {
        const lines = all.split('\n')
        // Последняя строка может быть недописана: берём только полные
        for (; used < lines.length - 1; used++) take(lines[used])
      },
    })
    const lines = raw.split('\n')
    for (; used < lines.length; used++) take(lines[used])
    // Поток не пошёл или ИИ ответил массивом: разбираем целиком
    if (!items.length) {
      const arr = raw.match(/\[[\s\S]*\]/)
      const obj = parseJson<{ deals?: unknown[] }>(raw)
      const list: unknown[] = arr ? (() => { try { return JSON.parse(arr[0]) as unknown[] } catch { return [] } })() : obj?.deals ?? []
      for (const x of list) { const it = cleanItem(x, text); if (it) { items.push(it); onItem(it) } }
    }
  } catch {
    return items.length ? items : null
  }
  if (!items.length) return null
  // Ничего не теряем: потерянный кусок — отдельной строкой «Уточнить»
  for (const p of lostPieces(text, items, names)) {
    const it: DumpItem = { title: p, kind: 'other', unclear: 'Не разобрал — уточните', src: p }
    items.push(it)
    onItem(it)
  }
  return items
}
