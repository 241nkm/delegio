// Главный экран: «Сегодня», лента колец, «Что движется» и свои дела на сегодня.
import { Check } from 'lucide-react-native'
import { useMemo } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { taskRing } from '../../../src/core/rings'
import { buildStories } from '../../../src/core/stories'
import { fmtDue, plural } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import type { Task } from '../../../src/types'
import { C, F, t } from '../theme'
import { MoveCard } from './MoveCard'
import { iconOf, NewRing, Ring } from './Ring'
import { useNow } from './useNow'

export function Home({ top, bottom, onNew, onOpen }: { top: number; bottom: number; onNew: () => void; onOpen: (r: { taskId?: string; goalId?: string; memoId?: string }) => void }) {
  const state = useStore()
  const now = useNow()
  const st = useMemo(() => buildStories(state, now), [state, now])
  const you = st.rings.filter((it) => it.ring.flag === 'you').length

  // «Что движется»: поручения и дела ассистента, где что-то происходит; сначала то, что ждёт вас
  const moving = useMemo(() => {
    const open = state.tasks.filter((x) => x.status !== 'done' && (x.assigneeId || x.by === 'assistant') && x.announced !== false)
    const rank = { you: 0, stuck: 1, none: 2 } as const
    return open.map((x) => ({ task: x, ring: taskRing(x, state, now) })).sort((a, b) => rank[a.ring.flag] - rank[b.ring.flag]).slice(0, 8)
  }, [state, now])

  const mine = [st.now, ...st.mine].filter((x): x is Task => !!x)
  const sub = st.total ? `${st.total} ${plural(st.total, ['дело', 'дела', 'дел'])}${you ? ` · ${you} ${plural(you, ['ждёт', 'ждут', 'ждут'])} вас` : ''}` : 'Пока пусто'

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ paddingTop: top + 12, paddingBottom: bottom + 24 }}>
      <View style={s.top}>
        <Text style={t.h1}>Сегодня</Text>
        <Text style={s.sub}>{sub}</Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.rings}>
        <NewRing onPress={onNew} />
        {st.rings.map((it) => (
          <Ring key={it.ring.id} it={it} state={state} onPress={() => onOpen(it.ring)} />
        ))}
        {st.more > 0 && (
          <View style={s.more}><Text style={s.moreT}>+{st.more}</Text></View>
        )}
      </ScrollView>
      <View style={s.hr} />

      {mine.length > 0 && (
        <>
          <Text style={s.sec}>Ваши дела на сегодня</Text>
          {mine.map((x) => (
            <Pressable key={x.id} style={s.row} onPress={() => onOpen({ taskId: x.id })}>
              <Pressable hitSlop={10} onPress={() => state.setStatus(x.id, 'done')} style={s.ck} accessibilityLabel="Готово" />
              <Text style={s.rowT} numberOfLines={1}>{x.title}</Text>
              {!!x.due && <Text style={s.rowD}>{fmtDue(x.due, x.hasTime, now)}</Text>}
            </Pressable>
          ))}
        </>
      )}

      {moving.length > 0 && <Text style={s.sec}>Что движется</Text>}
      {moving.map(({ task, ring }) => (
        <MoveCard key={task.id} task={task} ring={ring} icon={iconOf({ ring }, state)} state={state} now={now} onOpen={() => onOpen({ taskId: task.id })} />
      ))}

      {st.total === 0 && moving.length === 0 && (
        <View style={s.empty}>
          <View style={s.emptyI}><Check size={28} color={C.ink} /></View>
          <Text style={t.h3}>Всё спокойно</Text>
          <Text style={[t.small, { textAlign: 'center', marginTop: 6 }]}>Нажмите на микрофон и скажите дело: что, кому и когда. Например: «Ахмет, подготовь отчёт к пятнице» или «Напомни купить хлеб, когда приду домой».</Text>
        </View>
      )}
    </ScrollView>
  )
}

const s = StyleSheet.create({
  top: { paddingHorizontal: 20, paddingBottom: 6 },
  sub: { fontFamily: F.regular, fontSize: 14, color: C.muted, marginTop: 2 },
  rings: { gap: 14, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 16 },
  more: { width: 76, height: 76, borderRadius: 38, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  moreT: { fontFamily: F.semibold, fontSize: 16, color: C.ink2 },
  hr: { height: 1, backgroundColor: C.line, marginHorizontal: 20 },
  sec: { fontFamily: F.regular, fontSize: 13, color: C.muted, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 11 },
  ck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.ink },
  rowT: { flex: 1, fontFamily: F.regular, fontSize: 16, color: C.ink },
  rowD: { fontFamily: F.regular, fontSize: 13, color: C.muted },
  empty: { alignItems: 'center', paddingHorizontal: 40, paddingTop: 40 },
  emptyI: { width: 64, height: 64, borderRadius: 32, backgroundColor: C.lime2, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
})
