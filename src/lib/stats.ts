import { CORE_TYPES, SCORING_TYPES } from './actions'
import {
  ACTION_TYPES,
  type Action,
  type ActionFilter,
  type ActionType,
} from '../types'

/**
 * Action counts plus `stopped`: shots of this team/player that the other side
 * stopped (our keeper's stops and blocks, credited to the shooting side).
 */
export type Totals = Record<ActionType, number> & { stopped: number }

export function emptyTotals(): Totals {
  return { ...Object.fromEntries(ACTION_TYPES.map((t) => [t, 0])), stopped: 0 } as Totals
}

export function filterActions(
  actions: Action[],
  filter: ActionFilter,
): Action[] {
  return actions.filter(
    (a) =>
      (filter.teamId === undefined || a.teamId === filter.teamId) &&
      (filter.playerId === undefined || a.playerId === filter.playerId) &&
      (filter.type === undefined || a.type === filter.type) &&
      (filter.period === undefined || a.period === filter.period),
  )
}

function totalsBy(actions: Action[], key: 'playerId' | 'teamId', matchTeamIds?: string[]) {
  const map = new Map<string, Totals>()
  const bump = (id: string, type: ActionType | 'stopped') => {
    const t = map.get(id) ?? emptyTotals()
    t[type]++
    map.set(id, t)
  }
  // Team that was shooting when a stop or block was logged: the other team of
  // the match (given, or taken from the teams that have actions in that match).
  const teamsInMatch = new Map<string, Set<string>>()
  if (key === 'teamId' && !matchTeamIds)
    for (const a of actions) {
      const set = teamsInMatch.get(a.matchId) ?? new Set<string>()
      set.add(a.teamId)
      teamsInMatch.set(a.matchId, set)
    }
  const shooterTeam = (a: Action) =>
    (matchTeamIds ?? [...(teamsInMatch.get(a.matchId) ?? [])]).find((id) => id !== a.teamId)
  for (const a of actions) {
    // Staff members (cards, suspensions) have no player row: team totals only.
    if (key === 'teamId' || a.playerId) bump(a[key], a.type)
    // An assist that was filled in on a goal counts as an assist action.
    if (a.type === 'goal' && a.assistId) bump(key === 'playerId' ? a.assistId : a.teamId, 'assist')
    // A 7m stores who was fouled and who fouled; both count, without a separate action.
    if (a.type.startsWith('penalty_') && a.type !== 'penalty_won') {
      if (a.fouledId) bump(key === 'playerId' ? a.fouledId : a.teamId, 'penalty_won')
      const fouler = key === 'playerId' ? a.foulerId : a.foulerId && shooterTeam(a)
      if (fouler) bump(fouler, 'foul')
    }
    // A stop (keeper) or block is a shot of the other side that did not score.
    if (a.type === 'save' || a.type === 'block') {
      if (key === 'playerId') {
        if (a.shooterId) bump(a.shooterId, 'stopped')
      } else {
        const shooter = shooterTeam(a)
        if (shooter) bump(shooter, 'stopped')
      }
    }
  }
  return map
}

export const playerTotals = (actions: Action[]) => totalsBy(actions, 'playerId')
/** `matchTeamIds`: the two teams of the match, when known (else taken from the actions). */
export const teamTotals = (actions: Action[], matchTeamIds?: string[]) =>
  totalsBy(actions, 'teamId', matchTeamIds)

/**
 * Columns to show: the core six plus any other action type that occurs,
 * so tables stay readable but nothing recorded is hidden.
 */
export function visibleTypes(totals: Iterable<Totals>): ActionType[] {
  const all = [...totals]
  return ACTION_TYPES.filter(
    (t) => CORE_TYPES.includes(t) || all.some((x) => x[t] > 0),
  )
}

export function sumTotals(list: Totals[]): Totals {
  const out = emptyTotals()
  for (const x of list) {
    for (const t of ACTION_TYPES) out[t] += x[t]
    out.stopped += x.stopped
  }
  return out
}

