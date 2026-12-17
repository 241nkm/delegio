// Настройки: «ИИ в фоне» (один переключатель) и «Вход и защита» (Google, устройства, «Выйти на всех»).

import { useEffect, useRef, useState } from 'react'
import { allKeys, useCloud } from '../ai/brain/cloud'
import { bgDisable, bgEnable, bgStatus, devices, dropDevices, identities, linkIdentity, oauthLogin, useServer, type BgStatus, type Device } from '../core/server'
import { mountGoogleButton } from '../core/googleId'
import { useStore } from '../store'

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Не получилось')
const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000)
  return m < 2 ? 'сейчас' : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : `${Math.round(m / 1440)} дн назад`
}

/** Переключатель «ИИ в фоне»: ключи уходят на сервер зашифрованными, ассистент работает при закрытом приложении. */
export function BgCard() {
  const on = useStore((s) => !!s.settings.bg)
  const acc = useServer((s) => s.account)
  const prefs = useCloud((s) => s.prefs)
  const teamKeys = useCloud((s) => s.team)
  const keys = allKeys({ ...useCloud.getState(), prefs, team: teamKeys })
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [st, setSt] = useState<BgStatus | null>(null)
  useEffect(() => { if (on && acc) void bgStatus().then(setSt).catch(() => {}) }, [on, acc])

  const enable = async () => {
    setBusy(true); setErr(null)
    try {
      await bgEnable(keys.map((k) => ({ provider: k.provider, key: k.key, model: k.model, base: k.base || undefined })))
      setAsk(false)
      useStore.getState().say('ИИ работает в фоне: даже когда приложение закрыто')
    } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }
  const disable = async () => {
    setBusy(true); setErr(null)
    try { await bgDisable(); setSt(null); useStore.getState().say('ИИ в фоне выключен, ключи удалены с сервера') } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }
  const blocked = !acc ? 'Сначала придумайте ник в «Семья и команда» выше: ассистенту в фоне нужен ваш аккаунт.' : !keys.length ? 'Сначала подключите ключ ИИ выше.' : null

  return (
    <div className="card pad stack" style={{ gap: 10 }} id="bg">
      <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'center', gap: 12 }}>
        <span className="grow"><h2 className="sec-h" style={{ margin: 0 }}>ИИ в фоне</h2>
          <span className="small muted">Ассистент работает, даже когда приложение закрыто</span></span>
        <input type="checkbox" role="switch" className="switch" checked={on || ask} disabled={busy || (!on && !!blocked)}
          onChange={(e) => { if (e.target.checked) setAsk(true); else if (on) void disable(); else setAsk(false) }} aria-label="ИИ в фоне" />
      </label>
      {!on && blocked && <span className="tiny muted">{blocked}</span>}
      {ask && !on && (
        <div className="note stack" style={{ gap: 8 }}>
          <span className="small"><b>Включить ИИ в фоне?</b> Ваши ключи ИИ будут храниться на нашем сервере в зашифрованном виде. Пока приложение закрыто, ассистент:</span>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>готовит новые дела: шаги и подсказки;</li>
            <li>отвечает на вопросы людей в общих делах;</li>
            <li>в 8:00 присылает короткую сводку дня.</li>
          </ul>
          <span className="tiny muted">Не больше 60 обращений к ИИ в день. Выключите — ключи сразу удалятся с сервера.</span>
          <div className="row">
            <button className="btn dark" disabled={busy} onClick={() => void enable()}>{busy ? 'Минуту…' : 'Включить'}</button>
            <button className="btn line" onClick={() => setAsk(false)}>Не сейчас</button>
          </div>
        </div>
      )}
      {on && (
        <span className="small">Включено · ИИ работает в фоновом режиме{st ? ` · сегодня обращений: ${st.callsToday} из 60${st.lastRun ? ` · последний раз ${ago(st.lastRun)}` : ''}` : ''}</span>
      )}
      {st?.error && <span className="tiny bad">Последняя ошибка ИИ: {st.error}</span>}
      {err && <div className="note warn">{err}</div>}
    </div>
  )
}

