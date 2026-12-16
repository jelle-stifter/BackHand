import { useEffect, useRef, useState } from 'react'
import { repo } from '../../db/repo'
import { announceGoal, secondScreenShot } from '../../lib/secondScreen'
import { ACTION_META } from '../../lib/actions'
import {
  applyDeferred,
  buildActions,
  isDeferredKey,
  TODO_ANSWER,
  lastAnsweredKey,
  nextStep,
  type Answers,
  type FlowSpec,
  type Step,
} from '../../lib/flows'
import Overlay from '../Overlay'
import { opponentTeamId, ownSide, ownTeamId, shortName } from '../../lib/ownTeam'
import { POSITION_ROWS, positionLabel } from '../../lib/positions'
import { validateOpponentInput } from '../../lib/prep'
import type { Action, Match, Player, Team } from '../../types'

interface Item {
  value: string
  number?: number
  name: string
  sub?: string
  /** Disqualified (red or blue card): still selectable, but clearly marked. */
  out?: boolean
}

function flowTitle(spec: FlowSpec): string {
  switch (spec.kind) {
    case 'goal':
      return 'Doelpunt'
    case 'penalty':
      return '7 meter'
    case 'save':
      return 'Stop'
    case 'block':
      return 'Block'
    case 'single':
    case 'card':
      return ACTION_META[spec.type].label
  }
}

/** The grid of players (or staff) with a search box for number or name. */
function ItemGrid({
  items,
  quick = [],
  onPick,
  onAddNumber,
  onSkip,
  skipLabel,
  onTodo,
  todoLabel = 'Overslaan, invullen na de wedstrijd',
}: {
  items: Item[]
  /** Values that are shown first, larger (the coach's top 3 penalty takers). */
  quick?: string[]
  onPick: (value: string) => void
  /** Opponents: a number that is not in the list can be added right away. */
  onAddNumber?: (n: number) => void
  onSkip?: () => void
  skipLabel?: string
  /** Skip now, fill in after the match (the action is saved as "Nog invullen"). */
  onTodo?: () => void
  todoLabel?: string
}) {
  const [q, setQ] = useState('')
  const text = q.trim().toLowerCase()
  const isNumber = /^\d{1,3}$/.test(text)
  const shown = items.filter((i) =>
    text === ''
      ? true
      : isNumber
        ? String(i.number ?? '').startsWith(text)
        : i.name.toLowerCase().includes(text) || (i.sub ?? '').toLowerCase().includes(text),
  )
  const canAdd =
    onAddNumber !== undefined && isNumber && Number(text) <= 99 && !items.some((i) => i.number === Number(text))
  const first = shown.filter((i) => quick.includes(i.value))
  const rest = shown.filter((i) => !quick.includes(i.value))

  const btn = (i: Item, big = false) => (
    <button
      key={i.value}
      type="button"
      onClick={() => onPick(i.value)}
      className={`flex items-center gap-3 rounded-xl border ${i.out ? 'border-red-500 bg-red-900/40' : 'border-white/15 bg-white/10'} px-4 text-left font-semibold hover:bg-white/20 active:bg-white/30 ${
        big ? 'min-h-[96px] text-2xl' : 'min-h-[80px] text-xl'
      }`}
    >
      {i.number !== undefined && (
        <span className={`min-w-12 font-extrabold tabular-nums ${big ? 'text-5xl' : 'text-4xl'}`}>
          {i.number}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate">{i.name}</span>
        {i.sub && <span className="block truncate text-sm font-normal text-white/60">{i.sub}</span>}
      </span>
    </button>
  )

  return (
    <div className="space-y-3">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          if (shown.length === 1) onPick(shown[0].value)
          else if (shown.length === 0 && canAdd) onAddNumber?.(Number(text))
        }}
        inputMode="search"
        placeholder="Typ een nummer of naam"
        aria-label="Zoek op nummer of naam"
        className="w-full rounded-lg border border-white/20 bg-black/30 px-3 text-white placeholder:text-white/40"
      />
      {first.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-white/60">
            Snelkeuze
          </div>
          <div className="grid grid-cols-3 gap-2">{first.map((i) => btn(i, true))}</div>
        </div>
      )}
      <div className="grid max-h-[52vh] grid-cols-2 gap-3 overflow-y-auto md:grid-cols-3">
        {rest.map((i) => btn(i))}
        {canAdd && (
          <button
            type="button"
            onClick={() => onAddNumber?.(Number(text))}
            className="min-h-[80px] rounded-xl border border-dashed border-white/40 px-3 text-xl font-semibold hover:bg-white/10"
          >
            + Nummer {text} toevoegen
          </button>
        )}
        {shown.length === 0 && !canAdd && (
          <p className="col-span-full py-3 text-white/60">Niemand gevonden.</p>
        )}
      </div>
      {onSkip && (
        <button
          type="button"
          onClick={onSkip}
          className="min-h-[56px] w-full rounded-lg border border-white/25 px-4 font-semibold hover:bg-white/10"
        >
          {skipLabel ?? 'Overslaan'}
        </button>
      )}
      {onTodo && (
        <button
          type="button"
          onClick={onTodo}
          className="min-h-[56px] w-full rounded-lg border border-dashed border-amber-300/60 px-4 font-semibold text-amber-200 hover:bg-white/10"
        >
          {todoLabel}
        </button>
      )}
    </div>
  )
}

