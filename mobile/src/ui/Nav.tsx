// Нижняя панель: Дела · Люди · большой микрофон · К отправке · Я.
import { Home as HomeIcon, Mic, Send, Users } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { C, F } from '../theme'

export type Tab = 'home' | 'people' | 'outbox' | 'me'

export function Nav({ tab, onTab, onMic, onNew, bottom, outbox, initial }: { tab: Tab; onTab: (t: Tab) => void; onMic: () => void; onNew: () => void; bottom: number; outbox: number; initial: string }) {
  const item = (id: Tab, icon: React.ReactNode, label: string, badge?: number) => (
    <Pressable onPress={() => onTab(id)} style={st.item} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} accessibilityLabel={label} hitSlop={6}>
      {icon}
      {!!badge && <View style={st.badge}><Text style={st.badgeT}>{badge}</Text></View>}
      <View style={[st.dot, tab === id && { backgroundColor: C.ink }]} />
    </Pressable>
  )
  const col = (id: Tab) => (tab === id ? C.ink : C.muted)
  return (
    <View style={[st.nav, { bottom: Math.max(bottom, 12) + 4 }]}>
      {item('home', <HomeIcon size={24} color={col('home')} strokeWidth={1.8} />, 'Дела')}
      {item('people', <Users size={24} color={col('people')} strokeWidth={1.8} />, 'Люди')}
      <Pressable onPress={onMic} onLongPress={onNew} style={st.mic} accessibilityLabel="Сказать дело голосом" accessibilityHint="Долгое нажатие — набрать текстом">
        <Mic size={26} color={C.lime} strokeWidth={2} />
      </Pressable>
      {item('outbox', <Send size={23} color={col('outbox')} strokeWidth={1.8} />, 'К отправке', outbox)}
      <Pressable onPress={() => onTab('me')} style={st.item} accessibilityLabel="Я" hitSlop={6}>
        <View style={[st.me, tab === 'me' && { borderColor: C.ink, borderWidth: 1.5 }]}><Text style={st.meT}>{initial}</Text></View>
        <View style={[st.dot, tab === 'me' && { backgroundColor: C.ink }]} />
      </Pressable>
    </View>
  )
}

const st = StyleSheet.create({
  nav: {
    position: 'absolute', left: 16, right: 16, height: 66, borderRadius: 33, backgroundColor: '#fff', borderWidth: 1, borderColor: C.line,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around',
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 8,
  },
  item: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, marginTop: 4, backgroundColor: 'transparent' },
  mic: { width: 54, height: 54, borderRadius: 27, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeT: { fontFamily: F.semibold, fontSize: 11, color: C.ink },
  me: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  meT: { fontFamily: F.semibold, fontSize: 13, color: C.ink2 },
})
