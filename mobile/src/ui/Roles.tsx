// Общее дело в карточке, как src/ui/SharedBox.tsx и StepCabinet.tsx на сайте.
// Поручение: «Сделаю · Готово · Попросить пересмотреть» (отказаться нельзя). Просьба: «Сделаю · Позже · Не смогу».
// Решение: «Утвердить · Не сейчас». Автору — карточка «просит пересмотреть»: «Пересмотреть» или «Оставить как есть».
import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { KIND_LABEL } from '../../../src/core/rel'
import { answerReview, askReconsider, requestDecline, requestLater, useServer } from '../../../src/core/server'
import { addDays } from '../../../src/ai/dates'
import { firstName, fmtDue } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import type { Review, Task } from '../../../src/types'
import { C, F, t } from '../theme'
import { Btn, Chip } from './kit'

const REASONS = ['Не успеваю к сроку', 'Сейчас много других дел', 'Не хватает данных', 'Нужна помощь', 'Не моя задача']
const OWNER: Record<string, string> = { todo: 'ещё не начато', doing: 'в работе', review: 'готово, ждёт вашей приёмки', done: 'принято', stuck: 'просит пересмотреть', reconsider: 'просит пересмотреть', declined: 'не сможет', cancelled: 'отменено' }
const DAYS: [string, number][] = [['Завтра', 1], ['Через 2 дня', 2], ['Через неделю', 7]]
const dayIso = (n: number) => { const d = addDays(new Date(), n); d.setHours(18, 0, 0, 0); return d.toISOString() }

export function SharedBox({ task }: { task: Task }) {
  const share = task.share!
  const people = useStore((s) => s.people)
  const contacts = useServer((s) => s.contacts)
  const a = useStore.getState
  const [mode, setMode] = useState<'review' | 'later' | 'decline' | null>(null)
  const [reason, setReason] = useState('')
  const [offerDays, setOfferDays] = useState<number | null>(null)
  const [text, setText] = useState('')
  const who = people.find((p) => p.login?.toLowerCase() === share.nick)?.name || Object.values(contacts).find((c) => c.nick === share.nick)?.name || '@' + share.nick
  const kind = share.kind ?? 'order'
  if (share.role === 'owner') return <View style={st.box}><Text style={t.body}>{KIND_LABEL[kind][0].toUpperCase() + KIND_LABEL[kind].slice(1)} · у {who}: {OWNER[share.status] ?? share.status}{share.note ? ` — «${share.note}»` : ''}</Text></View>
  const done = task.status === 'done' || share.status === 'done'
  const waiting = share.status === 'reconsider' || share.status === 'stuck'
  const r = task.review
  const sendReview = () => {
    const offer: Review['offer'] | undefined = offerDays ? { type: 'due', text: `Предлагаю срок ${fmtDue(dayIso(offerDays), false)}`, due: dayIso(offerDays) } : undefined
    const msg = [`Прошу пересмотреть: ${reason.toLowerCase()}.`, offer?.text, text.trim()].filter(Boolean).join(' ')
    void askReconsider(task.id, reason, msg, offer)
    setMode(null); setReason(''); setText(''); setOfferDays(null)
  }
  return (
    <View style={st.box}>
      <Text style={t.body}>{kind === 'decision' ? `${who} просит вашего решения` : kind === 'request' ? `${who} просит` : `Поручил ${who}`}{share.status === 'review' ? ' · вы сдали, ждём приёмки' : waiting ? ' · вы попросили пересмотреть' : share.status === 'declined' ? ' · вы отказались' : done ? ' · принято' : ''}</Text>
      {!!r?.answer && <Text style={[t.small, { marginTop: 4 }]}>{r.answer === 'revised' ? `${who} пересмотрел(а)` : `${who} оставил(а) как есть`}{r.answerText ? `: «${r.answerText}»` : ''}</Text>}
      {!done && share.status !== 'review' && share.status !== 'declined' && !mode && (
        <View style={st.row}>
          {kind === 'decision' ? <>
            <Btn kind="dark" label="Утвердить" onPress={() => a().setStatus(task.id, 'done')} />
            <Btn label="Не сейчас" onPress={() => setMode('decline')} />
          </> : <>
            {share.status !== 'doing' && <Btn label="Сделаю" onPress={() => a().setStatus(task.id, 'doing')} />}
            <Btn kind="dark" label="Готово" onPress={() => a().setStatus(task.id, 'done')} />
            {kind === 'request' ? <>
              <Btn label="Позже" onPress={() => setMode('later')} />
              <Btn label="Не смогу" onPress={() => setMode('decline')} />
            </> : !waiting && <Btn label="Попросить пересмотреть" onPress={() => setMode('review')} />}
          </>}
        </View>
      )}
      {mode === 'review' && (
        <View>
          <Text style={st.lbl}>Что не так?</Text>
          <View style={st.row}>{REASONS.map((x) => <Chip key={x} label={x} on={reason === x} onPress={() => setReason(x)} />)}</View>
          {!!reason && <>
            <Text style={st.lbl}>Предложить другой срок?</Text>
            <View style={st.row}>{DAYS.map(([l, n]) => <Chip key={l} label={l} on={offerDays === n} onPress={() => setOfferDays(offerDays === n ? null : n)} />)}</View>
            <TextInput value={text} onChangeText={setText} placeholder="Пару слов, если нужно" placeholderTextColor={C.muted} style={st.in} />
            <View style={st.row}><Btn kind="dark" label="Отправить" onPress={sendReview} /><Btn label="Отмена" onPress={() => setMode(null)} /></View>
          </>}
        </View>
      )}
      {mode === 'later' && (
        <View style={st.row}>
          {DAYS.map(([l, n]) => <Chip key={l} label={l} onPress={() => { void requestLater(task.id, dayIso(n)); setMode(null) }} />)}
          <Btn label="Отмена" onPress={() => setMode(null)} />
        </View>
      )}
      {mode === 'decline' && (
        <View>
          <TextInput value={text} onChangeText={setText} placeholder="Почему — пару слов" placeholderTextColor={C.muted} style={st.in} autoFocus />
          <View style={st.row}>
            <Btn kind="dark" label="Отправить" onPress={() => { void requestDecline(task.id, text.trim() || (kind === 'decision' ? 'Не сейчас' : 'Не смогу')); setMode(null); setText('') }} />
            <Btn label="Отмена" onPress={() => setMode(null)} />
          </View>
        </View>
      )}
    </View>
  )
}

