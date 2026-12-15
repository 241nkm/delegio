// Главный экран «Дела» для телефона: кольцо дня, затем список строк с кольцами по важности.
// Без знака — идёт своим чередом. Жёлтый треугольник — застряло у исполнителя. Синяя ладонь — нужен ваш ход.
// Нажатие открывает решение. Свайп вправо — готово, влево — напомнить исполнителю.

import { Bell, Check, ChevronDown, X } from 'lucide-react'
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { buildFeed, type FeedAction, type FeedCard } from '../core/feed'
import { canNotify, notifyState } from '../core/notify'
import { buildRings, doneToday, type RingInfo } from '../core/rings'
import { plural } from '../lib/format'
import { useStore } from '../store'
import { Tag, TaskRing, useNow } from './kit'
import { InstallCard } from './Install'

const WEEKDAY = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
const SWIPE = 84

function buzz() {
  try { navigator.vibrate?.(12) } catch { /* вибрации может не быть */ }
}

/** Одна строка с кольцом. Свайп работает только для дел: вправо — готово, влево — напомнить исполнителю. */
function Row({ r, onOpen }: { r: RingInfo; onOpen: (r: RingInfo) => void }) {
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; y: number; id: number; lock: 'x' | 'y' | null } | null>(null)
  const moved = useRef(false)
  const task = useStore((s) => (r.taskId ? s.tasks.find((t) => t.id === r.taskId) : undefined))
  const canDone = !!task && task.status !== 'done' && r.kind === 'task'
  const canRemind = !!task?.assigneeId && task.status !== 'done' && r.kind === 'task'
  const state = r.pct >= 100 ? 'готово' : r.flag === 'you' ? 'нужен ваш ход' : r.flag === 'stuck' ? 'застряло' : `идёт, ${r.pct}%`

  const down = (e: RPointerEvent) => {
    if (!canDone && !canRemind) return
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, lock: null }
    moved.current = false
  }
  const move = (e: RPointerEvent) => {
    const s = start.current
    if (!s || s.id !== e.pointerId) return
    const x = e.clientX - s.x
    const y = e.clientY - s.y
    if (!s.lock) {
      if (Math.abs(x) < 8 && Math.abs(y) < 8) return
      s.lock = Math.abs(x) > Math.abs(y) ? 'x' : 'y'
      if (s.lock === 'x') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    }
    if (s.lock !== 'x') return
    moved.current = true
    const lim = (v: number) => Math.max(-120, Math.min(120, v))
    setDx(lim(x > 0 ? (canDone ? x : x / 4) : canRemind ? x : x / 4))
  }
  const up = () => {
    const s = start.current
    start.current = null
    if (!s || s.lock !== 'x') { setDx(0); return }
    const a = useStore.getState()
    if (dx > SWIPE && canDone && task) {
      buzz()
      a.setStatus(task.id, 'done')
      a.say(`Готово: ${task.title}`)
    } else if (dx < -SWIPE && canRemind && task) {
      buzz()
      a.remind(task.id)
    }
    setDx(0)
  }

  return (
    <div className="srow">
      {dx > 0 && <span className="swipe-bg done" aria-hidden="true"><Check size={22} strokeWidth={2.6} /> Готово</span>}
      {dx < 0 && <span className="swipe-bg remind" aria-hidden="true">Напомнить <Bell size={20} /></span>}
      <button
        className={`rrow f-${r.flag}`}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClick={() => { if (!moved.current) onOpen(r) }}
        aria-label={`${r.title}: ${state}${r.why ? '. ' + r.why : ''}. ${r.sub}`}
      >
        <TaskRing pct={r.pct} flag={r.flag} size={46} />
        <span className="rr-t">
          <span className="rt">{r.title}</span>
          <span className={`rw ${r.why ? 'why' : ''}`}>{r.why || r.sub}</span>
        </span>
      </button>
    </div>
  )
}

function DayRing({ pct }: { pct: number }) {
  const r = 32
  return (
    <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true" className="dayring">
      <circle cx="38" cy="38" r={r} fill="none" stroke="var(--line)" strokeWidth="9" />
      {pct > 0 && <circle cx="38" cy="38" r={r} fill="none" stroke="var(--ok)" strokeWidth="9" strokeLinecap="round" pathLength={100} strokeDasharray={`${Math.min(pct, 99.9)} 100`} transform="rotate(-90 38 38)" />}
      <text x="38" y="44" textAnchor="middle" fontSize="17" fontWeight="700" fill="var(--ink)">{pct}%</text>
    </svg>
  )
}

