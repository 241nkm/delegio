// «Маркер ассистента» на телефоне: шапка «Сегодня», раскрытое решение, очередь, «Не упустить», «Идёт само» и счётчик чата.
// Как src/ui/focus.tsx на сайте. Лайм — только маркер на фразе-просьбе; кнопки тихие, контурные.
import { Check, ChevronDown, MessageCircle } from 'lucide-react-native'
import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Answer, Attn } from '../../../src/core/attention'
import { firstName, plural } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import { C, F } from '../theme'
import { Avatar } from './kit'

type S = ReturnType<typeof useStore.getState>
type OpenFn = (x: { taskId?: string; goalId?: string; memoId?: string }) => void

/** Маркер-текстовыделитель (внутри Text). */
export function Mark({ children }: { children: ReactNode }) {
  return <Text style={st.mk}>{children}</Text>
}

function Bold({ text, bold }: { text: string; bold?: [number, number] }) {
  if (!bold) return <>{text}</>
  return <>{text.slice(0, bold[0])}<Text style={{ fontFamily: F.semibold }}>{text.slice(bold[0], bold[1])}</Text>{text.slice(bold[1])}</>
}

/** Сколько сообщений по делу; точка — есть непрочитанные от человека. Нажатие открывает чат дела. */
export function ChatCount({ taskId }: { taskId: string }) {
  const msgs = useStore((s) => s.messages)
  const t = useStore((s) => s.tasks.find((x) => x.id === taskId))
  if (!t?.assigneeId) return null
  const list = msgs.filter((m) => m.taskId === taskId && m.state !== 'cancelled' && m.kind !== 'system')
  const unread = list.some((m) => m.from === 'them' && !m.seen)
  return (
    <Pressable hitSlop={8} onPress={() => useStore.getState().openChat(taskId)} style={st.cc} accessibilityLabel={`Чат по делу: ${list.length}${unread ? ', есть новые' : ''}`}>
      <MessageCircle size={18} color={C.ink2} strokeWidth={1.8} />
      {list.length > 0 && <Text style={st.ccT}>{list.length}</Text>}
      {unread && <View style={st.ccDot} />}
    </Pressable>
  )
}

/** Ответ на решение. Всё, что уходит человеку, 5 секунд можно отменить. */
export function runAnswer(a: Attn, ans: Answer, open: OpenFn, s: S = useStore.getState()) {
  const t = a.taskId ? s.tasks.find((x) => x.id === a.taskId) : undefined
  if (!t) { if (a.memoId) open({ memoId: a.memoId }); return }
  const d = t.decision
  if (ans.act === 'accept' || ans.act === 'agree') s.withUndo(() => s.decide(t.id, true))
  else if (ans.act === 'send' && d?.kind === 'draft') s.withUndo(() => s.sendDraft(t.id, d.draft, 'quiet'), `Отправлено: ${firstName(s.people.find((p) => p.id === t.assigneeId)?.name ?? '')}`.replace(/: $/, ''))
  else if (ans.act === 'reject') {
    if (d?.kind === 'reschedule') s.withUndo(() => s.decide(t.id, false))
    else if (d?.kind === 'draft') s.withUndo(() => s.dropDraft(t.id), 'Не отправил: расскажете сами')
    else open({ taskId: t.id })
  } else open({ taskId: t.id })
}

let sessionMax = 0

/** «Сегодня» + одна строка о том, что нужно от вас, и отрезки по числу решений. */
export function HeaderSummary({ decide, summary }: { decide: Attn[]; summary: { mark?: string; rest: string } }) {
  sessionMax = Math.max(sessionMax, decide.length)
  const solved = sessionMax - decide.length
  if (!decide.length) sessionMax = 0
  const n = solved + decide.length
  return (
    <View style={st.hsum}>
      <Text style={st.hsumH}>Сегодня</Text>
      <Text style={st.hsumT}>{summary.mark ? <><Mark>{summary.mark}</Mark> </> : null}{summary.rest}</Text>
      {n > 1 && (
        <View style={st.segs}>
          {Array.from({ length: n }, (_, i) => <View key={i} style={[st.seg, i < solved && { backgroundColor: C.ink }]} />)}
        </View>
      )}
    </View>
  )
}

