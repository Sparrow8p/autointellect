import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ExternalLink, Search } from 'lucide-react'
import { api, errorMessage } from '../lib/api'
import type { ApiCar, ReferenceItem } from '../lib/api'

type Offer = {
  id: number
  name: string
  oem: string
  manufacturer: string | null
  price: number
  condition: 'new' | 'used'
  region: string | null
  shop: string
  url: string | null
}
type Results = {
  items: Offer[]
  source_url: string | null
  source_total: number
  vin?: { brand: string | null } | null
}
const emptySearch = { query: '', brand: '', model: '', car: '' }
const defaults = { min: '', max: '', new: false, used: false, region: '', sort: '' }
const limit = 12

function searchParams({ query, brand, model }: typeof emptySearch) {
  const params = new URLSearchParams({ limit: '100', sort: 'relevance' })
  const value = query.trim()
  const code = value.replace(/[\s./-]/g, '').toUpperCase()
  if (/^[A-Z0-9]{17}$/.test(code) && /\d/.test(code) && !/\s/.test(value)) {
    if (/[IOQ]/.test(code)) throw new Error('В VIN не используются буквы I, O и Q.')
    params.set('vin', code)
  } else if (/^[A-Z0-9]+$/.test(code) && /\d.*\d.*\d/.test(code) && value.length <= 50 &&
    (!/\s/.test(value) || /^[\d\s./-]+$/.test(value))) {
    params.set('oem', value)
  } else if (value) params.set('q', value)
  if (brand.trim()) params.set('brand', brand.trim())
  if (model.trim()) params.set('model', model.trim())
  if (!value && !brand.trim() && !model.trim()) throw new Error('Укажите деталь или автомобиль.')
  return params
}

function priceError(min: string, max: string) {
  if ([min, max].some((price) => !/^\d*$/.test(price) || Number(price) > 10_000_000)) {
    return 'Укажите целую цену от 0 до 10 000 000 ₽.'
  }
  if (min && max && Number(min) > Number(max)) return 'Цена «От» не должна превышать цену «До».'
  return ''
}

function OfferCard({ item }: { item: Offer }) {
  const isNew = item.condition === 'new'
  const link = item.url && /^https?:\/\//i.test(item.url) ? item.url : null
  return <article className="part-card">
    <span className={isNew ? 'part-badge bg-sage text-forest' : 'part-badge bg-[#e8ece8] text-muted'}>{isNew ? 'Новая' : 'Б/У'}</span>
    <h2>{item.name}</h2>
    <p className="min-h-5 text-[13px] leading-5 text-muted">
      {[item.oem && 'Артикул ' + item.oem, item.manufacturer].filter(Boolean).join(' · ')}
    </p>
    <p className="part-price">{item.price.toLocaleString('ru-RU')}&nbsp;₽</p>
    <p className="text-sm leading-[17px] text-muted">{item.region || 'Регион не указан'}</p>
    {link ? <a href={link} target="_blank" rel="noopener noreferrer" className="part-link" aria-label={'Перейти к предложению: ' + item.name}>На Бибинет <ExternalLink size={15} className="ml-2" aria-hidden="true" /></a>
      : <p className="mt-auto text-sm leading-[17px] text-muted">Магазин · {item.shop}</p>}
  </article>
}

