// Ввод дела по сложности (v8).
// Напоминание — сразу время (и место, если оно прозвучало). Дело — «Сделаю сам / Поручить / Разложить на карту».
// «Поручить» — одному, нескольким вместе с главным или каждому свою часть (это уже дорожная карта).

import { useState } from 'react'
import type { Candidate } from '../ai/roles'
import type { Person } from '../types'
import { firstName, initials } from '../lib/format'
import { Sheet } from './kit'

export interface Over { who?: string; withIds?: string[] }

export interface RemindTime { label: string; at: Date; suggest?: boolean }

const at = (base: Date, days: number, h: number, m = 0) => { const d = new Date(base); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d }

/** Время для напоминания: через час, вечер сегодня (когда обычно выходят с работы), завтра утром. Первое подходящее — совет. */
export function remindTimes(now = new Date()): RemindTime[] {
  const h = now.getHours()
  const inHour = new Date(now.getTime() + 60 * 60e3)
  inHour.setMinutes(Math.ceil(inHour.getMinutes() / 5) * 5, 0, 0)
  const out: RemindTime[] = [{ label: 'Через час', at: inHour }]
  if (h < 17) out.push({ label: 'Сегодня в 18:00', at: at(now, 0, 18), suggest: true })
  else if (h < 21) out.push({ label: `Сегодня в ${h + 2}:00`, at: at(now, 0, h + 2), suggest: true })
  out.push({ label: 'Завтра утром', at: at(now, 1, 9), suggest: h >= 21 })
  return out
}

export type DelegMode = 'one' | 'together' | 'parts'

/** Лист «Поручить»: кому и как. Сверху режим, ниже люди — сначала те, кто подходит делу, с причиной. */
export function DelegateSheet({ title, people, fit, onOne, onTogether, onParts, onClose }: {
  title: string
  people: Person[]
  fit: Candidate[]
  onOne: (id: string) => void
  onTogether: (main: string, others: string[]) => void
  onParts: () => void
  onClose: () => void
}) {
  const [mode, setMode] = useState<DelegMode>('one')
  const [picked, setPicked] = useState<string[]>(fit[0] ? [fit[0].person.id] : [])
  const why = (id: string) => fit.find((c) => c.person.id === id)?.why.split(' · ').slice(0, 2).join(' · ')
  const order = [...fit.map((c) => c.person), ...people.filter((p) => !fit.some((c) => c.person.id === p.id))]
  const toggle = (id: string) => {
    if (mode === 'one') { setPicked([id]); return }
    setPicked((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]))
  }
  const name = (id: string) => firstName(people.find((p) => p.id === id)?.name ?? '')
  const summary = mode === 'parts'
    ? 'Разложу дело на этапы, и каждому достанется своя часть со сроком. Вам — один общий прогресс.'
    : mode === 'together' && picked.length > 1
      ? `Главный — ${name(picked[0])}, помогают ${picked.slice(1).map(name).join(', ')}. Все видят дело и переписку.`
      : picked.length ? `${name(picked[0])} получит «${title}» с планом шагов. Ответ вернётся в карточку дела.` : 'Выберите, кому поручить.'
  const go = () => {
    if (mode === 'parts') { onParts(); return }
    if (!picked.length) return
    if (mode === 'together' && picked.length > 1) onTogether(picked[0], picked.slice(1))
    else onOne(picked[0])
  }
  const label = mode === 'parts' ? 'Разложить и раздать' : mode === 'together' && picked.length > 1 ? `Поручить ${picked.length === 2 ? 'двоим' : picked.length === 3 ? 'троим' : `${picked.length} людям`}` : picked.length ? `Поручить: ${name(picked[0])}` : 'Поручить'
  return (
    <Sheet title="Поручить" onClose={onClose}>
      <div className="lv-deleg">
        <div className="lv-what">{title}</div>
        <div className="seg" role="tablist" aria-label="Как поручить">
          {([['one', 'Одному'], ['together', 'Нескольким'], ['parts', 'Каждому свою часть']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); if (k === 'one') setPicked((xs) => xs.slice(0, 1)) }}>{l}</button>
          ))}
        </div>
        {mode !== 'parts' && (
          <>
            <div className="lv-sub">{fit.length ? 'Подходят лучше всего' : 'Кому'}{mode === 'together' ? ' · первый выбранный — главный' : ''}</div>
            <div className="lv-ppl">
              {order.map((p) => {
                const on = picked.includes(p.id)
                const main = mode === 'together' && picked[0] === p.id && picked.length > 1
                return (
                  <button key={p.id} className={`lv-pp ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(p.id)}>
                    <span className="dc-av">{p.photo ? <img src={p.photo} alt="" /> : initials(p.name)}</span>
                    <span className="lv-pt"><b>{p.name}{p.role ? ` · ${p.role.toLowerCase()}` : ''}</b><span>{why(p.id) ?? (p.channel === 'app' ? 'в приложении' : 'сообщение уйдёт в мессенджер')}</span></span>
                    {main && <span className="lv-main">главный</span>}
                    <span className={`lv-sel ${on ? 'on' : ''}`} aria-hidden="true" />
                  </button>
                )
              })}
              {!order.length && <p className="tiny muted">В «Людях» пока никого. Скажите имя прямо во фразе: «Гульнара, подготовь КП» — я добавлю человека.</p>}
            </div>
          </>
        )}
        <div className="lv-sum"><small>Что уйдёт людям</small>{summary}</div>
        <button className="btn dark big lv-go" onClick={go} disabled={mode !== 'parts' && !picked.length}>{label}</button>
      </div>
    </Sheet>
  )
}
