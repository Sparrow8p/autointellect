import { CarFront, ChevronDown, Info, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { canCompare } from '../lib/api'
import type { ApiCar, EstimateResult } from '../lib/api'
import './mobile-estimate.css'

export function RepairEstimate({ car: selectedCar, problem: selectedProblem, estimate }: { car: ApiCar; problem: string; estimate: EstimateResult }) {
  const comparable = canCompare(estimate)
  const mileage = selectedCar.mileage.toLocaleString('ru-RU')
  const singlePrice = estimate.min_price === estimate.max_price
  const midpoint = Math.round((estimate.min_price + estimate.max_price) / 2)

  return (
    <div className="repair-page">
      <section aria-labelledby="repair-title">
        <p className="repair-breadcrumbs text-[13px] leading-4 text-muted">
          <Link to="/home" className="rounded hover:text-forest">Главная</Link> /{' '}
          <Link to="/problem" className="rounded hover:text-forest">Проблема</Link> / Результат
        </p>
        <h1 id="repair-title" tabIndex={-1} className="home-title">{comparable ? 'Стоимость ремонта' : 'Стоимость диагностики'}</h1>
      </section>

      <div className="repair-content">
        <section className="repair-estimate" aria-label="Оценка ремонта">
          <div className="repair-range">
            <p className="repair-range-label text-[13px] leading-4 font-medium text-muted">ОРИЕНТИРОВОЧНАЯ СТОИМОСТЬ</p>
            <p className="repair-price">{singlePrice ? estimate.min_price.toLocaleString('ru-RU') : 'От ' + estimate.min_price.toLocaleString('ru-RU') + ' до ' + estimate.max_price.toLocaleString('ru-RU')} ₽</p>
            {!singlePrice && <p className="repair-midpoint hidden">Середина диапазона — {midpoint.toLocaleString('ru-RU')} ₽</p>}
            <p className="repair-context">Для вашего {selectedCar.brand} {selectedCar.model} {selectedCar.year} {selectedCar.region === 'Москва' ? 'в Москве' : `· ${selectedCar.region}`}</p>
          </div>

          <div className="repair-confidence">
            <Info size={22} strokeWidth={1} className="repair-confidence-info" aria-hidden="true" />
            <ShieldAlert size={22} strokeWidth={1.6} className="repair-confidence-shield hidden" aria-hidden="true" />
            <div>
              <h2 className="text-sm leading-[17px] font-semibold text-forest">Уверенность: {comparable ? 'Средняя' : 'Низкая'}</h2>
              <p className="mt-1 text-[13px] leading-4 text-muted">{comparable ? 'Расчёт сделан по описанию, без осмотра автомобиля.' : 'В сумму включена только диагностика. Стоимость ремонта пока неизвестна, поэтому сравнить варианты продажи нельзя.'}</p>
            </div>
          </div>

          {estimate.works.length > 0 && <details className="repair-details repair-works" open={estimate.works.length > 1}>
            <summary>
              <h2>
                {estimate.works.length === 1 ? 'Что входит в расчёт' : <>
                  <span className="repair-works-title">Возможные причины и работы</span>
                  <span className="repair-works-mobile-title hidden">{comparable ? 'Работы по ремонту' : 'Работы по диагностике'}</span>
                </>}
              </h2>
              <ChevronDown size={20} strokeWidth={1} aria-hidden="true" />
            </summary>
            {estimate.works.length > 1 && <p className="repair-works-note px-[22px] pb-3 text-sm text-muted">Сумма включает все работы из списка. После диагностики могут понадобиться только некоторые из них.</p>}
            <ul className="repair-details-body grid gap-2">
              {estimate.works.map((work) => <li key={work.id} className="grid gap-1 border-b border-line py-2 last:border-0 sm:flex sm:justify-between sm:gap-4">
                <span>{work.name}</span>
                <span className="shrink-0 font-semibold text-forest">{work.min_price.toLocaleString('ru-RU')}{work.max_price !== work.min_price && ' – ' + work.max_price.toLocaleString('ru-RU')} ₽</span>
              </li>)}
            </ul>
          </details>}
          <details className="repair-details repair-factor">
            <summary><h2>Что может изменить цену</h2><ChevronDown size={20} strokeWidth={1} aria-hidden="true" /></summary>
            <ul className="repair-details-body list-disc space-y-2 pl-10">
              <li>Скрытые повреждения, которые обнаружатся при осмотре.</li>
              <li>Выбор оригинальных запчастей или аналогов.</li>
              <li>Объём и стоимость работ в выбранном сервисе.</li>
            </ul>
          </details>

          <details className="repair-details repair-factor">
            <summary><h2>Что НЕ входит в эту сумму</h2><ChevronDown size={20} strokeWidth={1} aria-hidden="true" /></summary>
            <p className="repair-details-body">Дополнительные неисправности и работы, не связанные с описанной проблемой. Окончательный состав работ уточняется после диагностики.</p>
          </details>
        </section>

        <aside className="repair-summary" aria-labelledby="repair-summary-title">
          <h2 id="repair-summary-title" className="repair-summary-title text-xl leading-6 font-semibold">Ваш расчёт</h2>
          <div className="repair-car repair-summary-context">
            <span className="repair-car-icon"><CarFront size={28} strokeWidth={1} aria-hidden="true" /></span>
            <div className="min-w-0 wrap-anywhere">
              <p className="text-base leading-[19px] font-semibold">{selectedCar.brand} {selectedCar.model}</p>
              <p className="mt-1 text-[13px] leading-4 text-muted">{selectedCar.year} · {mileage} км · {selectedCar.region}</p>
            </div>
          </div>
          <hr className="repair-summary-context border-0 border-t border-line" />
          <div className="repair-summary-context">
            <p className="text-[13px] leading-4 text-muted">Проблема</p>
            <p className="mt-1.5 text-base leading-[19px] wrap-anywhere">{selectedProblem}</p>
          </div>
          <div className="repair-actions grid gap-3">
            {comparable && <Link to="/valuation" className="repair-action repair-action-primary">Оценить стоимость авто</Link>}
            <Link to="/problem" className="repair-action repair-action-secondary">Уточнить описание</Link>
          </div>
          {comparable && <p className="repair-summary-context text-xs leading-[1.45] text-muted">Сохранить расчёт можно после сравнения сценариев.</p>}
        </aside>
      </div>
    </div>
  )
}
