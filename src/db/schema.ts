import Dexie, { type EntityTable, type Table } from 'dexie'
import type { Action, Match, Player, Team } from '../types'
import { hasOnlineTeams } from '../lib/membershipCache'

export type SyncTable = 'teams' | 'players' | 'matches' | 'actions'

/** A local change that still has to be sent to the server. */
export interface OutboxEntry {
  /** `${table}:${id}`: the latest change of a row replaces the older one. */
  key: string
  table: SyncTable
  id: string
  op: 'put' | 'delete'
  at: number
}

/**
 * Transactions that apply data coming FROM the server. Their writes must not
 * be queued again for upload.
 */
export const remoteTransactions = new WeakSet<object>()

/** Transactions (back-up restore) whose deletes must stay local: never delete online data. */
export const keepServerTransactions = new WeakSet<object>()

/** Swappable in tests; in the app: only track when this device has online teams. */
export const tracking = { enabled: hasOnlineTeams }

export class BackhandDB extends Dexie {
  teams!: EntityTable<Team, 'id'>
  players!: EntityTable<Player, 'id'>
  matches!: EntityTable<Match, 'id'>
  actions!: EntityTable<Action, 'id'>
  outbox!: EntityTable<OutboxEntry, 'key'>

  // The IndexedDB name stays 'pivotal' (old app name): renaming it would hide all data already stored on devices.
  constructor(name = 'pivotal') {
    super(name)
    this.version(1).stores({
      teams: 'id, name',
      players: 'id, teamId, number',
      matches: 'id, date',
      actions: 'id, matchId, teamId, playerId, type, period, createdAt',
    })
    // Version 2: queue of local changes for the automatic sync.
    this.version(2).stores({
      outbox: 'key, table',
    })

    // Version 3 (SCHEMA_VERSION 2): matches know which side our own team plays on.
    // The upgrade is a local fix-up, so it must not be queued for upload.
    this.version(3)
      .stores({})
      .upgrade(async (tx) => {
        remoteTransactions.add(tx)
        await tx
          .table('matches')
          .toCollection()
          .modify((m: { ownSide?: string }) => {
            if (m.ownSide === undefined) m.ownSide = 'home'
          })
      })

    const track = (
      trans: object,
      table: SyncTable,
      id: unknown,
      op: OutboxEntry['op'],
    ) => {
      if (!tracking.enabled() || remoteTransactions.has(trans)) return
      if (op === 'delete' && keepServerTransactions.has(trans)) return
      // Queue after the change itself is committed.
      ;(trans as { on: (e: string, f: () => void) => void }).on('complete', () => {
        void this.outbox
          .put({ key: `${table}:${String(id)}`, table, id: String(id), op, at: Date.now() })
          .catch(() => undefined)
      })
    }

    for (const name of ['teams', 'players', 'matches', 'actions'] as const) {
      const table = this[name] as unknown as Table
      table.hook('creating', (primKey, obj, trans) => {
        track(trans, name, primKey ?? (obj as { id: string }).id, 'put')
      })
      table.hook('updating', (_mods, primKey, _obj, trans) => {
        track(trans, name, primKey, 'put')
      })
      table.hook('deleting', (primKey, _obj, trans) => {
        track(trans, name, primKey, 'delete')
      })
    }
  }
}

export const db = new BackhandDB()
