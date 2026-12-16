// Общие элементы интерфейса: кольцо и линия «Пульса», метки, панель справа, выбор исполнителя.

import { Check as CheckIcon, CheckCheck, Hand, X, Zap } from 'lucide-react'
import { STEPS, stageRank, type StageInfo } from '../core/delegation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { handoff } from '../core/channels'
import type { Tone } from '../core/pulse'
import type { Flag } from '../core/rings'
import { initials } from '../lib/format'
import { useStore } from '../store'
import type { Message, Person } from '../types'

const STROKE: Record<Tone, string> = { ok: 'var(--ok)', mid: 'var(--accent)', bad: 'var(--bad2)', none: '#C9CBD3' }
// Дорожка кольца — светлая ступень того же цвета: состояние читается по всему кругу
const TRACK: Record<Tone, string> = { ok: 'var(--ok-soft)', mid: 'var(--accent-soft)', bad: 'var(--bad-soft)', none: 'var(--line)' }

/** Текущее время, которое обновляется раз в минуту: от него считаются сроки и «сейчас». */
export function useNow(stepMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), stepMs)
    return () => clearInterval(id)
  }, [stepMs])
  return now
}

/** Кольцо: доля дел, сделанных вовремя. Внутри — инициалы человека. */
export function Ring({ pct, tone, label, size = 56 }: { pct: number | null; tone: Tone; label: string; size?: number }) {
  const w = size >= 56 ? 4 : 3.5
  const r = size / 2 - w / 2 - 1
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={TRACK[tone]} strokeWidth={w} />
        {pct !== null && pct > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={STROKE[tone]} strokeWidth={w} strokeLinecap="round" pathLength={100} strokeDasharray={`${Math.min(pct, 99.5)} 100`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      <span className="ini" style={{ fontSize: size >= 56 ? 14 : 13 }}>{label}</span>
    </span>
  )
}

/**
 * Кольцо дела в списках: монохром, лаймовая дуга — сколько пройдено. Ваш ход — чёрная дорожка,
 * застряло — пунктир, готово — галочка. Ни процентов, ни точек.
 */
export function TaskRing({ pct, flag, size = 72 }: { pct: number; flag: Flag; size?: number }) {
  const w = size >= 72 ? 4 : 3
  const r = size / 2 - w / 2 - 1
  const done = pct >= 100
  const track = flag === 'you' && !done ? '#0B0B0C' : '#E6E6E8'
  const icon = Math.round(size * 0.4)
  return (
    <span className="ring" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={flag === 'stuck' && !done ? '#9A9AA0' : track} strokeWidth={flag === 'stuck' && !done ? 1.6 : w} strokeDasharray={flag === 'stuck' && !done ? '3 4' : undefined} />
        {pct > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#C6F432" strokeWidth={w} strokeLinecap="round" pathLength={100} strokeDasharray={`${Math.min(pct, 99.9)} 100`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      </svg>
      <span className="ini">
        {done ? <CheckIcon size={icon} strokeWidth={2.6} color="#0B0B0C" />
          : flag === 'stuck' ? <span className="rbang">!</span> : null}
      </span>
    </span>
  )
}

/** Линия за 8 недель: доля дел в срок. Последняя точка отмечена. */
export function Spark({ points, tone, width = 120, height = 36 }: { points: (number | null)[]; tone: Tone; width?: number; height?: number }) {
  const vals = points.filter((p): p is number => p !== null)
  const label = vals.length ? `Вовремя по неделям: ${points.map((p) => (p === null ? 'нет данных' : p + '%')).join(', ')}` : 'Данных за 8 недель пока нет'
  if (vals.length < 2)
    return (
      <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <line x1="4" x2={width - 4} y1={height / 2} y2={height / 2} stroke="#DCDCE3" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />
      </svg>
    )
  const lo = Math.min(50, Math.floor(Math.min(...vals) / 10) * 10)
  const pad = 5
  const x = (i: number) => pad + (i * (width - pad * 2)) / (points.length - 1)
  const y = (v: number) => pad + (1 - (v - lo) / (100 - lo)) * (height - pad * 2)
  const pts = points.map((p, i) => (p === null ? null : ([x(i), y(p)] as const))).filter((p): p is readonly [number, number] => !!p)
  const last = pts[pts.length - 1]
  return (
    <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <polyline points={pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')} fill="none" stroke={STROKE[tone]} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="4" fill={STROKE[tone]} stroke="var(--card)" strokeWidth="2" />
    </svg>
  )
}

export function Tag({ tone, children }: { tone?: 'risk' | 'check' | 'plain' | 'good'; children: ReactNode }) {
  return <span className={`tag ${tone && tone !== 'plain' ? 't-' + tone : ''}`}>{children}</span>
}

/** Кружок-отметка «сделано». */
export function Check({ on, ai, onClick, label }: { on: boolean; ai?: boolean; onClick?: () => void; label: string }) {
  return (
    <button className={`check ${on ? (ai ? 'ai' : 'on') : ''}`} onClick={onClick} disabled={!onClick} style={!onClick ? { opacity: 1 } : undefined} aria-label={label} aria-pressed={on}>
      <CheckIcon size={13} strokeWidth={3} />
    </button>
  )
}

/**
 * Отметка поручения вместо кружка «сделано»: пунктир — ещё не отправлено, одна серая галочка — отправлено,
 * две — взято в работу, синяя ладонь — сдано и ждёт вашей приёмки, зелёная — принято.
 * Нажатие открывает дело: закрыть чужое дело можно только приёмкой.
 */
export function StageMark({ info, onClick, label }: { info: StageInfo; onClick?: () => void; label: string }) {
  const s = info.stage
  return (
    <button className={`check st-${s}`} onClick={onClick} disabled={!onClick} style={!onClick ? { opacity: 1 } : undefined} aria-label={`${label}: ${info.short}`} title={info.short}>
      {s === 'done' ? <CheckIcon size={13} strokeWidth={3} />
        : s === 'review' ? <Hand size={12} strokeWidth={2.4} />
        : s === 'taken' ? <CheckCheck size={14} strokeWidth={2.6} />
        : s === 'sent' ? <CheckIcon size={13} strokeWidth={2.6} />
        : null}
    </button>
  )
}

/** Лента поручения в карточке: Отправлено → В работе → Сдано → Принято. */
export function StageTrack({ info }: { info: StageInfo }) {
  const r = stageRank(info.stage)
  return (
    <div className="stage-track" role="list" aria-label="Где поручение">
      {STEPS.map((x) => {
        const on = r >= stageRank(x.stage)
        const now = info.stage === x.stage
        return (
          <span key={x.stage} role="listitem" className={`st ${on ? 'on' : ''} ${now ? 'now' : ''} ${now && x.stage === 'review' ? 'you' : ''}`} aria-current={now ? 'step' : undefined}>
            <i aria-hidden="true">{on ? (x.stage === 'taken' ? <CheckCheck size={12} strokeWidth={2.8} /> : x.stage === 'review' && now ? <Hand size={11} strokeWidth={2.6} /> : <CheckIcon size={12} strokeWidth={3} />) : null}</i>
            {x.label}
          </span>
        )
      })}
    </div>
  )
}

/** Панель справа (на телефоне — снизу) для дела, человека или записи. */
/** Сколько листов открыто: замок прокрутки снимается, только когда закрылся последний. */
let lockCount = 0

/** tall — лист сразу во всю высоту: на телефоне он не растёт вверх, пока под полем ввода появляется разметка. */
export function Sheet({ title, onClose, children, actions, tall }: { title?: string; onClose: () => void; children: ReactNode; actions?: ReactNode; tall?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  // onClose приходит новой функцией при каждой отрисовке. Эффект не должен перезапускаться от этого:
  // иначе фокус после каждой буквы уходил на сам лист и клавиатура телефона закрывалась.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    // Настоящий замок прокрутки: в iOS Safari overflow:hidden не держит страницу под листом,
    // и при открытой клавиатуре страница уезжала вместе с полем ввода.
    const b = document.body.style
    const prev = { overflow: b.overflow, position: b.position, top: b.top, width: b.width }
    const y = window.scrollY
    lockCount++
    if (lockCount === 1) Object.assign(b, { overflow: 'hidden', position: 'fixed', top: `-${y}px`, width: '100%' })
    ref.current?.focus({ preventScroll: true })
    // Поле в фокусе всегда остаётся в видимой части экрана, даже когда под ним вырастает разметка
    const keep = () => requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || !ref.current?.contains(el) || el === ref.current) return
      const vv = window.visualViewport
      const r = el.getBoundingClientRect()
      const top = vv ? vv.offsetTop : 0
      const bottom = top + (vv ? vv.height : window.innerHeight)
      if (r.top < top + 8 || r.bottom > bottom - 8) el.scrollIntoView({ block: 'nearest' })
    })
    const node = ref.current
    node?.addEventListener('focusin', keep)
    node?.addEventListener('input', keep)
    window.visualViewport?.addEventListener('resize', keep)
    return () => {
      document.removeEventListener('keydown', onKey)
      node?.removeEventListener('focusin', keep)
      node?.removeEventListener('input', keep)
      window.visualViewport?.removeEventListener('resize', keep)
      lockCount--
      if (lockCount === 0) { Object.assign(b, prev); window.scrollTo(0, y) }
    }
  }, [])
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className={`sheet${tall ? ' tall' : ''}`} role="dialog" aria-modal="true" aria-label={title ?? 'Подробности'} ref={ref} tabIndex={-1}>
        <div className="sheet-head">
          <span className="label">{title}</span>
          <span className="row">
            {actions}
            <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><X size={20} /></button>
          </span>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </>
  )
}

