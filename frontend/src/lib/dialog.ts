import type { MouseEvent } from 'react'

export function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
  const dialog = event.currentTarget
  if (event.target !== dialog) return
  // Отступы внутри окна тоже относятся к dialog. Закрываем только по клику за его границами.
  const { top, bottom, left, right } = dialog.getBoundingClientRect()
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    dialog.close()
  }
}
