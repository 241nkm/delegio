// Кольцо дела или проекта (как на сайте, см. src/ui/Story.tsx StoryRing).
// Лаймовая дуга — сколько пройдено (у проекта отрезками по шагам). Чёрная дорожка — ваш ход.
// Чёрная плашка со временем — горит срок. Пунктир — застряло. Внизу справа кружки исполнителей (⚡ — ассистент).
// Важное — дуга толще, подпись жирнее. Процентов и точек нет.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, SvgXml } from 'react-native-svg'
import { Zap } from 'lucide-react-native'
import { cleanGlyph } from '../../../src/ai/glyph'
import { ringLabel, topicOf } from '../../../src/core/meaning'
import type { LineItem } from '../../../src/core/line'
import type { RingInfo } from '../../../src/core/rings'
import { initials } from '../../../src/lib/format'
import type { State } from '../../../src/store'
import { C, F } from '../theme'
import { ICONS, TaskIcon } from './Icon'

const SIZE = 76
type S = Pick<State, 'tasks' | 'goals' | 'spaces' | 'people'>

/** Что внутри кольца: свой значок дела, иначе значок по смыслу. */
export function iconOf(it: LineItem, s: Pick<State, 'tasks' | 'goals' | 'spaces'>): string {
  const r = it.ring
  const t = r.taskId ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  const own = r.kind === 'goal' ? g?.icon : t?.icon
  if (own && ICONS[own]) return own
  if (r.kind === 'memo') return topicOf(r.title) ?? 'date'
  if (r.kind === 'goal') return topicOf(g?.title ?? r.title) ?? 'flag'
  const topic = topicOf(`${r.title} ${t?.notes ?? ''}`)
  if (topic) return topic
  const sp = s.spaces.find((x) => x.id === t?.spaceId)
  return sp?.type === 'family' ? 'home' : 'task'
}

/** Значок, нарисованный ИИ под это дело (SVG), если есть. */
export function glyphOf(r: RingInfo, s: Pick<State, 'tasks' | 'goals'>): string {
  const t = r.taskId ? s.tasks.find((x) => x.id === r.taskId) : undefined
  const g = r.kind === 'goal' ? s.goals.find((x) => x.id === r.goalId) : undefined
  return cleanGlyph(r.kind === 'goal' ? g?.glyph : t?.glyph)
}

export function DealIcon({ glyph, icon, size }: { glyph?: string; icon: string; size: number }) {
  if (glyph) {
    const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="${C.ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${glyph.replace(/currentColor/g, C.ink)}</svg>`
    return <SvgXml xml={xml} width={size} height={size} />
  }
  return <TaskIcon name={icon} size={size} />
}

export function RingFace({ r, s, size = SIZE, chip = true }: { r: RingInfo; s: S; size?: number; chip?: boolean }) {
  const w = (size >= 60 ? 2.5 : 2) + (r.important ? 1.5 : 0)
  const rad = size / 2 - w / 2
  const len = 2 * Math.PI * rad
  const cx = size / 2
  const pct = Math.max(0, Math.min(100, Math.round(r.pct)))
  const you = r.flag === 'you'
  const stuck = r.flag === 'stuck'
  const seg = r.segments
  const gap = seg ? Math.min((len / seg.n) * 0.35, 4) : 0
  const piece = seg ? len / seg.n - gap : 0
  const who = (r.who ?? []).slice(0, 2)
  const extra = (r.who?.length ?? 0) - who.length
  const dot = Math.round(size * 0.3)
  const inner = size - 2 * w - 6
  const rot = `rotate(-90 ${cx} ${cx})`
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={cx} cy={cx} r={rad} fill="none" stroke={you ? C.ink : stuck ? '#9A9AA0' : '#E6E6E8'} strokeWidth={stuck ? 1.5 : w}
          strokeDasharray={stuck ? '3 4' : seg ? `${piece} ${gap}` : undefined} transform={seg ? rot : undefined} />
        {seg
          ? Array.from({ length: seg.done }, (_, i) => (
            <Circle key={i} cx={cx} cy={cx} r={rad} fill="none" stroke={C.lime} strokeWidth={w}
              strokeDasharray={`${piece} ${len - piece}`} strokeDashoffset={-(i * (piece + gap))} transform={rot} />
          ))
          : pct > 0 && (
            <Circle cx={cx} cy={cx} r={rad} fill="none" stroke={C.lime} strokeWidth={w} strokeLinecap="round"
              strokeDasharray={`${(len * pct) / 100} ${len}`} transform={rot} />
          )}
      </Svg>
      <View style={[st.inner, { width: inner, height: inner, borderRadius: inner, top: (size - inner) / 2, left: (size - inner) / 2 }]}>
        <DealIcon glyph={glyphOf(r, s)} icon={iconOf({ ring: r } as LineItem, s)} size={Math.round(inner * 0.5)} />
      </View>
      {chip && !!r.hot && size >= 56 && (
        <View style={st.hot}><Text style={st.hotT}>{r.hot}</Text></View>
      )}
      {chip && size >= 56 && who.length > 0 && (
        <View style={st.whos}>
          {extra > 0 && <View style={[st.who, st.more, { width: dot, height: dot, borderRadius: dot }]}><Text style={[st.whoT, { fontSize: Math.round(dot * 0.4) }]}>+{extra}</Text></View>}
          {[...who].reverse().map((id) => id === 'ai'
            ? <View key={id} style={[st.who, st.ai, { width: dot, height: dot, borderRadius: dot }]}><Zap size={Math.round(dot * 0.55)} color="#fff" fill="#fff" strokeWidth={2.4} /></View>
            : <View key={id} style={[st.who, { width: dot, height: dot, borderRadius: dot }]}><Text style={[st.whoT, { fontSize: Math.round(dot * 0.42) }]}>{initials(s.people.find((p) => p.id === id)?.name ?? '?')}</Text></View>)}
        </View>
      )}
    </View>
  )
}

