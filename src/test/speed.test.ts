import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCloud, cloudAsk, type CloudPrefs } from '../ai/brain/cloud'
import { depthOf, hedgeDelay, memoGet, memoSet, noteLatency, resetLatency } from '../ai/brain/speed'
import { applyFixes, checkPlan, ownExamples, savePlanExample } from '../ai/brain/plancheck'
import { aiPlanDraft, fastPlan, repairPlan } from '../ai/brain/goal'

const key = (provider: CloudPrefs['provider'], model = 'm'): CloudPrefs => ({ provider, key: provider + '-key', model, base: '', heavyOnly: false })
const reply = (content: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }), { status: 200 })
const bodyOf = (init?: RequestInit) => JSON.parse(String(init?.body ?? '{}')) as { model?: string; messages?: { role: string; content: string }[] }

// Хранилище браузера для тестов в Node
const mem = new Map<string, string>()
Object.assign(globalThis, { localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } })

beforeEach(() => { localStorage.clear(); resetLatency() })
afterEach(() => { vi.unstubAllGlobals(); useCloud.setState({ prefs: null, team: [], paused: {} }) })

describe('замеры и запасной ИИ', () => {
  it('без замеров — прежний таймер, с замерами — по 90-му перцентилю с запасом', () => {
    expect(hedgeDelay('groq', 2500)).toBe(2500)
    for (const ms of [800, 900, 1000, 1100, 1200, 1300]) noteLatency('groq', ms)
    expect(hedgeDelay('groq', 2500)).toBe(1625)
    for (const ms of [6000, 6000, 6000, 6000, 6000, 6000]) noteLatency('deepseek', ms)
    expect(hedgeDelay('deepseek', 9000)).toBe(7500)
    expect(hedgeDelay('deepseek', 5000)).toBe(5000)
  })

  it('быстрый ответ записывает замер', async () => {
    useCloud.setState({ prefs: key('deepseek', 'deepseek-flash'), team: [], paused: {} })
    vi.stubGlobal('fetch', vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return reply('ок') }))
    for (let i = 0; i < 5; i++) await cloudAsk({ system: 's', user: 'u', json: false, maxTokens: 100, timeoutMs: 5000, fast: true })
    expect(hedgeDelay('deepseek', 9000)).toBe(1500)
  })
})

describe('память готовых ответов', () => {
  it('то же дело другими буквами — из памяти, через 31 день — нет', () => {
    const now = Date.now()
    memoSet('help', 'Испечь блины!', { a: 1 }, now)
    expect(memoGet('help', 'испечь  БЛИНЫ', now)).toEqual({ a: 1 })
    expect(memoGet('help', 'испечь блины', now + 31 * 864e5)).toBeUndefined()
  })
})

describe('глубина по делу', () => {
  it('важное — глубоко, короткое бытовое — просто', () => {
    expect(depthOf('Открыть кофейню у дома')).toBe('deep')
    expect(depthOf('Купить хлеб')).toBe('simple')
    expect(depthOf('Подготовить подарок жене на годовщину свадебки')).toBe('normal')
    expect(depthOf('Что-то', true)).toBe('deep')
  })
})

describe('проверка плана кодом', () => {
  it('ловит общие слова, шаги без действия, повторы, цены без «примерно», ассистента без результата', () => {
    const issues = checkPlan([
      { title: 'Изучить рынок кофеен', who: 'me' },
      { title: 'Покупка кофемашины', who: 'me' },
      { title: 'Сравнить 3 кофемашины: La Marzocco, Victoria Arduino, Nuova Simonelli', who: 'ai', out: 'таблица' },
      { title: 'Сравнить 3 кофемашины: La Marzocco, Victoria Arduino и Nuova Simonelli', who: 'ai', out: 'таблица' },
      { title: 'Купить кофемолку за 80 000 ₽', who: 'me' },
      { title: 'Составить меню на 12 позиций', who: 'ai' },
      { title: 'Арендовать помещение 40–60 м² примерно за 150 тыс. ₽', who: 'me' },
    ])
    expect(issues.map((x) => x.i)).toEqual([0, 1, 3, 4, 5])
  })

  it('исправление берётся, только если шаг стал лучше', () => {
    const steps = [{ title: 'Изучить рынок', who: 'me' }, { title: 'Покупка', who: 'me' }]
    const issues = checkPlan(steps)
    const out = applyFixes(steps, issues, { fixes: [{ i: 0, title: 'Сравнить 5 кофеен района: цены, чек, поток' }, { i: 1, title: 'Покупка оборудования' }] })
    expect(out[0].title).toBe('Сравнить 5 кофеен района: цены, чек, поток')
    expect(out[1].title).toBe('Покупка')
  })

  it('свой принятый план становится образцом для похожей цели', () => {
    savePlanExample({ title: 'Открыть кофейню у дома', answers: 'Формат: с собой', phases: ['Место', 'Запуск'], steps: [{ t: 'Найти помещение', w: 'me', p: 0 }, { t: 'Составить меню', w: 'ai', p: 1 }], dropped: ['Изучить рынок'] })
    expect(ownExamples('Открыть кофейню в центре')).toContain('Составить меню')
    expect(ownExamples('Открыть кофейню в центре')).toContain('так не надо')
    expect(ownExamples('Поменять резину')).toBe('')
  })
})

