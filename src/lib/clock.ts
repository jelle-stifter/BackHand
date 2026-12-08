import type { Action } from '../types'

/** Always 2 halves of 30 minutes. */
export const HALF_MS = 30 * 60_000
export const PENALTY_MS = 2 * 60_000
/** Each team may call at most 2 timeouts per half. */
export const MAX_TIMEOUTS_PER_HALF = 2

/** Remember when a half ended (real time); an already known end time is kept. */
export function withPeriodEnd(ends: number[] | undefined, period: number, now: number): number[] {
  const out = [...(ends ?? [])]
  if (out[period - 1] === undefined) out[period - 1] = now
  return out
}

/** How many timeouts a team already used in a half. */
export function timeoutsInPeriod(
  timeouts: { teamId: string; period: number }[] | undefined,
  teamId: string,
  period: number,
): number {
  return (timeouts ?? []).filter((t) => t.teamId === teamId && t.period === period).length
}

// Open customer questions: the defaults are chosen here, one constant each.
/** TODO klantvraag 1: wissels tijdens de wedstrijd bijhouden? Standaard: nee. */
export const TRACK_SUBSTITUTIONS = false
/** TODO klantvraag 2: straftijd als gespeelde minuten of als kloktijd? Standaard: gespeelde minuten. */
export const PENALTY_TIME_DISPLAY: 'played' | 'clock' = 'played'
/** TODO klantvraag 3: loopt een straf vlak voor het einde van een helft door? Standaard: ja. */
export const PENALTY_CARRIES_OVER = true

/**
 * `Match.clockMs` is the game time played so far, continuous over the halves
 * (half 2 starts at 30:00). These helpers turn it into the per-half countdown.
 */
export function periodStartMs(period: number): number {
  return (Math.max(1, period) - 1) * HALF_MS
}

/** Time played in the current half, 0..HALF_MS. */
export function elapsedInHalf(gameMs: number, period: number): number {
  return Math.min(HALF_MS, Math.max(0, gameMs - periodStartMs(period)))
}

/** The half is over: the clock reached 0:00 and stays stopped. */
export function halfEnded(gameMs: number, period: number): boolean {
  return gameMs - periodStartMs(period) >= HALF_MS
}

/** What the big clock shows: counts down from 30:00; after 0:00 it jumps back to 30:00. */
export function countdownMs(gameMs: number, period: number): number {
  if (halfEnded(gameMs, period)) return HALF_MS
  return HALF_MS - elapsedInHalf(gameMs, period)
}

/**
 * The game clock value (`Match.clockMs`) for a hand-set countdown: what the big
 * clock must show (remaining time in this half, 0..30:00). Values outside that
 * range are cut off.
 */
export function clockForRemaining(remainingMs: number, period: number): number {
  const remaining = Math.min(HALF_MS, Math.max(0, Math.round(remainingMs)))
  return periodStartMs(period) + HALF_MS - remaining
}

/** "mm" and "ss" typed by hand to milliseconds; null when it is not a valid time within the half. */
export function parseCountdown(minutes: string, seconds: string): number | null {
  if (!/^\d{1,2}$/.test(minutes.trim()) || !/^\d{1,2}$/.test(seconds.trim() || '0')) return null
  const m = Number(minutes.trim())
  const s = Number(seconds.trim() || '0')
  if (s > 59) return null
  const ms = (m * 60 + s) * 1000
  return ms > HALF_MS ? null : ms
}

/** Game time never runs past the end of the current half. */
export function capGameMs(gameMs: number, period: number): number {
  return Math.min(gameMs, periodStartMs(period) + HALF_MS)
}

/** Clock value when switching half; the clock is paused at 30:00 of the new half. */
export function periodChange(
  period: number,
  delta: 1 | -1,
  periods = 2,
  /** Clock per half when it was left: going back and forth loses no time. */
  saved?: (number | null | undefined)[],
): { period: number; clockMs: number } | null {
  const next = period + delta
  if (next < 1 || next > periods) return null
  return { period: next, clockMs: saved?.[next - 1] ?? periodStartMs(next) }
}

export interface ActivePenalty {
  actionId: string
  teamId: string
  playerId: string
  staffId?: string
  period: number
  startMs: number
  endMs: number
  remainingMs: number
  /** How many 2-minute suspensions are stacked in this entry (2 at once = 4 minutes). */
  count: number
}

