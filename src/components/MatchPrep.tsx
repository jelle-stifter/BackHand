import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { repo } from '../db/repo'
import { opponentTeamId, ownTeamId } from '../lib/ownTeam'
import {
  ABSENCE_LABEL,
  ABSENCE_REASONS,
  cleanPenaltyTakers,
  playingPlayers,
  setAbsence,
  setPenaltyTaker,
  validateOpponentInput,
} from '../lib/prep'
import { ignoreSecondClick } from '../lib/forms'
import { PLAYER_POSITIONS, normalizePosition } from '../lib/positions'
import type { AbsenceReason, Match, TodoField } from '../types'

/** Questions on the live screen that can be skipped beforehand and filled in after the match. */
const DEFER_OPTIONS: { field: TodoField; label: string }[] = [
  { field: 'positie', label: 'Positie (bij doelpunt, Miss, Niet op doel, Stop en Block)' },
  { field: 'assist', label: 'Assist' },
  { field: 'schutter', label: 'Schutter (bij Stop en Block)' },
  { field: 'keeper', label: 'Keeper (bij Stop en 7 meter)' },
]

/** Code of a player's position; older free-text positions are recognised when they match. */
const known = (p: { positionCode?: string; position: string }) => {
  if (p.positionCode) return p.positionCode
  const r = normalizePosition(p.position)
  return r.ok ? (r.code ?? '') : ''
}

