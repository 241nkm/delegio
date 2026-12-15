// Статьи без мусора: без ИИ статей нет; дело без пользы от чтения — без статьи; источники не по делу
// отбрасываются; слабую статью (модель сама оценила ниже 7) не показываем.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ask = vi.fn()
let ready = true
vi.mock('../ai/brain/engine', () => ({ askJson: (...a: unknown[]) => ask(...a), brainReady: () => ready, useBrain: { getState: () => ({ prefs: {} }) } }))
vi.mock('../ai/brain/cloud', () => ({ cloudReady: () => false, providerOf: () => undefined, useCloud: { getState: () => ({ prefs: null }) } }))
vi.mock('../ai/brain/web', () => ({
  wiki: async (q: string) => [{ title: q, url: `https://ru.wikipedia.org/wiki/${q}`, text: `Про ${q}`, from: 'wiki' }],
  science: async () => [{ title: 'Unrelated study', url: 'https://doi.org/1', text: 'Something else', from: 'science' }],
  wikiPage: async () => null,
  commonsPhoto: async () => null,
  sourcesBlock: (s: { title: string }[]) => s.map((x, i) => `[${i + 1}] ${x.title}`).join('\n'),
}))

const { makeArticle } = await import('../ai/brain/learn')
const c = { key: 'task:1', title: 'Поменять шины на зимние', topic: 'шины на зимние', taskId: '1', theirs: false }
const plan = { worth: true, question: 'Шипы или фрикционные шины для города?', ru: ['Зимние шины'], en: 'studded tires braking' }
const draft = (useful: number) => ({ title: 'Для города с оттепелями — фрикционные', lead: 'Суть.', paras: ['Первый абзац про выбор шин.', 'Второй абзац про проверку шин.'], forTask: ['Проверить дату выпуска'], useful })

beforeEach(() => { ask.mockReset(); ready = true })

describe('отбор статей', () => {
  it('без ИИ статей нет', async () => {
    ready = false
    expect(await makeArticle(c)).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })
  it('рутина без пользы от чтения — без статьи и без поиска', async () => {
    ask.mockResolvedValueOnce({ worth: false, question: '', ru: [], en: '' })
    expect(await makeArticle({ ...c, topic: 'Отчёт за ноябрь' })).toBeNull()
    expect(ask).toHaveBeenCalledTimes(1)
  })
  it('источники не по делу отброшены, статья отвечает на вопрос', async () => {
    ask.mockResolvedValueOnce(plan).mockResolvedValueOnce({ keep: [1] }).mockResolvedValueOnce(draft(8))
    const a = await makeArticle(c)
    expect(a?.question).toBe(plan.question)
    expect(a?.sources.map((x) => x.title)).toEqual(['Зимние шины'])
    expect(a?.forTask).toEqual(['Проверить дату выпуска'])
  })
  it('слабую статью не показываем', async () => {
    ask.mockResolvedValueOnce(plan).mockResolvedValueOnce({ keep: [1] }).mockResolvedValueOnce(draft(5))
    expect(await makeArticle(c)).toBeNull()
  })
  it('без подходящих источников нужна оценка выше', async () => {
    ask.mockResolvedValueOnce(plan).mockResolvedValueOnce({ keep: [] }).mockResolvedValueOnce(draft(7))
    expect(await makeArticle(c)).toBeNull()
  })
  it('ещё статья по делу — на другой вопрос; тот же вопрос второй раз не показываем', async () => {
    ask.mockResolvedValueOnce(plan)
    expect(await makeArticle(c, ['Шипованные или фрикционные шины для города?'])).toBeNull()
    expect(String(ask.mock.calls[0][1])).toContain('уже были')
    ask.mockReset()
    ask.mockResolvedValueOnce({ ...plan, question: 'Когда менять шины на зимние по температуре?' }).mockResolvedValueOnce({ keep: [1] }).mockResolvedValueOnce(draft(8))
    expect((await makeArticle(c, [plan.question]))?.question).toBe('Когда менять шины на зимние по температуре?')
  })
})
