import { useEffect, useState } from 'react'
import { ArrowRight, CarFront, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, errorMessage } from '../lib/api'
import type { ApiCar } from '../lib/api'
import { matchesProfile } from '../lib/carProfileStorage'
import type { CarProfileDraft } from '../types/carProfile'
import { CarProfile } from './CarProfile'

export function Garage({ userId, draft, current, onSaved, onSelect }: {
  userId: number
  draft: CarProfileDraft
  current: ApiCar | null
  onSaved: (draft: CarProfileDraft, car: ApiCar, calculate: boolean) => void
  onSelect: (car: ApiCar) => void
}) {
  const [cars, setCars] = useState<ApiCar[]>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void api<ApiCar[]>('/cars', { signal: controller.signal }).then((items) => {
      if (!Array.isArray(items)) throw new Error('Не удалось загрузить список автомобилей.')
      if (!controller.signal.aborted) setCars(items)
    }).catch((reason) => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
    return () => controller.abort()
  }, [attempt])

  if (error) return <div role="alert" className="grid justify-items-start gap-4">
    <p>{error}</p>
    <button className="primary-button" onClick={() => { setError(''); setAttempt(attempt + 1) }}>Повторить загрузку</button>
  </div>
  if (!cars) return <p role="status">Загружаем автомобили…</p>
  if (!cars.length) return <CarProfile userId={userId} initialDraft={draft} onSaved={(next, saved, calculate) => {
    setCars([saved])
    onSaved(next, saved, calculate)
  }} />

  const preferred = current?.id ?? cars.find((item) => matchesProfile(item, draft))?.id
  return <>
    <p className="text-sm text-muted">Шаг 1 · Выбор автомобиля</p>
    <h1 className="home-title" tabIndex={-1}>Мои автомобили</h1>
    <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {cars.map((item) => <article key={item.id} className="home-car-card flex min-w-0 flex-col gap-4">
        <div className="flex items-center justify-between gap-3 text-forest">
          <CarFront aria-hidden="true" />
          {item.id === preferred && <span className="scenario-badge">Выбран</span>}
        </div>
        <div className="flex-1 wrap-anywhere">
          <h2 className="text-xl font-semibold">{item.brand} {item.model}, {item.year}</h2>
          <p className="mt-2 text-sm text-muted">{item.mileage.toLocaleString('ru-RU')} км · {item.region}</p>
        </div>
        <Link className="primary-button text-center" to="/problem" onClick={() => onSelect(item)}>
          Описать проблему <ArrowRight size={18} aria-hidden="true" />
        </Link>
      </article>)}
      <Link to="/car" className="home-add-car mt-0"><Plus size={20} aria-hidden="true" />Добавить автомобиль</Link>
    </div>
  </>
}
