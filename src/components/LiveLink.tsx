import type { ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { useMatchAccess } from '../hooks/useAccess'

/**
 * Link to the live scoring screen. Only shown to people who may score;
 * a normal player only sees the statistics links.
 */
export default function LiveLink({
  matchId,
  className,
  label,
  children,
  finished,
}: {
  matchId: string
  className?: string
  label?: string
  children: ReactNode
  /** Shown instead for a finished match, e.g. the link to reopen it. */
  finished?: { text: string; label: string; className?: string }
}) {
  const match = useLiveQuery(() => db.matches.get(matchId), [matchId])
  const access = useMatchAccess(match)
  if (access !== 'score') return null
  // A finished match is no longer scored live; the live screen has the button "Heropenen".
  if (match?.finishedAt)
    return finished ? (
      <a href={`#/match/${matchId}`} className={finished.className ?? className} aria-label={finished.label}>
        {finished.text}
      </a>
    ) : null
  return (
    <a href={`#/match/${matchId}`} className={className} aria-label={label}>
      {children}
    </a>
  )
}