/**
 * Кнопки для готового сообщения: открыть чат с текстом, скопировать, отметить «сказал сам», не отправлять.
 * Мессенджеры к ассистенту ещё не подключены, поэтому последнее нажатие «Отправить» делает владелец.
 */
export function SendButtons({ message, person, small }: { message: Message; person: Person; small?: boolean }) {
  const a = useStore.getState
  const h = handoff(person, message.text)
  const flat = { padding: 0 }
  return (
    <span className="row" style={{ gap: small ? 12 : 8 }}>
      <button className={small ? 'link' : 'btn dark'} style={small ? flat : undefined} onClick={() => a().handOff(message.id)}>{h.label}</button>
      {h.url && <button className={small ? 'link' : 'btn line'} style={small ? flat : undefined} onClick={() => a().handOff(message.id, 'copy')}>Скопировать</button>}
      {/* Второстепенные действия остаются тихими ссылками, чтобы главным было одно нажатие */}
      <button className="link muted" style={small ? flat : { padding: '0 4px' }} onClick={() => a().handOff(message.id, 'said')}>Сказал сам</button>
      <button className="link muted" style={small ? flat : { padding: '0 4px' }} onClick={() => a().skipMessage(message.id)}>Не отправлять</button>
    </span>
  )
}

export interface OwnerOption {
  id: string
  label: string
  hint?: string
  on?: boolean
}

