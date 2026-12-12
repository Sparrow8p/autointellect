import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import type { ReferenceItem } from '../lib/api'

type Offer = {
  id: number
  name: string
  oem: string
  price: number
  condition: 'new' | 'used'
  region: string | null
  shop: string
  url: string | null
}
type Results = {
  items: Offer[]
  total: number
  vin?: { brand: string | null } | null
}
const defaults = { query: '', min: '', max: '', new: false, used: false, region: '' }
type Filters = typeof defaults
const limit = 12

function searchParams(filters: Filters) {
  const params = new URLSearchParams()
  const value = filters.query.trim()
  const code = value.replace(/[\s\-/]/g, '').toUpperCase()
  if (/^[A-Z0-9]{17}$/.test(code) && /\d/.test(code)) {
    if (/[IOQ]/.test(code)) throw new Error('В VIN не используются буквы I, O и Q.')
    params.set('vin', code)
  } else if (value && /^[A-Z0-9]+$/.test(code) && /\d/.test(code) && value.length <= 50) {
    params.set('oem', value)
  } else if (value) params.set('q', value)

  const min = filters.min.replace(/\s/g, '')
  const max = filters.max.replace(/\s/g, '')
  if ([min, max].some((price) => !/^\d*$/.test(price) || Number(price) > 10_000_000)) {
    throw new Error('Укажите целую цену от 0 до 10 000 000 ₽.')
  }
  if (min && max && Number(min) > Number(max)) throw new Error('Цена «От» не должна превышать цену «До».')
  if (min) params.set('min_price', min)
  if (max) params.set('max_price', max)
  if (filters.new !== filters.used) params.set('condition', filters.new ? 'new' : 'used')
  if (filters.region) params.set('region', filters.region)
  return params
}

function OfferCard({ item }: { item: Offer }) {
  const isNew = item.condition === 'new'
  const link = item.url && /^https?:\/\//i.test(item.url) ? item.url : null
  return <article className="part-card">
    <span className={isNew ? 'part-badge bg-sage text-forest' : 'part-badge bg-[#eef0ee] text-muted'}>{isNew ? 'Новая' : 'Б/У'}</span>
    <h2>{item.name}</h2>
    <p className="mt-2 text-[13px] text-muted">OEM: {item.oem}</p>
    <p className="part-price">{item.price.toLocaleString('ru-RU')} ₽</p>
    <p className="mb-3 text-sm text-muted">{item.region || 'Регион не указан'}</p>
    {link ? <a href={link} target="_blank" rel="noopener noreferrer" className="part-link" aria-label={'Перейти к предложению: ' + item.name}>Перейти</a>
      : <p className="text-sm text-muted">Магазин · {item.shop}</p>}
  </article>
}

