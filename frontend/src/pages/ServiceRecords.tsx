import { ReportActions } from '../components/ReportActions'
import { matchesProfile } from '../lib/carProfileStorage'
import type { CarProfileDraft } from '../types/carProfile'
import { closeOnBackdrop } from '../lib/dialog'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ChevronDown, ClipboardList, Plus, Search, Trash2, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ApiError, api, errorMessage } from '../lib/api'
import type { ApiCar, ServiceRecord, ServiceRecordInput } from '../lib/api'

const pageSize = 100
const moneyFormatter = new Intl.NumberFormat('ru-RU')
const dateFormatter = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
const numericDateFormatter = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
const pluralRules = new Intl.PluralRules('ru-RU')

function formatDate(date: Date) {
  return dateFormatter.format(date).replace(/\s*г\.?$/, '').replaceAll('.', '')
}

function formatMoney(amount: number) {
  return `${moneyFormatter.format(amount)} ₽`
}

function recordCount(visible: number, total: number) {
  if (visible !== total) return `Показано ${visible} из ${total}`
  const plural = pluralRules.select(total)
  if (total === 1) return 'Показана 1 запись'
  return `Показаны все ${total} ${plural === 'one' ? 'запись' : plural === 'few' ? 'записи' : 'записей'}`
}

function todayAsDateInput() {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
}

type DialogState = { action: 'add' } | { action: 'view' | 'delete'; record: ServiceRecord; label: string }