/**
 * Метка исполнителя: «⚡ Ассистент» (чёрная плашка), «Я» или «→ Имя».
 * Нажатие на метку переключает по кругу, стрелка рядом открывает полный список людей.
 */
export function OwnerLabel({ kind, text, title, onCycle, options, onPick, groups, onAdd }: {
  kind: 'ai' | 'me' | 'them' | 'gap'
  text: string
  /** Пояснение к метке, если короткого текста мало. */
  title?: string
  onCycle?: () => void
  options?: OwnerOption[]
  onPick?: (id: string) => void
  /** Подписи групп в списке: индекс первого пункта группы → заголовок. */
  groups?: Record<number, string>
  /** Добавить нового человека прямо из списка и сразу поручить ему. */
  onAdd?: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | TouchEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const cls = kind === 'me' ? '' : kind
  const label = kind === 'ai' ? <><Zap size={12} strokeWidth={2.4} fill="currentColor" aria-hidden="true" /> {text.replace(/^⚡\s*/, '')}</> : text
  if (!onCycle && !options) return <span className="owner-wrap"><span className={`owner static ${cls}`}>{label}</span></span>
  return (
    <div className="owner-wrap" ref={wrap}>
      <button className={`owner ${cls}`} onClick={onCycle ?? (() => setOpen((v) => !v))} aria-label={`Исполнитель: ${title ?? text}. Нажмите, чтобы поменять`} title={title ?? text}>{label}</button>
      {options && onCycle && <button className="owner-more" onClick={() => setOpen((v) => !v)} aria-label="Выбрать исполнителя из списка" aria-expanded={open}>▾</button>}
      {open && options && (
        <div className="pop" role="menu">
          <div className="pop-head">Кто делает?</div>
          {options.map((o, i) => (
            <div key={o.id}>
              {groups?.[i] && <div className="cap">{groups[i]}</div>}
              <button role="menuitem" className={o.on ? 'on' : ''} onClick={() => { setOpen(false); onPick?.(o.id) }}>
                {o.label}
                {o.hint && <small>{o.hint}</small>}
              </button>
            </div>
          ))}
          {onAdd && (
            <form className="pop-add" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onAdd(name.trim()); setName(''); setOpen(false) } }}>
              <input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Новый человек: имя" aria-label="Имя нового человека" />
              <button className="btn dark" type="submit" disabled={!name.trim()}>Поручить</button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}

/** Подпись кружка: инициалы человека; у владельца — его инициалы или «Я», пока имя не названо. */
export const ringLabel = (name: string | null, owner = ''): string => (name === null ? (owner.trim() ? initials(owner) : 'Я') : initials(name))

/** Доля из трёх частей: кто сколько сделал в проекте. Тонкая полоса без подписей, цифры рядом. */
export function Bar3({ ai, me, team, label }: { ai: number; me: number; team: number; label: string }) {
  const parts = [
    { w: ai, c: 'var(--accent)' },
    { w: me, c: 'var(--ink)' },
    { w: team, c: 'var(--amber)' },
  ].filter((p) => p.w > 0)
  return (
    <span className="bar3" role="img" aria-label={label}>
      {parts.map((p, i) => <span key={i} style={{ width: `${p.w}%`, background: p.c }} />)}
    </span>
  )
}

export function Legend({ ai, me, team }: { ai?: number; me?: number; team?: number }) {
  const n = (v?: number) => (v === undefined ? '' : ` · ${v}`)
  return (
    <div className="legend">
      <span><i className="dot" style={{ background: 'var(--accent)' }} />сделал ассистент{n(ai)}</span>
      <span><i className="dot" style={{ background: 'var(--ink)' }} />сделали вы{n(me)}</span>
      <span><i className="dot" style={{ background: 'var(--amber)' }} />сделала команда{n(team)}</span>
    </div>
  )
}
