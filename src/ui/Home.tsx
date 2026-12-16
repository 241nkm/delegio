// Главный экран «Дела»: сверху лента колец-сторис (core/stories.ts, ui/Story.tsx), ниже спокойная часть:
// одно напоминание «Сейчас», свои дела на сегодня и строка «остальное идёт само».
// Один фильтр в шапке: все, сфера или человек («встретился с Диной — что с ней обсудить»).
// «Все дела» — полный список по зонам (core/zones.ts): ваш ход, застряло, мои, идёт само, позже.

import { Bell, Check, ChevronDown, Heart, ListChecks, MessageCircle, MoreHorizontal, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { buildFeed, type FeedAction } from '../core/feed'
import { canNotify, notifyState } from '../core/notify'
import type { LineItem } from '../core/line'
import { buildRings, taskRing, type RingInfo } from '../core/rings'
import { stageOf } from '../core/delegation'
import { buildZones, quickAct, QUICK_LABEL, type FlowGroup, type QuickAct } from '../core/zones'
import { buildDone, buildPosts, dayScore, doneCount, type Post } from '../core/posts'
import { buildStories, peopleWithDeals, withName, type StoryFilter } from '../core/stories'
import { FilterButton, FilterSheet, StorySheet, StoryStrip } from './Story'
import { AddressLine, bornLine, DealBadge, span, StepList, stepsOf, WhoMark } from './DealCard'
import { topicOf } from '../core/meaning'
import { firstName, fmtDue, initials, plural } from '../lib/format'
import { useStore } from '../store'
import { Tag, TaskRing, useNow } from './kit'
import { AssignSlot } from './Assign'
import { InstallCard } from './Install'
import { LearnFeed, PeopleReact, WorkPost } from './Social'
import { attention, nextUp, summary } from '../core/attention'
import { AutoRow, FocusCard, HeaderSummary, QueueRow, runAnswer, TimeRow, useAccentCheck } from './focus'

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
  const state = r.pct >= 100 ? 'готово' : r.flag === 'you' ? 'нужен ваш ход' : r.flag === 'stuck' ? 'застряло' : 'идёт'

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
  return <button className={`zqbtn ${solid ? 'solid' : ''} q-${it.ring.flag}`} onClick={run}>{QUICK_LABEL[act]}</button>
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

const HOUR = 3600e3

/** Фильтр живёт час: «режим встречи» не должен залипнуть до завтра. */
function useFilter(): [StoryFilter, (f: StoryFilter) => void] {
  const [f, setF] = useState<{ f: StoryFilter; at: number }>({ f: { kind: 'all' }, at: Date.now() })
  const live = f.f.kind !== 'all' && Date.now() - f.at > HOUR ? { kind: 'all' as const } : f.f
  return [live, (nf) => setF({ f: nf, at: Date.now() })]
}

export function Home() {
  const now = useNow()
  const s = useStore()
  const [filter, setFilter] = useFilter()
  // Пришли из «Людей»: «что обсудить с Диной»
  const talkWith = useStore((x) => x.ui.talkWith)
  useEffect(() => {
    if (!talkWith) return
    setFilter({ kind: 'person', id: talkWith })
    useStore.setState((x) => ({ ui: { ...x.ui, talkWith: null } }))
  }, [talkWith]) // eslint-disable-line react-hooks/exhaustive-deps
  const [picking, setPicking] = useState(false)
  const [story, setStory] = useState<number | null>(null)
  const [list, setList] = useState(false)
  const [asked, setAsked] = useState(false)
  const [moreMine, setMoreMine] = useState(false)
  const [tab, setTab] = useState<'work' | 'done'>('work')

  const deps = [s.tasks, s.goals, s.people, s.messages, s.memos, now]
  const st = useMemo(() => buildStories(s, now, filter), [...deps, filter]) // eslint-disable-line react-hooks/exhaustive-deps
  const people = useMemo(() => peopleWithDeals(s, now), deps) // eslint-disable-line react-hooks/exhaustive-deps
  const extra = useMemo(() => buildFeed(s, now).filter((c) => /^(update$|note:|inbox:)/.test(c.id)), [s.tasks, s.people, s.memos, s.notices, s.inbox, s.hidden, s.settings, s.goals, s.events, s.messages, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const person = filter.kind === 'person' ? s.people.find((p) => p.id === filter.id) : undefined
  const group = filter.kind === 'group' ? s.groups.find((g) => g.id === filter.id) : undefined
  const focus = person ? `с ${withName(firstName(person.name))}` : group ? `с группой «${group.name}»` : ''
  const posts = useMemo(() => {
    const all = buildPosts(s, now, person?.id)
    return group ? all.filter((p) => !!p.personId && group.memberIds.includes(p.personId)) : all
  }, [s.tasks, s.messages, s.people, now, person?.id, group]) // eslint-disable-line react-hooks/exhaustive-deps
  const score = useMemo(() => dayScore(s, now), [s.tasks, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const doneN = useMemo(() => doneCount(s, now), [s.tasks, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const hot = st.rings.filter((it) => it.ring.flag !== 'none').length
  const att = useMemo(() => attention(s, now), [s.tasks, s.goals, s.people, s.messages, s.memos, s.settings, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const sum = summary(att.decide, nextUp(s, now), now)
  // Следующее решение раскрывается с маркером, который проводится заново
  const firstId = att.decide[0]?.id
  const prevFirst = useRef(firstId)
  const fresh = !!firstId && prevFirst.current !== undefined && prevFirst.current !== firstId
  useEffect(() => { prevFirst.current = firstId }, [firstId])
  useAccentCheck(firstId)
  // На компьютере: J/K — следующее и предыдущее решение, Enter — основной ответ, E — открыть дело, Z — отменить
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.metaKey || e.ctrlKey || e.altKey || (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable))) return
      const st = useStore.getState()
      if (st.ui.taskId || st.ui.chatTaskId) return
      const rows = [...document.querySelectorAll<HTMLElement>('.fsec .fcard, .fsec .qrow')]
      const at = rows.indexOf(document.activeElement as HTMLElement)
      const k = e.key.toLowerCase()
      if (k === 'j' || k === 'о') { e.preventDefault(); rows[Math.min(rows.length - 1, at + 1)]?.focus() }
      else if (k === 'k' || k === 'л') { e.preventDefault(); rows[Math.max(0, at - 1)]?.focus() }
      else if (k === 'z' || k === 'я') { const t = st.ui.toast; if (t?.action?.label === 'Отменить') { e.preventDefault(); useStore.setState((x) => ({ ui: { ...x.ui, toast: null } })); t.action.run() } }
      else if (k === 'e' || k === 'у' || e.key === 'Enter') {
        const a = att.decide[Math.max(0, at)]
        if (!a || (e.key === 'Enter' && at < 0 && document.activeElement !== document.body)) return
        e.preventDefault()
        if (e.key === 'Enter' && a.answers?.[0]) runAnswer(a, a.answers[0])
        else if (a.taskId) st.openTask(a.taskId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [att.decide])

  if (list) return <AllDeals onBack={() => setList(false)} space={filter.kind === 'space' ? filter.id : null} />

  const run = (a: FeedAction) => {
    const out = a.run(useStore.getState())
    if (typeof out === 'string') useStore.getState().say(out)
  }
  const done = (id: string, title: string) => { s.setStatus(id, 'done'); s.say(`Готово: ${title}`) }
  const later = (id: string) => { s.updateTask(id, { due: new Date(Date.now() + HOUR).toISOString(), hasTime: true }, 'Отложено на час'); s.say('Напомню через час') }
  const askNotify = canNotify() && notifyState() === 'default' && !s.settings.notify && !asked && st.total > 0
  const mine = moreMine ? st.mine : st.mine.slice(0, 3)
  const empty = !st.total && !st.now && !st.mine.length && !att.decide.length && !att.watch.length

  return (
    <div className="screen calm">
      <div className="stick">
      <header className="ihead">
        <button className="ih-btn" onClick={() => s.prefill('')} aria-label="Новое дело"><Plus size={26} strokeWidth={2.2} /></button>
        <FilterButton f={filter} s={s} onOpen={() => setPicking(true)} onReset={() => setFilter({ kind: 'all' })} />
        <button className="ih-btn" onClick={() => setList(true)} aria-label={`Все дела списком${hot ? `: со знаком ${hot}` : ''}`}>
          <ListChecks size={25} strokeWidth={2} />{hot > 0 && <b className="ih-dot" />}
        </button>
      </header>

      <StoryStrip rings={st.rings} more={st.more} s={s} onOpen={setStory} onAll={() => setList(true)} />
      </div>

      <div className="feed">
        {focus ? (
          <section className="ccard" aria-label={`Обсудить ${focus}`}>
            <div className="cc-h">Обсудить {focus} · {st.rings.length}</div>
            {!st.rings.length && <p className="small muted" style={{ paddingBottom: 8 }}>Общих открытых дел нет.</p>}
            {st.rings.map((it, i) => (
              <button key={it.ring.id} className="crow" onClick={() => setStory(i)}>
                <span className="grow"><span className="crow-t">{it.ring.title}</span><span className="crow-s">{it.ring.why || it.ring.sub}</span></span>
                <ChevronDown size={18} style={{ transform: 'rotate(-90deg)', flex: '0 0 auto', color: 'var(--muted)' }} />
              </button>
            ))}
          </section>
        ) : (
          <>
            <HeaderSummary decide={att.decide} summary={sum} />
            {st.now && (
              <section className="cnow" aria-label="Сейчас">
                <div className="cnow-h"><Bell size={16} /> Сейчас{st.now.due ? ` · ${fmtDue(st.now.due, st.now.hasTime, now)}` : ''}</div>
                <div className="cnow-t">{st.now.title}</div>
                <div className="row" style={{ gap: 8 }}>
                  <button className="qbtn" onClick={() => done(st.now!.id, st.now!.title)}><Check size={15} strokeWidth={2.4} />Готово</button>
                  <button className="qbtn2" onClick={() => later(st.now!.id)}>Через час</button>
                </div>
              </section>
            )}
            {att.decide.length > 0 && (
              <section className="fsec" aria-label="Решить сейчас">
                <div className="fsec-h">Решить сейчас{att.decide.length > 1 ? ` · 1 из ${att.decide.length}` : ''}</div>
                <div aria-live="polite" className="sr-only">{fresh ? `Следующий вопрос: ${att.decide[0].lead ?? ''} ${att.decide[0].mark ?? ''}` : ''}</div>
                <FocusCard key={att.decide[0].id} a={att.decide[0]} fresh={fresh} s={s} />
                {att.decide.slice(1, 6).map((a, i) => <QueueRow key={a.id} a={a} marked={i === 0} s={s} />)}
                {att.decide.length > 6 && <button className="zmore" onClick={() => setList(true)}>Ещё {att.decide.length - 6}</button>}
              </section>
            )}
            {att.watch.length > 0 && (
              <section className="fsec" aria-label="Не упустить">
                <div className="fsec-h">Не упустить · {att.watch.length}</div>
                {att.watch.slice(0, 5).map((a) => <TimeRow key={a.id} a={a} s={s} />)}
              </section>
            )}
            {st.mine.length > 0 && (
              <section className="ccard" aria-label="Сегодня ваше">
                <div className="cc-h">Сегодня ваше</div>
                {mine.map((t) => (
                  <div className="cmine" key={t.id}>
                    <button className="cbox" onClick={() => done(t.id, t.title)} aria-label={`Готово: ${t.title}`} />
                    <button className="cmine-t" onClick={() => s.openTask(t.id)}>{t.priority === 1 && <span className="imp-mark" aria-label="Важное">!</span>}{t.title}</button>
                    {t.due && <span className="cmine-d">{fmtDue(t.due, t.hasTime, now)}</span>}
                  </div>
                ))}
                {st.mine.length > 3 && <button className="zmore" onClick={() => setMoreMine((v) => !v)}>{moreMine ? 'Свернуть' : `Ещё ${st.mine.length - 3}`}</button>}
              </section>
            )}
            <AutoRow items={att.auto} s={s} />
          </>
        )}

        {focus && posts.map((p) => (p.kind === 'work' ? <WorkPost key={p.id} taskId={p.taskId} s={s} now={now} more={p.more} /> : <PostCard key={p.id} p={p} s={s} now={now} />))}

        {extra.length > 0 && !focus && extra.map((c) => (
          <div className="card dec in" key={c.id}>
            <div className="txt">
              <div className="head"><Tag tone={c.tone}>{c.tag}</Tag><span className="ttl">{c.title}</span></div>
              {c.body && <div className="body">{c.body}</div>}
            </div>
            <div className="acts">{c.actions.map((a) => <button key={a.label} className={a.primary ? 'qbtn' : 'qbtn2'} onClick={() => run(a)}>{a.label}</button>)}</div>
          </div>
        ))}

        {askNotify && (
          <div className="note row" style={{ gap: 10 }}>
            <span style={{ flex: '1 1 200px' }}>Могу оповещать, когда появится ваш ход или что-то застрянет.</span>
            <button className="qbtn" onClick={async () => { setAsked(true); const r = await Notification.requestPermission(); s.setSettings({ notify: r === 'granted' }); if (r === 'granted') s.say('Оповещения включены') }}>Включить</button>
            <button className="icon-btn" aria-label="Не сейчас" onClick={() => setAsked(true)}><X size={18} /></button>
          </div>
        )}
        {st.total > 2 && <InstallCard />}

        {!focus && <LearnFeed s={s} />}

        {!focus && doneN > 0 && (
          <button className="donerow" onClick={() => setTab(tab === 'done' ? 'work' : 'done')} aria-expanded={tab === 'done'}>
            <span className="grow">Исполнено за неделю · {doneN}</span>
            <ChevronDown size={18} style={{ transform: tab === 'done' ? 'rotate(180deg)' : 'rotate(-90deg)' }} />
          </button>
        )}
        {!focus && tab === 'done' && <DoneList s={s} now={now} />}

        {empty ? (
          <div className="fend">
            <div className="fend-t">Скажите первое дело</div>
            <div className="fend-s">Нажмите кнопку с микрофоном внизу: «Маша, отчёт к пятнице». Я поручу и напомню.</div>
          </div>
        ) : (
          <div className="fend">
            <DayRing done={score.done} total={score.total} />
            <div className="fend-t">Вы всё посмотрели</div>
            <div className="fend-s">
              {score.total ? `Сегодня сделано ${score.done} из ${score.total}.` : 'На сегодня дел нет.'}
              {st.flow.count > 0 && ` Ещё ${st.flow.count} ${plural(st.flow.count, ['дело идёт', 'дела идут', 'дел идут'])} само у ${st.flow.people} ${plural(st.flow.people, ['человека', 'человек', 'человек'])}.`}
            </div>
            <button className="btn line" onClick={() => setList(true)}>Все дела списком</button>
          </div>
        )}
      </div>

      {picking && <FilterSheet f={filter} s={s} people={people} onClose={() => setPicking(false)} onPick={(f) => { setFilter(f); setPicking(false) }} />}
      {story !== null && st.rings[story] && <StorySheet rings={st.rings} index={story} s={s} filter={filter} onIndex={setStory} onClose={() => setStory(null)} />}
    </div>
  )
}

/** Итог дня в конце ленты: кольцо закрытых дел. */
function DayRing({ done, total }: { done: number; total: number }) {
  const r = 22, c = 2 * Math.PI * r
  const pct = total ? done / total : 0
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r={r} fill="none" stroke="var(--line3)" strokeWidth="4" />
      {pct > 0 && <circle cx="28" cy="28" r={r} fill="none" stroke="var(--ok)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 28 28)" />}
      <path d="M20 28.5l5.5 5.5L36.5 23" fill="none" stroke={pct >= 1 || !total ? 'var(--ok)' : 'var(--muted)'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ago(iso: string, now: Date) {
  const m = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000))
  if (m < 1) return 'сейчас'
  if (m < 60) return `${m} мин`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} ч` : 'вчера'
}

/** Карточка хода дела: адрес, кто делает, «Сейчас:» у исполнителя, последнее слово, шкала, и вмешаться прямо отсюда. */
function PostCard({ p, s, now }: { p: Exclude<Post, { kind: 'work' }>; s: ReturnType<typeof useStore.getState>; now: Date }) {
  const person = p.personId ? s.people.find((x) => x.id === p.personId) : undefined
  const t = p.taskId ? s.tasks.find((x) => x.id === p.taskId) : undefined
  const [writing, setWriting] = useState(false)
  const [msg, setMsg] = useState('')
  const thanked = !!t && s.messages.some((m) => m.taskId === t.id && m.from === 'assistant' && m.text.includes('Спасибо') && m.at >= p.at)
  const ring = useMemo(() => (t ? buildRings(s, now).find((r) => r.taskId === t.id) ?? taskRing(t, s, now) : undefined), [t, s, now])
  const act = ring && t ? quickAct({ ring } as LineItem, s) : null
  const name = person ? firstName(person.name) : 'Вы'
  const sp = s.spaces.find((x) => x.id === t?.spaceId)
  const runAct = () => {
    if (!t || !act) return
    const a = useStore.getState()
    if (act === 'accept' || act === 'agree') a.decide(t.id, true)
    else if (act === 'send' && t.decision?.kind === 'draft') a.sendDraft(t.id, t.decision.draft)
    else if (act === 'remind') a.remind(t.id)
    else if (act === 'done') { a.setStatus(t.id, 'done'); a.say(`Готово: ${t.title}`) }
    else a.openTask(t.id)
  }
  const pct = Math.round(ring?.pct ?? 0)
  const state = ring?.flag ?? 'none'
  const quote = p.kind === 'reply' ? { text: p.text, at: p.at } : p.quote
  const qwhen = quote ? ago(quote.at, now) : ''
  const by = person ? 'person' : t?.by === 'assistant' ? 'assistant' : 'me'
  // «Сейчас:» — состояние у исполнителя одной строкой
  const stage = t && person ? stageOf(t, s, now) : null
  const silent = t && person && stage?.stage === 'sent' ? (() => {
    const out = s.messages.filter((m) => m.taskId === t.id && m.from === 'assistant' && (m.handed || m.via === 'bot')).at(-1)
    return out && !quote ? ` · ${span(typeof out.handed === 'string' && out.handed !== 'old' ? out.handed : out.at, now)} без ответа` : ''
  })() : ''
  const nowText = !t ? undefined : t.status === 'review' || act === 'accept' ? `${name} сдал${/[ая]$/i.test(name) ? 'а' : ''} работу: проверьте и примите`
    : ring?.flag === 'stuck' && ring.why ? ring.why
    : stage ? `${stage.text.replace(/\. Мяч у исполнителя, я слежу за сроком$/, '')}${silent}` : ring?.why || 'Ваш ход'
  const st0 = t ? stepsOf(t, undefined, 3) : { steps: [], done: 0, total: 0 }
  const count = t?.checklist?.length ? `${st0.done} из ${st0.total}` : stage ? stage.short : ''
  const send = () => { if (t && msg.trim()) { s.tell(t.id, msg.trim()); setMsg(''); setWriting(false) } }
  return (
    <article className={`dcard v8 s-${state}`}>
      {t && <AddressLine t={t} goals={s.goals} tasks={s.tasks} spaceName={sp?.name} onOpen={(id: string) => s.openGoal(id)} />}
      <div className="dc-head">
        <WhoMark person={person} assistant={by === 'assistant'} />
        <span className="dc-hw">
          <b>{by === 'assistant' ? 'Ассистент' : person ? person.name : 'Вы'}</b>
          <span>{t ? bornLine(t, now, by) : `${qwhen}${qwhen === 'сейчас' || qwhen === 'вчера' ? '' : ' назад'}`}</span>
        </span>
        <DealBadge t={t} icon={t ? topicOf(t.title) : undefined} />
      </div>
      <button className="dc-main v8" onClick={() => t && s.openTask(t.id)} aria-label={t ? `Открыть дело: ${t.title}` : 'Открыть'}>
        <span className="dc-title">{t?.title ?? (p.kind === 'reply' ? p.text : '')}</span>
        {t && nowText && <span className="dc-now"><b>Сейчас:</b> {nowText}</span>}
        {t && quote && <span className="dc-quote v8"><small>{name} · {qwhen}{qwhen === 'сейчас' || qwhen === 'вчера' ? '' : ' назад'}</small>{quote.text}</span>}
        {ring && t && (
          <>
            <span className="dc-bar"><i style={{ width: `${Math.max(pct, 3)}%` }} /></span>
            <span className="dc-barl"><span>{count}</span>{t.due && <b>{fmtDue(t.due, t.hasTime, now)}</b>}</span>
          </>
        )}
        <StepList steps={st0.steps} now={now} />
        {p.kind === 'progress' && p.more > 0 && <span className="dc-more">Ещё {p.more} по этому проекту</span>}
      </button>
      {t && person && quote && <PeopleReact t={t} person={person} since={quote.at} />}
      {t && writing && (
        <form className="dc-write" onSubmit={(e) => { e.preventDefault(); send() }}>
          <input className="inp" autoFocus value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={person ? `Написать ${name}` : 'Комментарий к делу'} aria-label="Сообщение исполнителю" />
          <button className="btn dark" type="submit" disabled={!msg.trim()}>Отправить</button>
        </form>
      )}
      {t && (
        <div className="dc-acts">
          {act && act !== 'open' && <button className={`dc-cta ${act === 'accept' ? 'lime' : ''}`} onClick={runAct}>{QUICK_LABEL[act]}</button>}
          <button className="dc-btn" onClick={() => setWriting((v) => !v)} aria-expanded={writing}><MessageCircle size={17} /> Написать</button>
          {person && act !== 'remind' && <button className="dc-btn" onClick={() => s.remind(t.id)}><Bell size={17} /> Напомнить</button>}
          {person && <button className={`dc-btn ic ${thanked ? 'on' : ''}`} disabled={thanked} aria-label={thanked ? 'Спасибо сказано' : `Сказать ${name} спасибо`} onClick={() => s.tell(t.id, 'Спасибо!')}><Heart size={18} fill={thanked ? 'currentColor' : 'none'} /></button>}
          <button className="dc-btn ic" aria-label="Подробнее: сменить исполнителя, срок, отметить сделанным" onClick={() => s.openTask(t.id)}><MoreHorizontal size={18} /></button>
        </div>
      )}
    </article>
  )
}

/** «Исполненные» за неделю по дням; проект — одной строкой. Можно вернуть в работу. */
function DoneList({ s, now }: { s: ReturnType<typeof useStore.getState>; now: Date }) {
  const days = useMemo(() => buildDone(s, now), [s.tasks, s.goals, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const label = { today: 'Сегодня', yesterday: 'Вчера', week: 'На неделе' }
  if (!days.length) return <div className="fend"><div className="fend-t">Пока ничего не исполнено</div><div className="fend-s">Сделанные дела будут здесь, а лента останется для того, что ещё в работе.</div></div>
  return (
    <>
      {days.map((d) => (
        <section className="ccard" key={d.day} aria-label={label[d.day]}>
          <div className="cc-h">{label[d.day]} · {d.rows.reduce((n, r) => n + r.taskIds.length, 0)}</div>
          {d.rows.map((r) => {
            const p = s.people.find((x) => x.id === r.personId)
            const t = s.tasks.find((x) => x.id === r.taskIds[0])
            const marked = t?.history?.at(-1)?.text?.startsWith('Отмечено вами')
            return (
              <div className="done-row" key={r.id}>
                <span className="done-ck" aria-hidden="true">✓</span>
                <button className="grow done-t" onClick={() => (r.goalId ? s.openGoal(r.goalId) : s.openTask(r.taskIds[0]))}>
                  <span className="crow-t">{r.title}</span>
                  <span className="crow-s">{r.goalId ? `закрыто ${r.taskIds.length} ${plural(r.taskIds.length, ['шаг', 'шага', 'шагов'])}` : r.by === 'assistant' ? 'Ассистент' : p ? `${firstName(p.name)}${marked ? ' · отмечено вами' : ''}` : 'Вы'} · {fmtDue(r.at, true, now)}</span>
                </button>
                {!r.goalId && <button className="link muted" onClick={() => { s.setStatus(r.taskIds[0], 'todo'); s.say('Вернул в работу') }}>Вернуть</button>}
              </div>
            )
          })}
        </section>
      ))}
    </>
  )
}

/** «Все дела»: полный список по зонам — ваш ход, застряло, мои дела, идёт само по людям, позже. */
function AllDeals({ onBack, space }: { onBack: () => void; space: string | null }) {
  const now = useNow()
  const s = useStore()
  const [showLater, setShowLater] = useState(false)
  const z = useMemo(() => buildZones(s, now, space), [s.tasks, s.goals, s.people, s.messages, s.memos, now, space]) // eslint-disable-line react-hooks/exhaustive-deps
  const openRing = (r: RingInfo) => {
    if (r.memoId) s.openMemo(r.memoId)
    else if (r.taskId) s.openTask(r.taskId)
    else if (r.goalId) s.openGoal(r.goalId)
  }
  return (
    <div className="screen pult">
      <button className="back" onClick={onBack}>‹ Кольца</button>
      <h1 className="hello">Все дела</h1>
      <Zone id="you" title="Ваш ход" mark={<span className="zm dot you" aria-hidden="true" />} items={z.you} s={s} onOpen={openRing} />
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
    </div>
  )
}
