// Настройка «Умный помощник»: бесплатная модель на самом устройстве.
// Показывает, потянет ли устройство, сколько скачивать, ход загрузки и как выключить.

import { useEffect, useState } from 'react'
import { checkDevice, disable, downsize, enable, isIOS, isPhone, removeModel, setWeb, TOO_BIG_FOR_PHONE, tooBigHere, useBrain, type Backend } from '../ai/brain/engine'
import { useCloud } from '../ai/brain/cloud'
import { fmtGb, MODELS, modelByKey, type ModelKey } from '../ai/brain/models'

export function BrainCard() {
  const b = useBrain()
  useEffect(() => { if (!b.device) void checkDevice() }, [b.device])
  const d = b.device
  const m = modelByKey(b.prefs.model)
  const choose = (model: ModelKey, backend: Backend = 'webllm') => useBrain.setState({ prefs: { ...b.prefs, model, backend } })
  const on = b.prefs.on
  const builtin = d?.builtin && d.builtin !== 'no'
  // На телефоне «Максимум» и «Профи» не помещаются в память: браузер закрывает приложение
  const phone = d?.mobile || isPhone()
  const tooBig = (k: ModelKey) => tooBigHere(k) || (phone && TOO_BIG_FOR_PHONE.includes(k))
  const ios = isIOS()
  const cloudOn = useCloud((x) => !!x.prefs?.key)
  const [anyway, setAnyway] = useState(false)
  // На iPhone с облачным ключом модель на устройстве не нужна: не предлагаем её, чтобы не занимать память
  const skipLocal = ios && cloudOn && !anyway && b.status !== 'ready' && b.status !== 'loading' && !b.crashed
  const smaller: ModelKey = d?.recommend && !tooBig(d.recommend) ? d.recommend : 'lite'
  // Выбранная раньше модель на телефоне слишком большая: в выборе сразу стоит подходящая
  useEffect(() => { if (!b.crashed && b.status !== 'ready' && b.status !== 'loading' && tooBig(b.prefs.model)) choose(smaller) }, [b.crashed, b.status, b.prefs.model, smaller]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="card pad stack" style={{ gap: 12 }} aria-label="Умный помощник">
      <h2 className="sec-h">Умный помощник</h2>
      <p className="small">
        Бесплатно и навсегда. ИИ работает прямо на этом устройстве: ваши дела, имена и заметки никуда не отправляются.
        Он подсказывает по каждому делу (рецепт и список покупок, шаги, что взять с собой), сам понимает, работа это или дом и насколько важно.
      </p>

      {!d && <p className="small muted">Проверяю, что умеет устройство…</p>}

      {d && !d.webgpu && !builtin && (
        <div className="note">{d.why} Без умного помощника всё работает как раньше, по правилам.</div>
      )}

      {b.crashed && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="note warn">{b.error}</div>
          <div className="row">
            <button className="btn accent" onClick={() => void downsize(smaller)}>Выбрать модель меньше: {modelByKey(smaller).label} · {fmtGb(modelByKey(smaller).sizeGb)}</button>
            <button className="btn line" onClick={() => void disable(true)}>Удалить модель и освободить место</button>
          </div>
          <span className="tiny muted">Большая модель удалится с устройства, освободится {fmtGb(modelByKey(b.crashed).sizeGb)}.</span>
        </div>
      )}

      {skipLocal && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="note ai">Облачный ИИ подключён, поэтому модель на iPhone не нужна: она занимает память, а думает слабее.</div>
          <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => setAnyway(true)}>Всё равно включить лёгкую модель (600 МБ)</button>
        </div>
      )}

      {!skipLocal && d && (d.webgpu || builtin) && b.status !== 'ready' && b.status !== 'loading' && !b.crashed && (
        <>
          <div className="field">
            <span className="label">Модель</span>
            <div className="seg" role="group" aria-label="Какую модель скачать">
              {builtin && (
                <button className={b.prefs.backend === 'chrome' ? 'on' : ''} onClick={() => choose(b.prefs.model, 'chrome')}>Встроенная в браузер</button>
              )}
              {d.webgpu && MODELS.filter((x) => !tooBig(x.key)).map((x) => (
                <button key={x.key} className={b.prefs.backend === 'webllm' && b.prefs.model === x.key ? 'on' : ''} onClick={() => choose(x.key)}>
                  {x.label} · {fmtGb(x.sizeGb)}{d.recommend === x.key ? ' ★' : ''}
                </button>
              ))}
            </div>
            <span className="small muted">
              {b.prefs.backend === 'chrome'
                ? 'ИИ, который уже встроен в ваш браузер. Ничего скачивать не нужно.'
                : `Qwen 3.5, открытая модель. ${m.label}: ${m.fits}, загрузка около ${fmtGb(m.sizeGb)} один раз.${d.recommend === m.key ? ' Советую для этого устройства.' : ''}`}
            </span>
          </div>
          {b.status === 'error' && <div className="note warn">{b.error}</div>}
          <div className="row">
            <button className="btn accent" onClick={() => void enable()}>
              {b.prefs.backend === 'chrome' ? 'Включить' : `Включить и скачать ${fmtGb(m.sizeGb)}`}
            </button>
          </div>
          {b.prefs.backend === 'webllm' && <span className="tiny muted">Лучше по Wi‑Fi. Модель останется в браузере, второй раз качать не придётся.</span>}
        </>
      )}

      {b.status === 'loading' && (
        <div className="stack" style={{ gap: 6 }} role="status" aria-live="polite">
          <div className="pbar" aria-hidden="true"><span style={{ width: `${Math.round(b.progress * 100)}%` }} /></div>
          <span className="small muted">{b.text || 'Загружаю…'} Можно пользоваться приложением, я включусь сам.</span>
        </div>
      )}

      {b.status === 'ready' && on && (
        <>
          <div className="note ai">Работает{b.prefs.backend === 'webllm' ? `: Qwen 3.5, ${m.label.toLowerCase()}` : ': встроенный ИИ браузера'}. Новые дела я дополняю сам. Анализ, план, текст или конспект могу сделать сам: в карточке дела «Сделай основу».</div>
          {b.prefs.backend === 'webllm' && d?.webgpu && (
            <div className="field">
              <span className="label">Сменить модель</span>
              <div className="seg" role="group" aria-label="Сменить модель">
                {MODELS.filter((x) => !tooBig(x.key)).map((x) => (
                  <button key={x.key} className={b.prefs.model === x.key ? 'on' : ''} onClick={() => { const old = b.prefs.model; if (x.key !== old) void enable({ model: x.key }).then((ok) => { if (ok) void removeModel(old) }) }}>
                    {x.label} · {fmtGb(x.sizeGb)}
                  </button>
                ))}
              </div>
              <span className="small muted">Чем больше модель, тем умнее и тем дольше думает.{ios ? ' На iPhone в память помещается только лёгкая модель. Для больших целей подключите облачный ИИ ниже.' : phone ? ' «Максимум» и «Профи» на телефоне не помещаются в память, поэтому их здесь нет. Для больших целей подключите облачный ИИ ниже.' : ''}</span>
            </div>
          )}
          <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start', gap: 10 }}>
            <input type="checkbox" checked={b.prefs.web} onChange={(e) => setWeb(e.target.checked)} style={{ marginTop: 3 }} />
            <span className="small">Искать в интернете, когда делаю работу сам: Википедия и открытая библиотека книг. Уходит только поисковый запрос, например «рынок кофеен», а не ваши дела.</span>
          </label>
          <div className="row">
            <button className="btn line" onClick={() => void disable()}>Выключить</button>
            {b.prefs.backend === 'webllm' && <button className="btn line" onClick={() => void disable(true)}>Удалить модель и освободить {fmtGb(m.sizeGb)}</button>}
          </div>
        </>
      )}
    </div>
  )
}
