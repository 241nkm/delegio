// Дизайн «монохром с лаймом»: всё чёрно-белое, лайм только на дуге прогресса, «Принять/Отправить» и точке ассистента.
import { StyleSheet } from 'react-native'

export const C = {
  ink: '#0B0B0C',
  ink2: '#3A3A3E',
  muted: '#8B8B91',
  line: '#ECECEF',
  soft: '#F5F5F6',
  lime: '#C6F432',
  lime2: '#E9FBB0',
  bg: '#FFFFFF',
  dash: '#CFCFD4',
  shade: 'rgba(11,11,12,0.32)',
}

export const F = {
  regular: 'Onest_400Regular',
  medium: 'Onest_500Medium',
  semibold: 'Onest_600SemiBold',
  bold: 'Onest_700Bold',
}

export const t = StyleSheet.create({
  h1: { fontFamily: F.bold, fontSize: 28, letterSpacing: -0.4, color: C.ink },
  h2: { fontFamily: F.semibold, fontSize: 20, letterSpacing: -0.2, color: C.ink },
  h3: { fontFamily: F.semibold, fontSize: 17, color: C.ink },
  body: { fontFamily: F.regular, fontSize: 15, lineHeight: 21, color: C.ink },
  small: { fontFamily: F.regular, fontSize: 13, lineHeight: 18, color: C.muted },
  label: { fontFamily: F.regular, fontSize: 13, color: C.muted },
})
