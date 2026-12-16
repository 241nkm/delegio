// Колесо времени напоминания: день · час · минуты, прокрутка с защёлкой, как будильник в телефоне.
// Значение приходит снаружи (из фразы или предложенное), поворот колеса сообщает новое время. Как src/ui/TimeWheel.tsx на сайте.
import { useEffect, useMemo, useRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { C, F } from '../theme'

const ROW = 36
const DAYS = 31
const dayStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

function dayLabel(i: number, base = new Date()): string {
  if (i === 0) return 'Сегодня'
  if (i === 1) return 'Завтра'
  const d = dayStart(base); d.setDate(d.getDate() + i)
  return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`
}

function Col({ items, index, onPick, label, width }: { items: string[]; index: number; onPick: (i: number) => void; label: string; width: number }) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const own = useRef(false)
  // Значение поменялось снаружи: ставим колесо без анимации, не вызывая onPick
  useEffect(() => {
    if (own.current) { own.current = false; return }
    ref.current?.scrollTo({ y: index * ROW, animated: false })
  }, [index])
  const end = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.y / ROW)))
    if (i !== index) { own.current = true; onPick(i) }
  }
  return (
    <ScrollView ref={ref} style={{ width, height: ROW * 5 }} showsVerticalScrollIndicator={false} snapToInterval={ROW} decelerationRate="fast"
      onMomentumScrollEnd={end} onScrollEndDrag={(e) => { if (!e.nativeEvent.velocity || Math.abs(e.nativeEvent.velocity.y) < 0.05) end(e) }}
      contentContainerStyle={{ paddingVertical: ROW * 2 }} accessibilityLabel={label}
      onLayout={() => ref.current?.scrollTo({ y: index * ROW, animated: false })}>
      {items.map((x, i) => (
        <Pressable key={x + i} style={st.it} onPress={() => onPick(i)} accessibilityRole="button" accessibilityState={{ selected: i === index }}>
          <Text style={[st.itT, i === index && st.itOn]} numberOfLines={1}>{x}</Text>
        </Pressable>
      ))}
    </ScrollView>
  )
}

/** Колесо: день (сегодня … +30), час, минуты шагом 5. */
export function TimeWheel({ value, onChange, now = new Date() }: { value: Date; onChange: (d: Date) => void; now?: Date }) {
  const base = dayStart(now)
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => dayLabel(i, now)), [base.getTime()]) // eslint-disable-line react-hooks/exhaustive-deps
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), [])
  const mins = useMemo(() => Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0')), [])
  const di = Math.max(0, Math.min(DAYS - 1, Math.round((dayStart(value).getTime() - base.getTime()) / 864e5)))
  const hi = value.getHours()
  const mi = Math.min(11, Math.round(value.getMinutes() / 5))
  const make = (d: number, h: number, m: number) => { const x = new Date(base); x.setDate(x.getDate() + d); x.setHours(h, m * 5, 0, 0); return x }
  return (
    <View style={st.wrap} accessibilityLabel="Когда напомнить">
      <View style={st.band} pointerEvents="none" />
      <Col label="День" items={days} index={di} width={150} onPick={(i) => onChange(make(i, hi, mi))} />
      <Col label="Час" items={hours} index={hi} width={56} onPick={(i) => onChange(make(di, i, mi))} />
      <Text style={st.sep}>:</Text>
      <Col label="Минуты" items={mins} index={mi} width={56} onPick={(i) => onChange(make(di, hi, i))} />
    </View>
  )
}

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 12, borderRadius: 18, backgroundColor: C.soft, overflow: 'hidden' },
  band: { position: 'absolute', left: 10, right: 10, top: ROW * 2, height: ROW, borderRadius: 12, backgroundColor: '#fff' },
  it: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  itT: { fontFamily: F.regular, fontSize: 17, color: '#A0A0A6' },
  itOn: { fontFamily: F.semibold, color: C.ink },
  sep: { fontFamily: F.semibold, fontSize: 18, color: C.ink },
})
