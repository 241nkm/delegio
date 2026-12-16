// Колесо времени напоминания: день · час · минуты. Прокрутка с защёлкой, как будильник в телефоне.
// Значение приходит снаружи (из фразы или предложенное), а поворот колеса сообщает новое время.
import { useEffect, useMemo, useRef } from 'react'

const ROW = 36
const DAYS = 31
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

const dayStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }

export function dayLabel(i: number, base = new Date()): string {
  if (i === 0) return 'Сегодня'
  if (i === 1) return 'Завтра'
  const d = dayStart(base); d.setDate(d.getDate() + i)
  return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`
}

function Col({ items, index, onPick, label, wide }: { items: string[]; index: number; onPick: (i: number) => void; label: string; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const own = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  // Значение поменялось снаружи: ставим колесо без анимации, не вызывая onPick
  useEffect(() => {
    const el = ref.current
    if (!el || own.current) { own.current = false; return }
    el.scrollTop = index * ROW
  }, [index])
  const onScroll = () => {
    const el = ref.current
    if (!el) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ROW)))
      if (i !== index) { own.current = true; onPick(i) }
    }, 90)
  }
  return (
    <div className={`tw-col ${wide ? 'wide' : ''}`} ref={ref} onScroll={onScroll} role="listbox" aria-label={label} tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const i = Math.max(0, Math.min(items.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))); onPick(i) }
      }}>
      <div className="tw-pad" />
      {items.map((x, i) => (
        <div key={x + i} className={`tw-it ${i === index ? 'on' : ''}`} role="option" aria-selected={i === index}
          onClick={() => onPick(i)}>{x}</div>
      ))}
      <div className="tw-pad" />
    </div>
  )
}

/** Колесо: день (сегодня … +30), час, минуты шагом 5. */
export function TimeWheel({ value, onChange, now = new Date() }: { value: Date; onChange: (d: Date) => void; now?: Date }) {
  const base = dayStart(now)
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => dayLabel(i, now)), [base.getTime()]) // eslint-disable-line react-hooks/exhaustive-deps
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), [])
  const mins = useMemo(() => Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0')), [])
  const di = Math.max(0, Math.min(DAYS - 1, Math.round((dayStart(value).getTime() - base.getTime()) / 864e5)))
  const hi = value.getHours()
  const mi = Math.min(11, Math.round(value.getMinutes() / 5))
  const make = (d: number, h: number, m: number) => { const x = new Date(base); x.setDate(x.getDate() + d); x.setHours(h, m * 5, 0, 0); return x }
  return (
    <div className="tw" aria-label="Когда напомнить">
      <div className="tw-band" aria-hidden="true" />
      <Col label="День" items={days} index={di} wide onPick={(i) => onChange(make(i, hi, mi))} />
      <Col label="Час" items={hours} index={hi} onPick={(i) => onChange(make(di, i, mi))} />
      <span className="tw-sep" aria-hidden="true">:</span>
      <Col label="Минуты" items={mins} index={mi} onPick={(i) => onChange(make(di, hi, i))} />
    </div>
  )
}
