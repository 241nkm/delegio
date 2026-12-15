import { describe, expect, it } from 'vitest'
import { pick } from '../ai/brain/device'
import { parseJson } from '../ai/brain/engine'
import { readTaskAnswer, taskPrompt } from '../ai/brain/task'

describe('мозг: выбор модели под устройство', () => {
  it('без WebGPU — только правила', () => {
    expect(pick({ webgpu: false, maxBufferMb: 0, mobile: true })).toBeNull()
  })
  it('обычному телефону — лёгкая, мощному — умная', () => {
    expect(pick({ webgpu: true, maxBufferMb: 512, ramGb: 4, mobile: true })).toBe('lite')
    expect(pick({ webgpu: true, maxBufferMb: 2048, ramGb: 8, mobile: true })).toBe('smart')
  })
  it('компьютеру с видеокартой — максимум', () => {
    expect(pick({ webgpu: true, maxBufferMb: 4096, ramGb: 8, mobile: false })).toBe('max')
    expect(pick({ webgpu: true, maxBufferMb: 1024, ramGb: 4, mobile: false })).toBe('smart')
  })
})

describe('мозг: разбор ответа модели', () => {
  it('достаёт JSON из обёртки и рассуждений', () => {
    expect(parseJson<{ a: number }>('<think>хм</think>```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseJson('не json')).toBeNull()
  })

  it('рецепт вафель становится списком покупок и шагами', () => {
    const r = readTaskAnswer({
      sphere: 'home', importance: 2, say: 'Нашёл рецепт вафель и список продуктов', help_title: 'Рецепт вафель',
      items: ['Мука — 250 г', 'Яйца — 3 шт.', 'Молоко — 300 мл', 'Яйца — 3 шт.', 'Butter 100 g'],
      steps: ['Растопить масло', 'Смешать яйца с сахаром', 'Добавить муку и молоко', 'Печь в вафельнице 3–4 минуты'],
      tip: 'Смажьте вафельницу перед первой вафлей',
    })!
    expect(r.sphere).toBe('home')
    expect(r.priority).toBe(2)
    expect(r.prepared?.kind).toBe('list')
    expect(r.prepared?.items).toEqual(['Мука — 250 г', 'Яйца — 3 шт.', 'Молоко — 300 мл'])
    expect(r.prepared?.text).not.toContain('Печь в вафельнице')
    expect(r.prepared?.text).toContain('Совет:')
    expect(r.checklist).toHaveLength(4)
  })

  it('мусор и чужой язык не принимаем', () => {
    expect(readTaskAnswer(null)).toBeNull()
    const r = readTaskAnswer({ sphere: 'space', importance: 9, items: ['做饭'], steps: ['cook'] })!
    expect(r.sphere).toBe('personal')
    expect(r.priority).toBe(2)
    expect(r.prepared).toBeUndefined()
  })

  it('подсказка содержит дело и пример формата', () => {
    const p = taskPrompt({ title: 'Испечь вафли', due: 'сегодня' })
    expect(p.user).toBe('Дело: Испечь вафли\nСрок: сегодня')
    expect(p.system).toContain('"sphere":"home"')
  })
})

import { patchFrom } from '../ai/brain/enhance'
import type { Task } from '../types'

describe('мозг: что модель может поменять в деле', () => {
  const spaces = [{ id: 'work', type: 'company' }, { id: 'home', type: 'family' }]
  const base = { id: 't', title: 'Записаться на английский', spaceId: 'work', status: 'todo', priority: 2, createdAt: '', source: 'ai', history: [] } as Task
  const r = readTaskAnswer({ sphere: 'home', importance: 3, say: 'Нашёл рецепт', help_title: 'Рецепт', items: ['Мука — 250 г'], steps: ['Смешать', 'Испечь'] })!

  it('неясную сферу и обычную важность уточняет', () => {
    const p = patchFrom(base, r, { spaces, defaultSpaceId: 'work' })
    expect(p.spaceId).toBe('home')
    expect(p.priority).toBe(3)
    expect(p.checklist).toHaveLength(2)
  })
  it('сказанное словами не трогает', () => {
    const p = patchFrom({ ...base, title: 'Отчёт для клиента', priority: 1 }, r, { spaces, defaultSpaceId: 'work' })
    expect(p.spaceId).toBeUndefined()
    expect(p.priority).toBeUndefined()
  })
})

import { offerFor, readExec, liveBase, preparedOf } from '../ai/brain/executor'

describe('ассистент как исполнитель', () => {
  it('берётся за умственную работу и не берётся за физическую', () => {
    expect(offerFor('Сделать анализ рынка кофеен')?.share).toBe(35)
    expect(offerFor('Прочитать книгу «Атомные привычки»')?.fresh).toBe(true)
    expect(offerFor('Написать письмо поставщику')?.what).toBe('черновик текста')
    expect(offerFor('Купить хлеб')).toBeNull()
    expect(offerFor('Позвонить маме')).toBeNull()
  })
  const raw = 'ОСНОВА:\nЦель: понять спрос на кофейни в районе.\n1. Конкуренты\n2. Цены\nОСТАЛОСЬ ВАМ:\n- Посетить 3 кофейни\n- Уточнить аренду\nНАЙТИ:\n- аренда помещений центр\nГОТОВО: 37'
  it('разбирает ответ по разделам', () => {
    const r = readExec(raw, 35)!
    expect(r.base).toContain('Конкуренты')
    expect(r.base).not.toContain('ОСТАЛОСЬ')
    expect(r.left).toEqual(['Посетить 3 кофейни', 'Уточнить аренду'])
    expect(r.search).toEqual(['аренда помещений центр'])
    expect(r.share).toBe(35)
    const p = preparedOf(offerFor('Анализ рынка')!, r)
    expect(p.title).toBe('основа примерно на 35%')
    expect(p.links?.[0].url).toContain('google.com/search')
  })
  it('без разметки весь текст — основа; живой показ только основы', () => {
    expect(readExec('Вот черновик письма поставщику: добрый день, просим перенести поставку.', 70)?.share).toBe(70)
    expect(liveBase('ОСНОВА:\nПервая строка\nОСТАЛОСЬ ВАМ:\n- x')).toBe('Первая строка')
  })
})

import { gather, queryOf, sourcesBlock } from '../ai/brain/web'
import { vi } from 'vitest'

describe('ассистент в интернете', () => {
  it('из дела делает короткий запрос', () => {
    expect(queryOf('Сделать анализ рынка кофеен')).toBe('рынка кофеен')
    expect(queryOf('Прочитать книгу «Атомные привычки»')).toBe('Атомные привычки')
  })
  it('берёт Википедию и Open Library, наружу уходит только запрос', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (u: string) => {
      urls.push(u)
      const body = u.includes('openlibrary')
        ? { docs: [{ key: '/works/OL1W', title: 'Atomic Habits', author_name: ['James Clear'], first_publish_year: 2018, ebook_access: 'borrowable' }] }
        : { query: { pages: [{ title: 'Атомные привычки', extract: 'Книга Джеймса Клира о привычках.', fullurl: 'https://ru.wikipedia.org/wiki/X', index: 1 }] } }
      return { ok: true, json: async () => body }
    })
    const src = await gather(['Атомные привычки'], { book: true })
    vi.unstubAllGlobals()
    expect(src.map((s) => s.from)).toEqual(['books', 'wiki'])
    expect(src[0].text).toContain('James Clear')
    expect(urls.every((u) => u.includes(encodeURIComponent('Атомные привычки')))).toBe(true)
    expect(sourcesBlock(src)).toContain('[2] Атомные привычки')
  })
})

