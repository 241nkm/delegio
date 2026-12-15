// Выход ассистента в интернет без своего сервера и без платы. Браузер разрешает сайту читать
// только те сервисы, которые сами это позволяют: Википедия и открытая библиотека Open Library.
// Наружу уходит только короткий поисковый запрос. Дела, имена и заметки остаются на устройстве.

export interface Source {
  title: string
  url: string
  text: string
  /** Откуда: Википедия или библиотека. */
  from: 'wiki' | 'books' | 'science'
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

// ───── Для статей в ленте: подробнее, с фото и научными работами ─────

export interface Photo {
  url: string
  /** Автор и лицензия, как требует Wikimedia Commons: «Фото: Иван Петров, CC BY-SA 4.0». */
  credit: string
  /** Страница файла: там всё о снимке и авторе. */
  page: string
}

export interface WikiPage extends Source {
  /** Имя файла главной картинки статьи, если есть. */
  image?: string
}

/** Статья Википедии по запросу: длинный текст и имя главной картинки. */
export async function wikiPage(query: string, lang = 'ru', chars = 3000): Promise<WikiPage | null> {
  const base = `https://${lang}.wikipedia.org/w/api.php?origin=*&format=json&formatversion=2`
  const url = `${base}&action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=1&prop=extracts|info|pageimages&inprop=url&explaintext=1&exsectionformat=plain&exchars=${chars}&piprop=name`
  const data = await getJson<{ query?: { pages?: { title: string; extract?: string; fullurl?: string; pageimage?: string }[] } }>(url)
  const p = data?.query?.pages?.find((x) => x.extract?.trim())
  if (!p) return null
  const text = p.extract!.replace(/\n{2,}/g, '\n').replace(/[ \t]+/g, ' ').trim()
  return { title: p.title, url: p.fullurl ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title)}`, text: clip(text, chars), from: 'wiki', image: p.pageimage }
}

const strip = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

/**
 * Фото с Wikimedia Commons с автором и лицензией. Картинки, которых нет на Commons (например,
 * «добросовестное использование» в русской Википедии), не берём: показать их честно нельзя.
 */
export async function commonsPhoto(file: string, width = 800): Promise<Photo | null> {
  const t = `File:${file.replace(/^(File|Файл):/i, '')}`
  const url = `https://commons.wikimedia.org/w/api.php?origin=*&format=json&formatversion=2&action=query&titles=${encodeURIComponent(t)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=${width}`
  type Meta = Record<string, { value?: string } | undefined>
  const data = await getJson<{ query?: { pages?: { missing?: boolean; imageinfo?: { thumburl?: string; url?: string; descriptionurl?: string; extmetadata?: Meta }[] }[] } }>(url)
  const info = data?.query?.pages?.[0]?.imageinfo?.[0]
  if (!info || data?.query?.pages?.[0]?.missing) return null
  const m = info.extmetadata ?? {}
  const author = strip(m.Artist?.value ?? '').slice(0, 60)
  const lic = strip(m.LicenseShortName?.value ?? '')
  if (!lic) return null
  const src = info.thumburl ?? info.url
  if (!src) return null
  return { url: src, credit: ['Фото', [author, lic].filter(Boolean).join(', ')].join(': '), page: info.descriptionurl ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(t)}` }
}

interface OAWork { id: string; title?: string; publication_year?: number; doi?: string; cited_by_count?: number; abstract_inverted_index?: Record<string, number[]> }

/** Аннотация в OpenAlex хранится как «слово → позиции»: собираем обратно в текст. */
export function abstractOf(inv?: Record<string, number[]>): string {
  if (!inv) return ''
  const words: string[] = []
  for (const [w, at] of Object.entries(inv)) for (const i of at) words[i] = w
  return words.filter(Boolean).join(' ')
}

/** OpenAlex: открытая база научных работ. Берём самые цитируемые свежие исследования с аннотацией. */
export async function science(query: string, limit = 2): Promise<Source[]> {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&filter=has_abstract:true,publication_year:>2004&sort=relevance_score:desc&per_page=${limit}&select=id,title,publication_year,doi,cited_by_count,abstract_inverted_index`
  const data = await getJson<{ results?: OAWork[] }>(url)
  return (data?.results ?? []).filter((w) => w.title).map((w) => ({
    title: `${w.title}${w.publication_year ? ` (${w.publication_year})` : ''}`,
    url: w.doi ?? w.id,
    text: clip(abstractOf(w.abstract_inverted_index), 900),
    from: 'science' as const,
  })).filter((s) => s.text.length > 80)
}
