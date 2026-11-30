import { describe, expect, it } from 'vitest'
import { foulCardRows, playerFoulActions, topScorerRows } from './live'
import { PLAYER_POSITIONS, POSITION_POINT, POSITION_ROWS, POSITIONS, bestPosition, goalsPerPosition, positionLabel } from './positions'
import { opponentColors, ownSide, ownTeamId, opponentTeamId, shortName } from './ownTeam'
import { emptyTotals, formatPercentage, playerTotals, shotPercentage, teamTotals, totalShots } from './stats'
import type { Action, ActionType, PositionCode } from '../types'

let n = 0
function act(
  teamId: string,
  playerId: string,
  type: ActionType,
  extra: Partial<Action> = {},
): Action {
  n++
  return {
    id: `a${n}`,
    matchId: 'm',
    teamId,
    playerId,
    type,
    period: 1,
    matchClockMs: n * 1000,
    createdAt: n,
    videoTimeMs: null,
    schemaVersion: 2,
    ...extra,
  }
}

describe('positions', () => {
  it('has the ten codes of the spec plus SMU', () => {
    expect(POSITIONS.map((p) => p.code)).toEqual(['LH', 'RH', 'LO', 'RO', 'M', 'C', 'K', 'CC', 'Br', 'P', 'SMU'])
    expect(positionLabel('RH')).toBe('Rechts Hoek')
    expect(positionLabel(undefined)).toBe('')
  })
  it('the live position table has two rows, with SMU and without 7 meter', () => {
    expect(POSITION_ROWS).toEqual([
      ['LH', 'LO', 'M', 'C', 'RO', 'RH'],
      ['K', 'CC', 'Br', 'SMU'],
    ])
    expect(POSITION_ROWS.flat()).not.toContain('P')
    expect(positionLabel('P')).toBe('Penalty 7 meter') // old actions keep their label
    expect(PLAYER_POSITIONS.map((p) => p.code)).not.toContain('SMU')
  })
  it('every code has a spot on the court', () => {
    for (const p of POSITIONS) {
      const s = POSITION_POINT[p.code]
      expect(s.x).toBeGreaterThanOrEqual(0)
      expect(s.x).toBeLessThanOrEqual(1)
      expect(s.y).toBeGreaterThanOrEqual(0)
      expect(s.y).toBeLessThanOrEqual(1)
    }
  })
  it('best position = where most goals came from, not the playing position', () => {
    const goals = [
      act('t', 'p', 'goal', { position: 'RH' }),
      act('t', 'p', 'goal', { position: 'RH' }),
      act('t', 'p', 'goal', { position: 'LH' }),
      act('t', 'p', 'shot', { position: 'M' }),
    ]
    expect(bestPosition(goals)).toBe('RH')
    expect(goalsPerPosition(goals)).toEqual([
      { code: 'RH', goals: 2 },
      { code: 'LH', goals: 1 },
    ])
    expect(bestPosition([])).toBeUndefined()
  })
})

describe('top scorers panel', () => {
  const actions = [
    act('HVM', 'p7', 'goal', { position: 'RH' }),
    act('HVM', 'p7', 'goal', { position: 'RH' }),
    act('HVM', 'p7', 'penalty_goal', { position: 'P' }),
    act('HVM', 'p7', 'shot'),
    act('HVM', 'p7', 'off_target'), // every shot counts, also off target
    act('HVM', 'p9', 'goal', { position: 'M' }),
    act('HVM', 'p5', 'shot'), // no goal: not listed
    act('EHV', 'o4', 'goal', { position: 'C' }),
  ]
  it('shows goals / shots, percentage and best goal position', () => {
    const rows = topScorerRows(actions, 'HVM')
    expect(rows.map((r) => r.playerId)).toEqual(['p7', 'p9'])
    expect(rows[0]).toMatchObject({ goals: 3, shots: 5, topPosition: 'RH' })
    expect(rows[0].pct).toBeCloseTo(0.6)
    expect(rows[1]).toMatchObject({ goals: 1, shots: 1, pct: 1, topPosition: 'M' })
  })
  it('keeps the teams apart', () => {
    expect(topScorerRows(actions, 'EHV').map((r) => r.playerId)).toEqual(['o4'])
    expect(topScorerRows(actions, 'nobody')).toEqual([])
  })
  it('ignores staff actions (no player)', () => {
    expect(topScorerRows([act('HVM', '', 'suspension', { staffId: 's1' })], 'HVM')).toEqual([])
  })
})

