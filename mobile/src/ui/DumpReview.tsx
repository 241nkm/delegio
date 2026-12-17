// «Понял так: N дел», как src/ui/DumpReview.tsx на сайте. Человек выгрузил всё из головы одной фразой —
// ассистент показывает список отдельных дел. Каждое можно поправить: название, срок колесом, кому, проект; лишнее убрать.
// Непонятный кусок стоит строкой «Уточнить». Запись — одним нажатием, с «Отменить».
import { Check, X } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { cloudReady } from '../../../src/ai/brain/cloud'
import { parseDump, type DumpItem } from '../../../src/ai/brain/dump'
import { queueWorkup } from '../../../src/ai/brain/enhance'
import { parsePhrase, splitDeals, type ParseResult } from '../../../src/ai/parser'
import { placeDeal, placeName, type Placement } from '../../../src/core/placement'
import { addFacts } from '../../../src/core/profile'
import { firstName, fmtDue, plural } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import { C, F } from '../theme'
import { Btn, Chip } from './kit'
import { TimeWheel } from './TimeWheel'

interface Row {
  key: string
  title: string
  src: string
  when?: Date
  hasTime?: boolean
  who?: string
  place: Placement
  goalPick?: string | null
  unclear?: string
  item?: DumpItem
}

let seq = 0
const key = () => `d${++seq}`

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
    unclear: item?.unclear, item,
  }
}

/** Сколько отдельных дел в тексте: от двух — показываем разбор. */
export function dealsIn(text: string): number {
  const names = useStore.getState().people.map((p) => firstName(p.name))
  return splitDeals(text, names).length
}

export function DumpReview({ text, onDone, onBack }: { text: string; onDone: () => void; onBack: () => void }) {
  const people = useStore((s) => s.people)
  const goals = useStore((s) => s.goals)
  const names = useMemo(() => people.map((p) => firstName(p.name)), [people])
  const pieces = useMemo(() => splitDeals(text, names), [text, names])
  const [rows, setRows] = useState<Row[]>(() => pieces.map((p) => rowOf(p)))
  const [streaming, setStreaming] = useState(false)
  const [edit, setEdit] = useState<{ key: string; what: 'title' | 'when' | 'who' } | null>(null)
  const touched = useRef(new Set<string>())

  // ИИ разбирает сказанное: дела приходят по одному и заменяют местный разбор. Правки человека сохраняются
  useEffect(() => {
    setRows(pieces.map((p) => rowOf(p)))
    if (!cloudReady()) return
    let live = true
    let first = true
    setStreaming(true)
    const id = setTimeout(() => {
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
    return () => { live = false; clearTimeout(id) }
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
    const work = list.map((r, i) => ({ r, id: made[i] })).filter((x) => x.id && x.r.item && (['buy', 'choose', 'find', 'trip'].includes(x.r.item.kind) || x.r.item.search)).map((x) => x.id)
    if (work.length) queueWorkup(work)
    const n = made.length
    useStore.getState().say(`Записал ${n} ${plural(n, ['дело', 'дела', 'дел'])}`, { label: 'Отменить', run: () => { for (const id of made) useStore.getState().deleteTask(id); useStore.getState().say('Отменено') } })
    onDone()
  }
  const asOne = () => {
    const s = useStore.getState()
    s.apply(parsePhrase(text, { people: s.people, spaces: s.spaces, spaceId: s.ui.spaceId }), text)
    onDone()
  }

  const n = rows.length
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={st.head}>{streaming && !rows.some((r) => r.item) ? `Разбираю… ${n}` : `Понял так: ${n} ${plural(n, ['дело', 'дела', 'дел'])}`}{streaming ? ' · ассистент уточняет' : ''}</Text>
      {rows.map((r) => {
        const who = people.find((p) => p.id === r.who)
        const g = goalOf(r)
        const ed = edit?.key === r.key ? edit.what : null
        return (
          <View key={r.key} style={st.row}>
            <View style={{ flex: 1 }}>
              {ed === 'title'
                ? <TextInput autoFocus value={r.title} onChangeText={(v) => patch(r.key, { title: v })} onBlur={() => setEdit(null)} onSubmitEditing={() => setEdit(null)} style={st.inp} />
                : <Pressable onPress={() => setEdit({ key: r.key, what: 'title' })}><Text style={st.title}>{r.title}</Text></Pressable>}
              {!!r.unclear && <Text style={st.unclear}>Уточнить: {r.unclear}</Text>}
              <View style={st.chips}>
                <Chip label={r.when ? fmtDue(r.when.toISOString(), r.hasTime) : 'срок'} on={!!r.when} onPress={() => setEdit(ed === 'when' ? null : { key: r.key, what: 'when' })} />
                {people.length > 0 && <Chip label={who ? `→ ${firstName(who.name)}` : 'кому'} on={!!who} onPress={() => setEdit(ed === 'who' ? null : { key: r.key, what: 'who' })} />}
                {r.goalPick === undefined && r.place.level === 'mid' && r.place.goalId ? (
                  <>
                    <Chip label={placeName(r.place.goalId, { goals })} onPress={() => patch(r.key, { goalPick: r.place.goalId })} />
                    <Chip label="Разовое" onPress={() => patch(r.key, { goalPick: null })} />
                  </>
                ) : g ? <Chip on label={placeName(g, { goals })} onPress={() => patch(r.key, { goalPick: null })} /> : null}
              </View>
              {ed === 'when' && <TimeWheel value={r.when ?? (() => { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); return d })()} onChange={(d) => patch(r.key, { when: d, hasTime: true })} />}
              {ed === 'who' && (
                <View style={st.chips}>
                  <Chip label="Я сам" on={!r.who} onPress={() => { patch(r.key, { who: undefined }); setEdit(null) }} />
                  {people.map((p) => <Chip key={p.id} label={firstName(p.name)} on={r.who === p.id} onPress={() => { patch(r.key, { who: p.id }); setEdit(null) }} />)}
                </View>
              )}
            </View>
            <Pressable hitSlop={10} onPress={() => drop(r.key)} accessibilityLabel={`Убрать «${r.title}»`} style={{ paddingTop: 2 }}><X size={18} color={C.muted} /></Pressable>
          </View>
        )
      })}
      <Btn big kind="dark" label={`Записать ${n} ${plural(n, ['дело', 'дела', 'дел'])}`} icon={<Check size={18} color={C.lime} />} onPress={save} disabled={!n} style={{ marginTop: 16 }} />
      <View style={[st.chips, { marginTop: 10 }]}>
        <Btn label="Это одно дело" onPress={asOne} style={{ flex: 1 }} />
        <Btn label="Назад к тексту" onPress={onBack} style={{ flex: 1 }} />
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  head: { fontFamily: F.semibold, fontSize: 15, color: C.ink, marginBottom: 6 },
  row: { flexDirection: 'row', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  title: { fontFamily: F.medium, fontSize: 16, color: C.ink },
  inp: { fontFamily: F.medium, fontSize: 16, color: C.ink, borderBottomWidth: 1, borderBottomColor: C.ink, paddingVertical: 4 },
  unclear: { fontFamily: F.regular, fontSize: 13, color: C.ink2, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
})