import { readPlan, answersText } from '../ai/brain/goal'
import { detectPlan } from '../ai/plans'

describe('большая цель через ИИ', () => {
  it('«разработать своё приложение» — это цель, а не дело', () => {
    expect(detectPlan('Разработать своё приложение')?.archetype).toBe('product')
    expect(detectPlan('Наладить работу отдела продаж')?.fit).toBe('generic')
    expect(detectPlan('Собрать сына в школу')).toBeNull()
  })
  it('план модели становится каркасом с этапами и исполнителями', () => {
    const bp = readPlan({
      phases: ['Идея', 'Разработка', 'Запуск'],
      steps: [
        { title: 'Описать, для кого приложение и какую боль решает', phase: 0, days: 2, who: 'me' },
        { title: 'Сделать анализ рынка и конкурентов', phase: 0, days: 3, who: 'ai' },
        { title: 'Нарисовать макет экранов', phase: 1, days: 7, who: 'team' },
        { title: 'Написать код первой версии', phase: 1, days: 30, who: 'team' },
        { title: 'Позвонить юристу', phase: 2, days: 1, who: 'ai' },
        { title: 'Опубликовать в App Store', phase: 2, days: 5, who: 'me' },
      ],
    })!
    expect(bp.phases).toHaveLength(3)
    expect(bp.steps.map((s) => s.who)).toEqual(['me', 'assistant', 'delegate', 'delegate', 'me', 'me'])
    expect(bp.steps[2].role).toBe('designer')
    expect(bp.steps[2].after).toEqual(['s0', 's1'])
    expect(readPlan({ phases: ['x'], steps: [] })).toBeNull()
  })
  it('ответы уходят модели словами', () => {
    const qs = [{ id: 'ai0', text: 'Для кого?', options: [{ id: 'o0', label: 'Для руководителей' }] }]
    expect(answersText(qs, { ai0: ['o0', 'и для семей'] })).toBe('Для кого? Для руководителей, и для семей')
  })
})