/** Раскрытое решение: мета, вопрос с маркером, бриф, тихие кнопки и чат. Долгое нажатие — «почему сейчас». */
export function FocusCard({ a, open }: { a: Attn; open: OpenFn }) {
  const [why, setWhy] = useState(false)
  const [main, second] = a.answers ?? []
  return (
    <Pressable style={st.fcard} onPress={() => a.taskId && open({ taskId: a.taskId })} onLongPress={() => setWhy(true)}>
      {!!a.meta && <Text style={st.meta} numberOfLines={1}>{a.meta}</Text>}
      <Text style={st.fcT}>{a.lead} {a.mark ? <Mark>{a.mark}</Mark> : null}</Text>
      {a.brief && <Text style={st.fcB} numberOfLines={3}><Bold text={a.brief.text} bold={a.brief.bold} /></Text>}
      {why && !!a.why && <Text style={st.why}>Почему сейчас: {a.why}</Text>}
      <View style={st.acts}>
        {main && <QBtn label={main.label} main onPress={() => runAnswer(a, main, open)} />}
        {second && <QBtn label={second.label} onPress={() => runAnswer(a, second, open)} />}
        <View style={{ flex: 1 }} />
        {a.taskId && <ChatCount taskId={a.taskId} />}
      </View>
    </Pressable>
  )
}

export function QBtn({ label, main, onPress }: { label: string; main?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.qb, main && st.qbMain, pressed && { opacity: 0.6 }]} accessibilityRole="button">
      {main && <Check size={15} color={C.ink} strokeWidth={2.4} />}
      <Text style={st.qbT}>{label}</Text>
    </Pressable>
  )
}

const lower = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s)

/** Строка очереди решений: «Ахмет: перенести плитку на пн?». Маркер только у первой. */
export function QueueRow({ a, marked, s, open }: { a: Attn; marked?: boolean; s: S; open: OpenFn }) {
  const p = a.personId ? s.people.find((x) => x.id === a.personId) : undefined
  return (
    <Pressable style={st.qrow} onPress={() => a.taskId && open({ taskId: a.taskId })}>
      {p ? <Avatar name={p.name} size={40} /> : <View style={st.qrowI}><Text style={{ color: C.lime, fontSize: 16 }}>✦</Text></View>}
      <View style={{ flex: 1 }}>
        <Text style={st.qrowT} numberOfLines={2}>{p ? `${firstName(p.name)}: ` : ''}{marked ? <Mark>{lower(a.mark ?? '')}</Mark> : lower(a.mark ?? '')}</Text>
        <Text style={st.sub} numberOfLines={1}>{a.title}{a.meta ? ` · ${a.meta.split(' · ')[0]}` : ''}</Text>
      </View>
      {a.taskId && <ChatCount taskId={a.taskId} />}
    </Pressable>
  )
}

/** «Не упустить»: колонка времени слева, без кнопок и маркеров. */
export function TimeRow({ a, open }: { a: Attn; open: OpenFn }) {
  return (
    <Pressable style={st.trow} onPress={() => (a.taskId ? open({ taskId: a.taskId }) : a.memoId ? open({ memoId: a.memoId }) : undefined)}>
      <Text style={[st.trowTime, a.time?.late && { color: C.ink, fontFamily: F.bold }, a.time?.date && { fontSize: 12 }]}>{a.time?.text}</Text>
      <View style={{ flex: 1 }}>
        <Text style={st.trowT} numberOfLines={1}>{a.title}</Text>
        {!!a.why && <Text style={st.sub} numberOfLines={1}>{a.why}</Text>}
      </View>
    </Pressable>
  )
}

