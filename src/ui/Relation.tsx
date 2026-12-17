// Связь с человеком в профиле: «Связь: сотрудник — ваши дела ему приходят поручениями», чипы, если роль не ясна,
// «Вы у Ахмета: сотрудник · Неверно?» и «Настроить вручную» (может ли он давать мне поручения).

import { useState } from 'react'
import { KIND_LABEL, REL_LABEL, kindFor, mirrorRel, needsRelChip, relOf, rightsOf } from '../core/rel'
import { setContactRel } from '../core/server'
import { firstName } from '../lib/format'
import { useStore } from '../store'
import type { Person, Rel } from '../types'

const CHIPS: Rel[] = ['spouse', 'child', 'parent', 'relative', 'friend', 'employee', 'boss', 'colleague', 'client', 'contractor']

export function RelationBlock({ person: p }: { person: Person }) {
  const a = useStore.getState
  const [manual, setManual] = useState(false)
  const rel = relOf(p)
  const kind = kindFor(p)
  const r = rightsOf(p)
  const name = firstName(p.callName || p.name)
  const set = (patch: Partial<Person>) => a().updatePerson(p.id, patch)
  const pushRel = (body: Parameters<typeof setContactRel>[1]) => { if (p.login) void setContactRel(p.login.toLowerCase(), body).catch(() => {}) }
  const pick = (v: Rel) => { set({ rel: v }); pushRel({ rel: v }) }
  return (
    <div className="field">
      <span className="label">Связь</span>
      {needsRelChip(p) ? (
        <>
          <span className="small muted">Кем вам приходится {name}? От этого зависит, как уходят дела: поручением или просьбой.</span>
          <div className="pills">{CHIPS.map((c) => <button key={c} className="pill" onClick={() => pick(c)}>{REL_LABEL[c]}</button>)}</div>
        </>
      ) : (
        <span className="small">{REL_LABEL[rel][0].toUpperCase() + REL_LABEL[rel].slice(1)} · ваши дела {name} приходят как {kind === 'order' ? 'поручение' : kind === 'decision' ? 'просьба о решении' : 'просьба'}{p.rel ? <> · <button className="link" style={{ padding: 0 }} onClick={() => { set({ rel: undefined }) }}>изменить</button></> : null}</span>
      )}
      {p.theirRel && (
        <span className="tiny muted">Вы у {name}: {REL_LABEL[p.theirRel]}{p.theirRel !== mirrorRel(rel) ? ' — не совпадает с вашей записью' : ''} · <button className="link" style={{ padding: 0, fontSize: 'inherit' }} onClick={() => { pushRel({ wrong: true }); a().say(`Попросил ${name} поправить: пока вы на равных`) }}>Неверно?</button></span>
      )}
      {p.allowsOrders === false && <span className="tiny muted">{name} просит, чтобы дела от вас приходили просьбами — так и будет.</span>}
      {!manual ? <button className="link muted" style={{ padding: 0, alignSelf: 'flex-start' }} onClick={() => setManual(true)}>Настроить вручную</button> : (
        <div className="stack" style={{ gap: 6 }}>
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={r.canOrder} onChange={(e) => { set({ rights: { ...p.rights, canOrder: e.target.checked } }); pushRel({ canOrder: e.target.checked }) }} />
            {name} может давать мне поручения (без «Не смогу», только «Попросить пересмотреть»)
          </label>
          <span className="tiny muted">Дела от вас {name}: {KIND_LABEL[kind]}.</span>
        </div>
      )}
    </div>
  )
}