describe('statistics with the new fields', () => {
  it('an assist on a goal counts as an assist for that player and team', () => {
    const actions = [
      act('HVM', 'p7', 'goal', { assistId: 'p9' }),
      act('HVM', 'p7', 'goal', { assistId: 'p9' }),
      act('HVM', 'p7', 'goal'),
      act('HVM', 'p9', 'assist'), // an old-style assist action still counts
    ]
    const players = playerTotals(actions)
    expect(players.get('p9')!.assist).toBe(3)
    expect(players.get('p7')!.goal).toBe(3)
    expect(players.get('p7')!.assist).toBe(0)
    expect(teamTotals(actions).get('HVM')!.assist).toBe(3)
  })
  it('staff cards count for the team but make no player row', () => {
    const actions = [act('HVM', '', 'yellow_card', { staffId: 's1' }), act('HVM', 'p5', 'suspension')]
    expect(playerTotals(actions).has('')).toBe(false)
    expect(teamTotals(actions).get('HVM')!.yellow_card).toBe(1)
  })
  it('off target shots count as shots, a block is no shot of the blocker', () => {
    const t = emptyTotals()
    t.goal = 3
    t.shot = 1
    t.off_target = 6
    t.block = 2
    expect(shotPercentage(t)).toBeCloseTo(0.3)
  })
  it('shows "-" for no shots', () => {
    expect(shotPercentage(emptyTotals())).toBeNull()
    expect(formatPercentage(shotPercentage(emptyTotals()))).toBe('-')
  })
  describe('stops count as a shot for the team that shot', () => {
    const own = [
      act('HVM', 'p7', 'goal'),
      act('HVM', 'p7', 'shot'), // stopped by their keeper (Miss)
    ]
    const opp = (stops: number) => [
      act('EHV', 'o4', 'goal'),
      ...Array.from({ length: stops }, (_, i) => act('HVM', 'gk1', 'save', { shooterId: `o${i + 4}` })),
    ]
    it('own team: 1 goal + 1 stop of their keeper = 2 shots, 50%', () => {
      const t = teamTotals(own).get('HVM')!
      expect(totalShots(t)).toBe(2)
      expect(formatPercentage(shotPercentage(t))).toBe('50%')
    })
    it('opponent: 1 goal + 2 stops of our keeper = 3 shots, 33%; undo the last stop = 2 shots, 50%', () => {
      const all = [...own, ...opp(2)]
      let t = teamTotals(all).get('EHV')!
      expect(totalShots(t)).toBe(3)
      expect(formatPercentage(shotPercentage(t))).toBe('33%')
      t = teamTotals(all.slice(0, -1)).get('EHV')!
      expect(totalShots(t)).toBe(2)
      expect(formatPercentage(shotPercentage(t))).toBe('50%')
      // own numbers do not change by our keeper's stops
      expect(totalShots(teamTotals(all, ['HVM', 'EHV']).get('HVM')!)).toBe(2)
    })
    it('player: a stop is a shot of the opponent who shot; a block of the opposing team', () => {
      const all = [...opp(2), act('HVM', 'p5', 'block')]
      expect(totalShots(playerTotals(all).get('o4')!)).toBe(2) // goal + stopped
      expect(totalShots(playerTotals(all).get('o5')!)).toBe(1)
      expect(totalShots(teamTotals(all).get('EHV')!)).toBe(4) // goal + 2 stops + block
      expect(totalShots(teamTotals(all).get('HVM') ?? emptyTotals())).toBe(0)
    })
    it('a block with a shooter counts as a shot of that shooter', () => {
      const all = [act('HVM', 'p5', 'block', { shooterId: 'o4' }), act('EHV', 'o3', 'block', { shooterId: 'p7' })]
      expect(totalShots(playerTotals(all).get('o4')!)).toBe(1)
      expect(totalShots(playerTotals(all).get('p7')!)).toBe(1)
      expect(totalShots(teamTotals(all).get('EHV')!)).toBe(1)
      expect(totalShots(teamTotals(all).get('HVM')!)).toBe(1)
    })
    it('stops without any action of the other team still count (match teams given)', () => {
      const only = [act('HVM', 'gk1', 'save')]
      expect(totalShots(teamTotals(only, ['HVM', 'EHV']).get('EHV')!)).toBe(1)
    })
  })
})

