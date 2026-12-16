import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { BackhandDB } from './schema'
import { createRepo } from './repo'
import { missingFields } from '../lib/history'

let db: BackhandDB
let repo: ReturnType<typeof createRepo>

beforeEach(() => {
  db = new BackhandDB(`test-${Math.random()}`)
  repo = createRepo(db)
})

const player = (teamId: string, number: number) => ({ teamId, number, name: `S${number}`, position: '', isGoalkeeper: false })

async function setup() {
  const home = await repo.addTeam('A')
  const away = await repo.addTeam('B')
  const match = await repo.addMatch({ homeTeamId: home.id, awayTeamId: away.id, date: '2026-12-08' })
  const one = await repo.addPlayer(player(home.id, 1))
  const two = await repo.addPlayer(player(home.id, 2))
  return { home, away, match, one, two }
}

describe('double clicks', () => {
  it('never creates two players with the same shirt number', async () => {
    const team = await repo.addTeam('A')
    await Promise.allSettled([repo.addPlayer(player(team.id, 7)), repo.addPlayer(player(team.id, 7))])
    expect(await db.players.count()).toBe(1)
  })

  it('never creates two teams with the same name', async () => {
    await Promise.allSettled([repo.addUniqueTeam('HVM'), repo.addUniqueTeam('hvm')])
    expect(await db.teams.count()).toBe(1)
  })

  it('counts a double tap on Timeout once', async () => {
    const { home, match } = await setup()
    const t = { teamId: home.id, clockMs: 1000, period: 1 }
    await repo.addTimeout(match.id, t)
    await repo.addTimeout(match.id, t)
    expect((await db.matches.get(match.id))?.timeouts).toHaveLength(1)
  })
})

describe('changing the type of an action', () => {
  it('drops "nog invullen" marks the new type cannot have', async () => {
    const { home, match } = await setup()
    const a = await repo.logAction({
      matchId: match.id, teamId: home.id, playerId: '', type: 'goal', todo: ['speler', 'assist', 'positie', 'keeper'],
    })
    await repo.updateAction(a.id, { type: 'technical_foul' })
    expect(missingFields((await db.actions.get(a.id))!)).toEqual(['speler'])
  })

  it('never gives a player an assist on their own goal', async () => {
    const { home, match, one, two } = await setup()
    const a = await repo.logAction({ matchId: match.id, teamId: home.id, playerId: one.id, type: 'goal', assistId: two.id })
    await repo.updateAction(a.id, { playerId: two.id })
    expect((await db.actions.get(a.id))?.assistId).toBeUndefined()
  })
})
