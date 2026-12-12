import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, CarFront, ChartNoAxesCombined } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import type { Market } from '../lib/useMarketPrice'
import { api, canCompare, errorMessage } from '../lib/api'
import type { ApiCar, EstimateResult, ScenariosResult } from '../lib/api'
import './mobile-estimate.css'

const formatMoney = (value: number) => value.toLocaleString('ru-RU')

export function CarValuation({ market, car, problem, estimate, priceAsIs, onPriceChange, onCalculated }: {
  market: Market
  car: ApiCar
  problem: string
  estimate: EstimateResult
  priceAsIs: string
  onPriceChange: (value: string) => void
  onCalculated: (result: ScenariosResult) => void
}) {
  const navigate = useNavigate()
  const [touched, setTouched] = useState(false)
  const [preview, setPreview] = useState<{ price: number; result: ScenariosResult } | null>(null)
  const [failure, setFailure] = useState<{ price: number; message: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const digits = priceAsIs.replace(/\s/g, '')
  const price = Number(digits)
  const isValid = /^\d+$/.test(digits) && Number.isSafeInteger(price) && price > 0 && price <= 100_000_000
  const result = isValid && preview?.price === price ? preview.result : null
  const error = isValid && failure?.price === price ? failure.message : ''
  const loading = isValid && !result && !error
  const priceAfterRepair = result?.scenarios.repair_and_sell.price_after_repair
  const difference = priceAfterRepair === undefined ? null : priceAfterRepair - price
  const repairCost = Math.round((estimate.min_price + estimate.max_price) / 2)
  const showError = !isValid && (touched || priceAsIs.length > 0)

  useEffect(() => {
    if (!isValid) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void api<ScenariosResult>('/calculations/scenarios', { method: 'POST', body: { car_id: car.id, problem_text: problem.trim(), car_price: price }, signal: controller.signal })
        .then((data) => {
          if (controller.signal.aborted) return
          if (!canCompare(data)) throw new Error('Ремонт не определён. Уточните описание проблемы на главной.')
          setPreview({ price, result: data })
          setFailure(null)
        })
        .catch((reason) => { if (!controller.signal.aborted) setFailure({ price, message: errorMessage(reason) }) })
    }, 300)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [car.id, problem, price, isValid, attempt])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isValid) {
      setTouched(true)
      event.currentTarget.querySelector('input')?.focus()
      return
    }
    if (!result) return
    onCalculated(result)
    void navigate('/scenarios')
  }

  return (
    <div className="valuation-page">
      <section aria-labelledby="valuation-title">
        <p className="valuation-breadcrumbs text-[13px] leading-4 text-muted">
          <Link to="/home" className="rounded hover:text-forest">Главная</Link> /{' '}
          <Link to="/problem" className="rounded hover:text-forest">Проблема</Link> /{' '}
          <Link to="/repair" className="rounded hover:text-forest">Результат</Link> / Оценка авто
        </p>
        <h1 id="valuation-title" tabIndex={-1} className="home-title">Рыночная оценка<span className="valuation-title-detail"> автомобиля</span></h1>
      </section>

      <div className="valuation-context">
        <CarFront size={22} strokeWidth={1} aria-hidden="true" />
        <p>{car.brand} {car.model}, {car.year} • {problem} • Стоимость ремонта: <span className="whitespace-nowrap">~{formatMoney(repairCost)} ₽</span></p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="valuation-content">
          <div className="valuation-form-card">
            <p className="valuation-form-kicker text-[13px] leading-4 font-semibold text-forest">ОЦЕНКА АВТОМОБИЛЯ</p>
            <h2 className="valuation-question"><label htmlFor="price-as-is">За сколько можно продать машину сейчас (с поломкой)?</label></h2>
            <div className="relative">
              <input
                id="price-as-is"
                name="priceAsIs"
                type="text"
                inputMode="numeric"
                required
                value={priceAsIs}
                onChange={(event) => {
                  setFailure(null)
                  setPreview(null)
                  setAttempt((previous) => previous + 1)
                  onPriceChange(event.target.value)
                }}
                onBlur={() => { setTouched(true); if (isValid) onPriceChange(formatMoney(Number(digits))) }}
                aria-invalid={showError}
                aria-describedby={showError ? 'market-info valuation-hint valuation-error' : 'market-info valuation-hint'}
                className="valuation-input"
              />
              <span aria-hidden="true" className="valuation-currency">₽</span>
            </div>
            <div id="market-info" role="status" className="valuation-market-info rounded-lg bg-sage p-4 text-sm leading-5 text-forest">
              {market.status === 'ready' && <>
                <p className="font-semibold">Средняя стоимость без поломки на Дром: {formatMoney(market.quote.price)} ₽</p>
                <p className="mt-1">Медиана по объявлениям за {market.quote.year} год · {market.quote.samples} шт.
                  {!market.quote.exact_year && ' Использован ближайший год выпуска.'}</p>
              </>}
              {market.status === 'loading' && 'Ищем похожие автомобили на Дром…'}
              {market.status === 'unsupported' && 'Для этого года или пробега на Дром нет оценки.'}
              {(market.status === 'failed' || market.status === 'missing') && <>
                {market.status === 'missing' ? 'На Дром недостаточно данных.' : 'Не удалось получить цену с Дром.'}{' '}
                <button type="button" className="underline" onClick={market.retry}>Обновить цену</button>
              </>}
            </div>
            <p id="valuation-hint" className="text-sm leading-[1.45] text-muted">Укажите цену с учётом поломки. Для сравнения сценариев используем вашу сумму.</p>
            {showError && <p id="valuation-error" role="alert" className="text-xs leading-5 text-error">{digits ? 'Введите целую цену от 1 до 100 000 000 ₽.' : 'Укажите цену автомобиля.'}</p>}
          </div>
        <aside className="valuation-summary" aria-labelledby="valuation-after-title">
          <p className="valuation-orientation flex items-center gap-2.5 text-[13px] leading-4 font-medium text-forest"><ChartNoAxesCombined size={22} strokeWidth={1} className="shrink-0" aria-hidden="true" />Ориентир, не гарантия цены</p>
          <div className="valuation-result contents">
            <h2 id="valuation-after-title" className="text-xl leading-[1.35] font-semibold">Цена после ремонта (оценка системы)</h2>
            <p className="valuation-price">{priceAfterRepair === undefined ? '—' : `≈ ${formatMoney(priceAfterRepair)} ₽`}</p>
          </div>
          <p className="valuation-car-note hidden">{car.brand} {car.model}, {car.year} · {car.region}</p>
          <p className={`valuation-growth ${difference === null || difference < 0 ? 'text-muted' : ''}`} aria-live="polite">
            {difference !== null ? <>{difference < 0 ? 'Изменение' : 'Прирост'} стоимости: {difference > 0 ? '+' : ''}{formatMoney(difference)} ₽</> : loading ? 'Рассчитываем стоимость…' : 'Укажите цену для сравнения'}
          </p>
          <hr className="valuation-orientation border-0 border-t border-line" />
          {error ? <div role="alert" className="text-sm leading-5 text-error"><p>{error}</p><button type="button" onClick={() => { setFailure(null); setAttempt(attempt + 1) }} className="mt-3 text-forest underline">Повторить</button></div> : <p className="valuation-orientation text-[13px] leading-[1.45] text-muted">Ориентировочная цена с учётом ремонта. Окончательная сумма зависит от состояния автомобиля и спроса.</p>}
        </aside>
        <div className="valuation-form valuation-actions">
          <button type="submit" disabled={!result} className="valuation-continue"><ArrowRight size={20} strokeWidth={1} aria-hidden="true" />{loading ? 'Рассчитываем…' : 'Сравнить сценарии'}</button>
          <p className="valuation-action-note text-[13px] leading-4 text-muted">Оценка помогает сравнить варианты. Реальная цена зависит от состояния и спроса.</p>
        </div>
      </form>
    </div>
  )
}
