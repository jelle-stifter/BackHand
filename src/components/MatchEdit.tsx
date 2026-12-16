import { useState, type FormEvent } from 'react'
import { repo } from '../db/repo'
import { colorsTooClose, matchColors, TEAM_COLORS } from '../lib/teamColors'
import type { Match, Side, Team } from '../types'

/** Change a match that already exists: date, time, place, colours, home or away and (before the start) the opponent. */
export default function MatchEdit({
  match,
  teams,
  started,
  onClose,
}: {
  match: Match
  teams: Team[]
  /** With actions or a started clock the opponent cannot change any more. */
  started: boolean
  onClose: () => void
}) {
  const ownSide: Side = match.ownSide ?? 'home'
  const ownId = ownSide === 'home' ? match.homeTeamId : match.awayTeamId
  const colors = matchColors(match)
  const [date, setDate] = useState(match.date)
  const [time, setTime] = useState(match.time ?? '')
  const [location, setLocation] = useState(match.location ?? '')
  const [side, setSide] = useState<Side>(ownSide)
  const [oppId, setOppId] = useState(ownSide === 'home' ? match.awayTeamId : match.homeTeamId)
  const [ownColor, setOwnColor] = useState(ownSide === 'home' ? colors.home : colors.away)
  const [oppColor, setOppColor] = useState(ownSide === 'home' ? colors.away : colors.home)
  const [error, setError] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!date) return setError('Kies een datum.')
    if (colorsTooClose(ownColor, oppColor) && !confirm('De teamkleuren lijken erg op elkaar. Ben je zeker?')) return
    const home = side === 'home'
    // Keepers stay with their team when home and away are swapped.
    const keeper = match.activeGoalkeeper
    const ownKeeper = ownSide === 'home' ? keeper.home : keeper.away
    const oppKeeper = oppId === (ownSide === 'home' ? match.awayTeamId : match.homeTeamId)
      ? ownSide === 'home' ? keeper.away : keeper.home
      : undefined
    try {
      await repo.updateMatch(match.id, {
        date,
        time: time || undefined,
        location: location.trim() || undefined,
        ownSide: side,
        homeTeamId: home ? ownId : oppId,
        awayTeamId: home ? oppId : ownId,
        homeColor: home ? ownColor : oppColor,
        awayColor: home ? oppColor : ownColor,
        opponentColor: undefined,
        // Our team keeps attacking the same way on screen.
        ...(side !== ownSide ? { homeAttacksRight: !(match.homeAttacksRight ?? true) } : {}),
        activeGoalkeeper: home ? { home: ownKeeper, away: oppKeeper } : { home: oppKeeper, away: ownKeeper },
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Opslaan mislukt')
    }
  }

  const colorSelect = (label: string, value: string, onChange: (hex: string) => void) => (
    <label className="label">
      {label}
      <span className="flex items-center gap-2">
        <span aria-hidden className="h-8 w-8 shrink-0 rounded-full border border-slate-300" style={{ background: value }} />
        <select className="field w-full" value={value} onChange={(e) => onChange(e.target.value)}>
          {!TEAM_COLORS.some((c) => c.hex === value) && <option value={value}>Huidige kleur</option>}
          {TEAM_COLORS.map((c) => (
            <option key={c.hex} value={c.hex}>
              {c.name}
            </option>
          ))}
        </select>
      </span>
    </label>
  )

  return (
    <form onSubmit={save} className="space-y-3 p-2" aria-label="Wedstrijd wijzigen">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="label">
          Datum
          <input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="label">
          Tijdstip
          <input className="field" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label className="label">
          Plaats
          <input className="field" maxLength={60} value={location} onChange={(e) => setLocation(e.target.value)} />
        </label>
        <label className="label">
          Tegenstander
          <select className="field" value={oppId} disabled={started} onChange={(e) => setOppId(e.target.value)}>
            {teams.filter((t) => t.id !== ownId).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="label">
          Ons team speelt
          <select className="field" value={side} onChange={(e) => setSide(e.target.value as Side)}>
            <option value="home">Thuis</option>
            <option value="away">Uit</option>
          </select>
        </label>
        <span />
        {colorSelect('Kleur ons team', ownColor, setOwnColor)}
        {colorSelect('Kleur tegenstander', oppColor, setOppColor)}
      </div>
      {started && <p className="text-sm text-slate-600">De wedstrijd is begonnen: de tegenstander ligt vast.</p>}
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary">
          Opslaan
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Annuleer
        </button>
      </div>
    </form>
  )
}
