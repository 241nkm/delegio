import { afterEach, describe, expect, it, vi } from 'vitest'

const connected: { provider: string; key: string }[] = []
vi.mock('../ai/brain/cloud', async (orig) => {
  const real = await orig<typeof import('../ai/brain/cloud')>()
  return { ...real, connectCloud: vi.fn(async (x: { provider: string; key: string }) => { connected.push(x); return true }) }
})

const { googleAutoKey, keyFor } = await import('../ai/brain/autokey')
const { useCloud } = await import('../ai/brain/cloud')

function fakeGoogle(revoked: string[]) {
  vi.stubGlobal('window', {
    google: { accounts: { oauth2: {
      initTokenClient: (c: { scope: string; callback: (r: { access_token: string }) => void }) => ({ requestAccessToken: () => { expect(c.scope).toContain('cloud-platform'); c.callback({ access_token: 'tok' }) } }),
      revoke: (t: string) => revoked.push(t),
    } } },
  })
}

describe('ключ Gemini через вход Google', () => {
  afterEach(() => { vi.unstubAllGlobals(); connected.length = 0; useCloud.setState({ checking: false, error: undefined, step: undefined }) })

  it('создаёт проект, включает Gemini, выпускает ключ только для Gemini, отзывает доступ и подключает ключ', async () => {
    const revoked: string[] = []
    fakeGoogle(revoked)
    const calls: { url: string; method: string; body?: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body as string | undefined })
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
      const j = (x: unknown) => new Response(JSON.stringify(x), { status: 200 })
      if (url.includes('projects:search')) return j({})
      if (url.endsWith('/v3/projects')) return j({ name: 'operations/cp.1', done: true, response: {} })
      if (url.includes(':enable')) return j({ name: 'operations/acf.1', done: true })
      if (url.endsWith('/locations/global/keys')) return j({ name: 'operations/akmf.1', done: true, response: { name: 'projects/1/locations/global/keys/k1' } })
      if (url.endsWith('/keys/k1/keyString')) return j({ keyString: 'AIzaTESTKEY' })
      return new Response('{}', { status: 404 })
    }))
    expect(await googleAutoKey()).toBe(true)
    expect(calls.map((c) => c.method + ' ' + c.url.replace(/https:\/\/[^/]+/, ''))).toEqual([
      'GET /v3/projects:search?query=labels.app%3Aaiassist',
      'POST /v3/projects',
      'POST /v1/projects/' + JSON.parse(calls[1].body!).projectId + '/services/generativelanguage.googleapis.com:enable',
      'POST /v2/projects/' + JSON.parse(calls[1].body!).projectId + '/locations/global/keys',
      'GET /v2/projects/1/locations/global/keys/k1/keyString',
    ])
    expect(JSON.parse(calls[3].body!).restrictions.apiTargets).toEqual([{ service: 'generativelanguage.googleapis.com' }])
    expect(revoked).toEqual(['tok'])
    expect(connected).toEqual([{ provider: 'gemini', key: 'AIzaTESTKEY' }])
  })

  it('проект с прошлого раза используется снова', async () => {
    fakeGoogle([])
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      const j = (x: unknown) => new Response(JSON.stringify(x), { status: 200 })
      if (url.includes('projects:search')) return j({ projects: [{ projectId: 'ai-assist-old', state: 'ACTIVE' }] })
      if (url.includes(':enable')) return j({ name: 'operations/x', done: true })
      if (url.endsWith('/keys')) return j({ name: 'operations/y', done: true, response: { keyString: 'AIzaOLD' } })
      return new Response('{}', { status: 404 })
    }))
    expect(await googleAutoKey()).toBe(true)
    expect(urls.some((u) => u.endsWith('/v3/projects'))).toBe(false)
    expect(connected[0].key).toBe('AIzaOLD')
  })

  it('не принятые условия Google Cloud — понятная подсказка, доступ всё равно отозван', async () => {
    const revoked: string[] = []
    fakeGoogle(revoked)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('projects:search')
      ? new Response('{}', { status: 200 })
      : new Response(JSON.stringify({ error: { message: 'Callers must accept Terms of Service' } }), { status: 400 })))
    expect(await googleAutoKey()).toBe(false)
    expect(useCloud.getState().error).toContain('Agree and continue')
    expect(revoked).toEqual(['tok'])
    expect(connected).toEqual([])
  })
})

describe('ключ из буфера берём только похожий на ключ этого сервиса', () => {
  it.each([
    ['groq', 'gsk_' + 'a'.repeat(40), true],
    ['groq', 'AIza' + 'a'.repeat(35), false],
    ['mistral', 'A1b2'.repeat(8), true],
    ['mistral', 'просто текст из буфера', false],
    ['openrouter', 'sk-or-v1-' + 'f'.repeat(40), true],
    ['gemini', 'AIza' + 'b'.repeat(35), true],
  ])('%s: %s', (p, text, ok) => expect(keyFor(p, text)).toBe(ok))
})