/** Автору: исполнитель попросил пересмотреть. */
export function ReviewCard({ task }: { task: Task }) {
  const people = useStore((s) => s.people)
  const r = task.review!
  const p = people.find((x) => x.id === r.by)
  const [mode, setMode] = useState<'revise' | 'keep' | null>(null)
  const [days, setDays] = useState<number | null>(null)
  const [text, setText] = useState('')
  const name = p ? firstName(p.name) : 'Исполнитель'
  return (
    <View style={[st.box, { borderColor: C.ink }]}>
      <Text style={st.h}>{name} просит пересмотреть</Text>
      <Text style={t.small}>Причина: {r.reason}{r.offer?.text ? ` · ${r.offer.text}` : ''}</Text>
      {!mode && <View style={st.row}><Btn kind="lime" label="Пересмотреть" onPress={() => setMode('revise')} /><Btn label="Оставить как есть" onPress={() => setMode('keep')} /></View>}
      {mode === 'revise' && (
        <View>
          <Text style={st.lbl}>Новый срок</Text>
          <View style={st.row}>
            {r.offer?.due && <Chip label={`Как просит: ${fmtDue(r.offer.due, false)}`} on={days === -1} onPress={() => setDays(-1)} />}
            {DAYS.map(([l, n]) => <Chip key={l} label={l} on={days === n} onPress={() => setDays(n)} />)}
          </View>
          <TextInput value={text} onChangeText={setText} placeholder="Пару слов: что меняете" placeholderTextColor={C.muted} style={st.in} />
          <View style={st.row}>
            <Btn kind="dark" label="Отправить" onPress={() => {
              const due = days === -1 ? r.offer?.due : days ? dayIso(days) : undefined
              void answerReview(task.id, 'revised', text.trim() || (due ? `Хорошо, новый срок — ${fmtDue(due, false)}.` : 'Хорошо, пересмотрел.'), due ? { due, hasTime: false } : {})
              setMode(null)
            }} />
            <Btn label="Отмена" onPress={() => setMode(null)} />
          </View>
        </View>
      )}
      {mode === 'keep' && (
        <View>
          <TextInput value={text} onChangeText={setText} placeholder="Почему важно оставить" placeholderTextColor={C.muted} style={st.in} autoFocus />
          <View style={st.row}>
            <Btn kind="dark" label="Отправить" onPress={() => { void answerReview(task.id, 'kept', text.trim() || 'Давай всё-таки как договаривались, это важно.'); setMode(null) }} />
            <Btn label="Отмена" onPress={() => setMode(null)} />
          </View>
        </View>
      )}
    </View>
  )
}

const st = StyleSheet.create({
  box: { borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 14, marginTop: 14 },
  h: { fontFamily: F.semibold, fontSize: 16, color: C.ink, marginBottom: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, alignItems: 'center' },
  lbl: { fontFamily: F.medium, fontSize: 13, color: C.muted, marginTop: 12 },
  in: { borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, height: 44, fontFamily: F.regular, fontSize: 15, color: C.ink, marginTop: 10 },
})
