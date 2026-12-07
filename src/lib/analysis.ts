import { SCORING_TYPES } from './actions'
import {
  formatPercentage,
  shotPercentage,
  teamTotals,
  totalGoals,
  type Totals,
  emptyTotals,
} from './stats'
import type { Action, Match } from '../types'

export interface CompareRow {
  key: string
  label: string
  home: number
  away: number
  /** Text to show instead of the raw number (percentages). */
  homeText?: string
  awayText?: string
  /** For "less is better" metrics the lower side is highlighted. */
  lowerIsBetter?: boolean
}

/** Side-by-side team numbers for the match header comparison bars. */
export function compareRows(
  actions: Action[],
  homeId: string,
  awayId: string,
): CompareRow[] {
  const t = teamTotals(actions, [homeId, awayId])
  const h: Totals = t.get(homeId) ?? emptyTotals()
  const a: Totals = t.get(awayId) ?? emptyTotals()
  const sp = (x: Totals) => shotPercentage(x)
  const row = (
    key: string,
    label: string,
    f: (x: Totals) => number,
    lowerIsBetter = false,
  ): CompareRow => ({ key, label, home: f(h), away: f(a), lowerIsBetter })

  const rows: CompareRow[] = [
    row('goals', 'Doelpunten', totalGoals),
    {
      key: 'shotpct',
      label: 'Schot%',
      home: (sp(h) ?? 0) * 100,
      away: (sp(a) ?? 0) * 100,
      homeText: formatPercentage(sp(h)),
      awayText: formatPercentage(sp(a)),
    },
    row('assist', 'Assists', (x) => x.assist),
    row('save', 'Stops', (x) => x.save),
    row('interception', 'Onderscheppingen', (x) => x.interception),
    row('penalty', '7m gekregen', (x) => x.penalty_won),
    row(
      'turnover',
      'Technische fout',
      (x) => x.turnover + x.bad_pass + x.technical_foul,
      true,
    ),
    row('foul', 'Fouten', (x) => x.foul, true),
    row('yellow_card', 'Gele kaart', (x) => x.yellow_card, true),
    row('suspension', '2 min', (x) => x.suspension, true),
    row('red_card', 'Rode kaart', (x) => x.red_card, true),
    row('blue_card', 'Blauwe kaart', (x) => x.blue_card, true),
  ]
  // Hide rows where both sides are zero: nothing to compare.
  return rows.filter((r) => r.home !== 0 || r.away !== 0)
}

export interface TimelinePoint {
  /** Match clock in ms, or real time since the start whistle when that is known. */
  t: number
  home: number
  away: number
}

/**
 * Running score after every scoring action, starting at 0-0.
 * With `realStartMs` (the start whistle) the time axis is real time, including
 * breaks and timeouts; without it the match clock is used (older matches).
 */
export function scoreTimeline(
  actions: Action[],
  homeId: string,
  awayId: string,
  realStartMs?: number,
): TimelinePoint[] {
  const scoring = actions
    .filter((a) => SCORING_TYPES.includes(a.type))
    .sort((a, b) => a.matchClockMs - b.matchClockMs || a.createdAt - b.createdAt)
  const out: TimelinePoint[] = [{ t: 0, home: 0, away: 0 }]
  let home = 0
  let away = 0
  let last = 0
  for (const a of scoring) {
    if (a.teamId === homeId) home++
    else if (a.teamId === awayId) away++
    else continue
    // Real time never runs backwards, also when an action was entered late.
    last = realStartMs === undefined ? a.matchClockMs : Math.max(last, a.createdAt - realStartMs)
    out.push({ t: last, home, away })
  }
  return out
}

export interface TimelineAxis {
  /** Start whistle (epoch ms) when the axis is real time; absent = match clock. */
  startMs?: number
  /** Half-time lines (ms on the axis). */
  boundaries: number[]
  /** Last moment of the match on the axis (end of the match), when known. */
  endMs?: number
}

/** The time axis of the score flow: real time if the start whistle was recorded, else the match clock. */
export function timelineAxis(
  match: Pick<Match, 'format' | 'startedAt' | 'periodEnds' | 'finishedAt'>,
): TimelineAxis {
  const start = match.startedAt
  if (start === undefined) {
    return { boundaries: match.format === 2 ? [30 * 60_000] : [20 * 60_000, 40 * 60_000] }
  }
  const ends = match.periodEnds ?? []
  const boundaries = ends
    .slice(0, match.format - 1)
    .filter((e): e is number => e !== undefined && e !== null)
    .map((e) => Math.max(0, e - start))
  const finish = match.finishedAt ?? ends[match.format - 1]
  return { startMs: start, boundaries, endMs: finish === undefined ? undefined : Math.max(0, finish - start) }
}

export interface BiggestLead {
  home: number
  away: number
}

/** Largest lead each side had during the match. */
export function biggestLead(points: TimelinePoint[]): BiggestLead {
  let home = 0
  let away = 0
  for (const p of points) {
    home = Math.max(home, p.home - p.away)
    away = Math.max(away, p.away - p.home)
  }
  return { home, away }
}

export interface Scorer {
  playerId: string
  goals: number
  penaltyGoals: number
  total: number
}

/** Players ranked by goals (incl. 7m), most first. */
export function topScorers(actions: Action[], limit = 5): Scorer[] {
  const map = new Map<string, Scorer>()
  for (const a of actions) {
    if (!SCORING_TYPES.includes(a.type) || !a.playerId) continue
    const s = map.get(a.playerId) ?? {
      playerId: a.playerId,
      goals: 0,
      penaltyGoals: 0,
      total: 0,
    }
    if (a.type === 'penalty_goal') s.penaltyGoals++
    else s.goals++
    s.total++
    map.set(a.playerId, s)
  }
  return [...map.values()]
    .sort((a, b) => b.total - a.total || a.playerId.localeCompare(b.playerId))
    .slice(0, limit)
}

/** A match counts as live while its latest action is under 3 hours old. */
export const LIVE_WINDOW_MS = 3 * 60 * 60 * 1000

export function liveMatchIds(
  actions: Pick<Action, 'matchId' | 'createdAt'>[],
  now: number,
  /** Matches ended by hand are never live. */
  finishedIds: ReadonlySet<string> = new Set(),
): Set<string> {
  const latest = new Map<string, number>()
  for (const a of actions)
    latest.set(a.matchId, Math.max(latest.get(a.matchId) ?? 0, a.createdAt))
  const live = new Set<string>()
  for (const [id, t] of latest)
    if (!finishedIds.has(id) && now - t >= 0 && now - t < LIVE_WINDOW_MS)
      live.add(id)
  return live
}

/** "Grootste voorsprong: ..." with only the teams that were ever ahead. */
export function leadText(lead: BiggestLead, homeName: string, awayName: string): string {
  const parts = [
    lead.home > 0 && `${homeName} +${lead.home}`,
    lead.away > 0 && `${awayName} +${lead.away}`,
  ].filter(Boolean)
  return parts.length ? `Grootste voorsprong: ${parts.join(', ')}.` : ''
}
