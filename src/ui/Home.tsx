// Главный экран «Дела» для телефона: кольцо дня и «одна линия» — дела и проекты на одной оси времени.
// Проект раскрывается прямо на линии в ветку шагов; у каждого шага кружок исполнителя: нажал — поручил.
// Без знака — идёт своим чередом. Жёлтый треугольник — застряло у исполнителя. Синяя ладонь — нужен ваш ход.
// Свайп вправо — готово, влево — напомнить исполнителю. Аватар над линией — «что сейчас на этом человеке».

import { Bell, Check, ChevronDown, Plus, X } from 'lucide-react'
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { buildFeed, type FeedAction, type FeedCard } from '../core/feed'
import { canNotify, notifyState } from '../core/notify'
import { buildLine, busyPeople, personLine, type LineItem } from '../core/line'
import { doneToday, type RingInfo } from '../core/rings'
import { resultsOf } from '../core/results'
import { firstName, initials, plural } from '../lib/format'
import { useStore } from '../store'
import { Tag, TaskRing, useNow } from './kit'
import { AssignSlot } from './Assign'
import { PlanNudge } from './Plans'
import { InstallCard } from './Install'

const WEEKDAY = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
const SWIPE = 84

function buzz() {
  try { navigator.vibrate?.(12) } catch { /* вибрации может не быть */ }
}

