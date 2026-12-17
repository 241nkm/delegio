// Кольца-сторис: лента колец сверху главного экрана, лист дела по нажатию и выбор фильтра.
// Внутри кольца — лицо исполнителя, иначе значок сферы; свою картинку можно выбрать в листе дела.
// Знаки кольца: чёрная дорожка — ваш ход, плашка со временем — горит срок, пунктир — застряло.

import { SharedBox } from './SharedBox'
import { ReviewCard } from './StepCabinet'
import {
  BookOpen, Briefcase, CalendarClock, Car, ChevronDown, FileText, Flag, Gift, HeartPulse, Home as HomeIcon, ListTodo, Phone, UtensilsCrossed, Wallet, Bell, Trash2, Camera, Check, Clock, Maximize2, Pencil, Send, UserPlus,
  Sparkles, Zap, Plane, Presentation, Clapperboard, Paintbrush, Dumbbell, GraduationCap, Factory, Laptop, Music, ShoppingCart, Store as StoreIcon, Users, X, type LucideIcon,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import type { LineItem } from '../core/line'
import { projectSteps } from '../core/line'
import { involves, withName, type StoryFilter } from '../core/stories'
import { ringLabel, topicOf } from '../core/meaning'
import { quickAct, QUICK_LABEL } from '../core/zones'
import { firstName, fmtDue, fmtShort, initials, plural } from '../lib/format'
import { chatPersonOf, useStore } from '../store'
import type { Person, Task } from '../types'
import { Sheet } from './kit'
import { Picker } from './Assign'
import { MediaSection, PhotoPick } from './Media'
import { cleanGlyph } from '../ai/glyph'
import { requestGlyph } from '../ai/brain/draw'
import { canDraw } from '../ai/brain/cloud'

export const STORY_ICONS: Record<string, LucideIcon> = {
  work: Briefcase, home: HomeIcon, doc: FileText, cart: ShoppingCart, book: BookOpen, car: Car,
  money: Wallet, phone: Phone, food: UtensilsCrossed, task: ListTodo,
  health: HeartPulse, trip: Plane, gift: Gift, slides: Presentation, store: StoreIcon, flag: Flag, people: Users, date: CalendarClock,
  film: Clapperboard, paint: Paintbrush, sport: Dumbbell, study: GraduationCap, factory: Factory, tech: Laptop, music: Music,
}
/** Аватар человека в монохроме: светло-серый круг, чёрные инициалы. Цвет человека больше не красит интерфейс. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const faceBg = (_color?: string) => '#F1F1F3'

type S = ReturnType<typeof useStore.getState>

const C = (r: number) => 2 * Math.PI * r

/** Что внутри кольца: значок, нарисованный под дело, свой значок, своё фото (в ч/б) или значок по смыслу. Лица — маленьким кружком снизу. */
function face(it: LineItem, s: S): { icon?: string; glyph?: string; person?: Person; photo?: string } {
  const r = it.ring
  const t = r.taskId ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  const p = t?.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  const glyph = cleanGlyph(r.kind === 'goal' ? g?.glyph : t?.glyph)
  const own = r.kind === 'goal' ? g?.icon : t?.icon
  if (t?.photo) return { photo: t.photo, person: p }
  if (glyph) return { glyph, person: p }
  if (own && STORY_ICONS[own]) return { icon: own, person: p }
  if (r.kind === 'memo') return { icon: topicOf(r.title) ?? 'date' }
  if (r.kind === 'goal') return { icon: topicOf(g?.title ?? r.title) ?? 'flag' }
  const topic = topicOf(`${r.title} ${t?.notes ?? ''}`)
  if (topic) return { icon: topic, person: p }
  const sp = s.spaces.find((x) => x.id === t?.spaceId)
  return { icon: sp?.type === 'family' || /дом|семь/i.test(sp?.name ?? '') ? 'home' : 'task', person: p }
}

/** Значок дела: нарисованный ИИ (SVG 32×32 из линий) или встроенный. Всегда чёрный на белом. */
export function DealIcon({ glyph, icon, size }: { glyph?: string; icon?: string; size: number }) {
  const clean = cleanGlyph(glyph)
  if (clean) {
    return <svg className="glyph" width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: clean }} />
  }
  const Icon = STORY_ICONS[icon ?? 'task'] ?? ListTodo
  return <Icon size={size} strokeWidth={1.6} />
}

