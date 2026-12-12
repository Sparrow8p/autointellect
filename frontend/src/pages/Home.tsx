import { useEffect, useRef, useState } from 'react'
import { api, errorMessage } from '../lib/api'
import type { ApiCar, EstimateResult } from '../lib/api'
import type { FormEvent } from 'react'
import { ArrowRight, CarFront, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

const suggestions = [
  { text: 'Стук в подвеске' },
  { text: 'Не заводится' },
  { text: 'Повреждён передний бампер', shortLabel: 'Бампер' },
  { text: 'Горит Check Engine', shortLabel: 'Check Engine' },
  { text: 'Замена масла' },
]
const steps = [
  'Выберите автомобиль и опишите проблему',
  'Получите честный диапазон цен',
  'Сравните сценарии и примите решение',
]

function requestEstimate(carId: number, text: string) {
  const controller = new AbortController()
  const promise = api<EstimateResult>('/calculations/estimate', {
    method: 'POST', body: { car_id: carId, problem_text: text }, signal: controller.signal,
  })
  return { text, controller, promise }
}

export function Problem({ car, problem, onProblemChange, onCalculated }: {
  car: ApiCar
  problem: string
  onProblemChange: (value: string) => void
  onCalculated: (estimate: EstimateResult) => void
}) {
  const navigate = useNavigate()
  const text = problem.trim()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<ReturnType<typeof requestEstimate> | null>(null)
  const submitting = useRef(false)
  const canContinue = text.length >= 2 && !pending

  useEffect(() => {
    if (text.length < 2) return
    const timer = window.setTimeout(() => {
      if (request.current || submitting.current) return
      const next = requestEstimate(car.id, text)
      request.current = next
      void next.promise.catch(() => {
        if (request.current === next) request.current = null
      })
    }, 450)
    return () => {
      window.clearTimeout(timer)
      request.current?.controller.abort()
      request.current = null
    }
  }, [text, car.id])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canContinue || submitting.current) return
    submitting.current = true
    setPending(true)
    setError('')
    const current = request.current?.text === text ? request.current : requestEstimate(car.id, text)
    request.current = current
    try {
      const result = await current.promise
      if (current.controller.signal.aborted) return
      onCalculated(result)
      void navigate('/repair')
    } catch (reason) {
      if (!current.controller.signal.aborted) {
        request.current = null
        setError(errorMessage(reason))
      }
    } finally {
      submitting.current = false
      if (!current.controller.signal.aborted) setPending(false)
    }
  }

  return (
    <>
      <section aria-labelledby="home-title" className="problem-heading">
        <p className="problem-desktop-car text-[13px] leading-4 text-muted">Шаг 2 · {car.brand} {car.model}, {car.year} · <Link to="/home" className="underline">Сменить автомобиль</Link></p>
        <Link to="/home" className="problem-mobile-car">
          <CarFront size={20} aria-hidden="true" />
          <span><strong>{car.brand} {car.model}, {car.year}</strong><span>Сменить автомобиль</span></span>
        </Link>
        <h1 id="home-title" tabIndex={-1} className="home-title">Что случилось с машиной?</h1>
      </section>

      <div className="home-content">
        <form onSubmit={handleSubmit} className="problem-form min-w-0">
          <p className="home-description">Расскажите, что вас беспокоит. Мы поможем разобраться в стоимости и вариантах.</p>
          <label htmlFor="problem" className="sr-only">Описание проблемы</label>
          <div className="home-problem-field">
            <textarea
              id="problem"
              name="problem"
              value={problem}
              disabled={pending}
              onChange={(event) => { setError(''); onProblemChange(event.target.value) }}
              maxLength={1000}
              rows={6}
              placeholder="Опишите проблему своими словами. Например: стучит спереди на кочках при повороте руля или горит Check Engine"
              aria-describedby="problem-hint problem-count"
              className="home-textarea"
            />
            <span id="problem-count" className="home-problem-count">{problem.length} / 1 000</span>
          </div>

          <p id="problem-hint" className="problem-hint mt-6 text-[13px] leading-4 text-muted">Или выберите частую проблему</p>
          <div className="problem-suggestions mt-3 flex flex-wrap gap-2.5">
            {suggestions.map(({ text: suggestion, shortLabel }) => (
              <button
                type="button"
                key={suggestion}
                disabled={pending}
                aria-pressed={problem === suggestion}
                onClick={() => { setError(''); onProblemChange(problem === suggestion ? '' : suggestion) }}
                className={problem === suggestion ? 'problem-tag problem-tag-active' : 'problem-tag'}
              >
                {shortLabel ? <><span className="problem-tag-full">{suggestion}</span><span className="problem-tag-short">{shortLabel}</span></> : suggestion}
              </button>
            ))}
          </div>

          {error && <p role="alert" className="mt-4 text-sm text-error">{error}</p>}
          <button type="submit" disabled={!canContinue} className="home-calculate">
            <ArrowRight size={20} strokeWidth={1} aria-hidden="true" />{pending ? 'Рассчитываем…' : 'Рассчитать стоимость'}
          </button>
          <p className="home-disclaimer">
            <ShieldCheck size={16} strokeWidth={1} aria-hidden="true" />
            Ориентировочный расчёт, а не замена диагностики в сервисе
          </p>
        </form>

        <aside className="home-aside">
          <section className="home-car-card" aria-labelledby="your-car-title">
            <h2 id="your-car-title" className="text-xl leading-6 font-semibold">Ваш автомобиль</h2>
            <p className="mt-3 font-semibold">{car.brand} {car.model}, {car.year}</p>
            <p className="mt-1 text-sm text-muted">{car.mileage.toLocaleString('ru-RU')} км · {car.region}</p>
            <Link to="/home" className="mt-4 inline-block text-sm text-forest underline">Выбрать другой автомобиль</Link>
          </section>

          <section className="home-how" aria-labelledby="how-title">
            <h2 id="how-title" className="text-xl leading-6 font-semibold">Как это работает</h2>
            <ol className="mt-[22px] grid gap-[22px]">
              {steps.map((step, index) => (
                <li key={step} className="flex items-center gap-3.5">
                  <span className="home-step-number">{index + 1}</span>
                  <span className="text-sm leading-[1.45] text-muted">{step}</span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </>
  )
}