/** «Идёт само»: одна строка, по нажатию — список, где у каждого дела видно, что сейчас. */
export function AutoRow({ items, s, open }: { items: Attn[]; s: S; open: OpenFn }) {
  const [on, setOn] = useState(false)
  if (!items.length) return null
  const faces = [...new Set(items.map((a) => a.personId).filter((x): x is string => !!x))].slice(0, 3)
    .map((id) => s.people.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p)
  const n = items.length
  return (
    <View style={st.abox}>
      <Pressable style={st.arow} onPress={() => setOn((v) => !v)} accessibilityState={{ expanded: on }}>
        <View style={{ flexDirection: 'row' }}>{faces.map((p, i) => <View key={p.id} style={{ marginLeft: i ? -8 : 0 }}><Avatar name={p.name} size={24} /></View>)}</View>
        <Text style={st.arowT}>Ещё {n} {plural(n, ['дело идёт', 'дела идут', 'дел идут'])} сами</Text>
        <ChevronDown size={18} color={C.muted} style={{ transform: [{ rotate: on ? '180deg' : '0deg' }] }} />
      </Pressable>
      {on && items.map((a) => (
        <Pressable key={a.id} style={st.ai} onPress={() => (a.taskId ? open({ taskId: a.taskId }) : a.goalId ? open({ goalId: a.goalId }) : a.memoId ? open({ memoId: a.memoId }) : undefined)}>
          <View style={{ flex: 1 }}>
            <Text style={st.trowT} numberOfLines={1}>{a.title}</Text>
            {!!a.why && <Text style={st.sub} numberOfLines={1}>Сейчас: {lower(a.why)}</Text>}
          </View>
          {a.taskId && a.personId && <ChatCount taskId={a.taskId} />}
        </Pressable>
      ))}
    </View>
  )
}

export const st = StyleSheet.create({
  mk: { backgroundColor: C.lime, color: C.ink },
  cc: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 4 },
  ccT: { fontFamily: F.medium, fontSize: 13, color: C.ink2 },
  ccDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.ink, marginLeft: -2, marginTop: -10 },
  hsum: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 },
  hsumH: { fontFamily: F.bold, fontSize: 28, letterSpacing: -0.4, color: C.ink },
  hsumT: { fontFamily: F.regular, fontSize: 16, lineHeight: 23, color: C.ink, marginTop: 6 },
  segs: { flexDirection: 'row', gap: 4, marginTop: 10 },
  seg: { flex: 1, height: 3, borderRadius: 2, backgroundColor: C.line },
  sec: { fontFamily: F.semibold, fontSize: 13, color: C.muted, marginHorizontal: 20, marginTop: 18, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.4 },
  fcard: { marginHorizontal: 16, borderWidth: 1, borderColor: C.line, borderRadius: 20, padding: 16, backgroundColor: C.bg },
  meta: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginBottom: 6 },
  fcT: { fontFamily: F.semibold, fontSize: 18, lineHeight: 25, color: C.ink },
  fcB: { fontFamily: F.regular, fontSize: 14, lineHeight: 20, color: C.ink2, marginTop: 6 },
  why: { fontFamily: F.regular, fontSize: 13, color: C.muted, marginTop: 6 },
  acts: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  qb: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 9 },
  qbMain: { borderColor: C.ink, borderWidth: 1.5 },
  qbT: { fontFamily: F.semibold, fontSize: 14, color: C.ink },
  qrow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10 },
  qrowI: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  qrowT: { fontFamily: F.medium, fontSize: 15, lineHeight: 21, color: C.ink },
  sub: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 2 },
  trow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 10 },
  trowTime: { width: 52, fontFamily: F.semibold, fontSize: 14, color: C.ink2 },
  trowT: { fontFamily: F.medium, fontSize: 15, color: C.ink },
  abox: { marginHorizontal: 16, marginTop: 16, borderTopWidth: 1, borderTopColor: C.line },
  arow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4, paddingVertical: 14 },
  arowT: { flex: 1, fontFamily: F.medium, fontSize: 15, color: C.ink2 },
  ai: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4, paddingVertical: 8 },
})
