// Подсказки без мусора: без ИИ подсказок нет; дело без пользы от чтения — без подсказки; источники не по делу
// отбрасываются; слабую (ниже 7) и с цифрой не из источников не показываем; свежий поиск только при квоте.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ask = vi.fn()
let ready = true
vi.mock('../ai/brain/engine', () => ({ askJson: (...a: unknown[]) => ask(...a), brainReady: () => ready, useBrain: { getState: () => ({ prefs: {} }) } }))
const fresh = vi.fn(async (_q: string) => [] as unknown[])
let quota = true
vi.mock('../ai/brain/cloud', () => ({ cloudReady: () => false, providerOf: () => undefined, useCloud: { getState: () => ({ prefs: null }) }, freshSources: (q: string) => fresh(q) }))
vi.mock('../ai/brain/quota', () => ({ quotaOk: () => quota }))
vi.mock('../ai/brain/web', () => ({
  wiki: async (q: string) => [{ title: q, url: `https://ru.wikipedia.org/wiki/${q}`, text: `Про ${q}`, from: 'wiki' }],
  science: async () => [{ title: 'Unrelated study', url: 'https://doi.org/1', text: 'Something else', from: 'science' }],
  wikiPage: async () => null,
  commonsPhoto: async () => null,
  sourcesBlock: (s: { title: string }[]) => s.map((x, i) => `[${i + 1}] ${x.title}`).join('\n'),
}))

const { makeArticle, numbersOk, readDraft } = await import('../ai/brain/learn')
const c = { key: 'task:1', title: 'Поменять шины на зимние', topic: 'шины на зимние', taskId: '1', theirs: false }
const plan = { worth: true, question: 'Шипы или фрикционные шины для города?', ru: ['Зимние шины'], en: 'studded tires braking' }
const draft = (useful: number, extra: Record<string, unknown> = {}) => ({ title: 'Для города с оттепелями — фрикционные', lead: 'Суть.', todo: ['Проверить дату выпуска', 'Сравнить рисунок протектора', 'Спросить про шумность'], important: 'Важно смотреть на условия.', how: 'Сравните варианты.', mistakes: 'Брать по цене.', forYou: 'Для вашей машины подойдут фрикционные.', useful, ...extra })

beforeEach(() => { ask.mockReset(); fresh.mockReset(); fresh.mockResolvedValue([]); ready = true; quota = true })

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
    expect(a?.forTask).toHaveLength(3)
    expect(a?.sections?.forYou).toMatch(/фрикционные/)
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
  it('свежий поиск: цифры только из источников', async () => {
    fresh.mockResolvedValueOnce([{ title: 'Тест шин', domain: 'zr.ru', date: '2026-10', facts: ['Тормозной путь на льду короче на 15%'] }, { title: 'Обзор', domain: 'drom.ru', date: '2026-09', facts: ['Шипы шумнее'] }])
    ask.mockResolvedValueOnce(plan).mockResolvedValueOnce({ keep: [1, 2] }).mockResolvedValueOnce(draft(8, { fact: { big: '15%', text: 'короче тормозной путь' } }))
    const a = await makeArticle(c)
    expect(a?.domains).toEqual(['zr.ru', 'drom.ru'])
    expect(a?.month).toBe('2026-10')
    ask.mockReset()
    fresh.mockResolvedValueOnce([{ title: 'Тест шин', domain: 'zr.ru', facts: ['Тормозной путь короче'] }, { title: 'Обзор', domain: 'drom.ru', facts: ['Шипы шумнее'] }])
    ask.mockResolvedValueOnce(plan).mockResolvedValueOnce({ keep: [1, 2] }).mockResolvedValueOnce(draft(9, { fact: { big: '40%', text: 'выдуманная цифра' } }))
    expect(await makeArticle(c)).toBeNull()
  })
  it('без квоты Gemini свежий поиск не вызывается', async () => {
    quota = false
    ask.mockResolvedValueOnce(plan).mockResolvedValueOnce({ keep: [1] }).mockResolvedValueOnce(draft(8))
    await makeArticle(c)
    expect(fresh).not.toHaveBeenCalled()
  })
  it('вид подсказки: ровно 3 шага и заголовок до 80 знаков', () => {
    expect(readDraft(draft(8, { todo: ['Один шаг', 'Второй шаг'] }) as never)).toBeNull()
    expect(readDraft(draft(8, { title: 'а'.repeat(81) }) as never)).toBeNull()
    expect(readDraft(draft(8) as never)?.todo).toHaveLength(3)
    expect(numbersOk(draft(8, { lead: 'В 2 раза дольше служат 7 лет' }) as never, 'служат 7 лет')).toBe(true)
    expect(numbersOk(draft(8, { lead: 'Служат 12 лет' }) as never, 'служат 7 лет')).toBe(false)
  })
})
