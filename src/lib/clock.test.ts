import { describe, expect, it } from 'vitest'
import {
  HALF_MS,
  PENALTY_MS,
  activePenalties,
  capGameMs,
  countdownMs,
  elapsedInHalf,
  formatPenaltyTimes,
  halfEnded,
  periodChange,
  periodStartMs,
} from './clock'

const MIN = 60_000

describe('half clock', () => {
  it('counts down from 30:00 in the first half', () => {
    expect(countdownMs(0, 1)).toBe(HALF_MS)
    expect(countdownMs(10 * MIN, 1)).toBe(20 * MIN)
    expect(countdownMs(HALF_MS - 1000, 1)).toBe(1000)
  })
  it('jumps back to 30:00 when the half is over and stays there', () => {
    expect(halfEnded(HALF_MS, 1)).toBe(true)
    expect(countdownMs(HALF_MS, 1)).toBe(HALF_MS)
    expect(countdownMs(HALF_MS + 5000, 1)).toBe(HALF_MS)
  })
  it('half 2 starts at 30:00 of the same continuous game time', () => {
    expect(periodStartMs(2)).toBe(HALF_MS)
    expect(elapsedInHalf(HALF_MS + 90_000, 2)).toBe(90_000)
    expect(countdownMs(HALF_MS + 90_000, 2)).toBe(HALF_MS - 90_000)
    expect(halfEnded(HALF_MS + 10, 2)).toBe(false)
  })
  it('never runs past the end of the current half', () => {
    expect(capGameMs(HALF_MS + 4000, 1)).toBe(HALF_MS)
    expect(capGameMs(12 * MIN, 1)).toBe(12 * MIN)
  })
  it('plus goes to the 2nd half, minus back; the end positions are blocked', () => {
    expect(periodChange(1, 1)).toEqual({ period: 2, clockMs: HALF_MS })
    expect(periodChange(2, -1)).toEqual({ period: 1, clockMs: 0 })
    expect(periodChange(2, 1)).toBeNull()
    expect(periodChange(1, -1)).toBeNull()
  })
  it('a changed half is paused at a full 30:00 countdown', () => {
    const c = periodChange(1, 1)!
    expect(countdownMs(c.clockMs, c.period)).toBe(HALF_MS)
    expect(halfEnded(c.clockMs, c.period)).toBe(false)
  })
})

describe('2-minute suspensions', () => {
  const susp = (id: string, at: number, period = 1) => ({
    id,
    type: 'suspension' as const,
    teamId: 't',
    playerId: id,
    period,
    matchClockMs: at,
    createdAt: at,
  })

  it('lists a running suspension with the time left', () => {
    const [p] = activePenalties([susp('12', 6 * MIN + 10_000)], 6 * MIN + 40_000)
    expect(p.startMs).toBe(6 * MIN + 10_000)
    expect(p.endMs).toBe(8 * MIN + 10_000)
    expect(p.remainingMs).toBe(PENALTY_MS - 30_000)
  })
  it('stands still when the clock stands still (same game time = same remaining)', () => {
    const a = activePenalties([susp('12', 6 * MIN)], 7 * MIN)
    const b = activePenalties([susp('12', 6 * MIN)], 7 * MIN)
    expect(a[0].remainingMs).toBe(b[0].remainingMs)
    expect(a[0].remainingMs).toBe(MIN)
  })
  it('drops a suspension that is over and ignores other actions', () => {
    const other = { ...susp('9', 0), type: 'yellow_card' as const }
    expect(activePenalties([susp('12', 0), other], 2 * MIN)).toEqual([])
    expect(activePenalties([other], 0)).toEqual([])
  })
  it('carries over into the next half by default', () => {
    const at = HALF_MS - 30_000
    const now = HALF_MS + 30_000 // second half, 0:30 played
    const [p] = activePenalties([susp('5', at)], now)
    expect(p.remainingMs).toBe(PENALTY_MS - 60_000)
  })
  it('can be switched off: the suspension ends with the half', () => {
    const at = HALF_MS - 30_000
    expect(activePenalties([susp('5', at)], HALF_MS - 10_000, false)[0].endMs).toBe(HALF_MS)
    expect(activePenalties([susp('5', at)], HALF_MS, false)).toEqual([])
  })
  it('sorts by the moment the player may return', () => {
    const list = activePenalties([susp('late', 4 * MIN), susp('early', 3 * MIN)], 4 * MIN + 30_000)
    expect(list.map((p) => p.playerId)).toEqual(['early', 'late'])
  })
  it('formats as played minutes: uit, terug, nog', () => {
    const [p] = activePenalties([susp('12', 6 * MIN + 10_000)], 6 * MIN + 40_000)
    expect(formatPenaltyTimes(p, 'played')).toBe('uit 6:10, terug 8:10, nog 1:30')
  })
  it('can also format as clock time', () => {
    const [p] = activePenalties([susp('12', 6 * MIN + 10_000)], 6 * MIN + 40_000)
    expect(formatPenaltyTimes(p, 'clock')).toBe('uit 23:50, terug 21:50, nog 1:30')
  })
})

