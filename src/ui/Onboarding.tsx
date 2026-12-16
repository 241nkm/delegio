// Первое знакомство: профиль (имя) и выбор, с чего начать — с чистого листа или с примера.
// Вход с паролем и общий доступ команды появятся вместе с сервером; до тех пор записи живут на этом устройстве.

import { useState } from 'react'
import { pendingInvite, register } from '../core/server'
import { useStore } from '../store'

export function Onboarding() {
  const [name, setName] = useState('')
  // Пришли по ссылке-приглашению: ник придумываем прямо здесь, и связь с пригласившим появляется сразу
  const [invite] = useState(pendingInvite)
  const [nick, setNick] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const start = (demo: boolean) => {
    const s = useStore.getState()
    if (!demo) s.clearAll()
    useStore.getState().setSettings({ userName: name.trim(), onboarded: true })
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
  return (
    <main className="onb in">
      <img src="./icon-192.png" alt="" width="64" height="64" style={{ borderRadius: 16 }} />
      <h1>Все дела в кольцах</h1>
      <p className="lead" style={{ marginTop: 0 }}>Скажите дело голосом: что, кому и когда. У каждого дела своё кольцо. Пока всё идёт хорошо, оно просто заполняется. Застряло или нужен ваш ход — появится знак: нажмите и решите.</p>
      <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); start(false) }}>
        <div className="field">
          <label htmlFor="onb-name">Как к вам обращаться?</label>
          <input id="onb-name" className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" autoComplete="given-name" enterKeyHint="go" />
        </div>
        <button className="btn dark big" type="submit" style={{ height: 54, fontSize: 17 }}>Создать профиль</button>
        <button className="btn line big" type="button" style={{ height: 54, fontSize: 16 }} onClick={() => start(true)}>Сначала посмотреть на примере</button>
      </form>
      <p className="small muted">Профиль и дела хранятся на этом телефоне. Дальше подключим бесплатный ИИ на вашем личном ключе. Вход с паролем, общие дела с командой и семьёй на разных телефонах появятся со следующим шагом, когда подключим сервер.</p>
    </main>
  )
}
