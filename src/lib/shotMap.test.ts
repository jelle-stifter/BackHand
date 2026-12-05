import { describe, expect, it } from 'vitest'
import { shotKind, shotLine, shotRecords, summarize } from './shotMap'
import { POSITION_POINT } from './positions'
import type { Action, Player } from '../types'

const player = (id: string, teamId: string, number: number): Player => ({
  id, teamId, name: id, number, position: '', isGoalkeeper: false, schemaVersion: 2,
})
const act = (over: Partial<Action>): Action => ({
  id: Math.random().toString(36).slice(2), matchId: 'm', teamId: 'A', playerId: 'a1', type: 'goal',
  period: 1, matchClockMs: 0, createdAt: 0, videoTimeMs: null, schemaVersion: 2, ...over,
})
const players = [player('a1', 'A', 6), player('b1', 'B', 9), player('bk', 'B', 1)]

describe('shotKind', () => {
  it('herkent penalty, break, SMU en veld', () => {
    expect(shotKind({ type: 'penalty_goal' })).toBe('penalty')
    expect(shotKind({ type: 'goal', position: 'P' })).toBe('penalty')
    expect(shotKind({ type: 'penalty_saved' })).toBe('penalty')
    expect(shotKind({ type: 'goal', position: 'Br' })).toBe('break')
    expect(shotKind({ type: 'goal', position: 'SMU' })).toBe('smu')
    expect(shotKind({ type: 'goal', position: 'LH' })).toBe('veld')
    expect(shotKind({ type: 'shot' })).toBe('veld')
  })
})

describe('shotRecords', () => {
  it('zet goal zwart en gemist of gestopt rood, per schutter', () => {
    const list = shotRecords(
      [
        act({ type: 'goal', x: 0.8, y: 0.3, goalCell: 6 }),
        act({ type: 'shot' }),
        act({ type: 'off_target' }),
        act({ type: 'penalty_saved' }),
      ],
      players,
    )
    expect(list.map((s) => s.outcome)).toEqual(['goal', 'stop', 'mis', 'stop'])
    expect(list[0].shooter).toEqual({ x: 0.8, y: 0.3 })
    expect(list[0].goalCell).toBe(6)
    expect(summarize(list)).toEqual({ total: 4, goals: 1, stops: 2, misses: 1 })
  })

  it('een save telt voor de schutter van de tegenstander, met de keeper erbij', () => {
    const [s] = shotRecords(
      [act({ type: 'save', teamId: 'A', playerId: 'ak', shooterId: 'b1', position: 'RO', x: 0.1, y: 0.1 })],
      players,
    )
    expect(s.teamId).toBe('B')
    expect(s.playerId).toBe('b1')
    expect(s.outcome).toBe('stop')
    expect(s.keeperId).toBe('ak')
    // Positie komt uit de code (in het vlak van de schutter), niet uit x/y van het keepersteam.
    expect(s.shooter).toEqual(POSITION_POINT.RO)
  })

  it('een save zonder bekende schutter telt niet mee', () => {
    expect(shotRecords([act({ type: 'save', teamId: 'A', playerId: 'ak' })], players)).toHaveLength(0)
    expect(shotRecords([act({ type: 'turnover' }), act({ type: 'assist' })], players)).toHaveLength(0)
  })

  it('ongeldig doelvak wordt genegeerd', () => {
    expect(shotRecords([act({ goalCell: 12 })], players)[0].goalCell).toBeUndefined()
  })
})

describe('shotLine', () => {
  it('neemt het getekende baltraject, anders schutter - stuit - doelvak', () => {
    const path = [{ x: 0.6, y: 0.5 }, { x: 0.9, y: 0.5 }]
    expect(shotLine({ path } as never)).toEqual(path)
    const line = shotLine({ shooter: { x: 0.8, y: 0.2 }, bounce: { x: 0.9, y: 0.4 }, goalCell: 0 } as never)
    expect(line).toHaveLength(3)
    expect(line[2].x).toBe(1)
    expect(shotLine({ shooter: { x: 0.8, y: 0.2 } } as never)).toEqual([])
  })
})
