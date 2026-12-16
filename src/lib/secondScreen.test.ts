import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { db } from '../db/schema'
import { repo } from '../db/repo'
import { applyDetails, secondScreenShot, secondScreenType } from './secondScreen'
import { POSITION_POINT } from './positions'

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

  it('overschrijft een latere verbetering in het rapport niet bij opnieuw verbinden', async () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) })
    const act = await goal()
    const d = { id: act.id, kind: 'doel', status: 'saved', details: { corner: 2 } }
    await applyDetails(d)
    await repo.updateAction(act.id, { goalCell: 7 })
    await applyDetails(d)
    expect((await get(act.id)).goalCell).toBe(7)
    vi.unstubAllGlobals()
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

  it('alle schoten gaan naar het tweede scherm, andere acties niet', () => {
    for (const t of ['goal', 'penalty_goal', 'penalty_saved', 'penalty_miss', 'shot', 'off_target', 'save', 'block'])
      expect(secondScreenType(t)).toBe(true)
    for (const t of ['turnover', 'foul', 'assist', 'yellow_card', 'interception']) expect(secondScreenType(t)).toBe(false)
  })

  const players = [
    { id: 'h7', number: 7, teamId: 'HVM' },
    { id: 'e9', number: 9, teamId: 'EHV' },
  ]
  it('kopje, rugnummer en beginpositie per soort schot, ook van de tegenstander', () => {
    expect(secondScreenShot({ type: 'goal', teamId: 'HVM', playerId: 'h7' }, { x: 0.8, y: 0.3 }, 'HVM', players)).toEqual({
      number: 7, label: 'Goal', shooter: { x: 0.8, y: 0.3 },
    })
    expect(secondScreenShot({ type: 'goal', teamId: 'EHV', playerId: 'e9' }, {}, 'HVM', players)).toEqual({ number: 9, label: 'Goal (tegen)' })
    expect(secondScreenShot({ type: 'off_target', teamId: 'HVM', playerId: 'h7' }, {}, 'HVM', players)?.label).toBe('Niet op doel')
    // Een save: de schutter is de tegenstander; de positie komt uit de code (in zijn vlak).
    const s = secondScreenShot({ type: 'save', teamId: 'HVM', playerId: 'hk', shooterId: 'e9', position: 'RO' }, { x: 0.1, y: 0.1 }, 'HVM', players)
    expect(s).toEqual({ number: 9, label: 'Gestopt (tegen)', shooter: POSITION_POINT.RO })
    expect(secondScreenShot({ type: 'penalty_saved', teamId: 'EHV', playerId: 'e9' }, {}, 'HVM', players)?.label).toBe('7m gestopt (tegen)')
  })

  it('geeft de naam van de speler mee, behalve een standaardnaam of lege naam', () => {
    const named = [
      { id: 'a', number: 7, teamId: 'HVM', name: 'Sem Bakker' },
      { id: 'b', number: 9, teamId: 'EHV', name: 'Speler 9' },
      { id: 'c', number: 4, teamId: 'EHV', name: '  ' },
    ]
    expect(secondScreenShot({ type: 'goal', teamId: 'HVM', playerId: 'a' }, {}, 'HVM', named)?.name).toBe('Sem Bakker')
    expect(secondScreenShot({ type: 'goal', teamId: 'EHV', playerId: 'b' }, {}, 'HVM', named)?.name).toBeUndefined()
    expect(secondScreenShot({ type: 'goal', teamId: 'EHV', playerId: 'c' }, {}, 'HVM', named)?.name).toBeUndefined()
  })

  it('zonder bekende schutter, of zonder schot, geen bericht', () => {
    expect(secondScreenShot({ type: 'save', teamId: 'HVM', playerId: 'hk' }, {}, 'HVM', players)).toBeNull()
    expect(secondScreenShot({ type: 'goal', teamId: 'HVM', playerId: '' }, {}, 'HVM', players)).toBeNull()
    expect(secondScreenShot({ type: 'turnover', teamId: 'HVM', playerId: 'h7' }, {}, 'HVM', players)).toBeNull()
  })

  it('bij een stop wordt de schietpositie niet in de actie van de keeper gezet (ander vlak)', async () => {
    const h = await repo.addTeam('HVM2')
    const a = await repo.addTeam('EHV2')
    const k = await repo.addPlayer({ teamId: h.id, name: 'K', number: 1, position: '', isGoalkeeper: true })
    const m = await repo.addMatch({ homeTeamId: h.id, awayTeamId: a.id, date: '2026-12-05' })
    const act = await repo.logAction({ matchId: m.id, teamId: h.id, playerId: k.id, type: 'save', position: 'RO' })
    await applyDetails({ id: act.id, kind: 'doel', status: 'saved', details: { corner: 4, shooter: { x: 0.8, y: 0.3 }, bounce: { x: 0.9, y: 0.4 } } })
    const r = await get(act.id)
    expect(r.goalCell).toBe(4)
    expect(r.bounce).toEqual({ x: 0.9, y: 0.4 })
    expect(r.x).toBeUndefined()
  })
})
