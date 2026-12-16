import { useState } from 'react'
import { ACTION_META } from '../lib/actions'
import {
  formatPercentage,
  shotPercentage,
  sumTotals,
  totalGoals,
  type GoalkeeperStats,
  type Totals,
} from '../lib/stats'
import type { ActionType } from '../types'

export interface TotalsRow {
  key: string
  label: string
  /** Optional link target for the label (e.g. a player page). */
  href?: string
  sub?: string
  totals: Totals
  /** Matches played; only used when `showMatches` is set (season view). */
  matches?: number
}

/** The columns that remain in the compact view. */
const COMPACT_TYPES: string[] = ['goal', 'penalty_goal', 'shot', 'off_target', 'assist', 'save']

export function TotalsTable({
  rows,
  labelHeader,
  types,
  showTeam = false,
  showTotal = false,
  showMatches = false,
  compact = false,
}: {
  rows: TotalsRow[]
  labelHeader: string
  types: ActionType[]
  showTeam?: boolean
  showTotal?: boolean
  showMatches?: boolean
  /** Teams as columns and the statistics as rows: never needs horizontal scrolling. */
  compact?: boolean
}) {
  const [short, setShort] = useState(false)
  if (rows.length === 0)
    return <p className="py-4 text-slate-500">Geen gegevens.</p>

  if (compact) {
    // Less padding on very small phones (320px), else the second team falls off.
    const lines: { key: string; label: string; value: (t: Totals) => string }[] = [
      ...types.map((type) => ({ key: type, label: ACTION_META[type].label, value: (t: Totals) => String(t[type]) })),
      { key: 'goals', label: 'Doelp. totaal', value: (t: Totals) => String(totalGoals(t)) },
      { key: 'pct', label: 'Schot%', value: (t: Totals) => formatPercentage(shotPercentage(t)) },
    ]
    return (
      <table className="table max-[360px]:[&_td]:px-1 max-[360px]:[&_th]:px-1 [&_th]:[overflow-wrap:anywhere]">
        <thead>
          <tr>
            <th />
            {rows.map((r) => (
              <th key={r.key} className="text-right">
                {r.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key}>
              <td className="font-semibold">{l.label}</td>
              {rows.map((r) => (
                <td key={r.key} className="text-right tabular-nums">
                  {l.value(r.totals)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  const shownTypes = short ? types.filter((t) => COMPACT_TYPES.includes(t)) : types

  const perMatch = (t: Totals, matches?: number) =>
    matches ? (totalGoals(t) / matches).toLocaleString('nl-NL', { maximumFractionDigits: 1 }) : ''

  const cells = (t: Totals, matches?: number) => (
    <>
      {showMatches && (
        <td className="text-right tabular-nums">{matches ?? ''}</td>
      )}
      {shownTypes.map((type) => (
        <td key={type} className="text-right tabular-nums">
          {t[type]}
        </td>
      ))}
      <td className="text-right font-semibold tabular-nums">{totalGoals(t)}</td>
      <td className="text-right font-semibold tabular-nums">
        {formatPercentage(shotPercentage(t))}
      </td>
      {showMatches && (
        <td className="text-right tabular-nums">{perMatch(t, matches)}</td>
      )}
    </>
  )

  return (
    <div className="overflow-x-auto">
      {types.length > 8 && (
        <label className="no-print mb-2 flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="checkbox" checked={short} onChange={(e) => setShort(e.target.checked)} />
          Minder kolommen: alleen aanval en stops
        </label>
      )}
      <table className="table stats-table">
        <thead>
          <tr>
            <th>{labelHeader}</th>
            {showTeam && <th>Team</th>}
            {showMatches && <th className="text-right">Wedstr.</th>}
            {shownTypes.map((t) => (
              <th key={t} className="text-right">
                {ACTION_META[t].label}
              </th>
            ))}
            <th className="text-right">Doelp. totaal</th>
            <th className="text-right">Schot%</th>
            {showMatches && <th className="text-right">Doelp./wedstr.</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="font-semibold">
                {r.href ? (
                  <a href={r.href} className="no-underline hover:underline" style={{ color: 'inherit' }}>
                    {r.label}
                  </a>
                ) : (
                  r.label
                )}
              </td>
              {showTeam && <td>{r.sub}</td>}
              {cells(r.totals, r.matches)}
            </tr>
          ))}
        </tbody>
        {showTotal && rows.length > 1 && (
          <tfoot>
            <tr className="total-row">
              <td className="font-bold">Totaal</td>
              {showTeam && <td />}
              {cells(sumTotals(rows.map((r) => r.totals)))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

export interface KeeperRow {
  key: string
  label: string
  team: string
  stats: GoalkeeperStats
}

export function KeeperTable({ rows }: { rows: KeeperRow[] }) {
  if (rows.length === 0)
    return (
      <p className="py-4 text-slate-500">
        Geen keepers. Vink een speler aan als keeper onder Teams.
      </p>
    )
  return (
    <div className="overflow-x-auto">
      <table className="table stats-table">
        <thead>
          <tr>
            <th>Keeper</th>
            <th>Team</th>
            <th className="text-right">Stops</th>
            <th className="text-right">Tegendoelpunten</th>
            <th className="text-right">Stop%</th>
            <th className="text-right">7m gestopt</th>
            <th className="text-right">7m tegen</th>
            <th className="text-right">7m stop%</th>
            <th className="text-right">Totaal stop%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, team, stats: g }) => (
            <tr key={key}>
              <td className="font-semibold">{label}</td>
              <td>{team}</td>
              <td className="text-right tabular-nums">{g.saves}</td>
              <td className="text-right tabular-nums">{g.goalsConceded}</td>
              <td className="text-right font-semibold tabular-nums">
                {formatPercentage(g.savePercentage)}
              </td>
              <td className="text-right tabular-nums">{g.penaltySaves}</td>
              <td className="text-right tabular-nums">
                {g.penaltyGoalsConceded}
              </td>
              <td className="text-right font-semibold tabular-nums">
                {formatPercentage(g.penaltySavePercentage)}
              </td>
              <td className="text-right font-semibold tabular-nums">
                {formatPercentage(g.totalSavePercentage)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
