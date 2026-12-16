// Карточка «Что движется»: одинаковая для ассистента и исполнителей. Шкала, шаги, последнее слово исполнителя, решение.
import { Check, MessageSquare, Send } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { isPending } from '../../../src/core/channels'
import { stageOf } from '../../../src/core/delegation'
import type { RingInfo } from '../../../src/core/rings'
import { fmtDue, fmtLeft, fmtTime } from '../../../src/lib/format'
import { useStore, type State } from '../../../src/store'
import type { Task } from '../../../src/types'
import { C, F } from '../theme'
import { Avatar, Bar, Btn } from './kit'
import { TaskIcon } from './Icon'

export function MoveCard({ ring, task, icon, state, now, onOpen }: { ring: RingInfo; task: Task; icon: string; state: State; now: Date; onOpen: () => void }) {
  const p = state.people.find((x) => x.id === task.assigneeId)
  const ai = task.by === 'assistant'
  const who = ai ? 'Ассистент' : p?.name ?? 'Вы'
  const stage = p ? stageOf(task, state, now) : null
  const msgs = state.messages.filter((m) => m.taskId === task.id && m.state !== 'cancelled')
  const lastIn = [...msgs].reverse().find((m) => m.from === 'them')
  const pending = msgs.find((m) => isPending(m, now))
  const steps = task.checklist ?? []
  const done = steps.filter((c) => c.done).length
  const meta = [p ? `Поручено ${fmtLeft(task.createdAt, now)}` : ai ? 'Готовит сам' : `Записано ${fmtLeft(task.createdAt, now)}`, stage?.short].filter(Boolean).join(' · ')
  const s = useStore.getState()

  return (
    <Pressable onPress={onOpen} style={st.card} accessibilityRole="button">
      <View style={st.head}>
        <Avatar name={who} ai={ai} />
        <View style={{ flex: 1 }}>
          <Text style={st.who}>{who}</Text>
          <Text style={st.meta} numberOfLines={1}>{meta}</Text>
        </View>
        <View style={st.ico}><TaskIcon name={icon} size={22} /></View>
      </View>
      <Text style={st.title}>{task.title}</Text>
      <Bar pct={ring.pct} />
      <View style={st.barl}>
        <Text style={st.barlT} numberOfLines={1}>{steps.length ? `${done} из ${steps.length}` : `${ring.pct}%`}{ring.why ? ` · ${ring.why}` : ''}</Text>
        {!!task.due && <Text style={st.barlB}>{fmtDue(task.due, task.hasTime, now)}</Text>}
      </View>
      {steps.slice(0, 4).map((c) => (
        <Pressable key={c.id} style={st.step} onPress={() => s.toggleCheck(task.id, c.id)} hitSlop={4}>
          <View style={[st.ck, c.done ? st.ckD : st.ckO]}>{c.done && <Check size={12} color="#fff" strokeWidth={3} />}</View>
          <Text style={[st.stepT, c.done && st.stepD]} numberOfLines={1}>{c.text}</Text>
        </Pressable>
      ))}
      {lastIn && (
        <View style={st.quote}>
          <Text style={st.quoteS}>{p?.name.split(' ')[0]} · {fmtTime(lastIn.at)}</Text>
          <Text style={st.quoteT}>{lastIn.text}</Text>
        </View>
      )}
      <View style={st.acts}>
        {task.decision?.kind === 'accept' || task.status === 'review' ? (
          <>
            <Btn kind="lime" label="Принять" icon={<Check size={16} color={C.ink} />} onPress={() => s.decide(task.id, true)} />
            <Btn label="Вернуть" onPress={() => s.decide(task.id, false)} />
          </>
        ) : task.decision?.kind === 'reschedule' ? (
          <>
            <Btn kind="lime" label="Согласен" onPress={() => s.decide(task.id, true)} />
            <Btn label="Нет" onPress={() => s.decide(task.id, false)} />
          </>
        ) : pending ? (
          <Btn kind="lime" label="Отправить" icon={<Send size={16} color={C.ink} />} onPress={() => s.handOff(pending.id)} />
        ) : null}
        <View style={{ flex: 1 }} />
        {msgs.length > 0 && <Btn label={String(msgs.length)} icon={<MessageSquare size={16} color={C.ink} />} onPress={onOpen} />}
      </View>
    </Pressable>
  )
}

const st = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line, borderRadius: 22, padding: 16, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  who: { fontFamily: F.semibold, fontSize: 14, color: C.ink },
  meta: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 1 },
  ico: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: F.semibold, fontSize: 18, lineHeight: 23, letterSpacing: -0.2, color: C.ink, marginTop: 12, marginBottom: 10 },
  barl: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 6, marginBottom: 8 },
  barlT: { flex: 1, fontFamily: F.regular, fontSize: 12, color: C.muted },
  barlB: { fontFamily: F.semibold, fontSize: 12, color: C.ink },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  ck: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  ckD: { backgroundColor: C.ink },
  ckO: { borderWidth: 1.5, borderColor: '#D2D2D7' },
  stepT: { flex: 1, fontFamily: F.regular, fontSize: 14, color: C.ink2 },
  stepD: { color: C.muted, textDecorationLine: 'line-through' },
  quote: { backgroundColor: C.soft, borderRadius: 14, padding: 12, marginTop: 10 },
  quoteS: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginBottom: 2 },
  quoteT: { fontFamily: F.regular, fontSize: 14, lineHeight: 19, color: C.ink },
  acts: { flexDirection: 'row', gap: 8, marginTop: 12, alignItems: 'center' },
})
