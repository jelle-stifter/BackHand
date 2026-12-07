import { useState } from 'react'
import { repo } from '../db/repo'
import { ACTION_META, KEEPER_FACED_TYPES } from '../lib/actions'
import { POSITION_ROWS, positionLabel } from '../lib/positions'
import { ownTeamId } from '../lib/ownTeam'
import { ACTION_TYPES, type Action, type ActionType, type Match, type PositionCode, type Player } from '../types'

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
  const [error, setError] = useState('')

  const mine = players.filter((p) => p.teamId === action.teamId).sort((a, b) => a.number - b.number)
  const opposingId = action.teamId === match.homeTeamId ? match.awayTeamId : match.homeTeamId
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
    (action.teamId === ownTeamId(match) || Boolean(action.assistId) || Boolean(action.todo?.includes('assist')))

  async function save() {
    try {
      await repo.updateAction(action.id, {
        type,
        playerId,
        ...(faced ? { goalkeeperId: keeperId } : {}),
        ...(SHOOTER_TYPES.includes(action.type) ? { shooterId: shooterId || undefined } : {}),
        // "Geen" removes a stored position, and with it the spot on the court.
        ...(POSITION_TYPES.includes(type)
          ? position
            ? { position }
            : action.position
              ? { position: undefined, x: undefined, y: undefined }
              : {}
          : {}),
        ...(hasFoul ? { fouledId: fouledId || undefined, foulerId: foulerId || undefined } : {}),
        ...(hasAssist
          ? {
              assistId: assist === '' || assist === '-' ? undefined : assist,
              // Choosing "Geen assist" or a player ends the "nog invullen" of the assist.
              todo: ((action.todo ?? []).filter((f) => f !== 'assist' || assist === '').length > 0
                ? (action.todo ?? []).filter((f) => f !== 'assist' || assist === '')
                : undefined),
            }
          : {}),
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
          <select className={field} value={type} onChange={(e) => setType(e.target.value as ActionType)}>
            {ACTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACTION_META[t].label}
              </option>
            ))}
          </select>
        </label>
        {!isStaff && (
          <label className={lbl}>
            {action.type === 'save' ? 'Keeper' : action.type === 'block' ? 'Speler die blokte' : 'Speler'}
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
        {SHOOTER_TYPES.includes(action.type) && (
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
      {error && <p className={dark ? 'text-sm font-semibold text-red-300' : 'alert'}>{error}</p>}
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
