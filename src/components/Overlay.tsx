import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Window on top of the live screen. It starts below the menu bar (so its title
 * never hides behind it), keeps the focus inside and closes with Escape.
 */
export default function Overlay({
  label,
  onClose,
  backdropCloses = false,
  children,
}: {
  label: string
  onClose: () => void
  /** Tapping next to the window closes it (only for windows without input). */
  backdropCloses?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab' || !ref.current) return
      // Tab must not reach the buttons behind the window.
      const items = [
        ...ref.current.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
        ),
      ]
      const at = items.indexOf(document.activeElement as HTMLElement)
      const edge = e.shiftKey ? at <= 0 : at === -1 || at === items.length - 1
      if (!edge || items.length === 0) return
      e.preventDefault()
      items[e.shiftKey ? items.length - 1 : 0].focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      before?.focus?.()
    }
  }, [])

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="fixed inset-x-0 bottom-0 top-[var(--header-h)] z-50 flex items-center justify-center bg-black/70 p-3 outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={backdropCloses ? (e) => e.target === e.currentTarget && onClose() : undefined}
    >
      {children}
    </div>
  )
}
