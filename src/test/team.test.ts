import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudAsk, routeOf, useCloud, type CloudPrefs } from '../ai/brain/cloud'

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