export function Ring({ it, state, onPress }: { it: LineItem; state: State; onPress: () => void }) {
  const r = it.ring
  const statusWord = r.flag === 'you' ? 'нужен ваш ход' : r.hot ? 'горит срок' : r.flag === 'stuck' ? 'застряло' : 'идёт'
  return (
    <Pressable onPress={onPress} style={st.wrap} accessibilityRole="button" accessibilityLabel={`${r.title}: ${statusWord}${r.now ? `, ${r.now}` : ''}`}>
      <RingFace r={r} s={state} />
      <Text style={[st.title, r.important && { fontFamily: F.bold }, r.flag !== 'none' && !r.important && { fontFamily: F.medium }]} numberOfLines={1}>{r.short ?? ringLabel(r.title)}</Text>
      {!!r.now && <Text style={[st.now, r.flag === 'you' && st.nowYou]} numberOfLines={1}>{r.now}</Text>}
    </Pressable>
  )
}

export function MoreRing({ n, onPress }: { n: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={st.wrap} accessibilityRole="button" accessibilityLabel={`Ещё ${n}: все дела списком`}>
      <View style={[st.moreRing]}><Text style={st.moreT}>+{n}</Text></View>
      <Text style={st.title}>Все дела</Text>
    </Pressable>
  )
}

export function NewRing({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={st.wrap} accessibilityRole="button" accessibilityLabel="Новое дело">
      <View style={{ width: SIZE, height: SIZE }}>
        <View style={[st.newIn]}>
          <Text style={st.plus}>+</Text>
        </View>
      </View>
      <Text style={[st.title, { color: C.muted }]} numberOfLines={1}>Новое</Text>
      <Text style={st.now}>дело</Text>
    </Pressable>
  )
}

const st = StyleSheet.create({
  wrap: { width: 84, alignItems: 'center' },
  inner: { position: 'absolute', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  newIn: { position: 'absolute', top: 4, left: 4, right: 4, bottom: 4, borderRadius: SIZE, borderStyle: 'dashed', borderWidth: 1.5, borderColor: C.dash, alignItems: 'center', justifyContent: 'center' },
  plus: { fontFamily: F.regular, fontSize: 34, lineHeight: 38, color: C.ink },
  hot: { position: 'absolute', top: -3, right: -8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 9, backgroundColor: C.ink, borderWidth: 2, borderColor: '#fff' },
  hotT: { fontFamily: F.bold, fontSize: 10.5, lineHeight: 13, color: '#fff' },
  whos: { position: 'absolute', right: -4, bottom: -2, flexDirection: 'row' },
  who: { marginLeft: -7, backgroundColor: '#F1F1F3', borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  ai: { backgroundColor: C.ink },
  more: { backgroundColor: '#fff', borderColor: '#E4E4E7', borderWidth: 1 },
  whoT: { fontFamily: F.semibold, color: C.ink2 },
  moreRing: { width: SIZE, height: SIZE, borderRadius: SIZE, borderWidth: 2.5, borderColor: '#E6E6E8', alignItems: 'center', justifyContent: 'center' },
  moreT: { fontFamily: F.semibold, fontSize: 18, color: C.ink },
  title: { fontFamily: F.regular, fontSize: 12, lineHeight: 15, marginTop: 6, color: C.ink, textAlign: 'center', maxWidth: 84 },
  now: { fontFamily: F.regular, fontSize: 11, lineHeight: 14, color: '#8A8A90', textAlign: 'center', maxWidth: 84 },
  nowYou: { fontFamily: F.semibold, color: C.ink },
})