/** Goals including 7-meter goals (both count on the scoreboard). */
export function totalGoals(t: Totals): number {
  return SCORING_TYPES.reduce((s, type) => s + t[type], 0)
}

/**
 * Every shot counts once: goals, 7m (goal, stopped, off target), Miss (stopped
 * by the other keeper), Niet op doel, and the shots the other side stopped or
 * blocked (`stopped`, from our keeper's stops and blocks).
 */
export function totalShots(t: Totals): number {
  return (
    t.goal + t.penalty_goal + t.shot + t.penalty_saved + t.penalty_miss + t.off_target + t.stopped
  )
}

/** Goals / total shots, 0..1. null when there were no shots (shown as "-"). */
export function shotPercentage(t: Totals): number | null {
  const shots = totalShots(t)
  return shots === 0 ? null : totalGoals(t) / shots
}

export function score(
  actions: Action[],
  homeTeamId: string,
  awayTeamId: string,
): { home: number; away: number } {
  let home = 0
  let away = 0
  for (const a of actions) {
    if (!SCORING_TYPES.includes(a.type)) continue
    if (a.teamId === homeTeamId) home++
    else if (a.teamId === awayTeamId) away++
  }
  return { home, away }
}

/** Score per period (e.g. the half-time score on the scoreboard). */
export function scoreByPeriod(
  actions: Action[],
  homeTeamId: string,
  awayTeamId: string,
  periods: number,
): { home: number; away: number }[] {
  return Array.from({ length: periods }, (_, i) =>
    score(
      actions.filter((a) => a.period === i + 1),
      homeTeamId,
      awayTeamId,
    ),
  )
}

export interface GoalkeeperStats {
  playerId: string
  saves: number
  goalsConceded: number
  /** 0..1, or null when the keeper faced no shots. */
  savePercentage: number | null
  /** 7-meter shots the keeper stopped / conceded / saw go off target. */
  penaltySaves: number
  penaltyGoalsConceded: number
  penaltyMisses: number
  /** 7m stops / (7m stops + 7m goals conceded), null without 7m faced. */
  penaltySavePercentage: number | null
  /** (saves + 7m saves) / (saves + 7m saves + goals + 7m goals), or null. */
  totalSavePercentage: number | null
}

const ratio = (num: number, den: number) => (den === 0 ? null : num / den)

/**
 * Saves are credited to the player who logged them. Goals conceded and the
 * 7-meter outcomes are credited to the goalkeeper stored on the shooter's
 * action (goalkeeperId).
 */
export function goalkeeperStats(
  actions: Action[],
  goalkeeperIds: string[],
): GoalkeeperStats[] {
  return goalkeeperIds.map((playerId) => {
    const saves = actions.filter(
      (a) => a.type === 'save' && a.playerId === playerId,
    ).length
    const against = (type: ActionType) =>
      actions.filter((a) => a.type === type && a.goalkeeperId === playerId)
        .length
    const goalsConceded = against('goal')
    const penaltySaves = against('penalty_saved')
    const penaltyGoalsConceded = against('penalty_goal')
    const penaltyMisses = against('penalty_miss')
    return {
      playerId,
      saves,
      goalsConceded,
      savePercentage: ratio(saves, saves + goalsConceded),
      penaltySaves,
      penaltyGoalsConceded,
      penaltyMisses,
      penaltySavePercentage: ratio(
        penaltySaves,
        penaltySaves + penaltyGoalsConceded,
      ),
      totalSavePercentage: ratio(
        saves + penaltySaves,
        saves + penaltySaves + goalsConceded + penaltyGoalsConceded,
      ),
    }
  })
}

/** Goals (incl. 7m) with no goalkeeper credited (no active keeper was set). */
export function goalsWithoutKeeper(actions: Action[]): number {
  return actions.filter(
    (a) => SCORING_TYPES.includes(a.type) && !a.goalkeeperId,
  ).length
}

export function formatPercentage(p: number | null): string {
  return p === null ? '-' : `${Math.round(p * 100)}%`
}

/** Kept for existing callers. */
export const formatSavePercentage = formatPercentage
