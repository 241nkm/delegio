// Первое знакомство (макет v6, выбран 17.12): живая сцена «вы говорите → ассистент раскладывает,
// поручает, проверяет и часть делает сам». Поля имени на первом экране нет: имя ассистент спрашивает
// первым вопросом после «Нажмите и скажите», затем сразу открывается запись голоса.
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { useStore } from '../../../src/store'
import { askPermission } from '../reminders'
import { C, F } from '../theme'

const LIME = '#D4FF3A'
const LOOP = 10000

/** Кусок 10-секундного круга: от a до b секунд значение идёт 0→1, держится до hide и гаснет к 9,6 с. */
const win = (v: Animated.Value, a: number, b: number, hide = 9.2) =>
  v.interpolate({ inputRange: [0, a, b, hide, 9.6, 10], outputRange: [0, 0, 1, 1, 0, 0], extrapolate: 'clamp' })
/** Включается от a до b и гаснет от c до d (скелетон «думаю»). */
const pulse = (v: Animated.Value, a: number, b: number, c: number, d: number) =>
  v.interpolate({ inputRange: [0, a, b, c, d, 10], outputRange: [0, 0, 1, 1, 0, 0], extrapolate: 'clamp' })

const Check = ({ s = 15 }: { s?: number }) => <Svg width={s} height={s} viewBox="0 0 24 24"><Path d="M5 12.5l4.5 4.5L19 7.5" stroke={C.ink} strokeWidth={2.8} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Svg>
const Spark = ({ s = 12 }: { s?: number }) => <Svg width={s} height={s} viewBox="0 0 24 24"><Path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" fill={C.ink} /></Svg>
const Arrow = () => <Svg width={11} height={11} viewBox="0 0 24 24"><Path d="M5 12h13M13 6l6 6-6 6" stroke={C.ink} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Svg>
const Clock = () => <Svg width={11} height={11} viewBox="0 0 24 24"><Circle cx={12} cy={12} r={8} stroke={C.ink} strokeWidth={2.6} fill="none" /><Path d="M12 8v4.5l3 2" stroke={C.ink} strokeWidth={2.6} fill="none" strokeLinecap="round" /></Svg>
const Mic = ({ c = C.ink, s = 20 }: { c?: string; s?: number }) => (
  <Svg width={s} height={s} viewBox="0 0 24 24"><Rect x={9} y={3} width={6} height={11} rx={3} stroke={c} strokeWidth={2.2} fill="none" /><Path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke={c} strokeWidth={2.2} fill="none" strokeLinecap="round" /></Svg>
)

const SAID = 'Так… страховка на машину кончается в марте, Олег пусть отчёт к среде сдаст, и в субботу гости, человек шесть…'.split(' ')

/** Подсветка маркером того, что ассистент сделал сам. */
const Hl = ({ children }: { children: string }) => <Text style={st.hl}>{children}</Text>

