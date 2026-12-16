// Карточка хода дела в ленте «В работе» (как PostCard на сайте): одинаковая для ассистента, сотрудника и семьи.
// Адрес дела, кто делает, «Сейчас:» у исполнителя, последнее слово, тонкая шкала без процентов, шаги,
// и вмешаться прямо отсюда: принять, написать, напомнить, подробнее.
import { Bell, Check, MessageCircle, MoreHorizontal, Send, Zap } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { cleanGlyph } from '../../../src/ai/glyph'
import { isPending } from '../../../src/core/channels'
import { stageOf } from '../../../src/core/delegation'
import type { Post } from '../../../src/core/posts'
import { buildRings, taskRing } from '../../../src/core/rings'
import { firstName, fmtDue, fmtShort, initials } from '../../../src/lib/format'
import { useStore, type State } from '../../../src/store'
import type { Goal, Task } from '../../../src/types'
import { C, F } from '../theme'
import { Bar, Btn } from './kit'
import { DealIcon, glyphOf, iconOf } from './Ring'

/** «2 д 6 ч», «5 ч», «40 мин». */
export function span(fromIso: string, to: Date): string {
  const m = Math.max(0, Math.round((to.getTime() - new Date(fromIso).getTime()) / 60000))
  if (m < 60) return `${Math.max(1, m)} мин`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h} ч`
  const d = Math.floor(h / 24)
  return h % 24 ? `${d} д ${h % 24} ч` : `${d} д`
}

function ago(iso: string, now: Date) {
  const m = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000))
  if (m < 1) return 'сейчас'
  if (m < 60) return `${m} мин назад`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} ч назад` : 'вчера'
}

/** Адрес дела: значок проекта · имя проекта · сфера · шаг k из n. Нажатие открывает проект. */
export function AddressLine({ t, goal, state, onGoal }: { t?: Task; goal?: Goal; state: State; onGoal?: (id: string) => void }) {
  const g = goal ?? (t?.goalId ? state.goals.find((x) => x.id === t.goalId) : undefined)
  const sp = state.spaces.find((x) => x.id === (t?.spaceId ?? g?.spaceId))
  if (!g && !sp) return null
  const steps = g ? state.tasks.filter((x) => x.goalId === g.id) : []
  const k = t && g ? steps.findIndex((x) => x.id === t.id) + 1 : 0
  const doneN = steps.filter((x) => x.status === 'done').length
  const step = g ? (k > 0 ? `шаг ${k} из ${steps.length}` : `${doneN} из ${steps.length}`) : ''
  const parts = [g ? (g.short || g.title) : 'Разовое', sp?.name, step].filter(Boolean)
  return (
    <Pressable disabled={!g || !onGoal} onPress={() => g && onGoal?.(g.id)} style={st.addr} hitSlop={6} accessibilityLabel={g ? `Открыть проект ${g.title}` : undefined}>
      {g && <DealIcon glyph={cleanGlyph(g.glyph)} icon={g.icon ?? 'flag'} size={14} />}
      <Text style={st.addrT} numberOfLines={1}><Text style={{ fontFamily: F.semibold, color: C.ink }}>{parts[0]}</Text>{parts.slice(1).map((x) => ` · ${x}`).join('')}</Text>
    </Pressable>
  )
}

