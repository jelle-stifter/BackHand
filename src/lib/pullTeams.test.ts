import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({
  onlineEnabled: true,
  supabase: {
    from: (table: string) => {
      const data = table === 'teams' ? [{ id: 't1', name: 'Nieuwe naam', updated_at: '2026-12-08' }] : []
      const query = { select: () => query, gte: () => query, order: () => query, range: async () => ({ data, error: null }) }
      return query
    },
  },
}))

import { db } from '../db/schema'
import { pullAll } from './sync'

describe('pullAll', () => {
  it('keeps the short name and staff of a team (the server only knows the name)', async () => {
    const staff = [{ id: 's1', name: 'Robin', role: 'Eerste trainer' }]
    await db.teams.put({ id: 't1', name: 'Oud', shortName: 'EHV', staff, schemaVersion: 2 })
    await pullAll([])
    expect(await db.teams.get('t1')).toMatchObject({ name: 'Nieuwe naam', shortName: 'EHV', staff })
  })
})
