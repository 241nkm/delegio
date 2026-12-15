// Главный экран «Дела» — «Пульт»: дела разложены по тому, у кого мяч (core/zones.ts).
// Ваш ход → Застряло → Мои дела → Идёт само (одна строка на человека) → Позже.
// В зоне видно не больше 3 строк, у строки одна кнопка решения. Без знака — идёт своим чередом,
// жёлтый треугольник — застряло, синяя точка — нужен ваш ход. Свайп вправо — готово, влево — напомнить.

import { Bell, Check, ChevronDown, Plus, X } from 'lucide-react'
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { buildFeed, type FeedAction, type FeedCard } from '../core/feed'
import { canNotify, notifyState } from '../core/notify'
import type { LineItem } from '../core/line'
import { doneToday, type RingInfo } from '../core/rings'
import { resultsOf } from '../core/results'
import { buildZones, quickAct, QUICK_LABEL, type FlowGroup, type QuickAct } from '../core/zones'
import { firstName, fmtDue, initials, plural } from '../lib/format'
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

type Store = ReturnType<typeof useStore.getState>

/** Кнопка решения в строке: первая в зоне яркая, остальные спокойные. */
function Quick({ it, act, solid }: { it: LineItem; act: QuickAct; solid: boolean }) {
  const run = () => {
    const a = useStore.getState()
    const id = it.ring.taskId
    const t = id ? a.tasks.find((x) => x.id === id) : undefined
    if (act === 'open' || !t) { if (it.ring.memoId) a.openMemo(it.ring.memoId); else if (id) a.openTask(id); return }
    buzz()
    if (act === 'accept' || act === 'agree') a.decide(t.id, true)
    else if (act === 'send') { if (t.decision?.kind === 'draft') a.sendDraft(t.id, t.decision.draft); else a.openTask(t.id) }
    else if (act === 'answer') a.openTask(t.id)
    else if (act === 'remind') a.remind(t.id)
    else if (act === 'done') { a.setStatus(t.id, 'done'); a.say(`Готово: ${t.title}`) }
  }
  return <button className={`qbtn ${solid ? 'solid' : ''} q-${it.ring.flag}`} onClick={run}>{QUICK_LABEL[act]}</button>
}

/** Зона пульта: заголовок с меткой и счётом, до трёх строк, остальное под «Ещё N». */
function Zone({ id, title, mark, items, s, onOpen, empty, limit = 3 }: {
  id: string; title: string; mark: ReactNode; items: LineItem[]; s: Store; onOpen: (r: RingInfo) => void; empty?: string; limit?: number
}) {
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  if (!items.length && !empty) return null
  const shown = all ? items : items.slice(0, limit)
  let solid = true
  return (
    <section className={`zone z-${id}`} aria-label={title}>
      <h2 className="zh">{mark}<span>{title}</span>{items.length > 0 && <span className="zn">{items.length}</span>}</h2>
      {!items.length ? <p className="zempty">{empty}</p> : (
        <div className="zcard">
          {shown.map((it) => {
            if (it.steps) {
              const gid = it.ring.goalId!
              return (
                <div className="lproj" key={it.ring.id}>
                  <div className="srow lproj-row">
                    <button className={`rrow f-${it.ring.flag}`} onClick={() => setOpen((o) => ({ ...o, [gid]: !o[gid] }))} aria-expanded={!!open[gid]}
                      aria-label={`Проект ${it.ring.title}: ${it.ring.sub}${it.ring.why ? '. ' + it.ring.why : ''}`}>
                      <TaskRing pct={it.ring.pct} flag={it.ring.flag} size={40} />
                      <span className="rr-t"><span className="rt">{it.ring.title}</span><span className={`rw ${it.ring.why ? 'why' : ''}`}>{it.ring.why || it.ring.sub}</span></span>
                      <ChevronDown size={20} className="chev" style={{ transform: open[gid] ? 'rotate(180deg)' : undefined }} />
                    </button>
                  </div>
                  <Branch item={it} all={!!open[gid]} onOpen={onOpen} />
                  {open[gid] && <button className="link lproj-open" onClick={() => s.openGoal(gid)}>Весь план проекта</button>}
                </div>
              )
            }
            const act = id === 'mine' ? null : quickAct(it, s)
            const task = it.ring.taskId ? s.tasks.find((t) => t.id === it.ring.taskId) : undefined
            const slot = act ? <Quick it={it} act={act} solid={solid} /> : task ? <AssignSlot task={task} /> : undefined
            if (act) solid = false
            return <Row key={it.ring.id} r={it.ring} onOpen={onOpen} size={40} cls={act ? 'has-quick' : slot ? 'has-slot' : ''} slot={slot} />
          })}
          {items.length > limit && (
            <button className="zmore" onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? 'Свернуть' : `Ещё ${items.length - limit}`}</button>
          )}
        </div>
      )}
    </section>
  )
}