import { buildPlan, splitPlan } from '../ai/plans'
import { makeSeed } from '../seed'
import { __test as styleT } from '../ai/style'

describe('Разложить простое дело по смыслу', () => {
  const NOW = new Date(2026, 11, 15, 14, 0)
  const seedData = makeSeed()
  const ctx = { people: seedData.people, tasks: [], spaces: seedData.spaces, spaceId: seedData.spaces[0].id, settings: seedData.settings, now: NOW }
  it('покупка раскладывается как покупка, а не «ясность, работа, результат»', () => {
    const hit = splitPlan('Купить сыну зимнюю куртку')
    expect(hit.archetype).toBe('buy')
    const online = buildPlan('buy', hit.title, { where: ['online'], known: ['рост 128, синяя'], when: ['w1'] }, ctx)
    expect(online.phases).not.toContain('Ясность')
    expect(online.steps.some((s) => /маркетплейс/.test(s.title))).toBe(true)
    expect(online.steps.some((s) => s.sub?.some((x) => x.includes('рост 128')))).toBe(true)
    expect(online.deadline).toBeTruthy()
    const shop = buildPlan('buy', hit.title, { where: ['shop'], known: ['none'] }, ctx)
    expect(shop.steps.some((s) => /рост и обхват/.test(s.title))).toBe(true)
    expect(shop.steps.some((s) => /Съездить/.test(s.title))).toBe(true)
  })
  it('общий каркас без вопроса «что неясно» и со сроком', () => {
    const hit = splitPlan('Поменять резину на машине')
    expect(hit.archetype).toBe('generic')
    const p = buildPlan('generic', hit.title, { when: ['w1'] }, ctx)
    expect(p.phases).not.toContain('Ясность')
  })
  it('небольшое дело от модели: один этап, три шага', () => {
    const bp = readPlan({ phases: ['Шиномонтаж'], steps: [{ title: 'Записаться в шиномонтаж', phase: 0, days: 1, who: 'me' }, { title: 'Достать зимнюю резину из гаража', phase: 0, days: 1, who: 'me' }, { title: 'Съездить и поменять', phase: 0, days: 1, who: 'me' }] })
    expect(bp?.steps).toHaveLength(3)
  })
  it('стиль: пропускает вопросы — коротко, пишет много — подробно', () => {
    const { styleOf, EMPTY } = styleT
    expect(styleOf({ ...EMPTY, runs: 1 })).toBe('normal')
    expect(styleOf({ ...EMPTY, runs: 4, skips: 3 })).toBe('short')
    expect(styleOf({ ...EMPTY, runs: 3, free: 3, freeChars: 150, taps: 3 })).toBe('detailed')
  })
})

import { mergeSense, senseOf } from '../ai/sense'

describe('Суть дела до записи', () => {
  const NOW = new Date(2026, 11, 15, 14, 0)
  const d = makeSeed()
  const ctx = { people: d.people, tasks: [], spaceId: d.spaces[0].id, now: NOW }
  it('новое устройство с нуля — проект, без кнопок «Сегодня, Завтра»', () => {
    expect(senseOf('Создать с нуля капсульный эндоскоп нового типа', ctx).scale).toBe('project')
    expect(senseOf('Открыть кофейню', ctx).scale).toBe('project')
  })
  it('срок под дело: звонок — сегодня, покупка — до выходных', () => {
    expect(senseOf('Позвонить в банк', ctx).when[0].label).toBe('Сегодня')
    expect(senseOf('Купить сыну зимнюю куртку', ctx).when[0].label).toBe('До выходных')
    expect(senseOf('Поменять резину на машине', ctx).roles).toEqual(['driver'])
  })
  it('ответ модели меняет масштаб и роли, мусор отбрасывается', () => {
    const base = senseOf('Сделать прибор для мамы', ctx)
    const m = mergeSense(base, { scale: 'project', days: 400, roles: ['engineer', 'nonsense'], note: 'Проект на год' }, ctx, 'Сделать прибор для мамы')
    expect(m.scale).toBe('project')
    expect(m.roles).toEqual(['engineer'])
    expect(m.note).toBe('Проект на год')
    expect(mergeSense(base, null, ctx, 'x')).toBe(base)
  })
})

