import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ShotPicture } from '../ShotOverview'
import { db } from '../../db/schema'
import { KIND_LABEL, KINDS, shotRecords, summarize, type ShotKind } from '../../lib/shotMap'
import type { Action, Player } from '../../types'

/**
 * Alle schotbeelden van één speler in een venster (live scherm, tik op een speler bij de topscorers).
 * Zwart = doelpunt, rood = gestopt of naast. Standaard deze wedstrijd; "Alle wedstrijden" neemt ook eerdere wedstrijden mee.
 */
export default function PlayerShotsDialog({
  playerId,
  players,
  actions,
  onClose,
}: {
  playerId: string
  players: Player[]
  /** De acties van deze wedstrijd. */
  actions: Action[]
  onClose: () => void
}) {
  const [scope, setScope] = useState<'match' | 'all'>('match')
  const [kind, setKind] = useState<ShotKind | 'all'>('all')
  const allActions = useLiveQuery(() => (scope === 'all' ? db.actions.toArray() : []), [scope])
  const allPlayers = useLiveQuery(() => (scope === 'all' ? db.players.toArray() : []), [scope])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const player = players.find((p) => p.id === playerId) ?? allPlayers?.find((p) => p.id === playerId)
  const source = scope === 'all' ? (allActions ?? []) : actions
  const pool = scope === 'all' ? (allPlayers ?? []) : players
  const mine = shotRecords(source, pool).filter((s) => s.playerId === playerId)
  const shown = kind === 'all' ? mine : mine.filter((s) => s.kind === kind)
  const sum = summarize(shown)
  const title = `#${player?.number ?? '?'} ${player?.name ?? ''}`.trim()

  const chip = (on: boolean) =>
    `min-h-11 rounded-lg border px-3 font-semibold ${on ? 'border-white bg-white/25' : 'border-white/25 hover:bg-white/10'}`

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Schotbeelden ${title}`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="max-h-full w-full max-w-4xl overflow-y-auto rounded-2xl border border-white/15 bg-[#1f2124] p-4 text-white shadow-2xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Schotbeelden {title}</h2>
            <p className="text-sm tabular-nums text-white/80" aria-live="polite">
              {sum.total} schot{sum.total === 1 ? '' : 'en'} · <strong>{sum.goals}</strong> doelpunt{sum.goals === 1 ? '' : 'en'} ·{' '}
              <span className="text-red-300">{sum.stops} gestopt · {sum.misses} naast</span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-white/25 px-4 font-semibold hover:bg-white/10">
            Sluiten
          </button>
        </div>

        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filter">
          <button type="button" aria-pressed={scope === 'match'} className={chip(scope === 'match')} onClick={() => setScope('match')}>
            Deze wedstrijd
          </button>
          <button type="button" aria-pressed={scope === 'all'} className={chip(scope === 'all')} onClick={() => setScope('all')}>
            Alle wedstrijden
          </button>
          <span className="mx-1 hidden w-px bg-white/20 sm:block" />
          <button type="button" aria-pressed={kind === 'all'} className={chip(kind === 'all')} onClick={() => setKind('all')}>
            Alle soorten
          </button>
          {KINDS.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} className={chip(kind === k)} onClick={() => setKind(k)}>
              {KIND_LABEL[k]} ({mine.filter((s) => s.kind === k).length})
            </button>
          ))}
        </div>

        {sum.total === 0 ? (
          <p className="py-8 text-center text-white/60">Nog geen schoten van deze speler{kind !== 'all' ? ' met deze keuze' : ''}.</p>
        ) : (
          <ShotPicture shots={shown} label={`Schotbeelden ${title}`} />
        )}
        <p className="mt-3 text-xs text-white/55">
          Zwart = doelpunt, rood = gestopt of naast. Elke lijn loopt van de schietpositie (stip) via de stuit (open cirkel)
          naar het vak in het doel. Alleen wat is ingevuld staat erop.
        </p>
      </div>
    </div>
  )
}