describe('own team helpers', () => {
  const m = { homeTeamId: 'A', awayTeamId: 'B' }
  it('defaults to home for older matches', () => {
    expect(ownSide({ ownSide: undefined })).toBe('home')
    expect(ownTeamId(m)).toBe('A')
    expect(opponentTeamId(m)).toBe('B')
  })
  it('own away flips the sides', () => {
    expect(ownTeamId({ ...m, ownSide: 'away' })).toBe('B')
    expect(opponentTeamId({ ...m, ownSide: 'away' })).toBe('A')
  })
  it('short name: given, or the first letters', () => {
    expect(shortName({ name: 'Eindhoven 1', shortName: 'EHV' })).toBe('EHV')
    expect(shortName({ name: 'Eindhoven 1' })).toBe('EIN')
    expect(shortName(undefined)).toBe('?')
  })
  it('opponent colour: grey by default, own choice with a lighter accent', () => {
    expect(opponentColors(undefined).main).toBe('#4b5563')
    expect(opponentColors('nonsense').accent).toBe('#9ca3af')
    const c = opponentColors('#2563eb')
    expect(c.main).toBe('#2563eb')
    expect(c.accent).toMatch(/^#[0-9a-f]{6}$/)
    expect(c.accent).not.toBe(c.main)
  })
  it('type check: codes are PositionCode', () => {
    const p: PositionCode = 'Br'
    expect(positionLabel(p)).toBe('Break')
  })
})

describe('fouls and cards per player', () => {
  it('ranks by mistakes, then cards, per team; others are left out', () => {
    const actions = [
      act('HVM', 'p5', 'bad_pass'),
      act('HVM', 'p5', 'technical_foul'),
      act('HVM', 'p5', 'interception'),
      act('HVM', 'p9', 'technical_foul'),
      act('HVM', 'p9', 'yellow_card'),
      act('HVM', 'p9', 'suspension'),
      act('HVM', 'p3', 'goal'), // not a mistake: not listed
      act('HVM', 'p4', 'red_card'),
      act('HVM', '', 'yellow_card', { staffId: 's1' }), // staff: not listed
      act('EHV', 'o4', 'bad_pass'),
    ]
    const rows = foulCardRows(actions, 'HVM')
    expect(rows.map((r) => r.playerId)).toEqual(['p5', 'p9', 'p4'])
    expect(rows[0]).toMatchObject({ fouls: 3, yellow: 0 })
    expect(rows[1]).toMatchObject({ fouls: 1, yellow: 1, suspensions: 1 })
    expect(rows[2]).toMatchObject({ fouls: 0, red: 1 })
    expect(foulCardRows(actions, 'EHV')).toHaveLength(1)
  })
})

describe('details of one player', () => {
  it('lists the mistakes and cards of that player in match order', () => {
    const a1 = act('HVM', 'p5', 'technical_foul', { matchClockMs: 90_000 })
    const a2 = act('HVM', 'p5', 'bad_pass', { matchClockMs: 30_000 })
    const other = act('HVM', 'p6', 'bad_pass')
    const goal = act('HVM', 'p5', 'goal')
    expect(playerFoulActions([a1, other, goal, a2], 'p5').map((a) => a.type)).toEqual(['bad_pass', 'technical_foul'])
  })
})
