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
      <h1>Ассистент, который делает</h1>
      <p className="lead" style={{ marginTop: 0 }}>Скажите цель одной фразой. Я разложу её на шаги, часть возьму на себя, предложу, кому поручить остальное, и буду следить за сроками.</p>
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
      <p className="small muted">Пример показывает небольшую компанию и семью: дела, поручения, динамику людей и сроки. Записи хранятся в этом браузере на вашем устройстве.</p>
    </main>
  )
}
