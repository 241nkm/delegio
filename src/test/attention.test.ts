// «Маркер ассистента»: решения, «не упустить», «идёт само», сводка и отмена.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { attention, boldOf, summary } from '../core/attention'
import { useStore } from '../store'

const NOW = new Date(2026, 11, 15, 14, 0)
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterAll(() => { vi.useRealTimers() })
const s = () => useStore.getState()
const today = (h: number) => { const d = new Date(NOW); d.setHours(h, 0, 0, 0); return d.toISOString() }

describe('маркер ассистента', () => {
  it('решение со сроком первым, маркер со сроком, без «ваш ход»', () => {
    s().clearAll()
    const dina = s().addPerson({ name: 'Дина', channel: 'telegram' })
    const ahmet = s().addPerson({ name: 'Ахмет', channel: 'telegram' })
    const rep = s().addTask({ title: 'Отчёт за ноябрь', due: today(18), hasTime: true })
    const tile = s().addTask({ title: 'Плитка' })
    useStore.setState((st) => ({ tasks: st.tasks.map((t) => t.id === rep.id ? { ...t, assigneeId: dina.id, status: 'review', decision: { kind: 'accept', text: 'Готово' } }
      : t.id === tile.id ? { ...t, assigneeId: ahmet.id, decision: { kind: 'reschedule', text: 'Можно на понедельник?', due: today(40) } } : t) }))
    s().incoming(dina.id, 'Всё по плану, кроме маркетинга: +12% к бюджету', rep.id)
    const { decide } = attention(s(), NOW)
    expect(decide.map((a) => a.taskId)).toEqual([rep.id, tile.id])
    expect(decide[0].lead).toBe('Дина сдала «Отчёт за ноябрь».')
    expect(decide[0].mark).toBe('Принять до 18:00?')
    expect(decide[0].brief?.text).toMatch(/\+12%/)
    const b = decide[0].brief!
    expect(b.text.slice(b.bold![0], b.bold![1])).toBe('+12%')
    for (const a of decide) expect(`${a.lead} ${a.mark}`).not.toMatch(/ваш ход|внимание/i)
  })

  it('сводка: ноль решений — без маркера', () => {
    expect(summary([]).mark).toBeUndefined()
    expect(summary([]).rest).toMatch(/Всё идёт само/)
    expect(summary([{} as never]).mark).toBe('Одно решение.')
    expect(summary([{}, {}] as never).mark).toBe('Два решения, около минуты.')
  })

  it('заглушенный вид решений уходит в конец', () => {
    s().setSettings({ attn: { skips: {}, muted: ['reschedule'] } })
    const { decide } = attention(s(), NOW)
    expect(decide.at(-1)?.kind).toBe('reschedule')
    s().setSettings({ attn: { skips: {}, muted: [] } })
  })

  it('жирным — первое число с единицей', () => {
    expect(boldOf('Сделано на 3 дня раньше')).toBeTruthy()
    expect(boldOf('Без цифр')).toBeUndefined()
  })

  it('«Отменить» возвращает дело и не даёт уйти сообщению', () => {
    s().clearAll()
    const dina = s().addPerson({ name: 'Дина', channel: 'telegram' })
    const rep = s().addTask({ title: 'Отчёт' })
    useStore.setState((st) => ({ tasks: st.tasks.map((t) => t.id === rep.id ? { ...t, assigneeId: dina.id, status: 'review', decision: { kind: 'accept', text: 'Готово' } } : t) }))
    s().withUndo(() => s().decide(rep.id, true))
    expect(s().tasks.find((t) => t.id === rep.id)?.status).toBe('done')
    const toast = s().ui.toast
    expect(toast?.action?.label).toBe('Отменить')
    toast!.action!.run()
    const back = s().tasks.find((t) => t.id === rep.id)
    expect(back?.status).toBe('review')
    expect(back?.decision?.kind).toBe('accept')
  })
  it('чат дела: сообщение без бота ждёт ручной отправки, прочтение помечается', async () => {
    s().clearAll()
    const dina = s().addPerson({ name: 'Дина', channel: 'whatsapp' })
    const t = s().addTask({ title: 'Смета' })
    useStore.setState((st) => ({ tasks: st.tasks.map((x) => x.id === t.id ? { ...x, assigneeId: dina.id } : x) }))
    const res = await s().sendInChat(t.id, 'Как успехи?', [])
    expect(res.via).toBe('manual')
    expect(res.message?.taskId).toBe(t.id)
    s().incoming(dina.id, 'Почти готово', t.id)
    expect(s().messages.find((m) => m.from === 'them')?.seen).toBeUndefined()
    s().openChat(t.id)
    expect(s().messages.find((m) => m.from === 'them')?.seen).toBeTruthy()
    expect(s().ui.chatTaskId).toBe(t.id)
  })
})
