// Главный экран: «Сегодня», кольца (не больше 7 + «+N»), свои дела на сегодня,
// лента «В работе · Исполненные»: в работе — только где нужен ваш взгляд, на проект одна карточка.
import { Check } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { buildDone, buildPosts, doneCount } from '../../../src/core/posts'
import { buildStories } from '../../../src/core/stories'
import { buildZones } from '../../../src/core/zones'
import { firstName, fmtDue, plural } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import type { Task } from '../../../src/types'
import { C, F, t } from '../theme'
import { MoveCard } from './MoveCard'
import { MoreRing, NewRing, Ring } from './Ring'
import { useNow } from './useNow'

type Open = (r: { taskId?: string; goalId?: string; memoId?: string }) => void

export function Home({ top, bottom, onNew, onOpen }: { top: number; bottom: number; onNew: () => void; onOpen: Open }) {
  const state = useStore()
  const now = useNow()
  const [all, setAll] = useState(false)
  const [tab, setTab] = useState<'work' | 'done'>('work')
  const st = useMemo(() => buildStories(state, now), [state, now])
  const full = useMemo(() => (all && st.more ? [...st.rings, ...restOf(state, now, st.rings.map((x) => x.ring.id))] : null), [all, st, state, now])
  const posts = useMemo(() => buildPosts(state, now), [state, now])
  const doneN = useMemo(() => doneCount(state, now), [state, now])
  const you = st.rings.filter((it) => it.ring.flag === 'you').length
  const rings = full ?? st.rings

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
        {rings.map((it) => (
          <Ring key={it.ring.id} it={it} state={state} onPress={() => onOpen(it.ring)} />
        ))}
        {st.more > 0 && !full && <MoreRing n={st.more} onPress={() => setAll(true)} />}
      </ScrollView>
      <View style={s.hr} />

      {mine.length > 0 && (
        <>
          <Text style={s.sec}>Сегодня ваше</Text>
          {mine.map((x) => (
            <Pressable key={x.id} style={s.row} onPress={() => onOpen({ taskId: x.id })}>
              <Pressable hitSlop={10} onPress={() => state.setStatus(x.id, 'done')} style={s.ck} accessibilityLabel={`Готово: ${x.title}`} />
              <Text style={[s.rowT, x.priority === 1 && { fontFamily: F.semibold }]} numberOfLines={1}>{x.title}</Text>
              {!!x.due && <Text style={s.rowD}>{fmtDue(x.due, x.hasTime, now)}</Text>}
            </Pressable>
          ))}
        </>
      )}

      <View style={s.tabs} accessibilityRole="tablist">
        {([['work', 'В работе'], ['done', `Исполненные${doneN ? ` · ${doneN}` : ''}`]] as const).map(([k, l]) => (
          <Pressable key={k} onPress={() => setTab(k)} style={[s.tab, tab === k && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
            <Text style={[s.tabT, tab === k && s.tabTOn]}>{l}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'done' ? <DoneList now={now} onOpen={onOpen} /> : posts.map((p) => (
        <MoveCard key={p.id} post={p} state={state} now={now} onOpen={(id) => onOpen({ taskId: id })} onGoal={(id) => onOpen({ goalId: id })} />
      ))}

      {tab === 'work' && st.total === 0 && posts.length === 0 && (
        <View style={s.empty}>
          <View style={s.emptyI}><Check size={28} color={C.ink} /></View>
          <Text style={t.h3}>Всё спокойно</Text>
          <Text style={[t.small, { textAlign: 'center', marginTop: 6 }]}>Нажмите на микрофон и скажите дело: что, кому и когда. Например: «Ахмет, подготовь отчёт к пятнице» или «Напомни купить хлеб, когда приду домой».</Text>
        </View>
      )}
      {tab === 'work' && (st.total > 0 || posts.length > 0) && (
        <View style={s.end}>
          <Text style={t.h3}>Вы всё посмотрели</Text>
          {st.flow.count > 0 && <Text style={[t.small, { textAlign: 'center', marginTop: 4 }]}>Ещё {st.flow.count} {plural(st.flow.count, ['дело идёт', 'дела идут', 'дел идут'])} само у {st.flow.people} {plural(st.flow.people, ['человека', 'человек', 'человек'])}.</Text>}
        </View>
      )}
    </ScrollView>
  )
}

/** Кольца сверх семи — по нажатию на «+N»: остальные дела в том же порядке зон. */
function restOf(state: ReturnType<typeof useStore.getState>, now: Date, have: string[]) {
  const z = buildZones(state, now, null)
  const seen = new Set(have)
  return [...z.you, ...z.stuck, ...z.mine, ...z.flow.flatMap((g) => g.items), ...z.later].filter((it) => !seen.has(it.ring.id) && !!seen.add(it.ring.id))
}

/** «Исполненные» за неделю по дням; проект — одной строкой. Можно вернуть в работу. */
function DoneList({ now, onOpen }: { now: Date; onOpen: Open }) {
  const state = useStore()
  const days = useMemo(() => buildDone(state, now), [state, now])
  const label = { today: 'Сегодня', yesterday: 'Вчера', week: 'На неделе' }
  if (!days.length) {
    return (
      <View style={s.end}>
        <Text style={t.h3}>Пока ничего не исполнено</Text>
        <Text style={[t.small, { textAlign: 'center', marginTop: 4 }]}>Сделанные дела будут здесь, а лента останется для того, что ещё в работе.</Text>
      </View>
    )
  }
  return (
    <>
      {days.map((d) => (
        <View key={d.day} style={s.dcard}>
          <Text style={s.dh}>{label[d.day]} · {d.rows.reduce((n, r) => n + r.taskIds.length, 0)}</Text>
          {d.rows.map((r) => {
            const p = state.people.find((x) => x.id === r.personId)
            const tk = state.tasks.find((x) => x.id === r.taskIds[0])
            const marked = tk?.history?.at(-1)?.text?.startsWith('Отмечено вами')
            const who = r.goalId ? `закрыто ${r.taskIds.length} ${plural(r.taskIds.length, ['шаг', 'шага', 'шагов'])}` : r.by === 'assistant' ? 'Ассистент' : p ? `${firstName(p.name)}${marked ? ' · отмечено вами' : ''}` : 'Вы'
            return (
              <View key={r.id} style={s.drow}>
                <View style={s.dck}><Check size={13} color="#fff" strokeWidth={3} /></View>
                <Pressable style={{ flex: 1 }} onPress={() => onOpen(r.goalId ? { goalId: r.goalId } : { taskId: r.taskIds[0] })}>
                  <Text style={s.dt} numberOfLines={1}>{r.title}</Text>
                  <Text style={s.ds} numberOfLines={1}>{who} · {fmtDue(r.at, true, now)}</Text>
                </Pressable>
                {!r.goalId && <Pressable hitSlop={8} onPress={() => { state.setStatus(r.taskIds[0], 'todo'); state.say('Вернул в работу') }}><Text style={s.back}>Вернуть</Text></Pressable>}
              </View>
            )
          })}
        </View>
      ))}
    </>
  )
}

const s = StyleSheet.create({
  top: { paddingHorizontal: 20, paddingBottom: 6 },
  sub: { fontFamily: F.regular, fontSize: 14, color: C.muted, marginTop: 2 },
  rings: { gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
  hr: { height: 1, backgroundColor: C.line, marginHorizontal: 20 },
  sec: { fontFamily: F.regular, fontSize: 13, color: C.muted, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 11 },
  ck: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.ink },
  rowT: { flex: 1, fontFamily: F.regular, fontSize: 16, color: C.ink },
  rowD: { fontFamily: F.regular, fontSize: 13, color: C.muted },
  tabs: { flexDirection: 'row', marginHorizontal: 16, marginTop: 18, marginBottom: 12, padding: 3, backgroundColor: C.soft, borderRadius: 14 },
  tab: { flex: 1, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  tabT: { fontFamily: F.medium, fontSize: 14, color: C.muted },
  tabTOn: { color: C.ink, fontFamily: F.semibold },
  empty: { alignItems: 'center', paddingHorizontal: 40, paddingTop: 30 },
  emptyI: { width: 64, height: 64, borderRadius: 32, backgroundColor: C.lime2, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  end: { alignItems: 'center', paddingHorizontal: 40, paddingTop: 20, paddingBottom: 10 },
  dcard: { marginHorizontal: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 8 },
  dh: { fontFamily: F.regular, fontSize: 13, color: C.muted, paddingVertical: 8 },
  drow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  dck: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  dt: { fontFamily: F.regular, fontSize: 15, color: C.ink },
  ds: { fontFamily: F.regular, fontSize: 12, color: C.muted, marginTop: 1 },
  back: { fontFamily: F.medium, fontSize: 13, color: C.muted },
})