/** Одна строка с кольцом. Свайп работает только для дел: вправо — готово, влево — напомнить исполнителю. */
function Row({ r, onOpen, slot, size = 46, cls = '' }: { r: RingInfo; onOpen: (r: RingInfo) => void; slot?: ReactNode; size?: number; cls?: string }) {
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
    <div className={`srow ${cls}`}>
      {dx > 0 && <span className="swipe-bg done" aria-hidden="true"><Check size={22} strokeWidth={2.6} /> Готово</span>}
      {dx < 0 && <span className="swipe-bg remind" aria-hidden="true">Напомнить <Bell size={20} /></span>}
      <button
        className={`rrow f-${r.flag}`}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClick={() => { if (!moved.current) onOpen(r) }}
        aria-label={`${r.title}: ${state}${r.why ? '. ' + r.why : ''}. ${r.sub}`}
      >
        <TaskRing pct={r.pct} flag={r.flag} size={size} />
        <span className="rr-t">
          <span className="rt">{task?.priority === 1 && task.status !== 'done' && <span className="imp-mark" aria-label="Важное">!</span>}{r.title}</span>
          <span className={`rw ${r.why ? 'why' : ''}`}>{r.why || r.sub}</span>
        </span>
      </button>
      {slot}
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

/** Ветка проекта: шаги по этапам, кружок исполнителя у каждого шага и «+ шаг» в конце. */
function Branch({ item, all, onOpen }: { item: LineItem; all: boolean; onOpen: (r: RingInfo) => void }) {
  const steps = all ? item.steps ?? [] : item.urgent ?? []
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const goal = useStore((s) => s.goals.find((g) => g.id === item.ring.goalId))
  if (!goal || (!all && !steps.length)) return null
  const add = () => {
    const title = text.trim()
    if (!title) return
    const a = useStore.getState()
    const last = item.steps?.[item.steps.length - 1]?.task
    a.addTask({ title, goalId: goal.id, spaceId: goal.spaceId, phase: last?.phase ?? goal.phases?.[goal.phases.length - 1], source: 'manual' })
    setText('')
    a.say(`Шаг добавлен в «${goal.title}». Нажмите на кружок справа, чтобы поручить`)
  }
  return (
    <div className={`branch ${all ? 'open' : 'peek'}`}>
      {steps.map((s) => (
        <div key={s.task.id}>
          {all && s.phase && <div className="bphase">{s.phase}</div>}
          <Row r={s.ring} onOpen={onOpen} size={34} cls={`lstep has-slot ${s.task.status === 'done' ? 'is-done' : ''}`} slot={<AssignSlot task={s.task} />} />
        </div>
      ))}
      {all && (adding ? (
        <form className="badd" onSubmit={(e) => { e.preventDefault(); add() }}>
          <input className="inp" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Новый шаг: «заказать вывеску»" aria-label="Новый шаг проекта" enterKeyHint="done" onBlur={() => { if (!text.trim()) setAdding(false) }} />
          <button className="btn dark" type="submit" disabled={!text.trim()}>Добавить</button>
        </form>
      ) : (
        <button className="badd-btn" onClick={() => setAdding(true)}><Plus size={16} /> Шаг в этот проект</button>
      ))}
    </div>
  )
}

export function Home() {
  const now = useNow()
  const s = useStore()
  const [showDone, setShowDone] = useState(false)
  const [asked, setAsked] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [who, setWho] = useState<string | null>(null)
  const [sphere, setSphere] = useState<string | null>(null)

  const fullLine = useMemo(() => buildLine(s, now), [s.tasks, s.goals, s.people, s.messages, s.memos, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const res = useMemo(() => resultsOf(s, now), [s.tasks, s.spaces, now]) // eslint-disable-line react-hooks/exhaustive-deps
  // Фильтр по сфере: дело — по своему пространству, проект — по пространству цели
  const spaceOfRing = (r: RingInfo) => r.taskId ? s.tasks.find((t) => t.id === r.taskId)?.spaceId : r.goalId ? s.goals.find((g) => g.id === r.goalId)?.spaceId : undefined
  const line = sphere ? fullLine.map((sec) => ({ ...sec, items: sec.items.filter((it) => spaceOfRing(it.ring) === sphere) })).filter((sec) => sec.items.length) : fullLine
  const done = useMemo(() => doneToday(s, now), [s.tasks, s.people, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const busy = useMemo(() => busyPeople(s), [s.tasks, s.people]) // eslint-disable-line react-hooks/exhaustive-deps
  const theirs = useMemo(() => (who ? personLine(who, s, now) : []), [who, s.tasks, s.goals, s.people, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  // Редкие сообщения не про дела: обновление, просьба человека не писать, входящее без дела
  const extra = useMemo(() => buildFeed(s, now).filter((c) => /^(update$|note:|inbox:)/.test(c.id)), [s.tasks, s.people, s.memos, s.notices, s.inbox, s.hidden, s.settings, s.goals, s.events, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps

  const all = fullLine.flatMap((x) => x.items.map((i) => i.ring))
  const you = all.filter((r) => r.flag === 'you')
  const stuck = all.filter((r) => r.flag === 'stuck')
  const fine = all.filter((r) => r.flag === 'none')
  const count = all.length + done.length
  const dayPct = count ? Math.round((all.reduce((a, r) => a + r.pct, 0) + done.length * 100) / count) : 0
  const person = who ? s.people.find((p) => p.id === who) : undefined

  const openRing = (r: RingInfo) => {
    if (r.memoId) s.openMemo(r.memoId)
    else if (r.taskId) s.openTask(r.taskId)
    else if (r.goalId) s.openGoal(r.goalId)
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
    ? 'Нажмите большую кнопку внизу и скажите дело или большую цель: «открыть кофейню к марту».'
    : [stuck.length ? `${stuck.length} ${plural(stuck.length, ['застряло', 'застряли', 'застряли'])}` : '',
       `${fine.length ? `${stuck.length ? 'остальные' : 'Остальные'} ${fine.length} в порядке` : ''}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())

  const askNotify = canNotify() && notifyState() === 'default' && !s.settings.notify && !asked && all.length > 0

  return (
    <div className="screen">
      <div>
        <div className="date">{WEEKDAY.format(now).replace(/^./, (c) => c.toUpperCase())}</div>
        <h1 className="hello">Дела</h1>
      </div>
      <PlanNudge />

      <div className="daycard">
        <DayRing pct={dayPct} />
        <div className="grow">
          <div className="dh">{head}</div>
          {sub && <div className="ds">{sub}</div>}
        </div>
      </div>

      {(res.spheres.length > 0 || res.important.total > 0 || res.week.done > 0) && (
        <section className="results" aria-label="Итоги">
          <div className="res-advice">{res.advice}</div>
          {res.spheres.length > 0 && (
            <div className="res-spheres">
              {res.spheres.map((x) => (
                <button key={x.id} className={`res-sp ${sphere === x.id ? 'on' : ''}`} aria-pressed={sphere === x.id} onClick={() => setSphere(sphere === x.id ? null : x.id)}
                  aria-label={`${x.name}: сегодня сделано ${x.done} из ${x.total}${x.late ? `, просрочено ${x.late}` : ''}. Показать только эту сферу`}>
                  <span className="res-n">{x.name}</span>
                  <span className="res-v">{x.done} из {x.total}</span>
                  <span className="res-bar"><i style={{ width: `${Math.round((x.done / x.total) * 100)}%` }} />{x.late > 0 && <b style={{ width: `${Math.round((x.late / x.total) * 100)}%` }} />}</span>
                </button>
              ))}
            </div>
          )}
          {res.important.total > 0 && (
            <div className="res-imp">
              <span className="res-n"><span className="imp-mark">!</span>Важное: {res.important.done} из {res.important.total}</span>
              {res.important.open.map((t) => <button key={t.id} className="pill" onClick={() => s.openTask(t.id)}>{t.title}</button>)}
            </div>
          )}
          {res.week.done > 0 && (
            <div className="res-week tiny muted">
              За 7 дней закрыто {res.week.done}{res.week.byPeople ? `, из них ${res.week.byPeople} руками людей` : ''}{res.week.onTimePct !== null ? ` · в срок ${res.week.onTimePct}%` : ''}
            </div>
          )}
        </section>
      )}

      {busy.length > 0 && (
        <div className="who-strip" role="group" aria-label="Что на ком">
          <button className={`who ${who === null ? 'on' : ''}`} onClick={() => setWho(null)} aria-pressed={who === null}>
            <span className="who-c all">Все</span><span className="who-n">Линия</span>
          </button>
          {busy.map((p) => (
            <button key={p.id} className={`who ${who === p.id ? 'on' : ''}`} onClick={() => setWho(who === p.id ? null : p.id)} aria-pressed={who === p.id} aria-label={`${p.name}: открытых поручений ${p.open}`}>
              <span className="who-c" style={{ background: p.color }}>{initials(p.name)}{p.flagged && <span className="who-dot" aria-hidden="true" />}</span>
              <span className="who-n">{firstName(p.name)}</span>
            </button>
          ))}
        </div>
      )}

      <InstallCard />

      {askNotify && (
        <div className="note row" style={{ gap: 10 }}>
          <span style={{ flex: '1 1 200px' }}>Могу оповещать, когда в каком-то кольце появится знак или подойдёт время дела.</span>
          <button className="btn dark" onClick={async () => { setAsked(true); const res = await Notification.requestPermission(); s.setSettings({ notify: res === 'granted' }); if (res === 'granted') s.say('Оповещения включены') }}>Включить</button>
          <button className="icon-btn" aria-label="Не сейчас" onClick={() => setAsked(true)}><X size={18} /></button>
        </div>
      )}

      <div className="lines">
      {person ? (
        <section className="line" aria-label={`Мяч у: ${person.name}`}>
          <h2 className="lsec">Мяч у: {firstName(person.name)} · {theirs.length}</h2>
          {theirs.map((x) => (
            <Row key={x.task.id} r={{ ...x.ring, sub: x.project ? `${x.project} · ${x.ring.sub}` : x.ring.sub }} onOpen={openRing} size={40} cls="has-slot" slot={<AssignSlot task={x.task} />} />
          ))}
          {!theirs.length && <p className="small muted" style={{ paddingLeft: 60 }}>Открытых поручений нет.</p>}
        </section>
      ) : (
        line.map((sec) => (
          <section className="line" key={sec.bucket} aria-label={sec.title}>
            <h2 className={`lsec b-${sec.bucket}`}>{sec.title}</h2>
            {sec.items.map((it) => it.steps ? (
              <div className="lproj" key={it.ring.id}>
                <div className="srow lproj-row">
                  <button className={`rrow f-${it.ring.flag}`} onClick={() => setOpen((o) => ({ ...o, [it.ring.goalId!]: !o[it.ring.goalId!] }))} aria-expanded={!!open[it.ring.goalId!]}
                    aria-label={`Проект ${it.ring.title}: ${it.ring.sub}${it.ring.why ? '. ' + it.ring.why : ''}`}>
                    <TaskRing pct={it.ring.pct} flag={it.ring.flag} size={46} />
                    <span className="rr-t">
                      <span className="rt">{it.ring.title}</span>
                      <span className="rw">{it.ring.sub}</span>
                    </span>
                    <ChevronDown size={20} className="chev" style={{ transform: open[it.ring.goalId!] ? 'rotate(180deg)' : undefined }} />
                  </button>
                </div>
                <Branch item={it} all={!!open[it.ring.goalId!]} onOpen={openRing} />
                {open[it.ring.goalId!] && <button className="link lproj-open" onClick={() => s.openGoal(it.ring.goalId!)}>Весь план проекта</button>}
              </div>
            ) : (
              <Row key={it.ring.id} r={it.ring} onOpen={openRing} size={40} cls={it.ring.taskId ? 'has-slot' : ''} slot={it.ring.taskId ? <AssignSlot task={s.tasks.find((t) => t.id === it.ring.taskId)!} /> : undefined} />
            ))}
          </section>
        ))
      )}
      </div>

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

      {done.length > 0 && !person && (
        <section aria-label="Сделано сегодня" className="rgroup">
          <button className="later-head" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            <span className="sec-h up h-done">Готово сегодня · {done.length}</span>
            <ChevronDown size={18} style={{ transform: showDone ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: '0 0 auto' }} />
          </button>
          {showDone && <div className="line">{done.map((r) => <Row key={r.id} r={r} onOpen={openRing} size={40} />)}</div>}
        </section>
      )}

      {all.length > 0 && <p className="tiny muted hint">Нажмите на проект, чтобы раскрыть его шаги. Кружок справа — кто делает: нажмите, чтобы поручить. Свайп вправо — готово, влево — напомнить.</p>}
    </div>
  )
}
