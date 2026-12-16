import { describe, expect, it } from 'vitest'
import { byDateTime } from './season'

describe('byDateTime', () => {
  it('orders matches on one day by start time', () => {
    const list = [
      { date: '2026-12-08', time: '16:00' },
      { date: '2026-12-07', time: '20:00' },
      { date: '2026-12-08', time: '10:00' },
    ]
    expect(list.sort(byDateTime).map((m) => `${m.date} ${m.time}`)).toEqual([
      '2026-12-07 20:00',
      '2026-12-08 10:00',
      '2026-12-08 16:00',
    ])
  })
})