export function MoveCard({ post, state, now, onOpen, onGoal }: { post: Post; state: State; now: Date; onOpen: (taskId: string) => void; onGoal: (goalId: string) => void }) {
  const t = post.taskId ? state.tasks.find((x) => x.id === post.taskId) : undefined
  const p = post.personId ? state.people.find((x) => x.id === post.personId) : undefined
  const ai = t?.by === 'assistant' || post.kind === 'work'
  const [writing, setWriting] = useState(false)
  const [msg, setMsg] = useState('')
  const ring = useMemo(() => (t ? buildRings(state, now).find((r) => r.taskId === t.id) ?? taskRing(t, state, now) : undefined), [t, state, now])
  const s = useStore.getState()
  const name = p ? firstName(p.name) : ai ? 'Ассистент' : 'Вы'
  const who = ai ? 'Ассистент' : p?.name ?? 'Вы'
  const quote = post.kind === 'reply' ? { text: post.text, at: post.at } : post.kind === 'progress' ? post.quote : undefined
  const msgs = t ? state.messages.filter((m) => m.taskId === t.id && m.state !== 'cancelled') : []
  const pending = msgs.find((m) => isPending(m, now))

  // «Сейчас:» — состояние у исполнителя одной строкой
  const stage = t && p ? stageOf(t, state, now) : null
  const silent = t && p && stage?.stage === 'sent' && !quote ? (() => {
    const out = msgs.filter((m) => m.from === 'assistant' && (m.handed || m.via === 'bot')).at(-1)
    return out ? ` · ${span(typeof out.handed === 'string' && out.handed !== 'old' ? out.handed : out.at, now)} без ответа` : ''
  })() : ''
  const review = t && (t.status === 'review' || t.decision?.kind === 'accept')
  const nowText = !t ? undefined
    : post.kind === 'work' ? (post.open ? `сделал свою часть, ждёт вашего слова: ${post.open}` : 'сделал свою часть')
    : review ? `${name} сдал${/[ая]$/i.test(name) ? 'а' : ''} работу: проверьте и примите`
    : ring?.flag === 'stuck' && ring.why ? ring.why
    : stage ? `${stage.text.replace(/\. Мяч у исполнителя, я слежу за сроком$/, '')}${silent}` : ring?.why || 'ваш ход'
  const steps = t?.checklist ?? []
  const done = steps.filter((c) => c.done).length
  const count = steps.length ? `${done} из ${steps.length}` : stage ? stage.short : ''
  const born = t ? `${p ? 'Поручено' : 'Родилось'} ${fmtShort(t.createdAt, now)} · в работе ${span(t.createdAt, now)}` : quote ? ago(quote.at, now) : ''
  const send = () => { if (t && msg.trim()) { s.tell(t.id, msg.trim()); setMsg(''); setWriting(false) } }
  const more = post.kind === 'reply' ? 0 : post.more ?? 0

  return (
    <View style={st.card}>
      {t && <AddressLine t={t} state={state} onGoal={onGoal} />}
      <View style={st.head}>
        {ai
          ? <View style={[st.av, { backgroundColor: C.ink }]}><Zap size={17} color="#fff" fill="#fff" /></View>
          : <View style={st.av}><Text style={st.avT}>{p ? initials(p.name) : 'Я'}</Text></View>}
        <View style={{ flex: 1 }}>
          <Text style={st.who}>{who}</Text>
          <Text style={st.meta} numberOfLines={1}>{born}</Text>
        </View>
        {ring && <View style={st.ico}><DealIcon glyph={glyphOf(ring, state)} icon={iconOf({ ring }, state)} size={22} /></View>}
      </View>
      <Pressable onPress={() => t && onOpen(t.id)} accessibilityRole="button" accessibilityLabel={t ? `Открыть дело: ${t.title}` : undefined}>
        <Text style={st.title}>{t?.title ?? quote?.text}</Text>
        {!!nowText && <Text style={st.now}><Text style={{ fontFamily: F.semibold, color: C.ink }}>Сейчас: </Text>{nowText}</Text>}
        {t && quote && (
          <View style={st.quote}>
            <Text style={st.quoteS}>{name} · {ago(quote.at, now)}</Text>
            <Text style={st.quoteT}>{quote.text}</Text>
          </View>
        )}
        {ring && t && (
          <>
            <View style={{ marginTop: 12 }}><Bar pct={Math.max(ring.pct, 3)} /></View>
            <View style={st.barl}>
              <Text style={st.barlT} numberOfLines={1}>{count}</Text>
              {!!t.due && <Text style={st.barlB}>{fmtDue(t.due, t.hasTime, now)}</Text>}
            </View>
          </>
        )}
      </Pressable>
      {t && steps.slice(0, 4).map((c) => (
        <Pressable key={c.id} style={st.step} onPress={() => s.toggleCheck(t.id, c.id)} hitSlop={4}>
          <View style={[st.ck, c.done ? st.ckD : st.ckO]}>{c.done && <Check size={12} color="#fff" strokeWidth={3} />}</View>
          <Text style={[st.stepT, c.done && st.stepD]} numberOfLines={1}>{c.text}</Text>
        </Pressable>
      ))}
      {more > 0 && <Text style={st.more}>Ещё {more} по этому проекту</Text>}
      {t && writing && (
        <View style={st.write}>
          <TextInput style={st.inp} autoFocus value={msg} onChangeText={setMsg} placeholder={p ? `Написать ${name}` : 'Комментарий к делу'} placeholderTextColor={C.muted} onSubmitEditing={send} returnKeyType="send" />
          <Btn kind="dark" label="Отправить" onPress={send} />
        </View>
      )}
      {t && (
        <View style={st.acts}>
          {review ? (
            <>
              <Btn kind="lime" label="Принять" icon={<Check size={16} color={C.ink} />} onPress={() => s.decide(t.id, true)} />
              <Btn label="Вернуть" onPress={() => s.decide(t.id, false)} />
            </>
          ) : t.decision?.kind === 'reschedule' ? (
            <>
              <Btn kind="lime" label="Согласен" onPress={() => s.decide(t.id, true)} />
              <Btn label="Нет" onPress={() => s.decide(t.id, false)} />
            </>
          ) : pending ? (
            <Btn kind="lime" label="Отправить" icon={<Send size={16} color={C.ink} />} onPress={() => s.handOff(pending.id)} />
          ) : null}
          <Pressable style={st.act} onPress={() => setWriting((v) => !v)} hitSlop={6}><MessageCircle size={17} color={C.ink} /><Text style={st.actT}>Написать</Text></Pressable>
          {p && !pending && <Pressable style={st.act} onPress={() => s.remind(t.id)} hitSlop={6}><Bell size={17} color={C.ink} /><Text style={st.actT}>Напомнить</Text></Pressable>}
          <View style={{ flex: 1 }} />
          <Pressable style={st.act} onPress={() => onOpen(t.id)} hitSlop={8} accessibilityLabel="Подробнее: сменить исполнителя, срок, отметить сделанным"><MoreHorizontal size={18} color={C.ink} /></Pressable>
        </View>
      )}
    </View>
  )
}

