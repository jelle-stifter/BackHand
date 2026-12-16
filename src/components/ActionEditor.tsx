import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { HALF_MS, periodStartMs } from '../lib/clock'
import { periodLabel } from '../lib/periods'
import { formatClock } from '../lib/time'
import { repo } from '../db/repo'
import { ACTION_META, KEEPER_FACED_TYPES } from '../lib/actions'
import { POSITION_ROWS, positionLabel } from '../lib/positions'
import { ownTeamId } from '../lib/ownTeam'
import { ACTION_TYPES, type Action, type ActionType, type Match, type PositionCode, type Player, type TodoField } from '../types'

const POSITION_TYPES: ActionType[] = ['goal', 'penalty_goal', 'shot', 'off_target', 'save', 'block']
/** Stop and block have a shooter (the opponent whose shot was stopped). */
const SHOOTER_TYPES: ActionType[] = ['save', 'block']

/**
 * Change one action: type, player, keeper, shooter (after a stop) and
 * position. Empty = still to fill in. Used in the live history and in the
 * report ("Nog invullen").
 */
export default function ActionEditor({
  action,
  match,
  players,
  dark = false,
  onClose,
}: {
  action: Action
  match: Match
  players: Player[]
  dark?: boolean
  onClose: () => void
}) {
  const [type, setType] = useState<ActionType>(action.type)
  const [playerId, setPlayerId] = useState(action.playerId)
  const [keeperId, setKeeperId] = useState(action.goalkeeperId ?? '')
  const [shooterId, setShooterId] = useState(action.shooterId ?? '')
  // '' = still to fill in, '-' = no assist, else the player who gave it.
  const [assist, setAssist] = useState(
    action.assistId ?? (action.todo?.includes('assist') ? '' : '-'),
  )
  const [position, setPosition] = useState<PositionCode | ''>(action.position ?? '')
  const [fouledId, setFouledId] = useState(action.fouledId ?? '')
  const [foulerId, setFoulerId] = useState(action.foulerId ?? '')
  const [teamId, setTeamId] = useState(action.teamId)
  const [period, setPeriod] = useState(action.period)
  const [time, setTime] = useState(formatClock(action.matchClockMs))
  const [error, setError] = useState('')
  const teams = useLiveQuery(() => db.teams.bulkGet([match.homeTeamId, match.awayTeamId]), [match.homeTeamId, match.awayTeamId])
  const teamChanged = teamId !== action.teamId

  /** A shot on goal gets the keeper on court as default. */
  function changeType(next: ActionType) {
    setType(next)
    if (KEEPER_FACED_TYPES.includes(next) && !KEEPER_FACED_TYPES.includes(type) && !keeperId)
      setKeeperId(match.activeGoalkeeper[teamId === match.homeTeamId ? 'away' : 'home'] ?? '')
  }

  /** Another team: the chosen people belong to the old one. */
  function changeTeam(next: string) {
    setTeamId(next)
    const back = next === action.teamId
    setPlayerId(back ? action.playerId : '')
    // Default for the other direction: the keeper on court of the team that now faces the shot.
    setKeeperId(back ? (action.goalkeeperId ?? '') : (match.activeGoalkeeper[next === match.homeTeamId ? 'away' : 'home'] ?? ''))
    setShooterId(back ? (action.shooterId ?? '') : '')
    setAssist(back ? (action.assistId ?? (action.todo?.includes('assist') ? '' : '-')) : '-')
    setFouledId(back ? (action.fouledId ?? '') : '')
    setFoulerId(back ? (action.foulerId ?? '') : '')
  }

  /** "mm:ss" played; null (with a message) when it does not fit in the chosen half. */
  function parsedTime(): number | null {
    if (time === formatClock(action.matchClockMs) && period === action.period) return action.matchClockMs
    const m = /^(\d{1,3}):([0-5]\d)$/.exec(time.trim())
    const ms = m ? (Number(m[1]) * 60 + Number(m[2])) * 1000 : NaN
    const from = periodStartMs(period)
    if (match.format === 2 && !(ms >= from && ms <= from + HALF_MS)) {
      setError(`Vul de gespeelde tijd in tussen ${formatClock(from)} en ${formatClock(from + HALF_MS)}.`)
      return null
    }
    if (Number.isNaN(ms)) {
      setError('Vul de tijd in als minuten:seconden, bijv. 12:34.')
      return null
    }
    return ms
  }

  const mine = players.filter((p) => p.teamId === teamId).sort((a, b) => a.number - b.number)
  const opposingId = teamId === match.homeTeamId ? match.awayTeamId : match.homeTeamId
  const opposing = players.filter((p) => p.teamId === opposingId).sort((a, b) => a.number - b.number)
  const label = (p: Player) => `#${p.number} ${p.name}`
  const faced = KEEPER_FACED_TYPES.includes(type)
  const isStaff = Boolean(action.staffId)
  const hasFoul =
    type.startsWith('penalty_') &&
    Boolean(action.fouledId || action.foulerId || action.todo?.includes('fouled') || action.todo?.includes('fouler'))
  // Only goals of our own team have an assist (unless one is stored or was skipped).
  const hasAssist =
    type === 'goal' &&
    (teamId === ownTeamId(match) || Boolean(action.assistId) || Boolean(action.todo?.includes('assist')))

  async function save() {
    const matchClockMs = parsedTime()
    if (matchClockMs === null) return
    // A field set (back) to "Nog invullen" must show up in that list.
    const todo = new Set<TodoField>(action.todo ?? [])
    const emptied = (field: TodoField, before: string | undefined, now: string, shown: boolean) => {
      if (shown && before && !now) todo.add(field)
    }
    emptied('speler', action.playerId, playerId, !isStaff)
    emptied('keeper', action.goalkeeperId, keeperId, faced)
    emptied('schutter', action.shooterId, shooterId, SHOOTER_TYPES.includes(type))
    emptied('fouled', action.fouledId, fouledId, hasFoul)
    emptied('fouler', action.foulerId, foulerId, hasFoul)
    if (hasAssist) {
      // Choosing "Geen assist" or a player ends the "nog invullen" of the assist.
      if (assist === '') todo.add('assist')
      else todo.delete('assist')
    }
    try {
      await repo.updateAction(action.id, {
        type,
        playerId,
        teamId,
        period,
        matchClockMs,
        ...(teamChanged
          ? {
              assistId: undefined,
              shooterId: undefined,
              fouledId: undefined,
              foulerId: undefined,
              ...(faced ? {} : { goalkeeperId: undefined }),
            }
          : {}),
        ...(faced ? { goalkeeperId: keeperId } : {}),
        ...(SHOOTER_TYPES.includes(type)
          ? { shooterId: shooterId || undefined }
          : action.shooterId
            ? { shooterId: undefined }
            : {}),
        // "Geen" removes a stored position, and with it the spot on the court.
        ...(POSITION_TYPES.includes(type)
          ? position
            ? { position }
            : action.position
              ? { position: undefined, x: undefined, y: undefined }
              : {}
          : {}),
        ...(hasFoul ? { fouledId: fouledId || undefined, foulerId: foulerId || undefined } : {}),
        ...(hasAssist ? { assistId: assist === '' || assist === '-' ? undefined : assist } : {}),
        todo: todo.size > 0 ? [...todo] : undefined,
      })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opslaan mislukt')
    }
  }

  async function remove() {
    if (!confirm('Deze actie verwijderen? De stand wordt opnieuw berekend.')) return
    await repo.deleteAction(action.id)
    onClose()
  }

  const field = dark
    ? 'min-h-11 w-full rounded-lg border border-white/20 bg-black/30 px-2 text-white'
    : 'field w-full'
  const lbl = dark ? 'block text-sm font-semibold text-white/80' : 'label'
  const btn = dark
    ? 'min-h-11 rounded-lg border border-white/30 px-4 font-semibold hover:bg-white/10'
    : 'btn'

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={lbl}>
          Type
          <select className={field} value={type} onChange={(e) => changeType(e.target.value as ActionType)}>
            {ACTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACTION_META[t].label}
              </option>
            ))}
          </select>
        </label>
        {!isStaff && (
          <label className={lbl}>
            Team
            <select className={field} value={teamId} onChange={(e) => changeTeam(e.target.value)}>
              {[match.homeTeamId, match.awayTeamId].map((id, i) => (
                <option key={id} value={id}>
                  {teams?.[i]?.name ?? '…'}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={lbl}>
          Helft
          <select className={field} value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
            {Array.from({ length: match.format }, (_, i) => (
              <option key={i} value={i + 1}>
                {periodLabel(match.format, i + 1)}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Gespeelde tijd (mm:ss)
          <input className={field} inputMode="numeric" value={time} onChange={(e) => { setTime(e.target.value); setError('') }} />
        </label>
        {!isStaff && (
          <label className={lbl}>
            {type === 'save' ? 'Keeper' : type === 'block' ? 'Speler die blokte' : 'Speler'}
            <select className={field} value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
              <option value="">Nog invullen</option>
              {mine.map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        {faced && (
          <label className={lbl}>
            Keeper
            <select className={field} value={keeperId} onChange={(e) => setKeeperId(e.target.value)}>
              <option value="">Nog invullen</option>
              {opposing.map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p)}
                  {p.isGoalkeeper ? ' (keeper)' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {SHOOTER_TYPES.includes(type) && (
          <label className={lbl}>
            Schutter
            <select className={field} value={shooterId} onChange={(e) => setShooterId(e.target.value)}>
              <option value="">Nog invullen</option>
              {opposing.map((p) => (
                <option key={p.id} value={p.id}>
                  {label(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        {hasFoul && (
          <>
            <label className={lbl}>
              Fout op
              <select className={field} value={fouledId} onChange={(e) => setFouledId(e.target.value)}>
                <option value="">Nog invullen</option>
                {mine.map((p) => (
                  <option key={p.id} value={p.id}>
                    {label(p)}
                  </option>
                ))}
              </select>
            </label>
            <label className={lbl}>
              Fout door
              <select className={field} value={foulerId} onChange={(e) => setFoulerId(e.target.value)}>
                <option value="">Nog invullen</option>
                {opposing.map((p) => (
                  <option key={p.id} value={p.id}>
                    {label(p)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {hasAssist && (
          <label className={lbl}>
            Assist
            <select className={field} value={assist} onChange={(e) => setAssist(e.target.value)}>
              <option value="">Nog invullen</option>
              <option value="-">Geen assist</option>
              {mine
                .filter((p) => p.id !== playerId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {label(p)}
                  </option>
                ))}
            </select>
          </label>
        )}
        {POSITION_TYPES.includes(type) && (
          <label className={lbl}>
            Positie
            <select
              className={field}
              value={position}
              onChange={(e) => setPosition(e.target.value as PositionCode | '')}
            >
              <option value="">{action.todo?.includes('positie') ? 'Nog invullen' : 'Geen'}</option>
              {/* An older action may still have "7 meter" (P): keep it selectable. */}
              {[...POSITION_ROWS.flat(), ...(action.position === 'P' ? (['P'] as const) : [])].map((code) => (
                <option key={code} value={code}>
                  {code} · {positionLabel(code)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {error && <p role="alert" className={dark ? 'text-sm font-semibold text-red-300' : 'alert'}>{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={dark ? `${btn} bg-white/15` : 'btn btn-primary'} onClick={() => void save()}>
          Opslaan
        </button>
        <button type="button" className={btn} onClick={onClose}>
          Annuleer
        </button>
        <button
          type="button"
          className={dark ? `${btn} ml-auto border-red-400/60 text-red-200` : 'btn btn-danger ml-auto'}
          onClick={() => void remove()}
        >
          Verwijderen
        </button>
      </div>
    </div>
  )
}