/**
 * Running 2-minute suspensions. The timer is the game clock, so it stands
 * still when the clock stands still. `nowMs` is the (capped) game time.
 * A new suspension for a player who is still out is added to the end of the
 * one that runs: 2 x 2 minutes = 4 minutes, shown as one entry.
 */
export function activePenalties(
  actions: Pick<
    Action,
    'id' | 'type' | 'teamId' | 'playerId' | 'staffId' | 'period' | 'matchClockMs' | 'createdAt' | 'groupId'
  >[],
  nowMs: number,
  carryOver = PENALTY_CARRIES_OVER,
): ActivePenalty[] {
  const who_ = (a: { playerId: string; staffId?: string }) => (a.staffId ? `s:${a.staffId}` : `p:${a.playerId}`)
  const suspensions = actions.filter((a) => a.type === 'suspension')
  // A direct red card also means 2 minutes with a player less. Not counted again when it
  // belongs to a suspension (3rd time) or when the coach also tapped "2 Min" for it.
  const directRed = actions.filter(
    (a) =>
      a.type === 'red_card' &&
      !suspensions.some(
        (s) =>
          (a.groupId !== undefined && s.groupId === a.groupId) ||
          (who_(s) === who_(a) && Math.abs(s.matchClockMs - a.matchClockMs) <= 10_000),
      ),
  )
  const sorted = [...suspensions, ...directRed]
    .sort((a, b) => a.matchClockMs - b.matchClockMs || a.createdAt - b.createdAt)
  const open = new Map<string, Omit<ActivePenalty, 'remainingMs'>>()
  const blocks: Omit<ActivePenalty, 'remainingMs'>[] = []
  const cap = (end: number, period: number) =>
    carryOver ? end : Math.min(end, periodStartMs(period) + HALF_MS)
  for (const a of sorted) {
    const who = who_(a)
    const block = open.get(who)
    if (block && a.matchClockMs < block.endMs) {
      // Still out: this suspension starts when the previous one ends.
      block.endMs = cap(block.endMs + PENALTY_MS, block.period)
      block.count++
      continue
    }
    const fresh = {
      actionId: a.id,
      teamId: a.teamId,
      playerId: a.playerId,
      staffId: a.staffId,
      period: a.period,
      startMs: a.matchClockMs,
      endMs: cap(a.matchClockMs + PENALTY_MS, a.period),
      count: 1,
    }
    open.set(who, fresh)
    blocks.push(fresh)
  }
  return blocks
    .map((b) => ({ ...b, remainingMs: b.endMs - nowMs }))
    .filter((b) => b.remainingMs > 0)
    .sort((a, b) => a.endMs - b.endMs)
}

function mmss(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** "uit 6:10, terug 8:10, nog 1:30" (as played minutes, or as clock time). */
export function formatPenaltyTimes(
  p: Pick<ActivePenalty, 'startMs' | 'endMs' | 'remainingMs'>,
  mode: 'played' | 'clock' = PENALTY_TIME_DISPLAY,
): string {
  const point = (ms: number) => {
    if (mode === 'played') return mmss(ms)
    // Clock time: what the countdown showed (or will show) in that half.
    const half = Math.min(Math.floor(ms / HALF_MS), 1)
    return mmss(HALF_MS - (ms - half * HALF_MS))
  }
  return `uit ${point(p.startMs)}, terug ${point(p.endMs)}, nog ${mmss(p.remainingMs)}`
}

/** What the coach last asked the clock to do: running since `startedAt`, on top of `base`. */
export interface ClockIntent {
  base: number
  startedAt: number
}

/**
 * The clock must only stop by hand (Stop, Timeout, end of half, end of match).
 * If it is stopped by something else (e.g. an older copy from the server
 * overwrote the match), this returns the patch that starts it again exactly
 * where it would be now. Null = nothing to fix.
 */
export function clockRestorePatch(
  intent: ClockIntent | null,
  current: { clockMs: number; clockStartedAt: number | undefined; finishedAt?: number },
): { clockMs: number; clockStartedAt: number } | null {
  if (!intent || current.finishedAt) return null
  if (current.clockStartedAt !== undefined && current.clockStartedAt !== null) return null
  return { clockMs: intent.base, clockStartedAt: intent.startedAt }
}
