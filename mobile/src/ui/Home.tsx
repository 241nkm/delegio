// Главный экран, как на сайте: шапка «Сегодня» с маркером ассистента, кольца (не больше 7 + «+N»),
// «Решить сейчас», «Не упустить», свои дела на сегодня, «Идёт само» одной строкой, «Исполнено за неделю».
import { Check, ChevronDown } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { attention, nextUp, summary } from '../../../src/core/attention'
import { buildDone, doneCount } from '../../../src/core/posts'
import { buildStories } from '../../../src/core/stories'
import { buildZones } from '../../../src/core/zones'
import { firstName, fmtDue, plural } from '../../../src/lib/format'
import { allKeys, useCloud } from '../../../src/ai/brain/cloud'
import { useStore } from '../../../src/store'
import type { Task } from '../../../src/types'
import { C, F, t } from '../theme'
import { AutoRow, FocusCard, HeaderSummary, QueueRow, TimeRow, st as fs } from './focus'
import { MoreRing, NewRing, Ring } from './Ring'
import { useNow } from './useNow'

type Open = (r: { taskId?: string; goalId?: string; memoId?: string }) => void

export function Home({ top, bottom, onNew, onOpen, onPowers }: { top: number; bottom: number; onNew: () => void; onOpen: Open; onPowers?: () => void }) {
  const state = useStore()
  const noAi = allKeys(useCloud()).length === 0
  const now = useNow()
  const [all, setAll] = useState(false)
  const [doneOpen, setDoneOpen] = useState(false)
  const [moreMine, setMoreMine] = useState(false)
  const st = useMemo(() => buildStories(state, now), [state, now])
  const full = useMemo(() => (all && st.more ? [...st.rings, ...restOf(state, now, st.rings.map((x) => x.ring.id))] : null), [all, st, state, now])
  const att = useMemo(() => attention(state, now), [state, now])
  const sum = summary(att.decide, nextUp(state, now), now)
  const doneN = useMemo(() => doneCount(state, now), [state, now])
  const rings = full ?? st.rings
  // Пример с первого экрана: люди из примера (Дина Сафина, @dina). Выход — сразу на главном
  const demo = state.people.some((p) => p.name === 'Дина Сафина' && p.contact === '@dina')

  const mineAll = [st.now, ...st.mine].filter((x): x is Task => !!x)
  const mine = moreMine ? mineAll : mineAll.slice(0, 3)
  const empty = !st.total && !mineAll.length && !att.decide.length && !att.watch.length

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ paddingTop: top + 12, paddingBottom: bottom + 24 }}>
      {demo && (
        <View style={s.demo}>
          <Text style={s.demoT}>Это пример с выдуманными делами</Text>
          <Pressable style={s.demoB} onPress={() => { state.clearAll(); state.say('Пример убран. Скажите первое дело') }} accessibilityRole="button">
            <Text style={s.demoBT}>Начать своё</Text>
          </Pressable>
        </View>
      )}
      {!demo && noAi && onPowers && (
        <Pressable style={s.demo} onPress={onPowers} accessibilityRole="button">
          <Text style={s.demoT}>Откройте первую силу ассистента: с ИИ он понимает любые фразы и сам строит планы</Text>
          <View style={s.demoB}><Text style={s.demoBT}>Открыть</Text></View>
        </Pressable>
      )}
      <HeaderSummary decide={att.decide} summary={sum} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.rings}>
        <NewRing onPress={onNew} />
        {rings.map((it) => (
          <Ring key={it.ring.id} it={it} state={state} onPress={() => onOpen(it.ring)} />
        ))}
        {st.more > 0 && !full && <MoreRing n={st.more} onPress={() => setAll(true)} />}
      </ScrollView>
      <View style={s.hr} />

      {att.decide.length > 0 && (
        <>
          <Text style={fs.sec}>Решить сейчас{att.decide.length > 1 ? ` · 1 из ${att.decide.length}` : ''}</Text>
          <FocusCard key={att.decide[0].id} a={att.decide[0]} open={onOpen} />
          {att.decide.slice(1, 6).map((a, i) => <QueueRow key={a.id} a={a} marked={i === 0} s={state} open={onOpen} />)}
        </>
      )}

      {att.watch.length > 0 && (
        <>
          <Text style={fs.sec}>Не упустить · {att.watch.length}</Text>
          {att.watch.slice(0, 5).map((a) => <TimeRow key={a.id} a={a} open={onOpen} />)}
        </>
      )}

      {mineAll.length > 0 && (
        <>
          <Text style={fs.sec}>Сегодня ваше</Text>
          {mine.map((x) => (
            <Pressable key={x.id} style={s.row} onPress={() => onOpen({ taskId: x.id })}>
              <Pressable hitSlop={10} onPress={() => { state.setStatus(x.id, 'done'); state.say(`Готово: ${x.title}`) }} style={s.ck} accessibilityLabel={`Готово: ${x.title}`} />
              <Text style={[s.rowT, x.priority === 1 && { fontFamily: F.semibold }]} numberOfLines={1}>{x.title}</Text>
              {!!x.due && <Text style={s.rowD}>{fmtDue(x.due, x.hasTime, now)}</Text>}
            </Pressable>
          ))}
          {mineAll.length > 3 && <Pressable onPress={() => setMoreMine((v) => !v)} style={{ paddingHorizontal: 20, paddingVertical: 8 }}><Text style={s.back}>{moreMine ? 'Свернуть' : `Ещё ${mineAll.length - 3}`}</Text></Pressable>}
        </>
      )}

      <AutoRow items={att.auto} s={state} open={onOpen} />

      {doneN > 0 && (
        <Pressable style={s.donerow} onPress={() => setDoneOpen((v) => !v)} accessibilityState={{ expanded: doneOpen }}>
          <Text style={s.doneT}>Исполнено за неделю · {doneN}</Text>
          <ChevronDown size={18} color={C.muted} style={{ transform: [{ rotate: doneOpen ? '180deg' : '-90deg' }] }} />
        </Pressable>
      )}
      {doneOpen && <DoneList now={now} onOpen={onOpen} />}

      {empty ? (
        <View style={s.empty}>
          <View style={s.emptyI}><Check size={28} color={C.ink} /></View>
          <Text style={t.h3}>Скажите первое дело</Text>
          <Text style={[t.small, { textAlign: 'center', marginTop: 6 }]}>Нажмите на микрофон и скажите дело: что, кому и когда. Можно всё сразу, одной длинной фразой: ассистент разложит на отдельные дела.</Text>
        </View>
      ) : (
        <View style={s.end}><Text style={t.small}>Вы всё посмотрели</Text></View>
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
  demo: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 8, padding: 12, paddingLeft: 16, borderRadius: 16, backgroundColor: C.ink },
  demoT: { flex: 1, fontFamily: F.medium, fontSize: 14, color: '#fff' },
  demoB: { backgroundColor: C.lime, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 },
  demoBT: { fontFamily: F.semibold, fontSize: 14, color: C.ink },
  donerow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginTop: 8, paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.line },
  doneT: { flex: 1, fontFamily: F.medium, fontSize: 15, color: C.ink2 },
})
