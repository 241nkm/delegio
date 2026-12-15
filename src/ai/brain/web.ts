// Выход ассистента в интернет без своего сервера и без платы. Браузер разрешает сайту читать
// только те сервисы, которые сами это позволяют: Википедия и открытая библиотека Open Library.
// Наружу уходит только короткий поисковый запрос. Дела, имена и заметки остаются на устройстве.

export interface Source {
  title: string
  url: string
  text: string
  /** Откуда: Википедия или библиотека. */
  from: 'wiki' | 'books'
}

const TIMEOUT = 8000

async function getJson<T>(url: string): Promise<T | null> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), TIMEOUT)
  try {
    const r = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s)

/** Википедия: найти статьи по запросу и взять их вступления. lang — язык статьи. */
export async function wiki(query: string, lang = 'ru', limit = 2, chars = 900): Promise<Source[]> {
  const base = `https://${lang}.wikipedia.org/w/api.php?origin=*&format=json&formatversion=2`
  const url = `${base}&action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${limit}&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=${chars}`
  const data = await getJson<{ query?: { pages?: { title: string; extract?: string; fullurl?: string; index?: number }[] } }>(url)
  const pages = (data?.query?.pages ?? []).filter((p) => p.extract?.trim()).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  return pages.map((p) => ({ title: p.title, url: p.fullurl ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title)}`, text: clip(p.extract!.replace(/\s+/g, ' ').trim(), chars), from: 'wiki' as const }))
}

interface OLDoc { key: string; title: string; author_name?: string[]; first_publish_year?: number; subject?: string[]; first_sentence?: string[]; ebook_access?: string; ia?: string[] }

/** Open Library: найти книгу, её автора, год, темы и есть ли бесплатная электронная версия. */
export async function books(query: string, limit = 2): Promise<Source[]> {
  const fields = 'key,title,author_name,first_publish_year,subject,first_sentence,ebook_access,ia'
  const data = await getJson<{ docs?: OLDoc[] }>(`https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=${limit}&fields=${fields}`)
  return (data?.docs ?? []).map((d) => {
    const parts = [
      d.author_name?.length ? `Автор: ${d.author_name.slice(0, 2).join(', ')}` : '',
      d.first_publish_year ? `Год: ${d.first_publish_year}` : '',
      d.subject?.length ? `Темы: ${d.subject.slice(0, 6).join(', ')}` : '',
      d.first_sentence?.[0] ? `Начало: ${clip(d.first_sentence[0], 200)}` : '',
      d.ebook_access === 'public' ? 'Есть бесплатная электронная версия' : d.ebook_access === 'borrowable' ? 'Можно взять почитать в электронной библиотеке' : '',
    ].filter(Boolean)
    return { title: d.title, url: `https://openlibrary.org${d.key}`, text: parts.join('. '), from: 'books' as const }
  })
}

/** Запрос из названия дела, если модель его не придумала: убираем глаголы и служебные слова. */
export function queryOf(title: string): string {
  return title
    .replace(/[«»"“”]/g, ' ')
    .replace(/^(сделать|провести|подготовить|написать|составить|найти|прочитать|почитать|изучить|разобраться\s+с|разобрать|придумать|спланировать|посчитать)\s+/i, '')
    .replace(/^(анализ|исследование|обзор|конспект|план|список)\s+/i, '')
    .replace(/^(книг[уиа]|книжк[уи])\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Собрать источники под задачу. book — задача про книгу. Пусто, если интернета нет или ничего не нашлось. */
export async function gather(queries: string[], o: { book?: boolean } = {}): Promise<Source[]> {
  const qs = [...new Set(queries.map((q) => q.trim()).filter((q) => q.length > 2))].slice(0, 2)
  if (!qs.length || (typeof navigator !== 'undefined' && navigator.onLine === false)) return []
  const jobs: Promise<Source[]>[] = []
  if (o.book) jobs.push(books(qs[0]), wiki(qs[0], 'ru', 1, 1200))
  else for (const q of qs) jobs.push(wiki(q, 'ru', 2, 800))
  const all = (await Promise.all(jobs)).flat()
  const seen = new Set<string>()
  return all.filter((s) => (seen.has(s.url) ? false : (seen.add(s.url), true))).slice(0, 4)
}

/** Источники для подсказки модели: коротко, с номерами, чтобы она на них ссылалась. */
export function sourcesBlock(src: Source[], budget = 2600): string {
  let left = budget
  const out: string[] = []
  src.forEach((s, i) => {
    if (left < 200) return
    const body = clip(s.text, Math.min(left - 60, 1000))
    left -= body.length + 60
    out.push(`[${i + 1}] ${s.title}: ${body}`)
  })
  return out.join('\n')
}
