import type { Action, PositionCode } from '../types'
import { SCORING_TYPES } from './actions'
import { bestPosition } from './positions'
import { playerTotals, totalShots } from './stats'

export interface ScorerRow {
  playerId: string
  goals: number
  /** All shots of the player (goals, stopped, missed): the denominator of the percentage. */
  shots: number
  /** 0..1 */
  pct: number
  /** Where most of this player's goals came from (not the playing position). */
  topPosition?: PositionCode
}

/**
 * Top scorers of one team for the side panel: goals / shots on goal, the
 * percentage and the position with the most goals. Players without a goal
 * are left out.
 */
export function topScorerRows(actions: Action[], teamId: string, limit = 6): ScorerRow[] {
  const byPlayer = new Map<string, Action[]>()
  for (const a of actions) {
    if (a.teamId !== teamId || !a.playerId) continue
    const list = byPlayer.get(a.playerId) ?? []
    list.push(a)
    byPlayer.set(a.playerId, list)
  }
  const totals = playerTotals(actions)
  const rows: ScorerRow[] = []
  for (const [playerId, list] of byPlayer) {
    const goals = list.filter((a) => SCORING_TYPES.includes(a.type)).length
    if (goals === 0) continue
    const shots = totals.get(playerId) ? totalShots(totals.get(playerId)!) : goals
    rows.push({
      playerId,
      goals,
      shots,
      pct: shots === 0 ? 0 : goals / shots,
      topPosition: bestPosition(list),
    })
  }
  return rows
    .sort((a, b) => b.goals - a.goals || b.pct - a.pct || a.playerId.localeCompare(b.playerId))
    .slice(0, limit)
}

/** A match has started once the clock has run or an action is logged; the preparation is then closed. */
export function matchStarted(
  match: { clockMs: number; clockStartedAt?: number; finishedAt?: number },
  actionCount: number,
): boolean {
  return actionCount > 0 || match.clockMs > 0 || match.clockStartedAt !== undefined || Boolean(match.finishedAt)
}

export interface FoulCardRow {
  playerId: string
  /** Mistakes: interception + pass error + technical error (same as the statistics tables). */
  fouls: number
  yellow: number
  suspensions: number
  red: number
  blue: number
}

/**
 * Per player of one team: mistakes and cards, most mistakes first (then most
 * cards). Players without any mistake or card are left out; staff is not listed.
 */
export function foulCardRows(actions: Action[], teamId: string): FoulCardRow[] {
  const rows: FoulCardRow[] = []
  for (const [playerId, t] of playerTotals(actions.filter((a) => a.teamId === teamId))) {
    const row = {
      playerId,
      fouls: t.interception + t.bad_pass + t.technical_foul,
      yellow: t.yellow_card,
      suspensions: t.suspension,
      red: t.red_card,
      blue: t.blue_card,
    }
    if (row.fouls + row.yellow + row.suspensions + row.red + row.blue > 0) rows.push(row)
  }
  const cards = (r: FoulCardRow) => r.yellow + r.suspensions + r.red + r.blue
  return rows.sort((a, b) => b.fouls - a.fouls || cards(b) - cards(a) || a.playerId.localeCompare(b.playerId))
}

/** Action types that count as a mistake or a card in the fouls panel. */
export const FOUL_CARD_TYPES: Action['type'][] = [
  'bad_pass',
  'technical_foul',
  'interception',
  'yellow_card',
  'suspension',
  'red_card',
  'blue_card',
]

/** Every mistake and card of one player, in the order of the match. */
export function playerFoulActions(actions: Action[], playerId: string): Action[] {
  return actions
    .filter((a) => a.playerId === playerId && FOUL_CARD_TYPES.includes(a.type))
    .sort((a, b) => a.matchClockMs - b.matchClockMs || a.createdAt - b.createdAt)
}
