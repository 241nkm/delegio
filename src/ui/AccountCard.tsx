// Карточка «Семья и команда» в настройках: свой ник, вход на втором устройстве, приглашения, пуши.

import { useState } from 'react'
import { acceptInvite, declineInvite, disablePush, enablePush, loginCode, loginWithCode, logout, pushSupported, register, syncNow, testPush, useServer } from '../core/server'
import { useStore } from '../store'

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Не получилось')

export function AccountCard() {
  const acc = useServer((s) => s.account)
  const contacts = useServer((s) => s.contacts)
  const push = useServer((s) => s.push)
  const online = useServer((s) => s.online)
  const userName = useStore((s) => s.settings.userName)
  const people = useStore((s) => s.people)
  const a = useStore.getState
  const [mode, setMode] = useState<'new' | 'login'>('new')
  const [nick, setNick] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [shown, setShown] = useState<string | null>(null)

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await f() } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }
  const cleanNick = (v: string) => v.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_.]/g, '')

  if (!acc) {
    return (
      <div className="card pad stack" style={{ gap: 12 }} id="account">
        <h2 className="sec-h">Семья и команда</h2>
        <p className="small">Придумайте ник. По нику родные и сотрудники найдут вас, а поручения будут приходить прямо в их приложение, без пересылки в мессенджер.</p>
        <div className="seg" role="group" aria-label="Аккаунт">
          <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>Новый ник</button>
          <button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Уже есть ник</button>
        </div>
        <form className="stack" style={{ gap: 10 }} onSubmit={(e) => {
          e.preventDefault()
          void run(() => (mode === 'new' ? register(nick, userName) : loginWithCode(nick, code)))
        }}>
          <div className="field">
            <label htmlFor="acc-nick">Ник</label>
            <input id="acc-nick" className="inp" value={nick} onChange={(e) => setNick(cleanNick(e.target.value))} placeholder="например, papa.ahmet" autoCapitalize="off" autoCorrect="off" autoComplete="username" />
            <span className="tiny muted">Латинские буквы, цифры, точка или _, от 3 символов.</span>
          </div>
          {mode === 'login' && (
            <div className="field">
              <label htmlFor="acc-code">Код с другого устройства</label>
              <input id="acc-code" className="inp" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="6 цифр" autoComplete="one-time-code" />
              <span className="tiny muted">На устройстве, где вы уже вошли: Настройки → Семья и команда → «Код для другого устройства».</span>
            </div>
          )}
          {err && <div className="note warn">{err}</div>}
          <button className="btn dark" type="submit" disabled={busy || nick.length < 3 || (mode === 'login' && code.length !== 6)}>{busy ? 'Минуту…' : mode === 'new' ? 'Создать' : 'Войти'}</button>
        </form>
      </div>
    )
  }

  const incoming = Object.values(contacts).filter((c) => c.status === 'pending_in')
  const linked = Object.values(contacts).filter((c) => c.status === 'accepted')
  const appLink = 'https://241nkm.github.io/delegio/'
  return (
    <div className="card pad stack" style={{ gap: 12 }} id="account">
      <h2 className="sec-h">Семья и команда</h2>
      <p className="small">Ваш ник: <b>@{acc.user.nick}</b>{online ? '' : ' · нет связи с сервером, всё сохранится и уйдёт позже'}</p>
      <p className="small muted">Скажите ник родным или отправьте им ссылку на приложение: {appLink}. Когда человек придумает свой ник, впишите его в карточке человека в «Людях» и нажмите «Пригласить».</p>

      {incoming.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="label">Вас приглашают</span>
          {incoming.map((c) => (
            <div key={c.id} className="row" style={{ flexWrap: 'nowrap' }}>
              <span className="grow">{c.name || '@' + c.nick} <span className="muted small">@{c.nick}</span></span>
              <button className="btn dark" disabled={busy} onClick={() => void run(async () => {
                await acceptInvite(c.nick)
                // Человека, которого ещё нет в «Людях», добавляем сами: ему можно сразу поручать дела.
                if (!people.some((p) => p.login?.toLowerCase() === c.nick)) a().addPerson({ name: c.name || c.nick, login: c.nick, channel: 'app' })
              })}>Принять</button>
              <button className="btn line" disabled={busy} onClick={() => void run(() => declineInvite(c.nick))}>Нет</button>
            </div>
          ))}
        </div>
      )}

      {linked.length > 0 && <p className="small">На связи: {linked.map((c) => c.name || '@' + c.nick).join(', ')}. Поручения им уходят прямо в приложение.</p>}

      <div className="field">
        <span className="label">Уведомления, когда приложение закрыто</span>
        {push === 'on' ? (
          <div className="row">
            <span className="small grow">Включены на этом устройстве.</span>
            <button className="btn line" disabled={busy} onClick={() => void run(async () => { const r = await testPush(); a().say(r.delivered ? 'Проверочное уведомление отправлено' : 'Уведомление не дошло: попробуйте выключить и включить снова') })}>Проверить</button>
            <button className="link muted" onClick={() => void disablePush()}>Выключить</button>
          </div>
        ) : !pushSupported() ? (
          <span className="small muted">Этот браузер не умеет получать уведомления. На iPhone сначала добавьте приложение на экран «Домой» (Поделиться → На экран «Домой») и откройте его оттуда.</span>
        ) : (
          <div className="row">
            <button className="btn dark" disabled={busy} onClick={() => void run(async () => {
              const r = await enablePush()
              if (r === 'denied') setErr('Браузер запретил уведомления. Разрешите их в настройках сайта и нажмите ещё раз')
            })}>Включить</button>
            <span className="small muted grow">Поручения, ответы людей и напоминания о делах со временем.</span>
          </div>
        )}
      </div>

      {shown ? (
        <div className="note">Код для другого устройства: <b style={{ fontSize: 20, letterSpacing: 2 }}>{shown}</b>. Введите его там вместе с ником @{acc.user.nick} в течение 10 минут.</div>
      ) : null}
      {err && <div className="note warn">{err}</div>}
      <div className="row">
        <button className="btn line" disabled={busy} onClick={() => void run(async () => setShown((await loginCode()).code))}>Код для другого устройства</button>
        <button className="btn line" disabled={busy} onClick={() => void run(() => syncNow())}>Обновить</button>
        <button className="link muted" onClick={() => void logout()}>Выйти</button>
      </div>
    </div>
  )
}
