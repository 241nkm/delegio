import { useEffect, useState } from 'react'

/** Текущее время, обновляется раз в минуту: кольца и сроки пересчитываются сами. */
export function useNow(ms = 60_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}
