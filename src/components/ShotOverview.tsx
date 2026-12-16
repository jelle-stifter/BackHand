import { useMemo, useState } from 'react'
import { area, H, ROT, VB, VH, VW, W } from './HalfCourt'
import { CELL_NAMES } from '../lib/shots'
import { KIND_LABEL, KINDS, shotLine, summarize, type ShotKind, type ShotRecord } from '../lib/shotMap'
import type { Player } from '../types'

const BLACK = '#111827'
const RED = '#dc2626'
const colorOf = (s: ShotRecord) => (s.outcome === 'goal' ? BLACK : RED)

/** Alle schoten over elkaar op het halve veld (doel bovenaan) en in het doel van 3x3 vakken. */
export function ShotPicture({ shots, label, compact = false }: { shots: ShotRecord[]; label: string; compact?: boolean }) {
  const pts = (list: { x: number; y: number }[]) => list.map((p) => `${p.x * W},${p.y * H}`).join(' ')
  // Zwart bovenop rood, zodat een doelpunt nooit onder een stop verdwijnt.
  const ordered = [...shots].sort((a, b) => Number(a.outcome === 'goal') - Number(b.outcome === 'goal'))
  const inCell = new Map<number, number>()
  const dots = ordered
    .filter((s) => s.goalCell !== undefined)
    .map((s) => {
      const n = inCell.get(s.goalCell!) ?? 0
      inCell.set(s.goalCell!, n + 1)
      const col = s.goalCell! % 3
      const row = Math.floor(s.goalCell! / 3)
      // Meerdere schoten in een vak komen naast elkaar te staan (4 per rij).
      const cx = col * 40 + 8 + (n % 4) * 8
      const cy = row * 30 + 8 + (Math.floor(n / 4) % 3) * 7
      return { s, cx, cy }
    })
  return (
    <div
      className={compact ? undefined : 'grid items-start gap-4 sm:grid-cols-[minmax(0,26rem)_14rem]'}
      style={compact ? { display: 'grid', gridTemplateColumns: 'minmax(0,3fr) minmax(0,2fr)', gap: '2mm', alignItems: 'center' } : undefined}
    >
      <svg
        viewBox={VB}
        role="img"
        aria-label={label}
        style={{ width: '100%', aspectRatio: `${VW} / ${VH}`, display: 'block', background: '#f3f4f6' }}
      >
        <g transform={ROT}>
          <g fill="none" stroke="#4b5563" strokeWidth="0.15">
            <rect x="20" y="0" width="20" height="20" />
            <rect x={W} y="8.5" width="0.9" height="3" strokeWidth="0.25" />
            <path d={area(6)} />
            <path d={area(9)} strokeDasharray="0.6 0.5" />
            <line x1={W - 7} y1="9.5" x2={W - 7} y2="10.5" />
          </g>
          {ordered.map((s) => {
            const line = shotLine(s)
            return (
              <g key={s.id} opacity="0.7">
                {line.length > 1 && (
                  <polyline
                    points={pts(line)}
                    fill="none"
                    stroke={colorOf(s)}
                    strokeWidth="0.22"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {s.shooter && <circle cx={s.shooter.x * W} cy={s.shooter.y * H} r="0.5" fill={colorOf(s)} stroke="#fff" strokeWidth="0.12" />}
                {s.bounce && <circle cx={s.bounce.x * W} cy={s.bounce.y * H} r="0.35" fill="#fff" stroke={colorOf(s)} strokeWidth="0.15" />}
              </g>
            )
          })}
        </g>
      </svg>
      <div>
        <svg viewBox="-6 -6 132 102" role="img" aria-label={`${label}: doel, gezien vanuit de schutter`} style={{ width: '100%', display: 'block' }}>
          <rect x="0" y="0" width="120" height="90" fill="#fff" stroke="#374151" strokeWidth="5" />
          {[1, 2].map((i) => (
            <g key={i} stroke="#d1d5db" strokeWidth="1">
              <line x1={i * 40} y1="0" x2={i * 40} y2="90" />
              <line x1="0" y1={i * 30} x2="120" y2={i * 30} />
            </g>
          ))}
          {dots.map(({ s, cx, cy }) => (
            <circle key={s.id} cx={cx} cy={cy} r="3.2" fill={colorOf(s)} stroke="#fff" strokeWidth="0.8">
              <title>{CELL_NAMES[s.goalCell!]}</title>
            </circle>
          ))}
        </svg>
        {!compact && <p className="mt-1 text-center text-xs text-slate-500">Doel, gezien vanuit de schutter</p>}
      </div>
    </div>
  )
}

const chip = (on: boolean) => ({ 'aria-pressed': on, className: 'seg-btn' })

/**
 * Schotbeelden: kies een team en een speler (of Alle), het soort schot en de uitkomst. Zwart = doelpunt,
 * rood = gestopt of gemist. Elk schot is een lijn van de schietpositie via de stuit naar het vak in het doel.
 */
export default function ShotOverview({
  shots,
  players,
  teamName,
  teamIds,
  fixedPlayerId,
  title = 'Schotbeelden',
}: {
  shots: ShotRecord[]
  players: Player[]
  teamName: (id: string) => string
  /** Teams om uit te kiezen; zonder lijst is er geen teamkeuze. */
  teamIds?: string[]
  /** Alleen deze speler (spelerspagina): geen team- of spelerskeuze. */
  fixedPlayerId?: string
  title?: string
}) {
  const [team, setTeam] = useState(teamIds?.[0] ?? '')
  const [playerId, setPlayerId] = useState('all')
  const [kind, setKind] = useState<ShotKind | 'all'>('all')
  const [result, setResult] = useState<'all' | 'goal' | 'nogoal'>('all')
  const [keeper, setKeeper] = useState('all')

  const base = useMemo(
    () => shots.filter((s) => (fixedPlayerId ? s.playerId === fixedPlayerId : !teamIds || s.teamId === team)),
    [shots, fixedPlayerId, teamIds, team],
  )
  const playerOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const s of base) counts.set(s.playerId, (counts.get(s.playerId) ?? 0) + 1)
    return [...counts.entries()]
      .map(([id, n]) => ({ id, n, p: players.find((p) => p.id === id) }))
      .sort((a, b) => (a.p?.number ?? 999) - (b.p?.number ?? 999))
  }, [base, players])
  const keepers = useMemo(() => [...new Set(base.map((s) => s.keeperId).filter(Boolean) as string[])], [base])

  const byPlayer = fixedPlayerId || playerId === 'all' ? base : base.filter((s) => s.playerId === playerId)
  const byKeeper = keeper === 'all' ? byPlayer : byPlayer.filter((s) => s.keeperId === keeper)
  const kindCount = (k: ShotKind) => byKeeper.filter((s) => s.kind === k).length
  const byKind = kind === 'all' ? byKeeper : byKeeper.filter((s) => s.kind === kind)
  const shown = result === 'all' ? byKind : byKind.filter((s) => (result === 'goal') === (s.outcome === 'goal'))
  const sum = summarize(shown)
  const who = (id: string) => {
    const p = players.find((x) => x.id === id)
    return p ? `#${p.number} ${p.name}` : 'Onbekende speler'
  }
  const noLine = shown.filter((s) => shotLine(s).length === 0 && !s.shooter).length
  const heading = fixedPlayerId
    ? title
    : `${title}${teamIds ? ` ${teamName(team)}` : ''}${playerId !== 'all' ? `, ${who(playerId)}` : ''}`

  return (
    <section className="card space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="section-title">{heading}</h3>
        <div className="text-sm font-semibold tabular-nums" aria-live="polite">
          {sum.total} schot{sum.total === 1 ? '' : 'en'} ·{' '}
          <span>{sum.goals} doelpunt{sum.goals === 1 ? '' : 'en'}</span> ·{' '}
          <span style={{ color: RED }}>{sum.stops} gestopt</span> · <span style={{ color: RED }}>{sum.misses} naast</span>
        </div>
      </div>

      <div className="no-print space-y-2">
        {teamIds && !fixedPlayerId && (
          <div className="segmented" role="group" aria-label="Team">
            {teamIds.map((id) => (
              <button key={id} type="button" {...chip(team === id)} onClick={() => { setTeam(id); setPlayerId('all'); setKeeper('all') }}>
                {teamName(id)}
              </button>
            ))}
          </div>
        )}
        {!fixedPlayerId && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Speler">
            <button type="button" className="btn" aria-pressed={playerId === 'all'} onClick={() => setPlayerId('all')}>
              Alle spelers ({base.length})
            </button>
            {playerOptions.map(({ id, n, p }) => (
              <button key={id || 'onbekend'} type="button" className="btn" aria-pressed={playerId === id} onClick={() => setPlayerId(id)}>
                {p ? `#${p.number} ${p.name}` : 'Onbekend'} ({n})
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <div className="segmented" role="group" aria-label="Soort schot">
            <button type="button" {...chip(kind === 'all')} onClick={() => setKind('all')}>
              Alle soorten
            </button>
            {KINDS.map((k) => (
              <button key={k} type="button" {...chip(kind === k)} onClick={() => setKind(k)}>
                {KIND_LABEL[k]} ({kindCount(k)})
              </button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Uitkomst">
            {([['all', 'Alles'], ['goal', 'Doelpunten'], ['nogoal', 'Gestopt en naast']] as const).map(([v, text]) => (
              <button key={v} type="button" {...chip(result === v)} onClick={() => setResult(v)}>
                {text}
              </button>
            ))}
          </div>
          {keepers.length > 0 && (
            <label className="flex items-center gap-2 text-sm font-medium">
              Tegen keeper
              <select className="field" value={keeper} onChange={(e) => setKeeper(e.target.value)}>
                <option value="all">Alle keepers</option>
                {keepers.map((id) => (
                  <option key={id} value={id}>
                    {who(id)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {sum.total === 0 ? (
        <p className="text-slate-500">Geen schoten met deze keuze.</p>
      ) : (
        <ShotPicture shots={shown} label={heading} />
      )}
      <p className="text-xs text-slate-500">
        Zwart = doelpunt, rood = gestopt of naast. Elke lijn loopt van de schietpositie (stip) via de stuit (open
        cirkel) naar het vak in het doel. Schoten zonder ingevulde positie, stuit of doelvak staan er niet of maar
        gedeeltelijk op{noLine > 0 ? ` (${noLine} zonder enige tekening)` : ''}.
      </p>
    </section>
  )
}
