import { BellRing, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { channelName, fmtDue, fmtTime, reliability, riskOf, useStore } from '../store'
import type { Autonomy, Channel, Recur, TaskStatus } from '../types'
import { Avatar, TaskRow, sortTasks, toLocalInput } from './common'

function useEsc(close: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [close])
}

const AUTONOMY = [
  'Только спрашивать: любое решение ждёт вас',
  'Предлагать: ассистент готовит решение, вы подтверждаете',
  'Действовать сам: принимает результат и мелкие переносы без вас',
]

export function TaskDrawer() {
  const id = useStore((s) => s.ui.taskId)
  const t = useStore((s) => s.tasks.find((x) => x.id === id))
  const tasks = useStore((s) => s.tasks)
  const people = useStore((s) => s.people)
  const goals = useStore((s) => s.goals)
  const a = useStore()
  const [reply, setReply] = useState('')
  const close = () => a.openTask(null)
  useEsc(close)
  if (!t) return null
  const p = people.find((x) => x.id === t.assigneeId)
  const risk = riskOf(t, tasks)
  const quick = ['Готово', 'Делаю', 'Не успеваю, можно до завтра?', 'А какой бюджет?']
  return (
    <>
      <div className="drawer-bg" onClick={close} />
      <aside className="drawer" role="dialog" aria-label="Карточка дела">
        <div className="sec-h">
          <span className="lbl">{p ? 'Поручение' : 'Моё дело'}</span>
          <button className="icon-btn" onClick={close} aria-label="Закрыть"><X size={20} /></button>
        </div>
        <div className="field">
          <label htmlFor="t-title">Что сделать</label>
          <textarea id="t-title" className="inp" style={{ fontWeight: 700, minHeight: 56 }} value={t.title} onChange={(e) => a.updateTask(t.id, { title: e.target.value })} />
        </div>
        {t.needsDecision && (
          <div className="card decision" style={{ background: 'var(--warn-soft)' }}>
            <div className="q">{t.needsDecision}</div>
            {t.checkNote && <div className="note">{t.checkNote}</div>}
            <div className="row-btns">
              <button className="btn sm" onClick={() => a.decide(t.id, true)}>{t.proposedDue ? 'Согласовать' : t.status === 'review' ? 'Принять' : 'Да'}</button>
              <button className="btn sm ghost" onClick={() => a.decide(t.id, false)}>{t.proposedDue ? 'Отказать' : t.status === 'review' ? 'На доработку' : 'Нет'}</button>
            </div>
          </div>
        )}
        {risk && <span className={'chip ' + (risk.level === 'high' ? 'bad' : 'warn')} style={{ alignSelf: 'flex-start', whiteSpace: 'normal' }}>Прогноз: {risk.why}</span>}
        <div className="fgrid">
          <div className="field">
            <label htmlFor="t-st">Статус</label>
            <select id="t-st" className="inp" value={t.status} onChange={(e) => a.setStatus(t.id, e.target.value as TaskStatus)}>
              <option value="todo">Не начато</option><option value="doing">В работе</option><option value="review">На проверке</option><option value="done">Выполнено</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="t-as">Исполнитель</label>
            <select id="t-as" className="inp" value={t.assigneeId ?? ''} onChange={(e) => a.updateTask(t.id, { assigneeId: e.target.value || undefined }, e.target.value ? 'Исполнитель изменён' : 'Взял на себя')}>
              <option value="">Я сам</option>
              {people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="t-due">Срок</label>
            <input id="t-due" type="datetime-local" className="inp" value={toLocalInput(t.due)} onChange={(e) => a.updateTask(t.id, { due: e.target.value ? new Date(e.target.value).toISOString() : undefined, hasTime: !!e.target.value }, 'Срок изменён')} />
          </div>
          <div className="field">
            <label htmlFor="t-pr">Важность</label>
            <select id="t-pr" className="inp" value={t.priority} onChange={(e) => a.updateTask(t.id, { priority: Number(e.target.value) as 1 | 2 | 3 })}>
              <option value={1}>Важно</option><option value={2}>Обычное</option><option value={3}>Не срочно</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="t-re">Повтор</label>
            <select id="t-re" className="inp" value={t.recur ?? ''} onChange={(e) => a.updateTask(t.id, { recur: (e.target.value || null) as Recur })}>
              <option value="">Нет</option><option value="daily">Каждый день</option><option value="weekdays">По будням</option><option value="weekly">Каждую неделю</option><option value="monthly">Каждый месяц</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="t-go">Цель</label>
            <select id="t-go" className="inp" value={t.goalId ?? ''} onChange={(e) => a.updateTask(t.id, { goalId: e.target.value || undefined })}>
              <option value="">Без цели</option>
              {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="t-notes">Заметки</label>
          <textarea id="t-notes" className="inp" value={t.notes ?? ''} onChange={(e) => a.updateTask(t.id, { notes: e.target.value })} placeholder="Детали, ссылки, критерии готовности" />
        </div>
        {p && t.status !== 'done' && (
          <div className="sec">
            <div className="sec-h">
              <span className="lbl">Ответ исполнителя · {p.name.split(' ')[0]}, {channelName(p.channel)}</span>
              <button className="btn sm ghost" onClick={() => a.remind(t.id)}><BellRing size={15} />Напомнить</button>
            </div>
            <div className="hint">Мессенджеры подключим позже. Пока ответ исполнителя можно ввести здесь, ассистент разберёт его так же, как настоящее сообщение.</div>
            <div className="chips">{quick.map((q) => <button key={q} className="chip" onClick={() => a.simulateReply(t.id, q)}>{q}</button>)}</div>
            <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (reply.trim()) { a.simulateReply(t.id, reply.trim()); setReply('') } }}>
              <input className="inp" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Например: сделаю к пятнице" aria-label="Ответ исполнителя" />
              <button className="btn">Отправить</button>
            </form>
          </div>
        )}
        <div className="sec">
          <span className="lbl">История</span>
          <div className="hist">
            {[...t.history].reverse().map((h, i) => <div key={i}><time>{fmtDue(h.at)} {fmtTime(h.at)}</time>{h.text}</div>)}
          </div>
        </div>
        <button className="btn danger" style={{ alignSelf: 'flex-start' }} onClick={() => a.deleteTask(t.id)}><Trash2 size={16} />Удалить</button>
      </aside>
    </>
  )
}

