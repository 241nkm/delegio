// Лист дела: кольцо, почему стоит знак и решение, срок, кто делает, шаги, переписка, «Готово» и «Удалить».
import { Check, Plus, Send, Trash2 } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { addDays } from '../../../src/ai/dates'
import { stageOf } from '../../../src/core/delegation'
import { projectSteps } from '../../../src/core/line'
import { goalRing, taskRing } from '../../../src/core/rings'
import { fmtDate, fmtDue, fmtTime } from '../../../src/lib/format'
import { messageState, useStore } from '../../../src/store'
import { C, F, t } from '../theme'
import { Avatar, Bar, Btn, Chip, Sheet } from './kit'
import { iconOf, RingFace } from './Ring'
import { useNow } from './useNow'

export type Target = { taskId?: string; goalId?: string; memoId?: string } | null

export function TaskSheet({ target, onClose, onOpen }: { target: Target; onClose: () => void; onOpen: (t: Target) => void }) {
  return (
    <Sheet open={!!target} onClose={onClose} full>
      {target?.goalId && !target.taskId ? <GoalBody id={target.goalId} onOpen={onOpen} onClose={onClose} />
        : target?.taskId ? <TaskBody id={target.taskId} onClose={onClose} />
        : target?.memoId ? <MemoBody id={target.memoId} onClose={onClose} /> : null}
    </Sheet>
  )
}

