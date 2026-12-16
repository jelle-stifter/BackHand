import { describe, expect, it } from 'vitest'
import { compareRows } from './analysis'
import { activePenalties } from './clock'
import { parseRoster } from './roster'
import { fieldPlayerCells } from './statTables'
import { playerTotals, teamTotals } from './stats'
import type { Action, ActionType } from '../types'

let n = 0
const act = (teamId: string, playerId: string, type: ActionType, extra: Partial<Action> = {}): Action => ({
  id: `a${++n}`,
  matchId: 'm',
  teamId,
  playerId,
  type,
  period: 1,
  matchClockMs: 60_000,
  createdAt: n,
  videoTimeMs: null,
  schemaVersion: 2,
  ...extra,
})

describe('7m: wie de fout kreeg en wie hem maakte', () => {
  const actions = [act('H', 'p7', 'penalty_goal', { fouledId: 'p4', foulerId: 'o3' })]
  it('telt bij de spelers', () => {
    const t = playerTotals(actions)
    expect(fieldPlayerCells(t.get('p4')!).penaltyWon).toBe(1)
    expect(t.get('o3')!.foul).toBe(1)
  })
  it('telt bij de teams en in de vergelijking', () => {
    const t = teamTotals(actions, ['H', 'A'])
    expect(t.get('H')!.penalty_won).toBe(1)
    expect(t.get('A')!.foul).toBe(1)
    const rows = compareRows(actions, 'H', 'A')
    expect(rows.find((r) => r.key === 'penalty')).toMatchObject({ home: 1, away: 0 })
    expect(rows.find((r) => r.key === 'foul')).toMatchObject({ home: 0, away: 1 })
  })
})

describe('directe rode kaart', () => {
  it('geeft geen 2 minuten', () => {
    expect(activePenalties([act('H', 'p7', 'red_card')], 70_000)).toEqual([])
  })
  it('telt niet dubbel naast 2 minuten op hetzelfde moment of in dezelfde invoer', () => {
    const together = [act('H', 'p7', 'suspension'), act('H', 'p7', 'red_card', { matchClockMs: 63_000 })]
    expect(activePenalties(together, 70_000)[0].count).toBe(1)
    const third = [act('H', 'p8', 'suspension', { groupId: 'g' }), act('H', 'p8', 'red_card', { groupId: 'g' })]
    expect(activePenalties(third, 70_000)[0].count).toBe(1)
  })
})

describe('spelerslijst plakken', () => {
  it('slaat een kopregel over, ook na een lege regel', () => {
    const r = parseRoster('\nnummer;naam\n7;Sem')
    expect(r.errors).toEqual([])
    expect(r.entries).toHaveLength(1)
  })
})
