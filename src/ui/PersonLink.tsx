// Связь с человеком через приложение: по его нику — приглашение, ожидание, «на связи».

import { useState } from 'react'
import { acceptInvite, contactOf, invite, useServer } from '../core/server'
import { useStore } from '../store'

export function PersonLink({ login, name }: { login?: string; name: string }) {
  const acc = useServer((s) => s.account)
  const c = useServer((s) => contactOf(s.contacts, login))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const a = useStore.getState
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await f() } catch (e) { setErr(e instanceof Error ? e.message : 'Не получилось') } finally { setBusy(false) }
  }
  if (!acc) {
    return (
      <span className="tiny muted">
        Чтобы поручения приходили {name ? `${name.split(' ')[0]} ` : ''}прямо в приложение, сначала придумайте свой ник:{' '}
        <button className="link" onClick={() => a().openMore('settings')}>Настройки → Семья и команда</button>
      </span>
    )
  }
  if (!login) return <span className="tiny muted">Впишите ник, который человек придумал в своём приложении, и отправьте приглашение.</span>
  if (login.toLowerCase() === acc.user.nick) return <span className="tiny muted">Это ваш ник.</span>
  const status = c?.status
  return (
    <div className="stack" style={{ gap: 6 }}>
      {status === 'accepted' ? (
        <span className="tiny" style={{ color: 'var(--ok, #16a34a)' }}>На связи: поручения уходят прямо в его приложение, отметки возвращаются к вам.</span>
      ) : status === 'pending_out' ? (
        <span className="tiny muted">Приглашение отправлено. Ждём, когда примет в своём приложении (Настройки → Семья и команда).</span>
      ) : status === 'pending_in' ? (
        <div className="row"><span className="tiny grow">Он приглашает вас.</span><button className="btn dark" disabled={busy} onClick={() => void run(() => acceptInvite(login))}>Принять</button></div>
      ) : (
        <div className="row">
          <button className="btn line" disabled={busy} onClick={() => void run(async () => {
            const st = await invite(login)
            a().say(st === 'accepted' ? 'Вы на связи' : 'Приглашение отправлено')
          })}>Пригласить в приложение</button>
        </div>
      )}
      {err && <span className="tiny" style={{ color: 'var(--warn, #b45309)' }}>{err}</span>}
    </div>
  )
}
