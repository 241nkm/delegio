// Каркас приложения: шапка с четырьмя вкладками, экран, строка ассистента внизу.
// Всё второстепенное (все дела, календарь, деньги, настройки) спрятано в меню под кружком владельца.

import { useEffect, useMemo, useRef, useState } from 'react'
import { outboxOf } from './core/channels'
import { freshFlags, notify } from './core/notify'
import { buildRings } from './core/rings'
import { initials } from './lib/format'
import { newerData } from './lib/storage'
import { useStore, type Tab } from './store'
import { Bar } from './ui/Bar'
import { Flow } from './ui/Flow'
import { Memory, MemoSheet } from './ui/Memory'
import { More, MORE } from './ui/More'
import { Onboarding } from './ui/Onboarding'
import { People, PersonSheet } from './ui/People'
import { Project, Projects } from './ui/Projects'
import { TaskSheet } from './ui/TaskSheet'
import { Home } from './ui/Home'
import { useNow } from './ui/kit'

const TABS: [Tab, string][] = [['today', 'Дела'], ['people', 'Люди']]
// Всё остальное живёт в меню, чтобы на экране оставались только кольца
const EXTRA: [Tab, string][] = [['projects', 'Проекты'], ['memory', 'Память о сроках']]

/** Кнопка «назад» в браузере и на телефоне закрывает верхний слой, а не уводит со страницы. */
function useBackButton(depth: number) {
  const prev = useRef(0)
  const skip = useRef(false)
  const fromPop = useRef(false)
  useEffect(() => {
    const onPop = () => {
      if (skip.current) { skip.current = false; return }
      const s = useStore.getState()
      const u = s.ui
      fromPop.current = true
      if (u.taskId) s.openTask(null)
      else if (u.personId) s.openPerson(null)
      else if (u.memoId) s.openMemo(null)
      else if (u.flow) s.closeFlow()
      else if (u.goalId) s.openGoal(null)
      else if (u.more) s.openMore(null)
      else fromPop.current = false
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    const was = prev.current
    prev.current = depth
    if (depth > was) {
      for (let i = was; i < depth; i++) history.pushState({ layer: i + 1 }, '')
    } else if (depth < was && !fromPop.current) {
      skip.current = true
      history.go(depth - was)
    }
    fromPop.current = false
  }, [depth])
}

export default function App() {
  const now = useNow()
  const ui = useStore((s) => s.ui)
  const onboarded = useStore((s) => s.settings.onboarded)
  const userName = useStore((s) => s.settings.userName)
  const goal = useStore((s) => s.goals.find((g) => g.id === s.ui.goalId))
  const task = useStore((s) => s.tasks.find((t) => t.id === s.ui.taskId))
  const person = useStore((s) => s.people.find((p) => p.id === s.ui.personId))
  const memo = useStore((s) => s.memos.find((m) => m.id === s.ui.memoId))
  const data = useStore()
  const a = useStore.getState
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const rings = useMemo(() => buildRings(data, now), [data.tasks, data.people, data.memos, data.goals, data.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = rings.filter((r) => r.flag !== 'none').length
  // Новый знак в кольце — повод для оповещения, если владелец их включил
  useEffect(() => {
    const fresh = freshFlags(rings)
    if (data.settings.notify) fresh.slice(0, 3).forEach(notify)
  }, [rings, data.settings.notify])
  const inbox = data.inbox.filter((i) => !i.processed).length
  const outbox = useMemo(() => outboxOf(data.messages, data.people, now).length, [data.messages, data.people, now])
  const sheet = task ?? person ?? memo
  const layer = ui.flow ? 'flow' : ui.more && ui.more !== 'menu' ? 'more' : goal ? 'goal' : null
  useBackButton((sheet ? 1 : 0) + (layer ? 1 : 0))

  // Фоновая работа ассистента: отложенные сообщения, напоминания, шаги плана, до которых дошла очередь
  useEffect(() => {
    const beat = () => { a().tick(); void a().pollBot() }
    beat()
    const id = setInterval(beat, 5000)
    return () => clearInterval(id)
  }, [a])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [ui.tab, layer, ui.more, ui.goalId])
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [menu])

  if (newerData)
    return (
      <main className="onb">
        <div className="brand"><i />Delegio</div>
        <h1>Обновите страницу</h1>
        <p className="lead" style={{ marginTop: 0 }}>Ваши записи сохранены более новой версией приложения, а эта вкладка открыта в прежней. Обновите страницу: так записи не повредятся.</p>
        <div><button className="btn dark big" onClick={() => location.reload()}>Обновить</button></div>
      </main>
    )
  if (!onboarded) return <Onboarding />

  return (
    <div className="app">
      <header className="top">
        <button className="brand" onClick={() => a().setTab('today')} aria-label="Delegio: на главный экран"><i />Delegio</button>
        <nav className="tabs" aria-label="Разделы">
          {TABS.map(([id, label]) => (
            <button key={id} className={`tab ${ui.tab === id && !layer ? 'on' : ''}`} aria-current={ui.tab === id && !layer ? 'page' : undefined} onClick={() => a().setTab(id)}>
              {label}
              {id === 'today' && waiting > 0 && (ui.tab !== 'today' || !!layer) && <b aria-label={`Дел со знаком: ${waiting}`} />}
            </button>
          ))}
        </nav>
        <div className="me-wrap" ref={menuRef}>
          <button className="me" onClick={() => setMenu((v) => !v)} aria-label="Меню: проекты, память о сроках, календарь, деньги, настройки" aria-expanded={menu}>{userName.trim() ? initials(userName) : 'Я'}</button>
          {menu && (
            <div className="menu" role="menu">
              {EXTRA.map(([id, label]) => <button key={id} role="menuitem" onClick={() => { setMenu(false); a().setTab(id) }}>{label}</button>)}
              {MORE.map(([id, label]) => (
                <button key={id} role="menuitem" onClick={() => { setMenu(false); a().openMore(id) }}>
                  {label}
                  {id === 'inbox' && inbox > 0 && <span>{inbox}</span>}
                  {id === 'outbox' && outbox > 0 && <span>{outbox}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <main className={`main ${ui.flow ? 'nobar' : ''}`}>
        {ui.flow ? <Flow key={ui.flow.raw + ui.flow.archetype + (ui.flow.fromTaskId ?? '')} seed={ui.flow} />
          : ui.more && ui.more !== 'menu' ? <More view={ui.more} />
          : goal ? <Project key={goal.id} goal={goal} />
          : ui.tab === 'today' ? <Home />
          : ui.tab === 'projects' ? <Projects />
          : ui.tab === 'people' ? <People />
          : <Memory />}
      </main>

      {!ui.flow && <Bar />}
      {task ? <TaskSheet key={task.id} task={task} /> : person ? <PersonSheet key={person.id} person={person} /> : memo ? <MemoSheet key={memo.id} memo={memo} /> : null}
      {ui.toast && (
        <div className={`toast ${ui.flow || sheet ? '' : 'above'}`} role="status">
          <span>{ui.toast.text}</span>
          {ui.toast.action && <button onClick={() => { const t = ui.toast!; useStore.setState((s) => ({ ui: { ...s.ui, toast: null } })); t.action!.run() }}>{ui.toast.action.label}</button>}
        </div>
      )}
    </div>
  )
}
