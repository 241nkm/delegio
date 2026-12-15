// Строка «Помоги с этим» в карточке дела. Если умный помощник включён, модель на устройстве готовит
// помощь по существу. Если выключен и у дела нет подсказки, один раз тихо предлагаем его включить.

import { useState } from 'react'
import { useBrain } from '../ai/brain/engine'
import { hasRealHelp, helpWith } from '../ai/brain/enhance'
import { useStore } from '../store'
import type { Task } from '../types'

export function BrainHelp({ task: t }: { task: Task }) {
  const status = useBrain((s) => s.status)
  const supported = useBrain((s) => !s.device || s.device.webgpu || s.device.builtin !== 'no')
  const [busy, setBusy] = useState(false)
  const real = !!t.prepared && (hasRealHelp(t.prepared) || !!t.prepared.items?.length || !!t.prepared.text?.trim())

  if (status === 'ready') {
    const go = async () => {
      setBusy(true)
      await helpWith(t.id, { force: true })
      setBusy(false)
    }
    return (
      <div className="row" style={{ alignItems: 'center' }}>
        <button className="btn line" onClick={() => void go()} disabled={busy} aria-busy={busy}>
          {busy ? 'Думаю на устройстве…' : real ? 'Подсказать иначе' : 'Помоги с этим'}
        </button>
        {busy && <span className="tiny muted">обычно 5–15 секунд</span>}
      </div>
    )
  }
  if (status === 'loading') return <span className="tiny muted">Умный помощник загружается, скоро смогу помочь по этому делу.</span>
  if (real || !supported) return null
  return (
    <button className="link muted" style={{ alignSelf: 'flex-start' }} onClick={() => useStore.getState().openMore('settings')}>
      Хотите, чтобы я помогал по существу? Включите бесплатного умного помощника
    </button>
  )
}
