import { afterEach, describe, expect, it, vi } from 'vitest'
import { classify, cloudAsk, routeOf, useCloud, type CloudPrefs } from '../ai/brain/cloud'

const key = (provider: CloudPrefs['provider'], model = 'm'): CloudPrefs => ({ provider, key: provider + '-key', model, base: '', heavyOnly: false })

describe('команда ключей', () => {
  afterEach(() => { vi.unstubAllGlobals(); useCloud.setState({ prefs: null, team: [], paused: {} }) })

  it('быстрое — Groq, план — Gemini, проверка — второй', () => {
    useCloud.setState({ prefs: key('gemini', 'gemini-3.5-flash'), team: [key('groq')], paused: {} })
    expect(routeOf('fast')[0].provider).toBe('groq')
    expect(routeOf('heavy')[0].provider).toBe('gemini')
    expect(routeOf('review')[0].provider).toBe('groq')
  })

  it('лимит у одного — отвечает другой, первый на паузе', async () => {
    useCloud.setState({ prefs: key('gemini', 'gemini-3.5-flash'), team: [key('groq')], paused: {} })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('googleapis')
      ? new Response(JSON.stringify({ error: { message: 'quota', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 })
      : new Response(JSON.stringify({ choices: [{ message: { content: 'ответ groq' } }] }), { status: 200 })))
    const out = await cloudAsk({ system: 's', user: 'u', json: false, maxTokens: 10, timeoutMs: 1000 })
    expect(out).toBe('ответ groq')
    expect(useCloud.getState().paused.gemini).toBeGreaterThan(Date.now())
  })
})

describe('быстрый ответ не ждёт зависшего', () => {
  afterEach(() => { vi.unstubAllGlobals(); useCloud.setState({ prefs: null, team: [], paused: {} }) })
  it('Groq молчит — через 2,5 с отвечает Gemini', async () => {
    useCloud.setState({ prefs: key('gemini', 'gemini-3.5-flash'), team: [key('groq')], paused: {} })
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => url.includes('groq')
      ? new Promise((_, rej) => init.signal?.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))))
      : Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'gemini' }] } }] }), { status: 200 }))))
    const t0 = Date.now()
    const out = await cloudAsk({ system: 's', user: 'u', json: false, maxTokens: 10, timeoutMs: 30000, fast: true })
    expect(out).toBe('gemini')
    expect(Date.now() - t0).toBeLessThan(4000)
  })
})

describe('текст потоком', () => {
  afterEach(() => { vi.unstubAllGlobals(); useCloud.setState({ prefs: null, team: [], paused: {} }) })
  it('Gemini присылает кусками — показываем по мере написания', async () => {
    useCloud.setState({ prefs: key('gemini', 'gemini-3.5-flash'), team: [], paused: {} })
    const chunks = ['data: {"candidates":[{"content":{"parts":[{"text":"Обзор "}]}}]}\n\n', 'data: {"candidates":[{"content":{"parts":[{"text":"рынка"}]}}]}\n\n']
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      expect(url).toContain('streamGenerateContent?alt=sse')
      const body = new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close() } })
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }))
    const seen: string[] = []
    const out = await cloudAsk({ system: 's', user: 'u', json: false, maxTokens: 10, timeoutMs: 5000, onDelta: (t) => seen.push(t) })
    expect(out).toBe('Обзор рынка')
    expect(seen).toEqual(['Обзор ', 'Обзор рынка'])
  })
})

describe('DeepSeek — главный, Gemini — помощник', () => {
  afterEach(() => { vi.unstubAllGlobals(); useCloud.setState({ prefs: null, team: [], paused: {} }) })
  it('разбор и планы ведёт DeepSeek (планы сильной моделью), проверяет Gemini', () => {
    useCloud.setState({ prefs: key('gemini', 'gemini-3.5-flash'), team: [key('deepseek', 'deepseek-flash')], paused: {} })
    expect(routeOf('fast')[0].provider).toBe('deepseek')
    const heavy = routeOf('heavy')
    expect(heavy.map((p) => `${p.provider}:${p.model}`)).toEqual(['deepseek:deepseek-v4-pro', 'deepseek:deepseek-flash', 'gemini:gemini-3.5-flash'])
    expect(routeOf('review')[0].provider).toBe('gemini')
  })
  it('пустой баланс DeepSeek распознаётся', () => {
    expect(classify(402, JSON.stringify({ error: { message: 'Insufficient Balance' } })).kind).toBe('nofree')
  })
})

describe('«найди в интернете» при DeepSeek: Gemini ищет в Google, отвечает DeepSeek', () => {
  afterEach(() => { vi.unstubAllGlobals(); useCloud.setState({ prefs: null, team: [], paused: {} }) })
  it('факты из поиска уходят DeepSeek, Groq не перехватывает', async () => {
    useCloud.setState({ prefs: key('gemini', 'gemini-3.5-flash'), team: [key('deepseek', 'deepseek-flash'), key('groq')], paused: {} })
    const bodies: Record<string, string> = {}
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const host = new URL(url).host
      bodies[host] = String(init.body)
      if (host.includes('googleapis')) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Самый быстрый серийный: Bugatti, 490 км/ч' }] } }] }), { status: 200 })
      if (host.includes('deepseek')) { await new Promise((r) => setTimeout(r, 3000)); return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":1}' } }] }), { status: 200 }) }
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"groq":1}' } }] }), { status: 200 })
    }))
    const out = await cloudAsk({ system: 's', user: 'Дело: найди в интернете самый быстрый автомобиль', json: true, maxTokens: 10, timeoutMs: 30000, fast: true, role: 'fast' })
    expect(out).toBe('{"ok":1}')
    expect(JSON.parse(bodies['generativelanguage.googleapis.com']).tools).toEqual([{ google_search: {} }])
    expect(bodies['api.deepseek.com']).toContain('Bugatti')
    expect(bodies['api.groq.com']).toBeUndefined()
  })
})
