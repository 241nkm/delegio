// «Понял так: N дел». Человек выгрузил всё из головы одной фразой — ассистент показывает список отдельных дел.
// Каждое можно поправить: название, срок колесом, кому, в какой проект; лишнее убрать крестиком.
// Ничего не теряется: непонятный кусок стоит строкой «Уточнить». Запись — одним нажатием, с «Отменить».

import { Check, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { parsePhrase, splitDeals, type ParseResult } from '../ai/parser'
import { parseDump, type DumpItem } from '../ai/brain/dump'
import { cloudReady } from '../ai/brain/cloud'
import { queueWorkup } from '../ai/brain/enhance'
import { senseOf } from '../ai/sense'
import { placeDeal, placeName, type Placement } from '../core/placement'
import { addFacts } from '../core/profile'
import { firstName, fmtDue, plural } from '../lib/format'
import { useStore } from '../store'
import { DealIcon } from './Story'
import { TimeWheel } from './TimeWheel'

interface Row {
  key: string
  title: string
  src: string
  when?: Date
  hasTime?: boolean
  who?: string
  place: Placement
  /** Человек выбрал проект сам: «проект» или «разовое». */
  goalPick?: string | null
  unclear?: string
  recur?: boolean
  item?: DumpItem
}

let seq = 0
const key = () => `d${++seq}`

/** Строка из куска речи: срок и человек — местным разбором, проект — по словам. */
function rowOf(text: string, item?: DumpItem): Row {
  const s = useStore.getState()
  const raw = item ? [item.title, item.when].filter(Boolean).join(' ') : text
  const r = parsePhrase(raw, { people: s.people, spaces: s.spaces, spaceId: s.ui.spaceId })
  const task = r.kind === 'task' ? r : null
  const whoAi = item?.who ? s.people.find((p) => firstName(p.name).toLowerCase() === item.who!.toLowerCase() || p.callName?.toLowerCase() === item.who!.toLowerCase())?.id : undefined
  const who = task?.assigneeId ?? whoAi
  const title = task?.title ?? item?.title ?? text
  return {
    key: key(), title, src: item?.src ?? text, when: task?.due, hasTime: task?.hasTime, who,
    place: placeDeal(title, who, s, item ? { goalId: item.goalId, conf: item.conf, why: item.why } : undefined, !!task?.recur),
    unclear: item?.unclear, recur: !!task?.recur, item,
  }
}

export function DumpReview({ text, onDone, onBack, saveRef }: { text: string; onDone: () => void; onBack: () => void; saveRef?: { current: (() => void) | null } }) {
  const people = useStore((s) => s.people)
  const names = useMemo(() => people.map((p) => firstName(p.name)), [people])
  const pieces = useMemo(() => splitDeals(text, names), [text, names])
  const [rows, setRows] = useState<Row[]>(() => pieces.map((p) => rowOf(p)))
  const [streaming, setStreaming] = useState(false)
  const [edit, setEdit] = useState<{ key: string; what: 'title' | 'when' | 'who' } | null>(null)
  const touched = useRef(new Set<string>())

  // ИИ разбирает сказанное: дела приходят по одному и заменяют местный разбор. Правки человека сохраняются по src.
  useEffect(() => {
    setRows(pieces.map((p) => rowOf(p)))
    if (!cloudReady()) return
    let live = true
    let first = true
    setStreaming(true)
    const id = window.setTimeout(() => {
      void parseDump(text, (it) => {
        if (!live) return
        setRows((cur) => {
          const kept = first ? cur.filter((r) => touched.current.has(r.key)) : cur
          first = false
          const same = kept.find((r) => touched.current.has(r.key) && (r.src === it.src || it.src.includes(r.src) || r.src.includes(it.src)))
          if (same) return kept
          return [...kept, rowOf(it.title, it)]
        })
      }).finally(() => { if (live) setStreaming(false) })
    }, 300)
    return () => { live = false; window.clearTimeout(id) }
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (k: string, p: Partial<Row>) => { touched.current.add(k); setRows((cur) => cur.map((r) => (r.key === k ? { ...r, ...p } : r))) }
  const drop = (k: string) => setRows((cur) => cur.filter((r) => r.key !== k))
  const goalOf = (r: Row) => (r.goalPick !== undefined ? r.goalPick ?? undefined : r.place.level === 'high' ? r.place.goalId : undefined)

  const save = () => {
    const s = useStore.getState()
    const list = rows.filter((r) => r.title.trim())
    if (!list.length) { onBack(); return }
    const before = new Set(s.tasks.map((t) => t.id))
    const made: string[] = []
    for (const r of list) {
      const base = parsePhrase(r.title, { people: s.people, spaces: s.spaces, spaceId: s.ui.spaceId })
      const res: ParseResult = base.kind === 'task'
        ? { ...base, due: r.when ?? base.due, hasTime: r.when ? !!r.hasTime : base.hasTime, assigneeId: r.who ?? base.assigneeId }
        : { kind: 'task', title: r.title, priority: 2, withIds: [], spaceId: s.ui.spaceId, due: r.when, hasTime: r.hasTime, assigneeId: r.who, recur: null } as ParseResult
      const goalId = goalOf(r)
      const g = goalId ? s.goals.find((x) => x.id === goalId) : undefined
      s.apply(g ? ({ ...res, spaceId: g.spaceId } as ParseResult) : res, r.src)
      const t = useStore.getState().tasks.find((x) => !before.has(x.id) && !made.includes(x.id))
      if (!t) continue
      made.push(t.id)
      const extra: Record<string, unknown> = {}
      if (goalId) extra.goalId = goalId
      if (r.unclear) extra.notes = [t.notes, `Уточнить: ${r.unclear}`].filter(Boolean).join('\n')
      if (!cloudReady()) extra.unsorted = true
      if (r.item?.options?.length) extra.prepared = { kind: 'list', title: 'Варианты', items: r.item.options, note: 'Предложил ассистент. Выберите или попросите другие.' }
      if (Object.keys(extra).length) s.updateTask(t.id, extra)
      if (r.item?.facts?.length) addFacts(r.item.facts, 'said')
    }
    // Покупки, выбор, поиск и поездки ассистент прорабатывает сам, по одному делу в фоне
    const work = list.map((r, i) => ({ r, id: made[i] })).filter((x) => x.id && x.r.item && (['buy', 'choose', 'find', 'trip'].includes(x.r.item.kind) || x.r.item.search)).map((x) => x.id)
    if (work.length) queueWorkup(work)
    const n = made.length
    useStore.getState().say(`Записал ${n} ${plural(n, ['дело', 'дела', 'дел'])}`, { label: 'Отменить', run: () => { for (const id of made) useStore.getState().deleteTask(id); useStore.getState().say('Отменено') } })
    onDone()
  }
  const asOne = () => {
    const s = useStore.getState()
    const r = parsePhrase(text, { people: s.people, spaces: s.spaces, spaceId: s.ui.spaceId })
    s.apply(r, text)
    onDone()
  }
  if (saveRef) saveRef.current = save

  const n = rows.length
  return (
    <div className="dump" aria-label="Понял так">
      <div className="dump-head">
        <b>{streaming && !rows.some((r) => r.item) ? `Разбираю… ${n}` : `Понял так: ${n} ${plural(n, ['дело', 'дела', 'дел'])}`}</b>
        {streaming && <i className="dots" aria-hidden="true"><b /><b /><b /></i>}
      </div>
      <ul className="dump-list">
        {rows.map((r) => {
          const sense = senseOf(r.title, { people, tasks: [], spaceId: '' })
          const who = people.find((p) => p.id === r.who)
          const g = goalOf(r)
          return (
            <li key={r.key} className={`dump-row ${r.unclear ? 'unclear' : ''}`}>
              <span className="dump-ic"><DealIcon icon={sense.icon} size={20} /></span>
              <div className="dump-mid">
                {edit?.key === r.key && edit.what === 'title'
                  ? <input className="inp" autoFocus value={r.title} onChange={(e) => patch(r.key, { title: e.target.value })} onBlur={() => setEdit(null)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(null) }} aria-label="Название дела" />
                  : <button className="dump-title" onClick={() => setEdit({ key: r.key, what: 'title' })}>{r.title}</button>}
                {r.unclear && <span className="dump-unclear">Уточнить: {r.unclear}</span>}
                <div className="dump-chips">
                  <button className={`chip sm ${r.when ? 'on' : ''}`} onClick={() => setEdit(edit?.key === r.key && edit.what === 'when' ? null : { key: r.key, what: 'when' })}>{r.when ? fmtDue(r.when.toISOString(), r.hasTime) : 'срок'}</button>
                  {people.length > 0 && <button className={`chip sm ${who ? 'on' : ''}`} onClick={() => setEdit(edit?.key === r.key && edit.what === 'who' ? null : { key: r.key, what: 'who' })}>{who ? `→ ${firstName(who.name)}` : 'кому'}</button>}
                  {r.goalPick === undefined && r.place.level === 'mid' && r.place.goalId ? (
                    <>
                      <button className="chip sm" onClick={() => patch(r.key, { goalPick: r.place.goalId })}>{placeName(r.place.goalId, useStore.getState())}</button>
                      <button className="chip sm" onClick={() => patch(r.key, { goalPick: null })}>Разовое</button>
                    </>
                  ) : g ? (
                    <button className="chip sm on" onClick={() => patch(r.key, { goalPick: null })} title="Нажмите, чтобы сделать разовым">{placeName(g, useStore.getState())}{r.place.why && r.goalPick === undefined ? <small> · {r.place.why}</small> : null}</button>
                  ) : null}
                </div>
                {edit?.key === r.key && edit.what === 'when' && (
                  <TimeWheel value={r.when ?? (() => { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); return d })()} onChange={(d) => patch(r.key, { when: d, hasTime: true })} />
                )}
                {edit?.key === r.key && edit.what === 'who' && (
                  <div className="dump-chips">
                    <button className={`chip sm ${!r.who ? 'on' : ''}`} onClick={() => { patch(r.key, { who: undefined }); setEdit(null) }}>Я сам</button>
                    {people.map((p) => <button key={p.id} className={`chip sm ${r.who === p.id ? 'on' : ''}`} onClick={() => { patch(r.key, { who: p.id }); setEdit(null) }}>{firstName(p.name)}</button>)}
                  </div>
                )}
              </div>
              <button className="icon-btn" onClick={() => drop(r.key)} aria-label={`Убрать «${r.title}»`}><X size={18} /></button>
            </li>
          )
        })}
      </ul>
      <div className="dump-foot">
        <button className="qbtn" onClick={save} disabled={!n}><Check size={15} /> Записать {n} {plural(n, ['дело', 'дела', 'дел'])}</button>
        <button className="qbtn2" onClick={asOne}>Это одно дело</button>
        <button className="qbtn2" onClick={onBack}>Назад к тексту</button>
      </div>
    </div>
  )
}
