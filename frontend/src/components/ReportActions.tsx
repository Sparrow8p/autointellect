import { useEffect, useRef, useState } from 'react'
import { Download, FileText, X } from 'lucide-react'
import { serviceReport, errorMessage } from '../lib/api'
import { closeOnBackdrop } from '../lib/dialog'

export function ReportActions({ carId, empty }: { carId: number; empty: boolean }) {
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
    if (active.current) return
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

  return <section aria-label="Отчёт об обслуживании" className="flex flex-wrap items-center gap-3 rounded-xl bg-sage p-4 text-sm">
    <div className="mr-auto">
      <h2 className="font-semibold text-forest">История обслуживания</h2>
      <p className="mt-1 text-muted">{empty ? 'Пустой бланк для печати' : 'Все записи выбранного автомобиля'}</p>
    </div>
    <button className="inline-flex min-h-11 items-center gap-2 font-semibold text-forest" disabled={pending} onClick={() => generate(false)}>
      <FileText size={18} aria-hidden="true" />Посмотреть отчёт
    </button>
    <button className="primary-button" disabled={pending} onClick={() => generate(true)}>
      <Download size={18} aria-hidden="true" />Скачать PDF
    </button>
    {pending && <p className="w-full" role="status">Формируем отчёт…</p>}
    {error && <p className="w-full text-error" role="alert">{error}</p>}
    <dialog ref={dialog} onClose={() => setPreview('')} onClick={closeOnBackdrop}
      aria-label="Отчёт об обслуживании" className="history-dialog max-w-4xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <a className="text-forest underline" href={preview || undefined} download={filename}>Скачать PDF</a>
        <button aria-label="Закрыть отчёт" className="history-dialog-close" onClick={() => dialog.current?.close()}><X /></button>
      </div>
      {preview && <iframe title="История обслуживания" className="h-[70dvh] w-full" src={preview} />}
    </dialog>
  </section>
}
