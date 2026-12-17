// Каркас приложения под телефон: экран, внизу панель «Дела · большая кнопка · Люди».
// Большая кнопка открывает лист нового дела и сразу слушает голос. Всё второстепенное — в меню под кружком владельца.

import { Home as HomeIcon, Mic, Send, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { outboxOf } from './core/channels'
import { freshFlags, notify } from './core/notify'
import { placeVersion, subscribePlace, syncPlaces } from './core/place'
import { buildRings } from './core/rings'
import { initials } from './lib/format'
import { newerData } from './lib/storage'
import { useStore, type Tab } from './store'
import { Bar } from './ui/Bar'
import { Flow } from './ui/Flow'
import { Memory, MemoSheet } from './ui/Memory'
import { More, MORE } from './ui/More'
import { Onboarding, takeStartVoice } from './ui/Onboarding'
import { KeySetup, keySkipped, setKeySkipped } from './ui/KeySetup'
import { cameFromOpenrouter } from './ai/brain/autokey'
import { prepareDue } from './ai/brain/enhance'
import { allKeys, useCloud } from './ai/brain/cloud'
import { People, PersonSheet } from './ui/People'
import { Project, Projects } from './ui/Projects'
import { TaskSheet } from './ui/TaskSheet'
import { DealChat } from './ui/DealChat'
import { Home } from './ui/Home'
import { useNow } from './ui/kit'

import { usePlanLabel } from './ui/Plans'
import { pendingInvite, useServer } from './core/server'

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
  // Без ключа ИИ ассистент почти ничего не понимает: встречаем экраном подключения, пока человек не подключит или не отложит
  const keys = useCloud((s) => allKeys(s).length)
  // Пришёл по приглашению исполнителем: сначала его поручения, а не экран ключа ИИ и не оплата
  const invited = useStore((s) => s.tasks.some((t) => t.share?.role === 'assignee')) || !!pendingInvite()
  const account = useServer((st) => st.account)
  const [setup, setSetup] = useState(() => (!keys && !keySkipped() && !invited) || cameFromOpenrouter)
  const [compose, setCompose] = useState<null | 'voice' | 'hold' | 'text'>(null)
  const closeCompose = useCallback(() => setCompose(null), [])
  // Только что познакомились по «Нажмите и скажите»: сразу запись (после экрана ключа, если он есть)
  useEffect(() => { if (onboarded) { const m = takeStartVoice(); if (m) setCompose(m) } }, [onboarded])
  // Текст подставили из другого места (пример, «поручить») — открываем лист нового дела с ним
  useEffect(() => { if (ui.prefill !== null) setCompose('text') }, [ui.prefill])
  // Открылся разбор плана: окно ввода закрыто, чтобы после «Запустить» или «Назад» микрофон сам не включился
  useEffect(() => { if (ui.flow) setCompose(null) }, [ui.flow])
  useEffect(() => {
    // «/» на компьютере открывает новое дело
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key !== '/' || e.metaKey || e.ctrlKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return
      e.preventDefault()
      setCompose('text')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const menuRef = useRef<HTMLDivElement>(null)

  // Напоминания у места: следим за положением, только пока есть дело с отмеченным местом
  const placeV = useSyncExternalStore(subscribePlace, placeVersion)
  useEffect(() => { syncPlaces(data.settings.places, data.tasks) }, [data.settings.places, data.tasks])
  const rings = useMemo(() => buildRings(data, now), [data.tasks, data.people, data.memos, data.goals, data.messages, now, placeV]) // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = rings.filter((r) => r.flag !== 'none').length
  // Новый знак в кольце — повод для оповещения, если владелец их включил
  useEffect(() => {
    // Оповещаем только о том, что горит: решение со сроком меньше 3 часов или горящий срок. Остальное ждёт открытия приложения.
    const soon = (r: (typeof rings)[number]) => !!r.hot || (r.flag === 'you' && !!r.due && new Date(r.due).getTime() - Date.now() < 3 * 3600e3)
    const fresh = freshFlags(rings).filter(soon)
    if (data.settings.notify) fresh.slice(0, 3).forEach(notify)
  }, [rings, data.settings.notify])
  const inbox = data.inbox.filter((i) => !i.processed).length
  const planLabel = usePlanLabel()
  const outbox = useMemo(() => outboxOf(data.messages, data.people, now).length, [data.messages, data.people, now])
  const sheet = task ?? person ?? memo
  const layer = ui.flow ? 'flow' : ui.more && ui.more !== 'menu' ? 'more' : goal ? 'goal' : null
  useBackButton((sheet ? 1 : 0) + (layer ? 1 : 0))

  // Фоновая работа ассистента: отложенные сообщения, напоминания, шаги плана, до которых дошла очередь
  useEffect(() => {
    const beat = () => { a().tick(); void a().pollBot(); prepareDue() }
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
  if (setup) return <KeySetup onDone={() => setSetup(false)} />

  return (
    <div className="app">

      {!account && pendingInvite()?.from && !ui.flow && (
        <button className="keybar" onClick={() => a().openMore('settings')}>
          <b>Вас пригласил @{pendingInvite()!.from}.</b> Придумайте ник, и вы на связи →
        </button>
      )}
      {!keys && !ui.flow && !invited && (
        <button className="keybar" onClick={() => { setKeySkipped(false); setSetup(true) }}>
          <b>Ассистент работает без ИИ.</b> Подключите бесплатный ключ за минуту →
        </button>
      )}
      <main className={`main ${ui.flow ? 'nobar' : ''}`}>
        {ui.flow ? <Flow key={ui.flow.raw + ui.flow.archetype + (ui.flow.fromTaskId ?? '')} seed={ui.flow} />
          : ui.more && ui.more !== 'menu' ? <More view={ui.more} />
          : goal ? <Project key={goal.id} goal={goal} />
          : ui.tab === 'today' ? <Home />
          : ui.tab === 'projects' ? <Projects />
          : ui.tab === 'people' ? <People />
          : <Memory />}
      </main>

      {!ui.flow && (
        <nav className="nav" aria-label="Разделы">
          <button className={`nv ${ui.tab === 'today' && !layer ? 'on' : ''}`} aria-current={ui.tab === 'today' && !layer ? 'page' : undefined} onClick={() => { a().setTab('today') }} aria-label="Дела">
            <HomeIcon size={26} strokeWidth={ui.tab === 'today' && !layer ? 2.6 : 2} />
            {waiting > 0 && (ui.tab !== 'today' || !!layer) && <b aria-label={`Дел со знаком: ${waiting}`} />}
          </button>
          <button className={`nv ${ui.tab === 'people' && !layer ? 'on' : ''}`} aria-current={ui.tab === 'people' && !layer ? 'page' : undefined} onClick={() => { a().setTab('people') }} aria-label="Люди">
            <Users size={25} strokeWidth={2.1} />
          </button>
          <button className="big-mic" style={{ touchAction: 'none' }} onPointerDown={(e) => { if (e.button === 0) setCompose((c) => c ?? 'hold') }} onClick={() => setCompose((c) => c ?? 'voice')} aria-label="Новое дело: сказать голосом или написать"><Mic size={26} strokeWidth={2.2} /></button>
          <button className={`nv ${ui.more === 'outbox' ? 'on' : ''}`} onClick={() => a().openMore('outbox')} aria-label={`Сообщения${outbox ? `: готово к отправке ${outbox}` : ''}`}>
            <Send size={24} strokeWidth={2.1} />
            {outbox > 0 && <b />}
          </button>
          <div className="me-wrap" ref={menuRef}>
            <button className={`nv me ${menu ? 'on' : ''}`} onClick={() => setMenu((v) => !v)} aria-label="Я: проекты, память о сроках, календарь, деньги, настройки" aria-expanded={menu}>
              <span className="me-av">{userName.trim() ? initials(userName) : 'Я'}</span>
              {inbox > 0 && <b />}
            </button>
            {menu && (
              <div className="menu" role="menu">
                {EXTRA.map(([id, label]) => <button key={id} role="menuitem" onClick={() => { setMenu(false); a().setTab(id) }}>{label}</button>)}
                {MORE.map(([id, label]) => (
                  <button key={id} role="menuitem" onClick={() => { setMenu(false); a().openMore(id) }}>
                    {label}
                    {id === 'inbox' && inbox > 0 && <span>{inbox}</span>}
                    {id === 'outbox' && outbox > 0 && <span>{outbox}</span>}
                    {id === 'plans' && <small className="muted" style={{ marginLeft: 8, fontWeight: 400 }}>{planLabel}</small>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </nav>
      )}
      {compose && !ui.flow && <Bar voice={compose === 'voice' || compose === 'hold'} held={compose === 'hold'} onClose={closeCompose} />}
      {task ? <TaskSheet key={task.id} task={task} /> : person ? <PersonSheet key={person.id} person={person} /> : memo ? <MemoSheet key={memo.id} memo={memo} /> : null}
      {ui.chatTaskId && <DealChat key={ui.chatTaskId} taskId={ui.chatTaskId} />}
      {ui.toast && (
        <div className="toast" role="status">
          <span>{ui.toast.text}</span>
          {ui.toast.action && <button onClick={() => { const t = ui.toast!; useStore.setState((s) => ({ ui: { ...s.ui, toast: null } })); t.action!.run() }}>{ui.toast.action.label}</button>}
        </div>
      )}
    </div>
  )
}