/** Мини-кольца в строке группы: по одному на дело, не больше пяти. */
function Dots({ items }: { items: LineItem[] }) {
  return (
    <span className="gdots" aria-hidden="true">
      {items.slice(0, 5).map((it) => (
        <svg key={it.ring.id} width="16" height="16" viewBox="0 0 16 16">
          <circle cx="8" cy="8" r="6" fill="none" stroke="var(--line3)" strokeWidth="2.5" />
          {it.ring.pct > 0 && <circle cx="8" cy="8" r="6" fill="none" stroke="var(--ok)" strokeWidth="2.5" pathLength={100} strokeDasharray={`${Math.min(it.ring.pct, 99.9)} 100`} transform="rotate(-90 8 8)" />}
        </svg>
      ))}
    </span>
  )
}

/** «Идёт само»: одна строка на человека, раскрывается в его дела. */
function Flow({ groups, count, s, now, onOpen }: { groups: FlowGroup[]; count: number; s: Store; now: Date; onOpen: (r: RingInfo) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!groups.length) return null
  return (
    <section className="zone z-flow" aria-label="Идёт само">
      <h2 className="zh"><span className="zm dot ok" aria-hidden="true" /><span>Идёт само</span><span className="zn">{count} {plural(count, ['дело', 'дела', 'дел'])}</span></h2>
      <div className="zcard">
        {groups.map((g) => {
          const p = g.personId ? s.people.find((x) => x.id === g.personId) : undefined
          const name = p ? firstName(p.name) : g.kind === 'projects' ? 'Проекты' : 'Память о сроках'
          const n = g.items.length
          const sub = `${n} ${plural(n, ['дело', 'дела', 'дел'])}${g.due ? ` · ближайшее ${fmtDue(g.due, false, now)}` : ''}`
          const on = open === g.id
          return (
            <div className="grp" key={g.id}>
              <button className="grow-btn" onClick={() => setOpen(on ? null : g.id)} aria-expanded={on} aria-label={`${name}: ${sub}. Всё идёт хорошо`}>
                <span className="gav" style={{ background: p?.color ?? (g.kind === 'projects' ? 'var(--ink2)' : 'var(--muted)') }}>{p ? initials(p.name) : g.kind === 'projects' ? 'П' : 'С'}</span>
                <span className="rr-t"><span className="rt">{name}</span><span className="rw">{sub}</span></span>
                <Dots items={g.items} />
                <ChevronDown size={18} className="chev" style={{ transform: on ? 'rotate(180deg)' : undefined }} />
              </button>
              {on && (
                <div className="gitems">
                  {g.items.map((it) => it.steps
                    ? <Row key={it.ring.id} r={it.ring} onOpen={() => s.openGoal(it.ring.goalId!)} size={34} />
                    : <Row key={it.ring.id} r={it.ring} onOpen={onOpen} size={34} cls={it.ring.taskId ? 'has-slot' : ''} slot={it.ring.taskId ? <AssignSlot task={s.tasks.find((t) => t.id === it.ring.taskId)!} /> : undefined} />)}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

export function Home() {
  const now = useNow()
  const s = useStore()
  const [showDone, setShowDone] = useState(false)
  const [showLater, setShowLater] = useState(false)
  const [asked, setAsked] = useState(false)
  const [sphere, setSphere] = useState<string | null>(null)

  const deps = [s.tasks, s.goals, s.people, s.messages, s.memos, now]
  const z = useMemo(() => buildZones(s, now, sphere), [...deps, sphere]) // eslint-disable-line react-hooks/exhaustive-deps
  const zAll = useMemo(() => buildZones(s, now), deps) // eslint-disable-line react-hooks/exhaustive-deps
  const res = useMemo(() => resultsOf(s, now), [s.tasks, s.spaces, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const done = useMemo(() => doneToday(s, now), [s.tasks, s.people, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  // Редкие сообщения не про дела: обновление, просьба человека не писать, входящее без дела
  const extra = useMemo(() => buildFeed(s, now).filter((c) => /^(update$|note:|inbox:)/.test(c.id)), [s.tasks, s.people, s.memos, s.notices, s.inbox, s.hidden, s.settings, s.goals, s.events, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps

  const openCount = (q: ReturnType<typeof buildZones>) => q.you.length + q.stuck.length + q.mine.length + q.flowCount + q.later.length
  const total = openCount(zAll)
  const waiting = zAll.you.length + extra.filter((c) => c.id.startsWith('inbox:')).length
  const stuckN = zAll.stuck.length
  const spaces = s.spaces.map((x) => ({ x, n: openCount(buildZones(s, now, x.id)), st: res.spheres.find((r) => r.id === x.id) })).filter((v) => v.n > 0 || v.st)
  const todayAll = res.spheres.reduce((a, r) => ({ d: a.d + r.done, t: a.t + r.total }), { d: 0, t: 0 })

  const openRing = (r: RingInfo) => {
    if (r.memoId) s.openMemo(r.memoId)
    else if (r.taskId) s.openTask(r.taskId)
    else if (r.goalId) s.openGoal(r.goalId)
  }
  const run = (_c: FeedCard, a: FeedAction) => {
    const out = a.run(useStore.getState())
    if (typeof out === 'string') useStore.getState().say(out)
  }

  const askNotify = canNotify() && notifyState() === 'default' && !s.settings.notify && !asked && total > 0
  const nothing = !total && !extra.length
  const pct = (d: number, t: number) => (t ? Math.round((d / t) * 100) : 0)

  return (
    <div className="screen pult">
      <div className="phead">
        <div>
          <div className="date">{WEEKDAY.format(now).replace(/^./, (c) => c.toUpperCase())}</div>
          <h1 className="hello">Дела</h1>
        </div>
        {total > 0 && (
          <div className="pcount" aria-live="polite">
            {waiting || stuckN ? <>
              {waiting > 0 && <><b>{waiting}</b> {plural(waiting, ['ждёт решения', 'ждут решения', 'ждут решения'])}</>}
              {waiting > 0 && stuckN > 0 && ' · '}
              {stuckN > 0 && <><b className="st">{stuckN}</b> {plural(stuckN, ['застряло', 'застряли', 'застряли'])}</>}
            </> : <b className="ok"><Check size={16} strokeWidth={2.8} /> Всё под контролем</b>}
            <span className="muted"> · всего {total}</span>
          </div>
        )}
      </div>
      <PlanNudge />

      {spaces.length > 1 && (
        <div className="spheres" role="group" aria-label="Сферы">
          {[{ id: null as string | null, name: 'Все', n: total, d: todayAll.d, t: todayAll.t }, ...spaces.map((v) => ({ id: v.x.id as string | null, name: v.x.name, n: v.n, d: v.st?.done ?? 0, t: v.st?.total ?? 0 }))].map((v) => (
            <button key={v.id ?? 'all'} className={`sph ${sphere === v.id ? 'on' : ''}`} aria-pressed={sphere === v.id} onClick={() => setSphere(v.id)}
              aria-label={`${v.name}: открытых ${v.n}${v.t ? `, сегодня сделано ${v.d} из ${v.t}` : ''}`}>
              <span className="sph-t"><span>{v.name}</span><span className="sph-n">{v.n}</span></span>
              <span className="sph-bar"><i style={{ width: `${pct(v.d, v.t)}%` }} /></span>
            </button>
          ))}
        </div>
      )}
      {res.important.total > 0 && res.important.open.length > 0 && <p className="advice"><span className="imp-mark">!</span>{res.advice}</p>}

      {nothing && (
        <div className="zempty-card">
          <div className="dh">{done.length ? 'На сегодня всё сделано' : 'Пока дел нет'}</div>
          <div className="ds">Нажмите большую кнопку внизу и скажите дело: «Маша, отчёт к пятнице».</div>
        </div>
      )}

      <Zone id="you" title="Ваш ход" mark={<span className="zm dot you" aria-hidden="true" />} items={z.you} s={s} onOpen={openRing}
        empty={total && !extra.length ? 'Чисто. От вас ничего не нужно' : undefined} />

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

      <Zone id="stuck" title="Застряло" mark={<svg className="zm" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1l5 9.5H1z" fill="var(--amber)" /></svg>} items={z.stuck} s={s} onOpen={openRing} />
      <Zone id="mine" title="Мои дела" mark={<span className="zm dot mine" aria-hidden="true" />} items={z.mine} s={s} onOpen={openRing} limit={5} />
      <Flow groups={z.flow} count={z.flowCount} s={s} now={now} onOpen={openRing} />

      {z.later.length > 0 && (
        <section aria-label="Позже" className="zone">
          <button className="zfold" onClick={() => setShowLater((v) => !v)} aria-expanded={showLater}>
            <span>Позже и без срока · {z.later.length}</span><span className="muted">{showLater ? 'Свернуть' : 'Показать'}</span>
          </button>
          {showLater && <div className="zcard">{z.later.map((it) => <Row key={it.ring.id} r={it.ring} onOpen={openRing} size={34} cls={it.ring.taskId ? 'has-slot' : ''} slot={it.ring.taskId ? <AssignSlot task={s.tasks.find((t) => t.id === it.ring.taskId)!} /> : undefined} />)}</div>}
        </section>
      )}

      {done.length > 0 && (
        <section aria-label="Сделано сегодня" className="zone">
          <button className="zfold" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>
            <span className="ok">Готово сегодня · {done.length}</span><span className="muted">{showDone ? 'Свернуть' : 'Показать'}</span>
          </button>
          {showDone && <div className="zcard">{done.map((r) => <Row key={r.id} r={r} onOpen={openRing} size={34} />)}</div>}
        </section>
      )}

      {askNotify && (
        <div className="note row" style={{ gap: 10 }}>
          <span style={{ flex: '1 1 200px' }}>Могу оповещать, когда появится ваш ход или что-то застрянет.</span>
          <button className="btn dark" onClick={async () => { setAsked(true); const r = await Notification.requestPermission(); s.setSettings({ notify: r === 'granted' }); if (r === 'granted') s.say('Оповещения включены') }}>Включить</button>
          <button className="icon-btn" aria-label="Не сейчас" onClick={() => setAsked(true)}><X size={18} /></button>
        </div>
      )}
      {total > 2 && <InstallCard />}
    </div>
  )
}
