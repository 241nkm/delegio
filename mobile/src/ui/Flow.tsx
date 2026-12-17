// «Разложить на карту» (как src/ui/Flow.tsx на сайте): вопросы по одному → дорожная карта → запуск.
// С облачным ключом вопросы и план под это дело пишет ИИ (промпт эксперта: лучший путь, мелкие шаги, уровень человека),
// черновик плана начинается, пока вы отвечаете на вопрос о сроке. Без ключа — встроенные планы.
// Метки исполнителей везде одинаковые: «⚡ Ассистент», «Я», имя человека.
import { Check, Mic, Square, Zap } from 'lucide-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { allKeys, cloudReady, useLastFail } from '../../../src/ai/brain/cloud'
import { brainReady } from '../../../src/ai/brain/engine'
import { runAssistant } from '../../../src/ai/brain/enhance'
import { offerFor } from '../../../src/ai/brain/executor'
import { aiArchetype, aiPlanDraft, aiQuestions, withDeadline } from '../../../src/ai/brain/goal'
import { parseDate } from '../../../src/ai/dates'
import { archetypeById, buildPlan, DYNAMIC, questionsFor, splitPlan } from '../../../src/ai/plans'
import { deadlineOf, planStats, qDeadline, qWhen, type Answers, type Blueprint, type Plan, type PlanContext, type PlanQuestion, type PlanStep } from '../../../src/ai/planner'
import { noteRun } from '../../../src/ai/style'
import { fmtShort, plural } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import { C, F, t } from '../theme'
import { useVoice } from '../voice'
import { Btn, Chip, Sheet } from './kit'

interface Over { who?: PlanStep['who']; assigneeId?: string | null; on?: boolean }

function applyOver(plan: Plan, over: Record<string, Over>): Plan {
  return {
    ...plan,
    steps: plan.steps.map((s) => {
      const o = over[s.key]
      if (!o) return s
      const who = o.who ?? s.who
      const assigneeId = who === 'delegate' ? (o.assigneeId === null ? undefined : o.assigneeId ?? s.assigneeId ?? s.options[0]?.person.id) : undefined
      return { ...s, who, assigneeId, on: o.on ?? s.on }
    }),
  }
}

export function Flow({ raw, onClose, onDone, onPowers }: { raw: string | null; onClose: () => void; onDone: (goalId: string) => void; onPowers?: () => void }) {
  const [round, setRound] = useState(0)
  return raw ? <FlowBody key={raw + round} raw={raw} onClose={onClose} onDone={onDone} onRetry={() => setRound((n) => n + 1)} onPowers={onPowers} /> : <Sheet open={false} onClose={onClose}>{null}</Sheet>
}

