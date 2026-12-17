// Первое знакомство. Экран должен влюбить до любых вопросов: живая сцена «вы говорите → ассистент
// раскладывает, поручает, проверяет и часть делает сам» (макет v6, выбран 17.12). Поля имени тут нет:
// имя ассистент спрашивает первым вопросом после нажатия, а затем сразу открывается запись голоса.
// Пришедшим по ссылке-приглашению — свой экран с ником, чтобы связь появилась сразу.

import { useEffect, useMemo, useRef, useState } from 'react'
import { pendingInvite, register } from '../core/server'
import { useStore } from '../store'
import './onboarding.css'

/** После знакомства App сразу открывает запись голоса (см. App.tsx). */
export const START_VOICE = 'delegio:startvoice'
export const takeStartVoice = (): 'voice' | 'text' | null => {
  try { const v = sessionStorage.getItem(START_VOICE); sessionStorage.removeItem(START_VOICE); return v === 'voice' || v === 'text' ? v : null } catch { return null }
}

const SAID = 'Так… страховка на машину кончается в марте, Олег пусть отчёт к среде сдаст, и в субботу гости, человек шесть…'
const WAVE = [.5, .9, .6, 1, .7, .45, .85, .55, .95, .65, .4, .8, .6, .9, .5, .75, .45, .7, .55, .35]

const Check = () => <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
const Spark = ({ cls }: { cls?: string }) => <svg className={cls} viewBox="0 0 24 24"><path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" fill="#0B0B0C" stroke="none" /></svg>
const Arrow = () => <svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
const Clock = () => <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /><path d="M12 8v4.5l3 2" /></svg>
const Mic = () => <svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>

/** Слова фразы появляются по одному, как при диктовке (0,6 с … 2,8 с из 10-секундного круга). */
function useWordKeyframes() {
  return useMemo(() => {
    const words = SAID.split(/\s+/)
    const step = 2.2 / words.length
    let css = ''
    const spans = words.map((w, i) => {
      const s = (0.6 + i * step) * 10, e = s + 1.2, k = `ob-w${i}`
      css += `@keyframes ${k}{0%,${s.toFixed(2)}%{opacity:0}${e.toFixed(2)}%{opacity:1}100%{opacity:1}}.ob-${k.slice(3)}{animation-name:${k}}`
      return <span key={i} className={`ob-L ob-${k.slice(3)}`}>{w} </span>
    })
    return { css, spans }
  }, [])
}

function Scene() {
  const { css, spans } = useWordKeyframes()
  const Step = ({ i, kind, children }: { i: number; kind: 'me' | 'to'; children: React.ReactNode }) => (
    <div className={`ob-step ob-${kind}`}>
      <div className={`ob-sk ob-L ob-sk${i}`} />
      <div className="ob-dot"><i className={`ob-L ob-d${i}`}>{kind === 'me' ? <Spark /> : i === 2 ? <Arrow /> : <Clock />}</i></div>
      <div className={`ob-t ob-L ob-t${i}`}>{children}</div>
    </div>
  )
  return (
    <div className="ob-stage" aria-hidden="true">
      <style>{css}</style>
      <div className="ob-sc">
        <div className="ob-bubble ob-L">
          <div className="ob-wave">
            <div className="ob-mic"><Mic /></div>
            {WAVE.map((h, i) => <em key={i} style={{ height: 30 * h, animationDelay: `${-i * 0.13}s`, animationDuration: `${0.6 + (i % 4) * 0.15}s` }} />)}
          </div>
          <p className="ob-said">{spans}</p>
        </div>
        <div className="ob-card ob-L ob-c0">
          <div className="ob-chk"><i className="ob-L ob-x0"><Check /></i></div>
          <div className="ob-ttl">Страховка машины до 3 марта</div>
          <div className="ob-res"><div className="ob-sk ob-L ob-k0" /><div className="ob-r ob-L ob-r0"><b className="ob-hl">Нашёл полис</b> на 4&nbsp;200&nbsp;₽ дешевле</div></div>
        </div>
        <div className="ob-card ob-L ob-c1">
          <div className="ob-chk"><i className="ob-L ob-x1"><Check /></i></div>
          <div className="ob-ttl">Отчёт от Олега к среде</div>
          <div className="ob-res"><div className="ob-sk ob-L ob-k1" /><div className="ob-r ob-L ob-r1">Поручил · во вторник проверю ход</div></div>
        </div>
        <div className="ob-card ob-L ob-c2">
          <div className="ob-chk"><i className="ob-L ob-x2"><Check /></i></div>
          <div className="ob-ttl">Гости в субботу, 6 человек</div>
          <div className="ob-plan">
            <Step i={0} kind="me"><b>Составил меню</b> на 6 человек</Step>
            <Step i={1} kind="me"><b>Собрал список покупок</b></Step>
            <Step i={2} kind="to">Покупки поручил Саше</Step>
            <Step i={3} kind="to">В пятницу проверю у Саши</Step>
          </div>
        </div>
        <div className="ob-done ob-L"><span><Spark cls="ob-spk" />Половину я уже сделал</span></div>
      </div>
    </div>
  )
}

