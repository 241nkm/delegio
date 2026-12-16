// Значки дел: те же ключи, что в веб-версии (STORY_ICONS / ICON_KEYS), тонкой чёрной линией.
import {
  BookOpen, Briefcase, CalendarClock, Car, Clapperboard, Dumbbell, Factory, FileText, Flag, Gift, GraduationCap, HeartPulse,
  Home, Laptop, ListTodo, Music, Paintbrush, Phone, Plane, Presentation, ShoppingCart, Store, Users, UtensilsCrossed, Wallet,
  type LucideIcon,
} from 'lucide-react-native'
import { C } from '../theme'

export const ICONS: Record<string, LucideIcon> = {
  work: Briefcase, home: Home, doc: FileText, cart: ShoppingCart, book: BookOpen, car: Car, money: Wallet, phone: Phone,
  food: UtensilsCrossed, task: ListTodo, health: HeartPulse, trip: Plane, gift: Gift, slides: Presentation, store: Store,
  flag: Flag, people: Users, date: CalendarClock, film: Clapperboard, paint: Paintbrush, sport: Dumbbell, study: GraduationCap,
  factory: Factory, tech: Laptop, music: Music,
}

export function TaskIcon({ name, size = 30, color = C.ink }: { name: string; size?: number; color?: string }) {
  const I = ICONS[name] ?? ListTodo
  return <I size={size} color={color} strokeWidth={1.6} />
}