/**
 * Кольцо дела или проекта. Лаймовая дуга — сколько пройдено (у проекта отрезками по шагам).
 * Чёрная дорожка — ваш ход. Чёрная плашка со временем — горит срок. Пунктир — застряло.
 * Внизу справа кружки исполнителей с буквами (⚡ — ассистент). Важное — дуга толще.
 */
export function StoryRing({ it, s, size = 76, chip = true }: { it: LineItem; s: S; size?: number; chip?: boolean }) {
  const r = it.ring
  const f = face(it, s)
  const w = (size >= 60 ? 2.5 : 2) + (r.important ? 1.5 : 0)
  const rad = size / 2 - w / 2
  const inner = size - 2 * w - 6
  const pct = Math.max(0, Math.min(100, Math.round(r.pct)))
  const len = C(rad)
  const stuck = r.flag === 'stuck'
  const you = r.flag === 'you'
  const cx = size / 2
  const seg = r.segments
  const gap = seg ? Math.min(len / seg.n * 0.35, 4) : 0
  const piece = seg ? len / seg.n - gap : 0
  const who = (r.who ?? []).slice(0, 2)
  const extra = (r.who?.length ?? 0) - who.length
  const dot = Math.round(size * 0.3)
  const drawing = !f.glyph && !f.photo && canDraw() && (() => {
    const t = r.taskId ? s.tasks.find((x) => x.id === r.taskId) : undefined
    const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
    const born = (r.kind === 'goal' ? g?.createdAt : t?.createdAt) ?? ''
    return (r.kind === 'goal' ? g?.glyph : t?.glyph) === undefined && !!born && Date.now() - new Date(born).getTime() < 30e3
  })()
  return (
    <span className={`sring gauge mono f-${r.flag}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Несделанное — тонкая серая дорожка; застряло — пунктир. Знак «нужны вы» — одна чёрная точка, дорожку не чернит */}
        <circle cx={cx} cy={cx} r={rad} fill="none" stroke={stuck ? '#9A9AA0' : '#DADADF'} strokeWidth={stuck ? 1.5 : 1.25}
          strokeDasharray={stuck ? '3 4' : seg ? `${piece} ${gap}` : undefined} transform={seg ? `rotate(-90 ${cx} ${cx})` : undefined} />
        {/* Сделанное — лайм с тонким чёрным контуром: видно и при солнце, и без различения цвета (WCAG 1.4.11) */}
        {seg ? Array.from({ length: seg.done }, (_, i) => (
          <g key={i}>
            <circle cx={cx} cy={cx} r={rad} fill="none" stroke="#0B0B0C" strokeWidth={w + 1}
              strokeDasharray={`${piece} ${len - piece}`} strokeDashoffset={-(i * (piece + gap))} transform={`rotate(-90 ${cx} ${cx})`} />
            <circle cx={cx} cy={cx} r={rad} fill="none" stroke="var(--lime)" strokeWidth={w - 0.5}
              strokeDasharray={`${Math.max(0, piece - 1)} ${len - piece + 1}`} strokeDashoffset={-(i * (piece + gap)) - 0.5} transform={`rotate(-90 ${cx} ${cx})`} />
          </g>
        )) : pct > 0 && (
          <>
            <circle cx={cx} cy={cx} r={rad} fill="none" stroke="#0B0B0C" strokeWidth={w + 1} strokeLinecap="round"
              strokeDasharray={`${(len * pct) / 100} ${len}`} transform={`rotate(-90 ${cx} ${cx})`} />
            <circle cx={cx} cy={cx} r={rad} fill="none" stroke="var(--lime)" strokeWidth={w - 0.5} strokeLinecap="round"
              strokeDasharray={`${(len * pct) / 100} ${len}`} transform={`rotate(-90 ${cx} ${cx})`} />
          </>
        )}
      </svg>
      <span className={`sface ${drawing ? 'drawing' : ''}`} style={{ width: inner, height: inner }}>
        {f.photo ? <img className="sphoto" src={f.photo} alt="" />
          : <DealIcon glyph={f.glyph} icon={f.icon} size={Math.round(inner * 0.5)} />}
      </span>
      {chip && you && size >= 40 && <span className={`sdot ${(r.need ?? 0) > 1 ? 'n' : ''}`} aria-hidden="true">{(r.need ?? 0) > 1 ? r.need : null}</span>}
      {chip && size >= 56 && who.length > 0 && (
        <span className="swhos">
          {who.map((id) => {
            if (id === 'ai') return <span key={id} className="swho ai" style={{ width: dot, height: dot }}><Zap size={Math.round(dot * 0.55)} strokeWidth={2.4} fill="currentColor" /></span>
            const p = s.people.find((x) => x.id === id)
            return <span key={id} className="swho" style={{ width: dot, height: dot, fontSize: Math.round(dot * 0.42) }}>{p?.photo ? <img src={p.photo} alt="" /> : initials(p?.name ?? '?')}</span>
          })}
          {extra > 0 && <span className="swho more" style={{ width: dot, height: dot, fontSize: Math.round(dot * 0.4) }}>+{extra}</span>}
        </span>
      )}
    </span>
  )
}

/** Лицо человека: фото, если есть, иначе инициалы на цветном градиенте. */
export function Face({ p, size, className = '' }: { p: Person; size: number; className?: string }) {
  return (
    <span className={`face ${className}`} style={{ width: size, height: size, background: p.photo ? undefined : faceBg(p.color), fontSize: Math.round(size * 0.34) }}>
      {p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}
    </span>
  )
}

/** Лента колец: сразу дела, последнее — «+N Все дела». Новое дело — большой кнопкой микрофона внизу. */
export function StoryStrip({ rings, more, s, onOpen, onAll }: {
  rings: LineItem[]; more: number; s: S; onOpen: (i: number) => void; onAll: () => void
}) {
  return (
    <div className="strip" role="list" aria-label="Дела">
      {rings.map((it, i) => {
        const r = it.ring
        const state = r.flag === 'you' ? ((r.need ?? 0) > 1 ? `нужны ваши решения: ${r.need}` : 'нужно ваше решение') : r.hot ? 'горит срок' : r.flag === 'stuck' ? 'застряло' : 'идёт'
        const progress = r.segments ? `, ${r.segments.done} из ${r.segments.n} готово` : ''
        return (
          <button key={r.id} role="listitem" className={`scell ${r.flag !== 'none' ? 'hot' : ''}`} onClick={() => onOpen(i)} aria-label={`${r.title}: ${state}${progress}${r.now ? `, ${r.now}` : ''}`}>
            <StoryRing it={it} s={s} />
            <span className={`slab two ${r.important ? 'imp' : ''}`}><b>{r.short ?? ringLabel(r.title)}</b>{r.now && <span className={r.flag === 'you' ? 'you' : r.hot ? 'hotline' : ''}>{r.now}</span>}</span>
          </button>
        )
      })}
      {more > 0 && (
        <button className="scell" onClick={onAll} aria-label={`Ещё ${more}: все дела списком`}>
          <span className="sring more"><b>+{more}</b></span>
          <span className="slab">Все дела</span>
        </button>
      )}
    </div>
  )
}

/** Кнопка фильтра в шапке: «Все ▾», «Работа ▾» или «С Диной ✕». */
export function FilterButton({ f, s, onOpen, onReset }: { f: StoryFilter; s: S; onOpen: () => void; onReset: () => void }) {
  if (f.kind === 'person') {
    const p = s.people.find((x) => x.id === f.id)
    return (
      <span className="fbtn on">
        <button className="fbtn-main" onClick={onOpen} aria-label={`Фильтр: дела с ${p?.name ?? ''}. Сменить`}>
          {p && <span className="fav" style={{ background: faceBg(p.color) }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}</span>}
          С {withName(firstName(p?.name ?? ''))}
        </button>
        <button className="fbtn-x" onClick={onReset} aria-label="Показать все дела"><X size={16} strokeWidth={2.4} /></button>
      </span>
    )
  }
  if (f.kind === 'group') {
    const g = s.groups.find((x) => x.id === f.id)
    return (
      <span className="fbtn on">
        <button className="fbtn-main" onClick={onOpen} aria-label={`Фильтр: группа ${g?.name ?? ''}. Сменить`}>
          <span className="fav" style={{ background: faceBg() }}>{g?.name.slice(0, 1).toUpperCase()}</span>
          {g?.name ?? 'Группа'}
        </button>
        <button className="fbtn-x" onClick={onReset} aria-label="Показать все дела"><X size={16} strokeWidth={2.4} /></button>
      </span>
    )
  }
  const name = f.kind === 'space' ? s.spaces.find((x) => x.id === f.id)?.name ?? 'Все' : 'Все'
  return <button className="fbtn" onClick={onOpen} aria-label={`Фильтр: ${name}. Сменить`}>{name} <ChevronDown size={16} strokeWidth={2.4} /></button>
}

/** Шторка фильтра: все, сферы и люди (по сферам, у кого больше дел — раньше). */
export function FilterSheet({ f, s, people, onPick, onClose }: {
  f: StoryFilter; s: S; people: { id: string; n: number }[]; onPick: (f: StoryFilter) => void; onClose: () => void
}) {
  const groups = s.spaces.map((sp) => ({ sp, list: people.filter((x) => s.people.find((p) => p.id === x.id)?.spaceId === sp.id) })).filter((g) => g.list.length)
  const rest = people.filter((x) => !groups.some((g) => g.list.includes(x)))
  const opt = (label: string, nf: StoryFilter, on: boolean) => (
    <button key={label} className={`frow ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick(nf)}>{label}</button>
  )
  const grid = (list: { id: string; n: number }[]) => (
    <div className="fgrid">
      {list.map((x) => {
        const p = s.people.find((q) => q.id === x.id)!
        const on = f.kind === 'person' && f.id === x.id
        return (
          <button key={x.id} className={`fperson ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick({ kind: 'person', id: x.id })}
            aria-label={`${p.name}: ${x.n} ${plural(x.n, ['дело', 'дела', 'дел'])}`}>
            <span className="fp-av" style={{ background: faceBg(p.color) }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}<b>{x.n}</b></span>
            <span className="fp-n">{firstName(p.name)}</span>
          </button>
        )
      })}
    </div>
  )
  return (
    <Sheet title="Показать" onClose={onClose}>
      <div className="frows">
        {opt('Все дела', { kind: 'all' }, f.kind === 'all')}
        {s.spaces.map((sp) => opt(sp.name, { kind: 'space', id: sp.id }, f.kind === 'space' && f.id === sp.id))}
      </div>
      {s.groups.some((g) => g.memberIds.length) && (
        <div className="frows">
          {s.groups.filter((g) => g.memberIds.length).map((g) => {
            const on = f.kind === 'group' && f.id === g.id
            return <button key={g.id} className={`frow grp ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onPick({ kind: 'group', id: g.id })}><i style={{ background: '#0B0B0C' }} />{g.name}</button>
          })}
        </div>
      )}
      {people.length > 0 && <p className="fhint">Встретились с человеком? Нажмите на него — покажу всё, что с ним связано.</p>}
      {groups.map((g) => <div key={g.sp.id}><div className="fgh">{g.sp.name}</div>{grid(g.list)}</div>)}
      {rest.length > 0 && grid(rest)}
    </Sheet>
  )
}