export function Parts() {
  const [form, setForm] = useState(emptySearch)
  const [cars, setCars] = useState<ApiCar[]>([])
  const [brands, setBrands] = useState<ReferenceItem[]>([])
  const [catalog, setCatalog] = useState<{ brand: string; models: ReferenceItem[] }>()
  const [filters, setFilters] = useState(defaults)
  const [offset, setOffset] = useState(0)
  const [showCar, setShowCar] = useState(true)
  const [showFilters, setShowFilters] = useState(false)
  const [results, setResults] = useState<Results | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void api<ApiCar[]>('/cars', { signal }).then(setCars).catch(() => undefined)
    void api<ReferenceItem[]>('/reference/brands', { signal }).then(setBrands).catch(() => undefined)
    return () => { controller.abort(); request.current?.abort() }
  }, [])

  const selectedBrand = brands.find((brand) => brand.name.toLowerCase() === form.brand.trim().toLowerCase())?.name
  useEffect(() => {
    if (!selectedBrand) return
    const controller = new AbortController()
    void api<ReferenceItem[]>('/reference/models?brand=' + encodeURIComponent(selectedBrand), { signal: controller.signal })
      .then((models) => {
        if (!controller.signal.aborted) setCatalog({ brand: selectedBrand, models })
      }).catch(() => undefined)
    return () => controller.abort()
  }, [selectedBrand])

  function change(next: typeof emptySearch) {
    request.current?.abort()
    setForm(next)
    if (next === emptySearch) setShowCar(true)
    setResults(null)
    setError('')
    setLoading(false)
    setFilters(defaults)
    setOffset(0)
  }

  async function search(next: typeof emptySearch) {
    change(next)
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    try {
      const params = searchParams(next)
      setLoading(true)
      const data = await api<Results>('/parts?' + params, { signal })
      if (!Array.isArray(data.items)) throw new Error('Не удалось загрузить список запчастей.')
      if (!signal.aborted) {
        setResults(data)
        setShowCar(false)
        setShowFilters(false)
      }
    } catch (reason) {
      if (!signal.aborted) setError(errorMessage(reason))
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }

  function filter(update: Partial<typeof defaults>) {
    setFilters({ ...filters, ...update })
    setOffset(0)
  }

  function page(start: number) {
    setOffset(start)
    list.current?.scrollIntoView({ block: 'start' })
  }

  const min = filters.min.replace(/\s/g, '')
  const max = filters.max.replace(/\s/g, '')
  const validation = priceError(min, max)
  const locations = new Set(results?.items.map((item) => item.region).filter((region): region is string => !!region))
  const items = (results?.items ?? []).filter((item) =>
    (!min || item.price >= Number(min)) && (!max || item.price <= Number(max)) &&
    (filters.new === filters.used || filters[item.condition]) &&
    (!filters.region || item.region === filters.region))
  if (filters.sort) items.sort((a, b) => filters.sort === 'asc' ? a.price - b.price : b.price - a.price)

  return <div className="grid min-w-0 gap-6">
    <header className="parts-heading">
      <h1 tabIndex={-1}>Поиск запчастей</h1>
      <p className="home-description">Введите название детали, артикул или VIN. Предложения загружаются с Бибинета.</p>
    </header>
    <form className="grid min-w-0 gap-4" role="search" onSubmit={(event) => { event.preventDefault(); void search(form) }}>
      <div className="parts-search">
        <div className="service-log-search">
          <Search size={20} strokeWidth={1} aria-hidden="true" />
          <input type="search" aria-label="Название детали, OEM-номер или VIN" placeholder="Например, генератор Toyota Camry"
            maxLength={100} value={form.query} onChange={(event) => change({ ...form, query: event.target.value })} />
        </div>
        <button type="submit" className="primary-button" disabled={loading}>{loading ? 'Ищем…' : 'Найти'}</button>
      </div>
      <button type="button" className="parts-toggle" aria-expanded={showCar} aria-controls="parts-car"
        onClick={() => setShowCar(!showCar)}>
        {([form.brand, form.model].filter(Boolean).join(' ') || 'Марка и модель')} <ChevronDown size={16} aria-hidden="true" />
      </button>
      <div id="parts-car" className="parts-vehicle">
        {cars.length > 0 && <label>Автомобиль из гаража
          <span className="car-select-wrap">
            <select className="car-control" value={form.car} onChange={(event) => {
              const car = cars.find((item) => String(item.id) === event.target.value)
              change({ ...form, car: event.target.value, brand: car?.brand ?? '', model: car?.model ?? '' })
            }}>
              <option value="">Не выбран</option>
              {cars.map((car) => <option key={car.id} value={car.id}>{car.brand} {car.model}, {car.year}</option>)}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </span>
        </label>}
        <label>Марка
          <input className="car-control" list="part-brands" value={form.brand} maxLength={100} placeholder="Любая марка"
            onChange={(event) => change({ ...form, car: '', brand: event.target.value, model: '' })} />
          <datalist id="part-brands">{brands.map((brand) => <option key={brand.id} value={brand.name} />)}</datalist>
        </label>
        <label>Модель
          <input className="car-control" list="part-models" value={form.model} maxLength={100} placeholder="Любая модель"
            onChange={(event) => change({ ...form, car: '', model: event.target.value })} />
          <datalist id="part-models">{catalog && catalog.brand === selectedBrand &&
            catalog.models.map((model) => <option key={model.id} value={model.name} />)}</datalist>
        </label>
        <button type="button" className="service-log-open" onClick={() => change(emptySearch)}>Очистить</button>
      </div>
    </form>

    {!loading && !results && !error && <section className="rounded-xl border border-line bg-white p-5 sm:p-6">
      <h2 className="font-semibold">Быстрый поиск</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        {['Масляный фильтр', 'Тормозные колодки', 'Генератор', 'Левая фара', 'Амортизатор'].map((query) =>
          <button type="button" key={query} onClick={() => void search({ ...form, query })}
            className="min-h-11 rounded-full bg-sage px-4 text-sm text-forest transition-colors hover:bg-forest hover:text-white">{query}</button>)}
      </div>
      <p className="mt-5 text-sm text-muted">Можно указать производителя, сторону и расположение детали. По VIN определяется только марка автомобиля.</p>
    </section>}
    <div ref={list} className="min-w-0 scroll-mt-4" aria-busy={loading}>
      {error && <div role="alert" className="rounded-xl bg-white p-6 text-error">
        {error} <button type="button" className="ml-2 underline" onClick={() => void search(form)}>Повторить</button>
      </div>}
      {loading && <p role="status" className="py-8 text-center text-muted">Загружаем предложения с Бибинета…</p>}
      {results?.vin && <p className="mb-3 text-sm text-muted">{results.vin.brand
        ? 'По VIN определена марка ' + results.vin.brand + '. Проверьте совместимость по артикулу.'
        : 'Использована марка, указанная вручную.'}</p>}
      {results && results.items.length > 0 && <>
        <button type="button" className="parts-toggle" aria-expanded={showFilters} aria-controls="parts-filters"
          onClick={() => setShowFilters(!showFilters)}>
          Фильтры{items.length < results.items.length ? ' · ' + items.length + ' из ' + results.items.length : ''} <ChevronDown size={16} aria-hidden="true" />
        </button>
        <div id="parts-filters" className="parts-filters">
        <div className="parts-price-fields">
          <span>Цена</span>
          <input aria-label="Цена от" className="car-control" inputMode="numeric" placeholder="От" maxLength={12}
            value={filters.min} onChange={(event) => filter({ min: event.target.value })} />
          <input aria-label="Цена до" className="car-control" inputMode="numeric" placeholder="До" maxLength={12}
            value={filters.max} onChange={(event) => filter({ max: event.target.value })} />
        </div>
        <div className="parts-conditions" role="group" aria-label="Состояние">
          <span>Состояние</span>
          {(['new', 'used'] as const).map((kind) => <label key={kind} className="flex cursor-pointer items-center gap-2">
            <span className="relative flex">
              <input type="checkbox" className="car-checkbox" checked={filters[kind]} onChange={(event) => filter({ [kind]: event.target.checked })} />
              {filters[kind] && <Check size={14} className="pointer-events-none absolute top-[3px] left-[3px] text-white" aria-hidden="true" />}
            </span>
            {kind === 'new' ? 'Новая' : 'Б/У'}
          </label>)}
        </div>
        <label className="parts-region">Город
          <span className="car-select-wrap flex-1">
            <select className="car-control" value={filters.region} onChange={(event) => filter({ region: event.target.value })}>
              <option value="">Все города</option>
              {[...locations].sort((a, b) => a.localeCompare(b, 'ru')).map((name) => <option key={name}>{name}</option>)}
            </select>
            <ChevronDown size={16} strokeWidth={1} aria-hidden="true" />
          </span>
        </label>
        <button type="button" className="service-log-open parts-reset" onClick={() => filter(defaults)}>Сбросить фильтры</button>
      </div></>}
      {validation && <p role="alert" className="mt-4 text-error">{validation}</p>}
      {results && !validation && <>
        <div className="my-5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span role="status">{items.length === results.items.length ? 'С ценой на первой странице · ' + items.length : 'Показано ' + items.length + ' из ' + results.items.length}</span>
          {items.length > 1 && <select aria-label="Сортировка" className="text-forest" value={filters.sort}
            onChange={(event) => filter({ sort: event.target.value })}>
            <option value="">По релевантности</option>
            <option value="asc">Сначала дешевле</option>
            <option value="desc">Сначала дороже</option>
          </select>}
          {results.source_url && <a className="flex items-center gap-2 font-semibold text-forest hover:underline"
            href={results.source_url} target="_blank" rel="noopener noreferrer">
            Все на Бибинете ({results.source_total.toLocaleString('ru-RU')}) <ExternalLink size={15} aria-hidden="true" />
          </a>}
        </div>
        {!items.length && <section className="parts-empty" role="status">
          <span className="service-log-empty-icon"><Search size={48} strokeWidth={0.5} aria-hidden="true" /></span>
          <h2>Ничего не найдено</h2>
          <p>{results.items.length ? 'Попробуйте сбросить фильтры' : 'Измените запрос или уточните марку и модель'}</p>
          <button type="button" className="primary-button w-[300px] max-w-full" onClick={() => results.items.length ? filter(defaults) : change(emptySearch)}>
            {results.items.length ? 'Сбросить фильтры' : 'Очистить поиск'}
          </button>
        </section>}
        <div className="parts-grid">
          {items.slice(offset, offset + limit).map((item) => <OfferCard key={item.id} item={item} />)}
        </div>
        {items.length > limit && <nav aria-label="Страницы предложений" className="mt-6 flex flex-wrap items-center justify-center gap-5">
          <button type="button" className="service-log-open disabled:opacity-40" disabled={!offset} onClick={() => page(offset - limit)}>Назад</button>
          <span className="text-sm text-muted">{offset + 1}–{Math.min(offset + limit, items.length)} из {items.length}</span>
          <button type="button" className="service-log-open disabled:opacity-40" disabled={offset + limit >= items.length} onClick={() => page(offset + limit)}>Далее</button>
        </nav>}
      </>}
    </div>
  </div>
}
