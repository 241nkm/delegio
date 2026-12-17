// «Разложи и сделай»: большая цель превращается в дорожную карту.
// Ассистент задаёт вопросы по одному, с готовыми вариантами; карта растёт под вопросами.
// На карте у каждого шага есть исполнитель: «⚡ Ассистент», «Я» или человек из «Людей».

import { useEffect, useMemo, useRef, useState } from 'react'
import { archetypeById, buildPlan, DYNAMIC, questionsFor } from '../ai/plans'
import { fmtAnswer, one, planStats, qDeadline, qWhen, type Answers, type Blueprint, type Plan, type PlanContext, type PlanQuestion, type PlanStep } from '../ai/planner'
import { brainReady } from '../ai/brain/engine'
import { allKeys, cloudReady, roomy, useLastFail, warmCloud } from '../ai/brain/cloud'
import { aiArchetype, aiPlanDraft, aiQuestions, answersText, withDeadline, type PlanProgress } from '../ai/brain/goal'
import { savePlanExample } from '../ai/brain/plancheck'
import { deadlineOf } from '../ai/planner'
import { Mic } from 'lucide-react'
import { useDictation } from './dictate'
import { runAssistant } from '../ai/brain/enhance'
import { proNow } from '../core/plan'
import { offerFor } from '../ai/brain/executor'
import { roleLabel } from '../ai/roles'
import { parseDate, addDays } from '../ai/dates'
import { noteRun } from '../ai/style'
import { firstName, fmtDate, fmtDue, fmtRange, plural } from '../lib/format'
import { useStore, type FlowSeed } from '../store'
import { OwnerLabel, type OwnerOption } from './kit'

interface Over {
  who?: PlanStep['who']
  /** null — поручить, но пока некому. */
  assigneeId?: string | null
  on?: boolean
  /** Своё название шага. */
  title?: string
}

const INTRO: Record<string, string> = {
  manufacturing: 'Это большой проект. Соберу дорожную карту: этапы, сроки и кто что делает. Часть шагов возьму на себя сразу.',
  trip: 'Соберу поездку: подготовлю поиск билетов и дела до выезда.',
  cooking: 'Помогу приготовить: дам список продуктов и разложу всё по времени.',
  generic: 'Соберу план по вашим ответам.',
  ai: 'Пара вопросов — и план готов.',
  buy: 'Разложу покупку на шаги. Пара вопросов, чтобы шаги были про вашу покупку, а не общие.',
}
/** Цели, которые с умным помощником раскладывает модель: свои вопросы под цель и план по ответам.
 * Для остальных видов (производство, поездка, готовка…) встроенные планы подробнее, их оставляем. */
const AI_FIRST = new Set(['generic', 'product', 'buy'])
const BUILD = ['Раскладываю на этапы и шаги…']

function applyOver(plan: Plan, over: Record<string, Over>): Plan {
  return {
    ...plan,
    steps: plan.steps.map((s) => {
      const o = over[s.key]
      if (!o) return s
      const who = o.who ?? s.who
      const assigneeId = who === 'delegate' ? (o.assigneeId === null ? undefined : o.assigneeId ?? s.assigneeId ?? s.options[0]?.person.id) : undefined
      return { ...s, who, assigneeId, why: s.options.find((c) => c.person.id === assigneeId)?.why, on: o.on ?? s.on, title: o.title ?? s.title }
    }),
  }
}