import { classify, connectCloud, disconnectCloud, geminiCandidates, useCloud } from '../ai/brain/cloud'
import { askJson } from '../ai/brain/engine'

describe('Облачный ИИ на своём ключе', () => {
  it('из списка моделей Gemini берёт новые flash, без live, image и embedding', () => {
    expect(geminiCandidates(['models/gemini-2.5-flash', 'models/gemini-3.8-flash', 'models/gemini-3.5-flash-lite', 'models/gemini-4-live', 'models/gemini-embedding-2', 'models/gemini-3.8-flash-image', 'models/gemini-3.9-flash-preview-11-2026', 'models/gemma-4-31b-it']))
      .toEqual(['gemini-3.8-flash', 'gemini-3.9-flash-preview-11-2026', 'gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemma-4-31b-it'])
  })
  it('подключает ключ, подбирает модель и отвечает JSON с рамкой ассистента', async () => {
    const store: Record<string, string> = {}
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v }, removeItem: (k: string) => { delete store[k] } })
    const sent: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/models?')) return new Response(JSON.stringify({ models: [{ name: 'models/gemini-9-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] }))
      if (url.includes('gemini-9-flash')) return new Response('{}', { status: 429 })
      sent.push(String(init?.body))
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '```json\n{"ok": true, "scale": "project"}\n```' }] } }] }))
    }))
    expect(await connectCloud({ provider: 'gemini', key: 'AIzaTEST' })).toBe(true)
    expect(useCloud.getState().prefs?.model).toBe('gemini-3.8-flash')
    expect(store['delegio:cloud']).toContain('AIzaTEST')
    const out = await askJson<{ scale: string }>('Пойми масштаб', 'Дело: создать эндоскоп', { type: 'object' })
    expect(out?.scale).toBe('project')
    expect(sent.at(-1)).toContain('личный ИИ-ассистент')
    disconnectCloud()
    expect(store['delegio:cloud']).toBeUndefined()
    vi.unstubAllGlobals()
  })
  it('ошибки Google разбираются по причине', () => {
    const g = (code: number, message: string, status = '', reason = '') => JSON.stringify({ error: { code, message, status, details: reason ? [{ reason }] : [] } })
    expect(classify(400, g(400, 'API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT', 'API_KEY_INVALID')).kind).toBe('auth')
    expect(classify(400, g(400, 'User location is not supported for the API use.', 'FAILED_PRECONDITION')).kind).toBe('region')
    expect(classify(403, g(403, 'Generative Language API has not been used in project 1 before or it is disabled.', 'PERMISSION_DENIED', 'SERVICE_DISABLED')).kind).toBe('disabled')
    expect(classify(429, g(429, 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 0', 'RESOURCE_EXHAUSTED')).kind).toBe('nofree')
    // Mistral: { detail: "Invalid API Key" } — причину видно человеку
    const m = classify(401, JSON.stringify({ detail: 'Invalid API Key' }))
    expect(m.kind).toBe('auth')
    expect(m.detail).toBe('Invalid API Key')
    expect(classify(429, g(429, 'Resource has been exhausted', 'RESOURCE_EXHAUSTED')).kind).toBe('limit')
    expect(classify(404, g(404, 'models/gemini-x is not found for API version v1beta', 'NOT_FOUND')).kind).toBe('model')
  })
  it('новая модель с нулевым лимитом пропускается, берётся следующая', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/models?')) return new Response(JSON.stringify({ models: [{ name: 'models/gemini-9-flash' }, { name: 'models/gemini-2.5-flash' }] }))
      if (url.includes('gemini-9-flash')) return new Response(JSON.stringify({ error: { code: 429, message: 'Quota exceeded, limit: 0', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 })
      // Думающая модель потратила всё на размышления: текст пустой, но ключ рабочий
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hmm', thought: true }] } }] }))
    }))
    expect(await connectCloud({ provider: 'gemini', key: 'AIzaOK' })).toBe(true)
    expect(useCloud.getState().prefs?.model).toBe('gemini-2.5-flash')
    disconnectCloud()
    vi.unstubAllGlobals()
  })
  it('рабочий ключ: модель без доступа (403/401) не делает ключ «неверным», берётся lite', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/models?')) return new Response(JSON.stringify({ models: ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'].map((n) => ({ name: `models/${n}` })) }))
      asked.push(url.match(/models\/([^:]+)/)?.[1] ?? '')
      if (url.includes('flash-lite')) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ок' }] } }] }))
      return new Response(JSON.stringify({ error: { code: 403, message: 'The caller does not have permission', status: 'PERMISSION_DENIED' } }), { status: 403 })
    }))
    expect(await connectCloud({ provider: 'gemini', key: 'AQ.test' })).toBe(true)
    expect(asked[0]).toBe('gemini-3.5-flash-lite')
    expect(useCloud.getState().prefs?.model).toBe('gemini-3.5-flash-lite')
    disconnectCloud()
    vi.unstubAllGlobals()
  })
  it('неверный ключ — понятная ошибка, ничего не сохраняется', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }), { status: 400 })))
    expect(await connectCloud({ provider: 'gemini', key: 'bad' })).toBe(false)
    expect(useCloud.getState().error).toMatch(/Ключ не подошёл/)
    vi.unstubAllGlobals()
  })
})