export function PersonDrawer() {
  const id = useStore((s) => s.ui.personId)
  const p = useStore((s) => s.people.find((x) => x.id === id))
  const tasks = useStore((s) => s.tasks)
  const messages = useStore((s) => s.messages)
  const a = useStore()
  const [fact, setFact] = useState('')
  const [promise, setPromise] = useState('')
  const close = () => a.openPerson(null)
  useEsc(close)
  if (!p) return null
  const r = reliability(p.id, tasks)
  const active = tasks.filter((t) => t.assigneeId === p.id && t.status !== 'done').sort(sortTasks)
  const chat = messages.filter((m) => m.personId === p.id).sort((x, y) => x.at.localeCompare(y.at)).slice(-8)
  return (
    <>
      <div className="drawer-bg" onClick={close} />
      <aside className="drawer" role="dialog" aria-label="Карточка человека">
        <div className="sec-h">
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', minWidth: 0 }}>
            <Avatar p={p} lg />
            <div style={{ minWidth: 0 }}>
              <h3>{p.name}</h3>
              <div className="hint">{p.role || 'Без роли'} · {channelName(p.channel)}</div>
            </div>
          </div>
          <button className="icon-btn" onClick={close} aria-label="Закрыть"><X size={20} /></button>
        </div>
        <div className="card pad" style={{ background: 'var(--bg)', boxShadow: 'none' }}>
          <div className="sec-h"><span className="lbl">Индекс надёжности</span><b style={{ fontFamily: 'var(--display)', fontSize: 20 }}>{r.score === null ? '—' : r.score + '%'}</b></div>
          <div className="meter" style={{ margin: '10px 0 8px', background: '#dfe2ea' }}><i style={{ width: (r.score ?? 0) + '%', background: r.score !== null && r.score < 70 ? 'var(--bad)' : 'var(--ok)' }} /></div>
          <div className="hint">{r.score === null ? 'Пока мало данных: индекс появится после первых выполненных поручений.' : `В срок ${r.onTime} из ${r.done} выполненных, сейчас просрочено: ${r.overdueNow}, в работе: ${r.active}.`}</div>
        </div>
        <div className="fgrid">
          <div className="field"><label htmlFor="p-name">Имя</label><input id="p-name" className="inp" value={p.name} onChange={(e) => a.updatePerson(p.id, { name: e.target.value })} /></div>
          <div className="field"><label htmlFor="p-role">Роль</label><input id="p-role" className="inp" value={p.role} onChange={(e) => a.updatePerson(p.id, { role: e.target.value })} /></div>
          <div className="field">
            <label htmlFor="p-ch">Канал напоминаний</label>
            <select id="p-ch" className="inp" value={p.channel} onChange={(e) => a.updatePerson(p.id, { channel: e.target.value as Channel })}>
              <option value="whatsapp">WhatsApp</option><option value="telegram">Telegram</option><option value="app">Приложение</option><option value="email">Почта</option>
            </select>
          </div>
          <div className="field"><label htmlFor="p-ct">Контакт</label><input id="p-ct" className="inp" value={p.contact ?? ''} onChange={(e) => a.updatePerson(p.id, { contact: e.target.value })} /></div>
        </div>
        <div className="field">
          <label htmlFor="p-au">Самостоятельность ассистента с этим человеком</label>
          <select id="p-au" className="inp" value={p.autonomy} onChange={(e) => a.updatePerson(p.id, { autonomy: Number(e.target.value) as Autonomy })}>
            {AUTONOMY.map((x, i) => <option key={i} value={i}>{i} · {x}</option>)}
          </select>
        </div>
        <div className="sec">
          <span className="lbl">Поручения в работе ({active.length})</span>
          {active.length ? <div className="card list" style={{ boxShadow: 'none', border: '1px solid var(--line)' }}>{active.map((t) => <TaskRow key={t.id} t={t} showAssignee={false} />)}</div> : <div className="hint">Нет активных поручений.</div>}
        </div>
        <div className="sec">
          <span className="lbl">Вы обещали</span>
          {p.promises.map((x, i) => (
            <div key={i} className="sec-h"><span>{x}</span><button className="btn sm ghost" onClick={() => a.updatePerson(p.id, { promises: p.promises.filter((_, j) => j !== i) })}>Выполнил</button></div>
          ))}
          <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (promise.trim()) { a.updatePerson(p.id, { promises: [...p.promises, promise.trim()] }); setPromise('') } }}>
            <input className="inp" value={promise} onChange={(e) => setPromise(e.target.value)} placeholder="Что вы пообещали" aria-label="Новое обещание" /><button className="btn ghost">Добавить</button>
          </form>
        </div>
        <div className="sec">
          <span className="lbl">Память о человеке</span>
          {p.facts.map((x, i) => (
            <div key={i} className="sec-h"><span>{x}</span><button className="icon-btn" aria-label="Удалить факт" onClick={() => a.updatePerson(p.id, { facts: p.facts.filter((_, j) => j !== i) })}><X size={16} /></button></div>
          ))}
          <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (fact.trim()) { a.updatePerson(p.id, { facts: [...p.facts, fact.trim()] }); setFact('') } }}>
            <input className="inp" value={fact} onChange={(e) => setFact(e.target.value)} placeholder="Например: не звонить до 10 утра" aria-label="Новый факт" /><button className="btn ghost">Запомнить</button>
          </form>
        </div>
        <div className="sec">
          <span className="lbl">Переписка ассистента</span>
          {chat.length ? (
            <div className="chat">
              {chat.map((m) => <div key={m.id} className={'bubble' + (m.from !== 'them' ? ' as' : '')}>{m.text}<small>{m.from === 'them' ? p.name.split(' ')[0] : 'Ассистент'} · {fmtDue(m.at)} {fmtTime(m.at)}</small></div>)}
            </div>
          ) : <div className="hint">Сообщений пока нет.</div>}
        </div>
      </aside>
    </>
  )
}