describe('план: каркас, этапы параллельно', () => {
  const skeleton = { title: 'Кофейня у дома', short: 'Кофейня', phases: [{ name: 'Место и деньги', goal: 'Найдено помещение' }, { name: 'Оборудование', goal: 'Куплено' }, { name: 'Запуск', goal: 'Открылись' }], typicalDays: [90, 150] }
  const phase = (n: number) => ({ steps: [{ title: `Сравнить 3 варианта для этапа ${n}: цена, срок`, days: 3, who: 'ai', out: 'таблица' }, { title: `Выбрать лучший вариант этапа ${n} из таблицы и оплатить`, days: 2, who: 'me' }] })

  it('каркас приходит первым, этапы — одновременно; итог за время самого долгого этапа', async () => {
    useCloud.setState({ prefs: key('deepseek', 'deepseek-flash'), team: [], paused: {} })
    let live = 0, peak = 0
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const u = bodyOf(init).messages?.find((m) => m.role === 'user')?.content ?? ''
      const m = u.match(/Прорабатываешь этап (\d)/)
      if (!m) return reply(skeleton)
      live++; peak = Math.max(peak, live)
      await new Promise((r) => setTimeout(r, 300))
      live--
      return reply(phase(Number(m[1])))
    }))
    const seen: number[] = []
    const t0 = Date.now()
    const raw = await fastPlan('Дело: Открыть кофейню у дома', 'normal', 'deep', '', (p) => seen.push(p.steps.filter(Boolean).length))
    expect(Date.now() - t0).toBeLessThan(800)
    expect(peak).toBe(3)
    expect(seen[0]).toBe(0)
    expect(seen.at(-1)).toBe(3)
    expect(raw?.phases).toEqual(['Место и деньги', 'Оборудование', 'Запуск'])
    expect(raw?.steps?.map((s) => s.phase)).toEqual([0, 0, 1, 1, 2, 2])
  })

  it('каркас не пришёл — план одним запросом, как раньше', async () => {
    useCloud.setState({ prefs: key('deepseek', 'deepseek-flash'), team: [], paused: {} })
    const full = { title: 'Кофейня', phases: ['Место', 'Запуск'], steps: [{ title: 'Найти помещение 40 м² у метро', phase: 0, days: 14, who: 'me' }, { title: 'Составить меню на 12 позиций', phase: 1, days: 2, who: 'ai', out: 'меню с ценами' }] }
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const sys = bodyOf(init).messages?.find((m) => m.role === 'system')?.content ?? ''
      return reply(/КАРКАС/.test(sys) ? 'не json' : full)
    }))
    const bp = await aiPlanDraft('Открыть кофейню', [], {}, 'normal', undefined, undefined, { noCache: true })
    expect(bp?.steps.length).toBe(2)
  })

  it('ремонт переделывает только плохие шаги', async () => {
    useCloud.setState({ prefs: key('deepseek', 'deepseek-flash'), team: [], paused: {} })
    vi.stubGlobal('fetch', vi.fn(async () => reply({ fixes: [{ i: 1, title: 'Сравнить 5 помещений у метро: аренда, поток, площадь' }] })))
    const r = await repairPlan({ phases: ['Место'], steps: [{ title: 'Найти помещение 40 м² у метро', phase: 0, who: 'me' }, { title: 'Изучить рынок', phase: 0, who: 'me' }] }, 'Дело: кофейня')
    expect(r.issues).toBe(1)
    expect(r.fixed).toBe(1)
    expect(r.raw.steps?.[1].title).toMatch(/^Сравнить 5 помещений/)
    expect(r.raw.steps?.[0].title).toBe('Найти помещение 40 м² у метро')
  })
})

describe('порядок запроса под кэш', () => {
  it('постоянная часть идёт раньше того, что меняется', async () => {
    useCloud.setState({ prefs: key('deepseek', 'deepseek-flash'), team: [], paused: {} })
    let sys = ''
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => { sys = bodyOf(init).messages?.[0].content ?? ''; return reply({ ok: 1 }) }))
    const { askJson } = await import('../ai/brain/engine')
    await askJson('ЗАДАЧА-X', 'u', { type: 'object' }, { fast: true })
    expect(sys.indexOf('ЗАДАЧА-X')).toBeLessThan(sys.indexOf('О человеке:'))
    expect(sys.indexOf('JSON-объект')).toBeLessThan(sys.indexOf('О человеке:'))
  })
})