export function Onboarding() {
  const [invite] = useState(pendingInvite)
  const [step, setStep] = useState<'hello' | 'name'>('hello')
  const [name, setName] = useState('')
  const [nick, setNick] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const reduce = useMemo(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, [])
  useEffect(() => { if (step === 'name') nameRef.current?.focus() }, [step])

  /** Знакомство закончено: чистый лист (пример больше не показываем) и сразу запись голоса или поле текста. */
  const finish = (voice: boolean) => {
    const s = useStore.getState()
    s.clearAll()
    try { sessionStorage.setItem(START_VOICE, voice ? 'voice' : 'text') } catch { /* приватный режим */ }
    useStore.getState().setSettings({ userName: name.trim(), onboarded: true })
  }
  /** «Войти»: аккаунт уже есть — вход по коду с другого устройства в Настройках. */
  const login = () => {
    useStore.getState().clearAll()
    useStore.getState().setSettings({ onboarded: true })
    useStore.getState().openMore('settings')
  }
  const join = async () => {
    if (!name.trim() || nick.length < 3) { setErr(!name.trim() ? 'Напишите, как вас зовут: так вас увидит пригласивший' : 'Ник: от 3 латинских букв или цифр'); return }
    setBusy(true); setErr(null)
    try {
      useStore.getState().clearAll()
      await register(nick, name.trim())
      useStore.getState().setSettings({ userName: name.trim(), onboarded: true })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Не получилось')
    } finally { setBusy(false) }
  }

  if (invite?.from) {
    return (
      <main className="onb in">
        <img src="./icon-192.png" alt="" width="64" height="64" style={{ borderRadius: 16 }} />
        <h1>Вас пригласил @{invite.from}</h1>
        <p className="lead" style={{ marginTop: 0 }}>Его поручения будут приходить сюда, а ваши — к нему. Напишите имя и придумайте ник, и вы сразу на связи.</p>
        <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); void join() }}>
          <div className="field">
            <label htmlFor="onb-name">Как к вам обращаться?</label>
            <input id="onb-name" className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" autoComplete="given-name" />
          </div>
          <div className="field">
            <label htmlFor="onb-nick">Ваш ник</label>
            <input id="onb-nick" className="inp" value={nick} onChange={(e) => setNick(e.target.value.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_.]/g, ''))} placeholder="например, aigul.k" autoCapitalize="off" autoCorrect="off" autoComplete="username" enterKeyHint="go" />
            <span className="tiny muted">Латинские буквы, цифры, точка или _, от 3 символов.</span>
          </div>
          {err && <div className="note warn">{err}</div>}
          <button className="btn dark big" type="submit" disabled={busy} style={{ height: 54, fontSize: 17 }}>{busy ? 'Минуту…' : 'Присоединиться'}</button>
        </form>
      </main>
    )
  }

  if (step === 'name') {
    return (
      <main className="ob6 in">
        <div className="ob-top"><button className="ob-login" onClick={() => setStep('hello')}>Назад</button></div>
        <form className="ob-ask" onSubmit={(e) => { e.preventDefault(); finish(true) }}>
          <div className="ob-q"><b><Spark cls="ob-spk" />Ассистент</b><br />Приятно познакомиться! Как к вам обращаться?</div>
          <input ref={nameRef} id="onb-name" className="ob-name" aria-label="Ваше имя" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ваше имя" autoComplete="given-name" enterKeyHint="go" />
          <button className="ob-btn" type="submit"><b><Mic /></b>{name.trim() ? 'Дальше — рассказать о делах' : 'Рассказать о делах'}</button>
          <button className="ob-skip" type="button" onClick={() => finish(false)}>Лучше напишу текстом</button>
        </form>
      </main>
    )
  }

  return (
    <main className={`ob6 in${reduce ? ' ob-reduce' : ''}`}>
      <div className="ob-top"><button className="ob-login" onClick={login}>Войти</button></div>
      <Scene />
      <div className="ob-copy">
        <h1>Помнить о делах —<br />теперь моя забота</h1>
        <p className="ob-sub">Просто скажите вслух, а я:</p>
        <ul className="ob-promise"><li>разложу всё по полочкам</li><li>вовремя напомню</li><li>часть сделаю за вас</li></ul>
      </div>
      <div className="ob-foot">
        <button className="ob-btn" onClick={() => setStep('name')}><b><Mic /></b>Нажмите и скажите</button>
      </div>
    </main>
  )
}
