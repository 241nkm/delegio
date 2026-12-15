// Первое знакомство: имя и выбор, с чего начать — с примера или с чистого листа.

import { useState } from 'react'
import { useStore } from '../store'

export function Onboarding() {
  const [name, setName] = useState('')
  const start = (demo: boolean) => {
    const s = useStore.getState()
    if (!demo) s.clearAll()
    useStore.getState().setSettings({ userName: name.trim(), onboarded: true })
  }
  return (
    <main className="onb in">
      <div className="brand"><i />Delegio</div>
      <h1>Все дела в кольцах</h1>
      <p className="lead" style={{ marginTop: 0 }}>Напишите или скажите дело одной строкой: что, кому и когда. У каждого дела своё кольцо. Пока всё идёт хорошо, оно просто заполняется. Если дело застряло или нужен ваш ход, в кольце появится знак: нажмите и решите.</p>
      <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); start(true) }}>
        <div className="field">
          <label htmlFor="onb-name">Как к вам обращаться?</label>
          <input id="onb-name" className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" autoComplete="given-name" autoFocus />
        </div>
        <div className="row">
          <button className="btn dark big" type="submit">Посмотреть на примере</button>
          <button className="btn line big" type="button" onClick={() => start(false)}>Начать с чистого листа</button>
        </div>
      </form>
      <p className="small muted">Пример показывает небольшую компанию и семью. Записи хранятся в этом браузере на вашем устройстве, внешний ИИ не используется.</p>
    </main>
  )
}