const st = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line, borderRadius: 22, padding: 16, backgroundColor: '#fff' },
  addr: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  addrT: { flex: 1, fontFamily: F.regular, fontSize: 12, color: C.muted },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  av: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F1F1F3', alignItems: 'center', justifyContent: 'center' },
  avT: { fontFamily: F.semibold, fontSize: 13, color: C.ink },
  who: { fontFamily: F.semibold, fontSize: 14, color: C.ink },
  meta: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 1 },
  ico: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: F.semibold, fontSize: 18, lineHeight: 23, letterSpacing: -0.2, color: C.ink, marginTop: 12 },
  now: { fontFamily: F.regular, fontSize: 14, lineHeight: 19, color: C.ink2, marginTop: 6 },
  barl: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 6, marginBottom: 4 },
  barlT: { flex: 1, fontFamily: F.regular, fontSize: 12, color: C.muted },
  barlB: { fontFamily: F.semibold, fontSize: 12, color: C.ink },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  ck: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  ckD: { backgroundColor: C.ink },
  ckO: { borderWidth: 1.5, borderColor: '#D2D2D7' },
  stepT: { flex: 1, fontFamily: F.regular, fontSize: 14, color: C.ink2 },
  stepD: { color: C.muted, textDecorationLine: 'line-through' },
  more: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 6 },
  quote: { backgroundColor: C.soft, borderRadius: 14, padding: 12, marginTop: 10 },
  quoteS: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginBottom: 2 },
  quoteT: { fontFamily: F.regular, fontSize: 14, lineHeight: 19, color: C.ink },
  write: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 12 },
  inp: { flex: 1, height: 44, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, fontFamily: F.regular, fontSize: 15, color: C.ink },
  acts: { flexDirection: 'row', gap: 10, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' },
  act: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6 },
  actT: { fontFamily: F.medium, fontSize: 14, color: C.ink },
})
