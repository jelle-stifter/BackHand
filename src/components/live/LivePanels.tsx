import { useState } from 'react'
import { formatPenaltyTimes, type ActivePenalty } from '../../lib/clock'
import { ACTION_META, CARD_COLORS } from '../../lib/actions'
import { playerFoulActions, type FoulCardRow, type ScorerRow } from '../../lib/live'
import { formatClock } from '../../lib/time'
import { periodLabel } from '../../lib/periods'
import { textOn } from '../../lib/teamColors'
import PlayerShotsDialog from './PlayerShotsDialog'
import Overlay from '../Overlay'
import type { Action, MatchFormat, Player, Team } from '../../types'

function ScorerList({
  title,
  color,
  rows,
  players,
  onSelect,
}: {
  title: string
  color: string
  rows: ScorerRow[]
  players: Player[]
  onSelect: (playerId: string) => void
}) {
  return (
    <section aria-label={title}>
      <h3
        className="mb-1 inline-block rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wide"
        style={{ background: color, color: textOn(color) }}
      >
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-white/50">Nog geen doelpunten</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => {
            const p = players.find((x) => x.id === r.playerId)
            return (
              <li key={r.playerId}>
               <button
                type="button"
                onClick={() => onSelect(r.playerId)}
                aria-label={`Schotbeelden van #${p?.number ?? '?'} ${p?.name ?? ''}`}
                className="block min-h-11 w-full rounded-md bg-white/5 px-2 py-1.5 text-left text-sm hover:bg-white/15 active:bg-white/20"
               >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">
                    #{p?.number ?? '?'} <span className="font-normal text-white/70">{p?.name}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    <strong>
                      {r.goals}/{r.shots}
                    </strong>{' '}
                    <span className="text-white/70">{Math.round(r.pct * 100)}%</span>
                  </span>
                </div>
                {r.topPosition && (
                  <div className="text-xs text-white/55">{r.topPosition}</div>
                )}
               </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Side panel: top scorers of the opponent above those of our own team. */
export function ScorersPanel({
  opponent,
  own,
  players,
  colors,
  actions,
}: {
  opponent: ScorerRow[]
  own: ScorerRow[]
  players: Player[]
  colors: { own: string; opp: string }
  /** De acties van deze wedstrijd, voor de schotbeelden van een speler. */
  actions: Action[]
}) {
  const [selected, setSelected] = useState<string | null>(null)
  return (
    <aside
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-xl bg-black/25 p-3"
      aria-label="Topscorers"
    >
      <ScorerList title="Tegenstander" color={colors.opp} rows={opponent} players={players} onSelect={setSelected} />
      <ScorerList title="Eigen team" color={colors.own} rows={own} players={players} onSelect={setSelected} />
      <p className="text-xs text-white/45">Tik op een speler voor de schotbeelden.</p>
      {selected && (
        <PlayerShotsDialog playerId={selected} players={players} actions={actions} onClose={() => setSelected(null)} />
      )}
    </aside>
  )
}

/** Running 2-minute suspensions, e.g. "#12 uit 6:10, terug 8:10, nog 1:30". */
export function PenaltyList({
  penalties,
  players,
  teams,
  colors,
  ownTeamId,
}: {
  penalties: ActivePenalty[]
  players: Player[]
  teams: Team[]
  colors: { own: string; opp: string }
  ownTeamId: string
}) {
  return (
    <section
      className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-black/25 p-3"
      aria-label="Lopende 2-minutenstraffen"
    >
      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-white/60">2 minuten <span className="font-normal normal-case tracking-normal">· gespeelde tijd</span></h3>
      {penalties.length === 0 ? (
        <p className="text-sm text-white/50">Geen lopende straffen</p>
      ) : (
        <ul className="space-y-1">
          {penalties.map((p) => {
            const player = players.find((x) => x.id === p.playerId)
            const staff = teams.flatMap((t) => t.staff ?? []).find((s) => s.id === p.staffId)
            const who = player ? `#${player.number}` : (staff?.name ?? '?')
            return (
              <li
                key={p.actionId}
                className="flex items-center gap-2 rounded-md bg-white/5 px-2 py-1.5 text-sm"
              >
                <span
                  aria-hidden
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: p.teamId === ownTeamId ? colors.own : colors.opp }}
                />
                <span>
                  <strong>{who}</strong>
                  {p.count > 1 ? ` (${p.count}×2 min)` : ''} {formatPenaltyTimes(p)}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const CARD_BADGES: { key: 'yellow' | 'suspensions' | 'red' | 'blue'; label: string; bg: string; fg: string }[] = [
  { key: 'yellow', label: 'Gele kaart', ...CARD_COLORS.yellow_card! },
  { key: 'suspensions', label: '2 minuten', ...CARD_COLORS.suspension! },
  { key: 'red', label: 'Rode kaart', ...CARD_COLORS.red_card! },
  { key: 'blue', label: 'Blauwe kaart', ...CARD_COLORS.blue_card! },
]

function FoulList({
  title,
  color,
  rows,
  players,
  onPick,
}: {
  title: string
  color: string
  rows: FoulCardRow[]
  players: Player[]
  onPick: (playerId: string) => void
}) {
  return (
    <section aria-label={title}>
      <h3
        className="mb-1 inline-block rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wide"
        style={{ background: color, color: textOn(color) }}
      >
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-white/50">Nog geen fouten of kaarten</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => {
            const p = players.find((x) => x.id === r.playerId)
            return (
              <li key={r.playerId}>
              <button
                type="button"
                onClick={() => onPick(r.playerId)}
                aria-label={`Fouten van #${p?.number ?? '?'} ${p?.name ?? ''}`}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md bg-white/5 px-2 py-1.5 text-left text-sm hover:bg-white/10"
                style={{ borderLeft: `4px solid ${color}` }}
              >
                <span className="min-w-0 truncate font-semibold">
                  #{p?.number ?? '?'} <span className="font-normal text-white/70">{p?.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 tabular-nums">
                  <strong title="Fouten">{r.fouls}</strong>
                  {CARD_BADGES.map((b) =>
                    r[b.key] > 0 ? (
                      <span
                        key={b.key}
                        title={b.label}
                        className="rounded px-1.5 text-xs font-extrabold"
                        style={{ background: b.bg, color: b.fg }}
                      >
                        {r[b.key]}
                      </span>
                    ) : null,
                  )}
                </span>
              </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** What one player did wrong: counts per kind and every moment, in match order. */
function FoulDetail({
  player,
  color,
  actions,
  format,
  onClose,
}: {
  player: Player | undefined
  color: string
  actions: Action[]
  format: MatchFormat
  onClose: () => void
}) {
  const kinds = [...new Set(actions.map((a) => a.type))]
  return (
    <Overlay label="Fouten van speler" onClose={onClose} backdropCloses>
      <div className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#1f2124] p-4 text-white shadow-2xl">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-xl font-bold" style={{ borderLeft: `6px solid ${color}`, paddingLeft: '0.5rem' }}>
            #{player?.number ?? '?'} {player?.name ?? 'Onbekend'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-lg border border-white/25 px-4 font-semibold hover:bg-white/10"
          >
            Sluiten
          </button>
        </div>
        {actions.length === 0 ? (
          <p className="text-white/60">Geen fouten of kaarten.</p>
        ) : (
          <>
            <ul className="mb-3 flex flex-wrap gap-2">
              {kinds.map((k) => (
                <li
                  key={k}
                  className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold"
                  style={CARD_COLORS[k] ? { background: CARD_COLORS[k]!.bg, color: CARD_COLORS[k]!.fg } : undefined}
                >
                  {ACTION_META[k].label}: {actions.filter((a) => a.type === k).length}
                </li>
              ))}
            </ul>
            <ul className="space-y-1">
              {actions.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center gap-3 rounded-md bg-white/5 px-3 py-2 text-sm"
                  style={CARD_COLORS[a.type] ? { background: CARD_COLORS[a.type]!.bg, color: CARD_COLORS[a.type]!.fg } : undefined}
                >
                  <span className="tabular-nums opacity-70">{formatClock(a.matchClockMs)}</span>
                  <span className="font-semibold">{ACTION_META[a.type].label}</span>
                  <span className="ml-auto text-xs opacity-60">{periodLabel(format, a.period)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Overlay>
  )
}

/** Side panel: mistakes (bold number) and cards per player, who makes the most mistakes. Tap a player for the details. */
export function FoulsPanel({
  opponent,
  own,
  players,
  actions,
  colors,
  format,
}: {
  opponent: FoulCardRow[]
  own: FoulCardRow[]
  players: Player[]
  actions: Action[]
  format: MatchFormat
  colors: { own: string; opp: string }
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const pickedPlayer = players.find((p) => p.id === picked)
  return (
    <aside
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-xl bg-black/25 p-3"
      aria-label="Fouten en kaarten per speler"
    >
      <h2 className="text-xs font-bold uppercase tracking-widest text-white/60">Fouten en kaarten</h2>
      <FoulList title="Tegenstander" color={colors.opp} rows={opponent} players={players} onPick={setPicked} />
      <FoulList title="Eigen team" color={colors.own} rows={own} players={players} onPick={setPicked} />
      {picked !== null && (
        <FoulDetail
          player={pickedPlayer}
          color={pickedPlayer && own.some((r) => r.playerId === picked) ? colors.own : colors.opp}
          actions={playerFoulActions(actions, picked)}
          format={format}
          onClose={() => setPicked(null)}
        />
      )}
    </aside>
  )
}
