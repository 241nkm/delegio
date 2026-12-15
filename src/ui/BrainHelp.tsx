// Ассистент в карточке дела. Если работу он может сделать сам (анализ, план, текст, конспект…),
// он предлагает себя исполнителем: «Сделаю основу, примерно 40%». Пока пишет, текст виден вживую.
// Если сам не возьмётся, остаётся «Помоги с этим»: что понадобится и шаги.
// Без умного помощника тихо предлагаем его включить.

import { useState } from 'react'
import { useBrain } from '../ai/brain/engine'
import { doBase, hasRealHelp, helpWith, useWork } from '../ai/brain/enhance'
import { offerFor } from '../ai/brain/executor'
import { useStore } from '../store'
import type { Task } from '../types'

export function BrainHelp({ task: t }: { task: Task }) {
  const status = useBrain((s) => s.status)
  const supported = useBrain((s) => !s.device || s.device.webgpu || s.device.builtin !== 'no')
  const work = useWork()
  const [busy, setBusy] = useState(false)
  const offer = offerFor(t.title)
  const based = /^основа/.test(t.prepared?.title ?? '')
  const real = !!t.prepared && (hasRealHelp(t.prepared) || !!t.prepared.items?.length || !!t.prepared.text?.trim())
  const settings = () => useStore.getState().openMore('settings')

  if (work.taskId === t.id) {
    return (
      <div className="prep ai-live" role="status" aria-live="polite">
        <b>Делаю основу на устройстве…</b>
        <pre>{work.text || 'Думаю…'}</pre>
        <span className="tiny muted">На телефоне это занимает до минуты. Можно закрыть карточку, я допишу сам.</span>
      </div>
    )
  }

  if (status === 'ready') {
    if (offer) {
      return (
        <div className={based ? 'row' : 'offer'}>
          {!based && <span className="small"><b>Могу сделать сам</b> {offer.what}, примерно {offer.share}% работы. Что останется вам, отмечу пунктами.</span>}
          <button className={based ? 'btn line' : 'btn accent'} onClick={() => void doBase(t.id)} disabled={!!work.taskId}>
            {based ? 'Сделать основу заново' : 'Сделай основу'}
          </button>
        </div>
      )
    }
    const go = async () => {
      setBusy(true)
      await helpWith(t.id, { force: true })
      setBusy(false)
    }
    return (
      <div className="row" style={{ alignItems: 'center' }}>
        <button className="btn line" onClick={() => void go()} disabled={busy || !!work.taskId} aria-busy={busy}>
          {busy ? 'Думаю на устройстве…' : real ? 'Подсказать иначе' : 'Помоги с этим'}
        </button>
        {busy && <span className="tiny muted">обычно 5–15 секунд</span>}
      </div>
    )
  }
  if (status === 'loading') return <span className="tiny muted">Умный помощник загружается, скоро смогу помочь по этому делу.</span>
  if (!supported) return null
  if (offer) {
    return (
      <div className="offer">
        <span className="small"><b>Это я могу сделать сам:</b> {offer.what}, примерно {offer.share}% работы. Нужен бесплатный умный помощник на устройстве.</span>
        <button className="btn line" onClick={settings}>Включить</button>
      </div>
    )
  }
  if (real) return null
  return (
    <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={settings}>
      Хотите, чтобы я помогал по существу? Включите бесплатного умного помощника
    </button>
  )
}