export function ServiceRecords({ preferredCarId, draft }: { preferredCarId?: number; draft: CarProfileDraft }) {
  const [cars, setCars] = useState<ApiCar[] | null>(null)
  const [carsError, setCarsError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [selectedCarId, setSelectedCarId] = useState<number>()
  const selectedCar = cars?.find(({ id }) => id === (selectedCarId ?? preferredCarId))
    ?? cars?.find((car) => matchesProfile(car, draft))
    ?? cars?.at(-1)

  useEffect(() => {
    const controller = new AbortController()
    void api<ApiCar[]>('/cars', { signal: controller.signal }).then((items) => {
      if (!Array.isArray(items)) throw new Error('Не удалось прочитать список автомобилей.')
      if (!controller.signal.aborted) setCars(items)
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setCarsError(errorMessage(error))
    })
    return () => controller.abort()
  }, [attempt])

  return (
    <div className="service-log">
      <section className="service-log-heading" aria-labelledby="service-log-title">
        <p className="service-log-caption"><Link to="/home">Главная</Link> / Журнал обслуживания</p>
        <h1 id="service-log-title" tabIndex={-1}>Журнал обслуживания</h1>
        <p className="service-log-subtitle">История работ по автомобилю</p>
      </section>

      {cars && cars.length > 1 && <div className="service-log-car">
        <label htmlFor="service-log-car">Автомобиль</label>
        <div className="car-select-wrap">
          <select id="service-log-car" className="car-control" value={selectedCar?.id ?? ''} onChange={(event) => setSelectedCarId(Number(event.target.value))}>
            {cars.map((car) => <option key={car.id} value={car.id}>{car.brand} {car.model}, {car.year} · {moneyFormatter.format(car.mileage)} км · {car.region}</option>)}
          </select>
          <ChevronDown size={18} strokeWidth={1} aria-hidden="true" />
        </div>
      </div>}

      {selectedCar && cars?.length === 1 && <p className="text-sm text-forest">{selectedCar.brand} {selectedCar.model}, {selectedCar.year} · {selectedCar.region}</p>}
      <ServiceLog
        key={selectedCar?.id ?? 'no-car'}
        carId={selectedCar?.id}
        carsPending={cars === null && !carsError}
        carsError={carsError}
        onRetryCars={() => { setCarsError(''); setAttempt((previous) => previous + 1) }}
      />
    </div>
  )
}

function ServiceLog({ carId, carsPending, carsError, onRetryCars }: {
  carId?: number
  carsPending: boolean
  carsError: string
  onRetryCars: () => void
}) {
  const [records, setRecords] = useState<ServiceRecord[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState('')
  const [activeDialog, setActiveDialog] = useState<DialogState | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const mutation = useRef<AbortController | null>(null)

  useEffect(() => {
    if (carId === undefined) return
    const controller = new AbortController()
    async function loadRecords() {
      const collected = new Map<number, ServiceRecord>()
      for (let offset = 0; !controller.signal.aborted; offset += pageSize) {
        const batch = await api<ServiceRecord[]>(`/service-records?car_id=${carId}&limit=${pageSize}&offset=${offset}`, { signal: controller.signal })
        if (!Array.isArray(batch)) throw new Error('Не удалось прочитать журнал обслуживания.')
        batch.forEach((record) => collected.set(record.id, record))
        if (batch.length < pageSize) {
          if (!controller.signal.aborted) setRecords([...collected.values()])
          return
        }
      }
    }
    void loadRecords().catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error))
    })
    return () => controller.abort()
  }, [carId, attempt])

  useEffect(() => () => mutation.current?.abort(), [])

  useEffect(() => {
    if (activeDialog && !dialog.current?.open) dialog.current?.showModal()
  }, [activeDialog])

  function openDialog(next: DialogState) {
    setSaveError('')
    setActiveDialog(next)
  }

  async function changeRecords(change: (signal: AbortSignal) => Promise<void>) {
    if (mutation.current) return
    const controller = new AbortController()
    mutation.current = controller
    setSaving(true)
    setSaveError('')
    try {
      await change(controller.signal)
      if (!controller.signal.aborted) dialog.current?.close()
    } catch (error) {
      if (!controller.signal.aborted) setSaveError(errorMessage(error))
    } finally {
      mutation.current = null
      if (!controller.signal.aborted) setSaving(false)
    }
  }

  function addRecord(input: Omit<ServiceRecordInput, 'car_id'>) {
    if (carId === undefined) return
    void changeRecords(async (signal) => {
      const record = await api<ServiceRecord>('/service-records', { method: 'POST', body: { ...input, car_id: carId }, signal })
      if (signal.aborted) return
      setRecords((previous) => [record, ...(previous ?? [])].sort((left, right) => right.service_date.localeCompare(left.service_date) || right.id - left.id))
      setSearch('')
    })
  }

  function deleteRecord(id: number) {
    void changeRecords(async (signal) => {
      try {
        await api<void>(`/service-records/${id}`, { method: 'DELETE', signal })
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error
      }
      if (!signal.aborted) setRecords((previous) => previous?.filter((record) => record.id !== id) ?? [])
    })
  }

  const hasNoCar = carId === undefined
  const pending = carsPending || (!hasNoCar && records === null && !loadError)
  const problem = carsError || loadError
  const query = search.trim().toLocaleLowerCase('ru-RU')
  const visibleRecords = (records ?? []).map((record) => {
    const date = new Date(`${record.service_date}T00:00:00Z`)
    return { record, date: formatDate(date), numericDate: numericDateFormatter.format(date), label: record.works.map(({ name }) => name).join(', ') }
  }).filter(({ record, date, numericDate, label }) => [label, date, numericDate, record.service_date]
    .some((text) => text.toLocaleLowerCase('ru-RU').includes(query)))

  function addButton(first = false) {
    const label = first ? 'Добавить первую запись' : <><Plus size={16} strokeWidth={2} aria-hidden="true" />Добавить запись</>
    const className = `repair-action repair-action-primary ${first ? 'service-log-empty-add' : 'service-log-add'}`
    if (hasNoCar && !pending && !problem) return <Link to="/car?from=service-records" className={className}>Добавить автомобиль</Link>
    return <button type="button" disabled={pending || !!problem} className={`${className} disabled:opacity-50`} onClick={() => openDialog({ action: 'add' })}>{label}</button>
  }

  function retry() {
    if (carsError) onRetryCars()
    else {
      setLoadError('')
      setAttempt((previous) => previous + 1)
    }
  }

  return (
    <>
      {carId !== undefined && <ReportActions key={carId} carId={carId} empty={records?.length === 0} />}
      <div className="service-log-toolbar">
        <div className="service-log-search">
          <Search size={20} strokeWidth={1} aria-hidden="true" />
          <label className="sr-only" htmlFor="service-log-search">Поиск по типу работы или дате</label>
          <input id="service-log-search" type="search" placeholder="Поиск по типу работы или дате..." value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        {addButton()}
      </div>

      {pending && <p role="status" className="rounded-xl border border-line bg-white p-8 text-center text-sm text-muted">Загружаем журнал обслуживания…</p>}
      {problem && <div role="alert" className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-white p-4 text-sm">
        <p className="flex-1 text-error">{problem}</p>
        <button type="button" className="service-log-open" onClick={retry}>Повторить загрузку</button>
      </div>}

      {!pending && !problem && (hasNoCar || records?.length === 0) && (
        <section className="service-log-empty" aria-labelledby="service-log-empty-title">
          <span className="service-log-empty-icon" aria-hidden="true"><ClipboardList size={64} strokeWidth={1} absoluteStrokeWidth /></span>
          <h2 id="service-log-empty-title">Журнал обслуживания пуст</h2>
          <p>{hasNoCar ? 'Сначала добавьте автомобиль, чтобы вести журнал работ.' : 'Добавьте первую запись, чтобы отслеживать историю работ по автомобилю.'}</p>
          {addButton(true)}
        </section>
      )}

      {!!records?.length && <>
        <div className="service-log-table-wrap">
          <table role="table" className="service-log-table">
            <caption className="sr-only">Записи об обслуживании автомобиля</caption>
            <thead><tr><th scope="col">Дата</th><th scope="col">Тип работы</th><th scope="col">Стоимость</th><th scope="col">Сервис</th><th scope="col">Действия</th></tr></thead>
            <tbody>
              {visibleRecords.map(({ record, date, label }) => (
                <tr key={record.id}>
                  <td data-label="Дата"><time dateTime={record.service_date}>{date}</time></td>
                  <td data-label="Тип работы"><span className="service-log-work">{label}</span></td>
                  <td data-label="Стоимость">{formatMoney(record.total)}</td>
                  <td data-label="Сервис">{record.sto_name || '—'}</td>
                  <td data-label="Действия">
                    <div className="service-log-row-actions">
                      <button type="button" className="service-log-open" aria-label={`Открыть запись: ${label}`} onClick={() => openDialog({ action: 'view', record, label })}>Открыть</button>
                      <button type="button" className="service-log-delete" aria-label={`Удалить запись: ${label}`} onClick={() => openDialog({ action: 'delete', record, label })}><Trash2 size={19} strokeWidth={1} aria-hidden="true" /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {visibleRecords.length === 0 && <tr><td colSpan={5} className="service-log-table-message">По вашему запросу ничего не найдено.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="service-log-caption" role="status">{recordCount(visibleRecords.length, records.length)}</p>
      </>}

      <dialog
        ref={dialog}
        aria-labelledby="service-log-dialog-title"
        className="history-dialog"
        onClose={() => setActiveDialog(null)}
        onCancel={(event) => { if (mutation.current) event.preventDefault() }}
        onClick={saving ? undefined : closeOnBackdrop}
      >
        {activeDialog && <>
          <div className="flex items-start justify-between gap-4">
            <h2 id="service-log-dialog-title" className="text-xl leading-6 font-semibold">
              {activeDialog.action === 'add' ? 'Добавить запись' : activeDialog.action === 'view' ? 'Запись об обслуживании' : 'Удалить запись?'}
            </h2>
            <button type="button" className="history-dialog-close disabled:opacity-50" aria-label="Закрыть окно" disabled={saving} onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
          </div>
          {activeDialog.action === 'add' && <RecordForm onSave={addRecord} saving={saving} error={saveError} />}
          {activeDialog.action === 'view' && <RecordDetails record={activeDialog.record} />}
          {activeDialog.action === 'delete' && <>
            <p className="mt-4 text-sm leading-6 wrap-anywhere text-muted">Запись «{activeDialog.label}» будет удалена из журнала.</p>
            {saveError && <p role="alert" className="mt-3 text-sm text-error">{saveError}</p>}
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" disabled={saving} className="repair-action repair-action-secondary disabled:opacity-50" onClick={() => dialog.current?.close()}>Отмена</button>
              <button type="button" disabled={saving} className="repair-action border-error bg-error text-white hover:bg-error/90 disabled:opacity-50" onClick={() => deleteRecord(activeDialog.record.id)}>{saving ? 'Удаляем…' : 'Удалить запись'}</button>
            </div>
          </>}
        </>}
      </dialog>
    </>
  )
}

function RecordForm({ onSave, saving, error }: {
  onSave: (record: Omit<ServiceRecordInput, 'car_id'>) => void
  saving: boolean
  error: string
}) {
  const [rowIds, setRowIds] = useState([0])
  const nextRowId = useRef(1)
  const [formError, setFormError] = useState('')
  const today = todayAsDateInput()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const prices = data.getAll('workPrice')
    const works = data.getAll('workName').map((name, index) => ({ name: String(name).trim(), price: Number(prices[index]) }))
    if (works.some(({ name }) => !name)) {
      setFormError('Укажите тип для каждой работы.')
      return
    }
    setFormError('')
    const mileage = String(data.get('mileage')).trim()
    onSave({
      service_date: String(data.get('serviceDate')),
      mileage: mileage ? Number(mileage) : null,
      sto_name: String(data.get('service')).trim() || null,
      note: String(data.get('note')).trim() || null,
      works,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="mt-5" aria-busy={saving}>
      <fieldset className="grid min-w-0 gap-4 text-sm" disabled={saving}>
        <label className="grid gap-2">Дата обслуживания<input type="date" name="serviceDate" defaultValue={today} max={today} required className="car-control" /></label>
        {rowIds.map((rowId, index) => <div key={rowId} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_130px_auto] sm:items-end">
          <label className="grid gap-2">Тип работы<input name="workName" maxLength={200} required className="car-control" /></label>
          <label className="grid gap-2">Стоимость, ₽<input type="number" name="workPrice" min={0} max={10_000_000} required className="car-control" /></label>
          {rowIds.length > 1 && <button type="button" className="service-log-delete sm:mb-2" aria-label={`Убрать работу ${index + 1}`} onClick={() => setRowIds((previous) => previous.filter((id) => id !== rowId))}><Trash2 size={19} strokeWidth={1} aria-hidden="true" /></button>}
        </div>)}
        {rowIds.length < 50 && <button type="button" className="service-log-open justify-self-start" onClick={() => {
          const rowId = nextRowId.current++
          setRowIds((previous) => [...previous, rowId])
        }}>Добавить работу</button>}
        <label className="grid gap-2">Сервис<input name="service" maxLength={200} className="car-control" /></label>
        <label className="grid gap-2">Пробег, км<input type="number" name="mileage" min={0} max={2_000_000} className="car-control" /></label>
        <label className="grid gap-2">Заметка<textarea name="note" rows={2} maxLength={2000} className="field min-h-20 bg-white" /></label>
        {(formError || error) && <p role="alert" className="text-error">{formError || error}</p>}
        <button type="submit" className="repair-action repair-action-primary disabled:opacity-50">{saving ? 'Сохраняем…' : 'Сохранить запись'}</button>
      </fieldset>
    </form>
  )
}

function RecordDetails({ record }: { record: ServiceRecord }) {
  const date = formatDate(new Date(`${record.service_date}T00:00:00Z`))
  return (
    <dl className="mt-5 grid gap-4 text-sm leading-6 wrap-anywhere">
      <div><dt className="text-muted">Дата обслуживания</dt><dd><time dateTime={record.service_date}>{date}</time></dd></div>
      <div>
        <dt className="text-muted">Работы</dt>
        <dd><ul>{record.works.map(({ name, price }, index) => <li key={index} className="flex flex-wrap justify-between gap-x-4"><span>{name}</span><span>{formatMoney(price)}</span></li>)}</ul></dd>
      </div>
      <div><dt className="text-muted">Общая стоимость</dt><dd className="font-semibold">{formatMoney(record.total)}</dd></div>
      {record.sto_name && <div><dt className="text-muted">Сервис</dt><dd>{record.sto_name}</dd></div>}
      {record.mileage !== null && <div><dt className="text-muted">Пробег</dt><dd>{moneyFormatter.format(record.mileage)} км</dd></div>}
      {record.note && <div><dt className="text-muted">Заметка</dt><dd className="whitespace-pre-wrap">{record.note}</dd></div>}
    </dl>
  )
}