function answerLabel(q: PlanQuestion, values: string[]): string {
  return values.length ? fmtAnswer(q, values) : 'пропущено'
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Срок ползунком: от завтра до полугода, под ним дата словами. */
function DaysPick({ now, onPick }: { now: Date; onPick: (v: string) => void }) {
  const [n, setN] = useState(14)
  const d = addDays(now, n)
  return (
    <div className="days-pick">
      <label htmlFor="days">До {fmtDate(d.toISOString(), now)} · {n} {plural(n, ['день', 'дня', 'дней'])}</label>
      <div className="row" style={{ gap: 10 }}>
        <input id="days" type="range" min={1} max={180} step={1} value={n} onChange={(e) => setN(Number(e.target.value))} style={{ flex: 1 }} aria-label="Срок в днях" />
        <button className="btn dark" onClick={() => onPick(iso(d))}>Ок</button>
      </div>
    </div>
  )
}

export function Flow({ seed }: { seed: FlowSeed }) {
  const people = useStore((s) => s.people)
  const tasks = useStore((s) => s.tasks)
  const spaces = useStore((s) => s.spaces)
  const settings = useStore((s) => s.settings)
  const [now] = useState(() => new Date())
  const [answers, setAnswers] = useState<Answers>({})
  const [idx, setIdx] = useState(0)
  // Цель без готового плана, а умный помощник включён: вопросы и план придумывает модель на устройстве
  // С облачным ключом любую цель (завод, поездку, ремонт) ведёт ИИ: вопросы по сути и план под это дело, без шаблона
  const [aiMode] = useState(() => cloudReady() || (AI_FIRST.has(seed.fit === 'generic' ? 'generic' : seed.archetype) && brainReady()))
  const [aiQs, setAiQs] = useState<PlanQuestion[] | null>(null)
  // Цель не из базы и ИИ не помог: честно говорим причину вместо пустого каркаса «Подготовка — Работа — Проверка»
  const generic = seed.archetype === 'generic' || seed.fit === 'generic'
  const [aiFailed, setAiFailed] = useState(false)
  const [round, setRound] = useState(0)
  const [aiState, setAiState] = useState<'idle' | 'busy' | 'done'>('idle')
  const bpRef = useRef<Blueprint | null>(null)
  const editedRef = useRef(false)
  const [reviewed, setReviewed] = useState(0)
  const skipped = useRef(false)
  // Как человек отвечает: по этому ассистент подстраивает число вопросов в следующий раз
  const habit = useRef({ taps: 0, free: [] as string[], skipped: false, noted: false })
  const [stage, setStage] = useState<'think' | 'ask' | 'build' | 'map'>(() => (aiMode ? 'think' : 'ask'))
  const [over, setOver] = useState<Record<string, Over>>({})
  const [shown, setShown] = useState(0)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [free, setFree] = useState('')
  const [multi, setMulti] = useState<string[]>([])
  const [showWhy, setShowWhy] = useState(false)
  // Правки владельца: названия этапов и свои шаги
  const [names, setNames] = useState<Record<number, string>>({})
  const [extra, setExtra] = useState<PlanStep[]>([])

  const ctx = useMemo<PlanContext>(() => ({ people, tasks, spaces, spaceId: seed.spaceId, settings, now }), [people, tasks, spaces, seed.spaceId, settings, now])
  const archId = aiQs ? 'ai' : seed.archetype
  const arch = archetypeById(archId)
  const questions = useMemo(() => questionsFor(archId, seed.title, answers, ctx), [archId, seed, answers, ctx])
  // aiState в зависимостях: когда модель прислала план, карта пересобирается
  const base = useMemo(() => buildPlan(archId, seed.title, answers, ctx), [archId, seed, answers, ctx, aiState, reviewed]) // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => {
    const p = applyOver({ ...base, steps: [...base.steps, ...extra] }, over)
    return { ...p, phases: p.phases.map((n, i) => names[i]?.trim() || n) }
  }, [base, over, extra, names])
  const stats = planStats(plan)
  const q = questions[idx]

  // Модель придумывает вопросы под эту цель. Не вышло — обычные вопросы общего каркаса.
  useEffect(() => {
    if (!aiMode) return
    let live = true
    void aiQuestions(seed.title, undefined, seed.archetype !== 'generic' && seed.archetype !== 'buy' && seed.fit !== 'generic').then((qs) => {
      if (!live || skipped.current) return
      if (qs) {
        // Срок спрашиваем всегда сами (кнопки и ползунок), если его нет в словах
        const big = seed.archetype !== 'generic' && seed.archetype !== 'buy' && seed.fit !== 'generic'
        const dl = big ? qWhen('К какому сроку хотите?', [['m6', 'За полгода'], ['y1', 'За год'], ['none', 'Скажите, как реально']]) : qDeadline()
        const all = parseDate(seed.title, new Date()).date ? qs : [...qs, dl]
        DYNAMIC.set('ai', aiArchetype(all, () => bpRef.current, archetypeById(seed.archetype)))
        setAiQs(all)
      } else if (generic) { setAiFailed(true); return }
      setStage('ask')
    })
    return () => { live = false }
  }, [aiMode, seed.title, seed.archetype, round]) // eslint-disable-line react-hooks/exhaustive-deps
  // План пишется заранее: как только остался только вопрос про срок (он не меняет состав шагов).
  // Срок потом лишь ставит даты и, если не успеть, совет ассистента на карте.
  const draft = useRef<{ key: string; p: Promise<Blueprint | null> } | null>(null)
  // Заранее начатые планы: по ответам, которые человек скорее всего даст (первые варианты), и по настоящим
  const drafts = useRef(new Map<string, Promise<Blueprint | null>>())
  // Каркас и готовые этапы по ключу ответов: показываем, пока план дописывается
  const [prog, setProg] = useState<Record<string, PlanProgress>>({})
  const big = seed.archetype !== 'generic' && seed.archetype !== 'buy' && seed.fit !== 'generic'
  const keyOf = (a: Answers) => JSON.stringify(Object.entries(a).filter(([k]) => k !== 'when'))
  const startDraft = (a: Answers) => {
    if (!aiQs) return null
    const key = keyOf(a)
    let p = drafts.current.get(key)
    if (!p) {
      p = aiPlanDraft(seed.title, aiQs, a, undefined, (fixed) => {
        // План стал лучше фоном: подменяем, только если человек ещё ничего не правил руками
        if (editedRef.current || draft.current?.key !== key) return
        bpRef.current = withDeadline(fixed, deadlineOf(answersRef.current.when?.[0] ?? '', now), now)
        setReviewed((n) => n + 1)
      }, (pr) => setProg((m) => ({ ...m, [key]: pr })), { big })
      drafts.current.set(key, p)
    }
    draft.current = { key, p }
    return p
  }
  // Пока человек отвечает на вопросы, план уже строится по самым вероятным ответам (первый вариант каждого).
  // Ответил так же — план готов к последнему нажатию. Только на платном главном ИИ: бесплатные лимиты не тратим.
  useEffect(() => {
    if (stage !== 'ask' || !aiQs || !roomy()) return
    const likely: Answers = {}
    for (const x of aiQs) if (x.id !== 'when' && x.options[0] && !x.multi) likely[x.id] = [x.options[0].id]
    if (Object.keys(likely).length === aiQs.filter((x) => x.id !== 'when').length) {
      const key = keyOf(likely)
      if (!drafts.current.has(key)) {
        const keep = draft.current
        void startDraft(likely)
        draft.current = keep
      }
    }
  }, [stage, aiQs]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { warmCloud() }, [])
  const answersRef = useRef(answers)
  answersRef.current = answers
  useEffect(() => {
    if (stage === 'ask' && aiQs && q?.id === 'when') void startDraft(answers)
  }, [stage, aiQs, q?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stage !== 'build' || !aiQs || aiState !== 'idle') return
    setAiState('busy')
    void (startDraft(answers) ?? Promise.resolve(null)).then((bp) => {
      bpRef.current = bp && withDeadline(bp, deadlineOf(answers.when?.[0] ?? '', now), now)
      if (!bp && generic) { setAiFailed(true); return }
      setAiState('done')
    })
  }, [stage, aiQs, aiState, seed.title, answers, now]) // eslint-disable-line react-hooks/exhaustive-deps
  // Вопросы пройдены: запоминаем, как человек отвечал
  useEffect(() => {
    if (stage !== 'build' || habit.current.noted) return
    habit.current.noted = true
    if (habit.current.taps || habit.current.free.length || habit.current.skipped) noteRun(habit.current)
  }, [stage])

  // Вопросов нет — сразу собираем карту
  useEffect(() => { if (stage === 'ask' && !questions.length) setStage('build') }, [stage, questions.length])

  // Карта открывается, как только план готов: без искусственных пауз
  useEffect(() => {
    if (stage === 'build' && (!aiQs || aiState === 'done')) { setShown(0); setStage('map') }
  }, [stage, aiQs, aiState])
  useEffect(() => {
    if (stage !== 'map' || shown >= plan.phases.length) return
    const id = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 60 : 140)
    return () => clearTimeout(id)
  }, [stage, shown, plan.phases.length])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [stage])

  const give = (qid: string, values: string[]) => {
    const qq = questions.find((x) => x.id === qid)
    for (const v of values) {
      if (qq?.options.some((o) => o.id === v) || /^\d{4}-\d{2}-\d{2}$/.test(v)) habit.current.taps += 1
      else habit.current.free.push(v)
    }
    const next = { ...answers, [qid]: values }
    setAnswers(next)
    setFree('')
    setMulti([])
    if (idx + 1 >= questionsFor(archId, seed.title, next, ctx).length) setStage('build')
    else setIdx(idx + 1)
  }
  // Диктовка ответа: замолчал на 2 секунды — ответ уходит сам; любое касание поля отменяет
  const giveRef = useRef(give)
  giveRef.current = give
  const qRef = useRef(q)
  qRef.current = q
  const autoGive = useRef<number | undefined>(undefined)
  const dict = useDictation((t, final) => {
    setFree(t)
    window.clearTimeout(autoGive.current)
    if (final && t.trim()) autoGive.current = window.setTimeout(() => { dict.stop(); const cur = qRef.current; if (cur) giveRef.current(cur.id, [t.trim()]) }, 2000)
  })
  useEffect(() => () => window.clearTimeout(autoGive.current), [])
  const backTo = (i: number) => {
    // Возврат к вопросу: ответы на него и следующие задаются заново
    const keep: Answers = {}
    questions.slice(0, i).forEach((x) => { if (answers[x.id]) keep[x.id] = answers[x.id] })
    setAnswers(keep)
    setIdx(i)
    setFree('')
    setMulti([])
    setStage('ask')
  }

  const patch = (key: string, o: Over) => { editedRef.current = true; setOver((m) => ({ ...m, [key]: { ...m[key], ...o } })) }
  const pick = (st: PlanStep, id: string) => {
    if (id === 'ai') patch(st.key, { who: 'assistant' })
    else if (id === 'me') patch(st.key, { who: 'me' })
    else patch(st.key, { who: 'delegate', assigneeId: id })
  }
  const addPerson = (st: PlanStep, name: string) => {
    if (!useStore.getState().roomForPerson()) return
    const p = useStore.getState().addPerson({ name })
    pick(st, p.id)
  }
  const addStep = (phase: number) => {
    const like = plan.steps.filter((x) => x.phase === phase).at(-1)
    if (!like) return
    const key = `own-${Date.now()}`
    setExtra((xs) => [...xs, { ...like, key, title: 'Новый шаг', who: 'me', assigneeId: undefined, why: undefined, prepared: undefined, sub: undefined, crit: undefined, note: undefined, role: undefined, on: true, critical: false, options: like.options }])
    setOpenKey(key)
  }
  const optionsOf = (st: PlanStep): { list: OwnerOption[]; groups: Record<number, string> } => {
    const list: OwnerOption[] = []
    if (st.prepared) list.push({ id: 'ai', label: '⚡ Ассистент', hint: `Подготовит: ${st.prepared.title}`, on: st.who === 'assistant' })
    // Умный помощник может взять любой шаг, который делается текстом: обзор, расчёт, план, письмо
    else if (brainReady()) {
      const o = offerFor(st.title)
      list.push({ id: 'ai', label: '⚡ Ассистент', hint: o ? `Сделает ${o.what} сразу после запуска` : 'Возьмёт всё, что делается текстом: обзор, расчёт, план, черновики', on: st.who === 'assistant' })
    }
    list.push({ id: 'me', label: 'Я', hint: 'Дело встанет в ваш план', on: st.who === 'me' })
    const groups: Record<number, string> = {}
    if (st.options.length) groups[list.length] = 'Подходят по профилю'
    for (const c of st.options) list.push({ id: c.person.id, label: c.person.name, hint: c.why, on: st.who === 'delegate' && st.assigneeId === c.person.id })
    const rest = people.filter((p) => !st.options.some((c) => c.person.id === p.id))
    if (rest.length) groups[list.length] = 'Остальные'
    for (const p of rest) list.push({ id: p.id, label: p.name, hint: p.role || undefined, on: st.who === 'delegate' && st.assigneeId === p.id })
    return { list, groups }
  }

  const launch = () => {
    const s = useStore.getState()
    const goalId = s.createPlan(plan, { raw: seed.raw, fromTaskId: seed.fromTaskId })
    // Без Pro и после пробного месяца проект не создан: открыт экран «Тариф»
    if (!goalId) return
    // Принятый план (с правками человека) — образец для следующих похожих целей; убранные шаги — «так не надо»
    if (aiQs) {
      const who = (x: PlanStep) => (x.who === 'assistant' ? 'ai' : x.who === 'me' ? 'me' : 'team')
      savePlanExample({
        title: seed.title,
        answers: answersText(aiQs.filter((x) => x.id !== 'when'), answers).replace(/\n/g, '; '),
        phases: plan.phases,
        steps: plan.steps.filter((x) => x.on).map((x) => ({ t: x.title, w: who(x), p: x.phase })),
        dropped: plan.steps.filter((x) => !x.on).map((x) => x.title),
      })
    }
    const from = one(answers, 'from')
    if (seed.archetype === 'trip' && from && !s.settings.city) s.setSettings({ city: from })
    s.openGoal(goalId)
    // Шаги ассистента без готовой заготовки он делает сам (Pro), по одному, сразу после запуска.
    // Бесплатно — по кнопке «Сделать» у шага
    const todo = useStore.getState().tasks.filter((t) => t.goalId === goalId && t.by === 'assistant' && !t.prepared).map((t) => t.id)
    const auto = todo.length > 0 && brainReady() && proNow()
    if (auto) void runAssistant(todo)
    const toast = useStore.getState().ui.toast
    if (!toast || !/Pro бесплатно/.test(toast.text)) s.say(auto ? `План запущен. Ассистент начал свои шаги: ${todo.length}` : 'План запущен')
  }
  const exit = () => useStore.getState().closeFlow()
  const retry = () => { drafts.current.clear(); draft.current = null; setAiFailed(false); setAiQs(null); setAiState('idle'); setAnswers({}); setIdx(0); setStage(aiMode ? 'think' : 'ask'); setRound((n) => n + 1) }
  if (generic && (!aiMode || aiFailed)) return <NoAi title={seed.title} onRetry={retry} onClose={exit} />

  if (stage === 'map') {
    const growing = shown < plan.phases.length
    return (
      <section className="flow in" aria-label="Дорожная карта" style={{ gap: 22 }}>
        <button className="back" onClick={() => (questions.length ? backTo(questions.length - 1) : exit())}>← {questions.length ? 'К вопросам' : 'Назад'}</button>
        <div>
          <div className="eyebrow">Дорожная карта</div>
          <h1 className="map-h">{plan.title}</h1>
          <p className="map-p">
            {plan.phases.length} {plural(plan.phases.length, ['этап', 'этапа', 'этапов'])}, {stats.total} {plural(stats.total, ['дело', 'дела', 'дел'])}. Финиш: {fmtDate(plan.finish, now)}.
          </p>
        </div>
        {plan.warnings.map((w) => <div className="advice" key={w}><b>Совет ассистента</b><span>{w}</span></div>)}
        <div className="card split">
          <div><div className="v">{stats.total}</div><div className="k">{plural(stats.total, ['шаг', 'шага', 'шагов'])}</div></div>
          <div><div className="v">{stats.ai}</div><div className="k">⚡ Ассистент</div></div>
          <div><div className="v">{stats.mine}</div><div className="k">Я</div></div>
          <div style={{ borderRight: 0 }}><div className="v">{stats.people}</div><div className="k">Поручить</div></div>
        </div>
        <p className="small muted" style={{ marginTop: -8 }}>
          Всё можно поправить: нажмите на метку исполнителя, чтобы выбрать человека из списка или добавить нового; на шаг, чтобы переименовать; на название этапа, чтобы изменить его.
          {stats.gapSteps > 0 && ` Для ${stats.gapSteps} ${plural(stats.gapSteps, ['дела', 'дел', 'дел'])} исполнителя нет: пока они на вас.`}
        </p>
        <div>
          {plan.phases.slice(0, shown).map((name, pi) => {
            const steps = plan.steps.filter((x) => x.phase === pi)
            if (!steps.length) return null
            const live = steps.filter((x) => x.on)
            const from = live.reduce((m, x) => (x.startAt < m ? x.startAt : m), live[0]?.startAt ?? steps[0].startAt)
            const to = live.reduce((m, x) => (x.dueAt > m ? x.dueAt : m), live[0]?.dueAt ?? steps[0].dueAt)
            return (
              <div className="phase in" key={pi}>
                <div className="rail" aria-hidden="true"><span className="n">{plan.phases.slice(0, pi).filter((_, j) => plan.steps.some((x) => x.phase === j)).length + 1}</span></div>
                <div className="body">
                  <div className="head">
                    <input className="phase-inp" value={names[pi] ?? name} onChange={(e) => setNames((m) => ({ ...m, [pi]: e.target.value }))} aria-label={`Название этапа ${pi + 1}`} />
                    <span className="when">{fmtRange(from, to, now)}</span>
                  </div>
                  {steps.map((st) => {
                    const p = people.find((x) => x.id === st.assigneeId)
                    const kind = st.who === 'assistant' ? 'ai' : st.who === 'me' ? 'me' : p ? 'them' : 'gap'
                    const text = kind === 'ai' ? 'Ассистент' : kind === 'me' ? 'Я' : p ? `→ ${firstName(p.name)}` : 'Кому?'
                    const sub = kind === 'ai' ? (st.note?.startsWith('Ассистент отдаст') ? st.note : st.prepared ? `Ассистент подготовит сразу: ${st.prepared.title}` : (brainReady() ? 'Ассистент сделает сразу после запуска' : 'Ассистент сделает основу по кнопке в шаге'))
                      : kind === 'them' ? st.why ?? p?.role ?? ''
                      : kind === 'gap' ? (st.role ? `В «Людях» нет человека с навыком «${roleLabel(st.role)}». Пока дело на вас.` : 'Выберите человека из списка.')
                      : st.crit ? `Готово, когда: ${st.crit}` : st.sub?.length ? `${st.sub.length} ${plural(st.sub.length, ['шаг', 'шага', 'шагов'])} внутри` : st.note ?? ''
                    const o = optionsOf(st)
                    const open = openKey === st.key
                    return (
                      <div className={`step v8 k-${kind} ${st.on ? '' : 'off'} ${open ? 'open' : ''}`} key={st.key}>
                        <button className="mid" onClick={() => setOpenKey(open ? null : st.key)} aria-expanded={open}>
                          <div className={`ttl ${st.on ? '' : 'strike'}`}>{st.title}</div>
                          <div className="sub"><span className="due">{st.who === 'assistant' && st.prepared ? 'сразу' : `до ${fmtDue(st.dueAt, st.hasTime, now)}`}</span>{sub ? ` · ${sub}` : ''}</div>
                        </button>
                        <OwnerLabel kind={kind} text={text} title={kind === 'gap' ? 'Некому поручить: выберите человека или оставьте дело себе' : undefined} options={st.on ? o.list : undefined} groups={o.groups} onPick={(id) => pick(st, id)} onAdd={(n) => addPerson(st, n)} />
                        {open && (
                          <div className="more in">
                            <input className="inp" value={st.title} onChange={(e) => patch(st.key, { title: e.target.value })} aria-label="Название шага" autoFocus={st.key.startsWith('own-')} />
                            {st.crit && kind !== 'me' && <div>Готово, когда: {st.crit}</div>}
                            {st.sub && <ul>{st.sub.map((x) => <li key={x}>{x}</li>)}</ul>}
                            {st.prepared && (
                              <div className="note ai">
                                <b>{kind === 'ai' ? 'Ассистент подготовит' : 'Заготовка ассистента'}: {st.prepared.title}.</b>{' '}
                                {st.prepared.items ? `${st.prepared.items.length} ${plural(st.prepared.items.length, ['пункт', 'пункта', 'пунктов'])}: ${st.prepared.items.slice(0, 2).join('; ')}…` : st.prepared.links ? st.prepared.links.map((l) => l.label).join(', ') + '.' : 'Текст-черновик.'}
                                {st.prepared.note ? ` ${st.prepared.note}` : ''}
                              </div>
                            )}
                            {st.note && <div>{st.note}</div>}
                            {st.critical && st.who !== 'assistant' && <div className="muted">От этого шага зависит срок всего плана.</div>}
                            <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => patch(st.key, { on: !st.on })}>{st.on ? 'Убрать из плана' : 'Вернуть в план'}</button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                  <button className="step-add" onClick={() => addStep(pi)}>+ Шаг в этап «{names[pi] ?? name}»</button>
                </div>
              </div>
            )
          })}
          {growing && <div className="grow-line blink"><i />{BUILD[Math.min(shown, BUILD.length - 1)]}</div>}
        </div>
        {!growing && (
          <>
            {plan.assumptions.length > 0 && (
              <div>
                <button className="link muted" onClick={() => setShowWhy((v) => !v)} aria-expanded={showWhy}>Допущения плана · {plan.assumptions.length}</button>
                {showWhy && <ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18, color: 'var(--text2)' }}>{plan.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>}
              </div>
            )}
            <div className="launch">
              <span>
                {stats.ai > 0 ? `⚡ Ассистент начнёт сразу: ${stats.ai}. ` : `План из ${stats.total} ${plural(stats.total, ['шага', 'шагов', 'шагов'])} готов. `}
                {stats.people > 0 ? `Поручения (${stats.people}) покажу перед отправкой.` : stats.ai > 0 ? 'Ваши шаги встанут в план по дням.' : ''}
              </span>
              <button className="btn lime big" onClick={launch} disabled={!stats.total}>Запустить</button>
            </div>
          </>
        )}
      </section>
    )
  }

  const asked = questions.slice(0, idx)
  const freeKind = q ? q.free ?? (q.multi ? undefined : 'text') : undefined
  return (
    <section className="flow in" aria-label="Разбор цели">
      <button className="back" onClick={exit}>← Назад</button>
      <div className="bubble">{seed.raw}</div>
      <div className="said">
        {INTRO[aiMode ? 'ai' : seed.fit === 'generic' ? 'generic' : seed.archetype] ?? 'Разложу на этапы и шаги со сроками. Часть возьму на себя, остальное предложу поручить.'}
        {stage === 'ask' && questions.length > 0 && idx === 0 && ` Сначала ${questions.length} ${plural(questions.length, ['вопрос', 'вопроса', 'вопросов'])}: отвечайте нажатием${q?.free === 'text' ? ' или своими словами' : ''}.`}
      </div>
      {asked.length > 0 && (
        <div className="qa" aria-label="Ваши ответы">
          {asked.map((x, i) => (
            <button key={x.id} onClick={() => backTo(i)} title="Изменить ответ">
              <span>{x.text}</span><b>{answerLabel(x, answers[x.id] ?? [])}</b>
            </button>
          ))}
        </div>
      )}
      {stage === 'ask' && q && (
        <div className="in" key={q.id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="qnum">Вопрос {idx + 1} из {questions.length}</div>
          <div className="qtext">{q.text}</div>
          {q.hint && <div className="small muted" style={{ marginTop: -6 }}>{q.hint}</div>}
          <div className="chips">
            {q.options.map((o) => (
              <button key={o.id} className={`chip ${q.multi && multi.includes(o.id) ? 'on' : ''}`} aria-pressed={q.multi ? multi.includes(o.id) : undefined}
                onClick={() => (q.multi ? setMulti((m) => (m.includes(o.id) ? m.filter((x) => x !== o.id) : [...m, o.id])) : give(q.id, [o.id]))}>
                {o.label}
                {o.hint && <small>{o.hint}</small>}
              </button>
            ))}
          </div>
          {q.free === 'days' && <DaysPick now={now} onPick={(v) => give(q.id, [v])} />}
          {freeKind && freeKind !== 'days' && (
            <form className="free" onSubmit={(e) => { e.preventDefault(); dict.stop(); window.clearTimeout(autoGive.current); if (free.trim()) give(q.id, [free.trim()]) }}>
              <label htmlFor="free">{q.freeLabel ?? 'Или своими словами'}</label>
              <div className="free-row">
                <input id="free" className="inp" type={freeKind === 'date' ? 'date' : 'text'} value={free} placeholder={dict.listening ? 'Слушаю…' : ''}
                  onChange={(e) => { window.clearTimeout(autoGive.current); setFree(e.target.value) }} />
                {freeKind === 'text' && dict.supported && (
                  <button type="button" className={`free-mic ${dict.listening ? 'live' : ''}`} aria-label={dict.listening ? 'Закончить диктовку' : 'Надиктовать ответ'}
                    onClick={() => { window.clearTimeout(autoGive.current); if (dict.listening) dict.stop(); else dict.start(free) }}><Mic size={18} strokeWidth={2} /></button>
                )}
                <button className="btn dark" type="submit" disabled={!free.trim()}>Ок</button>
              </div>
              {dict.listening && <span className="tiny muted">Говорите. Замолчите на 2 секунды — ответ уйдёт сам</span>}
            </form>
          )}
          <div className="row" style={{ gap: 16 }}>
            {q.multi && <button className="btn dark" onClick={() => give(q.id, multi)}>{multi.length ? 'Дальше' : 'Ничего из этого'}</button>}
            <button className="link muted" onClick={() => { habit.current.skipped = true; setStage('build') }}>Хватит вопросов, сделай как считаешь лучше</button>
          </div>
        </div>
      )}
      {stage === 'think' && (
        <div className="in stack" style={{ gap: 10 }}>
          <div className="blink" style={{ fontSize: 18, color: 'var(--text2)' }}>Готовлю вопросы по этому делу…</div>
          <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => { skipped.current = true; setStage('ask') }}>Не ждать, задать общие вопросы</button>
        </div>
      )}
      {stage === 'build' && (() => {
        const pr = draft.current ? prog[draft.current.key] : undefined
        if (!pr) return <div className="in blink" style={{ fontSize: 18, color: 'var(--text2)' }}>{BUILD[0]}</div>
        const ready = pr.steps.filter(Boolean).length
        return (
          <div className="card draft in" aria-label="План строится">
            <div className="tiny muted" style={{ fontWeight: 600 }}>
              Каркас готов{pr.ms !== undefined ? ` за ${(pr.ms / 1000).toFixed(1).replace('.', ',')} с` : ''} · прорабатываю этапы {ready} из {pr.phases.length}
            </div>
            {pr.phases.map((name, i) => (
              <div key={i} className="stack" style={{ gap: 4 }}>
                <div className="ph"><span>{i + 1}. {name}</span><span>{pr.steps[i] ? `${pr.steps[i]!.length} ${plural(pr.steps[i]!.length, ['шаг', 'шага', 'шагов'])}` : ''}</span></div>
                {pr.steps[i]
                  ? pr.steps[i]!.slice(0, 6).map((t) => <div key={t} className="small" style={{ paddingLeft: 14, color: 'var(--text2)' }}>· {t}</div>)
                  : <div className="small blink" style={{ paddingLeft: 14, color: 'var(--text2)' }}>прорабатываю…</div>}
              </div>
            ))}
          </div>
        )
      })()}
      {stage === 'ask' && q && !aiQs && (
        <div className="card draft" aria-label="Черновик карты">
          <div className="tiny muted" style={{ fontWeight: 600 }}>Черновик карты · {arch.label.toLowerCase()} · уточняется с каждым ответом</div>
          {base.phases.map((name, pi) => {
            const n = base.steps.filter((x) => x.phase === pi).length
            return n ? <div className="ph" key={name}><span>{pi + 1}. {name}</span><span>{n} {plural(n, ['дело', 'дела', 'дел'])}</span></div> : null
          })}
          <div className="ph" style={{ borderTop: '1px solid var(--line)', paddingTop: 8, fontWeight: 600 }}>
            <span>Всего {base.steps.length} {plural(base.steps.length, ['дело', 'дела', 'дел'])}</span><span>финиш: {fmtDate(base.finish, now)}</span>
          </div>
        </div>
      )}
    </section>
  )
}

/** Цель не из встроенной базы, а ИИ нет или он не ответил: шаблон «Подготовка — Работа — Проверка» не показываем. */
function NoAi({ title, onRetry, onClose }: { title: string; onRetry: () => void; onClose: () => void }) {
  const fail = useLastFail()
  const keys = allKeys().length
  const recent = !!fail.at && Date.now() - fail.at < 10 * 60e3
  const why = !keys ? 'ИИ не подключён, а без него я могу дать только пустой шаблон. Такую цель нужно разложить по смыслу.'
    : recent && fail.kind === 'limit' ? 'Бесплатный лимит вашего ИИ на сейчас кончился. Второй ИИ подхватит, пока первый отдыхает.'
      : recent && fail.kind === 'nofree' ? 'У ключа сейчас нулевой бесплатный лимит. Подключите второй ИИ, он подменит.'
        : recent && fail.kind === 'auth' ? 'Ключ ИИ перестал подходить. Подключите его заново.'
          : recent && fail.kind === 'net' ? 'Не удалось связаться с ИИ. Проверьте интернет и попробуйте ещё раз.'
            : 'ИИ не ответил вовремя. Попробуйте ещё раз или подключите второй ИИ в команду.'
  const powers = () => { onClose(); useStore.getState().openMore('settings'); setTimeout(() => document.getElementById('powers')?.scrollIntoView({ block: 'start' }), 300) }
  return (
    <section className="flow in" aria-label="Дорожная карта" style={{ gap: 16 }}>
      <button className="back" onClick={onClose}>← Назад</button>
      <div>
        <div className="eyebrow">Дорожная карта</div>
        <h1 className="map-h">{title}</h1>
      </div>
      <div className="advice"><b>{keys ? 'ИИ сейчас не помог' : 'Нужен ИИ'}</b><span>{why}</span></div>
      <p className="small">С ИИ я задам 2–3 вопроса по делу и разложу цель на настоящие шаги: какие документы, куда идти, сколько стоит и что могу сделать сам.</p>
      <div className="row">
        <button className="btn dark big" onClick={powers}>{keys ? 'Подключить ещё один ИИ' : 'Подключить ИИ бесплатно'}</button>
        {keys > 0 && <button className="btn line" onClick={onRetry}>Попробовать ещё раз</button>}
      </div>
    </section>
  )
}