function FlowBody({ raw, onClose, onDone, onRetry, onPowers }: { raw: string; onClose: () => void; onDone: (goalId: string) => void; onRetry: () => void; onPowers?: () => void }) {
  const state = useStore()
  const [now] = useState(() => new Date())
  const hit = useMemo(() => splitPlan(raw), [raw])
  const big = hit.archetype !== 'generic' && hit.archetype !== 'buy' && hit.fit !== 'generic'
  const [aiMode] = useState(() => cloudReady())
  // Цель не из базы и ИИ не помог: честно говорим причину вместо пустого «каркаса» (17.12, «детский сад»)
  const generic = hit.archetype === 'generic' || hit.fit === 'generic'
  const [aiFailed, setAiFailed] = useState(false)
  const [aiQs, setAiQs] = useState<PlanQuestion[] | null>(null)
  const [aiState, setAiState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [reviewed, setReviewed] = useState(0)
  const [stage, setStage] = useState<'think' | 'ask' | 'build' | 'map'>(aiMode ? 'think' : 'ask')
  const [answers, setAnswers] = useState<Answers>({})
  const [idx, setIdx] = useState(0)
  const [free, setFree] = useState('')
  const [over, setOver] = useState<Record<string, Over>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)
  const bpRef = useRef<Blueprint | null>(null)
  const editedRef = useRef(false)
  const habit = useRef({ taps: 0, free: [] as string[], skipped: false, noted: false })

  const ctx = useMemo<PlanContext>(() => ({ people: state.people, tasks: state.tasks, spaces: state.spaces, spaceId: state.ui.spaceId, settings: state.settings, now }), [state.people, state.tasks, state.spaces, state.ui.spaceId, state.settings, now])
  const archId = aiQs ? 'ai' : hit.archetype
  const questions = useMemo(() => questionsFor(archId, hit.title, answers, ctx), [archId, hit.title, answers, ctx])
  const q = questions[idx]
  // aiState и reviewed в зависимостях: когда ИИ прислал или поправил план, карта пересобирается
  const base = useMemo(() => (stage === 'map' ? buildPlan(archId, hit.title, answers, ctx) : null), [stage, archId, hit.title, answers, ctx, aiState, reviewed]) // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => (base ? applyOver(base, over) : null), [base, over])

  // ИИ придумывает вопросы под эту цель. Не вышло — встроенные вопросы
  useEffect(() => {
    if (!aiMode) return
    let live = true
    void aiQuestions(hit.title, undefined, big).then((qs) => {
      if (!live) return
      if (qs) {
        const dl = big ? qWhen('К какому сроку хотите?', [['m6', 'За полгода'], ['y1', 'За год'], ['none', 'Скажите, как реально']]) : qDeadline()
        const all = parseDate(hit.title, new Date()).date ? qs : [...qs, dl]
        DYNAMIC.set('ai', aiArchetype(all, () => bpRef.current, archetypeById(hit.archetype)))
        setAiQs(all)
      } else if (generic) setAiFailed(true)
      setStage('ask')
    })
    return () => { live = false }
  }, [aiMode, hit.title, hit.archetype, big])

  // План пишется заранее: как только остался вопрос о сроке (он не меняет состав шагов)
  const draft = useRef<{ key: string; p: Promise<Blueprint | null> } | null>(null)
  const answersRef = useRef(answers)
  answersRef.current = answers
  const startDraft = (a: Answers) => {
    if (!aiQs) return null
    const key = JSON.stringify(Object.entries(a).filter(([k]) => k !== 'when'))
    if (draft.current?.key === key) return draft.current.p
    const p = aiPlanDraft(hit.title, aiQs, a, undefined, (fixed) => {
      if (editedRef.current || draft.current?.p !== p) return
      bpRef.current = withDeadline(fixed, deadlineOf(answersRef.current.when?.[0] ?? '', now), now)
      setReviewed((n) => n + 1)
    })
    draft.current = { key, p }
    return p
  }
  useEffect(() => {
    if (stage === 'ask' && aiQs && q?.id === 'when') void startDraft(answers)
  }, [stage, aiQs, q?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stage !== 'build' || !aiQs || aiState !== 'idle') return
    setAiState('busy')
    void (startDraft(answers) ?? Promise.resolve(null)).then((bp) => {
      bpRef.current = bp && withDeadline(bp, deadlineOf(answers.when?.[0] ?? '', now), now)
      if (!bp && generic) setAiFailed(true)
      setAiState('done')
    })
  }, [stage, aiQs, aiState]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stage !== 'build' || habit.current.noted) return
    habit.current.noted = true
    if (habit.current.taps || habit.current.free.length || habit.current.skipped) noteRun(habit.current)
  }, [stage])
  useEffect(() => { if (stage === 'ask' && !questions.length) setStage('build') }, [stage, questions.length])
  useEffect(() => { if (stage === 'build' && (!aiQs || aiState === 'done')) setStage('map') }, [stage, aiQs, aiState])

  const give = (qid: string, values: string[]) => {
    const qq = questions.find((x) => x.id === qid)
    for (const v of values) {
      if (qq?.options.some((o) => o.id === v)) habit.current.taps += 1
      else habit.current.free.push(v)
    }
    const next = { ...answers, [qid]: values }
    setAnswers(next)
    setFree('')
    if (idx + 1 >= questionsFor(archId, hit.title, next, ctx).length) setStage('build')
    else setIdx(idx + 1)
  }
  const skip = () => {
    if (!q) return
    habit.current.skipped = true
    if (q.multi && (answers[q.id] ?? []).length) { give(q.id, answers[q.id]); return }
    const next = { ...answers }
    delete next[q.id]
    if (idx + 1 >= questionsFor(archId, hit.title, next, ctx).length) setStage('build')
    else setIdx(idx + 1)
  }
  const tap = (id: string) => {
    if (!q) return
    const cur = answers[q.id] ?? []
    if (q.multi) setAnswers({ ...answers, [q.id]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] })
    else give(q.id, [id])
  }

  // Диктовка ответа: замолчал на 2 секунды — ответ уходит сам; касание поля отменяет
  const auto = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const giveRef = useRef(give)
  giveRef.current = give
  const qRef = useRef(q)
  qRef.current = q
  const voice = useVoice((said, final) => {
    setFree(said)
    clearTimeout(auto.current)
    if (final && said.trim()) auto.current = setTimeout(() => { voice.stop(); const cur = qRef.current; if (cur) giveRef.current(cur.id, [said.trim()]) }, 2000)
  })
  useEffect(() => () => { clearTimeout(auto.current); voice.stop() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (key: string, o: Over) => { editedRef.current = true; setOver((m) => ({ ...m, [key]: { ...m[key], ...o } })) }
  const pickOwner = (st: PlanStep, id: string) => {
    if (id === 'ai') patch(st.key, { who: 'assistant' })
    else if (id === 'me') patch(st.key, { who: 'me' })
    else patch(st.key, { who: 'delegate', assigneeId: id })
    setOpenKey(null)
  }
  const launch = () => {
    if (!plan) return
    const s = useStore.getState()
    const goalId = s.createPlan(plan, { raw })
    const todo = useStore.getState().tasks.filter((x) => x.goalId === goalId && x.by === 'assistant' && !x.prepared).map((x) => x.id)
    if (todo.length && brainReady()) void runAssistant(todo)
    s.say(todo.length && brainReady() ? `План запущен. Ассистент начал свои шаги: ${todo.length}` : 'План запущен')
    onDone(goalId)
  }
  const close = () => { voice.stop(); onClose() }

  const stats = plan ? planStats(plan) : null
  if (generic && (!aiMode || aiFailed)) return <NoAi title={hit.title} keys={allKeys().length} onRetry={onRetry} onPowers={onPowers && (() => { close(); onPowers() })} onClose={close} />
  return (
    <Sheet open onClose={close} full>
      <Text style={t.label}>Дорожная карта</Text>
      <Text style={[t.h2, { marginTop: 4, marginBottom: 14 }]}>{plan?.title ?? hit.title}</Text>

      {(stage === 'think' || stage === 'build') && (
        <View style={st.wait}>
          <ActivityIndicator color={C.ink} />
          <Text style={t.small}>{stage === 'think' ? 'Готовлю вопросы под это дело' : 'Раскладываю на этапы и шаги'}</Text>
        </View>
      )}

      {stage === 'ask' && q && (
        <>
          <Text style={st.q}>{q.text}</Text>
          {!!q.hint && <Text style={[t.small, { marginBottom: 10 }]}>{q.hint}</Text>}
          <View style={st.chips}>
            {q.options.map((o) => (
              <Chip key={o.id} label={o.label} on={(answers[q.id] ?? []).includes(o.id)} onPress={() => tap(o.id)} />
            ))}
          </View>
          {q.free !== 'date' && (
            <View style={st.freeRow}>
              <TextInput value={free} onChangeText={(x) => { clearTimeout(auto.current); setFree(x) }} onFocus={() => clearTimeout(auto.current)}
                placeholder={voice.listening ? 'Слушаю…' : q.freeLabel ?? 'Или своими словами'} placeholderTextColor={C.muted} style={st.free}
                returnKeyType="send" onSubmitEditing={() => { voice.stop(); if (free.trim()) give(q.id, [free.trim()]) }} />
              <Pressable onPress={() => { clearTimeout(auto.current); if (voice.listening) voice.stop(); else void voice.start() }} style={[st.mic, voice.listening && { backgroundColor: C.ink }]}
                accessibilityLabel={voice.listening ? 'Закончить диктовку' : 'Надиктовать ответ'}>
                {voice.listening ? <Square size={14} color={C.lime} fill={C.lime} /> : <Mic size={18} color={C.ink} />}
              </Pressable>
            </View>
          )}
          {voice.listening && <Text style={[t.small, { marginTop: 6 }]}>Говорите. Замолчите на 2 секунды — ответ уйдёт сам</Text>}
          {!!voice.error && <Text style={[t.small, { marginTop: 6 }]}>{voice.error}</Text>}
          <View style={st.row}>
            <Text style={t.small}>Вопрос {idx + 1} из {questions.length}</Text>
            <View style={{ flex: 1 }} />
            {!!free.trim() && <Btn kind="dark" label="Ок" onPress={() => { voice.stop(); give(q.id, [free.trim()]) }} style={{ marginRight: 8 }} />}
            <Btn label={q.multi && (answers[q.id] ?? []).length ? 'Дальше' : 'Пропустить'} onPress={skip} />
          </View>
        </>
      )}

      {stage === 'map' && plan && stats && (
        <>
          <Text style={[t.small, { marginBottom: 12 }]}>
            {plan.phases.length} {plural(plan.phases.length, ['этап', 'этапа', 'этапов'])}, {stats.total} {plural(stats.total, ['шаг', 'шага', 'шагов'])}. Финиш: {fmtShort(plan.finish)}.
          </Text>
          {plan.warnings.length > 0 && (
            <View style={st.advice}>
              <Text style={st.adviceH}>Совет ассистента</Text>
              <Text style={st.adviceT}>{plan.warnings.join(' ')}</Text>
            </View>
          )}
          <View style={st.split}>
            <Stat v={stats.ai} k="⚡ Ассистент" />
            <Stat v={stats.mine} k="Я" />
            <Stat v={stats.people} k="Поручить" last />
          </View>
          {plan.phases.map((ph, i) => {
            const steps = plan.steps.filter((s) => s.phase === i)
            if (!steps.length) return null
            return (
              <View key={ph + i} style={{ marginBottom: 8 }}>
                <Text style={st.phase}>{i + 1}. {ph}</Text>
                {steps.map((s) => {
                  const p = state.people.find((x) => x.id === s.assigneeId)
                  const ai = s.who === 'assistant'
                  const label = ai ? 'Ассистент' : p ? p.name.split(' ')[0] : s.who === 'delegate' ? 'Кому?' : 'Я'
                  const give = ai ? s.prepared?.title ?? offerFor(s.title)?.what : undefined
                  return (
                    <View key={s.key}>
                      <View style={[st.step, !s.on && { opacity: 0.45 }]}>
                        <Pressable hitSlop={8} onPress={() => patch(s.key, { on: !s.on })} style={[st.ck, s.on && st.ckOn]} accessibilityLabel={s.on ? 'Убрать шаг' : 'Вернуть шаг'}>
                          {s.on && <Check size={12} color={C.lime} strokeWidth={3} />}
                        </Pressable>
                        <View style={{ flex: 1 }}>
                          <Text style={st.stepT}>{s.title}</Text>
                          <Text style={t.small}>до {fmtShort(s.dueAt)}{give ? ` · Ассистент отдаст: ${give}` : ''}</Text>
                        </View>
                        <Pressable onPress={() => setOpenKey(openKey === s.key ? null : s.key)} style={[st.own, ai && st.ownAi]} accessibilityLabel={`Исполнитель: ${label}. Сменить`}>
                          {ai && <Zap size={13} color="#fff" fill="#fff" />}
                          <Text style={[st.ownT, ai && { color: '#fff' }]} numberOfLines={1}>{s.who === 'delegate' && p ? `→ ${label}` : label}</Text>
                        </Pressable>
                      </View>
                      {openKey === s.key && (
                        <View style={st.pick}>
                          {(s.prepared || brainReady()) && <Chip label="⚡ Ассистент" on={ai} onPress={() => pickOwner(s, 'ai')} />}
                          <Chip label="Я" on={s.who === 'me'} onPress={() => pickOwner(s, 'me')} />
                          {state.people.map((x) => <Chip key={x.id} label={x.name.split(' ')[0]} on={s.who === 'delegate' && s.assigneeId === x.id} onPress={() => pickOwner(s, x.id)} />)}
                        </View>
                      )}
                    </View>
                  )
                })}
              </View>
            )
          })}
          {plan.assumptions.length > 0 && <Text style={[t.small, { marginTop: 6 }]}>{plan.assumptions.slice(0, 2).join(' ')}</Text>}
          <Btn kind="lime" big label="Запустить" onPress={launch} disabled={!stats.total} style={{ marginTop: 16 }} />
        </>
      )}
    </Sheet>
  )
}

function Stat({ v, k, last }: { v: number; k: string; last?: boolean }) {
  return (
    <View style={[st.cell, !last && { borderRightWidth: 1, borderRightColor: C.line }]}>
      <Text style={st.v}>{v}</Text>
      <Text style={st.k}>{k}</Text>
    </View>
  )
}

/** Цель не из встроенной базы, а ИИ нет или он не ответил: шаблон «Подготовка — Работа — Проверка» не показываем. */
function NoAi({ title, keys, onRetry, onPowers, onClose }: { title: string; keys: number; onRetry: () => void; onPowers?: () => void; onClose: () => void }) {
  const fail = useLastFail()
  const recent = fail.at && Date.now() - fail.at < 10 * 60e3
  const why = !keys ? 'ИИ не подключён, а без него я могу дать только пустой шаблон. Такую цель нужно разложить по смыслу.'
    : recent && fail.kind === 'limit' ? 'Бесплатный лимит вашего ИИ на сейчас кончился. Второй ИИ подхватит, пока первый отдыхает.'
      : recent && fail.kind === 'nofree' ? 'У ключа сейчас нулевой бесплатный лимит. Подключите второй ИИ, он подменит.'
        : recent && fail.kind === 'auth' ? 'Ключ ИИ перестал подходить. Подключите его заново.'
          : recent && fail.kind === 'net' ? 'Не удалось связаться с ИИ. Проверьте интернет и попробуйте ещё раз.'
            : 'ИИ не ответил вовремя. Попробуйте ещё раз или подключите второй ИИ в команду.'
  return (
    <Sheet open onClose={onClose}>
      <Text style={t.label}>Дорожная карта</Text>
      <Text style={[t.h2, { marginTop: 4, marginBottom: 14 }]}>{title}</Text>
      <View style={st.advice}>
        <Text style={st.adviceH}>{keys ? 'ИИ сейчас не помог' : 'Нужен ИИ'}</Text>
        <Text style={st.adviceT}>{why}</Text>
      </View>
      <Text style={[t.small, { marginTop: 12 }]}>С ИИ я задам 2–3 вопроса по делу и разложу цель на настоящие шаги: какие документы, куда идти, сколько стоит и что могу сделать сам.</Text>
      {onPowers && <Btn kind="dark" big label={keys ? 'Подключить ещё один ИИ' : 'Подключить ИИ бесплатно'} onPress={onPowers} style={{ marginTop: 16 }} />}
      {keys > 0 && <Btn label="Попробовать ещё раз" onPress={onRetry} style={{ marginTop: 10 }} />}
    </Sheet>
  )
}

const st = StyleSheet.create({
  wait: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 20 },
  q: { fontFamily: F.semibold, fontSize: 17, lineHeight: 23, color: C.ink, marginBottom: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  freeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  free: { flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingHorizontal: 14, height: 46, fontFamily: F.regular, fontSize: 15, color: C.ink },
  mic: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 18 },
  advice: { borderWidth: 1, borderColor: C.ink, borderRadius: 16, padding: 14, marginBottom: 12 },
  adviceH: { fontFamily: F.semibold, fontSize: 14, color: C.ink, marginBottom: 4 },
  adviceT: { fontFamily: F.regular, fontSize: 14, lineHeight: 19, color: C.ink },
  split: { flexDirection: 'row', borderWidth: 1, borderColor: C.line, borderRadius: 16, marginBottom: 12 },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  v: { fontFamily: F.bold, fontSize: 20, color: C.ink },
  k: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 2 },
  phase: { fontFamily: F.semibold, fontSize: 13, color: C.muted, marginTop: 8, marginBottom: 6 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 12, marginBottom: 8 },
  ck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#D2D2D7', alignItems: 'center', justifyContent: 'center' },
  ckOn: { backgroundColor: C.ink, borderColor: C.ink },
  stepT: { fontFamily: F.medium, fontSize: 14, color: C.ink },
  own: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingVertical: 5, paddingHorizontal: 10, maxWidth: 130 },
  ownAi: { backgroundColor: C.ink, borderColor: C.ink },
  ownT: { fontFamily: F.medium, fontSize: 12, color: C.ink },
  pick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -2, marginBottom: 10, paddingLeft: 34 },
})