/** Dropdown with the names of the positions (the same ones as for a goal). */
function PositionSelect({
  value,
  onChange,
  label,
  legacy = '',
}: {
  value: string
  onChange: (code: string) => void
  label: string
  /** Older free-text position that has no code yet. */
  legacy?: string
}) {
  return (
    <select className="field w-full" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{legacy ? `${legacy} (kies een positie)` : 'Geen positie'}</option>
      {PLAYER_POSITIONS.map((p) => (
        <option key={p.code} value={p.code}>
          {p.label} ({p.code})
        </option>
      ))}
    </select>
  )
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Er ging iets mis')

/**
 * Before the match: who plays (and why the others do not), the coach's own
 * top 3 penalty takers, and the opponent's players (they can also be added
 * during the match).
 */
export default function MatchPrep({ match }: { match: Match }) {
  const ownId = ownTeamId(match)
  const oppId = opponentTeamId(match)
  const own = useLiveQuery(() => db.players.where('teamId').equals(ownId).sortBy('number'), [ownId])
  const opp = useLiveQuery(() => db.players.where('teamId').equals(oppId).sortBy('number'), [oppId])
  const ownTeam = useLiveQuery(() => db.teams.get(ownId), [ownId])
  const oppTeam = useLiveQuery(() => db.teams.get(oppId), [oppId])
  const [error, setError] = useState('')
  const [oppError, setOppError] = useState('')
  const [num, setNum] = useState('')
  const [name, setName] = useState('')
  const [pos, setPos] = useState('')

  async function run(fn: () => Promise<unknown>) {
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  const playing = playingPlayers(match, own ?? [])
  const takers = cleanPenaltyTakers(match.penaltyTakers, match.absent)

  function changeAbsence(playerId: string, value: string) {
    const absent = setAbsence(match.absent, playerId, value === '' ? null : (value as AbsenceReason))
    void run(() =>
      repo.updateMatch(match.id, {
        absent,
        // Someone who does not play cannot be a penalty taker.
        penaltyTakers: cleanPenaltyTakers(match.penaltyTakers, absent),
      }),
    )
  }

  function changeTaker(slot: number, playerId: string) {
    void run(() =>
      repo.updateMatch(match.id, { penaltyTakers: setPenaltyTaker(takers, slot, playerId) }),
    )
  }

  async function addOpponent(e: FormEvent) {
    e.preventDefault()
    const check = validateOpponentInput((opp ?? []).map((p) => p.number), num, pos)
    if (!check.ok) return setOppError(check.error)
    setOppError('')
    try {
      await repo.addPlayer({
        teamId: oppId,
        name: name.trim() || `Speler ${check.number}`,
        number: check.number,
        position: check.position,
        isGoalkeeper: false,
      })
      setNum('')
      setName('')
      setPos('')
    } catch (e) {
      setOppError(errorMessage(e))
    }
  }

  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}

      <section aria-label="Eigen team">
        <h4 className="section-title mb-2">Eigen team: {ownTeam?.name ?? '…'}</h4>
        {own && own.length === 0 ? (
          <p className="text-slate-600">
            Dit team heeft nog geen spelers. Voeg ze toe onder{' '}
            <a href="#/teams" className="font-semibold underline">
              Teams
            </a>
            .
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th className="w-16">Nr</th>
                  <th>Naam</th>
                  <th>Positie</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {own?.map((p) => (
                  <tr key={p.id}>
                    <td className="text-lg font-extrabold tabular-nums">{p.number}</td>
                    <td className="font-semibold">{p.name}</td>
                    <td>
                      <PositionSelect
                        value={known(p)}
                        legacy={known(p) ? '' : p.position}
                        label={`Positie van ${p.name}`}
                        onChange={(v) => void run(() => repo.updatePlayer(p.id, { position: v }))}
                      />
                    </td>
                    <td>
                      <select
                        className="field w-full"
                        aria-label={`Status van ${p.name}`}
                        value={match.absent?.[p.id] ?? ''}
                        onChange={(e) => changeAbsence(p.id, e.target.value)}
                      >
                        <option value="">Speelt</option>
                        {ABSENCE_REASONS.map((r) => (
                          <option key={r} value={r}>
                            {ABSENCE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-sm text-slate-600">
          {playing.length} van {own?.length ?? 0} spelers spelen.
        </p>
      </section>

      <section aria-label="Penaltyschutters">
        <h4 className="section-title mb-2">Top 3 penaltyschutters</h4>
        <div className="grid gap-2 sm:grid-cols-3">
          {[0, 1, 2].map((slot) => (
            <label key={slot} className="label">
              {slot + 1}e keuze
              <select
                className="field"
                value={takers[slot] ?? ''}
                onChange={(e) => changeTaker(slot, e.target.value)}
              >
                <option value="">Geen</option>
                {playing.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.number} {p.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Deze drie staan op het live-scherm bovenaan als snelkeuze bij een 7 meter.
        </p>
      </section>

      <section aria-label="Later invullen">
        <h4 className="section-title mb-2">Later invullen</h4>
        <p className="mb-2 text-sm text-slate-600">
          Kies wat je tijdens de wedstrijd niet wilt invullen. Die vragen worden dan overgeslagen en staan
          na de wedstrijd bij "Nog invullen" in het rapport.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {DEFER_OPTIONS.map((o) => (
            <label key={o.field} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="checkbox"
                checked={match.deferred?.includes(o.field) ?? false}
                onChange={(e) => {
                  const rest = (match.deferred ?? []).filter((f) => f !== o.field)
                  void run(() =>
                    repo.updateMatch(match.id, {
                      deferred: e.target.checked ? [...rest, o.field] : rest,
                    }),
                  )
                }}
              />
              {o.label}
            </label>
          ))}
        </div>
      </section>

      <section aria-label="Tegenstander">
        <h4 className="section-title mb-2">Tegenstander: {oppTeam?.name ?? '…'}</h4>
        <p className="mb-2 text-sm text-slate-600">
          Vaak nog onbekend: vul aan wat je weet. Tijdens de wedstrijd kun je ook een nieuw
          rugnummer toevoegen.
        </p>
        {opp && opp.length > 0 && (
          <ul className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {opp.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1"
              >
                <span className="min-w-8 text-lg font-extrabold tabular-nums">{p.number}</span>
                <span className="min-w-0 flex-1 truncate">
                  {p.name}
                  {p.position ? <span className="text-slate-500"> · {p.position}</span> : null}
                </span>
                <button
                  type="button"
                  className="btn"
                  aria-label={`Verwijder ${p.name}`}
                  onClick={() => void run(() => repo.deletePlayer(p.id))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addOpponent} className="flex flex-wrap items-end gap-2">
          <label className="label w-24">
            Nummer
            <input
              className="field"
              inputMode="numeric"
              value={num}
              onChange={(e) => setNum(e.target.value)}
            />
          </label>
          <label className="label min-w-0 flex-1">
            Naam (optioneel)
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="label w-56">
            Positie (optioneel)
            <PositionSelect value={pos} label="Positie tegenstander" onChange={setPos} />
          </label>
          <button type="submit" className="btn btn-primary" onClick={ignoreSecondClick}>
            Toevoegen
          </button>
        </form>
        {oppError && (
          <p role="alert" className="alert mt-2">
            {oppError}
          </p>
        )}
      </section>
    </div>
  )
}
