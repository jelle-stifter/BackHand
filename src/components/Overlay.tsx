import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Window on top of the live screen. It starts below the menu bar (so its title
 * never hides behind it), takes the focus and closes with Escape.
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
