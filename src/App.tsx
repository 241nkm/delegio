import { BarChart3, CalendarDays, Inbox as InboxIcon, ListChecks, Menu, Settings as Cog, Sun, Target, Users, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CommandBar } from './components/CommandBar'
import { PersonDrawer, TaskDrawer } from './components/Drawers'
import { useStore } from './store'
import { Inbox, People, Tasks } from './views/Lists'
import { Calendar, Goals, Money, Summary } from './views/Numbers'
import { Settings } from './views/Settings'
import { Today } from './views/Today'

const NAV = [
  { id: 'today', label: 'Сегодня', icon: Sun, view: Today },
  { id: 'tasks', label: 'Дела', icon: ListChecks, view: Tasks },
  { id: 'people', label: 'Люди', icon: Users, view: People },
  { id: 'calendar', label: 'Календарь', icon: CalendarDays, view: Calendar },
  { id: 'money', label: 'Деньги', icon: Wallet, view: Money },
  { id: 'goals', label: 'Цели', icon: Target, view: Goals },
  { id: 'summary', label: 'Итоги', icon: BarChart3, view: Summary },
  { id: 'inbox', label: 'Входящие', icon: InboxIcon, view: Inbox },
  { id: 'settings', label: 'Настройки', icon: Cog, view: Settings },
]

function Onboarding() {
  const s = useStore()
  const [name, setName] = useState(s.settings.userName)
  const start = (demo: boolean) => {
    if (!demo) s.clearAll()
    s.setSettings({ userName: name.trim(), onboarded: true })
  }
  return (
    <div className="modal">
      <div className="sec" style={{ gap: 16 }}>
        <div className="brand" style={{ padding: 0 }}><i />Delegio</div>
        <h1>Ассистент, который ведёт ваши дела</h1>
        <div className="sub" style={{ marginTop: 0 }}>
          Говорите или пишите одной фразой: «Поручи Ивану отправить КП до пятницы», «Потратил 3500 на такси», «Цель: запустить сайт к лету». Ассистент сам поймёт, что это, и доведёт до результата.
        </div>
        <div className="field"><label htmlFor="o-n">Как к вам обращаться</label><input id="o-n" className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ваше имя" autoComplete="given-name" /></div>
        <div className="row-btns" style={{ marginTop: 0 }}>
          <button className="btn" onClick={() => start(true)}>Посмотреть на примере</button>
          <button className="btn ghost" onClick={() => start(false)}>Начать с чистого листа</button>
        </div>
        <div className="hint">Это ранняя версия: мессенджеры, почта и ИИ-модель пока работают в демо-режиме, данные хранятся только в этом браузере.</div>
      </div>
    </div>
  )
}

export default function App() {
  const view = useStore((s) => s.ui.view)
  const face = useStore((s) => s.ui.face)
  const toast = useStore((s) => s.ui.toast)
  const onboarded = useStore((s) => s.settings.onboarded)
  const go = useStore((s) => s.go)
  const setFace = useStore((s) => s.setFace)
  const decisions = useStore((s) => s.tasks.filter((t) => t.face === s.ui.face && t.status !== 'done' && t.needsDecision).length)
  const inbox = useStore((s) => s.inbox.filter((x) => !x.processed).length)
  const cnt: Record<string, number> = { today: decisions, inbox }
  const [more, setMore] = useState(false)
  const inMore = NAV.slice(3).some((n) => n.id === view)

  useEffect(() => {
    const fromHash = () => { const h = location.hash.slice(1); if (NAV.some((n) => n.id === h) && h !== useStore.getState().ui.view) go(h) }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [go])
  useEffect(() => { if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view); window.scrollTo(0, 0) }, [view])

  const View = (NAV.find((n) => n.id === view) ?? NAV[0]).view
  return (
    <div className="shell">
      <nav className="side" aria-label="Разделы">
        <div className="brand"><i />Delegio</div>
        {NAV.slice(0, 8).map((n) => (
          <button key={n.id} className={'nav' + (view === n.id ? ' on' : '')} onClick={() => go(n.id)} aria-current={view === n.id ? 'page' : undefined}>
            <n.icon size={19} aria-hidden="true" />{n.label}{cnt[n.id] > 0 && <span className="cnt">{cnt[n.id]}</span>}
          </button>
        ))}
        <div className="sp" />
        <button className={'nav' + (view === 'settings' ? ' on' : '')} onClick={() => go('settings')}><Cog size={19} aria-hidden="true" />Настройки</button>
      </nav>
      <main className="main">
        <div className="top">
          <div className="seg" role="group" aria-label="Пространство">
            <button className={face === 'work' ? 'on' : ''} onClick={() => setFace('work')}>Работа</button>
            <button className={face === 'home' ? 'on' : ''} onClick={() => setFace('home')}>Дом</button>
          </div>
          <CommandBar />
        </div>
        <View />
      </main>
      {more && (
        <>
          <div className="drawer-bg" style={{ zIndex: 34 }} onClick={() => setMore(false)} />
          <div className="sheet" role="menu">
            {NAV.slice(3).map((n) => (
              <button key={n.id} role="menuitem" className={'nav' + (view === n.id ? ' on' : '')} onClick={() => { go(n.id); setMore(false) }}>
                <n.icon size={19} aria-hidden="true" />{n.label}{cnt[n.id] > 0 && <span className="cnt">{cnt[n.id]}</span>}
              </button>
            ))}
          </div>
        </>
      )}
      <nav className="tabs" aria-label="Разделы">
        {NAV.slice(0, 3).map((n) => (
          <button key={n.id} className={view === n.id && !more ? 'on' : ''} onClick={() => { go(n.id); setMore(false) }}><n.icon size={22} aria-hidden="true" />{n.label}</button>
        ))}
        <button className={more || inMore ? 'on' : ''} onClick={() => setMore(!more)} aria-expanded={more}><Menu size={22} aria-hidden="true" />Ещё</button>
      </nav>
      <TaskDrawer />
      <PersonDrawer />
      {toast && <div className="toast" role="status">{toast}</div>}
      {!onboarded && <Onboarding />}
    </div>
  )
}
