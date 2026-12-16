import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { createRepo } from '../db/repo'
import { BackhandDB } from '../db/schema'
import { ignoreSecondClick } from './forms'
import { parseRoster } from './roster'

describe('roster: empty number cell', () => {
  it('reports the line instead of adding shirt number 0', () => {
    const r = parseRoster('7;Jan\n;Piet\n#;Klaas\n;;;')
    expect(r.entries.map((e) => e.number)).toEqual([7])
    expect(r.errors).toHaveLength(2)
  })
})

describe('second click of a double click', () => {
  it('does not submit again', () => {
    let stopped = 0
    const preventDefault = () => stopped++
    ignoreSecondClick({ detail: 1, preventDefault })
    ignoreSecondClick({ detail: 2, preventDefault })
    expect(stopped).toBe(1)
  })
})

describe('deleting staff', () => {
  it('keeps staff that got a card, removes the others', async () => {
    const db = new BackhandDB('fixes4-staff')
    const repo = createRepo(db)
    const home = await repo.addTeam('A')
    const away = await repo.addTeam('B')
    const staff = [
      { id: 's1', name: 'Kees', role: 'Overig' },
      { id: 's2', name: 'Anouk', role: 'Overig' },
    ]
    await repo.updateTeam(home.id, { staff })
    const match = await repo.addMatch({ homeTeamId: home.id, awayTeamId: away.id, date: '2026-12-08' })
    await repo.logAction({ matchId: match.id, teamId: home.id, playerId: '', staffId: 's1', type: 'yellow_card' })
    await expect(repo.deleteStaff(home.id, 's1')).rejects.toThrow('kaarten')
    await repo.deleteStaff(home.id, 's2')
    expect((await db.teams.get(home.id))?.staff?.map((s) => s.id)).toEqual(['s1'])
  })
})