function Scene({ v }: { v: Animated.Value }) {
  const bubble = v.interpolate({ inputRange: [0, 0.4, 3, 3.5, 10], outputRange: [0, 1, 1, 0, 0], extrapolate: 'clamp' })
  const card = (a: number) => ({ opacity: win(v, a, a + 0.5), transform: [{ translateY: win(v, a, a + 0.5).interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] })
  const tick = (a: number) => ({ opacity: win(v, a, a + 0.25), transform: [{ scale: win(v, a, a + 0.25).interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] })
  const Row = ({ at, kind, icon, children }: { at: number; kind: 'me' | 'to'; icon: React.ReactNode; children: React.ReactNode }) => (
    <View style={st.step}>
      <Animated.View style={[st.skel, { left: 28, top: 10, opacity: pulse(v, 4.1, 4.3, at - 0.1, at + 0.1) }]} />
      <View style={st.dotRing}><Animated.View style={[st.dot, kind === 'to' && st.dotTo, tick(at)]}>{icon}</Animated.View></View>
      <Animated.Text numberOfLines={1} style={[st.stepT, { opacity: win(v, at, at + 0.3) }]}>{children}</Animated.Text>
    </View>
  )
  return (
    <View style={st.stage} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[st.bubble, { opacity: bubble }]}>
        <View style={st.micDot}><Mic c={LIME} s={17} /></View>
        <Text style={st.said}>
          {SAID.map((w, i) => {
            const a = 0.6 + i * (2.2 / SAID.length)
            return <Animated.Text key={i} style={{ opacity: v.interpolate({ inputRange: [0, a, a + 0.12, 10], outputRange: [0, 0, 1, 1], extrapolate: 'clamp' }) }}>{w} </Animated.Text>
          })}
        </Text>
      </Animated.View>

      <Animated.View style={[st.card, { top: 0 }, card(3.2)]}>
        <View style={st.chk}><Animated.View style={[st.chkIn, tick(4.5)]}><Check /></Animated.View></View>
        <Text style={st.ttl} numberOfLines={1}>Страховка машины до 3 марта</Text>
        <Animated.Text numberOfLines={1} style={[st.res, { opacity: win(v, 4.5, 4.8) }]}><Hl>Нашёл полис</Hl> на 4 200 ₽ дешевле</Animated.Text>
      </Animated.View>
      <Animated.View style={[st.card, { top: 84 }, card(3.45)]}>
        <View style={st.chk}><Animated.View style={[st.chkIn, tick(5.0)]}><Check /></Animated.View></View>
        <Text style={st.ttl} numberOfLines={1}>Отчёт от Олега к среде</Text>
        <Animated.Text numberOfLines={1} style={[st.res, { opacity: win(v, 5.0, 5.3) }]}>Поручил · во вторник проверю ход</Animated.Text>
      </Animated.View>
      <Animated.View style={[st.card, st.star, card(3.7)]}>
        <View style={st.chk}><Animated.View style={[st.chkIn, tick(7.3)]}><Check /></Animated.View></View>
        <Text style={st.ttl} numberOfLines={1}>Гости в субботу, 6 человек</Text>
        <View style={{ marginTop: 6 }}>
          <Row at={5.5} kind="me" icon={<Spark />}><Hl>Составил меню</Hl> на 6 человек</Row>
          <Row at={6.0} kind="me" icon={<Spark />}><Hl>Собрал список покупок</Hl></Row>
          <Row at={6.5} kind="to" icon={<Arrow />}>Покупки поручил Саше</Row>
          <Row at={7.0} kind="to" icon={<Clock />}>В пятницу проверю у Саши</Row>
        </View>
      </Animated.View>
      <Animated.View style={[st.done, { opacity: win(v, 7.7, 8.0), transform: [{ scale: win(v, 7.7, 8.0).interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] }]}>
        <Spark s={16} /><Text style={st.doneT}>Половину я уже сделал</Text>
      </Animated.View>
    </View>
  )
}

export function Onboarding({ top, bottom, onDone }: { top: number; bottom: number; onDone: (next: 'voice' | 'text' | 'login') => void }) {
  const [step, setStep] = useState<'hello' | 'name'>('hello')
  const [name, setName] = useState('')
  const v = useRef(new Animated.Value(0)).current
  const { height, width } = useWindowDimensions()
  // Низкий экран (iPhone SE): сцену чуть уменьшаем, чтобы кнопка была видна без прокрутки
  const k = height < 700 ? 0.76 : height < 780 ? 0.88 : 1

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { v.setValue(8.5); return }
      loop = Animated.loop(Animated.timing(v, { toValue: 10, duration: LOOP, easing: Easing.linear, useNativeDriver: false }))
      loop.start()
    })
    return () => loop?.stop()
  }, [v])

  const finish = async (next: 'voice' | 'text' | 'login') => {
    const s = useStore.getState()
    s.clearAll()
    s.setSettings({ userName: name.trim(), onboarded: true })
    const ok = await askPermission().catch(() => false)
    useStore.getState().setSettings({ notify: ok })
    onDone(next)
  }

  if (step === 'name') {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[st.wrap, { paddingTop: top, paddingBottom: bottom + 16 }]}>
        <View style={st.top}><Pressable onPress={() => setStep('hello')} hitSlop={10}><Text style={st.login}>Назад</Text></Pressable></View>
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24, gap: 18 }}>
          <View style={st.q}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}><Spark s={12} /><Text style={st.qWho}>Ассистент</Text></View>
            <Text style={st.qT}>Приятно познакомиться! Как к вам обращаться?</Text>
          </View>
          <TextInput autoFocus value={name} onChangeText={setName} placeholder="Ваше имя" placeholderTextColor={C.muted} style={st.in} autoComplete="given-name" returnKeyType="go" onSubmitEditing={() => void finish('voice')} />
          <BigBtn label={name.trim() ? 'Дальше — рассказать о делах' : 'Рассказать о делах'} onPress={() => void finish('voice')} />
          <Pressable onPress={() => void finish('text')} style={{ alignSelf: 'center', padding: 10 }}><Text style={st.skip}>Лучше напишу текстом</Text></Pressable>
        </View>
      </KeyboardAvoidingView>
    )
  }

  return (
    <View style={[st.wrap, { paddingTop: top, paddingBottom: bottom + 12 }]}>
      <View style={st.top}><Pressable onPress={() => void finish('login')} hitSlop={10}><Text style={st.login}>Войти</Text></Pressable></View>
      <View style={{ height: 392 * k + 4, alignItems: 'center' }}>
        <View style={{ width: Math.min(width - 40, 360), height: 392, transform: [{ scale: k }], transformOrigin: 'top' }}>
          <Scene v={v} />
        </View>
      </View>
      <View style={{ paddingHorizontal: 24, paddingTop: k < 1 ? 6 : 18, flex: 1 }}>
        <Text style={[st.h1, k < 0.8 && { fontSize: 30, lineHeight: 34 }]}>Помнить о делах —{'\n'}теперь моя забота</Text>
        <Text style={st.sub}>Просто скажите вслух, а я:</Text>
        {['разложу всё по полочкам', 'вовремя напомню', 'часть сделаю за вас'].map((x) => (
          <View key={x} style={st.li}><View style={st.liDot} /><Text style={st.liT}>{x}</Text></View>
        ))}
      </View>
      <View style={{ paddingHorizontal: 20 }}>
        <BigBtn label="Нажмите и скажите" onPress={() => setStep('name')} />
      </View>
    </View>
  )
}

function BigBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [st.btn, pressed && { transform: [{ scale: 0.98 }] }]}>
      <View style={st.btnMic}><Mic /></View>
      <Text style={st.btnT}>{label}</Text>
    </Pressable>
  )
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg },
  top: { height: 48, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 22 },
  login: { fontFamily: F.medium, fontSize: 17, color: C.ink2 },
  stage: { flex: 1 },
  bubble: { position: 'absolute', left: 0, right: 0, top: 74, minHeight: 206, backgroundColor: C.soft, borderRadius: 26, padding: 20 },
  micDot: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  said: { fontFamily: F.regular, fontSize: 21, lineHeight: 29, color: C.ink },
  card: { position: 'absolute', left: 0, right: 0, height: 76, borderWidth: 1, borderColor: C.line, borderRadius: 20, backgroundColor: '#fff', paddingTop: 12, paddingLeft: 58, paddingRight: 10 },
  star: { top: 168, height: 170, borderWidth: 1.5, borderColor: '#CFCFD6', shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
  chk: { position: 'absolute', left: 16, top: 12, width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: '#CFCFD4' },
  chkIn: { position: 'absolute', left: -1.5, top: -1.5, width: 28, height: 28, borderRadius: 14, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  ttl: { fontFamily: F.semibold, fontSize: 17, lineHeight: 24, letterSpacing: -0.3, color: C.ink },
  res: { fontFamily: F.regular, fontSize: 15, lineHeight: 22, marginTop: 4, color: C.ink2 },
  hl: { fontFamily: F.semibold, color: C.ink, backgroundColor: LIME },
  step: { height: 28, paddingLeft: 28, justifyContent: 'center' },
  skel: { position: 'absolute', height: 8, borderRadius: 4, width: '60%', backgroundColor: '#E8E8EC' },
  dotRing: { position: 'absolute', left: 0, top: 5, width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: '#D6D6DB' },
  dot: { position: 'absolute', left: -1.5, top: -1.5, width: 18, height: 18, borderRadius: 9, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  dotTo: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: C.ink },
  stepT: { fontFamily: F.regular, fontSize: 15, color: C.ink2 },
  done: { position: 'absolute', top: 348, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: LIME, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999 },
  doneT: { fontFamily: F.bold, fontSize: 18, color: C.ink },
  h1: { fontFamily: F.bold, fontSize: 34, lineHeight: 39, letterSpacing: -1, color: C.ink },
  sub: { fontFamily: F.regular, fontSize: 18, lineHeight: 26, color: C.ink2, marginTop: 10 },
  li: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 29 },
  liDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.lime, borderWidth: 1.5, borderColor: C.ink },
  liT: { fontFamily: F.regular, fontSize: 18, color: C.ink },
  btn: { height: 64, borderRadius: 22, backgroundColor: C.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  btnMic: { width: 40, height: 40, borderRadius: 20, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' },
  btnT: { fontFamily: F.semibold, fontSize: 19, color: '#fff', letterSpacing: -0.3 },
  q: { backgroundColor: C.soft, borderRadius: 22, borderBottomLeftRadius: 6, padding: 16, alignSelf: 'flex-start', maxWidth: '92%' },
  qWho: { fontFamily: F.semibold, fontSize: 13, color: C.muted },
  qT: { fontFamily: F.regular, fontSize: 20, lineHeight: 28, color: C.ink },
  in: { height: 58, borderRadius: 18, borderWidth: 1.5, borderColor: '#CFCFD6', paddingHorizontal: 18, fontFamily: F.regular, fontSize: 19, color: C.ink },
  skip: { fontFamily: F.regular, fontSize: 16, color: C.muted },
})
