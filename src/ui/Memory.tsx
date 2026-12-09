// «Память»: сроки, документы и даты, которые ассистент держит за владельца.
// О приближающемся сроке он напоминает заранее и сразу предлагает готовое действие.

import { useMemo, useState } from 'react'
import { MEMO_KINDS } from '../ai/life'
import { memoAlert, memoBody, memoTitle, nextBirthday } from '../core/feed'
import { firstName, fmtDate, fmtDue, fmtLeft, toDateInput } from '../lib/format'
import { useStore } from '../store'
import type { Memo } from '../types'
import { Sheet, Tag, useNow } from './kit'

export function Memory() {
  const now = useNow()
  const memos = useStore((s) => s.memos)
  const tasks = useStore((s) => s.tasks)
  const people = useStore((s) => s.people)
  const a = useStore.getState
  const [done, setDone] = useState<{ id: string; text: string }[]>([])

  const alerts = useMemo(() => memos.map((m) => memoAlert(m, { tasks, people }, now)).sort((x, y) => x.days - y.days), [memos, tasks, people, now])
  const active = alerts.filter((x) => x.active)
  const dates = useMemo(
    () => people.map((p) => ({ p, b: nextBirthday(p.birthday, now) })).filter((x): x is { p: (typeof people)[number]; b: NonNullable<ReturnType<typeof nextBirthday>> } => !!x.b).sort((x, y) => x.b.days - y.b.days),
    [people, now],
  )
  const act = (id: string, run: () => void) => {
    const before = a().ui.toast
    run()
    const after = a().ui.toast
    if (after && after !== before) {
      setDone((d) => [{ id, text: after.text }, ...d.filter((x) => x.id !== id)].slice(0, 3))
      if (!after.action) useStore.setState((s) => ({ ui: { ...s.ui, toast: null } }))
    }
  }

  return (
    <section className="in" aria-label="Память" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ marginBottom: 4 }}>
        <h1 className="page-h">Память</h1>
        <p className="page-p">Сроки, документы и даты, которые я держу за вас. Напоминаю заранее и сразу предлагаю готовое решение.</p>
      </div>

      {done.filter((d) => !active.some((x) => x.memo.id === d.id)).map((d) => <div className="done-line in" key={d.id}>✓ {d.text}</div>)}
      {active.map((al) => (
        <div className="card dec in" key={al.memo.id}>
          <div className="txt">
            <div className="head"><Tag tone={al.days <= 7 ? 'risk' : 'plain'}>{al.days < 0 ? 'Истёк' : 'Скоро'}</Tag><span className="ttl">{memoTitle(al)}</span></div>
            <div className="body">{memoBody(al, now)}</div>
            <button className="link muted" style={{ padding: '4px 0 0' }} onClick={() => (al.memo.termMonths ? act(al.memo.id, () => a().renewMemo(al.memo.id)) : a().openMemo(al.memo.id))}>Уже продлено: запомнить новый срок</button>
          </div>
          <div className="acts">
            {al.helper
              ? <button className="btn dark" onClick={() => act(al.memo.id, () => a().memoToTask(al.memo.id, al.helper!.person.id))}>Поручить: {firstName(al.helper.person.name)}</button>
              : <button className="btn dark" onClick={() => act(al.memo.id, () => a().memoToTask(al.memo.id))}>Поставить дело</button>}
            {al.helper && <button className="btn line" onClick={() => act(al.memo.id, () => a().memoToTask(al.memo.id))}>Сделаю сам</button>}
            <button className="btn line" onClick={() => act(al.memo.id, () => a().snoozeMemo(al.memo.id))}>Позже</button>
          </div>
        </div>
      ))}

      <div className="sec-head" style={{ marginTop: 14, marginBottom: 0 }}>
        <h2 className="sec-h">Всё, что я помню · {memos.length}</h2>
        <button className="link" onClick={() => {
          const d = new Date(now)
          d.setFullYear(d.getFullYear() + 1)
          const m = a().addMemo({ title: 'Новый срок', until: d.toISOString() })
          a().openMemo(m.id)
        }}>Добавить срок</button>
      </div>
      {alerts.length > 0 && (
        <div className="card" style={{ padding: '4px 16px' }}>
          {alerts.map((al) => (
            <button key={al.memo.id} className="logrow hover-row" style={{ width: '100%', border: 0, borderBottom: '1px solid var(--line)', background: 'none', textAlign: 'left', alignItems: 'center', gap: 10 }} onClick={() => a().openMemo(al.memo.id)}>
              <span className="t"><b style={{ fontWeight: 600 }}>{al.memo.title}</b><span className="small muted"> · до {fmtDate(al.memo.until, now)}</span></span>
              {al.task ? <Tag tone="check">дело в плане</Tag> : al.memo.snoozeUntil && new Date(al.memo.snoozeUntil) > now ? <span className="tiny muted">напомню {fmtDue(al.memo.snoozeUntil, false, now)}</span> : null}
              <span className={`small ${al.days <= 7 ? 'bad' : 'muted'}`} style={{ fontWeight: al.days <= 30 ? 600 : 400, whiteSpace: 'nowrap' }}>{fmtLeft(al.memo.until, now)}</span>
            </button>
          ))}
        </div>
      )}
      {!memos.length && (
        <div className="card empty">
          Пока пусто. Скажите в строке внизу, например: «Оформил ОСАГО на машину» или «Загранпаспорт действует до 12 мая 2031». Срок посчитаю сам и напомню заранее.
        </div>
      )}

      {dates.length > 0 && (
        <>
          <h2 className="sec-h" style={{ marginTop: 14 }}>Дни рождения</h2>
          <div className="card" style={{ padding: '4px 16px' }}>
            {dates.map(({ p, b }) => (
              <button key={p.id} className="logrow hover-row" style={{ width: '100%', border: 0, borderBottom: '1px solid var(--line)', background: 'none', textAlign: 'left', alignItems: 'center' }} onClick={() => a().openPerson(p.id)}>
                <span className="t"><b style={{ fontWeight: 600 }}>{p.name}</b><span className="small muted"> · {fmtDate(b.date.toISOString(), now)}</span></span>
                <span className={`small ${b.days <= 7 ? 'bad' : 'muted'}`} style={{ fontWeight: b.days <= 7 ? 600 : 400, whiteSpace: 'nowrap' }}>{fmtLeft(b.date.toISOString(), now)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

const LEADS = [3, 7, 14, 30, 60, 90, 240]

export function MemoSheet({ memo }: { memo: Memo }) {
  const now = useNow()
  const spaces = useStore((s) => s.spaces)
  const tasks = useStore((s) => s.tasks)
  const people = useStore((s) => s.people)
  const a = useStore.getState
  const [confirm, setConfirm] = useState(false)
  const set = (patch: Partial<Memo>) => a().updateMemo(memo.id, patch)
  const al = memoAlert(memo, { tasks, people }, now)
  const kind = MEMO_KINDS.find((k) => k.kind === memo.kind)

  return (
    <Sheet title="Срок в памяти" onClose={() => a().openMemo(null)}>
      <div>
        <input className="title-inp" value={memo.title} onChange={(e) => set({ title: e.target.value })} aria-label="Что помнить" />
        <div className={`small ${al.days <= 7 ? 'bad' : 'muted'}`}>Срок {fmtLeft(memo.until, now)}{kind ? ` · ${kind.title.toLowerCase()}` : ''}</div>
      </div>
      {memo.note && <div className="note">{memo.note}</div>}
      <div className="two">
        <div className="field">
          <label htmlFor="m-until">Действует до</label>
          <input id="m-until" className="inp" type="date" value={toDateInput(memo.until)} onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-').map(Number); set({ until: new Date(y, m - 1, d, 12).toISOString(), snoozeUntil: undefined, note: 'Срок назван вами.' }) } }} />
        </div>
        <div className="field">
          <label htmlFor="m-lead">Напомнить за</label>
          <select id="m-lead" className="inp" value={memo.leadDays} onChange={(e) => set({ leadDays: Number(e.target.value), snoozeUntil: undefined })}>
            {[...new Set([...LEADS, memo.leadDays])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n >= 60 ? `${Math.round(n / 30)} мес.` : `${n} дн.`}</option>)}
          </select>
        </div>
      </div>
      <div className="two">
        <div className="field">
          <label htmlFor="m-term">Обычно продлевается на, мес.</label>
          <input id="m-term" className="inp" type="number" min={0} max={240} value={memo.termMonths ?? ''} onChange={(e) => set({ termMonths: Number(e.target.value) || undefined })} placeholder="12" />
        </div>
        <div className="field">
          <label htmlFor="m-space">Где</label>
          <select id="m-space" className="inp" value={memo.spaceId} onChange={(e) => set({ spaceId: e.target.value })}>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>
      {al.todo.length > 0 && (
        <div className="field">
          <span className="label">Что я поставлю в дело, когда придёт время</span>
          <ol className="small" style={{ margin: 0, paddingLeft: 20, color: 'var(--text2)' }}>{al.todo.map((x) => <li key={x}>{x}</li>)}</ol>
        </div>
      )}
      {al.task && (
        <div className="note ai">Дело уже в плане: <button className="link" style={{ padding: 0 }} onClick={() => a().openTask(al.task!.id)}>{al.task.title}</button></div>
      )}
      <div className="row">
        {!al.task && <button className="btn dark" onClick={() => a().memoToTask(memo.id)}>Поставить дело сейчас</button>}
        {memo.termMonths ? <button className="btn line" onClick={() => a().renewMemo(memo.id)}>Продлено на {memo.termMonths} мес.</button> : null}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {confirm ? (
          <span className="row"><button className="btn danger" onClick={() => a().deleteMemo(memo.id)}>Забыть</button><button className="btn line" onClick={() => setConfirm(false)}>Отмена</button></span>
        ) : (
          <button className="link muted" onClick={() => setConfirm(true)}>Больше не помнить</button>
        )}
      </div>
    </Sheet>
  )
}
