// Общие детали интерфейса: лист снизу, кнопки, чипы, аватар, всплывающая подсказка.
import { X } from 'lucide-react-native'
import { useEffect, useState, type ReactNode } from 'react'
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { initials } from '../../../src/lib/format'
import { useStore } from '../../../src/store'
import { C, F } from '../theme'

export function Sheet({ open, onClose, children, scroll = true, full }: { open: boolean; onClose: () => void; children: ReactNode; scroll?: boolean; full?: boolean }) {
  const ins = useSafeAreaInsets()
  const kb = useKeyboard()
  // Лист сам поднимается над клавиатурой. KeyboardAvoidingView в Modal со «slide» мерил кадр во время
  // выезда и оставлял лист под клавиатурой (строка ввода нового дела не была видна).
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1 }}>
        <Pressable style={s.shade} onPress={onClose} accessibilityLabel="Закрыть" />
        <View style={[s.sheet, { bottom: kb, paddingBottom: kb ? 12 : Math.max(ins.bottom, 16) + 8, maxHeight: full ? '94%' : '90%' }, kb > 0 && { maxHeight: '88%' }, full && { height: kb ? '88%' : '94%' }]}>
          <View style={s.grab} />
          <Pressable onPress={onClose} style={s.x} hitSlop={10} accessibilityRole="button" accessibilityLabel="Закрыть лист">
            <X size={18} color={C.ink2} />
          </Pressable>
          {scroll ? <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</ScrollView> : children}
        </View>
      </View>
    </Modal>
  )
}

/** Высота клавиатуры (0, когда скрыта). */
function useKeyboard() {
  const [h, setH] = useState(0)
  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setH(e.endCoordinates.height))
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0))
    return () => { show.remove(); hide.remove() }
  }, [])
  return h
}

type BtnKind = 'line' | 'dark' | 'lime'
export function Btn({ label, onPress, kind = 'line', icon, style, big, disabled }: { label: string; onPress: () => void; kind?: BtnKind; icon?: ReactNode; style?: StyleProp<ViewStyle>; big?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={({ pressed }) => [s.btn, big && s.big, kind === 'dark' && s.dark, kind === 'lime' && s.lime, disabled && { opacity: 0.4 }, pressed && { opacity: 0.7 }, style]}
    >
      {icon}
      <Text style={[s.btnT, big && { fontSize: 17 }, kind === 'dark' && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  )
}

export function Chip({ label, on, onPress, icon }: { label: string; on?: boolean; onPress: () => void; icon?: ReactNode }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: !!on }}>
      {icon}
      <Text style={[s.chipT, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  )
}

export function Avatar({ name, size = 36, ai }: { name: string; size?: number; ai?: boolean }) {
  return (
    <View style={[s.av, { width: size, height: size, borderRadius: size / 2 }, ai && { backgroundColor: C.ink }]}>
      <Text style={[s.avT, { fontSize: size * 0.36 }, ai && { color: C.lime }]}>{ai ? 'А' : initials(name)}</Text>
    </View>
  )
}

export function Bar({ pct }: { pct: number }) {
  return (
    <View style={s.bar}>
      <View style={[s.barIn, { width: `${Math.max(0, Math.min(100, pct))}%` }]} />
    </View>
  )
}

/** Подсказка ассистента внизу экрана (toast из общего хранилища). */
export function Toast({ bottom }: { bottom: number }) {
  const toast = useStore((st) => st.ui.toast)
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => useStore.setState((st) => (st.ui.toast === toast ? { ui: { ...st.ui, toast: null } } : {})), toast.action ? 7000 : 4000)
    return () => clearTimeout(id)
  }, [toast])
  if (!toast) return null
  return (
    <View style={[s.toast, { bottom }]} pointerEvents="box-none">
      <Text style={s.toastT}>{toast.text}</Text>
      {toast.action && (
        <Pressable onPress={() => { toast.action!.run(); useStore.setState((st) => ({ ui: { ...st.ui, toast: null } })) }} hitSlop={8}>
          <Text style={s.toastA}>{toast.action.label}</Text>
        </Pressable>
      )}
    </View>
  )
}

export const s = StyleSheet.create({
  shade: { ...StyleSheet.absoluteFill, backgroundColor: C.shade },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 20, paddingTop: 10 },
  x: { position: 'absolute', top: 12, right: 14, width: 32, height: 32, borderRadius: 16, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  grab: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#DDDDE1', alignSelf: 'center', marginBottom: 30 },
  btn: { height: 42, borderRadius: 21, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: C.line, backgroundColor: '#fff' },
  big: { height: 54, borderRadius: 27 },
  dark: { backgroundColor: C.ink, borderColor: C.ink },
  lime: { backgroundColor: C.lime, borderColor: C.lime },
  btnT: { fontFamily: F.medium, fontSize: 15, color: C.ink },
  chip: { height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#fff' },
  chipOn: { backgroundColor: C.ink, borderColor: C.ink },
  chipT: { fontFamily: F.regular, fontSize: 14, color: C.ink },
  av: { backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' },
  avT: { fontFamily: F.semibold, color: C.ink2 },
  bar: { height: 4, backgroundColor: C.soft, borderRadius: 4, overflow: 'hidden' },
  barIn: { height: 4, backgroundColor: C.lime, borderRadius: 4 },
  toast: { position: 'absolute', left: 16, right: 16, backgroundColor: C.ink, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  toastT: { flex: 1, fontFamily: F.regular, fontSize: 14, lineHeight: 19, color: '#fff' },
  toastA: { fontFamily: F.semibold, fontSize: 14, color: C.lime },
})