describe('Личное дело: без «Кто» и «Срок», вопрос и помощь под дело', () => {
  const d = makeSeed()
  const ctx = { people: d.people, tasks: [], spaceId: d.spaces[0].id, now: new Date(2026, 11, 15) }
  it('книга: не поручаем, без срока, спрашиваем формат, предлагаем подобрать', () => {
    const s = senseOf('Хочу прочитать очень интересную книгу про бизнес', ctx)
    expect(s.delegate).toBe(false)
    expect(s.deadline).toBe(false)
    expect(s.fit).toEqual([])
    expect(s.ask?.choices).toContain('Электронная')
    expect(s.assist).toBe('Подобрать 5 книг')
    expect(offerFor('Прочитать интересную книгу про бизнес')?.what).toMatch(/подборку/)
  })
  it('рабочее дело по-прежнему можно поручить и поставить срок', () => {
    const s = senseOf('Подготовить договор поставки', ctx)
    expect(s.delegate).toBe(true)
    expect(s.deadline).toBe(true)
  })
  it('модель говорит «не поручать» — люди не предлагаются', () => {
    const base = senseOf('Разобраться с налогами', ctx)
    const m = mergeSense(base, { scale: 'task', days: 7, note: 'Личное дело', delegate: false, deadline: true, ask: { text: 'Какой налог?', choices: ['Имущество', 'Доход'] }, assist: 'Составить список' }, ctx, 'Разобраться с налогами')
    expect(m.delegate).toBe(false)
    expect(m.fit).toEqual([])
    expect(m.ask?.choices).toEqual(['Имущество', 'Доход'])
    expect(m.assist).toBe('Составить список')
  })
})

describe('помощь сразу в «Понял так»', () => {
  const ctx = { people: [], tasks: [], spaceId: 'home', now: new Date('2026-12-15T12:00:00') }
  it('фильм ужасов: личное, без срока, модель подбирает фильмы', () => {
    const t = 'Хочу посмотреть хороший фильм ужасов с рейтингом не меньше 8'
    const base = senseOf(t, ctx)
    expect(base.delegate).toBe(false)
    expect(base.deadline).toBe(false)
    const m = mergeSense(base, { scale: 'quick', days: 1, note: 'Подберу фильмы 8+', delegate: false, deadline: false, help: { title: 'Ужасы 8+', items: ['Нечто (1982) — IMDb 8.2', 'Сияние (1980) — IMDb 8.4', 'Чужой (1979) — IMDb 8.5'] }, assist: 'Подобрать фильмы' }, ctx, t)
    expect(m.help?.items).toHaveLength(3)
    expect(m.assist).toBeUndefined()
  })
  it('мусор вместо списка не показываем', () => {
    const m = mergeSense(senseOf('Позвонить в банк', ctx), { help: { items: ['x', 5] } }, ctx, 'Позвонить в банк')
    expect(m.help).toBeUndefined()
  })
})