function TaskBody({ id, onClose }: { id: string; onClose: () => void }) {
  const state = useStore()
  const now = useNow()
  const task = state.tasks.find((x) => x.id === id)
  const [title, setTitle] = useState(task?.title ?? '')
  const [msg, setMsg] = useState('')
  const [step, setStep] = useState('')
  const [picking, setPicking] = useState(false)
  useEffect(() => setTitle(task?.title ?? ''), [task?.title])
  if (!task) return <Text style={t.small}>Дело удалено</Text>
  const ring = taskRing(task, state, now)
  const p = state.people.find((x) => x.id === task.assigneeId)
  const stage = p ? stageOf(task, state, now) : null
  const msgs = state.messages.filter((m) => m.taskId === task.id && m.state !== 'cancelled')
  const dec = task.decision
  const s = useStore.getState()
  const setDue = (days: number | null) => {
    if (days === null) { s.updateTask(task.id, { due: undefined, hasTime: false }, 'Срок снят'); return }
    const d = addDays(new Date(), days); d.setHours(12, 0, 0, 0)
    s.updateTask(task.id, { due: d.toISOString(), hasTime: false }, `Срок: ${fmtDue(d.toISOString(), false)}`)
  }

  return (
    <View>
      <View style={[st.head, { paddingRight: 30 }]}>
        <RingFace pct={ring.pct} flag={ring.flag} icon={iconOf({ ring }, state)} size={64} />
        <View style={{ flex: 1 }}>
          <TextInput value={title} onChangeText={setTitle} onEndEditing={() => title.trim() && title !== task.title && s.updateTask(task.id, { title: title.trim() }, 'Название изменено')} style={st.title} multiline scrollEnabled={false} />
          <Text style={t.small}>{ring.sub}</Text>
        </View>
      </View>
      <Bar pct={ring.pct} />

      {(!!ring.why || stage) && (
        <View style={st.why}>
          <Text style={st.whyT}>{ring.why || stage?.text}</Text>
          {dec && dec.kind !== 'question' && (
            <View style={st.acts}>
              <Btn kind="lime" label={dec.kind === 'accept' ? 'Принять' : dec.kind === 'draft' ? 'Отправить' : 'Согласен'} onPress={() => s.decide(task.id, true)} />
              <Btn label={dec.kind === 'accept' ? 'Вернуть' : 'Нет'} onPress={() => s.decide(task.id, false)} />
            </View>
          )}
        </View>
      )}

      {task.status !== 'done' && (
        <>
          <Text style={st.lbl}>Срок {task.due ? `· ${fmtDue(task.due, task.hasTime, now)}` : ''}</Text>
          <View style={st.chips}>
            <Chip label="Сегодня" onPress={() => setDue(0)} />
            <Chip label="Завтра" onPress={() => setDue(1)} />
            <Chip label="Через неделю" onPress={() => setDue(7)} />
            <Chip label="Без срока" onPress={() => setDue(null)} />
          </View>

          <Text style={st.lbl}>Кто делает</Text>
          <Pressable style={st.whoRow} onPress={() => setPicking(!picking)}>
            <Avatar name={p?.name ?? 'Я'} size={36} ai={task.by === 'assistant'} />
            <Text style={[t.body, { flex: 1 }]}>{task.by === 'assistant' ? 'Ассистент' : p?.name ?? 'Я сам'}</Text>
            <Text style={st.link}>{picking ? 'Закрыть' : 'Сменить'}</Text>
          </Pressable>
          {picking && (
            <View>
              <Pressable style={st.pick} onPress={() => { s.setAssignee(task.id, undefined); setPicking(false) }}><Text style={t.body}>Я сам</Text></Pressable>
              {state.people.map((x) => (
                <Pressable key={x.id} style={st.pick} onPress={() => { s.setAssignee(task.id, x.id); setPicking(false) }}>
                  <Text style={t.body}>{x.name}</Text><Text style={t.small}>{x.role}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}

      <Text style={st.lbl}>Шаги</Text>
      {(task.checklist ?? []).map((c) => (
        <Pressable key={c.id} style={st.step} onPress={() => s.toggleCheck(task.id, c.id)} onLongPress={() => s.removeCheck(task.id, c.id)}>
          <View style={[st.ck, c.done && st.ckD]}>{c.done && <Check size={12} color="#fff" strokeWidth={3} />}</View>
          <Text style={[t.body, { flex: 1 }, c.done && { color: C.muted, textDecorationLine: 'line-through' }]}>{c.text}</Text>
        </Pressable>
      ))}
      <View style={st.addRow}>
        <Plus size={18} color={C.muted} />
        <TextInput value={step} onChangeText={setStep} placeholder="Добавить шаг" placeholderTextColor={C.muted} style={st.addIn}
          onSubmitEditing={() => { if (step.trim()) { s.addCheck(task.id, step.trim()); setStep('') } }} returnKeyType="done" />
      </View>

      {task.prepared && (
        <View style={st.prep}>
          <Text style={st.prepT}>{task.prepared.title}</Text>
          {!!task.prepared.text && <Text style={t.body} selectable>{task.prepared.text}</Text>}
          {task.prepared.items?.map((x, i) => <Text key={i} style={t.body}>• {x}</Text>)}
          {!!task.prepared.note && <Text style={[t.small, { marginTop: 6 }]}>{task.prepared.note}</Text>}
        </View>
      )}

      {p && (
        <>
          <Text style={st.lbl}>Переписка</Text>
          {msgs.length === 0 && <Text style={t.small}>Сообщений пока нет</Text>}
          <View style={{ gap: 8 }}>
            {msgs.map((m) => (
              <View key={m.id} style={[st.msg, m.from === 'them' ? st.in : st.out]}>
                <Text style={[st.msgT, m.from !== 'them' && { color: '#fff' }]}>{m.text}</Text>
                <Text style={[st.msgS, m.from !== 'them' && { color: 'rgba(255,255,255,0.6)' }]}>{fmtTime(m.at)}{m.from === 'assistant' && messageState(m, now) ? ` · ${messageState(m, now)}` : ''}</Text>
                {m.from === 'assistant' && messageState(m, now) === 'ждёт отправки' && (
                  <Btn kind="lime" label="Отправить" icon={<Send size={14} color={C.ink} />} onPress={() => s.handOff(m.id)} style={{ marginTop: 8, height: 34, alignSelf: 'flex-start' }} />
                )}
              </View>
            ))}
          </View>
          <View style={st.compose}>
            <TextInput value={msg} onChangeText={setMsg} placeholder={`Написать ${p.name.split(' ')[0]}`} placeholderTextColor={C.muted} style={st.composeIn} multiline />
            <Pressable style={st.send} onPress={() => { if (msg.trim()) { s.tell(task.id, msg); setMsg('') } }} accessibilityLabel="Отправить">
              <Send size={16} color={C.ink} />
            </Pressable>
          </View>
          {dec?.kind === 'question' && <Btn label="Ответить исполнителю" onPress={() => msg.trim() && (s.answer(task.id, msg), setMsg(''))} style={{ marginTop: 8 }} />}
          {task.status !== 'done' && <Btn label="Напомнить" onPress={() => s.remind(task.id, true)} style={{ marginTop: 8 }} />}
        </>
      )}

      <View style={[st.acts, { marginTop: 22 }]}>
        {task.status !== 'done'
          ? <Btn kind="dark" big label="Готово" icon={<Check size={18} color={C.lime} />} onPress={() => { s.setStatus(task.id, 'done'); onClose() }} style={{ flex: 1 }} />
          : <Btn big label="Вернуть в работу" onPress={() => s.setStatus(task.id, 'todo')} style={{ flex: 1 }} />}
        <Btn big label="" icon={<Trash2 size={18} color={C.ink} />} onPress={() => { s.removeTask(task.id); onClose() }} style={{ width: 54, paddingHorizontal: 0 }} />
      </View>
    </View>
  )
}

function GoalBody({ id, onOpen, onClose }: { id: string; onOpen: (t: Target) => void; onClose: () => void }) {
  const state = useStore()
  const now = useNow()
  const g = state.goals.find((x) => x.id === id)
  if (!g) return <Text style={t.small}>Проект удалён</Text>
  const ring = goalRing(g, state, now)
  const steps = projectSteps(g, state, now)
  return (
    <View>
      <Text style={t.label}>Проект</Text>
      <Text style={[t.h2, { marginTop: 4, marginBottom: 10 }]}>{g.title}</Text>
      <Bar pct={ring?.pct ?? 0} />
      <Text style={[t.small, { marginTop: 6 }]}>{ring?.sub}{g.deadline ? ` · до ${fmtDate(g.deadline)}` : ''}</Text>
      {!!ring?.why && <View style={st.why}><Text style={st.whyT}>{ring.why}</Text></View>}
      <View style={{ marginTop: 12 }}>
        {steps.map((row) => (
          <View key={row.task.id}>
            {!!row.phase && <Text style={st.lbl}>{row.phase}</Text>}
            <Pressable style={st.stepRow} onPress={() => onOpen({ taskId: row.task.id })}>
              <RingFace pct={row.ring.pct} flag={row.ring.flag} icon={iconOf({ ring: row.ring }, state)} size={44} />
              <View style={{ flex: 1 }}>
                <Text style={[t.body, row.task.status === 'done' && { color: C.muted, textDecorationLine: 'line-through' }]}>{row.task.title}</Text>
                <Text style={t.small} numberOfLines={1}>{row.ring.why || row.ring.sub}</Text>
              </View>
            </Pressable>
          </View>
        ))}
      </View>
      <Btn big label="Удалить проект" icon={<Trash2 size={18} color={C.ink} />} onPress={() => { useStore.getState().deleteGoal(g.id); onClose() }} style={{ marginTop: 20 }} />
    </View>
  )
}

function MemoBody({ id, onClose }: { id: string; onClose: () => void }) {
  const state = useStore()
  const m = state.memos.find((x) => x.id === id)
  if (!m) return <Text style={t.small}>Запись удалена</Text>
  const s = useStore.getState()
  return (
    <View>
      <Text style={t.label}>Память о сроках</Text>
      <Text style={[t.h2, { marginTop: 4 }]}>{m.title}</Text>
      <Text style={[t.body, { marginTop: 8 }]}>Срок до {fmtDate(m.until)}. Напоминаю за {m.leadDays} дн.</Text>
      {!!m.note && <Text style={[t.small, { marginTop: 6 }]}>{m.note}</Text>}
      <View style={{ gap: 10, marginTop: 20 }}>
        <Btn kind="lime" big label="Продлил" onPress={() => { s.renewMemo(m.id); onClose() }} />
        <Btn big label="Сделать делом" onPress={() => { s.memoToTask(m.id); onClose() }} />
        <Btn big label="Напомнить позже" onPress={() => { s.snoozeMemo(m.id); onClose() }} />
        <Btn big label="Удалить" onPress={() => { s.deleteMemo(m.id); onClose() }} />
      </View>
    </View>
  )
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', gap: 14, alignItems: 'center', marginBottom: 14 },
  title: { fontFamily: F.semibold, fontSize: 20, lineHeight: 25, color: C.ink, padding: 0 },
  why: { backgroundColor: C.soft, borderRadius: 16, padding: 14, marginTop: 14 },
  whyT: { fontFamily: F.regular, fontSize: 15, lineHeight: 20, color: C.ink },
  acts: { flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' },
  lbl: { fontFamily: F.regular, fontSize: 13, color: C.muted, marginTop: 18, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  whoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  link: { fontFamily: F.medium, fontSize: 14, color: C.ink, textDecorationLine: 'underline' },
  pick: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  ck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#D2D2D7', alignItems: 'center', justifyContent: 'center' },
  ckD: { backgroundColor: C.ink, borderColor: C.ink },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  addIn: { flex: 1, fontFamily: F.regular, fontSize: 15, color: C.ink, height: 40 },
  prep: { borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 14, marginTop: 14, gap: 4 },
  prepT: { fontFamily: F.semibold, fontSize: 15, color: C.ink, marginBottom: 4 },
  msg: { maxWidth: '82%', paddingVertical: 9, paddingHorizontal: 12, borderRadius: 16 },
  in: { backgroundColor: C.soft, alignSelf: 'flex-start', borderBottomLeftRadius: 6 },
  out: { backgroundColor: C.ink, alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  msgT: { fontFamily: F.regular, fontSize: 14, lineHeight: 19, color: C.ink },
  msgS: { fontFamily: F.regular, fontSize: 11, color: C.muted, marginTop: 3 },
  compose: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: C.line, borderRadius: 22, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, marginTop: 12 },
  composeIn: { flex: 1, fontFamily: F.regular, fontSize: 15, color: C.ink, maxHeight: 100 },
  send: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
})
