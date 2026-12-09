import { ArrowUp, Mic, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { parsePhrase, type ParseResult } from '../ai/parser'
import { channelName, fmtDue, fmtMoney, useStore } from '../store'

const EXAMPLES = [
  'Поручи Ивану отправить КП до пятницы',
  'Потратил 3500 на такси',
  'Встреча с Ольгой завтра в 15:00',
  'Цель: запустить сайт к лету',
  'Запомни, что Дмитрий в отпуске до 20-го',
  'Каждый понедельник планёрка в 10:00',
]

const KIND: Record<ParseResult['kind'], string> = {
  task: 'Дело', expense: 'Расход', income: 'Доход', goal: 'Цель', event: 'Встреча', fact: 'Запомнить о человеке',
}
const RECUR = { daily: 'каждый день', weekdays: 'по будням', weekly: 'каждую неделю', monthly: 'каждый месяц' }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SR = any

export function CommandBar() {
  const [text, setText] = useState('')
  const [rec, setRec] = useState(false)
  const [ph, setPh] = useState(0)
  const people = useStore((s) => s.people)
  const face = useStore((s) => s.ui.face)
  const cur = useStore((s) => s.settings.currency)
  const apply = useStore((s) => s.apply)
  const say = useStore((s) => s.say)
  const input = useRef<HTMLInputElement>(null)
  const recRef = useRef<SR>(null)

  useEffect(() => {
    const id = setInterval(() => setPh((x) => (x + 1) % EXAMPLES.length), 4000)
    return () => clearInterval(id)
  }, [])

  const parsed = useMemo(() => (text.trim().length >= 3 ? parsePhrase(text, people, face) : null), [text, people, face])

  const submit = () => {
    if (!parsed) return
    apply(parsed, text.trim())
    setText('')
    input.current?.blur()
  }

  const voice = () => {
    const w = window as SR
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!Ctor) { say('Голосовой ввод не поддерживается этим браузером'); return }
    if (rec) { recRef.current?.stop(); return }
    const r = new Ctor()
    r.lang = 'ru-RU'
    r.interimResults = true
    r.onresult = (e: SR) => setText(Array.from(e.results as SR[]).map((x: SR) => x[0].transcript).join(' '))
    r.onend = () => { setRec(false); input.current?.focus() }
    r.onerror = () => { setRec(false); say('Не удалось включить микрофон') }
    recRef.current = r
    setRec(true)
    r.start()
  }

  const assignee = parsed?.kind === 'task' ? people.find((p) => p.id === parsed.assigneeId) : undefined

  return (
    <div className="cmd">
      <div className="cmd-box">
        <Sparkles size={19} color="var(--accent)" aria-hidden="true" />
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') setText('') }}
          placeholder={EXAMPLES[ph]}
          aria-label="Скажите или напишите ассистенту"
          enterKeyHint="send"
        />
        <button className={'icon-btn' + (rec ? ' rec' : '')} onClick={voice} aria-label={rec ? 'Остановить запись' : 'Голосовой ввод'}><Mic size={19} /></button>
        {text.trim() && <button className="icon-btn" style={{ background: 'var(--accent)', color: '#fff' }} onClick={submit} aria-label="Выполнить"><ArrowUp size={19} /></button>}
      </div>
      {parsed && (
        <div className="preview" role="status">
          <div className="kind">{parsed.kind === 'task' && assignee ? 'Поручение' : KIND[parsed.kind]}</div>
          {parsed.kind === 'task' && (
            <>
              <div className="ttl">{parsed.title}</div>
              <div className="chips">
                <span className="chip acc">{assignee ? `${assignee.name} · ${channelName(assignee.channel)}` : 'Я сам'}</span>
                <span className="chip">{parsed.due ? fmtDue(parsed.due.toISOString(), parsed.hasTime) : 'без срока'}</span>
                {parsed.priority === 1 && <span className="chip bad">важно</span>}
                {parsed.recur && <span className="chip">{RECUR[parsed.recur]}</span>}
                <span className="chip">{parsed.face === 'work' ? 'Работа' : 'Дом'}</span>
              </div>
            </>
          )}
          {(parsed.kind === 'expense' || parsed.kind === 'income') && (
            <>
              <div className="ttl">{parsed.kind === 'expense' ? '−' : '+'}{fmtMoney(parsed.amount, cur)} · {parsed.note}</div>
              <div className="chips"><span className="chip acc">{parsed.category}</span><span className="chip">{parsed.face === 'work' ? 'Работа' : 'Дом'}</span></div>
            </>
          )}
          {parsed.kind === 'goal' && (
            <>
              <div className="ttl">{parsed.title}</div>
              <div className="chips"><span className="chip">{parsed.deadline ? 'до ' + fmtDue(parsed.deadline.toISOString()) : 'без срока'}</span><span className="chip acc">разобью на шаги</span></div>
            </>
          )}
          {parsed.kind === 'event' && (
            <>
              <div className="ttl">{parsed.title}</div>
              <div className="chips">
                <span className="chip acc">{fmtDue(parsed.start.toISOString(), true)}</span>
                <span className="chip">{parsed.durationMin} мин</span>
                {parsed.withIds.map((id) => <span className="chip" key={id}>{people.find((p) => p.id === id)?.name}</span>)}
              </div>
            </>
          )}
          {parsed.kind === 'fact' && (
            <>
              <div className="ttl">{parsed.fact}</div>
              <div className="chips"><span className="chip acc">{people.find((p) => p.id === parsed.personId)?.name}</span></div>
            </>
          )}
          <div className="row-btns">
            <button className="btn" onClick={submit}>Подтвердить <span style={{ opacity: .7, fontWeight: 600 }}>Enter</span></button>
            <button className="btn ghost" onClick={() => setText('')}>Отмена</button>
          </div>
        </div>
      )}
    </div>
  )
}
