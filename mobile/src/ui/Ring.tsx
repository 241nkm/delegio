// Кольцо дела: тонкая лаймовая дуга прогресса, внутри чёрный значок на белом.
// Ваш ход — чёрная точка сверху справа. Застряло — пунктирная обводка и «!». Исполнитель — инициалы внизу справа.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { ringLabel, topicOf } from '../../../src/core/meaning'
import type { LineItem } from '../../../src/core/line'
import { initials } from '../../../src/lib/format'
import type { State } from '../../../src/store'
import { C, F } from '../theme'
import { ICONS, TaskIcon } from './Icon'

const SIZE = 76
const STROKE = 3.5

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

export function RingFace({ pct, flag, icon, who, size = SIZE }: { pct: number; flag: 'none' | 'you' | 'stuck'; icon: string; who?: string; size?: number }) {
  const r = (size - STROKE) / 2
  const len = 2 * Math.PI * r
  const k = size / SIZE
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={flag === 'stuck' ? C.dash : C.line} strokeWidth={STROKE} fill="none" strokeDasharray={flag === 'stuck' ? '4 4' : undefined} />
        {pct > 0 && (
          <Circle
            cx={size / 2} cy={size / 2} r={r} stroke={C.lime} strokeWidth={STROKE} fill="none" strokeLinecap="round"
            strokeDasharray={`${(len * Math.min(pct, 100)) / 100} ${len}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </Svg>
      <View style={[s.inner, { top: 6 * k, left: 6 * k, right: 6 * k, bottom: 6 * k, borderRadius: size }]}>
        <TaskIcon name={icon} size={32 * k} />
      </View>
      {flag === 'you' && <View style={[s.you, { width: 18 * k, height: 18 * k, borderRadius: 9 * k }]} />}
      {flag === 'stuck' && (
        <View style={[s.stuck, { width: 21 * k, height: 21 * k, borderRadius: 11 * k }]}>
          <Text style={[s.stuckT, { fontSize: 12 * k }]}>!</Text>
        </View>
      )}
      {!!who && (
        <View style={[s.who, { width: 24 * k, height: 24 * k, borderRadius: 12 * k }]}>
          <Text style={[s.whoT, { fontSize: 10 * k }]}>{initials(who)}</Text>
        </View>
      )}
    </View>
  )
}

export function Ring({ it, state, onPress }: { it: LineItem; state: State; onPress: () => void }) {
  const t = it.ring.taskId ? state.tasks.find((x) => x.id === it.ring.taskId) : undefined
  const who = it.ring.kind === 'task' && t?.assigneeId ? state.people.find((p) => p.id === t.assigneeId)?.name : undefined
  return (
    <Pressable onPress={onPress} style={s.wrap} accessibilityRole="button" accessibilityLabel={it.ring.title}>
      <RingFace pct={it.ring.pct} flag={it.ring.flag} icon={iconOf(it, state)} who={who} />
      <Text style={s.title} numberOfLines={2}>{ringLabel(it.ring.title)}</Text>
    </Pressable>
  )
}

export function NewRing({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.wrap} accessibilityRole="button" accessibilityLabel="Новое дело">
      <View style={{ width: SIZE, height: SIZE }}>
        <View style={[s.inner, s.newIn]}>
          <Text style={s.plus}>+</Text>
        </View>
      </View>
      <Text style={[s.title, { color: C.muted }]} numberOfLines={2}>Новое{'\n'}дело</Text>
    </Pressable>
  )
}

const s = StyleSheet.create({
  wrap: { width: SIZE, alignItems: 'center' },
  inner: { position: 'absolute', backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  newIn: { top: 4, left: 4, right: 4, bottom: 4, borderRadius: SIZE, borderStyle: 'dashed', borderWidth: 1.5, borderColor: C.dash },
  plus: { fontFamily: F.regular, fontSize: 34, lineHeight: 38, color: C.ink },
  you: { position: 'absolute', top: 2, right: 2, backgroundColor: C.ink, borderWidth: 2.5, borderColor: '#fff' },
  stuck: { position: 'absolute', top: 0, right: 0, backgroundColor: '#fff', borderWidth: 1.5, borderColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  stuckT: { fontFamily: F.bold, color: C.ink },
  who: { position: 'absolute', bottom: 0, right: 0, backgroundColor: C.soft, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  whoT: { fontFamily: F.semibold, color: C.ink2 },
  title: { fontFamily: F.regular, fontSize: 12, lineHeight: 15, marginTop: 7, color: C.ink, textAlign: 'center', height: 30 },
})
