import { normalizePosition } from './positions'

export interface RosterEntry {
  number: number
  name: string
  position: string
  isGoalkeeper: boolean
}

export interface RosterParse {
  entries: RosterEntry[]
  errors: string[]
}

const KEEPER_WORDS = new Set(['k', 'keeper', 'gk', 'doelman', 'ja', 'x'])

/**
 * Parses pasted roster lines (e.g. copied from Excel). Per line:
 * `number<sep>name[<sep>position[<sep>keeper]]` with `;`, tab or `,` as
 * separator, or just `number name` separated by spaces.
 */
export function parseRoster(text: string): RosterParse {
  const entries: RosterEntry[] = []
  const errors: string[] = []
  const seen = new Set<number>()

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line) return
    const parts = /[;\t,]/.test(line)
      ? line.split(/[;\t,]/).map((p) => p.trim())
      : (() => {
          const m = /^(\S+)\s+(.+)$/.exec(line)
          return m ? [m[1], m[2]] : [line]
        })()

    const number = Number(parts[0].replace(/^#/, ''))
    const name = parts[1] ?? ''
    // An empty number cell (";Jan") must not silently become shirt number 0.
    if (parts[0].replace(/^#/, '') === '') {
      if (parts.some((p, j) => j > 0 && p)) errors.push(`Regel ${i + 1}: rugnummer (0-99) en naam zijn verplicht.`)
      return
    }
    if (parts[0] !== '' && !Number.isInteger(number)) {
      // A header row like "nr;naam" is skipped silently.
      if (entries.length === 0 && errors.length === 0) return
      errors.push(`Regel ${i + 1}: "${parts[0]}" is geen rugnummer.`)
      return
    }
    if (number < 0 || number > 99 || !name) {
      errors.push(`Regel ${i + 1}: rugnummer (0-99) en naam zijn verplicht.`)
      return
    }
    if (seen.has(number)) {
      errors.push(`Regel ${i + 1}: rugnummer ${number} staat er dubbel in.`)
      return
    }
    seen.add(number)
    const norm = normalizePosition(parts[2] ?? '')
    if (!norm.ok) {
      errors.push(`Regel ${i + 1}: ${norm.error}`)
      return
    }
    const isGoalkeeper =
      KEEPER_WORDS.has((parts[3] ?? '').toLowerCase()) || norm.code === 'K'
    entries.push({
      number,
      name,
      position: norm.position,
      isGoalkeeper,
    })
  })
  return { entries, errors }
}
