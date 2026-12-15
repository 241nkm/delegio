// Рабочая соцсеть в ленте: отчёт ассистента «как делал и почему», посты «Процесс», статьи «Знания»
// (какие дела, тема без личного, лимит в день, показ только по делам в работе).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { readDecision, readExec, workOf } from '../ai/brain/executor'
import { abstractOf } from '../ai/brain/web'
import { askedFor, candidates, fromWiki, LEARN_DEFAULT, madeToday, MORE_PER_TASK, nextCandidate, shownArticles, topicOf, worthLearning, type Article } from '../core/learn'
import { buildPosts } from '../core/posts'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })
const s = () => useStore.getState()

const RAW = `ОСНОВА:
Требования к стулу: сетчатая спинка, регулировка поясницы, подлокотники 4D.
ОСТАЛОСЬ ВАМ:
- Решить бюджет
НАЙТИ:
- лучшие игровые кресла 2026
КАК ДЕЛАЛ:
- Разобрал 12 популярных стульев
- Нашёл 5 главных жалоб игроков
РЕШЕНИЯ:
- выбрал сетчатую спинку | почему: игроки сидят по 4–8 часов и потеют | другие варианты: экокожа; ткань
- Подлокотники 4D
ПОДХОД: начал с жалоб реальных игроков, а не с дизайна
ГОТОВО: 43`

describe('отчёт ассистента о работе', () => {
  it('разбирает шаги, решения с причиной и вариантами, подход и процент', () => {
    const r = readExec(RAW, 40)!
    expect(r.base).toContain('сетчатая спинка')
    expect(r.left).toEqual(['Решить бюджет'])
    expect(r.search).toEqual(['лучшие игровые кресла 2026'])
    expect(r.steps).toEqual(['Разобрал 12 популярных стульев', 'Нашёл 5 главных жалоб игроков'])
    expect(r.decisions[0]).toEqual({ chose: 'сетчатую спинку', why: 'игроки сидят по 4–8 часов и потеют', alts: ['экокожа', 'ткань'] })
    expect(r.decisions[1]).toEqual({ chose: 'Подлокотники 4D', why: '', alts: [] })
    expect(r.approach).toBe('начал с жалоб реальных игроков, а не с дизайна')
    expect(r.share).toBe(45)
  })
  it('старый формат без новых разделов читается как раньше', () => {
    const r = readExec('ОСНОВА:\nЧерновик письма клиенту про сроки поставки.\nОСТАЛОСЬ ВАМ:\n- Проверить даты\nГОТОВО: 70', 50)!
    expect(r.base).toBe('Черновик письма клиенту про сроки поставки.')
    expect(r.steps).toEqual([])
    expect(r.decisions).toEqual([])
    expect(r.share).toBe(70)
  })
  it('«нет» среди вариантов не считается вариантом', () => {
    expect(readDecision('выбрал сетку | почему: так | другие варианты: нет')!.alts).toEqual([])
  })
  it('пост «Процесс» висит, пока решение ждёт вашего слова, и стоит первым', () => {
    s().clearAll()
    const old = s().addTask({ title: 'Старое дело' })
    s().incoming(s().addPerson({ name: 'Дина', channel: 'telegram' }).id, 'Сделала', old.id)
    const t = s().addTask({ title: 'Разработать удобный геймерский стул' })
    const twoDaysAgo = new Date(NOW.getTime() - 3 * 864e5).toISOString()
    let n = 0
    s().updateTask(t.id, { work: workOf(readExec(RAW, 40)!, twoDaysAgo, () => `d${++n}`) })
    let posts = buildPosts(s(), NOW)
    expect(posts[0]).toMatchObject({ kind: 'work', taskId: t.id, open: 2 })
    // Ответил по обоим выборам: через три дня пост уходит из ленты
    const w = s().tasks.find((x) => x.id === t.id)!.work!
    s().updateTask(t.id, { work: { ...w, decisions: w.decisions.map((d) => ({ ...d, verdict: 'ok' })) } })
    posts = buildPosts(s(), NOW)
    expect(posts.some((p) => p.kind === 'work')).toBe(false)
  })
})