export function Parts() {
  const [filters, setFilters] = useState(defaults)
  const [request, setRequest] = useState({ filters: defaults, offset: 0, delay: 0 })
  const [regions, setRegions] = useState<string[]>([])
  const [results, setResults] = useState<Results | null>(null)
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    void api<string[]>('/parts/regions', { signal }).catch(async () => {
      if (signal.aborted) return []
      const items = await api<ReferenceItem[]>('/reference/regions', { signal })
      return items.map(({ name }) => name)
    }).then((names) => {
      if (!signal.aborted && Array.isArray(names)) setRegions(names)
    }).catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = window.setTimeout(async () => {
      try {
        const params = searchParams(request.filters)
        params.set('limit', String(limit))
        params.set('offset', String(request.offset))
        const data = await api<Results>('/parts?' + params, { signal })
        if (!Array.isArray(data.items)) throw new Error('Не удалось загрузить список запчастей.')
        if (!signal.aborted) setResults(data)
      } catch (reason) {
        if (!signal.aborted) setError(errorMessage(reason))
      }
    }, request.delay)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [request])

  function search(next: Filters, offset = 0, delay = 0) {
    setFilters(next)
    setResults(null)
    setError('')
    setRequest({ filters: next, offset, delay })
  }

  function filter(change: Partial<Filters>) {
    search({ ...filters, ...change }, 0, 250)
  }

  function page(offset: number) {
    search(request.filters, offset)
    list.current?.scrollIntoView({ block: 'start' })
  }

  const locations = new Set(regions)
  if (filters.region) locations.add(filters.region)
  for (const item of results?.items ?? []) if (item.region) locations.add(item.region)

  return <>
    <p className="text-[13px] leading-4 text-muted"><Link to="/home">Главная</Link> / Поиск запчастей</p>
    <h1 className="home-title parts-title" tabIndex={-1}>Поиск запчастей</h1>
    <p className="mt-2 text-base text-muted">Найдите деталь по названию, OEM или VIN</p>
    <form className="mt-5 grid gap-5" role="search" onSubmit={(event) => { event.preventDefault(); search(filters) }}>
      <div className="parts-search">
        <div className="service-log-search">
          <Search size={20} strokeWidth={1} aria-hidden="true" />
          <input type="search" aria-label="Название детали, OEM-номер или VIN" placeholder="Название детали, OEM-номер или VIN"
            maxLength={100} value={filters.query} onChange={(event) => {
              const query = event.target.value
              if (!query) search({ ...filters, query })
              else setFilters({ ...filters, query })
            }} />
        </div>
        <button type="submit" className="primary-button">Найти</button>
      </div>
      <div className="parts-filters">
        <div className="parts-price-fields">
          <span>Цена</span>
          <input aria-label="Цена от" className="car-control" inputMode="numeric" placeholder="От" maxLength={12}
            value={filters.min} onChange={(event) => filter({ min: event.target.value })} />
          <input aria-label="Цена до" className="car-control" inputMode="numeric" placeholder="До" maxLength={12}
            value={filters.max} onChange={(event) => filter({ max: event.target.value })} />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span>Состояние</span>
          {(['new', 'used'] as const).map((kind) => <label key={kind} className="flex cursor-pointer items-center gap-2">
            <span className="relative flex">
              <input type="checkbox" className="car-checkbox" checked={filters[kind]} onChange={(event) => filter({ [kind]: event.target.checked })} />
              {filters[kind] && <Check size={14} className="pointer-events-none absolute top-[3px] left-[3px] text-white" aria-hidden="true" />}
            </span>
            {kind === 'new' ? 'Новая' : 'Б/У'}
          </label>)}
        </div>
        <label className="flex min-w-0 items-center gap-3">Регион
          <span className="car-select-wrap flex-1">
            <select className="car-control" value={filters.region} onChange={(event) => filter({ region: event.target.value })}>
              <option value="">Все регионы</option>
              {[...locations].sort((a, b) => a.localeCompare(b, 'ru')).map((name) => <option key={name}>{name}</option>)}
            </select>
            <ChevronDown size={18} strokeWidth={1} aria-hidden="true" />
          </span>
        </label>
        <button type="button" className="service-log-open" onClick={() => search({ ...defaults, query: filters.query })}>Сбросить фильтры</button>
      </div>
    </form>

    <div ref={list} className="mt-5 scroll-mt-4" aria-busy={!error && !results}>
      {error && <div role="alert" className="rounded-xl bg-white p-6 text-error">
        {error} <button type="button" className="ml-2 underline" onClick={() => search(filters, request.offset)}>Повторить</button>
      </div>}
      {!error && !results && <p role="status" className="py-8 text-center text-muted">Ищем запчасти…</p>}
      {results?.vin && <p className="mb-3 text-sm text-muted">{results.vin.brand
        ? 'По VIN определена марка ' + results.vin.brand + '. Показаны также универсальные детали. Проверьте совместимость по OEM.'
        : 'По VIN не удалось определить марку. Показаны предложения всех марок.'}</p>}
      {results && !results.items.length && <section className="parts-empty" role="status">
        <span className="service-log-empty-icon"><Search size={44} strokeWidth={0.75} aria-hidden="true" /></span>
        <h2 className="text-2xl font-semibold">Ничего не найдено</h2>
        <p className="text-muted">Попробуйте изменить запрос или сбросить фильтры</p>
        <button type="button" className="primary-button w-[300px] max-w-full" onClick={() => search(defaults)}>Сбросить фильтры</button>
      </section>}
      {results && results.items.length > 0 && <>
        <div className="parts-grid">
          {results.items.map((item) => <OfferCard key={item.id} item={item} />)}
        </div>
        {results.total > limit && <nav aria-label="Страницы предложений" className="mt-6 flex flex-wrap items-center justify-center gap-5">
          <button type="button" className="service-log-open disabled:opacity-40" disabled={!request.offset} onClick={() => page(request.offset - limit)}>Назад</button>
          <span className="text-sm text-muted">{request.offset + 1}–{request.offset + results.items.length} из {results.total}</span>
          <button type="button" className="service-log-open disabled:opacity-40" disabled={request.offset + limit >= results.total} onClick={() => page(request.offset + limit)}>Далее</button>
        </nav>}
      </>}
    </div>
  </>
}
