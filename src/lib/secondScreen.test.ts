import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db } from '../db/schema'
import { repo } from '../db/repo'
import { applyDetails, secondScreenType } from './secondScreen'

async function goal() {
  const h = await repo.addTeam('HVM')
  const a = await repo.addTeam('EHV')
  const p = await repo.addPlayer({ teamId: h.id, name: 'HP', number: 7, position: '', isGoalkeeper: false })
  const m = await repo.addMatch({ homeTeamId: h.id, awayTeamId: a.id, date: '2026-12-05' })
  return repo.logAction({ matchId: m.id, teamId: h.id, playerId: p.id, type: 'goal', position: 'RO' })
}
const get = async (id: string) => (await db.actions.get(id))!

describe('tweede scherm: schotkaart terug in de actie', () => {
  it('zet doelvak, stuit, baltraject, schietpositie en notitie in de actie, net als Bewerk in het rapport', async () => {
    const act = await goal()
    const path = [{ x: 0.7, y: 0.4 }, { x: 0.85, y: 0.45 }, { x: 1, y: 0.5 }]
    await applyDetails({
      id: act.id, kind: 'doel', status: 'saved',
      details: { corner: 2, shooter: { x: 0.8, y: 0.3 }, bounce: { x: 0.95, y: 0.45 }, path, note: ' mooi schot ' },
    })
    const a = await get(act.id)
    expect(a).toMatchObject({ goalCell: 2, x: 0.8, y: 0.3, bounce: { x: 0.95, y: 0.45 }, note: 'mooi schot' })
    expect(a.path).toEqual(path)
    expect(a.position).toBe('RO') // positiecode blijft
  })

  it('bewaart ook wat al is ingevuld bij Later invullen, en herhalen verandert niets', async () => {
    const act = await goal()
    const d = { id: act.id, kind: 'doel', status: 'later', details: { bounce: { x: 0.9, y: 0.5 } } }
    await applyDetails(d)
    expect((await get(act.id)).bounce).toEqual({ x: 0.9, y: 0.5 })
    expect((await get(act.id)).goalCell).toBeUndefined()
    const before = JSON.stringify(await get(act.id))
    await applyDetails(d)
    expect(JSON.stringify(await get(act.id))).toBe(before)
  })

  it('null maakt een onderdeel leeg, een ontbrekend onderdeel blijft staan', async () => {
    const act = await goal()
    await applyDetails({ id: act.id, kind: 'doel', status: 'saved', details: { corner: 4, bounce: { x: 0.9, y: 0.5 }, note: 'x' } })
    await applyDetails({ id: act.id, kind: 'doel', status: 'saved', details: { bounce: null, note: '' } })
    const a = await get(act.id)
    expect(a.bounce).toBeUndefined()
    expect(a.note).toBeUndefined()
    expect(a.goalCell).toBe(4)
  })

  it('negeert het proefformulier, ongeldige waarden en onbekende id\'s', async () => {
    const act = await goal()
    await applyDetails({ id: act.id, status: 'saved', details: { corner: 4 } }) // zonder kind
    await applyDetails({ id: act.id, kind: 'doel', status: 'pending', details: { corner: 4 } })
    await applyDetails({ id: act.id, kind: 'doel', status: 'saved', details: { corner: 9, bounce: { x: 2, y: 0.5 }, path: [{ x: 0.5, y: 0.5 }] } })
    await applyDetails({ id: 'onbekend-id-123', kind: 'doel', status: 'saved', details: { corner: 1 } })
    const a = await get(act.id)
    expect(a.goalCell).toBeUndefined()
    expect(a.bounce).toBeUndefined()
    expect(a.path).toBeUndefined()
  })

  it('alleen doelpunten en 7m-doelpunten gaan naar het tweede scherm', () => {
    expect(secondScreenType('goal')).toBe(true)
    expect(secondScreenType('penalty_goal')).toBe(true)
    expect(secondScreenType('shot')).toBe(false)
  })
})
