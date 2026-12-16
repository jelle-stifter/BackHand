import { describe, expect, it } from 'vitest'
import type { Action } from '../types'
import { seasonPlayerRows } from './season'
import { TEAM_COLORS, heatColorFor, needsOutline } from './teamColors'

const hex = (name: string) => TEAM_COLORS.find((c) => c.name === name)!.hex

describe('team colours that vanish into the background', () => {
  it('get an edge', () => {
    for (const n of ['Zwart', 'Marineblauw', 'Donkerrood', 'Donkergroen', 'Wit']) expect(needsOutline(hex(n))).toBe(true)
    for (const n of ['Rood', 'Blauw', 'Geel', 'Lichtblauw', 'Grijs']) expect(needsOutline(hex(n))).toBe(false)
    expect(needsOutline('var(--brand)')).toBe(false)
  })
  it('a white team is still visible in the heatmap', () => {
    expect(heatColorFor(hex('Wit'))).not.toBe(hex('Wit'))
    expect(heatColorFor(hex('Rood'))).toBe(hex('Rood'))
  })
})

describe('matches played on the season page', () => {
  it('counts a match in which a player was only fouled', () => {
    const a = (id: string, matchId: string, extra: object) =>
      ({ id, matchId, teamId: 't', playerId: 'taker', type: 'goal', period: 1, matchClockMs: 0, createdAt: 0, videoTimeMs: null, schemaVersion: 2, ...extra }) as Action
    const rows = seasonPlayerRows(new Set(['m1', 'm2']), [
      a('1', 'm1', { playerId: 'p' }),
      a('2', 'm2', { type: 'penalty_goal', fouledId: 'p' }),
    ])
    expect(rows.find((r) => r.playerId === 'p')!.matches).toBe(2)
  })
})
