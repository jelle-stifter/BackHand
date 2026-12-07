import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db } from '../db/schema'
import { repo } from '../db/repo'
import { leadText } from './analysis'
import { periodChange } from './clock'
import { missingFields } from './history'
import { seasonPlayerRows } from './season'

let n = 0
async function setup() {
  n++
  const h = await repo.addTeam('H' + n)
  const a = await repo.addTeam('A' + n)
  const player = (number: number) =>
    repo.addPlayer({ teamId: h.id, name: 'P' + number, number, position: '', isGoalkeeper: false })
  const p = await player(7)
  const q = await player(8)
  const m = await repo.addMatch({ homeTeamId: h.id, awayTeamId: a.id, date: '2026-12-07' })
  return { h, a, p, q, m, player }
}

describe('testronde 7 december', () => {
  it('weigert een rugnummer buiten 0-99, ook bij wijzigen', async () => {
    const { p, player } = await setup()
    await expect(player(500)).rejects.toThrow('0 en 99')
    await expect(repo.updatePlayer(p.id, { number: 100 })).rejects.toThrow('0 en 99')
    await repo.updatePlayer(p.id, { number: 0 })
    expect((await db.players.get(p.id))!.number).toBe(0)
  })

  it('verwijdert geen speler die alleen een assist heeft', async () => {
    const { h, p, q, m } = await setup()
    await repo.logAction({ matchId: m.id, teamId: h.id, playerId: p.id, type: 'goal', assistId: q.id })
    await expect(repo.deletePlayer(q.id)).rejects.toThrow()
  })

  it('maakt eerst de timeout ongedaan als die het laatst kwam', async () => {
    const { h, p, m } = await setup()
    await repo.logAction({ matchId: m.id, teamId: h.id, playerId: p.id, type: 'goal' })
    await repo.addTimeout(m.id, { teamId: h.id, clockMs: 1000, period: 1, createdAt: Date.now() + 1000 })
    expect(await repo.undoLast(m.id)).toBe('timeout')
    expect((await db.matches.get(m.id))!.timeouts).toEqual([])
    expect(await db.actions.where('matchId').equals(m.id).count()).toBe(1)
    expect(await repo.undoLast(m.id)).toBe('action')
    expect(await repo.undoLast(m.id)).toBeUndefined()
  })

  it('wist een positie met het bijbehorende punt', async () => {
    const { h, p, m } = await setup()
    const act = await repo.logAction({ matchId: m.id, teamId: h.id, playerId: p.id, type: 'goal', position: 'LH' })
    await repo.updateAction(act.id, { position: undefined, x: undefined, y: undefined })
    const after = (await db.actions.get(act.id))!
    expect([after.position, after.x, after.y]).toEqual([undefined, undefined, undefined])
  })

  it('telt assists in het seizoen en maakt geen lege rij', async () => {
    const { h, p, q, m } = await setup()
    await repo.logAction({ matchId: m.id, teamId: h.id, playerId: p.id, type: 'goal', assistId: q.id })
    await repo.logAction({ matchId: m.id, teamId: h.id, playerId: '', type: 'goal' })
    const rows = seasonPlayerRows(new Set([m.id]), await db.actions.toArray())
    expect(rows.map((r) => r.playerId).sort()).toEqual([p.id, q.id].sort())
    const assist = rows.find((r) => r.playerId === q.id)!
    expect([assist.totals.assist, assist.matches]).toEqual([1, 1])
  })

  it('bewaart de klok per helft bij heen en weer wisselen', () => {
    expect(periodChange(2, -1, 2, [540_000])).toEqual({ period: 1, clockMs: 540_000 })
  })

  it('houdt overgeslagen foutspelers bij 7 meter in Nog invullen', () => {
    expect(missingFields({ todo: ['fouled', 'fouler'], playerId: 'x', foulerId: 'y' })).toEqual(['fouled'])
  })

  it('noemt alleen teams die voor stonden', () => {
    expect(leadText({ home: 3, away: 0 }, 'A', 'B')).toBe('Grootste voorsprong: A +3.')
    expect(leadText({ home: 0, away: 0 }, 'A', 'B')).toBe('')
  })
})