describe('статьи по делам', () => {
  it('статья нужна там, где выбирают и решают, а не звонят', () => {
    expect(worthLearning('Поменять шины на зимние')).toBe(true)
    expect(worthLearning('Нанять менеджера по продажам')).toBe(true)
    expect(worthLearning('Позвонить маме')).toBe(false)
    expect(worthLearning('Забрать посылку')).toBe(false)
  })
  it('наружу уходит тема без имён, сумм, телефонов и названий', () => {
    expect(topicOf('Поменять шины на зимние')).toBe('шины на зимние')
    expect(topicOf('Купить куртку сыну до пятницы')).toBe('куртку')
    expect(topicOf('Ахмет, договор с ООО Ромашка на 2 млн руб', ['Ахмет'])).toBe('договор')
    expect(topicOf('Купить диван за 30 тыс. руб для Ахмета', ['Ахмет'])).toBe('диван')
    expect(topicOf('Отправить КП «Альфа» клиенту +7 900 123-45-67 a@b.ru')).not.toMatch(/Альфа|900|@/)
  })
  it('кандидаты: проект одним делом, дела людей — по настройке', () => {
    s().clearAll()
    const ahmet = s().addPerson({ name: 'Ахмет Кая', channel: 'telegram' })
    const t1 = s().addTask({ title: 'Поменять шины на зимние' })
    const t2 = s().addTask({ title: 'Договор поставки для Ахмета' })
    s().setAssignee(t2.id, ahmet.id)
    s().addTask({ title: 'Позвонить в банк' })
    let c = candidates(s(), LEARN_DEFAULT, NOW)
    expect(c.map((x) => x.key).sort()).toEqual([`task:${t1.id}`, `task:${t2.id}`].sort())
    expect(c.find((x) => x.taskId === t2.id)).toMatchObject({ topic: 'Договор поставки', theirs: true })
    c = candidates(s(), { ...LEARN_DEFAULT, people: false }, NOW)
    expect(c.map((x) => x.key)).toEqual([`task:${t1.id}`])
    expect(candidates(s(), { ...LEARN_DEFAULT, on: false }, NOW)).toEqual([])
  })
  const art = (key: string, at: Date, more: Partial<Article> = {}): Article => ({ id: `${key}${at.getTime()}`, key, at: at.toISOString(), topic: 't', title: 'Т', lead: '', paras: ['п'], forTask: [], minutes: 1, sources: [], by: 'wiki', ...more })
  it('не больше статей в день, чем задано; одно дело — раз в три дня; «Не то» — больше не искать', () => {
    const cands = [{ key: 'task:a', title: 'a', topic: 'a', theirs: false }, { key: 'task:b', title: 'b', topic: 'b', theirs: false }]
    const prefs = { ...LEARN_DEFAULT, perDay: 2 }
    expect(nextCandidate(cands, [], prefs, NOW)?.key).toBe('task:a')
    expect(nextCandidate(cands, [art('task:a', NOW)], prefs, NOW)?.key).toBe('task:b')
    expect(nextCandidate(cands, [art('task:a', NOW), art('task:b', NOW)], prefs, NOW)).toBeNull()
    const old = new Date(NOW.getTime() - 4 * 864e5)
    expect(nextCandidate(cands, [art('task:a', old), art('task:b', NOW)], prefs, NOW)?.key).toBe('task:a')
    expect(nextCandidate(cands, [art('task:a', old, { hidden: true }), art('task:b', NOW)], prefs, NOW)).toBeNull()
    // Долистал до конца: лимита дня нет, по делу ещё статьи (меньше попыток — раньше), но не больше MORE_PER_TASK за сутки
    const two = [art('task:a', NOW), art('task:b', NOW)]
    expect(nextCandidate(cands, two, prefs, NOW, true)?.key).toBe('task:a')
    expect(nextCandidate(cands, [...two, art('task:a', NOW, { id: 'a2' })], prefs, NOW, true)?.key).toBe('task:b')
    const full = cands.flatMap((c) => Array.from({ length: MORE_PER_TASK }, (_, i) => art(c.key, NOW, { id: `${c.key}${i}`, empty: i > 0 })))
    expect(nextCandidate(cands, full, prefs, NOW, true)).toBeNull()
    expect(nextCandidate(cands, [art('task:a', NOW, { hidden: true }), art('task:b', NOW)], prefs, NOW, true)?.key).toBe('task:b')
    expect(askedFor([art('task:a', NOW, { question: 'В1' }), art('task:a', NOW, { id: 'e', empty: true, question: 'X' }), art('task:b', NOW, { question: 'В2' })], 'task:a')).toEqual(['В1'])
    // Пустая попытка не тратит дневной лимит
    expect(madeToday([art('task:a', NOW, { empty: true })], NOW)).toBe(0)
  })
  it('в ленте только статьи по делам в работе', () => {
    s().clearAll()
    const open = s().addTask({ title: 'Поменять шины на зимние' })
    const done = s().addTask({ title: 'Купить куртку' })
    s().setStatus(done.id, 'done')
    const list = [art(`task:${open.id}`, NOW), art(`task:${done.id}`, NOW), art(`task:${open.id}`, NOW, { id: 'x', empty: true })]
    expect(shownArticles(list, s()).map((a) => a.key)).toEqual([`task:${open.id}`])
  })
  it('Википедия без ИИ: подводка и абзацы; аннотация OpenAlex собирается в текст', () => {
    const w = fromWiki('Зимние шины — шины для холода. Они мягче. У них ламели. Бывают шипы. Бывает липучка.')
    expect(w.lead).toBe('Зимние шины — шины для холода.')
    expect(w.paras).toEqual(['Они мягче. У них ламели. Бывают шипы.', 'Бывает липучка.'])
    expect(abstractOf({ tires: [1], Winter: [0], matter: [2] })).toBe('Winter tires matter')
  })
})
