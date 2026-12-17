// Что модель делает с новым делом: понимает, к какой сфере оно относится и насколько важно,
// и готовит помощь по существу (рецепт со списком покупок, шаги, что взять, что сказать).
// Чистые функции: подсказка, схема ответа и проверка ответа. Сама модель вызывается в engine.ts.

import type { CheckItem, Prepared } from '../../types'
import { uid } from '../../lib/format'

export type SphereKind = 'work' | 'home' | 'personal'

export interface TaskBrainInput {
  title: string
  notes?: string
  /** Кому поручено: имя и роль, если есть. */
  assignee?: string
  /** Срок словами: «сегодня 18:00». */
  due?: string
  /** Проект, соседние шаги, договорённости, чат (ai/brain/context.ts). */
  context?: string
}

/** Что вернула модель, уже проверенное и приведённое к нашим типам. */
export interface TaskBrainResult {
  sphere: SphereKind
  priority: 1 | 2 | 3
  /** Одна фраза ассистента: что он предлагает. */
  say: string
  prepared?: Prepared
  checklist?: CheckItem[]
}

/** Сырой ответ модели по схеме ниже. */
interface Raw {
  sphere?: string
  importance?: number | string
  say?: string
  help_title?: string
  items?: unknown
  steps?: unknown
  tip?: string
}

export const TASK_SCHEMA = {
  type: 'object',
  properties: {
    sphere: { type: 'string', enum: ['work', 'home', 'personal'] },
    importance: { type: 'integer', enum: [1, 2, 3] },
    say: { type: 'string' },
    help_title: { type: 'string' },
    items: { type: 'array', items: { type: 'string' } },
    steps: { type: 'array', items: { type: 'string' } },
    tip: { type: 'string' },
  },
  required: ['sphere', 'importance', 'say', 'help_title', 'items', 'steps'],
}

export const TASK_SYSTEM = `Ты — заботливый личный ассистент в приложении дел. Человек записал дело. Помоги ему по существу и ответь JSON.
Поля:
- sphere: "work" (работа, бизнес, клиенты, сотрудники), "home" (дом, семья, дети, быт, покупки, готовка), "personal" (здоровье, спорт, учёба, хобби, сам человек).
- importance: 1 — важно (деньги, документы, здоровье, дети, клиенты, сроки), 2 — обычно, 3 — можно отложить.
- say: одна короткая фраза, чем ты помог. Например: «Нашёл рецепт и составил список покупок».
- help_title: заголовок помощи, например «Рецепт вафель» или «Как подготовиться».
- items: что понадобится — продукты с количеством, вещи, документы. До 10 пунктов. Пусто, если не нужно.
- steps: шаги, как сделать, по порядку, коротко. До 8 шагов.
- tip: один полезный совет или пустая строка.
Пиши только по-русски. Не выдумывай телефоны, адреса и цены. Если дело простое (позвонить, купить), дай 2–4 практичных шага.`

/** Пример, чтобы маленькая модель поняла формат и глубину ответа. */
const EXAMPLE_USER = 'Дело: испечь блины'
const EXAMPLE_JSON = JSON.stringify({
  sphere: 'home', importance: 2, say: 'Нашёл рецепт и составил список продуктов', help_title: 'Рецепт блинов на 4 порции',
  items: ['Молоко — 500 мл', 'Яйца — 2 шт.', 'Мука — 200 г', 'Сахар — 1 ст. л.', 'Соль — щепотка', 'Масло растительное — 2 ст. л.'],
  steps: ['Взбить яйца с сахаром и солью', 'Влить половину молока, всыпать муку, размешать без комков', 'Влить остальное молоко и масло, дать постоять 15 минут', 'Печь на разогретой сковороде по 1 минуте с каждой стороны'],
  tip: 'Первый блин лучше печь на чуть меньшем огне',
})

export function taskPrompt(t: TaskBrainInput): { system: string; user: string } {
  const lines = [`Дело: ${t.title.trim()}`]
  if (t.notes?.trim()) lines.push(`Заметка: ${t.notes.trim().slice(0, 300)}`)
  if (t.assignee) lines.push(`Исполнитель: ${t.assignee}`)
  if (t.due) lines.push(`Срок: ${t.due}`)
  // Контекст идёт после постоянной части промпта: начало запроса одинаковое, кэш модели работает
  if (t.context) lines.push(`\nКонтекст (учитывай, это часть большого дела):\n${t.context}`)
  return {
    system: `${TASK_SYSTEM}\n\nПример.\n${EXAMPLE_USER}\nОтвет: ${EXAMPLE_JSON}`,
    user: lines.join('\n'),
  }
}

const CYR = /[а-яё]/i

function clean(s: unknown, max: number): string {
  if (typeof s !== 'string') return ''
  const t = s.replace(/\s+/g, ' ').replace(/^[-•*\d.)\s]+/, '').trim()
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t
}

function list(v: unknown, cap: number): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const x of v) {
    const s = clean(x, 140)
    const k = s.toLowerCase()
    // Отбрасываем пустое, повторы и ответы не по-русски: маленькая модель иногда сбивается на английский или китайский.
    if (!s || seen.has(k) || !CYR.test(s) || /[一-鿿]/.test(s)) continue
    seen.add(k)
    out.push(s)
    if (out.length >= cap) break
  }
  return out
}

/** Проверяет ответ модели. null — ответ негодный, остаёмся на правилах. */
export function readTaskAnswer(raw: Raw | null): TaskBrainResult | null {
  if (!raw || typeof raw !== 'object') return null
  const sphere: SphereKind = raw.sphere === 'work' || raw.sphere === 'home' || raw.sphere === 'personal' ? raw.sphere : 'personal'
  const imp = Number(raw.importance)
  const priority = (imp === 1 || imp === 3 ? imp : 2) as 1 | 2 | 3
  const items = list(raw.items, 10)
  const steps = list(raw.steps, 8)
  const title = clean(raw.help_title, 60)
  const tip = clean(raw.tip, 200)
  const say = clean(raw.say, 120)
  if (!items.length && !steps.length) return { sphere, priority, say: '' }
  // Шаги становятся пунктами дела: их можно отмечать, и кольцо покажет ход. Тогда в помощи
  // остаются только продукты и совет, чтобы одно и то же не стояло в карточке дважды.
  const checklist = steps.length >= 2 ? steps.map((s) => ({ id: uid(), text: s, done: false })) : undefined
  const tipLine = tip && CYR.test(tip) ? `Совет: ${tip}` : ''
  const text = [checklist ? '' : steps.map((s, i) => `${i + 1}. ${s}`).join('\n'), tipLine].filter(Boolean).join('\n\n')
  const prepared: Prepared = {
    kind: items.length ? 'list' : 'text',
    title: title && CYR.test(title) ? title : 'Помощь ассистента',
    items: items.length ? items : undefined,
    text: text || (checklist && !items.length ? 'Разложил дело на шаги: они ниже, отмечайте по ходу.' : undefined),
    note: 'Подготовил ИИ прямо на вашем устройстве, без интернета. Проверьте перед тем, как полагаться.',
  }
  return { sphere, priority, say: say && CYR.test(say) ? say : 'Подготовил помощь по делу', prepared, checklist }
}

/** Типы пространств приложения для сферы модели. */
export const SPACE_TYPE: Record<SphereKind, 'company' | 'family' | 'personal'> = { work: 'company', home: 'family', personal: 'personal' }
