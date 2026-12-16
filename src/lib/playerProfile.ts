import type { Action, PositionCode } from '../types'
import { goalsPerPosition } from './positions'
import {
  emptyTotals,
  goalkeeperStats,
  playerTotals,
  shotPercentage,
  totalShots,
  type GoalkeeperStats,
  type Totals,
} from './stats'

export interface PlayerProfile {
  /** Matches in which this player shows up in at least one action. */
  matchIds: string[]
  totals: Totals
  goals: number
  penaltyGoals: number
  totalGoals: number
  /** Every shot, counted like everywhere else (see totalShots). */
  shots: number
  /** Shots that missed the goal (including a 7m off target). */
  shotsOffTarget: number
  /** Goals / all shots, null without shots. */
  shotPct: number | null
  assists: number
  blocks: number
  interceptions: number
  /** Ball losses: turnover, passing and technical errors. */
  turnovers: number
  /** Fouls: logged fouls plus fouls that caused a penalty. */
  fouls: number
  yellow: number
  suspensions: number
  red: number
  blue: number
  penalties: {
    taken: number
    scored: number
    saved: number
    offTarget: number
    won: number
    caused: number
  }
  goalsPerPosition: { code: PositionCode; goals: number }[]
  keeper: GoalkeeperStats
}

/** Everything that can be derived about one player from all logged actions. */
export function playerProfile(actions: Action[], playerId: string): PlayerProfile {
  const totals = playerTotals(actions).get(playerId) ?? emptyTotals()
  const own = actions.filter((a) => a.playerId === playerId)
  const matchIds = new Set<string>()
  for (const a of actions)
    if (
      a.playerId === playerId ||
      a.assistId === playerId ||
      a.fouledId === playerId ||
      a.foulerId === playerId ||
      a.goalkeeperId === playerId ||
      // A shot of this player that was stopped or blocked.
      a.shooterId === playerId
    )
      matchIds.add(a.matchId)

  const caused = actions.filter((a) => a.foulerId === playerId && a.type.startsWith('penalty_')).length
  const penaltyTypes = ['penalty_goal', 'penalty_miss', 'penalty_saved']
  const taken = own.filter((a) => penaltyTypes.includes(a.type))

  const goals = totals.goal
  const penaltyGoals = totals.penalty_goal

  return {
    matchIds: [...matchIds],
    totals,
    goals,
    penaltyGoals,
    totalGoals: goals + penaltyGoals,
    shots: totalShots(totals),
    shotsOffTarget: totals.off_target + totals.penalty_miss,
    shotPct: shotPercentage(totals),
    assists: totals.assist,
    blocks: totals.block,
    interceptions: totals.interception,
    turnovers: totals.turnover + totals.bad_pass + totals.technical_foul,
    fouls: totals.foul,
    yellow: totals.yellow_card,
    suspensions: totals.suspension,
    red: totals.red_card,
    blue: totals.blue_card,
    penalties: {
      taken: taken.length,
      scored: totals.penalty_goal,
      saved: totals.penalty_saved,
      offTarget: totals.penalty_miss,
      won: totals.penalty_won,
      caused,
    },
    goalsPerPosition: goalsPerPosition(own),
    keeper: goalkeeperStats(actions, [playerId])[0],
  }
}
