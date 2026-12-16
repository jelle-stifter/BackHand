import { db as defaultDb, type BackhandDB } from './schema'
import { buildDemo } from '../lib/demo'
import { KEEPER_FACED_TYPES } from '../lib/actions'
import { POSITION_POINT, normalizePosition } from '../lib/positions'
import {
  SCHEMA_VERSION,
  type Action,
  type ActionType,
  type Match,
  type MatchFormat,
  type Player,
  type PlayerPositionCode,
  type PositionCode,
  type Side,
  type Team,
  type TodoField,
  type Timeout,
} from '../types'
import { removeStaff } from '../lib/prep'

const uid = () => crypto.randomUUID()

export function createRepo(db: BackhandDB = defaultDb) {
  // Shirt numbers must be unique per team: keyboard entry selects by number.
  const assertValidNumber = (number: number) => {
    if (!Number.isInteger(number) || number < 0 || number > 99)
      throw new Error('Rugnummer moet tussen 0 en 99 liggen.')
  }

  async function assertFreeNumber(
    teamId: string,
    number: number,
    exceptId?: string,
  ) {
    const clash = await db.players
      .where('teamId')
      .equals(teamId)
      .filter((p) => p.number === number && p.id !== exceptId)
      .count()
    if (clash > 0)
      throw new Error(`Speler ${number} is al ingevoerd.`)
  }

  async function assertFreeTeamName(name: string, exceptId?: string) {
    const wanted = name.trim().toLowerCase()
    const clash = await db.teams
      .filter((t) => t.id !== exceptId && t.name.trim().toLowerCase() === wanted)
      .count()
    if (clash > 0) throw new Error(`Er is al een team met de naam "${name}".`)
  }

  /** "Nog invullen" marks that an action of this type can still have. */
  const todoApplies = (field: TodoField, type: ActionType) =>
    field === 'keeper'
      ? KEEPER_FACED_TYPES.includes(type)
      : field === 'schutter'
        ? type === 'save' || type === 'block'
        : field === 'assist'
          ? type === 'goal'
          : field === 'positie'
            ? ['goal', 'penalty_goal', 'shot', 'off_target', 'save', 'block'].includes(type)
            : field === 'fouled' || field === 'fouler'
              ? type.startsWith('penalty_')
              : true

  /** Full name + abbreviation of a typed position; throws a clear message when unknown. */
  function withPosition<T extends { position?: string; positionCode?: PlayerPositionCode }>(p: T): T {
    if (p.position === undefined) return p
    const r = normalizePosition(p.position)
    if (!r.ok) throw new Error(r.error)
    return { ...p, position: r.position, positionCode: r.code }
  }

  return {
    /**
     * Loads the finished demo match with teams, players and ~150 actions.
     * Ids are stable, so calling it twice replaces instead of duplicating.
     * Returns the id of the demo match.
     */
    async loadDemo(date: string): Promise<string> {
      const d = buildDemo(date, Date.now())
      await db.transaction(
        'rw',
        db.teams,
        db.players,
        db.matches,
        db.actions,
        async () => {
          await db.teams.bulkPut(d.teams)
          await db.players.bulkPut(d.players)
          await db.matches.bulkPut(d.matches)
          await db.actions.bulkPut(d.actions)
        },
      )
      return d.match.id
    },

    /** Removes only the demo data (by its stable ids); other data is untouched. */
    async removeDemo(): Promise<void> {
      const d = buildDemo('2000-01-01', 0)
      await db.transaction(
        'rw',
        db.teams,
        db.players,
        db.matches,
        db.actions,
        async () => {
          const ids = d.matches.map((m) => m.id)
          await db.actions.where('matchId').anyOf(ids).delete()
          await db.matches.bulkDelete(ids)
          // A match of your own against a demo team keeps that team and its players.
          const inUse = new Set(
            (await db.matches.toArray()).flatMap((m) => [m.homeTeamId, m.awayTeamId]),
          )
          await db.players.bulkDelete(d.players.filter((p) => !inUse.has(p.teamId)).map((p) => p.id))
          const gone = d.teams.map((t) => t.id).filter((id) => !inUse.has(id))
          await db.players.where('teamId').anyOf(gone).delete()
          await db.teams.bulkDelete(gone)
        },
      )
    },

    // Teams
    async addTeam(name: string): Promise<Team> {
      const team: Team = { id: uid(), name, schemaVersion: SCHEMA_VERSION }
      await db.teams.add(team)
      return team
    },
    /** For the form: refuses a name that exists; one transaction, so a double click cannot add it twice. */
    async addUniqueTeam(name: string): Promise<Team> {
      const team: Team = { id: uid(), name, schemaVersion: SCHEMA_VERSION }
      await db.transaction('rw', db.teams, async () => {
        await assertFreeTeamName(name)
        await db.teams.add(team)
      })
      return team
    },
    async renameTeam(id: string, name: string) {
      await db.transaction('rw', db.teams, async () => {
        await assertFreeTeamName(name, id)
        await db.teams.update(id, { name })
      })
    },
    async updateTeam(id: string, patch: Partial<Omit<Team, 'id'>>) {
      await db.teams.update(id, patch)
    },
    /** What deleting this team removes: players, matches and their actions. */
    async teamUsage(id: string) {
      const matches = await db.matches
        .filter((m) => m.homeTeamId === id || m.awayTeamId === id)
        .toArray()
      const players = await db.players.where('teamId').equals(id).count()
      const actions = matches.length
        ? await db.actions.where('matchId').anyOf(matches.map((m) => m.id)).count()
        : 0
      return { players, matches: matches.length, actions }
    },
    /** Deletes the team with its players, matches and actions (no orphans). */
    async deleteTeam(id: string) {
      await db.transaction('rw', db.teams, db.players, db.matches, db.actions, async () => {
        const matchIds = (
          await db.matches.filter((m) => m.homeTeamId === id || m.awayTeamId === id).toArray()
        ).map((m) => m.id)
        await db.actions.where('matchId').anyOf(matchIds).delete()
        await db.matches.bulkDelete(matchIds)
        await db.players.where('teamId').equals(id).delete()
        await db.teams.delete(id)
      })
    },

    /** Staff with cards or suspensions stays: the match history shows their name. */
    async deleteStaff(teamId: string, staffId: string) {
      await db.transaction('rw', db.teams, db.actions, async () => {
        if ((await db.actions.filter((a) => a.staffId === staffId).count()) > 0)
          throw new Error('Dit staflid heeft kaarten of straffen in een wedstrijd')
        const team = await db.teams.get(teamId)
        if (team) await db.teams.update(teamId, { staff: removeStaff(team.staff, staffId) })
      })
    },

    // Players
    async addPlayer(p: Omit<Player, 'id' | 'schemaVersion'>): Promise<Player> {
      assertValidNumber(p.number)
      return db.transaction('rw', db.players, async () => {
        await assertFreeNumber(p.teamId, p.number)
        const player: Player = { ...withPosition(p), id: uid(), schemaVersion: SCHEMA_VERSION }
        await db.players.add(player)
        return player
      })
    },
    async updatePlayer(id: string, patch: Partial<Omit<Player, 'id'>>) {
      await db.transaction('rw', db.players, async () => {
        const current = await db.players.get(id)
        if (!current) throw new Error('Speler niet gevonden')
        if (patch.number !== undefined && patch.number !== current.number) assertValidNumber(patch.number)
        await assertFreeNumber(
          patch.teamId ?? current.teamId,
          patch.number ?? current.number,
          id,
        )
        await db.players.update(id, withPosition(patch))
      })
    },
    async deletePlayer(id: string) {
      await db.transaction('rw', db.players, db.matches, db.actions, async () => {
        const used = await db.actions
          .filter((a) => [a.playerId, a.assistId, a.shooterId, a.goalkeeperId, a.fouledId, a.foulerId].includes(id))
          .count()
        if (used > 0) throw new Error('Speler heeft acties in een wedstrijd')
        await db.players.delete(id)
        // Not on court or in the preparation any more either.
        for (const m of await db.matches.toArray()) {
          const patch: Partial<Match> = {}
          const gk = m.activeGoalkeeper ?? {}
          if (gk.home === id || gk.away === id)
            patch.activeGoalkeeper = {
              home: gk.home === id ? undefined : gk.home,
              away: gk.away === id ? undefined : gk.away,
            }
          if (m.penaltyTakers?.includes(id)) patch.penaltyTakers = m.penaltyTakers.filter((x) => x !== id)
          if (m.absent?.[id]) {
            const { [id]: _, ...rest } = m.absent
            patch.absent = rest
          }
          if (Object.keys(patch).length > 0) await db.matches.update(m.id, patch)
        }
      })
    },

    // Matches
    async addMatch(m: {
      homeTeamId: string
      awayTeamId: string
      date: string
      time?: string
      location?: string
      /** New matches are always 2 halves. */
      format?: MatchFormat
      ownSide?: Side
      opponentColor?: string
      homeColor?: string
      awayColor?: string
    }): Promise<Match> {
      if (m.homeTeamId === m.awayTeamId)
        throw new Error('Thuis- en uitteam moeten verschillen')
      const match: Match = {
        ...m,
        format: m.format ?? 2,
        ownSide: m.ownSide ?? 'home',
        id: uid(),
        currentPeriod: 1,
        clockMs: 0,
        activeGoalkeeper: {},
        schemaVersion: SCHEMA_VERSION,
      }
      await db.matches.add(match)
      return match
    },
    async updateMatch(id: string, patch: Partial<Omit<Match, 'id'>>) {
      await db.matches.update(id, patch)
    },
    async setActiveGoalkeeper(
      matchId: string,
      side: Side,
      playerId: string | undefined,
    ) {
      const m = await db.matches.get(matchId)
      if (!m) throw new Error('Wedstrijd niet gevonden')
      await db.matches.update(matchId, {
        activeGoalkeeper: { ...m.activeGoalkeeper, [side]: playerId },
      })
    },
    /** Timeouts only count for the report: who, and when on the game clock. */
    async addTimeout(matchId: string, timeout: Timeout) {
      await db.transaction('rw', db.matches, async () => {
        const m = await db.matches.get(matchId)
        if (!m) throw new Error('Wedstrijd niet gevonden')
        // A double tap is one timeout.
        const double = m.timeouts?.some(
          (t) =>
            t.teamId === timeout.teamId &&
            t.period === timeout.period &&
            t.clockMs === timeout.clockMs &&
            Date.now() - (t.createdAt ?? 0) < 2000,
        )
        if (double) return
        await db.matches.update(matchId, {
          timeouts: [...(m.timeouts ?? []), { createdAt: Date.now(), ...timeout }],
        })
      })
    },
    async deleteMatch(id: string) {
      await db.transaction('rw', db.matches, db.actions, async () => {
        await db.actions.where('matchId').equals(id).delete()
        await db.matches.delete(id)
      })
    },

    // Actions
    /**
     * Logs an action. For goals, stores the opposing goalkeeper currently on
     * court so goals conceded stay correct if the keeper changes later.
     */
    async logAction(input: {
      matchId: string
      teamId: string
      playerId: string
      type: ActionType
      /** Live clock value; falls back to the last persisted match clock. */
      clockMs?: number
      /** Attack-normalized court position; both or neither. */
      x?: number
      y?: number
      /** Overrides the keeper on court (goals against: the keeper chosen on screen). */
      goalkeeperId?: string
      position?: PositionCode
      assistId?: string
      fouledId?: string
      foulerId?: string
      staffId?: string
      shooterId?: string
      todo?: TodoField[]
      rebound?: boolean
      groupId?: string
    }): Promise<Action> {
      const { clockMs, x, y, ...fields } = input
      const match = await db.matches.get(input.matchId)
      if (!match) throw new Error('Wedstrijd niet gevonden')
      let goalkeeperId: string | undefined = input.goalkeeperId
      // A keeper that was skipped ("invullen na de wedstrijd") is not guessed.
      if (
        goalkeeperId === undefined &&
        !input.todo?.includes('keeper') &&
        KEEPER_FACED_TYPES.includes(input.type)
      ) {
        const opposing: Side =
          input.teamId === match.homeTeamId ? 'away' : 'home'
        goalkeeperId = match.activeGoalkeeper[opposing]
      }
      const action: Action = {
        id: uid(),
        ...fields,
        period: match.currentPeriod,
        matchClockMs: clockMs ?? match.clockMs,
        createdAt: Date.now(),
        videoTimeMs: null,
        goalkeeperId,
        schemaVersion: SCHEMA_VERSION,
      }
      // Only store a position when a complete one was given; a position code
      // gets its representative spot so the heatmaps can use it.
      // A stop or block has the position of the opponent's shot: stored as text only,
      // it has no spot on the court of the team that logged it.
      const spot =
        x !== undefined && y !== undefined
          ? { x, y }
          : input.position && input.type !== 'save' && input.type !== 'block'
            ? POSITION_POINT[input.position]
            : undefined
      if (spot) {
        action.x = spot.x
        action.y = spot.y
      }
      await db.actions.add(action)
      return action
    },
    async updateAction(
      id: string,
      patch: Partial<
        Pick<
          Action,
          | 'playerId'
          | 'teamId'
          | 'type'
          | 'period'
          | 'matchClockMs'
          | 'goalkeeperId'
          | 'position'
          | 'shooterId'
          | 'assistId'
          | 'todo'
          | 'fouledId'
          | 'foulerId'
          | 'x'
          | 'y'
          | 'bounce'
          | 'goalCell'
          | 'path'
          | 'note'
        >
      >,
    ) {
      const current = await db.actions.get(id)
      if (!current) throw new Error('Actie niet gevonden')
      const next = { ...patch }
      // Keep goalkeeperId consistent when the action type changes (unless the caller sets it).
      if ('goalkeeperId' in patch) {
        next.goalkeeperId = patch.goalkeeperId || undefined
      } else if (patch.type !== undefined && patch.type !== current.type) {
        const wasFaced = KEEPER_FACED_TYPES.includes(current.type)
        const isFaced = KEEPER_FACED_TYPES.includes(patch.type)
        if (isFaced && wasFaced) {
          // e.g. goal -> 7m goal: keep the keeper that was credited at the time
        } else if (isFaced) {
          const match = await db.matches.get(current.matchId)
          if (match) {
            const opposing: Side =
              (patch.teamId ?? current.teamId) === match.homeTeamId
                ? 'away'
                : 'home'
            next.goalkeeperId = match.activeGoalkeeper[opposing]
          }
        } else {
          next.goalkeeperId = undefined
        }
      }
      // A position code gets its representative spot (heatmaps), unless a spot was given.
      const finalType = patch.type ?? current.type
      // Another type: marks it cannot have would stay "nog invullen" for ever.
      if (finalType !== current.type) {
        const todo = ('todo' in next ? next.todo : current.todo)?.filter((f) => todoApplies(f, finalType))
        next.todo = todo?.length ? todo : undefined
      }
      // Nobody assists their own goal.
      const assist = 'assistId' in next ? next.assistId : current.assistId
      if (assist && assist === (next.playerId ?? current.playerId)) next.assistId = undefined
      if (
        patch.position !== undefined &&
        patch.x === undefined &&
        patch.y === undefined &&
        finalType !== 'save' &&
        finalType !== 'block'
      ) {
        const spot = POSITION_POINT[patch.position]
        next.x = spot.x
        next.y = spot.y
      }
      await db.actions.update(id, next)
    },
    async deleteAction(id: string) {
      await db.actions.delete(id)
    },
    async undoLastAction(matchId: string): Promise<Action | undefined> {
      const all = await db.actions.where('matchId').equals(matchId).toArray()
      const last = all.sort((a, b) => b.createdAt - a.createdAt)[0]
      if (!last) return undefined
      // Actions logged in one flow (penalty + rebound) are undone together.
      const ids = last.groupId
        ? all.filter((a) => a.groupId === last.groupId).map((a) => a.id)
        : [last.id]
      await db.actions.bulkDelete(ids)
      return last
    },
    /** "Ongedaan maken": removes what was done last, an action (group) or a timeout. */
    async undoLast(matchId: string): Promise<'action' | 'timeout' | undefined> {
      const match = await db.matches.get(matchId)
      const timeouts = match?.timeouts ?? []
      const timeout = timeouts[timeouts.length - 1]
      const actions = await db.actions.where('matchId').equals(matchId).toArray()
      const lastAction = Math.max(0, ...actions.map((a) => a.createdAt))
      if (timeout && (timeout.createdAt ?? 0) >= lastAction) {
        await db.matches.update(matchId, { timeouts: timeouts.slice(0, -1) })
        return 'timeout'
      }
      return (await this.undoLastAction(matchId)) ? 'action' : undefined
    },
  }
}

export const repo = createRepo()