/** «Войти через Google» для первого входа: аккаунта нет — спросим ник и повторим. */
export function GoogleLogin({ onNeedNick }: { onNeedNick: (retry: (nick: string, name?: string) => Promise<unknown>) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!box.current) return
    void mountGoogleButton(box.current, async (token) => {
      setErr(null)
      try {
        const r = await oauthLogin('google', token)
        if (r === 'need_nick') onNeedNick((nick, name) => oauthLogin('google', token, nick, name))
      } catch (e) { setErr(errText(e)) }
    }).catch((e) => setErr(errText(e)))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="stack" style={{ gap: 6 }}><div ref={box} style={{ minHeight: 44 }} />{err && <span className="tiny bad">{err}</span>}</div>
}

/** «Вход и защита»: как вернуть аккаунт на новом телефоне, где вы вошли, выйти на всех. */
export function SecurityCard() {
  const acc = useServer((s) => s.account)
  const [ids, setIds] = useState<{ provider: string; email: string | null }[] | null>(null)
  const [devs, setDevs] = useState<Device[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const load = () => { void identities().then(setIds).catch(() => setIds([])); void devices().then(setDevs).catch(() => setDevs([])) }
  useEffect(() => { if (acc) load() }, [acc]) // eslint-disable-line react-hooks/exhaustive-deps
  const google = ids?.find((x) => x.provider === 'google')
  useEffect(() => {
    if (!acc || !ids || google || !box.current) return
    void mountGoogleButton(box.current, async (token) => {
      setErr(null)
      try { await linkIdentity('google', token); useStore.getState().say('Google привязан: аккаунт можно вернуть на любом телефоне'); load() } catch (e) { setErr(errText(e)) }
    }, 'signin_with').catch((e) => setErr(errText(e)))
  }, [acc, ids, google]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!acc) return null
  const others = (devs ?? []).filter((d) => !d.current)
  return (
    <div className="card pad stack" style={{ gap: 12 }} id="security">
      <h2 className="sec-h">Вход и защита</h2>
      <div className="field">
        <span className="label">Чем вернуть аккаунт на новом телефоне</span>
        {google ? <span className="small">Google{google.email ? ` · ${google.email}` : ''} ✓</span> : (
          <>
            <span className="small muted">Ник — только имя для связи. Привяжите Google: потеряете телефон — войдёте за секунду, а угнать аккаунт по нику нельзя. Номер телефона мы не храним.</span>
            <div ref={box} style={{ minHeight: 44 }} />
          </>
        )}
      </div>
      <div className="field">
        <span className="label">Где вы вошли{devs ? ` · ${devs.length}` : ''}</span>
        {(devs ?? []).map((d) => (
          <div key={d.id} className="row" style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
            <span className="grow small">{d.name || 'Устройство'}{d.current ? ' · это устройство' : ` · ${ago(d.lastSeen)}`}</span>
            {!d.current && <button className="link muted" disabled={busy} onClick={async () => { setBusy(true); try { await dropDevices(d.id); load() } catch (e) { setErr(errText(e)) } finally { setBusy(false) } }}>Выйти</button>}
          </div>
        ))}
        <span className="tiny muted">О каждом новом входе придёт уведомление. Если вход не ваш — нажмите «Выйти на всех».</span>
        {others.length > 0 && (sure ? (
          <div className="row">
            <span className="small grow">Выйти на всех других устройствах? Там понадобится войти заново.</span>
            <button className="btn danger" disabled={busy} onClick={async () => { setBusy(true); try { const r = await dropDevices(); useStore.getState().say(`Вышли на устройствах: ${r.removed}`); setSure(false); load() } catch (e) { setErr(errText(e)) } finally { setBusy(false) } }}>Выйти на всех</button>
            <button className="btn line" onClick={() => setSure(false)}>Отмена</button>
          </div>
        ) : <button className="btn line" style={{ alignSelf: 'flex-start' }} onClick={() => setSure(true)}>Выйти на всех других</button>)}
      </div>
      {err && <div className="note warn">{err}</div>}
    </div>
  )
}
