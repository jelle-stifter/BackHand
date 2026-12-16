import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { createRepo } from '../db/repo'
import { BackhandDB } from '../db/schema'
import { DEMO_MATCH_ID, buildDemo } from './demo'
import { timelineAxis } from './analysis'
import { matchResults, recordOf } from './season'
import type { Match } from '../types'

const planned: Match = {
  id: 'p', homeTeamId: 'H', awayTeamId: 'A', date: '2026-12-20', format: 2,
  currentPeriod: 1, clockMs: 0, activeGoalkeeper: {}, schemaVersion: 2,
}

describe('planned match', () => {
  it('is no draw in the season record', () => {
    const results = matchResults([planned], [], 'H')
    expect(results[0].played).toBe(false)
    expect(recordOf(results)).toMatchObject({ played: 0, drawn: 0 })
  })
})

describe('score flow axis', () => {
  it('falls back to the match clock when the match was ended days later', () => {
    const m = { ...planned, startedAt: 1000, finishedAt: 1000 + 24 * 3600_000 }
    expect(timelineAxis(m).startMs).toBeUndefined()
    expect(timelineAxis({ ...m, finishedAt: 1000 + 5400_000 }).startMs).toBe(1000)
    expect(timelineAxis({ ...m, finishedAt: undefined }, [{ createdAt: 9e7 }]).startMs).toBeUndefined()
  })
})

describe('repo clean-up', () => {
  it('removing the demo keeps a demo team that an own match uses', async () => {
    const db = new BackhandDB('fix3-demo')
    const repo = createRepo(db)
    await repo.loadDemo('2026-12-01')
    const team = buildDemo('2026-12-01', 0).teams[0]
    const other = await repo.addTeam('Eigen club')
    await repo.addMatch({ homeTeamId: team.id, awayTeamId: other.id, date: '2026-12-02' })
    await repo.removeDemo()
    expect(await db.matches.get(DEMO_MATCH_ID)).toBeUndefined()
    expect(await db.teams.get(team.id)).toBeDefined()
    expect(await db.players.where('teamId').equals(team.id).count()).toBeGreaterThan(0)
    expect(await db.matches.count()).toBe(1)
  })

  it('a deleted player is no longer keeper, penalty taker or absent in a match', async () => {
    const db = new BackhandDB('fix3-player')
    const repo = createRepo(db)
    const a = await repo.addTeam('A')
    const b = await repo.addTeam('B')
    const k = await repo.addPlayer({ teamId: a.id, number: 1, name: 'K', position: '', isGoalkeeper: true })
    const m = await repo.addMatch({ homeTeamId: a.id, awayTeamId: b.id, date: '2026-12-02' })
    await repo.updateMatch(m.id, {
      activeGoalkeeper: { home: k.id },
      penaltyTakers: [k.id],
      absent: { [k.id]: 'afwezig' },
    })
    await repo.deletePlayer(k.id)
    const after = (await db.matches.get(m.id))!
    expect(after.activeGoalkeeper.home).toBeUndefined()
    expect(after.penaltyTakers).toEqual([])
    expect(after.absent).toEqual({})
  })
})