export function Home() {
  const now = useNow()
  const s = useStore()
  const [showDone, setShowDone] = useState(false)
  const [asked, setAsked] = useState(false)

  const all = useMemo(() => buildRings(s, now), [s.tasks, s.goals, s.people, s.messages, s.memos, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = useMemo(() => doneToday(s, now), [s.tasks, s.people, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  // Редкие сообщения не про дела: обновление, просьба человека не писать, входящее без дела
  const extra = useMemo(() => buildFeed(s, now).filter((c) => /^(update$|note:|inbox:)/.test(c.id)), [s.tasks, s.people, s.memos, s.notices, s.inbox, s.hidden, s.settings, s.goals, s.events, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps

  const you = all.filter((r) => r.flag === 'you')
  const stuck = all.filter((r) => r.flag === 'stuck')
  const fine = all.filter((r) => r.flag === 'none')
  const count = all.length + done.length
  const dayPct = count ? Math.round((all.reduce((a, r) => a + r.pct, 0) + done.length * 100) / count) : 0

  const open = (r: RingInfo) => {
    if (r.memoId) s.openMemo(r.memoId)
    else if (r.goalId && (r.flag === 'none' || !r.taskId)) s.openGoal(r.goalId)
    else if (r.taskId) s.openTask(r.taskId)
  }
  const run = (_c: FeedCard, a: FeedAction) => {
    const res = a.run(useStore.getState())
    if (typeof res === 'string') useStore.getState().say(res)
  }

  const head = !all.length
    ? (done.length ? 'На сегодня всё сделано' : 'Пока дел нет')
    : you.length ? `${you.length} ${plural(you.length, ['дело ждёт', 'дела ждут', 'дел ждут'])} вас`
    : stuck.length ? 'От вас ничего не нужно'
    : 'Всё идёт само. От вас ничего не нужно'
  const sub = !all.length
    ? 'Нажмите большую кнопку внизу и скажите первое дело: что, кому и когда.'
    : [stuck.length ? `${stuck.length} ${plural(stuck.length, ['застряло', 'застряли', 'застряли'])}` : '',
       `${fine.length ? `${stuck.length ? 'остальные' : 'Остальные'} ${fine.length} в порядке` : ''}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())

  const askNotify = canNotify() && notifyState() === 'default' && !s.settings.notify && !asked && all.length > 0
  const group = (title: string, cls: string, list: RingInfo[]) =>
    list.length > 0 && (
      <section aria-label={title} className="rgroup">
        <h2 className={`sec-h up ${cls}`}>{title} · {list.length}</h2>
        <div className="rlist">{list.map((r) => <Row key={r.id} r={r} onOpen={open} />)}</div>
      </section>
    )

  return (
    <div className="screen">
      <div>
        <div className="date">{WEEKDAY.format(now).replace(/^./, (c) => c.toUpperCase())}</div>
        <h1 className="hello">Дела</h1>
      </div>

      <div className="daycard">
        <DayRing pct={dayPct} />
        <div className="grow">
          <div className="dh">{head}</div>
          {sub && <div className="ds">{sub}</div>}
        </div>
      </div>

      <InstallCard />

      {askNotify && (
        <div className="note row" style={{ gap: 10 }}>
          <span style={{ flex: '1 1 200px' }}>Могу оповещать, когда в каком-то кольце появится знак или подойдёт время дела.</span>
          <button className="btn dark" onClick={async () => { setAsked(true); const res = await Notification.requestPermission(); s.setSettings({ notify: res === 'granted' }); if (res === 'granted') s.say('Оповещения включены') }}>Включить</button>
          <button className="icon-btn" aria-label="Не сейчас" onClick={() => setAsked(true)}><X size={18} /></button>
        </div>
      )}

      {group('Ваш ход', 'h-you', you)}
      {group('Застряло', 'h-stuck', stuck)}
      {group('Идёт своим чередом', '', fine)}

      {extra.length > 0 && (
        <div className="stack">
          {extra.map((c) => (
            <div className="card dec in" key={c.id}>
              <div className="txt">
                <div className="head"><Tag tone={c.tone}>{c.tag}</Tag><span className="ttl">{c.title}</span></div>
                {c.body && <div className="body">{c.body}</div>}
              </div>
              <div className="acts">{c.actions.map((a) => <button key={a.label} className={`btn ${a.primary ? 'dark' : 'line'}`} onClick={() => run(c, a)}>{a.label}</button>)}</div>
            </div>
          ))}
        </div>
      )}

      {done.length > 0 && (
        <section aria-label="Сделано сегодня" className="rgroup">
          <button className="later-head" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            <span className="sec-h up h-done">Готово сегодня · {done.length}</span>
            <ChevronDown size={18} style={{ transform: showDone ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: '0 0 auto' }} />
          </button>
          {showDone && <div className="rlist">{done.map((r) => <Row key={r.id} r={r} onOpen={open} />)}</div>}
        </section>
      )}

      {all.length > 0 && <p className="tiny muted hint">Нажмите на кольцо со знаком, чтобы решить. Свайп вправо — готово, влево — напомнить исполнителю.</p>}
    </div>
  )
}
