import { useRef } from 'react'
import { Section } from '../components/common'
import { exportData, useStore } from '../store'
import type { Autonomy } from '../types'

const STUBS: [string, string][] = [
  ['ИИ-модель (Claude)', 'Сейчас фразы разбирает встроенный разборщик. С ключом ассистент будет понимать любые формулировки, писать сообщения и проверять результаты.'],
  ['WhatsApp', 'Отправка поручений и напоминаний с вашего номера, разбор ответов.'],
  ['Telegram', 'То же через Telegram Business.'],
  ['Google / Outlook Календарь', 'Двусторонняя синхронизация встреч.'],
  ['Почта', 'Письма превращаются в дела во «Входящих».'],
]

export function Settings() {
  const s = useStore()
  const file = useRef<HTMLInputElement>(null)
  const st = s.settings
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' }))
    a.download = `delegio-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <>
      <div className="head"><div><h1>Настройки</h1><div className="sub">Данные хранятся на этом устройстве и доступны без интернета.</div></div></div>
      <div className="grid2">
        <div className="col">
          <Section title="Вы и ассистент">
            <div className="card pad sec" style={{ gap: 14 }}>
              <div className="fgrid">
                <div className="field"><label htmlFor="s-n">Ваше имя</label><input id="s-n" className="inp" value={st.userName} onChange={(e) => s.setSettings({ userName: e.target.value })} /></div>
                <div className="field"><label htmlFor="s-a">Имя ассистента</label><input id="s-a" className="inp" value={st.assistantName} onChange={(e) => s.setSettings({ assistantName: e.target.value })} /></div>
                <div className="field"><label htmlFor="s-c">Валюта</label>
                  <select id="s-c" className="inp" value={st.currency} onChange={(e) => s.setSettings({ currency: e.target.value })}>{['₽', '$', '€', '₺', 'AED', '₸'].map((c) => <option key={c}>{c}</option>)}</select>
                </div>
                <div className="field"><label htmlFor="s-w">Рабочий день</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input id="s-w" className="inp" type="number" min={0} max={23} value={st.workStart} onChange={(e) => s.setSettings({ workStart: Number(e.target.value) })} aria-label="Начало, час" />
                    <span>–</span>
                    <input className="inp" type="number" min={1} max={24} value={st.workEnd} onChange={(e) => s.setSettings({ workEnd: Number(e.target.value) })} aria-label="Конец, час" />
                  </div>
                </div>
              </div>
              <div className="field">
                <label htmlFor="s-au">Самостоятельность ассистента</label>
                <select id="s-au" className="inp" value={st.aiAutonomy} onChange={(e) => s.setSettings({ aiAutonomy: Number(e.target.value) as Autonomy })}>
                  <option value={0}>0 · Только спрашивать</option>
                  <option value={1}>1 · Предлагать решение, ждать подтверждения</option>
                  <option value={2}>2 · Действовать самому в мелочах</option>
                </select>
                <span className="hint">Для каждого человека действует меньший из двух уровней: общий и заданный в его карточке.</span>
              </div>
            </div>
          </Section>
          <Section title="Данные">
            <div className="card pad">
              <div className="row-btns" style={{ marginTop: 0 }}>
                <button className="btn ghost" onClick={download}>Скачать копию</button>
                <button className="btn ghost" onClick={() => file.current?.click()}>Загрузить копию</button>
                <button className="btn ghost" onClick={() => { if (window.confirm('Вернуть демо-данные? Текущие данные будут заменены.')) { s.resetDemo(); s.say('Демо-данные восстановлены') } }}>Вернуть демо-данные</button>
                <button className="btn danger" onClick={() => { if (window.confirm('Удалить все данные и начать с чистого листа?')) { s.clearAll(); s.say('Начинаем с чистого листа') } }}>Начать с нуля</button>
              </div>
              <input ref={file} type="file" accept="application/json" hidden onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try { const d = JSON.parse(await f.text()); if (!Array.isArray(d.tasks) || !d.settings) throw new Error(); s.importData(d); s.say('Копия загружена') } catch { s.say('Не удалось прочитать файл') }
                e.target.value = ''
              }} />
            </div>
          </Section>
        </div>
        <Section title="Подключения">
          <div className="card list">
            {STUBS.map(([n, d]) => (
              <div key={n} className="switch">
                <div><b>{n}</b><div className="hint">{d}</div></div>
                <span className="chip">ждёт ключ</span>
              </div>
            ))}
          </div>
          <div className="hint">Ключи добавляются на сервере, а не в браузере, поэтому здесь их вводить не нужно. Подключим на следующем этапе.</div>
        </Section>
      </div>
    </>
  )
}
