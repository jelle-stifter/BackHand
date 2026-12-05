import { SCORING_TYPES } from './actions'
import { POSITION_POINT } from './positions'
import { cellGoalPoint } from './shots'
import type { Action, Player } from '../types'

type P = { x: number; y: number }

/** Soort schot, zoals de coach het wil zien: uit het veld, penalty, break of snelle midden uit. */
export type ShotKind = 'veld' | 'penalty' | 'break' | 'smu'
/** goal = zwart; stop (keeper of blok) en mis (naast / niet op doel) = rood. */
export type ShotOutcome = 'goal' | 'stop' | 'mis'

export const KIND_LABEL: Record<ShotKind, string> = {
  veld: 'Uit het veld',
  penalty: 'Penalty',
  break: 'Break',
  smu: 'SMU',
}
export const KINDS: ShotKind[] = ['veld', 'penalty', 'break', 'smu']

export interface ShotRecord {
  /** Id van de actie waar dit schot uit komt. */
  id: string
  matchId: string
  /** Team van de schutter. */
  teamId: string
  /** Schutter; leeg als die niet is ingevuld. */
  playerId: string
  outcome: ShotOutcome
  kind: ShotKind
  /** Keeper die het schot kreeg (of stopte), als bekend. */
  keeperId?: string
  /** Schietpositie, in het vlak van de schutter (x = 1 is de doellijn). */
  shooter?: P
  bounce?: P
  path?: P[]
  goalCell?: number
  note?: string
}

const PENALTY_TYPES = ['penalty_goal', 'penalty_saved', 'penalty_miss']

export function shotKind(a: Pick<Action, 'type' | 'position' | 'rebound'>): ShotKind {
  if (PENALTY_TYPES.includes(a.type) || (a.position === 'P' && !a.rebound)) return 'penalty'
  if (a.position === 'Br') return 'break'
  if (a.position === 'SMU') return 'smu'
  return 'veld'
}

/**
 * Alle schoten van een wedstrijd (of meer), op één lijst. Een gestopt schot staat bij de keeper als
 * Save/Block met de schutter erbij; een schot van onze kant dat de keeper van de tegenstander stopte staat
 * als Schot. Een Save of Block zonder schutter kan niet bij een speler horen en telt hier niet mee.
 */
export function shotRecords(actions: Action[], players: Player[]): ShotRecord[] {
  const out: ShotRecord[] = []
  for (const a of actions) {
    let outcome: ShotOutcome
    let teamId = a.teamId
    let playerId = a.playerId
    let keeperId = a.goalkeeperId
    let shooter: P | undefined
    if (SCORING_TYPES.includes(a.type)) outcome = 'goal'
    else if (a.type === 'penalty_saved' || a.type === 'shot') outcome = 'stop'
    else if (a.type === 'penalty_miss' || a.type === 'off_target') outcome = 'mis'
    else if (a.type === 'save' || a.type === 'block') {
      const s = players.find((p) => p.id === a.shooterId)
      if (!s) continue
      outcome = 'stop'
      teamId = s.teamId
      playerId = s.id
      keeperId = a.type === 'save' ? a.playerId || undefined : undefined
      // De positie van een stop is die van de schutter; ze heeft geen plek op het veld van het keepersteam.
      if (a.position) shooter = POSITION_POINT[a.position]
    } else continue
    if (!shooter && typeof a.x === 'number' && typeof a.y === 'number' && a.type !== 'save' && a.type !== 'block') {
      shooter = { x: a.x, y: a.y }
    }
    // Een getekend baltraject begint bij de schutter: dat is nauwkeuriger dan de gekozen positie.
    if ((a.type === 'save' || a.type === 'block') && a.path && a.path.length > 1) shooter = a.path[0]
    out.push({
      id: a.id,
      matchId: a.matchId,
      teamId,
      playerId,
      outcome,
      kind: shotKind(a),
      keeperId,
      shooter,
      bounce: a.bounce,
      path: a.path && a.path.length > 1 ? a.path : undefined,
      goalCell: a.goalCell !== undefined && a.goalCell >= 0 && a.goalCell <= 8 ? a.goalCell : undefined,
      note: a.note?.trim() || undefined,
    })
  }
  return out
}

/** De lijn die het schot op het veld krijgt: het getekende baltraject, anders schutter - stuit - doelvak. */
export function shotLine(s: ShotRecord): P[] {
  if (s.path) return s.path
  const route = [s.shooter, s.bounce, s.goalCell !== undefined ? cellGoalPoint(s.goalCell) : undefined]
  const pts = route.filter((p): p is P => !!p)
  return pts.length > 1 ? pts : []
}

export interface ShotSummary {
  total: number
  goals: number
  stops: number
  misses: number
}

export function summarize(list: ShotRecord[]): ShotSummary {
  return {
    total: list.length,
    goals: list.filter((s) => s.outcome === 'goal').length,
    stops: list.filter((s) => s.outcome === 'stop').length,
    misses: list.filter((s) => s.outcome === 'mis').length,
  }
}