import { clockRestorePatch } from './clock'

describe('clockRestorePatch (the clock only stops by hand)', () => {
  const intent = { base: 1000, startedAt: 5000 }
  it('restarts a clock that was stopped by something else (e.g. a sync overwrite)', () => {
    expect(clockRestorePatch(intent, { clockMs: 0, clockStartedAt: undefined })).toEqual({
      clockMs: 1000,
      clockStartedAt: 5000,
    })
  })
  it('does nothing after a manual stop (no intent), while running, or when finished', () => {
    expect(clockRestorePatch(null, { clockMs: 0, clockStartedAt: undefined })).toBeNull()
    expect(clockRestorePatch(intent, { clockMs: 0, clockStartedAt: 5000 })).toBeNull()
    expect(clockRestorePatch(intent, { clockMs: 0, clockStartedAt: undefined, finishedAt: 9 })).toBeNull()
  })
})

import { MAX_TIMEOUTS_PER_HALF, timeoutsInPeriod, withPeriodEnd } from './clock'

describe('timeouts per half', () => {
  const list = [
    { teamId: 'A', period: 1 },
    { teamId: 'A', period: 1 },
    { teamId: 'A', period: 2 },
    { teamId: 'B', period: 1 },
  ]
  it('counts per team and per half; the maximum is 2', () => {
    expect(MAX_TIMEOUTS_PER_HALF).toBe(2)
    expect(timeoutsInPeriod(list, 'A', 1)).toBe(2)
    expect(timeoutsInPeriod(list, 'A', 2)).toBe(1)
    expect(timeoutsInPeriod(list, 'B', 1)).toBe(1)
    expect(timeoutsInPeriod(undefined, 'A', 1)).toBe(0)
  })
})

describe('withPeriodEnd', () => {
  it('stores the real end of a half once', () => {
    expect(withPeriodEnd(undefined, 1, 500)).toEqual([500])
    expect(withPeriodEnd([500], 1, 900)).toEqual([500])
    expect(withPeriodEnd([500], 2, 900)).toEqual([500, 900])
  })
})

import { clockForRemaining, parseCountdown } from './clock'

describe('clock set by hand', () => {
  it('converts the remaining countdown into the game clock of this half', () => {
    expect(clockForRemaining(HALF_MS, 1)).toBe(0)
    expect(clockForRemaining(20 * 60_000, 1)).toBe(10 * 60_000)
    expect(clockForRemaining(20 * 60_000, 2)).toBe(periodStartMs(2) + 10 * 60_000)
    expect(clockForRemaining(0, 1)).toBe(HALF_MS)
    expect(clockForRemaining(99 * 60_000, 1)).toBe(0) // cut off at 30:00
    expect(clockForRemaining(-5, 2)).toBe(periodStartMs(2) + HALF_MS)
  })
  it('parses minutes and seconds typed by hand', () => {
    expect(parseCountdown('12', '30')).toBe(750_000)
    expect(parseCountdown('30', '00')).toBe(HALF_MS)
    expect(parseCountdown('5', '')).toBe(300_000)
    expect(parseCountdown('30', '01')).toBeNull() // over 30:00
    expect(parseCountdown('10', '75')).toBeNull()
    expect(parseCountdown('abc', '10')).toBeNull()
    expect(parseCountdown('', '10')).toBeNull()
  })
})

describe('stacked 2-minute suspensions', () => {
  const s = (id: string, player: string, at: number) => ({
    id,
    type: 'suspension' as const,
    teamId: 't',
    playerId: player,
    period: 1,
    matchClockMs: at,
    createdAt: at,
  })
  it('2 x 2 minutes at once = one entry of 4 minutes', () => {
    const list = activePenalties([s('a', 'p7', 6 * MIN), s('b', 'p7', 6 * MIN + 1)], 6 * MIN)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ count: 2, startMs: 6 * MIN, endMs: 10 * MIN, remainingMs: 4 * MIN })
  })
  it('a second one while still out is added to the end; one after coming back is separate', () => {
    expect(activePenalties([s('a', 'p7', 6 * MIN), s('b', 'p7', 7 * MIN)], 7 * MIN)[0]).toMatchObject({
      count: 2,
      endMs: 10 * MIN,
    })
    const later = activePenalties([s('a', 'p7', 6 * MIN), s('b', 'p7', 9 * MIN)], 9 * MIN)
    expect(later).toHaveLength(1) // the first one is over; only the new one runs
    expect(later[0]).toMatchObject({ count: 1, startMs: 9 * MIN, endMs: 11 * MIN })
  })
  it('different players do not stack', () => {
    const list = activePenalties([s('a', 'p7', 6 * MIN), s('b', 'p9', 6 * MIN)], 6 * MIN)
    expect(list.map((p) => p.endMs)).toEqual([8 * MIN, 8 * MIN])
  })
  it('three at once = 6 minutes', () => {
    const list = activePenalties([s('a', 'p7', 0), s('b', 'p7', 0), s('c', 'p7', 0)], 0)
    expect(list[0]).toMatchObject({ count: 3, endMs: 6 * MIN })
  })
})
