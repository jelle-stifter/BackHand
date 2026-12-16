import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import MatchReport from '../components/MatchReport'
import ShotOverview from '../components/ShotOverview'
import ShotSheets from '../components/ShotSheets'
import { shotRecords } from '../lib/shotMap'
import { useMatchAccess } from '../hooks/useAccess'
import { KeeperGoalSection, MatchNotes, ShotsSection, TodoSection } from '../components/ReportSections'

/**
 * Match report. The report itself (front and back, printable on one A4 sheet)
 * is MatchReport. Below it, on screen only, the post-match editing: fill in
 * what was skipped, goal zones per keeper, notes and the shot cards.
 */
export default function SheetPage({ matchId }: { matchId: string }) {
  const matches = useLiveQuery(
    () => db.matches.where('id').equals(matchId).toArray(),
    [matchId],
  )
  const teams = useLiveQuery(() => db.teams.toArray(), [])
  const match = matches?.[0]
  const players = useLiveQuery(
    async () =>
      match
        ? db.players
            .where('teamId')
            .anyOf(match.homeTeamId, match.awayTeamId)
            .toArray()
        : undefined,
    [match?.homeTeamId, match?.awayTeamId],
  )
  const actions = useLiveQuery(
    () => db.actions.where('matchId').equals(matchId).toArray(),
    [matchId],
  )

  // A normal player reads the report; changes would never reach the team.
  const readOnly = useMatchAccess(match) === 'view'

  // "Schotbeelden afdrukken": for this one print only the shot pictures are on paper.
  const [printShots, setPrintShots] = useState(false)
  useEffect(() => {
    if (!printShots) return
    const done = () => setPrintShots(false)
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [printShots])

  // "Schotbeelden per speler (PDF)": A4 staand, een pagina per soort schot.
  const [printSheets, setPrintSheets] = useState(false)
  useEffect(() => {
    if (!printSheets) return
    const done = () => setPrintSheets(false)
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [printSheets])

  if (matches === undefined || !teams || !actions) return null
  if (!match)
    return (
      <div className="card">
        <p>
          Wedstrijd niet gevonden.{' '}
          <a href="#/matches" className="font-semibold underline">
            Terug naar wedstrijden
          </a>
        </p>
      </div>
    )

  // Wait for the players: otherwise a quick print shows "?" and empty tables.
  if (!players) return null

  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? '?'

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <a href={`#/stats/${match.id}`} className="text-sm font-semibold underline">
          ← Statistieken
        </a>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => setPrintShots(true)}>
            Schotbeelden afdrukken
          </button>
          <button className="btn" onClick={() => setPrintSheets(true)}>
            Schotbeelden per speler (PDF)
          </button>
          <button className="btn btn-primary" onClick={() => window.print()}>
            Rapport afdrukken
          </button>
        </div>
      </div>

      {printSheets && (
        <ShotSheets
          match={match}
          teamName={teamName}
          players={players}
          shots={shotRecords(actions, players)}
        />
      )}

      <div className={printShots || printSheets ? 'no-print' : undefined}>
        <MatchReport match={match} teams={teams} players={players} actions={actions} />
      </div>

      {/* On screen only: the printed report is exactly two A4 pages. */}
      <div className={printShots && !printSheets ? undefined : 'no-print'}>
        <ShotOverview
          shots={shotRecords(actions, players)}
          players={players}
          teamName={teamName}
          teamIds={[match.homeTeamId, match.awayTeamId]}
          title="Schotbeelden"
        />
      </div>
      <div className="no-print space-y-6">

        {!readOnly && <TodoSection match={match} actions={actions} players={players} teamName={teamName} />}

        <KeeperGoalSection actions={actions} players={players} />

        <MatchNotes match={match} readOnly={readOnly} />

        <ShotsSection
          actions={actions}
          players={players}
          teamName={teamName}
          teamIds={[match.homeTeamId, match.awayTeamId]}
          readOnly={readOnly}
        />

        <p className="text-center text-xs text-slate-500">
          Schotpercentage = totaal doelpunten / totaal schoten (doelpunten + gestopte schoten + missers + niet op doel +
          7m-schoten). Gemaakt met Backhand.
        </p>
      </div>
    </div>
  )
}
