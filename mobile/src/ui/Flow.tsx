// «Разложить на карту»: пара вопросов кнопками → дорожная карта этапов со сроками и исполнителями → запуск.
import { Check } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { buildPlan, questionsFor, splitPlan } from '../../../src/ai/plans'
import type { Answers, Plan, PlanContext } from '../../../src/ai/planner'
import { fmtShort } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import { C, F, t } from '../theme'
import { Avatar, Btn, Chip, Sheet } from './kit'

export function Flow({ raw, onClose, onDone }: { raw: string | null; onClose: () => void; onDone: (goalId: string) => void }) {
  const [answers, setAnswers] = useState<Answers>({})
  const [step, setStep] = useState(0)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [free, setFree] = useState('')
  const state = useStore()
  const hit = useMemo(() => (raw ? splitPlan(raw) : null), [raw])
  const ctx: PlanContext = { people: state.people, tasks: state.tasks, spaces: state.spaces, spaceId: state.ui.spaceId, settings: state.settings, now: new Date() }
  const qs = hit ? questionsFor(hit.archetype, hit.title, answers, ctx).slice(0, 4) : []
  const q = qs[step]

  useEffect(() => { setAnswers({}); setStep(0); setPlan(null); setFree('') }, [raw])

  const next = (a = answers) => {
    setFree('')
    const left = hit ? questionsFor(hit.archetype, hit.title, a, ctx).slice(0, 4) : []
    if (step + 1 < left.length) setStep(step + 1)
    else if (hit) setPlan(buildPlan(hit.archetype, hit.title, a, ctx))
  }
  const pick = (id: string) => {
    if (!q) return
    const cur = answers[q.id] ?? []
    const val = q.multi ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : [id]
    const a = { ...answers, [q.id]: val }
    setAnswers(a)
    if (!q.multi) next(a)
  }
  const launch = () => {
    if (!plan || !raw) return
    const id = useStore.getState().createPlan(plan, { raw })
    onDone(id)
  }
  const toggle = (key: string) => setPlan((p) => (p ? { ...p, steps: p.steps.map((s) => (s.key === key ? { ...s, on: !s.on } : s)) } : p))

  return (
    <Sheet open={!!raw} onClose={onClose} full>
      <Text style={t.label}>Дорожная карта</Text>
      <Text style={[t.h2, { marginTop: 4, marginBottom: 14 }]}>{plan?.title ?? hit?.title}</Text>

      {!plan && q && (
        <>
          <Text style={st.q}>{q.text}</Text>
          {!!q.hint && <Text style={[t.small, { marginBottom: 10 }]}>{q.hint}</Text>}
          <View style={st.chips}>
            {q.options.map((o) => (
              <Chip key={o.id} label={o.label} on={(answers[q.id] ?? []).includes(o.id)} onPress={() => pick(o.id)} />
            ))}
          </View>
          {q.free === 'text' && (
            <TextInput value={free} onChangeText={setFree} placeholder={q.freeLabel ?? 'Свой ответ'} placeholderTextColor={C.muted} style={st.free}
              onSubmitEditing={() => { if (free.trim()) { const a = { ...answers, [q.id]: [free.trim()] }; setAnswers(a); next(a) } }} />
          )}
          <View style={st.row}>
            <Text style={t.small}>Вопрос {step + 1} из {qs.length}</Text>
            <View style={{ flex: 1 }} />
            <Btn label={q.multi && (answers[q.id] ?? []).length ? 'Дальше' : 'Пропустить'} onPress={() => next()} />
          </View>
        </>
      )}
      {!plan && !q && hit && <Btn kind="dark" big label="Собрать карту" onPress={() => setPlan(buildPlan(hit.archetype, hit.title, answers, ctx))} />}

      {plan && (
        <>
          <Text style={[t.small, { marginBottom: 12 }]}>
            {plan.steps.filter((s) => s.on).length} шагов · до {fmtShort(plan.finish)}. Снимите галочку с лишнего — исполнителя можно поменять потом в деле.
          </Text>
          {plan.phases.map((ph, i) => {
            const steps = plan.steps.filter((s) => s.phase === i)
            if (!steps.length) return null
            return (
              <View key={ph + i} style={{ marginBottom: 8 }}>
                <Text style={st.phase}>{i + 1}. {ph}</Text>
                {steps.map((s) => {
                  const p = state.people.find((x) => x.id === s.assigneeId)
                  const who = s.who === 'assistant' ? 'Ассистент' : p ? p.name : s.who === 'delegate' ? 'Кому поручить?' : 'Вы'
                  return (
                    <Pressable key={s.key} style={[st.step, !s.on && { opacity: 0.45 }]} onPress={() => toggle(s.key)}>
                      <View style={[st.ck, s.on && st.ckOn]}>{s.on && <Check size={12} color={C.lime} strokeWidth={3} />}</View>
                      <View style={{ flex: 1 }}>
                        <Text style={st.stepT}>{s.title}</Text>
                        <Text style={t.small}>до {fmtShort(s.dueAt)}</Text>
                      </View>
                      <View style={st.own}>
                        <Avatar name={who === 'Вы' ? 'Я' : who} size={22} ai={s.who === 'assistant'} />
                        <Text style={st.ownT} numberOfLines={1}>{who.split(' ')[0]}</Text>
                      </View>
                    </Pressable>
                  )
                })}
              </View>
            )
          })}
          {plan.assumptions.length > 0 && <Text style={[t.small, { marginTop: 6 }]}>{plan.assumptions.slice(0, 2).join(' ')}</Text>}
          <Btn kind="lime" big label="Запустить" onPress={launch} style={{ marginTop: 16 }} />
        </>
      )}
    </Sheet>
  )
}

const st = StyleSheet.create({
  q: { fontFamily: F.semibold, fontSize: 17, lineHeight: 23, color: C.ink, marginBottom: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  free: { borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 14, height: 46, fontFamily: F.regular, fontSize: 15, color: C.ink, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 18 },
  phase: { fontFamily: F.semibold, fontSize: 13, color: C.muted, marginTop: 8, marginBottom: 6 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 12, marginBottom: 8 },
  ck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#D2D2D7', alignItems: 'center', justifyContent: 'center' },
  ckOn: { backgroundColor: C.ink, borderColor: C.ink },
  stepT: { fontFamily: F.medium, fontSize: 14, color: C.ink },
  own: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingVertical: 3, paddingLeft: 3, paddingRight: 8, maxWidth: 120 },
  ownT: { fontFamily: F.medium, fontSize: 12, color: C.ink },
})
