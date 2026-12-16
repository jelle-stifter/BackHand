import { describe, expect, it } from 'vitest'
import {
  biggestLead,
  compareRows,
  scoreTimeline,
  timelineAxis,
  topScorers,
} from './analysis'
import type { Action, ActionType } from '../types'

let n = 0
function act(
  teamId: string,
  playerId: string,
  type: ActionType,
  matchClockMs: number,
): Action {
  n++
  return {
    id: `a${n}`,
    matchId: 'm',
    teamId,
    playerId,
    type,
    period: 1,
    matchClockMs,
    createdAt: n,
    videoTimeMs: null,
    schemaVersion: 1,
  }
}

describe('scoreTimeline', () => {
  it('starts 0-0 and follows scoring actions in clock order', () => {
    const actions = [
      act('B', 'b1', 'goal', 20000),
      act('A', 'a1', 'goal', 10000),
      act('A', 'a1', 'penalty_goal', 30000),
      act('A', 'a1', 'shot', 35000), // not scoring
    ]
    const tl = scoreTimeline(actions, 'A', 'B')
    expect(tl.map((p) => [p.home, p.away])).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
    ])
  })

  it('biggestLead reports the largest lead per side', () => {
    const actions = [
      act('A', 'a1', 'goal', 1),
      act('A', 'a1', 'goal', 2),
      act('A', 'a1', 'goal', 3),
      act('B', 'b1', 'goal', 4),
      act('B', 'b1', 'goal', 5),
      act('B', 'b1', 'goal', 6),
      act('B', 'b1', 'goal', 7),
      act('B', 'b1', 'goal', 8),
    ]
    expect(biggestLead(scoreTimeline(actions, 'A', 'B'))).toEqual({
      home: 3,
      away: 2,
    })
  })
})

describe('topScorers', () => {
  it('counts goals plus 7m goals and sorts descending', () => {
    const actions = [
      act('A', 'x', 'goal', 1),
      act('A', 'y', 'goal', 2),
      act('A', 'y', 'penalty_goal', 3),
      act('A', 'z', 'shot', 4),
    ]
    const top = topScorers(actions)
    expect(top.map((s) => s.playerId)).toEqual(['y', 'x'])
    expect(top[0]).toMatchObject({ goals: 1, penaltyGoals: 1, total: 2 })
  })
})

describe('compareRows cards and labels', () => {
  it('splits the cards and 2 minutes, and names the rows Stops and Technische fout', () => {
    const actions = [
      act('A', 'a1', 'yellow_card', 1),
      act('B', 'b1', 'suspension', 2),
      act('B', 'b1', 'suspension', 3),
      act('A', 'a1', 'technical_foul', 4),
      act('B', 'b1', 'save', 5),
    ]
    const rows = compareRows(actions, 'A', 'B')
    const get = (k: string) => rows.find((r) => r.key === k)!
    expect(get('yellow_card')).toMatchObject({ label: 'Gele kaart', home: 1, away: 0 })
    expect(get('suspension')).toMatchObject({ label: '2 min', home: 0, away: 2 })
    expect(rows.find((r) => r.key === 'red_card')).toBeUndefined()
    expect(get('turnover').label).toBe('Fouten last (pass- en technische fouten)')
    expect(get('save').label).toBe('Stops')
  })
})

describe('compareRows stop%', () => {
  it('counts stops and 7m stops against goals incl. 7m', () => {
    // B keeper: 3 stops, 1 7m stop (staat bij schutter A), A scoort 1 veld + 1 7m: 4 / (4 + 2)
    const actions = [
      act('B', 'b1', 'save', 1),
      act('B', 'b1', 'save', 2),
      act('B', 'b1', 'save', 3),
      act('A', 'a1', 'penalty_saved', 4),
      act('A', 'a1', 'goal', 5),
      act('A', 'a1', 'penalty_goal', 6),
    ]
    const row = compareRows(actions, 'A', 'B').find((r) => r.key === 'stoppct')!
    expect(row.awayText).toBe('67%')
    expect(row.homeText).toBe('-')
  })
})

describe('real time timeline', () => {
  it('uses the time since the start whistle when it is known', () => {
    const goal = (team: string, createdAt: number) => ({ ...act(team, 'x', 'goal', 0), createdAt })
    const start = 1_000_000
    const tl = scoreTimeline([goal('A', start + 5 * 60_000), goal('B', start + 40 * 60_000)], 'A', 'B', start)
    expect(tl.map((p) => p.t)).toEqual([0, 5 * 60_000, 40 * 60_000])
  })
  it('timelineAxis: half-time and end in real time, or the match clock for older matches', () => {
    expect(timelineAxis({ format: 2 })).toEqual({ boundaries: [30 * 60_000] })
    const axis = timelineAxis({
      format: 2,
      startedAt: 1_000_000,
      periodEnds: [1_000_000 + 33 * 60_000, 1_000_000 + 70 * 60_000],
      finishedAt: 1_000_000 + 71 * 60_000,
    })
    expect(axis).toEqual({ startMs: 1_000_000, boundaries: [33 * 60_000], endMs: 71 * 60_000 })
  })
})

describe('compareRows', () => {
  it('drops rows where both teams have zero and formats shot%', () => {
    const actions = [
      act('A', 'a1', 'goal', 1),
      act('A', 'a1', 'shot', 2),
      act('B', 'b1', 'goal', 3),
      act('B', 'b1', 'foul', 4),
    ]
    const rows = compareRows(actions, 'A', 'B')
    const keys = rows.map((r) => r.key)
    expect(keys).toContain('goals')
    expect(keys).toContain('foul')
    expect(keys).not.toContain('yellow_card')
    expect(rows.find((r) => r.key === 'save')).toBeUndefined() // zero for both
    const pct = rows.find((r) => r.key === 'shotpct')!
    expect(pct.homeText).toBe('50%')
    expect(pct.awayText).toBe('100%')
  })
})

import { liveMatchIds } from './analysis'

describe('liveMatchIds', () => {
  it('flags matches with an action in the last 3 hours only', () => {
    const now = 10_000_000_000
    const h = 60 * 60 * 1000
    const live = liveMatchIds(
      [
        { matchId: 'new', createdAt: now - 10 * 60 * 1000 },
        { matchId: 'old', createdAt: now - 4 * h },
        { matchId: 'mixed', createdAt: now - 5 * h },
        { matchId: 'mixed', createdAt: now - h },
      ],
      now,
    )
    expect([...live].sort()).toEqual(['mixed', 'new'])
  })

  it('never flags a match that was ended by hand', () => {
    const now = 10_000_000_000
    const live = liveMatchIds(
      [
        { matchId: 'a', createdAt: now - 1000 },
        { matchId: 'b', createdAt: now - 1000 },
      ],
      now,
      new Set(['a']),
    )
    expect([...live]).toEqual(['b'])
  })
})
