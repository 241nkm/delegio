// Экран «Тариф»: что действует сейчас, сколько осталось пробного месяца, четыре тарифа с ценой за месяц и год.
// Оплаты в браузерной версии пока нет: она появится в приложении из App Store и Google Play.
// Плюс мягкая подсказка на главном экране в конце пробного месяца и после него, каждая один раз.

import { useState } from 'react'
import { BASIC_PEOPLE, EARLY_DISCOUNT, fmtUsd, markShown, nudgeOf, planDef, planState, PLANS, simulate, TRIAL_DAYS, usePlan, yearDeal, type Period } from '../core/plan'
import { plural } from '../lib/format'
import { useStore } from '../store'
import { useNow } from './kit'

const days = (n: number) => `${n} ${plural(n, ['день', 'дня', 'дней'])}`

/** Коротко для меню: «Pro, 12 дн.» или «Базовый». */
export function usePlanLabel() {
  const rec = usePlan()
  const now = useNow()
  const st = planState(rec, now)
  return st.trial ? `Pro бесплатно, ${days(st.daysLeft)}` : planDef(st.tier).name
}

export function Plans() {
  const rec = usePlan()
  const now = useNow()
  const st = planState(rec, now)
  const close = useStore((s) => s.openMore)
  const people = useStore((s) => s.people.length)
  const [period, setPeriod] = useState<Period>('year')
  const [asked, setAsked] = useState<string | null>(null)
  const early = st.trial && period === 'year'

  return (
    <section className="in stack" aria-label="Тариф" style={{ gap: 14 }}>
      <button className="back" onClick={() => close(null)}>← Назад</button>
      <div style={{ marginBottom: 6 }}>
        <h1 className="page-h">Тариф</h1>
        <p className="page-p">Платит тот, кто ведёт людей и дела. Людям, которым вы поручаете, приложение бесплатно всегда.</p>
      </div>

      <div className={`note ${st.pro ? 'ai' : ''}`} role="status">
        {st.trial
          ? <>Сейчас у вас Pro бесплатно: осталось {days(st.daysLeft)} из {TRIAL_DAYS}. Карта не нужна. Потом включится «Базовый», все записи останутся.</>
          : st.pro
            ? <>Действует «{planDef(st.tier).name}».</>
            : <>Пробный месяц закончился, действует «Базовый». Все записи на месте{people > BASIC_PEOPLE ? `, все ${people} человек тоже, но новых добавить нельзя` : ''}. Бот не пишет людям сам: тексты готовлю, отправляете вы.</>}
      </div>

      <div className="seg" role="group" aria-label="Оплата за месяц или за год">
        <button className={period === 'month' ? 'on' : ''} onClick={() => setPeriod('month')}>Помесячно</button>
        <button className={period === 'year' ? 'on' : ''} onClick={() => setPeriod('year')}>За год, выгоднее</button>
      </div>

      {PLANS.map((p) => {
        const current = st.tier === p.tier
        const { perMonth, save } = yearDeal(p)
        const price = p.price[period]
        const free = price === 0
        return (
          <div key={p.tier} className="card pad stack" style={{ gap: 8, outline: current ? '2px solid var(--accent)' : undefined }} aria-label={`Тариф ${p.name}`}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'baseline' }}>
              <h2 className="sec-h" style={{ margin: 0 }}>{p.name}{current ? (st.trial ? ' · пробный' : ' · сейчас') : ''}</h2>
              <b style={{ fontSize: 18, whiteSpace: 'nowrap' }}>
                {free ? 'Бесплатно' : early ? <><s className="muted" style={{ fontWeight: 400, fontSize: 14 }}>{fmtUsd(price)}</s> {fmtUsd(price * (1 - EARLY_DISCOUNT))}</> : fmtUsd(price)}
                {!free && <span className="small muted" style={{ fontWeight: 400 }}> / {period === 'month' ? 'мес' : 'год'}</span>}
              </b>
            </div>
            <span className="small muted">
              {p.who}
              {!free && period === 'year' && `. Это ${fmtUsd(perMonth)} в месяц, на ${save}% дешевле помесячной`}
              {early && !free && `. Скидка ${Math.round(EARLY_DISCOUNT * 100)}% на первый год, если оформить до конца пробного месяца`}
            </span>
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {p.perks.map((x) => <li key={x}>{x}</li>)}
            </ul>
            {!free && (
              <div className="row">
                <button className={current && !st.trial ? 'btn line' : 'btn accent'} disabled={current && !st.trial} onClick={() => setAsked(p.tier)}>
                  {current && !st.trial ? 'Оформлен' : `Оформить ${p.name}`}
                </button>
              </div>
            )}
            {asked === p.tier && (
              <div className="note">Оплата заработает в приложении из App Store и Google Play: через ваш Apple ID или аккаунт Google, отменить можно в любой момент. В браузере подписка будет видна после входа в тот же аккаунт.</div>
            )}
          </div>
        )
      })}

      <p className="tiny muted">Цены в долларах США. В других странах магазин покажет цену в местной валюте. Подписка продлевается сама, пока вы её не отмените.</p>

      <div className="card pad stack" style={{ gap: 8 }} aria-label="Проверка тарифов">
        <h2 className="sec-h">Проверить, как это будет</h2>
        <p className="small muted">Только для пробной версии: перематывает пробный месяц на этом устройстве. Записи не меняются.</p>
        <div className="row">
          <button className="btn line" onClick={() => simulate('offer')}>23-й день</button>
          <button className="btn line" onClick={() => simulate('ended')}>Месяц закончился</button>
          <button className="btn line" onClick={() => simulate('reset')}>Начать месяц заново</button>
        </div>
      </div>
    </section>
  )
}

const NUDGE_TEXT = {
  offer: (left: number) => `Остаётся ${days(left)} Pro бесплатно. Годовой тариф сейчас со скидкой ${Math.round(EARLY_DISCOUNT * 100)}% на первый год`,
  ending: (left: number) => `Через ${days(left)} Pro выключится. Записи останутся, но бот перестанет писать людям сам, а новых людей можно будет добавить не больше ${BASIC_PEOPLE}`,
  ended: () => 'Пробный месяц закончился, включился «Базовый». Все записи на месте',
  late45: () => 'Вернуть Pro: бот снова будет писать людям сам, людей без ограничений',
  late90: () => 'Вернуть Pro: бот снова будет писать людям сам, людей без ограничений',
} as const

/** Подсказка о тарифе на главном экране. Каждая показывается один раз; «Позже» её убирает. */
export function PlanNudge() {
  const rec = usePlan()
  const now = useNow()
  const open = useStore((s) => s.openMore)
  const n = nudgeOf(rec, now)
  if (!n) return null
  const st = planState(rec, now)
  return (
    <div className="note ai" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <span style={{ flex: '1 1 200px' }}>{NUDGE_TEXT[n](st.daysLeft)}</span>
      <button className="btn accent" onClick={() => { markShown(n); open('plans') }}>Тарифы</button>
      <button className="link muted" onClick={() => markShown(n)}>Позже</button>
    </div>
  )
}