/**
 * One flow on the live screen: a few choices after each other, then the
 * actions are saved together (one undo removes them all).
 */
export default function FlowSheet({
  spec,
  match,
  teams,
  players,
  actions,
  getClockMs,
  onClose,
}: {
  spec: FlowSpec
  match: Match
  teams: Team[]
  players: Player[]
  /** The actions of this match so far (to count a player's suspensions). */
  actions: Action[]
  /** Game time to stamp on the actions. */
  getClockMs: () => number
  onClose: (message?: string) => void
}) {
  // Steps the coach chose to fill in later (match preparation) are answered by themselves.
  const [answers, setAnswers] = useState<Answers>(() => applyDeferred(spec, {}, match.deferred))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Opponents added in this flow: `players` does not have them yet when the last step saves.
  const added = useRef<Player[]>([])
  const adding = useRef(false)
  // A double tap must not also answer the next step.
  const stepShownAt = useRef(0)
  useEffect(() => {
    stepShownAt.current = performance.now()
  }, [answers])

  const ownId = ownTeamId(match)
  const oppId = opponentTeamId(match)
  const teamOf = (id: string) => teams.find((t) => t.id === id)
  const step: Step | null = nextStep(spec, answers)

  const playing = (id: string) =>
    players
      .filter((p) => p.teamId === id && !(id === ownId && match.absent?.[p.id]))
      .sort((a, b) => a.number - b.number)
  const cardsOf = (playerId: string, type: 'yellow_card' | 'red_card' | 'blue_card') =>
    actions.some((a) => a.type === type && a.playerId === playerId)
  const outReason = (playerId: string) =>
    cardsOf(playerId, 'red_card') ? 'Rode kaart' : cardsOf(playerId, 'blue_card') ? 'Blauwe kaart' : undefined
  const toItems = (list: Player[]): Item[] =>
    list.map((p) => ({
      value: p.id,
      number: p.number,
      name: p.name,
      sub: outReason(p.id) ?? (p.isGoalkeeper ? 'Keeper' : undefined),
      out: outReason(p.id) !== undefined,
    }))

  async function commit(a: Answers) {
    setBusy(true)
    const known = [...players, ...added.current.filter((x) => !players.some((p) => p.id === x.id))]
    try {
      const drafts = buildActions(spec, a, {
        matchId: match.id,
        ownTeamId: ownId,
        oppTeamId: oppId,
        ownGoalkeeperId: match.activeGoalkeeper[ownSide(match)],
        suspensionsOf: (pid) => actions.filter((x) => x.type === 'suspension' && x.playerId === pid).length,
        groupId: crypto.randomUUID(),
      })
      const clockMs = Math.round(getClockMs())
      for (const d of drafts) {
        const saved = await repo.logAction({ ...d, clockMs })
        // Elk schot (doelpunt, gestopt, naast, 7m; ook van de tegenstander): het tweede scherm (Pi/iPad) toont de schotkaart.
        const shot = secondScreenShot(d, saved, ownId, known)
        if (shot) announceGoal(saved.id, shot.number, shot.shooter, shot.label, shot.name)
      }
      // The keeper you pick is the keeper on court from now on.
      if (a.keeper && a.keeper !== TODO_ANSWER) await repo.setActiveGoalkeeper(match.id, ownSide(match), a.keeper)
      const who = known.find((p) => p.id === drafts[0]?.playerId)
      const staff = teamOf(drafts[0]?.teamId)?.staff?.find((s) => s.id === drafts[0]?.staffId)
      const redToo = drafts.some((d) => d.type === 'red_card') && spec.kind === 'card'
      onClose(
        `${flowTitle(spec)}${who ? ` · #${who.number} ${who.name}` : staff ? ` · ${staff.name}` : ''}` +
          (redToo ? '. 3e keer 2 minuten: rode kaart, de speler moet het veld verlaten' : ''),
      )
    } catch (e) {
      setBusy(false)
      setError(e instanceof Error ? e.message : 'Opslaan mislukt')
    }
  }

  /** Warns for a disqualified player or a second yellow card; false = the coach changed their mind. */
  function allowed(value: string): boolean {
    if (!step || !['ownPlayer', 'oppPlayer', 'ownKeeper', 'person'].includes(step.kind)) return true
    const playerId = value.replace(/^p:/, '')
    const p = players.find((x) => x.id === playerId)
    if (!p) return true
    const reason = outReason(playerId)
    if (reason) return confirm(`#${p.number} ${p.name} heeft al een ${reason.toLowerCase()}. Toch kiezen?`)
    if (spec.kind === 'card' && spec.type === 'yellow_card' && cardsOf(playerId, 'yellow_card'))
      return confirm(`#${p.number} ${p.name} heeft al een gele kaart. Toch nog een geven?`)
    return true
  }

  function answer(value: string) {
    if (!step || busy || !allowed(value)) return
    setError('')
    const next = applyDeferred(spec, { ...answers, [step.key]: value }, match.deferred)
    setAnswers(next)
    if (nextStep(spec, next) === null) void commit(next)
  }

  function back() {
    setError('')
    const next = { ...answers }
    // Skip over the steps that were answered by themselves.
    for (;;) {
      const key = lastAnsweredKey(spec, next)
      if (!key) return onClose()
      delete next[key]
      if (!isDeferredKey(spec, key, match.deferred)) break
    }
    setAnswers(next)
  }

  async function addOpponent(n: number, toValue: (id: string) => string = (id) => id) {
    const check = validateOpponentInput(
      players.filter((p) => p.teamId === oppId).map((p) => p.number),
      String(n),
    )
    if (!check.ok) return setError(check.error)
    if (adding.current) return
    adding.current = true
    setError('')
    try {
      const p = await repo.addPlayer({
        teamId: oppId,
        name: `Speler ${n}`,
        number: n,
        position: '',
        isGoalkeeper: false,
      })
      added.current.push(p)
      answer(toValue(p.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Toevoegen mislukt')
    } finally {
      adding.current = false
    }
  }

  function body(s: Step) {
    switch (s.kind) {
      case 'ownPlayer': {
        const ex = s.excludeKey ? answers[s.excludeKey] : undefined
        const list = playing(ownId).filter((p) => p.id !== ex)
        const quick = s.quick ? (match.penaltyTakers ?? []).filter((id) => list.some((p) => p.id === id)) : []
        return (
          <ItemGrid
            items={toItems(list)}
            quick={quick}
            onPick={answer}
            onSkip={s.optional ? () => answer('') : undefined}
            skipLabel="Geen assist"
            onTodo={() => answer(TODO_ANSWER)}
          />
        )
      }
      case 'ownKeeper': {
        const all = playing(ownId)
        const keepers = all.filter((p) => p.isGoalkeeper)
        return (
          <ItemGrid
            items={toItems(keepers.length > 0 ? keepers : all)}
            onPick={answer}
            onTodo={() => answer(TODO_ANSWER)}
            todoLabel="Weet ik niet, invullen na de wedstrijd"
          />
        )
      }
      case 'oppPlayer':
        return (
          <ItemGrid
            items={toItems(playing(oppId))}
            onPick={answer}
            onAddNumber={(n) => void addOpponent(n)}
            onTodo={() => answer(TODO_ANSWER)}
          />
        )
      case 'position':
        return (
          <div className="space-y-3">
          {POSITION_ROWS.map((row, i) => (
            <div key={i} className="grid grid-cols-6 gap-2">
              {row.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => answer(code)}
                  className="min-h-[72px] min-w-0 rounded-lg border border-white/15 bg-white/10 px-1 font-semibold hover:bg-white/20 active:bg-white/30"
                >
                  <span className="block text-xl font-extrabold">{code}</span>
                  <span className="block truncate text-xs font-normal text-white/70">{positionLabel(code)}</span>
                </button>
              ))}
            </div>
          ))}
          <button
            type="button"
            onClick={() => answer(TODO_ANSWER)}
            className="min-h-[56px] w-full rounded-lg border border-dashed border-amber-300/60 px-4 font-semibold text-amber-200 hover:bg-white/10"
          >
            Weet ik niet, invullen na de wedstrijd
          </button>
          </div>
        )
      case 'choice':
        return (
          <div className="grid gap-2 sm:grid-cols-3">
            {s.options?.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => answer(o.value)}
                className="min-h-[88px] rounded-lg border border-white/15 bg-white/10 px-3 text-lg font-bold hover:bg-white/20 active:bg-white/30"
              >
                {o.label}
              </button>
            ))}
          </div>
        )
      case 'team':
        return (
          <div className="grid gap-2 sm:grid-cols-2">
            {(['own', 'opp'] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => answer(side)}
                className="min-h-[88px] rounded-lg border border-white/15 bg-white/10 px-3 text-lg font-bold hover:bg-white/20 active:bg-white/30"
              >
                {shortName(teamOf(side === 'own' ? ownId : oppId))}
                <span className="block text-sm font-normal text-white/70">
                  {teamOf(side === 'own' ? ownId : oppId)?.name}
                </span>
              </button>
            ))}
          </div>
        )
      case 'person': {
        const id = s.team === 'opp' ? oppId : ownId
        const staff: Item[] = (teamOf(id)?.staff ?? []).map((m) => ({
          value: `s:${m.id}`,
          name: m.name,
          sub: m.role,
        }))
        const people: Item[] = toItems(playing(id)).map((i) => ({ ...i, value: `p:${i.value}` }))
        return (
          <ItemGrid
            items={[...people, ...staff]}
            onPick={answer}
            onAddNumber={
              s.team === 'opp' ? (n) => void addOpponent(n, (pid) => `p:${pid}`) : undefined
            }
            onTodo={() => answer(TODO_ANSWER)}
          />
        )
      }
    }
  }

  return (
    <Overlay label={flowTitle(spec)} onClose={() => onClose()}>
      <div className="max-h-full w-full max-w-4xl overflow-y-auto rounded-2xl border border-white/15 bg-[#1f2124] p-4 text-white shadow-2xl">
        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            onClick={back}
            className="min-h-11 rounded-lg border border-white/25 px-4 font-semibold hover:bg-white/10"
          >
            ‹ Terug
          </button>
          <h2 className="flex-1 text-center text-xl font-bold">
            {flowTitle(spec)}
            {step && <span className="block text-base font-medium text-white/70">{step.title}</span>}
          </h2>
          <button
            type="button"
            onClick={() => onClose()}
            className="min-h-11 rounded-lg border border-white/25 px-4 font-semibold hover:bg-white/10"
          >
            Annuleren
          </button>
        </div>
        {error && <p className="mb-2 text-sm font-semibold text-red-300">{error}</p>}
        {step ? (
          <div
            key={step.key}
            onClickCapture={(e) => {
              if (performance.now() - stepShownAt.current < 300) e.stopPropagation()
            }}
          >
            {body(step)}
          </div>
        ) : (
          <p className="py-6 text-center text-white/70">Opslaan…</p>
        )}
      </div>
    </Overlay>
  )
}