/** Лист дела из ленты: полоски как в сторис, что нужно от вас, ход дела, переписка, одна главная кнопка. */
export function StorySheet({ rings, index, s, filter, onIndex, onClose }: {
  rings: LineItem[]; index: number; s: S; filter: StoryFilter; onIndex: (i: number) => void; onClose: () => void
}) {
  const it = rings[index]
  const [text, setText] = useState('')
  const [pics, setPics] = useState(false)
  const [assign, setAssign] = useState(false)
  const [dates, setDates] = useState(false)
  const [edit, setEdit] = useState<string | null>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  if (!it) return null
  const r = it.ring
  const t = r.taskId && r.kind === 'task' ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  const p = t?.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  const act = quickAct(it, s)
  const go = (d: number) => { setText(''); setPics(false); setDates(false); setEdit(null); onIndex((index + d + rings.length) % rings.length) }
  const who = filter.kind === 'person' ? involves(it, filter.id, s) : null
  const now = new Date()
  const sub = [r.kind === 'goal' ? 'Проект' : p ? firstName(p.name) : r.kind === 'memo' ? 'Память о сроках' : 'Вы', r.due ? `до ${fmtDue(r.due, false, now)}` : '', r.segments ? `${r.segments.done} из ${r.segments.n}` : ''].filter(Boolean).join(' · ')

  const runAct = () => {
    const a = useStore.getState()
    if (!act) return
    if (act === 'open' || !t) { if (r.memoId) a.openMemo(r.memoId); else if (t) a.openTask(t.id); return }
    if (act === 'accept' || act === 'agree') a.decide(t.id, true)
    else if (act === 'send') { if (t.decision?.kind === 'draft') a.sendDraft(t.id, t.decision.draft); else a.openTask(t.id) }
    else if (act === 'answer') a.openTask(t.id)
    else if (act === 'remind') a.remind(t.id)
    else if (act === 'done') { a.setStatus(t.id, 'done'); a.say(`Готово: ${t.title}`) }
  }

  let timeline: ReactNode
  if (g) {
    const steps = projectSteps(g, s, now)
    const firstOpen = steps.findIndex((x) => x.task.status !== 'done')
    const from = Math.max(0, Math.min(firstOpen < 0 ? steps.length - 5 : firstOpen - 2, steps.length - 5))
    timeline = (
      <ol className="tl">
        {steps.slice(from, from + 5).map((x, i) => {
          const st = x.task.status === 'done' ? 'is-done' : from + i === firstOpen ? 'is-now' : 'is-next'
          const q = x.task.assigneeId ? s.people.find((y) => y.id === x.task.assigneeId) : undefined
          return (
            <li key={x.task.id} className={`tl-i ${st}`}>
              <span className="tl-dot" aria-hidden="true" />
              <span className="tl-t"><b>{x.task.title}</b><span>{q ? firstName(q.name) : 'Вы'}{x.task.due ? ` · ${fmtDue(x.task.due, false, now)}` : ''}</span></span>
              {q && <span className="tl-av" style={{ background: faceBg(q.color) }}>{q.photo ? <img src={q.photo} alt="" /> : initials(q.name)}</span>}
            </li>
          )
        })}
      </ol>
    )
  } else if (t) {
    const hist = t.history.slice(-3).reverse()
    timeline = hist.length ? (
      <ol className="tl small">
        {hist.map((h, i) => (
          <li key={i} className={`tl-i ${i === 0 ? 'is-now' : 'is-done'}`}>
            <span className="tl-dot" aria-hidden="true" />
            <span className="tl-t"><b>{h.text}</b><span>{fmtShort(h.at, now)}</span></span>
          </li>
        ))}
      </ol>
    ) : null
  }

  // С кем переписка: исполнитель моего поручения или тот, кто поручил мне
  const cp = chatPersonOf(s.people, t)
  const chat = t ? s.messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled').slice(-2) : []
  const pick = (key: string) => {
    if (g) s.updateGoal(g.id, { icon: key, glyph: '' })
    else if (t) s.updateTask(t.id, { icon: key, glyph: '', photo: undefined })
    setPics(false)
  }

  return (
    <Sheet title={r.kind === 'goal' ? 'Проект' : 'Дело'} onClose={onClose}>
      <div
        className="story"
        onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
        onTouchEnd={(e) => {
          const st = touch.current
          touch.current = null
          if (!st) return
          const dx = e.changedTouches[0].clientX - st.x
          const dy = e.changedTouches[0].clientY - st.y
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1)
        }}
      >
        {rings.length > 1 && (
          <div className="sbars" role="tablist" aria-label="Дела в ленте">
            {rings.map((x, i) => (
              <button key={x.ring.id} role="tab" aria-selected={i === index} aria-label={x.ring.title} className={`sbar ${i < index ? 'past' : i === index ? 'cur' : ''}`} onClick={() => go(i - index)}><i /></button>
            ))}
          </div>
        )}
        <div className="shead">
          <StoryRing it={it} s={s} size={56} />
          <div className="grow">
            {edit !== null ? (
              <form onSubmit={(e) => { e.preventDefault(); const v = edit.trim(); if (v) { if (g) s.updateGoal(g.id, { title: v }); else if (t) s.updateTask(t.id, { title: v }, 'Название изменено') } setEdit(null) }}>
                <input className="inp stitle-inp" autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} onBlur={(e) => e.currentTarget.form?.requestSubmit()} aria-label="Название" enterKeyHint="done" />
              </form>
            ) : (
              <h2><button className="stitle" onClick={() => r.kind !== 'memo' && setEdit(r.title)} aria-label={`${r.title}. Изменить название`}>{r.title}{r.kind !== 'memo' && <Pencil size={15} className="stitle-pen" />}</button></h2>
            )}
            <div className="small muted">{sub}{who === 'with' ? ' · обсудить' : ''}</div>
          </div>
        </div>

        {r.flag !== 'none' && (
          <div className={`sneed f-${r.flag}`}>
            <div className="sneed-t">{r.why}</div>
            <div className="row" style={{ gap: 8 }}>
              {act && act !== 'open' && <button className="btn dark" onClick={runAct}>{QUICK_LABEL[act]}</button>}
              <button className="btn line" onClick={() => (r.memoId ? s.openMemo(r.memoId) : t ? s.openTask(t.id) : g && s.openGoal(g.id))}>Подробнее</button>
            </div>
          </div>
        )}

        {t && (
          <div className="sacts" role="group" aria-label="Действия">
            <button className="sact" onClick={() => setAssign(true)}>
              <span className="sact-i">{p ? <span className="sact-av" style={{ background: faceBg(p.color) }}>{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}</span> : <UserPlus size={22} />}</span>
              {p ? firstName(p.name) : 'Поручить'}
            </button>
            <button className={`sact ${dates ? 'on' : ''}`} onClick={() => setDates((v) => !v)} aria-expanded={dates}>
              <span className="sact-i"><Clock size={22} /></span>{t.due ? fmtDue(t.due, t.hasTime, now) : 'Срок'}
            </button>
            {t.assigneeId ? (
              <button className="sact" onClick={() => s.remind(t.id)}><span className="sact-i"><Bell size={22} /></span>Напомнить</button>
            ) : t.status !== 'done' ? (
              <button className="sact" onClick={() => { s.setStatus(t.id, 'done'); s.say(`Готово: ${t.title}`); if (rings.length > 1) go(1); else onClose() }}><span className="sact-i ok"><Check size={22} strokeWidth={2.6} /></span>Готово</button>
            ) : null}
            <button className="sact" onClick={() => s.openTask(t.id)}><span className="sact-i"><Maximize2 size={20} /></span>Всё</button>
          </div>
        )}
        {t && dates && (
          <div className="sdates">
            {([['Сегодня', 0], ['Завтра', 1], ['Через 3 дня', 3], ['Через неделю', 7]] as const).map(([label, n]) => (
              <button key={label} className="pill" onClick={() => {
                const d = new Date(); d.setDate(d.getDate() + n)
                if (t.due && t.hasTime) { const o = new Date(t.due); d.setHours(o.getHours(), o.getMinutes(), 0, 0) } else d.setHours(12, 0, 0, 0)
                s.updateTask(t.id, { due: d.toISOString(), hasTime: !!t.hasTime }, `Срок: ${label.toLowerCase()}`)
                s.say(`Новый срок: ${fmtDue(d.toISOString(), !!t.hasTime)}`); setDates(false)
              }}>{label}</button>
            ))}
          </div>
        )}
        {assign && t && <Picker task={t} onClose={() => setAssign(false)} />}
        {t?.share && <SharedBox task={t} />}
        {t?.review && !t.review.answer && t.review.by !== 'me' && t.status !== 'done' && <ReviewCard task={t} />}

        {timeline && <section><h3 className="slabel">Ход дела</h3>{timeline}</section>}

        {cp && t && (
          <section>
            <h3 className="slabel">Переписка с {withName(firstName(cp.name))}</h3>
            {chat.map((m) => <div key={m.id} className={`bub ${m.from === 'them' ? 'b-them' : 'b-me'}`}>{m.text}</div>)}
            <form className="schat" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { s.tell(t.id, text); setText('') } }}>
              <input className="inp schat-inp" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Написать ${firstName(cp.name)}…`} aria-label={`Сообщение для ${cp.name}`} enterKeyHint="send" />
              <button className="schat-send" type="submit" disabled={!text.trim()} aria-label="Отправить"><Send size={20} /></button>
            </form>
            <button className="link" style={{ padding: 0 }} onClick={() => s.openChat(t.id)}>Весь чат · спросить ассистента</button>
          </section>
        )}
        {!cp && t && t.by !== 'assistant' && (
          <button className="chat-open" onClick={() => s.openChat(t.id)}>
            <Sparkles size={18} /><span className="grow"><b>Спросить ассистента</b><span className="tiny muted" style={{ display: 'block' }}>Знает весь проект: что сделать первым, что написать, где найти</span></span>
          </button>
        )}

        {t && <MediaSection task={t} />}

        {pics ? (
          <div className="spics" role="group" aria-label="Картинка в кольце">
            {t && <PhotoPick className="spic photo" label="Своё фото в кольце" onPick={(url) => { s.updateTask(t.id, { photo: url }, 'Фото в кольце'); setPics(false) }}><Camera size={20} /></PhotoPick>}
            {t?.photo && <button className="spic photo" aria-label="Убрать фото" onClick={() => { s.updateTask(t.id, { photo: undefined }); setPics(false) }}><X size={20} /></button>}
            {canDraw() && (t || g) && <button className="spic redraw" aria-label="Нарисовать значок заново" title="Нарисовать заново"
              onClick={() => { if (g) requestGlyph('goal', g, true); else if (t) requestGlyph('task', t, true); s.say('Рисую новый значок под это дело'); setPics(false) }}><Sparkles size={20} strokeWidth={1.6} /></button>}
            {Object.entries(STORY_ICONS).map(([k, I]) => (
              <button key={k} className="spic" onClick={() => pick(k)} aria-label={`Картинка: ${k}`}><I size={20} strokeWidth={1.6} /></button>
            ))}
          </div>
        ) : (r.kind !== 'memo' && <button className="link muted" onClick={() => setPics(true)}>Фото или значок в кольце</button>)}

        <div className="sfoot">
          {g && <button className="btn dark big" onClick={() => s.openGoal(g.id)}>Весь план</button>}
          {rings.length > 1 && <button className="btn line" onClick={() => go(1)} aria-label="Следующее дело">Дальше ›</button>}
        </div>
        {t && <DeleteTask t={t} s={s} onGone={() => { if (rings.length > 1) go(1); else onClose() }} />}
      </div>
    </Sheet>
  )
}

/** Удалить дело из листа истории: тихая ссылка, подтверждение одним нажатием, вернуть — в уведомлении. */
function DeleteTask({ t, s, onGone }: { t: Task; s: S; onGone: () => void }) {
  const [ask, setAsk] = useState(false)
  const p = t.assigneeId ? s.people.find((x) => x.id === t.assigneeId) : undefined
  if (!ask) return <button className="sdel" onClick={() => setAsk(true)}><Trash2 size={16} /> Удалить дело</button>
  return (
    <div className="sdel-ask" role="group" aria-label="Удалить дело?">
      <span>{p && t.status !== 'done' ? `Это дело делает ${firstName(p.name)}. Удалить? Если уже писали, подготовлю сообщение «отбой».` : 'Удалить дело? Вернуть можно в течение нескольких секунд.'}</span>
      <span className="row" style={{ gap: 8 }}>
        <button className="btn danger" onClick={() => { s.removeTask(t.id); onGone() }}>Удалить</button>
        <button className="btn line" onClick={() => setAsk(false)}>Отмена</button>
      </span>
    </div>
  )
}
