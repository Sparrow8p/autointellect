import { useEffect, useState } from 'react'
import { api, ApiError } from './api'
import type { ApiCar } from './api'

type Quote = { price: number; samples: number; year: number; exact_year: boolean }
type Result = { status: 'ready'; quote: Quote } | { status: 'missing' | 'failed' }
export type Market = (Result | { status: 'loading' | 'unsupported' }) & { retry: () => void }

// Живёт над маршрутами. Смена экрана не отменяет запрос по выбранной машине.
export function useMarketPrice(car: ApiCar | null): Market {
  const [attempt, setAttempt] = useState(0)
  const [last, setLast] = useState<{ query: string; attempt: number; result: Result }>()
  const query = car && car.year >= 1950 && car.mileage <= 2_000_000
    ? new URLSearchParams({
        brand: car.brand, model: car.model, year: String(car.year), mileage: String(car.mileage),
      }).toString()
    : ''

  useEffect(() => {
    if (!query) return
    const controller = new AbortController()
    function complete(result: Result) {
      if (!controller.signal.aborted) setLast({ query, attempt, result })
    }
    void api<Quote>('/market-prices?' + query, { signal: controller.signal })
      .then((quote) => {
        if (!Number.isFinite(quote.price) || quote.price <= 0) complete({ status: 'missing' })
        else complete({ status: 'ready', quote })
      })
      .catch((error) => complete({ status: error instanceof ApiError && error.status === 404 ? 'missing' : 'failed' }))
    return () => controller.abort()
  }, [query, attempt])

  const retry = () => setAttempt((n) => n + 1)
  if (!query) return { status: 'unsupported', retry }
  if (last?.query !== query || last.attempt !== attempt) return { status: 'loading', retry }
  return { ...last.result, retry }
}
