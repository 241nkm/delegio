// Значок вкладки «Дела»: кольцо с заполненной дугой.
export function RingsIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" opacity=".35" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  )
}
