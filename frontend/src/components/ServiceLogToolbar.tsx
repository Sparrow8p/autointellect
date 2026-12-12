import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Download, FileText, LoaderCircle, X } from 'lucide-react'
import { serviceReport, errorMessage } from '../lib/api'
import { closeOnBackdrop } from '../lib/dialog'

export function ServiceLogToolbar({ carId, empty, searchControl, addControl }: {
  carId?: number
  empty: boolean
  searchControl: ReactNode
  addControl: ReactNode
}) {
  const [preview, setPreview] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const filename = 'service-report-' + carId + '.pdf'

  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => {
    if (!preview) return
    dialog.current?.showModal()
    return () => URL.revokeObjectURL(preview)
  }, [preview])

  async function generate(download: boolean) {
    if (carId === undefined || active.current) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setError('')
    try {
      const file = await serviceReport(carId, controller.signal)
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(file)
      if (download) {
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        document.body.append(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      } else setPreview(url)
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorMessage(reason))
    } finally {
      active.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return <>
    {carId !== undefined && <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
      <p className="text-muted">{empty ? 'Пустой бланк для печати' : 'Все записи выбранного автомобиля'}</p>
      <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded font-semibold text-forest enabled:hover:underline disabled:text-muted"
        disabled={pending} onClick={() => generate(false)}>
        <FileText size={18} aria-hidden="true" />Посмотреть отчёт
      </button>
    </div>}
    <div className="service-log-toolbar">
      {searchControl}
      {carId !== undefined && <button type="button" className="repair-action service-log-pdf" disabled={pending} onClick={() => generate(true)}>
        {pending ? <><LoaderCircle size={20} strokeWidth={1.5} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />Формируем отчёт…</>
          : <><Download size={20} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />Скачать PDF-отчёт</>}
      </button>}
      {addControl}
    </div>
    {carId !== undefined && <>
      <span className="sr-only" role="status">{pending ? 'Формируем отчёт…' : ''}</span>
      {error && <p className="text-sm text-error" role="alert">{error}</p>}
      <dialog ref={dialog} onClose={() => setPreview('')} onClick={closeOnBackdrop}
        aria-label="Отчёт об обслуживании" className="history-dialog max-w-4xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <a className="text-forest underline" href={preview || undefined} download={filename}>Скачать PDF</a>
          <button type="button" aria-label="Закрыть отчёт" className="history-dialog-close" onClick={() => dialog.current?.close()}><X aria-hidden="true" /></button>
        </div>
        {preview && <iframe title="История обслуживания" className="h-[70dvh] w-full" src={preview} />}
      </dialog>
    </>}
  </>
}
